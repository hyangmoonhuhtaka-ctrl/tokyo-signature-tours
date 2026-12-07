/* Shared Google review display. Credentials and daily synchronization stay on the server. */
(function (window, document) {
  'use strict';

  if (window.__tstGoogleReviewsInstalled) return;
  window.__tstGoogleReviewsInstalled = true;

  var HOUR = 60 * 60 * 1000;
  var MAX_AGE = 72 * HOUR;
  var MAX_BYTES = 5 * 1024 * 1024;
  var config;
  var snapshot;
  var expiryTimer;
  var refreshTimer;
  var lastAttempt = 0;
  var pending = false;
  var defaultSource = '';
  var serverSnapshot;
  var PAGE_SIZE = 6;

  function each(selector, callback) {
    document.querySelectorAll(selector).forEach(callback);
  }

  function googleUrl(value) {
    if (typeof value !== 'string' || value.length > 8192) return null;
    try {
      var url = new URL(value);
      if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
      if (['maps.app.goo.gl', 'g.page', 'share.google', 'maps.google.com'].indexOf(url.hostname) !== -1) return url.href;
      if (['www.google.com', 'google.com'].indexOf(url.hostname) !== -1 && /^\/maps(?:\/|$)/.test(url.pathname)) return url.href;
    } catch (_) { /* Invalid source links are never inserted into the page. */ }
    return null;
  }

  function timestamp(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return NaN;
    return Date.parse(value);
  }

  function validate(data) {
    var now = Date.now();
    if (!data || data.version !== 1) throw new Error('Unsupported review snapshot');
    var checked = timestamp(data.fetchedAt);
    var expires = timestamp(data.expiresAt);
    if (!Number.isFinite(checked) || !Number.isFinite(expires) || checked > now + 5 * 60 * 1000 || expires <= now || expires <= checked || expires - checked > MAX_AGE || now - checked > MAX_AGE) {
      throw new Error('Expired or invalid review snapshot');
    }
    if (!Number.isSafeInteger(data.count) || data.count < 0 || data.count > 10000 || !Array.isArray(data.reviews) || data.reviews.length !== data.count) {
      throw new Error('Incomplete review snapshot');
    }
    if (data.count === 0 ? data.rating !== null && data.rating !== 0 : typeof data.rating !== 'number' || !Number.isFinite(data.rating) || data.rating < 1 || data.rating > 5) {
      throw new Error('Invalid review average');
    }
    var source = googleUrl(data.sourceUrl);
    if (!source) throw new Error('Invalid Google source');
    var ids = new Set();
    data.reviews.forEach(function (review) {
      if (!review || typeof review.id !== 'string' || !review.id.length || review.id.length > 2048 || ids.has(review.id) || typeof review.author !== 'string' || !review.author.trim() || review.author.length > 1000 || typeof review.comment !== 'string' || review.comment.length > 100000 || !Number.isInteger(review.rating) || review.rating < 1 || review.rating > 5) {
        throw new Error('Invalid review record');
      }
      var created = timestamp(review.createdAt);
      var updated = timestamp(review.updatedAt);
      if (!Number.isFinite(created) || !Number.isFinite(updated) || created > updated || updated > now + 5 * 60 * 1000) throw new Error('Invalid review date');
      ids.add(review.id);
    });
    return {
      version: 1,
      fetchedAt: data.fetchedAt,
      expiresAt: data.expiresAt,
      rating: data.count ? data.rating : null,
      count: data.count,
      sourceUrl: source,
      reviews: data.reviews.slice().sort(function (a, b) { return Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || a.id.localeCompare(b.id); })
    };
  }

  function formattedDate(value, short) {
    return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: short ? 'short' : 'long', year: 'numeric', timeZone: 'Asia/Tokyo' }).format(new Date(value));
  }

  function stars(rating) {
    var filled = Math.max(0, Math.min(5, Math.round(rating)));
    return '★'.repeat(filled) + '☆'.repeat(5 - filled);
  }

  function element(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function sourceLink(source, label) {
    var link = element('a', 'tst-google-reviews-link', label || 'Read reviews on Google');
    link.href = source;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return link;
  }

  function hideLegacy() {
    each('[data-google-review-legacy]', function (node) { node.hidden = true; });
  }

  function retireLegacyReviewSchema() {
    var legacyId = 'https://tokyosignaturetours.com/reviews.html#guide-review-collection';
    each('script[type="application/ld+json"]', function (script) {
      var data;
      try { data = JSON.parse(script.textContent); } catch (_) { return; }
      if (!data || !Array.isArray(data['@graph'])) return;
      var graph = data['@graph'];
      var remaining = graph.filter(function (node) {
        return !node || node['@type'] !== 'ItemList' || node['@id'] !== legacyId;
      });
      if (remaining.length === graph.length) return;
      remaining.forEach(function (node) {
        if (node && node['@type'] === 'CollectionPage' && node.mainEntity && node.mainEntity['@id'] === legacyId) {
          delete node.mainEntity;
        }
      });
      data['@graph'] = remaining;
      script.textContent = JSON.stringify(data);
    });
  }

  function routeLegacyReviewHash() {
    var id;
    try { id = decodeURIComponent(window.location.hash.slice(1)); } catch (_) { return; }
    if (!id) return;
    var target = document.getElementById(id);
    if (!target || !target.closest('[data-google-review-legacy][hidden]')) return;
    var feed = document.querySelector('[data-google-review-feed]');
    if (feed && !feed.hidden) feed.scrollIntoView({ block: 'start', behavior: 'auto' });
  }

  function status(message) {
    each('[data-google-review-status]', function (node) { node.textContent = message; node.hidden = !message; });
  }

  function updateSummary(data) {
    var hasRating = data && data.count > 0;
    var score = hasRating ? data.rating.toFixed(1) : '—';
    each('[data-google-rating-score]', function (node) { node.textContent = score; });
    each('[data-google-review-count]', function (node) { node.textContent = data ? String(data.count) : '—'; });
    each('[data-google-review-count-label]', function (node) { node.textContent = data ? data.count + (data.count === 1 ? ' review' : ' reviews') : 'View reviews on Google'; });
    each('[data-google-review-checked]', function (node) {
      node.textContent = data ? formattedDate(data.fetchedAt, node.dataset.dateFormat === 'short') : 'unavailable';
      if (data) node.setAttribute('datetime', data.fetchedAt);
      else node.removeAttribute('datetime');
    });
    each('[data-google-review-check-note]', function (node) {
      node.textContent = data ? 'Google rating checked on ' + formattedDate(data.fetchedAt, false) + '.' : 'See the current rating and reviews on Google.';
    });
    each('[data-google-rating-stars], [data-google-review-summary-stars]', function (node) {
      node.textContent = hasRating ? stars(data.rating) : '';
      node.hidden = !hasRating;
      node.setAttribute('aria-label', hasRating ? score + ' out of 5 stars' : 'Rating unavailable');
      node.setAttribute('role', 'img');
    });
    each('[data-google-review-summary]', function (node) {
      node.textContent = data ? (hasRating ? score + ' on Google' : 'No Google reviews yet') + ' · checked ' + formattedDate(data.fetchedAt, true) : 'Google reviews';
    });
    each('[data-google-review-link]', function (node) {
      if (data) node.setAttribute('href', data.sourceUrl);
      node.setAttribute('aria-label', data ? (hasRating ? 'Rated ' + score + ' on Google with ' : '') + data.count + (data.count === 1 ? ' review' : ' reviews') + ', checked on ' + formattedDate(data.fetchedAt, false) + '. View reviews on Google Maps.' : 'View the current Tokyo Signature Tours reviews on Google Maps.');
    });
  }

  function reviewCard(review) {
    var card = element('article', 'tst-google-review-card');
    var header = element('header', 'tst-google-review-card-header');
    header.appendChild(element('h3', 'tst-google-review-author', review.author));
    var rating = element('span', 'tst-google-review-stars', stars(review.rating));
    rating.setAttribute('role', 'img');
    rating.setAttribute('aria-label', review.rating + ' out of 5 stars');
    header.appendChild(rating);
    card.appendChild(header);
    var modified = Date.parse(review.updatedAt) !== Date.parse(review.createdAt);
    var date = element('time', 'tst-google-review-date', (modified ? 'Updated ' : 'Published ') + formattedDate(review.updatedAt, true));
    date.setAttribute('datetime', review.updatedAt);
    card.appendChild(date);
    if (review.comment.trim()) {
      // Native disclosure keeps the complete original text readable without JavaScript.
      var details = element('details', 'tst-google-review-text');
      var summary = element('summary', 'tst-google-review-text-summary');
      summary.appendChild(element('span', 'tst-google-review-comment', review.comment));
      var toggle = element('span', 'tst-google-review-toggle');
      toggle.appendChild(element('span', 'tst-review-read', 'Read full review'));
      toggle.appendChild(element('span', 'tst-review-close', 'Show less'));
      summary.appendChild(toggle);
      details.appendChild(summary);
      card.appendChild(details);
      prepareDisclosure(details);
    } else {
      card.appendChild(element('p', 'tst-google-review-no-comment', 'This guest left a rating without a written review.'));
    }
    card.appendChild(element('p', 'tst-google-review-attribution', 'Posted on Google'));
    return card;
  }

  function prepareDisclosure(details) {
    if (details.dataset.reviewReady === 'true') return;
    details.dataset.reviewReady = 'true';
    var summary = details.querySelector('summary');
    if (!summary) return;
    function update() { summary.setAttribute('aria-expanded', details.open ? 'true' : 'false'); }
    details.addEventListener('toggle', update);
    update();
  }

  function requestedReviewPage() {
    if (window.location.pathname !== '/reviews.html') return 1;
    var pages = new URL(window.location.href).searchParams.getAll('page');
    if (!pages.length) return 1;
    return pages.length === 1 && /^[1-9]\d{0,5}$/.test(pages[0]) ? Number(pages[0]) : 0;
  }

  function updateArchiveDetails(page, start, end, data) {
    var canonical = 'https://tokyosignaturetours.com/reviews.html?page=' + page;
    var title = 'Tokyo Tour Guest Reviews – Page ' + page + ' | Tokyo Signature Tours';
    var breadcrumb = 'Reviews – Page ' + page;
    var earliest = formattedDate(data.reviews[end - 1].updatedAt, false);
    var latest = formattedDate(data.reviews[start].updatedAt, false);
    var dates = earliest === latest ? earliest : earliest + ' to ' + latest;
    var description = end === start + 1
      ? 'Read guest review ' + end + ' of ' + data.count + ' for Tokyo Signature Tours, dated ' + latest + '.'
      : 'Read guest reviews ' + (start + 1) + '–' + end + ' of ' + data.count + ' for Tokyo Signature Tours, covering ' + dates + '.';
    document.title = title;
    each('link[rel="canonical"]', function (node) { node.href = canonical; });
    each('meta[property="og:url"]', function (node) { node.content = canonical; });
    each('meta[property="og:title"], meta[name="twitter:title"]', function (node) { node.content = title; });
    each('meta[name="description"], meta[property="og:description"], meta[name="twitter:description"]', function (node) { node.content = description; });
    each('#section-1-title', function (node) { node.textContent = 'Guest Reviews – Page ' + page; });
    each('[data-review-archive-summary]', function (node) { node.textContent = description; });
    each('[data-review-overview-only]', function (node) { node.hidden = true; });
    each('.crumbs [aria-current="page"]', function (node) { node.textContent = breadcrumb; });
    each('script[type="application/ld+json"]', function (script) {
      var dataGraph;
      try { dataGraph = JSON.parse(script.textContent); } catch (_) { return; }
      if (!dataGraph || !Array.isArray(dataGraph['@graph'])) return;
      var changed = false;
      dataGraph['@graph'].forEach(function (node) {
        if (!node) return;
        if (node['@type'] === 'CollectionPage') {
          node['@id'] = canonical + '#webpage';
          node.url = canonical;
          node.name = title;
          node.description = description;
          node.dateModified = data.fetchedAt;
          node.breadcrumb = { '@id': canonical + '#breadcrumb' };
          changed = true;
        } else if (node['@type'] === 'BreadcrumbList' && Array.isArray(node.itemListElement)) {
          node['@id'] = canonical + '#breadcrumb';
          var current = node.itemListElement[node.itemListElement.length - 1];
          if (current) { current.name = breadcrumb; current.item = canonical; }
          changed = true;
        }
      });
      if (changed) script.textContent = JSON.stringify(dataGraph);
    });
  }

  function pageUrl(page) {
    return '/reviews.html' + (page > 1 ? '?page=' + page : '') + '#google-review-feed';
  }

  function pageLink(page, label, className, current) {
    var link = element('a', className, label);
    link.href = pageUrl(page);
    link.setAttribute('aria-label', 'Review page ' + page);
    if (current) link.setAttribute('aria-current', 'page');
    return link;
  }

  function pagination(page, totalPages) {
    var nav = element('nav', 'tst-google-reviews-pagination');
    nav.setAttribute('aria-label', 'Google review pages');
    if (page > 1) {
      var previous = pageLink(page - 1, 'Previous', 'tst-google-reviews-page-step', false);
      previous.setAttribute('aria-label', 'Previous review page');
      previous.rel = 'prev';
      nav.appendChild(previous);
    } else {
      var start = element('span', 'tst-google-reviews-page-step', 'Previous');
      start.setAttribute('aria-disabled', 'true');
      nav.appendChild(start);
    }
    var pages = element('div', 'tst-google-reviews-page-numbers');
    var first = Math.max(2, page - 1);
    var last = Math.min(totalPages - 1, page + 1);
    if (page <= 2) last = Math.min(totalPages - 1, 3);
    if (page >= totalPages - 1) first = Math.max(2, totalPages - 2);
    pages.appendChild(pageLink(1, '1', 'tst-google-reviews-page-number', page === 1));
    if (first > 2) pages.appendChild(element('span', 'tst-google-reviews-page-gap', '…'));
    for (var number = first; number <= last; number++) pages.appendChild(pageLink(number, String(number), 'tst-google-reviews-page-number', page === number));
    if (last < totalPages - 1) pages.appendChild(element('span', 'tst-google-reviews-page-gap', '…'));
    if (totalPages > 1) pages.appendChild(pageLink(totalPages, String(totalPages), 'tst-google-reviews-page-number', page === totalPages));
    nav.appendChild(pages);
    if (page < totalPages) {
      var next = pageLink(page + 1, 'Next', 'tst-google-reviews-page-step', false);
      next.setAttribute('aria-label', 'Next review page');
      next.rel = 'next';
      nav.appendChild(next);
    } else {
      var end = element('span', 'tst-google-reviews-page-step', 'Next');
      end.setAttribute('aria-disabled', 'true');
      nav.appendChild(end);
    }
    return nav;
  }

  function renderFeed(container, data) {
    container.replaceChildren();
    container.hidden = false;
    container.classList.add('tst-google-reviews');
    var cap = Number(container.dataset.reviewLimit);
    var limited = Number.isInteger(cap) && cap > 0;
    var totalPages = Math.max(1, Math.ceil(data.count / PAGE_SIZE));
    var page = limited ? 1 : requestedReviewPage();
    if (!page || page > totalPages) {
      container.appendChild(element('p', 'tst-google-reviews-unavailable', 'This review page does not exist.'));
      var firstPage = element('a', 'tst-google-reviews-more', 'Go to the first review page');
      firstPage.href = pageUrl(1);
      container.appendChild(firstPage);
      return;
    }
    var meta = element('div', 'tst-google-reviews-meta');
    meta.appendChild(element('p', 'tst-google-reviews-order', page > 1 ? 'Guest reviews' : 'Latest guest reviews'));
    meta.appendChild(sourceLink(data.sourceUrl, 'View on Google'));
    container.appendChild(meta);
    if (!data.count) {
      container.appendChild(element('p', 'tst-google-reviews-empty', 'There are no Google reviews to display yet.'));
      return;
    }
    var start = (page - 1) * PAGE_SIZE;
    var end = Math.min(start + (limited ? Math.min(cap, 3) : PAGE_SIZE), data.count);
    if (!limited) {
      var range = element('p', 'tst-google-reviews-range', 'Reviews ' + (start + 1) + '–' + end + ' of ' + data.count + ' · newest first');
      range.setAttribute('role', 'status');
      range.setAttribute('aria-live', 'polite');
      container.appendChild(range);
      if (page > 1) updateArchiveDetails(page, start, end, data);
    }
    var grid = element('div', 'tst-google-reviews-grid');
    for (var index = start; index < end; index++) grid.appendChild(reviewCard(data.reviews[index]));
    container.appendChild(grid);
    if (!limited && totalPages > 1) container.appendChild(pagination(page, totalPages));
    if (limited && data.count > end) {
      var all = element('a', 'tst-google-reviews-more', 'See all ' + data.count + ' reviews');
      all.href = pageUrl(1);
      container.appendChild(all);
    }
  }

  var featureGeneration = 0;

  function keyFor(text) {
    var hash = 2166136261;
    for (var i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
    return (hash >>> 0).toString(16);
  }

  function approvedPassage(comment, size, key) {
    var words = Array.from(comment.matchAll(/\S+/g));
    for (var i = 0; i + size <= words.length; i++) {
      var end = words[i + size - 1];
      var passage = comment.slice(words[i].index, end.index + end[0].length);
      if (keyFor(passage.replace(/\s+/g, ' ')) === key) return passage;
    }
    return null;
  }

  async function isCurrentRevision(row, expected) {
    var fields = [row.id, row.author, row.rating, row.createdAt, row.updatedAt, row.comment];
    var bytes = new TextEncoder().encode(JSON.stringify(fields));
    var digest = await window.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('') === expected;
  }

  async function showFeatures(data) {
    var generation = ++featureGeneration;
    var root = document.getElementById('guest-stories');
    if (!root || requestedReviewPage() !== 1) return;
    var firstRender = !root.querySelector('.story-quote');
    var target = document.getElementById(window.location.hash.slice(1));
    var pin = firstRender && target && (target.matches('#guest-stories article, #guide-reviews, #google-review-feed')) &&
      Math.abs(target.getBoundingClientRect().top - 85) < 60;
    var matches = new Map();
    if (data) data.reviews.forEach(function (review) {
      var day = new Date(Date.parse(review.createdAt) + 9 * HOUR).toISOString().slice(0,10);
      var key = keyFor(day + '|' + review.author.trim());
      if (!matches.has(key)) matches.set(key, []);
      matches.get(key).push(review);
    });
    for (const tile of root.querySelectorAll('.story-review[data-review-pick]')) {
      var pick = tile.dataset.reviewPick;
      var legacy = /^([a-f0-9]{1,8}):([1-9][0-9]?):([a-f0-9]{1,8})$/.exec(pick);
      var exact = /^v2:([a-f0-9]{1,8}):([a-f0-9]{64}):(\d{1,6}):(\d{1,3})$/.exec(pick);
      var candidates = matches.get((legacy || exact || [])[1]) || [];
      var quote = null, review = null;
      if (legacy) {
        candidates = candidates.filter(r => Date.parse(r.updatedAt) === Date.parse(r.createdAt));
        if (candidates.length === 1) {
          review = candidates[0];
          quote = approvedPassage(review.comment, Number(legacy[2]), legacy[3]);
        }
      } else if (exact && candidates.length) {
        try {
          var flags = await Promise.all(candidates.map(row => isCurrentRevision(row, exact[2])));
          if (generation !== featureGeneration) return;
          candidates = candidates.filter((row,i) => flags[i]);
          var start = Number(exact[3]), size = Number(exact[4]);
          if (candidates.length === 1 && size > 0 && size <= 640 && start + size <= candidates[0].comment.length) {
            review = candidates[0];
            quote = review.comment.slice(start, start + size);
          }
        } catch (_) {
          if (generation !== featureGeneration) return;
          if (tile.dataset.storyRendered && document.body.dataset.reviewFetchedAt === data.fetchedAt) continue;
        }
      }
      if (!quote || !quote.trim()) {
        tile.hidden = true;
        tile.replaceChildren();
        continue;
      }
      // Never retain attached photos from a previous synchronization.
      if (document.body.dataset.reviewFetchedAt !== data.fetchedAt) tile.querySelector('.guest-media')?.remove();
      var existing = tile.querySelector('.story-full');
      if (existing && existing.textContent === review.comment.replace(/\r\n?/g,'\n') &&
          tile.querySelector('.story-quote')?.textContent === '“' + quote.replace(/\r\n?/g,'\n') + '”' &&
          tile.querySelector('.story-name')?.textContent === review.author) continue;
      var excerpt = element('blockquote', 'story-quote', '“' + quote + '”');
      var author = element('div', 'story-author');
      var rating = element('span', 'story-rating', stars(review.rating));
      rating.setAttribute('role', 'img');
      rating.setAttribute('aria-label', review.rating + ' out of 5 stars');
      author.append(rating, element('span', 'story-name', review.author));
      var label = review.createdAt === review.updatedAt ? '' : 'Updated ';
      var date = element('time', 'story-date', 'Google review excerpt · ' + label + formattedDate(review.updatedAt, true));
      date.dateTime = review.updatedAt;
      var details = element('details', 'story-details');
      var summary = document.createElement('summary');
      summary.append(element('span', 'story-read', 'Read full review'), element('span', 'story-less', 'Show less'));
      var full = element('p', 'story-full', review.comment);
      details.append(summary, full, sourceLink(data.sourceUrl, 'See all reviews on Google'));
      tile.replaceChildren(excerpt, author, date, details);
      tile.hidden = false;
    }
    var policy = root.querySelector('.story-policy');
    if (policy) policy.hidden = !root.querySelector('.story-quote');
    if (pin || (firstRender && target?.matches('#guest-stories .story-review:not([hidden])'))) {
      target.scrollIntoView({block:'start', behavior:'instant'});
    }
  }

  function renderUnavailable() {
    showFeatures(null);
    serverSnapshot = null;
    updateSummary(null);
    each('[data-google-review-feed]', function (container) {
      container.replaceChildren();
      container.hidden = false;
      container.classList.add('tst-google-reviews');
      container.appendChild(element('p', 'tst-google-reviews-unavailable', 'Google reviews are temporarily unavailable here.'));
      var source = snapshot ? snapshot.sourceUrl : defaultSource;
      if (source) container.appendChild(sourceLink(source, 'See the current reviews on Google'));
    });
    status(snapshot ? 'Last successful Google check: ' + formattedDate(snapshot.fetchedAt, false) + '. Please check Google for the current reviews.' : 'Please check Google for the current rating and reviews.');
  }

  function updateStatus(data) {
    var stale = Date.now() - Date.parse(data.fetchedAt) > 36 * HOUR;
    status((stale ? 'Last successful Google check: ' : 'Checked on Google: ') + formattedDate(data.fetchedAt, false) + '. Reviews sync daily.' + (stale ? ' The next update is delayed; see Google for the current reviews.' : ''));
  }

  function expireAt(value) {
    window.clearTimeout(expiryTimer);
    expiryTimer = window.setTimeout(function () { renderUnavailable(); refresh(); }, Math.max(0, Date.parse(value) - Date.now()));
  }

  function prepareServerContent() {
    each('.tst-google-review-text', prepareDisclosure);
    var marker = document.querySelector('[data-review-rendered="true"]');
    if (!marker) return false;
    var checked = timestamp(marker.dataset.reviewFetchedAt);
    var expires = timestamp(marker.dataset.reviewExpiresAt);
    var now = Date.now();
    if (!Number.isFinite(checked) || !Number.isFinite(expires) || checked > now + 5 * 60 * 1000 || expires <= now || expires <= checked || expires - checked > MAX_AGE || now - checked > MAX_AGE) {
      renderUnavailable();
      return false;
    }
    serverSnapshot = { fetchedAt: marker.dataset.reviewFetchedAt, expiresAt: marker.dataset.reviewExpiresAt };
    expireAt(serverSnapshot.expiresAt);
    return true;
  }

  function render(data) {
    serverSnapshot = null;
    updateSummary(data);
    each('[data-google-review-feed]', function (container) { renderFeed(container, data); });
    updateStatus(data);
    expireAt(data.expiresAt);
    showFeatures(data);
  }

  async function fetchJson(url, maxBytes) {
    var controller = new AbortController();
    var timeout = window.setTimeout(function () { controller.abort(); }, 15000);
    try {
      var response = await window.fetch(url, { credentials: 'omit', cache: 'no-store', signal: controller.signal, headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error('Review request failed');
      var contentLength = Number(response.headers.get('content-length'));
      if (contentLength > maxBytes) throw new Error('Review response too large');
      var text;
      if (response.body && response.body.getReader) {
        var reader = response.body.getReader();
        var chunks = [];
        var total = 0;
        while (true) {
          var part = await reader.read();
          if (part.done) break;
          total += part.value.byteLength;
          if (total > maxBytes) { await reader.cancel(); throw new Error('Review response too large'); }
          chunks.push(part.value);
        }
        var bytes = new Uint8Array(total);
        var position = 0;
        chunks.forEach(function (chunk) { bytes.set(chunk, position); position += chunk.byteLength; });
        text = new TextDecoder().decode(bytes);
      } else {
        text = await response.text();
        if (text.length > maxBytes) throw new Error('Review response too large');
      }
      return JSON.parse(text);
    } finally { window.clearTimeout(timeout); }
  }

  async function refresh() {
    if (pending || !config) return;
    pending = true;
    lastAttempt = Date.now();
    try {
      var next = validate(await fetchJson(config.endpoint, MAX_BYTES));
      var changed = !snapshot || next.fetchedAt !== snapshot.fetchedAt;
      snapshot = next;
      if (changed) render(snapshot);
      else updateStatus(snapshot);
    } catch (_) {
      var available = snapshot || serverSnapshot;
      if (!available || Date.parse(available.expiresAt) <= Date.now()) renderUnavailable();
      else status('Last successful Google check: ' + formattedDate(available.fetchedAt, false) + '. The next update is delayed; see Google for the current reviews.');
    } finally {
      pending = false;
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(refresh, HOUR);
    }
  }

  async function start() {
    // Keep the edge's missing-page or temporary-error response intact, even if the API recovers.
    if (window.location.pathname === '/reviews.html' && requestedReviewPage() !== 1) {
      var marker = document.querySelector('[data-review-rendered="true"]');
      if (marker && (['404', '503'].includes(marker.dataset.reviewStatusCode) ||
          document.querySelector('[data-google-review-feed] .tst-google-reviews-unavailable'))) return;
    }
    var sourceAnchor = document.querySelector('[data-google-review-link]');
    defaultSource = sourceAnchor ? googleUrl(sourceAnchor.getAttribute('href')) : null;
    var hasServerContent = prepareServerContent();
    var settings;
    try { settings = await fetchJson('/assets/google-reviews-config.json', 8192); } catch (_) { return; }
    // A disabled or missing config preserves the dated, manually checked HTML exactly.
    if (!settings || settings.enabled !== true || typeof settings.endpoint !== 'string') return;
    try {
      var endpoint = new URL(settings.endpoint, window.location.href);
      if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password) return;
      config = { endpoint: endpoint.href };
    } catch (_) { return; }
    hideLegacy();
    retireLegacyReviewSchema();
    if (!hasServerContent) {
      updateSummary(null);
      status('Checking Google reviews…');
    }
    await refresh();
    routeLegacyReviewHash();
    window.addEventListener('hashchange', routeLegacyReviewHash);
    if (document.readyState !== 'complete') window.addEventListener('load', routeLegacyReviewHash, { once: true });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible') return;
      var available = snapshot || serverSnapshot;
      if (available && Date.parse(available.expiresAt) <= Date.now()) renderUnavailable();
      if (Date.now() - lastAttempt >= HOUR) refresh();
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})(window, document);
