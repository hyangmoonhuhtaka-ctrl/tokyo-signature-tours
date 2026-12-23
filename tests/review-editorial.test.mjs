import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { retireReviewSchema } from '../lib/review-html.mjs';

const html = readFileSync(new URL('../reviews.html', import.meta.url), 'utf8');
const json = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1];
const page = doc => JSON.parse(doc)['@graph'].find(node => node['@type'] === 'CollectionPage');
const decode = value => value.replaceAll('&amp;', '&');
const meta = key => decode(html.match(new RegExp('<meta (?:name|property)="' + key + '" content="([^"]*)"'))[1]);

test('Guest Reviews metadata consistently names the review sources without caching the score in search text', () => {
  const { name, description } = page(json);
  assert.equal(decode(html.match(/<title>([^<]*)<\/title>/)[1]), name);
  for (const key of ['og:title','twitter:title']) assert.equal(meta(key), name);
  for (const key of ['description','og:description','twitter:description']) assert.equal(meta(key), description);
  for (const copy of [name, description, html.match(/<p class="section-lead" data-review-archive-summary>([^<]*)<\/p>/)[1]]) {
    assert.match(copy, /Google.*Tripadvisor/);
    assert.doesNotMatch(copy, /\d+\s+reviews|\d\.\d\b/);
  }
  assert.doesNotMatch(json, /aggregateRating|ratingValue|reviewCount/);
});

test('Archive pages retain their own description and canonical URL', () => {
  const archive = { title: 'Archive page 2', description: 'Earlier reviews', breadcrumb: 'Page 2' };
  const canonical = 'https://tokyosignaturetours.com/reviews.html?page=2';
  const item = page(retireReviewSchema(json, { isReviews: true, archive, canonical }));
  assert.equal(item.name, archive.title);
  assert.equal(item.description, archive.description);
  assert.equal(item.url, canonical);
});

test('Six planning examples and the independent journal are outside the Google review slots', () => {
  const independent = html.replace(/<div class="guest-context"[\s\S]*?<\/div>/g, '').replace(/<div class="story-review"[^>]*><\/div>/g, '');
  assert.equal((independent.match(/class="route-tip"/g) || []).length, 6);
  assert.equal((independent.match(/class="route-caption">Sample itinerary/g) || []).length, 6);
  assert.ok(independent.includes('class="guest-journal"'));
  assert.match(independent, /id="idea-seniors"[\s\S]*?4 hours[\s\S]*?3–4 km/);
  assert.doesNotMatch(independent, /class="story-note"/);
});
