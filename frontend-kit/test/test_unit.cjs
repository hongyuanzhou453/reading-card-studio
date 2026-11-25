#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');

const KIT_ROOT = path.resolve(__dirname, '..');
const { buildStandaloneHtml } = require('../helpers/html_inline.cjs');

let passed = 0;
function test(name, fn) {
  try {
    const res = fn();
    if (res && typeof res.then === 'function') {
      return res.then(() => {
        passed++;
        console.log(`ok   ${name}`);
      });
    }
    passed++;
    console.log(`ok   ${name}`);
  } catch (err) {
    console.error(`FAIL ${name}: ${err.stack || err.message}`);
    process.exitCode = 1;
  }
  return Promise.resolve();
}

async function main() {
  await test('bundle --check passes byte-for-byte', () => {
    execFileSync(process.execPath, [path.join(KIT_ROOT, 'scripts/bundle.cjs'), '--check'], { stdio: 'pipe' });
  });

  await test('tokens.json & schemas are valid JSON with expected structure', () => {
    const tokens = JSON.parse(fs.readFileSync(path.join(KIT_ROOT, 'tokens/tokens.json'), 'utf8'));
    assert.strictEqual(tokens.name, 'Read the Research');
    assert.ok(Array.isArray(tokens.color.tokens) && tokens.color.tokens.length >= 21);
    for (const tok of tokens.color.tokens) {
      assert.ok(tok.value.light && tok.value.dark, `Missing light/dark value for ${tok.name}`);
    }
    for (const name of ['exhibit.schema.json', 'timeline.schema.json', 'surfaces.schema.json']) {
      const s = JSON.parse(fs.readFileSync(path.join(KIT_ROOT, 'schemas', name), 'utf8'));
      assert.ok(s.$schema && s.title, `Invalid schema ${name}`);
    }
  });

  await test('sample-data.json conforms to core exhibit & timeline contracts and has zero private leaks', () => {
    const sample = JSON.parse(fs.readFileSync(path.join(KIT_ROOT, 'examples/sample-data.json'), 'utf8'));
    assert.ok(sample.timeline && Array.isArray(sample.timeline.points) && sample.timeline.points.length === 4);
    assert.ok(Array.isArray(sample.exhibits) && sample.exhibits.length === 3);
    assert.deepStrictEqual(sample.exhibits.map((e) => e.type), ['bar-line', 'table', 'waterfall']);
    for (const ex of sample.exhibits) {
      assert.ok(/^ex/.test(ex.id), `Bad exhibit id ${ex.id}`);
      for (const k of ['title', 'units', 'key', 'note', 'source']) {
        assert.ok(ex.frame && typeof ex.frame[k] === 'string' && ex.frame[k].length > 0, `Missing frame.${k}`);
      }
    }
    const raw = JSON.stringify(sample);
    assert.ok(!/content\/private|\b(Bernstein|Morgan Stanley|Deutsche Bank|Goldman|UBS|Micron|Xiaomi|Pop Mart)\b/i.test(raw), 'Found non-synthetic name in sample-data.json');
  });

  await test('ESM modules are SSR-safe when imported without window/document', async () => {
    const mod = await import(pathToFileURL(path.join(KIT_ROOT, 'src/js/index.mjs')).href);
    assert.strictEqual(mod.isBrowser(), false);
    assert.strictEqual(mod.getTheme(), 'system');
    assert.strictEqual(mod.getResolvedTheme(), 'light');
    assert.strictEqual(mod.plainText('[[k|nominal]] {{from prior month}}'), 'nominal from prior month');
    assert.strictEqual(mod.esc('<a&"b">'), '&lt;a&amp;&quot;b&quot;&gt;');
    assert.strictEqual(mod.slugify('Grid Delay Cut!'), 'grid-delay-cut');
    const motion = mod.initMotion();
    assert.strictEqual(typeof motion.destroy, 'function');
    motion.destroy();
    const prog = mod.initReadingProgress();
    prog.destroy();
    const gloss = mod.attachGlossary();
    gloss.destroy();
  });

  await test('dist/rtr-ui.iife.js evaluates cleanly and exports full RTR API', () => {
    const code = fs.readFileSync(path.join(KIT_ROOT, 'dist/rtr-ui.iife.js'), 'utf8');
    const sandbox = { console };
    sandbox.globalThis = sandbox;
    vm.runInNewContext(code, sandbox);
    const expected = [
      'FOUC_INLINE_SCRIPT', 'isBrowser', 'esc', 'el', 'svgEl', 'add', 'plainText', 'parseRichText',
      'createDisclosure', 'createZh', 'getTheme', 'setTheme', 'toggleTheme', 'setFamily', 'setRecordingSpeed',
      'createShelfMark', 'createSectionHeader', 'createFigureStrip', 'createVoiceStrip', 'createSourceSheet',
      'attachGlossary', 'createTimeline', 'createExhibit', 'createExhibitGroup',
      'flyTo', 'initReadingProgress', 'initMotion', 'mount'
    ];
    for (const key of expected) {
      assert.ok(key in sandbox.RTR, `Missing RTR.${key}`);
    }
  });

  await test('Node html_inline.cjs builds offline HTML with FOUC guard and escaped JSON', () => {
    const html = buildStandaloneHtml({
      title: 'Test <Offline> Dashboard',
      family: 'company',
      data: { tricky: '</script><script>alert(1)</script>' },
      bootJs: 'RTR.initMotion(document);'
    });
    assert.ok(html.includes('<meta name="color-scheme" content="light dark">'));
    assert.ok(html.includes('data-family="company"'));
    assert.ok(!html.includes('https://fonts.googleapis.com'));
    assert.ok(!html.includes('</script><script>alert(1)'));
    assert.ok(html.includes('\\u003c/script>'));
  });

  await test('Python html_inline.py --dry-run and inline build work with stdlib only', () => {
    const out = execFileSync(
      'python3',
      ['-B', path.join(KIT_ROOT, 'helpers/html_inline.py'), '--dry-run', '--family', 'company', '--theme', 'dark'],
      { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' }, stdio: ['ignore', 'pipe', 'pipe'] }
    );
    // logging.info prints to stderr in basicConfig
    const pyCheck = execFileSync(
      'python3',
      [
        '-B',
        '-c',
        `import sys; sys.path.insert(0, ${JSON.stringify(path.join(KIT_ROOT, 'helpers'))}); ` +
        `from html_inline import build_standalone_html; ` +
        `h = build_standalone_html(title="PyTest", family="macro", data={"x": "</script>"}); ` +
        `assert '<meta name="color-scheme" content="light dark">' in h; ` +
        `assert 'fonts.googleapis.com' not in h; ` +
        `assert '\\\\u003c/script>' in h; ` +
        `print(len(h))`
      ],
      { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } }
    );
    assert.ok(Number(pyCheck.trim()) > 100000, `Unexpected Python HTML length: ${pyCheck} ${out}`);
  });

  await test('frontend-kit contains zero Google Fonts or external CDN links', () => {
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(css|html|mjs|cjs|js|py)$/.test(entry.name) && entry.name !== 'test_unit.cjs') {
          const text = fs.readFileSync(full, 'utf8');
          assert.ok(!/fonts\.googleapis\.com|cdn\.jsdelivr\.net|unpkg\.com/i.test(text), `External CDN found in ${full}`);
        }
      }
    };
    walk(KIT_ROOT);
  });

  console.log(`\n${passed} unit test(s) passed.`);
}

main();
