import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SOURCE_URL } from '../lib/google-reviews.mjs';
import { renderReviewFeed, rewriteReviewPage } from '../lib/review-html.mjs';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createWorker } from '../worker/google-reviews.mjs';

const now = Date.parse('2026-12-09T01:00:00Z');
const iso = ms => new Date(ms).toISOString();
const site = 'https://tokyosignaturetours.com';
const pages = 'https://origin.tokyosignaturetours.com';
const rows = Array.from({length:4}, (_, i) => ({
  id:'home-row-' + i, author:'Guest ' + i, rating:5, comment:'Review ' + i,
  createdAt:iso(now - (i + 1) * 1000), updatedAt:iso(now - (i + 1) * 1000),
  media:Array.from({length:3}, (_, j) => ({url:'https://lh3.googleusercontent.com/p/home-' + i + '-' + j,
    label:'Guest photo', approved:j < 2})),
}));
function snapshot(reviews = rows) {
  const items = reviews.flatMap(review => review.media);
  return {version:1, sourceUrl:SOURCE_URL, fetchedAt:iso(now), expiresAt:iso(now + 72*3600000), count:reviews.length,
    rating:5, reviews, photoAudit:{pages:1, sourceItems:items.length, eligiblePhotos:items.length,
      approvedPhotos:items.filter(item => item.approved).length, rightsCapturedAt:iso(now),
      excluded:{video:0, anonymous:0, avatar:0, duplicate:0, invalid:0}}};
}
const html = content => new Response(content, {headers:{'Content-Type':'text/html; charset=utf-8'}});

const hour = 3600000;
const makeNode = () => ({
  attrs: {}, textContent: '', dataset: {},
  setAttribute(key, value) { this.attrs[key] = value; },
  getAttribute(key) { return this.attrs[key]; },
  removeAttribute(key) { delete this.attrs[key]; },
  remove() { this.removed = true; },
  setInnerContent(content) { this.textContent = content; },
});

// Exercise the actual Worker callbacks with the old and new review markers.
async function visit(path, { fallback = false, time = now } = {}) {
  const markers = {
    body: 'body', score: '[data-google-rating-score]', count: '[data-google-review-count-label]',
    link: '[data-google-review-link]', status: '[data-google-review-status]', feed: '[data-google-review-feed]',
    note: '[data-google-review-checked], [data-google-review-check-note]',
  };
  const nodes = Object.fromEntries(Object.keys(markers).map(key => [key, makeNode()]));
  const requests = [], reads = [];
  class Parser {
    on(selector, handler) {
      for (const [key, match] of Object.entries(markers)) if (selector === match) handler.element(nodes[key]);
      return this;
    }
    transform(response) { return response; }
  }
  const worker = createWorker({
    redis: { command: async args => { reads.push(args[0]); return JSON.stringify(snapshot()); } },
    now: () => time,
    fetchImpl: async req => {
      requests.push(req);
      if (fallback && new URL(req.url).origin === pages) return new Response('', {status:526});
      return html('origin');
    },
    rewritePage: (origin, model, opts) => {
      if (!model.isReviews) assert.equal(renderReviewFeed(model), '');
      return rewriteReviewPage(origin, model, {...opts, HTMLRewriterImpl:Parser});
    },
  });
  const response = await worker.fetch(new Request(new URL(path,site), {
    headers:{Cookie:'fixture', Authorization:'Bearer fixture'},
  }), {GOOGLE_REVIEWS_SITE_ENABLED:'true'});
  assert.equal(response.status, 200);
  return { nodes, requests, reads };
}

for (const fallback of [false, true]) test('home renders a rating without cards or a photo registry request on ' +
    (fallback ? 'the fallback mirror' : 'Pages'), async () => {
  for (const path of ['/', '/index.html?utm_source=fixture']) {
    const { nodes, requests, reads } = await visit(path, { fallback });
    assert.equal(requests.length, fallback ? 2 : 1);
    assert.deepEqual(reads, ['GET']);
    for (const req of requests) {
      assert.equal(new URL(req.url).pathname, path.split('?')[0]);
      assert.equal(req.cache, 'no-store');
      assert(!req.headers.has('Cookie') && !req.headers.has('Authorization'));
    }
    assert.equal(nodes.feed.removed, true);
    assert.equal(nodes.note.removed, true);
    assert.equal(nodes.score.textContent, '5.0');
    assert.equal(nodes.count.textContent, '4 reviews');
    assert.equal(nodes.link.attrs.href, SOURCE_URL);
    assert.equal(nodes.link.attrs['aria-label'], 'Rated 5.0 on Google with 4 reviews. View reviews on Google Maps.');
    assert.equal(nodes.status.attrs.hidden, '');
    assert.equal(nodes.status.textContent, '');
    assert.equal(nodes.body.attrs['data-review-fetched-at'], iso(now));
    assert.equal(nodes.body.attrs['data-review-expires-at'], iso(now + 72 * hour));
  }
});

test('FAQ skips the review cache, archive retains dated reviews, photos and warnings', async () => {
  assert.deepEqual((await visit('/faq.html')).reads, []);
  const { nodes } = await visit('/reviews.html');
  assert.match(nodes.feed.textContent, /Latest guest reviews/);
  assert.match(nodes.feed.textContent, /Published 9 Dec 2026/);
  assert.match(nodes.feed.textContent, /Link to this review/);
  assert.match(nodes.feed.textContent, /data-photo-key=/);
  const stale = (await visit('/reviews.html', {time: now + 37 * hour})).nodes;
  assert.match(stale.status.textContent, /delayed/);
  assert.doesNotMatch(stale.status.textContent, /2026/);
  assert.doesNotMatch(stale.feed.textContent, /data-photo-key=/);
  const expired = (await visit('/', {time: now + 72 * hour})).nodes;
  assert.equal(expired.score.textContent, '—');
  assert.match(expired.status.textContent, /Please check Google/);
});

const client = readFileSync(new URL('../assets/google-reviews.js', import.meta.url), 'utf8');
async function openHome(hash, server = false) {
  const location = new URL(site + hash);
  const requests = [], redirects = [], timers = [];
  const marker = server ? { dataset: { reviewFetchedAt: iso(now), reviewExpiresAt: iso(now + 72*hour) } } : null;
  const link = makeNode(), status = makeNode(), score = makeNode(), asOf = makeNode();
  if (server) score.textContent = '5.0';
  asOf.closest = selector => selector === '[data-google-review-link]' ? link : null;
  link.querySelector = selector => selector === '[data-google-rating-score]' ? score : null;
  link.setAttribute('href', SOURCE_URL);
  const nodes = new Map([['[data-review-rendered="true"]', marker], ['[data-google-review-link]', link],
    ['[data-source-date]', asOf],
    ['[data-google-rating-score]', score], ['[data-google-review-status]', status]]);
  location.replace = href => redirects.push(href);
  const window = {
    location, addEventListener() {}, clearTimeout() {}, setTimeout(fn, delay) { timers.push({fn, delay}); },
    async fetch(url) {
      requests.push(url);
      return Response.json(requests.length === 1 ? {enabled:true, endpoint:site + '/api/google-reviews'} : snapshot());
    },
  };
  const document = {
    readyState:'complete', addEventListener() {}, getElementById() { return null; },
    querySelector(selector) { return nodes.get(selector); },
    querySelectorAll(selector) { return nodes.has(selector) ? [nodes.get(selector)] : []; },
  };
  runInNewContext(client, {window, document, URL, AbortController, TextDecoder, Date:class extends Date { static now() { return now; } }});
  await new Promise(resolve => setImmediate(resolve));
  return { requests, redirects, timers, link, score, status, asOf };
}

test('the source link dates both edge and browser ratings and removes the date on expiry', async () => {
  for (const server of [true, false]) {
    const {link, asOf, timers} = await openHome('', server);
    assert.equal(asOf.textContent, 'As of 9 Dec 2026');
    assert.equal(asOf.dateTime, iso(now));
    assert.equal(link.attrs['data-dated'], '');
    timers.find(timer => timer.delay === 72 * hour).fn();
    assert.equal(asOf.textContent, '');
    assert.equal(link.attrs['data-dated'], undefined);
  }
});

test('home bookmarks route to the archive and reject malformed review keys', async () => {
  const key = 'a'.repeat(64);
  for (const hash of ['#testimonials', '#google-review-feed']) {
    assert.deepEqual((await openHome(hash)).redirects, ['/reviews.html#google-review-feed']);
  }
  assert.deepEqual((await openHome('#review-' + key)).redirects, ['/reviews.html?review=' + key]);
  assert.deepEqual((await openHome('#review-' + key + 'abc')).redirects, []);
});

test('home reuses the server summary until refresh and hydrates a static fallback without cards', async () => {
  for (const server of [true, false]) {
    const { requests, redirects, timers, link, score, status } = await openHome('#booking', server);
    assert.deepEqual(redirects, []);
    if (server) {
      assert.deepEqual(requests, ['/assets/google-reviews-config.json']);
      await timers.find(timer => timer.delay === hour).fn();
    }
    assert.deepEqual(requests, ['/assets/google-reviews-config.json', site + '/api/google-reviews']);
    assert.equal(score.textContent, '5.0');
    assert.equal(link.attrs['aria-label'], 'Rated 5.0 on Google with 4 reviews. View reviews on Google Maps.');
    assert.equal(status.textContent, '');
    assert.equal(status.hidden, true);
  }
});
