#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const C = require('./check_cards.cjs');
const R = require('./render_cards.cjs');
const SNAPSHOT = require('./tokens.json');
const INPUT = path.join(C.ROOT, 'docs/curriculum/traps.md');
const OUTPUT = path.join(C.ROOT, 'content/private/posters/traps');
const HEADERS = ['编号', '英文名', '中文名', '检查问题', '常见信号词', '现有课程'];
const KEYS = ['id', 'en', 'zh', 'question', 'signals'];

function parseTraps(markdown) {
  if (typeof markdown !== 'string') throw Error('误读表解析失败：输入必须是 Markdown 字符串');
  const rows = [];
  let inTable = false, separator = false, tables = 0;
  const fail = (line, message) => { throw Error(`误读表解析失败（第 ${line} 行）：${message}`); };
  for (const [index, raw] of markdown.split(/\r?\n/).entries()) {
    const line = raw.trim(), n = index + 1;
    if (!line.startsWith('|')) {
      if (separator) fail(n, '缺少表头分隔行');
      inTable = false;
      continue;
    }
    if (!line.endsWith('|')) fail(n, '表格行必须以 | 结束');
    const cells = line.slice(1, -1).split(/(?<!\\)\|/).map(cell => cell.trim().replace(/\\\|/g, '|'));
    if (cells[0] === '编号') {
      if (separator) fail(n, '缺少表头分隔行');
      if (JSON.stringify(cells) !== JSON.stringify(HEADERS)) fail(n, '表头必须为 编号、英文名、中文名、检查问题、常见信号词、现有课程');
      inTable = true; separator = true; tables++;
      continue;
    }
    if (!inTable) {
      if (/^T\d/.test(cells[0])) fail(n, '误读行前缺少表头');
      continue;
    }
    if (separator) {
      if (cells.length !== HEADERS.length || !cells.every(cell => /^:?-{3,}:?$/.test(cell))) fail(n, '表头分隔行格式错误');
      separator = false;
      continue;
    }
    if (cells.length !== HEADERS.length) fail(n, `必须为 ${HEADERS.length} 列，实际 ${cells.length} 列`);
    if (!/^T(?:0[1-9]|1\d|20)$/.test(cells[0])) fail(n, `非法编号 ${cells[0]}`);
    for (let i = 0; i < KEYS.length; i++) if (!cells[i]) fail(n, `${HEADERS[i]} 不能为空`);
    rows.push(Object.fromEntries(KEYS.map((key, i) => [key, cells[i]])));
  }
  if (separator) throw Error('误读表解析失败：缺少表头分隔行');
  if (!tables || rows.length !== 20) throw Error(`误读表解析失败：必须恰好 20 条，实际 ${rows.length} 条（${tables} 张表）`);
  rows.forEach((row, i) => {
    const expected = `T${String(i + 1).padStart(2, '0')}`;
    if (row.id !== expected) throw Error(`误读表解析失败：第 ${i + 1} 条应为 ${expected}，实际 ${row.id}（编号须唯一、连续、升序）`);
  });
  return rows;
}

function css() {
  return `${R.css()}
body { --family: var(--band); --family-tint: var(--macro-tint); }
.poster-content { padding: 28px 54px 30px; gap: 16px; }
.poster-intro { display: flex; align-items: baseline; justify-content: space-between; gap: 24px; }
.poster-title { font: 600 42px/1.4 var(--card-ui); letter-spacing: 0; }
.poster-action { font-size: 25px; line-height: 1.5; color: var(--ink-muted); }
.trap-grid { flex: 1; min-height: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-template-rows: repeat(5, minmax(0, 1fr)); gap: 16px 20px; }
.trap-entry { min-width: 0; min-height: 0; border-top: 2px solid var(--hairline); padding: 12px 14px; display: flex; flex-direction: column; gap: 6px; }
.trap-heading { display: flex; align-items: baseline; gap: 12px; }
.trap-id { font: 500 23px/1.5 var(--card-mono); color: var(--macro); flex-shrink: 0; }
.trap-name { min-width: 0; font: 600 25px/1.4 var(--card-ui); }
.trap-en { font-size: 23px; line-height: 1.4; }
.trap-question { font-size: 23px; line-height: 1.5; }
.trap-signals { font: 400 20px/1.5 var(--card-mono); color: var(--ink-muted); }
.poster-footer .brand-handle { align-self: flex-end; }
`;
}
function buildHtml(markdown, brand = R.readBrand()) {
  const rows = parseTraps(markdown), handle = R.brandHtml(brand);
  return [0, 1].map(part => {
    const items = rows.slice(part * 10, (part + 1) * 10);
    const stem = `traps-${items[0].id}-${items.at(-1).id}`;
    return {
      html_file: `${stem}.html`, png_file: `${stem}.png`, ids: items.map(row => row.id),
      html: `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=${R.WIDTH}, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="${R.escape(R.CSP)}"><title>误读图谱 · ${part + 1}/2</title><style>${css()}</style></head>
<body><article class="card" data-poster="${part + 1}">
<header class="band">${R.field('fixed.band', `20 种误读 · ${part + 1}/2`, 'p', 'shelf-name')}${R.field('fixed.range', `${items[0].id}–${items.at(-1).id}`, 'span', 'shelf-code')}</header>
<main class="content poster-content"><div class="poster-intro">${R.field('fixed.title', '误读图谱', 'h1', 'poster-title')}${R.field('fixed.action', '读到信号词，先问自己。', 'p', 'poster-action')}</div>
<div class="trap-grid">${items.map(row => `<section class="trap-entry" data-field="traps.${row.id}"><div class="trap-heading">${R.field(`traps.${row.id}.id`, row.id, 'span', 'trap-id')}${R.field(`traps.${row.id}.zh`, row.zh, 'h2', 'trap-name')}</div>${R.field(`traps.${row.id}.en`, row.en, 'p', 'trap-en')}${R.field(`traps.${row.id}.question`, row.question, 'p', 'trap-question')}${R.field(`traps.${row.id}.signals`, row.signals, 'p', 'trap-signals')}</section>`).join('')}</div></main>
<footer class="poster-footer">${handle}${R.field('fixed.disclaimer', R.DISCLAIMER, 'p', 'disclaimer')}</footer>
</article></body></html>`
    };
  });
}
function contactHtml(buffers) {
  if (buffers.length !== 2) throw Error('海报拼图必须恰好 2 张');
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${R.escape(R.CSP)}"><style>*{box-sizing:border-box}html,body{margin:0;width:1242px;height:828px}body{display:grid;grid-template-columns:repeat(2,621px)}img{display:block;width:621px;height:828px}</style></head><body>${buffers.map((buffer, i) => `<img alt="Poster ${i + 1}" src="data:image/png;base64,${buffer.toString('base64')}">`).join('')}</body></html>`;
}
function options(argv) {
  if (argv.length !== 0 && !(argv.length === 2 && argv[0] === '--out' && argv[1] && !argv[1].startsWith('--'))) throw Error('用法：node scripts/cards/render_poster.cjs [--out <dir>]');
  return { input: INPUT, out: path.resolve(argv[1] || OUTPUT) };
}
async function render(argv = process.argv.slice(2)) {
  const opt = options(argv), brand = R.readBrand();
  // Reject malformed tables before writing any output or discovering the browser.
  const files = buildHtml(fs.readFileSync(opt.input, 'utf8'), brand);
  fs.mkdirSync(opt.out, { recursive: true });
  const report = {
    schema: 'traps-poster-render/v1', generated_at: new Date().toISOString(), input: opt.input,
    parsed_count: files.reduce((sum, file) => sum + file.ids.length, 0), ids: files.flatMap(file => file.ids), brand,
    status: 'awaiting_browser', stage: 'html', token_source: SNAPSHOT.source, token_date: SNAPSHOT.copied_at,
    expected_dimensions: { width: R.WIDTH, height: R.HEIGHT }, chrome_path: R.CHROME,
    posters: files.map((file, i) => ({ poster: i + 1, ids: file.ids, html_file: file.html_file, png_file: file.png_file, png_written: false, dimensions: null, overflow: null, overflow_fields: [], fonts: null })),
    contact_sheet: { file: 'contact_sheet.png', written: false, dimensions: null }, errors: []
  };
  const save = () => fs.writeFileSync(path.join(opt.out, 'render_report.json'), JSON.stringify(report, null, 2) + '\n');
  let browser;
  try {
    files.forEach(file => fs.writeFileSync(path.join(opt.out, file.html_file), file.html)); save();
    report.stage = 'playwright_discovery';
    const installed = R.playwright(); report.playwright = installed.installation;
    report.stage = 'browser_launch';
    browser = await installed.api.chromium.launch({ headless: true, executablePath: R.CHROME, timeout: 30000 });
    report.browser = browser.version(); report.stage = 'layout_and_fonts';
    const context = await browser.newContext({ viewport: { width: R.WIDTH, height: R.HEIGHT }, deviceScaleFactor: 1, reducedMotion: 'reduce', offline: true });
    await context.route(/^https?:\/\//i, route => route.abort());
    const pages = [];
    for (let i = 0; i < files.length; i++) {
      const page = await context.newPage(); pages.push(page);
      await page.goto(pathToFileURL(path.join(opt.out, files[i].html_file)).href, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const measured = await page.evaluate(R.inspectLayout);
      Object.assign(report.posters[i], { dimensions: { width: measured.width, height: measured.height }, overflow: measured.overflow, overflow_fields: measured.overflow_fields });
      if (measured.width !== R.WIDTH || measured.height !== R.HEIGHT) throw Error(`海报${i + 1} layout：尺寸错误`);
      report.posters[i].fonts = await R.platformFonts(page, context);
    }
    const overflow = report.posters.filter(poster => poster.overflow);
    if (overflow.length) throw Error(overflow.flatMap(poster => poster.overflow_fields.map(field => `海报${poster.poster} ${field.field}: ${field.reason}`)).join('\n'));
    report.stage = 'screenshots';
    const buffers = [];
    for (let i = 0; i < pages.length; i++) {
      const buffer = await pages[i].screenshot({ type: 'png', path: path.join(opt.out, files[i].png_file), fullPage: false, scale: 'css' });
      const size = R.pngSize(buffer);
      if (size.width !== R.WIDTH || size.height !== R.HEIGHT) throw Error(`海报${i + 1} PNG：尺寸错误`);
      report.posters[i].dimensions = size; report.posters[i].png_written = true; buffers.push(buffer);
    }
    report.stage = 'contact_sheet';
    const contact = await context.newPage(); await contact.setViewportSize({ width: 1242, height: 828 });
    await contact.setContent(contactHtml(buffers), { waitUntil: 'load' });
    await contact.locator('img').evaluateAll(images => Promise.all(images.map(img => img.decode())));
    const sheet = await contact.screenshot({ type: 'png', path: path.join(opt.out, 'contact_sheet.png'), fullPage: false, scale: 'css' });
    report.contact_sheet = { file: 'contact_sheet.png', written: true, dimensions: R.pngSize(sheet) };
    report.status = 'passed'; report.stage = 'complete';
  } catch (error) {
    report.status = report.stage === 'browser_launch' ? 'browser_launch_failed' : 'failed';
    report.errors.push({ stage: report.stage, message: error.message });
  } finally {
    if (browser) try { await browser.close(); } catch (error) { report.status = 'failed'; report.errors.push({ stage: 'browser_close', message: error.message }); }
    save();
  }
  if (report.status !== 'passed') throw Error(`海报出图停止（${report.stage}）；报告：${path.join(opt.out, 'render_report.json')}\n${report.errors.map(error => error.message).join('\n')}`);
  console.log(`PASS：20 条误读 → 2 张 ${R.WIDTH}×${R.HEIGHT} PNG + contact_sheet.png；${opt.out}`);
  return report;
}
module.exports = { INPUT, OUTPUT, HEADERS, KEYS, parseTraps, css, buildHtml, contactHtml, options, render };
if (require.main === module) render().catch(error => { console.error(error.message); process.exitCode = 1; });
