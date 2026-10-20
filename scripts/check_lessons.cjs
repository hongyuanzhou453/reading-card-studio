#!/usr/bin/env node
/*
 * check_lessons.cjs — lesson/v1 content checker (zero dependencies).
 * Spec: docs/specs/lesson_v1.md · Schema: docs/specs/lesson_v1.schema.json · Traps: docs/curriculum/traps.json
 *
 * Usage:
 *   node scripts/check_lessons.cjs                       # all files in content/lessons and content/private/lessons
 *   node scripts/check_lessons.cjs path/to/lesson.json   # specific files
 *   node scripts/check_lessons.cjs --channel public_web  # also enforce a channel's rights/status gate
 *   node scripts/check_lessons.cjs --json report.json    # write a machine-readable report
 *
 * Reads only lesson files, evidence snapshots and the trap catalogue. Never reads PDFs or the network.
 * Exit code 1 when any error is found.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TRAPS_FILE = path.join(ROOT, 'docs/curriculum/traps.json');
const LESSON_DIRS = [path.join(ROOT, 'content/lessons'), path.join(ROOT, 'content/private/lessons')];
const PRIVATE_PREFIX = 'content/private/';
const CHANNELS = {
  internal_preview: ['R0', 'R1', 'R2', 'R3'],
  public_web: ['R2', 'R3'],
  netdisk_pdf: ['R2', 'R3'],
  xhs_cards: ['R2', 'R3'],
};
const PUBLIC_CHANNELS = ['public_web', 'netdisk_pdf', 'xhs_cards'];

// —— Normalization: same as reading-card-studio/public/js/validate.js (rcsNormStrict + rcsFoldDash) ——
const collapseWs = (s) => String(s ?? '').replace(/[ 　]/g, ' ').replace(/\s+/g, ' ').trim();
const normStrict = (s) => collapseWs(s).replace(/[‘’‛′]/g, "'").replace(/[“”″]/g, '"');
const foldDash = (s) => String(s).replace(/[‐-―−]/g, '-');
function locate(container, piece) {
  const C = normStrict(container);
  const P = normStrict(piece);
  if (!P) return { found: false, exact: false };
  const pos = foldDash(C).toLowerCase().indexOf(foldDash(P).toLowerCase());
  if (pos === -1) return { found: false, exact: false };
  return { found: true, exact: C.slice(pos, pos + P.length) === P };
}

const CJK = /[㐀-鿿豈-﫿]/;
const NUM = String.raw`\d+(?:\.\d+)?(?:-\d+\/\d+|\/\d+)?`;
const UNIT = String.raw`(?:%|bps?|pp|percentage points?|percent|basis points?)`;
// A number with a %, bp, pp or "percent" unit; four-digit years (e.g. "August 2026 percent change") are not quantities.
const QUANTITY = new RegExp(String.raw`(?<![\w.])(?!(?:19|20)\d{2}\b)${NUM}(?:\s?(?:-|to)\s?${NUM})?\s?${UNIT}(?![\w])`, 'gi');
const qkey = (s) => foldDash(normStrict(s)).toLowerCase().replace(/\s+/g, '');
const typeOf = (v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

let trapCache = null;
function loadTraps() {
  if (!trapCache) {
    const data = JSON.parse(fs.readFileSync(TRAPS_FILE, 'utf8'));
    trapCache = new Map(data.traps.map((t) => [t.id, t]));
  }
  return trapCache;
}

function rel(p) {
  return path.relative(ROOT, path.resolve(p)).split(path.sep).join('/');
}

function loadEvidence(ref, add, ctx) {
  if (typeof ref !== 'string' || !ref) {
    add('error', 'evidence.ref', `${ctx}: evidence.ref missing`);
    return null;
  }
  const file = path.join(ROOT, ref);
  if (!fs.existsSync(file)) {
    add('error', 'evidence.missing', `${ctx}: evidence snapshot not found: ${ref}`);
    return null;
  }
  try {
    const ev = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (ev.schema !== 'evidence/v1' || !Array.isArray(ev.units)) {
      add('error', 'evidence.schema', `${ctx}: ${ref} is not an evidence/v1 snapshot`);
      return null;
    }
    return ev;
  } catch (e) {
    add('error', 'evidence.json', `${ctx}: cannot parse ${ref}: ${e.message}`);
    return null;
  }
}

function checkPassageAgainst(unitText, sentences, contiguous, omissions, add, ctx) {
  sentences.forEach((s, i) => {
    const r = locate(unitText, s);
    if (!r.found) add('error', 'passage.verbatim', `${ctx}: sentence ${i + 1} not found in the evidence unit`);
    else if (!r.exact) add('warn', 'passage.case', `${ctx}: sentence ${i + 1} matches only after case/dash folding`);
  });
  if (contiguous) {
    if (!locate(unitText, sentences.join(' ')).found) add('error', 'passage.contiguous', `${ctx}: marked contiguous but the sentences are not one continuous span`);
  } else if (!Array.isArray(omissions) || !omissions.length) {
    add('error', 'passage.omission', `${ctx}: non-contiguous excerpt without marked omissions`);
  } else {
    omissions.forEach((o) => {
      if (!Number.isInteger(o.before_sentence) || o.before_sentence < 1 || o.before_sentence >= sentences.length) {
        add('error', 'passage.omission_index', `${ctx}: omission before_sentence must be 1..${sentences.length - 1} (0-based index)`);
      }
    });
  }
}

function checkChoiceBlock(block, name, add, traps, strictTraps, withTraps) {
  const opts = block.options;
  if (!Array.isArray(opts) || opts.length < 2 || opts.length > 4) add('error', `${name}.options`, `${name}: needs 2–4 options`);
  const n = Array.isArray(opts) ? opts.length : 0;
  if (!(Number.isInteger(block.answer) && block.answer >= 0 && block.answer < n)) add('error', `${name}.answer`, `${name}: answer index out of range`);
  if (!Array.isArray(block.feedback) || block.feedback.length !== n) add('error', `${name}.feedback`, `${name}: options and feedback differ in count`);
  if (Array.isArray(opts) && new Set(opts.map(normStrict)).size !== opts.length) add('error', `${name}.duplicate`, `${name}: duplicate options`);
  if (!withTraps) return;
  const ot = block.option_traps;
  if (!Array.isArray(ot) || ot.length !== n) {
    add('error', `${name}.option_traps`, `${name}: option_traps must have one entry per option`);
    return;
  }
  ot.forEach((t, i) => {
    if (i === block.answer) {
      if (t !== null) add('error', `${name}.option_traps`, `${name}: the correct option must have option_traps = null`);
    } else if (t === null) {
      add(strictTraps ? 'error' : 'warn', `${name}.option_traps`, `${name}: distractor ${i + 1} is not bound to a trap`);
    } else if (!traps.has(t)) {
      add('error', `${name}.option_traps`, `${name}: unknown trap id ${t}`);
    }
  });
}

function checkLesson(file, lesson, opts = {}) {
  const issues = [];
  const add = (level, code, msg) => issues.push({ level, code, msg });
  const traps = loadTraps();
  const L = lesson || {};
  const relFile = rel(file);
  const status = L.status;
  const strict = status === 'reviewed' || status === 'published';

  // 1. identity and schema basics
  if (L.schema !== 'lesson/v1') add('error', 'schema.version', 'schema must be "lesson/v1"');
  if (!/^L-T\d{2}-[a-z0-9-]+$/.test(L.id || '')) add('error', 'schema.id', `bad id "${L.id}"`);
  if (!/^\d+\.\d+\.\d+$/.test(L.version || '')) add('error', 'schema.version_number', 'version must look like 1.0.0');
  if (!['draft', 'reviewed', 'published'].includes(status)) add('error', 'schema.status', 'status must be draft, reviewed or published');
  ['label', 'topic'].forEach((k) => { if (typeOf(L[k]) !== 'string' || !L[k]) add('error', 'schema.missing', `${k} missing`); });
  const required = ['trap', 'source', 'passage', 'facts', 'hook', 'evidence_task', 'glossary', 'output_task', 'scaffold_zh', 'review'];
  for (const k of required) {
    if (!(k in L)) add('error', 'schema.missing', `${k} missing`);
  }
  if (!('transfer' in L)) add('error', 'schema.missing', 'transfer missing (use null when not written yet)');
  if (issues.some((i) => i.code === 'schema.missing' && !/label|topic/.test(i.msg))) {
    return finish();
  }
  for (const k of ['glossary', 'facts']) {
    if (!Array.isArray(L[k])) { add('error', 'schema.type', `${k} must be an array`); L[k] = []; }
  }
  for (const k of ['trap', 'source', 'passage', 'hook', 'evidence_task', 'output_task']) {
    if (typeOf(L[k]) !== 'object') { add('error', 'schema.type', `${k} must be an object`); return finish(); }
  }

  // 2. trap
  if (!traps.has(L.trap.primary)) add('error', 'trap.unknown', `unknown primary trap ${L.trap.primary}`);
  (L.trap.secondary || []).forEach((t) => { if (!traps.has(t)) add('error', 'trap.unknown', `unknown secondary trap ${t}`); });
  if (L.id && L.trap.primary && !L.id.startsWith(`L-${L.trap.primary}-`)) add('error', 'trap.id_mismatch', `id ${L.id} does not match primary trap ${L.trap.primary}`);

  // 3. source, rights and location
  const S = L.source;
  if (!['broker', 'official', 'original'].includes(S.kind)) add('error', 'source.kind', 'source.kind must be broker, official or original');
  ['institution', 'title', 'display'].forEach((k) => { if (!S[k]) add('error', 'source.missing', `source.${k} missing`); });
  if (!DATE.test(S.published || '')) add('error', 'source.date', 'source.published must be YYYY-MM-DD');
  const tier = S.rights && S.rights.tier;
  if (!['R0', 'R1', 'R2', 'R3'].includes(tier)) add('error', 'rights.tier', 'rights.tier must be R0–R3');
  if (!(S.rights && S.rights.basis)) add('error', 'rights.basis', 'rights.basis missing');
  if (S.kind === 'broker' && tier !== 'R0' && tier !== 'R1') add('error', 'rights.broker', 'broker material can only be R0 or R1');
  const isPrivateFile = relFile.startsWith(PRIVATE_PREFIX);
  if ((tier === 'R0' || tier === 'R1') && !isPrivateFile) add('error', 'rights.location', `${tier} lesson must live under content/private/lessons`);
  const evRef = S.evidence && S.evidence.ref;
  if ((tier === 'R0' || tier === 'R1') && evRef && !evRef.startsWith(PRIVATE_PREFIX)) add('error', 'rights.location', `${tier} evidence must live under content/private/evidence`);
  const ev = S.evidence ? loadEvidence(evRef, add, 'source') : null;
  let unitText = '';
  if (ev) {
    if (ev.rights_tier && ev.rights_tier !== tier) add('error', 'rights.mismatch', `lesson tier ${tier} differs from evidence tier ${ev.rights_tier}`);
    if (ev.rights_tier === 'R0' && !evRef.startsWith(PRIVATE_PREFIX)) add('error', 'rights.location', 'R0 evidence must live under content/private/evidence');
    const unit = ev.units.find((u) => u.id === S.evidence.unit);
    if (!unit) add('error', 'evidence.unit', `unit ${S.evidence.unit} not in ${evRef}`);
    else unitText = unit.text;
  }
  if (opts.window && DATE.test(S.published || '') && !(opts.window.start <= S.published && S.published <= opts.window.end)) {
    add('error', 'source.window', `published ${S.published} outside window ${opts.window.start}..${opts.window.end}`);
  }

  // 4. passage
  const P = L.passage;
  const sentences = Array.isArray(P.sentences) ? P.sentences : [];
  if (!sentences.length || sentences.length > 5 || sentences.some((s) => typeOf(s) !== 'string' || !s.trim())) add('error', 'passage.sentences', 'passage needs 1–5 non-empty sentences');
  if (unitText && sentences.length) checkPassageAgainst(unitText, sentences, P.contiguous !== false, P.omissions, add, 'passage');
  const joined = sentences.join(' ');

  // 5. numbers
  const labelled = new Set((L.facts || []).map((f) => qkey(f.text)));
  (L.facts || []).forEach((f) => {
    ['measure', 'unit', 'period', 'kind', 'by'].forEach((k) => { if (!f[k]) add('warn', 'facts.field', `fact "${f.text}" missing ${k}`); });
    if (!locate(joined, f.text).found) add('error', 'facts.absent', `fact "${f.text}" not in passage`);
  });
  (joined.match(QUANTITY) || []).forEach((q) => {
    if (!labelled.has(qkey(q))) add('warn', 'facts.unlabelled', `number "${q}" has no fact label`);
  });

  // 6. hook and evidence task
  checkChoiceBlock(L.hook, 'hook', add, traps, strict, true);
  const E = L.evidence_task;
  if (!Array.isArray(E.choices) || E.choices.length < 2) add('error', 'evidence.choices', 'evidence_task needs at least 2 choices');
  const ne = Array.isArray(E.choices) ? E.choices.length : 0;
  if (!(Number.isInteger(E.answer) && E.answer >= 0 && E.answer < ne)) add('error', 'evidence.answer', 'evidence_task answer out of range');
  if (!Array.isArray(E.feedback) || E.feedback.length !== ne) add('error', 'evidence.feedback', 'evidence_task choices and feedback differ in count');

  // 7. glossary
  if (L.glossary.length > 4) add('warn', 'glossary.count', 'more than 4 glossary entries');
  L.glossary.forEach((g) => {
    const r = locate(joined, g.term);
    if (!r.found) add('error', 'glossary.absent', `term "${g.term}" not in passage`);
    else if (!r.exact) add('warn', 'glossary.case', `term "${g.term}" differs in case from the passage`);
    if (!g.meaning || !g.context) add('warn', 'glossary.field', `term "${g.term}" needs meaning and context`);
  });

  // 8. output task
  const O = L.output_task;
  if (JSON.stringify(O.frame) !== JSON.stringify(['fact', 'interpretation', 'limit'])) add('error', 'output.frame', 'output_task.frame must be ["fact","interpretation","limit"]');
  if (!Array.isArray(O.placeholders) || O.placeholders.length !== 3) add('warn', 'output.placeholders', 'output_task needs 3 placeholders');
  if (!O.reference) add('warn', 'output.reference', 'output_task.reference missing');
  if (!Array.isArray(O.self_check) || !O.self_check.length) add('warn', 'output.self_check', 'output_task.self_check missing');

  // 9. transfer
  const T = L.transfer;
  if (T === null) {
    add(status === 'published' ? 'error' : 'gap', 'transfer.missing', 'no transfer item: cannot test the trap on new material');
  } else {
    if (!['original', 'official'].includes(T.kind)) add('error', 'transfer.kind', 'transfer.kind must be original or official');
    if (!T.label) add('error', 'transfer.label', 'transfer.label missing');
    if (T.kind === 'original' && !/fictional/i.test(T.label || '')) add('warn', 'transfer.label', 'original transfer label should say it is fictional');
    if (!Array.isArray(T.passage) || !T.passage.length) add('error', 'transfer.passage', 'transfer.passage missing');
    checkChoiceBlock(T, 'transfer', add, traps, strict, true);
    if (T.kind === 'official') {
      const ts = T.source || {};
      const tev = ts.evidence ? loadEvidence(ts.evidence.ref, add, 'transfer') : null;
      if (!tev) add('error', 'transfer.source', 'official transfer needs source.evidence');
      else {
        const u = tev.units.find((x) => x.id === ts.evidence.unit);
        if (!u) add('error', 'evidence.unit', `transfer unit ${ts.evidence.unit} missing`);
        else checkPassageAgainst(u.text, T.passage, true, [], add, 'transfer');
        if (tev.rights_tier && tev.rights_tier !== 'R2' && tev.rights_tier !== tier) add('error', 'rights.mismatch', 'transfer evidence tier does not fit the lesson');
      }
    }
  }

  // 10. language: English fields contain no Chinese; Chinese only in scaffold_zh
  const en = [
    ['label', L.label], ['topic', L.topic], ['source.display', S.display],
    ['hook.prompt', L.hook.prompt], ['hook.context', L.hook.context],
    ...(L.hook.options || []).map((x, i) => [`hook.options[${i}]`, x]),
    ...(L.hook.feedback || []).map((x, i) => [`hook.feedback[${i}]`, x]),
    ['evidence_task.prompt', E.prompt], ...(E.choices || []).map((x, i) => [`evidence_task.choices[${i}]`, x]),
    ...(E.feedback || []).map((x, i) => [`evidence_task.feedback[${i}]`, x]),
    ...L.glossary.flatMap((g, i) => [[`glossary[${i}].meaning`, g.meaning], [`glossary[${i}].context`, g.context]]),
    ['output_task.prompt', O.prompt], ['output_task.reference', O.reference], ['output_task.reference_note', O.reference_note],
    ...(O.placeholders || []).map((x, i) => [`output_task.placeholders[${i}]`, x]),
    ...(O.self_check || []).map((x, i) => [`output_task.self_check[${i}]`, x]),
  ];
  if (T) {
    en.push(['transfer.label', T.label], ['transfer.prompt', T.prompt],
      ...(T.passage || []).map((x, i) => [`transfer.passage[${i}]`, x]),
      ...(T.options || []).map((x, i) => [`transfer.options[${i}]`, x]),
      ...(T.feedback || []).map((x, i) => [`transfer.feedback[${i}]`, x]));
  }
  en.forEach(([k, v]) => {
    if (v == null || v === '') add('error', 'lang.empty', `English field ${k} is empty`);
    else if (CJK.test(v)) add('error', 'lang.cjk_in_en', `English field ${k} contains Chinese`);
  });
  const Z = L.scaffold_zh || {};
  const same = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length;
  if (!Z.translation) add('warn', 'lang.zh_translation', 'scaffold_zh.translation missing');
  if (!Z.hook || !same(Z.hook.options, L.hook.options) || !same(Z.hook.feedback, L.hook.feedback) || !Z.hook.prompt) add('warn', 'lang.zh_coverage', 'scaffold_zh.hook incomplete');
  if (!Z.evidence_task || !same(Z.evidence_task.feedback, E.feedback) || !Z.evidence_task.prompt) add('warn', 'lang.zh_coverage', 'scaffold_zh.evidence_task incomplete');
  if (!Array.isArray(Z.glossary) || Z.glossary.length !== L.glossary.length || Z.glossary.some((g, i) => g.term !== L.glossary[i].term || !g.meaning)) add('warn', 'lang.zh_coverage', 'scaffold_zh.glossary incomplete');
  if (!Z.output_task || !same(Z.output_task.self_check, O.self_check) || !Z.output_task.prompt) add('warn', 'lang.zh_coverage', 'scaffold_zh.output_task incomplete');
  if (T && (!Z.transfer || !same(Z.transfer.options, T.options) || !same(Z.transfer.feedback, T.feedback) || !Z.transfer.prompt)) add('warn', 'lang.zh_coverage', 'scaffold_zh.transfer incomplete');

  // 11. review and status gates
  const reviews = (L.review && L.review.expert_review) || [];
  if (strict && !reviews.length) add('error', 'review.missing', `status ${status} requires an expert_review record`);
  if (!reviews.length && !strict) add('gap', 'review.expert', 'no expert review recorded yet');
  reviews.forEach((r, i) => {
    if (!r.by || !DATE.test(r.date || '') || !['pass', 'changes_applied', 'changes_requested'].includes(r.result)) add('error', 'review.field', `expert_review[${i}] needs by, date and a valid result`);
  });
  if (status === 'published' && reviews.some((r) => r.result === 'changes_requested')) add('error', 'review.open', 'published lesson has unresolved review requests');

  return finish();

  function finish() {
    const t = (L.source && L.source.rights && L.source.rights.tier) || null;
    const channels = Object.entries(CHANNELS).filter(([, tiers]) => tiers.includes(t)).map(([c]) => c);
    if (opts.channel) {
      if (!CHANNELS[opts.channel]) add('error', 'channel.unknown', `unknown channel ${opts.channel}`);
      else if (!channels.includes(opts.channel)) add('error', 'channel.denied', `${t} content cannot go to ${opts.channel}`);
      else if (PUBLIC_CHANNELS.includes(opts.channel) && status === 'draft') add('error', 'channel.status', `${opts.channel} needs status reviewed or published`);
    }
    return { file: relFile, id: L.id || null, tier: t, status: status || null, channels, issues };
  }
}

function collectLessonFiles(args) {
  if (args.length) return args.map((a) => path.resolve(a));
  const files = [];
  for (const dir of LESSON_DIRS) {
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).sort()) if (f.endsWith('.json')) files.push(path.join(dir, f));
  }
  return files;
}

function loadJSON(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function checkFiles(files, opts = {}) {
  const results = [];
  const seen = new Map();
  for (const file of files) {
    let lesson;
    try {
      lesson = loadJSON(file);
    } catch (e) {
      results.push({ file: rel(file), id: null, tier: null, status: null, channels: [], issues: [{ level: 'error', code: 'json', msg: e.message }] });
      continue;
    }
    const r = checkLesson(file, lesson, opts);
    if (r.id && seen.has(r.id)) r.issues.push({ level: 'error', code: 'id.duplicate', msg: `id also used in ${seen.get(r.id)}` });
    if (r.id) seen.set(r.id, r.file);
    results.push(r);
  }
  const count = (lvl) => results.reduce((n, r) => n + r.issues.filter((i) => i.level === lvl).length, 0);
  return { results, totals: { lessons: results.length, errors: count('error'), warns: count('warn'), gaps: count('gap') } };
}

function main(argv) {
  const args = [];
  const opts = {};
  let jsonOut = null;
  let quiet = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--channel') opts.channel = argv[++i];
    else if (argv[i] === '--json') jsonOut = argv[++i];
    else if (argv[i] === '--quiet') quiet = true;
    else args.push(argv[i]);
  }
  const files = collectLessonFiles(args);
  const report = checkFiles(files, opts);
  if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ generated_at: new Date().toISOString(), channel: opts.channel || null, ...report }, null, 2));
  for (const r of report.results) {
    const e = r.issues.filter((i) => i.level === 'error').length;
    const w = r.issues.filter((i) => i.level === 'warn').length;
    const g = r.issues.filter((i) => i.level === 'gap').length;
    console.log(`${e ? 'FAIL' : 'ok  '} ${String(r.id).padEnd(22)} ${String(r.tier).padEnd(3)} ${String(r.status).padEnd(9)} error ${e} warn ${w} gap ${g}  ${r.file}`);
    if (!quiet) for (const i of r.issues) console.log(`       [${i.level}] ${i.code}: ${i.msg}`);
  }
  const t = report.totals;
  console.log(`lessons ${t.lessons} · error ${t.errors} · warn ${t.warns} · gap ${t.gaps}${opts.channel ? ` · channel ${opts.channel}` : ''}`);
  return t.errors ? 1 : 0;
}

module.exports = { checkLesson, checkFiles, collectLessonFiles, loadJSON, loadTraps, locate, normStrict, CHANNELS, ROOT, QUANTITY };

if (require.main === module) process.exitCode = main(process.argv.slice(2));
