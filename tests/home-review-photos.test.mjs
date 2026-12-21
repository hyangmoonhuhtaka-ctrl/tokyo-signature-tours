import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SOURCE_URL } from '../lib/google-reviews.mjs';
import { readHomePhotoOverrides, renderReviewFeed } from '../lib/review-html.mjs';
import { reviewKey, stablePhotoKey } from '../lib/story-keys.mjs';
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

// Exercise streaming parser callbacks for complete and incomplete origin pages.
function registryParser(records, containers = 1, closed = true) {
  return class {
    handlers = new Map();
    on(selector, handler) { this.handlers.set(selector, handler); return this; }
    transform(response) {
      for (let i = 0; i < containers; i++) {
        this.handlers.get('#review-photo-overrides').element({onEndTag:cb => {if (closed) cb();}});
        for (const record of records) {
          this.handlers.get('#review-photo-overrides [data-photo-review]').element({getAttribute:name => record[name] ?? null});
        }
      }
      return response;
    }
  };
}
function record(row, photos) {
  return {'data-photo-review':reviewKey(row), 'data-photo-selection':photos.map(item => stablePhotoKey(row,item)).join(',')};
}
function fixture({registry = () => html('registry'), data = snapshot(), selections = [], time = now, expired = false} = {}) {
  const requests = [];
  const worker = createWorker({redis:{command:async () => JSON.stringify(data)}, now:() => time,
    fetchImpl:async request => {
      requests.push(request);
      if (expired && new URL(request.url).origin === pages) return new Response('error code: 526', {status:526});
      return new URL(request.url).pathname === '/reviews.html' ? registry() : html('origin');
    },
    readHomeOverrides:(response, candidates) => readHomePhotoOverrides(response, candidates, registryParser(selections)),
    rewritePage:(origin, model, {homeOverrides}) => html(renderReviewFeed(model, new Map(), homeOverrides)),
  });
  return {requests, get:async (path, method = 'GET') => worker.fetch(new Request(new URL(path,site), {
    method, headers:{Cookie:'fixture', Authorization:'Bearer fixture'},
  }), {GOOGLE_REVIEWS_SITE_ENABLED:'true'})};
}

for (const expired of [false,true]) test(`both home paths render only the newest three with current selections on ${expired ? 'the fallback mirror' : 'Pages'}`, async () => {
  const selections = [record(rows[0],[]), record(rows[1],[rows[1].media[2]]), record(rows[3],[])];
  const {get,requests} = fixture({selections,expired});
  for (const path of ['/', '/index.html?utm_source=fixture']) {
    const response = await get(path);
    assert.equal(response.status,200);
    const body = await response.text();
    assert.equal(body.match(/class="tst-google-review-card"/g).length,3);
    assert.equal(body.match(/<img /g).length,2);
    assert.equal(body.match(/data-photo-key=/g).length,3);
    assert(body.includes(rows[1].media[2].url));
    assert(body.includes(rows[2].media[0].url) && body.includes(rows[2].media[1].url));
    assert(!body.includes(rows[0].media[0].url) && !body.includes(rows[1].media[0].url) && !body.includes(rows[3].media[0].url));
    assert(body.includes('Link to this review') && body.includes('Review 0'));
    const request = requests.at(-1);
    assert.equal(request.url, (expired ? 'https://tokyo-signature-tours.vercel.app' : pages) + '/reviews.html');
    assert.equal(request.cache,'no-store');
    assert.equal(request.redirect,'manual');
    assert(!request.headers.has('Cookie') && !request.headers.has('Authorization'));
  }
  selections.push(record(rows[2],[]));
  assert(!(await (await get('/')).text()).includes(rows[2].media[0].url));
});

test('missing, duplicated or truncated registries fail closed while an empty registry is valid', async () => {
  for (const [containers,closed] of [[0,true],[2,true],[1,false]]) {
    assert.equal(await readHomePhotoOverrides(html(''),rows,registryParser([],containers,closed)),null);
  }
  const empty = await readHomePhotoOverrides(html(''),rows,registryParser([]));
  assert.equal(empty.size,0);
  const records = [record(rows[0],rows[0].media), record(rows[0],[]), record(rows[3],rows[3].media)];
  const scoped = await readHomePhotoOverrides(html(''),rows.slice(0,3),registryParser(records));
  assert.deepEqual([...scoped.keys()],[reviewKey(rows[0])]);
  assert.equal(scoped.get(reviewKey(rows[0])).size,0);
  for (const registry of [() => {throw Error('unavailable');}, () => new Response('',{status:502}), () => Response.json({})]) {
    const {get} = fixture({registry});
    const body = await (await get('/')).text();
    assert(!body.includes('data-photo-key'));
    assert(body.includes('Review 0') && body.includes('Link to this review'));
  }
});

test('registry requests are limited to home GETs with fresh, captured photo candidates in the newest three', async () => {
  for (const [path, method, options] of [
    ['/about.html','GET',{}], ['/','HEAD',{}], ['/','GET',{time:now + 37*3600000}],
    ['/','GET',{data:snapshot(rows.map((r,i) => i<3 ? {...r,media:[]} : r))}],
  ]) {
    const {get, requests} = fixture(options);
    await get(path,method);
    assert.equal(requests.length,1);
  }
});
