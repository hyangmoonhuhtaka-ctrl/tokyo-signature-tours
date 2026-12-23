// Loopback-only review preview. Never deploy this tool or mount a whole directory.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname} from 'node:path';

const root = new URL('../', import.meta.url);
const googleEndpoint = 'https://tst-google-reviews.wild-glade-c11e.workers.dev/api/google-reviews';
const scripts = new Set(['/assets/google-reviews.js', '/assets/tripadvisor-score.js', '/assets/review-meters.js']);
const types = {
  '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.jpg':'image/jpeg',
  '.jpeg':'image/jpeg', '.svg':'image/svg+xml', '.png':'image/png', '.webp':'image/webp',
  '.woff2':'font/woff2', '.woff':'font/woff', '.ico':'image/x-icon',
};
const policy = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";

// Guard dynamic anchors added by the live review script as well as original markup.
const guard = String.raw`
function restrict(anchor) {
  if (anchor.origin !== location.origin || !['/', '/index.html', '/reviews.html'].includes(anchor.pathname)) {
    anchor.removeAttribute('href');
    anchor.setAttribute('aria-disabled', 'true');
  }
}
new MutationObserver(records => {
  for (const record of records) {
    if (record.target.matches?.('a[href]')) restrict(record.target);
    for (const node of record.addedNodes) {
      if (node.matches?.('a[href]')) restrict(node);
      node.querySelectorAll?.('a[href]').forEach(restrict);
    }
  }
}).observe(document, {subtree:true,childList:true,attributes:true,attributeFilter:['href']});
document.addEventListener('submit', e => e.preventDefault(), true);
`;

async function previewHtml(path) {
  const source = await readFile(new URL(path === '/' ? 'index.html' : path.slice(1), root), 'utf8');
  return source.replace(/<script\b([^>]*)>[\s\S]*?<\/script\s*>/gi, (tag, attrs) => {
    const path = attrs.match(/\bsrc="([^"?]+)(?:\?[^"]*)?"/i)?.[1];
    return scripts.has(path) ? tag : '';
  }).replace(/<a\b[^>]*>/gi, tag => tag.replace(/\s+href="(?!\/(?:index\.html|reviews\.html)?"|#)[^"]*"/i, ' aria-disabled="true"'))
    .replace(/<head>/i, '<head><script src="/preview-guard.js"></script>')
    .replace(/<title>/i, '<title>[Local preview] ');
}

async function googleSnapshot(googleFetch) {
  const settings = JSON.parse(await readFile(new URL('assets/google-reviews-config.json', root), 'utf8'));
  if (settings.enabled !== true || settings.endpoint !== googleEndpoint) throw new Error('Unconfigured');
  const response = await googleFetch(googleEndpoint, {
    method:'GET', credentials:'omit', redirect:'error', cache:'no-store',
    headers:{Accept:'application/json'}, signal:AbortSignal.timeout(12000),
  });
  if (!response.ok || !/^application\/json\b/i.test(response.headers.get('content-type') || '')) throw new Error('Unavailable');
  const limit = 5 * 1024 * 1024;
  const buffers = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    if (bytes > limit) throw new Error('Oversized response');
    buffers.push(chunk);
  }
  const snapshot = JSON.parse(Buffer.concat(buffers).toString('utf8'));
  if (snapshot?.sourceUrl !== 'https://www.google.com/maps/search/?api=1&query=Tokyo%20Signature%20Tours&query_place_id=ChIJg_xaZIlt5yoR4SWajdB3iJY') throw new Error('Unexpected listing');
  return snapshot;
}

export async function startPreview({tripadvisor, googleFetch = fetch, port = 0} = {}) {
  const server = createServer(async (req, res) => {
    const host = '127.0.0.1:' + server.address().port;
    const origin = 'http://' + host;
    function send(status, type, body = '') {
      res.writeHead(status, {
        'Content-Type':type, 'Cache-Control':'private, no-store', 'X-Robots-Tag':'noindex, nofollow, nosnippet',
        'X-Content-Type-Options':'nosniff', 'Content-Security-Policy':policy, 'Referrer-Policy':'no-referrer',
        'Cross-Origin-Resource-Policy':'same-origin', 'X-DNS-Prefetch-Control':'off',
      });
      res.end(body);
    }
    const json = (status, body = null) => send(status, 'application/json', JSON.stringify(body));
    const site = req.headers['sec-fetch-site'];
    if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== origin) ||
        (site && site !== 'same-origin' && site !== 'none')) return json(403);
    if (req.method !== 'GET') return json(405);
    try {
      const url = new URL(req.url, origin);
      if (url.origin !== origin || !req.url.startsWith('/') || req.url.startsWith('//')) return json(403);
      const path = url.pathname;
      if (path === '/' || path === '/index.html' || path === '/reviews.html') {
        return send(200, 'text/html; charset=utf-8', await previewHtml(path));
      }
      if (path === '/preview-guard.js') return send(200, types['.js'], guard);
      if (path === '/assets/google-reviews-config.json') return json(200, {enabled:true, endpoint:'/api/google-reviews'});
      if (path === '/api/google-reviews' && !url.search) return json(200, await googleSnapshot(googleFetch));
      if (path === '/api/tripadvisor-score' && !url.search) {
        if (!tripadvisor) return json(503);
        const headers = new Headers();
        for (const key of ['origin', 'referer', 'sec-fetch-site', 'sec-fetch-dest']) {
          if (req.headers[key]) headers.set(key, req.headers[key]);
        }
        const response = await tripadvisor(new Request(url, {headers}));
        return response.status === 200 ? json(200, await response.json()) : json(503);
      }
      const type = types[extname(path)];
      const allowed = scripts.has(path) || ['/favicon.ico', '/favicon.png', '/hero-photo.jpg'].includes(path) ||
        /^\/(?:assets|images)\/(?:[\w-]+\/)*[\w-]+\.(?:css|png|jpe?g|webp|svg|woff2?)$/.test(path);
      if (type && allowed) return send(200, type, await readFile(new URL(path.slice(1), root)));
      return json(404);
    } catch (error) {
      return json(error?.code === 'ENOENT' ? 404 : 503);
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return {
    url:'http://127.0.0.1:' + server.address().port,
    close:() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }),
  };
}
