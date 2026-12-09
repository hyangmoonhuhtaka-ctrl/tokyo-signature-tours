// Only non-reversible selection keys are published. A later edit needs a new decision.
import { createHash } from 'node:crypto';

function digest(fields) {
  return createHash('sha256').update(JSON.stringify(fields)).digest('hex');
}
function version(review) {
  return digest([review.id, review.author, review.rating, review.createdAt, review.updatedAt, review.comment]);
}
function legacyHash(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(16);
}
function publication(review) {
  const day = new Date(Date.parse(review.createdAt) + 9 * 3600000).toISOString().slice(0,10);
  return legacyHash(day + '|' + review.author.trim());
}

export function makePick(review, excerpt) {
  if (typeof excerpt !== 'string' || !excerpt.trim() || excerpt.length > 640 ||
      !review.comment.includes(excerpt)) throw new Error('Select a continuous, verbatim passage from this review.');
  const offset = review.comment.indexOf(excerpt);
  return ['v2', publication(review), version(review), offset, excerpt.length].join(':');
}

// Short selections also work with existing excerpt-based candidate tools.
export function makeArchivePick(review) {
  const excerpt = review.comment.match(/[^\s\uD800-\uDFFF]/)?.[0] ?? review.comment.match(/\S/u)?.[0];
  return excerpt ? makePick(review, excerpt) : ['v2', publication(review), version(review), 0, 0].join(':');
}

export function photoKey(review, item) {
  return digest(['tst-review-photo-v1', version(review), item.url, item.label || '']);
}

// Google review IDs survive edits and reordering. Its image CDN can change
// shard, caption and requested image dimensions without changing the photo.
export function reviewKey(review) {
  return digest(['tst-review-id-v1', review.id]);
}

export function photoPath(url) {
  return new URL(url).pathname.replace(/=[swh]\d+(?:-[\w-]+)?$/, '');
}

export function stablePhotoKey(review, item) {
  return digest(['tst-review-image-v1', review.id, photoPath(item.url)]);
}

export function findPick(reviews, key) {
  if (!key || typeof key !== 'string' || key.length > 120) return null;
  const exact = /^v2:([a-f0-9]{1,8}):([a-f0-9]{64}):(\d{1,6}):(\d{1,3})$/.exec(key);
  const legacy = /^([a-f0-9]{1,8}):(\d{1,2}):([a-f0-9]{1,8})$/.exec(key);
  if (!exact && !legacy) return null;
  const rows = reviews.filter(row => publication(row) === (exact || legacy)[1] &&
    (exact ? version(row) === exact[2] : Date.parse(row.createdAt) === Date.parse(row.updatedAt)));
  if (rows.length !== 1) return null;
  const review = rows[0];
  if (exact) {
    const start = Number(exact[3]), length = Number(exact[4]);
    if (!length || length > 640 || start + length > review.comment.length) return null;
    const quote = review.comment.slice(start, start + length);
    return quote.trim() ? { review, quote } : null;
  }
  // The six original approvals predate v2. Never match on name or rating alone.
  const size = Number(legacy[2]);
  if (!size) return null;
  const words = Array.from(review.comment.matchAll(/\S+/g));
  for (let i = 0; i + size <= words.length; i++) {
    const end = words[i + size - 1];
    const quote = review.comment.slice(words[i].index, end.index + end[0].length);
    if (legacyHash(quote.replace(/\s+/g, ' ')) === legacy[3]) return { review, quote };
  }
  return null;
}

// Rating-only reviews can have pictures, but never provide a featured quote.
export function findPhotoPick(reviews, key) {
  if (typeof key !== 'string' || !/^v2:[a-f0-9]{1,8}:[a-f0-9]{64}:0:0$/.test(key)) return findPick(reviews, key);
  const rows = reviews.filter(review => !review.comment.trim() && makeArchivePick(review) === key);
  return rows.length === 1 ? { review: rows[0], quote: '' } : null;
}
