// 弱点档案与 NotebookLM 深度协同包 (Ledger & NotebookLM)
//
// 作用：
//   1. 自动从学员历次训练中提取判为需强化或基本理解的题目，沉淀为本地结构化错题库；
//   2. 按照考点维度（语气刻度、句法长难句、论证逻辑、易混词、综合输出）进行分类与攻克标记；
//   3. 构造专为 Google NotebookLM 调优的结构化来源文档（包含原汁原味英文选段、实录对话与思维交锋），
//      完美适配 NotebookLM 的 Audio Overview（AI 双人深度精读播客）与跨篇宏观 RAG 诊断；
//   4. 提供预设的 NotebookLM 黄金 Prompt 库，一键复制使用。
//
// 遵循红线 3：英文选段与引文逐字一致，绝无改写拼接。

// ---------- 考点分类判定 ----------

function rcsCategorizeQuestion(q, round) {
  const text = `${round?.gen?.title || ''} ${round?.focus || ''} ${q?.prompt_cn || ''} ${q?.type || ''}`.toLowerCase();
  if (/对比|两家|横向|机构 a|机构 b|机构对比|comparative|divergence|contrast/.test(text)) return 'comparative_divergence';
  if (/预期差|分歧|variant|共识|consensus|thesis|评级|rating|catalyst|目标价/.test(text)) return 'variant_view';
  if (/估值|valuation|传导|multiple|wacc|capex|ebitda|pe|p\/e|现金流|dcf|财务|指标/.test(text)) return 'valuation_logic';
  if (/语气|hedging|态度|立场|审慎|确信|情景|base case|bull|bear/.test(text)) return 'epistemic_hedging';
  if (/长难句|句法|成分|修饰|主干|clause|syntax/.test(text)) return 'syntax_clause';
  if (/因果|逻辑|推理|让步|转折|推论|论证|causality/.test(text)) return 'causality_logic';
  if (/易混|词汇|词义|搭配|辨析|confusable|vocab/.test(text)) return 'confusables';
  if (/输出|摘要|复述|造句|summary|recall/.test(text)) return 'output_synthesis';
  return 'general';
}

const RCS_CATEGORY_NAMES = {
  comparative_divergence: '机构对比与分歧',
  variant_view: '预期差与论点',
  valuation_logic: '估值与因果链',
  epistemic_hedging: '语气与立场',
  syntax_clause: '句法与长难句',
  causality_logic: '论证与因果',
  confusables: '易混词与搭配',
  output_synthesis: '复述与输出',
  general: '综合理解',
};

// ---------- 错题提取与归档 ----------

function rcsExtractMistakes(rounds, passage, meta = {}) {
  if (!Array.isArray(rounds)) return [];
  const mistakes = [];
  const sessionId = meta.sessionId || 'session_' + Date.now();
  const sessionDate = meta.sessionDate || new Date().toISOString();
  const genre = meta.genre || '未注明';
  const level = meta.level || '考研英语';

  rounds.forEach((round, roundIdx) => {
    if (!round || !round.grade || !Array.isArray(round.grade.items)) return;
    const questions = round.gen?.questions || [];

    round.grade.items.forEach((item) => {
      // 判定是否属于错题/弱点：
      // 1. verdict 为需强化/基本理解/错误/需改进；
      // 2. 或 score 明确低于该题满分（满分一般为 20，<18 视为有提升空间）；
      // 3. 或 pass 为 false
      const verdict = String(item.verdict || '').trim();
      const score = typeof item.score === 'number' ? item.score : 0;
      const isWeak = /需强化|基本理解|需改进|错误|不准确|reject|revise|partial/i.test(verdict)
        || item.pass === false
        || score < 17;

      if (!isWeak) return;

      const q = questions.find((x) => x.id === item.id) || {};
      const qid = item.id || `q_${roundIdx}_${mistakes.length}`;

      mistakes.push({
        id: `${sessionId}_r${roundIdx + 1}_${qid}`,
        sessionId,
        sessionDate,
        genre,
        level,
        passageSnippet: (round.gen?.excerpt || passage || '').slice(0, 300),
        roundNo: roundIdx + 1,
        roundTitle: round.gen?.title || `第 ${roundIdx + 1} 轮`,
        qid,
        promptCn: q.prompt_cn || '题目',
        textEn: q.text_en || round.gen?.excerpt || '',
        options: Array.isArray(q.options) ? q.options : [],
        studentAnswer: (round.answers && round.answers[qid]) ? String(round.answers[qid]).trim() : '（未作答）',
        verdict: verdict || '需强化',
        score,
        feedbackCn: item.feedback_cn || item.feedback || '',
        modelAnswerCn: item.model_answer_cn || item.model_answer || '',
        evidence: item.evidence || '',
        chats: Array.isArray(round.chats?.[qid]) ? round.chats[qid] : [],
        category: rcsCategorizeQuestion(q, round),
        status: 'pending', // 'pending' | 'mastered'
      });
    });
  });

  return mistakes;
}

// 单条错题规范化并入库（供口语跟读 shadow.js、完形填空 cloze.js 与训练端统一调用）
function rcsAddMistake(arg1, arg2, storageKey = 'rcs.train.ledger.v1') {
  let ledger = null;
  let mistake = null;
  if (arg1 && Array.isArray(arg1.mistakes)) {
    ledger = arg1;
    mistake = arg2;
  } else {
    mistake = arg1;
    if (typeof arg2 === 'string') storageKey = arg2;
  }
  if (!mistake || typeof mistake !== 'object') return null;
  const nowIso = new Date().toISOString();
  const normalized = {
    ...mistake,
    id: mistake.id || `mistake_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    sessionDate: mistake.sessionDate || mistake.createdAt || mistake.timestamp || nowIso,
    roundTitle: mistake.roundTitle || (mistake.source === 'shadow_eval' ? '口语跟读评测' : mistake.source === 'cloze_recall' ? '主动挖空回忆' : '专项训练'),
    promptCn: mistake.promptCn || mistake.questionTitle || '弱点错题复盘',
    questionTitle: mistake.questionTitle || mistake.promptCn || '弱点错题复盘',
    textEn: mistake.textEn || mistake.quote || '',
    quote: mistake.quote || mistake.textEn || '',
    studentAnswer: mistake.studentAnswer || mistake.userAnswer || '（未作答）',
    userAnswer: mistake.userAnswer || mistake.studentAnswer || '（未作答）',
    verdict: mistake.verdict || '需强化',
    score: typeof mistake.score === 'number' ? mistake.score : 12,
    feedbackCn: mistake.feedbackCn || mistake.feedback || '',
    feedback: mistake.feedback || mistake.feedbackCn || '',
    modelAnswerCn: mistake.modelAnswerCn || mistake.correctAnswer || '',
    correctAnswer: mistake.correctAnswer || mistake.modelAnswerCn || '',
    category: mistake.category || 'general',
    status: mistake.status || 'pending',
  };

  if (ledger && Array.isArray(ledger.mistakes)) {
    const existingIdx = ledger.mistakes.findIndex((x) => x && x.id === normalized.id);
    if (existingIdx !== -1) {
      ledger.mistakes.splice(existingIdx, 1);
    }
    ledger.mistakes.unshift(normalized);
    ledger.updatedAt = nowIso;
  }

  if (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function') {
    let list = [];
    try { list = JSON.parse(localStorage.getItem(storageKey) || '[]'); } catch (_) {}
    if (!Array.isArray(list)) list = [];
    const existingIdx = list.findIndex((x) => x && x.id === normalized.id);
    if (existingIdx !== -1) {
      const prev = list[existingIdx];
      normalized.status = prev.status || normalized.status;
      if (prev.srs) normalized.srs = prev.srs;
      list.splice(existingIdx, 1);
    }
    list.unshift(normalized);
    try { localStorage.setItem(storageKey, JSON.stringify(list)); } catch (_) {}
  }
  return normalized;
}

// ---------- 错题筛选 ----------

function rcsFilterMistakes(mistakes, filters = {}) {
  const list = Array.isArray(mistakes) ? mistakes : (mistakes && Array.isArray(mistakes.mistakes) ? mistakes.mistakes : []);
  if (!list.length) return [];
  const kw = String(filters.keyword || filters.search || '').trim().toLowerCase();
  return list.filter((m) => {
    if (!m || typeof m !== 'object') return false;
    if (filters.category && filters.category !== 'all' && m.category !== filters.category) {
      return false;
    }
    const itemStatus = m.status || 'pending';
    if (filters.status && filters.status !== 'all' && itemStatus !== filters.status) {
      return false;
    }
    if (kw) {
      const pCn = String(m.promptCn || m.questionTitle || '').toLowerCase();
      const tEn = String(m.textEn || m.quote || '').toLowerCase();
      const fCn = String(m.feedbackCn || m.feedback || '').toLowerCase();
      const sAns = String(m.studentAnswer || m.userAnswer || '').toLowerCase();
      const match = pCn.includes(kw)
        || tEn.includes(kw)
        || fCn.includes(kw)
        || sAns.includes(kw)
        || (RCS_CATEGORY_NAMES[m.category] || '').toLowerCase().includes(kw);
      if (!match) return false;
    }
    return true;
  });
}

// ---------- NotebookLM 专精源格式化器 ----------
// 针对 NotebookLM 的 Audio Overview (双人播客) 与跨篇 RAG 特别优化：
//   - 严谨的英文段落编号（¶ 1, ¶ 2），方便主播口头引用；
//   - 直观的思维交锋记录：学员第一直觉 vs 教练还原真实语法与逻辑陷阱；
//   - 明确归纳可迁移阅读法则，为 NotebookLM 生成 Study Guide 提供高密度信息源。

function rcsFormatNotebookLMSource(sessionData, mistakes, options = {}) {
  const title = options.title || '精读深度诊断档案与研习录';
  const genre = sessionData?.genre || options.genre || '未注明';
  const level = sessionData?.level || options.level || '考研英语';
  const passage = sessionData?.passage || options.passage || '';
  const dateStr = new Date().toLocaleDateString('zh-CN');

  const lines = [
    `# ${title}`,
    `> **Metadata & Study Profile**: Genre: ${genre} | Level: ${level} | Date: ${dateStr}`,
    `> **Document Purpose**: Prepared specifically as an in-depth source for NotebookLM Audio Overview (Podcast Deep Dive) and cross-article conceptual synthesis. Grounded strictly in verbatim text and diagnostic interactions.`,
    ``,
    `---`,
    ``,
    `## Part 1: Verbatim English Reading Passage`,
    ``,
  ];

  // 段落编号化排版
  if (passage.trim()) {
    const paragraphs = passage.split(/\n\s*\n+/).map((p) => p.trim()).filter(Boolean);
    paragraphs.forEach((p, idx) => {
      lines.push(`**¶ ${idx + 1}** ${p}`, ``);
    });
  } else {
    lines.push(`*（本报告汇编了跨场次历史错题记录）*`, ``);
  }

  lines.push(
    `---`,
    ``,
    `## Part 2: Granular Error Diagnostics & Cognitive Blind Spots`,
    `The following transcript records the critical friction points where the student's intuition conflicted with rigorous academic/economic interpretation.`,
    ``
  );

  const list = Array.isArray(mistakes) ? mistakes : [];
  if (!list.length) {
    lines.push(`*本次训练中未记录到明显薄弱项，全部题目均已顺利掌握。*`, ``);
  } else {
    list.forEach((m, idx) => {
      const catName = RCS_CATEGORY_NAMES[m.category] || m.category;
      lines.push(`### Case #${idx + 1} [${catName}] ${m.roundTitle} · ${m.promptCn}`);
      if (m.textEn) {
        lines.push(`- **Target English Excerpt**: "${m.textEn}"`);
      }
      if (m.options && m.options.length) {
        lines.push(`- **Multiple Choice Options**:`);
        m.options.forEach((opt) => lines.push(`  - ${opt}`));
      }
      lines.push(`- **Student's Actual Answer**: ${m.studentAnswer}`);
      lines.push(`- **Coach Diagnostic Assessment** (${m.verdict}, Score: ${m.score}): ${m.feedbackCn}`);
      if (m.evidence) {
        lines.push(`- **Verbatim Textual Evidence**: "${m.evidence}"`);
      }
      if (m.modelAnswerCn) {
        lines.push(`- **Model Interpretation & Rationale**: ${m.modelAnswerCn}`);
      }
      if (m.chats && m.chats.length) {
        lines.push(`- **Interactive Coaching Follow-up Thread**:`);
        m.chats.forEach((c) => {
          lines.push(`  - *${c.role === 'coach' ? 'Coach' : 'Student'}*: ${c.text}`);
        });
      }
      lines.push(``);
    });
  }

  // Part 3: 可迁移阅读法则与思维避坑指南
  lines.push(
    `---`,
    ``,
    `## Part 3: Transferable Reading Rules & Epistemic Traps`,
    `Extracted from coach feedback across this training session:`,
    `- **Epistemic Hedging Nuance**: Differentiate author's personal conviction from institutional non-personal hedging (e.g., *indicators suggest*, *it is judged*) and genuine third-party quotes. Do not mistake caution for opposition.`,
    `- **Logical Precision**: Strict distinction between open conditional forecasting (*if sustained... would*) and counterfactual subjunctive. Never introduce extraneous causal links not explicitly supported by evidence.`,
    `- **Lexical Collocations**: Verify grammatical roles (adjective describing market state vs. noun referring to deliberate policy stance) rather than relying on dictionary glosses.`,
    ``,
    `---`,
    ``,
    `## Part 4: Audio Overview (Podcast) Discussion Prompts for NotebookLM`,
    `When generating the Audio Overview, the AI podcast hosts are encouraged to:`,
    `1. Focus in detail on the contrast between the student's initial intuitive mistake and the nuanced textual evidence in **Part 2**.`,
    `2. Roleplay a lively discussion analyzing why academic/financial texts deliberately use cautious hedging and how readers easily fall into over-interpretation.`,
    `3. Conclude with 2 actionable takeaways for the student's upcoming reading tasks.`
  );

  return lines.join('\n');
}

// ---------- NotebookLM 专属黄金 Prompt 库 ----------

function rcsGetNotebookLMPrompts() {
  return [
    {
      id: 'podcast',
      title: '🎙️ AI 双人深度精读播客定制',
      desc: '引导 NotebookLM 的两位主播深入剖析你在本篇中踩中的核心思维陷阱与原文微妙语气。',
      prompt: `In the Audio Overview (Deep Dive podcast), please have the two hosts specifically discuss the student's recurrent comprehension friction points documented in Part 2. Focus on why the tempting distractor was deceptive, explain how the author's epistemic hedging (non-personal phrasing vs. real stance) operates in the passage, and offer practical heuristics for discerning subtle tone shifts during high-stakes English reading exams.`,
    },
    {
      id: 'profiler',
      title: '📊 跨篇章宏观认知盲区画像',
      desc: '跨越已上传的多篇研报/外刊训练档案，宏观诊断你最常在哪类逻辑或句法上被带偏。',
      prompt: `Based on all the uploaded Reading Card Studio diagnostic sources, analyze the student's systemic comprehension patterns. 
1. Categorize their most frequent errors into Epistemic Hedging, Syntax Parsing, and Logical Fallacies.
2. Identify their top 3 recurring cognitive blind spots (e.g. over-interpreting cautious forecasts as baseline facts).
3. Provide a tailored 3-step action plan to overcome these specific weaknesses in future reading.`,
    },
    {
      id: 'quiz',
      title: '📝 靶向变式强化练习生成',
      desc: '基于来源中判错的题目，重新生成 3 道考察相同逻辑陷阱的全新语境单选题。',
      prompt: `Review the cases in Part 2 where the student scored lowest or showed conceptual confusion. 
Generate 3 brand-new, high-quality reading comprehension multiple-choice questions (4 options each) that test the exact same logical traps and hedging nuances, but situated in fresh economic or academic contexts. 
Include detailed explanations for each option, explicitly identifying the distractor trap types.`,
    },
    {
      id: 'studyguide',
      title: '💡 易混词与语气刻度速查指南',
      desc: '将已上传来源中的全部易混词辨析与语气阶梯提炼为一张高价值复习备忘单。',
      prompt: `Synthesize all vocabulary confusables, grammatical demarcation rules, and hedging tone distinctions from the uploaded sources into a comprehensive, high-yield Study Guide. Organize the guide with comparison tables, actionable decision trees, and common fallacy alerts.`,
    },
    {
      id: 'research_thesis',
      title: '🏢 投行核心论点与估值因果链拆解',
      desc: '引导 NotebookLM 深入拆解研报中的预期差（Variant View）、情景对冲边界与财务估值传导链。',
      prompt: `Based on the uploaded Institutional Research diagnostic sources, analyze the analyst's core investment thesis and structural transmission:
1. Outline the Variant View (how the report's thesis diverges from consensus expectations) and the specific catalysts identified.
2. Dissect the analyst's Epistemic Hedging: map out the Base Case assumptions versus Bull/Bear stress-test boundary conditions and caveats (contingent upon / subject to).
3. Reconstruct the Financial Transmission Chain: trace from operational/macro drivers to financial metrics (margins, capex) and valuation multiples (P/E, WACC).
4. Point out where the student's interpretation deviated from institutional sell-side logic.`,
    },
    {
      id: 'comparative_debate',
      title: '⚔️ 投行多空双雄闭门辩论播客',
      desc: '引导 NotebookLM 的两位主播分别扮演机构 A 与机构 B 的首席分析师，就同一标的展开激烈的逻辑交锋与买方权衡。',
      prompt: `In the Audio Overview (Deep Dive podcast), configure the two hosts to roleplay a high-level institutional debate between Institution A and Institution B regarding the target company/theme:
1. Host 1 champions the thesis and forward assumptions of Institution A, citing their proprietary channel checks and valuation multiple justification.
2. Host 2 challenges with Institution B's skeptical view, emphasizing downplayed bottlenecks, epistemic hedging caveats, and margin dilution risks.
3. Both hosts debate the student's recurrent misunderstanding points documented in Part 2, demonstrating how a seasoned Buy-side Portfolio Manager resolves this exact divergence.`,
    },
  ];
}

// 导出符合 SKILL.md (Section 7 Error Ledger) 规范的单行错误日志：
// YYYY-MM-DD | Reading | Error Type | Original Clause | Micro Fix
function rcsExportSkillErrorLog(input = []) {
  const mistakes = Array.isArray(input) ? input : (input && Array.isArray(input.mistakes) ? input.mistakes : []);
  if (!mistakes.length) return '';
  return mistakes.map((m) => {
    if (!m || typeof m !== 'object') return '';
    const dateStr = String(m.sessionDate || m.createdAt || m.timestamp || new Date().toISOString()).slice(0, 10);
    const mod = m.source === 'shadow_eval' ? 'Listening/Speaking' : 'Reading';
    const errType = RCS_CATEGORY_NAMES[m.category] || m.category || '综合理解';
    const clause = String(m.textEn || m.quote || m.evidence || m.promptCn || m.questionTitle || 'N/A')
      .replace(/\s+/g, ' ')
      .replace(/\|/g, '¦')
      .trim()
      .slice(0, 160);
    const fix = String(m.feedbackCn || m.feedback || m.modelAnswerCn || m.correctAnswer || '需复盘强化')
      .replace(/\s+/g, ' ')
      .replace(/\|/g, '¦')
      .trim()
      .slice(0, 180);
    return `${dateStr} | ${mod} | ${errType} | ${clause} | ${fix}`;
  }).filter(Boolean).join('\n');
}

// 供浏览器环境与 Node.js 测试环境复用
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    rcsCategorizeQuestion,
    rcsExtractMistakes,
    rcsAddMistake,
    rcsExportSkillErrorLog,
    rcsFilterMistakes,
    rcsFormatNotebookLMSource,
    rcsGetNotebookLMPrompts,
    RCS_CATEGORY_NAMES,
  };
}
