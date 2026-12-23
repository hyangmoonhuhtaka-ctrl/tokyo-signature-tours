import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { rewriteReviewPage } from '../lib/review-html.mjs';
import { createWorker } from '../worker/google-reviews.mjs';

const site = 'https://tokyosignaturetours.com';
const pages = 'https://origin.tokyosignaturetours.com';
const mirror = 'https://tokyo-signature-tours.vercel.app';
const preview = 'https://tst-google-reviews.wild-glade-c11e.workers.dev';
const articles = [
  ['/first-day-in-tokyo-private-tour.html', 'Your First Day in Tokyo with a Private Guide', 'Shimbashi'],
  ['/private-tokyo-tours-for-seniors.html', 'Private Tokyo Tours for Seniors and Multigenerational Families', 'Asakusa'],
];
const schema = /(<script type="application\/ld\+json">)([\s\S]*?)(<\/script>)/g;

// Exercise the actual rewrite callbacks on complete, unrated templates in Node.
// Only four selectors apply here. Leave all unrelated HTML intact.
class PlanningRewriter {
  handlers = new Map();
  on(selector, handler) {
    this.handlers.set(selector, handler);
    return this;
  }
  transform(response) {
    const edit = (selector, pattern, html) => html.replace(pattern, tag => {
      const removeAttribute = key => { tag = tag.replace(new RegExp(' ' + key + '="[^"]*"'), ''); };
      this.handlers.get(selector).element({
        removeAttribute,
        setAttribute(key, value) {
          removeAttribute(key);
          tag = tag.replace(/(\s*\/?>)$/, ' ' + key + '="' + value + '"$1');
        },
      });
      return tag;
    });
    const json = this.handlers.get('script[type="application/ld+json"]');
    return new Response(new ReadableStream({
      async start(controller) {
        let html = await response.text();
        html = edit('body', /<body\b[^>]*>/g, html);
        html = edit('link[rel="canonical"]', /<link rel="canonical"[^>]*>/g, html);
        html = edit('meta[property="og:url"]', /<meta property="og:url"[^>]*>/g, html);
        html = html.replace(schema, (_, opening, content, closing) => {
          let end, output = '';
          json.element({ onEndTag(fn) { end = fn; } });
          for (const text of content.match(/[\s\S]{1,120}/g)) {
            let removed = false;
            json.text({ text, remove() { removed = true; } });
            if (!removed) output += text;
          }
          end({ before(value) { output += value; } });
          return opening + output + closing;
        });
        controller.enqueue(new TextEncoder().encode(html));
        controller.close();
      },
    }), response);
  }
}

async function visit(path, html, { host = site, primary = 200, fallback = 200, method = 'GET', robots } = {}) {
  const requests = [], reads = [];
  const worker = createWorker({
    redis: { command: async command => { reads.push(command); return null; } },
    fetchImpl: async request => {
      requests.push(request);
      const status = new URL(request.url).origin === pages ? primary : fallback;
      if (status instanceof Error) throw status;
      const headers = { 'Content-Type': 'text/html', 'Set-Cookie': 'test=1' };
      if (robots) headers['X-Robots-Tag'] = robots;
      if (status >= 300 && status < 400) headers.Location = '/redirect';
      return new Response(status === 200 ? html : 'Origin error', { status, headers });
    },
    rewritePage: (response, model, options) => rewriteReviewPage(response, model, {
      ...options, HTMLRewriterImpl: globalThis.HTMLRewriter ?? PlanningRewriter,
    }),
  });
  const response = await worker.fetch(new Request(host + path + '?test=1&page=2', {
    method, headers: { Cookie: 'test=1', Authorization: 'Bearer test' },
  }), { GOOGLE_REVIEWS_SITE_ENABLED: 'true' });
  assert.deepEqual(reads, []);
  for (const request of requests) {
    assert.equal(request.method, 'GET');
    assert.equal(request.redirect, 'manual');
    assert.deepEqual([...request.headers], [['accept', 'text/html']]);
  }
  assert.equal(response.headers.has('Set-Cookie'), false);
  return { response, urls: requests.map(request => request.url) };
}

const decode = text => text.replaceAll('&amp;', '&').replaceAll('&#39;', "'").replaceAll('&#x27;', "'");
const meta = (html, key) => decode(html.match(new RegExp('<meta (?:name|property)="' + key + '" content="([^"]+)"'))[1]);
function checkIndexing(html, headers = new Headers()) {
  const directives = [headers.get('X-Robots-Tag'), ...html.match(/<meta\b[^>]*name=["'](?:robots|googlebot)["'][^>]*>/gi) || []];
  assert.doesNotMatch(directives.join(' '), /\b(?:noindex|none)\b/i, 'Public indexing blocked');
}
function inspect(html, path, heading, place) {
  const url = site + path;
  const title = decode(html.match(/<title>([^<]+)<\/title>/)[1]);
  const description = meta(html, 'description');
  assert.equal(meta(html, 'og:title'), title);
  assert.equal(meta(html, 'og:description'), description);
  assert.equal(meta(html, 'og:url'), url);
  assert.match(meta(html, 'og:image'), /^https:\/\/tokyosignaturetours\.com\//);
  assert.deepEqual([...html.matchAll(/<link rel="canonical" href="([^"]+)"/g)].map(m => m[1]), [url]);
  const main = html.match(/<main\b[^>]*>[\s\S]*?<\/main>/)[0];
  const h1 = main.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/)[1];
  assert.equal(decode(h1.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim(), heading);
  assert.ok(main.includes(place));
  assert.doesNotMatch(html, /\bdata-google-(?:rating|review)-/);
  const graphs = [...html.matchAll(schema)].map(m => JSON.parse(m[2]));
  const nodes = graphs.flatMap(graph => graph['@graph'] || graph);
  const page = nodes.find(node => node['@type'] === 'WebPage');
  assert.equal(page['@id'], url + '#webpage');
  assert.equal(page.url, url);
  assert.equal(page.breadcrumb['@id'], url + '#breadcrumb');
  assert.equal(nodes.find(node => node['@type'] === 'BreadcrumbList')['@id'], page.breadcrumb['@id']);
  return { title, description, main, graphs, robots: meta(html, 'robots'), ogImage: meta(html, 'og:image') };
}

for (const [path, heading, place] of articles) {
  const source = readFileSync(new URL('..' + path, import.meta.url), 'utf8');
  test(path + ' preserves the complete article on public origins and keeps previews private', async () => {
    checkIndexing(source);
    const original = inspect(source, path, heading, place);
    for (const options of [{}, { host: preview }, ...[404, 302, 503, new TypeError('offline')].map(primary => ({ primary }))]) {
      const privateHost = options.host === preview;
      const origins = privateHost ? [mirror] : options.primary ? [pages, mirror] : [pages];
      for (const method of ['GET', 'HEAD']) {
        const { response, urls } = await visit(path, source, { ...options, method });
        assert.deepEqual(urls, origins.map(origin => origin + path));
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('Content-Type'), 'text/html; charset=utf-8');
        assert.equal(response.headers.get('X-Robots-Tag'), privateHost ? 'noindex' : null);
        if (method === 'HEAD') { assert.equal(response.body, null); continue; }
        const html = await response.text();
        assert.match(html, /<body\b[^>]*data-review-rendered="true"/);
        assert.deepEqual(inspect(html, path, heading, place), original);
        if (!privateHost) checkIndexing(html, response.headers);
      }
    }
  });

  test(path + ' rejects public noindex as a release check without stripping upstream directives', async () => {
    for (const primary of [200, 404]) {
      const { response } = await visit(path, source, { primary, robots: 'noindex' });
      const html = await response.text();
      assert.throws(() => checkIndexing(html, response.headers), /Public indexing blocked/);
      const blocked = source.replace('</head>', '<meta name="robots" content="noindex"></head>');
      const result = await visit(path, blocked, { primary });
      const body = await result.response.text();
      assert.throws(() => checkIndexing(body, result.response.headers), /Public indexing blocked/);
    }
  });

  test(path + ' passes through 403 and refuses mirror redirects', async () => {
    for (const primary of [403, 503]) {
      const { response, urls } = await visit(path, source, { primary, fallback: 302 });
      assert.equal(response.status, primary === 403 ? 403 : 502);
      assert.deepEqual(urls, primary === 403 ? [pages + path] : [pages + path, mirror + path]);
      assert.equal(response.headers.get('Location'), null);
    }
  });
}
