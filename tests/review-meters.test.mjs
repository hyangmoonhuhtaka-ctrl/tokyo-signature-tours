import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const client = readFileSync(new URL('../assets/review-meters.js', import.meta.url), 'utf8');

function setup({withGoogle = true, withTripadvisor = true} = {}) {
  function row(scoreSelector, score) {
    return {
      parts: {[scoreSelector]: {textContent: score}},
      icons: Array.from({length:5}, () => ({style: {setProperty(k, v) { this[k] = v; }}})),
      querySelector(s) { return this.parts[s]; },
      querySelectorAll(s) { assert.equal(s, '.source-meter i'); return this.icons; },
      fills() { return this.icons.map(icon => icon.style['--fill']); },
    };
  }
  const google = row('[data-google-rating-score]', '5.0');
  const ta = row('[data-tripadvisor-rating-score]', '3.5');
  const count = google.parts['[data-google-review-count]'] = {textContent:'146'};
  const unit = google.parts['[data-review-unit]'] = {textContent:''};
  const root = {querySelector(s) {
    if (s === '[data-google-review-link]') return withGoogle ? google : null;
    if (s === '[data-company-id="34862508"]') return withTripadvisor ? ta : null;
    assert.fail('Unexpected lookup: ' + s);
  }};
  class Observer {
    constructor(update) { this.update = update; }
    observe(node) { node.update = this.update; }
  }
  runInNewContext(client, {document:{querySelector:() => root}, MutationObserver:Observer});
  function change(node, text) {
    node.textContent = text;
    node.update();
  }
  return {google, ta, count, unit, change,
    stars:google.parts['[data-google-rating-score]'], bubbles:ta.parts['[data-tripadvisor-rating-score]']};
}

test('each row reflects its own initial and refreshed rating', () => {
  const {google, ta, stars, bubbles, change} = setup();
  assert.deepEqual(google.fills(), Array(5).fill('100%'));
  assert.deepEqual(ta.fills(), ['100%', '100%', '100%', '50%', '0%']);
  change(stars, '4.7');
  assert.equal(google.fills()[4], '70%');
  assert.equal(ta.fills()[3], '50%');
  change(bubbles, '—');
  assert.deepEqual(ta.fills(), Array(5).fill('0%'));
  assert.equal(google.fills()[4], '70%');
});

test('Google unit follows its own count, even with no Tripadvisor row', () => {
  const {count, unit, change, google} = setup({withTripadvisor:false});
  assert.equal(unit.textContent, 'reviews');
  change(count, '1');
  assert.equal(unit.textContent, 'review');
  change(count, '2');
  assert.equal(unit.textContent, 'reviews');
  assert.equal(google.fills()[4], '100%');
});

test('Tripadvisor meter works independently of Google, including recovery', () => {
  const {ta, bubbles, change} = setup({withGoogle:false});
  change(bubbles, '6');
  assert.deepEqual(ta.fills(), Array(5).fill('0%'));
  change(bubbles, '5.0');
  assert.deepEqual(ta.fills(), Array(5).fill('100%'));
});
