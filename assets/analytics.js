/* One production GTM container owns the GA4 configuration and page view. */
(() => {
  'use strict';
  if (window.__tstAnalyticsInstalled) return;
  window.__tstAnalyticsInstalled = true;

  // Loading third-party media remains a separate, explicit visitor action.
  document.querySelectorAll('[data-tst-instagram-load]').forEach(button => {
    button.hidden = false;
    button.addEventListener('click', () => {
      if (button.disabled) return;
      button.disabled = true;
      const notice = document.getElementById(button.getAttribute('aria-describedby'));
      if (notice) notice.textContent = 'Loading Instagram content…';
      const script = document.createElement('script');
      script.async = true;
      script.src = 'https://www.instagram.com/embed.js';
      script.onload = () => {
        button.textContent = 'Instagram content loaded';
        if (notice) notice.textContent = 'This embedded post is provided by Instagram (Meta).';
      };
      script.onerror = () => {
        button.disabled = false;
        if (notice) notice.textContent = 'The post could not load. You can try again or use the Instagram link.';
        script.remove();
      };
      document.body.appendChild(script);
    });
  });

  if (location.origin !== 'https://tokyosignaturetours.com') return;
  const pages = new Map([
    ['', 'home'], ['/index', 'home'], ['/about', 'about'], ['/contact', 'contact'],
    ['/tours', 'tours'], ['/faq', 'faq'], ['/reviews', 'reviews'],
    ['/private-tokyo-tour-guide', 'private_guide'],
    ['/terms', 'terms'], ['/legal', 'legal'], ['/privacy', 'privacy'],
    ['/terms-ja', 'terms_ja'], ['/legal-ja', 'legal_ja'], ['/privacy-ja', 'privacy_ja']
  ]);
  const pageOf = path => pages.get(path.replace(/\/+$/, '').replace(/\.html$/, ''));
  const page = pageOf(location.pathname);
  // Never measure payment status or unknown paths, including preview routes.
  if (!page) return;

  // No new preferences are saved. Honor a previous refusal until its original expiry.
  if (navigator.globalPrivacyControl || navigator.doNotTrack === '1' || window.doNotTrack === '1') return;
  try {
    const previous = JSON.parse(localStorage.getItem('tst_analytics_consent_v1'));
    if (previous?.analytics === 'denied' && previous.expiresAt > Date.now()) return;
  } catch { return; }

  const stream = 'G-2P5MT76792';
  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }

  // Set storage rules before any GTM event. No visitor choice is synthesized.
  gtag('consent', 'default', {
    ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied'
  });
  gtag('consent', 'default', {
    analytics_storage: 'denied',
    region: [
      'AT','BE','BG','HR','CY','CZ','DK','EE','FI','FR','DE','GR','HU','IE',
      'IT','LV','LT','LU','MT','NL','PL','PT','RO','SK','SI','ES','SE',
      'IS','LI','NO','GB','CH','CA-QC','BR','TR','ZA'
    ]
  });
  gtag('set', {
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
    ads_data_redaction: true,
    page_location: location.origin + location.pathname,
    page_referrer: document.referrer ? new URL(document.referrer).origin : ''
  });
  window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
  const tag = document.createElement('script');
  tag.async = true;
  tag.referrerPolicy = 'origin';
  tag.src = 'https://www.googletagmanager.com/gtm.js?id=GTM-KP5FS3V4';
  document.head.appendChild(tag);
  window.__tstAnalyticsActive = true;

  // One event per interaction. The historical contact and story events remain
  // separate conversion indicators and should not be added to this total.
  function count(action, area) {
    gtag('event', 'site_click', {
      send_to: stream, link_id: action, cta_location: area,
      page_type: page === 'private_guide' ? 'private_tokyo_tour_guide' : page
    });
  }

  function areaOf(target) {
    const explicit = target.closest('[data-cta-location]')?.dataset.ctaLocation;
    if (['header','menu','hero','booking','contact','footer','sticky','body'].includes(explicit)) return explicit;
    if (target.closest('#stickyBuy, .sticky-buy, [data-cta-location="sticky"]')) return 'sticky';
    if (target.closest('#mobile-menu, .side-menu')) return 'menu';
    if (target.closest('footer, [role="contentinfo"]')) return 'footer';
    if (target.closest('header, [role="banner"]')) return 'header';
    if (target.closest('#booking, .booking-shell, [data-cta-location="booking"], .all-prices')) return 'booking';
    if (target.closest('.hero, .hero-actions, section.first')) return 'hero';
    if (target.closest('#contact') || page === 'contact') return 'contact';
    return 'body';
  }

  const destinations = new Set(['home', 'about', 'contact', 'faq', 'tours', 'reviews', 'private_guide']);
  function linkAction(link) {
    if (link.protocol === 'mailto:') return 'email';
    if (link.protocol === 'tel:') return 'phone';
    if (link.hostname === 'wa.me' || /(^|\.)whatsapp\.com$/.test(link.hostname)) return 'whatsapp';
    if (link.dataset.guestStoryLink === 'external_story') return 'story';
    if (link.dataset.guestStoryLink === 'internal_tour_cta') return 'tour_cta';
    if (link.origin !== location.origin) {
      if (/(^|\.)instagram\.com$/.test(link.hostname)) return 'instagram';
      if (/(^|\.)facebook\.com$/.test(link.hostname)) return 'facebook';
      if (link.hostname === 'maps.app.goo.gl' ||
          (/(^|\.)google\.com$/.test(link.hostname) && link.pathname.startsWith('/maps'))) return 'google_maps';
      return 'external';
    }
    if (link.hash === '#booking' || link.hash === '#group-prices' || link.hash === '#tour-options') return 'price';
    const destination = pageOf(link.pathname);
    if (destination === page && link.hash) return 'anchor';
    return destinations.has(destination) ? 'to_' + destination : 'internal';
  }

  function actionOf(target) {
    const link = target.closest('a[href]');
    if (link) return linkAction(link);
    const button = target.closest('button, [role="button"], summary');
    if (!button) return 'other';
    if (button.matches('.menu-toggle, .side-menu-close')) return 'menu';
    if (button.matches('[data-tst-instagram-load]')) return 'instagram';
    if (button.closest('[data-review-carousel], .tst-google-reviews, .guide-review-card')) return 'review';
    if (button.closest('#gallery')) return 'gallery';
    if (button.closest('[data-faq-item]')) return 'faq';
    if (button.closest('.all-prices')) return 'price';
    if (button.matches('summary')) return 'details';
    if (button.matches('.dur-arrow')) return 'duration';
    const { duration, guests } = button.dataset;
    if (duration) return ['4', '6', '8'].includes(duration) ? 'duration_' + duration : 'duration';
    if (guests) return /^[1-6]$/.test(guests) ? 'guests_' + guests : 'guests';
    return 'button';
  }

  function onClick(event) {
    if (!event.isTrusted || (event.type === 'auxclick' && event.button !== 1)) return;
    const target = event.target;
    if (!(target instanceof Element) || target.closest('form, input, select, textarea, label, [contenteditable], [role="textbox"]')) return;
    count(actionOf(target), areaOf(target));
  }

  document.addEventListener('click', onClick, true);
  document.addEventListener('auxclick', onClick, true);
})();
