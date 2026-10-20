#!/usr/bin/env node
/*
 * migrate_v02_to_v1.cjs — one-time structural migration of the v0.2 macro readings (R0) to lesson/v1.
 *
 * Input  (R0, local only): docs/macro_interactive_v0_2/lessons.json, docs/macro_interactive_v0_2/selected_evidence.json
 * Output (R0, private):    content/private/evidence/EV-*.json, content/private/lessons/L-*.json
 *
 * Faithful conversion only: wording, answers and Chinese support are copied unchanged. Editorial fixes
 * (review findings F1–F8, transfer items, trap bindings for distractors) are applied afterwards and recorded
 * in each lesson's review.expert_review. Refuses to overwrite existing files unless --force is given.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const SRC_LESSONS = path.join(ROOT, 'docs/macro_interactive_v0_2/lessons.json');
const SRC_EVIDENCE = path.join(ROOT, 'docs/macro_interactive_v0_2/selected_evidence.json');
const OUT_EV = path.join(ROOT, 'content/private/evidence');
const OUT_LESSONS = path.join(ROOT, 'content/private/lessons');
const FORCE = process.argv.includes('--force');

const MAP = {
  china: { id: 'L-T01-china', ev: 'EV-gs-20260920-china-matters', short: 'China Matters', trap: 'T01', also: ['T04', 'T15'] },
  fed: { id: 'L-T08-fed', ev: 'EV-ms-20260916-september-fomc-takeaways', short: 'September FOMC Takeaways', trap: 'T08', also: ['T07', 'T09'] },
  energy: { id: 'L-T10-energy', ev: 'EV-gs-20260910-top-of-mind', short: "What's Top of Mind", trap: 'T10', also: ['T11'] },
  ai: { id: 'L-T14-ai', ev: 'EV-ms-20260911-us-economics-weekly-ai', short: 'US Economics Weekly', trap: 'T14', also: ['T15'] },
  spain: { id: 'L-T02-spain', ev: 'EV-gs-20260920-european-daily-spain', short: 'European Daily: Spain', trap: 'T02', also: ['T03', 'T10'] },
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtDate = (d) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;

function writeOnce(file, data) {
  if (fs.existsSync(file) && !FORCE) {
    console.log(`skip (exists): ${path.relative(ROOT, file)}`);
    return false;
  }
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
  console.log(`wrote ${path.relative(ROOT, file)}`);
  return true;
}

function main() {
  const v02 = JSON.parse(fs.readFileSync(SRC_LESSONS, 'utf8'));
  const sel = JSON.parse(fs.readFileSync(SRC_EVIDENCE, 'utf8'));
  fs.mkdirSync(OUT_EV, { recursive: true });
  fs.mkdirSync(OUT_LESSONS, { recursive: true });
  const srcHash = crypto.createHash('sha256').update(fs.readFileSync(SRC_LESSONS)).digest('hex');

  for (const L of v02.lessons) {
    const m = MAP[L.id];
    if (!m) throw new Error(`no mapping for v0.2 lesson ${L.id}`);
    const rep = sel.reports[L.evidence_report_index];
    const meta = rep.metadata;
    writeOnce(path.join(OUT_EV, `${m.ev}.json`), {
      schema: 'evidence/v1',
      id: m.ev,
      kind: 'pdf',
      institution: L.broker,
      title: L.title,
      published: L.date,
      file: meta.filepath,
      sha256: rep.sha256,
      page_count: rep.page_count,
      rights_tier: 'R0',
      captured_from: 'docs/macro_interactive_v0_2/selected_evidence.json (R006 extraction; whitespace normalized, stray bullet glyphs removed)',
      units: rep.pages.map((p) => ({ id: `p${p.pdf_page}`, text: p.normalized_text })),
    });
    const zh = L.zh || {};
    const lesson = {
      schema: 'lesson/v1',
      id: m.id,
      version: '1.0.0',
      status: 'draft',
      label: L.label,
      topic: L.topic,
      trap: { primary: m.trap, secondary: m.also },
      source: {
        kind: 'broker',
        institution: L.broker,
        title: L.title,
        published: L.date,
        display: `${L.broker} · ${m.short} · ${fmtDate(L.date)} · PDF p. ${L.source_page}`,
        evidence: { ref: `content/private/evidence/${m.ev}.json`, unit: `p${L.source_page}` },
        rights: { tier: 'R0', basis: 'Private broker research in the local library; internal study only (D-008).' },
      },
      passage: {
        sentences: L.sentences,
        contiguous: L.source_contiguous !== false,
        omissions: L.omission_before_sentence != null ? [{ before_sentence: L.omission_before_sentence }] : [],
      },
      facts: [],
      hook: {
        prompt: L.question,
        context: L.intro,
        options: L.options,
        answer: L.correct,
        feedback: L.feedback,
        option_traps: L.options.map(() => null),
      },
      evidence_task: {
        prompt: L.evidence_question,
        choices: L.evidence_labels || L.sentences.map((_, i) => `Sentence ${i + 1}`),
        answer: L.evidence_correct,
        feedback: L.evidence_feedback,
      },
      glossary: L.glossary.map((g) => ({ term: g.term, meaning: g.meaning, context: g.context })),
      output_task: {
        prompt: L.note_prompt,
        frame: ['fact', 'interpretation', 'limit'],
        placeholders: L.note_placeholders,
        reference: L.reference,
        reference_note: L.reference_note,
        self_check: L.self_check,
      },
      transfer: null,
      widgets: L.slider ? ['growth_sign_slider'] : [],
      scaffold_zh: {
        translation: L.translation,
        hook: { prompt: zh.question, context: zh.intro, options: zh.options, feedback: zh.feedback },
        evidence_task: { prompt: zh.evidence_question, feedback: zh.evidence_feedback },
        glossary: L.glossary.map((g) => ({ term: g.term, meaning: g.meaning_zh, context: g.context_zh })),
        output_task: { prompt: zh.note_prompt, placeholders: zh.note_placeholders, reference_note: zh.reference_note, self_check: zh.self_check },
      },
      notes: [`Migrated from v0.2 lessons.json (sha256 ${srcHash.slice(0, 12)}) by scripts/migrate_v02_to_v1.cjs.`],
      review: { expert_review: [] },
    };
    writeOnce(path.join(OUT_LESSONS, `${m.id}.json`), lesson);
  }
}

main();
