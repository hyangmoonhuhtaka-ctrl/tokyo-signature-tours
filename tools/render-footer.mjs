// Run node tools/render-footer.mjs after editing. Commit the rendered HTML too.
// Use --check to detect missing markers, new pages or stale generated content.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { SOURCE_URL } from '../lib/google-reviews.mjs';

const root = new URL('../', import.meta.url);
const read = file => readFileSync(new URL(file, root), 'utf8');
const check = process.argv.includes('--check');
const business = {
  name: 'Tokyo Signature Tours', phone: '+81-90-8435-0822', email: 'info@tokyosignaturetours.com',
  instagram: 'https://www.instagram.com/tokyosignaturetours/',
  facebook: 'https://www.facebook.com/profile.php?id=61580978236755',
  tripadvisor: 'https://www.tripadvisor.com/Attraction_Review-g1066854-d34862508-Reviews-Tokyo_Signature_Tours-Shinagawa_Tokyo_Tokyo_Prefecture_Kanto.html',
  getYourGuide: 'https://www.getyourguide.com/-s699859',
  viatorTour: 'https://www.viator.com/tours/Tokyo/Private-Tokyo-Tour-with-a-Handpicked-Guide-and-Custom-Itinerary/d334-5720888P1',
  maps: SOURCE_URL.replaceAll('&','&amp;')
};
const year = new Date().getUTCFullYear();
const explore = [
  ['/', 'Home'], ['/tours.html', 'Tours &amp; Prices'], ['/private-tokyo-tour-guide.html', 'Private Tour Guides'],
  ['/about.html', 'About Us'], ['/reviews.html', 'Guest Reviews'], ['/faq.html', 'FAQ'], ['/contact.html', 'Contact']
];
const legal = [['/terms.html', 'Terms of Use'], ['/privacy.html', 'Privacy Policy'], ['/legal.html', 'Legal Notice (Japan)']];
// Unmodified Tripadvisor Ollie, Trip Pine. Official artwork from the Tripadvisor logo suite:
// https://assetlibrary.tripadvisor.com/share/92C90C50-7494-4BA1-BCF227D9717BF947/?mediaId=444B02E1-667C-4DDA-A646BBDBD0BF317E
const external = 'target="_blank" rel="noopener noreferrer"';
const icons = {
  "instagram": "<path d=\"M7 2h10a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5zm5 5a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm6.5-.75a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5zM12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6z\"/>",
  "facebook": "<path d=\"M13.5 9H16V6h-2.5C11.57 6 10 7.57 10 9.5V11H8v3h2v7h3v-7h2.1l.9-3H13v-1.5c0-.28.22-.5.5-.5z\"/>",
  "whatsapp": "<path d=\"M20.52 3.48A11.86 11.86 0 0 0 12.06 0C5.58 0 .36 5.21.36 11.67c0 2.06.54 4.08 1.56 5.86L0 24l6.63-1.88a12 12 0 0 0 5.43 1.35h.01c6.48 0 11.7-5.21 11.7-11.67 0-3.12-1.23-6.05-3.25-8.32zM12.06 22a9.9 9.9 0 0 1-5.04-1.37l-.36-.21-3.94 1.12 1.12-3.84-.23-.39a9.83 9.83 0 0 1-1.5-5.05C2.1 6.4 6.66 1.9 12.06 1.9c2.6 0 5.04 1.01 6.88 2.84a9.6 9.6 0 0 1 2.85 6.92c0 5.4-4.56 9.99-9.93 9.99zm5.04-7.6c-.27-.13-1.6-.79-1.84-.88-.24-.09-.42-.13-.6.13-.18.27-.69.88-.84 1.06-.16.18-.31.2-.58.07-.27-.13-1.14-.42-2.17-1.33-.8-.69-1.34-1.55-1.5-1.82-.16-.27-.02-.42.11-.55.12-.12.27-.31.4-.47.13-.16.18-.27.27-.45.09-.18.04-.34-.02-.47-.07-.13-.6-1.45-.82-1.99-.22-.54-.44-.46-.6-.47h-.51c-.18 0-.47.07-.72.34-.24.27-.95.93-.95 2.27 0 1.34.98 2.63 1.12 2.81.13.18 1.93 2.93 4.68 4.04.65.28 1.16.45 1.55.57.65.21 1.24.18 1.71.11.52-.08 1.6-.65 1.83-1.27.23-.62.23-1.15.16-1.27-.06-.11-.24-.18-.51-.31z\"/>",
  "email": "<path d=\"M20 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 4-8 5-8-5V6l8 5 8-5v2z\"/>"
};
const icon = key => `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24">${icons[key]}</svg>`;
const emailLink = (href, text, attrs = '') =>
  `<!--email_off--><a href="${href}"${attrs}>${text}</a><!--/email_off-->`;
const whatsappLink = (href, text, attrs = '') =>
  `<a href="${href}" ${external}${attrs}>${text}</a>`;

// Use the same no-script drafts as the existing inquiry controls. On the three
// interactive pages tour-inquiry.js also updates these links from the live selection.
function contacts(page, html) {
  let whatsapp = 'https://wa.me/' + business.phone.replace(/\D/g, '');
  let email = 'mailto:' + business.email;
  if (['index', 'tours', 'contact', 'private-tokyo-tour-guide'].includes(page)) {
    const drafts = [...html.split('<!-- shared:plan -->')[0].split('<!-- shared:footer -->')[0]
      .matchAll(/<a\b[^>]*\bhref="([^"]+)"[^>]*>/g)].map(m => m[1]);
    // The guide's sticky bar follows its footer in the document.
    if (page === 'private-tokyo-tour-guide') {
      for (const id of ['bookBtn','stickyEmailBtn']) {
        drafts.push(html.match(new RegExp('id="' + id + '"[^>]*href="([^"]+)"'))?.[1] || '');
      }
    }
    whatsapp = drafts.find(s => s.startsWith(whatsapp + '?text='));
    email = drafts.find(s => s.startsWith(email + '?subject=') && s.includes('body='));
    if (!whatsapp || !email) throw new Error('Missing original inquiry template on ' + page);
  }
  return { whatsapp, email };
}

function nav(label, links) {
  return `<nav aria-label="Footer ${label.toLowerCase()}">
        <h2>${label}</h2>
        <ul>
          ${links.map(([url, text]) => `<li><a href="${url}">${text}</a></li>`).join('\n          ')}
        </ul>
      </nav>`;
}
// Secondary tour pages share contact destinations with their own footer.
function inquiryBar({ whatsapp, email }) {
  return `<div class="sticky-buy" id="stickyBuy" role="region" aria-label="Tour inquiries">
  <div class="sticky-inner">
    <a class="sticky-left" href="/tours.html">
      <span class="sticky-line1">4, 6 or 8 hours</span>
      <span class="sticky-price">See prices</span>
    </a>
    <div class="sticky-actions">
      ${whatsappLink(whatsapp, icon('whatsapp') + 'WhatsApp', ' class="sticky-btn whatsapp-action" id="bookBtn" data-cta-location="sticky"')}
      ${emailLink(email, icon('email') + 'Email', ' class="sticky-email-btn" id="stickyEmailBtn" data-cta-location="sticky"')}
    </div>
  </div>
</div>`;
}
function footer({ whatsapp, email }) {
  const { name, phone, instagram, facebook, maps } = business;
  return `<footer class="tst-footer" lang="en">
  <div class="tst-footer-inner">
    <div class="tst-footer-grid">
      <div class="tst-identity">
        <h2>${name}</h2>
        <p>${name} is a Tokyo-based private tour company offering personalized tours in Tokyo and across Japan with carefully selected English-speaking local guides. Each experience is tailored to your interests, pace, and travel style.</p>
        <div class="tst-socials">
          <a href="${instagram}" ${external} aria-label="${name} on Instagram">${icon('instagram')}</a>
          <a href="${facebook}" ${external} aria-label="${name} on Facebook">${icon('facebook')}</a>
          ${whatsappLink(whatsapp, icon('whatsapp'), ` aria-label="Contact ${name} on WhatsApp"`)}
          ${emailLink(email, icon('email'), ` aria-label="Email ${name}"`)}
        </div>
        <div class="tst-listings" id="travel-listings">
          <a href="${business.tripadvisor}" ${external}><img src="/assets/tripadvisor-ollie-trip-pine.png" width="36" height="23" alt="" loading="lazy" decoding="async">Our Tripadvisor profile <span aria-hidden="true">↗</span></a>
          <a href="${business.viatorTour}" ${external}>View our Tokyo tour on Viator <span aria-hidden="true">↗</span></a>
          <a href="${business.getYourGuide}" ${external}><img class="tst-supplier-badge" src="/assets/getyourguide-approved-supplier.png?v=a3a4fa00" width="160" height="56" alt="Tokyo Signature Tours on GetYourGuide – approved supplier" loading="lazy" decoding="async"></a>
        </div>
      </div>
      ${nav('Explore', explore)}
      <div class="tst-reservations">
        <h2>Reservations</h2>
        <ul>
          <li>${whatsappLink(whatsapp, 'WhatsApp: ' + phone)}</li>
          <li>${emailLink(email, business.email)}</li>
          <li><a href="${maps}" ${external}>Find Us on Google Maps <span aria-hidden="true">↗</span></a></li>
        </ul>
        <p>By advance reservation only.<br>Tour schedules are tailored to each guest's itinerary.</p>
      </div>
      ${nav('Legal', legal)}
    </div>
    <p class="tst-copyright">© ${year} ${name} · <span>All rights reserved</span> · <span>Based in Tokyo, Japan</span></p>
    <div class="tst-return">
      <a class="tst-return-link" href="#tst-page-top"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20"><path d="M4 9l6-6 6 6M10 3v14"/></svg>Back to top</a>
    </div>
  </div>
</footer>`;
}

const steps = `<h3><a href="/contact.html#booking-steps">How Booking Works <span aria-hidden="true">→</span></a></h3>
    <ol>
      <li><strong>Get in touch</strong>Share your preferred tour date, group size, hotel (if confirmed), and any places or experiences you have in mind.</li>
      <li><strong>Confirm your booking</strong>We'll check availability and send you a secure payment link to reserve your private tour.</li>
      <li><strong>Meet your guide</strong>Once your booking is confirmed, we'll introduce you to your guide so you can finalize your personalized itinerary together.</li>
    </ol>`;
const plans = {
  index: 'contact-title', tours: 'plan-title', 'private-tokyo-tour-guide': 'contact-title',
  about: 'section-6-title', reviews: 'review-planning-title', faq: 'plan-title',
  'first-day-in-tokyo-private-tour': 'plan-title', 'private-tokyo-tours-for-seniors': 'plan-title'
};
const related = {
  about: [['/contact.html', 'Check Availability'], ['/faq.html', 'Read Tour FAQs']],
  reviews: [['/about.html#taka', 'Meet Taka, our founder'], ['/private-tokyo-tour-guide.html#service-facts', 'What your private guide provides'],
    ['/tours.html#sample-itineraries', 'Compare 4, 6 &amp; 8-hour days'], ['/contact.html', 'Check availability for your dates']]
};
function plan(page, { whatsapp, email }) {
  const title = plans[page];
  const home = page === 'index';
  const resources = related[page]?.map(([url,text]) => `<a href="${url}">${text}</a>`) || [];
  return `<section class="tst-plan"${title === 'contact-title' ? ' id="contact"' : ''} aria-labelledby="${title}" data-cta-location="contact">
  <div class="tst-plan-inner">
    <h2 id="${title}">Plan Your Private Tour</h2>
    <p class="tst-plan-description">Tell us your travel dates, group size, and interests. <span>We'll help you create a personalized experience in Tokyo and beyond.</span></p>${home ? '\n    ' + steps : ''}
    <div class="tst-plan-actions">
      ${whatsappLink(whatsapp, icon('whatsapp') + 'Contact Us on WhatsApp', ' class="tst-message"')}
      ${emailLink(email, icon('email') + 'Email Us', ' class="tst-email"')}
    </div>${home ? '' : `
    <a class="tst-steps-link" href="/#contact">How booking works <span aria-hidden="true">→</span></a>`}${resources.length ? `
    <div class="tst-plan-related">${resources.join(' ')}</div>` : ''}
  </div>
</section>`;
}
function render(html, key, content) {
  const start = `<!-- shared:${key} -->`, end = `<!-- /shared:${key} -->`;
  const i = html.indexOf(start), j = html.indexOf(end);
  if (i < 0 || j < i || html.lastIndexOf(start) !== i || html.lastIndexOf(end) !== j) throw new Error('Check markers for ' + key);
  return html.slice(0,i + start.length) + '\n' + content + '\n' + html.slice(j);
}
const files = readdirSync(root).filter(f => f.endsWith('.html'));
const changes = [];
for (const file of files) {
  const page = file.slice(0,-5);
  const source = read(file), original = source.replaceAll('\r\n','\n');
  const links = contacts(page, original);
  let out = render(original, 'footer', footer(links));
  if (['faq','about','reviews','contact','first-day-in-tokyo-private-tour','private-tokyo-tours-for-seniors'].includes(page)) out = render(out, 'inquiry-bar', inquiryBar(links));
  if (Object.hasOwn(plans, page)) out = render(out, 'plan', plan(page, links));
  if (original !== out) changes.push([file, source.includes('\r\n') ? out.replaceAll('\n','\r\n') : out]);
}
for (const [file,out] of changes) {
  if (check) { console.error('Stale: ' + file); process.exitCode = 1; }
  else writeFileSync(new URL(file, root), out);
}
console.log(`${files.length} pages checked, ${changes.length} ${check ? 'stale' : 'updated'}.`);
