import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { SOURCE_URL } from '../lib/google-reviews.mjs';

const js = readFileSync(new URL('../assets/google-reviews.js', import.meta.url), 'utf8');
const site = 'https://tokyosignaturetours.com';
const settings = '/assets/google-reviews-config.json';
const endpoint = 'https://tst-google-reviews.wild-glade-c11e.workers.dev/api/google-reviews';
const enabled = { enabled:true, endpoint };
const hour = 3600000;
const retry = 5 * 60 * 1000;
const start = Date.parse('2026-12-20T00:17:00.000Z');
const iso = time => new Date(time).toISOString();
const settle = () => new Promise(resolve => setImmediate(resolve));

function snapshot(count, at = start) {
  const reviews = Array.from({ length:count }, (_, id) => ({
    id:String(id), author:'Guest', comment:'', rating:5,
    createdAt:iso(start - 10000), updatedAt:iso(start - 10000)
  }));
  return { version:1, count, reviews, sourceUrl:SOURCE_URL, rating:5,
    fetchedAt:iso(at), expiresAt:iso(at + 72 * hour) };
}

// No real network calls. Frozen tabs can skip any number of timer deadlines.
async function visit({ origin = site, config = [enabled], server = false, archive = false, path = '/' } = {}) {
  let now = start, timerId = 0, reloads = 0;
  const timers = new Map(), handlers = new Map(), requests = [];
  const controls = { next:snapshot(2) };
  const node = (textContent = '') => ({
    textContent, attrs:{}, dataset:{},
    getAttribute(name) { return this.attrs[name]; },
    setAttribute(name, value) { this.attrs[name] = value; },
    removeAttribute(name) { delete this.attrs[name]; }
  });
  const link = node(), score = node(server ? '5.0' : '—'), count = node(server ? '1' : '—');
  const date = node(), status = node(), marker = node();
  link.setAttribute('href', SOURCE_URL);
  link.querySelector = key => key === '[data-google-rating-score]' ? score : null;
  date.closest = key => key === '[data-google-review-link]' ? link : null;
  marker.dataset = {reviewFetchedAt:iso(start), reviewExpiresAt:iso(start + 72 * hour)};
  const nodes = new Map([
    ['[data-google-review-link]',link], ['[data-source-date]',date],
    ['[data-google-rating-score]',score], ['[data-google-review-count]',count],
    ['[data-google-review-status]',status]
  ]);
  if (server) nodes.set('[data-review-rendered="true"]', marker);
  if (archive) nodes.set('[data-google-review-feed][data-review-photo-policy="snapshot"]', marker);
  function addEventListener(type, fn) {
    if (!handlers.has(type)) handlers.set(type, []);
    handlers.get(type).push(fn);
  }
  const document = {
    visibilityState:'visible', readyState:'complete', addEventListener,
    getElementById() { return null; },
    querySelector:key => nodes.get(key),
    querySelectorAll:key => nodes.has(key) ? [nodes.get(key)] : [],
    createElement(tag) {
      assert.equal(tag, 'template');
      const {fetchedAt, expiresAt} = controls.next;
      const feed = {dataset:{reviewRendered:'true', reviewStatusCode:'200',
        reviewFetchedAt:fetchedAt, reviewExpiresAt:expiresAt}};
      return {content:{querySelector:() => feed, querySelectorAll:() => []}};
    }
  };
  const location = new URL(archive ? '/reviews.html' : path, origin);
  location.reload = () => reloads++;
  const window = {
    location, addEventListener,
    setTimeout(fn, delay) { timers.set(++timerId,{fn,delay}); return timerId; },
    clearTimeout(id) { timers.delete(id); },
    async fetch(url, init) {
      requests.push({url,init});
      const data = url === settings ? config.length > 1 ? config.shift() : config[0] : controls.next;
      if (data instanceof Error) throw data;
      if (url === '/reviews.html') return new Response('archive', {headers:{'content-type':'text/html'}});
      return Response.json(data);
    }
  };
  runInNewContext(js, {window, document, URL, AbortController, TextDecoder,
    Date:class extends Date { static now() {return now;} }});
  await settle();
  return {
    controls, link, count, score, date, status, handlers, requests,
    reloads:() => reloads, urls:() => requests.map(r => r.url),
    skip:ms => { now += ms; },
    fire(type, event = {}) {
      for (const fn of handlers.get(type) || []) fn(event);
      return settle();
    },
    async tick(delay) {
      const scheduled = [...timers].filter(([,job]) => job.delay === delay);
      assert.equal(scheduled.length, 1, 'one timer for ' + delay);
      const [id,job] = scheduled[0];
      timers.delete(id);
      now += delay;
      await job.fn();
      await settle();
    }
  };
}

test('all summary pages show the current edge score without fetching the archive on load', async () => {
  for (const path of ['/', '/about.html', '/contact.html', '/private-tokyo-tour-guide.html', '/tours.html']) {
    const v = await visit({server:true, path});
    assert.deepEqual(v.urls(), [settings], path);
    assert.equal(v.count.textContent,'1');
    assert.equal(v.date.dateTime,iso(start));
    v.controls.next=snapshot(3,start+hour);
    await v.tick(hour);
    assert.equal(v.count.textContent,'3');
  }
});

test('config failure retains edge numbers and retries without duplicating handlers', async () => {
  const v = await visit({ server:true, config:[new Error('offline'), new Error('offline'), enabled] });
  assert.equal(v.count.textContent, '1');
  await v.tick(retry);
  assert.equal(v.date.dateTime, iso(start));
  await v.tick(retry);
  assert.deepEqual(v.urls(), [settings, settings, settings, endpoint]);
  assert.equal(v.count.textContent, '2');
  for (const type of ['hashchange','visibilitychange','pageshow','online']) {
    assert.equal(v.handlers.get(type).length, 1, type);
  }
});

test('online retries early, then an explicitly disabled config remains disabled', async () => {
  const v = await visit({server:true, config:[new Error('offline'), {...enabled,enabled:false}]});
  await v.fire('online');
  await v.fire('online');
  v.skip(73 * hour);
  await v.fire('pageshow', {persisted:true});
  await v.fire('visibilitychange');
  assert.deepEqual(v.urls(), [settings, settings]);
  assert.equal(v.link.attrs['data-dated'], undefined);
  assert.equal(v.count.textContent, '—');
});

test('overnight tab and bfcache restore update numeric counts without waiting for expiry', async () => {
  const v = await visit();
  assert.equal(v.count.textContent, '2');
  await v.fire('pageshow', {persisted:false});
  assert.deepEqual(v.urls(), [settings,endpoint]);
  v.controls.next = snapshot(3, start + 24 * hour);
  v.skip(23 * hour);
  await v.tick(hour);
  assert.equal(v.count.textContent, '3');
  assert.equal(v.date.dateTime, iso(start + 24 * hour));
  assert.equal(v.link.attrs['data-source-until'], iso(start + 96 * hour));
  v.controls.next = snapshot(1, start + 24 * hour + 1000);
  v.skip(1000);
  await v.fire('pageshow', {persisted:true});
  assert.equal(v.count.textContent, '1');
  assert.deepEqual(v.urls(), [settings,endpoint,endpoint,endpoint]);
});

test('stale data survives a transient outage but is cleared synchronously at 72 hours and recovers', async () => {
  const v = await visit();
  v.controls.next = new Error('offline');
  v.skip(37 * hour);
  await v.fire('visibilitychange');
  assert.equal(v.count.textContent, '2');
  assert.match(v.status.textContent, /delayed/);
  v.skip(35 * hour);
  const restored = v.fire('pageshow',{persisted:true});
  assert.equal(v.link.attrs['data-source-until'], undefined);
  assert.equal(v.link.attrs['data-dated'], undefined);
  assert.equal(v.count.textContent, '—');
  await restored;
  v.controls.next = snapshot(4, start + 72 * hour);
  await v.tick(hour);
  assert.equal(v.count.textContent, '4');
  assert.equal(v.score.textContent, '5.0');
  assert.equal(v.status.textContent, '');
});

test('snapshot photo pages revalidate the HTML directly on restore without a JSON download', async () => {
  const v = await visit({server:true, archive:true});
  await v.fire('pageshow',{persisted:true});
  assert.equal(v.reloads(),0);
  v.skip(24 * hour);
  v.controls.next = snapshot(3, start + 24 * hour);
  await v.fire('visibilitychange');
  assert.deepEqual(v.urls(),['/reviews.html','/reviews.html']);
  assert.equal(v.reloads(),1);
});

test('only a same-origin loopback proxy at the exact path is eligible for HTTP', async () => {
  const path = '/api/google-reviews';
  for (const origin of ['http://127.0.0.1:8080','http://localhost:8812','http://[::1]:5000']) {
    const v = await visit({origin, config:[{enabled:true,endpoint:path}]});
    assert.deepEqual(v.urls(), [settings,origin + path]);
    assert.equal(v.requests[1].init.credentials,'omit');
    assert.equal(v.requests[1].init.redirect,'error');
    assert.equal(v.count.textContent,'2');
  }
  const loopback = 'http://127.0.0.1:8080';
  for (const [origin, url] of [
    [site,loopback + path], ['http://preview.test',path], [loopback,'http://localhost:8080' + path],
    [loopback,'http://127.0.0.1:8081' + path], [loopback,path + '-sync'], [loopback,path + '?x=1'],
    [loopback,path + '#extra'], [loopback,'http://user@127.0.0.1:8080' + path]
  ]) {
    const v = await visit({origin, config:[{enabled:true,endpoint:url}]});
    await v.fire('pageshow',{persisted:true});
    assert.deepEqual(v.urls(), [settings], origin + ' ' + url);
  }
});
