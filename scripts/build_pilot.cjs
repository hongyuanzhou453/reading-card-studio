#!/usr/bin/env node
'use strict';
// Build a self-contained folder from the three current public shelf pages.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const C = require('./check_shelf.cjs');
const B = require('./check_shelf_browser.cjs');
const ROOT = C.ROOT;
const OUT = path.join(ROOT, 'deliverables/pilot');
const START_IDS = ['m03-retail', 'm09-minutes', 'c04-ms-avgo-guide'];
const FILES = ['shelf_macro_v0_1.html', 'shelf_tech_industry_v0_1.html', 'shelf_companies_v0_1.html'];
const escape = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
function prepare() {
  const expected = require('./build_shelf.cjs').prepare('public');
  const pages = FILES.map(file => {
    const source = path.join(ROOT, 'deliverables/web', file);
    const html = fs.readFileSync(source, 'utf8');
    const build = expected.find(p => path.resolve(ROOT, p.out) === source);
    if (!build || build.html !== html) throw Error('Stale public page; run node scripts/build_shelf.cjs public: ' + file);
    const data = B.payload(source);
    if (data.meta.variant !== 'public' || data.close_readings || !data.lessons.every(C.publicAllowed)) throw Error('Expected a public shelf: ' + file);
    return {file, html, data};
  });
  if (pages.length !== expected.length) throw Error('Public shelf list changed; review the pilot package');
  const starts = START_IDS.map(id => {
    const matches = pages.flatMap(p => p.data.lessons.filter(l => l.id === id).map(lesson => ({page: p, lesson})));
    if (matches.length !== 1) throw Error('Expected one recommended lesson: ' + id);
    const {page, lesson} = matches[0];
    const context = {
      'm03-retail': 'Official retail sales data',
      'm09-minutes': 'Official meeting notes · a basis point is 0.01 percentage point',
      'c04-ms-avgo-guide': 'Guide to a real bank report · our own words'
    }[id];
    return `<li><a class="lesson-link${lesson.kind === 'guide' ? ' guide' : ''}" data-start="${escape(id)}" href="${page.file}#${id}"><span class="title">${escape(lesson.title)}</span><span class="meta">${lesson.minutes} min · ${escape(context)}</span></a></li>`;
  }).join('\n');
  const shelves = pages.map(p => `<a class="shelf-link" data-shelf="${escape(p.data.shelf.id)}" href="${p.file}#shelf"><span class="code">${({macro:"M1",companies:"C1","tech-industry":"C2"})[p.data.shelf.id] || ""}</span><span class="title">${escape(p.data.shelf.title)}</span><span class="meta">${p.data.lessons.length} ${p.data.lessons.length === 1 ? 'lesson' : 'lessons'} · Open shelf →</span></a>`).join('\n');
  let index = fs.readFileSync(path.join(ROOT, 'scripts/templates/pilot_index.html'), 'utf8');
  for (const key of ['__START_LESSONS__', '__SHELF_LINKS__']) if (index.split(key).length !== 2) throw Error('Expected one template placeholder: ' + key);
  index = index.replace('__START_LESSONS__', () => starts).replace('__SHELF_LINKS__', () => shelves);
  if (/<script|<form|<iframe|<link[^>]+href=|@import|url\(/i.test(index)) throw Error('Pilot index must be static and self-contained');
  const outputs = [{file: 'index.html', html: index}, ...pages.map(({file, html}) => ({file, html}))];
  return {outputs, shelves: pages.map(p => ({file: p.file, shelf: p.data.shelf.id, lessons: p.data.lessons.map(l => ({id: l.id, title: l.title, minutes: l.minutes}))}))};
}
function main() {
  const result = prepare(); // Complete all public-boundary checks before writing.
  fs.mkdirSync(OUT, {recursive: true});
  for (const output of result.outputs) {
    fs.writeFileSync(path.join(OUT, output.file), output.html);
    console.log(`deliverables/pilot/${output.file}; sha256 ${sha(output.html)}`);
  }
  return result;
}
module.exports = {prepare, main, START_IDS, FILES, ROOT, OUT};
if (require.main === module) try { main(); } catch (e) { console.error(e.message); process.exitCode = 1; }
