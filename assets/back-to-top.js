(() => {
  'use strict';
  const link = document.querySelector('.tst-return-link');
  if (!link) return;
  link.addEventListener('click', event => {
    if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    // Keep the current page's inquiry state, including #group-quotes, and browsing history.
    document.body.focus({preventScroll:true});
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    try { window.scrollTo({top:0, left:0, behavior:reduce ? 'instant' : 'smooth'}); }
    catch { window.scrollTo(0, 0); }
  });
})();
