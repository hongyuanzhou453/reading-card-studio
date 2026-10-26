#!/usr/bin/env node
'use strict';
// G-018 读图素材普查（Gemini 长线）· docs/library/gemini/G-018_读图素材普查与录数_长线.md
// One item per captioned exhibit in the extracted report texts (content/private/reports/*.txt). The worker looks at
// the page image and fills the item: what kind of exhibit it is and, when it fits the 读图 components (bar-line,
// table, waterfall) with every value printed, the exhibit spec (scripts/exhibits/README.md). This tool owns the
// queue, the batches and the progress, and checks what can be checked mechanically: every value is in that page's
// text layer, every label is on that page, the numbers pass draft_exhibit.cjs (ratios, averages, totals, walks), the
// spec meets check_shelf.cjs's exhibit rules, and it lists the question patterns (X-01…X-11) the numbers support.
//
//   node scripts/exhibits/census.cjs status                     where things stand (start here on every resume)
//   node scripts/exhibits/census.cjs next [--pages 6]           open the next batch: page images, page texts, item stubs
//   node scripts/exhibits/census.cjs check [--item <id>]        check the open batch (or one item); closes it when all pass
//   node scripts/exhibits/census.cjs report                     write summary.md from the checked items
//   node scripts/exhibits/census.cjs queue [--force]            (Claude) build queue.jsonl from content/private/reports
//   node scripts/exhibits/census.cjs audit [--n 30] [--seed 1]  (Claude) compare with known specs; draw a sample to look at
//   node scripts/exhibits/census.cjs reopen <id…> --reason <text>   (Claude) send checked items back to the queue to be filled again
// notice.txt in the output dir (Claude) is printed by next and status: how the task card tells a running worker it changed.
// Env: G018_LIB_ROOT = report library root (default /Volumes/NAMEZY/外资研报); G018_OUT = output dir (tests only).
// Node built-ins only (node:sqlite opens the catalog read-only); page images need pdftoppm (poppler).
const fs = require('fs'), path = require('path'), cp = require('child_process'), crypto = require('crypto');
const C = require('../check_shelf.cjs'), D = require('./draft_exhibit.cjs');

const ROOT = C.ROOT, PRIV = path.join(ROOT, 'content/private'), REPORTS = path.join(PRIV, 'reports');
const TEST = !!process.env.G018_OUT;
const OUT = TEST ? path.resolve(process.env.G018_OUT) : path.join(PRIV, 'exhibits/census_g018');
const PAGES = TEST ? path.join(OUT, 'pages') : path.join(ROOT, 'tmp/gemini/G-018/pages');
const at = n => path.join(OUT, n), ITEMS = at('items'), BATCHES = at('batches'), SELF = at('selfcheck');
const QUEUE = at('queue.jsonl'), PROGRESS = at('progress.json');
const LIB = process.env.G018_LIB_ROOT || '/Volumes/NAMEZY/外资研报';
const CATALOG = path.join(PRIV, 'library/catalog_v1_1/catalog.sqlite');
// D-014 default: brokers whose terms (R010 sample) showed no restriction on AI use come first.
const D014 = new Set(['摩根士丹利', '德银', '花旗', '野村', '巴克莱', '晨星']);
const MIN_FREE = 3e9;

const TYPES = ['bar', 'bar-line', 'line', 'stacked-bar', 'area', 'table', 'waterfall', 'pie', 'scatter', 'map', 'multi', 'text', 'other'];
const SUPPORTED = new Set(['bar', 'bar-line', 'table', 'waterfall']);
const TIME_TYPES = new Set(['bar', 'bar-line', 'line', 'stacked-bar', 'area']);
const SKIPS = ['not_an_exhibit', 'wrong_page', 'duplicate', 'unsupported_type', 'no_labels', 'too_big', 'too_small', 'grouped_axis', 'negative_bars', 'table_shape', 'values_not_in_text', 'printed_inconsistent', 'unreadable', 'blocked'];
const NOTE_NEEDED = new Set(['wrong_page', 'table_shape', 'values_not_in_text', 'printed_inconsistent', 'unreadable', 'blocked']);
const LIGHT = new Set(['not_an_exhibit', 'wrong_page', 'duplicate']);
// Same limits as check_shelf.cjs (bar-line: 2–12 categories, 1–2 bar series, at most 1 line; table: 2–12 rows,
// 1–4 periods, 1–4 columns per period; waterfall: 3–12 steps).
const LIMITS = {
  'bar': {categories: [2, 12], bar_series: [1, 2], line_series: [0, 0]},
  'bar-line': {categories: [2, 12], bar_series: [1, 2], line_series: [1, 1]},
  'table': {rows: [2, 12], periods: [1, 4], columns: [1, 4]},
  'waterfall': {steps: [3, 12]}
};
const SPEC_KEYS = {
  'bar-line': {need: ['title', 'units', 'categories', 'series'], may: ['note', 'source', 'refs']},
  'table': {need: ['title', 'units', 'row_label', 'rows', 'periods', 'columns', 'values'], may: ['note', 'source', 'total']},
  'waterfall': {need: ['title', 'units', 'unit', 'steps'], may: ['note', 'source']}
};
const SUB_KEYS = {series: ['key', 'label', 'mark', 'unit', 'values'], columns: ['key', 'label', 'unit'], steps: ['label', 'kind', 'value'], refs: ['label', 'unit', 'value', 'printed']};
const FILL_KEYS = ['type', 'labels', 'x_is_time', 'counts', 'decision', 'skip_reason', 'note_zh', 'image_only_values', 'spec'];

/* ---------- small helpers ---------- */
const rd = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const wr = (f, o) => { fs.mkdirSync(path.dirname(f), {recursive: true}); fs.writeFileSync(f, JSON.stringify(o, null, 1) + '\n'); };
const rel = f => path.relative(ROOT, f);
const iso = t => new Date(t === undefined ? Date.now() : t).toISOString().replace(/\.\d+Z$/, 'Z');
const local = t => { const d = t === undefined ? new Date() : new Date(t), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
const shaOf = o => crypto.createHash('sha256').update(JSON.stringify(o === undefined ? null : o)).digest('hex').slice(0, 16);
const pct = (a, b) => b ? (Math.round(a / b * 1000) / 10) + '%' : '–';
const n0 = v => Number(v).toLocaleString('en-US');
const count = (arr, f) => arr.reduce((m, x) => { const k = f(x); if (k !== undefined && k !== null) m[k] = (m[k] || 0) + 1; return m; }, {});
const top = (m, n) => Object.entries(m).sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).slice(0, n || 99);
function die(msg) { console.error('✗ ' + msg); process.exit(1); }
function args(argv) { const o = {}; for (let i = 0; i < argv.length; i++) { const a = argv[i]; if (a.startsWith('--')) o[a.slice(2)] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true; } return o; }

const textCache = new Map();
function pagesOf(txt) {
  if (!textCache.has(txt)) {
    const t = fs.readFileSync(path.join(PRIV, txt), 'utf8').split('\f');
    if (t.length > 1 && !t[t.length - 1].trim()) t.pop();
    textCache.set(txt, t);
  }
  return textCache.get(txt);
}
// Numbers as the text layer prints them: 1,234 · 12.5 · (12) · −3 · 35% · $4.2bn → the absolute value.
const NUM = /(?<![\w.])(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(?!\d)/g;
const nkey = v => String(Math.round(Math.abs(v) * 1e6) / 1e6);
function numSet(text) { const s = new Set(); for (const m of String(text).matchAll(NUM)) s.add(nkey(parseFloat(m[1].replace(/,/g, '') + (m[2] ? '.' + m[2] : '')))); return s; }
const fold = s => String(s).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
const wordsOf = s => String(s).toLowerCase().replace(/[’‘]/g, "'").match(/[a-z0-9]+/g) || [];
// Is a label on the page? exact (whitespace folded), case (only letter case differs), words (every word is on the page:
// titles and headers often wrap across layout columns), or not at all.
function onPage(label, page) {
  const l = fold(label), f = fold(page);
  if (!l) return null;
  if (f.includes(l)) return 'exact';
  if (f.toLowerCase().includes(l.toLowerCase())) return 'case';
  const w = wordsOf(l), pw = wordsOf(page);
  if (!w.length) return null;
  // In order, within a window (a wrapped title shares its lines with the column next to it).
  const span = Math.max(3 * w.length, w.length + 10);
  for (let s = 0; s < pw.length; s++) {
    if (pw[s] !== w[0]) continue;
    let k = 1, e = s + 1;
    for (; e < pw.length && k < w.length && e - s < span; e++) if (pw[e] === w[k]) k++;
    if (k === w.length) return 'order';
  }
  const vocab = new Set(pw);
  return w.every(x => vocab.has(x)) ? 'words' : null;
}
// The lines from an exhibit's caption to its source line (or the next caption): its labels and values should be there.
// Side-by-side exhibits share these lines; a caption printed under its chart leaves the values outside (a flag, not an error).
function regionOf(page, q) {
  const lines = page.split('\n'), esc = q.printed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s/g, '\\s?');
  const re = new RegExp(`(^|\\s)${esc}(?!\\d)\\s*[:：.|–—-]`);
  const i = lines.findIndex(l => re.test(l));
  if (i < 0) return null;
  const col = lines[i].search(re), near = k => k >= 0 && Math.abs(k - col) <= 15;   // same layout column as the caption
  let j = i + 1;
  while (j < lines.length && !near(lines[j].search(/\bsources?\s*[:：]/i)) && !lineCaptions(lines[j]).some(h => near(h.m.index))) j++;
  return lines.slice(i, Math.min(lines.length, j + 1)).join('\n');
}

/* ---------- queue (Claude) ---------- */
// A caption is "Exhibit 4: …", "EXHIBIT 4: …", "Figure 4. …", "Fig. 4: …", "Table 4 – …", "Chart 4: …" at the start of a
// line or of a layout column (two or more spaces before it, or one space after another caption on the same line). The
// title runs to the next column gap (three spaces) or the next caption; it may be empty when it wraps to the next line.
const START = /(EXHIBIT|Exhibit|FIGURE|Figure|FIG\.|Fig\.|TABLE|Table|CHART|Chart)(\s?)(\d{1,3})(?![.,]\d|\d)\s*[:：.|–—-]/g;
const KIND = {exhibit: ['Exhibit', 'ex'], figure: ['Figure', 'fig'], 'fig.': ['Figure', 'fig'], table: ['Table', 'tab'], chart: ['Chart', 'ch']};
const DISCLOSURE = /rating(s)?\s+(distribution|history)|distribution of ratings|disclosure|price target history|coverage universe|investment banking/i;
function lineCaptions(line) {
  const hits = [];
  for (const m of line.matchAll(START)) {
    const before = line.slice(0, m.index);
    if (!before.trim() || /\s{2,}$/.test(before) || (hits.length && /\s$/.test(before))) hits.push(m);
  }
  return hits.map((m, i) => {
    const rest = line.slice(m.index + m[0].length, i + 1 < hits.length ? hits[i + 1].index : line.length), gap = rest.search(/\S\s{3,}/);
    return {m, title: (gap >= 0 ? rest.slice(0, gap + 1) : rest).trim(), after: gap >= 0 ? rest.slice(gap + 1).trim() : ''};
  });
}
function captions(pages, log) {
  const found = new Map();
  pages.forEach((text, i) => {
    for (const line of text.split('\n')) for (const {m, title, after} of lineCaptions(line)) {
      const [kind, slug] = KIND[m[1].toLowerCase()], num = +m[3];
      if (/\.{4,}|…{2,}|(\. ){4,}/.test(title) || /^\d{1,3}$/.test(after)) { log.toc++; continue; }   // a list of exhibits
      if (DISCLOSURE.test(title)) { log.disclosure++; continue; }
      const k = slug + num;
      if (found.has(k)) { const c = found.get(k); if (c.page !== i + 1 && !c.also.includes(i + 1)) c.also.push(i + 1); if (!c.title && title) c.title = title; continue; }
      found.set(k, {slug, num, number: `${kind} ${num}`, printed: m[1] + m[2] + m[3], title, page: i + 1, also: []});
    }
  });
  return [...found.values()];
}
// Reports the existing lessons are built on (a 读图 lesson on the same report pairs with its guide).
function lessonReports() {
  const m = new Map();
  for (const dir of ['content/shelf', 'content/private/shelf']) {
    const d = path.join(ROOT, dir);
    if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d).filter(x => x.endsWith('.json'))) {
      let data; try { data = rd(path.join(d, f)); } catch (e) { continue; }
      for (const l of Array.isArray(data.lessons) ? data.lessons : []) {
        const s = (l && l.source) || {};
        if (typeof s.report_text !== 'string') continue;
        let sha = s.report_pdf_sha256;
        if (!sha) try { sha = rd(path.join(PRIV, s.report_text.replace(/\.txt$/, '.json'))).pdf_sha256; } catch (e) { sha = null; }
        if (sha) m.set(s.report_text, sha);
      }
    }
  }
  return m;
}
function buildQueue(o) {
  if (fs.existsSync(QUEUE) && !o.force) die(`${rel(QUEUE)} 已存在；要重建请加 --force（条目编号不变）`);
  let DatabaseSync; try { ({DatabaseSync} = require('node:sqlite')); } catch (e) { die('node:sqlite 不可用（需要 Node ≥ 22.5）'); }
  const db = new DatabaseSync(CATALOG, {readOnly: true});
  const bySha = db.prepare('select filepath, bytes, pages, pub_date, broker, company_name, industry_l1 from catalog where sha256 = ?');
  const lesson = lessonReports();
  const isL = f => lesson.has('reports/' + f) ? 0 : 1;
  const files = fs.readdirSync(REPORTS).filter(f => f.endsWith('.txt')).sort((a, b) => isL(a) - isL(b) || a.localeCompare(b));
  const seen = new Set(), reports = [], log = {texts: files.length, nosha: [], nocat: [], pages: [], dup: 0, nocap: 0, toc: 0, disclosure: 0};
  for (const f of files) {
    const txt = 'reports/' + f, cardF = path.join(REPORTS, f.slice(0, -4) + '.json');
    let card = null; try { if (fs.existsSync(cardF)) card = rd(cardF); } catch (e) { card = null; }
    const sha = (card && card.pdf_sha256) || lesson.get(txt);
    if (!sha) { log.nosha.push(f); continue; }
    if (seen.has(sha)) { log.dup++; continue; }
    const row = bySha.get(sha);
    if (!row) { log.nocat.push(f); continue; }
    seen.add(sha);
    const pages = pagesOf(txt);
    if (row.pages && pages.length !== Number(row.pages)) { log.pages.push(`${f}（文字 ${pages.length} 页，目录 ${row.pages} 页）`); continue; }
    const caps = captions(pages, log);
    if (!caps.length) { log.nocap++; continue; }
    const date = String((card && card.date) || row.pub_date || ''), broker = String((card && card.broker) || row.broker || '');
    const tier = lesson.has(txt) ? 1 : date >= '2026-01-01' ? (D014.has(broker) ? 2 : 3) : (D014.has(broker) ? 4 : 5);
    reports.push({key: f.slice(0, -4), txt, sha, pdf: row.filepath, bytes: Number(row.bytes), date, broker, company: String((card && card.company_name) || row.company_name || ''), industry: String(row.industry_l1 || ''), tier, caps});
  }
  reports.sort((a, b) => a.tier - b.tier || b.date.localeCompare(a.date) || a.key.localeCompare(b.key));
  const ids = new Set(), lines = [], tiers = {};
  for (const r of reports) {
    const t = tiers[r.tier] = tiers[r.tier] || {reports: 0, items: 0}; t.reports++;
    for (const c of r.caps) {
      const item = `${r.sha.slice(0, 8)}-${c.slug}${c.num}`;
      if (ids.has(item)) die(`条目编号重复：${item}`);
      ids.add(item); t.items++;
      lines.push(JSON.stringify({item, tier: r.tier, report: r.key, txt: r.txt, sha: r.sha, pdf: r.pdf, bytes: r.bytes, broker: r.broker, date: r.date, company: r.company, industry: r.industry, page: c.page, number: c.number, printed: c.printed, num: c.num, caption: c.title, also: c.also}));
    }
  }
  fs.mkdirSync(OUT, {recursive: true});
  fs.writeFileSync(QUEUE, lines.join('\n') + '\n');
  const TN = {1: '第 1 档：已有课程用的研报', 2: '第 2 档：D-014 优先机构，2026 年', 3: '第 3 档：其他机构，2026 年', 4: '第 4 档：D-014 优先机构，2025 年', 5: '第 5 档：其他机构，2025 年'};
  const L = ['# G-018 队列说明（脚本生成）', '', `生成：${local()}（${TEST ? '测试目录' : '正式'}）。来源：content/private/reports/ 下 ${n0(log.texts)} 份全文；按 PDF sha256 去重、与目录 v1.1 对页数。`, '',
    '| 档 | 报告 | 条目 |', '|---|---:|---:|', ...Object.keys(tiers).sort().map(k => `| ${TN[k]} | ${n0(tiers[k].reports)} | ${n0(tiers[k].items)} |`), `| 合计 | ${n0(reports.length)} | ${n0(lines.length)} |`, '',
    `每份报告内按页码与图题出现顺序；档内按日期从新到旧。图题识别：Exhibit / Figure / Fig. / Table / Chart 加编号和分隔符；目录页（点线或行尾页码）跳过 ${n0(log.toc)} 处，披露类表跳过 ${n0(log.disclosure)} 处。`, '',
    `未入队：没有 sha256 ${log.nosha.length} 份、目录里查不到 ${log.nocat.length} 份、文字页数与目录不符 ${log.pages.length} 份、同一 PDF 的重复全文 ${log.dup} 份、没识别到图题 ${n0(log.nocap)} 份。`, ''];
  for (const [name, list] of [['没有 sha256', log.nosha], ['目录里查不到', log.nocat], ['页数不符', log.pages]]) if (list.length) L.push(`${name}：${list.slice(0, 15).join('；')}${list.length > 15 ? ` ……共 ${list.length} 份` : ''}`, '');
  fs.writeFileSync(at('queue_log.md'), L.join('\n'));
  console.log(`✓ ${rel(QUEUE)}：${n0(reports.length)} 份报告、${n0(lines.length)} 个条目（${Object.keys(tiers).sort().map(k => `第 ${k} 档 ${n0(tiers[k].items)}`).join('，')}）`);
}

/* ---------- state ---------- */
function loadQueue() { if (!fs.existsSync(QUEUE)) die('还没有队列（queue.jsonl）：请 Claude 先运行 queue'); return fs.readFileSync(QUEUE, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)); }
function loadProgress() { return fs.existsSync(PROGRESS) ? rd(PROGRESS) : {batches: 0, open: null, started_at: null}; }
function notice() { const f = at('notice.txt'); if (fs.existsSync(f)) { const t = fs.readFileSync(f, 'utf8').trim(); if (t) console.log('⚑ ' + t); } }
const itemFile = id => path.join(ITEMS, id + '.json'), batchFile = id => path.join(BATCHES, id + '.json');
const isDone = it => !!(it && it.check && it.check.status === 'pass' && it.check.fill_sha === shaOf(it.fill));
function loadItems() {
  const m = new Map();
  if (!fs.existsSync(ITEMS)) return m;
  for (const f of fs.readdirSync(ITEMS)) if (f.endsWith('.json')) { try { m.set(f.slice(0, -5), rd(path.join(ITEMS, f))); } catch (e) { m.set(f.slice(0, -5), {broken: true}); } }
  return m;
}
function stub(q, base) {
  return {schema: 'exhibit-census/v1', item: q.item, batch: null, tier: q.tier, report: q.report, broker: q.broker, date: q.date, page: q.page,
    number: q.number, printed: q.printed, caption: q.caption, also_on_pages: q.also, image: rel(base + '.jpg'), page_text: rel(base + '.txt'),
    fill: {type: null, labels: null, x_is_time: null, counts: null, decision: null, skip_reason: null, note_zh: '', image_only_values: [], spec: null},
    check: null};
}

/* ---------- next ---------- */
function next(o) {
  const prog = loadProgress();
  if (prog.open) { const b = rd(batchFile(prog.open)); if (!b.passed_at) die(`批次 ${b.id} 还没通过（${b.items.length} 项）：先运行 node scripts/exhibits/census.cjs check，改完它列出的问题`); }
  const queue = loadQueue(), items = loadItems();
  const maxPages = Math.max(1, Math.min(10, parseInt(o.pages, 10) || 6)), maxItems = 20;
  const pick = [], pages = [];
  for (const q of queue) {
    if (isDone(items.get(q.item))) continue;
    const pk = q.sha + '#' + q.page;
    if (!pages.includes(pk)) { if (pages.length >= maxPages || pick.length >= maxItems) break; pages.push(pk); }
    pick.push(q);
  }
  if (!pick.length) { console.log('✓ 队列已全部完成：运行 node scripts/exhibits/census.cjs report，然后按任务卡“交付”回复'); return; }
  const st = fs.statfsSync(ROOT), free = st.bavail * st.bsize;
  if (free < MIN_FREE) die(`磁盘只剩 ${(free / 1e9).toFixed(1)} GB：停下，在回复里报告（不要删除任何文件）`);
  if (!fs.existsSync(LIB)) die(`找不到研报库 ${LIB}：硬盘没插上，或已迁到新盘（迁库后用 G018_LIB_ROOT=<新路径> 运行）。停下，在回复里说明`);
  const id = 'B' + String((prog.batches || 0) + 1).padStart(4, '0');
  fs.mkdirSync(PAGES, {recursive: true});
  const byPage = new Map(), warn = [];
  for (const q of pick) {
    const base = path.join(PAGES, `${q.sha.slice(0, 8)}_p${String(q.page).padStart(3, '0')}`);
    if (!byPage.has(base)) {
      let ok = fs.existsSync(base + '.jpg');
      if (!ok) {
        const pdf = path.join(LIB, q.pdf);
        if (!fs.existsSync(pdf)) warn.push(`${q.report}：找不到 PDF（${q.pdf}）`);
        else if (q.bytes && fs.statSync(pdf).size !== q.bytes) warn.push(`${q.report}：PDF 大小与目录不符，没有生成页面图`);
        else {
          try { cp.execFileSync('pdftoppm', ['-f', String(q.page), '-l', String(q.page), '-r', '110', '-jpeg', '-jpegopt', 'quality=80', '-singlefile', pdf, base], {stdio: ['ignore', 'ignore', 'pipe'], timeout: 120000}); } catch (e) { warn.push(`${q.report} 第 ${q.page} 页：页面图生成失败`); }
          ok = fs.existsSync(base + '.jpg');
        }
      }
      if (!fs.existsSync(base + '.txt')) fs.writeFileSync(base + '.txt', pagesOf(q.txt)[q.page - 1] || '');
      byPage.set(base, {ok, items: []});
    }
    const pg = byPage.get(base);
    pg.items.push(q);
    const f = itemFile(q.item), it = items.get(q.item) && !items.get(q.item).broken ? items.get(q.item) : stub(q, base);
    it.batch = id;
    if (!pg.ok) it.fill = {type: 'other', labels: null, x_is_time: null, counts: null, decision: 'skip', skip_reason: 'blocked', note_zh: '页面图无法生成（脚本自动标记）', image_only_values: [], spec: null};
    wr(f, it);
  }
  wr(batchFile(id), {id, created_at: iso(), pages: [...byPage.keys()].map(b => rel(b) + '.jpg'), items: pick.map(q => q.item), passed_at: null, checks: 0});
  Object.assign(prog, {batches: (prog.batches || 0) + 1, open: id, started_at: prog.started_at || iso(), updated_at: iso()});
  wr(PROGRESS, prog);
  notice();
  console.log(`G-018 ${id} · ${byPage.size} 页、${pick.length} 项。逐页：打开页面图（.jpg）看图，读同名 .txt（该页文字层），把这一页下列出的每个条目的 fill 填好；全部填完运行 node scripts/exhibits/census.cjs check`);
  let k = 0;
  for (const [base, pg] of byPage) {
    const q0 = pg.items[0];
    console.log(`${++k}) ${rel(base)}.jpg ｜ ${rel(base)}.txt · ${q0.broker} ${q0.date} · 第 ${q0.page} 页${pg.ok ? '' : ' · 没有页面图，已自动标为 blocked'}`);
    for (const q of pg.items) { const r = (items.get(q.item) || {}).reopened; console.log(`   - ${rel(itemFile(q.item))} · ${q.printed} · ${q.caption.slice(0, 90)}${r ? `（重开：${r.reason}；原来的填写在 reopened.previous_fill，按任务卡现行规则重新看图填写）` : ''}`); }
  }
  warn.forEach(w => console.log('⚠ ' + w));
  writeProgressMd();
}

/* ---------- check ---------- */
function countLimits(type, c, E) {
  const L = LIMITS[type];
  if (!c || typeof c !== 'object' || Array.isArray(c)) { E.push(`fill.counts：写成 {${Object.keys(L).map(k => k + ': 整数').join(', ')}}`); return null; }
  let big = false, small = false, bad = false;
  for (const k of Object.keys(L)) {
    const v = c[k];
    if (!Number.isInteger(v) || v < 0) { E.push(`fill.counts.${k}：整数`); bad = true; continue; }
    if (v > L[k][1]) big = true;
    if (v < L[k][0]) small = true;
  }
  for (const k of Object.keys(c)) if (!(k in L)) { E.push(`fill.counts.${k}：${type} 不用这个字段`); bad = true; }
  if (type === 'bar' && c.line_series > 0) { E.push('fill.type：柱子加折线是 bar-line'); bad = true; }
  if (type === 'bar-line' && c.line_series === 0) { E.push('fill.type：没有折线是 bar'); bad = true; }
  return bad ? null : big ? 'big' : small ? 'small' : 'ok';
}
function checkFill(x, E) {
  for (const k of Object.keys(x)) if (!FILL_KEYS.includes(k)) E.push(`fill.${k}：没有这个字段`);
  if (!TYPES.includes(x.type)) E.push(`fill.type：只能是 ${TYPES.join(' / ')}`);
  if (!['spec', 'skip'].includes(x.decision)) E.push('fill.decision：spec（录数）或 skip（跳过）');
  const light = LIGHT.has(x.skip_reason) || x.type === 'text' || x.type === 'other';
  if (!light && !['all', 'some', 'none'].includes(x.labels)) E.push('fill.labels：all / some / none（图上是否每个值都印了数字）');
  if (!light && TIME_TYPES.has(x.type) && typeof x.x_is_time !== 'boolean') E.push('fill.x_is_time：true 或 false（横轴或类别是不是时间）');
  // counts are needed to transcribe, and to skip for size; given anyway, they are checked (and decide whether it must be transcribed).
  const needCounts = SUPPORTED.has(x.type) && !light && (x.decision === 'spec' || ['too_big', 'too_small'].includes(x.skip_reason));
  const lim = needCounts || (SUPPORTED.has(x.type) && !light && x.counts != null) ? countLimits(x.type, x.counts, E) : null;
  if (x.counts != null && !(SUPPORTED.has(x.type) && !light)) E.push('fill.counts：只有 bar / bar-line / table / waterfall 写 counts，其他写 null');
  if (x.note_zh != null && typeof x.note_zh !== 'string') E.push('fill.note_zh：字符串');
  else if ([...(x.note_zh || '')].length > 60) E.push('fill.note_zh：最多 60 个字');
  else if (/[A-Za-z]+(?:[ ,;:]+[A-Za-z]+){5,}/.test(x.note_zh || '')) E.push('fill.note_zh：用中文写，不抄研报英文');
  if (!Array.isArray(x.image_only_values) || x.image_only_values.some(v => typeof v !== 'number')) E.push('fill.image_only_values：数字列表（没有就写 []）');
  if (x.decision === 'skip') {
    const fits = SUPPORTED.has(x.type) && x.labels === 'all' && lim === 'ok';
    if (!SKIPS.includes(x.skip_reason)) E.push(`fill.skip_reason：只能是 ${SKIPS.join(' / ')}`);
    if (x.spec != null) E.push('fill.spec：跳过时写 null');
    if (Array.isArray(x.image_only_values) && x.image_only_values.length) E.push('fill.image_only_values：跳过时写 []');
    if (x.skip_reason === 'unsupported_type' && SUPPORTED.has(x.type)) E.push('unsupported_type：这个类型是支持的，换成实际的原因');
    if (x.skip_reason === 'no_labels' && x.labels === 'all') E.push('no_labels：可是 labels 写的是 all');
    if (x.skip_reason === 'too_big' && lim !== 'big') E.push('too_big：counts 没有超出上限');
    if (x.skip_reason === 'too_small' && lim !== 'small') E.push('too_small：counts 没有低于下限');
    if (x.skip_reason === 'negative_bars' && !['bar', 'bar-line'].includes(x.type)) E.push('negative_bars：只用于 bar 或 bar-line');
    if (x.skip_reason === 'table_shape' && x.type !== 'table') E.push('table_shape：只用于 table');
    if (x.skip_reason === 'grouped_axis' && !TIME_TYPES.has(x.type)) E.push('grouped_axis：只用于 bar / bar-line / line / stacked-bar / area（两层横轴）');
    if (fits && ['unsupported_type', 'no_labels', 'too_big', 'too_small'].includes(x.skip_reason)) E.push('这张图符合录数条件（支持的类型、数字全印、数量在范围内）：应当录数（decision 写 spec）');
    if (NOTE_NEEDED.has(x.skip_reason) && !String(x.note_zh || '').trim()) E.push(`fill.note_zh：用中文简单说明原因（${x.skip_reason}）`);
  } else if (x.decision === 'spec') {
    if (!SUPPORTED.has(x.type)) E.push('decision spec：只有 bar / bar-line / table / waterfall 能录数');
    if (x.labels !== 'all') E.push('decision spec：只在每个值都印了数字时录数（labels 写 all）');
    if (lim === 'big' || lim === 'small') E.push(`decision spec：counts ${lim === 'big' ? '超出上限' : '低于下限'}，改为跳过（${lim === 'big' ? 'too_big' : 'too_small'}）`);
    if (x.skip_reason != null) E.push('fill.skip_reason：录数时写 null');
    if (!x.spec || typeof x.spec !== 'object' || Array.isArray(x.spec)) E.push('fill.spec：按任务卡写图表对象');
  }
  return lim;
}
function specNumbers(ex) {
  const out = [];
  if (ex.type === 'table') {
    for (const p of Object.keys(ex.values || {})) for (const k of Object.keys(ex.values[p] || {})) for (const v of Array.isArray(ex.values[p][k]) ? ex.values[p][k] : []) out.push(v);
    if (ex.total && ex.total.values) for (const p of Object.keys(ex.total.values)) for (const k of Object.keys(ex.total.values[p] || {})) out.push(ex.total.values[p][k]);
  } else if (ex.type === 'waterfall') for (const s of Array.isArray(ex.steps) ? ex.steps : []) out.push(s && s.value);
  else {
    for (const s of Array.isArray(ex.series) ? ex.series : []) for (const v of (s && Array.isArray(s.values)) ? s.values : []) out.push(v);
    for (const r of Array.isArray(ex.refs) ? ex.refs : []) if (r && r.printed !== false) out.push(r.value);
  }
  return out.filter(v => typeof v === 'number' && Number.isFinite(v));
}
function labelsOf(ex) {
  const L = [['title', ex.title, true], ['units', ex.units, false], ['note', ex.note, true], ['source', ex.source, true]];
  const each = (arr, name, pick) => (Array.isArray(arr) ? arr : []).forEach((v, i) => L.push([`${name}[${i}]`, pick ? v && v[pick] : v, false]));
  if (ex.type === 'table') { L.push(['row_label', ex.row_label, false]); each(ex.rows, 'rows'); each(ex.periods, 'periods'); each(ex.columns, 'columns', 'label'); if (ex.total) L.push(['total.label', ex.total.label, false]); }
  else if (ex.type === 'waterfall') each(ex.steps, 'steps', 'label');
  else { each(ex.categories, 'categories'); each(ex.series, 'series', 'label'); each(ex.refs, 'refs', 'label'); }
  return L;
}
function checkSpec(q, x, E, F, W) {
  const s = x.spec, kind = x.type === 'table' ? 'table' : x.type === 'waterfall' ? 'waterfall' : 'bar-line', K = SPEC_KEYS[kind];
  for (const k of Object.keys(s)) if (![...K.need, ...K.may].includes(k)) E.push(`fill.spec.${k}：不要写（${kind} 只写 ${[...K.need, ...K.may].join('、')}；id、number、page、type 由脚本填）`);
  for (const k of K.need) if (!(k in s)) E.push(`fill.spec.${k}：缺少`);
  for (const [k, keys] of Object.entries(SUB_KEYS)) if (Array.isArray(s[k])) s[k].forEach((v, i) => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) { E.push(`fill.spec.${k}[${i}]：对象`); return; }
    for (const kk of Object.keys(v)) if (!keys.includes(kk)) E.push(`fill.spec.${k}[${i}].${kk}：不要写（只写 ${keys.join('、')}）`);
    for (const kk of keys) if (!(kk in v)) E.push(`fill.spec.${k}[${i}].${kk}：缺少`);
  });
  if (Array.isArray(s.refs) && s.refs.some(r => r && r.printed !== true)) E.push('fill.spec.refs：只录图上印了数值的参考线（printed 写 true）');
  if (!('source' in s)) F.push('no_source');
  if (s.units === 'n/a') F.push('units_na');
  const ex = Object.assign({id: 'ex' + Math.min(q.num, 99), number: q.number, page: q.page, type: kind}, s);
  // The counts must describe what was transcribed.
  const c = x.counts || {}, len = a => Array.isArray(a) ? a.length : -1;
  if (kind === 'bar-line') {
    const ser = Array.isArray(s.series) ? s.series : [], b = ser.filter(t => t && t.mark === 'bar').length, l = ser.filter(t => t && t.mark === 'line').length;
    if (len(s.categories) !== c.categories || b !== c.bar_series || l !== c.line_series) E.push(`fill.counts（类别 ${c.categories}、柱 ${c.bar_series} 组、线 ${c.line_series} 条）与 spec（类别 ${len(s.categories)}、柱 ${b} 组、线 ${l} 条）对不上`);
  } else if (kind === 'table') {
    if (len(s.rows) !== c.rows || len(s.periods) !== c.periods || len(s.columns) !== c.columns) E.push(`fill.counts（行 ${c.rows}、期 ${c.periods}、列 ${c.columns}）与 spec（行 ${len(s.rows)}、期 ${len(s.periods)}、列 ${len(s.columns)}）对不上`);
  } else if (len(s.steps) !== c.steps) E.push(`fill.counts.steps（${c.steps}）与 spec.steps（${len(s.steps)} 步）对不上`);
  // 1. The lesson rules of check_shelf.cjs (number read as "Exhibit N", frame filled with placeholders). Length limits and
  //    repeated labels are the bank's, not the worker's: they become flags for whoever writes the lesson.
  const shaped = Object.assign({}, ex, {number: 'Exhibit ' + q.num, frame: {title: '-', units: '-', key: '-', note: '-', source: '-'}});
  try {
    C.checkExhibits({kind: 'guide', doc: {exhibits: [shaped]}}, (code, msg) => {
      const m = String(msg).replace(/^doc\.exhibits\.0/, 'spec');
      if (/exceeds \d+ words/.test(m)) F.push('long:' + m.split(' ')[0]);
      else if (/short labels|distinct slug/.test(m)) F.push('labels:' + m.split(' ')[0]);
      else if (/source must be a non-empty string/.test(m) && !('source' in s)) { /* flagged above */ }
      else if (/a bar cannot be negative/.test(m)) E.push('有负值的柱子：组件不支持，改为跳过（negative_bars）');
      else if (/an amount cannot be negative/.test(m)) E.push('表里有负的量：组件不支持，改为跳过（table_shape，note_zh 写明）');
      else E.push(m);
    });
  } catch (e) { E.push('结构检查出错：' + e.message); }
  // 2. The numbers (draft_exhibit.cjs: ratios, averages, totals, walks) and the question patterns they support.
  let r = null;
  try { r = D.analyse([ex], null).results[0]; } catch (e) { E.push('draft_exhibit 出错：' + e.message); }
  if (r) for (const k of r.checks) if (k.level === 'error') E.push(`${k.code}：${k.msg}（再看一遍页面图；数字确实印成这样就改为跳过 printed_inconsistent 并在 note_zh 写明）`);
  const patterns = r ? [...new Set(r.hooks.map(h => h.pattern))].sort() : [], scored = r ? [...new Set(r.hooks.filter(h => h.trap).map(h => h.pattern))].sort() : [];
  // 3. Every value is in this page's text layer, or listed as read from the image only (at most 2, at most 20%).
  const page = pagesOf(q.txt)[q.page - 1] || '', set = numSet(page), vals = specNumbers(ex), io = Array.isArray(x.image_only_values) ? x.image_only_values : [];
  const miss = [...new Set(vals.filter(v => !set.has(nkey(v))).map(v => Math.abs(v)))];
  const lost = miss.filter(v => !io.some(w => nkey(w) === nkey(v)));
  if (lost.length) E.push(`这些数在第 ${q.page} 页的文字层里找不到：${lost.slice(0, 10).join('、')}${lost.length > 10 ? ' ……' : ''}。再看一遍页面图：确实只印在图上的写进 image_only_values（最多 2 个），否则改为跳过（values_not_in_text）`);
  if (io.length > Math.min(2, Math.max(1, Math.floor(vals.length * 0.2)))) E.push('fill.image_only_values：最多 2 个、且不超过全部数值的 20%；超过就改为跳过（values_not_in_text）');
  if (io.some(v => !miss.some(w => nkey(w) === nkey(v)))) E.push('fill.image_only_values：只列文字层里找不到的数');
  const imageOnly = io.filter(v => miss.some(w => nkey(w) === nkey(v))).length;
  if (imageOnly) F.push('image_only:' + imageOnly);
  const region = regionOf(page, q), rset = region === null ? null : numSet(region);
  const outside = rset ? [...new Set(vals.filter(v => set.has(nkey(v)) && !rset.has(nkey(v))).map(v => Math.abs(v)))] : [];
  if (rset === null) F.push('no_region');
  if (outside.length) { F.push('outside:' + outside.length); W.push(`这些数本页文字里有，但不在 ${q.printed} 的图题到来源行之间：${outside.slice(0, 8).join('、')}（图题印在图下方时会这样；否则再对一遍图）`); }
  // 4. Every label is on this page (titles and headers may wrap across layout columns: word by word is enough).
  for (const [what, t, strict] of labelsOf(ex)) {
    if (typeof t !== 'string' || !t.trim()) continue;
    // Not printed at all: units, the first column's heading, or the heading of a table's only period (lesson writer decides).
    if (t === 'n/a' && (what === 'units' || what === 'row_label' || (what === 'periods[0]' && len(s.periods) === 1))) { if (what !== 'units') F.push(what.replace('[0]', '') + '_na'); continue; }
    const how = onPage(t, page);
    if (!how || (strict && how === 'words')) E.push(`${what} 在第 ${q.page} 页的文字里找不到（或词序不对）：“${t}”（从该页 .txt 照抄）`);
    else if (strict && how === 'case') E.push(`${what} 的大小写与原文不同：“${t}”（照抄）`);
    else if (what === 'title' && how === 'order') F.push('title_wrapped');
  }
  // 5. For whoever writes the lesson: what check_shelf will say about the labels against the whole report text.
  const pe = [];
  try { C.checkExhibitsPrinted([Object.assign({}, ex, {number: q.printed})], fs.readFileSync(path.join(PRIV, q.txt), 'utf8'), (code, m) => pe.push(m)); } catch (e) { pe.push(e.message); }
  if (pe.length) F.push('lesson_printed:' + pe.length);
  if (!/^Exhibit /.test(q.number)) F.push('number_format');
  const verified = !E.length && !imageOnly;
  return {values: {total: vals.length, in_text: vals.length - miss.length}, patterns, scored, verified, candidate: verified && scored.length >= 2 && 'source' in s && s.units !== 'n/a'};
}
function checkItem(id, qm) {
  const q = qm.get(id), f = itemFile(id), E = [], F = [], W = [], out = {item: id, status: 'fail', errors: E, flags: F, warnings: W};
  if (!q) { E.push('不在队列里'); return out; }
  if (!fs.existsSync(f)) { E.push('条目文件不见了'); return out; }
  let it; try { it = rd(f); } catch (e) { E.push('条目文件不是合法 JSON：' + e.message); return out; }
  for (const k of ['item', 'report', 'page', 'number', 'printed', 'caption']) if (JSON.stringify(it[k]) !== JSON.stringify(q[k])) E.push(`不要改固定字段 ${k}`);
  const x = it.fill && typeof it.fill === 'object' && !Array.isArray(it.fill) ? it.fill : (E.push('fill 不见了'), {});
  const lim = checkFill(x, E);
  let r = null;
  if (x.decision === 'spec' && SUPPORTED.has(x.type) && x.spec && typeof x.spec === 'object' && !Array.isArray(x.spec)) r = checkSpec(q, x, E, F, W);
  // When was this fill written? The file's mtime the first time the checker sees this fill (later checks rewrite the file).
  const sha = shaOf(x), prev = it.check || {};
  const filledMs = prev.fill_sha === sha && Number.isFinite(prev.filled_ms) ? prev.filled_ms : fs.statSync(f).mtimeMs;
  Object.assign(out, {status: E.length ? 'fail' : 'pass', decision: x.decision, type: x.type, skip: x.skip_reason || null, lim, filled_ms: filledMs}, r || {});
  it.check = {status: out.status, at: iso(), filled_at: iso(filledMs), filled_ms: filledMs, fill_sha: sha, errors: E, flags: F, values: r ? r.values : null, patterns: r ? r.patterns : [], scored: r ? r.scored : [], verified: !!(r && r.verified), candidate: !!(r && r.candidate)};
  wr(f, it);
  return out;
}
function tally(res) {
  const ok = res.filter(r => r.status === 'pass');
  return {items: res.length, pass: ok.length, spec: ok.filter(r => r.decision === 'spec').length, verified: ok.filter(r => r.verified).length, candidate: ok.filter(r => r.candidate).length,
    skip: ok.filter(r => r.decision === 'skip').length, reasons: count(ok, r => r.skip || undefined), types: count(ok, r => r.type),
    values: ok.reduce((a, r) => (r.values ? [a[0] + r.values.in_text, a[1] + r.values.total] : a), [0, 0]),
    patterns: count(ok.flatMap(r => r.patterns || []), p => p), flags: count(ok.flatMap(r => (r.flags || []).map(fl => fl.split(':')[0])), p => p)};
}
const fmtMap = m => top(m).map(([k, v]) => `${k} ${v}`).join('、') || '无';
function check(o) {
  const prog = loadProgress(), qm = new Map(loadQueue().map(q => [q.item, q]));
  let ids, b = null;
  if (o.item) ids = [String(o.item)];
  else {
    if (!prog.open) die('没有打开的批次：运行 node scripts/exhibits/census.cjs next');
    b = rd(batchFile(prog.open));
    if (b.passed_at) { console.log(`✓ ${b.id} 已通过：运行 node scripts/exhibits/census.cjs next`); return; }
    ids = b.items;
  }
  const res = ids.map(id => checkItem(id, qm)), fails = res.filter(r => r.status !== 'pass'), s = tally(res);
  for (const r of res) {
    if (r.status === 'pass' && !(r.warnings || []).length) continue;
    console.log(`${r.status === 'pass' ? '⚠' : '✗'} ${rel(itemFile(r.item))}`);
    r.errors.slice(0, 8).forEach(e => console.log('   - ' + e));
    if (r.errors.length > 8) console.log(`   - ……另有 ${r.errors.length - 8} 条`);
    (r.warnings || []).forEach(w => console.log('   ⚠ ' + w));
  }
  if (b) {
    // Five or more fills written within one second look like a script filling items without looking (sticky once seen).
    const t = res.filter(r => r.decision != null && !(r.skip === 'blocked' && r.type === 'other')).map(r => r.filled_ms).filter(Number.isFinite).sort((p, q) => p - q);   // untouched stubs were all written by next at once
    const burst = t.some((v, i) => i + 4 < t.length && t[i + 4] - v < 1000);
    Object.assign(b, {checks: (b.checks || 0) + 1, last_check: iso(), failing: fails.length, bulk_write: !!(b.bulk_write || burst)});
    if (!fails.length) {
      Object.assign(b, {passed_at: iso(), minutes: Math.round((Date.now() - Date.parse(b.created_at)) / 6000) / 10, summary: s});
      fs.mkdirSync(SELF, {recursive: true});
      fs.writeFileSync(path.join(SELF, b.id + '.txt'), [`G-018 ${b.id} 自查（脚本生成，只有计数）`, `通过：${local()}；用时 ${b.minutes} 分钟；检查 ${b.checks} 次`,
        `条目 ${s.items}：录数 ${s.spec}（核实 ${s.verified}）、跳过 ${s.skip}；候选 ${s.candidate}`, `类型：${fmtMap(s.types)}`, `跳过原因：${fmtMap(s.reasons)}`,
        `数值在文字层：${s.values[0]}/${s.values[1]}`, `题型：${fmtMap(s.patterns)}`, `标记：${fmtMap(s.flags)}`, `批量写入：${b.bulk_write ? '是（5 个以上条目在 1 秒内写入；验收时重点抽查）' : '否'}`, ''].join('\n'));
    }
    wr(batchFile(b.id), b);
    const prog2 = loadProgress(); prog2.updated_at = iso(); wr(PROGRESS, prog2);
  }
  writeProgressMd();
  console.log(`${fails.length ? '✗' : '✓'} ${b ? b.id : ids[0]}：通过 ${s.pass}/${s.items} · 录数 ${s.spec}（核实 ${s.verified}）· 跳过 ${s.skip} · 候选 ${s.candidate}${b && b.bulk_write ? ' · ⚠ 这一批有 5 个以上条目在 1 秒内写入：必须逐项看图填写，不得用脚本批量填写；验收时重点抽查这一批' : ''}`);
  if (b && !fails.length) console.log('下一步：node scripts/exhibits/census.cjs next');
  if (fails.length) console.log('改完上面列出的问题，再运行 node scripts/exhibits/census.cjs check');
  process.exitCode = fails.length ? 1 : 0;
}

/* ---------- progress, status, report ---------- */
function snapshot() {
  const queue = loadQueue(), items = loadItems(), prog = loadProgress();
  const rows = queue.map(q => ({q, it: items.get(q.item)})), done = rows.filter(r => isDone(r.it));
  const batches = fs.existsSync(BATCHES) ? fs.readdirSync(BATCHES).filter(f => f.endsWith('.json')).sort().map(f => rd(path.join(BATCHES, f))) : [];
  return {queue, items, prog, rows, done, batches};
}
function progressText(S) {
  const {queue, prog, rows, done, batches} = S, c = r => r.it.check, f = r => r.it.fill;
  const tiers = count(queue, q => q.tier), tiersDone = count(done, r => r.q.tier);
  const passed = batches.filter(b => b.passed_at), mins = passed.map(b => b.minutes).filter(Number.isFinite).sort((a, b) => a - b);
  const open = prog.open ? batches.find(b => b.id === prog.open) : null;
  const spec = done.filter(r => f(r).decision === 'spec');
  return [`# G-018 读图素材普查 · 进度（脚本生成，不要手改）`, '', `更新：${local()}（本机时间）`, '',
    `- 队列 ${n0(queue.length)} 项；完成 ${n0(done.length)} 项（${pct(done.length, queue.length)}）；批次 ${batches.length} 个${open ? `，当前 ${open.id}${open.passed_at ? '（已通过）' : `（未通过${open.failing ? `，${open.failing} 项待改` : ''}）`}` : ''}`,
    `- 按档完成：${Object.keys(tiers).sort().map(k => `第 ${k} 档 ${n0(tiersDone[k] || 0)}/${n0(tiers[k])}`).join(' · ')}`,
    `- 录数 ${n0(spec.length)} 项（核实 ${n0(done.filter(r => c(r).verified).length)}）；跳过 ${n0(done.length - spec.length)} 项；候选 ${n0(done.filter(r => c(r).candidate).length)} 项（核实、印了来源、计分题型 ≥ 2）`,
    `- 类型：${fmtMap(count(done, r => f(r).type))}`, `- 跳过原因：${fmtMap(count(done, r => f(r).skip_reason || undefined))}`,
    `- 每批用时中位数 ${mins.length ? mins[Math.floor(mins.length / 2)] : '–'} 分钟；批量写入告警 ${batches.filter(b => b.bulk_write).length} 批`, '',
    '续跑：node scripts/exhibits/census.cjs status → 有未通过的批次就先 check 并改完；否则 next。', ''].join('\n');
}
function writeProgressMd() { try { fs.writeFileSync(at('progress.md'), progressText(snapshot())); } catch (e) { console.log('⚠ progress.md 没写成：' + e.message); } }
function status() {
  const S = snapshot(), t = progressText(S);
  fs.writeFileSync(at('progress.md'), t);
  notice();
  console.log(t.split('\n').filter(l => l && !l.startsWith('#')).join('\n'));
  const open = S.prog.open && S.batches.find(b => b.id === S.prog.open);
  console.log(open && !open.passed_at ? `下一步：node scripts/exhibits/census.cjs check（${open.id} 还没通过）` : S.done.length === S.queue.length ? '下一步：node scripts/exhibits/census.cjs report' : '下一步：node scripts/exhibits/census.cjs next');
}
const FLAG_ZH = {no_source: '图下没印来源行', units_na: '没印单位', image_only: '有数只印在图上、文字层没有', title_wrapped: '标题在文字层里断成几段（写课时按词核对）',
  lesson_printed: '按整份报告核对时 check_shelf 会报的标签数', number_format: '图号不是 Exhibit（Figure / Table / Chart），课程检查器暂只认 Exhibit', long: '有文字超过课程检查器的词数上限', labels: '类别或行名过长或重复'};
const short = (s, n) => { const w = String(s).split(/\s+/); return w.slice(0, n).join(' ') + (w.length > n ? ' …' : ''); };
function report() {
  const {queue, done, batches} = snapshot(), f = r => r.it.fill, c = r => r.it.check, sp = r => f(r).decision === 'spec';
  const L = ['# G-018 读图素材普查 · 汇总（脚本生成）', '', `生成：${local()}。完成 ${n0(done.length)}/${n0(queue.length)} 项（${pct(done.length, queue.length)}）。数字都由 census.cjs 从条目文件算出；条目在 items/，录好的图表在各条目的 fill.spec。图题只列前 8 个词。`, '',
    '## 1. 类型分布', '', '| 类型 | 条目 | 占比 | 数字全印 | 录数 | 核实 |', '|---|---:|---:|---:|---:|---:|'];
  for (const [t, n] of top(count(done, r => f(r).type))) { const rs = done.filter(r => f(r).type === t); L.push(`| ${t} | ${n0(n)} | ${pct(n, done.length)} | ${n0(rs.filter(r => f(r).labels === 'all').length)} | ${n0(rs.filter(sp).length)} | ${n0(rs.filter(r => c(r).verified).length)} |`); }
  L.push('', `横轴或类别是时间的：${fmtMap(count(done.filter(r => f(r).x_is_time === true), r => f(r).type))}。`, '', '## 2. 跳过原因', '', ...top(count(done, r => f(r).skip_reason || undefined)).map(([k, v]) => `- ${k}：${n0(v)}`), '',
    '## 3. 按机构', '', '| 机构 | D-014 优先 | 条目 | 录数 | 核实 | 候选 |', '|---|---|---:|---:|---:|---:|');
  for (const [b, n] of top(count(done, r => r.q.broker), 20)) { const rs = done.filter(r => r.q.broker === b); L.push(`| ${b} | ${D014.has(b) ? '是' : ''} | ${n0(n)} | ${n0(rs.filter(sp).length)} | ${n0(rs.filter(r => c(r).verified).length)} | ${n0(rs.filter(r => c(r).candidate).length)} |`); }
  const cand = done.filter(r => c(r).candidate).sort((a, b) => a.q.tier - b.q.tier || c(b).scored.length - c(a).scored.length || b.q.date.localeCompare(a.q.date));
  L.push('', `## 4. 候选（${n0(cand.length)} 项：核实、印了来源、计分题型 ≥ 2；按档、题型数、日期排序，列前 100）`, '', '| 条目 | 档 | 机构 | 日期 | 页 | 图号 | 类型 | 图题（前 8 词） | 题型 | 标记 |', '|---|---:|---|---|---:|---|---|---|---|---|');
  for (const r of cand.slice(0, 100)) L.push(`| ${r.q.item} | ${r.q.tier} | ${r.q.broker} | ${r.q.date} | ${r.q.page} | ${r.q.printed} | ${f(r).type} | ${short(f(r).spec.title, 8).replace(/\|/g, '/')} | ${c(r).patterns.join(' ')} | ${[...new Set(c(r).flags.map(x => x.split(':')[0]))].filter(x => x !== 'title_wrapped').join(' ')} |`);
  const byRep = {}; for (const r of cand) (byRep[r.q.report] = byRep[r.q.report] || []).push(r);
  const pairs = Object.entries(byRep).filter(([, v]) => v.length >= 2).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  L.push('', `## 5. 同一份报告里有 2 个以上候选（${pairs.length} 份，可做成一课两图）`, '', ...pairs.slice(0, 40).map(([k, v]) => `- ${k}（${v[0].q.broker} ${v[0].q.date}）：${v.map(r => `${r.q.printed}（${f(r).type}；${c(r).patterns.join(' ')}）`).join('；')}`), '');
  const inc = done.filter(r => f(r).skip_reason === 'printed_inconsistent');
  L.push(`## 6. 印出的数字自己对不上（${inc.length} 项，可留作“四舍五入”或“正文与图对照”的素材）`, '', ...inc.slice(0, 40).map(r => `- ${r.q.item}（${r.q.broker} ${r.q.date} 第 ${r.q.page} 页 ${r.q.printed}）：${f(r).note_zh}`), '',
    '## 7. 写课前要处理的标记（只计录数的条目）', '', ...top(count(done.filter(sp).flatMap(r => [...new Set((c(r).flags || []).map(x => x.split(':')[0]))]), x => x)).map(([k, v]) => `- ${k}：${n0(v)}（${FLAG_ZH[k] || ''}）`), '');
  const passed = batches.filter(b => b.passed_at), mins = passed.map(b => b.minutes).filter(Number.isFinite).sort((a, b) => a - b);
  L.push('## 8. 过程', '', `批次 ${batches.length} 个（通过 ${passed.length}）；每批用时中位数 ${mins.length ? mins[Math.floor(mins.length / 2)] : '–'} 分钟；平均每批检查 ${passed.length ? (Math.round(passed.reduce((a, b) => a + (b.checks || 0), 0) / passed.length * 10) / 10) : '–'} 次；批量写入告警 ${batches.filter(b => b.bulk_write).length} 批。`, '');
  fs.writeFileSync(at('summary.md'), L.join('\n'));
  console.log(`✓ ${rel(at('summary.md'))}：完成 ${n0(done.length)}/${n0(queue.length)}，录数 ${n0(done.filter(sp).length)}（核实 ${n0(done.filter(r => c(r).verified).length)}），候选 ${n0(cand.length)}，一课两图 ${pairs.length} 份`);
}

/* ---------- audit (Claude) ---------- */
function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function audit(o) {
  const S = snapshot(), n = parseInt(o.n, 10) || 30, rnd = mulberry32(parseInt(o.seed, 10) || 1);
  const gold = new Map(), add = (src, txt, ex) => { if (txt && ex && ex.number) { const k = txt + '#' + String(ex.number).toLowerCase(); if (!gold.has(k)) gold.set(k, {src, ex}); } };
  const specDir = path.join(PRIV, 'exhibits/specs');
  if (fs.existsSync(specDir)) for (const fl of fs.readdirSync(specDir).filter(x => x.endsWith('.json'))) try { const s = rd(path.join(specDir, fl)); (s.exhibits || []).forEach(ex => add('specs/' + fl, s.report_text, ex)); } catch (e) { /* skip */ }
  for (const dir of ['content/shelf', 'content/private/shelf']) for (const fl of fs.existsSync(path.join(ROOT, dir)) ? fs.readdirSync(path.join(ROOT, dir)).filter(x => x.endsWith('.json')) : []) {
    let data; try { data = rd(path.join(ROOT, dir, fl)); } catch (e) { continue; }
    for (const l of data.lessons || []) if (l && l.doc && Array.isArray(l.doc.exhibits) && l.source) l.doc.exhibits.forEach(ex => add(`${dir}/${fl}#${l.id}`, l.source.report_text, ex));
  }
  console.log(`# G-018 验收抽查（${local()}）\n\n## 已有图表对照（${gold.size} 张）`);
  const byNum = new Map(S.queue.map(q => [q.txt + '#' + q.number.toLowerCase(), q]));
  for (const [k, g] of gold) {
    const q = byNum.get(k), it = q && S.items.get(q.item);
    if (!q) { console.log(`- ${g.ex.number}（${g.src}）：不在队列`); continue; }
    if (!isDone(it)) { console.log(`- ${q.item} ${g.ex.number}：还没做`); continue; }
    if (it.fill.decision !== 'spec') { console.log(`- ${q.item} ${g.ex.number}：跳过（${it.fill.skip_reason}；${it.fill.type}）← 已有课把它录成了 ${g.ex.type}`); continue; }
    const kind = it.fill.type === 'table' ? 'table' : it.fill.type === 'waterfall' ? 'waterfall' : 'bar-line';
    const a = specNumbers(Object.assign({type: kind}, it.fill.spec)), b = specNumbers(g.ex), sa = [...a].sort((x, y) => x - y).join(','), sb = [...b].sort((x, y) => x - y).join(',');
    console.log(`- ${q.item} ${g.ex.number}：类型 ${kind === g.ex.type ? '一致' : `不同（${kind} 对 ${g.ex.type}）`}；数值 ${a.length}/${b.length} 个，${sa === sb ? (a.join(',') === b.join(',') ? '完全一致' : '一致（顺序不同）') : '不一致'}；标题 ${it.fill.spec.title === g.ex.title ? '一致' : '不同'}`);
  }
  const done = S.done, pick = (arr, k) => { const a = [...arr], out = []; while (a.length && out.length < k) out.push(a.splice(Math.floor(rnd() * a.length), 1)[0]); return out; };
  const strata = [['录数', done.filter(r => r.it.fill.decision === 'spec')], ['支持的类型却跳过', done.filter(r => r.it.fill.decision === 'skip' && SUPPORTED.has(r.it.fill.type))], ['其他跳过', done.filter(r => r.it.fill.decision === 'skip' && !SUPPORTED.has(r.it.fill.type))]];
  for (const [name, arr] of strata) {
    console.log(`\n## 抽样：${name}（${arr.length} 项里抽 ${Math.min(arr.length, Math.ceil(n / 3))} 项，看图核对）`);
    for (const r of pick(arr, Math.ceil(n / 3))) console.log(`- ${r.q.item} · ${r.it.image} · ${r.it.fill.type}/${r.it.fill.labels}/${r.it.fill.decision}${r.it.fill.skip_reason ? '/' + r.it.fill.skip_reason : ''} · ${r.q.printed}`);
  }
  const uniform = S.batches.filter(b => { const fs_ = b.items.map(id => S.items.get(id)).filter(isDone).map(it => JSON.stringify([it.fill.type, it.fill.labels, it.fill.decision, it.fill.skip_reason])); if (fs_.length < 10) return false; const m = top(count(fs_, x => x), 1)[0]; return m && m[1] / fs_.length >= 0.9; });
  console.log(`\n## 过程\n- 批次 ${S.batches.length}；批量写入告警 ${S.batches.filter(b => b.bulk_write).length} 批；九成以上条目填得一模一样的批 ${uniform.length} 个${uniform.length ? `（${uniform.slice(0, 10).map(b => b.id).join('、')}）` : ''}`);
}

function reopen(o) {
  const ids = process.argv.slice(3).filter(a => !a.startsWith('--') && a !== o.reason), reason = typeof o.reason === 'string' ? o.reason : '';
  if (!ids.length || !reason) die('用法：census.cjs reopen <id…> --reason <原因>');
  const prog = loadProgress(), open = prog.open && fs.existsSync(batchFile(prog.open)) ? rd(batchFile(prog.open)) : null;
  for (const id of ids) {
    const f = itemFile(id);
    if (!fs.existsSync(f)) { console.log(`✗ ${id}：没有条目文件`); continue; }
    if (open && !open.passed_at && open.items.includes(id)) { console.log(`✗ ${id}：在未通过的批次 ${open.id} 里，不能重开`); continue; }
    const it = rd(f);
    if (!isDone(it)) { console.log(`✗ ${id}：还没完成，不用重开`); continue; }
    it.reopened = {at: iso(), by: 'Claude', reason, previous_fill: it.fill, previous_check: {status: it.check.status, at: it.check.at, batch: it.batch}};
    it.fill = stub({}, '').fill;
    it.check = null;
    wr(f, it);
    console.log(`✓ ${id}：已重开（${reason}）`);
  }
  writeProgressMd();
}
function main() {
  const [cmd, ...rest] = process.argv.slice(2), o = args(rest);
  const run = {queue: buildQueue, next, check, status, report, audit, reopen}[cmd];
  if (run) return run(o);
  console.log(fs.readFileSync(__filename, 'utf8').split('\n').filter(l => l.startsWith('//   node')).map(l => l.slice(5)).join('\n'));
  process.exitCode = cmd ? 2 : 0;
}
main();
