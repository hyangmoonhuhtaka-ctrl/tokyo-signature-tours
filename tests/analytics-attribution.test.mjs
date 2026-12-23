import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const analytics = readFileSync(new URL('../assets/analytics.js', import.meta.url), 'utf8');
const landing = 'https://tokyosignaturetours.com/tours.html';
const gbp = 'utm_source=google&utm_medium=business_profile&utm_campaign=gbp';

function visit({ query = '', referrer = '', navigator = {}, consent = null, url = landing } = {}) {
  const window = {};
  const scripts = [];
  const listeners = {};
  class Element {}
  runInNewContext(analytics, {
    window, navigator, URL, URLSearchParams, Element,
    location: new URL(url + '?' + query),
    localStorage: { getItem: () => JSON.stringify(consent) },
    document: {
      referrer, createElement: () => ({}),
      addEventListener(type, fn) { (listeners[type] ??= []).push(fn); },
      head: { appendChild: script => scripts.push(script) }
    }
  });
  function click(href, { area = 'hero', type = 'click', button = 0, isTrusted = true } = {}) {
    const link = Object.assign(new URL(href), { dataset: { ctaLocation: area } });
    const target = new Element();
    target.closest = selector => ['a[href]', '[data-cta-location]'].includes(selector) ? link : null;
    for (const listener of listeners[type] || []) listener({ target, type, button, isTrusted });
  }
  return { scripts, queue: window.dataLayer || [], click };
}

test('review destinations produce one site_click per trusted interaction without sending the URL', () => {
  const { queue, click } = visit();
  for (const [href, id, options] of [
    ['https://www.tripadvisor.ca/Attraction_Review-d34862508?x=private', 'tripadvisor', {}],
    ['https://tripadvisor.com/', 'tripadvisor', { type: 'auxclick', button: 1, area: 'footer' }],
    ['https://www.google.com/maps/search/', 'google_maps', {}],
    ['https://maps.app.goo.gl/example', 'google_maps', {}],
    ['https://tripadvisor.ca.example.org/', 'external', {}],
    ['https://nottripadvisor.com/', 'external', {}]
  ]) {
    const before = queue.length;
    click(href, options);
    const names = id === 'tripadvisor' ? ['site_click', 'tripadvisor_click'] : ['site_click'];
    assert.deepEqual(Array.from(queue.slice(before), entry => entry[1]), names);
    const [kind, name, params] = queue[before];
    assert.equal(kind, 'event');
    assert.equal(name, 'site_click');
    assert.deepEqual({ ...params }, {
      send_to: 'G-2P5MT76792', link_id: id, cta_location: options.area || 'hero', page_type: 'tours'
    });
    if (id === 'tripadvisor') assert.deepEqual({ ...queue.at(-1)[2] }, { ...params });
  }
});

test('Tripadvisor links respect privacy and ignore synthetic and right clicks', () => {
  const href = 'https://www.tripadvisor.ca/';
  for (const options of [{}, { navigator: { globalPrivacyControl: true } }, { url: 'https://tokyosignaturetours.com/booking-success.html' }]) {
    const { queue, click } = visit(options);
    const before = queue.length;
    click(href, { isTrusted: false });
    click(href, { type: 'auxclick', button: 2 });
    if (options.navigator || options.url) click(href);
    assert.equal(queue.length, before);
  }
});

function settings(options) {
  const { scripts, queue } = visit(options);
  assert.equal(scripts.length, 1);
  const set = queue.findIndex(entry => entry[0] === 'set');
  assert.ok(set >= 0 && set < queue.findIndex(entry => entry.event === 'gtm.js'));
  return queue[set][1];
}

function campaign(measurement) {
  return Object.fromEntries(Object.entries(measurement).filter(([key]) => key.startsWith('campaign_')));
}

test('published GBP tags reach GA4 with a Google referrer or no referrer', () => {
  const expected = { campaign_source: 'google', campaign_medium: 'business_profile', campaign_name: 'gbp' };
  for (const referrer of ['', 'https://maps.google.co.jp/', 'https://maps.app.goo.gl/', 'android-app://com.google.android.apps.maps/']) {
    assert.deepEqual(campaign(settings({ query: gbp, referrer })), expected);
  }
  assert.deepEqual(campaign(settings({ query: gbp + '&utm_content=booking_link' })), {
    ...expected, campaign_content: 'booking_link'
  });
});

test('a copied GBP link preserves the actual referring origin without assigning a campaign', () => {
  for (const host of ['www.instagram.com', 'chatgpt.com', 'google.com.example.org', 'tokyosignaturetours.com']) {
    const referrer = 'https://' + host + '/private-path?message=private';
    const result = settings({ query: gbp, referrer });
    assert.deepEqual(campaign(result), {});
    assert.equal(result.page_referrer, new URL(referrer).origin);
  }
});

test('ordinary search and AI referrals remain attributable to their origins alone', () => {
  for (const referrer of ['', 'https://www.google.com/search?q=private', 'https://chatgpt.com/c/private']) {
    const result = settings({ query: 'utm_source=chatgpt.com&email=guest%40example.org#private', referrer });
    assert.equal(result.page_referrer, referrer ? new URL(referrer).origin : '');
    assert.equal(result.page_location, landing);
    assert.deepEqual(campaign(result), {});
    assert.doesNotMatch(JSON.stringify(result), /private|example\.org/i);
  }
});

test('ambiguous or unrecognized tags never populate campaign fields with visitor input', () => {
  for (const query of [
    gbp + '&utm_source=google', gbp + '&utm_medium=other', gbp + '&utm_campaign=gbp',
    gbp.replace('business_profile', 'organic'), gbp.replace('utm_campaign=gbp', 'utm_campaign=private'),
    'utm_source=google&utm_campaign=gbp'
  ]) {
    assert.deepEqual(campaign(settings({ query })), {}, query);
  }
  for (const extra of ['utm_content=private', 'utm_content=booking_link&utm_content=private']) {
    const result = settings({ query: gbp + '&' + extra + '&utm_term=private&email=private' });
    assert.equal(result.campaign_name, 'gbp');
    assert.equal(result.campaign_content, undefined);
    assert.equal(result.page_location, landing);
    assert.doesNotMatch(JSON.stringify(result), /private/);
  }
});

test('GBP tags do not bypass privacy preferences or enable tracking on the payment-status page', () => {
  for (const options of [
    { navigator: { globalPrivacyControl: true } },
    { navigator: { doNotTrack: '1' } },
    { consent: { analytics: 'denied', expiresAt: Date.now() + 86400000 } },
    { url: 'https://tokyosignaturetours.com/booking-success.html' }
  ]) {
    const { scripts, queue } = visit({ ...options, query: gbp });
    assert.equal(scripts.length, 0);
    assert.equal(queue.length, 0);
  }
});
