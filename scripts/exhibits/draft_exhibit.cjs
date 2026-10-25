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
  'X-10': {en: 'Two scales', zh: '双刻度（不单独出题）', trap: null},
  'X-11': {en: 'Each step from what is left', zh: '每一步从剩下的扣（瀑布图）', trap: 'T03'}
};
const FINDS = {
  'F-01': '量最大（最高的浅色柱；表格里一列中最大的数；瀑布图里最大的一步）', 'F-02': '比例最高或最低（瀑布图：占剩余比例最大的一步）', 'F-03': '离参考线最近', 'F-04': '深色柱第二多',
  'F-05': '两根柱子差得最多', 'F-06': '量的排名和比例的排名差得最远（人工）', 'F-07': '两期之间变化最大或没变（表格）',
  'F-08': '比例和它的两个数看起来对不上（四舍五入，表格）',
  'F-09': '走到某个剩余值的那一步（瀑布图）'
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
  {phrase: 'over the same period', zh: '同期', for: ['X-07']},
  {phrase: 'month on month', zh: '环比（和上个月相比）', for: ['X-07']},
  {phrase: 'edge up / edge down', zh: '小幅上升 / 小幅下降', for: ['X-05', 'X-06']},
  {phrase: 'what is left', zh: '剩下的部分', for: ['X-11']},
  {phrase: 'in turn', zh: '依次', for: ['X-11']}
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
// The noun for one category or row: category_noun from the spec; a table's printed first heading only when it is one singular word
// (tables often head that column with something else, e.g. “Company Scores” over developer types), otherwise just “row”.
const nounOf = ex => ex.category_noun || (ex.type === 'table' ? (/^[A-Za-z]+$/.test(ex.row_label || '') && !/s$/i.test(ex.row_label) ? ex.row_label.toLowerCase() : 'row') : (ex.category_label || 'category').toLowerCase());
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

/* ---------- printed tables (rendered by the table component, C-014b) ---------- */
const UNIT_WORD = /^(%|[A-Z]{1,4})$/;
const unitWord = label => { const w = String(label).trim().split(/\s+/); const last = w[w.length - 1]; return w.length > 1 && UNIT_WORD.test(last) ? last : null; };
const PERIOD_WORDS = /\b(TTM|LTM|YTD|Y\/Y|M\/M|QoQ|YoY|MoM)\b/i;
function analyseTable(ex, all, report) {
  const r = blank(ex), check = checker(r), hook = hooker(r);
  const rows = Array.isArray(ex.rows) ? ex.rows : [], periods = Array.isArray(ex.periods) ? ex.periods : [], cols = Array.isArray(ex.columns) ? ex.columns : [], V = ex.values || {}, nn = nounOf(ex), slug = rows.map(C.exSlug);
  if (rows.length < 2 || !periods.length || !cols.length) { check('error', 'spec', 'rows (2+), periods (1+) and columns are required'); return r; }
  for (const p of periods) for (const c of cols) { const v = (V[p] || {})[c.key]; if (!Array.isArray(v) || v.length !== rows.length || v.some(x => typeof x !== 'number')) check('error', 'values', `${p} ${c.label}: one number per row`); }
  if (r.checks.some(c => c.level === 'error')) return r;
  const rate = cols.find(c => c.unit === '%'), amounts = cols.filter(c => c.unit !== '%'), p1 = periods[0], p2 = periods[periods.length - 1], many = periods.length > 1;

  // 1. Which columns make the rate: given, or found within rounding in every period.
  let ratio = rate && Array.isArray(rate.ratio) ? rate.ratio.map(k => cols.find(c => c.key === k)) : null, found = false;
  if (ratio && ratio.some(x => !x || x.unit === '%')) { check('error', 'ratio', 'ratio must name two amount columns'); ratio = null; }
  if (rate && !ratio && amounts.length >= 2) for (const pair of [[amounts[1], amounts[0]], [amounts[0], amounts[1]]]) {
    if (periods.every(p => fitsAll(V[p][rate.key], V[p][pair[0].key], V[p][pair[1].key]))) { ratio = pair; found = true; check('ok', 'ratio.found', `${rate.label} = ${pair[0].label} ÷ ${pair[1].label} in every period (within rounding): set "ratio": ["${pair[0].key}", "${pair[1].key}"]`); break; }
  }
  if (rate && !ratio && amounts.length >= 2) check('warn', 'ratio.none', `${rate.label} is not one amount column divided by another in every period; leave "ratio" out and explain it in frame.key`);
  const outliers = [];
  if (rate && ratio) {
    const [num, den] = ratio;
    periods.forEach(p => V[p][rate.key].forEach((v, i) => {
      const a = V[p][num.key][i], b = V[p][den.key][i], iv = interval(a, b, v);
      if (!inside(v, iv)) check('error', 'ratio.round', `${p} ${rows[i]}: ${v}% cannot come from ${a} ÷ ${b} with rounded labels (${iv[0].toFixed(1)}–${iv[1].toFixed(1)}%); re-read the page`);
      const x = b ? Math.round(a / b * 100) : null;
      if (x !== null && Math.abs(x - v) >= 3) outliers.push({i, text: `${p} ${rows[i]}: ${a} ÷ ${b} ≈ ${x}%, printed ${v}%`});
    }));
    if (!r.checks.some(c => c.code === 'ratio.round')) check('ok', 'ratio.round', `every printed ${rate.label} is reachable from its two rounded columns`);
    // A rate that works on the raw numbers needs both columns in one unit; different unit words in the headings mean one is a slip.
    const un = unitWord(num.label), ud = unitWord(den.label);
    if (un && ud && un !== ud && num.unit === un && den.unit === ud) check('warn', 'unit', `${num.label} and ${den.label} print different units (${un}, ${ud}), yet ${rate.label} = ${num.label} ÷ ${den.label} works on the raw numbers: one heading is a slip. Record the real unit in "unit" and explain it in frame.units`);
  }
  const slips = cols.filter(c => unitWord(c.label) && unitWord(c.label) !== '%' && unitWord(c.label) !== c.unit);
  slips.forEach(c => check('note', 'unit', `${c.label}: the heading says ${unitWord(c.label)}, the numbers are ${c.unit} (as you recorded); quote the heading as printed and explain it in frame.units`));

  // 2. Totals: a printed total row must match its rows; without one, our own sum only when the rows cover a whole dataset.
  let totals = ex.totals === true;
  const tot = (p, c) => ex.total && ex.total.values && ex.total.values[p] ? ex.total.values[p][c.key] : undefined;
  if (ex.total) {
    let bad = false;
    for (const p of periods) for (const c of cols) {
      const t = tot(p, c);
      if (typeof t !== 'number') { check('error', 'total', `${p} ${c.label}: the total row needs a number`); bad = true; continue; }
      if (c.unit !== '%') {
        const sm = sum(V[p][c.key]), slack = sum(V[p][c.key].map(halfStep)) + halfStep(t);
        if (Math.abs(sm - t) > slack + 1e-9) { check('error', 'total', `${p} ${c.label}: printed total ${t} is not the sum of its rows (${sm}); re-read the page`); bad = true; }
        else if (sm !== t) outliers.push({i: null, text: `${p} ${c.label}: the rows add up to ${sm}, the printed total says ${t}`});
      } else if (ratio) {
        const iv = interval(tot(p, ratio[0]), tot(p, ratio[1]), t);
        if (!inside(t, iv)) { check('error', 'total', `${p} total ${t}% cannot come from ${tot(p, ratio[0])} ÷ ${tot(p, ratio[1])}`); bad = true; }
      }
    }
    if (!bad) check('ok', 'total', `the printed “${ex.total.label}” row matches its rows within rounding`);
  } else if (totals) check('ok', 'totals', '"totals": true is set: the rows are taken to cover the whole dataset');
  else if (amounts.length) {
    const a0 = amounts[0];
    for (const o of all) {
      if (o === ex || o.type !== 'table' || !o.total || !Array.isArray(o.columns)) continue;
      const oc = o.columns.find(c => c.unit === a0.unit);
      if (!oc) continue;
      const fits = periods.every(p => { const t = o.total.values && o.total.values[p] && o.total.values[p][oc.key], v = V[p][a0.key]; return typeof t === 'number' && Math.abs(sum(v) - t) <= sum(v.map(halfStep)) + halfStep(t) + 1e-9; });
      if (fits) { totals = true; check('ok', 'totals', `the ${a0.label} rows add up to ${o.number}'s printed total (${periods.map(p => `${sum(V[p][a0.key])} vs ${o.total.values[p][oc.key]} in ${p}`).join(', ')}): the rows cover the whole dataset, so set "totals": true`); break; }
    }
    if (!totals) check('note', 'totals', 'no printed total row: set "totals": true only if the rows cover the whole dataset (the page says so, or another exhibit prints that total)');
  }
  printedCheck(ex, report, check);
  (ex.quirks || []).forEach(q => check('note', 'quirk', `as printed: ${q} (quote it; explain in the frame if it could confuse)`));

  // 3. Question patterns the numbers support.
  const allTot = (p, c) => ex.total ? tot(p, c) : sum(V[p][c.key]);
  if (/\b(only|exclud\w*|includ\w*)\b/i.test(ex.note || '')) {
    const den = ratio ? ratio[1] : amounts[0];
    hook('X-01', 'the note says what is in and what is out', den ? {
      prompt: `What does the ${p2} ${den.label} column of ${ex.number} count?`,
      options: ['Everything, including what the note under the exhibit leaves out.', 'TODO(the note in plain words: what is counted, what is left out)', ratio ? `Only the ${say(ratio[0])}: the part the bank expects to happen.` : 'TODO(a narrower wrong reading)'],
      answer: 1, traps: ['T15', null, ratio ? 'T08' : 'TODO'],
      feedback: ['Read the note under the exhibit: TODO(what it leaves out).', 'Right. The note says what is counted.', ratio ? `That is the ${say(ratio[0])} column. The ${den.label} column is everything counted, before the bank's judgment.` : 'TODO'],
      evidence: [`${ex.id}:note`]
    } : null);
  }
  if (ratio && /\b(estimates?|analysis|forecasts?)\b/i.test(ex.source || '')) hook('X-03', 'the source line names a data supplier and the bank\'s own analysis or estimates', {
    prompt: `The source line reads “${ex.source}”. Which column in ${ex.number} is the bank's own work?`,
    options: ['None of them: every number comes from the database, so they are all facts.', `${ratio[1].label}: the bank's forecast of what will happen.`, `${ratio[0].label} and ${rate.label}: TODO(how the bank estimates them, in plain words).`],
    answer: 2, traps: ['T09', 'T08', null],
    feedback: [`The source line names more than one source. TODO(who supplies the data); ${ratio[0].label} is the bank's estimate.`, `${ratio[1].label} comes from the database. The bank's estimate is ${ratio[0].label}.`, 'Right. TODO(why it is a view, not a count).'],
    evidence: [`${ex.id}:source`]
  });
  if (rate && ratio && many) {
    const [num, den] = ratio, u = num.unit;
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
    }
    // X-04 (mix): every row's rate moved one way, the all-rows rate the other way. Only when the rows cover the whole dataset.
    if (ex.total || totals) {
      const o1 = Math.round(allTot(p1, num) / allTot(p1, den) * 100), o2 = Math.round(allTot(p2, num) / allTot(p2, den) * 100);
      const down = moves.every(m => m.r2 <= m.r1) && moves.some(m => m.r2 < m.r1) && o2 > o1, up = moves.every(m => m.r2 >= m.r1) && moves.some(m => m.r2 > m.r1) && o2 < o1;
      if (down || up) {
        const grow = moves.map(m => ({...m, g: m.d2 - m.d1})).sort((a, b) => b.g - a.g), added = sum(grow.map(m => m.g)), lead = [];
        for (const m of grow) { if ((down ? m.r2 > o2 : m.r2 < o2) && m.g > 0) lead.push(m); if (sum(lead.map(x => x.g)) > added / 2) break; }
        const half = lead.length && sum(lead.map(x => x.g)) > added / 2;
        hook('X-04', `every ${nn}'s ${rate.label} ${down ? 'fell or stayed the same' : 'rose or stayed the same'}, yet the all-rows rate ${down ? 'rose' : 'fell'} from ${o1}% to ${o2}%: the mix moved${half ? ` (${listJoin(lead.map(x => x.row))} added ${sum(lead.map(x => x.g))} of the ${added} ${u} of new ${say(den)})` : ''}`, {
          prompt: `From ${p1} to ${p2}, every ${nn}'s ${rate.label} ${down ? 'fell or stayed the same' : 'rose or stayed the same'}, yet the rate for all rows ${down ? 'rose' : 'fell'} from ${o1}% to ${o2}%. How?`,
          options: [half ? `The mix changed: ${listJoin(lead.map(x => x.row))}, with ${down ? 'high' : 'low'} rates, added more than half of the new ${say(den)}.` : 'TODO(the mix changed: name the rows that grew most)', `The all-rows rate is the average of the ${nn}s' rates, so it cannot ${down ? 'rise' : 'fall'}.`, `The all-rows rate counts ${nn}s that are not in the table.`],
          answer: 0, traps: [null, 'T15', 'T15'],
          feedback: [`Right. The all-rows rate is weighted by size: when ${down ? 'high' : 'low'}-rate ${nn}s grow fastest, it can move against every row.`, `It is not a plain average: ${allTot(p2, num)} ÷ ${allTot(p2, den)} ≈ ${o2}%, weighted by size.`, `The rows add up to the whole dataset (${allTot(p2, den)} ${u}); the change comes from the mix, not from missing rows.`],
          evidence: [`${ex.id}:key`].concat(lead.length ? [`${ex.id}:${slug[lead[0].i]}`] : [])
        });
      }
    }
  }
  if (many && [ex.title].concat(periods, cols.map(c => c.label)).some(s => PERIOD_WORDS.test(s || ''))) {
    const mom = /\b(MoM|M\/M)\b/i.test([ex.title].concat(cols.map(c => c.label)).join(' '));
    hook('X-07', `${listJoin(periods)} side by side${mom ? ', and the title says MoM' : ''}: say which period each group measures (check: levels at each date, or flows during each period?)`, {
      prompt: `${ex.number} has ${periods.length} groups of columns, ${listJoin(periods)}. What do they show?`,
      options: [`The same ${cols.length} measures for ${listJoin(periods)}, one ${mom ? 'month' : 'period'} apart.`, mom ? `${p2} compared with the same month a year earlier.` : 'TODO(a wrong comparison period, e.g. year on year)', `What was added during ${listJoin(periods)}, not the level in each.`],
      answer: 0, traps: [null, 'T04', 'T06'],
      feedback: [`Right. Each group repeats the same columns for one ${mom ? 'month' : 'period'}; the change is what you work out between them.`, mom ? 'MoM in the title means month on month. A year-on-year comparison would need the same month of the year before.' : 'TODO', 'These are amounts in each period, not what was added in it. The change is the gap between the groups.'],
      evidence: [`${ex.id}:key`]
    });
  }
  if (outliers.length) hook('X-09', outliers.map(o => o.text).join('; '), null);
  titleClaim(ex, hook);

  // 4. Find-it tasks: across a row (change) and down a column (largest, highest, lowest); unique targets only.
  const cand = [], add = (id, i, scale, ask, right, hint) => { if (i !== null && i !== undefined) cand.push({pattern: id, scale, ask, target: rows[i], right: right(i), hint}); };
  if (rate && many) {
    const d = rows.map((x, i) => Math.abs(V[p2][rate.key][i] - V[p1][rate.key][i]));
    add('F-07', uniqueIndex(d, Math.max), 'row', `Tap the ${nn} whose ${rate.label} changed the most from ${p1} to ${p2}.`, i => `${rows[i]}: from ${V[p1][rate.key][i]}% to ${V[p2][rate.key][i]}%, ${d[i]} percentage points.`, `Read across each row: ${p1}, then ${p2}.`);
  }
  if (ratio && many) {
    const g = rows.map((x, i) => V[p2][ratio[0].key][i] - V[p1][ratio[0].key][i]);
    add('F-07', uniqueIndex(g, Math.max), 'row', `Tap the ${nn} that added the most ${say(ratio[0])}.`, i => `${rows[i]}: from ${V[p1][ratio[0].key][i]} to ${V[p2][ratio[0].key][i]} ${ratio[0].unit}, up ${g[i]}.`, `In each row, take ${p1} from ${p2} in the ${ratio[0].label} column.`);
  }
  const big = ratio ? ratio[1] : amounts[0];
  if (big) add('F-01', uniqueIndex(V[p2][big.key], Math.max), 'col', `Tap the ${nn} with the most ${say(big)}${many ? ` in ${p2}` : ''}.`, i => { const t = ex.total ? tot(p2, big) : totals ? sum(V[p2][big.key]) : null, w = t && shareWords(V[p2][big.key][i], t); return `${rows[i]}: ${V[p2][big.key][i]} ${big.unit}${w ? `, ${w} the ${t} ${big.unit}` : ''}.`; }, `Read down the ${big.label} column${many ? ` under ${p2}` : ''}.`);
  if (rate) {
    const under = many ? ` under ${p2}` : '';
    add('F-02', uniqueIndex(V[p2][rate.key], Math.max), 'col', `Tap the ${nn} with the highest ${rate.label}${many ? ` in ${p2}` : ''}.`, i => `${rows[i]}: ${V[p2][rate.key][i]}%.`, `Read down the ${rate.label} column${under}.`);
    add('F-02', uniqueIndex(V[p2][rate.key], Math.min), 'col', `Tap the ${nn} with the lowest ${rate.label}${many ? ` in ${p2}` : ''}.`, i => `${rows[i]}: ${V[p2][rate.key][i]}%.`, `Read down the ${rate.label} column${under}.`);
  }
  if (rate && many) {
    const same = rows.map((x, i) => V[p2][rate.key][i] === V[p1][rate.key][i] ? 1 : 0);
    add('F-07', uniqueIndex(same, Math.max) !== null && same.filter(Boolean).length === 1 ? same.indexOf(1) : null, 'row', `Tap the ${nn} whose ${rate.label} did not change.`, i => `${rows[i]}: ${V[p2][rate.key][i]}% in both.`, 'Look for the same rate in both groups.');
  }
  const odd = outliers.filter(o => o.i !== null).map(o => o.i), oddRows = [...new Set(odd)];
  if (oddRows.length === 1) add('F-08', oddRows[0], 'row', `Tap the ${nn} whose rate looks wrong next to its two numbers.`, i => `${rows[i]}: the labels are rounded, so the re-computed rate is off; the bank divided the unrounded numbers.`, 'Work each rate out again from its two columns.');
  r.findAll = cand;
  r.find = pickFinds(cand);

  // 5. Frame drafts (rules §4). Notes and sources need a paraphrase, so they stay TODO.
  const mom = /\b(MoM|M\/M)\b/i.test(ex.title || '');
  const label = c => c === rate && ratio ? `${rate.label} (${say(ratio[0])} ÷ ${say(ratio[1])})` : say(c); // printed labels keep their case
  const rowsAre = ex.category_noun && !words(ex.row_label).some(w => words(ex.category_noun).includes(w)) ? ` The first heading reads “${ex.row_label}”, but the rows are ${ex.category_noun}s.` : '';
  r.frame = {
    title: `${capital(listJoin(cols.map(c => say(c))))} for each ${nn}${many ? `, ${listJoin(periods)} side by side` : `, ${p1}`}.${mom ? ` MoM means month on month: read each row from ${p1} to ${p2}.` : ''}`,
    units: `${ex.units} for ${listJoin(amounts.map(c => say(c)))}${rate ? `; ${rate.label} is a rate in %` : ''}.${slips.map(c => ` The ${c.label} heading says ${unitWord(c.label)}, but its numbers are ${c.unit}.`).join('')}`,
    key: `Each ${many ? 'period' : 'row'} has ${listJoin(cols.map(label))}.${rowsAre}${ex.total ? ` The bottom row, “${ex.total.label}”, is printed by the bank.` : ''}`,
    note: `TODO(say in plain words what is counted and what is left out: “${ex.note}”)`,
    source: `TODO(say who supplies the data and who adds analysis or estimates, and which columns are an estimate: “${ex.source}”)`
  };
  r.frameZh = {
    title: `TODO(标题说了几个量、按什么分${many ? '；几个期间并排' : ''}${mom ? '；MoM 是环比' : ''})`,
    units: `TODO(每列的单位${slips.length ? '；指出表头印错的单位' : ''})`,
    key: 'TODO(每个期间各有哪几列；比例是哪两列相除)', note: 'TODO(统计口径：算了什么，没算什么)', source: 'TODO(来源一行写了谁：谁给数据，谁做估计)'
  };
  r.exhibit = emit(ex, {ratio: found ? ratio.map(c => c.key) : null, totals: totals && !ex.total, frame: Object.assign({}, r.frame, {zh: r.frameZh}), find: r.find});
  return r;
}

/* ---------- waterfalls (rendered by the waterfall component, C-014c) ---------- */
const RECORD_STEP = /\b(operat\w*|active|closed|cancel\w*|exclud\w*|remov\w*|dead|stranded|sold)\b/i;
const JUDGED_STEP = /\b(haircut\w*|adjust\w*|weight\w*|estimate\w*|probab\w*|risk|discount\w*|scor\w*)\b/i;
function analyseWaterfall(ex, all, report) {
  const r = blank(ex), check = checker(r), hook = hooker(r);
  const steps = Array.isArray(ex.steps) ? ex.steps : [], labels = steps.map(x => x && x.label), slug = labels.map(C.exSlug), u = ex.unit || '';
  if (steps.length < 3 || !steps[0] || steps[0].kind !== 'total' || steps.some(x => !x || typeof x.value !== 'number' || !['total', 'step'].includes(x.kind))) {
    check('error', 'spec', 'steps (3+) are required: a starting total, then steps and totals, each {label, kind, value}'); return r;
  }
  // 1. Walk the steps: every later total must be what the steps add up to, within the rounding of every label used.
  const walk = [], mism = [];
  let run = 0, slack = 0;
  steps.forEach((x, i) => {
    if (x.kind === 'total') {
      if (i) {
        if (Math.abs(run - x.value) > slack + halfStep(x.value) + 1e-9) check('error', 'total', `${x.label}: ${x.value} is not what the steps add up to (${fmt(run)}); re-read the page`);
        else if (Math.abs(run - x.value) > 1e-9) mism.push(`${x.label}: the steps add up to ${fmt(run)}, printed ${x.value}`);
      }
      walk.push({i, total: true, before: run, after: x.value, sum: run}); run = x.value; slack = halfStep(x.value);
    } else { walk.push({i, total: false, before: run, after: run + x.value}); run += x.value; slack += halfStep(x.value); }
  });
  if (!r.checks.some(c => c.code === 'total')) check('ok', 'total', 'every printed total is what the steps add up to (within rounding)');
  if (!ex.note) check('warn', 'note', 'no note under the exhibit: say in frame.note what the steps take out, and which steps are records and which are the bank\'s judgment');
  (ex.quirks || []).forEach(q => check('note', 'quirk', `as printed: ${q} (quote it; explain in the frame if it could confuse)`));
  printedCheck(ex, report, check);
  const cuts = walk.filter(w => !w.total), share = w => w.before > 0 ? Math.abs(steps[w.i].value) / w.before * 100 : null;
  const first = steps[0], lastW = walk.filter(w => w.total).pop(), last = steps[lastW.i];
  const rec = cuts.filter(w => RECORD_STEP.test(labels[w.i])), judged = cuts.filter(w => JUDGED_STEP.test(labels[w.i]));
  const afterRec = rec.length ? rec[rec.length - 1].after : null, recLast = rec.length ? rec[rec.length - 1] : null;
  // 2. Question patterns the numbers support.
  if (lastW.i > 0 && afterRec !== null && Math.abs(afterRec - first.value) > 1e-9 && first.value > 0 && afterRec > 0) {
    const s1 = Math.round(last.value / first.value * 100), s2 = Math.round(last.value / afterRec * 100);
    hook('X-01', `${last.label} (${last.value} ${u}) is ${s1}% of ${first.label} (${first.value} ${u}) but ${s2}% of the ${fmt(afterRec)} ${u} left after ${listJoin(rec.map(w => labels[w.i]))}`, {
      prompt: `${last.value} ${u} is about ${s2}% of ${fmt(afterRec)} ${u}, but only about ${s1}% of the ${first.value} ${u} in ${ex.number}. Which share is right?`,
      options: ['Only one of them: one number cannot be two different shares.', `Both: ${s2}% is of what is left after ${listJoin(rec.map(w => labels[w.i].toLowerCase()))}; ${s1}% is of the starting total.`, `${s1}%, because the starting total is always the right base.`],
      answer: 1, traps: ['T15', null, 'T15'],
      feedback: [`Both are right with different bases: ${last.value} ÷ ${first.value} ≈ ${s1}%, ${last.value} ÷ ${fmt(afterRec)} ≈ ${s2}%. Ask what a share is a share of.`, `Right. Say the base with the share: “${s2}% of the ${fmt(afterRec)} ${u}”.`, 'The right base depends on the question. TODO(say which base the report uses, and why).'],
      evidence: [`${ex.id}:${slug[recLast.i]}`]
    });
  }
  if (judged.length && /\b(analysis|estimates?|research)\b/i.test(ex.source || '')) {
    const names = judged.length === 1 ? labels[judged[0].i] : 'The ' + (judged.length === 4 ? 'four' : judged.length === 3 ? 'three' : judged.length === 2 ? 'two' : String(judged.length)) + (/haircut/i.test(labels[judged[0].i]) ? ' haircuts' : ' adjustments');
    hook('X-03', `the source line names the bank's own analysis; ${listJoin(judged.map(w => labels[w.i]))} are its judgment, ${rec.length ? listJoin(rec.map(w => labels[w.i])) + ' are records' : 'TODO(which steps are records)'}`, {
      prompt: `The source line reads “${ex.source}”. Which bars show the bank's own judgment?`,
      options: ['All of them: the total and every step come from the data supplier\'s records.', `Only the last bar: ${last.value} ${u} is a forecast, while the steps are measured facts.`, `${names}: TODO(how the bank works them out, in plain words).`],
      answer: 2, traps: ['T09', 'T08', null],
      feedback: [`The source line names more than one party. ${rec.length ? `${listJoin(rec.map(w => labels[w.i]))} ${rec.length > 1 ? 'are records' : 'is a record'}; the rest is the bank's analysis.` : 'TODO(which steps are records)'}`, `${names} ${judged.length > 1 ? 'are' : 'is'} not a measured fact but the bank's estimate, so the ${last.value} ${u} is too.`, 'Right. TODO(why it is a view, not a record).'],
      evidence: [`${ex.id}:source`]
    });
  }
  const pairs = [];
  for (let a = 0; a < cuts.length; a++) for (let b = a + 1; b < cuts.length; b++) {
    const A = cuts[a], B = cuts[b], va = Math.abs(steps[A.i].value), vb = Math.abs(steps[B.i].value), sa = share(A), sb = share(B);
    if (sa === null || sb === null || !Math.max(va, vb)) continue;
    if (Math.abs(va - vb) / Math.max(va, vb) <= 0.1 && Math.abs(sa - sb) >= 5) pairs.push({A, B, sa, sb, gap: Math.abs(sa - sb)});
  }
  pairs.sort((p, q) => q.gap - p.gap);
  if (pairs.length) {
    const p = pairs[0], big = p.sa > p.sb ? p.A : p.B, small = big === p.A ? p.B : p.A, vb = Math.abs(steps[big.i].value), vs = Math.abs(steps[small.i].value);
    hook('X-11', `${labels[p.A.i]} (${Math.abs(steps[p.A.i].value)} ${u}) and ${labels[p.B.i]} (${Math.abs(steps[p.B.i].value)} ${u}) are close in size, but ${Math.round(p.sa)}% and ${Math.round(p.sb)}% of what was left`, {
      prompt: `${labels[big.i]} (${vb} ${u}) is about the same size as ${labels[small.i]} (${vs} ${u}). Which reading is right?`,
      options: [`Each step comes off what is left: ${vb} of ${fmt(big.before)} ${u} is about ${Math.round(share(big))}%, ${vs} of ${fmt(small.before)} ${u} about ${Math.round(share(small))}%.`, `They weigh the same: both take away about ${Math.round((vb + vs) / 2)} ${u}.`, `Both are shares of the ${first.value} ${u} starting total.`],
      answer: 0, traps: [null, 'T03', 'T15'],
      feedback: ['Right. The steps come in turn, so a later step works on less and can take a bigger share of it.', `The amounts are close, the shares are not: ${vb} ÷ ${fmt(big.before)} ≈ ${Math.round(share(big))}%, ${vs} ÷ ${fmt(small.before)} ≈ ${Math.round(share(small))}%.`, 'Each step is taken from what is left at that point, not from the starting total.'],
      evidence: [`${ex.id}:${slug[big.i]}`]
    });
  }
  if (mism.length) hook('X-09', mism.join('; '), null);
  titleClaim(ex, hook);
  // 3. Find-it tasks: the biggest step, the largest share of what was left, the step after which a known level remains.
  const cand = [], add = (id, i, scale, ask, right, hint) => { if (i !== null && i !== undefined && i >= 0) cand.push({pattern: id, scale, ask, target: labels[i], right: right(i), hint}); };
  const pool = judged.length >= 2 ? judged : cuts, noun = judged.length >= 2 ? (/haircut/i.test(labels[judged[0].i]) ? 'haircut' : 'adjustment') : 'step';
  const pick = (vals) => { const k = uniqueIndex(vals, Math.max); return k === null ? null : pool[k].i; };
  add('F-01', pick(pool.map(w => Math.abs(steps[w.i].value))), 'size', `Tap the biggest ${noun}.`, i => `${labels[i]}: ${Math.abs(steps[i].value)} ${u}, the largest single ${noun}.`, 'Compare the floating bars.');
  add('F-02', pick(pool.map(w => share(w) || 0)), 'share', `Tap the ${noun} that takes the largest share of what is left.`, i => { const w = walk[i]; return `${labels[i]}: ${Math.abs(steps[i].value)} of ${fmt(w.before)} ${u}, about ${Math.round(share(w))}%.`; }, `Divide each ${noun} by what was left before it.`);
  if (recLast) add('F-09', recLast.i, 'level', `Tap the step after which ${fmt(recLast.after)} ${u} remain.`, i => `${labels[i]}: ${[first.value].concat(rec.map(w => Math.abs(steps[w.i].value))).join(' − ')} = ${fmt(walk[i].after)} ${u}.`, `Start at ${first.value} and take away each bar in turn.`);
  else { const k = cuts.find(w => w.after < first.value / 2); if (k) add('F-09', k.i, 'level', `Tap the step that takes the total below half of ${first.value} ${u}.`, i => `${labels[i]}: after it, ${fmt(walk[i].after)} ${u} remain.`, 'Follow the level the bars leave.'); }
  add('F-01', uniqueIndex(walk.map(w => w.total ? -Infinity : -Math.abs(steps[w.i].value)), Math.max), 'size', `Tap the smallest step.`, i => `${labels[i]}: ${Math.abs(steps[i].value)} ${u}.`, 'Compare the floating bars.');
  r.findAll = cand;
  r.find = pickFinds(cand);
  // 4. Frame drafts (rules §4). The note (or the absence of one) and the source need a paraphrase, so they stay TODO.
  const totals = walk.filter(w => w.total);
  r.frame = {
    title: `How ${first.label} (${first.value} ${u}) becomes ${last.label} (${last.value} ${u}), one step at a time.`,
    units: `${u} for every bar. The steps are amounts taken away${cuts.some(w => steps[w.i].value > 0) ? ' or added' : ''}, not percentages, so read each one against what is left.`,
    key: `The full bars are totals: ${first.value} ${u} at the start${totals.length > 1 ? `, ${last.value} ${u} at the end` : ''}. Each floating bar starts where the bar before it ended; the labels have no minus sign.`,
    note: ex.note ? `TODO(say in plain words what is counted: “${ex.note}”)` : 'TODO(no note is printed: say what the steps take out, and which steps are records and which are the bank\'s judgment)',
    source: `TODO(say who supplies the data and who adds analysis or estimates, and which steps are an estimate: “${ex.source}”)`
  };
  r.frameZh = {title: 'TODO(从哪个总数走到哪个总数，一步一步扣)', units: `TODO(每根柱的单位是 ${u}；各步是量，不是比例)`, key: 'TODO(两根完整的柱是总数，悬空的柱是各步，从上一根留下的高度开始)', note: 'TODO(统计口径；没印注释时说明各步扣掉了什么)', source: 'TODO(来源一行写了谁：哪几步是记录，哪几步是投行的判断)'};
  r.exhibit = emit(ex, {ratio: null, totals: false, frame: Object.assign({}, r.frame, {zh: r.frameZh}), find: r.find});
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
  // (waterfall step labels are checked word by word inside checkExhibitsPrinted, like table rows)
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
  (out.series || []).concat(out.columns || []).forEach(s => SPEC_ONLY.forEach(k => delete s[k]));
  if (add.ratio) { const target = out.type === 'table' ? (out.columns || []).find(c => c.unit === '%') : (out.series || []).find(s => s.mark === 'line'); if (target) target.ratio = add.ratio; }
  if (add.totals) out.totals = true;
  if (!out.frame) out.frame = add.frame;
  if (!out.find) out.find = add.find.map(f => ({ask: f.ask, target: f.target, right: f.right, hint: f.hint}));
  return out;
}

/* ---------- entry points ---------- */
function analyse(exhibits, report) {
  const list = Array.isArray(exhibits) ? exhibits : [exhibits];
  const results = list.map(ex => ex.type === 'table' ? analyseTable(ex, list, report) : ex.type === 'waterfall' ? analyseWaterfall(ex, list, report) : analyseBarLine(ex, list, report));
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
