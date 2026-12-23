import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const read = page => readFileSync(new URL('../' + page + '.html', import.meta.url), 'utf8');
const tours = read('tours');
const reviews = read('reviews');
const first = '/first-day-in-tokyo-private-tour.html';
const seniors = '/private-tokyo-tours-for-seniors.html';
const links = markup => [...markup.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)].map(m => m[1]);
const count = (markup, part) => markup.split(part).length - 1;

test('Home, Tours, Guides and Reviews link to each planning page once, without presets', () => {
  const home = read('index');
  const guides = read('private-tokyo-tour-guide');
  for (const doc of [home, tours, guides, reviews]) {
    for (const path of [first, seniors]) {
      assert.deepEqual(links(doc).filter(href => href.startsWith(path)), [path]);
    }
  }
  const homeLinks = home.match(/<aside class="sample-teaser"[^>]*>[\s\S]*?<\/aside>\s*<p class="planning-links">([\s\S]*?)<\/p>\s*<p[^>]*><a href="\/tours\.html#before-you-book"/);
  assert.deepEqual(links(homeLinks[1]), [first, seniors]);
  const tourLinks = tours.match(/<\/div>\s*<\/div>\s*<p class="planning-links">([\s\S]*?)<\/p>\s*<div class="grid" id="tour-options"/);
  assert.deepEqual(links(tourLinks[1]), [first, seniors]);
  const start = tours.indexOf('id="choose-duration"');
  const booking = tours.indexOf('id="booking"');
  const choices = tours.slice(start, booking);
  assert.ok(start > 0 && booking > start && tourLinks.index > booking);
  assert.equal(count(choices, 'class="plan-option"'), 3);
  assert.equal(links(choices.match(/<nav class="page-links"[^>]*>[\s\S]*?<\/nav>/)[0]).length, 4);
  for (const href of ['#food', '#sample-itinerary', '/private-tokyo-tour-guide.html#guide-matching']) {
    assert.ok(links(choices).includes(href));
  }
  const children = tours.slice(tours.indexOf('id="before-you-book"')).match(/<h3>Children &amp; guest count<\/h3>([\s\S]*?)<\/div>/);
  assert.deepEqual(links(children[1]), ['/faq.html#faq-families-children', '/reviews.html#families']);
  for (const [title, path] of [['First-Time Visitors', first], ['Guidance at Your Pace', seniors]]) {
    const body = guides.split('<h3>' + title + '</h3>')[1].split('</div>')[0];
    assert.deepEqual(links(body), [path]);
  }
});

test('The two-adult comparison uses current group totals and plain same-document anchors', () => {
  const matrix = JSON.parse(read('contact').match(/<script id="contact-rates" type="application\/json">(.*?)<\/script>/)[1]);
  const totals = [4, 6, 8].map(hours => matrix[hours][1]);
  const overview = tours.match(/<section [^>]*id="sample-itineraries"[\s\S]*?<\/section>/)[0];
  const routeNav = overview.match(/<nav class="sample-route-links"[\s\S]*?<\/nav>/)[0];
  assert.deepEqual(links(routeNav), ['#sample-itinerary-4h', '#sample-itinerary', '#sample-itinerary-8h']);
  assert.equal(count(routeNav, '3.1–4.3 miles (5–7 km)'), 2);
  const comparison = overview.match(/<\/nav>\s*<p class="sample-note">[^<]+<\/p>\s*<div class="duration-difference">([\s\S]*?)<\/div>/)[1];
  assert.equal(count(tours, 'What do the extra two hours give you?'), 1);
  assert.ok(comparison.includes('Example for two adults · Guide fees only'));
  assert.ok(comparison.includes('total guide fee rises by US$' + (totals[1] - totals[0]) +
    ' from four to six hours and by US$' + (totals[2] - totals[1]) + ' from six to eight.'));
  assert.match(comparison, /Both the six- and eight-hour examples include about <strong>3\.1–4\.3 miles \(5–7 km\)<\/strong> of sightseeing on foot\./);
  assert.ok(comparison.includes('This estimate excludes walking from your hotel and inside stations.'));
  assert.doesNotMatch(comparison, /about as much walking/);
  assert.ok(comparison.includes('Meals, fares and admission tickets cost extra.'));
  assert.deepEqual(links(comparison), ['#group-prices', '#booking']);
  assert.doesNotMatch(comparison, /data-(?:sample-preset|compare-hours|price-total|duration)/);
});

test('Only First Visit and Seniors have secondary links, after the route tips and outside review slots', () => {
  const overview = reviews.match(/<section id="guest-stories" data-review-overview-only[^>]*>([\s\S]*?)<\/section>/)[1];
  const cards = [...overview.matchAll(/<article class="story" id="([^"]+)"[^>]*>([\s\S]*?)<\/article>/g)];
  assert.deepEqual(cards.map(m => m[1]), ['families', 'seniors', 'first-visit', 'multi-day', 'food', 'work-and-family']);
  assert.equal(count(reviews, 'class="story-planning-link"'), 2);
  for (const [,id,card] of cards) {
    assert.equal(count(card, 'class="story-review"'), 3, id);
    assert.equal(count(card, 'data-review-pick='), 3, id);
    assert.equal(count(card, 'class="story-plan"'), 2, id);
    const cta = ['multi-day', 'work-and-family'].includes(id)
      ? '/contact.html?style=' + id : '/tours.html?style=' + id + '#booking';
    assert.equal(count(card, 'class="story-plan" href="' + cta + '"'), 2, id);
    assert.ok(/<div class="story-review"[^>]*id="([^"]+)"[^>]*><\/div>\s*<div class="guest-context" data-context-for="\1">/.test(card), id);
    const clean = card.replace(/<div class="(?:story-review|guest-context)"[^>]*>[\s\S]*?<\/div>/g, '');
    const route = clean.match(/<div class="story-itinerary" id="idea-([^"]+)">\s*<div class="route-copy">([\s\S]*?)<\/div>\s*<div class="route-choices">/);
    assert.equal(route[1], id);
    const expected = id === 'first-visit' ? first : id === 'seniors' ? seniors : null;
    assert.deepEqual(links(route[2]), expected ? [expected] : [], id);
    if (expected) {
      const anchor = route[2].match(/<p class="route-tip">[^<]+<\/p>\s*<a class="story-planning-link" href="([^"]+)">[^<]+<\/a>\s*$/);
      assert.equal(anchor[1], expected);
    }
  }
  const journal = reviews.match(/<section class="guest-journal"[\s\S]*?<\/section>/)[0];
  assert.deepEqual(links(journal), ['https://havetimewilltravel.com/private-tokyo-tour-with-taka/', '/tours.html#sample-itineraries']);
  for (const key of ['external_story','internal_tour_cta']) assert.ok(journal.includes('data-guest-story-link="' + key + '"'));
});

test('The static Reviews fallback hides overview-only content before the API returns on later pages', () => {
  const script = [...reviews.matchAll(/<script>([\s\S]*?)<\/script>/g)].find(m => m[1].includes('review-archive'));
  assert.ok(script.index < reviews.indexOf('<body'));
  assert.ok(/\.review-archive #main \[data-review-overview-only\]\s*\{\s*display:none!important/.test(reviews));
  for (const search of ['', '?page=1', '?page=0', '?page=02', '?page=2&page=3', '?page=two', '?page=2', '?page=3&source=test']) {
    const classes = [];
    const document = { documentElement: {classList: {add: value => classes.push(value)}} };
    runInNewContext(script[1], { document, URLSearchParams, location: { search } });
    const archive = search === '?page=2' || search === '?page=3&source=test';
    assert.deepEqual(classes, archive ? ['review-archive'] : [], search);
  }
});
