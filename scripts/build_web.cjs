#!/usr/bin/env node
/*
 * build_web.cjs — build the single-file lesson page ("Read the Research" v0.3) from lesson/v1 files.
 *
 *   node scripts/build_web.cjs              # both variants
 *   node scripts/build_web.cjs public       # R2/R3 only → deliverables/web/read_the_research_v0_3.html
 *   node scripts/build_web.cjs internal     # R0–R3     → content/private/build/read_the_research_internal_v0_3.html
 *
 * Every lesson is checked with scripts/check_lessons.cjs for the variant's channel first; any error stops the build.
 * The page has no external requests: styles, script and data are inline. Template: scripts/templates/lesson_page.html.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { checkLesson, collectLessonFiles, loadJSON, ROOT } = require('./check_lessons.cjs');

const TEMPLATE = path.join(ROOT, 'scripts/templates/lesson_page.html');
const TRAPS = loadJSON(path.join(ROOT, 'docs/curriculum/traps.json'));
const TRAP_ORDER = new Map(TRAPS.traps.map((t, i) => [t.id, i]));
const TIER_ORDER = { R2: 0, R3: 1, R1: 2, R0: 3 };

const VARIANTS = {
  public: {
    channel: 'public_web',
    dirs: ['content/lessons'],
    out: 'deliverables/web/read_the_research_v0_3.html',
    meta: {
      variant: 'public',
      title: 'Read the Research · Public pilot',
      edition: 'Official public sources · Pilot',
      build_label: 'Pilot 0.3',
      scope: 'Texts from official U.S. sources,\nquoted word for word.\nEach lesson shows its date.',
      about: [
        'Choose a statement. Check it against the original text. Tap underlined phrases. Then write what the source says, what you think it means and what you still need to check.',
        'Each lesson trains one common misreading. After you answer, the page names it. A short new passage then tests the same trap.',
        'Start in English. Open 中文辅助 for help with a question, 中文参照 for a translation or 中文释义 for a phrase. Chinese stays closed until you ask for it.',
        'No login. Nothing is sent anywhere. Notes stay in this browser. Make a learning receipt or download your notes to keep a copy.',
        'Source texts come from official U.S. public-domain publications. Practice cases marked fictional are written for teaching.',
      ],
      receipt_hint: 'Nothing is sent automatically. Copy this text if you want to share your attempt or keep a record.',
    },
  },
  internal: {
    channel: 'internal_preview',
    dirs: ['content/lessons', 'content/private/lessons'],
    out: 'content/private/build/read_the_research_internal_v0_3.html',
    meta: {
      variant: 'internal',
      title: 'Read the Research · Internal preview',
      edition: 'Internal preview · public and private sources',
      build_label: 'Internal 0.3',
      scope: 'Includes private broker excerpts (R0).\nInternal review only.\nDo not distribute.',
      about: [
        'Internal preview for review. It mixes official public-domain lessons (R2) with private broker-research excerpts (R0). Do not distribute this file.',
        'Each lesson trains one common misreading. After you answer, the page names it. A short new passage then tests the same trap.',
        'Start in English. Chinese support stays closed until you open it.',
        'No login. Nothing is sent anywhere. Notes stay in this browser.',
      ],
      receipt_hint: 'Internal preview. Nothing is sent automatically.',
    },
  },
};

function sourceInfo(lesson) {
  const ev = loadJSON(path.join(ROOT, lesson.source.evidence.ref));
  const tier = lesson.source.rights.tier;
  if (ev.kind === 'pdf') {
    return {
      link: `${ev.file} · PDF p. ${String(lesson.source.evidence.unit).replace(/^p/, '')}`,
      note: `Checked word for word against the text layer of the local PDF (sha256 ${String(ev.sha256).slice(0, 12)}…). ${tier === 'R0' ? 'Private broker research: internal study only. Do not distribute.' : ''}`.trim(),
    };
  }
  return {
    link: ev.url,
    note: `Checked word for word against a copy saved on ${ev.accessed} (sha256 ${String(ev.retrieved_sha256).slice(0, 12)}…). ${lesson.source.rights.basis}`,
  };
}

function runtimeLesson(lesson) {
  const keep = ({ id, version, label, topic, trap, passage, hook, evidence_task, glossary, output_task, widgets, scaffold_zh }) =>
    ({ id, version, label, topic, trap, passage, hook, evidence_task, glossary, output_task, widgets: widgets || [], scaffold_zh });
  const out = keep(lesson);
  const s = lesson.source;
  out.source = { institution: s.institution, title: s.title, published: s.published, display: s.display, tier: s.rights.tier };
  if (lesson.transfer) {
    const { source, ...rest } = lesson.transfer;
    out.transfer = rest;
  } else {
    out.transfer = null;
  }
  out._source = sourceInfo(lesson);
  return out;
}

function build(name) {
  const v = VARIANTS[name];
  const files = collectLessonFiles([]).filter((f) => v.dirs.some((d) => path.relative(ROOT, f).split(path.sep).join('/').startsWith(d + '/')));
  const lessons = [];
  let errors = 0;
  for (const file of files) {
    const lesson = loadJSON(file);
    const r = checkLesson(file, lesson, { channel: v.channel });
    const errs = r.issues.filter((i) => i.level === 'error');
    if (errs.length) {
      errors += errs.length;
      console.error(`✗ ${r.id}: ${errs.map((e) => e.code).join(', ')}`);
      continue;
    }
    lessons.push(lesson);
  }
  if (errors) throw new Error(`${name}: ${errors} error(s); nothing written`);
  if (!lessons.length) throw new Error(`${name}: no lessons for channel ${v.channel}`);
  lessons.sort((a, b) =>
    (TRAP_ORDER.get(a.trap.primary) - TRAP_ORDER.get(b.trap.primary)) ||
    (TIER_ORDER[a.source.rights.tier] - TIER_ORDER[b.source.rights.tier]) ||
    a.id.localeCompare(b.id));
  const traps = {};
  for (const t of TRAPS.traps) traps[t.id] = { name_en: t.name_en, name_zh: t.name_zh };
  const payload = { meta: { ...v.meta, built: new Date().toISOString().slice(0, 10), lesson_ids: lessons.map((l) => l.id) }, traps, lessons: lessons.map(runtimeLesson) };
  const json = JSON.stringify(payload, null, 1).replace(/</g, '\\u003c');
  let html = fs.readFileSync(TEMPLATE, 'utf8');
  if (!html.includes('__LESSON_DATA__') || !html.includes('__TITLE__')) throw new Error('template placeholders missing');
  html = html.replace('__TITLE__', v.meta.title).replace('__LESSON_DATA__', () => json);
  const external = (html.match(/<script[^>]+src=|<link[^>]+href=|@import|url\(\s*['"]?https?:/gi) || []).length;
  if (external) throw new Error(`${name}: page references external resources (${external})`);
  if (name === 'public' && /content\/private|\/Volumes\//.test(html)) throw new Error('public page leaks a private path');
  const out = path.join(ROOT, v.out);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, html);
  const sha = crypto.createHash('sha256').update(html).digest('hex');
  console.log(`${name}: ${lessons.length} lessons [${lessons.map((l) => l.id).join(', ')}] → ${v.out} (${Buffer.byteLength(html)} bytes, sha256 ${sha.slice(0, 12)})`);
  return { name, out: v.out, lessons: lessons.map((l) => l.id), sha256: sha };
}

function main(argv) {
  const names = argv.length ? argv : ['public', 'internal'];
  for (const n of names) {
    if (!VARIANTS[n]) throw new Error(`unknown variant ${n}`);
    if (n === 'internal' && !fs.existsSync(path.join(ROOT, 'content/private'))) {
      console.log('internal: skipped (content/private not present)');
      continue;
    }
    build(n);
  }
}

if (require.main === module) {
  try { main(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exitCode = 1; }
}

module.exports = { build, VARIANTS };
