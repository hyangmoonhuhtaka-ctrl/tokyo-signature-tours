(() => {
  'use strict';
  if (!['/', '/index.html', '/reviews.html'].includes(location.pathname)) return;

  const approvalSignatures = new WeakMap();
  let viewer;
  let active;
  let current;
  let observer;

  function createViewer() {
    viewer = document.createElement('dialog');
    viewer.className = 'tst-archive-photo-viewer';
    viewer.setAttribute('aria-labelledby', 'archive-photo-heading');
    viewer.innerHTML =
      '<div class="archive-photo-head"><strong id="archive-photo-heading"></strong>' +
      '<button type="button" data-close autofocus>Close</button></div>' +
      '<div class="archive-photo-frame"></div>' +
      '<div class="archive-photo-nav"><button type="button" data-prev>Previous photo</button>' +
      '<span role="status" aria-atomic="true"></span><button type="button" data-next>Next photo</button></div>';
    document.body.append(viewer);
    viewer.querySelector('[data-close]').onclick = () => viewer.close();
    viewer.querySelector('[data-prev]').onclick = () => step(-1);
    viewer.querySelector('[data-next]').onclick = () => step(1);
    viewer.addEventListener('keydown', event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      step(event.key === 'ArrowLeft' ? -1 : 1);
    });
    viewer.addEventListener('click', event => {
      if (event.target !== viewer) return;
      const rect = viewer.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right ||
          event.clientY < rect.top || event.clientY > rect.bottom) viewer.close();
    });
    viewer.addEventListener('close', () => {
      if (viewer.open) return;
      observer.disconnect();
      viewer.querySelector('.archive-photo-frame').replaceChildren();
      if (active?.trigger.isConnected) active.trigger.focus({preventScroll:true});
      active = current = null;
    });
    observer = new MutationObserver(() => {
      if (viewer.open && !active?.trigger.isConnected) viewer.close();
    });
  }

  function step(offset) {
    const photos = active.photos;
    show(photos[(photos.indexOf(current) + offset + photos.length) % photos.length]);
  }

  function show(photo) {
    current = photo;
    const group = active;
    const position = group.photos.indexOf(photo) + 1;
    const image = new Image();
    image.alt = photo.alt || 'Photo ' + position + ' from this Google review';
    image.referrerPolicy = 'no-referrer';
    image.decoding = 'async';
    image.onerror = () => {
      if (!viewer.open || active !== group || current !== photo) return;
      if (group.element.hasAttribute('data-review-gallery')) {
        viewer.querySelector('.archive-photo-frame').textContent = 'This photo is temporarily unavailable.';
      } else discard(group, photo);
    };
    viewer.querySelector('.archive-photo-frame').replaceChildren(image);
    viewer.querySelector('[role="status"]').textContent = position + ' / ' + group.photos.length;
    viewer.querySelector('[data-prev]').hidden = viewer.querySelector('[data-next]').hidden = group.photos.length < 2;
    image.src = photo.url;
  }

  function open(group, index = 0) {
    if (!viewer) createViewer();
    active = group;
    viewer.querySelector('#archive-photo-heading').textContent = group.title;
    viewer.showModal();
    show(group.photos[index]);
    observer.observe(document.body, {childList:true, subtree:true});
  }

  function discard(group, photo) {
    const index = group.photos.indexOf(photo);
    if (index < 0) return;
    group.photos.splice(index, 1);
    if (!group.photos.length) {
      if (active === group && viewer.open) viewer.close();
      group.element.remove();
      return;
    }
    updateTrigger(group);
    if (active === group && viewer.open) {
      show(current === photo ? group.photos[Math.min(index, group.photos.length - 1)] : current);
    }
  }

  function updateTrigger(group) {
    const photo = group.photos[0];
    const total = group.photos.length;
    const label = 'View ' + total + (total === 1 ? ' photo' : ' photos');
    group.label.textContent = label;
    group.trigger.href = photo.url;
    group.trigger.setAttribute('aria-label', label + ' · ' + group.title);
    if (group.cover === photo) return;
    group.cover = photo;
    const thumbnail = new Image(84, 66);
    thumbnail.alt = '';
    thumbnail.loading = 'lazy';
    thumbnail.decoding = 'async';
    thumbnail.referrerPolicy = 'no-referrer';
    thumbnail.onerror = () => discard(group, photo);
    group.trigger.replaceChildren(thumbnail, group.label);
    thumbnail.src = photo.thumbnail;
  }

  function render(card, photoLinks, revision) {
    const photos = [];
    const urls = new Set();
    for (const link of photoLinks || []) {
      if (!link.matches?.('a.guest-photo[href]')) continue;
      const image = link.querySelector('img');
      const url = link.getAttribute('href');
      if (!image || !url || urls.has(url)) continue;
      urls.add(url);
      photos.push({url, thumbnail:image.getAttribute('src') || url, alt:image.alt});
    }
    const previous = card.querySelector('[data-archive-photos]');
    if (!photos.length) {
      previous?.remove();
      return;
    }
    // Compare the approved source, including failed images removed from the UI.
    const signature = JSON.stringify(photos);
    if (previous && approvalSignatures.get(previous) === signature &&
        (!revision || previous.dataset.archiveRevision === revision)) return;
    const element = document.createElement('div');
    element.className = 'archive-review-photos';
    element.setAttribute('data-archive-photos', '');
    if (revision) element.dataset.archiveRevision = revision;
    const trigger = document.createElement('a');
    trigger.className = 'archive-photo-trigger';
    trigger.target = '_blank';
    trigger.rel = 'noopener noreferrer';
    const author = card.querySelector('.tst-google-review-author')?.textContent.trim();
    const group = {element, trigger, photos, label:document.createElement('span'),
      title:author ? 'Review photos from ' + author : 'Photos from this Google review'};
    if (typeof HTMLDialogElement !== 'undefined' && HTMLDialogElement.prototype.showModal) {
      trigger.setAttribute('aria-haspopup', 'dialog');
      trigger.addEventListener('click', event => {
        if (event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
        event.preventDefault();
        open(group);
      });
    }
    updateTrigger(group);
    element.append(trigger);
    approvalSignatures.set(element, signature);
    if (previous) previous.replaceWith(element);
    else card.append(element);
  }

  // The server can place additional links inside a template to defer their images.
  function attach(root = document) {
    for (const element of root.querySelectorAll('[data-archive-photos]')) {
      if (element.hasAttribute('data-review-gallery')) continue;
      if (approvalSignatures.has(element)) continue;
      const card = element.closest('.tst-google-review-card');
      if (!card) continue;
      const links = Array.from(element.querySelectorAll('a.guest-photo'));
      for (const template of element.querySelectorAll('template')) {
        links.push(...template.content.querySelectorAll('a.guest-photo'));
      }
      render(card, links, element.dataset.archiveRevision);
    }
  }

  // Keep the server-rendered anchors in the DOM, including the text-only links.
  // Only the selected image gets a src in the modal when the reader opens it.
  document.addEventListener('click', event => {
    if (event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
        typeof HTMLDialogElement === 'undefined' || !HTMLDialogElement.prototype.showModal) return;
    const trigger = event.target.closest?.('[data-review-gallery] a[data-photo-key]');
    if (!trigger) return;
    const element = trigger.closest('[data-review-gallery]');
    const links = Array.from(element.querySelectorAll('a[data-photo-key]'));
    const photos = links.map(link => ({url:link.href, alt:link.dataset.photoAlt}));
    const author = element.closest('.tst-google-review-card, .story-review')?.querySelector('.tst-google-review-author, .story-name')?.textContent;
    event.preventDefault();
    open({element, trigger, photos, title:author ? 'Review photos from ' + author : 'Photos from this Google review'}, links.indexOf(trigger));
  });

  window.TSTArchivePhotos = {render, attach};
  attach();
})();
