#!/usr/bin/env node
'use strict';
// Z-005: build content/private/build/hub/ — one index table and one page per entity with
// lessons or view rows. Reads links_v1.json plus the raw sources it points at; writes only
// inside content/private/build/hub/. English first, Chinese inside "Need Chinese?" details.
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const INDEX = path.join(ROOT, 'content/private/index/links_v1.json');
const ENTITIES = path.join(ROOT, 'content/private/views/entities.json');
const ROWS_DIR = path.join(ROOT, 'content/private/views/rows');
const PAIRS_DIR = path.join(ROOT, 'content/private/views/pairs');
const OUT_DIR = path.join(ROOT, 'content/private/build/hub');
const ZHIRUN_FILE_ROOT = 'file:///Volumes/NAMEZY/智润/';

const FOOTER = 'Internal only · includes paid-course notes (R0z) · not investment advice.';
// The 8-word anchor keeps the timeline scannable; full anchors live in the pair section.
const eightWords = (anchor) => String(anchor || '').trim().split(/\s+/).slice(0, 8).join(' ');
const minutes = (s) => (s == null ? '' : `${Math.round(s / 60)} min`);
const clock = (ms) => {
  const sec = Math.floor(ms / 1000);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};
const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fileUrl = (videoRel, tMs) =>
  ZHIRUN_FILE_ROOT + encodeURI(videoRel).replace(/#/g, '%23') + '#t=' + Math.floor(tMs / 1000);

const KIND_LABELS = {
  company: 'company results', official: 'official text', guide: 'research guide',
  close_reading: 'close reading', trap_lesson: 'trap lesson', exhibit: 'exhibit lesson',
};

const CSS = `
    /* C-012 · design system v1 (copied from scripts/templates/pilot_index.html) */
    :root {
      --paper: #f3f5f7; --sheet: #ffffff; --ink: #17202a; --muted: #5a6673; --line: #d5dbe1; --control: #7d8a97;
      --macro: #1d4f7a; --macro-tint: #e3edf6; --company: #6b2d5c; --company-tint: #f3e6ef; --mark: #fbefc7; --mark-line: #a27a0e;
      --accent: var(--macro); --focus: #c58a1a;
      --sans: "Public Sans", system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
      --serif: Literata, "Iowan Old Style", Georgia, "Songti SC", serif;
      --mono: "IBM Plex Mono", ui-monospace, "SFMono-Regular", Menlo, monospace;
    }
    * { box-sizing: border-box; }
    body { font: 16px/1.6 var(--sans); background: var(--paper); color: var(--ink); margin: 0; }
    .bar { position: sticky; top: 0; z-index: 2; display: flex; gap: 18px; align-items: baseline;
           padding: 10px 20px; background: var(--sheet); border-bottom: 1px solid var(--line); }
    .bar .brand { font-weight: 700; letter-spacing: .02em; }
    .bar a { color: var(--ink); }
    main { max-width: 960px; margin: 0 auto; padding: 26px 20px 70px; }
    h1 { font-size: clamp(26px, 4.6vw, 38px); font-weight: 700; letter-spacing: -.02em; line-height: 1.15; margin: .2em 0; }
    h2 { font-size: 18px; font-weight: 700; letter-spacing: 0; margin: 2.4em 0 .7em;
         border-bottom: 1px solid var(--line); padding-bottom: 6px; }
    .kicker { margin: 0 0 10px; font: 500 13px/1.4 var(--mono); letter-spacing: .04em;
              color: var(--muted); text-transform: uppercase; }
    .lead { color: var(--muted); max-width: 62ch; }
    a { color: var(--macro); }
    .tag { display: inline-block; padding: 0 8px; border: 1px solid var(--line); border-radius: 999px;
           font: 500 12px/1.7 var(--mono); color: var(--muted); white-space: nowrap; }
    .tag.internal { color: var(--mark-line); border-color: var(--mark-line); }
    section { margin-top: 2em; }
    ul.rows, ol.rows { list-style: none; margin: 0; padding: 0; }
    .row { background: var(--sheet); border: 1px solid var(--line); border-radius: 8px;
           padding: 10px 14px; margin-bottom: 8px; }
    .row .meta { font-family: var(--mono); font-size: 13px; color: var(--muted); }
    .row .title { font-weight: 600; }
    .draft { opacity: .55; }
    .pol { font: 500 12px/1.7 var(--mono); }
    .pol-tailwind, .rel-agree { color: var(--macro); }
    .pol-headwind, .rel-disagree { color: var(--company); }
    .pol-two_edges, .rel-partial { color: var(--mark-line); }
    .pol-neutral, .pol-easing, .pol-manageable { color: var(--muted); }
    .anchor { font-family: var(--serif); font-style: italic; }
    .claim { font-family: var(--sans); }
    table { border-collapse: collapse; width: 100%; background: var(--sheet); }
    th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--line); vertical-align: top; }
    th { font: 500 13px/1.4 var(--mono); letter-spacing: .04em; text-transform: uppercase; color: var(--muted); }
    td.n { font-family: var(--mono); text-align: right; white-space: nowrap; }
    .table-wrap { overflow-x: auto; }
    .tl { display: grid; grid-template-columns: 92px 1fr; gap: 6px 14px; }
    .tl .when { font: 500 13px/1.7 var(--mono); color: var(--muted); }
    .tl .what::before { content: ""; display: inline-block; width: 9px; height: 9px; margin-right: 8px; }
    .tl .bank .what::before { background: var(--company); }
    .tl .view .what::before { background: var(--macro); border-radius: 50%; }
    .pair ul.banklist { list-style: none; margin: 6px 0 0; padding: 0; }
    .pair ul.banklist li { padding: 3px 0; border-bottom: 1px dashed var(--line); font-size: 14px; }
    .pair ul.banklist li:last-child { border-bottom: 0; }
    .pair .task { margin: 4px 0 0; color: var(--muted); font-size: 14px; }
    details.zh { margin: 6px 0; }
    details.zh summary { cursor: pointer; color: var(--muted); font-family: var(--mono); font-size: 13px; }
    footer { border-top: 1px solid var(--line); background: var(--sheet); padding: 14px 20px;
             font-family: var(--mono); font-size: 13px; color: var(--muted); }
    .legend { font: 500 13px/1.6 var(--mono); color: var(--muted); margin: 0 0 10px; }
    @media (max-width: 480px) {
      main { padding: 18px 12px 60px; }
      .tl { grid-template-columns: 1fr; }
      .tl .when { order: 2; }
      th, td { padding: 6px; font-size: 14px; }
    }`;

function pageShell(body, title) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(title)}</title>
<style>${CSS}</style>
</head>
<body>
${body}
<footer>${FOOTER}</footer>
</body>
</html>
`;
}

function lessonsSection(entity) {
  if (!entity.lessons.length) return '';
  const items = entity.lessons.map((l) => {
    const label = KIND_LABELS[l.order === 3 ? 'exhibit' : l.kind] || l.kind || 'lesson';
    const traps = l.traps.length ? ` <span class="tag">${esc(l.traps.join(' '))}</span>` : '';
    const channel = l.channel === 'public' ? '' : ' <span class="tag internal">internal</span>';
    const link = l.page ? `<a href="${esc(l.page)}#${esc(l.id)}">${esc(l.title)}</a>` : esc(l.title);
    return `<li class="row"><span class="title">${link}</span> <span class="tag">${esc(label)}</span>${channel}${traps}</li>`;
  }).join('\n');
  return `<section id="lessons">
<h2>Lessons</h2>
<ul class="rows">${items}</ul>
<details class="zh"><summary>Need Chinese?</summary><p>按学习顺序：公司披露/官方文本 → 研报导读 → 原文精读 → 读图 → 误读点。internal 为内部课，未公开。</p></details>
</section>`;
}

function timelineSection(entity, bankRows, viewRows) {
  if (!bankRows.length && !viewRows.length) return '';
  const points = [
    ...bankRows.map((r) => ({
      kind: 'bank', date: r.date || '', html:
        `<span class="meta">${esc(r.broker)}</span> <span class="pol pol-${esc(r.polarity)}">${esc(r.polarity)}</span>
         <span class="anchor">“${esc(eightWords(r.anchor))}”</span>`,
    })),
    ...viewRows.map((r) => ({
      kind: 'view', date: (r.recorded_at && r.recorded_at.not_before) || '—', draft: r.status !== 'verified', html:
        `<span class="pol pol-${esc(r.polarity)}">${esc(r.polarity)}</span> <span class="claim">${esc(r.claim_zh)}</span>`,
    })),
  ].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const items = points.map((p) =>
    `<li class="row ${p.kind}${p.draft ? ' draft' : ''}"><div class="tl"><span class="when">${esc(p.date)}</span><span class="what">${p.html}${p.draft ? ' <span class="tag">待核</span>' : ''}</span></div></li>`
  ).join('\n');
  return `<section id="timeline">
<h2>Timeline</h2>
<p class="legend">■ bank factor row · ● lecture view · most recent first</p>
<ol class="rows">${items}</ol>
<details class="zh"><summary>Need Chinese?</summary><p>■ 是研报因素行（日期、机构、方向、英文锚句前 8 词）；● 是讲座买方判断（录制不早于日期、方向、中文转述）。灰色为草稿，待核对。</p></details>
</section>`;
}

function pairsSection(entity, pairData, rowById, videoRelById) {
  const pairs = (pairData && pairData.pairs) || [];
  if (!pairs.length) return `<section id="pairs"><h2>Buy-side vs bank</h2><p class="lead">No pairs yet.</p></section>`;
  // Group by view row, mirroring pairs/<entity>.md (top 6 bank rows per view).
  const byView = new Map();
  for (const p of pairs) {
    if (!byView.has(p.view_id)) byView.set(p.view_id, []);
    byView.get(p.view_id).push(p);
  }
  const groups = [...byView.entries()].map(([viewId, list]) => {
    const row = rowById[viewId] || {};
    const video = videoRelById[row.video_id];
    const timeLink = video
      ? `<a href="${esc(fileUrl(video, row.t_start_ms || 0))}">video ${esc(clock(row.t_start_ms || 0))}</a>`
      : '';
    const bankItems = list.map((p) => {
      const bank = p.bank || {};
      const pageBit = bank.page != null ? `page ${esc(bank.page)}` : 'no page recorded';
      return `<li><span class="rel-${esc(p.relation)}">${esc(p.relation)}</span>
<span class="meta">${esc(bank.date || '')} · ${esc(bank.broker || '')}${p.peer ? ' · peer' : ''} · ${pageBit}</span>
<span class="anchor">“${esc(bank.anchor || '')}”</span></li>`;
    }).join('\n');
    return `<li class="row pair">
<div class="title">${esc(row.claim_zh || viewId)} <span class="meta">${timeLink}</span></div>
<ul class="banklist">${bankItems}</ul>
<p class="task">Open ${esc(list[0].bank && list[0].bank.page != null ? `the bank note on page ${list[0].bank.page}` : 'the bank note')}. Does it support the buy-side claim? Find the sentence.</p>
</li>`;
  }).join('\n');
  return `<section id="pairs">
<h2>Buy-side vs bank</h2>
<p class="legend">${byView.size} views paired · ${pairs.length} bank rows · top 6 per view, as in pairs/${esc(entity.id)}.md</p>
<ol class="rows">${groups}</ol>
<details class="zh"><summary>Need Chinese?</summary><p>买方判断 × 研报因素行配对。agree 方向一致，disagree 相反，partial 部分一致；peer 为同业研报。</p></details>
</section>`;
}

function reportsSection(entity) {
  const r = entity.reports;
  const brokers = r.brokers.length
    ? r.brokers.map(([b, n]) => `${esc(b)} ${n}`).join(', ') : 'none recorded';
  return `<section id="reports">
<h2>Reports &amp; exhibits</h2>
<p>${r.count} bank reports in the library (${r.readable_text} with a readable text layer),
${r.earliest ? `${esc(r.earliest)} to ${esc(r.latest)}` : 'no dates recorded'}.</p>
<p>Top brokers: ${brokers}.</p>
<p>Exhibit census: ${entity.exhibits.surveyed} surveyed, ${entity.exhibits.recorded} with recorded numbers.</p>
<details class="zh"><summary>Need Chinese?</summary><p>研报库内该公司的报告份数、机构分布与日期范围；读图普查已覆盖与已录数的图表数。</p></details>
</section>`;
}

function lecturesSection(entity) {
  if (!entity.zhirun.length) return '';
  const items = entity.zhirun.map((z) => {
    const done = z.transcribed ? 'transcript ✓' : 'transcript pending';
    return `<li class="row"><span class="title">${esc(z.id)}</span> <span class="meta">${esc(minutes(z.duration_s))} · ${done}</span><div>${esc(z.title)}</div></li>`;
  }).join('\n');
  return `<section id="lectures">
<h2>Lectures</h2>
<ul class="rows">${items}</ul>
<details class="zh"><summary>Need Chinese?</summary><p>智润讲座清单与转写状态。</p></details>
</section>`;
}

function buildEntityPage(entity, bankRows, viewRows, pairData, rowById, videoRelById) {
  const name = entity.names_en[0] || entity.id;
  const zhNames = entity.names_zh.length ? entity.names_zh.join('、') : entity.id;
  const body = `<header class="bar"><span class="brand"><a href="index.html">Hub</a></span><span>${esc(entity.id)}</span></header>
<main>
<p class="kicker">${esc(entity.type)} · ${esc(entity.sector || '')}</p>
<h1>${esc(name)}</h1>
<p class="lead">Everything this project holds on ${esc(name)}: lessons, the bank factor timeline,
the lecture views paired against bank notes, and coverage of the report library.</p>
<details class="zh"><summary>Need Chinese?</summary><p>${esc(zhNames)}。本页汇总课程、研报因素时间线、买方判断与研报的配对、研报库覆盖和讲座转写状态。</p></details>
${lessonsSection(entity)}
${timelineSection(entity, bankRows, viewRows)}
${pairsSection(entity, pairData, rowById, videoRelById)}
${reportsSection(entity)}
${lecturesSection(entity)}
</main>`;
  return pageShell(body, `${name} (${entity.id}) · internal hub`);
}

function buildIndexPage(entities) {
  const sorted = [...entities].sort((a, b) => {
    const rank = (e) => (e.lessons.length || e.views.rows ? 0 : 1);
    return rank(a) - rank(b) || a.id.localeCompare(b.id);
  });
  const rowsHtml = sorted.map((e) => {
    const hasPage = e.lessons.length || e.views.rows || e.pairs.count || e.series.some((s) => s.factor_rows > 0);
    const name = e.names_en[0] || e.id;
    const label = hasPage ? `<a href="${esc(e.id)}.html">${esc(name)}</a>` : esc(name);
    return `<tr><td>${label} <span class="meta">${esc(e.id)}</span></td>
<td class="n">${e.lessons.length}</td><td class="n">${e.reports.count}</td>
<td class="n">${e.views.rows}</td><td class="n">${e.pairs.count}</td><td class="n">${e.zhirun.length}</td></tr>`;
  }).join('\n');
  const body = `<header class="bar"><span class="brand">Hub</span></header>
<main>
<p class="kicker">internal · what we hold, by company</p>
<h1>Company hub</h1>
<p class="lead">One row per entity in the project: lessons built, bank reports held, lecture views
extracted, pairs produced and lectures collected. Entities with lessons or views have their own page.</p>
<details class="zh"><summary>Need Chinese?</summary><p>按公司汇总本项目的家底：课程、研报、买方判断行、配对与讲座视频。有课程或判断行的实体有单独页面。</p></details>
<div class="table-wrap">
<table>
<thead><tr><th>Entity</th><th>Lessons</th><th>Reports</th><th>Views</th><th>Pairs</th><th>Lectures</th></tr></thead>
<tbody>${rowsHtml}</tbody>
</table>
</div>
</main>`;
  return pageShell(body, 'Company hub · internal');
}

function main() {
  const index = JSON.parse(fs.readFileSync(INDEX, 'utf8'));
  const entitiesById = Object.fromEntries(
    JSON.parse(fs.readFileSync(ENTITIES, 'utf8')).entities.map((e) => [e.id, e]));

  // View rows across all videos, for the timeline and the pair display.
  const rowById = {};
  const rowsByEntity = {};
  for (const f of fs.readdirSync(ROWS_DIR).filter((x) => x.endsWith('.json'))) {
    const data = JSON.parse(fs.readFileSync(path.join(ROWS_DIR, f), 'utf8'));
    for (const row of data.rows || []) {
      row.recorded_at = data.recorded_at;
      rowById[row.id] = row;
      (rowsByEntity[row.entity] = rowsByEntity[row.entity] || []).push(row);
    }
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const pages = [];
  for (const entity of index.entities) {
    // Pages exist for entities the project can already show something for: lessons, view rows,
    // pairs, or bank factor rows. Entities with nothing yet stay as index-table rows only.
    const hasFactorRows = entity.series.some((s) => s.factor_rows > 0);
    if (!entity.lessons.length && !entity.views.rows && !entity.pairs.count && !hasFactorRows) continue;
    const meta = entitiesById[entity.id] || {};
    const bankRows = (meta.factor_files || []).flatMap((f) => {
      const p = path.join(ROOT, f);
      return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')).factors || [] : [];
    });
    const viewRows = rowsByEntity[entity.id] || [];
    const pairFile = path.join(PAIRS_DIR, `${entity.id}.json`);
    const pairData = fs.existsSync(pairFile) ? JSON.parse(fs.readFileSync(pairFile, 'utf8')) : null;
    const videoRelById = Object.fromEntries(entity.zhirun.map((z) => [z.id, z.video_rel]));
    const html = buildEntityPage(entity, bankRows, viewRows, pairData, rowById, videoRelById);
    const out = path.join(OUT_DIR, `${entity.id}.html`);
    fs.writeFileSync(out, html);
    pages.push({ id: entity.id, out: path.relative(ROOT, out), bytes: html.length });
  }
  const indexPath = path.join(OUT_DIR, 'index.html');
  fs.writeFileSync(indexPath, buildIndexPage(index.entities));
  console.log(`hub: ${pages.length + 1} pages -> content/private/build/hub/ (index + ${pages.length} entities)`);
  for (const p of pages) console.log(`  ${p.out} (${p.bytes} bytes)`);
}

main();
