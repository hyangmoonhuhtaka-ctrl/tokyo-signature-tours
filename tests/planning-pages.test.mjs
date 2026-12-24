import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = 'https://tokyosignaturetours.com/';
const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const articles = [
  ['first-day-in-tokyo-private-tour.html', 'first-visit', 'taka', 'Shimbashi', 'Shinjuku'],
  ['private-tokyo-tours-for-seniors.html', 'seniors', 'steve', 'Finish in Asakusa', 'Finish back at your hotel']
];
for (const [file, review, guide, ...examples] of articles) {
  test(file + ' has a static planning article, a single primary CTA and valid destinations', () => {
    const html = read(file);
    const article = html.match(/<article [^>]*planning-guide[^>]*>([\s\S]*?)<\/article>/)[1];
    for (const phrase of [...examples, 'Sample itinerary', 'href="/reviews.html#' + review + '"',
      'href="/private-tokyo-tour-guide.html#guide-' + guide + '"', 'href="/faq.html#faq-transportation"',
      'href="/tours.html#group-prices"', 'href="/tours.html#choose-duration"']) {
      assert.ok(article.includes(phrase), phrase);
    }
    assert.equal(article.split('href="/tours.html#booking"').length - 1, 1);
    assert.doesNotMatch(html, /[?&]style=|<form\b|tour-inquiry\.js|data-price-total|faq-search|google-reviews\.js|tripadvisor-score\.js/);
    for (const [,path,hash] of article.matchAll(/href="([^"#]*)#([^"]+)"/g)) {
      if (path) assert.match(path, /^\/[\w-]+\.html$/);
      assert.equal(read(path.slice(1) || file).split('id="' + hash + '"').length - 1, 1, path + '#' + hash);
    }
    for (const asset of ['analytics.js','contact-tracking.js','site-menu.js','planning-guide.css']) {
      assert.equal(html.split('/assets/' + asset).length - 1, 1);
    }
    for (const marker of ['plan','footer','inquiry-bar']) {
      for (const slash of ['','/']) assert.equal(html.split('<!-- ' + slash + 'shared:' + marker + ' -->').length - 1, 1);
    }
    assert.match(html, /<!-- \/shared:footer -->\s*<!-- shared:inquiry-bar -->/);
    assert.doesNotMatch(html, /<h1[^>]*>[^<]*<\/h1>[\s\S]*<h1/);
  });
  test(file + ' uses the existing website and publisher without extra offers or ratings', () => {
    const html = read(file);
    const nodes = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'];
    assert.deepEqual(nodes.map(n => n['@type']), ['WebPage','BreadcrumbList']);
    const [page,trail] = nodes;
    assert.equal(page.isPartOf['@id'], root + '#website');
    assert.equal(page.publisher['@id'], root + '#organization');
    assert.equal(page.name, html.match(/<title>([^<]+)<\/title>/)[1].replaceAll('&amp;', '&'));
    assert.equal(page.description, html.match(/<meta name="description" content="([^"]+)"/)[1]);
    assert.deepEqual(trail.itemListElement.map(i => i.item), [root, root + file]);
    assert.doesNotMatch(JSON.stringify(nodes), /aggregateRating|reviewCount|ratingValue|Offer|TouristTrip|LocalBusiness/);
  });
}

test('First-day estimates match the two-guest rates and explain extra costs', () => {
  const options = read('first-day-in-tokyo-private-tour.html').match(/<section id="options">([\s\S]*?)<\/section>/)[1];
  const rates = read('tours.html');
  for (const hours of [4,6]) {
    const field = 'data-price-duration="' + hours + '" data-price-guests="2" data-price-total="';
    const price = rates.split(field)[1].split('"')[0];
    const choice = options.split('<h3>' + hours + ' hours</h3>')[1].split('</div>')[0];
    assert.ok(choice.includes('US$' + price + ' total for two guests'));
  }
  assert.match(options,/Transportation, meals and admission tickets are extra/);
});
