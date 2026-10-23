#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { pathToFileURL } = require('url');
const C = require('./check_cards.cjs');
const SNAPSHOT = require('./tokens.json');
const WIDTH = 1242, HEIGHT = 1656;
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DISCLAIMER = 'English reading practice, not investment advice. AI-assisted.';
const PENDING = '内部样片 · 未发布';
const DIRECTIONS = { tailwind: '↑ Tailwind', headwind: '↓ Headwind', manageable: '→ Manageable', easing: '↘ Easing', neutral: '· Neutral' };
const CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";
function readBrand() { return checkBrand(JSON.parse(fs.readFileSync(path.join(__dirname, 'brand.json'), 'utf8'))); }
function checkBrand(brand) {
  if (!brand || typeof brand !== 'object' || Array.isArray(brand) || typeof brand.handle !== 'string') throw Error('brand.json：handle 必须为字符串（允许为空）');
  return { ...brand, handle: brand.handle.trim() };
}
function escape(value) { return String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function field(name, value, tag = 'p', cls = '') { return `<${tag} class="${cls}" data-field="${escape(name)}">${escape(value)}</${tag}>`; }
function brandHtml(brand) { const { handle } = checkBrand(brand); return handle ? field('brand.handle', handle, 'span', 'brand-handle') : ''; }
// R023 (Claude): the answer chip shows the trap's Chinese name from docs/curriculum/traps.md, e.g. "T17 · 归因于不等于已证实的因果".
function trapLabel(code) {
  const md = fs.readFileSync(path.join(C.ROOT, 'docs/curriculum/traps.md'), 'utf8');
  const row = md.split('\n').find(line => line.startsWith(`| ${code} |`));
  const zh = row ? (row.split('|')[3] || '').trim() : '';
  return zh ? `${code} · ${zh}` : code;
}
function withChinese(stack) {
  return stack.includes('"PingFang SC"') ? stack : stack.replace(/,\s*(sans-serif|serif|monospace)$/, ', "PingFang SC", $1');
}
function css() {
  return `/* Token snapshot: ${SNAPSHOT.source}, ${SNAPSHOT.copied_at}. Font fallbacks are local only. */
:root {
${Object.entries(SNAPSHOT.tokens).map(([k, v]) => `  ${k}: ${v};`).join('\n')}
  --card-ui: ${withChinese(SNAPSHOT.tokens['--font-ui'])};
  --card-serif: ${withChinese(SNAPSHOT.tokens['--font-serif'])};
  --card-mono: ${withChinese(SNAPSHOT.tokens['--font-mono'])};
  --family: var(--company); --family-tint: var(--company-tint);
}
* { box-sizing: border-box; }
html, body { margin: 0; width: ${WIDTH}px; height: ${HEIGHT}px; }
body { color: var(--ink-ds); background: #fff; font-family: var(--card-ui); -webkit-font-smoothing: antialiased; }
body[data-family="macro"] { --family: var(--macro); --family-tint: var(--macro-tint); }
.card { width: ${WIDTH}px; height: ${HEIGHT}px; display: grid; grid-template-rows: 110px minmax(0, 1fr) 154px; background: #fff; }
p, h1, h2, ol { margin: 0; padding: 0; }
[data-field] { white-space: pre-wrap; overflow-wrap: anywhere; }
.band { padding: 24px 62px; background: var(--family); color: var(--band-ink); display: flex; align-items: center; justify-content: space-between; gap: 28px; min-width: 0; }
.shelf { display: flex; align-items: baseline; gap: 20px; min-width: 0; }
.shelf-code { font: 600 30px/1.3 var(--card-mono); }
.shelf-name { font-size: 27px; line-height: 1.35; }
.band-meta { display: flex; align-items: center; gap: 24px; min-width: 0; }
.brand-handle { font: 400 22px/1.4 var(--card-ui); }
.pending { font-size: 23px; line-height: 1.4; padding: 9px 14px; border: 1px solid currentColor; flex-shrink: 0; }
.content { padding: 58px 76px; min-height: 0; min-width: 0; display: flex; flex-direction: column; gap: 34px; }
.kicker { display: flex; align-items: baseline; gap: 22px; color: var(--ink-muted); font-size: 27px; line-height: 1.5; }
.kicker .issue { font-family: var(--card-mono); }
.body { flex: 1; min-height: 0; min-width: 0; display: flex; flex-direction: column; gap: 38px; }
h1 { font-weight: 650; font-size: 76px; line-height: 1.28; letter-spacing: -.025em; }
.cover { justify-content: center; gap: 70px; }
.cover h1 { font-size: 94px; line-height: 1.25; }
.contrasts { display: flex; flex-direction: column; gap: 20px; }
.contrast { border-left: 7px solid var(--family); padding: 30px 34px; background: var(--family-tint); font-size: 52px; line-height: 1.45; }
.timeline h1 { font-size: 67px; }
.nodes { list-style: none; display: flex; flex-direction: column; gap: 20px; }
.node { border-left: 5px solid var(--hairline); padding: 10px 0 16px 34px; }
.node-meta { display: flex; align-items: baseline; gap: 28px; font-family: var(--card-mono); font-size: 29px; line-height: 1.5; color: var(--ink-muted); }
.stance { color: var(--ink-ds); }
.node-text { margin-top: 12px; font-size: 50px; line-height: 1.42; }
mark { color: inherit; background: var(--mark-ds); border-bottom: 2px solid var(--mark-line); }
.options { display: flex; flex-direction: column; list-style: none; gap: 26px; }
.option { display: flex; align-items: baseline; gap: 26px; border: 2px solid var(--hairline); padding: 28px 30px; font-size: 50px; line-height: 1.4; }
.option-letter { font: 500 43px/1.4 var(--card-mono); color: var(--ink-muted); flex-shrink: 0; }
.option-text { min-width: 0; }
.answer-letter { font: 500 150px/1.3 var(--card-mono); color: var(--family); }
.answer-text { font-size: 60px; line-height: 1.6; }
.trap { align-self: flex-start; border: 2px solid var(--hairline); border-radius: 100px; padding: 14px 28px; font: 500 30px/1.4 var(--card-mono); }
.expression { justify-content: center; gap: 36px; }
.phrase { font: 500 98px/1.5 var(--card-serif); }
.translation { font-size: 48px; line-height: 1.5; color: var(--ink-muted); }
.example { border-top: 2px solid var(--hairline); padding-top: 30px; font-size: 44px; line-height: 1.5; }
.entry { justify-content: center; gap: 68px; }
.entry-text { font-size: 83px; line-height: 1.4; }
.entry-action { background: var(--band); color: var(--band-ink); padding: 30px 34px; font-size: 48px; line-height: 1.4; align-self: flex-start; }
footer { padding: 22px 76px 26px; border-top: 2px solid var(--hairline); display: flex; flex-direction: column; gap: 12px; min-height: 0; }
.source { font: 400 25px/1.4 var(--card-mono); color: var(--ink-muted); }
.disclaimer { font-size: 22px; line-height: 1.4; color: var(--ink-muted); }
`;
}
function highlighted(node, name) {
  const index = node.text.indexOf(node.reason);
  return `<p class="node-text" data-field="${name}.text">${escape(node.text.slice(0, index))}<mark data-field="${name}.reason">${escape(node.reason)}</mark>${escape(node.text.slice(index + node.reason.length))}</p>`;
}
function cardBody(data, i) {
  const card = data.cards[i], f = `cards[${i}]`;
  switch (card.type) {
    case 'cover': return field(`${f}.title`, card.title, 'h1') + `<div class="contrasts">${card.contrast.map((s, j) => field(`${f}.contrast[${j}]`, s, 'p', 'contrast')).join('')}</div>`;
    case 'timeline': return field('fixed.timeline_title', '顺着日期，找出理由。', 'h1') + `<ol class="nodes">${card.nodes.map((node, j) => {
      const nf = `${f}.nodes[${j}]`;
      return `<li class="node" data-field="${nf}"><div class="node-meta">${field(`${nf}.date`, node.date, 'span')}${field(`${nf}.stance`, node.stance === 'neutral' && node.condition ? '↕ Two edges' : DIRECTIONS[node.stance], 'span', 'stance')}</div>${highlighted(node, nf)}</li>`;
    }).join('')}</ol>`;
    case 'quiz': return field(`${f}.question`, card.question, 'h1') + `<ol class="options">${card.options.map((s, j) => `<li class="option">${field(`${f}.options[${j}].letter`, 'ABC'[j], 'span', 'option-letter')}${field(`${f}.options[${j}]`, s, 'span', 'option-text')}</li>`).join('')}</ol>`;
    case 'answer': return field('fixed.answer_title', '答案与理由', 'h1') + field('cards[2].answer_index', 'ABC'[data.cards[2].answer_index], 'p', 'answer-letter') + field(`${f}.text`, card.text, 'p', 'answer-text') + field(`${f}.trap`, trapLabel(card.trap), 'p', 'trap');
    case 'expression': return field(`${f}.en`, card.en, 'h1', 'phrase') + field(`${f}.zh`, card.zh, 'p', 'translation') + field(`${f}.example`, card.example, 'p', 'example');
    case 'entry': return field(`${f}.text`, card.text, 'h1', 'entry-text') + field('fixed.entry_action', '3 道题 · 15 分钟', 'p', 'entry-action');
  }
}
function buildHtml(data, brand = readBrand()) {
  const result = C.checkCards(data);
  if (!result.ok) throw Error(C.formatErrors(result.errors));
  const handle = brandHtml(brand);
  return data.cards.map((card, i) => ({
    html_file: `${String(i + 1).padStart(2, '0')}-${card.type}.html`,
    png_file: `${String(i + 1).padStart(2, '0')}-${card.type}.png`,
    html: `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=${WIDTH}, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="${escape(CSP)}"><title>${escape(data.issue)} · ${i + 1}</title><style>${css()}</style></head>
<body data-family="${data.family}"><article class="card" data-card="${i + 1}">
<header class="band"><div class="shelf">${field('shelf_code', data.shelf_code, 'span', 'shelf-code')}${field('shelf_name', data.shelf_name, 'span', 'shelf-name')}</div><div class="band-meta">${data.approval === 'pending' ? field('approval', PENDING, 'span', 'pending') : ''}${handle}</div></header>
<main class="content"><div class="kicker">${field('series', data.series, 'span')}${field('issue', `${data.issue} / ${String(i + 1).padStart(2, '0')}`, 'span', 'issue')}</div><section class="body ${card.type}">${cardBody(data, i)}</section></main>
<footer>${field('source_line', data.source_line, 'p', 'source')}${field('fixed.disclaimer', DISCLAIMER, 'p', 'disclaimer')}</footer>
</article></body></html>`
  }));
}

// Runs inside the page. Keep it self-contained so the exact overflow algorithm is testable without a browser.
function inspectLayout() {
  const card = document.querySelector('.card');
  const frame = card.getBoundingClientRect(), errors = [], seen = new Set(), tolerance = 1;
  const elements = [card, ...card.querySelectorAll('*')];
  const beyond = (a, b) => a.left < b.left - tolerance || a.top < b.top - tolerance || a.right > b.right + tolerance || a.bottom > b.bottom + tolerance;
  function add(el, reason) {
    const owner = el.closest('[data-field]');
    const field = owner ? owner.getAttribute('data-field') : `layout.${el.className || el.tagName.toLowerCase()}`;
    const key = `${field}:${reason}`;
    if (!seen.has(key)) { seen.add(key); errors.push({ field, reason }); }
  }
  for (const el of elements) {
    if (!el.textContent.trim()) continue;
    const rect = el.getBoundingClientRect(), style = getComputedStyle(el);
    if (beyond(rect, frame)) add(el, 'bounding_box_outside_card');
    if (el !== card && el.parentElement && beyond(rect, el.parentElement.getBoundingClientRect())) add(el, 'bounding_box_outside_container');
    if (style.display !== 'inline') {
      if (el.scrollHeight > el.clientHeight) add(el, 'scrollHeight>clientHeight');
      if (el.scrollWidth > el.clientWidth) add(el, 'scrollWidth>clientWidth');
    }
    for (const node of el.childNodes) {
      if (node.nodeType !== 3 || !node.textContent.trim()) continue;
      const range = document.createRange(); range.selectNodeContents(node);
      for (const line of range.getClientRects()) {
        if (beyond(line, frame)) add(el, 'text_outside_card');
        if (beyond(line, rect)) add(el, 'text_outside_container');
      }
    }
  }
  return { width: frame.width, height: frame.height, overflow: errors.length > 0, overflow_fields: errors };
}
async function platformFonts(page, context) {
  const session = await context.newCDPSession(page);
  try {
    await session.send('DOM.enable'); await session.send('CSS.enable');
    const { root } = await session.send('DOM.getDocument');
    const { nodeIds } = await session.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: '[data-field]' });
    const fields = await page.locator('[data-field]').evaluateAll(elements => elements.map(el => ({ field: el.getAttribute('data-field'), css_stack: getComputedStyle(el).fontFamily })));
    const entries = [];
    for (let i = 0; i < nodeIds.length; i++) {
      const { fonts } = await session.send('CSS.getPlatformFontsForNode', { nodeId: nodeIds[i] });
      entries.push({ ...fields[i], fonts: fonts.filter(f => f.glyphCount > 0) });
    }
    if (!entries.some(e => e.fonts.length)) throw Error('Chrome 未返回实际字体，不能用 CSS 字体栈代替');
    return { actual: [...new Set(entries.flatMap(e => e.fonts.map(f => f.familyName)))], fields: entries };
  } finally { await session.detach(); }
}
function playwright() {
  const candidates = ['playwright', path.join(C.ROOT, 'tmp/browser_check_web/node_modules/playwright'), '/private/tmp/node_modules/playwright'];
  const cache = path.join(os.homedir(), '.npm/_npx');
  if (fs.existsSync(cache)) for (const dir of fs.readdirSync(cache).sort()) candidates.push(path.join(cache, dir, 'node_modules/playwright'));
  for (const name of candidates) try { return { api: require(name), installation: require.resolve(name) }; } catch {}
  throw Error('No existing Playwright found; nothing installed');
}
function pngSize(buffer) {
  if (!buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) || buffer.toString('ascii', 12, 16) !== 'IHDR') throw Error('截图不是有效PNG');
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}
function contactHtml(buffers) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${escape(CSP)}"><style>*{box-sizing:border-box}html,body{margin:0;width:1242px;height:1104px}body{display:grid;grid-template-columns:repeat(3,414px);grid-template-rows:repeat(2,552px)}img{display:block;width:414px;height:552px}</style></head><body>${buffers.map((buffer, i) => `<img alt="Card ${i + 1}" src="data:image/png;base64,${buffer.toString('base64')}">`).join('')}</body></html>`;
}
function options(argv) {
  if (!argv[0] || argv[0].startsWith('--') || (argv.length !== 1 && !(argv.length === 3 && argv[1] === '--out' && argv[2] && !argv[2].startsWith('--')))) throw Error('用法：node scripts/cards/render_cards.cjs <cards.json> [--out <dir>]');
  const input = path.resolve(argv[0]);
  return { input, out: path.resolve(argv[2] || path.join(path.dirname(input), 'cards')) };
}
async function render(argv = process.argv.slice(2)) {
  const opt = options(argv);
  // No output directory or browser is touched until both validation gates pass.
  const data = C.readChecked(opt.input), brand = readBrand(), files = buildHtml(data, brand);
  fs.mkdirSync(opt.out, { recursive: true });
  const report = {
    schema: 'cards-render/v1', generated_at: new Date().toISOString(), input: opt.input,
    status: 'awaiting_browser', stage: 'html', token_source: SNAPSHOT.source, token_date: SNAPSHOT.copied_at, brand,
    expected_dimensions: { width: WIDTH, height: HEIGHT }, chrome_path: CHROME,
    cards: files.map((file, i) => ({ card: i + 1, type: data.cards[i].type, html_file: file.html_file, png_file: file.png_file, png_written: false, dimensions: null, overflow: null, overflow_fields: [], fonts: null })),
    contact_sheet: { file: 'contact_sheet.png', written: false, dimensions: null }, errors: []
  };
  const save = () => fs.writeFileSync(path.join(opt.out, 'render_report.json'), JSON.stringify(report, null, 2) + '\n');
  let browser;
  try {
    files.forEach(file => fs.writeFileSync(path.join(opt.out, file.html_file), file.html)); save();
    report.stage = 'playwright_discovery';
    const installed = playwright(); report.playwright = installed.installation;
    report.stage = 'browser_launch';
    // Single attempt only. No alternate executable, flags, or sandbox workaround.
    browser = await installed.api.chromium.launch({ headless: true, executablePath: CHROME, timeout: 30000 });
    report.browser = browser.version(); report.stage = 'layout_and_fonts';
    const context = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1, reducedMotion: 'reduce', offline: true });
    await context.route(/^https?:\/\//i, route => route.abort());
    const pages = [];
    for (let i = 0; i < files.length; i++) {
      const page = await context.newPage(); pages.push(page);
      await page.goto(pathToFileURL(path.join(opt.out, files[i].html_file)).href, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const measured = await page.evaluate(inspectLayout);
      Object.assign(report.cards[i], { dimensions: { width: measured.width, height: measured.height }, overflow: measured.overflow, overflow_fields: measured.overflow_fields });
      if (measured.width !== WIDTH || measured.height !== HEIGHT) throw Error(`卡片${i + 1} layout：尺寸错误`);
      report.cards[i].fonts = await platformFonts(page, context);
    }
    const overflow = report.cards.filter(c => c.overflow);
    if (overflow.length) throw Error(overflow.flatMap(c => c.overflow_fields.map(f => `卡片${c.card} ${f.field}: ${f.reason}`)).join('\n'));
    report.stage = 'screenshots';
    const buffers = [];
    for (let i = 0; i < pages.length; i++) {
      const buffer = await pages[i].screenshot({ type: 'png', path: path.join(opt.out, files[i].png_file), fullPage: false, scale: 'css' });
      const size = pngSize(buffer);
      if (size.width !== WIDTH || size.height !== HEIGHT) throw Error(`卡片${i + 1} PNG：尺寸错误`);
      report.cards[i].dimensions = size; report.cards[i].png_written = true; buffers.push(buffer);
    }
    report.stage = 'contact_sheet';
    const contact = await context.newPage(); await contact.setViewportSize({ width: 1242, height: 1104 });
    await contact.setContent(contactHtml(buffers), { waitUntil: 'load' });
    await contact.locator('img').evaluateAll(images => Promise.all(images.map(img => img.decode())));
    const sheet = await contact.screenshot({ type: 'png', path: path.join(opt.out, 'contact_sheet.png'), fullPage: false, scale: 'css' });
    report.contact_sheet = { file: 'contact_sheet.png', written: true, dimensions: pngSize(sheet) };
    report.status = 'passed'; report.stage = 'complete';
  } catch (error) {
    report.status = report.stage === 'browser_launch' ? 'browser_launch_failed' : 'failed';
    report.errors.push({ stage: report.stage, message: error.message });
  } finally {
    if (browser) try { await browser.close(); } catch (error) { report.status = 'failed'; report.errors.push({ stage: 'browser_close', message: error.message }); }
    save();
  }
  if (report.status !== 'passed') throw Error(`出图停止（${report.stage}）；报告：${path.join(opt.out, 'render_report.json')}\n${report.errors.map(e => e.message).join('\n')}`);
  console.log(`PASS：6张 ${WIDTH}×${HEIGHT} PNG + contact_sheet.png；${opt.out}`);
  return report;
}
module.exports = { WIDTH, HEIGHT, CHROME, DISCLAIMER, PENDING, DIRECTIONS, CSP, readBrand, checkBrand, brandHtml, field, escape, withChinese, css, buildHtml, inspectLayout, platformFonts, playwright, pngSize, contactHtml, options, render };
if (require.main === module) render().catch(error => { console.error(error.message); process.exitCode = 1; });
