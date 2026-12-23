import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {test} from 'node:test';
import assert from 'node:assert/strict';
const js=readFileSync(new URL('../assets/tripadvisor-score.js',import.meta.url),'utf8');
function node(){
  const attributes={};
  return {attributes,textContent:'',dataset:{},setAttribute(k,v){attributes[k]=v},getAttribute(k){return attributes[k]},removeAttribute(k){delete attributes[k]}};
}
function page(){
  const score=node(),count=node(),stamp=node(),source=node();
  source.setAttribute('aria-label','Tripadvisor reviews');
  source.querySelector=s=>s.includes('date')?stamp:s.includes('count')?count:score;
  const timers=new Map(),events={}; let current,scheduled=0,requests=0;
  let now=Date.UTC(2026,11,23);
  class Clock extends Date {static now(){return now}}
  const document={hidden:false,querySelector:()=>source,addEventListener:(key,fn)=>events[key]=fn};
  const make=extra=>({id:'34862508',rating:5,count:14,fetchedAt:new Date(now).toISOString(),expiresAt:new Date(now+10000).toISOString(),...extra});
  const ctx={document,window:document,Date:Clock,Intl,AbortController,
    fetch:async (url,opts)=>{
      assert.equal(url,'/api/tripadvisor-score');
      assert.equal(opts.credentials,'omit');
      requests++;
      return current===false?new Response(null,{status:503}):Response.json(make(current));
    },
    setTimeout:(fn,ms)=>{timers.set(++scheduled,{fn,ms});return scheduled},
    clearTimeout:id=>timers.delete(id)};
  return {score,count,stamp,source,events,document,requests:()=>requests,
    delay:()=>[...timers.values()].at(-1)?.ms,
    load:async value=>{current=value;runInNewContext(js,ctx);await new Promise(resolve=>setImmediate(resolve))},
    next:async value=>{current=value;const job=[...timers.values()].at(-1);now+=job.ms;await job.fn()}
  };
}
test('open pages recheck the shared score before expiry, sleeping tabs and restored pages recover',async()=>{
  const v=page();
  const expiresAt='2026-12-24T00:00:00.000Z';
  await v.load({expiresAt});
  assert.equal(v.delay(),3600000);
  await v.next({expiresAt,count:15});
  assert.equal(v.count.textContent,'15 reviews');
  assert.equal(v.requests(),2);
  v.document.hidden=true;
  await v.events.visibilitychange();
  assert.equal(v.delay(),23*3600000);
  await v.next({});
  assert.equal(v.requests(),2);
  assert.equal(v.count.textContent,'');
  v.document.hidden=false;
  await v.events.pageshow({persisted:true});
  assert.equal(v.requests(),3);
  assert.equal(v.count.textContent,'14 reviews');
  await v.next(false);
  assert.equal(v.count.textContent,'');
  await v.events.online();
  assert.equal(v.requests(),5);
});
test('rating automatically refreshes at expiry, hides on error and retries',async()=>{
  const v=page();await v.load({});
  assert.equal(v.score.textContent,'5.0');
  assert.equal(v.count.textContent,'14 reviews');
  await v.events.pageshow();assert.equal(v.requests(),1);
  await v.next({rating:4.5,count:15});
  assert.equal(v.count.textContent,'15 reviews');
  assert.equal(v.score.textContent,'4.5');
  await v.next(false);
  assert.equal(v.count.textContent,'');
  assert.equal(v.stamp.textContent,'');
  assert.equal(v.source.getAttribute('aria-label'),'Tripadvisor reviews');
  await v.next({count:1});
  assert.equal(v.count.textContent,'1 review');
  assert.equal(v.requests(),4);
});
test('the two pages use one official business listing and no stored TripAdvisor score',()=>{
  for(const page of ['index','reviews']){
    const html=readFileSync(new URL('../'+page+'.html',import.meta.url),'utf8');
    assert.match(html,/data-company-id="34862508"/);
    assert.match(html,/Attraction_Review-g1066854-d34862508/);
    assert.match(html,/data-tripadvisor-rating-score>—</);
    assert.match(html,/data-tripadvisor-review-count-label></);
    assert.doesNotMatch(html,/["']aggregateRating["']/i);
  }
});
test('wrong IDs, expired or malformed ratings do not enter the page',async()=>{
  for(const row of [{id:'34872412'},{rating:6},{count:-1},{rating:'5.0'},{expiresAt:'2020-01-01T00:00:00Z'}]){
    const v=page();await v.load(row);
    assert.equal(v.count.textContent,'');
    assert.equal(v.source.getAttribute('data-dated'),undefined);
    assert.equal(v.source.getAttribute('aria-label'),'Tripadvisor reviews');
  }
});
