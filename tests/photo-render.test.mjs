import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SOURCE_URL } from '../lib/google-reviews.mjs';
import { createReviewPageModel, renderFeaturedReview, renderReviewFeed } from '../lib/review-html.mjs';
import { makePick, reviewKey, stablePhotoKey } from '../lib/story-keys.mjs';
import { createWorker } from '../worker/google-reviews.mjs';

const now = Date.parse('2026-12-09T03:00:00Z');
const origin = 'https://tokyosignaturetours.com';
const iso = time => new Date(time).toISOString();
const photo = i => ({url:'https://lh3.googleusercontent.com/p/photo-' + i, label:'', approved:true});
const row = (id, time, comment = '') => ({
  id, author:'Guest', rating:5, createdAt:iso(time), updatedAt:iso(time), comment, media:[],
});
const target = row('distinct-guest', now - 30000);
target.media = Array.from({length:9}, (_, index) => photo(index));
target.media.at(-1).approved = false;
const higher = Array.from({length:6}, (_, i) => row('recent-' + i, now - 1000 - i));

function snapshot(rows) {
  const items = rows.flatMap(r => r.media);
  return {
    version:1, sourceUrl:SOURCE_URL, fetchedAt:iso(now), expiresAt:iso(now + 72 * 3600000),
    count:rows.length, rating:rows.length ? 5 : null, reviews:rows,
    photoAudit:{pages:1, sourceItems:items.length, eligiblePhotos:items.length,
      approvedPhotos:items.filter(item => item.approved).length, rightsCapturedAt:iso(now),
      excluded:{video:0, anonymous:0, avatar:0, duplicate:0, invalid:0}},
  };
}

test('archive and selected feature contain one thumbnail and links to every authorized photo', () => {
  const data = snapshot([...higher, target]);
  const model = createReviewPageModel(data, origin + '/reviews.html?page=2', now);
  const html = renderReviewFeed(model);
  assert.match(html, /without a written review/);
  assert.match(html, /View 8 photos/);
  assert.match(html, /Guest photo 1 of 8 from this Google review/);
  assert.match(html, /<details><summary>More photos from this review<\/summary>/);
  assert.match(html, /Posted on Google<\/a>/);
  assert.equal(html.match(/<img\b/g)?.length, 1);
  assert.equal(html.match(/data-photo-key=/g)?.length, 8);
  assert.doesNotMatch(html, /<template|<noscript|photo-8["<]/);
  assert.match(html, new RegExp('id="review-' + reviewKey(target) + '"'));
  assert(html.includes('href="/reviews.html?review=' + reviewKey(target) + '"'));
  assert(!renderReviewFeed(createReviewPageModel(data, origin + '/reviews.html', now)).includes('photo-0'));
  const written = {...target, comment:'An original excerpt.'};
  const featured = renderFeaturedReview(snapshot([written]), makePick(written, written.comment), '');
  assert.equal(featured.match(/data-photo-key=/g)?.length, 8);
  assert(featured.includes('href="/reviews.html?review=' + reviewKey(target) + '"'));
  const key = stablePhotoKey(written, written.media[7]);
  const override = new Map([[reviewKey(target), new Set([key])]]);
  for (const selected of [
    renderReviewFeed(model, new Map(), override),
    renderFeaturedReview(snapshot([written]), makePick(written, written.comment), '', override),
  ]) {
    assert.equal(selected.match(/data-photo-key=/g)?.length, 1);
    assert(selected.includes('data-photo-key="' + key + '"'));
  }
  override.set(reviewKey(target), new Set());
  assert.doesNotMatch(renderReviewFeed(model, new Map(), override), /data-photo-key/);
  assert.doesNotMatch(renderFeaturedReview(snapshot([written]), makePick(written, written.comment), '', override), /data-photo-key/);
});

test('old shared URL resolves a moved review, disambiguates names and handles deletion', async () => {
  let data = snapshot([...higher, target]);
  const worker = createWorker({redis:{command:async () => JSON.stringify(data)}, now:() => now,
    fetchImpl:async () => assert.fail('An intermediary URL must not fetch the origin')});
  const key = reviewKey(target);
  const share = origin + '/reviews.html?review=' + key;
  const request = (url, method = 'GET') => worker.fetch(new Request(url, {method}), {GOOGLE_REVIEWS_SITE_ENABLED:'true'});
  const first = await request(share);
  assert.equal(first.status, 302);
  assert.equal(first.headers.get('Location'), '/reviews.html?page=2#review-' + key);
  assert.equal(first.headers.get('Cache-Control'), 'no-store');
  assert.equal(first.headers.get('X-Robots-Tag'), 'noindex');
  const more = higher.map(r => ({...r, id:r.id + '-new'}));
  data = snapshot([...more, ...higher, {...target, comment:'Updated by this guest.'}]);
  assert.equal((await request(share, 'HEAD')).headers.get('Location'), '/reviews.html?page=3#review-' + key);
  data = snapshot([...more, ...higher]);
  assert.equal((await request(share)).status, 404);
  assert.equal((await request(share + '&review=' + key)).status, 404);
  data = null;
  assert.equal((await request(share)).status, 503);
});

test('owner audit identifies photo sets per review without returning source URLs', async () => {
  const data = snapshot([target]);
  const worker = createWorker({redis:{command:async () => JSON.stringify(data)}, now:() => now});
  const env = {CRON_SECRET:'local-audit-test-secret-123456789'};
  const audit = (method, authorization) => worker.fetch(new Request(origin + '/api/review-photo-audit',
    {method, headers:authorization ? {Authorization:authorization} : {}}), env);
  assert.equal((await audit('GET')).status, 405);
  assert.equal((await audit('POST')).status, 401);
  const result = await (await audit('POST', 'Bearer ' + env.CRON_SECRET)).json();
  assert.equal(result.photoAudit.approvedPhotos, 8);
  assert.equal(result.reviews[0].key, reviewKey(target));
  assert.equal(result.reviews[0].photos.length, 9);
  assert.equal(result.reviews[0].photos[8].approved, false);
  assert(!JSON.stringify(result).includes('googleusercontent'));
});

test('the public sync handler cannot initiate a batch grant', async () => {
  const data = snapshot([row('no-grant', now)]);
  data.photoAudit.rightsCapturedAt = null;
  const worker = createWorker({redis:{command:async ([command]) => {
    assert.equal(command, 'GET');
    return JSON.stringify(data);
  }}, now:() => now, fetchImpl:async () => assert.fail('Unexpected synchronization')});
  const env = {GOOGLE_REVIEWS_SYNC_ENABLED:'true', CRON_SECRET:'local-audit-test-secret-123456789'};
  const result = await worker.fetch(new Request(origin + '/api/google-reviews-sync?capture=current', {
    method:'POST', headers:{Authorization:'Bearer ' + env.CRON_SECRET},
  }), env);
  assert.deepEqual(await result.json(), {ok:true, status:'fresh'});
});
