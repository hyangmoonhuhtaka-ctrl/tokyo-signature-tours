(function(){
  const body = document.body;
  const openBtn  = document.querySelector('.menu-toggle');
  const closeBtn = document.querySelector('.side-menu-close');
  const backdrop = document.querySelector('.menu-backdrop');
  const sideMenu = document.querySelector('.side-menu');

  let lastFocus = null;

  const focusableSel = [
    'a[href]',
    'button:not([disabled])',
    '[tabindex]:not([tabindex="-1"])'
  ].join(',');

  const setAria = (open)=>{
  sideMenu.inert = !open;
    sideMenu.setAttribute('aria-hidden', open ? 'false' : 'true');
    openBtn && openBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    openBtn && openBtn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  };

  const close = (returnFocus = true)=>{
    body.classList.remove('menu-open');
    setAria(false);
    if (returnFocus && lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
    lastFocus = null;
  };

  const open  = ()=>{
    lastFocus = document.activeElement;
    body.classList.add('menu-open');
    setAria(true);

    const first = sideMenu.querySelector(focusableSel);
    first && first.focus();
  };

  const toggle = ()=>{
    if (body.classList.contains('menu-open')) {
      close(false);
    } else {
      open();
    }
  };

  const onKeydown = (e)=>{
    if (!body.classList.contains('menu-open')) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }

    if (e.key === 'Tab') {
      const focusables = [...sideMenu.querySelectorAll(focusableSel)];
      if (!focusables.length) return;

      const first = focusables[0];
      const last  = focusables[focusables.length - 1];

      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  openBtn && openBtn.addEventListener('click', toggle);
  closeBtn && closeBtn.addEventListener('click', close);
  backdrop && backdrop.addEventListener('click', close);

  sideMenu && sideMenu.querySelectorAll('a').forEach(a=>{
    a.addEventListener('click', close);
  });

  document.addEventListener('keydown', onKeydown);

  // Release the modal state when the desktop navigation becomes visible.
  const desktopMenuMedia = window.matchMedia('(min-width: 900px)');
  const closeMenuOnDesktop = ()=>{
    if (desktopMenuMedia.matches && body.classList.contains('menu-open')) close();
  };
  if (typeof desktopMenuMedia.addEventListener === 'function') {
    desktopMenuMedia.addEventListener('change', closeMenuOnDesktop);
  } else if (typeof desktopMenuMedia.addListener === 'function') {
    desktopMenuMedia.addListener(closeMenuOnDesktop);
  }

  setAria(false);
  openBtn && openBtn.setAttribute('aria-expanded', 'false');
})();
