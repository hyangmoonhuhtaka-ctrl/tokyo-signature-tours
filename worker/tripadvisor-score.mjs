// Company listing only. The public handler can read a valid score but never
// calls Terra. Only the private clock handler can refresh the shared score.
import { createRedis } from '../lib/google-reviews.mjs';
const ID = '34862508';
export const PATH = '/api/tripadvisor-score';
const LOCATION = `https://terra.tripadvisor.com/api/locations/${ID}?version=1`;
const ORIGINS = new Set(['https://tokyosignaturetours.com', 'https://www.tokyosignaturetours.com']);

function reply(status, score = null) {
  return Response.json(score, {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex, nofollow, nosnippet',
      ...(status === 405 && { Allow: 'GET' }),
    },
  });
}

// Browser same-origin guard, not a substitute for Worker route and rate limits.
function fromSite(url, headers) {
  if (!ORIGINS.has(url.origin) && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return false;
  // The rating endpoint is excluded from robots.txt and from search indexing.
  if (/bot\b|crawler|spider|scraper|GoogleOther|Google-Extended|ChatGPT-User|Claude-User|Perplexity-User|Google-InspectionTool/i.test(headers.get('User-Agent') || '')) return false;
  const site = headers.get('Sec-Fetch-Site');
  const origin = headers.get('Origin');
  const referrer = headers.get('Referer');
  if (site !== null && site !== 'same-origin') return false;
  if (origin !== null && origin !== url.origin) return false;
  if (referrer !== null && !referrer.startsWith(url.origin + '/')) return false;
  if (headers.has('Sec-Fetch-Dest') && headers.get('Sec-Fetch-Dest') !== 'empty') return false;
  return Boolean(site || origin || referrer);
}

function scoreFields(id, rating, count) {
  if ((id !== ID && id !== Number(ID)) || !Number.isFinite(rating) || rating < 1 || rating > 5 ||
      !Number.isSafeInteger(count) || count < 1) return null;
  return { id: ID, rating, count };
}

function currentScore(data, now, ttl) {
  const fields = scoreFields(data?.id, data?.rating, data?.count);
  const start = Date.parse(data?.fetchedAt);
  const end = Date.parse(data?.expiresAt);
  if (!fields || !(start <= now && now < end && end - start === ttl * 1000)) return null;
  return { ...fields, fetchedAt: new Date(start).toISOString(), expiresAt: new Date(end).toISOString() };
}

// https://docs.terra.tripadvisor.com/reference/locationget
// https://docs.terra.tripadvisor.com/changelog/version-1-in-beta
async function requestCompany(fetchImpl, key, now) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetchImpl(LOCATION, {
      method: 'GET', redirect: 'manual', cache: 'no-store', signal: controller.signal,
      headers: { 'X-API-Key': key, Accept: 'application/json' },
    });
    if (response.status !== 200) {
      const after = response.headers.get('Retry-After');
      const retryAt = /^\d+$/.test(after) ? now() + Number(after) * 1000 : Date.parse(after);
      const error = ({401:'key-rejected',403:'access-denied',404:'listing-not-found',429:'rate-limit'})[response.status] || 'unavailable';
      if (Number.isSafeInteger(retryAt) && retryAt > now()) return { error, retryAt };
      return { error };
    }
    if (!/^application\/json\b/i.test(response.headers.get('content-type') || '')) return {error:'format'};
    const data = await response.json();
    if (data?.id !== ID && data?.id !== Number(ID)) return {error:'wrong-listing'};
    const overall = data?.traveler_ratings?.overall;
    const fields = scoreFields(data?.id, overall?.rating, overall?.count);
    return fields ? {fields} : {error:'format'};
  } catch {
    return {error:'unavailable'};
  } finally {
    clearTimeout(timer);
  }
}

// One-shot connectivity test. This is only called by a local command, never
// exposed as an HTTP route. No storage, display or cross-platform aggregation.
export async function checkCompanyKey(key, fetchImpl = (...args) => globalThis.fetch(...args)) {
  if (typeof key !== 'string' || !/^[!-~]+$/.test(key.trim())) return 'missing-key';
  const result = await requestCompany(fetchImpl, key.trim(), Date.now);
  return result.fields ? 'verified' : result.error;
}

export const SCHEDULE = '23 0 * * *'; // 00:23 UTC = 09:23 JST, once daily.
const DAY = 86400000;
const JST = 9 * 3600000;
const SLOT = 23 * 60000; // UTC
const japanDay = time => Math.floor((time + JST) / DAY);
export const nextRefresh = time => (japanDay(time) + 1) * DAY + SLOT;
const KEY = 'tst:tripadvisor:company:' + ID + ':v2';
const RETRY = KEY + ':pause';
// 999 Terra credits remained on 2026-12-23. One slot per JST day, at most
// 969 slots including launch. Leave 30 credits unused and pause automatically.
// Recheck account-wide usage before extending, especially if the key is shared.
const PAID_REVIEW_REQUIRED = Date.parse('2029-08-18T00:00:00+09:00');

export function settings(env) {
  const key = env?.TRIPADVISOR_API_KEY?.trim();
  const duration = env?.TRIPADVISOR_TTL_SECONDS;
  if (env?.TRIPADVISOR_AUTO_APPROVED !== 'true' || !key || !/^[!-~]+$/.test(key) ||
      !/^[1-9]\d*$/.test(duration) || !Number.isSafeInteger(Number(duration))) return null;
  // A shorter approved lifetime leaves a gap until the next daily run.
  return {key, ttl: Math.min(Number(duration), DAY / 1000)};
}

async function read(db, now, ttl) {
  const stored = await db.command(['GET', KEY]);
  if (!stored) return null;
  try { return currentScore(JSON.parse(stored), now(), ttl); }
  catch { return null; }
}

export function createTripadvisorWorker({
  fetchImpl = (...args) => globalThis.fetch(...args), redis, now = Date.now,
} = {}) {
  const store = env => redis ?? createRedis(env, fetchImpl);
  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      if (url.pathname !== PATH || url.search) return reply(404);
      if (request.method !== 'GET') return reply(405);
      if (!fromSite(url, request.headers)) return reply(403);
      try {
        const config = settings(env);
        if (!config) return reply(503);
        const score = await read(store(env), now, config.ttl);
        return score ? reply(200, score) : reply(503);
      } catch { return reply(503); }
    },

    async refresh(env, { initialPreview = false } = {}) {
      if (env?.TRIPADVISOR_AUTO_APPROVED !== 'true') return 'off';
      try {
        const config = settings(env);
        if (!config) return 'configuration';
        const {key, ttl} = config;
        const db = store(env);
        const time = now(), day = japanDay(time);
        if (time >= PAID_REVIEW_REQUIRED) return 'budget-hold';
        if (!initialPreview && time < day * DAY + SLOT) return 'early';
        const old = await read(db, now, ttl);
        if (old && japanDay(Date.parse(old.fetchedAt)) === day) return 'current';
        if (Number(await db.command(['GET', RETRY])) > now()) return 'paused';
        // Reserve today's only attempt before contacting Terra. The marker
        // contains no score and survives errors, short TTLs and duplicate jobs.
        const attempt = KEY + ':attempt:' + day;
        if (await db.command(['SET', attempt, '1', 'NX', 'EX', DAY / 1000]) !== 'OK') return 'busy';
        if (japanDay(now()) !== day) return 'early';
        const result = await requestCompany(fetchImpl, key, now);
        if (!result.fields) {
          // A longer provider pause may skip future runs. Never move expiry.
          if (result.retryAt > now()) await db.command(['SET', RETRY, String(result.retryAt), 'PXAT', result.retryAt]);
          return 'upstream';
        }
        const fetched = now();
        const record = { ...result.fields, fetchedAt: new Date(fetched).toISOString(),
          expiresAt: new Date(fetched + ttl * 1000).toISOString() };
        if (!currentScore(record, now(), ttl)) return 'upstream';
        const end = Date.parse(record.expiresAt);
        const saved = await db.command(['SET', KEY, JSON.stringify(record), 'PXAT', end]);
        return saved === 'OK' ? 'updated' : 'storage';
      } catch { return 'storage'; }
    },
  };
}

export default createTripadvisorWorker();
