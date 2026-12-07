#!/usr/bin/env node
// Read-only smoke test against the public HTTP responses, before any JavaScript runs.
// No credentials, reviewer details, image URLs or response bodies in diagnostics.
import { validateSnapshot, safeReviewPhotoUrl } from '../lib/google-reviews.mjs';
import { REVIEW_PAGE_SIZE } from '../lib/review-html.mjs';

const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== '--preview')) {
  console.error('Usage: node tools/check-review-release.mjs [--preview]');
  process.exit(2);
}
const production = 'https://tokyosignaturetours.com';
const worker = 'https://tst-google-reviews.wild-glade-c11e.workers.dev';
const site = args.length ? worker : production;
const topics = ['families', 'seniors', 'first-visit', 'multi-day', 'food', 'work-and-family'];
const count = (html, re) => html.match(re)?.length || 0;
function check(ok, label) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label);
  if (!ok) process.exitCode = 1;
}
async function get(url, json = false) {
  const type = json ? 'application/json' : 'text/html';
  const res = await fetch(url, {
    headers:{Accept:type}, credentials:'omit', redirect:'error', cache:'no-store', signal:AbortSignal.timeout(20000)
  });
  if (!res.ok || !res.headers.get('content-type')?.toLowerCase().startsWith(type)) throw new Error();
  if (!json && site === worker) check(/\bnoindex\b/i.test(res.headers.get('x-robots-tag') || ''), 'Preview excluded from indexing');
  return json ? res.json() : res.text();
}
console.log('Checking ' + (site === production ? 'production' : 'Worker preview') + ' without client-side rendering.');
const [overview, archive, api] = await Promise.allSettled([
  get(site + '/reviews.html'), get(site + '/reviews.html?page=2'), get(worker + '/api/google-reviews', true)
]);
let total;
try {
  const raw = api.value;
  total = validateSnapshot(raw).count;
  // Avatar URLs are part of the existing public record. Attached photos are private.
  const exposed = /"(?:media|reviewMediaItems|photos|thumbnailUrl|thumbnailLabel|photoUrl|photoKey)"\s*:/i.test(JSON.stringify(raw));
  check(!exposed, 'Public review feed omits attached photo data');
} catch { check(false, 'Public review feed returned a valid snapshot'); }
const first = overview.value || '', second = archive.value || '';
const nav = first.match(/<nav\b[^>]*class="story-topics"[^>]*>[\s\S]*?<\/nav>/)?.[0] || '';
const stories = first.match(/<article class="story" [^>]*>[\s\S]*?<\/article>/g) || [];
let rendered = 0, photos = 0, controls = 0;
const noPhotos = [];
for (const topic of topics) {
  const matches = stories.filter(s => s.startsWith('<article class="story" id="' + topic + '"'));
  const card = matches[0] || '';
  const slot = card.match(/<div\b[^>]*class="story-review"[^>]*>/)?.[0] || '';
  const ready = matches.length === 1 && slot.includes('data-story-rendered="true"') && !/\shidden\b/.test(slot)
    && /<blockquote class="story-quote">[^<]+<\/blockquote>/.test(card) && /<p class="story-full">[^<]+<\/p>/.test(card);
  const anchored = nav.includes('href="#' + topic + '"') && card.includes('href="#guest-stories"') &&
    (card.includes('href="/tours.html#booking"') || card.includes('href="/contact.html"')) && card.includes('<details class="story-details"><summary>');
  const links = [...card.matchAll(/<a class="guest-photo" href="([^"]+)"[^>]*>\s*<img\b[^>]*\ssrc="([^"]+)"[^>]*>/g)];
  const valid = links.length === count(card,/class="guest-photo"/g) && links.every(([,href,src]) => href === src && safeReviewPhotoUrl(src));
  if (ready) rendered++;
  if (anchored) controls++;
  photos += links.length;
  if (!links.length) noPhotos.push(topic);
  check(ready && anchored && valid, topic + ' • SSR ' + (ready ? 'yes' : 'missing') + ' • controls ' + (anchored ? 'yes' : 'missing') + ' • guest photos ' + links.length);
}
check(rendered === 6 && controls === 6 && stories.length === 6 && count(first,/data-story-rendered="true"/g) === 6,
  'Server-rendered categories ' + rendered + '/6, controls ' + controls + '/6');
console.log('Guest photos ' + photos + ' • Categories without guest photos: ' + (noPhotos.join(', ') || 'none'));
const expectedSecond = Math.min(REVIEW_PAGE_SIZE, total - REVIEW_PAGE_SIZE);
check(first.includes('data-review-page="1"') && count(first,/class="tst-google-review-card"/g) === REVIEW_PAGE_SIZE &&
  first.includes('href="/reviews.html?page=2#google-review-feed"'), 'First page has reviews and links to page 2');
check(expectedSecond > 0 && second.includes('data-review-page="2"') &&
  count(second,/class="tst-google-review-card"/g) === expectedSecond &&
  second.includes('href="/reviews.html#google-review-feed"') && !second.includes('id="guest-stories"') &&
  /<link\b(?=[^>]*rel="canonical")(?=[^>]*href="https:\/\/tokyosignaturetours\.com\/reviews\.html\?page=2")[^>]*>/.test(second),
  'Page 2 has the expected archive, canonical URL and return link');
