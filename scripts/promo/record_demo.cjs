#!/usr/bin/env node
'use strict';
// R022: record a cursor-driven promo video of a lesson page.
// Usage: node scripts/promo/record_demo.cjs <scene> <wide|tall> <out.mp4> [--tag "内部样片 · 未发布"] [--frames-only]
// Scenes live in scripts/promo/scenes/<scene>.cjs. Pages are served from tmp/promo/ over a local HTTP server so the
// stage can reach into the lesson iframe. Frames come from the Chrome screencast; ffmpeg turns them into H.264.
const fs = require('fs'), path = require('path'), http = require('http'), { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '../..');
const PW = process.env.PLAYWRIGHT_PATH || '/Users/zhouhongyuan/.npm/_npx/31e32ef8478fbf80/node_modules/playwright';
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const argv = process.argv.slice(2);
const [scene, fmt = 'wide', out = `tmp/promo/out/${scene}_${fmt}.mp4`] = argv.filter(a => !a.startsWith('--') && argv[argv.indexOf(a) - 1] !== '--tag');
const tag = argv.includes('--tag') ? argv[argv.indexOf('--tag') + 1] : '';
const SERVE = path.join(ROOT, 'tmp/promo');
for (const f of ['stage.html', 'stage.js']) fs.copyFileSync(path.join(__dirname, f), path.join(SERVE, f));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  const p = path.join(SERVE, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(SERVE) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
});

(async () => {
  await new Promise(f => server.listen(0, '127.0.0.1', f));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const pw = require(PW);
  const tall = fmt === 'tall';
  const vw = tall ? 540 : 1280, vh = tall ? 960 : 720, dpr = tall ? 2 : 1.5;
  const browser = await pw.chromium.launch({ headless: true, executablePath: CHROME });
  const ctx = await browser.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: dpr });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.error('pageerror:', e.message));
  const frameDir = path.join(SERVE, 'frames', `${scene}_${fmt}`);
  fs.rmSync(frameDir, { recursive: true, force: true }); fs.mkdirSync(frameDir, { recursive: true });
  const def = require(path.join(__dirname, 'scenes', scene + '.cjs'));
  await page.goto(base + 'stage.html?' + new URLSearchParams({ fmt, url: def.url || '', tag }).toString());
  const ev = (fn, ...a) => page.evaluate(([fn, a]) => window.S[fn](...a), [fn, a]);
  // the API scenes use
  const A = {
    fmt, tall,
    wait: ms => page.waitForTimeout(ms),
    load: src => ev('load', src),
    move: async (sel, o) => { const t = await ev('move', sel, o || {}); await page.mouse.move(t.x, t.y); return t; },
    click: async (sel, o) => { if (sel) await A.move(sel, o); const t = await ev('tip'); await ev('press'); await page.mouse.click(t.x, t.y); await page.waitForTimeout(120); },
    zoom: (sel, s, o) => ev('zoom', sel, s, o || {}),
    scroll: (sel, off, dur) => ev('scroll', sel, off, dur),
    cap: html => ev('cap', html),
    card: c => ev('card', c),
    cardNow: c => ev('cardNow', c),
    cursor: show => ev('hideCursor', !show),
    page,
  };
  if (def.prepare) await def.prepare(A);
  const cdp = await ctx.newCDPSession(page);
  const frames = [];
  cdp.on('Page.screencastFrame', async f => {
    const file = path.join(frameDir, String(frames.length).padStart(5, '0') + '.jpg');
    fs.writeFileSync(file, Buffer.from(f.data, 'base64')); frames.push({ file, t: f.metadata.timestamp });
    try { await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }); } catch (e) {}
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: vw * dpr, maxHeight: vh * dpr, everyNthFrame: 1 });
  await page.waitForTimeout(300);
  const t0 = Date.now();
  await def.run(A);
  await page.waitForTimeout(400);
  await cdp.send('Page.stopScreencast');
  await page.waitForTimeout(300);
  await browser.close(); server.close();
  if (frames.length < 10) throw Error('too few frames: ' + frames.length);
  // concat list: each frame lasts until the next one arrives
  const list = frames.map((f, i) => `file '${f.file}'\nduration ${Math.max(0.001, ((frames[i + 1] || { t: f.t + 0.5 }).t - f.t)).toFixed(4)}`).join('\n') + `\nfile '${frames[frames.length - 1].file}'\n`;
  const listFile = path.join(frameDir, 'list.txt'); fs.writeFileSync(listFile, list);
  const outAbs = path.resolve(ROOT, out); fs.mkdirSync(path.dirname(outAbs), { recursive: true });
  const W = vw * dpr, H = vh * dpr;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', listFile,
    '-vf', `scale=${W}:${H}:flags=lanczos,fps=30,format=yuv420p`, '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-movflags', '+faststart', outAbs]);
  console.log(JSON.stringify({ out: path.relative(ROOT, outAbs), frames: frames.length, seconds: ((frames[frames.length - 1].t - frames[0].t)).toFixed(1), wall: ((Date.now() - t0) / 1000).toFixed(1), size: `${W}x${H}` }));
})().catch(e => { console.error(e); server.close(); process.exit(1); });
