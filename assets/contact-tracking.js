/* GA4 contact and guest story events. A click is not a submitted inquiry or confirmed booking. */
(function (window, document) {
  'use strict';

  // Keep preview and local interactions out of production measurement.
  if (window.location.hostname !== 'tokyosignaturetours.com') return;

  if (window.__tstContactTrackingInstalled) return;
  window.__tstContactTrackingInstalled = true;

  var locations = ['header', 'menu', 'hero', 'booking', 'contact', 'footer', 'sticky', 'body'];
  var pageTypes = {
    '/': 'home',
    '/index': 'home',
    '/tours': 'tours',
    '/private-tokyo-tour-guide': 'private_tokyo_tour_guide',
    '/first-day-in-tokyo-private-tour': 'first_day',
    '/private-tokyo-tours-for-seniors': 'seniors',
    '/about': 'about',
    '/contact': 'contact',
    '/faq': 'faq',
    '/reviews': 'reviews',
    '/terms': 'terms',
    '/legal': 'legal',
    '/privacy': 'privacy'
  };
  var selectionLinkIds = ['bookingWhatsappBtn', 'bookingEmailBtn', 'bookingInquiry', 'bookingEmail', 'bookBtn', 'stickyEmailBtn'];
  var guestStories = {
    'tokyo-with-taka': {
      publication_name: 'have_time_will_travel',
      article_name: 'More Than a Guide: Our Unforgettable Day in Tokyo with Taka',
      article_url: 'https://havetimewilltravel.com/private-tokyo-tour-with-taka/'
    }
  };

  // The Google tag in the existing GTM container consumes standard gtag commands.
  function gtag() {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(arguments);
  }

  function trackStoryTourLink(link) {
    // Enhanced Measurement already captures external stories as outbound "click" events.
    if (link.getAttribute('data-guest-story-link') !== 'internal_tour_cta' ||
        link.origin !== window.location.origin) return;
    var card = link.closest('[data-story-id][data-story-placement]');
    if (!card) return;
    var id = card.getAttribute('data-story-id');
    var placement = card.getAttribute('data-story-placement');
    if (!Object.prototype.hasOwnProperty.call(guestStories, id) ||
        ['homepage', 'about', 'reviews', 'private_guide'].indexOf(placement) === -1) return;
    var story = guestStories[id];
    gtag('event', 'guest_story_click', {
      // Target the existing GA4 stream configured in GTM; do not configure another tag.
      send_to: 'G-2P5MT76792',
      publication_name: story.publication_name,
      article_name: story.article_name,
      article_url: story.article_url,
      placement: placement,
      link_type: 'internal_tour_cta'
    });
  }

  function contactMethod(link) {
    var url;
    try {
      url = new URL(link.getAttribute('href'), window.location.href);
    } catch (_) {
      return null;
    }
    if (url.protocol === 'mailto:') return 'email';
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (url.hostname === 'wa.me' && url.pathname !== '/') return 'whatsapp';
    if (['api.whatsapp.com', 'web.whatsapp.com', 'www.whatsapp.com', 'whatsapp.com'].indexOf(url.hostname) !== -1 && /^\/send\/?$/.test(url.pathname)) {
      return 'whatsapp';
    }
    return null;
  }

  function ctaLocation(link, pageType) {
    var explicit = link.closest('[data-cta-location]');
    var value = explicit && explicit.getAttribute('data-cta-location');
    if (locations.indexOf(value) !== -1) return value;
    if (link.closest('#stickyBuy, .sticky-buy')) return 'sticky';
    if (link.closest('#mobile-menu, .side-menu')) return 'menu';
    if (link.closest('footer, [role="contentinfo"]')) return 'footer';
    if (link.closest('header, [role="banner"]')) return 'header';
    if (link.closest('#booking, .booking-shell')) return 'booking';
    if (link.closest('.hero, .hero-actions, section.first')) return 'hero';
    if (link.closest('#contact') || pageType === 'contact') return 'contact';
    return 'body';
  }

  function numericAttribute(element, name) {
    var raw = element && element.getAttribute(name);
    if (raw === null || raw === undefined || !/^\d+(?:\.\d{1,2})?$/.test(raw)) return null;
    var value = Number(raw);
    return Number.isFinite(value) && value > 0 && value <= 100000 ? value : null;
  }

  function selectionFor(link, location) {
    // Rewritten inquiry links share one confirmed selection, including the Contact page.
    var selectionFlag = link.getAttribute('data-contact-selection');
    if (selectionFlag === 'false') return null;
    if (selectionFlag !== 'true' && (['booking','sticky'].indexOf(location) === -1 ||
        selectionLinkIds.indexOf(link.getAttribute('id')) === -1)) return null;
    var booking = selectionFlag === 'true' ? document.querySelector('#booking, #inquiry-selection') :
      link.closest('#booking, .booking-shell');
    if (!booking && location === 'sticky') booking = document.querySelector('#booking');
    if (!booking) return null;

    var duration = numericAttribute(booking, 'data-tour-duration');
    var guests = numericAttribute(booking, 'data-group-size');
    if (duration === null) duration = numericAttribute(booking.querySelector('[data-duration][aria-pressed="true"]'), 'data-duration');
    if (guests === null) guests = numericAttribute(booking.querySelector('[data-guests][aria-pressed="true"]'), 'data-guests');
    if ([4, 6, 8].indexOf(duration) === -1 || !Number.isInteger(guests) || guests < 1 || guests > 8) return null;

    var selection = { tour_duration: duration, group_size: guests };
    var total = numericAttribute(booking, 'data-total-price-usd');
    if (total === null) {
      // Use machine-readable published prices; never inspect link queries, drafts or free text.
      var cell = document.querySelector('[data-price-duration="' + duration + '"][data-price-guests="' + guests + '"][data-price-total]');
      total = numericAttribute(cell, 'data-price-total');
    }
    if (total !== null) {
      selection.total_price_usd = total;
      selection.price_per_person_usd = Math.round((total / guests) * 100) / 100;
    }
    return selection;
  }

  function leadSource(pageType, location, method) {
    var prefix = pageType === 'home' ? '' : pageType === 'private_tokyo_tour_guide' ? 'private_guide_' : pageType + '_';
    return prefix + location + '_' + method;
  }

  const styles = ['families','seniors','first-visit','multi-day','food','work-and-family'];
  function trackReview(action, style, placement) {
    if (!window.__tstAnalyticsActive || ![...styles,'all'].includes(style)) return;
    gtag('event','review_engagement',{
      send_to:'G-2P5MT76792', review_action:action, travel_style:style, placement:placement
    });
  }
  document.addEventListener('change', function (event) {
    if (!event.isTrusted || !window.__tstAnalyticsActive) return;
    if (event.target.matches('#guest-stories .style-switch select')) {
      const value = event.target.value;
      trackReview('filter',value === 'guest-stories' ? 'all' : value,'mobile_menu');
    }
  });
  document.addEventListener('click', function (event) {
    if (!window.__tstAnalyticsActive || !event.isTrusted) return;
    var target = event.target;
    if (target && typeof target.closest !== 'function') target = target.parentElement;
    var link = target && typeof target.closest === 'function' ? target.closest('a[href]') : null;
    const topic = target?.closest('#guest-stories article.story');
    if (topic) {
      const control = target.closest('.story-plan, .story-reference, .guide-link, .route-shortcut, .story-details summary, .guest-photo, .story-photo');
      const action = control?.matches('.story-plan') ? 'plan_tour' :
        control?.matches('.story-reference') ? 'share_link_click' :
        control?.matches('.guide-link') ? 'meet_guide' :
        control?.matches('.route-shortcut') ? 'itinerary' :
        control?.matches('summary') ? (control.parentElement.open ? '' : 'read_more') :
        control?.matches('.guest-photo, .story-photo') ? 'view_photo' : '';
      if (action) trackReview(action, topic.id, target.closest('.story-itinerary') ? 'itinerary' :
        target.closest('.story-more') ? 'additional' : 'lead');
    }
    if (!link) return;
    if (link.matches('#guest-stories .story-topics a, #guest-stories .story-back')) {
      trackReview('filter',link.hash === '#guest-stories' ? 'all' : link.hash.slice(1),'topic_link');
    }
    var method = contactMethod(link);
    if (!method) {
      trackStoryTourLink(link);
      return;
    }

    var pagePath = window.location.pathname;
    var pageKey = pagePath.replace(/\/+$/, '').replace(/\.html$/, '') || '/';
    var pageType = pageTypes[pageKey] || 'other';
    var location = ctaLocation(link, pageType);
    var payload = {
      event: 'contact_click',
      contact_method: method,
      cta_location: location,
      page_path: pagePath,
      page_type: pageType,
      lead_source: leadSource(pageType, location, method),
      // Explicit undefined values clear earlier selections in GTM's persistent data model.
      tour_duration: undefined,
      group_size: undefined,
      total_price_usd: undefined,
      price_per_person_usd: undefined
    };
    // A separate advisor inquiry does not describe the guest form's current selection.
    const fixedInquiry = link.dataset.fixedInquiry !== undefined;
    const detail = fixedInquiry ? null : document.getElementById('tour-preferences')?.dataset;
    payload.inquiry_type = ['tokyo','day_trip','group','multi_day'].includes(detail?.inquiryType) ? detail.inquiryType : undefined;
    payload.inquiry_details = ['date_and_party','date_only','party_only','none'].includes(detail?.inquiryDetails) ? detail.inquiryDetails : undefined;
    const style = fixedInquiry ? null : document.getElementById('review-trip-style')?.value;
    payload.travel_style = styles.includes(style) ? style : undefined;
    if (payload.travel_style) trackReview('contact_click',style,method);
    var selection = ['group','day_trip'].includes(payload.inquiry_type) ? null : selectionFor(link, location);
    if (selection) {
      Object.keys(selection).forEach(function (key) { payload[key] = selection[key]; });
    }
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(payload);
    // Native link navigation is deliberately left untouched.
  }, true);
})(window, document);
