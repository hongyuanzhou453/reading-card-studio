#!/usr/bin/env node
'use strict';
// Tests for scripts/exhibits/draft_exhibit.cjs (读图出题规则 v1). Synthetic cases always run; the real x01 lesson
// and the Exhibit 96 table spec run when the private repo is present (they hold a bank's numbers).
const fs = require('fs'), path = require('path'), assert = require('assert');
const C = require('../check_shelf.cjs');
const D = require('./draft_exhibit.cjs');
let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('ok   ' + name); } catch (e) { fail++; console.log('FAIL ' + name + ' — ' + e.message); } }
const clone = o => JSON.parse(JSON.stringify(o));
const hookOf = (r, id) => r.hooks.find(h => h.pattern === id);

// Synthetic: three made-up groups, rate = dark ÷ light, a printed weighted average of 30%.
const SYN = {id: 'ex1', number: 'Exhibit 1', page: 1, type: 'bar-line', category_label: 'Group', title: 'Sample Capacity by Group', units: 'GW, %',
  categories: ['Group A', 'Group B', 'Group C'],
  series: [{key: 'all', label: 'All GW', mark: 'bar', unit: 'GW', values: [10, 20, 70]}, {key: 'ok', label: 'Firm GW', mark: 'bar', unit: 'GW', values: [8, 12, 10]}, {key: 'rate', label: 'Firm Rate', mark: 'line', unit: '%', values: [80, 60, 14]}],
  refs: [{label: 'Average', unit: '%', value: 30, printed: true}], axes: {bar: [0, 100], line: [0, 100]},
  note: 'Only planned projects. Excludes running ones', source: 'Vendor, Bank analysis and estimates'};

test('patterns, finds and phrases are defined; every trap exists in traps.json', () => {
  const traps = new Set(JSON.parse(fs.readFileSync(path.join(C.ROOT, 'docs/curriculum/traps.json'), 'utf8')).traps.map(t => t.id));
  for (const [id, p] of Object.entries(D.PATTERNS)) assert(p.trap === null || traps.has(p.trap), id + ' ' + p.trap);
  assert(Object.keys(D.FINDS).length >= 6 && D.PHRASES.length >= 12);
});
test('rulebook lists every pattern and find id (no drift)', () => {
  const doc = fs.readFileSync(path.join(C.ROOT, 'docs/specs/读图出题规则_v1_2026-10-24.md'), 'utf8');
  for (const id of Object.keys(D.PATTERNS).concat(Object.keys(D.FINDS))) assert(doc.includes(id), id + ' missing from the rulebook');
  for (const p of D.PHRASES) assert(doc.includes(p.phrase), 'phrase missing from the rulebook: ' + p.phrase);
});
test('rounding interval: 5 ÷ 8 printed as 72% passes, 80% does not', () => {
  const iv = D.interval(5, 8, 72); assert(72 >= iv[0] && 72 <= iv[1]); assert(80 > iv[1]);
});
test('synthetic: ratio found, totals detected, all patterns that apply', () => {
  const s = clone(SYN); delete s.series[2].ratio;
  const r = D.analyse([s], null).results[0];
  assert(r.checks.some(c => c.code === 'ratio.found'), JSON.stringify(r.checks));
  assert(r.checks.some(c => c.code === 'ref.totals'));
  assert.deepEqual(r.exhibit.series[2].ratio, ['ok', 'all']);
  assert.strictEqual(r.exhibit.totals, true);
  for (const id of ['X-01', 'X-02', 'X-03', 'X-04', 'X-10']) assert(hookOf(r, id), id + ' missing');
  assert(!hookOf(r, 'X-09'), 'no rounding outliers here');
});
test('synthetic: X-02 distractors are false statements, and every draft binds wrong options to traps', () => {
  const r = D.analyse([clone(SYN)], null).results[0], d = hookOf(r, 'X-02').draft;
  assert.strictEqual(d.answer, 0); assert.deepEqual(d.traps, [null, 'T03', 'T03']);
  assert(/Group C has less Firm GW than any other/.test(d.options[1]), 'Group C (10) is not the smallest (8)');
  for (const h of r.hooks.filter(h => h.draft)) h.draft.traps.forEach((t, i) => assert(i === h.draft.answer ? t === null : !!t, h.pattern + ' option ' + i));
});
test('synthetic: with a declared ratio, a rate outside the rounding interval is an error', () => {
  const s = clone(SYN); s.series[2].ratio = ['ok', 'all']; s.series[2].values[0] = 95;
  const out = D.analyse([s], null);
  assert(out.errors > 0 && out.results[0].checks.some(c => c.code === 'ratio.round' && c.level === 'error'));
});
test('synthetic: without a ratio, an off rate only means no ratio was found (warning)', () => {
  const s = clone(SYN); s.series[2].values[0] = 95;
  const out = D.analyse([s], null);
  assert(out.errors === 0 && out.results[0].checks.some(c => c.code === 'ratio.none' && c.level === 'warn'));
});
test('synthetic: an average that does not match the totals is flagged as a subset', () => {
  const s = clone(SYN); s.refs[0].value = 50;
  assert(D.analyse([s], null).results[0].checks.some(c => c.code === 'ref.subset'));
});
test('synthetic: find tasks never repeat a target, even when that leaves fewer than 3', () => {
  const r = D.analyse([clone(SYN)], null).results[0];
  assert.strictEqual(new Set(r.find.map(f => f.target)).size, r.find.length);
  assert.deepEqual(r.find.map(f => f.target), ['Group C', 'Group A'], JSON.stringify(r.find));
  assert.deepEqual(r.find.map(f => f.pattern), ['F-01', 'F-02']);
});
test('synthetic: ties are never a find target', () => {
  const s = clone(SYN); s.series[0].values = [70, 20, 70];
  const r = D.analyse([s], null).results[0];
  assert(!r.findAll.some(c => c.pattern === 'F-01'), 'two tallest light bars: no F-01');
});
test('synthetic: drafts keep TODO where a paraphrase is needed, and check_shelf rejects them in a lesson', () => {
  const r = D.analyse([clone(SYN)], null).results[0];
  assert(/TODO\(/.test(r.frame.note) && /TODO\(/.test(r.frame.source));
  const exFile = path.join(C.ROOT, 'content/shelf/tech_exhibits.json');
  if (!fs.existsSync(exFile)) return;
  const l = clone(JSON.parse(fs.readFileSync(exFile, 'utf8')).lessons.find(x => Array.isArray(x.doc.exhibits)));
  l.doc.exhibits[0].frame.note = r.frame.note;
  assert(C.checkLesson(exFile, l).issues.some(i => i.code === 'draft.placeholder'));
});
test('synthetic: two-period table finds rate-down-amount-up and points-not-percent', () => {
  const t = {id: 'ex2', number: 'Exhibit 2', page: 2, type: 'table', title: 'Sample Rates by Group', units: 'GW', row_label: 'Group', rows: ['Group A', 'Group B'], periods: ['Jan', 'Feb'],
    columns: [{key: 'all', label: 'All GW', unit: 'GW'}, {key: 'ok', label: 'Firm GW', unit: 'GW'}, {key: 'rate', label: 'Firm Rate', unit: '%'}],
    values: {Jan: {all: [50, 40], ok: [40, 20], rate: [80, 50]}, Feb: {all: [80, 40], ok: [56, 18], rate: [70, 45]}}, note: 'Only planned projects', source: 'Vendor'};
  const r = D.analyse([t], null).results[0];
  const x5 = hookOf(r, 'X-05'), x6 = hookOf(r, 'X-06');
  assert(x5 && /Group A/.test(x5.draft.prompt) && /rose from 40 to 56/.test(x5.draft.options[1]), JSON.stringify(x5 && x5.draft));
  assert(x6 && /by 10 percentage points/.test(x6.draft.options[1]) && /by 10%/.test(x6.draft.options[0]), JSON.stringify(x6 && x6.draft));
});

// C-014b: printed tables are rendered now, so the tool emits a table exhibit the checker accepts once the TODOs are written.
const TAB = () => ({id: 'ex3', number: 'Exhibit 3', page: 3, type: 'table', title: 'Pipeline by Region MoM Overview', units: 'GW', row_label: 'Region', category_noun: 'region',
  rows: ['North', 'South', 'West'], periods: ['Jan-26', 'Feb-26'],
  columns: [{key: 'all', label: 'All GW', unit: 'GW', say: 'all capacity'}, {key: 'ok', label: 'Firm GW', unit: 'GW', say: 'firm capacity'}, {key: 'rate', label: 'Firm Rate', unit: '%'}],
  values: {'Jan-26': {all: [10, 20, 30], ok: [8, 6, 3], rate: [80, 30, 10]}, 'Feb-26': {all: [30, 21, 32], ok: [22, 6, 3], rate: [73, 29, 9]}},
  total: {label: 'Total', values: {'Jan-26': {all: 60, ok: 17, rate: 28}, 'Feb-26': {all: 83, ok: 31, rate: 37}}},
  note: 'Only planned projects. Excludes running ones', source: 'Vendor, Bank analysis and estimates'});
const fillTodo = v => typeof v === 'string' ? v.replace(/TODO\([^)]*\)/g, 'Our own words.') : Array.isArray(v) ? v.map(fillTodo) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fillTodo(x)])) : v;
test('table: ratio found in both periods, printed total checked, emitted exhibit passes the checker once TODOs are written', () => {
  const r = D.analyse([TAB()], null).results[0];
  assert(r.checks.some(c => c.code === 'ratio.found') && r.checks.some(c => c.code === 'total' && c.level === 'ok'), JSON.stringify(r.checks));
  assert.deepEqual(r.exhibit.columns[2].ratio, ['ok', 'all']);
  assert(!('say' in r.exhibit.columns[0]) && !('category_noun' in r.exhibit), 'spec-only fields stripped');
  assert(/TODO\(/.test(r.exhibit.frame.note), 'note stays a TODO');
  const errs = []; C.checkExhibits({kind: 'guide', doc: {exhibits: [fillTodo(r.exhibit)]}}, (c, m) => errs.push(c + ' ' + m));
  assert.deepEqual(errs, []);
});
test('table: every row rate fell, the all-rows rate rose (mix, X-04), and the group that grew is named', () => {
  const r = D.analyse([TAB()], null).results[0], h = hookOf(r, 'X-04');
  assert(h && /28% to 37%/.test(h.why) && /North/.test(h.draft.options[0]), JSON.stringify(h));
  assert(hookOf(r, 'X-05') && hookOf(r, 'X-07'), 'rate down, amount up; MoM in the title');
});
test('table: a printed total that is not the sum of its rows is an error', () => {
  const t = TAB(); t.total.values['Jan-26'].all = 70;
  assert(D.analyse([t], null).results[0].checks.some(c => c.code === 'total' && c.level === 'error'));
});
test('table: headings with different units where the rate works on the raw numbers are flagged', () => {
  const t = TAB(); t.columns[1].label = 'Firm MW'; t.columns[1].unit = 'MW';
  assert(D.analyse([t], null).results[0].checks.some(c => c.code === 'unit' && c.level === 'warn'));
  const u = TAB(); u.columns[1].label = 'Firm MW'; // recorded as GW: a known slip, explained in the units frame
  const r = D.analyse([u], null).results[0];
  assert(r.checks.some(c => c.code === 'unit' && c.level === 'note') && /Firm MW heading says MW, but its numbers are GW/.test(r.frame.units));
});
test('table: one period still gets a frame and column finds, but no change patterns', () => {
  const t = TAB(); t.periods = ['Feb-26']; t.values = {'Feb-26': t.values['Feb-26']}; t.total.values = {'Feb-26': t.total.values['Feb-26']};
  const r = D.analyse([t], null).results[0];
  assert(!hookOf(r, 'X-05') && !hookOf(r, 'X-06') && !hookOf(r, 'X-07'));
  assert(r.find.length >= 2 && r.find.every(f => f.pattern !== 'F-07'), JSON.stringify(r.find));
  assert(/for each region, Feb-26\./.test(r.frame.title), r.frame.title);
});
test('table: find tasks mix reading across a row and down a column, never repeating a target', () => {
  const r = D.analyse([TAB()], null).results[0];
  assert.strictEqual(new Set(r.find.map(f => f.target)).size, r.find.length);
  const ids = r.find.map(f => f.pattern);
  assert(ids.includes('F-07') && ids.some(id => id === 'F-01' || id === 'F-02'), ids.join());
});

// C-014c: waterfalls. Synthetic: 100 GW, two records out, three haircuts in turn, 30 GW left.
const FALL = () => ({id: 'ex5', number: 'Exhibit 5', page: 5, type: 'waterfall', title: 'Sample Pipeline by Haircut', units: 'GW', unit: 'GW',
  steps: [{label: 'Database Total', kind: 'total', value: 100}, {label: 'Closed', kind: 'step', value: -10}, {label: 'Cancelled', kind: 'step', value: -10},
    {label: 'Stage haircut', kind: 'step', value: -20}, {label: 'Tenant haircut', kind: 'step', value: -15}, {label: 'Developer haircut', kind: 'step', value: -15},
    {label: 'Credible total', kind: 'total', value: 30}],
  source: 'Vendor, Bank analysis'});
test('waterfall: totals walk within rounding; X-01 base, X-03 judged steps, X-11 in turn; emitted exhibit passes once TODOs are written', () => {
  const r = D.analyse([FALL()], null).results[0];
  assert(r.checks.some(c => c.code === 'total' && c.level === 'ok') && r.checks.some(c => c.code === 'note' && c.level === 'warn'), JSON.stringify(r.checks));
  const x1 = hookOf(r, 'X-01'), x3 = hookOf(r, 'X-03'), x11 = hookOf(r, 'X-11');
  assert(x1 && /38% of 80 GW/.test(x1.draft.prompt) && /30% of the 100 GW/.test(x1.draft.prompt) && /closed and cancelled/.test(x1.draft.options[1]), JSON.stringify(x1 && x1.draft));
  assert(x3 && /^The three haircuts/.test(x3.draft.options[2]) && /Closed and Cancelled are records/.test(x3.draft.feedback[0]), JSON.stringify(x3 && x3.draft));
  assert(x11 && x11.draft.answer === 0 && /15 of 45 GW is about 33%, 15 of 60 GW about 25%/.test(x11.draft.options[0]), JSON.stringify(x11 && x11.draft));
  for (const h of r.hooks.filter(h => h.draft)) h.draft.traps.forEach((t, i) => assert(i === h.draft.answer ? t === null : !!t, h.pattern + ' option ' + i));
  assert(!hookOf(r, 'X-09'), 'the steps add up exactly');
  const errs = []; C.checkExhibits({kind: 'guide', doc: {exhibits: [fillTodo(r.exhibit)]}}, (c, m) => errs.push(c + ' ' + m));
  assert.deepEqual(errs, []);
});
test('waterfall: finds are the biggest haircut, the largest share of what is left and the step to a known level; ties are skipped', () => {
  const r = D.analyse([FALL()], null).results[0];
  assert.deepEqual(r.find.map(f => f.target), ['Stage haircut', 'Developer haircut', 'Cancelled'], JSON.stringify(r.find));
  assert.deepEqual(r.find.map(f => f.pattern), ['F-01', 'F-02', 'F-09']);
  assert(!r.findAll.some(c => /smallest/.test(c.ask)), 'Closed and Cancelled tie for the smallest step');
});
test('waterfall: a total the steps cannot reach is an error; a gap within rounding is X-09', () => {
  const a = FALL(); a.steps[6].value = 40;
  assert(D.analyse([a], null).results[0].checks.some(c => c.code === 'total' && c.level === 'error'));
  const b = FALL(); b.steps[6].value = 31;
  const r = D.analyse([b], null).results[0];
  assert(r.checks.some(c => c.code === 'total' && c.level === 'ok') && /add up to 30, printed 31/.test(hookOf(r, 'X-09').why));
});
test('waterfall: a spec without a starting total is refused', () => {
  const a = FALL(); a.steps[0].kind = 'step';
  assert(D.analyse([a], null).results[0].checks.some(c => c.code === 'spec' && c.level === 'error'));
});

// The real lesson: the tool must reproduce what was chosen by hand for x01.
const exFile = path.join(C.ROOT, 'content/shelf/tech_exhibits.json');
if (fs.existsSync(exFile)) {
  const l = JSON.parse(fs.readFileSync(exFile, 'utf8')).lessons.find(x => Array.isArray(x.doc.exhibits));
  const text = fs.readFileSync(path.join(C.ROOT, 'content/private', l.source.report_text), 'utf8');
  const out = D.analyse(l.doc.exhibits, text), ex4 = out.results.find(r => r.id === 'ex4'), ex3 = out.results.find(r => r.id === 'ex3');
  test('x01: no number errors; printed labels found in the report', () => { assert.strictEqual(out.errors, 0, JSON.stringify(out.results.map(r => r.checks.filter(c => c.level === 'error')))); assert(ex4.checks.some(c => c.code === 'printed' && c.level === 'ok')); });
  test('x01 ex4: 35% = 170 ÷ 488, so totals hold', () => assert(ex4.checks.some(c => c.code === 'ref.totals' && /170 ÷ 488/.test(c.msg))));
  test('x01 ex4: the three hand-written questions are patterns X-01, X-02 (Others), X-03', () => {
    assert(hookOf(ex4, 'X-01') && hookOf(ex4, 'X-03'));
    assert.deepEqual(hookOf(ex4, 'X-02').draft.evidence, ['ex4:others']);
    assert.deepEqual(l.questions.map(q => q.evidence[0]), ['ex4:note', 'ex4:others', 'ex4:source']);
  });
  test('x01 ex4: the drafted find tasks are the three chosen by hand', () => assert.deepEqual(ex4.find.map(f => f.target), l.doc.exhibits.find(e => e.id === 'ex4').find.map(f => f.target)));
  test('x01 ex3: every developer above the average, explained by Others in Exhibit 4', () => assert(/Others \(268 GW at 11%\) pulls it down/.test(hookOf(ex3, 'X-04').draft.options[0])));
  test('x01 ex3: rounding outliers are Google, Stack Infra. and Digital Realty', () => { const w = hookOf(ex3, 'X-09').why; for (const c of ['Google', 'Stack Infra.', 'Digital Realty']) assert(w.includes(c), w); });
  test('x01 ex3: the hand-written find targets are among the candidates', () => { const got = ex3.findAll.map(f => f.target); for (const f of l.doc.exhibits.find(e => e.id === 'ex3').find) assert(got.includes(f.target), f.target); });
}
const exSpec = path.join(C.ROOT, 'content/private/exhibits/specs/20260908-bernstein-dc-pipeline_ex96.json');
if (fs.existsSync(exSpec)) {
  const spec = JSON.parse(fs.readFileSync(exSpec, 'utf8')), text = fs.readFileSync(path.join(C.ROOT, 'content/private', spec.report_text), 'utf8');
  const out = D.analyse(spec.exhibits, text), r = out.results.find(x => x.id === 'ex96'), r92 = out.results.find(x => x.id === 'ex92');
  test('ex96 table: labels in the report, ratio found in both months', () => { assert(r.checks.some(c => c.code === 'printed' && c.level === 'ok'), JSON.stringify(r.checks)); assert(r.checks.some(c => c.code === 'ratio.found')); });
  test('ex96 table: hyperscalers 83% → 79% while credible capacity rose 53 → 73 (X-05)', () => assert(/rose from 53 to 73 GW/.test(hookOf(r, 'X-05').draft.options[1])));
  test('ex96 table: neoclouds 35% → 30% is 5 points, not 5% (X-06)', () => { const d = hookOf(r, 'X-06').draft; assert(/fell by 5 percentage points/.test(d.options[1]) && /fell by 5%/.test(d.options[0]) && /14 percentage points/.test(d.options[2])); });
  test('ex96 table: the printed header quirk is passed on', () => assert(r.checks.some(c => c.code === 'quirk' && /Company Scores/.test(c.msg))));
  if (r92) {
    test('ex96 table: its rows add up to Exhibit 92\'s printed total, so totals hold', () => assert(r.checks.some(c => c.code === 'totals' && /Exhibit 92/.test(c.msg)) && r.exhibit.totals === true));
    test('ex96 table: every type\'s rate fell or held, yet 33% → 35% overall: hyperscalers and colocation (X-04 mix)', () => { const h = hookOf(r, 'X-04'); assert(h && /46 of the 78 GW/.test(h.why) && /Hyperscaler \(Self\) and Colocation/.test(h.draft.options[0]), JSON.stringify(h)); });
    test('ex96 table: MoM in the title gives X-07', () => assert(/a year earlier/.test(hookOf(r, 'X-07').draft.options[1])));
    test('ex92 table: Credible MW is a printed slip explained in the units frame; the total row matches within rounding', () => {
      assert(r92.checks.some(c => c.code === 'unit' && /Credible MW/.test(c.msg)) && /Credible MW heading says MW, but its numbers are GW/.test(r92.frame.units));
      assert(r92.checks.some(c => c.code === 'total' && c.level === 'ok') && /410, the printed total says 411/.test(hookOf(r92, 'X-09').why));
    });
  }
}
// The x02 table lesson: the tool's candidates include what was chosen by hand.
if (fs.existsSync(exFile)) {
  const x02 = JSON.parse(fs.readFileSync(exFile, 'utf8')).lessons.find(x => Array.isArray(x.doc.exhibits) && x.doc.exhibits.some(e => e.type === 'table'));
  if (x02) {
    const text = fs.readFileSync(path.join(C.ROOT, 'content/private', x02.source.report_text), 'utf8'), out = D.analyse(x02.doc.exhibits, text);
    test('x02: no number errors in either table', () => assert.strictEqual(out.errors, 0, JSON.stringify(out.results.map(r => r.checks.filter(c => c.level === 'error')))));
    test('x02: the three questions are patterns X-07, X-05 (hyperscalers) and X-06 (neoclouds)', () => {
      const r = out.results.find(x => x.id === 'ex96');
      assert(hookOf(r, 'X-07') && hookOf(r, 'X-05') && hookOf(r, 'X-06'));
      assert.deepEqual(x02.questions.map(q => q.evidence[0]), ['ex96:key', hookOf(r, 'X-05').draft.evidence[0], hookOf(r, 'X-06').draft.evidence[0]]);
    });
    test('x02: the hand-written find targets are among the candidates', () => { for (const ex of x02.doc.exhibits) { const got = out.results.find(x => x.id === ex.id).findAll.map(f => f.target); for (const f of ex.find) assert(got.includes(f.target), ex.id + ' ' + f.target); } });
  }
}
// The x03 waterfall lesson (private until approved): the tool reproduces the three patterns and the find targets chosen by hand.
const fallFile = path.join(C.ROOT, 'content/private/shelf/exhibits_tech.json');
const x03 = fs.existsSync(fallFile) ? JSON.parse(fs.readFileSync(fallFile, 'utf8')).lessons.find(x => Array.isArray(x.doc.exhibits) && x.doc.exhibits.some(e => e.type === 'waterfall')) : null;
if (x03) {
  const text = fs.readFileSync(path.join(C.ROOT, 'content/private', x03.source.report_text), 'utf8'), out = D.analyse(x03.doc.exhibits, text), r = out.results[0];
  test('x03: labels in the report, no number errors; the steps add up to 169, printed 170 (X-09)', () => {
    assert.strictEqual(out.errors, 0, JSON.stringify(r.checks));
    assert(r.checks.some(c => c.code === 'printed' && c.level === 'ok'));
    assert(/add up to 169, printed 170/.test(hookOf(r, 'X-09').why));
  });
  test('x03: the three questions are patterns X-01 (base), X-11 (in turn) and X-03 (whose judgment)', () => {
    assert(/35% of 488 GW/.test(hookOf(r, 'X-01').draft.prompt) && /29% of the 582 GW/.test(hookOf(r, 'X-01').draft.prompt));
    assert(/83 of 274 GW is about 30%, 80 of 354 GW about 23%/.test(hookOf(r, 'X-11').draft.options[0]));
    assert(/^The four haircuts/.test(hookOf(r, 'X-03').draft.options[2]));
    assert.deepEqual(x03.questions.map(q => q.evidence[0]), ['X-01', 'X-11', 'X-03'].map(id => hookOf(r, id).draft.evidence[0]));
  });
  test('x03: the hand-written find targets are the three the tool picks', () => assert.deepEqual(r.find.map(f => f.target).sort(), x03.doc.exhibits[0].find.map(f => f.target).sort()));
  const ex2Spec = path.join(C.ROOT, 'content/private/exhibits/specs/20260908-bernstein-dc-pipeline_ex2.json');
  if (fs.existsSync(ex2Spec)) test('x03: the lesson redraws exactly the numbers recorded in the spec', () => assert.deepEqual(x03.doc.exhibits[0].steps, JSON.parse(fs.readFileSync(ex2Spec, 'utf8')).exhibits[0].steps));
}
console.log(`${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
