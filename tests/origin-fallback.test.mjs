import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWorker } from '../worker/google-reviews.mjs';

const apex = 'https://tokyosignaturetours.com';
const www = 'https://www.tokyosignaturetours.com';
const preview = 'https://tst-google-reviews.wild-glade-c11e.workers.dev';
const mirror = 'https://tokyo-signature-tours.vercel.app';
const env = { GOOGLE_REVIEWS_SITE_ENABLED: 'true' };
function fixture(status = 526, backup = 200) {
  const calls = [];
  const worker = createWorker({
    redis: { command: async () => null },
    fetchImpl: async req => {
      calls.push(req);
      const origin = new URL(req.url).origin;
      const isMirror = origin === mirror;
      const headers = {
        'Content-Type': 'text/html', 'Set-Cookie': 'fixture=yes',
        ...(isMirror && backup === 302 ? { Location: 'https://example.test/' } : {}),
      };
      return new Response(req.method === 'HEAD' ? null : origin, { status: isMirror ? backup : status, headers });
    },
    rewritePage: (res, _model, opts) => new Response(res.body, {
      headers: { 'Is-Preview': String(opts.preview) },
    }),
  });
  const get = (url, method = 'GET') => worker.fetch(new Request(url, {
    method, headers: {
      Cookie: 'fixture=yes', Authorization: 'Bearer fixture', Referer: apex + '/private',
      'X-Forwarded-For': '192.0.2.10', 'If-None-Match': 'old',
    },
  }), env);
  return { get, calls };
}

test('526 on public documents uses the fixed mirror and preserves normal rendering', async () => {
  for (const host of [apex, www]) for (const path of ['/', '/index.html', '/tours.html', '/reviews.html',
      '/private-tokyo-tour-guide.html', '/about.html', '/contact.html', '/faq.html']) {
    const {get, calls} = fixture();
    const res = await get(host + path + '?email=private&v=secret');
    assert.equal(res.status, 200);
    assert.equal(await res.text(), mirror);
    assert.equal(res.headers.get('Is-Preview'), 'false');
    assert.deepEqual(calls.map(r => r.url), [host + path, mirror + path]);
    assert.deepEqual([...calls[1].headers], [['accept', 'text/html']]);
    assert.equal(calls[1].redirect, 'manual');
  }
});

test('assets bypass stale cache without passing revision, session or caller data', async () => {
  for (const path of ['/assets/getyourguide-approved-supplier.png', '/assets/site-footer.css',
      '/assets/analytics.js', '/images/tokyo/sensoji-480.webp', '/robots.txt', '/sitemap.xml',
      '/terms-ja.html', '/privacy.html', '/legal.html', '/booking-success.html', '/llms.txt']) {
    const {get, calls} = fixture();
    const res = await get(apex + path + '?v=928b7a7c589a&session_id=fixture&v=secret');
    assert.equal(await res.text(), mirror);
    assert.equal(res.headers.get('Set-Cookie'), null);
    assert.equal(calls.length, 2);
    assert.equal(calls[1].url, mirror + path);
    assert.equal(calls[1].cache, 'no-store');
    assert.deepEqual([...calls[1].headers], [['accept', '*/*']]);
  }
});

test('HEAD stays bodyless and writes never reach the mirror', async () => {
  const {get, calls} = fixture();
  for (const path of ['/', '/images/test.webp']) {
    const res = await get(apex + path, 'HEAD');
    assert.equal(res.status, 200);
    assert.equal(res.body, null);
    assert.equal(calls.at(-1).method, path === '/' ? 'GET' : 'HEAD');
  }
  assert.equal((await get(apex + '/', 'POST')).status, 405);
  assert.equal(calls.length, 4);
});

test('ACME challenge, private API and unknown locations do not use a mirror', async () => {
  for (const path of ['/.well-known/acme-challenge/abc123', '/unspecified.html', '/api/private', '//example.test/']) {
    const {get, calls} = fixture();
    const res = await get(apex + path);
    assert.equal(res.status, 526);
    assert.deepEqual(calls.map(r => r.url), [apex + path]);
  }
  const {get, calls} = fixture();
  assert.equal((await get(apex + '/api/google-reviews')).status, 503);
  assert.equal((await get('https://example.test/')).status, 404);
  assert.equal(calls.length, 0);
});

test('a healthy primary, other errors and preview do not trigger extra requests', async () => {
  for (const status of [200, 301, 403, 404, 500, 502, 525]) {
    const {get, calls} = fixture(status);
    const res = await get(apex + '/');
    assert.equal(res.status, status);
    assert.deepEqual(calls.map(r => r.url), [apex + '/']);
  }
  const {get, calls} = fixture(526, 526);
  assert.equal((await get(preview + '/')).status, 526);
  assert.deepEqual(calls.map(r => r.url), [mirror + '/']);
});

test('a mirror redirect cannot take the visitor away from the public domain', async () => {
  const {get, calls} = fixture(526, 302);
  const res = await get(apex + '/');
  assert.equal(res.status, 502);
  assert.equal(res.headers.has('Location'), false);
  assert.equal(calls.length, 2);
});

test('extensionless document aliases remain on the public host and retain query parameters', async () => {
  for (const path of ['/tours', '/reviews/', '/privacy-ja', '/contact']) {
    const {get, calls} = fixture();
    const res = await get(apex + path + '?page=2');
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('Location'), path.replace(/\/$/, '') + '.html?page=2');
    assert.equal(calls.length, 1);
  }
});
