/* The supplier credential lives on the server. No static rating fallback. */
(() => {
  'use strict';
  const source = document.querySelector('.source-tripadvisor[data-company-id="34862508"]');
  if (!source || source.dataset.updating) return;
  const score = source.querySelector('[data-tripadvisor-rating-score]');
  const count = source.querySelector('[data-tripadvisor-review-count-label]');
  const stamp = source.querySelector('[data-tripadvisor-date]');
  const initial = source.getAttribute('aria-label');
  source.dataset.updating = 'true';
  const MAX_TIMER = 2147483647;
  let expires = 0, timer, pending = false, nextCheck = 0;
  function reset() {
    source.removeAttribute('data-dated');
    source.removeAttribute('data-source-count');
    source.removeAttribute('data-source-until');
    score.textContent = '—';
    count.textContent = '';
    stamp.textContent = '';
    stamp.removeAttribute('datetime');
    source.setAttribute('aria-label', initial);
    source.removeAttribute('title');
    expires = 0;
  }
  function paint(d) {
    const since = Date.parse(d.fetchedAt);
    const until = Date.parse(d.expiresAt);
    if (d.id !== '34862508' || !Number.isFinite(d.rating) || d.rating < 1 || d.rating > 5 ||
      !Number.isSafeInteger(d.count) || d.count < 1 || !Number.isFinite(since) ||
      !Number.isFinite(until) || since > Date.now() + 60000 || until <= since ||
      until <= Date.now()) throw new Error('Unavailable');
    const date = new Intl.DateTimeFormat('en-GB', {timeZone:'Asia/Tokyo',day:'numeric',month:'short',year:'numeric'}).format(since);
    const value = d.rating.toFixed(1);
    const amount = d.count.toLocaleString('en-US') + (d.count === 1 ? ' review' : ' reviews');
    score.textContent = value;
    count.textContent = amount;
    stamp.dateTime = d.fetchedAt;
    stamp.textContent = 'As of ' + date;
    source.setAttribute('title', 'Tripadvisor · ' + stamp.textContent);
    source.setAttribute('aria-label', 'Rated ' + value + ' out of 5 on Tripadvisor with ' + amount + '. Read reviews on Tripadvisor (opens in a new tab)');
    source.setAttribute('data-source-count', String(d.count));
    source.setAttribute('data-source-until', d.expiresAt);
    source.setAttribute('data-dated','');
    expires = until;
  }
  async function update() {
    clearTimeout(timer);
    if (expires && Date.now() >= expires) reset();
    if (pending) return;
    if (!document.hidden && nextCheck <= Date.now()) {
      pending = true;
      const ctl = new AbortController();
      const timeout = setTimeout(() => ctl.abort(), 7500);
      try {
        const response = await fetch('/api/tripadvisor-score', {
          signal: ctl.signal, credentials: 'omit', mode: 'same-origin', cache: 'no-store', redirect:'error'
        });
        if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) throw new Error('Unavailable');
        paint(await response.json());
        // Re-read the shared result without waiting for expiry. This never
        // initiates a Terra request. Sleeping tabs recheck on return.
        nextCheck = Math.min(expires, Date.now() + 3600000);
      } catch (_) {
        reset();
        nextCheck = Date.now() + 900000;
      } finally {
        clearTimeout(timeout);
        pending = false;
      }
    }
    // Hidden pages only need a timer for removing expired numbers.
    const wake = document.hidden ? expires : nextCheck;
    if (wake) timer = setTimeout(update, Math.max(1000, Math.min(MAX_TIMER, wake - Date.now())));
  }
  document.addEventListener('visibilitychange', update);
  window.addEventListener('pageshow', event => {
    if (event?.persisted) nextCheck = 0;
    return update();
  });
  window.addEventListener('online', () => {
    if (!expires) nextCheck = 0;
    return update();
  });
  update();
})();
