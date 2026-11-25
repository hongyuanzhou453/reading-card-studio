#!/usr/bin/env node
'use strict';

// Zero-dependency Node helper to assemble a 100% offline single-file HTML page
// embedding @zhouyang/rtr-ui-kit (dist/rtr-ui.css + dist/rtr-ui.iife.js).

const fs = require('fs');
const path = require('path');

const KIT_ROOT = path.resolve(__dirname, '..');
const DEFAULT_CSS = path.join(KIT_ROOT, 'dist', 'rtr-ui.css');
const DEFAULT_JS = path.join(KIT_ROOT, 'dist', 'rtr-ui.iife.js');

const FOUC_GUARD =
  '(function(){try{var v=localStorage.getItem("rtr-color-scheme");' +
  'var m=document.querySelector(\'meta[name="color-scheme"]\');var r=document.documentElement;' +
  'if(v==="light"||v==="dark"){if(m)m.content=v;r.setAttribute("data-theme",v);}' +
  'else{if(m)m.content="light dark";r.removeAttribute("data-theme");}}catch(e){}})();';

function escHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function safeJsonScript(data) {
  return JSON.stringify(data == null ? {} : data).replace(/</g, '\\u003c');
}

function safeInlineCode(code) {
  return String(code || '').replace(/<\/script>/gi, '<\\/script>');
}

function buildStandaloneHtml(options = {}) {
  const cssPath = options.cssPath || DEFAULT_CSS;
  const jsPath = options.jsPath || DEFAULT_JS;
  if (!fs.existsSync(cssPath)) {
    throw new Error(`Missing CSS bundle: ${cssPath}. Run "node frontend-kit/scripts/bundle.cjs" first.`);
  }
  if (!fs.existsSync(jsPath)) {
    throw new Error(`Missing IIFE JS bundle: ${jsPath}. Run "node frontend-kit/scripts/bundle.cjs" first.`);
  }

  const title = options.title || 'Read the Research · Report';
  const lang = options.lang || 'en';
  const family = options.family === 'company' ? 'company' : 'macro';
  const theme = options.theme === 'light' || options.theme === 'dark' ? options.theme : 'system';
  const metaContent = theme === 'system' ? 'light dark' : theme;
  const htmlThemeAttr = theme === 'system' ? '' : ` data-theme="${theme}"`;
  const bodyHtml = options.bodyHtml || '<main class="rtr-wrap" id="app"></main>';
  const footerText = options.footer || 'Generated offline with @zhouyang/rtr-ui-kit.';

  const css = fs.readFileSync(cssPath, 'utf8');
  const iife = safeInlineCode(fs.readFileSync(jsPath, 'utf8'));
  const dataTag = options.data !== undefined
    ? `<script type="application/json" id="rtr-data">${safeJsonScript(options.data)}</script>\n`
    : '';
  const bootTag = options.bootJs
    ? `<script>\n${safeInlineCode(options.bootJs)}\n</script>\n`
    : '';

  return [
    '<!doctype html>',
    `<html lang="${escHtml(lang)}"${htmlThemeAttr}>`,
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">',
    `<meta name="color-scheme" content="${metaContent}">`,
    `<title>${escHtml(title)}</title>`,
    theme === 'system' ? `<script>${FOUC_GUARD}</script>` : '',
    `<style>\n${css}\n</style>`,
    '</head>',
    `<body class="rtr-page rtr-root" data-family="${family}">`,
    bodyHtml,
    footerText ? `<footer class="rtr-wrap" style="padding-top:0"><p class="rtr-code rtr-muted">${escHtml(footerText)}</p></footer>` : '',
    dataTag + `<script>\n${iife}\n</script>`,
    bootTag + '</body>',
    '</html>',
    ''
  ].filter(Boolean).join('\n');
}

function parseArgs(argv) {
  const out = { dryRun: false, family: 'macro', theme: 'system', title: 'RTR Offline Report' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') out.dryRun = true;
    else if (a === '--title') out.title = argv[++i];
    else if (a === '--family') out.family = argv[++i];
    else if (a === '--theme') out.theme = argv[++i];
    else if (a === '--data') out.dataPath = argv[++i];
    else if (a === '--out') out.outPath = argv[++i];
  }
  return out;
}

if (require.main === module) {
  const args = parseArgs(process.argv.slice(2));
  const data = args.dataPath ? JSON.parse(fs.readFileSync(args.dataPath, 'utf8')) : { note: 'empty' };
  const html = buildStandaloneHtml({
    title: args.title,
    family: args.family,
    theme: args.theme,
    data,
    bootJs: 'RTR.initMotion(document);'
  });
  if (args.dryRun || !args.outPath) {
    console.log(`dry-run: built ${Buffer.byteLength(html)} bytes (family=${args.family}, theme=${args.theme})`);
  } else {
    fs.mkdirSync(path.dirname(path.resolve(args.outPath)), { recursive: true });
    fs.writeFileSync(args.outPath, html, 'utf8');
    console.log(`wrote ${args.outPath} (${Buffer.byteLength(html)} bytes)`);
  }
}

module.exports = { buildStandaloneHtml };
