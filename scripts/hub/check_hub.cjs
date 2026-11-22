#!/usr/bin/env node
'use strict';
// Z-005 checks for content/private/build/hub/: page coverage, index-table numbers against
// links_v1.json, relative links and shelf deep links, no hub leakage into deliverables/,
// and no transcript text longer than the 40-char anchor allowance. Read-only.
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const HUB_DIR = path.join(ROOT, 'content/private/build/hub');
const INDEX = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/private/index/links_v1.json'), 'utf8'));
const TRANSCRIPTS_DIR = path.join(ROOT, 'content/private/views/transcripts');
const ZHIRUN_ROOT = '/Volumes/NAMEZY/智润';
const FOOTER = 'Internal only · includes paid-course notes (R0z) · not investment advice.';
const LEAK_WINDOW = 41; // anchors are allowed up to 40 chars; nothing longer may match a transcript

let n = 0, failed = 0;
const check = (name, ok, detail = '') => {
  n++;
  if (!ok) failed++;
  console.log(`${ok ? 'ok   ' : 'FAIL '}${name}${ok ? '' : ' — ' + detail}`);
};

const hasPage = (e) => e.lessons.length || e.views.rows || e.pairs.count || e.series.some((s) => s.factor_rows > 0);
const pageEntities = INDEX.entities.filter(hasPage);

for (const e of pageEntities) {
  check(`page exists: ${e.id}.html`, fs.existsSync(path.join(HUB_DIR, `${e.id}.html`)));
}
for (const f of fs.existsSync(HUB_DIR) ? fs.readdirSync(HUB_DIR) : []) {
  const id = f.replace(/\.html$/, '');
  check(`page has index entry: ${f}`, f === 'index.html' || pageEntities.some((e) => e.id === id), f);
}

// Index table numbers must equal links_v1.json.
const indexHtml = fs.readFileSync(path.join(HUB_DIR, 'index.html'), 'utf8');
const rowRe = /<tr><td>([\s\S]*?)<\/td>\s*((?:<td class="n">\d+<\/td>\s*){5})<\/tr>/g;
const table = {};
let m;
while ((m = rowRe.exec(indexHtml))) {
  const id = (m[1].match(/<span class="meta">([^<]+)<\/span>/) || [])[1];
  const nums = [...m[2].matchAll(/<td class="n">(\d+)<\/td>/g)].map((x) => +x[1]);
  if (id) table[id] = nums;
}
for (const e of INDEX.entities) {
  const nums = table[e.id];
  const want = [e.lessons.length, e.reports.count, e.views.rows, e.pairs.count, e.zhirun.length];
  check(`index table row: ${e.id}`, JSON.stringify(nums) === JSON.stringify(want),
    `html ${JSON.stringify(nums)} != index ${JSON.stringify(want)}`);
}
check('index table covers every entity', Object.keys(table).length === INDEX.entities.length,
  `${Object.keys(table).length}/${INDEX.entities.length}`);

// Lesson-data payloads of the link targets, for deep-link id validation.
const lessonDataCache = {};
function lessonIds(htmlFile) {
  if (lessonDataCache[htmlFile]) return lessonDataCache[htmlFile];
  const html = fs.readFileSync(htmlFile, 'utf8');
  const m = html.match(/<script[^>]*id="lesson-data"[^>]*>([\s\S]*?)<\/script>/);
  const ids = new Set();
  if (m) {
    const walk = (o, depth) => {
      if (depth > 4 || o == null) return;
      if (Array.isArray(o)) { o.forEach((v) => walk(v, depth + 1)); return; }
      if (typeof o === 'object') {
        if (typeof o.id === 'string') ids.add(o.id);
        Object.values(o).forEach((v) => walk(v, depth + 1));
      }
    };
    walk(JSON.parse(m[1]), 0);
  }
  lessonDataCache[htmlFile] = ids;
  return ids;
}

const strip = (s) => s.replace(/\s+/g, '');
const pageFiles = fs.existsSync(HUB_DIR) ? fs.readdirSync(HUB_DIR).filter((f) => f.endsWith('.html')) : [];
const zhirunMounted = fs.existsSync(ZHIRUN_ROOT);

for (const f of pageFiles) {
  const file = path.join(HUB_DIR, f);
  const html = fs.readFileSync(file, 'utf8');
  check(`footer: ${f}`, html.includes(FOOTER));

  for (const href of [...html.matchAll(/href="([^"]+)"/g)].map((x) => x[1])) {
    if (/^(https?:|#|file:)/.test(href)) {
      if (href.startsWith('file:')) {
        const target = decodeURIComponent(href.split('#')[0].replace(/^file:\/\//, ''));
        check(`video file exists: ${f} ${href.slice(0, 80)}`, !zhirunMounted || fs.existsSync(target), target);
      }
      continue;
    }
    const target = path.resolve(path.dirname(file), href.split('#')[0]);
    check(`relative link target: ${f} ${href}`, fs.existsSync(target), target);
    const hash = href.split('#')[1];
    if (hash && /shelf_|read_the_research/.test(href)) {
      const ids = lessonIds(target);
      check(`deep link id in shelf data: ${f} ${href}`, ids.has(hash), hash);
    }
  }

  // Transcript leak: no 41+ char run of any of this entity's transcripts may appear.
  const entityId = f === 'index.html' ? null : f.replace(/\.html$/, '');
  const entity = INDEX.entities.find((e) => e.id === entityId);
  if (entity) {
    const windows = new Set();
    for (const z of entity.zhirun) {
      const t = path.join(TRANSCRIPTS_DIR, `${z.id}.json`);
      if (!fs.existsSync(t)) continue;
      const text = strip(JSON.parse(fs.readFileSync(t, 'utf8')).sentences.map((s) => s.text).join(''));
      for (let i = 0; i + LEAK_WINDOW <= text.length; i++) windows.add(text.slice(i, i + LEAK_WINDOW));
    }
    if (windows.size) {
      const pageText = strip(html.replace(/<[^>]+>/g, ''));
      let leak = null;
      for (let i = 0; i + LEAK_WINDOW <= pageText.length && !leak; i++) {
        const w = pageText.slice(i, i + LEAK_WINDOW);
        if (windows.has(w)) leak = w;
      }
      check(`no transcript run >= ${LEAK_WINDOW} chars: ${f}`, !leak, leak || '');
    }
  }
}

// The public deliverables/ tree must stay free of hub pages and R0z material.
const deliverables = path.join(ROOT, 'deliverables');
const offenders = [];
(function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) walk(p);
    else if (/hub/i.test(name) || /R0z/i.test(fs.readFileSync(p, 'utf8').slice(0, 200000))) offenders.push(p);
  }
})(deliverables);
check('deliverables/ has no hub or R0z files', offenders.length === 0, offenders.join(', '));

console.log(`${n - failed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
