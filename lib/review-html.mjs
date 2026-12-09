import { findPhotoPick, findPick, photoKey, reviewKey, stablePhotoKey } from './story-keys.mjs';
import { SOURCE_URL, validateSnapshot, safeReviewPhotoUrl } from './google-reviews.mjs';

export const REVIEW_PAGE_SIZE = 6;
export const REVIEW_HOME_LIMIT = 3;
const REVIEW_CANONICAL_ORIGIN = 'https://tokyosignaturetours.com';
const REVIEW_LEGACY_SCHEMA_ID = `${REVIEW_CANONICAL_ORIGIN}/reviews.html#guide-review-collection`;
const REVIEW_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function escapeReviewHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function reviewDate(value, short = false) {
  // Match the browser's Asia/Tokyo calendar date without per-card Intl setup.
  const date = new Date(Date.parse(value) + 9 * 60 * 60 * 1000);
  const month = REVIEW_MONTHS[date.getUTCMonth()];
  return `${date.getUTCDate()} ${short ? month.slice(0, 3) : month} ${date.getUTCFullYear()}`;
}

function reviewStars(rating) {
  const filled = Math.max(0, Math.min(5, Math.round(rating)));
  return '★'.repeat(filled) + '☆'.repeat(5 - filled);
}

function reviewPageHref(page) {
  return `/reviews.html${page > 1 ? `?page=${page}` : ''}#google-review-feed`;
}

export function reviewLandingPath(model, key) {
  if (!/^[a-f0-9]{64}$/.test(key) || !model.snapshot) return null;
  const index = model.snapshot.reviews.findIndex(review => reviewKey(review) === key);
  if (index < 0) return null;
  const page = Math.floor(index / REVIEW_PAGE_SIZE) + 1;
  return `/reviews.html${page > 1 ? `?page=${page}` : ''}#review-${key}`;
}

function shareLink(key) {
  return `<a class="review-permalink" href="/reviews.html?review=${key}">Link to this review</a>`;
}

function archiveDetails(snapshot, page) {
  const start = (page - 1) * REVIEW_PAGE_SIZE;
  const end = Math.min(start + REVIEW_PAGE_SIZE, snapshot.count);
  const earliest = reviewDate(snapshot.reviews[end - 1].updatedAt);
  const latest = reviewDate(snapshot.reviews[start].updatedAt);
  const dates = earliest === latest ? earliest : `${earliest} to ${latest}`;
  const description = end === start + 1
    ? `Read guest review ${end} of ${snapshot.count} for Tokyo Signature Tours, dated ${latest}.`
    : `Read guest reviews ${start + 1}–${end} of ${snapshot.count} for Tokyo Signature Tours, covering ${dates}.`;
  return {
    heading: `Guest Reviews – Page ${page}`,
    title: `Tokyo Tour Guest Reviews – Page ${page} | Tokyo Signature Tours`,
    breadcrumb: `Reviews – Page ${page}`,
    description,
  };
}

export function createReviewPageModel(raw, url, now = Date.now()) {
  const requestUrl = new URL(url);
  const isReviews = requestUrl.pathname === '/reviews.html';
  const isHome = requestUrl.pathname === '/' || requestUrl.pathname === '/index.html';
  const pages = requestUrl.searchParams.getAll('page');
  const validPage = !isReviews || pages.length === 0 || (pages.length === 1 && /^[1-9]\d{0,5}$/.test(pages[0]));
  const page = isReviews && pages.length && validPage ? Number(pages[0]) : 1;
  let snapshot = null;
  try { snapshot = validateSnapshot(raw, now); } catch { /* An unavailable/expired snapshot is never rendered. */ }
  if (snapshot) snapshot.reviews.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || a.id.localeCompare(b.id));
  const totalPages = snapshot ? Math.max(1, Math.ceil(snapshot.count / REVIEW_PAGE_SIZE)) : null;
  const status = !validPage || (snapshot && isReviews && page > totalPages) ? 404 : (!snapshot && isReviews && page > 1 ? 503 : 200);
  const canonicalPath = isHome ? '/' : requestUrl.pathname;
  const canonical = `${REVIEW_CANONICAL_ORIGIN}${canonicalPath}${isReviews && page > 1 && status !== 404 ? `?page=${page}` : ''}`;
  const archive = isReviews && page > 1 && status === 200 ? archiveDetails(snapshot, page) : null;
  return { snapshot, isReviews, isHome, page, totalPages, status, canonical, archive, pageSize: REVIEW_PAGE_SIZE };
}

function reviewSourceLink(label = 'View on Google') {
  return `<a class="tst-google-reviews-link" href="${escapeReviewHtml(SOURCE_URL)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
}

// Written permission is limited to the six original, unedited stories. Replacing
// a story never transfers its approval to a different guest or a new revision.
const originalPicks = new Set([
  '5e60cfb:19:37711034', 'b276ed97:18:2f42a607', '48b6d210:13:d78c263b',
  '28d14b92:19:33f39fa3', '6c12f36d:11:adde8e97', 'b5e40f8a:18:6b760e8c'
]);

function explicitPhotoKeys(approvals) {
  return new Set((approvals || '').split(',').filter(key => /^[a-f0-9]{64}$/.test(key)));
}

function collectOverrides(overrides, allowedReviews) {
  return { element(node) {
    const key = node.getAttribute('data-photo-review');
    if (!/^[a-f0-9]{64}$/.test(key) || (allowedReviews && !allowedReviews.has(key))) return;
    // Conflicting records never broaden a selection. An empty selection withdraws all photos.
    overrides.set(key, overrides.has(key) ? new Set() : explicitPhotoKeys(node.getAttribute('data-photo-selection')));
  } };
}

// The homepage reads the same origin registry used by the archive. A missing or
// incomplete registry is different from a successfully read, empty registry.
export async function readHomePhotoOverrides(response, reviews, HTMLRewriterImpl = globalThis.HTMLRewriter) {
  if (response.status !== 200 || !/^text\/html\b/i.test(response.headers.get('Content-Type') || '') || !response.body) return null;
  const overrides = new Map();
  const keys = new Set(reviews.map(reviewKey));
  let containers = 0, complete = false;
  const registry = new HTMLRewriterImpl()
    .on('#review-photo-overrides', { element(node) {
      containers++;
      node.onEndTag(() => { complete = true; });
    } })
    .on('#review-photo-overrides [data-photo-review]', collectOverrides(overrides, keys));
  await registry.transform(response).body.pipeTo(new WritableStream());
  return containers === 1 && complete ? overrides : null;
}

function matchingPhotos(review, allowed, allowOriginal = false) {
  return (review.media || []).filter(item => safeReviewPhotoUrl(item.url) &&
    (allowOriginal || allowed.has(photoKey(review, item))));
}

function guestPhotoLink(item, index, caption = '') {
  const url = escapeReviewHtml(item.url);
  const label = escapeReviewHtml(item.label || ('Guest photo ' + (index + 1) + ' from this Google review'));
  return '<a class="guest-photo" href="' + url + '" target="_blank" rel="noopener noreferrer" aria-label="' +
    (caption || ('Enlarge guest photo ' + (index + 1))) + '">' +
    '<img loading="lazy" decoding="async" referrerpolicy="no-referrer" width="112" height="88" src="' + url + '" alt="' + label + '">' +
    (caption ? '<span>' + caption + '</span>' : '') + '</a>';
}

function guestMedia(review, pick, approvals) {
  const allowOriginal = approvals === 'approved-original' && originalPicks.has(pick) &&
    Date.parse(review.createdAt) === Date.parse(review.updatedAt) &&
    Date.parse(review.updatedAt) < Date.parse('2026-12-08T00:00:00+09:00');
  const media = matchingPhotos(review, explicitPhotoKeys(approvals), allowOriginal);
  if (!media.length) return '';
  const images = media.map((item, index) => guestPhotoLink(item, index)).join('');
  return '<div class="guest-media"><div class="guest-media-label">Photos from this Google review</div>' +
    '<div class="guest-media-rail">' + images + '</div></div>';
}

function archiveMedia(review, approval) {
  if (!approval) return '';
  const media = matchingPhotos(review, approval.keys);
  if (!media.length) return '';
  const caption = media.length === 1 ? 'View photo' : 'View ' + media.length + ' photos';
  const remaining = media.slice(1);
  const deferred = remaining.map((item, index) => guestPhotoLink(item, index + 1)).join('');
  const fallback = remaining.map((item, index) =>
    '<li><a href="' + escapeReviewHtml(item.url) + '" target="_blank" rel="noopener noreferrer">Photo ' +
    (index + 2) + ' of ' + media.length + '</a></li>').join('');
  return '<div class="archive-review-photos" data-archive-photos data-archive-revision="' + approval.revision + '">' +
    guestPhotoLink(media[0], 0, caption) + (deferred ? '<template>' + deferred + '</template>' +
      '<noscript><details><summary>More photos from this review</summary><ul>' + fallback +
      '</ul></details></noscript>' : '') + '</div>';
}

function approvedGallery(review, overrides) {
  const selected = overrides?.get(reviewKey(review));
  const photos = review.media.filter(item => safeReviewPhotoUrl(item.url) &&
    (selected ? selected.has(stablePhotoKey(review, item)) : item.approved === true));
  if (!photos.length) return '';
  const count = photos.length;
  const caption = `View ${count} ${count === 1 ? 'photo' : 'photos'}`;
  const links = photos.map((item, i) => {
    const title = item.label || `Guest photo ${i + 1} of ${count} from this Google review`;
    const alt = escapeReviewHtml(title);
    const href = escapeReviewHtml(item.url);
    const attrs = `href="${href}" data-photo-key="${stablePhotoKey(review, item)}" data-photo-alt="${alt}" target="_blank" rel="noopener noreferrer"`;
    if (i === 0) return `<a class="archive-photo-trigger" ${attrs}><img src="${href}" alt="${alt}" loading="lazy" decoding="async" referrerpolicy="no-referrer" width="84" height="66"><span>${caption}</span></a>`;
    return `<li><a ${attrs}>Photo ${i + 1} of ${count}</a></li>`;
  });
  const [cover, ...remaining] = links;
  const details = remaining.length ? `<details><summary>More photos from this review</summary><ol start="2">${remaining.join('')}</ol></details>` : '';
  return `<div class="archive-review-photos" data-archive-photos data-review-gallery>${cover}${details}</div>`;
}

export function renderFeaturedReview(snapshot, pick, approvals, overrides) {
  if (!snapshot) return '';
  const featured = findPick(snapshot.reviews, pick);
  if (!featured) return '';
  const { review, quote } = featured;
  const e = escapeReviewHtml;
  const label = review.createdAt === review.updatedAt ? '' : 'Updated ';
  let media = '';
  if (snapshot.status !== 'stale') {
    media = snapshot.photoAudit?.rightsCapturedAt || overrides?.has(reviewKey(review))
      ? approvedGallery(review, overrides) : guestMedia(review, pick, approvals);
  }
  return '<blockquote class="story-quote">“' + e(quote) + '”</blockquote>' +
    '<div class="story-author"><span class="story-rating" role="img" aria-label="' + review.rating + ' out of 5 stars">' +
    reviewStars(review.rating) + '</span><span class="story-name">' + e(review.author) + '</span></div>' +
    '<time class="story-date" datetime="' + e(review.updatedAt) + '">Google review excerpt · ' + label + reviewDate(review.updatedAt,true) + '</time>' +
    media +
    '<details class="story-details"><summary><span class="story-read">Read full review</span><span class="story-less">Show less</span></summary>' +
    '<p class="story-full">' + e(review.comment) + '</p>' + reviewSourceLink('See all reviews on Google') + '</details>' +
    shareLink(reviewKey(review));
}

function renderReviewCard(review, media) {
  const key = reviewKey(review);
  const modified = Date.parse(review.updatedAt) !== Date.parse(review.createdAt);
  const comment = review.comment.trim() ?
    `<details class="tst-google-review-text"><summary class="tst-google-review-text-summary"><span class="tst-google-review-comment">${escapeReviewHtml(review.comment)}</span><span class="tst-google-review-toggle"><span class="tst-review-read">Read full review</span><span class="tst-review-close">Show less</span></span></summary></details>` :
    '<p class="tst-google-review-no-comment">This guest left a rating without a written review.</p>';
  return `<article class="tst-google-review-card" id="review-${key}"><header class="tst-google-review-card-header"><h3 class="tst-google-review-author">${escapeReviewHtml(review.author)}</h3><span class="tst-google-review-stars" role="img" aria-label="${review.rating} out of 5 stars">${reviewStars(review.rating)}</span></header><time class="tst-google-review-date" datetime="${escapeReviewHtml(review.updatedAt)}">${modified ? 'Updated' : 'Published'} ${reviewDate(review.updatedAt, true)}</time>${comment}${media}<p class="tst-google-review-attribution">${reviewSourceLink('Posted on Google')} · ${shareLink(key)}</p></article>`;
}

function renderReviewPagination(page, totalPages) {
  const link = (number, label, className, attrs = '') => `<a class="${className}" href="${reviewPageHref(number)}"${attrs}>${label}</a>`;
  let first = Math.max(2, page - 1);
  let last = Math.min(totalPages - 1, page + 1);
  if (page <= 2) last = Math.min(totalPages - 1, 3);
  if (page >= totalPages - 1) first = Math.max(2, totalPages - 2);
  const pageLink = number => link(number, number, 'tst-google-reviews-page-number', ` aria-label="Review page ${number}"${number === page ? ' aria-current="page"' : ''}`);
  let numbers = pageLink(1);
  if (first > 2) numbers += '<span class="tst-google-reviews-page-gap">…</span>';
  for (let number = first; number <= last; number++) numbers += pageLink(number);
  if (last < totalPages - 1) numbers += '<span class="tst-google-reviews-page-gap">…</span>';
  if (totalPages > 1) numbers += pageLink(totalPages);
  const previous = page > 1 ? link(page - 1, 'Previous', 'tst-google-reviews-page-step', ' rel="prev" aria-label="Previous review page"') : '<span class="tst-google-reviews-page-step" aria-disabled="true">Previous</span>';
  const next = page < totalPages ? link(page + 1, 'Next', 'tst-google-reviews-page-step', ' rel="next" aria-label="Next review page"') : '<span class="tst-google-reviews-page-step" aria-disabled="true">Next</span>';
  return `<nav class="tst-google-reviews-pagination" aria-label="Google review pages">${previous}<div class="tst-google-reviews-page-numbers">${numbers}</div>${next}</nav>`;
}

export function renderReviewFeed(model, archiveApprovals = new Map(), overrides) {
  if (model.status === 404) return '<p class="tst-google-reviews-unavailable">This review page does not exist.</p><a class="tst-google-reviews-more" href="/reviews.html#google-review-feed">Go to the first review page</a>';
  const data = model.snapshot;
  if (!data) return `<p class="tst-google-reviews-unavailable">Google reviews are temporarily unavailable here.</p>${reviewSourceLink('See the current reviews on Google')}`;
  let html = `<div class="tst-google-reviews-meta"><p class="tst-google-reviews-order">${model.archive ? 'Guest reviews' : 'Latest guest reviews'}</p>${reviewSourceLink()}</div>`;
  if (!data.count) return html + '<p class="tst-google-reviews-empty">There are no Google reviews to display yet.</p>';
  const start = model.isHome ? 0 : (model.page - 1) * REVIEW_PAGE_SIZE;
  const end = Math.min(start + (model.isHome ? REVIEW_HOME_LIMIT : REVIEW_PAGE_SIZE), data.count);
  if (!model.isHome) html += `<p class="tst-google-reviews-range" role="status" aria-live="polite">Reviews ${start + 1}–${end} of ${data.count} · newest first</p>`;
  html += '<div class="tst-google-reviews-grid">' + data.reviews.slice(start, end).map(review => {
    let media = '';
    if ((model.isReviews || (model.isHome && overrides && data.photoAudit?.rightsCapturedAt)) && data.status === 'fresh') {
      media = data.photoAudit?.rightsCapturedAt || overrides?.has(reviewKey(review)) ? approvedGallery(review, overrides) : archiveMedia(review, archiveApprovals.get(review.id));
    }
    return renderReviewCard(review, media);
  }).join('') + '</div>';
  if (model.isHome && data.count > REVIEW_HOME_LIMIT) html += `<a class="tst-google-reviews-more" href="${reviewPageHref(1)}">See all ${data.count} reviews</a>`;
  if (!model.isHome && model.totalPages > 1) html += renderReviewPagination(model.page, model.totalPages);
  return html;
}

export function retireReviewSchema(text, model) {
  try {
    const data = JSON.parse(text);
    if (!Array.isArray(data?.['@graph'])) return text;
    data['@graph'] = data['@graph'].filter(node => node?.['@id'] !== REVIEW_LEGACY_SCHEMA_ID);
    for (const node of data['@graph']) {
      if (node?.mainEntity?.['@id'] === REVIEW_LEGACY_SCHEMA_ID) delete node.mainEntity;
      if (model.isReviews && node?.['@type'] === 'CollectionPage') {
        node.url = model.canonical;
        if (model.snapshot) node.dateModified = model.snapshot.fetchedAt;
        if (model.archive) {
          node['@id'] = `${model.canonical}#webpage`;
          node.name = model.archive.title;
          node.description = model.archive.description;
          node.breadcrumb = { '@id': `${model.canonical}#breadcrumb` };
        }
      }
      if (model.archive && node?.['@type'] === 'BreadcrumbList' && Array.isArray(node.itemListElement)) {
        node['@id'] = `${model.canonical}#breadcrumb`;
        const current = node.itemListElement.at(-1);
        if (current) {
          current.name = model.archive.breadcrumb;
          current.item = model.canonical;
        }
      }
    }
    return JSON.stringify(data).replace(/</g, '\\u003c');
  } catch { return text.includes(REVIEW_LEGACY_SCHEMA_ID) ? '{}' : text; }
}

// Cloudflare's native streaming parser edits only explicit review markers.
// Pricing, navigation and unrelated page content are retained from the origin.
export function rewriteReviewPage(response, model, { HTMLRewriterImpl = globalThis.HTMLRewriter, preview = false, homeOverrides = null } = {}) {
  if (typeof HTMLRewriterImpl !== 'function') throw new Error('HTML rewriting unavailable');
  const data = model.snapshot;
  const hasRating = data && data.count > 0;
  const score = hasRating ? data.rating.toFixed(1) : '—';
  const updated = data ? reviewDate(data.fetchedAt) : '';
  const setText = value => ({ element(element) { element.setInnerContent(value); } });
  const mark = element => {
    element.setAttribute('data-review-rendered', 'true');
    if (data) {
      element.setAttribute('data-review-fetched-at', data.fetchedAt);
      element.setAttribute('data-review-expires-at', data.expiresAt);
    } else {
      element.removeAttribute('data-review-fetched-at');
      element.removeAttribute('data-review-expires-at');
    }
    element.setAttribute('data-review-page', String(model.page));
    element.setAttribute('data-review-page-size', String(REVIEW_PAGE_SIZE));
    element.setAttribute('data-review-status-code', String(model.status));
  };
  const archiveApprovals = new Map();
  const overrides = model.isHome ? homeOverrides : new Map();
  if (model.isReviews && model.status === 200 && data?.status === 'fresh' && data.count) {
    const start = (model.page - 1) * REVIEW_PAGE_SIZE;
    const rows = data.reviews.slice(start, start + REVIEW_PAGE_SIZE);
    // The source registry precedes the feed inside the first-page overview.
    // Read it from the untouched stream before the next transform removes that
    // entire subtree on paginated pages; no second origin request is needed.
    const registry = new HTMLRewriterImpl().on('#review-photo-overrides [data-photo-review]', collectOverrides(overrides));
    if (!data.photoAudit?.rightsCapturedAt) registry.on('#guest-stories #archive-photo-sources .story-review[data-review-pick]', { element(node) {
        const pick = node.getAttribute('data-review-pick');
        if (!pick?.startsWith('v2:')) return;
        const keys = explicitPhotoKeys(node.getAttribute('data-review-photos'));
        if (!keys.size) return;
        const selected = findPhotoPick(rows, pick);
        if (selected) archiveApprovals.set(selected.review.id, { revision: pick.split(':')[2], keys });
      } });
    response = registry.transform(response);
  }
  let schemaText = '';
  const rewriter = new HTMLRewriterImpl()
    .on('body', { element: mark })
    .on('#archive-photo-sources', { element(node) { node.remove(); } })
    .on('#review-photo-overrides', { element(node) { node.remove(); } })
    .on('[data-google-review-legacy]', { element(element) { element.remove(); } })
    .on('[data-google-review-feed]', { element(element) {
      mark(element);
      element.setAttribute('id', 'google-review-feed');
      element.removeAttribute('hidden');
      element.setAttribute('class', `${element.getAttribute('class') || ''} tst-google-reviews`.trim());
      if (model.isHome) element.setAttribute('data-review-limit', String(REVIEW_HOME_LIMIT));
      if (model.isReviews && model.status === 200) element.setAttribute('data-archive-photos-rendered', 'true');
      if ((model.isReviews || model.isHome) && data?.photoAudit?.rightsCapturedAt) element.setAttribute('data-review-photo-policy', 'snapshot');
      element.setInnerContent(renderReviewFeed(model, archiveApprovals, overrides), { html: true });
    } })
    .on('[data-google-rating-score]', setText(score))
    .on('[data-google-review-count]', setText(data ? String(data.count) : '—'))
    .on('[data-google-review-count-label]', setText(data ? `${data.count} ${data.count === 1 ? 'review' : 'reviews'}` : 'View reviews on Google'))
    .on('[data-google-review-checked]', { element(element) {
      element.setInnerContent(data ? reviewDate(data.fetchedAt, element.getAttribute('data-date-format') === 'short') : 'unavailable');
      if (data) element.setAttribute('datetime', data.fetchedAt); else element.removeAttribute('datetime');
    } })
    .on('[data-google-review-check-note]', setText(data ? `Google rating checked on ${updated}.` : 'See the current rating and reviews on Google.'))
    .on('[data-google-review-summary]', setText(data ? `${hasRating ? `${score} on Google` : 'No Google reviews yet'} · checked ${reviewDate(data.fetchedAt, true)}` : 'Google reviews'))
    .on('[data-google-rating-stars], [data-google-review-summary-stars]', { element(element) {
      element.setInnerContent(hasRating ? reviewStars(data.rating) : '');
      element.setAttribute('role', 'img');
      element.setAttribute('aria-label', hasRating ? `${score} out of 5 stars` : 'Rating unavailable');
      if (hasRating) element.removeAttribute('hidden'); else element.setAttribute('hidden', '');
    } })
    .on('[data-google-review-link]', { element(element) {
      element.setAttribute('href', SOURCE_URL);
      element.setAttribute('aria-label', data ? `${hasRating ? `Rated ${score} on Google with ` : ''}${data.count} reviews, checked on ${updated}. View reviews on Google Maps.` : 'View the current Tokyo Signature Tours reviews on Google Maps.');
    } })
    .on('[data-google-review-status]', { element(element) {
      element.removeAttribute('hidden');
      element.setInnerContent(data ? `${data.status === 'stale' ? 'Last successful Google check' : 'Checked on Google'}: ${updated}. Reviews sync daily.${data.status === 'stale' ? ' The next update is delayed; see Google for the current reviews.' : ''}` : 'Please check Google for the current rating and reviews.');
    } })
    .on('link[rel="canonical"]', { element(element) { element.setAttribute('href', model.canonical); } })
    .on('meta[property="og:url"]', { element(element) { element.setAttribute('content', model.canonical); } })
    .on('script[type="application/ld+json"]', {
      element(element) { schemaText = ''; element.onEndTag(tag => tag.before(retireReviewSchema(schemaText, model), { html: true })); },
      text(chunk) { schemaText += chunk.text; chunk.remove(); },
    });
  if (model.isReviews && model.status === 200 && model.page === 1 && data) {
    rewriter.on('#guest-stories .story-review[data-review-pick]', { element(node) {
      const html = renderFeaturedReview(data, node.getAttribute('data-review-pick'), node.getAttribute('data-review-photos'), overrides);
      if (!html) return;
      node.removeAttribute('hidden');
      node.setAttribute('data-story-rendered', 'true');
      node.setInnerContent(html, {html:true});
    } }).on('#guest-stories .story-policy', { element(node) { node.removeAttribute('hidden'); } });
  } else if (model.isReviews && model.status !== 200) {
    rewriter.on('#guest-stories', { element(node) { node.remove(); } });
  }
  if (model.archive) {
    const { title, heading, description, breadcrumb } = model.archive;
    const setContent = value => ({ element(element) { element.setAttribute('content', value); } });
    rewriter
      .on('title', setText(title))
      .on('meta[property="og:title"]', setContent(title))
      .on('meta[name="twitter:title"]', setContent(title))
      .on('meta[name="description"]', setContent(description))
      .on('meta[property="og:description"]', setContent(description))
      .on('meta[name="twitter:description"]', setContent(description))
      .on('#section-1-title', setText(heading))
      .on('.crumbs [aria-current="page"]', setText(breadcrumb))
      .on('[data-review-archive-summary]', setText(description))
      .on('[data-review-overview-only]', { element(element) { element.remove(); } });
  }
  const headers = new Headers(response.headers);
  for (const name of ['Content-Length', 'Content-Encoding', 'ETag', 'Last-Modified', 'Set-Cookie', 'Age']) headers.delete(name);
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Content-Type-Options', 'nosniff');
  if (preview || model.status !== 200) headers.set('X-Robots-Tag', 'noindex');
  if (model.status === 503) headers.set('Retry-After', '300');
  return rewriter.transform(new Response(response.body, { status: model.status, headers }));
}
