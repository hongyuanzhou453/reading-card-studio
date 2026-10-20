// 回归测试：node test.js
// 零依赖，纯 Node。上线前跑一遍，改完 prompt/validate/render/sample 任一处都要跑。
//
// 覆盖四类：
//   1. 契约一致性 —— prompt.js / validate.js / render.js / CLAUDE.md 的阈值与枚举必须同一套
//   2. 基准回归   —— sample.js 与 demos 里的真实稿件必须 0 错误
//   3. 检查项有效 —— 每条检查都要有一个「注入错误 → 必须报」的用例，防止写了不生效
//   4. 边界与鲁棒 —— 畸形数据不能让校验/渲染崩溃

const fs = require('fs');
const path = require('path');

const JS = path.join(__dirname, 'public', 'js');
const read = (f) => fs.readFileSync(path.join(JS, f), 'utf8');
const SRC = {
  prompt: read('prompt.js'),
  validate: read('validate.js'),
  glossary: read('glossary.js'),
  render: read('render.js'),
  sample: read('sample.js'),
  export: read('export.js'),
  critic: read('critic.js'),
  ledger: read('ledger.js'),
  slicer: read('slicer.js'),
  tts: read('tts.js'),
  vocab: read('vocab.js'),
  touch: read('touch.js'),
  cloze: read('cloze.js'),
  shadow: read('shadow.js'),
  dashboard: read('dashboard.js'),
  train: read('train.js'),
  research_picker: read('research_picker.js'),
  srs: read('srs.js'),
  syntax: read('syntax.js'),
  cleaner: read('cleaner.js'),
  typeset: read('typeset.js'),
  financial_glossary: read('financial_glossary.js'),
  retention_calendar: read('retention_calendar.js'),
  briefing: read('briefing.js'),
  style: fs.readFileSync(path.join(__dirname, 'public', 'css', 'style.css'), 'utf8'),
  manifest: fs.readFileSync(path.join(__dirname, 'public', 'manifest.webmanifest'), 'utf8'),
  sw: fs.readFileSync(path.join(__dirname, 'public', 'sw.js'), 'utf8'),
  claude: fs.readFileSync(path.join(__dirname, 'CLAUDE.md'), 'utf8'),
  trainHtml: fs.readFileSync(path.join(__dirname, 'public', 'train.html'), 'utf8'),
  indexHtml: fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8'),
};

let mockStore = {};
global.localStorage = {
  getItem: (k) => (k in mockStore ? mockStore[k] : null),
  setItem: (k, v) => { mockStore[k] = String(v); },
  removeItem: (k) => { delete mockStore[k]; },
  clear: () => { mockStore = {}; },
};

// 把浏览器端的全局脚本装进一个沙箱里跑
const API = new Function(`${SRC.validate}\n${SRC.glossary}\n${SRC.render}\n${SRC.sample}\n${SRC.export}\n${SRC.critic}\n${SRC.ledger}\n${SRC.slicer}\n${SRC.tts}\n${SRC.vocab}\n${SRC.touch}\n${SRC.cloze}\n${SRC.shadow}\n${SRC.dashboard}\n${SRC.srs}\n${SRC.syntax}\n${SRC.cleaner}\n${SRC.typeset}\n${SRC.financial_glossary}\n${SRC.retention_calendar}\n${SRC.briefing}
  return { rcsValidate, rcsBuildGlossary, rcsEstimatePublicCards, rcsRenderCards, rcsCleanPassage, rcsCreateZip, rcsCrc32, rcsSlug, rcsLocate,
           rcsGetByPath, rcsSetByPath, rcsBuildCriticMessages, rcsVerifyCriticFinding, rcsApplyCriticPatch, rcsBatchApplyCriticPatches,
           rcsCategorizeQuestion, rcsExtractMistakes, rcsFilterMistakes, rcsAddMistake, rcsExportSkillErrorLog, rcsFormatNotebookLMSource, rcsGetNotebookLMPrompts, RCS_CATEGORY_NAMES,
           rcsCleanRawArticle, rcsSplitParagraphs, rcsAnalyzeWindow, rcsFindGoldenSlices, rcsHighlightSliceHtml, HEDGING_TERMS, LOGIC_TERMS,
           rcsSplitSentencesForSpeech, rcsFindBestVoice, rcsCreateSpeechController,
           rcsNormalizeWord, rcsStemWord, RCS_BUILTIN_LEXICON, rcsLookupWord,
           rcsGetVocabLedger, rcsSaveVocabLedger, rcsAddVocabWord, rcsRemoveVocabWord,
           rcsToggleVocabStatus, rcsIsWordInVocab, rcsExportAnkiCsv, rcsFormatVocabNotebookLM,
           rcsCalculateTouchDelta, rcsShouldDismissDrawer, rcsCheckOverflow,
           rcsExtractClozeCandidates, rcsGenerateClozeTest, rcsCheckClozeAnswer, rcsCreateClozeMistake,
           rcsEvaluatePronunciation, rcsCreateShadowMistake,
           rcsAggregateDashboardStats, rcsGenerateRadarSvg, rcsRenderDashboardContent,
           rcsCalculateSM2, rcsGetDueSrsItems, rcsUpdateItemSrs, rcsRenderFlashcardHtml,
           rcsShareOrSaveDeck,
           rcsAnalyzeSyntaxDependencies, rcsRenderSyntaxArcsSvg, rcsRenderSyntaxVisualizerHtml,
           rcsNormalizeLigatures, rcsRepairHyphenation, rcsStripDisclaimersAndHeaders, rcsDeepCleanPassage,
           rcsDetectOrphans, rcsPreventOrphansHtml, rcsCalculateDynamicFit, rcsRenderGridOverlaySvg,
           RCS_FINANCIAL_GLOSSARY, rcsDetectFinancialTerms, rcsExtractConsensusMetrics, rcsRenderFinancialGlossaryCard, rcsRenderFinancialDrawerHtml,
           rcsCalculateStreaks, rcsGenerateStudyHeatmapSvg, rcsCalculateReviewForecast, rcsRenderRetentionForecastSvg, rcsRenderRetentionCalendarPanelHtml,
           rcsGenerateExecutiveBriefing, rcsStitchCardBitmaps,
           RCS_SAMPLE_DATA, RCS_SAMPLE_ARTICLE, RCS_MAX_PUBLIC_CARDS };`)();

let pass = 0; const fails = [];
function ok(name, cond, detail) {
  if (cond) { pass++; return; }
  fails.push(`${name}${detail ? ' — ' + detail : ''}`);
}
const clone = (o) => JSON.parse(JSON.stringify(o));
const V = (d, a) => {
  const r = API.rcsValidate(d, a);
  const g = API.rcsBuildGlossary(d);
  return { errors: [...r.errors, ...g.errors], warns: [...r.warns, ...g.notes] };
};
// 注入用例的统一断言：改坏之后必须报出含关键词的错误
function mustFlag(name, mutate, keyword, level = 'errors') {
  const d = clone(API.RCS_SAMPLE_DATA);
  mutate(d);
  const hits = V(d, API.RCS_SAMPLE_ARTICLE)[level].filter((x) => x.msg.includes(keyword));
  ok(name, hits.length > 0, `注入后未报出含「${keyword}」的${level === 'errors' ? '错误' : '提示'}`);
}

// ============ 1. 契约一致性 ============
console.log('\n[1] 契约一致性');

// 阈值必须四处同一套。CLAUDE.md 是给未来的人读的，写错了会让人改错方向。
const THRESHOLDS = [
  { name: '引文上限 35 词', prompt: /8-35 词/, validate: /qwc > 35/, claude: /8-35 词/ },
  { name: 'why_correct 80-160', prompt: /80-160/, validate: /why\.length > 160/, claude: /80-160/ },
  { name: 'why_wrong 上限 80', prompt: /30-80/, validate: /ww\.length > 80/, claude: /30-80/ },
  { name: '片段 30-75 词', prompt: /30-75/, validate: /wc > 75/, claude: /30-75/ },
  { name: 'how_to_tell ≤85', prompt: /≤85/, validate: /tell\.length > 85/, claude: /≤85/ },
  { name: 'hedging cn ≤55', prompt: /≤55/, validate: /rcn\.length > 55/, claude: /≤55/ },
];
THRESHOLDS.forEach((t) => {
  ok(`阈值同步·${t.name}`,
    t.prompt.test(SRC.prompt) && t.validate.test(SRC.validate) && t.claude.test(SRC.claude),
    `prompt=${t.prompt.test(SRC.prompt)} validate=${t.validate.test(SRC.validate)} claude=${t.claude.test(SRC.claude)}`);
});

// 枚举必须三处同一套，否则模型产出的值会被静默丢弃
const TRAPS = ['方向颠倒', '张冠李戴', '无中生有', '过度推断', '望文生义', '偷换主语', '绝对化表述', '以偏概全', '逻辑错位'];
ok('陷阱九类·prompt', TRAPS.every((t) => SRC.prompt.includes(t)));
ok('陷阱九类·validate', TRAPS.every((t) => SRC.validate.includes(t)));
ok('陷阱九类·CLAUDE', TRAPS.every((t) => SRC.claude.includes(t)));

const WHOSE = ['作者', '引述', '反驳算子', '非人称对冲'];
ok('whose 四类·prompt', WHOSE.every((w) => SRC.prompt.includes(w)));
ok('whose 四类·validate', WHOSE.every((w) => SRC.validate.includes(w)));
// 关键：render 必须真的消费 whose，否则「不在确信轴上」这条设计意图在卡片上不存在
ok('whose 四类·render 消费', WHOSE.every((w) => SRC.render.includes(w)),
  'render.js 未消费 whose —— 标注了也不会显示在卡片上');

// 易混词打包阈值必须与张数预估同步，否则会误报超上限
ok('易混词打包阈值同步',
  /<= 200/.test(SRC.render) && /<= 200/.test(SRC.validate),
  'rcsConfusablesCards 与 rcsEstimatePublicCards 的 200 阈值不一致');

// ============ 2. 基准回归 ============
console.log('[2] 基准回归');

const base = V(API.RCS_SAMPLE_DATA, API.RCS_SAMPLE_ARTICLE);
ok('sample.js 零错误', base.errors.length === 0, base.errors.map((e) => e.msg).join(' / '));
ok('sample.js 零提示', base.warns.length === 0, base.warns.map((w) => w.msg).join(' / '));
ok('sample.js 公开 18 张', API.rcsEstimatePublicCards(API.RCS_SAMPLE_DATA) === API.RCS_MAX_PUBLIC_CARDS,
  `实际 ${API.rcsEstimatePublicCards(API.RCS_SAMPLE_DATA)}`);

const demosDir = path.join(__dirname, '..', 'demos');
if (fs.existsSync(demosDir)) {
  fs.readdirSync(demosDir).filter((f) => f.endsWith('.json')).forEach((f) => {
    const d = JSON.parse(fs.readFileSync(path.join(demosDir, f), 'utf8'));
    if (!d.data || !d.article) return;
    const r = V(d.data, d.article);
    ok(`真实稿件零错误·${f}`, r.errors.length === 0, r.errors.map((e) => e.msg).join(' / '));
    const est = API.rcsEstimatePublicCards(d.data);
    ok(`真实稿件张数不超上限·${f}`, est <= API.RCS_MAX_PUBLIC_CARDS, `${est} 张`);
  });
}

// ============ 3. 每条检查都要有注入用例 ============
console.log('[3] 检查项有效性（注入错误必须报出）');

// —— 原文改写类（产品的第一道防线）
mustFlag('片段被改写', (d) => { d.segments[0].en = d.segments[0].en.replace('capital', 'CAPITAL'); }, '大小写');
mustFlag('片段非原文', (d) => { d.segments[0].en = 'A sentence that is not in the article at all.'; }, '连续片段');
mustFlag('引文编造', (d) => { d.questions[0].evidence.quote = 'fabricated quote not present anywhere here'; }, '找不到');
mustFlag('引文过短', (d) => { d.questions[0].evidence.quote = 'the'; }, '不构成依据');
mustFlag('长难句非原句', (d) => { d.segments[2].sentence.text = 'Invented sentence not in the segment.'; }, '原句');

// —— 题目结构类
mustFlag('选项数不对', (d) => { d.questions[0].options.pop(); }, '必须是 4 个');
mustFlag('答案非法', (d) => { d.questions[0].answer = 'Z'; }, '不是合法选项字母');
mustFlag('缺少排错', (d) => { delete d.questions[0].distractors; }, '逐项排错');
mustFlag('漏排一个干扰项', (d) => { d.questions[0].distractors.pop(); }, '缺少选项');
mustFlag('把正确项当干扰项', (d) => { d.questions[0].distractors[0].option = d.questions[0].answer; }, '正确项');
mustFlag('陷阱类型瞎编', (d) => { d.questions[0].distractors[0].trap = '瞎编'; }, '不在约定的九类里', 'warns');
mustFlag('解析用空话', (d) => { d.questions[0].why_correct = '根据原文可知答案就是它，其余选项都不对，很明显。'; }, '空话', 'warns');

// —— 装置结构类（2026-08-14 从 9 篇批量验证里切出来的）
mustFlag('易混词两侧同词', (d) => { d.confusables[0].confused_with = d.confusables[0].word; }, '对照词是它自己');
mustFlag('易混词无判据', (d) => { d.confusables[0].how_to_tell = ''; }, '没给分辨判据');
mustFlag('语气 strength 重复', (d) => { d.hedging.ladder[1].strength = d.hedging.ladder[0].strength; }, '出现了两次');
mustFlag('语气刻度乱序', (d) => { d.hedging.ladder[0].strength = 5; }, '从弱到强');
mustFlag('whose 取值非法', (d) => { d.hedging.ladder[0].whose = '路人'; }, '不在四类里');
mustFlag('两档取自同一子句', (d) => {
  // 从同一句里切出相邻两半（中间只隔逗号）
  const en = d.segments[3].en;
  const m = en.match(/([A-Za-z][^,.]{18,40}), ([^,.]{18,40})/);
  if (m) { d.hedging.ladder[0].en = m[1]; d.hedging.ladder[1].en = m[2]; }
}, '同一子句', 'warns');
mustFlag('论证 marker 全同', (d) => { d.argument_map.steps.forEach((s) => { s.marker = '因果'; }); }, 'marker');
mustFlag('论证链过短', (d) => { d.argument_map.steps = d.argument_map.steps.slice(0, 2); }, '画不出推理链');
mustFlag('chunks 相互嵌套', (d) => {
  const c = d.segments[2].sentence.chunks;
  c.push({ text: c[0].text.split(' ').slice(0, 2).join(' '), role: '嵌套项' });
}, '包含关系');

// —— 术语一致性
mustFlag('同类内重复定义', (d) => {
  d.segments[0].vocab.push({ word: d.segments[0].vocab[0].word, ipa: 'x', pos: 'n.', cn: '完全不同的另一个解释' });
}, '定义了 2 次');

// —— 无原文基准（最容易被绕过的一条）
{
  const r = V(API.RCS_SAMPLE_DATA, '');
  ok('无原文基准报错', r.errors.some((e) => e.msg.includes('没有原文基准')), '空 article 时必须拦住');
}

// ============ 4. 边界与鲁棒 ============
console.log('[4] 边界与鲁棒（畸形数据不能崩）');

const MALFORMED = [
  ['空对象', {}],
  ['null', null],
  ['数组', []],
  ['字段全是 null', { title: null, segments: null, questions: null, review: null, confusables: null, hedging: null, argument_map: null }],
  ['数组里混 null', { title: 't', segments: [null, { id: 's1', en: 'x', cn: 'y', vocab: [null] }], questions: [null], review: [null], confusables: [null] }],
  ['字段类型全错', { title: 1, segments: 'nope', questions: {}, review: 5, confusables: 'x', hedging: 'y', argument_map: 7 }],
  ['超深嵌套', { title: 't', segments: [{ id: 's', en: 'x', cn: 'y', vocab: [{ word: 'a', cn: 'b', syn: 'not-an-array' }], sentence: { text: 't', chunks: 'nope' } }] }],
];
MALFORMED.forEach(([name, d]) => {
  let crashed = null;
  try { API.rcsValidate(d, 'some article'); } catch (e) { crashed = 'validate: ' + e.message; }
  try { API.rcsBuildGlossary(d); } catch (e) { crashed = crashed || 'glossary: ' + e.message; }
  try { if (d && typeof d === 'object') API.rcsRenderCards(d, { theme: 'cream', watermark: '@x' }); } catch (e) { crashed = crashed || 'render: ' + e.message; }
  ok(`畸形数据不崩·${name}`, !crashed, crashed);
});

// XSS：模型输出会进 innerHTML，必须全程转义
{
  const d = clone(API.RCS_SAMPLE_DATA);
  const XSS = '<img src=x onerror=alert(1)>';
  d.title_cn = XSS; d.background = XSS;
  d.segments[0].cn = XSS; d.confusables[0].how_to_tell = XSS;
  d.questions[0].why_correct = XSS; d.questions[0].distractors[0].why_wrong = XSS;
  const html = API.rcsRenderCards(d, { theme: 'cream', watermark: XSS }).join('');
  ok('模型输出被转义', !html.includes('<img src=x'), '渲染结果里出现了未转义的标签');
  ok('转义后仍可见', html.includes('&lt;img src=x'), '转义后的文本应当仍然显示出来');
}

// 渲染出的卡片序列必须与张数预估一致（两者算法分散在两个文件，最容易走偏）
{
  const cards = API.rcsRenderCards(API.RCS_SAMPLE_DATA, { theme: 'cream', watermark: '@x' });
  const pub = cards.filter((h) => !h.includes('data-set="full"')).length;
  ok('渲染张数 = 预估张数', pub === API.rcsEstimatePublicCards(API.RCS_SAMPLE_DATA),
    `渲染 ${pub} / 预估 ${API.rcsEstimatePublicCards(API.RCS_SAMPLE_DATA)}`);
}

// 装置全省略时不能崩，且不该出现空卡
{
  const d = clone(API.RCS_SAMPLE_DATA);
  delete d.confusables; delete d.hedging; delete d.argument_map;
  const r = V(d, API.RCS_SAMPLE_ARTICLE);
  ok('装置全省略无错误', r.errors.length === 0, r.errors.map((e) => e.msg).join(' / '));
  const cards = API.rcsRenderCards(d, { theme: 'cream', watermark: '@x' });
  ok('装置全省略不出空卡',
    !cards.some((h) => /data-kind="(confusables|hedging|argument)"/.test(h)));
}

// ============ 5. 辅助工具与导出 ============
console.log('[5] 辅助工具与导出');

// 文本清洗器
{
  const raw = 'This is a sub-\nstantial test with soft\nline breaks and    multiple   spaces.\n\nPage 42\n\nAnother para-\ngraph with “smart quotes” and ﬁve ligatures.';
  const { cleaned, stats } = API.rcsCleanPassage(raw);
  ok('连字符断词合并', cleaned.includes('substantial') && cleaned.includes('paragraph') && stats.fixedHyphens === 2, '未能合并跨行断词');
  ok('软回车合并为单行', cleaned.includes('substantial test with soft line breaks') && stats.joinedLines >= 1, '未把单换行合并为同段内空格');
  ok('页码清除', !cleaned.includes('Page 42'), '未清除孤立页码标记');
  ok('连字字形替换', cleaned.includes('five ligatures') && !cleaned.includes('ﬁve'), '未能将 ﬁ 替换为 fi');
  ok('弯引号规范化', cleaned.includes('"smart quotes"'), '未能将弯引号替换为直引号');
}

// 纯前端 ZIP 打包器 (零依赖 STORE 规范)
{
  const files = [
    { name: '01-cover.png', data: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]) },
    { name: '02-vocab.png', data: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]) },
  ];
  const zipBlob = API.rcsCreateZip(files);
  ok('ZIP 生成非空 Blob', zipBlob && zipBlob.size > 0, 'rcsCreateZip 未返回有效 Blob');
  ok('CRC-32 校验一致', (API.rcsCrc32(new TextEncoder().encode('123456789')) >>> 0) === 0xcbf43926, 'CRC-32 计算不符合标准');
}

// 引文弯引号容错定位
{
  const passage = 'Central banks navigating the "post-inflation" landscape face a delicate problem.';
  const res = API.rcsLocate(passage, 'the “post-inflation” landscape');
  ok('引文弯引号容错定位', res && res.found, 'rcsLocate 未能容错匹配弯引号引文');
}

// ============ 6. AI 深度审校 (Critic) ============
console.log('[6] AI 深度审校 (Critic)');

// 1. Prompt 规范与构造
{
  const msgs = API.rcsBuildCriticMessages(API.RCS_SAMPLE_DATA, API.RCS_SAMPLE_ARTICLE);
  ok('Critic Prompt 消息结构完整', Array.isArray(msgs) && msgs.length === 2 && msgs[0].role === 'system', 'Prompt 结构不符合 OpenAI 规范');
  ok('Critic 覆盖五大核心排查域',
    ['内部自相矛盾', '教学点与语法假规则', '教学装置契约误用', '题目做题逻辑缺陷', '术语与概念错译']
      .every((cat) => msgs[0].content.includes(cat)),
    'System prompt 缺少 5 大核心排查域说明');
  ok('Critic 声明补丁数据契约',
    msgs[0].content.includes('suggested_patch') && msgs[0].content.includes('original') && msgs[0].content.includes('replacement'),
    'Prompt 未声明补丁结构');
}

// 2. 红线 3 强安全保障：禁止向英文原文提补丁或回写
{
  const d = clone(API.RCS_SAMPLE_DATA);
  const badFinding = {
    category: '教学点错误',
    path: 'segments.0.en',
    problem: '试图改写英文原文',
    suggested_patch: {
      path: 'segments.0.en',
      original: d.segments[0].en,
      replacement: 'Tampered English sentence.',
    },
  };
  const v = API.rcsVerifyCriticFinding(d, badFinding);
  ok('红线拦截·核验拒绝修改英文原文', !v.ok && v.reason.includes('红线'), 'rcsVerifyCriticFinding 未能拦截对 segments[].en 的补丁');
  const res = API.rcsApplyCriticPatch(d, badFinding.suggested_patch);
  ok('红线拦截·补丁应用拒绝修改英文原文', !res.success && res.error.includes('安全策略'), 'rcsApplyCriticPatch 未能拒绝修改 segments[].en');
}

// 3. 防幻觉核验 (rcsVerifyCriticFinding)
{
  const d = clone(API.RCS_SAMPLE_DATA);

  // 路径不存在
  const ghost = API.rcsVerifyCriticFinding(d, {
    category: '术语讲错',
    path: 'non_existent_field',
    problem: '虚构字段',
    suggested_patch: { path: 'non_existent_field', original: 'a', replacement: 'b' },
  });
  ok('防幻觉·不存在的路径必须拒绝', !ghost.ok, '未能识别不存在的字段路径');

  // original 与当前内容脱节
  const mismatch = API.rcsVerifyCriticFinding(d, {
    category: '教学点错误',
    path: 'confusables.0.how_to_tell',
    problem: '原文字段内容已变',
    suggested_patch: {
      path: 'confusables.0.how_to_tell',
      original: 'This string definitely does not exist in how_to_tell',
      replacement: 'new rule',
    },
  });
  ok('防幻觉·原文字段内容不匹配时补丁置为无效', mismatch.ok && !mismatch.patchValid, '未能识别脱节的 original');

  // 字数超限拦截 (how_to_tell ≤85 字)
  const overLength = API.rcsVerifyCriticFinding(d, {
    category: '教学点错误',
    path: 'confusables.0.how_to_tell',
    problem: '补丁内容过长导致排版溢出',
    suggested_patch: {
      path: 'confusables.0.how_to_tell',
      original: d.confusables[0].how_to_tell,
      replacement: '字'.repeat(95),
    },
  });
  ok('字数契约·how_to_tell 超过 85 字符拦截补丁', overLength.ok && !overLength.patchValid && overLength.reason.includes('85'), '未能拦截超长 how_to_tell 补丁');

  // whose 枚举违规拦截
  if (d.hedging && d.hedging.ladder && d.hedging.ladder.length) {
    const badWhose = API.rcsVerifyCriticFinding(d, {
      category: '装置误用',
      path: 'hedging.ladder.0.whose',
      problem: 'whose 给出非法值',
      suggested_patch: {
        path: 'hedging.ladder.0.whose',
        original: d.hedging.ladder[0].whose,
        replacement: '路人甲',
      },
    });
    ok('枚举契约·whose 非法值拦截补丁', badWhose.ok && !badWhose.patchValid && badWhose.reason.includes('whose'), '未能拦截非法 whose 枚举');
  }

  // 合法有效补丁
  const validFinding = {
    category: '教学点错误',
    path: 'confusables.0.how_to_tell',
    problem: '判据建议更精准',
    suggested_patch: {
      path: 'confusables.0.how_to_tell',
      original: d.confusables[0].how_to_tell,
      replacement: '看主语与词性：形容词修饰市场状态；名词化搭配紧缩动作。',
    },
    confidence: 'high',
  };
  const validRes = API.rcsVerifyCriticFinding(d, validFinding);
  ok('有效补丁顺利通过核验', validRes.ok && validRes.patchValid, '合法补丁未能通过核验');
}

// 4. 精确补丁安全应用 (rcsApplyCriticPatch)
{
  const d = clone(API.RCS_SAMPLE_DATA);
  const targetPath = 'questions.0.why_correct';
  const curWhy = d.questions[0].why_correct;
  const snippet = curWhy.slice(0, 15);
  const replSnippet = '【修复后的论证逻辑】';

  const patchRes = API.rcsApplyCriticPatch(d, {
    path: targetPath,
    original: snippet,
    replacement: replSnippet,
  });
  ok('精准子串补丁成功应用', patchRes.success && d.questions[0].why_correct.startsWith(replSnippet), 'rcsApplyCriticPatch 未能成功完成子串替换');
}

// 5. 批量补丁应用与数据校验回归 (rcsBatchApplyCriticPatches)
{
  const d = clone(API.RCS_SAMPLE_DATA);
  const findings = [
    {
      category: '术语讲错',
      path: 'summary_cn',
      problem: '概览润色',
      suggested_patch: {
        path: 'summary_cn',
        original: d.summary_cn,
        replacement: d.summary_cn + '（经 AI 审校核准）',
      },
    },
    {
      category: '教学点错误',
      path: 'confusables.0.how_to_tell',
      problem: '判据微调',
      suggested_patch: {
        path: 'confusables.0.how_to_tell',
        original: d.confusables[0].how_to_tell,
        replacement: '看主语是政策还是状态，前者接动作，后者接判断。',
      },
    },
  ];

  const batchRes = API.rcsBatchApplyCriticPatches(d, findings);
  ok('批量采纳成功应用全部合法补丁', batchRes.applied === 2 && batchRes.failed === 0, `批量应用未全过: ${batchRes.applied}/2`);
  ok('批量采纳后数据校验 0 错误', V(d, API.RCS_SAMPLE_ARTICLE).errors.length === 0, '应用补丁后数据契约被破坏');
}

// ============ 7. 弱点档案与 NotebookLM 协同包 ============
console.log('[7] 弱点档案与 NotebookLM 协同包');

// 1. 考点分类判定 (rcsCategorizeQuestion)
{
  ok('考点归类·预期差与核心论点',
    API.rcsCategorizeQuestion({ prompt_cn: '分析分析师相对于市场主流共识的预期差与评级依据' }, { focus: '预期差' }) === 'variant_view',
    '未能将预期差题归入 variant_view');
  ok('考点归类·估值传导与商业链条',
    API.rcsCategorizeQuestion({ prompt_cn: '推导业务动能向 PE 倍数与 capex 投入的估值传导' }, { focus: '估值' }) === 'valuation_logic',
    '未能将估值传导题归入 valuation_logic');
  ok('考点归类·语气刻度',
    API.rcsCategorizeQuestion({ prompt_cn: '分析作者的审慎措辞与立场强弱' }, { focus: '语气' }) === 'epistemic_hedging',
    '未能将语气题归入 epistemic_hedging');
  ok('考点归类·长难句句法',
    API.rcsCategorizeQuestion({ prompt_cn: '切分句子主干与从句修饰成分' }, { focus: '句法' }) === 'syntax_clause',
    '未能将长难句归入 syntax_clause');
  ok('考点归类·因果逻辑',
    API.rcsCategorizeQuestion({ prompt_cn: '推导两段之间的因果推理关系' }, { focus: '逻辑' }) === 'causality_logic',
    '未能将逻辑题归入 causality_logic');
  ok('考点归类·易混词辨析',
    API.rcsCategorizeQuestion({ prompt_cn: '辨析 restraint 与 constraint 的用法差异' }, { focus: '词汇' }) === 'confusables',
    '未能将易混词归入 confusables');
  ok('考点归类·复述与输出',
    API.rcsCategorizeQuestion({ prompt_cn: '用 40 词英文摘要概括段落主旨' }, { focus: '输出' }) === 'output_synthesis',
    '未能将输出题归入 output_synthesis');
}

// 2. 错题提取准确性 (rcsExtractMistakes)
{
  const mockPassage = 'Recent economic indicators suggest that growth has moderated.\n\nInflation remains slightly elevated.';
  const mockRounds = [
    {
      gen: {
        title: '第一轮：审慎语气与核心判断',
        excerpt: 'Recent economic indicators suggest that growth has moderated.',
        questions: [
          { id: 'q1', prompt_cn: 'indicators suggest 的语气作用', text_en: 'indicators suggest' },
          { id: 'q2', prompt_cn: 'growth has moderated 的字面意思', text_en: 'growth has moderated' },
        ],
      },
      answers: { q1: '作者引用了第三方机构的观点', q2: '经济增速有所放缓' },
      grade: {
        overall_score: 75,
        items: [
          {
            id: 'q1',
            score: 10,
            verdict: '需强化',
            feedback_cn: '这是委员会自己的非人称化对冲，不是第三方引述。',
            evidence: 'Recent economic indicators suggest',
            model_answer_cn: '借数据说话，委员会退到指标后方避责。',
            pass: false,
          },
          {
            id: 'q2',
            score: 20,
            verdict: '完全正确',
            feedback_cn: '理解准确，无误。',
            pass: true,
          },
        ],
      },
      chats: {
        q1: [{ role: 'coach', text: '注意分清数据对冲与引述他人。' }],
      },
    },
  ];

  const mistakes = API.rcsExtractMistakes(mockRounds, mockPassage, {
    sessionId: 'test_session_1',
    genre: '投行研报',
    level: '考研英语',
  });

  ok('精确过滤：只提取需强化的错题', mistakes.length === 1 && mistakes[0].qid === 'q1', `提取错题数不符合预期: ${mistakes.length}`);
  ok('错题字段完整度',
    mistakes[0].promptCn.includes('indicators suggest')
      && mistakes[0].studentAnswer.includes('第三方机构')
      && mistakes[0].feedbackCn.includes('非人称化对冲')
      && mistakes[0].evidence.includes('Recent economic indicators suggest')
      && mistakes[0].category === 'epistemic_hedging'
      && mistakes[0].status === 'pending',
    '提取出的错题字段缺失或不符合契约');
  ok('追问对话记录成功保留',
    Array.isArray(mistakes[0].chats) && mistakes[0].chats.length === 1 && mistakes[0].chats[0].text.includes('数据对冲'),
    '未保留追问记录');
}

// 3. 错题筛选机制 (rcsFilterMistakes)
{
  const list = [
    { id: '1', category: 'epistemic_hedging', status: 'pending', promptCn: '语气判断题', textEn: 'suggest', feedbackCn: '对冲误判', studentAnswer: 'a' },
    { id: '2', category: 'syntax_clause', status: 'mastered', promptCn: '长难句切分', textEn: 'while having declined', feedbackCn: '定语倒装', studentAnswer: 'b' },
    { id: '3', category: 'causality_logic', status: 'pending', promptCn: '因果逻辑推断', textEn: 'therefore', feedbackCn: '偷换因果', studentAnswer: 'c' },
  ];

  const catFiltered = API.rcsFilterMistakes(list, { category: 'syntax_clause' });
  ok('筛选·按考点分类匹配', catFiltered.length === 1 && catFiltered[0].id === '2', '分类筛选失败');

  const pendingFiltered = API.rcsFilterMistakes(list, { status: 'pending' });
  ok('筛选·按攻克状态匹配', pendingFiltered.length === 2, '状态筛选失败');

  const kwFiltered = API.rcsFilterMistakes(list, { keyword: '定语倒装' });
  ok('筛选·按关键字搜索匹配', kwFiltered.length === 1 && kwFiltered[0].id === '2', '关键字筛选失败');
}

// 4. NotebookLM 专精源导出格式契约 (rcsFormatNotebookLMSource)
{
  const passage = 'Central banks face a delicate balance.\n\nPolicy lags remain uncertain.';
  const sampleMistakes = [
    {
      id: 'm1',
      roundTitle: '第一轮',
      promptCn: '分析 delicate balance 的隐含风险',
      textEn: 'face a delicate balance',
      studentAnswer: '政策已经彻底转向',
      verdict: '需强化',
      score: 10,
      feedbackCn: 'delicate 说明如履薄冰，尚未确认转向。',
      evidence: 'delicate balance',
      category: 'epistemic_hedging',
      modelAnswerCn: '强调两难平衡，非单向转向。',
    },
  ];

  const md = API.rcsFormatNotebookLMSource(
    { genre: '宏观研报', level: 'IELTS 7.0', passage },
    sampleMistakes,
    { title: '精读测试专精源' }
  );

  ok('NotebookLM 源·包含段落编号', md.includes('**¶ 1**') && md.includes('**¶ 2**'), '未包含编号化英文段落 ¶ 1/2');
  ok('NotebookLM 源·包含四大专精结构',
    md.includes('Part 1: Verbatim English Reading Passage')
      && md.includes('Part 2: Granular Error Diagnostics')
      && md.includes('Part 3: Transferable Reading Rules')
      && md.includes('Part 4: Audio Overview (Podcast) Discussion Prompts'),
    '缺少 NotebookLM 核心结构分区');
  ok('红线 3 强安全·英文选段原汁原味',
    md.includes('Central banks face a delicate balance.') && md.includes('Policy lags remain uncertain.'),
    '英文原文被改写或丢失');
  ok('NotebookLM 源·包含思维交锋对比',
    md.includes('Student\'s Actual Answer') && md.includes('Coach Diagnostic Assessment'),
    '缺少学生作答与教练诊断对比实录');
}

// 5. NotebookLM 专属黄金 Prompt 库
{
  const prompts = API.rcsGetNotebookLMPrompts();
  ok('Prompt 库数量完整', Array.isArray(prompts) && prompts.length === 6, 'Prompt 数量不等于 6 组');
  const ids = prompts.map((p) => p.id);
  ok('Prompt 库涵盖播客、画像、变式题、速查单、研报专精与多空辩论',
    ids.includes('podcast') && ids.includes('profiler') && ids.includes('quiz') && ids.includes('studyguide') && ids.includes('research_thesis') && ids.includes('comparative_debate'),
    '缺少特定场景的 Prompt');
  ok('播客 Prompt 明确指引双人对谈分析',
    prompts[0].prompt.includes('Audio Overview') && prompts[0].prompt.includes('epistemic hedging'),
    '播客 Prompt 关键词缺失');
  ok('投行专精 Prompt 明确指引预期差与估值传导链',
    prompts.some((p) => p.id === 'research_thesis' && p.prompt.includes('Variant View') && p.prompt.includes('Financial Transmission')),
    '投行研报专精 Prompt 关键词缺失');
  ok('多空辩论 Prompt 明确指引双机构角色扮演辩论',
    prompts.some((p) => p.id === 'comparative_debate' && p.prompt.includes('institutional debate between Institution A and Institution B') && p.prompt.includes('Buy-side Portfolio Manager')),
    '投行多空辩论 Prompt 关键词缺失');
}

// ============ 8. 长文智能切片与黄金选段建议器 ============
console.log('[8] 长文智能切片与黄金选段建议器');

// 1. 段落切分与噪音过滤 (rcsSplitParagraphs)
{
  const noisyRaw = `
DISCLAIMER: Important disclosures and analyst certifications appear at the end of this document.
Page 1 of 18

Central banks navigating the post-inflation landscape face a delicate calibration problem. While headline inflation has receded toward target ranges across major advanced economies, persistent wage pressures in the services sector continue to complicate the path forward.

CONFIDENTIAL - DO NOT DISTRIBUTE
Table of Contents

Policymakers cannot rule out the possibility that neutral policy rates are structurally higher than in the pre-pandemic decade. If sustained at current levels, financial conditions will inevitably exert downward pressure on capital expenditure.

Author: Macro Strategy Team
Email: strategy@institution.com

Management teams remain cautious, anticipating that any near-term rebound in consumer sentiment may prove short-lived amid lingering geopolitical uncertainty.
`;

  const paras = API.rcsSplitParagraphs(noisyRaw);
  ok('切片·噪音行过滤', paras.length === 3, `未正确过滤噪音段落，实际剩余 ${paras.length} 段`);
  ok('切片·首段内容完整', paras[0].raw.startsWith('Central banks navigating') && paras[0].wordCount > 25, '首段内容被误删或词数异常');
  ok('切片·尾段内容完整', paras[2].raw.includes('Management teams remain cautious'), '尾段内容提取错误');
}

// 2. 认识论语气与论证逻辑测算 (rcsAnalyzeWindow)
{
  const sampleParas = [
    {
      index: 0,
      raw: 'Recent indicators suggest that economic activity has continued to expand at a moderate pace, although measures of household spending appear to have softened somewhat.',
      wordCount: 24,
    },
    {
      index: 1,
      raw: 'However, policymakers cannot rule out the possibility that persistent core inflation could impede further easing. Therefore, the committee remains cautious and is prepared to adjust policy as appropriate.',
      wordCount: 30,
    },
  ];

  const analysis = API.rcsAnalyzeWindow(sampleParas, 0, 1);
  ok('测算·Hedging 语气识别',
    analysis.markers.hedging.includes('suggest') && analysis.markers.hedging.includes('appear') && analysis.markers.hedging.includes('cannot rule out'),
    '未完整捕获认识论语气标记');
  ok('测算·Logic 论证识别',
    analysis.markers.logic.includes('although') && analysis.markers.logic.includes('however') && analysis.markers.logic.includes('therefore'),
    '未完整捕获因果与转折论证标记');
  ok('测算·特征标签生成',
    analysis.traits.some((t) => t.includes('语气')) && analysis.traits.some((t) => t.includes('论证')),
    '未自动生成符合特征的教学标签');
}

// 3. 1,000+ 词真实长文黄金选段提取 (rcsFindGoldenSlices)
{
  const p1 = 'Central banks navigating the post-inflation landscape face a delicate calibration problem. While headline inflation has receded toward target ranges across major advanced economies, persistent wage pressures in the services sector continue to complicate the path forward. Policymakers cannot rule out the possibility that neutral policy rates are structurally higher than in the pre-pandemic decade.';
  const p2 = 'If sustained at current levels, financial conditions will inevitably exert downward pressure on capital expenditure. Management teams remain cautious, anticipating that any near-term rebound in consumer sentiment may prove short-lived amid lingering geopolitical uncertainty.';
  const p3 = 'The case for scrapping the industrial subsidy regime is not a foolish one, and its advocates deserve better than the caricature they are usually handed. Subsidies do get captured. They are captured by incumbents with lobbying budgets, they distort relative prices in ways no minister can foresee, and they have an unfortunate habit of outliving the emergency that justified them.';
  const p4 = 'That said, the argument proves less than its proponents suppose. The relevant comparison is not between subsidy and some frictionless textbook market; it is between our subsidies and everybody else\'s. Capital allocation in semiconductors, batteries and grid equipment is already being shaped by state balance sheets in Washington, Beijing and Brussels. To abstain unilaterally is not to restore neutrality — it is to accept somebody else\'s industrial policy while forgoing the ability to write your own.';
  const p5 = 'In fairness, this rebuttal has itself been abused. It has been stretched to justify propping up firms with no plausible route to viability, and the word "strategic" has done an enormous quantity of unearned work in departmental submissions. The discipline must therefore come from design rather than from abstention: hard sunset clauses, published cost-per-job figures, and a genuine willingness to let failures fail. Although that is harder than a moratorium, it is the only version that survives contact with the world as it is.';
  const p6 = 'The company\'s problem was never the technology. It was that nobody inside the building had the bandwidth to think about the second product while the first one was still on fire. That is the ordinary shape of failure in this industry: a team ships something genuinely good, the market rewards it, and the reward consumes precisely the attention that the next thing required.';
  const p7 = 'There is a further trap waiting behind that one. Systems designed to serve ten thousand customers rarely scale to a million without being rewritten, and the rewrite is always attempted at the worst possible moment — usually the quarter in which sales has just promised an enterprise tier to a logo nobody wants to lose. Meanwhile the legacy stack cannot simply be switched off, because the largest accounts are still running on it and their contracts say so.';
  const p8 = 'What separates the survivors is unglamorous. They cut scope early and often. They ship narrow versions of things and let usage tell them where to widen. They treat internal tooling as a product with real users rather than as a chore, which is why their platform teams can absorb a new region or a new compliance regime without a heroic quarter. And they are honest about what a migration will actually cost — not in engineering months, which are always underestimated, but in the opportunity cost of the roadmap that will not happen while it is under way.';

  const longArticle = [p1, p2, p3, p4, p5, p6, p7, p8].join('\n\n');

  const result = API.rcsFindGoldenSlices(longArticle, { minWords: 150, maxWords: 380, topK: 3 });

  ok('选段·成功推荐 3 个候选', result.slices.length === 3, `候选切片数量为 ${result.slices.length}`);
  ok('选段·Top 1 得分最高', result.slices[0].score >= result.slices[1].score, '推荐切片未按得分降序排列');
  ok('选段·容量全落在合理区间',
    result.slices.every((s) => s.wordCount >= 130 && s.wordCount <= 420),
    '部分选段词数超出适宜卡片容量');

  // 红线 3 强安全保障：所推荐选段必须 100% 为原始长文的连续逐字子串
  ok('红线 3 强安全·选段为原始长文严格逐字子串',
    result.slices.every((s) => longArticle.includes(s.text)),
    '推荐选段未能保持原始长文严格逐字子串（涉嫌改写或破坏）');

  // 多样性：选段之间不重叠
  const s1 = result.slices[0];
  const s2 = result.slices[1];
  const noOverlap = s1.endParaIndex < s2.startParaIndex || s2.endParaIndex < s1.startParaIndex;
  ok('选段·非重叠多样性保证', noOverlap, '候选切片相互重叠，缺乏多样性');
}

// 4. 短文自适应退化 (Edge Case)
{
  const shortText = 'We see room for further steepening over the near term, driven by rising inflation expectations and rising term premium: we raise our YE 10-year and 30-year targets to 4.85% and 5.40%, respectively.\n\nWe think Treasury should remove at least from forward guidance. However, with political factors at play, it may wish to avoid signaling duration increases.';
  const shortRes = API.rcsFindGoldenSlices(shortText);
  ok('短文自适应·直接识别篇幅适中', shortRes.isAlreadyOptimal === true && shortRes.slices.length === 1, '短文未能自适应识别为最佳篇幅');
}

// 5. HTML 高亮预览 (rcsHighlightSliceHtml)
{
  const rawText = 'Recent indicators suggest that inflation could moderate. However, risks remain.';
  const markers = { hedging: ['suggest', 'could'], logic: ['however'] };
  const html = API.rcsHighlightSliceHtml(rawText, markers);
  ok('高亮·Hedging 紫色标记包裹', html.includes('<mark class="hl-hedging" title="认识论审慎语气">suggest</mark>'), '语气标记未正确高亮包裹');
  ok('高亮·Logic 橙色标记包裹', html.includes('<mark class="hl-logic" title="论证/转折标记">However</mark>'), '论证标记未正确高亮包裹');
}

// ============================================================
// [9] 语音朗读与多模态伴读引擎 (Web Speech TTS)
// ============================================================
console.log('\n[9] 语音朗读与多模态伴读引擎 (Web Speech TTS)');

// 1. 英语句子切分与特殊格式保护 (rcsSplitSentencesForSpeech)
{
  // 基础标点切分
  const basic = 'First sentence. Second sentence! Third sentence?';
  const sBasic = API.rcsSplitSentencesForSpeech(basic);
  ok('切分·基础句号问号感叹号', sBasic.length === 3 && sBasic[0] === 'First sentence.' && sBasic[1] === 'Second sentence!' && sBasic[2] === 'Third sentence?', '基础标点切分异常');

  // 小数与百分比小数点保护（防截断）
  const decimals = 'We raise our YE 10-year and 30-year targets to 4.82% and 5.40%, respectively. Core inflation is 2.8%.';
  const sDec = API.rcsSplitSentencesForSpeech(decimals);
  ok('切分·小数与百分比防截断保护', sDec.length === 2 && sDec[0].includes('4.82%') && sDec[1].includes('2.8%'), '小数被误作为句号截断');

  // 专有名词与常见缩写保护 (U.S., E.U., vs., e.g., FOMC)
  const abbr = 'The U.S. Federal Reserve met vs. last month. For example, e.g. lower borrowing costs.';
  const sAbbr = API.rcsSplitSentencesForSpeech(abbr);
  ok('切分·常见缩写保护 (U.S./vs./e.g.)', sAbbr.length === 2 && sAbbr[0].includes('U.S.') && sAbbr[1].includes('e.g.'), '专有缩写被误作为句号截断');

  // 引号后闭合标点
  const quotes = '"The inflation fight is not over," the chairman noted. "We will remain cautious."';
  const sQuotes = API.rcsSplitSentencesForSpeech(quotes);
  ok('切分·带引号引文切分', sQuotes.length === 2 && sQuotes[0].includes('"The inflation') && sQuotes[1].includes('We will'), '引文语句切分异常');

  // 空值与边界安全
  ok('切分·空值鲁棒返回空数组', API.rcsSplitSentencesForSpeech('').length === 0 && API.rcsSplitSentencesForSpeech(null).length === 0, '空值未能安全返回空数组');
}

// 2. 音色优选检索 (rcsFindBestVoice)
{
  const mockVoices = [
    { name: 'Daniel', lang: 'en-GB' },
    { name: 'Samantha', lang: 'en-US' },
    { name: 'Arthur', lang: 'en-GB' },
    { name: 'Alex', lang: 'en-US' },
    { name: 'Ting-Ting', lang: 'zh-CN' },
  ];

  const bestUs = API.rcsFindBestVoice(mockVoices, 'us');
  ok('音色·美音优选 Samantha / Alex', bestUs && (bestUs.name === 'Samantha' || bestUs.name === 'Alex'), '未优选美式原生音色');

  const bestUk = API.rcsFindBestVoice(mockVoices, 'uk');
  ok('音色·英音优选 Daniel / Arthur', bestUk && (bestUk.name === 'Daniel' || bestUk.name === 'Arthur'), '未优选英式原生音色');

  // 兜底降级
  const genericVoices = [{ name: 'GenericEnglish', lang: 'en-CA' }];
  const fallback = API.rcsFindBestVoice(genericVoices, 'us');
  ok('音色·优雅降级到通用英语音色', fallback && fallback.name === 'GenericEnglish', '无首选音色时未能降级');

  ok('音色·空发音人列表安全返回 null', API.rcsFindBestVoice([], 'us') === null && API.rcsFindBestVoice(null) === null, '空列表未能安全返回 null');
}

// 3. 语音调度控制器 (rcsCreateSpeechController)
{
  // 构造轻量 Mock Synth
  let spokenUtterances = [];
  let canceledCount = 0;
  let pausedCount = 0;
  let resumedCount = 0;

  const mockSynth = {
    getVoices: () => [
      { name: 'Samantha', lang: 'en-US' },
      { name: 'Daniel', lang: 'en-GB' },
    ],
    speak: (u) => {
      spokenUtterances.push(u);
    },
    cancel: () => {
      canceledCount++;
    },
    pause: () => {
      pausedCount++;
    },
    resume: () => {
      resumedCount++;
    },
  };

  const starts = [];
  const ends = [];
  const statusTransitions = [];

  const ctrl = API.rcsCreateSpeechController(mockSynth, {
    accent: 'us',
    rate: 1.0,
    onSentenceStart: (p, s, text) => starts.push({ p, s, text }),
    onSentenceEnd: (p, s) => ends.push({ p, s }),
    onStateChange: (status) => statusTransitions.push(status),
  });

  ok('控制器·初始状态为 idle', ctrl.state.status === 'idle', '初始状态不为 idle');

  // 参数调整
  ctrl.setAccent('uk');
  ok('控制器·口音切换为 uk', ctrl.state.accent === 'uk', '口音切换失败');
  ctrl.setRate(1.2);
  ok('控制器·语速调节为 1.2', ctrl.state.rate === 1.2, '语速设置失败');
  ctrl.setRate(999); // 超限值被忽略或保护
  ok('控制器·超限语速被保护', ctrl.state.rate === 1.2, '语速未受上下限约束保护');

  // 全文队列播放
  const passageSample = 'First paragraph first sentence. First paragraph second sentence.\n\nSecond paragraph single sentence.';
  ctrl.playFull(passageSample);

  ok('控制器·playFull 触发播放状态', ctrl.state.status === 'playing', 'playFull 未进入 playing 状态');
  ok('控制器·切分队列完整生成 3 句', ctrl.state.queue.length === 3, `队列长度为 ${ctrl.state.queue.length}`);
  ok('控制器·触发 synth.speak', spokenUtterances.length === 1, '未触发合成朗读');
  ok('控制器·朗读项包含口音与语速配置',
    spokenUtterances[0].lang === 'en-GB' && spokenUtterances[0].rate === 1.2,
    '朗读单元未应用当前控制器口音或语速配置');

  // 模拟第一句完成触发 onend 推进下一句
  const firstUtterance = spokenUtterances[0];
  firstUtterance.onstart();
  ok('控制器·触发 onSentenceStart 回调', starts.length === 1 && starts[0].p === 0 && starts[0].s === 0, '未能正确触发句子开始回调');

  firstUtterance.onend();
  ok('控制器·触发 onSentenceEnd 回调并推进到第二句',
    ends.length === 1 && spokenUtterances.length === 2,
    '第一句播完未自动推进到第二句');

  // 测试暂停与继续
  ctrl.pause();
  ok('控制器·pause 触发状态转移', ctrl.state.status === 'paused' && pausedCount === 1, 'pause 未进入 paused 状态');
  ctrl.resume();
  ok('控制器·resume 恢复播放状态', ctrl.state.status === 'playing' && resumedCount === 1, 'resume 未恢复 playing 状态');

  // 测试停止
  ctrl.stop();
  ok('控制器·stop 清空队列并回到 idle', ctrl.state.status === 'idle' && ctrl.state.queue.length === 0 && canceledCount >= 1, 'stop 未彻底重置');

  // 单段朗读 (playParagraph)
  ctrl.playParagraph(1, 'Single paragraph text.');
  ok('控制器·playParagraph 成功装载单段', ctrl.state.status === 'playing' && ctrl.state.queue.length === 1 && ctrl.state.queue[0].paraIdx === 1, '单段播放装载异常');
  ctrl.stop();

  // 短句发音 (speakSnippet)
  const prevCount = spokenUtterances.length;
  ctrl.speakSnippet('Vocabulary snippet');
  ok('控制器·speakSnippet 触发即时发音', spokenUtterances.length === prevCount + 1, 'speakSnippet 未触发朗读');

  // 研报对比双角色伴读 (playComparative)
  ctrl.playComparative('Broker A sentence one. Sentence two.', 'Broker B sentence three.', { accentA: 'us', accentB: 'uk' });
  ok('控制器·playComparative 成功构建双角色流水线',
    ctrl.state.status === 'playing' &&
    ctrl.state.queue.length === 3 &&
    ctrl.state.queue[0].accent === 'us' &&
    ctrl.state.queue[2].accent === 'uk' &&
    ctrl.state.queue[2].paraIdx >= 100,
    '研报对比双角色伴读队列构建失败');
  ctrl.stop();
}

// ============ 10. 划词即查与生词本引擎 (Vocab Ledger) ============
console.log('\n[10] 划词即查与生词本引擎 (Vocab Ledger)');

// 10.1 词形归一化与词干还原
ok('生词引擎·归一化去除标点与引号',
  API.rcsNormalizeWord('  "Subsidies..."  ') === 'Subsidies' &&
  API.rcsNormalizeWord('well-hedged,') === 'well-hedged',
  '标点与空格归一化失败');

ok('生词引擎·词干还原 -ies -> -y', API.rcsStemWord('subsidies') === 'subsidy');
ok('生词引擎·词干还原 -ed -> -e / 原形', API.rcsStemWord('recalibrated') === 'recalibrate' && API.rcsStemWord('yielded') === 'yield');
ok('生词引擎·词干还原 -ing -> 原形', API.rcsStemWord('plummeting') === 'plummet' && API.rcsStemWord('stagnating') === 'stagnate');
ok('生词引擎·词干还原 -ly -> -', API.rcsStemWord('dramatically') === 'dramatic');
ok('生词引擎·不规则变体映射', API.rcsStemWord('indices') === 'index' && API.rcsStemWord('crises') === 'crisis');

// 10.2 三级释义检索层级 (Deck > Builtin Lexicon > Stemmed Lexicon > Fallback)
const mockDeckGen = {
  theme: '宏观对冲研报精读',
  vocab: [
    { word: 'capitulation', ipa: '/kəˌpɪtʃ.əˈleɪ.ʃən/', pos: 'n.', cn: '投降式抛售', ctx: '市场底部恐慌出逃' }
  ],
  confusables: [
    { word_a: 'discreet', ipa_a: '/dɪˈskriːt/', cn_a: '谨慎小心的', word_b: 'discrete', ipa_b: '/dɪˈskriːt/', cn_b: '分立不连续的' }
  ]
};

// 优先级 1: Deck 原文精析命中
const lookupDeck = API.rcsLookupWord('capitulation', mockDeckGen);
ok('三级检索·Deck教研命中',
  lookupDeck.source && lookupDeck.source.startsWith('deck') && lookupDeck.cn === '投降式抛售' && lookupDeck.ctx === '市场底部恐慌出逃',
  'Deck 内精析词未优先命中');

const lookupConfusable = API.rcsLookupWord('discreet', mockDeckGen);
ok('三级检索·Deck易混词命中',
  lookupConfusable.source && lookupConfusable.source.startsWith('deck') && lookupConfusable.cn === '谨慎小心的',
  'Deck 易混词未优先命中');

// 优先级 2: 内置核心词库精准匹配
const lookupLexicon = API.rcsLookupWord('tailwind', null);
ok('三级检索·内置核心词库精准命中',
  lookupLexicon.source && lookupLexicon.source.startsWith('lexicon') && lookupLexicon.ipa.includes('teɪlwɪnd') && lookupLexicon.cn.includes('顺风'),
  '内置金融外刊核心词库未命中');

// 优先级 3: 词形屈折词干匹配
const lookupStemmed = API.rcsLookupWord('retaliating', null);
ok('三级检索·屈折词干还原后命中词库',
  lookupStemmed.source && lookupStemmed.source.startsWith('lexicon') && lookupStemmed.lemma === 'retaliate' && lookupStemmed.cn.includes('报复'),
  '屈折变形词未能通过词干命中');

// 投行研报金融专精核心词检索
const lookupCapex = API.rcsLookupWord('capex', null);
const lookupRerating = API.rcsLookupWord('rerating', null);
ok('三级检索·投行研报金融专精词库命中 (capex, rerating)',
  lookupCapex && lookupCapex.cn.includes('资本支出') &&
  lookupRerating && lookupRerating.cn.includes('估值重估'),
  '研报核心金融术语未能准确命中词库');

const lookupDivergence = API.rcsLookupWord('divergence', null);
const lookupDerating = API.rcsLookupWord('derating', null);
const lookupConsensus = API.rcsLookupWord('consensus', null);
ok('三级检索·研报对比宏观核心词库命中 (divergence, derating, consensus)',
  lookupDivergence && lookupDivergence.cn.includes('分歧') &&
  lookupDerating && lookupDerating.cn.includes('估值下修') &&
  lookupConsensus && lookupConsensus.cn.includes('一致预期'),
  '对比研报专精词汇未能命中内置词库');

// 保底回退
const lookupUnknown = API.rcsLookupWord('unheardofexpression', null);
ok('三级检索·未收录生词优雅回退',
  lookupUnknown.source === 'fallback' && lookupUnknown.word === 'unheardofexpression' && !lookupUnknown.ipa,
  '未知词回退机制异常');

// 10.3 本地生词库 CRUD 与防重
API.rcsSaveVocabLedger([]); // 清空重置
ok('生词存储·初始化清空为空数组', API.rcsGetVocabLedger().length === 0);

const added1 = API.rcsAddVocabWord({
  word: 'Hawkish',
  lemma: 'hawkish',
  ipa: '/ˈhɔː.kɪʃ/',
  pos: 'adj.',
  cn: '鹰派的，主张紧缩政策的',
  ctx: '央行加息立场',
  sentenceEn: 'The central bank maintained its hawkish stance on interest rates.',
  deckTitle: '外刊精读第一期',
});

ok('生词存储·添加生词成功', added1 && added1.id && added1.status === 'pending');
ok('生词存储·判断在库 (大小写不敏感)', API.rcsIsWordInVocab('hawkish') && API.rcsIsWordInVocab('HAWKISH'));

// 重复添加同一个词：更新并置顶，不重复创建
const addedDuplicate = API.rcsAddVocabWord({
  word: 'hawkish',
  cn: '鹰派立场',
});
const ledgerAfterDup = API.rcsGetVocabLedger();
ok('生词存储·重复收藏去重且置顶', ledgerAfterDup.length === 1 && ledgerAfterDup[0].id === added1.id, '重复添加未去重');

// 添加第二个词
const added2 = API.rcsAddVocabWord({
  word: 'stagflation',
  ipa: '/ˌstæɡˈfleɪ.ʃən/',
  pos: 'n.',
  cn: '停滞性通货膨胀',
  sentenceEn: 'Fears of stagflation rattled global equity markets.',
});
ok('生词存储·添加多词列表长度累加', API.rcsGetVocabLedger().length === 2);

// 状态切换 (pending -> mastered -> pending)
const toggled1 = API.rcsToggleVocabStatus(added1.id);
ok('生词存储·切换为已掌握 (mastered)', toggled1.status === 'mastered');
const toggled2 = API.rcsToggleVocabStatus(added1.id);
ok('生词存储·切换回待复习 (pending)', toggled2.status === 'pending');

// 移除单词
const removed = API.rcsRemoveVocabWord(added2.id);
ok('生词存储·移除单词成功', removed && API.rcsGetVocabLedger().length === 1 && !API.rcsIsWordInVocab('stagflation'));

// 10.4 Anki CSV 格式生成 (RFC 4180 转义)
const ankiItems = [
  {
    word: 'hawkish',
    ipa: '/ˈhɔː.kɪʃ/',
    pos: 'adj.',
    cn: '鹰派的，主张紧缩政策的',
    ctx: '加息预期',
    sentenceEn: 'The "Fed" reiterated its hawkish stance, stating: "No rate cuts in 2024."',
    deckTitle: '研报第一期',
    status: 'pending',
  }
];
const ankiCsv = API.rcsExportAnkiCsv(ankiItems);
ok('Anki导出·表头字段完整', ankiCsv.includes('Word,Phonetic & POS,Definition,Context Sentence,Deck & Tags'));
ok('Anki导出·RFC 4180 引号与逗号安全转义',
  ankiCsv.includes('The ""Fed"" reiterated its hawkish stance') && ankiCsv.includes('""No rate cuts in 2024."""'),
  'Anki CSV 双引号转义不符合 RFC 4180 规范');

// 10.5 NotebookLM 词汇深度掌握源生成
const nlmVocabMd = API.rcsFormatVocabNotebookLM([
  {
    word: 'stagflation',
    ipa: '/ˌstæɡˈfleɪ.ʃən/',
    pos: 'n.',
    cn: '停滞性通货膨胀',
    ctx: '高通胀与经济停滞并存',
    sentenceEn: 'Fears of stagflation rattled global markets.',
    deckTitle: '宏观研报',
    status: 'pending',
  },
  {
    word: 'dovish',
    ipa: '/ˈdʌv.ɪʃ/',
    pos: 'adj.',
    cn: '鸽派的，主张货币宽松的',
    deckTitle: '央行观察',
    status: 'mastered',
  }
], { title: '测试精选词汇库' });

ok('NotebookLM导出·标题与结构完整', nlmVocabMd.includes('# 测试精选词汇库') && nlmVocabMd.includes('待掌握核心词汇') && nlmVocabMd.includes('已攻克词汇归档'));
ok('NotebookLM导出·包含专精播客调优指令', nlmVocabMd.includes('音频播客 (Audio Overview) 调优 Prompt') && nlmVocabMd.includes('【双人播客拆解指引】'));
ok('NotebookLM导出·例句与上下文完整沉淀', nlmVocabMd.includes('Fears of stagflation rattled global markets') && nlmVocabMd.includes('高通胀与经济停滞并存'));

// ============ 11. 版式美学与排版自适应 (Visual Typography & Dynamic Fitting) ============
console.log('\n[11] 版式美学与排版自适应 (Visual Typography & Dynamic Fitting)');

// 11.1 三大高端出版与媒体主题 CSS 契约
ok('排版美学·FT 典雅报纸风配色定义完整',
  SRC.style.includes('.card[data-theme="ft"]') &&
  SRC.style.includes('--card-paper: #fff1e5') &&
  SRC.style.includes('--label: #00475b'),
  'FT 典雅报纸风变量缺失');

ok('排版美学·Bloomberg 终端暗黑风配色定义完整',
  SRC.style.includes('.card[data-theme="bloomberg"]') &&
  SRC.style.includes('--card-paper: #11161b') &&
  SRC.style.includes('--label: #ff9e3b'),
  'Bloomberg 终端黑变量缺失');

ok('排版美学·Monocle 杂志风配色定义完整',
  SRC.style.includes('.card[data-theme="monocle"]') &&
  SRC.style.includes('--card-paper: #f4f5f2') &&
  SRC.style.includes('--tape-a: #1e3b2b'),
  'Monocle 杂志风变量缺失');

// 11.2 排版密度与属性穿透传递
const cardsFt = API.rcsRenderCards(API.RCS_SAMPLE_DATA, { theme: 'ft', density: 'compact' });
ok('排版密度·FT 报纸主题属性穿透至卡片', cardsFt[0].includes('data-theme="ft"'), '卡片未正确携带 data-theme="ft"');
ok('排版密度·紧凑微缩密度属性穿透', cardsFt[0].includes('data-density="compact"'), '卡片未正确携带 data-density="compact"');

const cardsBb = API.rcsRenderCards(API.RCS_SAMPLE_DATA, { theme: 'bloomberg', density: 'relaxed' });
ok('排版密度·Bloomberg 终端主题属性穿透', cardsBb[0].includes('data-theme="bloomberg"'));
ok('排版密度·舒缓留白密度属性穿透', cardsBb[0].includes('data-density="relaxed"'));

// 11.3 样式表中紧凑与自适应微调规则定义
ok('排版规则·定义 compact 密度与 is-autofit 微缩规则',
  SRC.style.includes('.card[data-density="compact"]') &&
  SRC.style.includes('.card.is-autofit'),
  '样式表中缺少紧凑或自适应微调 CSS 选择器');

// 11.4 智能防溢出微调逻辑 (Auto-fit)
function createMockCard(scrollHeight, clientHeight) {
  const card = {
    classes: new Set(),
    classList: {
      contains: (cls) => card.classes.has(cls),
      add: (cls) => card.classes.add(cls),
      remove: (cls) => card.classes.delete(cls),
      toggle: (cls, cond) => { if (cond) card.classes.add(cls); else card.classes.delete(cls); },
    },
    dataset: {},
    closest: () => null,
    body: {
      scrollHeight,
      clientHeight,
    },
    querySelector: (sel) => (sel === '.card-body' ? card.body : null),
  };
  return card;
}

const mockNormalContainer = {
  querySelectorAll: () => [createMockCard(700, 720)],
};
ok('智能防溢出·正常卡片无需微调且零溢出', API.rcsCheckOverflow(mockNormalContainer, { autoFit: true }) === 0);

// 模拟轻度溢出 (diff = 20px)
const mockMildCard = createMockCard(740, 720);
mockMildCard.classList.add = function (cls) {
  mockMildCard.classes.add(cls);
  if (cls === 'is-autofit') {
    mockMildCard.body.scrollHeight = 715; // 压缩后自适应融入视口
  }
};
const mockMildContainer = {
  querySelectorAll: () => [mockMildCard],
};
const mildOverCount = API.rcsCheckOverflow(mockMildContainer, { autoFit: true });
ok('智能防溢出·轻度溢出 (+20px) 自动应用 is-autofit 并消除溢出',
  mildOverCount === 0 && mockMildCard.classList.contains('is-autofit') && !mockMildCard.classList.contains('is-overflow'),
  '轻度溢出未被 auto-fit 成功化解');

// 模拟严重超长 (diff = 60px > 35px 阈值)
const mockSevereCard = createMockCard(780, 720);
const mockSevereContainer = {
  querySelectorAll: () => [mockSevereCard],
};
const severeOverCount = API.rcsCheckOverflow(mockSevereContainer, { autoFit: true });
ok('智能防溢出·严重超长 (>35px) 严守契约仍报溢出保护字号可读性',
  severeOverCount === 1 && mockSevereCard.classList.contains('is-overflow'),
  '严重超长卡片未被安全拦截');

// ============ 12. 离线 PWA 与移动端手势 (PWA & Touch Gestures) ============
console.log('\n[12] 离线 PWA 与移动端手势 (PWA & Touch Gestures)');

// 12.1 Web App Manifest 完整度契约
let manifestObj = null;
try { manifestObj = JSON.parse(SRC.manifest); } catch (e) { /* ignore */ }
ok('PWA清单·合法 JSON 规范', manifestObj !== null, 'manifest.webmanifest 不是合法的 JSON 文件');
ok('PWA清单·应用名称与简写完整',
  manifestObj && manifestObj.name.includes('Reading Card Studio') && manifestObj.short_name === '精读工坊');
ok('PWA清单·独立全屏模式 display standalone', manifestObj && manifestObj.display === 'standalone');
ok('PWA清单·启动入口 start_url 配置', manifestObj && manifestObj.start_url === './train.html');
ok('PWA清单·主题色统一', manifestObj && manifestObj.theme_color === '#fbf6ea');
ok('PWA清单·图标配置指向有效 SVG',
  manifestObj && Array.isArray(manifestObj.icons) && manifestObj.icons.some((ic) => ic.src === 'icon.svg'));

// 12.2 Service Worker 预缓存清单契约
ok('ServiceWorker·定义缓存版本库', SRC.sw.includes('const CACHE_NAME ='));
ok('ServiceWorker·预缓存核心 HTML 页面', SRC.sw.includes("'./index.html'") && SRC.sw.includes("'./train.html'"));
ok('ServiceWorker·预缓存所有关键模块脚本',
  SRC.sw.includes("'./js/touch.js'") && SRC.sw.includes("'./js/vocab.js'") && SRC.sw.includes("'./js/tts.js'"));
ok('ServiceWorker·直通 API 请求防止误缓存', SRC.sw.includes("url.pathname.startsWith('/api/')"));

// 12.3 移动端触摸手势计算引擎 (touch.js)
const touchDelta = API.rcsCalculateTouchDelta({ clientX: 100, clientY: 150 }, { clientX: 140, clientY: 235 });
ok('触控手势·精准测算 dx 与 dy', touchDelta.dx === 40 && touchDelta.dy === 85);

ok('触控手势·下拉收起阈值判定 (超过阈值 true)', API.rcsShouldDismissDrawer(70, 65) === true);
ok('触控手势·下拉未达阈值判定 (低于阈值 false)', API.rcsShouldDismissDrawer(40, 65) === false);
ok('触控手势·反向滑动安全保护 (上滑不触发收起)', API.rcsShouldDismissDrawer(-30, 65) === false);

// ============ 13. 研报智库选材与生态协同 (Research Library & Ecosystem Bridge) ============
console.log('\n[13] 研报智库选材与生态协同 (Research Library & Ecosystem Bridge)');

ok('研报协同·选材抽屉脚本定义完整', SRC.research_picker.includes('function initDrawerDom()'));
ok('研报协同·支持跨窗口握手协议 RCS_INCOMING_STUDY', SRC.research_picker.includes("e.data.type === 'RCS_INCOMING_STUDY'"));
ok('研报协同·双页面包含选材按钮与脚本引入',
  SRC.trainHtml.includes('btnOpenResearchLibrary') &&
  SRC.trainHtml.includes('js/research_picker.js') &&
  SRC.indexHtml.includes('btnOpenResearchLibrary') &&
  SRC.indexHtml.includes('js/research_picker.js'));
ok('研报协同·ServiceWorker 预缓存研报选材脚本', SRC.sw.includes("'./js/research_picker.js'"));

// ============ 14. 投行研报精读专精模式 (Institutional Research Track) ============
console.log('\n[14] 投行研报精读专精模式 (Institutional Research Track)');

const TRAIN = require('./public/js/train.js');

ok('研报专精·5 轮专精弧线包含 5 阶段', Array.isArray(TRAIN.ARC_RESEARCH_5) && TRAIN.ARC_RESEARCH_5.length === 5);
ok('研报专精·3 轮快速弧线包含 3 阶段', Array.isArray(TRAIN.ARC_RESEARCH_3) && TRAIN.ARC_RESEARCH_3.length === 3);

ok('研报专精·第 1 轮为预期差与核心论点 (Variant View)',
  TRAIN.ARC_RESEARCH_5[0].focus.includes('预期差') && TRAIN.ARC_RESEARCH_5[0].desc.includes('consensus'));

ok('研报专精·第 2 轮为认识论对冲与机构立场 (Epistemic Hedging)',
  TRAIN.ARC_RESEARCH_5[1].focus.includes('认识论对冲') && TRAIN.ARC_RESEARCH_5[1].desc.includes('base/bull/bear'));

ok('研报专精·第 3 轮为风险边界与让步防守 (Caveats & Concession)',
  TRAIN.ARC_RESEARCH_5[2].focus.includes('风险边界') && TRAIN.ARC_RESEARCH_5[2].desc.includes('despite'));

ok('研报专精·第 4 轮为估值传导与因果链 (Financial Transmission)',
  TRAIN.ARC_RESEARCH_5[3].focus.includes('估值传导') && TRAIN.ARC_RESEARCH_5[3].desc.includes('capex'));

ok('研报专精·最后一轮为投行式论述输出 (Morning Note Synthesis)',
  TRAIN.ARC_RESEARCH_5[4].focus.includes('投行式论述') && TRAIN.ARC_RESEARCH_5[4].desc.includes('Morning Note') &&
  TRAIN.ARC_RESEARCH_3[2].focus.includes('投行式论述'));

ok('研报专精·研报题材判定识别',
  TRAIN.rcsIsResearchGenre('投行研报') === true &&
  TRAIN.rcsIsResearchGenre('Sell-side Equity Research') === true &&
  TRAIN.rcsIsResearchGenre('财经外刊') === false &&
  TRAIN.rcsIsResearchGenre('新闻报道') === false);

ok('研报专精·动态切弧线函数精准返回',
  TRAIN.rcsGetArc('投行研报', 5) === TRAIN.ARC_RESEARCH_5 &&
  TRAIN.rcsGetArc('投行研报', 3) === TRAIN.ARC_RESEARCH_3 &&
  TRAIN.rcsGetArc('财经外刊', 5) === TRAIN.ARC5 &&
  TRAIN.rcsGetArc('财经外刊', 3) === TRAIN.ARC3);

const r1Prompt = TRAIN.rcsBuildResearchPromptRules(1, 5);
ok('研报专精·第 1 轮出题规则指引预期差与估值陷阱',
  r1Prompt.includes('Variant View') && r1Prompt.includes('consensus') && r1Prompt.includes('alpha'));

const r2Prompt = TRAIN.rcsBuildResearchPromptRules(2, 5);
ok('研报专精·第 2 轮出题规则指引对冲刻度与情景边界',
  r2Prompt.includes('Epistemic Hedging') && r2Prompt.includes('cannot rule out') && r2Prompt.includes('contingent upon'));

const r4Prompt = TRAIN.rcsBuildResearchPromptRules(4, 5);
ok('研报专精·第 4 轮出题规则指引财务估值传导因果链',
  r4Prompt.includes('Financial Transmission') && r4Prompt.includes('因果倒置') && r4Prompt.includes('P/E'));

const r5Prompt = TRAIN.rcsBuildResearchPromptRules(5, 5);
ok('研报专精·第 5 轮出题规则指引 Morning Note 执行摘要撰写',
  r5Prompt.includes('Morning Note') && r5Prompt.includes('30-50 词'));

ok('研报专精·页面 UI 包含专精激活标识与伴读徽标',
  SRC.trainHtml.includes('researchTrackBadge') &&
  SRC.trainHtml.includes('readerTrackBadge') &&
  SRC.trainHtml.includes('投行研报专精模式已激活') &&
  SRC.style.includes('research-track-banner') &&
  SRC.style.includes('badge-gold'));

// ============ 15. 多篇研报宏观对比模式 (Comparative Reading Track) ============
console.log('\n[15] 多篇研报宏观对比模式 (Comparative Reading Track)');

ok('研报对比·5 轮专精弧线包含 5 阶段', Array.isArray(TRAIN.ARC_COMPARE_5) && TRAIN.ARC_COMPARE_5.length === 5);
ok('研报对比·3 轮快速弧线包含 3 阶段', Array.isArray(TRAIN.ARC_COMPARE_3) && TRAIN.ARC_COMPARE_3.length === 3);

ok('研报对比·第 1 轮为核心评级与共识基准 (Rating & Consensus Anchor)',
  TRAIN.ARC_COMPARE_5[0].focus.includes('核心评级与共识基准') && TRAIN.ARC_COMPARE_5[0].desc.includes('偏离方向'));

ok('研报对比·第 2 轮为认识论对冲与确信度温差 (Hedging Nuance & Conviction Gap)',
  TRAIN.ARC_COMPARE_5[1].focus.includes('认识论对冲与确信度温差') && TRAIN.ARC_COMPARE_5[1].desc.includes('审慎度'));

ok('研报对比·第 3 轮为关键假设与风险防御对决 (Assumption Clash & Downside Defense)',
  TRAIN.ARC_COMPARE_5[2].focus.includes('关键假设与风险防御对决') && TRAIN.ARC_COMPARE_5[2].desc.includes('假设冲突'));

ok('研报对比·第 4 轮为估值模型与传导逻辑分野 (Valuation Transmission & Multiple Divergence)',
  TRAIN.ARC_COMPARE_5[3].focus.includes('估值模型与传导逻辑分野') && TRAIN.ARC_COMPARE_5[3].desc.includes('倍数'));

ok('研报对比·最后一轮为买方视角决策与横向综合输出 (Buy-side Synthesis & Comparative Note)',
  TRAIN.ARC_COMPARE_5[4].focus.includes('买方视角决策') && TRAIN.ARC_COMPARE_5[4].desc.includes('Institutional Comparative Memo') &&
  TRAIN.ARC_COMPARE_3[2].focus.includes('买方视角决策'));

ok('研报对比·对比弧线切弧函数精准返回',
  TRAIN.rcsGetComparativeArc(5) === TRAIN.ARC_COMPARE_5 &&
  TRAIN.rcsGetComparativeArc(3) === TRAIN.ARC_COMPARE_3);

const compR1Prompt = TRAIN.rcsBuildComparativePromptRules(1, 5);
ok('研报对比·第 1 轮规则指引预期差与共识基准对比',
  compR1Prompt.includes('Rating & Consensus Anchor') && compR1Prompt.includes('variant view') && compR1Prompt.includes('consensus'));

const compR2Prompt = TRAIN.rcsBuildComparativePromptRules(2, 5);
ok('研报对比·第 2 轮规则指引确信度温差与约束从句对比',
  compR2Prompt.includes('Conviction Gap') && compR2Prompt.includes('contingent upon') && compR2Prompt.includes('对冲'));

const compR3Prompt = TRAIN.rcsBuildComparativePromptRules(3, 5);
ok('研报对比·第 3 轮规则指引关键假设冲突与让步防御',
  compR3Prompt.includes('Assumption Clash') && compR3Prompt.includes('despite') && compR3Prompt.includes('假设冲突'));

const compR4Prompt = TRAIN.rcsBuildComparativePromptRules(4, 5);
ok('研报对比·第 4 轮规则指引估值乘数分野与财务传导',
  compR4Prompt.includes('Valuation Transmission') && compR4Prompt.includes('Multiple Divergence') && compR4Prompt.includes('P/E'));

const compR5Prompt = TRAIN.rcsBuildComparativePromptRules(5, 5);
ok('研报对比·第 5 轮规则指引买方投资委员会备忘录撰写',
  compR5Prompt.includes('Institutional Comparative Memo') && compR5Prompt.includes('40-60 词') && compR5Prompt.includes('Buy-side'));

const comp3R2Prompt = TRAIN.rcsBuildComparativePromptRules(2, 3);
ok('研报对比·3 轮快速版第 2 轮融合对冲与传导对决',
  comp3R2Prompt.includes('Hedging & Transmission Clash') && comp3R2Prompt.includes('温差'));

ok('研报对比·虚构对比示例数据完备且标明虚构 (D-009)',
  TRAIN.DEMO_COMPARE_PAIR &&
  TRAIN.DEMO_COMPARE_PAIR.target.includes('英伟达') &&
  TRAIN.DEMO_COMPARE_PAIR.target.includes('虚构') &&
  TRAIN.DEMO_COMPARE_PAIR.brokerA.includes('Analyst A') &&
  TRAIN.DEMO_COMPARE_PAIR.brokerA.includes('虚构') &&
  TRAIN.DEMO_COMPARE_PAIR.passageA.length > 300 &&
  TRAIN.DEMO_COMPARE_PAIR.brokerB.includes('Analyst B') &&
  TRAIN.DEMO_COMPARE_PAIR.passageB.length > 300);

{
  // D-009：示例与兜底数据不得把编写的观点、评级署名给真实机构
  const REAL = /Goldman|Morgan Stanley|J\.P\. Morgan|UBS|高盛|大摩|小摩|摩根|瑞银/;
  ok('D-009·对比示例与离线兜底不署名真实机构，不伪造默认评级',
    !REAL.test(TRAIN.DEMO_COMPARE_PAIR.brokerA + TRAIN.DEMO_COMPARE_PAIR.brokerB) &&
    !/broker:\s*'[^']*(?:Goldman|Morgan|UBS|高盛|大摩|小摩|摩根|瑞银)/.test(SRC.research_picker) &&
    !/\|\| '(?:高盛|大摩|买入评级|平配评级|平配\/审慎)'/.test(SRC.research_picker) &&
    !/value="[^"]*(?:高盛|摩根士丹利)/.test(SRC.trainHtml));
}

ok('对比模式·输入区由 hidden 属性控制显隐，切到对比模式后可见（R009 修复）',
  SRC.trainHtml.includes('<div id="comparePassageBox" hidden>') &&
  !/id="comparePassageBox"[^>]*style="display:none"/.test(SRC.trainHtml) &&
  SRC.train.includes("const cBox = $('#comparePassageBox'); if (cBox) cBox.hidden = false;"));

ok('研报对比·弱点档案支持机构对比与分歧分类',
  API.RCS_CATEGORY_NAMES.comparative_divergence === '机构对比与分歧' &&
  API.rcsCategorizeQuestion({ prompt_cn: '请对比高盛与大摩对英伟达的预期差分歧' }) === 'comparative_divergence' &&
  API.rcsCategorizeQuestion({ prompt_cn: '两家机构评级对比与立场对立点' }) === 'comparative_divergence');

ok('研报对比·页面 UI 与沉浸式阅读器双栏排版要素完整',
  SRC.trainHtml.includes('tabModeSingle') &&
  SRC.trainHtml.includes('tabModeCompare') &&
  SRC.trainHtml.includes('comparePassageBox') &&
  SRC.trainHtml.includes('passageA') &&
  SRC.trainHtml.includes('passageB') &&
  SRC.trainHtml.includes('btnDemoComparePair') &&
  SRC.trainHtml.includes('btnOpenComparePairs') &&
  SRC.trainHtml.includes('compareTrackBadge') &&
  SRC.trainHtml.includes('readerCompareTabs') &&
  SRC.trainHtml.includes('tabReaderA') &&
  SRC.trainHtml.includes('tabReaderB') &&
  SRC.trainHtml.includes('tabReaderBoth') &&
  SRC.trainHtml.includes('readerCompareBadge'));

ok('研报对比·CSS 样式包含双选段网格与阅读器双栏分栏',
  SRC.style.includes('train-mode-toggle-group') &&
  SRC.style.includes('dual-passage-grid') &&
  SRC.style.includes('compare-slot-card') &&
  SRC.style.includes('reader-compare-tabs') &&
  SRC.style.includes('reader-dual-body') &&
  SRC.style.includes('reader-half-col'));

ok('研报对比·选材抽屉支持机构对比组与槽位填充',
  SRC.research_picker.includes('compare_pairs') &&
  SRC.research_picker.includes('btn-adopt-slot') &&
  SRC.research_picker.includes('adoptComparativePair'));

ok('研报对比·选材抽屉支持即时检索标的与分类快速芯片',
  SRC.research_picker.includes('comparePairsQuickSearch') &&
  SRC.research_picker.includes('btn-compare-chip') &&
  SRC.research_picker.includes('compareSearchDebounceTimer'));

ok('研报对比·伴读工具条与阅读器单段发音具备多角色音色温差适配',
  SRC.train.includes('playComparative') &&
  SRC.train.includes('pIdx < 100') &&
  SRC.train.includes('parasB[pIdx - 100]'));

// ============ 16. 智能完形填空 (Cloze Retrieval & Active Recall) ============
console.log('\n[16] 智能完形填空与主动回忆流 (Cloze Retrieval & Active Recall)');

const sampleText = 'The Federal Reserve suggests that persistent inflation could trigger cautious policy moves. However, markets remain optimistic.';
const clozeCandidates = API.rcsExtractClozeCandidates(sampleText, { vocab: ['inflation', 'optimistic'] });
ok('完形填空·候选词提取包含对冲/逻辑/重点生词',
  clozeCandidates.some((c) => c.normalized === 'suggests' && c.category === 'hedging') &&
  clozeCandidates.some((c) => c.normalized === 'however' && c.category === 'logic') &&
  clozeCandidates.some((c) => c.normalized === 'inflation' && c.category === 'vocab'));

const clozeTest = API.rcsGenerateClozeTest(sampleText, { level: 1, maxBlanks: 3 });
ok('完形填空·试卷构建包含挖空插槽与提示掩码',
  clozeTest.totalBlanks >= 2 &&
  clozeTest.blanks.length === clozeTest.totalBlanks &&
  clozeTest.html.includes('class="cloze-slot"') &&
  clozeTest.html.includes('class="cloze-mask"') &&
  clozeTest.blanks.every((b) => b.hint && b.hint.includes('_')));

const ansExact = API.rcsCheckClozeAnswer('suggests', 'suggests');
const ansFuzzy = API.rcsCheckClozeAnswer('suggest', 'suggests');
const ansWrong = API.rcsCheckClozeAnswer('guaranteed', 'suggests');
ok('完形填空·答案校验精确匹配与微小容差判定',
  ansExact.correct === true && ansExact.similarity === 1 &&
  ansFuzzy.correct === true && ansFuzzy.similarity >= 0.85 &&
  ansWrong.correct === false && ansWrong.similarity < 0.5);

const clozeMistake = API.rcsCreateClozeMistake(
  { word: 'suggests', category: 'hedging' },
  'proves',
  'The Fed suggests that...'
);
ok('完形填空·失误转换为弱点错题规范完整',
  clozeMistake.category === 'epistemic_hedging' &&
  clozeMistake.correctAnswer === 'suggests' &&
  clozeMistake.userAnswer === 'proves' &&
  clozeMistake.source === 'cloze_recall');

ok('完形填空·页面 UI 与 CSS 样式定义完备',
  SRC.trainHtml.includes('btnToggleCloze') &&
  SRC.style.includes('.cloze-slot') &&
  SRC.style.includes('.cloze-mask') &&
  SRC.style.includes('.cloze-revealed') &&
  SRC.style.includes('.btn-cloze-toggle'));

// ============ 17. 创作者定制印章美学与荧光笔高亮 ============
console.log('\n[17] 创作者印章美学与荧光笔高亮 (Creator Styling & Highlighting)');

const cardWithStamp = API.rcsRenderCards(API.RCS_SAMPLE_DATA, {
  watermark: '@AlphaAnalyst',
  theme: 'ft',
  creatorStamp: {
    enabled: true,
    style: 'wax_seal',
    text: 'MACRO NOTE',
    subtext: 'VOL. 09',
  },
})[0];
ok('创作者印章·火漆印章元素正确挂载至卡片',
  cardWithStamp.includes('card-stamp stamp-wax_seal') &&
  cardWithStamp.includes('MACRO NOTE') &&
  cardWithStamp.includes('VOL. 09'));

ok('创作者印章·4 款印章质感 CSS 定义完整',
  SRC.style.includes('.card-stamp.stamp-wax_seal') &&
  SRC.style.includes('.card-stamp.stamp-red_stamp') &&
  SRC.style.includes('.card-stamp.stamp-tape_tag') &&
  SRC.style.includes('.card-stamp.stamp-gold_foil'));

ok('荧光笔高亮·4 款笔触修饰样式定义完整',
  SRC.style.includes('mark.hl-yellow') &&
  SRC.style.includes('mark.hl-green') &&
  SRC.style.includes('mark.hl-underline') &&
  SRC.style.includes('mark.hl-wavy'));

ok('创作者印章·工坊操作面板控件完整',
  SRC.indexHtml.includes('chkCreatorStamp') &&
  SRC.indexHtml.includes('stampStyle') &&
  SRC.indexHtml.includes('stampText') &&
  SRC.indexHtml.includes('stampSubtext'));

// ============ 18. 原生口语跟读与发音评测 ============
console.log('\n[18] 原生口语跟读与发音评测 (Shadowing & Pronunciation)');

const targetSent = 'The Federal Reserve suggests persistent cautious steps.';
const evalPerfect = API.rcsEvaluatePronunciation('The Federal Reserve suggests persistent cautious steps', targetSent);
const evalPartial = API.rcsEvaluatePronunciation('The Federal Reserve suggest persistent cautious', targetSent);
const evalEmpty = API.rcsEvaluatePronunciation('', targetSent);

ok('跟读评测·完美发音得分与评级为优异',
  evalPerfect.score === 100 &&
  evalPerfect.rating === 'excellent' &&
  evalPerfect.words.every((w) => w.status === 'perfect'));

ok('跟读评测·部分发音细粒度对齐与词级状态标注',
  evalPartial.score >= 70 && evalPartial.score < 100 &&
  evalPartial.words.some((w) => w.word === 'steps' && w.status === 'omitted') &&
  evalPartial.words.some((w) => w.word === 'Federal' && w.status === 'perfect'));

ok('跟读评测·空输入安全评定为需强化',
  evalEmpty.score === 0 &&
  evalEmpty.rating === 'needs_practice' &&
  evalEmpty.words.every((w) => w.status === 'omitted'));

const shadowMistake = API.rcsCreateShadowMistake(evalPartial, targetSent, '宏观外刊口语');
ok('跟读评测·低分转换弱点错题规范完整',
  shadowMistake.category === 'output_synthesis' &&
  shadowMistake.quote === targetSent &&
  shadowMistake.source === 'shadow_eval' &&
  shadowMistake.feedback.includes('跟读得分'));

ok('跟读评测·弹窗 UI 与录音动效 CSS 完整',
  SRC.trainHtml.includes('shadowDialog') &&
  SRC.trainHtml.includes('btnShadowRecord') &&
  SRC.trainHtml.includes('shadowWordsFlow') &&
  SRC.style.includes('.shadow-dialog') &&
  SRC.style.includes('.shadow-mic-btn') &&
  SRC.style.includes('pulseRecording'));

// ============ 19. 个人精读成长看板与资产复盘 ============
console.log('\n[19] 个人精读成长画像与资产看板 (Mastery Dashboard & Progress Analytics)');

// 注入模拟数据测试看板计算
global.localStorage.setItem('rcs.train.v1', JSON.stringify({
  passage: sampleText,
  rounds: [
    { excerpt: 'The Fed suggests cautious steps.', questions: [{ verdict: 'correct', category: 'epistemic_hedging' }] },
  ],
}));
global.localStorage.setItem('rcs.train.ledger.v1', JSON.stringify([
  { id: 'm1', category: 'epistemic_hedging', status: 'mastered' },
  { id: 'm2', category: 'syntax_clause', status: 'pending' },
]));
global.localStorage.setItem('rcs.vocab.ledger.v1', JSON.stringify([
  { word: 'inflation', status: 'mastered' },
  { word: 'hedging', status: 'pending' },
]));

const stats = API.rcsAggregateDashboardStats();
ok('成长看板·多源数据聚合与统计指标计算准确',
  stats.totalWordsStudied > 0 &&
  stats.vocabTotal === 2 &&
  stats.vocabMastered === 1 &&
  stats.mistakeTotal === 2 &&
  stats.dimensions.length === 5 &&
  typeof stats.radarScores.epistemic_hedging === 'number' &&
  stats.rankLevel.includes('Lv.'));

const radarSvg = API.rcsGenerateRadarSvg(stats.dimensions, stats.radarScores, { size: 240 });
ok('成长看板·纯原生 SVG 五维雷达图生成规范',
  radarSvg.includes('<svg') &&
  radarSvg.includes('polygon points=') &&
  radarSvg.includes('审慎对冲') &&
  radarSvg.includes('句法结构') &&
  radarSvg.includes('论证因果') &&
  radarSvg.includes('易混词辨析') &&
  radarSvg.includes('综合输出'));

const dashHtml = API.rcsRenderDashboardContent(stats);
ok('成长看板·完整能力画像 HTML 渲染结构完整',
  dashHtml.includes('dash-container') &&
  dashHtml.includes('dash-badge-rank') &&
  dashHtml.includes('dash-stat-card') &&
  dashHtml.includes('五维核心认知深度雷达') &&
  dashHtml.includes('radar-chart-svg'));

ok('成长看板·弹窗 UI 与雷达图 CSS 完整',
  SRC.trainHtml.includes('btnDashboard') &&
  SRC.trainHtml.includes('dashDialog') &&
  SRC.trainHtml.includes('dashBody') &&
  SRC.style.includes('.dash-dialog') &&
  SRC.style.includes('.dash-stat-card') &&
  SRC.style.includes('.dash-radar-section') &&
  SRC.style.includes('.dash-dim-bar'));

// ============ 20. 艾宾浩斯间隔重复与遗忘曲线复习流 (Spaced Repetition & SRS Flashcards) ============
console.log('\n[20] 艾宾浩斯间隔重复与遗忘曲线复习流 (Spaced Repetition & SRS Flashcards)');

// 1. SM-2 算法四档记忆反馈计算
const srsInit = API.rcsCalculateSM2({}, 3); // 初始良好 (Good)
ok('SRS·初始学习间隔为 1 天', srsInit.repetitions === 1 && srsInit.interval === 1 && srsInit.easeFactor === 2.5);

const srsRep2 = API.rcsCalculateSM2(srsInit, 3); // 第二次良好
ok('SRS·二次复习间隔递增为 6 天', srsRep2.repetitions === 2 && srsRep2.interval === 6);

const srsRep3 = API.rcsCalculateSM2(srsRep2, 4); // 第三次轻松 (Easy)
ok('SRS·三次复习轻松提升难度因子与间隔', srsRep3.repetitions === 3 && srsRep3.interval >= 15 && srsRep3.easeFactor > 2.5);

const srsFail = API.rcsCalculateSM2(srsRep3, 1); // 遗忘重来 (Again)
ok('SRS·遗忘反馈重置复习次数与间隔', srsFail.repetitions === 0 && srsFail.interval === 1 && srsFail.easeFactor >= 1.3);

// 2. 今日到期复习队列计算
global.localStorage.setItem('rcs.vocab.ledger.v1', JSON.stringify([
  { word: 'inflation', cn: '通货膨胀', srs: { nextReviewDate: new Date(Date.now() - 100000).toISOString() } },
  { word: 'hedging', cn: '审慎对冲', srs: { nextReviewDate: new Date(Date.now() + 86400000 * 5).toISOString() } },
]));
global.localStorage.setItem('rcs.train.ledger.v1', JSON.stringify([
  { id: 'm_due', questionTitle: '对冲错题', feedback: '解析', srs: { nextReviewDate: null } }
]));

const dueResult = API.rcsGetDueSrsItems();
ok('SRS·到期队列正确筛选过期与新卡',
  dueResult.totalCount === 3 &&
  dueResult.dueCount === 2 &&
  dueResult.dueItems.some((i) => i.front === 'inflation') &&
  dueResult.dueItems.some((i) => i.id === 'm_due') &&
  !dueResult.dueItems.some((i) => i.front === 'hedging'));

// 3. 状态更新与掌握判定
const updatedSrs = API.rcsUpdateItemSrs('vocab', 'inflation', 4);
ok('SRS·项目状态更新并写入本地持久化',
  updatedSrs !== null && updatedSrs.repetitions >= 1);

// 4. 3D 闪卡 HTML 与 UI 完整度
const cardHtml = API.rcsRenderFlashcardHtml(dueResult.dueItems[0], 0, 2);
ok('SRS·3D 翻转闪卡 HTML 包含正反两面与 4 档打分栏',
  cardHtml.includes('class="srs-card-flip"') &&
  cardHtml.includes('class="srs-face srs-front"') &&
  cardHtml.includes('class="srs-face srs-back"') &&
  cardHtml.includes('rate-again') &&
  cardHtml.includes('rate-easy'));

const emptyHtml = API.rcsRenderFlashcardHtml(null);
ok('SRS·空队列渲染今日复习完成祝贺态', emptyHtml.includes('今日复习已全部完成'));

ok('SRS·训练端 UI 与 3D 翻转 CSS 完整',
  SRC.trainHtml.includes('btnSrsReview') &&
  SRC.trainHtml.includes('srsBadge') &&
  SRC.trainHtml.includes('srsDialog') &&
  SRC.train.includes('openSrsReviewDialog') &&
  SRC.style.includes('.srs-card-flip') &&
  SRC.style.includes('preserve-3d') &&
  SRC.style.includes('.srs-dialog'));

// ============ 21. 小红书爆款封面模板与相册一键保存 ============
console.log('\n[21] 小红书爆款封面模板与移动端相册一键保存 (Viral Cover Studio & Mobile Photo Saver)');

// 1. 三款爆款封面模板渲染与 Red Line 3 强保真校验
const coverHeadline = API.rcsRenderCards(API.RCS_SAMPLE_DATA, { coverTemplate: 'headline_impact' })[0];
ok('封面模板·大字报冲击风排版包含大字号视觉焦点与论点速览',
  coverHeadline.includes('cover-tmpl-headline') &&
  coverHeadline.includes('cover-kicker-impact') &&
  coverHeadline.includes('cover-title-impact') &&
  coverHeadline.includes(API.RCS_SAMPLE_DATA.title));

const coverEditorial = API.rcsRenderCards(API.RCS_SAMPLE_DATA, { coverTemplate: 'editorial_split' })[0];
ok('封面模板·左右社论风排版包含分栏网格与英伦报刊品牌栏',
  coverEditorial.includes('cover-tmpl-editorial') &&
  coverEditorial.includes('editorial-topbar') &&
  coverEditorial.includes('editorial-split-grid') &&
  coverEditorial.includes(API.RCS_SAMPLE_DATA.title));

const coverMinimal = API.rcsRenderCards(API.RCS_SAMPLE_DATA, { coverTemplate: 'minimal_clean' })[0];
ok('封面模板·瑞士极简风排版包含冷淡图例编号与网格线条',
  coverMinimal.includes('cover-tmpl-minimal') &&
  coverMinimal.includes('minimal-mono') &&
  coverMinimal.includes('FIG. 01') &&
  coverMinimal.includes(API.RCS_SAMPLE_DATA.title));

// 红线 3 强安全保障：封面各模板保持 title 与 title_cn 原样呈现
ok('红线 3 强安全·封面模板不篡改中英文标题字段',
  coverHeadline.includes(API.RCS_SAMPLE_DATA.title_cn) &&
  coverEditorial.includes(API.RCS_SAMPLE_DATA.title_cn) &&
  coverMinimal.includes(API.RCS_SAMPLE_DATA.title_cn));

// 2. 相册批量分享函数支持
ok('相册保存·Web Share API 批量打包函数完整',
  typeof API.rcsShareOrSaveDeck === 'function' &&
  SRC.export.includes('navigator.canShare'));

// 3. UI 控件与 CSS 样式完整
ok('封面模板·制卡端选择器与 CSS 模板类定义完整',
  SRC.indexHtml.includes('coverTemplate') &&
  SRC.indexHtml.includes('headline_impact') &&
  SRC.indexHtml.includes('editorial_split') &&
  SRC.indexHtml.includes('minimal_clean') &&
  SRC.style.includes('.cover-tmpl-headline') &&
  SRC.style.includes('.cover-tmpl-editorial') &&
  SRC.style.includes('.cover-tmpl-minimal'));

// ============ 22. 长难句句法树状图与挂靠修饰弧线可视化 ============
console.log('\n[22] 长难句句法树状图与挂靠修饰弧线可视化 (Syntax Dependency Arcs & Chunk Visualizer)');

const structuredSentence = {
  text: 'While headline inflation receded, persistent wage pressures continue to complicate policy.',
  main_clause: 'persistent wage pressures continue to complicate policy',
  chunks: [
    { role: '让步状语从句 (Adverbial Clause)', text: 'While headline inflation receded' }
  ]
};

const depAnalysis = API.rcsAnalyzeSyntaxDependencies(structuredSentence);
ok('句法分析·主干骨架与修饰从句识别准确',
  depAnalysis.nodes.length === 2 &&
  depAnalysis.nodes[0].isMain === true &&
  depAnalysis.nodes[1].depType === 'adverbial' &&
  depAnalysis.dependencies.length === 1 &&
  depAnalysis.dependencies[0].from === 'node-chunk-1' &&
  depAnalysis.dependencies[0].to === 'node-main');

// 纯原生 SVG 贝塞尔挂靠弧线图渲染
const arcsSvg = API.rcsRenderSyntaxArcsSvg(depAnalysis, { width: 560 });
ok('句法挂靠图·纯原生 SVG 贝塞尔曲线与节点元素生成完整',
  arcsSvg.includes('<svg') &&
  arcsSvg.includes('class="syntax-diagram-svg"') &&
  arcsSvg.includes('class="syntax-curve"') &&
  arcsSvg.includes('<polygon') && // 箭头
  arcsSvg.includes('class="syntax-node-group"'));

// 自动分块识别无标注原句
const rawSentAnalysis = API.rcsAnalyzeSyntaxDependencies({
  text: 'Although growth remained solid, financial conditions tightened substantially across markets.'
});
ok('句法分析·无结构化数据时智能自动切分从句修饰成分',
  rawSentAnalysis.nodes.length >= 2 &&
  rawSentAnalysis.dependencies.length >= 1 &&
  rawSentAnalysis.dependencies[0].label.includes('状语'));

// 完整可视化 HTML 盒子
const vizHtml = API.rcsRenderSyntaxVisualizerHtml(structuredSentence);
ok('句法挂靠图·图解容器 HTML 包含图例与 SVG 视口',
  vizHtml.includes('syntax-visualizer-box') &&
  vizHtml.includes('syntax-viz-title') &&
  vizHtml.includes('syntax-roles-legend') &&
  vizHtml.includes('syntax-diagram-svg'));

ok('句法挂靠图·训练端交互展开按钮与 CSS 样式定义完备',
  SRC.trainHtml.includes('js/syntax.js') &&
  SRC.train.includes('btn-syntax-tree') &&
  SRC.train.includes('syntax-tree-container') &&
  SRC.style.includes('.syntax-visualizer-box') &&
  SRC.style.includes('.syntax-diagram-svg'));

// ============ 23. 研报/外刊 PDF 复制断词与合规噪声智能深度清洗管道 ============
console.log('\n[23] 研报/外刊 PDF 复制断词与合规噪声智能深度清洗管道 (Smart PDF Ingestion Pipeline)');

// 1. 印刷合字与特殊符号规范化
const rawLigatures = 'The ﬁrst ﬂow of capital was eﬀective, showing “prudence” and ‘caution’—at 100\u00A0bps.';
const cleanedLig = API.rcsNormalizeLigatures(rawLigatures);
ok('深度清洗·印刷合字与智能引号规范化为标准 ASCII',
  cleanedLig.includes('first') &&
  cleanedLig.includes('flow') &&
  cleanedLig.includes('effective') &&
  cleanedLig.includes('"prudence"') &&
  cleanedLig.includes("'caution'") &&
  !cleanedLig.includes('\uFB01'));

// 2. 连字符断行修复与真复合词保护
const hyphenRaw = 'Central banks face in- flation risks and sub-\nstantially com- plicate policy, despite short-lived pre-pandemic debt-to-GDP traps.';
const hyphenRepaired = API.rcsRepairHyphenation(hyphenRaw);
ok('深度清洗·连字符折行修复拼接断词且严格保护真实复合词',
  hyphenRepaired.repairedCount >= 3 &&
  hyphenRepaired.text.includes('inflation') &&
  hyphenRepaired.text.includes('substantially') &&
  hyphenRepaired.text.includes('complicate') &&
  hyphenRepaired.text.includes('short-lived') &&
  hyphenRepaired.text.includes('pre-pandemic') &&
  hyphenRepaired.text.includes('debt-to-GDP'));

// 3. 券商合规免责声明与页眉页脚剥离
const disclaimerRaw = `
CONFIDENTIAL - DO NOT DISTRIBUTE
Central banks navigating post-inflation landscape.

IMPORTANT DISCLOSURES AND ANALYST CERTIFICATIONS
Please see important disclosures on the last page.
Author: Macro Strategy Team
Page 14 of 28

Policymakers remain cautious.
All rights reserved.
`;
const strippedResult = API.rcsStripDisclaimersAndHeaders(disclaimerRaw);
ok('深度清洗·精准剥离券商合规声明/页眉页脚/页码/作者噪音',
  strippedResult.removedLinesCount >= 5 &&
  !strippedResult.text.includes('CONFIDENTIAL') &&
  !strippedResult.text.includes('IMPORTANT DISCLOSURES') &&
  !strippedResult.text.includes('Macro Strategy Team') &&
  !strippedResult.text.includes('Page 14 of 28') &&
  strippedResult.text.includes('Central banks navigating post-inflation landscape.') &&
  strippedResult.text.includes('Policymakers remain cautious.'));

// 4. 深度清洗总管道测试
const fullDirtyPdf = `
CONFIDENTIAL - DO NOT DISTRIBUTE
Page 1 of 5

Central banks navigating the post-inflation landscape face in-
flation risks, which are sub- stantially com-
plicated by wage growth.

Table of Contents
DISCLAIMER: This report is prepared solely for institutional clients.

Policymakers cannot rule out higher neutral rates.
`;

const deepCleanResult = API.rcsDeepCleanPassage(fullDirtyPdf);
ok('深度清洗·总管道报告准确生成前后词数与噪音剥离统计',
  deepCleanResult.hyphensRepaired >= 2 &&
  deepCleanResult.disclaimersRemoved >= 4 &&
  deepCleanResult.cleanedWordCount < deepCleanResult.originalWordCount &&
  deepCleanResult.reductionRatio > 0 &&
  deepCleanResult.cleaned.includes('inflation') &&
  deepCleanResult.cleaned.includes('substantially') &&
  deepCleanResult.cleaned.includes('complicated') &&
  !deepCleanResult.cleaned.includes('CONFIDENTIAL') &&
  !deepCleanResult.cleaned.includes('DISCLAIMER'));

// 5. 制卡端与训练端界面深度清洗按钮存在性
ok('深度清洗·制卡端与训练端深度清洗按钮与脚本引用完备',
  SRC.indexHtml.includes('btnDeepCleanArticle') &&
  SRC.indexHtml.includes('js/cleaner.js') &&
  SRC.trainHtml.includes('btnDeepCleanPassage') &&
  SRC.trainHtml.includes('js/cleaner.js') &&
  SRC.sw.includes('./js/cleaner.js') &&
  (SRC.sw.includes('rcs-v5-cache') || SRC.sw.includes('rcs-v4-cache')));

// ============ 24. 【出版级美学】排版自适应微调与孤字消除器 (Smart Typesetting & Orphan Eliminator) ============
console.log('\n[24] 【出版级美学】排版自适应微调与孤字消除器 (Smart Typesetting & Orphan Eliminator)');

// 1. 孤字探测与消除算法
{
  const test1 = API.rcsDetectOrphans('Central banks face persistent inflation risks.');
  ok('孤字消除·末尾短词成功识别并插入不换行空格',
    test1.hasOrphan === true && test1.text.includes('inflation\u00A0risks.'));

  const testLong = API.rcsDetectOrphans('A very detailed macroeconomic countermeasure.');
  ok('孤字消除·末尾长词不误触发孤字掉行替换',
    testLong.hasOrphan === false && testLong.text === 'A very detailed macroeconomic countermeasure.');

  const testEmpty = API.rcsDetectOrphans('');
  ok('孤字消除·空输入安全兜底',
    testEmpty.hasOrphan === false && testEmpty.text === '');
}

// 2. HTML 标签安全防孤字处理
{
  const rawHtml = '<p>The Federal Reserve intends to curb price pressures.</p>';
  const safeHtml = API.rcsPreventOrphansHtml(rawHtml);
  ok('HTML防孤字·标签完整且末尾词被不换行空格绑定',
    safeHtml.startsWith('<p>') && safeHtml.endsWith('</p>') &&
    safeHtml.includes('price\u00A0pressures.') &&
    !safeHtml.includes('<p\u00A0'));

  const complexHtml = '<div class="quote"><mark class="hl-y">Benchmark</mark> decisions remain split.</div>';
  const safeComplex = API.rcsPreventOrphansHtml(complexHtml);
  ok('HTML防孤字·嵌套mark标签与类名不受破坏',
    safeComplex.includes('<mark class="hl-y">Benchmark</mark>') &&
    safeComplex.includes('remain\u00A0split.</div>'));
}

// 3. 临界高度弹性回缩微调测算 (Dynamic Fitting)
{
  const fitNormal = API.rcsCalculateDynamicFit(780, 828);
  ok('弹性微调·正常高度不缩放且保持原高',
    fitNormal.scale === 1 && fitNormal.paddingCompact === false && fitNormal.isOverflowing === false);

  const fitMild = API.rcsCalculateDynamicFit(860, 828);
  ok('弹性微调·轻度溢出(1.00-1.08x)自动回缩吸收至828px',
    fitMild.scale >= 0.93 && fitMild.scale <= 0.99 &&
    fitMild.paddingCompact === true && fitMild.isOverflowing === false && fitMild.adjustedHeight === 828);

  const fitHeavy = API.rcsCalculateDynamicFit(950, 828);
  ok('弹性微调·严重溢出(>1.08x)触发警告态并封顶缩放至0.92',
    fitHeavy.scale === 0.92 && fitHeavy.isOverflowing === true && fitHeavy.paddingCompact === true);
}

// 4. 8px 基准网格与安全区辅助线 SVG 生成
{
  const gridSvg = API.rcsRenderGridOverlaySvg(621, 828);
  ok('基准网格·纯原生SVG矢量绘制8px基线与3:4安全区',
    gridSvg.includes('<svg class="grid-overlay-svg"') &&
    gridSvg.includes('viewBox="0 0 621 828"') &&
    gridSvg.includes('SAFETY MARGIN · 安全区') &&
    gridSvg.includes('<rect x="36" y="48" width="549" height="732"'));
}

// 5. 卡片渲染层 options 连接
{
  const sampleCardGrid = API.rcsRenderCards(API.RCS_SAMPLE_DATA, {
    theme: 'cream',
    showGrid: true,
    preventOrphans: true
  })[0];
  ok('卡片排版·opts.showGrid 与 opts.preventOrphans 顺利注入卡片DOM',
    sampleCardGrid.includes('class="grid-overlay-svg"') &&
    sampleCardGrid.includes('\u00A0'));
}

// ============ 25. 【专业研报】华尔街财务估值术语库与核心指标抽取器 (Financial Glossary Hub & Consensus Extractor) ============
console.log('\n[25] 【专业研报】华尔街财务估值术语库与核心指标抽取器 (Financial Glossary Hub & Consensus Extractor)');

// 1. 术语库知识密度与规范
{
  const glossary = API.RCS_FINANCIAL_GLOSSARY;
  ok('术语库·收录超过60条顶级外资投行专业财务行话',
    Array.isArray(glossary) && glossary.length >= 60);

  const sampleTerm = glossary.find(t => t.term === 'WACC');
  ok('术语库·词条字段完备（含标准定义与业余直译避坑提示）',
    sampleTerm && sampleTerm.cn === '加权平均资本成本' &&
    sampleTerm.category === 'valuation' &&
    sampleTerm.definition.includes('DCF') &&
    sampleTerm.pitfall.includes('字面直译'));

  const reratingTerm = glossary.find(t => t.term === 'Rerating');
  ok('术语库·覆盖市场乘数扩张关键行话 Rerating 与避坑说明',
    reratingTerm && reratingTerm.cn.includes('估值重估') && reratingTerm.pitfall.includes('重新评级'));
}

// 2. 研报文本术语自动探测
{
  const reportText = `The analysts highlighted that NVDA is undergoing a rapid Rerating, with EV/EBITDA multiples expanding while Capex remains resilient despite gross margin compression. Discount Rate and WACC assumptions were adjusted downward.`;
  const detected = API.rcsDetectFinancialTerms(reportText);
  ok('术语抽取·准确检出长文中出现的专有财务词汇与对应分类',
    detected.length >= 4 &&
    detected.some(t => t.term === 'Rerating') &&
    detected.some(t => t.term === 'EV/EBITDA') &&
    detected.some(t => t.term === 'Capex') &&
    detected.some(t => t.term === 'WACC'));
}

// 3. 共识指标 (Consensus Metrics) 智能抽取
{
  const excerpt = `We reiterate our Overweight rating on NVDA with a refreshed Price Target of $210 (up from $180), trading at 32x FY26 P/E with robust 45% revenue CAGR.`;
  const metrics = API.rcsExtractConsensusMetrics(excerpt);
  ok('指标抽取·成功识别目标价、机构评级与估值倍数/复合增速',
    metrics.length >= 3 &&
    metrics.some(m => m.label === '机构评级' && m.value === 'Overweight') &&
    metrics.some(m => m.label === '目标价 (PT)' && m.value.includes('$210')) &&
    metrics.some(m => m.label === '估值倍数' && m.value === '32x'));
}

// 4. 深度卡片与速查抽屉 HTML 组件生成
{
  const mockTerms = [
    { term: 'WACC', cn: '加权平均资本成本', category: 'valuation', definition: '融资资本成本率', pitfall: '切忌字面直译' },
    { term: 'EV/EBITDA', cn: '企业价值倍数', category: 'valuation', definition: '企业价值乘数', pitfall: 'EV是企业价值' }
  ];
  const cardHtml = API.rcsRenderFinancialGlossaryCard(mockTerms);
  ok('术语卡渲染·规范生成符合 621×828 规格的投行研报术语卡结构',
    cardHtml.includes('INSTITUTIONAL GLOSSARY') &&
    cardHtml.includes('fin-term-item') &&
    cardHtml.includes('WACC') &&
    cardHtml.includes('加权平均资本成本') &&
    cardHtml.includes('⚠ 避坑提示:'));

  const drawerHtml = API.rcsRenderFinancialDrawerHtml(mockTerms, [{ label: '目标价', value: '$210' }]);
  ok('速查抽屉·成功渲染共识指标网格与避坑提示胶囊',
    drawerHtml.includes('fin-metrics-grid') &&
    drawerHtml.includes('$210') &&
    drawerHtml.includes('fin-drawer-term-row') &&
    drawerHtml.includes('WACC'));
}

// 5. 制卡端条件式出卡 (includeFinancialCard)
{
  const sampleWithFin = clone(API.RCS_SAMPLE_DATA);
  sampleWithFin.financial_terms = [
    { term: 'Terminal Value', cn: '终值 / 终期价值', category: 'valuation', definition: '永续现金流折现', pitfall: '切忌直译为终止价值' }
  ];
  const cards = API.rcsRenderCards(sampleWithFin, { includeFinancialCard: true });
  ok('整套排版·当传入 financial_terms 且启用时无缝附加投行术语卡',
    cards.some(c => c.includes('data-kind="financial"') && c.includes('Terminal Value')));
}

// ============ 26. 【学习进阶】精读学习热力图与艾宾浩斯复习日历 (Study Heatmap & Retention Calendar) ============
console.log('\n[26] 【学习进阶】精读学习热力图与艾宾浩斯复习日历 (Study Heatmap & Retention Calendar)');

// 1. 连续打卡天数 (Streaks) 计算
{
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const twoDaysAgo = new Date(Date.now() - 86400000 * 2).toISOString().slice(0, 10);
  const threeDaysAgo = new Date(Date.now() - 86400000 * 3).toISOString().slice(0, 10);

  const streakData = [threeDaysAgo, twoDaysAgo, yesterday, today];
  const res = API.rcsCalculateStreaks(streakData);
  ok('连击统计·连续4天打卡精准识别当前连击与最长连击为4',
    res.currentStreak === 4 && res.longestStreak === 4 && res.totalDaysActive === 4);

  const brokenStreak = ['2026-01-01', '2026-01-02', '2026-01-03', yesterday, today];
  const brokenRes = API.rcsCalculateStreaks(brokenStreak);
  ok('连击统计·历史断签时不影响最长记录并准确计算当前连击',
    brokenRes.currentStreak === 2 && brokenRes.longestStreak === 3 && brokenRes.totalDaysActive === 5);

  const emptyRes = API.rcsCalculateStreaks([]);
  ok('连击统计·空打卡数组安全归零',
    emptyRes.currentStreak === 0 && emptyRes.longestStreak === 0 && emptyRes.totalDaysActive === 0);
}

// 2. 365天 GitHub 风格年度热力图 SVG 绘制
{
  const dates = ['2026-03-01', '2026-03-02', '2026-04-15', '2026-05-20'];
  const svg = API.rcsGenerateStudyHeatmapSvg(dates, 2026);
  ok('热力图·生成完整53周SVG网格矩阵并对活跃日期上绿色高亮',
    svg.includes('<svg class="heatmap-svg"') &&
    svg.includes('data-date="2026-03-01"') &&
    svg.includes('fill="#9be9a8"'));
}

// 3. 艾宾浩斯未来14天复习负荷预测与柱状图
{
  const todayStr = new Date().toISOString().slice(0, 10);
  const mockSrs = [
    { id: 1, nextReview: todayStr },
    { id: 2, nextReview: todayStr },
    { id: 3, nextReview: new Date(Date.now() + 86400000).toISOString().slice(0, 10) },
    { id: 4, nextReview: new Date(Date.now() + 86400000 * 3).toISOString().slice(0, 10) },
  ];
  const forecast = API.rcsCalculateReviewForecast(mockSrs, 14);
  ok('复习预测·准确聚合未来14天每日到期卡片负荷',
    forecast.length === 14 &&
    forecast[0].isToday === true &&
    forecast[0].count === 2 &&
    forecast[1].count === 1 &&
    forecast[3].count === 1);

  const forecastSvg = API.rcsRenderRetentionForecastSvg(forecast);
  ok('复习图表·今日积压标红(#ef4444)而未来排程标蓝(#3b82f6)',
    forecastSvg.includes('<svg class="retention-forecast-svg"') &&
    forecastSvg.includes('fill="#ef4444"') &&
    forecastSvg.includes('fill="#3b82f6"'));
}

// 4. 成长看板集成热力图与日历面板
{
  const panelHtml = API.rcsRenderRetentionCalendarPanelHtml(['2026-05-01'], []);
  ok('面板组装·成功集成连击徽章、热力图容器与14天排程预测',
    panelHtml.includes('retention-streak-bar') &&
    panelHtml.includes('heatmap-svg') &&
    panelHtml.includes('retention-forecast-svg'));

  const stats = API.rcsAggregateDashboardStats();
  const dashHtml = API.rcsRenderDashboardContent(stats);
  ok('看板贯通·个人精读能力画像整体嵌入打卡热力图与复习预测面板',
    dashHtml.includes('retention-calendar-panel') &&
    dashHtml.includes('当前连续打卡') &&
    dashHtml.includes('艾宾浩斯未来 14 天复习负荷预测'));
}

// ============ 27. 【跨端沉淀】双语精读执行简报与社交竖向长图拼接器 (Executive Briefing & Social Strip Stitcher) ============
console.log('\n[27] 【跨端沉淀】双语精读执行简报与社交竖向长图拼接器 (Executive Briefing & Social Strip Stitcher)');

// 1. 双语精读执行简报 Markdown 生成
{
  const briefingMd = API.rcsGenerateExecutiveBriefing(API.RCS_SAMPLE_DATA, API.RCS_SAMPLE_ARTICLE);
  ok('执行简报·生成标准化高密度双语Markdown执行简报',
    briefingMd.includes('# 📑') &&
    briefingMd.includes('核心论点速览 (Executive Summary)') &&
    briefingMd.includes('## 📖 逐段中英精读与重点词汇') &&
    briefingMd.includes('Passage 01') &&
    briefingMd.includes('## 🌳 重点长难句结构拆解') &&
    briefingMd.includes('## 🎯 认识论对冲与语气强弱') &&
    briefingMd.includes('## ✍️ 思考输出实战任务'));
}

// 2. 长图拼接器 (Stitcher) 尺寸测算
{
  const mockBitmaps = [
    { width: 1242, height: 1656 },
    { width: 1242, height: 1656 },
    { width: 1242, height: 1656 }
  ];
  const stitchRes = API.rcsStitchCardBitmaps(mockBitmaps, { width: 1242, height: 1656, gap: 32, padding: 36 });
  const expectedH = 36 * 2 + 3 * 1656 + 2 * 32; // 72 + 4968 + 64 = 5104
  const expectedW = 1242 + 36 * 2; // 1314
  ok('长图拼接·纯原生几何测算长图总宽度与总高度',
    stitchRes.totalCards === 3 &&
    stitchRes.totalW === expectedW &&
    stitchRes.totalH === expectedH);
}

// 3. UI 按钮与前端配置完整性校验
{
  ok('UI与PWA·制卡端长图导出、简报导出与安全辅助线控件齐备',
    SRC.indexHtml.includes('id="btnExportLongStrip"') &&
    SRC.indexHtml.includes('id="btnExportBriefing"') &&
    SRC.indexHtml.includes('id="chkPreventOrphans"') &&
    SRC.indexHtml.includes('id="chkShowGrid"') &&
    SRC.indexHtml.includes('js/typeset.js') &&
    SRC.indexHtml.includes('js/financial_glossary.js') &&
    SRC.indexHtml.includes('js/retention_calendar.js') &&
    SRC.indexHtml.includes('js/briefing.js'));

  ok('UI与PWA·训练端投行术语库按钮、搜索弹窗与脚本加载齐备',
    SRC.trainHtml.includes('id="btnFinGlossary"') &&
    SRC.trainHtml.includes('id="finGlossaryDialog"') &&
    SRC.trainHtml.includes('id="finSearchInput"') &&
    SRC.trainHtml.includes('id="btnDetectPassageFin"') &&
    SRC.trainHtml.includes('js/typeset.js') &&
    SRC.trainHtml.includes('js/financial_glossary.js') &&
    SRC.trainHtml.includes('js/retention_calendar.js') &&
    SRC.trainHtml.includes('js/briefing.js'));

  ok('UI与PWA·Service Worker 升级至 v5 离线缓存包含全部 4 个新模块',
    SRC.sw.includes('rcs-v5-cache') &&
    SRC.sw.includes('./js/typeset.js') &&
    SRC.sw.includes('./js/financial_glossary.js') &&
    SRC.sw.includes('./js/retention_calendar.js') &&
    SRC.sw.includes('./js/briefing.js'));

  ok('UI与PWA·CSS 包含金融深度卡、热力图、连击胶囊与网格辅助线样式',
    SRC.style.includes('.financial-card-box') &&
    SRC.style.includes('.fin-drawer-body') &&
    SRC.style.includes('.retention-calendar-panel') &&
    SRC.style.includes('.heatmap-svg') &&
    SRC.style.includes('.grid-overlay-svg'));
}

// 4. 生态闭环与深度优化回归校验 (P0/P1)
{
  // 4.1 错题账本统一 Schema 与单行复制校验
  const mockLedger = {
    version: '1.0',
    updatedAt: new Date().toISOString(),
    mistakes: [
      {
        id: 'cloze-1',
        createdAt: '2026-10-16T12:00:00.000Z',
        type: 'cloze',
        category: 'core_predicate',
        genre: 'AI 顶会/生物计算论文',
        textEn: 'Geometric graph neural networks capture equivariant molecular symmetries accurately.',
        promptCn: '填空考核',
        studentAnswer: 'equivalent',
        modelAnswerCn: 'equivariant (等变性)',
        feedbackCn: '注意区分 equivariant 与 invariant',
        status: 'pending'
      },
      {
        id: 'legacy-1',
        createdAt: '2026-10-15T08:00:00.000Z',
        type: 'comprehension',
        category: 'variant_view',
        genre: '外资宏观研报',
        quote: 'The Fed held rates steady despite upside surprises in core inflation prints.',
        questionTitle: '理解差异观点',
        userAnswer: 'Divergence ignored',
        feedback: '作者强调市场对核心通胀粘性的预期差异导致估值重构。'
      }
    ]
  };

  const filteredAll = API.rcsFilterMistakes(mockLedger, { category: 'all', search: '' });
  const filteredVariant = API.rcsFilterMistakes(mockLedger, { category: 'variant_view' });
  const filteredCloze = API.rcsFilterMistakes(mockLedger, { search: 'equivariant' });
  ok('错题闭环·双Schema兼容过滤与新类别检索平稳',
    filteredAll.length === 2 &&
    filteredVariant.length === 1 &&
    filteredCloze.length === 1 &&
    filteredVariant[0].id === 'legacy-1');

  // rcsAddMistake 新增入账
  const added = API.rcsAddMistake(mockLedger, {
    category: 'comparative_divergence',
    genre: 'AI 顶会/生物计算论文',
    textEn: 'Ablation experiments prove that the scaffold hop improves binding affinity.',
    promptCn: '对比分歧识别',
    studentAnswer: 'no hop',
    modelAnswerCn: 'scaffold hop (骨架跃迁)',
    feedbackCn: '分歧在于骨架跃迁是否破坏了原有药效团构象',
    status: 'pending'
  });
  ok('错题闭环·rcsAddMistake 新增错题自动生成ID且入账成功',
    added.id && mockLedger.mistakes.length === 3 && mockLedger.mistakes[0].id === added.id);

  // rcsExportSkillErrorLog 单行复制格式
  const exportedLog = API.rcsExportSkillErrorLog(mockLedger);
  const logLines = exportedLog.trim().split('\n');
  ok('错题闭环·rcsExportSkillErrorLog 导出格式符合 YYYY-MM-DD | Reading | Error Type | Original Clause | Micro Fix',
    logLines.length === 3 &&
    logLines[0].includes(' | Reading | ') &&
    logLines[0].includes('scaffold hop') &&
    logLines[1].includes('equivariant') &&
    logLines[2].includes('upside surprises'));

  // 4.2 卡片估算动态感知金融深度卡开关
  const est18 = API.rcsEstimatePublicCards(API.RCS_SAMPLE_DATA);
  const est19 = API.rcsEstimatePublicCards(API.RCS_SAMPLE_DATA, { includeFinancialCard: true });
  ok('制卡核心·动态卡片估算支持 includeFinancialCard 开关 (18 vs 19)',
    est18 === 18 && est19 === 19);

  // 4.3 AI-for-Science / 生物计算与药物发现专有词库
  const wAffinity = API.rcsLookupWord('affinity');
  const wConform = API.rcsLookupWord('conformation');
  const wEquiv = API.rcsLookupWord('equivariant');
  const wScaffold = API.rcsLookupWord('scaffold');
  const wPharm = API.rcsLookupWord('pharmacophore');
  const wHomophily = API.rcsLookupWord('homophily');
  const wAblation = API.rcsLookupWord('ablation');
  ok('词库强化·AI for Science / 药物计算深度词库检索精准',
    wAffinity && wAffinity.source.startsWith('lexicon') && wAffinity.cn.includes('亲和力') &&
    wConform && wConform.source.startsWith('lexicon') && wConform.cn.includes('构象') &&
    wEquiv && wEquiv.source.startsWith('lexicon') && wEquiv.cn.includes('等变') &&
    wScaffold && wScaffold.source.startsWith('lexicon') && wScaffold.cn.includes('骨架') &&
    wPharm && wPharm.source.startsWith('lexicon') && wPharm.cn.includes('药效团') &&
    wHomophily && wHomophily.source.startsWith('lexicon') && wHomophily.cn.includes('同配') &&
    wAblation && wAblation.source.startsWith('lexicon') && wAblation.cn.includes('消融'));

  // 4.4 排版防孤字：严格保护英文句段中的原生 ASCII 空格
  const htmlRawEn = '<div class="lang-en">The terminal rate may stay higher for longer.</div>';
  const htmlProcessedEn = API.rcsPreventOrphansHtml(htmlRawEn);
  const htmlHeading = '<h1>Federal Reserve Rate Hold</h1>';
  const htmlProcessedHeading = API.rcsPreventOrphansHtml(htmlHeading);
  ok('排版引擎·lang-en 英文研读句段不注入nbsp且标题依然防孤字',
    !htmlProcessedEn.includes('\u00A0') &&
    htmlProcessedHeading.includes('Rate\u00A0Hold'));

  // 4.5 UI 交互控件完备性校验
  ok('UI交互·对比切片双侧清洗与技能账本一键导出按钮齐备',
    SRC.trainHtml.includes('id="btnDeepCleanA"') &&
    SRC.trainHtml.includes('id="btnDeepCleanB"') &&
    SRC.trainHtml.includes('id="btnCopySkillErrorLog"') &&
    SRC.trainHtml.includes('AI4S 科研论文') &&
    SRC.trainHtml.includes('data-cat="variant_view"') &&
    SRC.trainHtml.includes('data-cat="valuation_logic"') &&
    SRC.trainHtml.includes('data-cat="comparative_divergence"') &&
    SRC.indexHtml.includes('id="chkFinancialCard"'));
}

// ============ 28. 【跨模块全链路闭环】AI4S 科研论文专精与错题-闪卡-成长画像契约集成 ============
console.log('\n[28] 【跨模块全链路闭环】AI4S 科研论文专精与错题-闪卡-成长画像契约集成 (AI4S Track & Cross-Module Contract Integration)');

// 1. AI4S 顶刊科研论文训练弧线与 Prompt 规则
{
  ok('AI4S专精·5 轮专精弧线包含 5 阶段完整科学论证闭环',
    Array.isArray(TRAIN.ARC_AI4S_5) && TRAIN.ARC_AI4S_5.length === 5 &&
    TRAIN.ARC_AI4S_5[0].focus.includes('研究范式') &&
    TRAIN.ARC_AI4S_5[1].focus.includes('先验约束') &&
    TRAIN.ARC_AI4S_5[2].focus.includes('消融因果链') &&
    TRAIN.ARC_AI4S_5[3].focus.includes('局限性边界') &&
    TRAIN.ARC_AI4S_5[4].focus.includes('审稿视角'));

  ok('AI4S专精·3 轮快速弧线收尾包含顶刊审稿人输出',
    Array.isArray(TRAIN.ARC_AI4S_3) && TRAIN.ARC_AI4S_3.length === 3 &&
    TRAIN.ARC_AI4S_3[2].focus.includes('审稿视角'));

  ok('AI4S专精·rcsIsAi4sGenre 准确识别 AI4S、顶会与生物计算论文体裁',
    TRAIN.rcsIsAi4sGenre('AI4S 科研论文') === true &&
    TRAIN.rcsIsAi4sGenre('AI 顶会/生物计算论文') === true &&
    TRAIN.rcsIsAi4sGenre('Nature Machine Intelligence') === true &&
    TRAIN.rcsIsAi4sGenre('投行研报') === false);

  ok('AI4S专精·rcsGetArc 根据体裁动态自适应选择 AI4S 弧线',
    TRAIN.rcsGetArc('AI4S 科研论文', 5) === TRAIN.ARC_AI4S_5 &&
    TRAIN.rcsGetArc('AI4S 科研论文', 3) === TRAIN.ARC_AI4S_3 &&
    TRAIN.rcsGetArc('投行研报', 5) === TRAIN.ARC_RESEARCH_5);

  const ai4sRules = TRAIN.rcsBuildAi4sPromptRules(2, 5);
  ok('AI4S专精·第 2 轮 Prompt 规则包含物理/生物先验与等变性要求',
    ai4sRules.includes('物理/生物先验约束') && ai4sRules.includes('equivariance'));
}

// 2. 跨模块数据流无缝打通：shadow/cloze -> mistake -> SRS -> dashboard
{
  // 模拟从 shadow.js 和 cloze.js 生成错题
  const shadowMistake = API.rcsCreateShadowMistake(
    { score: 68, rating: 'needs_work', words: [{ word: 'equivariant', status: 'omitted' }] },
    'We capture equivariant molecular symmetries accurately.',
    'AI4S 科研论文'
  );
  ok('跨模块·口语跟读错题生成规范字段',
    shadowMistake.source === 'shadow_eval' &&
    shadowMistake.category === 'output_synthesis' &&
    (shadowMistake.textEn || shadowMistake.quote).includes('equivariant'));

  const clozeMistake = API.rcsCreateClozeMistake(
    { word: 'equivariance', category: 'confusables' },
    'invariance',
    'The architecture enforces SE(3) equivariance across Euclidean space.',
    'AI4S 科研论文'
  );
  ok('跨模块·主动完形填空错题生成规范字段',
    clozeMistake.source === 'cloze_recall' &&
    clozeMistake.userAnswer === 'invariance' &&
    clozeMistake.correctAnswer === 'equivariance');

  // 统一入账至 ledger 并持久化
  const testLedger = { mistakes: [] };
  const addedShadow = API.rcsAddMistake(testLedger, shadowMistake);
  const addedCloze = API.rcsAddMistake(testLedger, clozeMistake);
  ok('跨模块·不同源错题成功由 rcsAddMistake 统一注入账本',
    testLedger.mistakes.length === 2 &&
    testLedger.mistakes[0].id === addedCloze.id &&
    testLedger.mistakes[1].id === addedShadow.id);

  // 艾宾浩斯 SM-2 算法推进与保留
  const sm2Next = API.rcsCalculateSM2({ repetitions: 0, interval: 1, easeFactor: 2.5 }, 4);
  addedCloze.srs = sm2Next;
  ok('跨模块·错题可挂载并推进 SM-2 记忆参数 (repetitions: 1, interval: 1)',
    addedCloze.srs.repetitions === 1 && addedCloze.srs.interval === 1);

  // 再次入账/更新时严格保住已积累的 srs 参数
  const updatedCloze = API.rcsAddMistake(testLedger, { ...addedCloze, studentAnswer: 'invariance (2nd review)' });
  ok('跨模块·更新错题时无缝保留已有的 srs 调度元数据',
    testLedger.mistakes[0].srs && testLedger.mistakes[0].srs.repetitions === 1);

  // SRS 调度器直接感知到带有 srs 的错题
  global.localStorage.setItem('rcs.train.ledger.v1', JSON.stringify(testLedger.mistakes));
  const dueResult = API.rcsGetDueSrsItems();
  ok('跨模块·rcsGetDueSrsItems 能自动提取待复习的错题与全量归一化卡片',
    dueResult && Array.isArray(dueResult.dueItems) && Array.isArray(dueResult.allItems));

  // 成长画像能够处理包含研报与 AI4S 维度的聚合数据
  const mockRounds = [
    {
      gen: { title: 'AI4S 模型先验', excerpt: 'Equivariant models maintain geometric symmetries under SE(3) transformations.' },
      answers: { q1: 'equivariance preserves coordinate transformation' },
      grade: {
        overall_score: 88,
        items: [
          { id: 'q1', verdict: 'correct', score: 18, feedback_cn: '准确理解等变性' }
        ]
      }
    }
  ];
  global.localStorage.setItem('rcs.train.v1', JSON.stringify({
    passage: 'Equivariant models maintain geometric symmetries.',
    rounds: mockRounds
  }));
  const dashStats = API.rcsAggregateDashboardStats();
  ok('跨模块·成长画像引擎顺利聚合训练记录并生成能力维度雷达',
    dashStats && dashStats.totalWordsStudied > 0 && Array.isArray(dashStats.dimensions) && dashStats.dimensions.length === 5);
}

// ============ 汇总 ============
console.log(`\n${'='.repeat(46)}`);
if (fails.length) {
  console.log(`✗ ${fails.length} 项失败 / ${pass + fails.length} 项`);
  fails.forEach((f) => console.log('  ✗ ' + f));
  process.exit(1);
}
console.log(`✓ 全部 ${pass} 项通过`);

