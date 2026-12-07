import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../reviews.html',import.meta.url),'utf8');
const topics = ['families','seniors','first-visit','multi-day','food','work-and-family'];
test('Every topic references three distinct reviews with independent photo permissions and stable links', () => {
  const articles = [...html.matchAll(/<article class="story" id="([^"]+)"[^>]*>([\s\S]*?)<\/article>/g)];
  assert.deepEqual(articles.map(a => a[1]),topics);
  const ids = new Set();
  const originals = new Set(['5e60cfb:19:37711034','b276ed97:18:2f42a607','48b6d210:13:d78c263b','28d14b92:19:33f39fa3','6c12f36d:11:adde8e97','b5e40f8a:18:6b760e8c']);
  for (const [,topic,article] of articles) {
    assert.ok(html.includes('href="#' + topic + '"'));
    const slots = [...article.matchAll(/<div class="story-review" data-review-pick="([^"]+)" data-review-photos="([^"]*)" id="([^"]+)" hidden><\/div>/g)];
    assert.equal(slots.length,3,topic);
    for (const [,pick,rights,id] of slots) {
      const parts = pick.split(':');
      const versioned = parts[0] === 'v2';
      assert.match(pick,/^(?:[a-f0-9]{1,8}:[1-9]\d?:[a-f0-9]{1,8}|v2:[a-f0-9]{1,8}:[a-f0-9]{64}:\d{1,6}:\d{1,3})$/);
      assert.equal(id,'guest-' + (versioned ? parts[2].slice(0,24) : parts[0]+'-'+parts[2]));
      assert.ok(!ids.has(id));
      ids.add(id);
      if (rights === 'approved-original') assert.ok(originals.has(pick));
      else if (rights) assert.match(rights,/^[a-f0-9]{64}(?:,[a-f0-9]{64}){0,5}$/);
    }
  }
  assert.equal(ids.size,18);
});
