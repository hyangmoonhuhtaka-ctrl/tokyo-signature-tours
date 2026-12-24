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
    const slots = [...article.matchAll(/<div class="story-review"[^>]* data-review-pick="([^"]+)" data-review-photos="([^"]*)"[^>]* id="([^"]+)" hidden><\/div>/g)];
    assert.equal(slots.length,3,topic);
    for (const [,pick,rights,id] of slots) {
      const parts = pick.split(':');
      const versioned = parts[0] === 'v2';
      assert.match(pick,/^(?:[a-f0-9]{1,8}:[1-9]\d?:[a-f0-9]{1,8}|v2:[a-f0-9]{1,8}:[a-f0-9]{64}:\d{1,6}:\d{1,3})$/);
      assert.equal(id,'guest-' + (versioned ? parts[2].slice(0,24) : parts[0]+'-'+parts[2]));
      assert.ok(!ids.has(id));
      ids.add(id);
      if (rights === 'approved-original') assert.ok(originals.has(pick));
      else if (rights) assert.match(rights,/^[a-f0-9]{64}(?:,[a-f0-9]{64})*$/);
    }
  }
  assert.equal(ids.size,18);
});

const guides = readFileSync(new URL('../private-tokyo-tour-guide.html',import.meta.url),'utf8');
const byTopic = new Map([...html.matchAll(/<article class="story" id="([^"]+)"[^>]*>([\s\S]*?)<\/article>/g)]
  .map(([,topic,article]) => [topic,article]));
const slotIds = article => [...article.matchAll(/<div class="story-review"[^>]* id="([^"]+)"/g)].map(m => m[1]);

test('Review header, travel style navigation and independent journal remain reachable in the HTML', () => {
  const intro = html.match(/<section class="first reviews-intro"[\s\S]*?<\/section>/)?.[0] || '';
  assert.equal(html.match(/<h1\b/g)?.length,1);
  assert.match(intro,/<h1 id="section-1-title">[^<]+/);
  assert.match(intro,/<figure[^>]*class="reviews-cover"[^>]*>\s*<img [^>]*alt="[^"]+"/);
  const actions = intro.match(/<div class="review-jumps" data-review-overview-only>([\s\S]*?)<\/div>/)?.[1] || '';
  assert.deepEqual([...actions.matchAll(/<a href="([^"]+)">([^<]+)/g)].map(m => [m[1],m[2].trim()]), [
    ['/tours.html#group-prices','See Tour Prices'],
    ['/contact.html','Check Availability']
  ]);
  assert.ok(intro.includes('class="tst-review-sources"') && intro.indexOf(actions) > intro.indexOf('class="tst-review-sources"'));
  for (const id of ['guest-stories','guest-story-title']) {
    assert.ok(!intro.includes('href="#' + id + '"'), id);
    assert.equal(html.split(' id="' + id + '"').length,2,id);
  }
  const nav = html.match(/<nav\b[^>]*class="story-topics"[^>]*>[\s\S]*?<\/nav>/)?.[0] || '';
  assert.deepEqual([...nav.matchAll(/href="#([^"]+)"/g)].map(m => m[1]), ['guest-stories',...topics]);
  assert.match(html,/href="https:\/\/havetimewilltravel\.com\/private-tokyo-tour-with-taka\/"/);
});

test('Two themed actions surround the additional reviews, with an itinerary for the same style', () => {
  for (const [topic,article] of byTopic) {
    const destination = ['work-and-family','multi-day'].includes(topic)
      ? '/contact.html?style=' + topic : '/tours.html?style=' + topic + '#booking';
    const plans = [...article.matchAll(/<a\b[^>]*class="story-plan"[^>]*>/g)];
    assert.equal(plans.length,2,topic);
    for (const plan of plans) assert.equal(plan[0].match(/ href="([^"]+)"/)?.[1],destination,topic);
    const slots = [...article.matchAll(/<div class="story-review"/g)];
    assert.ok(slots[0].index < plans[0].index && plans[0].index < slots[1].index,topic);
    const target = 'idea-' + topic;
    assert.ok(article.includes('href="#' + target + '"'),topic);
    const route = article.indexOf('class="story-itinerary" id="' + target + '"');
    assert.ok(slots[2].index < route && route < plans[1].index,topic);
    assert.match(article.slice(route,plans[1].index),/class="route-caption">Sample itinerary[\s\S]*?<h4>[^<]+<\/h4>\s*<p>[^<]+<\/p>/);
    assert.ok(article.slice(plans[1].index).includes('href="#guest-stories"'),topic);
  }
});

test('Guest-specific context belongs to the current lead and links to an existing guide', () => {
  for (const [topic,article] of byTopic) {
    const contexts = [...article.matchAll(/<div class="guest-context"[^>]*>([\s\S]*?)<\/div>/g)];
    const notes = article.match(/class="story-note"/g) || [];
    assert.equal(notes.length,contexts.length,topic);
    assert.equal(contexts.length,1,topic);
    const [context,content] = contexts[0];
    assert.equal(context.match(/data-context-for="([^"]+)"/)?.[1],slotIds(article)[0],topic);
    assert.match(content,/<p class="story-note">[^<]+<\/p>/);
    const guide = content.match(/href="\/private-tokyo-tour-guide\.html#(guide-[a-z]+)"/)?.[1];
    assert.ok(guide,topic);
    assert.equal(guides.split(' id="' + guide + '"').length,2,topic);
  }
});

test('Guide stories link to the correct individual review, including the two additional guest slots', () => {
  // Recheck both the guide copy and the named review when replacing a linked feature.
  const assignments = [
    ['kanna', 'families', 0, 'guest-5e60cfb-37711034'],
    ['steve', 'seniors', 0, 'guest-b276ed97-2f42a607'],
    ['taka', 'first-visit', 0, 'guest-48b6d210-d78c263b'],
    ['apy', 'first-visit', 1, 'guest-6d2b525f-abf7685a'],
    ['mai', 'food', 2, 'guest-31e2fef4-b0febffd'],
  ];
  for (const [name,topic,slot,id] of assignments) {
    const guide = guides.split('<article id="guide-' + name + '"');
    assert.equal(guide.length,2,name);
    const row = guide[1].split('</article>')[0];
    assert.equal(slotIds(byTopic.get(topic))[slot],id,name);
    assert.ok(row.includes('href="/reviews.html#' + id + '"'),name);
    if (slot === 0) assert.ok(byTopic.get(topic).includes('href="/private-tokyo-tour-guide.html#guide-' + name + '"'),name);
  }
});
