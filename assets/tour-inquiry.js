/* Tokyo Signature Tours — one local selection, never an automatic submission. */
(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const shell = byId('booking'), contact = byId('inquiry-selection');
  const panel = byId('tour-preferences');
  if (!panel || (!shell && !contact)) return;
  const date = byId('tour-date'), pace = byId('tour-pace'), interest = byId('tour-interest');
  const compare = byId('compare-party'), lengthChoice = byId('contact-hours'), sizeChoice = byId('contact-party');
  const preview = byId('inquiry-preview'), copy = byId('copy-inquiry'), reset = byId('clear-inquiry');
  const durationButtons = document.querySelectorAll('#booking [data-duration]');
  const guestButtons = document.querySelectorAll('#booking [data-guests]');
  const cards = document.querySelectorAll('[data-compare-hours]');
  const key = 'tst.tourChoices.v1';
  const hours = [4,6,8], sizes = [1,2,3,4,5,6,7];
  const paceLabels = new Map([['relaxed','A relaxed pace with more breaks'],['minimal','As little walking as possible'],['active','An active day on foot']]);
  const interestLabels = new Map([['culture','History and culture'],['food','Local food and markets'],['design','Design and shopping'],['family','Family-friendly discoveries']]);
  // Only a fixed travel style travels in links. No names, dates or prices enter the URL.
  const style = byId('review-trip-style');
  const themes = new Map([
    ['families', ['Family time', 'Tell us what your children love and their ages so we can plan stops for everyone.', 'We’d love a day the whole family can enjoy.']],
    ['seniors', ['A comfortable pace', 'Tell us how far you’d like to walk and where a break would be welcome.', 'We’d appreciate a route that fits our walking pace, with time for breaks.']],
    ['first-visit', ['First visit', 'Share one place you’d love to see or something you’d like to learn on your first day.', 'I’d love a first introduction to Tokyo and some tips for exploring on my own.']],
    ['multi-day', ['Multiple days', 'Share your dates and cities. Each estimate covers one Tokyo tour. We’ll quote the full trip separately.', 'I’m interested in a multi-day itinerary and would appreciate a quote for the full trip.']],
    ['food', ['Local food', 'Share favorite dishes and any dietary restrictions when you send your message.', 'I’d love to include local food stops that suit my preferences.']],
    ['work-and-family', ['Work or short stay', 'Tell us when you’re free and where you need to be afterward.', 'I’d appreciate a route that fits my schedule and ends near my next stop.']]
  ]);
  const incoming = new URLSearchParams(location.search).getAll('style');
  const fromReviews = style && incoming.length === 1 && themes.has(incoming[0]);
  const themeLinks = fromReviews ? [...document.querySelectorAll('a[href^="/contact.html"], a[href^="/tours.html"]')] : [];
  function themedPath(path) {
    const url = new URL(path,location.href);
    if (themes.has(style?.value)) url.searchParams.set('style',style.value);
    else url.searchParams.delete('style');
    return url.pathname + url.search + url.hash;
  }
  function reflectTheme() {
    if (!fromReviews) return;
    text('review-trip-hint', themes.get(style.value)?.[1] || 'We’ll leave the choice of travel style open.');
    for (const link of themeLinks) link.setAttribute('href',themedPath(link.href));
  }
  if (fromReviews) {
    for (const [slug,[title]] of themes) style.add(new Option(title,slug));
    byId('review-trip').hidden = false;
  }
  let duration, guests, draft;
  const text = (id, value) => { const el = byId(id); if (el) el.textContent = value; };
  const party = n => n === 7 ? '7+ guests' : n + (n === 1 ? ' guest' : ' guests');
  const usd = n => 'USD ' + (Number.isInteger(n) ? n : n.toFixed(2));
  const today = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0,10);
  function validDate(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || s < today()) return false;
    const d = new Date(s + 'T00:00:00Z');
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === s;
  }

  // Never take amounts from a URL, session or form. Contact uses a snapshot of the published table.
  const totals = new Map();
  document.querySelectorAll('[data-price-total]').forEach(({dataset: d}) => {
    const price = Number(d.priceTotal);
    if (Number.isFinite(price) && price > 0) totals.set(d.priceDuration + '-' + d.priceGuests, price);
  });
  if (contact) {
    try {
      const matrix = JSON.parse(byId('contact-rates').textContent);
      for (const h of hours) matrix[h].forEach((p,i) => {
        if (i < 6 && Number.isFinite(p) && p > 0) totals.set(h + '-' + (i+1),p);
      });
    } catch { /* The request still works without an estimate. */ }
  }
  function restore() {
    let prev = {};
    if (fromReviews) {
      const slug = new URLSearchParams(location.search).get('style');
      style.value = themes.has(slug) ? slug : '';
      reflectTheme();
    }
    try { prev = JSON.parse(sessionStorage.getItem(key) || '{}') || {}; }
    catch { /* The page works with storage blocked. */ }
    duration = hours.includes(prev.duration) ? prev.duration : null;
    guests = sizes.includes(prev.guests) ? prev.guests : null;
    if (contact && location.hash === '#group-quotes') guests = 7;
    date.min = today();
    date.value = typeof prev.date === 'string' && validDate(prev.date) ? prev.date : '';
    pace.value = paceLabels.has(prev.pace) ? prev.pace : '';
    interest.value = interestLabels.has(prev.interest) ? prev.interest : '';
    render();
  }
  function save() {
    const choices = {duration, guests};
    if (validDate(date.value)) choices.date = date.value;
    if (paceLabels.has(pace.value)) choices.pace = pace.value;
    if (interestLabels.has(interest.value)) choices.interest = interest.value;
    try {
      if (Object.values(choices).some(Boolean)) sessionStorage.setItem(key,JSON.stringify(choices));
      else sessionStorage.removeItem(key);
    } catch { /* No persistence required. */ }
    render();
  }
  function render() {
    const group = guests === 7, n = guests, h = duration;
    const sampleN = n || 2, sampleH = h || 4;
    const total = group ? null : totals.get(sampleH + '-' + sampleN);
    const chosen = Boolean(h && n), quoted = Boolean(chosen && total);
    const dateOK = validDate(date.value);
    const error = (date.value && !dateOK) || date.validity?.badInput;
    text('date-note',error ? 'Choose today or a later date in Tokyo. This date is left out of your message.' : '');
    date.setAttribute('aria-invalid',String(Boolean(error)));
    if (compare) {
      compare.value = String(sampleN);
      cards.forEach(btn => {
        const choice = Number(btn.dataset.compareHours);
        btn.setAttribute('aria-pressed',String(h === choice));
        const amount = totals.get(choice + '-' + sampleN);
        const label = document.querySelector('[data-compare-price="' + choice + '"]');
        label.textContent = amount ? usd(amount) + ' total' : 'Custom quote';
      });
    }
    if (shell) {
      text('inquiry-rate-label', group ? 'We’ll prepare a custom quote for your group.' : (n ? 'Estimated totals for ' : 'Example totals for ') + party(sampleN) + ' (USD)');
      durationButtons.forEach(btn => {
        const opt = Number(btn.dataset.duration);
        btn.setAttribute('aria-pressed', String(opt === h));
        const amount = totals.get(opt + '-' + sampleN);
        btn.querySelector('.seg-tag').textContent = amount ? '$' + amount : 'Custom quote';
      });
      guestButtons.forEach(btn => btn.setAttribute('aria-pressed',String(Number(btn.dataset.guests) === n)));
      const fields = {tourDuration:h,groupSize:group ? null : n,totalPriceUsd:quoted ? total : null,
        pricePerPersonUsd:quoted ? Number((total / n).toFixed(2)) : null};
      Object.entries(fields).forEach(([field,value]) => {
        if (value) shell.dataset[field] = String(value);
        else delete shell.dataset[field];
      });
      text('summaryHeading', group || chosen ? 'Your selection' : 'Example price');
      text('summaryLine', (group && !h ? 'Flexible duration' : sampleH + ' hours') + ' · ' + party(sampleN));
      text('summaryPrice', total ? usd(total) + ' total' : 'Custom quote');
      text('stickyLine', chosen ? h + 'h · ' + party(n) : h ? h + 'h · choose guests' : n ? party(n) + ' · choose hours' : '4, 6 or 8 hours');
      text('stickyPrice', group ? 'Custom quote' : quoted ? usd(total) + ' total' : 'See prices');
      for (const id of ['summaryTotal','stickyTotal']) {
        const el = byId(id);
        if (!el) continue;
        el.hidden = !total || sampleN === 1 || (id === 'stickyTotal' && !chosen);
        el.textContent = el.hidden ? '' : usd(total/sampleN) + '/person';
      }
    }
    if (contact) {
      lengthChoice.value = h ? String(h) : '';
      sizeChoice.value = n ? String(n) : '';
      text('inquiry-choice',[h && h + ' hours',n && party(n),group ? 'Custom quote' : quoted && 'Estimated ' + usd(total) + ' total'].filter(Boolean).join(' · '));
      contact.hidden = !h && !n;
      byId('edit-inquiry').hidden = group;
    }
    const theme = fromReviews && themes.get(style.value);
    const multiDay = theme && style.value === 'multi-day';
    reset.hidden = !(h || n || date.value || pace.value || interest.value || theme);
    draft = [
      'Hello Tokyo Signature Tours,','',
      group ? 'Could you check availability and provide a group quote for a private Tokyo tour?' : 'Could you check availability for a private Tokyo tour?',
      ...(theme ? [theme[2]] : []),
      ...(dateOK ? ['Preferred date in Tokyo: ' + new Date(date.value+'T00:00:00Z').toLocaleDateString('en-US',{timeZone:'UTC',year:'numeric',month:'long',day:'numeric'})] : []),
      'Tour length: ' + (h ? h + ' hours' : 'Flexible, please advise'),
      ...(n ? ['Group size: ' + (group ? '7 or more guests' : party(n))] : []),
      ...(quoted ? [(multiDay ? 'Estimated group total for one Tokyo tour: ' : 'Estimated group total: ') + usd(total)] : []),
      ...(paceLabels.has(pace.value) ? ['Walking pace: ' + paceLabels.get(pace.value)] : []),
      ...(interestLabels.has(interest.value) ? ['Interests: ' + interestLabels.get(interest.value)] : []),
      'How I found you (optional: Google Maps, Google Search, AI assistant, or other):',
      '','Please confirm the final price and next steps. Thank you!'
    ].join('\n');
    const body = encodeURIComponent(draft);
    document.querySelectorAll('a[href^="https://wa.me/819084350822"], a[href^="mailto:info@tokyosignaturetours.com"]').forEach(link => {
      link.href = link.protocol === 'mailto:'
        ? 'mailto:info@tokyosignaturetours.com?subject=Private%20Tokyo%20Tour%20Inquiry&body=' + body
        : 'https://wa.me/819084350822?text=' + body;
      if (link.matches('[data-cta-location="booking"],[data-cta-location="sticky"]')) link.dataset.contactSelection = String(quoted);
    });
    preview.value = draft;
    text('inquiry-status','');
    panel.hidden = copy.hidden = false;
  }
  durationButtons.forEach(btn => btn.addEventListener('click',()=>{duration=Number(btn.dataset.duration);save()}));
  guestButtons.forEach(btn => btn.addEventListener('click',()=>{guests=Number(btn.dataset.guests);save()}));
  document.querySelectorAll('[data-sample-preset]').forEach(link=>link.addEventListener('click',()=>{
    duration=Number(link.dataset.samplePreset);save();
  }));
  const chooseParty = el => {
    const n = Number(el.value);
    guests = sizes.includes(n) ? n : null;
    if (contact && location.hash === '#group-quotes' && guests !== 7) history.replaceState(history.state,'',location.pathname + location.search);
    save();
  };
  if (compare) {
    compare.addEventListener('change',()=>chooseParty(compare));
    cards.forEach(btn=>btn.addEventListener('click',()=>{
      duration=Number(btn.dataset.compareHours);
      chooseParty(compare);
      if (guests === 7) { location.assign(themedPath('/contact.html#group-quotes')); return; }
      panel.focus({preventScroll:true});
      const summary=byId('summaryHeading').closest('.mini-row');
      summary.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
    }));
  }
  if (contact) {
    lengthChoice.addEventListener('change',()=>{duration=Number(lengthChoice.value) || null;save()});
    sizeChoice.addEventListener('change',()=>chooseParty(sizeChoice));
    addEventListener('hashchange',()=>{if(location.hash==='#group-quotes'){guests=7;save()}});
  }
  for (const field of [date,pace,interest]) field.addEventListener('change',save);
  date.addEventListener('input',save);
  function updateTheme() {
    if (!fromReviews) return;
    try { history.replaceState(history.state,'',themedPath(location.href)); }
    catch { /* Editing a request also works in restricted browsers. */ }
    reflectTheme();
    render();
  }
  if (fromReviews) style.addEventListener('change',updateTheme);
  reset.addEventListener('click',()=>{
    if (fromReviews) { style.value = ''; updateTheme(); }
    duration = null;
    date.value = pace.value = interest.value = '';
    byId('draft-panel').open = false;
    chooseParty({value:''});
    (durationButtons[0] || lengthChoice).focus();
  });
  copy.addEventListener('click',async()=>{
    const message=draft;
    try {
      await navigator.clipboard.writeText(message);
      if (message===draft) text('inquiry-status','Copied. Paste into WhatsApp or an email to info@tokyosignaturetours.com.');
    } catch {
      byId('draft-panel').open = true;
      preview.focus();preview.select();
      text('inquiry-status','Copy the selected message and paste it into WhatsApp or email.');
    }
  });
  if (shell) {
    const desktop = matchMedia('(min-width: 900px)');
    const bar = () => {
      byId('stickyBuy').style.display = desktop.matches ? 'none' : 'block';
      document.body.classList.toggle('has-sticky', !desktop.matches);
    };
    if (desktop.addEventListener) desktop.addEventListener('change',bar);
    else desktop.addListener(bar);
    bar();
  }
  addEventListener('pageshow',event=>{if(event.persisted) restore()});
  restore();
})();
