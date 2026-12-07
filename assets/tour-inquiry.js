/* Shared by the home and tours calculators and the contact page. */
(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const shell = byId('booking');
  const contact = byId('inquiry-selection');
  if (!shell && !contact) return;

  // Preserve only explicit choices in this tab. Never store draft text or prices.
  const key = 'tst.tourChoices.v1';
  const hours = [4, 6, 8];
  const sizes = [1, 2, 3, 4, 5, 6];
  let duration, guests, draft;
  function restore() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(key) || '{}') || {};
      duration = hours.includes(saved.duration) ? saved.duration : null;
      guests = sizes.includes(saved.guests) ? saved.guests : null;
    } catch { /* The calculator also works without storage. */ }
    render();
  }

  function save() {
    try {
      if (duration || guests) sessionStorage.setItem(key, JSON.stringify({duration, guests}));
      else sessionStorage.removeItem(key);
    } catch { /* Storage may be disabled. */ }
    render();
  }

  // Read the published HTML table on each page. No third price list in JS.
  const totals = new Map();
  document.querySelectorAll('[data-price-total]').forEach(({dataset: d}) => {
    const price = Number(d.priceTotal);
    if (Number.isFinite(price) && price > 0) totals.set(d.priceDuration + '-' + d.priceGuests, price);
  });
  const party = n => n + (n === 1 ? ' guest' : ' guests');
  const usd = n => 'USD ' + (Number.isInteger(n) ? n : n.toFixed(2));
  const text = (id, value) => { const el = byId(id); if (el) el.textContent = value; };
  const durationButtons = document.querySelectorAll('#booking [data-duration]');
  const guestButtons = document.querySelectorAll('#booking [data-guests]');
  const preview = byId('inquiry-preview');
  const copy = byId('copy-inquiry');
  const reset = byId('clear-inquiry');
  const edit = byId('edit-inquiry');

  function render() {
    const groupQuote = Boolean(contact && location.hash === '#group-quotes');
    const n = groupQuote ? null : guests;
    const chosen = Boolean(duration && n);
    const sampleSize = n || 2;
    const sampleDuration = duration || 4;
    const total = totals.get(sampleDuration + '-' + sampleSize);
    const quoted = Boolean(chosen && total);
    if (shell) {
      text('inquiry-rate-label', (n ? 'Estimated totals for ' : 'Example totals for ') + party(sampleSize) + ' (USD)');
      durationButtons.forEach(btn => {
        const h = Number(btn.dataset.duration);
        btn.setAttribute('aria-pressed', String(h === duration));
        const amount = totals.get(h + '-' + sampleSize);
        btn.querySelector('.seg-tag').textContent = amount ? '$' + amount : 'Ask us';
      });
      guestButtons.forEach(btn => btn.setAttribute('aria-pressed', String(Number(btn.dataset.guests) === n)));
      // Omit price context from analytics until both choices were made.
      const fields = {tourDuration: duration, groupSize: n, totalPriceUsd: quoted ? total : null,
        pricePerPersonUsd: quoted ? Number((total / n).toFixed(2)) : null};
      Object.entries(fields).forEach(([field, value]) => {
        if (value) shell.dataset[field] = String(value);
        else delete shell.dataset[field];
      });
      text('summaryHeading', chosen ? 'Your selection' : 'Example price');
      text('summaryLine', sampleDuration + ' hours · ' + party(sampleSize));
      text('summaryPrice', total ? usd(total) + ' total' : 'Ask us for a quote');
      text('stickyLine', chosen ? duration + 'h · ' + party(n) : duration ? duration + 'h · choose guests' : n ? party(n) + ' · choose hours' : '4, 6 or 8 hours');
      text('stickyPrice', quoted ? usd(total) + ' total' : 'See prices');
      for (const id of ['summaryTotal', 'stickyTotal']) {
        const el = byId(id);
        if (!el) continue;
        el.hidden = !total || sampleSize === 1 || (id === 'stickyTotal' && !chosen);
        el.textContent = el.hidden ? '' : usd(total / sampleSize) + '/person';
      }
    }
    if (contact) {
      text('inquiry-choice', [duration && duration + ' hours', groupQuote ? '7+ guests · custom quote' : n && party(n)].filter(Boolean).join(' · '));
      contact.hidden = !duration && !n && !groupQuote;
      edit.hidden = groupQuote;
    }
    reset.hidden = !(duration || n) || groupQuote;
    draft = [
      'Hello Tokyo Signature Tours,', '',
      groupQuote ? 'Could you check availability and provide a group quote?' : 'Could you check availability for a private Tokyo tour?',
      'Preferred date: [add your date]',
      'Tour length: ' + (duration ? duration + ' hours' : 'Flexible, please advise'),
      'Group size: ' + (groupQuote ? '[enter number of guests, 7 or more]' : n ? party(n) : '[enter number of guests]'),
      ...(quoted ? ['Estimated group total: ' + usd(total)] : []),
      'Hotel area and interests (optional): ', '',
      'Please confirm the final price and next steps. Thank you!'
    ].join('\n');

    const body = encodeURIComponent(draft);
    document.querySelectorAll('a[href^="https://wa.me/819084350822"], a[href^="mailto:info@tokyosignaturetours.com"]').forEach(link => {
      link.href = link.protocol === 'mailto:'
        ? 'mailto:info@tokyosignaturetours.com?subject=Private%20Tokyo%20Tour%20Inquiry&body=' + body
        : 'https://wa.me/819084350822?text=' + body;
      if (link.matches('[data-cta-location="booking"],[data-cta-location="sticky"]')) {
        link.dataset.contactSelection = String(quoted);
      }
    });
    preview.value = draft;
    preview.hidden = true;
    text('inquiry-status', '');
    copy.hidden = false;
  }

  durationButtons.forEach(btn => btn.addEventListener('click', () => {
    duration = Number(btn.dataset.duration);
    save();
  }));
  guestButtons.forEach(btn => btn.addEventListener('click', () => {
    guests = Number(btn.dataset.guests);
    save();
  }));
  document.querySelectorAll('[data-sample-preset]').forEach(link => link.addEventListener('click', () => {
    duration = Number(link.dataset.samplePreset);
    save(); // Only change duration. Keep the party size from the calculator.
  }));
  reset.addEventListener('click', () => {
    duration = guests = null;
    save();
    (durationButtons[0] || copy).focus();
  });
  copy.addEventListener('click', async () => {
    const message = draft;
    try {
      await navigator.clipboard.writeText(message);
      if (message === draft) text('inquiry-status', 'Copied. Paste into an email to info@tokyosignaturetours.com.');
    } catch {
      preview.hidden = false;
      preview.focus();
      preview.select();
      text('inquiry-status', 'Copy the selected message and email info@tokyosignaturetours.com.');
    }
  });

  if (shell) {
    const desktop = matchMedia('(min-width: 900px)');
    const bar = () => {
      byId('stickyBuy').style.display = desktop.matches ? 'none' : 'block';
      document.body.classList.toggle('has-sticky', !desktop.matches);
    };
    if (desktop.addEventListener) desktop.addEventListener('change', bar);
    else desktop.addListener(bar);
    bar();
  }
  if (contact) addEventListener('hashchange', render);
  addEventListener('pageshow', event => { if (event.persisted) restore(); });
  restore();
})();
