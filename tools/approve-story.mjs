#!/usr/bin/env node
// Owner-only editorial helper. No Google content, private URLs or credentials are written to the site.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { safeReviewPhotoUrl, validateSnapshot } from '../lib/google-reviews.mjs';
import { findPick, findPhotoPick, makeArchivePick, makePick, photoKey } from '../lib/story-keys.mjs';

const HELP = `Review a proposed change locally. No command publishes, commits or changes Google.
Node 22+    node tools/approve-story.mjs --topic TOPIC [options]
            node tools/approve-story.mjs --archive (--select | --pick PICK) PHOTO_ACTION

  --archive         Manage an archive approval independently of featured reviews.
  --select          In archive mode enter display name and Tokyo date only.
                    Alternatively use --author NAME --date DATE [--excerpt TEXT].
  --pick PICK       Use an existing archive entry's opaque data-review-pick.
                    --clear-photos removes it offline. Adding --also-featured
                    withdraws the matching featured slot's photos too.

Topics: families, seniors, first-visit, multi-day, food, work-and-family
  --slot 1|2|3      Select the lead (1, default) or an additional review (2 or 3).
  --select          Read display name, Tokyo date (YYYY-MM-DD) and exact excerpt
                    from standard input, one per line. For slot 1 only, enter
                    an original editorial headline on a fourth line.
                    Use this instead of shell arguments for guest information.
  --author NAME --date DATE --excerpt TEXT [--headline TITLE]
                    Non-interactive alternative. Supply --headline only for slot 1.
                    Avoid on shared or logged shells.
  --preview-photos  Show matching images and their keys in a local browser page.
  --photos KEY,KEY --confirm-photo-rights
                    Replace the entire photo selection after verifying permission.
  --clear-photos    Revoke all photos for the selected featured review, including
                    linked archive approval, even if offline.
  --apply           Confirm owner approval and update reviews.html locally.
                    Omit for a dry run. A new review always drops the old photos.

Photo lookup uses the existing CRON_SECRET environment variable on a trusted PC.
Never paste that secret in a command or chat. Review the source and permissions
before applying. Inspect the file diff and publish through the usual site workflow.`;
const topics = ['families', 'seniors', 'first-visit', 'multi-day', 'food', 'work-and-family'];
const file = new URL('../reviews.html', import.meta.url);
const origin = 'https://tst-google-reviews.wild-glade-c11e.workers.dev';
const digest = /^[0-9a-f]{64}$/;
const archivePick = /^v2:[a-f0-9]{1,8}:[a-f0-9]{64}:\d{1,6}:\d{1,3}$/;
const legacyPick = /^[a-f0-9]{1,8}:\d{1,2}:[a-f0-9]{1,8}$/;
const slotPattern = /<div\b[^>]*\bclass="story-review"[^>]*>/g;
const comparable = value => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const escape = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
class Notice extends Error {}
function requireThat(ok, message) { if (!ok) throw new Notice(message); }

async function options() {
  const types = {};
  for (const name of ['topic','slot','author','date','excerpt','headline','photos','pick']) types[name] = { type:'string' };
  for (const name of ['archive','also-featured','select','preview-photos','clear-photos','confirm-photo-rights','apply','help']) types[name] = { type:'boolean' };
  let args;
  try { args = parseArgs({ options:types, tokens:true }); }
  catch { throw new Notice('Invalid option. Use --help for syntax.'); }
  const o = args.values;
  if (!process.argv.slice(2).length || o.help) return null;
  requireThat(new Set(args.tokens.map(t => t.name)).size === args.tokens.length, 'Pass each option only once.');
  let selection;
  if (o.archive) {
    requireThat(o.topic === undefined && o.slot === undefined && o.headline === undefined,
      'Archive approvals do not use a topic, slot or headline.');
    requireThat(!o.pick || archivePick.test(o.pick), 'Use the exact v2 key of an existing archive entry.');
    selection = ['author','date'];
  } else {
    requireThat(o.pick === undefined && !o['also-featured'], 'Use --pick and --also-featured in archive mode only.');
    requireThat(topics.includes(o.topic), 'Choose one supported --topic. See --help.');
    o.slot ??= '1';
    requireThat(/^[123]$/.test(o.slot), 'Use --slot 1, 2 or 3.');
    o.slot = Number(o.slot);
    requireThat(o.slot === 1 || o.headline === undefined, 'Only the lead review uses a headline.');
    selection = ['author','date','excerpt'];
    if (o.slot === 1) selection.push('headline');
  }
  const provided = ['author','date','excerpt','headline'].some(k => o[k] !== undefined);
  const preview = o['preview-photos'], clear = o['clear-photos'];
  const photoActions = Number(!!preview) + Number(!!clear) + Number(o.photos !== undefined);
  requireThat(o.archive ? photoActions === 1 : photoActions <= 1, 'Choose one photo action for archive mode and at most one for featured slots.');
  requireThat(!(preview && o.apply), 'Preview is read-only. Remove --apply.');
  requireThat(!o['also-featured'] || clear, 'Use --also-featured with --archive --clear-photos.');
  if (o.archive) {
    requireThat(Boolean(o.pick) !== Boolean(o.select || provided), 'Choose an existing archive --pick, or identify a current review.');
    requireThat(!clear || o.pick, 'Use --archive --pick PICK --clear-photos to withdraw an existing approval offline.');
  } else requireThat(!clear || !(o.select || provided), 'Use --clear-photos alone to remove existing photos.');
  requireThat(Boolean(o['confirm-photo-rights']) === (o.photos !== undefined), 'Choose --photos and --confirm-photo-rights together.');
  if (o.photos !== undefined) {
    const keys = o.photos.split(',');
    requireThat(keys.length <= 6 && keys.every(k => digest.test(k)) && new Set(keys).size === keys.length, 'Use one to six distinct SHA-256 keys separated by commas.');
  }
  if (o.select) {
    requireThat(!provided, 'Use --select or explicit selection arguments, not both.');
    const lines = createInterface({input: process.stdin, terminal:false, crlfDelay:Infinity});
    const it = lines[Symbol.asyncIterator]();
    try {
      const prompts = { author:'Display name', date:'Published date in Tokyo (YYYY-MM-DD)', excerpt:'Exact excerpt', headline:'Original TST headline' };
      for (const key of selection) {
        if (process.stdin.isTTY) process.stderr.write(prompts[key] + ' > ');
        o[key] = (await it.next()).value;
      }
    } finally { lines.close(); }
  }
  if (o.select || provided) {
    requireThat(selection.every(k => o[k]?.trim()) && /^\d{4}-\d{2}-\d{2}$/.test(o.date), 'Provide a Tokyo date (YYYY-MM-DD) and all required fields: ' + selection.join(', ') + '.');
    requireThat(o.excerpt === undefined || (o.excerpt.trim() && o.excerpt.length <= 640), 'Choose a continuous passage of up to 640 characters.');
    if (o.slot === 1) {
      o.headline = o.headline.trim();
      requireThat(o.headline.length <= 110 && !/[\x00-\x1f\x7f<>]|https?:\/\//i.test(o.headline), 'Enter a plain-text editorial title of up to 110 characters.');
    }
  } else requireThat(clear || preview || o.photos, 'Select a review or a photo action. See --help.');
  return o;
}

async function getJSON(path, init = {}) {
  const response = await fetch(origin + path, { ...init, redirect:'error', cache:'no-store', signal:AbortSignal.timeout(18000) });
  requireThat(response.ok, 'The review service returned HTTP ' + response.status + '. Check deployment and local access.');
  return response.json();
}

async function getPhotos(pick, review) {
  const secret = process.env.CRON_SECRET;
  requireThat(secret && secret.length >= 16 && !/[\r\n]/.test(secret), 'Set CRON_SECRET through your local secret store for private photo lookup.');
  const { photos } = await getJSON('/api/review-photo-candidates', {
    method:'POST', headers:{Authorization:'Bearer ' + secret,'Content-Type':'application/json'}, body:JSON.stringify({pick})
  });
  requireThat(Array.isArray(photos) && photos.length <= 6 && photos.every(p => p && safeReviewPhotoUrl(p.url) &&
    digest.test(p.key) && p.key === photoKey(review,p)), 'Photo list did not match this review. Refresh the preview.');
  return photos;
}

async function previewPhotos(photos) {
  if (!photos.length) return console.log('No eligible images for this review in the current snapshot.');
  const path = '/' + randomBytes(24).toString('hex');
  const markup = '<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Private photo review</title><style>body{margin:2rem auto;max-width:48rem;padding:0 16px;color:#202432;font:16px/1.5 system-ui}' +
    'figure{margin:1.5rem 0}img{max-width:100%;max-height:58vh;border-radius:12px}code{overflow-wrap:anywhere;user-select:all}</style>' +
    '<h1>Private photo review</h1><p>Check the images and permission for each person before selecting a key. Close this tab after review.</p>' +
    photos.map(({url,key}, i) => '<figure><img referrerpolicy="no-referrer" src="' + escape(url) + '" alt="Candidate ' + (i+1) + '">' +
      '<figcaption><code>' + key + '</code></figcaption></figure>').join('') + '</html>';
  const hosts = [...new Set(photos.map(p => new URL(p.url).origin))].join(' ');
  const server = createServer((req,res) => {
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; img-src " + hosts);
    if (req.headers.host !== '127.0.0.1:' + server.address().port || req.method !== 'GET' || req.url !== path) return res.writeHead(404).end();
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(markup);
  });
  await new Promise((resolve,reject) => server.once('error',reject).listen(0,'127.0.0.1',resolve));
  console.log('Private preview on this PC only, for five minutes. Press Ctrl+C to stop.\nhttp://127.0.0.1:' + server.address().port + path);
  setTimeout(() => { server.close(); server.closeAllConnections(); },300000).unref();
}

function matchedReview(rows, o) {
  const matches = rows.filter(r => r.author.trim() === o.author.trim() &&
    new Date(Date.parse(r.createdAt) + 9 * 3600000).toISOString().slice(0,10) === o.date &&
    (!o.excerpt || r.comment.includes(o.excerpt)));
  requireThat(matches.length === 1, 'These details do not identify exactly one current review. Check the date and add an exact excerpt if needed.');
  return matches[0];
}

async function freshReviews() {
  const snapshot = validateSnapshot(await getJSON('/api/google-reviews'));
  requireThat(snapshot.status === 'fresh', 'Wait for a fresh Google synchronization before approving.');
  return snapshot.reviews;
}

const storyPattern = /<article class="story" [^>]*>[\s\S]*?<\/article>/g;
function storyCards(html) {
  return html.match(storyPattern) || [];
}

const readAttr = (tag, name) => new RegExp(' ' + name + '="([^"]*)"').exec(tag)?.[1];
const sameRevision = (a,b) => a === b || (archivePick.test(a) && archivePick.test(b) && a.split(':')[2] === b.split(':')[2]);

function readArchive(html) {
  const starts = [...html.matchAll(/<div\b[^>]* id="archive-photo-sources"[^>]*>/g)];
  requireThat(starts.length === 1 && /\shidden(?=\s|>)/.test(starts[0][0]), 'Expected one hidden archive photo approval group.');
  const start = starts[0].index + starts[0][0].length;
  const group = /^(\s*(?:<div\b[^>]*>\s*<\/div>\s*)*)<\/div>/.exec(html.slice(start));
  requireThat(group, 'Unexpected archive markup. Review its source before editing.');
  const records = [];
  for (const m of group[1].matchAll(/(<div\b[^>]*>)\s*<\/div>/g)) {
    const tag = m[1];
    const pick = readAttr(tag,'data-review-pick');
    const photos = (readAttr(tag,'data-review-photos') || '').split(',');
    const featured = readAttr(tag,'data-featured-pick');
    requireThat(readAttr(tag,'class') === 'story-review' && /\shidden(?=\s|>)/.test(tag) &&
      archivePick.test(pick) && photos.length <= 6 && photos.every(k => digest.test(k)) &&
      new Set(photos).size === photos.length &&
      (!featured || archivePick.test(featured) || legacyPick.test(featured)) &&
      !records.some(e => sameRevision(e.pick,pick)), 'Unexpected or duplicate archive approval. Inspect reviews.html.');
    records.push({tag:m[0], pick, featured});
  }
  return {start, end:start + group[1].length, records};
}

function editArchive(html,archive,drop,entry='') {
  const kept = archive.records.filter(r => !drop.includes(r)).map(r => r.tag);
  if (entry) kept.push(entry);
  const indent = /^[\t ]*/.exec(html.slice(html.lastIndexOf('\n',archive.start - 1)+1,archive.start))[0];
  const inner = '\n' + kept.map(tag => indent + '  ' + tag + '\n').join('') + indent;
  return html.slice(0,archive.start) + inner + html.slice(archive.end);
}

function linked(record,pick) {
  return sameRevision(record.pick,pick) || (record.featured && sameRevision(record.featured,pick));
}

async function archiveChange(original,o) {
  const archive = readArchive(original);
  const existing = o.pick && archive.records.find(r => r.pick === o.pick);
  if (o.pick) requireThat(existing, 'This archive key has no current approval in reviews.html.');
  if (o['clear-photos']) {
    let html = editArchive(original,archive,[existing]);
    if (o['also-featured']) {
      html = html.replace(storyPattern, card =>
        card.replace(slotPattern, tag => linked(existing,readAttr(tag,'data-review-pick'))
          ? tag.replace(/data-review-photos="[^"]*"/,'data-review-photos=""') : tag));
    }
    return {html, action:o['also-featured'] ? 'Archive approval removed and linked featured photos withdrawn.' : 'Archive approval removed.'};
  }
  const rows = await freshReviews();
  const review = o.pick ? findPhotoPick(rows,o.pick)?.review : matchedReview(rows,o);
  requireThat(review, 'This review changed. Withdraw its old archive approval and select the current review again.');
  const pick = makeArchivePick(review);
  const matches = archive.records.filter(r => sameRevision(r.pick,pick));
  const candidates = await getPhotos(pick,review);
  if (o['preview-photos']) { await previewPhotos(candidates); return null; }
  requireThat(o.photos.split(',').every(k => candidates.some(p => p.key === k)), 'These keys are not all present on this review. Preview again.');
  const featured = storyCards(original).flatMap(card => card.match(slotPattern) || [])
    .map(tag => readAttr(tag,'data-review-pick')).find(key => findPick(rows,key)?.review.id === review.id);
  const tag = '<div class="story-review" data-review-pick="' + pick + '" data-review-photos="' + o.photos + '"' +
    (featured ? ' data-featured-pick="' + featured + '"' : '') + ' hidden></div>';
  if (matches.length && matches[0].tag === tag) return {html:original};
  return {html:editArchive(original,archive,matches,tag), action:'Archive approval updated • selected photos: ' + o.photos.split(',').length};
}

async function featuredChange(original,o) {
  const cards = storyCards(original);
  const selected = cards.filter(html => html.startsWith('<article class="story" id="' + o.topic + '"'));
  requireThat(selected.length === 1, 'Expected one matching story in reviews.html.');
  let card = selected[0];
  const slots = card.match(slotPattern) || [];
  requireThat([1,3].includes(slots.length) && slots[o.slot - 1] && slots.every(tag =>
    tag.match(/data-review-pick="[^"]*"/g)?.length === 1 && tag.match(/data-review-photos="[^"]*"/g)?.length === 1),
    'Cannot locate the selected slot and its approval markers.');
  const current = slots[o.slot - 1].match(/data-review-pick="([^"]*)"/)[1];
  let pick = current, photos = '';
  if (!o['clear-photos']) {
    const reviews = await freshReviews();
    if (o.author) {
      const row = matchedReview(reviews,o);
      pick = makePick(row,o.excerpt);
      for (const article of cards) {
        const entries = [...article.matchAll(/data-review-pick="([^"]*)"/g)];
        for (const [index, entry] of entries.entries()) {
          if (article === card && index === o.slot - 1) continue;
          requireThat(entry[1] !== pick && findPick(reviews,entry[1])?.review.id !== row.id,
            'This review is already featured in another slot.');
        }
      }
      if (o.slot === 1) {
        const title = comparable(o.headline);
        requireThat(!comparable(row.comment).includes(title) && !title.includes(comparable(o.excerpt)) && !title.includes(comparable(row.author)),
          'Write an original TST heading without the reviewer’s name or copied wording.');
        const heading = new RegExp('<h3 id="' + o.topic + '-heading">[^<]*</h3>');
        requireThat(heading.test(card), 'Cannot safely locate the editorial headline.');
        card = card.replace(heading, () => '<h3 id="' + o.topic + '-heading">' + escape(o.headline) + '</h3>');
      }
    }
    const match = findPick(reviews,pick);
    requireThat(match && (!o.author || match.quote === o.excerpt), 'Review has changed or the selected excerpt is invalid. Verify it again.');
    if (o['preview-photos'] || o.photos) {
      const candidates = await getPhotos(pick,match.review);
      if (o['preview-photos']) { await previewPhotos(candidates); return null; }
      requireThat(o.photos.split(',').every(key => candidates.some(item => item.key === key)), 'These keys are not all present on this review. Preview again.');
      photos = o.photos;
    }
  }
  const reviewAnchor = 'guest-' + (pick.startsWith('v2:') ? pick.split(':')[2].slice(0,24) :
    pick.split(':')[0] + '-' + pick.split(':')[2]);
  let slot = 0;
  card = card.replace(slotPattern, tag => ++slot !== o.slot ? tag :
    tag.replace(/ id="guest-[a-f0-9-]+"/, ' id="' + reviewAnchor + '"')
      .replace(/data-review-pick="[^"]*"/, () => 'data-review-pick="' + escape(pick) + '"')
      .replace(/data-review-photos="[^"]*"/, () => 'data-review-photos="' + photos + '"'));
  let next = original.replace(selected[0],() => card);
  if (o['clear-photos'] && next.includes('id="archive-photo-sources"')) {
    const archive = readArchive(next);
    const drop = archive.records.filter(r => linked(r,current));
    if (drop.length) next = editArchive(next,archive,drop);
  }
  const action = o.author ? (o.slot === 1 ? 'replace review and headline' : 'replace review') : 'keep review';
  return {html:next, action:o.topic + ' • slot ' + o.slot + ' • ' + action + ' • approved photos after change: ' + (photos ? photos.split(',').length : 0)};
}

async function main() {
  const o = await options();
  if (!o) return console.log(HELP);
  const original = await readFile(file,'utf8');
  const change = o.archive ? await archiveChange(original,o) : await featuredChange(original,o);
  if (!change) return;
  const next = change.html;
  if (next === original) return console.log('No changes needed.');
  console.log(change.action);
  if (!o.apply) return console.log('Dry run. No files changed. Use --apply only after owner approval.');
  const temp = new URL('./reviews-' + randomBytes(8).toString('hex') + '.tmp',file);
  // Serialize the compare-and-replace step when two approval sessions finish together.
  const lock = new URL('./reviews-approval.lock',file);
  try { await writeFile(lock,'',{flag:'wx'}); }
  catch (error) {
    if (error.code === 'EEXIST') throw new Notice('Another editor is saving. Retry after it finishes. If it was interrupted, remove its reviews-approval.lock first.');
    throw error;
  }
  try {
    requireThat(await readFile(file,'utf8') === original, 'Source changed during review. Run again.');
    await writeFile(temp,next,{flag:'wx'});
    await rename(temp,file);
  } finally {
    await Promise.all([rm(temp,{force:true}),rm(lock,{force:true})]);
  }
  console.log('Updated reviews.html locally. Review the diff before publication.');
}

main().catch(error => {
  console.error(error instanceof Notice ? error.message : 'Unable to validate or save the selection. Check the snapshot, exact wording, service access and local files.');
  process.exitCode = 1;
});
