import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createTripadvisorWorker, nextRefresh, PATH as path, SCHEDULE } from '../worker/tripadvisor-score.mjs';
import { createReviews } from '../worker/reviews-auto.mjs';
import { memoryStore } from '../tools/local-company.mjs';

const site = 'https://tokyosignaturetours.com';
const start = Date.parse('2026-12-01T00:23:00Z');
const HOUR = 3600000;
const env = {
  TRIPADVISOR_AUTO_APPROVED:'true', TRIPADVISOR_API_KEY:'test-only',
  TRIPADVISOR_TTL_SECONDS:'86400',
};
const sameSite = { 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Dest': 'empty' };
const location = (rating = 4.5, count = 1234, id = 34862508) => ({
  id, descriptions: ['private content'], traveler_ratings: { overall: { rating, count, icon_url: 'private URL' } },
});

function setup(upstream = () => Response.json(location())) {
  let time = start;
  const calls=[], writes=[], db=memoryStore(()=>time);
  const redis={command: async parts=>{
    if (parts[0]==='SET') writes.push(parts);
    return db.command(parts);
  }};
  const worker = createTripadvisorWorker({
    now: () => time, redis,
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return upstream(calls.length);
    },
  });
  function get({ url = site + path, headers = sameSite, method = 'GET', bindings = env } = {}) {
    return worker.fetch(new Request(url, { headers, method }), bindings);
  }
  return {get, writes, calls, redis, refresh:(bindings=env,options)=>worker.refresh(bindings,options), advance:ms=>{time+=ms;}};
}

test('clock is the only caller of Terra, returning the protected listing, rating, dates and count', async () => {
  const {get,writes,calls,refresh} = setup();
  assert.equal((await get()).status,503);
  assert.equal(calls.length,0);
  assert.equal(await refresh(),'updated');
  const res = await get({ headers: { ...sameSite, Cookie: 'not-for-terra', Authorization: 'private' } });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('cache-control'), /no-store/);
  assert.match(res.headers.get('x-robots-tag'), /noindex/);
  assert.equal(res.headers.get('cross-origin-resource-policy'), 'same-origin');
  assert.equal(res.headers.has('access-control-allow-origin'), false);
  const score = await res.json();
  assert.deepEqual(score, {
    id: '34862508', rating: 4.5, count: 1234,
    fetchedAt: '2026-12-01T00:23:00.000Z', expiresAt: '2026-12-02T00:23:00.000Z',
  });
  for(let n=0;n<30;n++) assert.equal((await get()).status,200);
  assert.equal(calls.length, 1);
  const { url, options } = calls[0];
  assert.equal(url, 'https://terra.tripadvisor.com/api/locations/34862508?version=1');
  assert.deepEqual(options.headers, { 'X-API-Key': env.TRIPADVISOR_API_KEY, Accept: 'application/json' });
  assert.equal(options.method, 'GET');
  assert.equal(options.redirect, 'manual');
  assert.equal(options.cache, 'no-store');
  assert.ok(options.signal instanceof AbortSignal);
  assert.deepEqual(writes.at(-1).slice(2),[JSON.stringify(score),'PXAT',start+24*HOUR]);
});

test('one update daily even with duplicate delivery, no refresh from visits',async()=>{
  const {get,advance,calls,refresh} = setup(n=>Response.json(location(5,n+13)));
  assert.equal(await refresh(),'updated');
  for(let h=1;h<24;h++){advance(HOUR);assert.ok(['current','early'].includes(await refresh()));}
  assert.equal(calls.length,1);
  advance(HOUR);
  const batch=await Promise.all(Array.from({length:10},()=>refresh()));
  assert.equal(batch.filter(v=>v==='updated').length,1);
  assert.equal(calls.length,2);
  assert.equal((await (await get()).json()).count,15);
  advance(24*HOUR);
  assert.equal((await get()).status,503);
  assert.equal(calls.length,2);
});

test('shorter approval leaves a gap and longer approval never exceeds 24 hours',async()=>{
  for(const hours of [12,24,25]) {
    const bindings={...env,TRIPADVISOR_TTL_SECONDS:String(hours*3600)};
    const {get,advance,calls,refresh}=setup();
    assert.equal(await refresh(bindings),'updated');
    const ttl=Math.min(hours,24)*HOUR;
    const data=await (await get({bindings})).json();
    assert.equal(Date.parse(data.expiresAt),start+ttl);
    advance(ttl-1);
    assert.equal((await get({bindings})).status,200);
    advance(1);
    assert.equal((await get({bindings})).status,503);
    if(hours===12) {
      assert.equal(await refresh(bindings),'busy');
      advance(12*HOUR);
    }
    assert.equal(calls.length,1);
    assert.equal(await refresh(bindings),'updated');
  }
});

test('a failed daily attempt blocks repeats until the next 09:23 JST',async()=>{
  const {advance,calls,refresh}=setup(()=>{throw Error('offline')});
  assert.equal(await refresh(),'upstream');
  for(let h=1;h<24;h++){advance(HOUR);assert.ok(['busy','early'].includes(await refresh()));}
  assert.equal(calls.length,1);
  advance(HOUR);
  assert.equal(await refresh(),'upstream');
  assert.equal(calls.length,2);
});

test('local preview starts immediately and schedules the following JST day',async()=>{
  const {advance,calls,refresh}=setup();
  const midnight=Date.parse('2026-11-30T15:00:00Z');
  assert.equal(nextRefresh(midnight-1),start);
  assert.equal(nextRefresh(midnight),start+24*HOUR);
  advance(midnight-start);
  assert.equal(await refresh(env,{initialPreview:true}),'updated');
  advance(start-midnight);
  assert.equal(await refresh(),'current');
  assert.equal(calls.length,1);
});

test('invalid or unapproved configuration disables access even for a stored score',async()=>{
  const {get,calls,refresh}=setup();
  await refresh();
  const invalid=[
    {TRIPADVISOR_AUTO_APPROVED:'false'}, {TRIPADVISOR_AUTO_APPROVED:undefined}, {TRIPADVISOR_API_KEY:' '},
    ...[undefined,'','0','-1','20s','1.5','Infinity','9999999999999999999999'].map(TRIPADVISOR_TTL_SECONDS=>({TRIPADVISOR_TTL_SECONDS})),
  ];
  for(const overrides of invalid) {
    const bindings={...env,...overrides};
    assert.equal((await get({bindings})).status,503);
    assert.ok(['off','configuration'].includes(await refresh(bindings)));
  }
  assert.equal((await get({bindings:{...env,TRIPADVISOR_TTL_SECONDS:'54000'}})).status,503);
  assert.equal(calls.length,1);
});

test('only same-origin GETs for this site or local preview, no arbitrary IDs', async () => {
  const { get, calls, refresh } = setup();
  assert.equal((await get({ method: 'POST' })).status, 405);
  assert.equal((await get({ url: site + path + '?id=34872412' })).status, 404);
  assert.equal((await get({ url: site + '/' })).status, 404);
  assert.equal((await get({ url: 'https://example.org' + path })).status, 403);
  for (const headers of [{}, { Origin: 'null' }, { 'Sec-Fetch-Site': 'same-site' },
    { ...sameSite, Origin: 'https://example.org' }, { ...sameSite, Referer: site + '.example.org/' },
    { ...sameSite, 'Sec-Fetch-Dest': 'document' }]) {
    assert.equal((await get({ headers })).status, 403);
  }
  assert.equal(calls.length, 0);
  await refresh();
  assert.equal((await get({ headers: { Referer: site + '/reviews.html' } })).status, 200);
  assert.equal((await get({ url: 'http://127.0.0.1:8080' + path })).status, 200);
  assert.equal((await get({ url: 'https://www.tokyosignaturetours.com' + path })).status, 200);
});


test('wrong supplier ID, tour ID, ratings, counts, broken or sensitive messages never reach the visitor', async()=>{
  for (const data of [location(4,10,34862249), location(4,10,34872412), location('4'),location(0),location(5.1),
    location(4,0),location(4,1.2),location(4,'1234'),{data:[location()]},{id:34862508},null]) {
    const {get,refresh}=setup(()=>Response.json(data));
    assert.equal(await refresh(),'upstream');
    assert.equal((await get()).status,503);
  }
  for(const fail of [()=>{throw Error(env.TRIPADVISOR_API_KEY)},()=>new Response('broken'),()=>new Response('secret',{status:302})]){
    const {get,refresh}=setup(fail);
    assert.equal(await refresh(),'upstream');
    assert.equal(await (await get()).json(),null);
  }
});

test('Retry-After holds the previous snapshot only until the original expiry, recovers automatically',async()=>{
  const {get,advance,calls,refresh}=setup(n=>n===2 ?
    new Response('private error',{status:429,headers:{'Retry-After':String(25*3600)}}):
    Response.json(location(5,13+n)));
  advance(HOUR); // First run was late, leaving one hour of valid data tomorrow.
  assert.equal(await refresh(),'updated');
  advance(23*HOUR);
  assert.equal(await refresh(),'upstream');
  assert.equal((await (await get()).json()).count,14);
  advance(HOUR);
  assert.equal((await get()).status,503);
  advance(23*HOUR);
  assert.equal(await refresh(),'paused');
  assert.equal(calls.length,2);
  advance(24*HOUR);
  assert.equal(await refresh(),'updated');
  assert.equal((await (await get()).json()).count,16);
});

test('release has a fixed end date before the 999 unused credits can be exhausted',async()=>{
  const {advance,refresh,calls}=setup();
  const first=Date.parse('2026-12-23T00:23:00Z');
  const stop=Date.parse('2029-08-18T00:00:00+09:00');
  assert.equal(Math.ceil((stop-first)/(24*HOUR)),969);
  advance(stop-start-24*HOUR+10*HOUR);
  assert.equal(await refresh(),'updated');
  advance(24*HOUR);
  assert.equal(await refresh(),'budget-hold');
  assert.equal(await refresh(env,{initialPreview:true}),'budget-hold');
  assert.equal(calls.length,1);
});

test('indexing clients do not receive the company data',async()=>{
  const {get,refresh}=setup();
  assert.equal(await refresh(),'updated');
  for (const agent of ['Googlebot/2.1','GPTBot','ChatGPT-User','Bingbot','ClaudeBot']){
    assert.equal((await get({headers:{...sameSite,'User-Agent':agent}})).status,403);
  }
  const request = new Request(site+path,{headers:sameSite});
  request.cf={verifiedBotCategory:'Search Engine Crawler'};
  assert.equal((await createReviews().fetch(request,env)).status,403);
});

test('storage failures stop all calls, no hardcoded fallback',async()=>{
  const {get,refresh,redis,calls}=setup();
  redis.command=()=>{throw Error('private')};
  assert.equal(await refresh(),'storage');
  assert.equal((await get()).status,503);
  assert.equal(calls.length,0);
});

test('schedule and API route stay isolated from Google / website traffic',async()=>{
  const log=[];
  const original={scheduled:()=>log.push('g'),fetch:()=>log.push('site')};
  const company={refresh:()=>log.push('t'),fetch:()=>log.push('score')};
  const worker=createReviews({original,company});
  const cfg=JSON.parse(readFileSync(new URL('../wrangler.jsonc',import.meta.url),'utf8'));
  assert.equal(cfg.main,'worker/reviews-auto.mjs');
  assert.equal(SCHEDULE,'23 0 * * *');
  assert.deepEqual(cfg.triggers.crons,['17 0 * * *',SCHEDULE]);
  assert.equal(cfg.vars.TRIPADVISOR_AUTO_APPROVED,undefined);
  for(const cron of [...cfg.triggers.crons,'23 * * * *','unexpected']) await worker.scheduled({cron},{});
  for(const uri of ['/','/reviews.html','/api/google-reviews',path]) await worker.fetch(new Request(site+uri),{});
  assert.deepEqual(log,['g','t','site','site','site','score']);
  company.refresh=()=> 'upstream';
  await assert.rejects(worker.scheduled({cron:SCHEDULE},{}),/Tripadvisor sync: upstream/);
});
