import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CACHE_KEY, CACHE_TTL_SECONDS, LOCK_KEY, PHOTO_RIGHTS_KEY, PLACE_ID,
  fetchGoogleSnapshot, readSnapshot, syncReviews, validateSnapshot,
} from '../lib/google-reviews.mjs';
import { reviewKey, stablePhotoKey } from '../lib/story-keys.mjs';

const start = Date.parse('2026-12-09T02:00:00Z');
const date = value => new Date(value).toISOString();
const env = {
  GOOGLE_CLIENT_ID: 'fixture', GOOGLE_CLIENT_SECRET: 'fixture', GOOGLE_REFRESH_TOKEN: 'fixture',
  GOOGLE_BUSINESS_LOCATION: 'accounts/10/locations/20',
};
const image = (id, label = '') => ({
  thumbnailUrl: 'https://lh3.googleusercontent.com/p/' + id + '=s200', thumbnailLabel: label,
});
const entry = (id, media) => ({
  reviewId: id, reviewer: { displayName: 'Guest' }, comment: '', starRating: 'FIVE',
  createTime: date(start - 1000), updateTime: date(start), reviewMediaItems: media,
});

function google(rows, pageSize = 50) {
  return async url => {
    if (url === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'fixture' });
    const { hostname, searchParams } = new URL(url);
    if (hostname === 'mybusinessbusinessinformation.googleapis.com') return Response.json({ metadata: { placeId: PLACE_ID } });
    assert.equal(hostname, 'mybusiness.googleapis.com');
    const offset = Number(searchParams.get('pageToken'));
    const reviews = rows.slice(offset, offset + pageSize);
    const nextOffset = offset + reviews.length;
    return Response.json({ reviews, totalReviewCount: rows.length, averageRating: 5,
      ...(nextOffset < rows.length ? { nextPageToken: String(nextOffset) } : {}) });
  };
}

// Implements only the locked writes and reads the sync uses. Exposes stored
// values for assertions about TTL, one-off grants and failure atomicity.
function cache() {
  const rows = new Map();
  const command = async ([op, ...args]) => {
    if (op === 'GET') return rows.get(args[0]) ?? null;
    if (op === 'SET') {
      const [key, value, mode] = args;
      assert.equal(mode, 'NX');
      if (rows.has(key)) return null;
      rows.set(key, value);
      return 'OK';
    }
    assert.equal(op, 'EVAL');
    const [, count, ...parts] = args;
    const [lock, snapshot, grant] = parts.slice(0, count);
    const [owner, payload, ttl, rights] = parts.slice(count);
    if (rows.get(lock) !== owner) return null;
    if (count === 1) return Number(rows.delete(lock));
    assert.equal(ttl, CACHE_TTL_SECONDS);
    if (count === 3) {
      if (rows.has(grant)) return null;
      rows.set(grant, rights);
    }
    rows.set(snapshot, payload);
    return 'OK';
  };
  return { rows, command };
}

test('every Google page and attachment is counted with disjoint exclusions', async () => {
  const avatar = image('guest-avatar').thumbnailUrl;
  const first = entry('g1', [
    ...Array.from({ length: 40 }, (_, i) => image('first-' + i)), image('first-39'),
    { thumbnailUrl: avatar }, { thumbnailUrl: 'http://example.invalid/x' },
    { thumbnailUrl: image('moving').thumbnailUrl, videoUrl: 'fixture' },
  ]);
  first.reviewer.profilePhotoUrl = avatar;
  const second = { ...entry('g2', [image('private')]), reviewer: { isAnonymous: true } };
  const third = entry('g3', [image('third')]);
  const snapshot = await fetchGoogleSnapshot(env, google([first, second, third], 1), () => start);
  assert.deepEqual(snapshot.photoAudit, {
    pages: 3, sourceItems: 46, eligiblePhotos: 41, approvedPhotos: 0, rightsCapturedAt: null,
    excluded: { video: 1, anonymous: 1, avatar: 1, duplicate: 1, invalid: 1 },
  });
  assert.equal(snapshot.reviews[0].media.length, 40);
  assert.equal(snapshot.reviews[2].media.length, 1);
  assert.throws(() => validateSnapshot({ ...snapshot, reviews: snapshot.reviews.map(r => ({ ...r, media: [] })) }, start),
    /invalid_cache/);
  await assert.rejects(fetchGoogleSnapshot(env, google([entry('g4', {})]), () => start), /invalid_payload/);
});

test('one explicit capture replaces a fresh limited cache and never approves future attachments', async () => {
  const redis = cache();
  let time = start;
  let rows = [entry('g1', [image('A'), image('B')]), entry('g2', [image('C')])];
  const sync = (capture = false) => syncReviews({ redis, env, fetchImpl: google(rows, 1),
    captureCurrentPhotoRights: capture, now: () => time });
  assert.equal((await sync()).photoAudit.approvedPhotos, 0);
  assert.equal((await sync(true)).photoAudit.approvedPhotos, 3);
  const manifest = redis.rows.get(PHOTO_RIGHTS_KEY);
  assert.equal(JSON.parse(manifest).keys.length, 3);
  assert.doesNotMatch(manifest, /googleusercontent|Guest|\/p\//);
  assert.equal((await sync(true)).status, 'fresh');
  const first = await readSnapshot(redis, time);
  assert.deepEqual(first.reviews.map(r => r.media.map(p => p.approved)), [[true, true], [true]]);

  // B was removed; C has moved to another guest's review. Neither grants
  // permission there. A keeps its identity despite an edit and a CDN resize.
  redis.rows.delete(CACHE_KEY);
  time += 4 * 86400000;
  const resized = { thumbnailUrl: 'https://lh4.ggpht.com/p/A=w1000-h800', thumbnailLabel: 'New caption' };
  rows = [{ ...entry('g1', [resized, image('C'), image('new')]), comment: 'Edited', updateTime: date(time) }];
  assert.equal((await sync(true)).photoAudit.approvedPhotos, 1);
  const latest = await readSnapshot(redis, time);
  assert.equal(latest.photoAudit.rightsCapturedAt, date(start));
  assert.deepEqual(latest.reviews[0].media.map(p => p.approved), [true, false, false]);
  assert.equal(reviewKey(first.reviews[0]), reviewKey(latest.reviews[0]));
  assert.equal(stablePhotoKey(first.reviews[0], first.reviews[0].media[0]),
    stablePhotoKey(latest.reviews[0], latest.reviews[0].media[0]));
  assert.equal(redis.rows.get(PHOTO_RIGHTS_KEY), manifest);
  assert.equal(await readSnapshot(redis, time + CACHE_TTL_SECONDS * 1000), null);
});

test('partial, oversized and lock-losing fetches cannot change the cache or the one-off grant', async () => {
  const redis = cache();
  const valid = [entry('g1', [image('A')])];
  const sync = (fetchImpl, captureCurrentPhotoRights = true) => syncReviews({
    redis, env, fetchImpl, captureCurrentPhotoRights, now: () => start,
  });
  await sync(google(valid), false);
  const previous = redis.rows.get(CACHE_KEY);
  const partial = async url => {
    if (new URL(url).hostname === 'mybusiness.googleapis.com') return Response.json({
      totalReviewCount: 2, averageRating: 5, reviews: valid,
    });
    return google(valid)(url);
  };
  await assert.rejects(sync(partial), /incomplete_pages/);
  const huge = Array.from({ length: 43 }, (_, i) => ({ ...entry('g' + i, []), comment: 'a'.repeat(100000) }));
  await assert.rejects(sync(google(huge)), /snapshot_too_large/);
  const loseLock = async url => {
    if (new URL(url).hostname === 'mybusiness.googleapis.com') redis.rows.set(LOCK_KEY, 'replacement');
    return google(valid)(url);
  };
  await assert.rejects(sync(loseLock), /lock_expired/);
  assert.equal(await sync(google(valid)).then(r => r.status), 'already_running');
  assert.equal(redis.rows.get(CACHE_KEY), previous);
  assert.equal(redis.rows.has(PHOTO_RIGHTS_KEY), false);
});
