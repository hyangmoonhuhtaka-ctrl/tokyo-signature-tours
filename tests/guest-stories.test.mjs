// Offline tests. Only synthetic reviews, injected network responses and in-memory Redis.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CACHE_TTL_SECONDS, PLACE_ID, SOURCE_URL, fetchGoogleSnapshot, normalizeReview,
  readSnapshot, safeReviewPhotoUrl, syncReviews, validateSnapshot,
} from '../lib/google-reviews.mjs';
import { makeArchivePick, findPhotoPick, makePick, photoKey, findPick } from '../lib/story-keys.mjs';
import { renderFeaturedReview, rewriteReviewPage } from '../lib/review-html.mjs';
import { createWorker } from '../worker/google-reviews.mjs';

const now = Date.parse('2026-12-07T03:03:00Z');
const hour = 3600000;
const iso = t => new Date(t).toISOString();
const base = 'https://lh3.googleusercontent.com/';
const photo = base + 'gps-cs-s/ABCx9-23456=w300-h125-k-no';
const photo2 = 'https://lh4.ggpht.com/p/ZYXw-W4=s100';
const avatar = base + 'p/avatar=s32';
const body = {
  reviewer: { displayName: 'Test', profilePhotoUrl: avatar }, reviewId: 'x',
  starRating: 'FIVE', comment: 'Example', createTime: iso(now - 5000), updateTime: iso(now - 5000),
};
const media = [
  { thumbnailUrl: photo, thumbnailLabel: 'Market & tea' },
  { thumbnailUrl: photo2, thumbnailLabel: 'Architecture' },
];
const sample = normalizeReview({ ...body, reviewMediaItems: media }, now);
const expected = [{ url: photo, label: 'Market & tea' }, { url: photo2, label: 'Architecture' }];
const snapshot = rows => ({
  version: 1, sourceUrl: SOURCE_URL, count: rows.length, rating: 5, fetchedAt: iso(now),
  expiresAt: iso(now + 72 * hour), reviews: rows,
});
const env = {
  GOOGLE_CLIENT_ID: 'fixture', GOOGLE_CLIENT_SECRET: 'fixture', GOOGLE_REFRESH_TOKEN: 'fixture',
  GOOGLE_BUSINESS_LOCATION: 'accounts/11/locations/22', CRON_SECRET: 'synthetic-local-test-fixture',
  GOOGLE_REVIEWS_SITE_ENABLED: 'true', GOOGLE_REVIEWS_SYNC_ENABLED: 'true',
};
const mocks = rows => async (url, opts) => {
  assert.equal(opts.redirect, 'manual');
  const host = new URL(url).hostname;
  if (host === 'oauth2.googleapis.com') return Response.json({ access_token: 'fixture' });
  if (host === 'mybusinessbusinessinformation.googleapis.com') return Response.json({ metadata: { placeId: PLACE_ID } });
  assert.equal(host, 'mybusiness.googleapis.com');
  return Response.json({ totalReviewCount: rows.length, averageRating: 5, reviews: rows });
};

test('photo URLs must be uncredentialed, bounded Google image URLs', () => {
  const invalid = [
    undefined, {}, null, false, 2, 'data:image/x', 'http://lh3.googleusercontent.com/p/foo',
    'https://lh3.googleusercontent.com.evil.test/abc', 'https://lh3.googleusercontent.com:8443/p/x',
    'https://user:pass@lh3.googleusercontent.com/p/x', 'https://evil.googleusercontent.com/p/id',
    'https://lh3.googleusercontent.com@attacker.test/a', base + 'p/1?token=abc', base + 'p/1#secret',
    base + 'p/%3faccess_token=abc', base + 'x/../z', base + 'a-/ABC', base + 'a/ABC',
    base + 'x\n', base + 'x'.repeat(2049), base + 'a\\b', base + '<svg>',
  ];
  for (const val of invalid) assert.equal(safeReviewPhotoUrl(val), '');
  assert.equal(safeReviewPhotoUrl(photo), photo);
  assert.equal(safeReviewPhotoUrl(photo2), photo2);
});

test('normalization drops duplicates, avatars, videos, anonymous photos and unknown fields', () => {
  assert.deepEqual(sample.media, expected);
  const rows = [
    null, [], {}, ...media, ...media, { thumbnailUrl: photo.split('=')[0] + '=s900' },
    { thumbnailUrl: avatar }, { thumbnailUrl: avatar.split('=')[0] + '=s900' },
    { thumbnailUrl: base + 'p/bad1', videoUrl: 'https://video.test/123' },
    { thumbnailUrl: base + 'p/bad2', videoUrl: true }, { url: base + 'p/bad3' },
  ];
  const clean = reviewMediaItems => normalizeReview({ ...body, reviewMediaItems }, now).media;
  assert.deepEqual(clean(rows), expected);
  assert.deepEqual(clean('wrong type'), []);
  assert.deepEqual(normalizeReview({ ...body, reviewer: { isAnonymous: true }, reviewMediaItems: media }, now).media, []);
  assert.deepEqual(clean([{ thumbnailUrl: photo, thumbnailLabel: 'z'.repeat(257), secret: 'no' }]), [{ url: photo, label: '' }]);
  assert.equal(clean(Array.from({ length: 1000 }, (_, i) => ({ thumbnailUrl: base + 'p/ref' + i }))).length, 6);
});

test('legacy and new snapshots validate, stale and expired records are distinct', async () => {
  const { media: unused, ...legacy } = sample;
  const raw = snapshot([legacy, { ...sample, id: 'second', media: [...expected, { url: 'javascript:fake' }, { url: avatar }, { url: photo2 }] }]);
  const before = validateSnapshot(raw, now);
  assert.deepEqual(before.reviews[0].media, []);
  assert.deepEqual(before.reviews[1].media, expected);
  assert.equal(before.status, 'fresh');
  assert.equal(validateSnapshot(raw, now + 37 * hour).status, 'stale');
  assert.equal(await readSnapshot({ command: async () => JSON.stringify(raw) }, now + 72 * hour), null);
  assert.throws(() => validateSnapshot({ ...raw, expiresAt: iso(now + 73 * hour) }, now), /expired_cache/);
  assert.throws(() => validateSnapshot(snapshot([sample, sample]), now), /invalid_cache/);
});

test('global media budget sheds optional photos before dropping any review', async () => {
  const big = Array.from({ length: 6 }, (_, i) => ({ thumbnailUrl: base + 'p/Test' + i + 'X'.repeat(1900) }));
  const batch = (count, len) => Array.from({ length: count }, (_, i) => ({
    ...body, reviewId: 'id' + i, comment: 'X'.repeat(len), reviewMediaItems: big,
  }));
  const fetchBatch = (count, len) => fetchGoogleSnapshot(env, mocks(batch(count, len)), () => now);
  const regular = await fetchBatch(50, 10);
  const size = regular.reviews.flatMap(r => r.media).length;
  assert(size > 0 && size < 300);
  assert.equal(regular.reviews.length, 50);
  const large = await fetchBatch(41, 100000);
  assert.equal(large.reviews.length, 41);
  assert.equal(large.reviews.filter(r => r.media?.length).length, 0);
  assert(Buffer.byteLength(JSON.stringify(large)) < 4 * 1024 * 1024);
  await assert.rejects(fetchBatch(42, 100000), /snapshot_too_large/);
});

test('daily sync keeps the 72 h cache and never associates a photo by guest name', async () => {
  let stored;
  const redis = { command: async cmd => {
    if (cmd[0] === 'GET') return stored ?? null;
    if (cmd[0] === 'SET') return 'OK';
    if (cmd[0] === 'EVAL' && cmd.length === 8) {
      assert.equal(cmd[7], 72 * 3600);
      assert.equal(cmd[7], CACHE_TTL_SECONDS);
      stored = cmd[6];
      return 'OK';
    }
    return 1;
  } };
  const args = { env, redis, fetchImpl: mocks([{ ...body, reviewMediaItems: media }, { ...body, reviewId: 'second' }]), now: () => now };
  assert.equal((await syncReviews(args)).status, 'updated');
  const result = await readSnapshot(redis, now);
  assert.deepEqual(result.reviews[0].media, expected);
  assert.deepEqual(result.reviews[1].media, []);
  assert.equal((await syncReviews(args)).status, 'fresh');
});

const pick = makePick(sample, sample.comment);
const key = photoKey(sample, sample.media[0]);
const origin = 'https://tokyosignaturetours.com';
const candidates = '/api/review-photo-candidates';
const sync = '/api/google-reviews-sync';
const feed = '/api/google-reviews';
const auth = { Authorization: 'Bearer ' + env.CRON_SECRET, 'Content-Type': 'application/json' };
const post = { method: 'POST', headers: auth, body: JSON.stringify({ pick }) };

function fixture({ rows = [sample], time = now, ...dependencies } = {}) {
  const calls = [];
  const redis = { command: async cmd => {
    calls.push(cmd[0]);
    return JSON.stringify(snapshot(rows));
  } };
  const worker = createWorker({
    redis, now: () => time, fetchImpl: async () => assert.fail('Unexpected external request'), ...dependencies,
  });
  const request = (path, options, bindings = env) => worker.fetch(new Request(new URL(path, origin), options), bindings);
  return { request, calls, worker };
}

test('public API strips candidate metadata and restricts methods and origins', async () => {
  const { request } = fixture();
  const res = await request(feed, { headers: { Origin: origin } });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), origin);
  const data = await res.json();
  assert.equal(data.reviews[0].comment, sample.comment);
  assert(!('media' in data.reviews[0]));
  for (const item of expected) {
    assert(!JSON.stringify(data).includes(item.url));
    assert(!JSON.stringify(data).includes(item.label));
  }
  assert.equal((await request(feed, { headers: { Origin: 'https://example.test' } })).status, 403);
  assert.equal((await request(feed, post)).status, 405);
  assert.equal((await request(feed, { method: 'OPTIONS' })).status, 204);
});

test('candidate preview rejects malformed or unauthorized requests before reading the cache', async () => {
  const { request, calls } = fixture();
  for (const [options, status] of [
    [{ headers: auth }, 405],
    [{ ...post, headers: {} }, 401],
    [{ ...post, headers: { ...auth, Authorization: auth.Authorization + 'x' } }, 401],
    [{ ...post, headers: { ...auth, 'Content-Type': 'text/plain' } }, 400],
    [{ ...post, headers: { ...auth, 'Content-Length': '513' }, body: ' '.repeat(513) }, 400],
    [{ ...post, body: '{' }, 400],
  ]) {
    const res = await request(candidates, options);
    assert.equal(res.status, status);
    assert.equal(res.headers.get('Cache-Control'), 'no-store');
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), null);
    assert.doesNotMatch(await res.text(), /googleusercontent|ggpht|synthetic-local-test/);
  }
  assert.equal((await request(candidates, post, { ...env, CRON_SECRET: undefined })).status, 401);
  assert.deepEqual(calls, []);
});

test('authenticated preview limits metadata to the selected review and fails closed on edits', async () => {
  const other = { ...sample, id: 'another', media: [] };
  const { request } = fixture({ rows: [sample, other] });
  const res = await request(candidates, post);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  assert.equal(res.headers.get('X-Robots-Tag'), 'noindex');
  assert.equal(res.headers.get('Cross-Origin-Resource-Policy'), 'same-origin');
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), null);
  assert.deepEqual(await res.json(), { photos: expected.map(item => ({ ...item, key: photoKey(sample, item) })) });
  const otherPost = { ...post, body: JSON.stringify({ pick: makePick(other, other.comment) }) };
  assert.deepEqual(await (await request(candidates, otherPost)).json(), { photos: [] });
  const edited = fixture({ rows: [{ ...sample, comment: 'Changed' }] });
  assert.equal((await edited.request(candidates, post)).status, 404);
});

test('manual sync and scheduled sync use the same daily freshness check', async () => {
  const { request, calls, worker } = fixture();
  assert.equal((await request(sync)).status, 401);
  assert.equal((await request(sync, { method: 'DELETE', headers: auth })).status, 405);
  assert.deepEqual(calls, []);
  assert.deepEqual(await (await request(sync, post)).json(), { ok: true, status: 'fresh' });
  await worker.scheduled({}, env);
  assert.deepEqual(calls, ['GET', 'GET']);
});

test('verbatim excerpts and photos bind to a single review revision', () => {
  const other = { ...sample, id: 'other' };
  assert.throws(() => makePick(sample, 'Reworded review'));
  assert.equal(findPick([sample, sample], pick), null);
  assert.equal(findPick([sample], pick + '0'), null);
  for (const change of [{ comment: 'Example updated' }, { rating: 4 }, { updatedAt: iso(now) }, other]) {
    assert.equal(renderFeaturedReview(snapshot([{ ...sample, ...change }]), pick, key), '');
  }
  assert.equal(renderFeaturedReview(snapshot([]), pick, key), '');
  for (const approval of [null, '', 'approved-original', photoKey(other, expected[0])]) {
    assert.doesNotMatch(renderFeaturedReview(snapshot([sample]), pick, approval), /<img/);
  }
  const changed = { ...sample, media: [{ ...expected[0], label: 'Changed' }, expected[1]] };
  assert.doesNotMatch(renderFeaturedReview(snapshot([changed]), pick, key), /<img/);
});

test('story HTML escapes text, label and author and rechecks photo URLs', () => {
  const excerpt = 'Tea & <script>alert(1)</script>';
  const review = {
    ...sample, author: '<em>Test</em>', comment: 'Before ' + excerpt + ' after.',
    media: [{ url: photo, label: 'Tea" onerror="alert(1)' }, { url: 'javascript:alert(1)', label: '' }],
  };
  const approvals = review.media.map(item => photoKey(review, item)).join(',');
  const html = renderFeaturedReview(snapshot([review]), makePick(review, excerpt), approvals);
  assert.match(html, /“Tea &amp; &lt;script&gt;alert\(1\)&lt;\/script&gt;”/);
  assert.match(html, /&lt;em&gt;Test&lt;\/em&gt;/);
  assert.match(html, /Before Tea &amp; .* after\./);
  assert.match(html, /alt="Tea&quot; onerror=&quot;alert\(1\)"/);
  assert.doesNotMatch(html, /<script|<em>|" onerror="|javascript:/);
  assert.equal(html.match(/<img /g)?.length, 1);
});

// Node has no Cloudflare HTMLRewriter. Exercise the real Worker and its rewrite
// callbacks against a small set of known origin elements, without a DOM or JS client.
function pageFixture({ archiveSources = [], ...options } = {}) {
  const requests = [];
  const element = (attrs = {}) => ({
    attrs, html: '', removed: false,
    getAttribute(name) { return this.attrs[name] ?? null; },
    setAttribute(name, value) { this.attrs[name] = value; },
    removeAttribute(name) { delete this.attrs[name]; },
    remove() { this.removed = true; },
    setInnerContent(content, opts) {
      assert.equal(opts?.html, true);
      this.html = content;
    },
  });
  const story = element({ hidden: '', 'data-review-pick': pick, 'data-review-photos': key });
  const feedNode = element({ hidden: '' });
  const canonical = element();
  const section = element();
  const sources = element();
  const nodes = new Map([
    ['#guest-stories .story-review[data-review-pick]', story],
    ['[data-google-review-feed]', feedNode],
    ['link[rel="canonical"]', canonical],
    ['#guest-stories', section],
    ['#archive-photo-sources', sources],
    ['[data-review-overview-only]', section],
  ]);
  class TestRewriter {
    handlers = new Map();
    on(selector, handler) {
      this.handlers.set(selector, handler);
      return this;
    }
    transform(response) {
      const readSource = this.handlers.get('#guest-stories #archive-photo-sources .story-review[data-review-pick]');
      if (readSource) {
        for (const attrs of archiveSources) readSource.element(element(attrs));
        return response;
      }
      for (const [selector, node] of nodes) this.handlers.get(selector)?.element(node);
      return new Response((section.removed ? '' : story.html) + feedNode.html, response);
    }
  }
  const app = fixture({
    ...options,
    fetchImpl: async req => {
      requests.push(req);
      return new Response('<main></main>', {
        headers: { 'Content-Type': 'text/html', 'Set-Cookie': 'testcookie=1', ETag: 'origin-tag' },
      });
    },
    rewritePage: (response, model, opts) => rewriteReviewPage(response, model, { ...opts, HTMLRewriterImpl: TestRewriter }),
  });
  return { ...app, requests, story, feedNode, canonical, section, sources };
}

test('first-page HTML includes the approved photo and source, never forwards private headers', async () => {
  const { request, requests, story, feedNode, canonical } = pageFixture();
  const res = await request('/reviews.html?tracking=test', { headers: { ...auth, Cookie: 'testcookie=1' } });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  for (const header of ['Set-Cookie', 'ETag', 'X-Robots-Tag']) assert.equal(res.headers.get(header), null);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, origin + '/reviews.html');
  for (const header of ['Cookie', 'Authorization']) assert.equal(requests[0].headers.get(header), null);
  assert.equal(canonical.attrs.href, origin + '/reviews.html');
  assert.equal(story.attrs['data-story-rendered'], 'true');
  assert(!('hidden' in story.attrs));
  assert.equal(feedNode.attrs['data-review-expires-at'], iso(now + 72 * hour));
  assert.match(story.html, /<blockquote class="story-quote">“Example”<\/blockquote>/);
  assert.match(story.html, /<details class="story-details">/);
  assert.match(story.html, /alt="Market &amp; tea"/);
  assert.match(story.html, /referrerpolicy="no-referrer"/);
  assert(story.html.includes('src="' + photo + '"'));
  assert(story.html.includes(SOURCE_URL.replaceAll('&', '&amp;')));
  const html = await res.text();
  assert(!html.includes(photo2));
  assert(!html.includes(avatar));
  assert(!feedNode.html.includes(photo));
});

test('archive candidate keys support written and rating-only exact revisions without publishing empty quotes', async () => {
  for (const comment of ['  Example', '  🗼', '', '   ']) {
    const review = { ...sample, comment };
    const archivePick = makeArchivePick(review);
    assert.equal(findPhotoPick([review], archivePick)?.review, review);
    if (comment.trim()) assert(findPick([review], archivePick));
    else {
      assert(archivePick.endsWith(':0:0'));
      assert.equal(findPick([review], archivePick), null);
      assert.equal(renderFeaturedReview(snapshot([review]), archivePick, key), '');
    }
    assert.equal(findPhotoPick([review, review], archivePick), null);
    assert.equal(findPhotoPick([{ ...review, author: 'Changed' }], archivePick), null);
    const { request } = fixture({ rows: [review] });
    const res = await request(candidates, { ...post, body: JSON.stringify({ pick: archivePick }) });
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).photos.map(item => item.key), expected.map(item => photoKey(review, item)));
  }
  assert.equal(findPhotoPick([sample], makeArchivePick(sample).replace(/:\d+:\d+$/, ':0:0')), null);
});

test('every archive page renders only its own explicitly approved, still-current photos', async () => {
  const rows = Array.from({ length: 14 }, (_, index) => ({
    ...sample, id: 'row-' + String(index).padStart(2, '0'), comment: index === 12 ? '' : 'Review ' + index,
  }));
  const included = [0, 7, 12];
  const entry = (review, photos = review.media.map(item => photoKey(review, item)).join(',')) =>
    ({ 'data-review-pick': makeArchivePick(review), 'data-review-photos': photos });
  const archiveSources = included.map(i => entry(rows[i]));
  archiveSources.push(entry(rows[3], 'approved-original'), entry(rows[9], photoKey(rows[10], rows[10].media[0])));
  for (const [i, selected] of included.entries()) {
    const { request, feedNode, sources } = pageFixture({ rows, archiveSources });
    const response = await request('/reviews.html?page=' + (i + 1));
    assert.equal(response.status, 200);
    assert.equal(feedNode.attrs['data-archive-photos-rendered'], 'true');
    assert(sources.removed);
    const revision = makeArchivePick(rows[selected]).split(':')[2];
    const html = feedNode.html;
    assert.equal(html.match(/data-archive-photos/g)?.length, 1);
    const card = html.match(/<article [\s\S]*?<\/article>/g).find(part => part.includes('data-archive-photos'));
    assert(card.includes('data-archive-revision="' + revision + '"'));
    assert(card.includes('aria-label="View 2 photos"'));
    assert(card.includes('<span>View 2 photos</span>'));
    assert.equal(card.split('<template>')[0].match(/<img /g).length, 1);
    assert(card.includes('<template><a class="guest-photo" href="' + photo2 + '"'));
    const noScript = card.match(/<noscript>(.*?)<\/noscript>/s)[1];
    assert(noScript.includes('href="' + photo2 + '"'));
    assert(noScript.includes('Photo 2 of 2'));
    assert(!noScript.includes('<img'));
    assert(card.includes('Market &amp; tea'));
    if (selected === 12) assert(card.includes('without a written review'));
  }
  const changed = rows.map((r, index) => index === 0 ? { ...r, comment: 'Edited' } :
    index === 7 ? { ...r, media: [{ ...r.media[0], label: 'Edited' }] } : r);
  changed.splice(12, 1);
  for (const page of [1, 2, 3]) {
    const { request, feedNode } = pageFixture({ rows: changed, archiveSources });
    await request('/reviews.html?page=' + page);
    assert.equal(feedNode.attrs['data-archive-photos-rendered'], 'true');
    assert.doesNotMatch(feedNode.html, /data-archive-photos|<img /);
  }
  for (const path of ['/', '/reviews.html?page=4']) {
    const { request, feedNode } = pageFixture({ rows, archiveSources });
    await request(path);
    assert.doesNotMatch(feedNode.html, /data-archive-photos|<img /);
    assert.equal(feedNode.attrs['data-archive-photos-rendered'], undefined);
  }
  const stale = pageFixture({ rows, archiveSources, time: now + 36 * hour + 1 });
  await stale.request('/reviews.html');
  assert(stale.feedNode.html.includes('Review 0'));
  assert.doesNotMatch(stale.feedNode.html, /data-archive-photos|<img /);
  const expired = pageFixture({ rows, archiveSources, time: now + 72 * hour });
  await expired.request('/reviews.html');
  assert.doesNotMatch(expired.feedNode.html, /data-archive-photos|<img /);
});

test('archive pages and invalid pagination do not repeat featured stories', async () => {
  const rows = [sample, ...Array.from({ length: 6 }, (_, i) => ({ ...sample, id: 'z' + i, comment: 'Page row ' + i }))];
  const { request, section, canonical, story } = pageFixture({ rows });
  const res = await request('/reviews.html?page=2');
  assert.equal(res.status, 200);
  assert.equal(canonical.attrs.href, origin + '/reviews.html?page=2');
  assert.equal(story.html, '');
  assert(section.removed);
  const html = await res.text();
  assert.match(html, /Reviews 7–7 of 7/);
  assert.match(html, /Page row 5/);
  assert.doesNotMatch(html, /story-quote|guest-media|Example/);
  for (const query of ['page=0', 'page=3', 'page=1&page=2']) {
    const invalid = await pageFixture({ rows }).request('/reviews.html?' + query);
    assert.equal(invalid.status, 404);
    assert.equal(invalid.headers.get('X-Robots-Tag'), 'noindex');
    assert.doesNotMatch(await invalid.text(), /Example|guest-media/);
  }
});

test('expired snapshot is unavailable to visitors, owner previews and archive pages', async () => {
  const { request } = pageFixture({ time: now + 72 * hour });
  assert.equal((await request(feed)).status, 503);
  assert.equal((await request(candidates, post)).status, 503);
  const res = await request('/reviews.html');
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /temporarily unavailable/);
  assert.doesNotMatch(html, /Example|guest-media|story-quote/);
  const archive = await request('/reviews.html?page=2');
  assert.equal(archive.status, 503);
  assert.equal(archive.headers.get('Retry-After'), '300');
  assert.equal(archive.headers.get('X-Robots-Tag'), 'noindex');
});

test('preview is not indexable, HEAD has no content and a disabled site bypasses the cache', async () => {
  const { request, calls } = pageFixture();
  const disabled = await request('/reviews.html', {}, { ...env, GOOGLE_REVIEWS_SITE_ENABLED: 'false' });
  assert.equal(await disabled.text(), '<main></main>');
  assert.deepEqual(calls, []);
  const preview = await request('https://tst-google-reviews.wild-glade-c11e.workers.dev/reviews.html');
  assert.equal(preview.status, 200);
  assert.equal(preview.headers.get('X-Robots-Tag'), 'noindex');
  const head = await request('/reviews.html', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
});
