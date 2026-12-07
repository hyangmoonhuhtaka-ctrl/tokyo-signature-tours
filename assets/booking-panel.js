// Let links to the published price anchors open the full table, including repeat visits.
(() => {
  const rates = document.querySelector('#booking .plan-rates');
  if (!rates) return;
  const targets = new Set(['#' + rates.id, '#group-prices-title', '#group-prices-note']);
  function reveal() {
    if (targets.has(location.hash)) rates.open = true;
  }
  reveal();
  window.addEventListener('hashchange', reveal);
  window.addEventListener('pageshow', reveal);
  document.addEventListener('click', event => {
    const a = event.target.closest('a[href]');
    if (a && a.origin === location.origin && a.pathname === location.pathname &&
        a.search === location.search && targets.has(a.hash) && !event.defaultPrevented &&
        !(event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button)) {
      rates.open = true;
    }
  });
})();
