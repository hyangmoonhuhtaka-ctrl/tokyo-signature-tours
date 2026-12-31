import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root),'utf8');
const pages = readdirSync(root).filter(name => name.endsWith('.html'));

test('every header and mobile menu uses the high-resolution logo and retains accessible labels', () => {
  const webp = readFileSync(new URL('assets/tst-logo-red-2048.webp',root));
  assert.equal(createHash('sha256').update(webp).digest('hex'),'e0b9df00c1d45fba5d42ef0b3bc064add91b524656ca0ca1083b23ae637913ca');
  const logo = '<img src="/assets/tst-logo-red-2048.webp" width="2048" height="614" alt="Tokyo Signature Tours">';
  // Keep the original PNG available at its existing LocalBusiness.logo URL.
  const png = readFileSync(new URL('assets/tst-workspace-v6.png',root));
  assert.equal(createHash('sha256').update(png).digest('hex'),'c3ddafd6c10eb4dd4e333ba28714cb8e2127cade63d06c03eef751882b06fdf0');
  for(const path of pages){
    const page=read(path);
    assert.equal(page.match(/class="brand"[^>]*>(<img [^>]*>)/)?.[1],logo,path);
    assert.ok(page.includes('<div class="side-menu-title">'+logo+'</div>'),path);
    assert.match(page, /<button class="menu-toggle"[^>]+aria-controls="mobile-menu"[^>]+aria-expanded="false"[^>]*>.*<\/svg>Menu<\/button>/,path);
    assert.equal((page.match(/id="mobile-menu"/g)||[]).length,1,path);
    assert.equal((page.match(/>About Us<\/a>/g)||[]).length,3,path);
    assert.doesNotMatch(page,/About TST/i,path);
    assert.match(page, /\/assets\/site-header.css/,path);
  }
});

test('pricing CTA opens Tours and all contact templates omit the optional referral question', () => {
  const home=read('index.html');
  assert.match(home, /href="\/tours.html" class="cta">See Tour Prices &amp; Check Availability/);
  assert.match(home, /href="\/tours.html">See Prices &amp; Check Availability/);
  assert.equal((home.match(/data-price-total="\d+"/g)||[]).length,24);
  assert.deepEqual(home.match(/data-price-total="\d+"/g),read('tours.html').match(/data-price-total="\d+"/g));
  for(const path of [...pages,'assets/tour-inquiry.js','tools/render-footer.mjs']){
    assert.doesNotMatch(read(path),/How(?:%20|\s|\+)I(?:%20|\s|\+)found/i,path);
  }
});

test('Contact ends with a separate advisor email after When to Book', () => {
  const html = read('contact.html');
  const block = html.match(/<div [^>]*id="travel-advisors"[^>]*>([\s\S]*?)<\/div>/)?.[1];
  assert.ok(block && html.includes('<h2>When to Book</h2>'));
  assert.ok(html.indexOf('<h2>When to Book</h2>') < html.indexOf(block));
  assert.ok(html.indexOf(block) < html.indexOf('</main>'));
  assert.match(block, /Travel Advisors &amp; Hotel Concierges/);
  const links = [...block.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>/g)];
  assert.equal(links.length, 1);
  assert.match(links[0][0], /\bdata-fixed-inquiry\b/);
  const mail = new URL(links[0][1]);
  assert.equal(mail.protocol, 'mailto:');
  assert.equal(mail.pathname, 'info@tokyosignaturetours.com');
  assert.deepEqual([...mail.searchParams], [['subject', 'Travel Advisor / Hotel Concierge Inquiry']]);
});

test('homepage displays the summary only, FAQ stays focused on Q&A, archive retains the feed',()=>{
  const rated = new Set(['index.html','reviews.html','tours.html','contact.html','private-tokyo-tour-guide.html','about.html']);
  for (const path of pages){
    const page = read(path);
    assert.equal((page.match(/data-google-review-link/g)||[]).length,Number(rated.has(path)),path);
    for (const marker of ['class="tst-review-sources"', 'data-company-id="34862508"', 'data-tripadvisor-rating-score', '/assets/tripadvisor-score.js?', '/assets/review-meters.js?', '/assets/review-sources.css?']) {
      assert.equal(page.split(marker).length - 1, Number(rated.has(path)),path+' '+marker);
    }
    assert.doesNotMatch(page, /data-review-(sum|total)\b|class="hero-trust"/, path);
    assert.equal(page.includes('data-google-review-feed'),path==='reviews.html',path);
    assert.doesNotMatch(page,/data-google-review-check-note|Google rating checked on/i,path);
    for(const m of page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) JSON.parse(m[1]);
  }
  assert.doesNotMatch(read('index.html'),/archive-review-photos|#testimonials/);
  assert.doesNotMatch(read('faq.html'),/\/assets\/google-reviews\.|data-google-rating-/);
  assert.equal((read('faq.html').match(/<details\b[^>]*\bdata-faq-item\b/g)||[]).length,25);
});

test('the primary header keeps Contact and the menu without duplicating WhatsApp', () => {
  for (const path of pages) {
    const header = read(path).match(/<header id="tst-header"[^>]*>[\s\S]*?<\/header>/)?.[0];
    assert.ok(header,path);
    assert.match(header,/href="\/contact.html"/,path);
    assert.doesNotMatch(header,/wa\.me|whatsapp/i,path);
    assert.match(header,/class="menu-toggle"/,path);
  }
});

test('only trip planning pages have a single bottom inquiry bar after the footer', () => {
  const tripPages = new Set(['index','tours','private-tokyo-tour-guide','about','faq','reviews','contact','first-day-in-tokyo-private-tour','private-tokyo-tours-for-seniors']);
  for (const path of pages) {
    const page = read(path);
    const expected = tripPages.has(path.slice(0,-5));
    assert.equal((page.match(/id="stickyBuy"/g)||[]).length,Number(expected),path);
    assert.equal(page.includes('/assets/inquiry-bar.css'),expected,path);
    if (!expected) continue;
    const bar = page.split('<!-- /shared:footer -->')[1].split('<script')[0];
    assert.match(bar,/id="stickyBuy"/,path);
    assert.match(bar,/<a [^>]*href="https:\/\/wa\.me\/819084350822/,path);
    assert.match(bar,/<a [^>]*href="mailto:info@tokyosignaturetours\.com/,path);
  }
});
