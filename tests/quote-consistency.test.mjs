import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const graph = file => [...read(file).matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
  .flatMap(match => JSON.parse(match[1])['@graph'] || []);

test('Every displayed group price matches Contact, OfferCatalog and the business profile', () => {
  const matrix = JSON.parse(read('contact.html').match(/<script id="contact-rates" type="application\/json">(.*?)<\/script>/)[1]);
  assert.deepEqual(matrix, {
    4: [269,349,399,449,499,549,599,649],
    6: [399,499,549,609,659,709,759,809],
    8: [499,599,649,699,749,799,849,899]
  });
  const mobile = new Map([...read('tours.html').matchAll(/data-quick-rate="(\d)">\$(\d+)/g)].map(m=>[m[1],Number(m[2])]));
  const profile = read('llms.txt').split('\n');
  for (const hours of ['4','6','8']) {
    assert.equal(matrix[hours].length,8);
    assert.equal(mobile.get(hours),matrix[hours][1]);
    const line = profile.find(l=>l.startsWith('| '+hours+' hours'));
    assert.deepEqual([...line.matchAll(/\$(\d+)/g)].map(m=>Number(m[1])),matrix[hours]);
  }
  for (const file of ['index.html','tours.html']) {
    const rows = [...read(file).matchAll(/data-price-duration="(\d)" data-price-guests="(\d)" data-price-total="(\d+)">/g)];
    const catalog = graph(file).find(item=>item['@type']==='OfferCatalog').itemListElement;
    assert.equal(catalog.length,24);
    assert.equal(rows.length,24);
    assert.equal(new Set(rows.map(m=>m[1]+'-'+m[2])).size,24);
    for (const [,hours,guests,value] of rows) {
      const target = matrix[hours][Number(guests)-1];
      assert.equal(target,Number(value));
      const offer = catalog.find(item=>item.name.startsWith(hours+'-hour private Tokyo tour for '+guests+' guest'));
      assert.equal(offer?.priceCurrency,'USD');
      assert.equal(Number(offer.price),target);
    }
  }
});

test('Day trips and large parties have different quote entry points',()=>{
  const home = read('index.html');
  const hero = home.match(/<section class="hero" id="top"[\s\S]*?<\/section>/)?.[0] || '';
  assert.match(hero, /<div class="hero-img">\s*<img [^>]+>\s*<p[^>]*>Mount Fuji day trips are quoted separately\.<\/p>/);
  assert.match(home, /<p class="day-trip-note">[^<]*Mount Fuji[^<]*upon request\./);
  assert.match(hero, /class="hero-img"[\s\S]*?class="tour-intro-price"[\s\S]*?href="\/tours\.html"[\s\S]*?US\$349 total for two guests on a 4-hour Tokyo tour\./);
  assert.doesNotMatch(read('index.html'), /href="[^"]*#mount-fuji"/);
  for (const id of ['day-trips','group-quotes']) {
    assert.equal(read('contact.html').split('id="'+id+'"').length,2);
    for (const file of ['index.html','tours.html','faq.html']) {
      assert.ok(read(file).includes('href="/contact.html#'+id+'"'),file+' '+id);
    }
  }
  for(const file of ['index','tours','about','private-tokyo-tour-guide','reviews','faq','contact']) {
    const company=graph(file+'.html').find(node=>node['@type']==='LocalBusiness');
    assert.equal(company.priceRange,'USD 269–899 per private Tokyo group (1–8 guests)');
    assert.equal(company.logo,'https://tokyosignaturetours.com/assets/tst-workspace-v6.png');
  }
});
