// Each provider has a separate daily schedule and retains its own expiry.
import google from './google-reviews.mjs';
import tripadvisor, { PATH, SCHEDULE } from './tripadvisor-score.mjs';

export function createReviews({original = google, company = tripadvisor} = {}) {
  return {
    fetch(request, env, context) {
      if (new URL(request.url).pathname === PATH) {
        if (request.cf?.botManagement?.verifiedBot || request.cf?.verifiedBotCategory)
          return new Response(null, {status:403,headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex'}});
        return company.fetch(request, env);
      }
      return original.fetch(request, env, context);
    },
    async scheduled(event, env, context) {
      if (event.cron === '17 0 * * *') return original.scheduled(event, env, context);
      if (event.cron !== SCHEDULE) return;
      const status = await company.refresh(env);
      if (['configuration','upstream','storage'].includes(status)) {
        throw new Error('Tripadvisor sync: ' + status);
      }
    },
  };
}
export default createReviews();
