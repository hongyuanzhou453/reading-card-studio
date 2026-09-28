// AI 深度审校 (Critic)：排查深层语义/教学错误并生成一键修复补丁。
//
// 由来：基准测试（demos/batch/critique.json）表明，程序形式校验（validate.js）
// 抓不到深层概念错误（0 校验错误 vs 人眼 45 处高置信错误）。
// 45 处错误集中在 5 大类：内部自相矛盾(18)、教学点错误(17)、术语讲错(14)、逻辑错误(14)、装置误用(10)。
//
// Critic 充当资深双语学术/财经主编：
//   1. 深入分析教学装置、题干解析与各卡片之间的语义一致性与逻辑严密性；
//   2. 针对发现的缺陷，直接输出符合卡片字数契约的精准补丁（suggested_patch）；
//   3. 程序端（rcsVerifyCriticFinding）防幻觉核验，保证一键采纳（rcsApplyCriticPatch）绝对安全。
//
// 绝不允许对 segments[].en（英文原文）提补丁（硬保红线 3）。

/* global RCS_SAMPLE_DATA */

// ---------- 路径读写辅助函数 ----------

function rcsGetByPath(obj, path) {
  if (!obj || typeof obj !== 'object' || !path) return undefined;
  const keys = String(path).replace(/^data\./, '').split('.');
  let cur = obj;
  for (let i = 0; i < keys.length; i++) {
    if (cur === undefined || cur === null) return undefined;
    const k = /^\d+$/.test(keys[i]) ? Number(keys[i]) : keys[i];
    cur = cur[k];
  }
  return cur;
}

function rcsSetByPath(obj, path, value) {
  if (!obj || typeof obj !== 'object' || !path) return false;
  const keys = String(path).replace(/^data\./, '').split('.');
  let cur = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    const k = /^\d+$/.test(keys[i]) ? Number(keys[i]) : keys[i];
    if (cur[k] === undefined || cur[k] === null) {
      cur[k] = /^\d+$/.test(keys[i + 1]) ? [] : {};
    }
    cur = cur[k];
  }
  const last = /^\d+$/.test(keys[keys.length - 1]) ? Number(keys[keys.length - 1]) : keys[keys.length - 1];
  cur[last] = value;
  return true;
}

// ---------- Critic Prompt 构造 ----------

function rcsBuildCriticMessages(data, article) {
  const sys = `你是一位顶级双语财经与学术精读主编、前考研/雅思/GRE 高级命题人。
你的任务是对一份已生成的精读卡片 JSON 进行**高精度语义事实审校与教学点排查**。

你不是泛泛而谈的润色者，而是严厉挑刺的事实与逻辑核查员。重点排查以下 5 大高频错误（都是真实生产踩过的坑）：

1. 【内部自相矛盾】
   - 同一概念在 background / 词汇 / 易混词卡里解释口径相反或相互打架；
   - 题目解析的 takeaway 教的规则，与语气刻度卡、论证结构卡或题干答案相反；
   - 正确项论证与干扰项排除适用互相冲突的双重逻辑标准。

2. 【教学点与语法假规则】
   - 虚构语法搭配（如声称某词“不能减少”、某词“不能与某介词搭配”等假规则）；
   - 混淆真实条件语气与虚拟语气：把 open condition 的 would（情景预测）错判为与事实相反的“虚拟语气”；
   - 易混词判据（how_to_tell）流于复述释义，缺乏可操作性（看主语/看搭配/看语境），或判据与原文实际句法位置脱节。

3. 【教学装置契约误用】
   - hedging.whose 分类失误：必须严格区分「作者」、「引述」、「反驳算子」、「非人称对冲」。严禁把作者自己的非人称化避责表态（如 "indicators suggest"、"it is judged"）误标为「引述」；
   - hedging.ladder 梯子失真：5 档必须是 5 个独立的判断，严禁把同一个句子的主从句拆成两档；严禁把既成事实的客观陈述（如 "decided to maintain"）排在确信度第 5 档；
   - argument_map 强造因果：叙事或访谈文本无明确逻辑论证链时不可生搬硬套因果标记。

4. 【题目做题逻辑缺陷】
   - why_correct 出现“根据原文可知”这类空话套话，没有先复述引文核心原意再展开逻辑支撑；
   - evidence.quote 截取过短，无法在不依赖其它句子的情况下独立证明正确项；
   - 干扰项排错未指明具体篡改了原文的哪一部分（九类陷阱颗粒度不足）。

5. 【术语与概念错译】
   - 金融、学术或行业黑话被直译为不知所云的中文；
   - 概览或中文释义简写时丢失关键分母或限制条件（如将“空缺/失业人数比”写成“招聘空缺比”）。

【补丁（suggested_patch）契约规范】
- 针对你发现的每一条高置信度问题，必须给出精准修复补丁：
  - path: 针对待修复字段的精确点号路径（如 "questions.1.why_correct"、"confusables.0.how_to_tell"、"hedging.ladder.2.whose"、"summary_cn"）
  - original: 该字段中当前需要被替换的原文片段（必须逐字来自 JSON 现有内容，或是整个字段的当前值）
  - replacement: 替换后的修正文本
- 严禁对 segments[].en（英文原文）提供任何补丁！英文原文按契约绝对不可修改。
- 补丁的 replacement 必须满足卡片严格的字数上限要求（超字数卡片会排版溢出）：
  - why_correct: 80-160 字符（复述引文 + 论证）
  - why_wrong: 30-80 字符
  - confusables[].how_to_tell: ≤85 字符
  - hedging.ladder[].cn: ≤55 字符
  - hedging.ladder[].whose: 只能是「作者」「引述」「反驳算子」「非人称对冲」之一
  - argument_map.steps[].text_cn: ≤60 字符
  - translation_tip: ≤110 字符

严格输出 JSON 格式（不要 markdown 代码块包裹）：
{
  "findings": [
    {
      "category": "内部自相矛盾 | 教学点错误 | 装置误用 | 逻辑错误 | 术语讲错",
      "path": "点号路径",
      "quote": "从当前 JSON 中引用的原文问题句（不少于 6 个字）",
      "problem": "指出具体问题机制及为什么会误导读者（40-100 字）",
      "suggested_patch": {
        "path": "与外层 path 一致的点号路径",
        "original": "原字段中待替换文本",
        "replacement": "修正后的文本"
      },
      "confidence": "high | medium"
    }
  ]
}
若经严格审校确实未发现上述深层问题，返回 {"findings":[]}。宁缺毋滥，不要虚构问题凑数。`;

  const user = `【素材原文】\n${article}\n\n【待审校的精读卡片 JSON】\n${JSON.stringify(data, null, 1)}`;
  return [{ role: 'system', content: sys }, { role: 'user', content: user }];
}

// ---------- 防幻觉与补丁有效性核验 ----------

const RCS_PATCH_LIMITS = {
  'how_to_tell': 85,
  'translation_tip': 110,
  'text_cn': 60,
  'why_wrong': 80,
  'why_correct': 165,
};

const RCS_VALID_WHOSE = new Set(['作者', '引述', '反驳算子', '非人称对冲']);

function rcsVerifyCriticFinding(data, finding) {
  if (!data || typeof data !== 'object' || !finding || typeof finding !== 'object') {
    return { ok: false, patchValid: false, reason: '数据或审校项无效' };
  }

  const path = String(finding.path || '').replace(/^data\./, '').trim();
  if (!path) return { ok: false, patchValid: false, reason: '缺少 path' };

  // 红线 3 强保障：绝不允许修改英文原文
  if (/segments\.\d+\.en$/.test(path) || path === 'article' || path === 'en') {
    return { ok: false, patchValid: false, reason: '红线禁止：不得修改英文原文' };
  }

  const curVal = rcsGetByPath(data, path);
  if (curVal === undefined) {
    return { ok: false, patchValid: false, reason: `路径「${path}」在数据中不存在` };
  }

  // 基础字段检查
  if (!finding.category || !finding.problem) {
    return { ok: false, patchValid: false, reason: '缺少 category 或 problem 描述' };
  }

  const patch = finding.suggested_patch;
  if (!patch || typeof patch !== 'object') {
    return { ok: true, patchValid: false, reason: '未提供修改补丁（仅供参考）' };
  }

  const patchPath = String(patch.path || '').replace(/^data\./, '').trim();
  if (patchPath !== path) {
    return { ok: true, patchValid: false, reason: '补丁路径与问题路径不匹配' };
  }

  const orig = String(patch.original ?? '').trim();
  const repl = String(patch.replacement ?? '').trim();
  if (!orig || !repl) {
    return { ok: true, patchValid: false, reason: '补丁 original 或 replacement 为空' };
  }

  if (orig === repl) {
    return { ok: true, patchValid: false, reason: '替换内容与原内容相同' };
  }

  // 核验 original 是否确实存在于当前值中
  const curStr = String(curVal).trim();
  if (curStr !== orig && !curStr.includes(orig)) {
    return { ok: true, patchValid: false, reason: '待替换文本未在当前字段中找到（可能已被人工编辑修改）' };
  }

  // 针对特定字段的边界检查
  if (path.endsWith('.whose')) {
    if (!RCS_VALID_WHOSE.has(repl)) {
      return { ok: true, patchValid: false, reason: `whose 取值必须是 ${[...RCS_VALID_WHOSE].join('/')} 之一` };
    }
  } else if (path.endsWith('.cn') && path.includes('hedging.ladder')) {
    if (repl.length > 55) {
      return { ok: true, patchValid: false, reason: `hedging.ladder[].cn 超出 55 字符上限（实际 ${repl.length}）` };
    }
  } else {
    for (const [key, maxLen] of Object.entries(RCS_PATCH_LIMITS)) {
      if (path.endsWith(key) || path.includes(key)) {
        if (repl.length > maxLen) {
          return { ok: true, patchValid: false, reason: `补丁内容超过 ${maxLen} 字符上限（实际 ${repl.length}）` };
        }
        break;
      }
    }
  }

  return { ok: true, patchValid: true };
}

// ---------- 补丁应用 (Pure & Safe Mutation) ----------

function rcsApplyCriticPatch(data, patch) {
  if (!data || typeof data !== 'object' || !patch || typeof patch !== 'object') {
    return { success: false, error: '无效的数据或补丁参数' };
  }

  const path = String(patch.path || '').replace(/^data\./, '').trim();
  if (!path) return { success: false, error: '缺少 path' };

  // 红线保障
  if (/segments\.\d+\.en$/.test(path)) {
    return { success: false, error: '安全策略拦截：禁止修改英文原文' };
  }

  const curVal = rcsGetByPath(data, path);
  if (curVal === undefined) {
    return { success: false, error: `路径「${path}」在数据中不存在` };
  }

  const orig = String(patch.original ?? '').trim();
  const repl = String(patch.replacement ?? '').trim();
  const curStr = String(curVal);

  let newVal;
  if (curStr.trim() === orig) {
    newVal = repl;
  } else if (curStr.includes(orig)) {
    newVal = curStr.replace(orig, repl);
  } else {
    return { success: false, error: '原文字段内容已发生变更，与补丁的 original 无法精确匹配' };
  }

  const ok = rcsSetByPath(data, path, newVal);
  if (!ok) return { success: false, error: '写入路径失败' };

  return { success: true, path, oldVal: curVal, newVal };
}

// ---------- 批量应用全部有效补丁 ----------

function rcsBatchApplyCriticPatches(data, findings) {
  if (!data || typeof data !== 'object' || !Array.isArray(findings)) {
    return { applied: 0, failed: 0, results: [] };
  }

  let applied = 0;
  let failed = 0;
  const results = [];

  findings.forEach((f) => {
    if (!f || !f.suggested_patch) return;
    const v = rcsVerifyCriticFinding(data, f);
    if (!v.ok || !v.patchValid) {
      failed++;
      results.push({ path: f.path, success: false, error: v.reason });
      return;
    }

    const res = rcsApplyCriticPatch(data, f.suggested_patch);
    if (res.success) {
      applied++;
      results.push({ path: f.path, success: true, oldVal: res.oldVal, newVal: res.newVal });
    } else {
      failed++;
      results.push({ path: f.path, success: false, error: res.error });
    }
  });

  return { applied, failed, results };
}

// 供浏览器环境与 Node.js 测试环境复用
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    rcsGetByPath,
    rcsSetByPath,
    rcsBuildCriticMessages,
    rcsVerifyCriticFinding,
    rcsApplyCriticPatch,
    rcsBatchApplyCriticPatches,
  };
}
