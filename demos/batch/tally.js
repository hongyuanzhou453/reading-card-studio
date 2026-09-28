// 批量验证统计：对每份 deck 跑真实校验器 + 术语索引，输出「校验器抓到 : 人眼抓到」。
// 用法：node tally.js [critique.json]
//   critique.json 是质检结果（工作流产出），缺省时只统计校验器侧。

const fs = require('fs');
const path = require('path');

const PUB = path.join(__dirname, '..', '..', 'reading-card-studio', 'public', 'js');
const BATCH = __dirname;

// 把浏览器端的全局脚本装进 Node
const scope = new Function(
  fs.readFileSync(path.join(PUB, 'validate.js'), 'utf8')
  + fs.readFileSync(path.join(PUB, 'glossary.js'), 'utf8')
  + '; return { rcsValidate, rcsEstimatePublicCards, rcsBuildGlossary };',
)();

const critiquePath = process.argv[2];
let critiques = {};
if (critiquePath && fs.existsSync(critiquePath)) {
  const raw = JSON.parse(fs.readFileSync(critiquePath, 'utf8'));
  (Array.isArray(raw) ? raw : raw.results || []).forEach((r) => {
    if (r && r.id) critiques[r.id] = r;
  });
}

const files = fs.readdirSync(BATCH).filter((f) => /^deck-.+\.json$/.test(f)).sort();
if (!files.length) {
  console.error('没有找到 deck-*.json');
  process.exit(1);
}

const rows = [];
let totErr = 0; let totWarn = 0; let totEye = 0; let totEyeHigh = 0;
const catCount = {};
const tensionAll = [];

files.forEach((f) => {
  const id = f.replace(/^deck-|\.json$/g, '');
  let deck;
  try {
    deck = JSON.parse(fs.readFileSync(path.join(BATCH, f), 'utf8'));
  } catch (e) {
    rows.push({ id, err: 'JSON 解析失败: ' + e.message });
    return;
  }
  const data = deck.data || deck;
  const article = deck.article || '';
  const v = scope.rcsValidate(data, article);
  const g = scope.rcsBuildGlossary(data);
  const est = scope.rcsEstimatePublicCards(data);

  const errs = v.errors.length + g.errors.length;
  const warns = v.warns.length + g.notes.length;

  const c = critiques[id];
  const eyeAll = c ? c.findings.length : null;
  const eyeHigh = c ? c.findings.filter((x) => x.confidence === 'high').length : null;
  if (c) {
    c.findings.forEach((x) => { catCount[x.category] = (catCount[x.category] || 0) + 1; });
  }

  totErr += errs; totWarn += warns;
  if (eyeAll !== null) { totEye += eyeAll; totEyeHigh += eyeHigh; }

  // 装置采用情况：验证「该省则省」
  const devices = [
    data.confusables && data.confusables.length ? 'C' : '-',
    data.hedging && data.hedging.ladder && data.hedging.ladder.length >= 3 ? 'H' : '-',
    data.argument_map && data.argument_map.steps && data.argument_map.steps.length >= 3 ? 'A' : '-',
  ].join('');

  rows.push({
    id,
    segs: (data.segments || []).length,
    cards: est,
    devices,
    err: errs,
    warn: warns,
    eye: eyeHigh === null ? '—' : `${eyeHigh}${eyeAll > eyeHigh ? `(+${eyeAll - eyeHigh}低)` : ''}`,
    ratio: eyeHigh === null ? '—' : `${errs} : ${eyeHigh}`,
    errSample: [...v.errors, ...g.errors].slice(0, 2).map((e) => e.msg.slice(0, 44)),
  });
});

const pad = (s, n) => String(s).padEnd(n, ' ');
console.log('\n=== 逐篇 ===');
console.log(pad('素材', 14) + pad('段', 3) + pad('张', 4) + pad('装置', 6) + pad('校验错', 6) + pad('提示', 5) + pad('人眼', 10) + '比值');
console.log('-'.repeat(66));
rows.forEach((r) => {
  if (r.err && typeof r.err === 'string') { console.log(pad(r.id, 14) + r.err); return; }
  console.log(pad(r.id, 14) + pad(r.segs, 3) + pad(r.cards, 4) + pad(r.devices, 6)
    + pad(r.err, 6) + pad(r.warn, 5) + pad(r.eye, 10) + r.ratio);
});

console.log('\n=== 合计 ===');
console.log(`校验器抓到 ${totErr} 条错误 + ${totWarn} 条提示`);
if (Object.keys(critiques).length) {
  console.log(`人眼抓到 ${totEyeHigh} 条高置信（另 ${totEye - totEyeHigh} 条低置信）`);
  console.log(`\n比值（错误 : 高置信人眼）= ${totErr} : ${totEyeHigh}`);
  console.log('\n人眼发现的类型分布：');
  Object.entries(catCount).sort((a, b) => b[1] - a[1])
    .forEach(([k, n]) => console.log(`  ${pad(k, 12)} ${n}`));
}

console.log('\n=== 装置采用（C=易混词 H=语气刻度 A=论证结构）===');
rows.filter((r) => r.devices).forEach((r) => console.log(`  ${pad(r.id, 14)} ${r.devices}`));

console.log('\n=== 校验器报错样例 ===');
rows.filter((r) => r.errSample && r.errSample.length)
  .forEach((r) => r.errSample.forEach((m) => console.log(`  [${r.id}] ${m}`)));
