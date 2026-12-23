import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWorker } from '../worker/google-reviews.mjs';

const apex = 'https://tokyosignaturetours.com';
const www = 'https://www.tokyosignaturetours.com';
const pages = 'https://origin.tokyosignaturetours.com';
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
      const code = origin === mirror ? backup : status;
      if (code instanceof Error) throw code;
      const headers = {
        'Content-Type': 'text/html', 'Set-Cookie': 'fixture=yes',
        ...(code >= 300 && code < 400 ? { Location: 'https://example.test/' } : {}),
      };
      return new Response(req.method === 'HEAD' ? null : origin, { status: code, headers });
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

const documents = ['/', '/index.html', '/tours.html', '/reviews.html',
  '/private-tokyo-tour-guide.html', '/about.html', '/contact.html', '/faq.html',
  '/first-day-in-tokyo-private-tour.html', '/private-tokyo-tours-for-seniors.html'];
const otherDocuments = ['/terms.html', '/terms-ja.html', '/privacy.html', '/privacy-ja.html',
  '/legal.html', '/legal-ja.html', '/booking-success.html'];
const assets = ['/assets/getyourguide-approved-supplier.png', '/assets/site-footer.css',
  '/assets/analytics.js', '/images/tokyo/sensoji-480.webp', '/robots.txt', '/sitemap.xml',
  '/favicon.ico', '/llms.txt', '/assets/google-reviews-config.json'];

function assertStaticCalls(calls, path, expected) {
  assert.deepEqual(calls.map(r => r.url), expected.map(host => host + path));
  for (const request of calls) {
    assert.equal(request.redirect, 'manual');
    for (const key of ['Cookie', 'Authorization', 'Referer', 'X-Forwarded-For', 'If-None-Match']) {
      assert.equal(request.headers.has(key), false, key);
    }
  }
}

test('both public hosts use only the dedicated HTTPS origin for healthy static content', async () => {
  for (const host of [apex, www]) for (const path of [...documents, ...otherDocuments, ...assets]) {
    const {get, calls} = fixture(200);
    const res = await get(host + path + '?v=fixture&session_id=fixture&email=private');
    assert.equal(res.status, 200);
    assert.equal(await res.text(), pages);
    assert.equal(res.headers.get('Set-Cookie'), null);
    assertStaticCalls(calls, path, [pages]);
  }
});

test('526 on public documents uses the fixed mirror and preserves normal rendering', async () => {
  for (const host of [apex, www]) for (const path of documents) {
    const {get, calls} = fixture();
    const res = await get(host + path + '?email=private&v=secret');
    assert.equal(res.status, 200);
    assert.equal(await res.text(), mirror);
    assert.equal(res.headers.get('Is-Preview'), 'false');
    assertStaticCalls(calls, path, [pages, mirror]);
    assert.deepEqual([...calls[1].headers], [['accept', 'text/html']]);
    assert.equal(calls[1].redirect, 'manual');
  }
});

test('assets bypass stale cache without passing revision, session or caller data', async () => {
  for (const path of [...otherDocuments, ...assets]) {
    const {get, calls} = fixture();
    const res = await get(apex + path + '?v=928b7a7c589a&session_id=fixture&v=secret');
    assert.equal(await res.text(), mirror);
    assert.equal(res.headers.get('Set-Cookie'), null);
    assertStaticCalls(calls, path, [pages, mirror]);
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
    assertStaticCalls(calls, path, [pages]);
  }
  const {get, calls} = fixture();
  assert.equal((await get(apex + '/api/google-reviews')).status, 503);
  assert.equal((await get('https://example.test/')).status, 404);
  assert.equal(calls.length, 0);
});

test('transport exceptions, 5xx and redirects use the mirror for public files only', async () => {
  for (const code of [new TypeError('network failure'), 500, 502, 503, 504, 525, 526, 530, 301, 302, 307, 308]) {
    for (const path of ['/', '/reviews.html', '/legal-ja.html', '/assets/site-footer.css', '/images/test.webp']) {
      const {get, calls} = fixture(code);
      const res = await get(apex + path + '?source=fixture');
      assert.equal(res.status, 200);
      assert.equal(await res.text(), mirror);
      assert.equal(res.headers.has('Location'), false);
      assertStaticCalls(calls, path, [pages, mirror]);
    }
    for (const path of ['/.well-known/acme-challenge/abc123', '/api/private', '/unspecified.html']) {
      const {get, calls} = fixture(code);
      await get(apex + path);
      assertStaticCalls(calls, path, [pages]);
    }
  }
});

test('404 uses the mirror for known documents only, and 403 always passes through', async () => {
  for (const code of [403, 404]) for (const path of [...documents, ...otherDocuments, '/assets/missing.css',
      '/images/missing.webp', '/missing.html', '/api/private', '/.well-known/acme-challenge/abc123']) {
    const {get, calls} = fixture(code);
    const res = await get(apex + path);
    const fallback = code === 404 && (documents.includes(path) || otherDocuments.includes(path));
    assert.equal(res.status, fallback ? 200 : code, path);
    assertStaticCalls(calls, path, fallback ? [pages, mirror] : [pages]);
  }
});

test('preview always uses Vercel directly and never retries against Pages', async () => {
  for (const code of [200, 526]) {
    const {get, calls} = fixture(200, code);
    const res = await get(preview + '/');
    assert.equal(res.status, code);
    if (code === 200) assert.equal(res.headers.get('Is-Preview'), 'true');
    assertStaticCalls(calls, '/', [mirror]);
  }
});

test('a mirror redirect or network error returns 502 without exposing a redirect target', async () => {
  for (const failure of [301, 302, 307, 308, new TypeError('network failure')]) {
    const {get, calls} = fixture(526, failure);
    const res = await get(apex + '/');
    assert.equal(res.status, 502);
    assert.equal(res.headers.has('Location'), false);
    assertStaticCalls(calls, '/', [pages, mirror]);
  }
});

test('extensionless document aliases remain on the public host and retain query parameters', async () => {
  for (const host of [apex, www]) for (const path of ['/tours', '/reviews/', '/privacy-ja', '/contact',
      '/first-day-in-tokyo-private-tour', '/first-day-in-tokyo-private-tour/',
      '/private-tokyo-tours-for-seniors', '/private-tokyo-tours-for-seniors/']) {
    const {get, calls} = fixture(200);
    const res = await get(host + path + '?page=2');
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('Location'), path.replace(/\/$/, '') + '.html?page=2');
    assert.equal(calls.length, 0);
  }
});
