// No account updates. By default, only the existing public Google cache is used.
import { startPreview } from './private-preview.mjs';
import { createTripadvisorWorker, nextRefresh, settings } from '../worker/tripadvisor-score.mjs';
import { memoryStore } from './local-company.mjs';

const company = process.argv.includes('--live-company');
const env = process.env;
if (company && !settings(env)) {
  console.error('Missing provider authorization, server credential or approved TTL. No connection made.');
  process.exit(1);
}

const client = createTripadvisorWorker({redis: memoryStore()});
async function refresh(initialPreview = false) {
  const next = nextRefresh(Date.now());
  const result = await client.refresh(env, {initialPreview});
  console.log('Tripadvisor:', result);
  setTimeout(refresh, Math.max(500, next - Date.now())).unref();
}
if (company) await refresh(true);
else console.log('Tripadvisor disabled. The company link remains visible without a score.');

const preview = await startPreview({tripadvisor: company ? req => client.fetch(req,env) : undefined});
console.log('Home         ' + preview.url + '/');
console.log('Guest Reviews ' + preview.url + '/reviews.html');
console.log('Local preview only. Ctrl+C stops the server.');
