#!/usr/bin/env node
/*
 * test_check_lessons.cjs — injection tests for scripts/check_lessons.cjs.
 * Every rule gets a case: inject one defect into a clean fixture and require the expected code.
 * Fixtures are written to tmp/test_check_lessons/ (git-ignored) and removed afterwards.
 * Run: node scripts/test_check_lessons.cjs
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { checkLesson, checkFiles, ROOT } = require('./check_lessons.cjs');

const DIR = path.join(ROOT, 'tmp/test_check_lessons');
const EV_REL = 'tmp/test_check_lessons/EV-test.json';
const EV_R0_REL = 'tmp/test_check_lessons/EV-test-r0.json';
const TEXT = 'Retail sales rose 0.3% in May. Sales growth slowed from 0.8% in April. Online sales were flat.';

function fixture() {
  return {
    schema: 'lesson/v1',
    id: 'L-T01-test',
    version: '1.0.0',
    status: 'reviewed',
    label: 'Slower growth, or a fall?',
    topic: 'Test · Retail',
    trap: { primary: 'T01', secondary: ['T04'] },
    source: {
      kind: 'original',
      institution: 'Test fixture',
      title: 'Fixture text',
      published: '2026-10-21',
      display: 'Test fixture · 21 Oct 2026',
      evidence: { ref: EV_REL, unit: 'u1' },
      rights: { tier: 'R3', basis: 'Original test text.' },
    },
    passage: { sentences: ['Retail sales rose 0.3% in May.', 'Sales growth slowed from 0.8% in April.'], contiguous: true, omissions: [] },
    facts: [
      { text: '0.3%', measure: 'Retail sales growth', unit: '% m/m', period: 'May', kind: 'reported', by: 'fixture' },
      { text: '0.8%', measure: 'Retail sales growth', unit: '% m/m', period: 'April', kind: 'reported', by: 'fixture' },
    ],
    hook: {
      prompt: 'Did sales fall in May?',
      context: 'Growth slowed.',
      options: ['Yes, sales fell.', 'No, sales still grew, but more slowly.', 'Yes, sales fell 0.5%.'],
      answer: 1,
      feedback: ['Growth slowed; sales still rose.', 'Yes.', 'The 0.5 gap is in percentage points.'],
      option_traps: ['T01', null, 'T02'],
    },
    evidence_task: { prompt: 'Which sentence gives the May figure?', choices: ['Sentence 1', 'Sentence 2'], answer: 0, feedback: ['Yes.', 'That is April.'] },
    glossary: [{ term: 'slowed', meaning: 'Became slower', context: 'The growth rate slowed; sales still rose.' }],
    output_task: {
      prompt: 'Explain the change.',
      frame: ['fact', 'interpretation', 'limit'],
      placeholders: ['Fact…', 'Meaning…', 'Limit…'],
      reference: 'Sales rose, but more slowly.',
      reference_note: 'One way to say it.',
      self_check: ['I did not call slower growth a fall.'],
    },
    transfer: {
      kind: 'original',
      label: 'Practice case (fictional)',
      passage: ['Exports grew 5% and then 1%.'],
      prompt: 'Did exports fall?',
      options: ['Yes.', 'No, they grew more slowly.'],
      answer: 1,
      feedback: ['Growth slowed.', 'Yes.'],
      option_traps: ['T01', null],
    },
    widgets: [],
    scaffold_zh: {
      translation: '五月零售增长0.3%。增速从4月的0.8%放缓。',
      hook: { prompt: '五月销售下降了吗？', context: '增速放慢。', options: ['是。', '没有，只是增速变慢。', '是，下降0.5%。'], feedback: ['增速放慢，销售仍增长。', '对。', '0.5是百分点差。'] },
      evidence_task: { prompt: '哪一句给出五月数字？', feedback: ['对。', '那是四月。'] },
      glossary: [{ term: 'slowed', meaning: '放慢', context: '增速放慢，销售仍增长。' }],
      output_task: { prompt: '解释变化。', placeholders: ['事实', '解释', '边界'], reference_note: '一种说法。', self_check: ['我没有把放缓说成下降。'] },
      transfer: { prompt: '出口下降了吗？', options: ['是。', '没有。'], feedback: ['增速放慢。', '对。'] },
    },
    notes: [],
    review: { expert_review: [{ by: 'test', date: '2026-10-21', scope: 'fixture', result: 'pass', findings: [] }] },
  };
}

function writeEvidence() {
  fs.mkdirSync(DIR, { recursive: true });
  const base = { schema: 'evidence/v1', kind: 'original', institution: 'Test fixture', title: 'Fixture text', published: '2026-10-21', units: [{ id: 'u1', text: TEXT }] };
  fs.writeFileSync(path.join(ROOT, EV_REL), JSON.stringify({ ...base, id: 'EV-test', rights_tier: 'R3' }));
  fs.writeFileSync(path.join(ROOT, EV_R0_REL), JSON.stringify({ ...base, id: 'EV-test-r0', rights_tier: 'R0' }));
}

let failed = 0;
let passed = 0;
function run(name, mutate, expectCode, { level = 'error', file = 'lesson.json', opts = {} } = {}) {
  const lesson = fixture();
  mutate(lesson);
  const result = checkLesson(path.join(DIR, file), lesson, opts);
  const hit = result.issues.find((i) => i.code === expectCode && i.level === level);
  if (hit) {
    passed++;
    console.log(`ok   ${name}`);
  } else {
    failed++;
    console.log(`FAIL ${name}: expected ${level} ${expectCode}; got ${JSON.stringify(result.issues)}`);
  }
}

function main() {
  writeEvidence();
  try {
    const clean = checkLesson(path.join(DIR, 'lesson.json'), fixture(), {});
    const noise = clean.issues.filter((i) => i.level !== 'gap');
    if (noise.length) { failed++; console.log(`FAIL clean fixture has issues: ${JSON.stringify(noise)}`); } else { passed++; console.log('ok   clean fixture passes'); }

    run('changed figure is not verbatim', (L) => { L.passage.sentences[0] = 'Retail sales rose 0.4% in May.'; L.facts[0].text = '0.4%'; }, 'passage.verbatim');
    run('contiguity is enforced', (L) => { L.passage.sentences = ['Retail sales rose 0.3% in May.', 'Online sales were flat.']; }, 'passage.contiguous');
    run('omission must be marked', (L) => { L.passage.sentences = ['Retail sales rose 0.3% in May.', 'Online sales were flat.']; L.passage.contiguous = false; }, 'passage.omission');
    run('Chinese inside an English field', (L) => { L.hook.options[0] = '是的，下降了。'; }, 'lang.cjk_in_en');
    run('glossary term must occur', (L) => { L.glossary[0].term = 'decelerated'; L.scaffold_zh.glossary[0].term = 'decelerated'; }, 'glossary.absent');
    run('answer index in range', (L) => { L.hook.answer = 7; }, 'hook.answer');
    run('feedback count matches options', (L) => { L.hook.feedback.pop(); }, 'hook.feedback');
    run('unknown trap id', (L) => { L.trap.secondary = ['T99']; }, 'trap.unknown');
    run('id matches primary trap', (L) => { L.id = 'L-T02-test'; }, 'trap.id_mismatch');
    run('correct option has no trap', (L) => { L.hook.option_traps[1] = 'T01'; }, 'hook.option_traps');
    run('reviewed lesson binds every distractor', (L) => { L.hook.option_traps[0] = null; }, 'hook.option_traps');
    run('draft lesson only warns on unbound distractor', (L) => { L.status = 'draft'; L.hook.option_traps[0] = null; }, 'hook.option_traps', { level: 'warn' });
    run('published lesson needs a transfer item', (L) => { L.status = 'published'; L.transfer = null; delete L.scaffold_zh.transfer; }, 'transfer.missing');
    run('reviewed lesson needs an expert review', (L) => { L.review.expert_review = []; }, 'review.missing');
    run('labelled fact must be in the passage', (L) => { L.facts[0].text = '1.2%'; }, 'facts.absent');
    run('unlabelled number warns', (L) => { L.facts.pop(); }, 'facts.unlabelled', { level: 'warn' });
    run('R0 lesson cannot sit outside content/private', (L) => { L.source.rights.tier = 'R0'; L.source.evidence.ref = EV_R0_REL; }, 'rights.location');
    run('broker material cannot be R2', (L) => { L.source.kind = 'broker'; L.source.rights.tier = 'R2'; }, 'rights.broker');
    run('lesson tier must match evidence tier', (L) => { L.source.evidence.ref = EV_R0_REL; }, 'rights.mismatch');
    run('R0 content is denied on a public channel', (L) => { L.source.rights.tier = 'R0'; L.source.evidence.ref = EV_R0_REL; }, 'channel.denied', { opts: { channel: 'public_web' } });
    run('draft lesson cannot go to a public channel', (L) => { L.status = 'draft'; }, 'channel.status', { opts: { channel: 'xhs_cards' } });
    run('date window is enforced when given', (L) => { L.source.published = '2026-10-21'; }, 'source.window', { opts: { window: { start: '2026-08-21', end: '2026-09-20' } } });
    run('missing evidence snapshot', (L) => { L.source.evidence.ref = 'tmp/test_check_lessons/missing.json'; }, 'evidence.missing');
    run('missing evidence unit', (L) => { L.source.evidence.unit = 'u9'; }, 'evidence.unit');
    run('frame is fixed', (L) => { L.output_task.frame = ['fact', 'opinion', 'limit']; }, 'output.frame');
    run('Chinese support coverage warns', (L) => { L.scaffold_zh.hook.options.pop(); }, 'lang.zh_coverage', { level: 'warn' });

    // duplicate ids across files
    const a = path.join(DIR, 'a.json');
    const b = path.join(DIR, 'b.json');
    fs.writeFileSync(a, JSON.stringify(fixture()));
    fs.writeFileSync(b, JSON.stringify(fixture()));
    const dup = checkFiles([a, b]);
    if (dup.results[1].issues.some((i) => i.code === 'id.duplicate')) { passed++; console.log('ok   duplicate ids are reported'); } else { failed++; console.log('FAIL duplicate ids are reported'); }
  } finally {
    fs.rmSync(DIR, { recursive: true, force: true });
  }
  console.log(`${passed} passed, ${failed} failed`);
  return failed ? 1 : 0;
}

process.exitCode = main();
