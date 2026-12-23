import {test} from 'node:test';
import assert from 'node:assert/strict';
import {startPreview} from '../tools/private-preview.mjs';

async function open(t, options = {}) {
  const {url, close} = await startPreview({googleFetch:() => { throw new Error('Offline'); }, ...options});
  t.after(close);
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
  return (path, init) => fetch(url + path, init);
}

test('private preview uses approved markup, review scripts only and no external actions', async t => {
  const get = await open(t);
  for (const path of ['/', '/reviews.html']) {
    const response = await get(path);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('x-robots-tag'), /noindex/);
    assert.match(response.headers.get('content-security-policy'), /connect-src 'self'/);
    const html = await response.text();
    assert.doesNotMatch(html, /data-review-(?:sum|total)\b|total reviews|review-total\.js/i);
    assert.match(html, /data-google-review-count/);
    assert.match(html, /data-tripadvisor-review-count-label/);
    assert.equal(html.match(/class="source-meter"/g)?.length, 2);
    assert.match(html, /data-company-id="34862508"/);
    assert.doesNotMatch(html, /<a\b[^>]*\bhref="(?:http|\/\/|mailto:|tel:)/i);
    const scripts = [...html.matchAll(/<script\b[^>]*\bsrc="([^"?]+)/gi)].map(m => m[1]);
    assert.deepEqual(scripts, ['/preview-guard.js','/assets/google-reviews.js','/assets/tripadvisor-score.js','/assets/review-meters.js']);
    assert.equal(html.match(/<script\b/gi)?.length, scripts.length);
    for (const asset of [...scripts, '/assets/review-sources.css', '/assets/google-g.svg', '/assets/tripadvisor-ollie-trip-pine.png']) {
      const res = await get(asset);
      assert.equal(res.status, 200);
      await res.arrayBuffer();
    }
  }
});

test('private preview limits Google requests to the configured read-only public feed', async t => {
  let received;
  const snapshot = {sourceUrl:'https://www.google.com/maps/search/?api=1&query=Tokyo%20Signature%20Tours&query_place_id=ChIJg_xaZIlt5yoR4SWajdB3iJY'};
  const get = await open(t, {googleFetch:(url, args) => {
    received = {url, args};
    return Response.json(snapshot);
  }});
  assert.deepEqual(await (await get('/assets/google-reviews-config.json')).json(), {enabled:true, endpoint:'/api/google-reviews'});
  const data = await get('/api/google-reviews', {headers:{Authorization:'never-forward', Cookie:'not-for-google'}});
  assert.deepEqual(await data.json(), snapshot);
  assert.equal(received.url, 'https://tst-google-reviews.wild-glade-c11e.workers.dev/api/google-reviews');
  assert.equal(received.args.method, 'GET');
  assert.equal(received.args.redirect, 'error');
  assert.deepEqual(received.args.headers, {Accept:'application/json'});
  snapshot.sourceUrl = 'https://example.com/';
  assert.equal((await get('/api/google-reviews')).status, 503);
});

test('private preview denies unrelated files, external origins, unauthorised methods and missing data', async t => {
  const get = await open(t);
  for (const path of ['/assets/analytics.js','/assets/../worker/google-reviews.mjs','/wrangler.jsonc','/.env','/api/google-reviews?target=remote','/api/tripadvisor-score?id=1']) {
    assert.equal((await get(path)).status, 404);
  }
  assert.equal((await get('/api/google-reviews', {headers:{Origin:'https://example.org'}})).status, 403);
  assert.equal((await get('/api/tripadvisor-score', {method:'POST'})).status, 405);
  for (const path of ['/api/google-reviews','/api/tripadvisor-score']) {
    const response = await get(path);
    assert.equal(response.status, 503);
    assert.equal(await response.json(), null);
  }
});

test('private preview forwards only browser origin metadata to the injected provider and drops its error bodies', async t => {
  let request, ok = true;
  const get = await open(t, {tripadvisor:async req => {
    request = req;
    return ok ? Response.json({id:'34862508', count:12}) : new Response('internal details', {status:500});
  }});
  const result = await get('/api/tripadvisor-score', {headers:{Cookie:'not-for-provider', Authorization:'private','Sec-Fetch-Site':'same-origin'}});
  assert.deepEqual(await result.json(), {id:'34862508', count:12});
  assert.equal(request.headers.get('sec-fetch-site'),'same-origin');
  assert.equal(request.headers.has('authorization'),false);
  assert.equal(request.headers.has('cookie'),false);
  ok = false;
  const error = await get('/api/tripadvisor-score');
  assert.equal(error.status, 503);
  assert.equal(await error.json(), null);
});
