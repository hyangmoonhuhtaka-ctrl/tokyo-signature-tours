import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const origin = 'https://tokyosignaturetours.com';
const guides = [
  ['/first-day-in-tokyo-private-tour.html', 'first_day', 'first-visit'],
  ['/private-tokyo-tours-for-seniors.html', 'seniors', 'seniors']
];
const scripts = ['analytics', 'contact-tracking'].map(name =>
  readFileSync(new URL('../assets/' + name + '.js', import.meta.url), 'utf8'));

// Exercise both capture listeners on the same click. No network or tag loader.
function visit(path, { navigator = {}, consent, referrer = '', elements = {} } = {}) {
  const location = new URL(path, origin);
  const window = { location, dataLayer: [] };
  const tags = [], clicks = [];
  class Link extends URL {
    dataset = {};
    getAttribute(name) { return name === 'href' ? this.href : null; }
    matches(selector) { return !!this.plan && selector === '.story-plan'; }
    closest(selector) {
      if (selector === 'a[href]') return this;
      if (this.topic && selector === '#guest-stories article.story') return { id: this.topic };
      if (this.plan && selector.split(', ').includes('.story-plan')) return this;
      if (this.itinerary && selector === '.story-itinerary') return this;
      return null;
    }
  }
  const document = {
    referrer, createElement: () => ({}), head: { appendChild: tag => tags.push(tag) },
    getElementById: id => elements[id] ?? null,
    addEventListener(type, handler) { if (type === 'click') clicks.push(handler); }
  };
  const context = { window, document, navigator, location, Element: Link, URL, URLSearchParams,
    localStorage: { getItem: () => JSON.stringify(consent ?? null) } };
  for (const script of scripts) runInNewContext(script, context);
  const queue = window.dataLayer;
  function click(href, attributes = {}) {
    const target = Object.assign(new Link(href, location), attributes);
    const start = queue.length;
    for (const handler of clicks) handler({ type: 'click', isTrusted: true, target });
    return queue.slice(start).map(item => item.event ? item : {event: item[1], ...item[2]});
  }
  return { queue, tags, click };
}

function checkSiteClick(events, page, id, additional = []) {
  assert.deepEqual(events.map(e => e.event), ['site_click', ...additional]);
  assert.equal(events[0].page_type, page);
  assert.equal(events[0].link_id, id);
  assert.equal(events[0].cta_location, 'body');
}

test('planning links in either direction and plain booking links only count as site clicks', () => {
  const reviews = visit('/reviews.html');
  for (const [path, id, topic] of guides) {
    checkSiteClick(reviews.click(path, { topic, itinerary: true }), 'reviews', 'to_' + id);
    for (const alias of [path, path.slice(0,-5), path.slice(0,-5) + '/']) {
      const { click, tags, queue } = visit(alias);
      assert.equal(tags.length, 1);
      assert.equal(queue.filter(item => item.event === 'gtm.js').length, 1);
      assert.equal(queue.filter(item => item[1] === 'page_view').length, 0);
      checkSiteClick(click('/reviews.html#' + topic), id, 'to_reviews');
      checkSiteClick(click('/tours.html#booking'), id, 'price');
      checkSiteClick(click('/tours.html#group-prices'), id, 'price');
    }
  }
});

test('advisor email is independent of the guest quote and review selection', () => {
  const { click } = visit('/contact.html', { elements: {
    'tour-preferences': { dataset: { inquiryType: 'day_trip', inquiryDetails: 'date_and_party' } },
    'review-trip-style': { value: 'families' }
  } });
  const email = 'mailto:info@tokyosignaturetours.com';
  const guest = click(email).find(e => e.event === 'contact_click');
  assert.equal(guest.inquiry_type, 'day_trip');
  assert.equal(guest.travel_style, 'families');
  const events = click(email, { dataset: { fixedInquiry: '' } });
  const advisor = events.find(e => e.event === 'contact_click');
  assert.equal(advisor.contact_method, 'email');
  assert.equal(advisor.inquiry_type, undefined);
  assert.equal(advisor.inquiry_details, undefined);
  assert.equal(advisor.travel_style, undefined);
  assert.ok(!events.some(e => e.event === 'review_engagement'));
});

test('review booking CTAs still report the correct travel style and placement', () => {
  const { click } = visit('/reviews.html');
  for (const [, , topic] of guides) {
    for (const itinerary of [false, true]) {
      const events = click('/tours.html?style=' + topic + '#booking', { topic, itinerary, plan: true });
      checkSiteClick(events, 'reviews', 'price', ['review_engagement']);
      assert.equal(events[1].review_action, 'plan_tour');
      assert.equal(events[1].travel_style, topic);
      assert.equal(events[1].placement, itinerary ? 'itinerary' : 'lead');
    }
  }
});

test('new pages classify both contact methods and keep private input out of the queue', () => {
  const gbp = '?utm_source=google&utm_medium=business_profile&utm_campaign=gbp&extra=TEST_INPUT';
  for (const [path, id] of guides) {
    for (const source of ['https://chatgpt.com', 'https://www.bing.com']) {
      const { queue, click } = visit(path + gbp + '#TEST_INPUT', { referrer: source + '/TEST_INPUT' });
      const settings = queue.find(item => item[0] === 'set')[1];
      assert.equal(settings.page_referrer, source);
      assert.equal(settings.page_location, origin + path);
      assert.equal(settings.campaign_name, undefined);
      for (const [href, method] of [['mailto:?body=TEST_INPUT', 'email'], ['https://wa.me/test?text=TEST_INPUT', 'whatsapp']]) {
        const events = click(href);
        checkSiteClick(events, id, method, ['contact_click']);
        assert.equal(events[1].page_type, id);
        assert.equal(events[1].page_path, path);
        assert.equal(events[1].contact_method, method);
        assert.equal(events[1].lead_source, id + '_body_' + method);
      }
      assert.doesNotMatch(JSON.stringify(queue), /TEST_INPUT/);
    }
  }
});

test('privacy opt-outs, unknown paths, confirmation and preview pages prevent both listeners from tracking', () => {
  for (const [path] of guides) {
    for (const { queue, tags, click } of [
      visit(path, { navigator: { globalPrivacyControl: true } }),
      visit(path, { navigator: { doNotTrack: '1' } }),
      visit(path, { consent: { analytics: 'denied', expiresAt: Date.now() + 3600000 } }),
      visit('http://127.0.0.1' + path), visit(path + '-unknown'), visit('/booking-success.html')
    ]) {
      click('/reviews.html');
      click('mailto:?body=TEST_INPUT');
      assert.equal(tags.length, 0);
      assert.equal(queue.length, 0);
    }
  }
});
