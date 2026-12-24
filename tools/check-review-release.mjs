#!/usr/bin/env node
// Read-only smoke test against the public HTTP responses, before any JavaScript runs.
// No credentials, reviewer details, image URLs or response bodies in diagnostics.
import { validateSnapshot, safeReviewPhotoUrl } from '../lib/google-reviews.mjs';
import { REVIEW_PAGE_SIZE } from '../lib/review-html.mjs';

const args = process.argv.slice(2);
if (new Set(args).size !== args.length || args.some(a => !['--preview','--legacy-six'].includes(a))) {
  console.error('Usage: node tools/check-review-release.mjs [--preview] [--legacy-six]');
  process.exit(2);
}
const production = 'https://tokyosignaturetours.com';
const worker = 'https://tst-google-reviews.wild-glade-c11e.workers.dev';
const site = args.includes('--preview') ? worker : production;
const legacy = args.includes('--legacy-six');
const slotsPerTopic = legacy ? 1 : 3;
const topics = ['families', 'seniors', 'first-visit', 'multi-day', 'food', 'work-and-family'];
const count = (html, re) => html.match(re)?.length || 0;
function check(ok, label) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label);
  if (!ok) process.exitCode = 1;
}
async function get(url, json = false) {
  const type = json ? 'application/json' : 'text/html';
  const res = await fetch(url, {
    headers:{Accept:type}, credentials:'omit', redirect:'error', cache:'no-store', signal:AbortSignal.timeout(20000)
  });
  if (!res.ok || !res.headers.get('content-type')?.toLowerCase().startsWith(type)) throw new Error();
  if (!json && site === worker) check(/\bnoindex\b/i.test(res.headers.get('x-robots-tag') || ''), 'Preview excluded from indexing');
  return json ? res.json() : res.text();
}
console.log('Checking ' + (site === production ? 'production' : 'Worker preview') + ' without client-side rendering.');
const [overview, archive, api] = await Promise.allSettled([
  get(site + '/reviews.html'), get(site + '/reviews.html?page=2'), get(worker + '/api/google-reviews', true)
]);
let total;
try {
  const raw = api.value;
  total = validateSnapshot(raw).count;
  // Avatar URLs are part of the existing public record. Attached photos are private.
  const exposed = /"(?:media|reviewMediaItems|photos|thumbnailUrl|thumbnailLabel|photoUrl|photoKey)"\s*:/i.test(JSON.stringify(raw));
  check(!exposed, 'Public review feed omits attached photo data');
} catch { check(false, 'Public review feed returned a valid snapshot'); }
const first = overview.value || '', second = archive.value || '';
const nav = first.match(/<nav\b[^>]*class="story-topics"[^>]*>[\s\S]*?<\/nav>/)?.[0] || '';
const stories = first.match(/<article class="story" [^>]*>[\s\S]*?<\/article>/g) || [];
if (!legacy) {
  const intro = first.match(/<section class="first reviews-intro"[\s\S]*?<\/section>/)?.[0] || '';
  check(count(first, /<h1\b/g) === 1 && intro.includes('id="section-1-title"') &&
    intro.includes('class="reviews-cover"') && intro.includes('href="/tours.html#group-prices">See Tour Prices') &&
    intro.includes('href="/contact.html">Check Availability') &&
    !intro.includes('href="#guest-stories"') && !intro.includes('href="#guest-story-title"') &&
    first.includes('id="guest-stories"') && first.includes('id="guest-story-title"') &&
    nav.includes('href="#guest-stories"'), 'Review cover, pricing, availability, guest stories and journal');
}
let rendered = 0, photos = 0, controls = 0, complete = 0;
const expected = topics.length * slotsPerTopic;
const noPhotos = [];
const picks = new Set();
for (const topic of topics) {
  const matches = stories.filter(s => s.startsWith('<article class="story" id="' + topic + '"'));
  const card = matches[0] || '';
  const slots = [...card.matchAll(/<div\b[^>]*\bclass="story-review"[^>]*>/g)];
  const direct = topic === 'multi-day' || topic === 'work-and-family';
  const destination = legacy ? (direct ? '/contact.html' : '/tours.html#booking') :
    (direct ? '/contact.html?style=' + topic : '/tours.html?style=' + topic + '#booking');
  const actions = [...card.matchAll(/<a\b[^>]*\bclass="story-plan"[^>]*>/g)];
  const itinerary = card.indexOf('class="story-itinerary" id="idea-' + topic + '"');
  const linked = actions.length === (legacy ? 1 : 2) &&
    actions.every(action => action[0].includes(' href="' + destination + '"'));
  const anchored = nav.includes('href="#' + topic + '"') && card.includes('href="#guest-stories"') &&
    linked && (legacy || (actions[0].index > slots[0]?.index && actions[0].index < slots[1]?.index &&
      card.includes('href="#idea-' + topic + '"') && itinerary > slots[2]?.index &&
      card.slice(itinerary).includes('class="route-caption"') && actions[1].index > itinerary));
  if (anchored) controls++;
  let ready = 0;
  const counts = [];
  for (let i = 0; i < slotsPerTopic; i++) {
    const slot = slots[i];
    const tag = slot?.[0] || '';
    const section = slot ? card.slice(slot.index, slots[i+1]?.index ?? card.length) : '';
    const key = tag.match(/data-review-pick="([^"]+)"/)?.[1];
    const legacyLinks = [...section.matchAll(/<a class="guest-photo" href="([^"]+)"[^>]*>\s*<img\b[^>]*\ssrc="([^"]+)"[^>]*>/g)];
    const links = [...section.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*data-photo-key="([a-f0-9]{64})"[^>]*>/g)];
    const photoCount = legacyLinks.length + links.length;
    const valid = legacyLinks.length === count(section,/class="guest-photo"/g) &&
      legacyLinks.every(([,href,src]) => href === src && safeReviewPhotoUrl(src)) &&
      links.length === count(section,/data-photo-key=/g) && links.every(([,href]) => safeReviewPhotoUrl(href));
    const ok = valid && key && !picks.has(key) && tag.includes('data-story-rendered="true"') && !/\shidden\b/.test(tag) &&
      count(section,/<blockquote class="story-quote">[^<]+<\/blockquote>/g) === 1 &&
      count(section,/<p class="story-full">[^<]+<\/p>/g) === 1 && section.includes('<details class="story-details"><summary>');
    if (key) picks.add(key);
    if (ok) ready++;
    counts.push(ok ? photoCount : 'invalid');
    photos += photoCount;
    if (ok && !photoCount) noPhotos.push(topic + '/' + (i+1));
  }
  const all = matches.length === 1 && slots.length === slotsPerTopic && ready === slotsPerTopic;
  rendered += ready;
  if (all) complete++;
  check(all && anchored, topic + ' • SSR ' + ready + '/' + slotsPerTopic + ' • controls ' + (anchored ? 'yes' : 'missing') + ' • photos by slot [' + counts.join(', ') + ']');
}
check(complete === topics.length && controls === topics.length && stories.length === topics.length &&
  count(first,/data-story-rendered="true"/g) === expected && count(first,/class="story-quote"/g) === expected,
  'Server-rendered reviews ' + rendered + '/' + expected + ', categories ' + complete + '/6, controls ' + controls + '/6');
console.log('Guest photos ' + photos + ' • Slots without guest photos: ' + (noPhotos.join(', ') || 'none'));
const expectedSecond = Math.min(REVIEW_PAGE_SIZE, total - REVIEW_PAGE_SIZE);
check(first.includes('data-review-page="1"') && count(first,/class="tst-google-review-card"/g) === REVIEW_PAGE_SIZE &&
  first.includes('href="/reviews.html?page=2#google-review-feed"'), 'First page has reviews and links to page 2');
check(expectedSecond > 0 && second.includes('data-review-page="2"') &&
  count(second,/class="tst-google-review-card"/g) === expectedSecond &&
  second.includes('href="/reviews.html#google-review-feed"') && !second.includes('id="guest-stories"') &&
  /<link\b(?=[^>]*rel="canonical")(?=[^>]*href="https:\/\/tokyosignaturetours\.com\/reviews\.html\?page=2")[^>]*>/.test(second),
  'Page 2 has the expected archive, canonical URL and return link');
