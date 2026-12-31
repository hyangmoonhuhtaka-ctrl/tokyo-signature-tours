import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const html = read('faq.html');
const script = read('assets/faq-search.js');
const text = s => s.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const answers = Array.from(html.matchAll(/<details[^>]*id="([^"]+)" data-faq-item([^>]*)>\s*<summary>(.*?)<\/summary>([\s\S]*?)<\/details>/g),
  ([, id, attrs, title, body]) => ({
    id, open: attrs.includes('open'), title: text(title), body: text(body),
    dataset: { faqKeywords: attrs.match(/data-faq-keywords="([^"]*)"/)?.[1] }
  }));

test('all 25 FAQ entries keep their visible questions, answers and anchors in JSON-LD', () => {
  const page = Array.from(html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g))
    .flatMap(match => JSON.parse(match[1])['@graph']).find(node => node['@type'] === 'FAQPage');
  assert.equal(page.mainEntity.length, answers.length);
  assert.equal(answers.length, 25);
  assert.equal(new Set(answers.map(item => item.id)).size, answers.length);
  for (const [i, { id, title, body }] of answers.entries()) {
    const question = page.mainEntity[i];
    assert.equal(question['@id'], page.url + '#' + id);
    assert.equal(question.name, title);
    assert.equal(question.acceptedAnswer.text, body, id);
  }
  assert.match(html, /href="\/contact\.html#group-quotes"/);
  assert.match(html, /href="\/contact\.html#day-trips"/);
});

// Run the production listener against the actual questions without a browser dependency.
function setup() {
  const control = () => ({
    value: '', focus() {}, addEventListener(name, callback) { this[name] = callback; }
  });
  const [input, clear, count, empty, form, window] = Array.from({length: 6}, control);
  window.location = { hash: '' };
  const controls = { input, clear, count, empty, search: form };
  const items = answers.map(item => ({ ...item, tagName: 'DETAILS', textContent: item.title + ' ' + item.body }));
  const root = {
    querySelector: selector => controls[selector.slice('[data-faq-'.length, -1)],
    querySelectorAll: () => items
  };
  runInNewContext(script, { document: { querySelectorAll: () => [root] }, window });
  const search = value => {
    input.value = value;
    input.input();
    return items.filter(item => !item.hidden && item.open).map(item => item.id);
  };
  return { input, clear, empty, window, items, search };
}

test('common US trip-planning searches find relevant answers', () => {
  const { search } = setup();
  for (const [id, phrases] of Object.entries({
    'faq-families-children': ['kids', 'Can I bring my kids?', 'How much do kids cost?'],
    'faq-bonvoy-points': ['Bonvoy', 'Marriott points', 'Can I earn Marriott Bonvoy points?'],
    'faq-hotel-meeting': ['luxury hotel', 'hotel pickup', 'Is hotel pick-up included?', 'Can you pick us up at our hotel?'],
    'faq-tour-prices': ['7 guests', 'seven people', 'eight guests', '8 guests', 'nine people', '9+ guests', 'large groups', 'Can we book for 7 guests?'],
    'faq-transportation': ['subway', 'Can we take the metro?', 'taxi fare'],
    'faq-mobility-accessibility': ['miles', 'How many miles do we walk?', 'wheelchair accessible', 'older travelers'],
    'faq-booking-process': ['credit card', 'Can I pay by credit card?', 'Do you take credit cards?'],
    'faq-day-trips': ['Mt. Fuji', 'Mount Fuji', 'Nikkō'],
    'faq-cancellation-changes': ['72 hours', 'refund']
  })) {
    for (const phrase of phrases) assert.ok(search(phrase).includes(id), phrase);
  }
  assert.deepEqual(search('7'), ['faq-tour-prices']);
  for (const item of answers) assert.ok(search(item.title).includes(item.id), item.title);
});

test('no results, clearing and shared FAQ links preserve accordion behavior', () => {
  const { input, clear, empty, window, items, search } = setup();
  assert.deepEqual(search('zzzzzz'), []);
  assert.equal(empty.hidden, false);
  clear.click();
  assert.equal(empty.hidden, true);
  assert.deepEqual(items.map(item => item.open), answers.map(item => item.open));
  search('kids');
  window.location.hash = '#faq-day-trips';
  window.hashchange();
  assert.equal(input.value, '');
  assert.ok(items.every(item => !item.hidden));
  assert.ok(items.find(item => item.id === 'faq-day-trips').open);
});
