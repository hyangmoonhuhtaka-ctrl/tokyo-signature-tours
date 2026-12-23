/* Each source owns its data and expiry. Reflect just its visible score. */
(() => {
  'use strict';
  const root = document.querySelector('.tst-review-sources[role="group"]');
  if (!root) return;

  function watchText(node, update) {
    if (!node) return;
    new MutationObserver(update).observe(node, {childList:true, characterData:true, subtree:true});
    update();
  }

  function watchMeter(row, selector) {
    const score = row?.querySelector(selector);
    watchText(score, () => {
      const rating = Number(score.textContent);
      const value = rating >= 1 && rating <= 5 ? rating : 0;
      row.querySelectorAll('.source-meter i').forEach((mark, i) => {
        const fill = Math.round(100 * Math.max(0, Math.min(1, value - i)));
        mark.style.setProperty('--fill', `${fill}%`);
      });
    });
  }

  const google = root.querySelector('[data-google-review-link]');
  watchMeter(google, '[data-google-rating-score]');
  watchMeter(root.querySelector('[data-company-id="34862508"]'), '[data-tripadvisor-rating-score]');

  const count = google?.querySelector('[data-google-review-count]');
  const unit = google?.querySelector('[data-review-unit]');
  if (unit) watchText(count, () => {
    unit.textContent = count.textContent.trim() === '1' ? 'review' : 'reviews';
  });
})();
