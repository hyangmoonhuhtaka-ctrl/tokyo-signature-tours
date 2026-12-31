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
  const area = byId('tour-area');
  const exact = byId('exact-party'), time = byId('group-time');
  const destination = byId('trip-destination'), hotel = byId('trip-hotel'), request = byId('trip-request');
  const customFields = [exact,time,destination,hotel,request].filter(Boolean);
  const trips = new Map([['day','Day trip from Tokyo'],['fuji','Mount Fuji'],['hakone','Hakone'],['kamakura','Kamakura'],['nikko','Nikko'],['other','Other destination']]);
  const isDayTrip = () => !!area && trips.has(area.value);
  const key = 'tst.tourChoices.v2', legacy = 'tst.tourChoices.v1';
  // Only v2 has exact groups of seven and eight. Nine stands for a quote, never an exact count.
  const hours = [4,6,8], sizes = [1,2,3,4,5,6,7,8,9];
  function showFields(id, visible) {
    const wrapper = byId(id);
    if (!wrapper) return;
    wrapper.hidden = !visible;
    wrapper.querySelectorAll('input,select,textarea').forEach(field => { field.disabled = !visible; });
  }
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
    const hint = isDayTrip() && style.value === 'multi-day'
      ? 'Tell us where this day trip fits into your visit.' : themes.get(style.value)?.[1];
    text('review-trip-hint', hint || 'We’ll leave the choice of travel style open.');
    for (const link of themeLinks) link.setAttribute('href',themedPath(link.href));
  }
  if (fromReviews) {
    for (const [slug,[title]] of themes) style.add(new Option(title,slug));
    byId('review-trip').hidden = false;
  }
  let duration, guests, draft, subject, cleared = 0;
  // A tracked link must never expose a guest's draft in the click URL.
  // If measurement is off, retain direct native links (including copy link).
  const tracking = Boolean(window.__tstAnalyticsActive);
  const contactLinks = new Set(document.querySelectorAll(
    'a[href^="https://wa.me/819084350822"], a[href^="mailto:info@tokyosignaturetours.com"]:not([data-fixed-inquiry])'
  ));
  function recipient(link) {
    return link.protocol === 'mailto:' ? 'mailto:info@tokyosignaturetours.com' : 'https://wa.me/819084350822';
  }
  function messageURL(link) {
    const query = link.protocol === 'mailto:' ? '?subject=' + encodeURIComponent(subject) + '&body=' : '?text=';
    return recipient(link) + query + encodeURIComponent(draft);
  }
  function openInquiry(event) {
    if (event.defaultPrevented || (event.type === 'auxclick' && event.button !== 1)) return;
    const link = event.target.closest?.('a');
    if (!contactLinks.has(link)) return;
    event.preventDefault();
    // A detached link keeps the actual handoff out of document-level click listeners.
    const action = document.createElement('a');
    action.href = messageURL(link);
    action.rel = 'noopener noreferrer';
    action.target = event.ctrlKey || event.metaKey || event.shiftKey || event.button === 1 ? '_blank' : link.target;
    action.click();
  }
  if (tracking) {
    window.addEventListener('click', openInquiry);
    window.addEventListener('auxclick', openInquiry);
  }
  const text = (id, value) => { const el = byId(id); if (el) el.textContent = value; };
  const party = n => n === 9 ? '9+ guests' : n + (n === 1 ? ' guest' : ' guests');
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
        if (i < 8 && Number.isFinite(p) && p > 0) totals.set(h + '-' + (i+1),p);
      });
    } catch { /* The request still works without an estimate. */ }
  }
  function loadChoices() {
    try {
      const current = sessionStorage.getItem(key);
      if (current) return JSON.parse(current) || {};
      const old = JSON.parse(sessionStorage.getItem(legacy) || '{}') || {};
      if (!(old.guests >= 1 && old.guests <= 6)) delete old.guests;
      return old;
    } catch { return null; }
  }
  function saveChoices() {
    const choices = {duration, guests};
    if (isDayTrip()) choices.destination = area.value;
    if (validDate(date.value)) choices.date = date.value;
    if (paceLabels.has(pace.value)) choices.pace = pace.value;
    if (interestLabels.has(interest.value)) choices.interest = interest.value;
    try {
      if (Object.values(choices).some(Boolean)) sessionStorage.setItem(key,JSON.stringify(choices));
      else sessionStorage.removeItem(key);
      sessionStorage.removeItem(legacy);
    } catch { /* The page works with storage blocked. */ }
  }
  // History entries keep the mode and selected options only. Never store a draft here.
  const modeHash = () => isDayTrip() ? '#day-trips' : guests === 9 ? '#group-quotes' : '';
  function rememberMode(change = false) {
    const hash = contact && change ? modeHash() : location.hash;
    const previous = history.state?.tstQuote;
    const next = {duration,guests,area:area?.value || '',cleared};
    if (hash === location.hash && previous && Object.keys(next).every(k => next[k] === previous[k])) return;
    const state = {...history.state, tstQuote:next};
    try {
      const method = change && hash !== location.hash ? 'pushState' : 'replaceState';
      history[method](state,'',location.pathname + location.search + hash);
    } catch { /* The selection still works in a sandboxed preview. */ }
  }
  function restore(useHistory = false) {
    const stored = loadChoices(), prev = stored || {};
    // A cleared session must not recover a previous price when the visitor presses Back.
    const prior = history.state?.tstQuote;
    const mode = useHistory && prior?.cleared === cleared &&
      (!stored || Object.keys(prev).length > 0) && prior;
    const selection = mode || prev;
    if (fromReviews) {
      const slug = new URLSearchParams(location.search).get('style');
      style.value = themes.has(slug) ? slug : '';
    }
    duration = hours.includes(selection.duration) ? selection.duration : null;
    guests = sizes.includes(selection.guests) ? selection.guests : null;
    if (area) {
      const chosen = mode ? mode.area : prev.destination;
      area.value = '';
      if (location.hash === '#day-trips') area.value = trips.has(chosen) ? chosen : 'day';
      else if (location.hash === '#group-quotes') guests = 9;
      else if (mode && trips.has(mode.area)) area.value = mode.area;
    }
    date.min = today();
    if (stored) {
      date.value = typeof prev.date === 'string' && validDate(prev.date) ? prev.date : '';
      pace.value = paceLabels.has(prev.pace) ? prev.pace : '';
      interest.value = interestLabels.has(prev.interest) ? prev.interest : '';
    }
    save();
  }
  function save(change = false) {
    saveChoices();
    rememberMode(change === true);
    render();
  }
  function render() {
    const trip = isDayTrip();
    const group = guests === 9, n = guests, h = trip ? null : duration;
    const sampleN = n || 2, sampleH = h || 4;
    const total = group || trip ? null : totals.get(sampleH + '-' + sampleN);
    const chosen = Boolean(h && n), quoted = Boolean(chosen && total);
    const dateOK = validDate(date.value);
    const error = (date.value && !dateOK) || date.validity?.badInput;
    text('date-note',error ? 'Choose today or a later date in Tokyo. This date is left out of your message.' : '');
    date.setAttribute('aria-invalid',String(Boolean(error)));
    if (compare) {
      compare.value = String(sampleN);
      const quick = document.querySelector('.quick-prices');
      if (quick) {
        text('quick-price-label', group ? 'Choose a length for a custom quote' : 'Estimated total for ' + party(sampleN) + ' (USD)');
        quick.querySelectorAll('[data-quick-rate]').forEach(label => {
          const price = totals.get(label.dataset.quickRate + '-' + sampleN);
          label.textContent = price ? '$' + price : 'Quote';
        });
      }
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
    const fields = {tourDuration:quoted ? h : null,groupSize:quoted ? n : null,totalPriceUsd:quoted ? total : null,
      pricePerPersonUsd:quoted ? Number((total / n).toFixed(2)) : null};
    const selection = (shell || contact).dataset;
    Object.entries(fields).forEach(([field,value]) => {
      if (value) selection[field] = String(value);
      else delete selection[field];
    });
    const count = group && exact?.valueAsNumber;
    const knownCount = Number.isSafeInteger(count) && count >= 9;
    const groupText = knownCount ? count + ' guests' : n ? party(n) : '';
    const customDestination = trip && ['day','other'].includes(area.value);
    if (contact) {
      showFields('duration-choice', !trip);
      showFields('exact-party-field', group);
      showFields('group-time-field', group && !trip);
      showFields('trip-destination-field', customDestination);
      showFields('day-fields', trip);
      byId('duration-choice').parentElement.classList.toggle('day-trip', trip);
      const invalid = group && !!(exact?.value || exact?.validity.badInput) && !knownCount;
      exact?.setAttribute('aria-invalid', String(invalid));
      text('exact-party-note',invalid ? 'Enter a whole number of 9 or more, or change the group size above.' : '');
      text('trip-note',trip ? 'We’ll check guide availability and quote this day trip separately. Transportation costs are extra.' :
        group ? 'We’ll prepare a custom quote for your group.' : '');
      const sticky = document.querySelector('#stickyBuy .sticky-left');
      if (sticky) {
        sticky.querySelector('.sticky-line1').textContent = trip ? 'Day trip' : group ? '9+ guests' :
          quoted ? h + 'h · ' + party(n) : '4, 6 or 8 hours';
        sticky.querySelector('.sticky-price').textContent = trip || group ? 'Custom quote' :
          quoted ? usd(total) + ' total' : 'See prices';
        sticky.setAttribute('href', trip || group ? modeHash() : themedPath('/tours.html'));
      }
      lengthChoice.value = h ? String(h) : '';
      sizeChoice.value = n ? String(n) : '';
      text('inquiry-choice',[trip ? trips.get(area.value) : h && h + ' hours', groupText,
        group || trip ? 'Custom quote' : quoted && 'Estimated ' + usd(total) + ' total'].filter(Boolean).join(' · '));
      contact.hidden = !h && !n && !trip;
      byId('edit-inquiry').hidden = group || trip;
    }
    const theme = fromReviews && themes.get(style.value);
    reflectTheme();
    const multiDay = theme && style.value === 'multi-day';
    reset.hidden = !(trip || h || n || date.value || pace.value || interest.value || theme || customFields.some(field => field.value));
    const visitDate = dateOK ? new Date(date.value+'T00:00:00Z').toLocaleDateString('en-US',
      {timeZone:'UTC',year:'numeric',month:'long',day:'numeric'}) : '';
    const themeLine = trip && multiDay ? 'I’d like to include this day trip in a longer visit.' :
      trip && style?.value === 'first-visit' ? 'This will be my first visit to Japan.' : theme?.[2];
    const children = interest.value === 'family' || (theme && style.value === 'families');
    const walking = paceLabels.get(pace.value);
    const interests = interestLabels.get(interest.value);
    const greeting = ['Hello Tokyo Signature Tours,',''];
    const details = [
      ...(children ? ['Children’s ages on the tour date (if applicable): '] : []),
      ...(walking ? ['Walking pace: ' + walking] : [])
    ];
    if (trip) {
      draft = [
        ...greeting,
        'I’m interested in a private day trip from Tokyo and would love to receive a personalized quote.',
        ...(themeLine ? [themeLine] : []),'',
        'Preferred destination: ' + (customDestination ? destination.value.trim() : trips.get(area.value)),
        'Preferred date: ' + visitDate,
        'Number of guests: ' + groupText,
        'Hotel or pickup location: ' + hotel.value.trim(),
        'Interests or special requests: ' + [interests,request.value.trim()].filter(Boolean).join(' · '),
        ...details,'',
        'Could you please advise on availability, a suggested itinerary, and pricing?','','Thank you!'
      ].join('\n');
    } else {
      draft = [
        ...greeting,
        group ? 'Could you check availability and provide a group quote for a private Tokyo tour?' : 'Could you check availability for a private Tokyo tour?',
        ...(themeLine ? [themeLine] : []),
        visitDate ? 'Preferred date in Tokyo: ' + visitDate : 'Preferred date or date range: ',
        ...(group ? ['Preferred start time in Tokyo: ' + (time?.value || '')] : []),
        'Tour length: ' + (h ? h + ' hours' : 'Flexible, please advise'),
        'Group size: ' + groupText,
        ...(quoted ? [(multiDay ? 'Estimated group total for one Tokyo tour: ' : 'Estimated group total: ') + usd(total)] : []),
        ...details,
        ...(interests ? ['Interests: ' + interests] : []),
        '',group ? 'Please send a personalized quote and the next steps. Thank you!' : 'Please confirm the final price and next steps. Thank you!'
      ].join('\n');
    }
    subject = trip ? 'Private Day Trip from Tokyo – Quote Request' : group ? 'Private Tokyo Group Tour – Quote Request' : 'Private Tokyo Tour Inquiry';
    // Expose only fixed categories for the existing contact_click event.
    panel.dataset.inquiryType = trip ? 'day_trip' : group ? 'group' : multiDay ? 'multi_day' : 'tokyo';
    panel.dataset.inquiryDetails = dateOK ? (n ? 'date_and_party' : 'date_only') : n ? 'party_only' : 'none';
    for (const link of contactLinks) {
      link.href = tracking ? recipient(link) : messageURL(link);
      link.dataset.contactSelection = String(quoted);
    }
    preview.value = draft;
    panel.removeAttribute('inert');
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
    save(Boolean(contact));
  };
  if (compare) {
    compare.addEventListener('change',()=>chooseParty(compare));
    cards.forEach(btn=>btn.addEventListener('click',()=>{
      duration=Number(btn.dataset.compareHours);
      chooseParty(compare);
      if (guests === 9) { location.assign(themedPath('/contact.html#group-quotes')); return; }
      panel.focus({preventScroll:true});
      const summary=byId('summaryHeading').closest('.mini-row');
      summary.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
    }));
  }
  if (contact) {
    lengthChoice.addEventListener('change',()=>{duration=Number(lengthChoice.value) || null;save()});
    sizeChoice.addEventListener('change',()=>chooseParty(sizeChoice));
    area.addEventListener('change',()=>save(true));
    for (const field of customFields) {
      field.addEventListener('input',render);
      field.addEventListener('change',render);
    }
    // Handle both native fragment links and history traversal, including entries with the same URL.
    addEventListener('popstate',()=>restore(true));
    addEventListener('hashchange',()=>restore(true));
  }
  for (const field of [date,pace,interest]) field.addEventListener('change',save);
  date.addEventListener('input',save);
  function updateTheme() {
    if (!fromReviews) return;
    try { history.replaceState(history.state,'',themedPath(location.href)); }
    catch { /* Editing a request also works in restricted browsers. */ }
    render();
  }
  if (fromReviews) style.addEventListener('change',updateTheme);
  reset.addEventListener('click',()=>{
    if (area) {
      area.value = '';
      for (const field of customFields) field.value = '';
      if (['#day-trips','#group-quotes'].includes(location.hash)) {
        try { history.replaceState(history.state,'',location.pathname + location.search); }
        catch { /* A sandboxed preview may not permit URL changes. */ }
      }
    }
    if (fromReviews) { style.value = ''; updateTheme(); }
    cleared++;
    duration = guests = null;
    date.value = pace.value = interest.value = '';
    byId('draft-panel').open = false;
    save();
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
  addEventListener('pageshow',event=>{if(event.persisted) restore(true)});
  restore(performance.getEntriesByType('navigation')[0]?.type === 'back_forward');
})();
