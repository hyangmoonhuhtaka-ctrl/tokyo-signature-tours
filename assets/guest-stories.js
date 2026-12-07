/* Keep each reviewer’s photos separate from the illustrative TST gallery. */
(() => {
  const root = document.getElementById('guest-stories');
  if (!root) return;
  const topics = [...root.querySelectorAll('.story-topics a')];
  function highlight() {
    const active = topics.find(a => a.hash === location.hash) || topics[0];
    topics.forEach(a => {
      if (a === active) a.setAttribute('aria-current','location');
      else a.removeAttribute('aria-current');
    });
  }
  window.addEventListener('hashchange',highlight);
  highlight();
  const dialog = root.querySelector('dialog');
  if (!dialog?.showModal) return;
  const title = dialog.querySelector('.viewer-head > span');
  let photos = [];
  const frame = dialog.querySelector('.viewer-frame');
  const position = dialog.querySelector('.viewer-nav span');
  let current = 0, start;
  function show(index) {
    if (!photos.length) return;
    current = (index + photos.length) % photos.length;
    const photo = photos[current];
    const image = new Image();
    image.alt = photo.querySelector('img').alt;
    image.referrerPolicy = 'no-referrer';
    image.src = photo.href;
    frame.replaceChildren(image);
    position.textContent = (current + 1) + ' / ' + photos.length;
  }
  root.querySelectorAll('.story-photo, .guest-photo').forEach(link => {
    const rail = link.closest('.guest-media-rail');
    if (rail) {
      const thumbnail = link.querySelector('img');
      function unavailable() {
        link.remove();
        if (!rail.childElementCount) rail.closest('.guest-media')?.remove();
      }
      thumbnail.addEventListener('error', unavailable, {once:true});
      if (thumbnail.complete && !thumbnail.naturalWidth) return unavailable();
    }
    link.setAttribute('aria-haspopup','dialog');
    link.addEventListener('click', e => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.button) return;
      e.preventDefault();
      photos = rail ? [...rail.querySelectorAll('.guest-photo')] : [...root.querySelectorAll('.story-photo')];
      title.textContent = rail ? 'Photos from this Google review' : 'Tokyo Signature Tours';
      dialog.setAttribute('aria-label', title.textContent);
      dialog.querySelector('.viewer-nav').hidden = photos.length < 2;
      show(photos.indexOf(link));
      dialog.showModal();
    });
  });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    photos = [];
    frame.replaceChildren();
  });
  new MutationObserver(() => {
    if (dialog.open && photos.some(photo => !photo.isConnected)) dialog.close();
  }).observe(root, {childList:true, subtree:true});
  dialog.querySelector('[data-prev]').onclick = () => show(current-1);
  dialog.querySelector('[data-next]').onclick = () => show(current+1);
  dialog.querySelector('[data-close]').onclick = () => dialog.close();
  dialog.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      show(current + (e.key === 'ArrowRight' ? 1 : -1));
    }
  });
  dialog.addEventListener('click',e => {
    if (e.target !== dialog) return;
    const b = dialog.getBoundingClientRect();
    if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) dialog.close();
  });
  frame.addEventListener('touchstart', e => { start = e.touches.length === 1 ? e.touches[0] : null; }, { passive:true });
  frame.addEventListener('touchend',e => {
    if (!start || e.touches.length) return;
    const dx = e.changedTouches[0].clientX - start.clientX;
    const dy = e.changedTouches[0].clientY - start.clientY;
    if (Math.abs(dx)>48 && Math.abs(dx)>Math.abs(dy)*1.5) show(current + (dx<0 ? 1 : -1));
    start = null;
  }, { passive:true });
})();
