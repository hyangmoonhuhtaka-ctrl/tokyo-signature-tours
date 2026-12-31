(function () {
  'use strict';

  // Keep every answer in the HTML. Search is an optional enhancement.
  const normalize = (value) => value.normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('en')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

  // Match the language in the answers without changing the visitor’s wording.
  const synonyms = new Map([
    ['kid', 'child'], ['kids', 'child'], ['toddlers', 'child'], ['toddler', 'child'],
    ['seven', '7'], ['eight', '8'], ['nine', '9'], ['people', 'guest'], ['adults', 'adult'],
    ['metro', 'subway'], ['cards', 'card'], ['km', 'kilometer'],
    ['cost', 'price'], ['costs', 'price'], ['included', 'include'],
    ['accessible', 'mobility'], ['tipping', 'tip']
  ]);
  const filler = new Set(('a about an and are at by can could do does for from how i in is it many ' +
    'me much my of on our the to us we what will with would you your bring offer take use').split(' '));
  function searchTerms(query) {
    if (!query) return [];
    const words = query.replace(/\bpick (?:me |us )?up\b/g, 'pickup')
      .replace(/\blarge (?:groups?|party|parties)\b/g, '9 guests')
      .replace(/\bolder (?:adults|travelers|guests)\b/g, 'seniors').split(' ');
    const keywords = words.filter(word => !filler.has(word));
    // Keep broad searches like “how do I book?” useful on their own.
    const topics = keywords.filter(word => !['book', 'tour', 'tours', 'tokyo'].includes(word));
    return topics.length ? topics : keywords.length ? keywords : words;
  }

  function matchesTerm(answer, term) {
    // A party of 7 should not match the 72-hour cancellation policy.
    const word = synonyms.get(term) || term;
    if (/^\d+$/.test(word)) return (' ' + answer + ' ').includes(' ' + word + ' ');
    return answer.includes(word) || (term !== word && answer.includes(term));
  }

  document.querySelectorAll('[data-faq-root]').forEach((root) => {
    const form = root.querySelector('[data-faq-search]');
    const input = root.querySelector('[data-faq-input]');
    const clear = root.querySelector('[data-faq-clear]');
    const count = root.querySelector('[data-faq-count]');
    const empty = root.querySelector('[data-faq-empty]');
    const items = Array.from(root.querySelectorAll('[data-faq-item]'));
    if (!form || !input || !clear || !count || !empty || !items.length) return;

    const searchable = items.map((item) => normalize(
      item.textContent + ' ' + (item.dataset.faqKeywords || '')
    ));
    let savedOpenStates = null;

    const filter = () => {
      const query = normalize(input.value);
      const tokens = searchTerms(query);
      if (tokens.length && !savedOpenStates) {
        savedOpenStates = items.map((item) => item.open);
      }
      let matches = 0;
      items.forEach((item, index) => {
        const matchesQuery = tokens.every((token) => matchesTerm(searchable[index], token));
        item.hidden = !matchesQuery;
        if (matchesQuery) matches += 1;
        if (item.tagName === 'DETAILS') {
          if (tokens.length) item.open = matchesQuery;
          else if (savedOpenStates) item.open = savedOpenStates[index];
        }
      });
      if (!tokens.length) savedOpenStates = null;
      count.textContent = tokens.length
        ? (matches === 1 ? '1 matching question.' : `${matches} of ${items.length} questions match your search.`)
        : `Showing all ${items.length} questions.`;
      empty.hidden = matches !== 0;
      clear.disabled = !input.value;
    };

    const clearSearch = () => {
      input.value = '';
      filter();
      input.focus();
    };

    input.addEventListener('input', filter);
    input.addEventListener('search', filter);
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && input.value) {
        event.preventDefault();
        clearSearch();
      }
    });
    clear.addEventListener('click', clearSearch);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      filter();
    });
    form.addEventListener('reset', (event) => {
      event.preventDefault();
      clearSearch();
    });

    // Shared links to individual answers also work after a search.
    const openLinkedAnswer = () => {
      let id;
      try { id = decodeURIComponent(window.location.hash.slice(1)); }
      catch (_) { return; }
      const target = items.find((item) => item.id === id);
      if (!target) return;
      input.value = '';
      filter();
      if (target.tagName === 'DETAILS') target.open = true;
    };
    window.addEventListener('hashchange', openLinkedAnswer);
    filter();
    openLinkedAnswer();
    form.hidden = false;
    count.hidden = false;
  });
})();
