import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');

test('Both published planning URLs are discoverable once and match the delivered canonical', () => {
  const sitemap = read('sitemap.xml');
  const keys = read('llms.txt').split('## Key pages')[1];
  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  assert.equal(urls.length, new Set(urls).size);
  for (const file of ['first-day-in-tokyo-private-tour.html', 'private-tokyo-tours-for-seniors.html']) {
    const url = 'https://tokyosignaturetours.com/' + file;
    assert.ok(urls.includes(url));
    assert.equal(keys.split(url).length, 2);
    assert.ok(read(file).includes('<link rel="canonical" href="' + url + '"'));
    assert.ok(read('reviews.html').includes('href="/' + file + '"'));
  }
  assert.ok(urls.includes('https://tokyosignaturetours.com/reviews.html'));
});
