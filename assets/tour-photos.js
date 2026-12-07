(() => {
  'use strict';
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  document.querySelectorAll('[data-tour-photos]').forEach(gallery => {
    const rail = gallery.querySelector('.tst-photos-rail');
    const photos = Array.from(rail.children);
    const controls = gallery.querySelector('.tst-photos-controls');
    const toggle = controls.querySelector('[data-play]');
    const position = gallery.querySelector('[data-position]');
    let visible = false, hovered = false, timer = 0, frame = 0;
    let paused = motion.matches || Boolean(navigator.connection?.saveData);
    // Snap to actual image positions. The final mobile item leaves a small
    // preview of the previous image and cannot scroll all the way to the left.
    const step = () => Math.max(1, photos[1].offsetLeft - photos[0].offsetLeft);
    const end = () => Math.max(0,rail.scrollWidth - rail.clientWidth);
    function update() {
      frame = 0;
      const first = Math.max(0, Math.round(rail.scrollLeft / step()));
      const count = Math.max(1, Math.round(rail.clientWidth / step()));
      const last = Math.min(photos.length, first + count);
      position.textContent = (count === 1 ? String(last) : (first+1) + '–' + last) + ' / ' + photos.length;
      controls.hidden = end() < 2;
    }
    function refresh() {
      if (!frame) frame = requestAnimationFrame(update);
    }
    function move(dir) {
      const limit = end();
      const x = rail.scrollLeft;
      const wrap = (dir > 0 && x >= limit-2) || (dir < 0 && x <= 2);
      const next = wrap ? (dir > 0 ? 0 : limit) :
        Math.max(0, Math.min(limit, (Math.round(x / step()) + dir) * step()));
      rail.scrollTo({left:next,behavior:motion.matches || wrap ? 'instant' : 'smooth'});
    }
    function schedule() {
      clearInterval(timer);
      toggle.textContent = paused ? 'Play photos' : 'Pause photos';
      if (visible && !paused && !hovered && !document.hidden) {
        timer = setInterval(() => move(1), 6200);
      }
    }
    function pause() { paused = true; schedule(); }
    toggle.addEventListener('click', () => { paused = !paused; schedule(); });
    controls.querySelector('[data-prev]').addEventListener('click', () => { pause(); move(-1); });
    controls.querySelector('[data-next]').addEventListener('click', () => { pause(); move(1); });
    rail.addEventListener('keydown', e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault(); pause(); move(e.key === 'ArrowLeft' ? -1 : 1);
    });
    rail.addEventListener('scroll', refresh, {passive:true});
    rail.addEventListener('pointerdown', pause, {passive:true});
    rail.addEventListener('wheel', e => { if (e.deltaX) pause(); }, {passive:true});
    gallery.addEventListener('focusin', e => { if (e.target !== toggle || e.target.matches(':focus-visible')) pause(); });
    rail.addEventListener('mouseenter', () => { hovered = true; schedule(); });
    rail.addEventListener('mouseleave', () => { hovered = false; schedule(); });
    document.addEventListener('visibilitychange', schedule);
    window.addEventListener('resize', refresh, {passive:true});
    if (motion.addEventListener) motion.addEventListener('change', () => { if (motion.matches) pause(); });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting && entry.intersectionRatio >= .35;
        schedule();
      }, {threshold:[0,.35]}).observe(rail);
    } else { visible = true; paused = true; }
    gallery.dataset.ready = '';
    update(); schedule();
  });
})();
