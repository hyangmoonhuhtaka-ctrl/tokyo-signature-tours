import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {checkCompanyKey} from '../worker/tripadvisor-score.mjs';

const listing=(id=34862508,count=9)=>({id,traveler_ratings:{overall:{rating:5,count}}});
test('one-shot company check sends one fixed request with no storage, no display and no redirects',async()=>{
  const seen=[];
  const status=await checkCompanyKey('local-test',async (url,options)=>{
    seen.push({url,options});
    return Response.json(listing());
  });
  assert.equal(status,'verified');
  assert.equal(seen.length,1);
  assert.equal(seen[0].url,'https://terra.tripadvisor.com/api/locations/34862508?version=1');
  assert.equal(seen[0].options.cache,'no-store');
  assert.equal(seen[0].options.redirect,'manual');
  assert.equal(seen[0].options.headers['X-API-Key'],'local-test');
});
test('no API call without key, no product or alternate listing, no raw payload in status',async()=>{
  let calls=0;
  for(const key of [undefined,'',' ','a b','bad\nkey']) {
    assert.equal(await checkCompanyKey(key,()=>{calls++}),'missing-key');
  }
  assert.equal(calls,0);
  for(const id of [34862249,34872412,'unknown']) {
    assert.equal(await checkCompanyKey('test',async()=>Response.json(listing(id))),'wrong-listing');
  }
  assert.equal(await checkCompanyKey('test',async()=>Response.json(listing(34862508,'9'))),'format');
  for(const [code,expected] of [[401,'key-rejected'],[403,'access-denied'],[404,'listing-not-found'],[429,'rate-limit'],[503,'unavailable']]) {
    assert.equal(await checkCompanyKey('test',async()=>new Response('sensitive',{status:code})),expected);
  }
  assert.equal(await checkCompanyKey('test',async()=>{throw Error('sensitive')}),'unavailable');
});
test('CLI ignores argument keys and does not print supplied values',()=>{
  const cli=fileURLToPath(new URL('../tools/check-tripadvisor.mjs',import.meta.url));
  const env={...process.env};delete env.TRIPADVISOR_API_KEY;
  for(const args of [[],['fake-test-input']]) {
    const r=spawnSync(process.execPath,[cli,...args],{env,encoding:'utf8'});
    assert.equal(r.status,2);
    assert.doesNotMatch(r.stdout+r.stderr,/fake-test-input/);
  }
});
test('robots policy excludes the review endpoint in all groups, leaves site pages allowed',()=>{
  const rules=readFileSync(new URL('../robots.txt',import.meta.url),'utf8').split(/^User-agent: /m).slice(1);
  assert.ok(rules.length>1);
  for(const group of rules) {
    assert.match(group,/^Allow: \/$/m);
    assert.deepEqual(group.match(/^Disallow: .*$/gm),['Disallow: /api/tripadvisor-score']);
  }
});
