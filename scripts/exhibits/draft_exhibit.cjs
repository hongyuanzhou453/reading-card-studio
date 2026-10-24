#!/usr/bin/env node
'use strict';
// 读图出题规则 v1 · draft tool (docs/specs/读图出题规则_v1_2026-10-24.md).
// Input: a transcribed exhibit spec, or a lesson that already has doc.exhibits. Output: a DRAFT with the number
// checks, frame texts, find-it tasks and the question patterns (X-01…X-10) the data supports, with stems,
// options, traps and evidence filled in from the numbers. Claude edits the draft into the lesson. Anything the
// tool cannot write for you is marked TODO(...); check_shelf rejects TODO in lesson files, so a draft cannot
// slip through unedited. Nothing here writes lesson files.
//
//   node scripts/exhibits/draft_exhibit.cjs <spec.json> [--report <text>] [--md out.md] [--json out.json]
//   node scripts/exhibits/draft_exhibit.cjs --lesson <shelf.json> [--id <lesson id>] [--md out.md]
const fs = require('fs'), path = require('path');
const C = require('../check_shelf.cjs');

const PATTERNS = {
  'X-01': {en: 'What is counted', zh: '口径：统计的是什么', trap: 'T15'},
  'X-02': {en: 'Amount vs share', zh: '量与比例', trap: 'T03'},
  'X-03': {en: 'Whose number', zh: '谁的数字', trap: 'T09'},
  'X-04': {en: 'An average is weighted', zh: '平均值被大类拉动', trap: 'T15'},
  'X-05': {en: 'Rate down, amount up', zh: '两期对比：比例降、量升', trap: 'T03'},
  'X-06': {en: 'Points, not percent', zh: '百分点与百分比', trap: 'T02'},
  'X-07': {en: 'Which period', zh: '哪个期间', trap: 'T06'},
  'X-08': {en: 'The title is a claim', zh: '标题是结论', trap: 'T11'},
  'X-09': {en: 'Rounded labels', zh: '四舍五入（不单独出题）', trap: null},
  'X-10': {en: 'Two scales', zh: '双刻度（不单独出题）', trap: null}
};
const FINDS = {
  'F-01': '最大的浅色柱', 'F-02': '比例最高或最低', 'F-03': '离参考线最近', 'F-04': '深色柱第二多',
  'F-05': '两根柱子差得最多', 'F-06': '量的排名和比例的排名差得最远（人工）', 'F-07': '两期之间变化最大（表格）'
};
// 读图表达库 v1: reuse beats novelty; each lesson takes at least 3 of its 6 phrases from here (rules §7).
const PHRASES = [
  {phrase: 'account for', zh: '占（总量的一部分）', for: ['X-02', 'X-04']},
  {phrase: 'the share of', zh: '……所占的比例', for: ['X-02', 'X-05']},
  {phrase: 'well below / well above', zh: '远低于 / 远高于', for: ['X-02', 'X-04']},
  {phrase: 'pull … down / push … up', zh: '拉低 / 推高', for: ['X-04']},
  {phrase: 'weighted by', zh: '按……加权', for: ['X-04']},
  {phrase: 'the bulk of', zh: '……的大部分', for: ['X-04', 'X-02']},
  {phrase: 'more than half of', zh: '超过一半', for: ['X-04', 'X-02']},
  {phrase: 'by contrast', zh: '相比之下', for: ['X-02']},
  {phrase: 'stand out', zh: '突出、显眼', for: ['X-02']},
  {phrase: 'left out (of)', zh: '不计入', for: ['X-01']},
  {phrase: 'according to', zh: '据……', for: ['X-03']},
  {phrase: 'an estimate of', zh: '对……的估计', for: ['X-03']},
  {phrase: 'from … to …', zh: '从……到……', for: ['X-05', 'X-06']},
  {phrase: 'grow faster than', zh: '比……增长更快', for: ['X-05']},
  {phrase: 'percentage points', zh: '百分点', for: ['X-06']},
  {phrase: 'over the same period', zh: '同期', for: ['X-07']}
];
const SPEC_ONLY = ['say', 'category_noun', 'quirks', 'institution'];

/* ---------- numbers ---------- */
const sum = a => a.reduce((p, v) => p + v, 0);
const fmt = v => Number.isInteger(v) ? String(v) : String(+v.toFixed(1));
const halfStep = v => { const m = String(v).match(/\.(\d+)$/); return 0.5 * Math.pow(10, -(m ? m[1].length : 0)); };
// What a printed rate may be, given that the bank divided unrounded figures and printed rounded labels.
function interval(a, b, v) {
  const ha = halfStep(a), hb = halfStep(b), hv = halfStep(v);
  if (b - hb <= 0) return null;
  return [Math.max(a - ha, 0) / (b + hb) * 100 - hv, (a + ha) / (b - hb) * 100 + hv];
}
function sumInterval(nums, dens, v) {
  const ha = sum(nums.map(halfStep)), hb = sum(dens.map(halfStep)), hv = halfStep(v), a = sum(nums), b = sum(dens);
  return [Math.max(a - ha, 0) / (b + hb) * 100 - hv, (a + ha) / (b - hb) * 100 + hv];
}
const inside = (v, iv) => !iv || (v >= iv[0] - 1e-9 && v <= iv[1] + 1e-9);
const fitsAll = (rates, nums, dens) => rates.every((v, i) => inside(v, interval(nums[i], dens[i], v)));
function uniqueIndex(values, pick) { const t = pick.apply(null, values), idx = values.map((v, i) => v === t ? i : -1).filter(i => i >= 0); return idx.length === 1 ? idx[0] : null; }
function secondIndex(values) { const order = [...new Set(values)].sort((a, b) => b - a); if (order.length < 2) return null; return uniqueIndex(values.map(v => v === order[1] ? 1 : 0), Math.max); }
const say = s => s && (s.say || s.label);
const nounOf = ex => ex.category_noun || (ex.category_label || ex.row_label || 'category').toLowerCase();
const words = s => (String(s).toLowerCase().match(/[a-z]+/g) || []);
const listJoin = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
const capital = s => String(s).charAt(0).toUpperCase() + String(s).slice(1);
const poss = s => /s$/i.test(s) ? s + '\'' : s + '\'s';
function shareWords(part, total) { const r = part / total; return r > 0.5 ? 'more than half of' : r >= 0.25 ? `about ${Math.round(r * 100)}% of` : null; }

/* ---------- bar-line exhibits ---------- */
function analyseBarLine(ex, all, report) {
  const r = blank(ex), check = checker(r), hook = hooker(r);
  const cats = Array.isArray(ex.categories) ? ex.categories : [], n = cats.length, slugs = cats.map(C.exSlug), nn = nounOf(ex);
  const series = Array.isArray(ex.series) ? ex.series : [], bars = series.filter(s => s.mark === 'bar'), line = series.find(s => s.mark === 'line') || null;
  if (n < 2 || !bars.length) { check('error', 'spec', 'categories (2+) and at least one bar series are required'); return r; }
  for (const s of series) if (!Array.isArray(s.values) || s.values.length !== n || s.values.some(v => typeof v !== 'number')) check('error', 'values', `${s.label}: one number per category`);
  if (r.checks.some(c => c.level === 'error')) return r;
  const byKey = k => series.find(s => s.key === k), light = bars[0], dark = bars[1] || null, unit = light.unit;

  // 1. Which bars make the line: given, or found within rounding.
  let ratio = line && Array.isArray(line.ratio) ? line.ratio.map(byKey) : null;
  if (ratio && ratio.some(x => !x || x.mark !== 'bar')) { check('error', 'ratio', 'ratio must name two bar series'); ratio = null; }
  if (line && !ratio && dark && line.unit === '%') {
    for (const pair of [[dark, light], [light, dark]]) if (fitsAll(line.values, pair[0].values, pair[1].values)) { ratio = pair; check('ok', 'ratio.found', `${line.label} = ${pair[0].label} ÷ ${pair[1].label} for every ${nn} (within rounding): set "ratio": ["${pair[0].key}", "${pair[1].key}"]`); break; }
    if (!ratio) check('warn', 'ratio.none', `${line.label} is not one bar divided by the other for every ${nn}; leave "ratio" out and explain the line in frame.key`);
  }
  const outliers = [];
  if (line && ratio) {
    const [num, den] = ratio;
    line.values.forEach((v, i) => {
      const iv = interval(num.values[i], den.values[i], v);
      if (!inside(v, iv)) check('error', 'ratio.round', `${cats[i]}: ${v}% cannot come from ${num.values[i]} ÷ ${den.values[i]} with rounded labels (${iv[0].toFixed(1)}–${iv[1].toFixed(1)}%); re-read the page`);
      const c = den.values[i] ? Math.round(num.values[i] / den.values[i] * 100) : null;
      if (c !== null && Math.abs(c - v) >= 3) outliers.push(`${cats[i]}: ${num.values[i]} ÷ ${den.values[i]} ≈ ${c}%, printed ${v}%`);
    });
    if (!r.checks.some(c => c.code === 'ratio.round')) check('ok', 'ratio.round', `every printed ${line.label} is reachable from the rounded bars`);
  }

  // 2. Reference lines: an average must match the totals (weighted) or another exhibit that prints it.
  const refs = Array.isArray(ex.refs) ? ex.refs : [];
  const simple = line ? sum(line.values) / n : null, totalNum = ratio ? sum(ratio[0].values) : null, totalDen = ratio ? sum(ratio[1].values) : sum(light.values);
  const weighted = ratio ? totalNum / totalDen * 100 : null;
  let totals = false;
  for (const ref of refs) {
    if (ref.printed === false) {
      const src = all.find(e => e.id === ref.from), twin = src && (src.refs || []).find(q => q.label === ref.label && q.printed === true);
      if (!twin) check('error', 'ref.from', `${ref.label}: not printed here, and "${ref.from || ''}" has no printed twin`);
      else if (twin.value !== ref.value) check('error', 'ref.from', `${ref.label}: ${ref.value} here but ${twin.value} in ${src.number}`);
      else check('ok', 'ref.from', `${ref.label} ${ref.value}${ref.unit} is not printed here; ${src.number} prints it`);
      continue;
    }
    if (!ratio || ref.unit !== '%') continue;
    if (inside(ref.value, sumInterval(ratio[0].values, ratio[1].values, ref.value))) { totals = true; check('ok', 'ref.totals', `${ref.label} ${ref.value}% = ${totalNum} ÷ ${totalDen} (${fmt(weighted)}%): the ${nn}s cover the whole dataset, so set "totals": true`); }
    else if (Math.abs(simple - ref.value) <= 1) check('warn', 'ref.simple', `${ref.label} ${ref.value}% looks like the simple average of the rates (${fmt(simple)}%), not weighted by size; check the report text`);
    else check('warn', 'ref.subset', `${ref.label} ${ref.value}% ≠ ${totalNum} ÷ ${totalDen} (${fmt(weighted)}%): the ${nn}s shown are probably part of a larger dataset; keep "totals" off`);
  }
  if (ex.axes) {
    if (ex.axes.bar && bars.some(s => s.values.some(v => v < ex.axes.bar[0] || v > ex.axes.bar[1]))) check('error', 'axes', 'a bar falls outside axes.bar');
    if (ex.axes.line && line && line.values.concat(refs.map(q => q.value)).some(v => v < ex.axes.line[0] || v > ex.axes.line[1])) check('error', 'axes', 'a line or reference value falls outside axes.line');
  } else check('warn', 'axes', 'no "axes": the redraw scales to the data, not to the bank\'s proportions (read the axis ticks from the text layer)');
  printedCheck(ex, report, check);
  labelNote(ex, series.concat(refs), check);

  // 3. Question patterns the numbers support.
  if (/\b(only|exclud\w*|includ\w*)\b/i.test(ex.note || '')) hook('X-01', 'the note says what is in and what is out', {
    prompt: totals ? `${ex.number} adds up to ${totalDen} ${unit} (${ratio[1].values.join(' + ')}). What does the ${totalDen} ${unit} count?` : `What do the ${say(light)} bars in ${ex.number} count?`,
    options: ['Everything, including what the note under the exhibit leaves out.', 'TODO(the note in plain words: what is counted, what is left out)', ratio ? `The ${say(ratio[0])}: the part the bank expects to happen.` : 'TODO(a narrower wrong reading)'],
    answer: 1, traps: ['T15', null, ratio ? 'T08' : 'TODO'],
    feedback: ['Read the note under the exhibit: TODO(what it leaves out).', 'Right. The note says what is counted.', ratio ? `That is the ${say(ratio[0])}: ${totalNum} ${unit}${totals ? `, or ${Math.round(weighted)}% of ${totalDen} ${unit}` : ''}. The ${totalDen} ${unit} is everything counted, before the bank's judgment.` : 'TODO'],
    evidence: [`${ex.id}:note`]
  });
  if (line && ratio) {
    const [num, den] = ratio, top = uniqueIndex(den.values, Math.max), low = uniqueIndex(line.values, Math.min);
    const bottom = uniqueIndex(den.values, Math.min), high = uniqueIndex(line.values, Math.max);
    if (top !== null && top === low) {
      const c = top, nv = num.values[c], dv = den.values[c], rv = line.values[c], smaller = cats.filter((x, i) => i !== c && num.values[i] < nv);
      hook('X-02', `${cats[c]} has the most ${say(den)} (${dv} ${unit}) and the lowest ${line.label} (${rv}%)`, {
        prompt: `In ${ex.number}, ${cats[c]} has the tallest bar but the lowest point on the line. Which reading is right?`,
        options: [`${cats[c]} has the most ${say(den)}, but only ${rv}% of it, ${nv} ${unit}, counts as ${say(num)}.`, smaller.length ? `${cats[c]} has less ${say(num)} than any other ${nn}.` : 'TODO(a wrong reading of the amount)', `${cats[c]} has the highest ${line.label}, because its bar is the tallest.`],
        answer: 0, traps: [null, 'T03', 'T03'],
        feedback: [`Right. The bar is an amount (${dv} ${unit}); the line is a share (${nv} ÷ ${dv} ≈ ${Math.round(nv / dv * 100)}%). They answer different questions.`, smaller.length ? `Not the amount. ${cats[c]} still has ${nv} ${unit} of ${say(num)}, more than ${listJoin(smaller.map(x => `${x} (${num.values[cats.indexOf(x)]})`))}. A low share is not a small amount.` : 'TODO', `The bar shows how much there is, not the share. Only ${rv}% of ${poss(cats[c])} ${say(den)} counts, the lowest ${line.label} in the exhibit.`],
        evidence: [`${ex.id}:${slugs[c]}`]
      });
    } else if (bottom !== null && bottom === high) {
      const c = bottom;
      hook('X-02', `${cats[c]} has the least ${say(den)} (${den.values[c]} ${unit}) and the highest ${line.label} (${line.values[c]}%)`, {
        prompt: `In ${ex.number}, ${cats[c]} has the smallest bar but the highest point on the line. Which reading is right?`,
        options: [`${cats[c]} has the least ${say(den)}, but the largest share of it, ${line.values[c]}%, counts as ${say(num)}.`, 'TODO(a wrong reading that takes the high share for a big amount)', 'TODO(a wrong reading that takes the small bar for a low share)'],
        answer: 0, traps: [null, 'T03', 'T03'], feedback: ['Right. TODO', 'TODO', 'TODO'], evidence: [`${ex.id}:${slugs[c]}`]
      });
    }
  }
  if (ratio && /\b(estimates?|analysis|forecasts?)\b/i.test(ex.source || '')) hook('X-03', 'the source line names a data supplier and the bank\'s own analysis or estimates', {
    prompt: `The source line reads “${ex.source}”. Which number in ${ex.number} is the bank's own estimate?`,
    options: ['None of them: every number comes from the database, so they are all facts.', `The ${totalDen} ${unit} of ${say(ratio[1])}: the bank's forecast of what will happen.`, `The ${totalNum} ${unit} of ${say(ratio[0])}: TODO(how the bank estimates it, in plain words).`],
    answer: 2, traps: ['T09', 'T08', null],
    feedback: [`The source line names more than one source. TODO(who supplies the data); the ${say(ratio[0])} bars are the bank's estimate.`, `The ${totalDen} ${unit} comes from the database. The bank's estimate is the ${say(ratio[0])}: ${totalNum} ${unit}.`, 'Right. TODO(why it is a view, not a count).'],
    evidence: [`${ex.id}:source`]
  });
  for (const ref of refs.filter(q => q.unit === '%')) {
    if (!line) break;
    const above = line.values.every(v => v > ref.value), below = line.values.every(v => v < ref.value);
    if (ref.printed !== false && totals && Math.abs(simple - ref.value) >= 5) {
      const big = uniqueIndex(ratio[1].values, Math.max);
      if (big === null) continue;
      hook('X-04', `the printed average (${ref.value}%) is ${Math.round(Math.abs(simple - ref.value))} points from the simple average of the ${n} rates (${fmt(simple)}%)`, {
        prompt: `The dashed line shows ${ref.value}%, but the ${n} rates on the line average ${fmt(simple)}%. Why is the dashed line ${ref.value < simple ? 'lower' : 'higher'}?`,
        options: [`It is weighted by size: ${cats[big]} holds ${ratio[1].values[big]} of the ${totalDen} ${unit}, at ${line.values[big]}%.`, `The dashed line is the simple average of the ${n} rates.`, `The dashed line also counts ${nn}s that are not in the exhibit.`],
        answer: 0, traps: [null, 'T15', 'T15'],
        feedback: [`Right. ${totalNum} ÷ ${totalDen} ≈ ${Math.round(weighted)}%: the biggest ${nn} moves the average most.`, `The simple average of the ${n} rates is ${fmt(simple)}%, not ${ref.value}%. The dashed line weights each ${nn} by its size.`, `The ${n} ${nn}s add up to the whole dataset (${totalDen} ${unit}). The gap comes from weighting, not from missing ${nn}s.`],
        evidence: [`${ex.id}:${slugs[big]}`, `${ex.id}:key`]
      });
    } else if (above || below) {
      const src = ref.printed === false ? all.find(e => e.id === ref.from) : null, info = src ? bigOf(src) : null;
      hook('X-04', `every ${nn} is ${above ? 'above' : 'below'} the ${ref.value}% line, so the average must cover more than what is shown`, {
        prompt: `Every ${nn} in ${ex.number} is ${above ? 'above' : 'below'} the ${ref.value}% average line. How can that be?`,
        options: [info ? `The ${ref.value}% covers all ${info.total} ${info.unit}; ${info.cat} (${info.den} ${info.unit} at ${info.rate}%) ${above ? 'pulls it down' : 'pushes it up'}.` : `TODO(the average covers more than the ${n} ${nn}s shown; name the group that moves it)`,
          `${ref.value}% is the average of the ${n} rates shown here.`, `The rates on the line are forecasts; the ${ref.value}% is a result already measured.`],
        answer: 0, traps: [null, 'T15', 'T08'],
        feedback: [info ? `Right. ${info.number} shows the whole dataset: ${info.cat} holds ${info.den} of the ${info.total} ${info.unit} at only ${info.rate}%.` : 'Right. TODO', `The ${n} rates shown average ${fmt(simple)}%, far from ${ref.value}%. The average line covers more than these ${n} ${nn}s.`, 'Both are the same kind of number for different groups. TODO(say which group the average covers).'],
        evidence: [`${ex.id}:key`].concat(info ? [`${info.id}:${info.slug}`] : [])
      });
    }
  }
  if (outliers.length) hook('X-09', outliers.join('; '), null);
  if (line && line.unit !== unit) hook('X-10', `bars in ${unit}, line in ${line.unit}`, null);
  titleClaim(ex, hook);

  // 4. Find-it tasks: unique targets, at least one on the bars and one on the line.
  const cand = [], add = (id, i, scale, ask, right, hint) => { if (i !== null) cand.push({pattern: id, scale, ask, target: cats[i], right: right(i), hint}); };
  const total = sum(light.values);
  add('F-01', uniqueIndex(light.values, Math.max), 'bar', `Tap the ${nn} with the most ${say(light)}.`, i => { const w = totals && shareWords(light.values[i], total); return `${cats[i]}: ${light.values[i]} ${unit}${w ? `, ${w} the ${total} ${unit}` : ''}.`; }, 'Look for the tallest light bar.');
  if (line) add('F-02', uniqueIndex(line.values, Math.max), 'line', `Tap the ${nn} with the highest ${line.label}.`, i => `${cats[i]}: ${line.values[i]}%.`, 'Follow the line to its highest point.');
  const ref0 = line && refs.find(q => q.unit === '%');
  if (ref0) { const d = line.values.map(v => Math.abs(v - ref0.value)); add('F-03', uniqueIndex(d, Math.min), 'line', `Tap the ${nn} closest to the ${ref0.value}% average.`, i => `${cats[i]}: ${line.values[i]}%, ${d[i]} percentage points ${line.values[i] < ref0.value ? 'below' : 'above'} the average.`, 'Compare each point on the line with the dashed line.'); }
  if (line) add('F-02', uniqueIndex(line.values, Math.min), 'line', `Tap the ${nn} with the lowest ${line.label}.`, i => `${cats[i]}: ${line.values[i]}%${ref0 && line.values[i] > ref0.value ? `, still above the ${ref0.value}% average` : ''}.`, 'Find the lowest point on the line.');
  if (dark) { const s = secondIndex(dark.values), f = uniqueIndex(dark.values, Math.max); if (f !== null) add('F-04', s, 'bar', `Tap the ${nn} with the second most ${say(dark)}.`, i => `${cats[i]}: ${dark.values[i]} ${unit} of ${say(dark)}, after ${poss(cats[f])} ${dark.values[f]} ${unit}.`, 'Compare the dark bars, not the light ones.'); }
  if (dark) { const g = light.values.map((v, i) => v - dark.values[i]); add('F-05', uniqueIndex(g, Math.max), 'bar', `Tap the ${nn} with the biggest gap between its two bars.`, i => `${cats[i]}: ${light.values[i]} ${unit} against ${dark.values[i]} ${unit}.`, 'Compare the light and the dark bar in each group.'); }
  r.findAll = cand;
  r.find = pickFinds(cand);

  // 5. Frame drafts (rules §4). Notes and sources need a paraphrase, so they stay TODO.
  const topN = ((ex.title || '').match(/\btop\s*(\d+)\b/i) || [])[1];
  r.frame = {
    title: `${dark ? `${capital(say(light))} and ${say(dark)}` : capital(say(light))} for each ${nn}.${topN ? ` The title does not say how the ${topN} were chosen.` : ''}`,
    units: line && line.unit !== unit ? `${unit} for the bars, % for the line: an amount and a share. The two scales share one picture but measure different things.` : `${unit} for every bar.`,
    key: [`Light bar: ${say(light)}.`, dark ? `Dark bar: ${say(dark)}.` : '', line && ratio ? `Line: ${ratio[0] === dark ? 'dark bar ÷ light bar' : 'light bar ÷ dark bar'}${outliers.length ? ', worked out before rounding' : ''}.` : line ? `Line: ${line.label}. TODO(what it measures)` : '', ...refs.map(q => `Dashed line: ${q.label.toLowerCase()}${q.printed === false ? ` (no number here; ${(all.find(e => e.id === q.from) || {}).number || q.from} gives ${q.value}${q.unit})` : ''}.`)].filter(Boolean).join(' '),
    note: `TODO(say in plain words what is counted and what is left out: “${ex.note}”)`,
    source: `TODO(say who supplies the data and who adds analysis or estimates, and which bars are an estimate: “${ex.source}”)`
  };
  r.frameZh = {
    title: `TODO(标题说了几个量、按什么分${topN ? `；说明标题没交代这 ${topN} 家怎么选出` : ''})`,
    units: line && line.unit !== unit ? `柱子的单位是 ${unit}（量），折线的单位是 %（比例）。两个刻度画在同一张图里，量的却不是一回事。` : `柱子的单位都是 ${unit}。`,
    key: 'TODO(浅色柱、深色柱、折线、虚线各是什么)', note: 'TODO(统计口径：算了什么，没算什么)', source: 'TODO(来源一行写了谁：谁给数据，谁做估计)'
  };
  r.exhibit = emit(ex, {ratio: line && ratio && !line.ratio ? ratio.map(s => s.key) : null, totals, frame: Object.assign({}, r.frame, {zh: r.frameZh}), find: r.find});
  return r;
}
function bigOf(src) {
  const line = (src.series || []).find(s => s.mark === 'line'), bars = (src.series || []).filter(s => s.mark === 'bar');
  const ratio = line && Array.isArray(line.ratio) ? line.ratio.map(k => src.series.find(s => s.key === k)) : null, ref = (src.refs || []).find(q => q.printed !== false);
  if (!ratio || ratio.some(x => !x) || !ref) return null;
  const big = uniqueIndex(ratio[1].values, Math.max);
  if (big === null) return null;
  return {id: src.id, number: src.number, cat: src.categories[big], slug: C.exSlug(src.categories[big]), den: ratio[1].values[big], rate: line.values[big], total: sum(ratio[1].values), unit: bars[0].unit};
}

/* ---------- two-period tables (planning only until the table renderer lands, C-014b) ---------- */
function analyseTable(ex, all, report) {
  const r = blank(ex), check = checker(r), hook = hooker(r);
  const rows = Array.isArray(ex.rows) ? ex.rows : [], periods = Array.isArray(ex.periods) ? ex.periods : [], cols = Array.isArray(ex.columns) ? ex.columns : [], V = ex.values || {}, nn = nounOf(ex);
  check('note', 'renderer', 'tables are not rendered yet (C-014b); use these checks and patterns to plan the lesson');
  if (!rows.length || periods.length < 2 || !cols.length) { check('error', 'spec', 'rows, 2+ periods and columns are required'); return r; }
  for (const p of periods) for (const c of cols) { const v = (V[p] || {})[c.key]; if (!Array.isArray(v) || v.length !== rows.length) check('error', 'values', `${p} ${c.label}: one number per row`); }
  if (r.checks.some(c => c.level === 'error')) return r;
  const rate = cols.find(c => c.unit === '%'), amounts = cols.filter(c => c.unit !== '%');
  let ratio = rate && Array.isArray(rate.ratio) ? rate.ratio.map(k => cols.find(c => c.key === k)) : null;
  if (rate && !ratio && amounts.length >= 2) for (const pair of [[amounts[1], amounts[0]], [amounts[0], amounts[1]]]) {
    if (periods.every(p => fitsAll(V[p][rate.key], V[p][pair[0].key], V[p][pair[1].key]))) { ratio = pair; check('ok', 'ratio.found', `${rate.label} = ${pair[0].label} ÷ ${pair[1].label} in every period (within rounding)`); break; }
  }
  if (rate && ratio) periods.forEach(p => V[p][rate.key].forEach((v, i) => {
    const iv = interval(V[p][ratio[0].key][i], V[p][ratio[1].key][i], v);
    if (!inside(v, iv)) check('error', 'ratio.round', `${p} ${rows[i]}: ${v}% cannot come from ${V[p][ratio[0].key][i]} ÷ ${V[p][ratio[1].key][i]}`);
  }));
  printedCheck(ex, report, check);
  (ex.quirks || []).forEach(q => check('note', 'quirk', `as printed: ${q} (quote it; explain in the frame if it could confuse)`));
  const p1 = periods[0], p2 = periods[periods.length - 1], u = ratio ? ratio[0].unit : (amounts[0] || {}).unit;
  if (rate && ratio) {
    const [num, den] = ratio, slug = rows.map(C.exSlug);
    const moves = rows.map((row, i) => ({i, row, r1: V[p1][rate.key][i], r2: V[p2][rate.key][i], n1: V[p1][num.key][i], n2: V[p2][num.key][i], d1: V[p1][den.key][i], d2: V[p2][den.key][i]}));
    const opposite = moves.filter(m => (m.r2 < m.r1 && m.n2 > m.n1) || (m.r2 > m.r1 && m.n2 < m.n1)).sort((a, b) => Math.abs(b.n2 - b.n1) - Math.abs(a.n2 - a.n1));
    if (opposite.length) {
      const m = opposite[0], fell = m.r2 < m.r1;
      hook('X-05', opposite.map(o => `${o.row}: ${rate.label} ${o.r1}% → ${o.r2}%, ${num.label} ${o.n1} → ${o.n2}`).join('; '), {
        prompt: `From ${p1} to ${p2}, the ${rate.label} for ${m.row} ${fell ? 'fell' : 'rose'} from ${m.r1}% to ${m.r2}%. What happened to its ${say(num)}?`,
        options: [`It ${fell ? 'fell' : 'rose'}, because the rate ${fell ? 'fell' : 'rose'}.`, `It ${fell ? 'rose' : 'fell'} from ${m.n1} to ${m.n2} ${u}: ${say(den)} ${fell ? 'grew' : 'shrank'} faster (${m.d1} to ${m.d2} ${u}).`, 'It stayed the same; only the rate changed.'],
        answer: 1, traps: ['T03', null, 'T03'],
        feedback: [`A ${fell ? 'lower' : 'higher'} share of a ${fell ? 'bigger' : 'smaller'} total can still be ${fell ? 'more' : 'less'}: ${m.n1} → ${m.n2} ${u}.`,
          `Right. The rate is ${say(num)} ÷ ${say(den)}; ${say(den)} ${fell ? 'grew' : 'shrank'} from ${m.d1} to ${m.d2}, faster than ${say(num)}, so the share ${fell ? 'fell while the amount rose' : 'rose while the amount fell'}.`,
          `Check both columns: ${say(num)} went from ${m.n1} to ${m.n2} ${u}.`],
        evidence: [`${ex.id}:${slug[m.i]}`]
      });
    }
    const d = moves.map(m => Math.abs(m.r2 - m.r1)), k = uniqueIndex(d, Math.max);
    if (k !== null && d[k] > 0) {
      const m = moves[k], pp = d[k], rel = Math.round(pp / m.r1 * 100), dir = m.r2 < m.r1 ? 'fell' : 'rose';
      hook('X-06', `${m.row}: ${m.r1}% → ${m.r2}% is ${pp} percentage points, or ${rel}% in relative terms`, {
        prompt: `${poss(m.row)} ${rate.label} went from ${m.r1}% to ${m.r2}%. Which description is right?`,
        options: [`It ${dir} by ${pp}%.`, `It ${dir} by ${pp} percentage points.`, rel !== pp ? `It ${dir} by ${rel} percentage points.` : 'TODO(another wrong unit)'],
        answer: 1, traps: ['T02', null, 'T02'],
        feedback: [`Two rates differ by percentage points: ${Math.max(m.r1, m.r2)} − ${Math.min(m.r1, m.r2)} = ${pp} points. “${pp}%” would mean a relative change.`, `Right. ${m.r1}% to ${m.r2}% is a change of ${pp} percentage points.`, `${rel}% is the relative change (${pp} ÷ ${m.r1}). As points, the change is ${pp}.`],
        evidence: [`${ex.id}:${slug[m.i]}`]
      });
      r.find = [{pattern: 'F-07', ask: `Tap the ${nn} whose ${rate.label} changed most from ${p1} to ${p2}.`, target: m.row, right: `${m.row}: ${m.r1}% → ${m.r2}%, ${pp} percentage points.`, hint: `Read across each row: ${p1}, then ${p2}.`}];
    }
  }
  if (periods.concat(cols.map(c => c.label)).some(s => /\b(TTM|LTM|YTD|Y\/Y|M\/M|QoQ|YoY|MoM)\b/i.test(s))) hook('X-07', 'the table mixes periods (TTM, YTD, Y/Y, M/M…)', null);
  if (/\b(only|exclud\w*|includ\w*)\b/i.test(ex.note || '')) hook('X-01', 'the note says what is in and what is out', null);
  if (/\b(estimates?|analysis|forecasts?)\b/i.test(ex.source || '')) hook('X-03', 'the source line names the bank\'s own analysis or estimates', null);
  titleClaim(ex, hook);
  return r;
}

/* ---------- shared pieces ---------- */
function blank(ex) { return {id: ex.id, number: ex.number, type: ex.type, checks: [], hooks: [], find: [], findAll: [], frame: null, frameZh: null, exhibit: null}; }
function checker(r) { return (level, code, msg) => r.checks.push({level, code, msg}); }
function hooker(r) { return (id, why, draft) => r.hooks.push({pattern: id, name: PATTERNS[id].en, zh: PATTERNS[id].zh, trap: PATTERNS[id].trap, why, draft}); }
function printedCheck(ex, report, check) {
  if (!report) { check('warn', 'printed', 'no report text: printed labels not checked against the report (give --report or report_text)'); return; }
  const errs = [];
  // Table headers are often stacked over two lines in the text layer, so column labels are checked word by word.
  C.checkExhibitsPrinted([Object.assign({}, ex, ex.type === 'table' ? {categories: ex.rows, series: []} : {})], report, (code, msg) => errs.push(msg));
  if (ex.type === 'table') { const vocab = new Set(words(report)); for (const c of ex.columns || []) if (words(c.label).some(w => !vocab.has(w))) errs.push(`column label is not in the report text: ${c.label}`); }
  if (errs.length) errs.forEach(m => check('error', 'printed', m)); else check('ok', 'printed', 'every printed label is in the report text');
}
function labelNote(ex, labelled, check) {
  const tw = new Set(words(ex.title)), skip = new Set(['gw', 'mw', 'rate', 'the', 'of', 'and', 'in', 'by']), odd = [];
  for (const s of labelled) for (const w of words(s.label)) if (!tw.has(w) && !skip.has(w) && !odd.includes(w)) odd.push(w);
  if (odd.length) check('note', 'labels', `words in the key but not in the title: ${odd.join(', ')}; quote both as printed, and explain in frame.key if they could confuse`);
}
function titleClaim(ex, hook) {
  if (/\b(is|are|was|were|has|have|grew|grows|rose|fell|declin\w*|increas\w*|dominat\w*|ticked|added|drove|makes?|leads?|stands?)\b/i.test(ex.title || '')) hook('X-08', `the title makes a claim: “${ex.title}”`, null);
}
function pickFinds(cand) {
  const out = [];
  for (const c of cand) { if (out.length === 3) break; if (!out.some(o => o.target === c.target)) out.push(c); }
  const scales = new Set(out.map(o => o.scale));
  if (out.length === 3 && scales.size === 1) { const other = cand.find(c => c.scale !== out[0].scale && !out.some(o => o.target === c.target)); if (other) out[2] = other; }
  return out.map(o => ({pattern: o.pattern, ask: o.ask, target: o.target, right: o.right, hint: o.hint}));
}
function emit(ex, add) {
  const out = JSON.parse(JSON.stringify(ex));
  for (const k of SPEC_ONLY) delete out[k];
  (out.series || []).forEach(s => SPEC_ONLY.forEach(k => delete s[k]));
  if (add.ratio) { const line = out.series.find(s => s.mark === 'line'); if (line) line.ratio = add.ratio; }
  if (add.totals) out.totals = true;
  if (!out.frame) out.frame = add.frame;
  if (!out.find) out.find = add.find.map(f => ({ask: f.ask, target: f.target, right: f.right, hint: f.hint}));
  return out;
}

/* ---------- entry points ---------- */
function analyse(exhibits, report) {
  const list = Array.isArray(exhibits) ? exhibits : [exhibits];
  const results = list.map(ex => ex.type === 'table' ? analyseTable(ex, list, report) : analyseBarLine(ex, list, report));
  const used = new Set(results.flatMap(r => r.hooks.map(h => h.pattern)));
  const phrases = PHRASES.filter(p => p.for.some(f => used.has(f)));
  return {results, phrases, errors: results.reduce((p, r) => p + r.checks.filter(c => c.level === 'error').length, 0)};
}
function readReport(rel) {
  if (!rel) return null;
  for (const f of [path.resolve(rel), path.join(C.ROOT, 'content/private', rel)]) if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8');
  return null;
}
const MARK = {ok: '✓', warn: '⚠', error: '✗', note: '·'};
function markdown(out, title) {
  const L = [`# 读图出题草稿${title ? ' · ' + title : ''}`, '', '按 docs/specs/读图出题规则_v1_2026-10-24.md。以下全是草稿：TODO(...) 处必须改写，check_shelf 会拦下留着 TODO 的课。', ''];
  for (const r of out.results) {
    L.push(`## ${r.number || r.id}（${r.type}）`, '', '### 1 数字核对', '');
    r.checks.forEach(c => L.push(`- ${MARK[c.level] || '-'} ${c.code}：${c.msg}`));
    L.push('', '### 2 可出的题型', '');
    if (!r.hooks.length) L.push('- 没有满足条件的题型：这张图不适合出题（规则 §1）。');
    r.hooks.forEach(h => {
      L.push(`- **${h.pattern} ${h.zh}**（${h.trap || '不单独出题'}）：${h.why}`);
      if (!h.draft) return;
      const d = h.draft;
      L.push(`  - 题干：${d.prompt}`);
      d.options.forEach((o, i) => L.push(`  - ${'ABC'[i]}${i === d.answer ? '（对）' : `（${d.traps[i]}）`}：${o}`));
      d.feedback.forEach((f, i) => L.push(`  - 反馈 ${'ABC'[i]}：${f}`));
      L.push(`  - 证据：${d.evidence.join('、')}`);
    });
    if (r.findAll.length || r.find.length) {
      L.push('', '### 3 找图', '');
      r.find.forEach(f => L.push(`- 选用 ${f.pattern || ''}：${f.ask} → ${f.target}（${f.right}）提示：${f.hint}`));
      r.findAll.filter(c => !r.find.some(f => f.target === c.target && f.ask === c.ask)).forEach(c => L.push(`- 备选 ${c.pattern}：${c.ask} → ${c.target}`));
    }
    if (r.frame) {
      L.push('', '### 4 先读框架（初稿）', '');
      for (const k of ['title', 'units', 'key', 'note', 'source']) L.push(`- ${k}：${r.frame[k]}`, `  - 中文：${r.frameZh[k]}`);
    }
    L.push('');
  }
  if (out.phrases.length) { L.push('## 读图表达（从表达库选，至少 3 个）', ''); out.phrases.forEach(p => L.push(`- ${p.phrase}（${p.zh}）：适合 ${p.for.join('、')}`)); L.push(''); }
  L.push('## 下一步', '', '1. 按规则 §7 选 3 个题型（框架 1、读数 1、谁的数字或说法 1），答案位置错开。', '2. 改写所有 TODO，写导读正文，把 exhibit 放进 doc.exhibits。', '3. 跑 `node scripts/check_shelf.cjs`、`node scripts/test_check_shelf.cjs`，再重建页面跑浏览器检查。', '');
  return L.join('\n');
}
function main(argv) {
  const opt = {}; const files = [];
  for (let i = 0; i < argv.length; i++) { const a = argv[i]; if (['--report', '--md', '--json', '--lesson', '--id'].includes(a)) opt[a.slice(2)] = argv[++i]; else files.push(a); }
  let exhibits, report = opt.report ? fs.readFileSync(opt.report, 'utf8') : null, title = '';
  if (opt.lesson) {
    const data = JSON.parse(fs.readFileSync(opt.lesson, 'utf8')), l = data.lessons.find(x => (opt.id ? x.id === opt.id : Array.isArray(x.doc && x.doc.exhibits)));
    if (!l || !Array.isArray(l.doc.exhibits)) throw Error('no lesson with doc.exhibits' + (opt.id ? ': ' + opt.id : ''));
    exhibits = l.doc.exhibits; title = l.id; report = report || readReport(l.source && l.source.report_text);
  } else {
    if (!files[0]) throw Error('usage: draft_exhibit.cjs <spec.json> [--report text] [--md out] [--json out] | --lesson <shelf.json> [--id id]');
    const spec = JSON.parse(fs.readFileSync(files[0], 'utf8'));
    exhibits = spec.exhibits || spec; title = spec.title || path.basename(files[0]); report = report || readReport(spec.report_text);
  }
  const out = analyse(exhibits, report), md = markdown(out, title);
  if (opt.json) fs.writeFileSync(opt.json, JSON.stringify(out, null, 1) + '\n');
  if (opt.md) fs.writeFileSync(opt.md, md); else process.stdout.write(md + '\n');
  return out.errors ? 1 : 0;
}
module.exports = {PATTERNS, FINDS, PHRASES, analyse, markdown, interval, sumInterval, halfStep};
if (require.main === module) try { process.exitCode = main(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exitCode = 2; }
