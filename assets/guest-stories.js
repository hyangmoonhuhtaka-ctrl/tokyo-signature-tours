/* Keep each reviewer’s photos separate from the illustrative TST gallery. */
(() => {
  const root = document.getElementById('guest-stories');
  if (!root) return;
  const topics = [...root.querySelectorAll('.story-topics a')];
  const cards = [...root.querySelectorAll('article.story')];
  const chooser = root.querySelector('.style-switch select');
  const status = root.querySelector('.story-status');
  const bar = root.querySelector('.style-bar');
  const heading = root.querySelector('.stories-header');
  const all = root.id;
  const byLink = () => document.getElementById(location.hash.slice(1));
  const syncHeader = () => {
    const height = document.getElementById('tst-header')?.getBoundingClientRect().height || 64;
    root.style.setProperty('--header-height', Math.ceil(height) + 'px');
    root.style.setProperty('--filters-height', Math.ceil(bar.offsetHeight) + 'px');
  };
  function applyFilter(scroll) {
    const anchor = byLink();
    const article = anchor?.closest('#guest-stories article');
    const id = article?.id || all;
    const matched = topics.find(a => a.hash === '#' + id) || topics[0];
    for (const a of topics) {
      if (a === matched) a.setAttribute('aria-current','true');
      else a.removeAttribute('aria-current');
    }
    for (const card of cards) card.hidden = !!article && card !== article;
    chooser.value = id;
    status.textContent = article ? 'Showing ' + matched.textContent + ' stories' : 'Showing all travel styles';
    syncHeader();
    if (scroll && anchor && (anchor === root || article)) {
      (anchor === root ? heading : anchor).scrollIntoView({block:'start',behavior:'instant'});
    }
  }
  function choose(id) {
    history.pushState(null,'','#' + id);
    applyFilter(true);
  }
  for (const link of topics) chooser.add(new Option(link.textContent.trim(),link.hash.slice(1)));
  chooser.parentElement.hidden = false;
  root.classList.add('filters-ready');
  chooser.addEventListener('change', () => choose(chooser.value));
  root.addEventListener('click', e => {
    const link = e.target.closest('.story-topics a, .story-back, .route-shortcut');
    if (!link || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button) return;
    e.preventDefault();
    const id = link.hash.slice(1);
    if (link.matches('.route-shortcut')) {
      const route = document.getElementById(id);
      route.setAttribute('tabindex','-1');
      route.focus({preventScroll:true});
      route.scrollIntoView({block:'start',behavior:'instant'});
    } else {
      choose(id);
      if (link.matches('.story-back')) {
        const active = chooser.offsetWidth ? chooser : topics[0];
        active.focus({preventScroll:true});
      }
    }
  });
  // Preserve a chosen topic when moving to the archive or journal below it.
  window.addEventListener('hashchange', () => {
    if (!location.hash || root.contains(byLink())) applyFilter(true);
  });
  window.addEventListener('resize',syncHeader,{passive:true});
  if (window.ResizeObserver) {
    const observer = new ResizeObserver(syncHeader);
    observer.observe(bar);
    observer.observe(document.getElementById('tst-header'));
  }
  applyFilter(true);
  // A reference follows one review, even if a different guest is featured later.
  const additionalGuides = new Map([
    ['guest-6d2b525f-abf7685a', 'Apy'],
    ['guest-31e2fef4-b0febffd', 'Mai']
  ]);
  function attachReferences() {
    for (const context of root.querySelectorAll('[data-context-for]')) {
      const lead = context.previousElementSibling;
      context.hidden = !lead || lead.hidden || lead.id !== context.dataset.contextFor;
    }
    for (const review of root.querySelectorAll('.story-review[id]:not([hidden])')) {
      const details = review.querySelector('.story-details');
      if (!details || review.querySelector('.story-reference')) continue;
      const link = review.querySelector('.review-permalink') || document.createElement('a');
      link.classList.add('story-reference');
      if (!link.hasAttribute('href')) link.href = '/reviews.html#' + review.id;
      const canCopy = !!navigator.clipboard?.writeText;
      link.textContent = canCopy ? 'Copy link' : 'Link to review';
      const by = review.querySelector('.story-name')?.textContent || 'this guest';
      link.setAttribute('aria-label', (canCopy ? 'Copy link to the review by ' : 'Link to the review by ') + by);
      link.addEventListener('click', async e => {
        if (!canCopy || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button) return;
        e.preventDefault();
        try {
          await navigator.clipboard.writeText(link.href);
          link.textContent = 'Copied';
          link.setAttribute('aria-label','Review link copied');
          window.setTimeout(() => {
            link.textContent = 'Copy link';
            link.setAttribute('aria-label','Copy link to the review by ' + by);
          }, 2200);
        } catch {
          location.assign(link.href);
        }
      });
      link.setAttribute('aria-live','polite');
      details.after(link);
      const name = additionalGuides.get(review.id);
      if (name) {
        const guide = document.createElement('a');
        guide.className = 'guide-link related-guide';
        guide.href = '/private-tokyo-tour-guide.html#guide-' + name.toLowerCase();
        guide.textContent = 'Meet ' + name;
        link.after(guide);
      }
    }
  }
  attachReferences();
  new MutationObserver(records => {
    if (records.some(r => r.target.matches?.('.story-review'))) attachReferences();
  }).observe(root,{childList:true,subtree:true});
  const dialog = root.querySelector('dialog');
  if (!dialog?.showModal) return;
  const title = dialog.querySelector('.viewer-head > span');
  let photos = [];
  const frame = dialog.querySelector('.viewer-frame');
  const position = dialog.querySelector('.viewer-nav span');
  const caption = dialog.querySelector('.viewer-caption');
  let current = 0, start;
  function show(index) {
    if (!photos.length) return;
    current = (index + photos.length) % photos.length;
    const photo = photos[current];
    const image = new Image();
    image.alt = photo.querySelector('img').alt;
    caption.textContent = photo.querySelector(':scope > span:not([aria-hidden])')?.firstChild?.textContent?.trim() || image.alt;
    image.referrerPolicy = 'no-referrer';
    image.src = photo.href;
    frame.replaceChildren(image);
    position.textContent = (current + 1) + ' / ' + photos.length;
  }
  document.querySelectorAll('#guest-stories .story-photo, #guest-stories .guest-photo, #guest-gallery .journal-photo').forEach(link => {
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
      const gallery = link.closest('#guest-gallery');
      if (gallery) {
        const play = gallery.querySelector('[data-play]');
        if (play?.textContent === 'Pause photos') play.click();
      }
      photos = rail ? [...rail.querySelectorAll('.guest-photo')] : gallery ?
        [...gallery.querySelectorAll('.journal-photo')] : [...root.querySelectorAll('article:not([hidden]) .story-photo')];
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
