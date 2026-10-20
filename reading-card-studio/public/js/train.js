// 精读训练模式：AI 逐轮出题 → 学员作答 → 逐项批改 → 每题可追问 → 针对错题明细出下一轮。
// 自用学习功能，与制卡门禁无关；素材只在本机与模型 API 之间流转，不落盘进代码。
/* global rcsLocate, rcsCleanPassage, rcsWordCount */

const $ = (sel) => document.querySelector(sel);
const SETTINGS_KEY = 'rcs.settings.v1'; // 与工坊共用
const TRAIN_KEY = 'rcs.train.v1';
const MAX_ASKS_PER_Q = 3; // 每题追问上限，防止无限对话烧 token
const READ_TIMER_SECONDS = 240;

const DEMO_TRAIN_PASSAGE = `Central banks navigating the post-inflation landscape face a delicate calibration problem. While headline inflation has receded toward target ranges across major advanced economies, persistent wage pressures in the services sector continue to complicate the path forward. Policymakers cannot rule out the possibility that neutral policy rates are structurally higher than in the pre-pandemic decade. If sustained at current levels, financial conditions will inevitably exert downward pressure on capital expenditure. Management teams remain cautious, anticipating that any near-term rebound in consumer sentiment may prove short-lived amid lingering geopolitical uncertainty.`;

const DEMO_COMPARE_PAIR = {
  target: '英伟达 (NVIDIA: Blackwell Ramp & Data Center Capex)',
  brokerA: '高盛 (Goldman Sachs) · 买入评级',
  passageA: `We reiterate our Buy rating on NVIDIA and raise our 12-month target price, predicated on accelerated enterprise adoption of Blackwell architecture and expanding gross margin visibility into 2H26. While consensus remains apprehensive regarding near-term packaging bottleneck constraints at key foundry partners, our proprietary supply chain channel checks indicate that CoWoS capacity allocations have structurally de-risked the production timeline. Crucially, hyperscaler capital expenditure shows zero evidence of digestion fatigue; instead, cloud providers are extending multi-year compute commitments. Although we acknowledge that customer concentration poses an optical headwind, we believe market skepticism around return-on-investment (ROI) timing is overblown, creating an attractive entry point ahead of the next sovereign AI monetization inflection.`,
  brokerB: '摩根士丹利 (Morgan Stanley) · 平配评级',
  passageB: `We maintain an Equal-weight stance on NVIDIA, arguing that the risk-reward profile is increasingly balanced following the recent multiple expansion. While we do not dispute NVIDIA's architectural supremacy in accelerated computing, we cannot rule out the possibility that consensus expectations for CY26 data center revenue are overly optimistic. Management commentary suggests robust pipeline visibility, but our channel feedback indicates that tier-2 cloud service providers and enterprise customers are exhibiting growing discipline around token unit economics and power availability. Barring an unforeseen step-function decline in power interconnect costs, datacenter deployment cycles may face lengthening lead times. That said, any valuation rerating from current levels is contingent upon broader software ecosystem monetization rather than pure hardware capex velocity.`,
};

function updatePassageWordCount() {
  const text = $('#passage')?.value || '';
  state.passage = text;
  const words = typeof rcsWordCount === 'function' ? rcsWordCount(text) : text.trim().split(/\s+/).filter(Boolean).length;
  const el = $('#passageWordCount');
  if (!el) return;
  const wcText = el.querySelector('.wc-text');
  const wcHealth = el.querySelector('.wc-health');
  if (wcText) wcText.textContent = `${words} 词`;
  if (wcHealth) {
    wcHealth.className = 'wc-health';
    if (words === 0) {
      wcHealth.textContent = '未输入';
      wcHealth.classList.add('wc-empty');
    } else if (words < 60) {
      wcHealth.textContent = '偏短（不足 60 词）';
      wcHealth.classList.add('wc-short');
    } else if (words <= 400) {
      wcHealth.textContent = '容量合适（60-400 词）';
      wcHealth.classList.add('wc-ok');
    } else {
      wcHealth.textContent = '偏长（建议截取 150-300 词核心段落）';
      wcHealth.classList.add('wc-long');
    }
  }
  const hintBar = $('#slicerHintBar');
  if (hintBar) {
    hintBar.style.display = words > 400 ? 'flex' : 'none';
  }
}

function updateCompareWordCounts() {
  const tA = $('#passageA')?.value || '';
  const tB = $('#passageB')?.value || '';
  state.passageA = tA;
  state.passageB = tB;
  state.brokerA = $('#brokerA')?.value || '机构 A';
  state.brokerB = $('#brokerB')?.value || '机构 B';
  state.compareTarget = $('#compareTarget')?.value || '';

  const countWord = (txt) => (typeof rcsWordCount === 'function' ? rcsWordCount(txt) : txt.trim().split(/\s+/).filter(Boolean).length);
  const renderWc = (elId, words) => {
    const el = $(elId);
    if (!el) return;
    const wcText = el.querySelector('.wc-text');
    const wcHealth = el.querySelector('.wc-health');
    if (wcText) wcText.textContent = `${words} 词`;
    if (wcHealth) {
      wcHealth.className = 'wc-health';
      if (words === 0) {
        wcHealth.textContent = '未输入';
        wcHealth.classList.add('wc-empty');
      } else if (words < 50) {
        wcHealth.textContent = '偏短（不足 50 词）';
        wcHealth.classList.add('wc-short');
      } else if (words <= 350) {
        wcHealth.textContent = '容量合适（50-350 词）';
        wcHealth.classList.add('wc-ok');
      } else {
        wcHealth.textContent = '偏长（建议截取核心段）';
        wcHealth.classList.add('wc-long');
      }
    }
  };
  renderWc('#passageWordCountA', countWord(tA));
  renderWc('#passageWordCountB', countWord(tB));
}

// 通用 5 轮训练弧线：每轮一个阅读技能。最后一轮必须是输出任务（prompt 规则依赖这一点）
const ARC5 = [
  { focus: '核心判断与整体理解', desc: '定位作者核心观点、语境猜词、句子主干与指代关系' },
  { focus: '审慎措辞与语气强弱', desc: '识别 hedging：base case / rule out / believe / could 的确信程度差异' },
  { focus: '让步与转折结构', desc: 'while / even if / although / in fact 在论证中的功能' },
  { focus: '隐藏因果与推论', desc: '因果链还原、时态里的推断（might have been done）、判断逻辑是否成立' },
  { focus: '综合输出', desc: '中文复述核心论证 + 用原文表达写 30-50 词英文摘要' },
];
// 通用 3 轮版取「理解 → 语气 → 输出」，保证收尾仍是输出任务
const ARC3 = [ARC5[0], ARC5[1], ARC5[4]];

// 投行研报单篇专精 5 轮弧线（专为 Sell-side / Buy-side 机构研报深度解剖定制）
const ARC_RESEARCH_5 = [
  { focus: '预期差与核心论点 (Variant View & Core Thesis)', desc: '识别分析师相对市场主流共识（consensus）的预期偏离点、评级/目标价驱动逻辑与行业关键术语' },
  { focus: '认识论对冲与机构立场 (Epistemic Hedging & Stance)', desc: '剖析机构审慎确信度、基准/乐观/悲观情景（base/bull/bear case）边界与前提假设约束从句' },
  { focus: '风险边界与让步防守 (Caveats, Downside & Concession)', desc: '解构分析师防御性论证（despite / that said）、下行风险敞口（downside risks）与估值安全边际' },
  { focus: '估值传导与商业因果链 (Financial Transmission & Logic)', desc: '还原业务动能/催化剂到财务报表（revenue, margin, capex）再到估值乘数（P/E, EV/EBITDA, WACC）的因果链' },
  { focus: '投行式论述输出 (Institutional Synthesis)', desc: '中文复述投资逻辑与估值因果 + 提炼 30-50 词机构 Morning Note 风格的高密度英文执行摘要' },
];

// 投行研报单篇专精 3 轮版
const ARC_RESEARCH_3 = [
  ARC_RESEARCH_5[0],
  { focus: '认识论对冲与因果链 (Epistemic Hedging & Transmission)', desc: '剖析机构立场确信度、情景限定边界及业务动能到财务估值的传导逻辑' },
  ARC_RESEARCH_5[4],
];

// 投行研报多篇对比专精 5 轮弧线 (Comparative Reading Track)
const ARC_COMPARE_5 = [
  { focus: '核心评级与共识基准 (Rating & Consensus Anchor)', desc: '识别两家机构对标的资产的评级、目标价与对市场共识的偏离方向（A 看多 vs B 谨慎）' },
  { focus: '认识论对冲与确信度温差 (Hedging Nuance & Conviction Gap)', desc: '对比两家机构在语用语气、情景分析（base case vs bull/bear case）与约束条件从句上的审慎度差异' },
  { focus: '关键假设与风险防御对决 (Assumption Clash & Downside Defense)', desc: '剖析两家机构在核心商业变量（如 ASP 价格预期、毛利率杠杆、供应链交付、地缘/监管阻力）上的假设冲突与防御性让步（despite / that said）' },
  { focus: '估值模型与传导逻辑分野 (Valuation Transmission & Multiple Divergence)', desc: '对比两家机构由催化剂到财务报表再到估值倍数（P/E, EV/EBITDA, DCF WACC）的因果传导分歧' },
  { focus: '买方视角决策与横向综合输出 (Buy-side Synthesis & Comparative Note)', desc: '中文复述两家机构核心分歧与论证盲区 + 撰写 40-60 词 Institutional Comparative Memo 阐明买方权衡结论' },
];

// 投行研报多篇对比专精 3 轮版
const ARC_COMPARE_3 = [
  ARC_COMPARE_5[0],
  { focus: '认识论对冲与传导对决 (Hedging & Transmission Clash)', desc: '对比两家机构的语气审慎度温差、前提假设约束及商业动能向财务估值的传导逻辑分野' },
  ARC_COMPARE_5[4],
];

// AI4S (AI for Science) 顶刊科研论文专精 5 轮弧线
const ARC_AI4S_5 = [
  { focus: '研究范式与核心突破 (Paradigm Shift & Core Contribution)', desc: '定位论文解决的科学瓶颈（bottleneck）、方法论创新点及相对传统基线（baselines / SOTA）的范式跃迁' },
  { focus: '模型架构与物理/生物先验约束 (Architecture & Inductive Bias)', desc: '拆解等变性（equivariance）、对称性守恒、能量函数或跨尺度表征等科学先验向神经网络的映射逻辑' },
  { focus: '实验设计与消融因果链 (Ablation Logic & Empirical Rigor)', desc: '还原基准测试指标（metrics）、泛化外推（out-of-distribution generalization）与消融实验（ablation study）的归因链条' },
  { focus: '认识论审慎与局限性边界 (Epistemic Hedging & Limitations)', desc: '辨析作者对适用范围、计算开销（scaling bottleneck）、湿实验验证缺口（in vitro / in vivo validation）的审慎限定' },
  { focus: '顶刊审稿视角复述与摘要输出 (Peer-Review Synthesis & Abstract)', desc: '中文复述论文「问题-方法-机制-局限」闭环 + 撰写 35-55 词 Nature / ICLR 风格高密度英文审稿总结' },
];

// AI4S 科研论文专精 3 轮版
const ARC_AI4S_3 = [
  ARC_AI4S_5[0],
  { focus: '科学先验机制与实验归因 (Inductive Bias & Ablation Logic)', desc: '剖析核心模型先验假设、消融实验因果链及作者对泛化局限边界的审慎措辞' },
  ARC_AI4S_5[4],
];

function rcsIsResearchGenre(genre) {
  const g = String(genre || (typeof state !== 'undefined' ? state.genre : '') || '').trim();
  return /研报|research|broker|sell-side|equity|report/i.test(g) || g === '投行研报';
}

function rcsIsAi4sGenre(genre) {
  const g = String(genre || (typeof state !== 'undefined' ? state.genre : '') || '').trim();
  return /ai4s|科研|论文|science|nature|neurips|iclr|biorxiv|arxiv/i.test(g) || g === 'AI4S 科研论文';
}

function rcsIsComparativeMode() {
  return typeof state !== 'undefined' && state.trainMode === 'compare';
}

function rcsGetComparativeArc(total) {
  return Number(total) === 3 ? ARC_COMPARE_3 : ARC_COMPARE_5;
}

function rcsGetArc(genre, total) {
  if (rcsIsAi4sGenre(genre)) {
    return Number(total) === 3 ? ARC_AI4S_3 : ARC_AI4S_5;
  }
  const isResearch = rcsIsResearchGenre(genre);
  if (isResearch) {
    return Number(total) === 3 ? ARC_RESEARCH_3 : ARC_RESEARCH_5;
  }
  return Number(total) === 3 ? ARC3 : ARC5;
}

const state = {
  trainMode: 'single', // 'single' | 'compare'
  passage: '',
  passageA: '',
  passageB: '',
  brokerA: '高盛 (Goldman Sachs) · 买入评级',
  brokerB: '摩根士丹利 (Morgan Stanley) · 平配评级',
  compareTarget: '英伟达 (NVIDIA): AI 算力与终端生态预期差',
  readerCompareTab: 'A', // 'A' | 'B' | 'both'
  genre: '投行研报',
  level: '考研英语',
  total: 5,
  rounds: [], // [{ gen, answers:{qid:text}, grade, warnings:[], chats:{qid:[{role,text}]} }]
  finalReport: null,
  busy: false,
};

function arc() {
  if (rcsIsComparativeMode()) {
    return rcsGetComparativeArc(state.total);
  }
  const g = state.genre || (typeof $ === 'function' ? $('#genre')?.value : '') || '投行研报';
  return rcsGetArc(g, state.total);
}

// ---------- 沉浸式阅读器与原生 Web Speech 伴读 ----------

let speechCtrl = null;

function initSpeechController() {
  if (typeof rcsCreateSpeechController !== 'function') return null;
  const container = $('#passageReaderBody');
  speechCtrl = rcsCreateSpeechController(typeof window !== 'undefined' ? window.speechSynthesis : null, {
    accent: $('#ttsVoice')?.value || 'us',
    rate: parseFloat($('#ttsRate')?.value || '1.0'),
    onSentenceStart: (pIdx, sIdx) => {
      if (!container) return;
      container.querySelectorAll('.reader-sentence.is-speaking').forEach((el) => el.classList.remove('is-speaking'));
      const sentEl = container.querySelector(`.reader-sentence[data-p-idx="${pIdx}"][data-s-idx="${sIdx}"]`);
      if (sentEl) {
        sentEl.classList.add('is-speaking');
        sentEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    },
    onSentenceEnd: (pIdx, sIdx) => {
      if (!container) return;
      const sentEl = container.querySelector(`.reader-sentence[data-p-idx="${pIdx}"][data-s-idx="${sIdx}"]`);
      if (sentEl) {
        sentEl.classList.remove('is-speaking');
      }
    },
    onStateChange: (status) => {
      const btnPlay = $('#btnTtsPlay');
      const btnStop = $('#btnTtsStop');
      if (btnPlay && btnStop) {
        if (status === 'playing') {
          btnPlay.textContent = '⏸ 暂停伴读';
          btnPlay.classList.add('btn-accent');
          btnStop.disabled = false;
        } else if (status === 'paused') {
          btnPlay.textContent = '▶ 继续伴读';
          btnPlay.classList.remove('btn-accent');
          btnStop.disabled = false;
        } else {
          btnPlay.textContent = '▶ 伴读全文';
          btnPlay.classList.remove('btn-accent');
          btnStop.disabled = true;
          if (container) {
            container.querySelectorAll('.reader-sentence.is-speaking').forEach((el) => el.classList.remove('is-speaking'));
          }
        }
      }
    },
    onComplete: () => {
      if (container) {
        container.querySelectorAll('.reader-sentence.is-speaking').forEach((el) => el.classList.remove('is-speaking'));
      }
    },
  });
  return speechCtrl;
}

let showVocabHl = false;

function formatSentenceWordsHtml(sentText) {
  return sentText.replace(/([a-zA-Z0-9]+(?:['’\-][a-zA-Z0-9]+)*)/g, (match) => {
    const isVocab = showVocabHl && typeof rcsIsWordInVocab === 'function' && rcsIsWordInVocab(match);
    return `<span class="rw${isVocab ? ' vocab-highlight' : ''}">${esc(match)}</span>`;
  });
}

function updateReaderVocabHighlights() {
  const container = $('#passageReaderBody');
  if (!container) return;
  const words = container.querySelectorAll('.rw');
  words.forEach((wEl) => {
    if (showVocabHl && typeof rcsIsWordInVocab === 'function' && rcsIsWordInVocab(wEl.textContent)) {
      wEl.classList.add('vocab-highlight');
    } else {
      wEl.classList.remove('vocab-highlight');
    }
  });
}

let currentPopoverWord = null;
let currentPopoverSentence = '';

function showWordPopover(rawWord, targetEl, sentence) {
  const popover = $('#wordPopover');
  if (!popover || !rawWord) return;

  const currentRoundGen = state.rounds[state.rounds.length - 1]?.gen || null;
  const info = typeof rcsLookupWord === 'function'
    ? rcsLookupWord(rawWord, currentRoundGen)
    : { word: rawWord, lemma: rawWord, ipa: '', pos: '', cn: '可加入生词本', ctx: '', source: 'fallback' };

  currentPopoverWord = info;
  currentPopoverSentence = sentence || '';

  const wEl = $('#popoverWord');
  const ipaEl = $('#popoverIpa');
  const lemmaEl = $('#popoverLemma');
  const cnEl = $('#popoverCn');
  const ctxEl = $('#popoverCtx');
  const addBtn = $('#popoverBtnAdd');

  if (wEl) wEl.textContent = info.word;
  if (ipaEl) ipaEl.textContent = info.ipa || '';
  if (lemmaEl) {
    if (info.lemma && info.lemma.toLowerCase() !== info.word.toLowerCase()) {
      lemmaEl.hidden = false;
      const span = lemmaEl.querySelector('span');
      if (span) span.textContent = info.lemma;
    } else {
      lemmaEl.hidden = true;
    }
  }
  if (cnEl) cnEl.textContent = `${info.pos ? info.pos + ' ' : ''}${info.cn || '生词跟踪'}`;
  if (ctxEl) {
    if (info.ctx) {
      ctxEl.hidden = false;
      ctxEl.textContent = info.ctx;
    } else {
      ctxEl.hidden = true;
    }
  }

  const inVocab = typeof rcsIsWordInVocab === 'function' && rcsIsWordInVocab(info.word);
  if (addBtn) {
    addBtn.textContent = inVocab ? '✓ 已在生词本' : '+ 存入生词本';
    addBtn.disabled = inVocab;
  }

  const rect = targetEl.getBoundingClientRect();
  popover.hidden = false;

  const popWidth = 280;
  let top = rect.top - 145;
  if (top < 10) {
    top = rect.bottom + 8;
  }
  let left = rect.left + (rect.width / 2) - (popWidth / 2);
  if (left < 10) left = 10;
  if (left + popWidth > window.innerWidth - 10) {
    left = window.innerWidth - popWidth - 10;
  }

  popover.style.top = `${Math.round(top)}px`;
  popover.style.left = `${Math.round(left)}px`;
}

function hideWordPopover() {
  const popover = $('#wordPopover');
  if (popover) popover.hidden = true;
  currentPopoverWord = null;
  currentPopoverSentence = '';
}

let isClozeMode = false;

function renderPassageReader() {
  const view = $('#passageReaderView');
  const inputView = $('#passageInputView');
  const isCompare = rcsIsComparativeMode();

  const hasText = isCompare
    ? Boolean(state.passageA && state.passageA.trim() && state.passageB && state.passageB.trim())
    : Boolean(state.passage && state.passage.trim());

  if (!hasText) {
    if (view) view.hidden = true;
    if (inputView) inputView.hidden = false;
    return;
  }
  if (view) view.hidden = false;
  if (inputView) inputView.hidden = true;

  const gEl = $('#readerGenre'); if (gEl) gEl.textContent = isCompare ? '研报对比' : state.genre;
  const lEl = $('#readerLevel'); if (lEl) lEl.textContent = state.level;
  const trackEl = $('#readerTrackBadge');
  if (trackEl) {
    if (!isCompare && rcsIsAi4sGenre(state.genre)) {
      trackEl.style.display = 'inline-block';
      trackEl.textContent = '🧬 AI4S 专精';
    } else if (!isCompare && rcsIsResearchGenre(state.genre)) {
      trackEl.style.display = 'inline-block';
      trackEl.textContent = '🏢 研报专精';
    } else {
      trackEl.style.display = 'none';
    }
  }
  const compareBadge = $('#readerCompareBadge');
  if (compareBadge) {
    compareBadge.style.display = isCompare ? 'inline-block' : 'none';
  }

  const countW = (t) => (typeof rcsWordCount === 'function' ? rcsWordCount(t) : (t || '').trim().split(/\s+/).filter(Boolean).length);
  const totalWords = isCompare ? (countW(state.passageA) + countW(state.passageB)) : countW(state.passage);
  const wcEl = $('#readerWc'); if (wcEl) wcEl.textContent = isCompare ? `对比共 ${totalWords} 词` : `${totalWords} 词`;

  const tabsEl = $('#readerCompareTabs');
  if (tabsEl) {
    tabsEl.style.display = isCompare ? 'flex' : 'none';
    const labelA = $('#readerTabLabelA');
    const labelB = $('#readerTabLabelB');
    if (labelA) labelA.textContent = (state.brokerA || '研报 A').split(/\s+/)[0];
    if (labelB) labelB.textContent = (state.brokerB || '研报 B').split(/\s+/)[0];
  }

  const container = $('#passageReaderBody');
  if (!container) return;

  function renderParagraphsHtml(text, prefix = '', pOffset = 0) {
    const paragraphs = (text || '').split(/\n\s*\n+/).map((p) => p.trim()).filter(Boolean);
    const userVocabWords = (typeof rcsGetVocabLedger === 'function' ? rcsGetVocabLedger() : []).map((v) => v.word).filter(Boolean);
    return paragraphs.map((para, idx) => {
      let sentHtml = '';
      if (isClozeMode && typeof rcsGenerateClozeTest === 'function') {
        const clozeRes = rcsGenerateClozeTest(para, { level: 1, maxBlanks: 4, vocab: userVocabWords });
        sentHtml = clozeRes.html;
      } else if (typeof rcsSplitSentencesForSpeech === 'function') {
        const sentences = rcsSplitSentencesForSpeech(para);
        sentHtml = sentences.map((s, sIdx) => `<span class="reader-sentence" data-p-idx="${idx + pOffset}" data-s-idx="${sIdx}">${formatSentenceWordsHtml(s)} <button type="button" class="btn-speak-inline btn-shadow-trigger" data-sentence="${esc(s)}" title="口语跟读与发音评测">🎙</button></span>`).join(' ');
      } else {
        sentHtml = formatSentenceWordsHtml(para);
      }
      const marker = prefix ? `¶ ${prefix}-${idx + 1}` : `¶ ${idx + 1}`;
      return `
        <div class="reader-para" data-p="${idx + pOffset}" data-prefix="${prefix}">
          <span class="para-marker">${marker}</span>
          <button type="button" class="btn-para-speech" data-p-idx="${idx + pOffset}" title="朗读此段">🔊</button>
          <span class="para-text">${sentHtml}</span>
        </div>
      `;
    }).join('');
  }

  if (isCompare) {
    const tab = state.readerCompareTab || 'A';
    if (tab === 'A') {
      container.innerHTML = renderParagraphsHtml(state.passageA, 'A', 0);
    } else if (tab === 'B') {
      container.innerHTML = renderParagraphsHtml(state.passageB, 'B', 100);
    } else {
      // dual-panel side-by-side
      container.innerHTML = `
        <div class="reader-dual-body">
          <div class="reader-half-col" id="readerColA">
            <div class="col-label">${esc(state.brokerA || '研报 A')}</div>
            ${renderParagraphsHtml(state.passageA, 'A', 0)}
          </div>
          <div class="reader-half-col" id="readerColB">
            <div class="col-label">${esc(state.brokerB || '研报 B')}</div>
            ${renderParagraphsHtml(state.passageB, 'B', 100)}
          </div>
        </div>
      `;
    }
  } else {
    container.innerHTML = renderParagraphsHtml(state.passage, '', 0);
  }
}

let syncHighlightTimer = null;
function highlightPassageText(targetText) {
  if (!targetText || !targetText.trim()) return;
  const query = targetText.trim();
  const isCompare = rcsIsComparativeMode();

  // 若处于对比模式且目标在未激活的 tab 中，自动切换 tab
  if (isCompare && state.readerCompareTab !== 'both') {
    const inA = typeof rcsLocate === 'function' ? rcsLocate(state.passageA, query).found : (state.passageA || '').includes(query);
    const inB = typeof rcsLocate === 'function' ? rcsLocate(state.passageB, query).found : (state.passageB || '').includes(query);
    if (!inA && inB && state.readerCompareTab === 'A') {
      state.readerCompareTab = 'B';
      $('#tabReaderA')?.classList.remove('is-active');
      $('#tabReaderB')?.classList.add('is-active');
      renderPassageReader();
    } else if (inA && !inB && state.readerCompareTab === 'B') {
      state.readerCompareTab = 'A';
      $('#tabReaderB')?.classList.remove('is-active');
      $('#tabReaderA')?.classList.add('is-active');
      renderPassageReader();
    }
  }

  const container = $('#passageReaderBody');
  if (!container) return;

  if ($('#passageReaderView')?.hidden) {
    $('#passageInputView').hidden = true;
    $('#passageReaderView').hidden = false;
  }

  const cleanQ = query.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const paras = container.querySelectorAll('.reader-para');
  let matchedEl = null;

  // 优先精确匹配具体句子
  const sentences = container.querySelectorAll('.reader-sentence');
  for (const s of sentences) {
    const text = s.textContent || '';
    const cleanS = text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (cleanS.includes(cleanQ) || (cleanQ.length > 20 && cleanS.includes(cleanQ.slice(0, 30)))) {
      matchedEl = s;
      break;
    }
  }

  // 其次匹配所属段落
  if (!matchedEl) {
    paras.forEach((p) => {
      const text = p.querySelector('.para-text')?.textContent || '';
      const cleanP = text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      if (cleanP.includes(cleanQ) || (cleanQ.length > 20 && cleanP.includes(cleanQ.slice(0, 30)))) {
        matchedEl = p;
      }
    });
  }

  if (!matchedEl && paras.length > 0) matchedEl = paras[0];

  if (matchedEl) {
    clearTimeout(syncHighlightTimer);
    container.querySelectorAll('.sync-highlight').forEach((m) => {
      m.classList.remove('sync-highlight');
    });

    matchedEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    matchedEl.classList.add('sync-highlight');
    syncHighlightTimer = setTimeout(() => {
      matchedEl.classList.remove('sync-highlight');
    }, 3500);
  }
}

function renderArcTracker() {
  const bar = $('#arcTrackerBar');
  const container = $('#arcSteps');
  if (!bar || !container) return;

  if (!state.rounds.length) {
    bar.hidden = true;
    return;
  }
  bar.hidden = false;

  const arcDefs = arc();
  const currentIdx = state.rounds.length - 1;

  container.innerHTML = arcDefs.map((def, idx) => {
    const r = state.rounds[idx];
    const isDone = r && r.grade;
    const isActive = idx === currentIdx && !isDone;
    let cls = '';
    let scoreHtml = '';
    if (isDone) {
      cls = 'is-done';
      scoreHtml = `<span class="step-score">${r.grade.overall_score}分</span>`;
    } else if (isActive) {
      cls = 'is-active';
    }

    return `
      <div class="arc-step ${cls}" data-step="${idx}">
        <span class="step-idx">${isDone ? '✓' : idx + 1}</span>
        <span class="step-name">${esc(def.focus)}</span>
        ${scoreHtml}
      </div>
    `;
  }).join('');
}

// ---------- 基础 ----------

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function setStatus(msg, kind = 'info') {
  const el = $('#status');
  el.textContent = msg;
  el.dataset.kind = kind;
}

let timerId = null;
function startTimer(label) {
  const t0 = Date.now();
  stopTimer();
  timerId = setInterval(() => {
    setStatus(`${label}… ${Math.round((Date.now() - t0) / 1000)}s`, 'busy');
  }, 1000);
}
function stopTimer() {
  if (timerId) { clearInterval(timerId); timerId = null; }
}

function settings() {
  try { return JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'); } catch { return {}; }
}

function extractJson(text) {
  let t = String(text).trim();
  t = t.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('返回内容里找不到 JSON 对象');
  return JSON.parse(t.slice(start, end + 1));
}

// json=false 时返回纯文本（追问用），否则解析为 JSON 对象
async function callLLM(messages, { json = true } = {}) {
  const s = settings();
  if (!s.apiKey) throw new Error('未配置 API key：点右上角「⚙ 设置」填入（与制卡工坊共用一份）');
  const payload = {
    model: s.model || 'deepseek-v4-flash',
    messages,
    temperature: 0.4,
    max_tokens: 8000, // 一轮题目或一次批改，比制卡短得多
    stream: false,
  };
  if (json) payload.response_format = { type: 'json_object' };
  const resp = await fetch('/api/generate', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ apiKey: s.apiKey, baseUrl: s.baseUrl || 'https://api.deepseek.com', payload }),
  });
  const raw = await resp.text();
  let data;
  try { data = JSON.parse(raw); } catch { throw new Error('服务返回非 JSON：' + raw.slice(0, 200)); }
  if (!resp.ok) throw new Error(data.error?.message || data.error || `API 错误（HTTP ${resp.status}）`);
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error('API 返回为空');
  if (data.choices?.[0]?.finish_reason === 'length') throw new Error('输出被截断，请缩短选段或减少轮数');
  return json ? extractJson(content) : String(content).trim();
}

// ---------- 进度持久化 ----------

function saveTrain() {
  try {
    localStorage.setItem(TRAIN_KEY, JSON.stringify({
      trainMode: state.trainMode,
      passage: state.passage,
      passageA: state.passageA,
      passageB: state.passageB,
      brokerA: state.brokerA,
      brokerB: state.brokerB,
      compareTarget: state.compareTarget,
      genre: state.genre,
      level: state.level,
      total: state.total,
      rounds: state.rounds,
      finalReport: state.finalReport,
      savedAt: new Date().toISOString(),
    }));
    try {
      const todayStr = new Date().toISOString().slice(0, 10);
      const sessions = JSON.parse(localStorage.getItem('rcs.train.sessions.v1') || '[]');
      if (Array.isArray(sessions) && !sessions.includes(todayStr)) {
        sessions.push(todayStr);
        localStorage.setItem('rcs.train.sessions.v1', JSON.stringify(sessions));
      }
    } catch (_) {}
    $('#draftInfo').textContent = `进度已保存 ${new Date().toLocaleTimeString('zh-CN')}`;
  } catch (e) {
    $('#draftInfo').textContent = '进度保存失败：' + e.message;
  }
}

function resumeTrain() {
  let d = null;
  try { d = JSON.parse(localStorage.getItem(TRAIN_KEY) || 'null'); } catch { /* ignore */ }
  if (!d || (!d.passage && (!d.passageA || !d.passageB)) || !Array.isArray(d.rounds) || !d.rounds.length) return false;
  Object.assign(state, {
    trainMode: d.trainMode || 'single',
    passage: d.passage || '',
    passageA: d.passageA || '',
    passageB: d.passageB || '',
    brokerA: d.brokerA || '机构 A',
    brokerB: d.brokerB || '机构 B',
    compareTarget: d.compareTarget || '',
    genre: d.genre,
    level: d.level,
    total: d.total,
    rounds: d.rounds,
    finalReport: d.finalReport || null,
  });
  state.rounds.forEach((r) => { if (!r.chats) r.chats = {}; });
  if (state.trainMode === 'compare') {
    $('#tabModeCompare')?.classList.add('is-active');
    $('#tabModeSingle')?.classList.remove('is-active');
    const sBox = $('#singlePassageBox'); if (sBox) sBox.hidden = true;
    const cBox = $('#comparePassageBox'); if (cBox) cBox.hidden = false;
    const pA = $('#passageA'); if (pA) pA.value = state.passageA;
    const pB = $('#passageB'); if (pB) pB.value = state.passageB;
    const bA = $('#brokerA'); if (bA) bA.value = state.brokerA;
    const bB = $('#brokerB'); if (bB) bB.value = state.brokerB;
    const ct = $('#compareTarget'); if (ct) ct.value = state.compareTarget;
    updateCompareWordCounts();
  } else {
    $('#tabModeSingle')?.classList.add('is-active');
    $('#tabModeCompare')?.classList.remove('is-active');
    const sBox = $('#singlePassageBox'); if (sBox) sBox.hidden = false;
    const cBox = $('#comparePassageBox'); if (cBox) cBox.hidden = true;
    const p = $('#passage'); if (p) p.value = state.passage;
    updatePassageWordCount();
  }
  $('#genre').value = state.genre;
  $('#tlevel').value = state.level;
  $('#totalRounds').value = String(state.total);
  $('#trainEmpty').style.display = 'none';
  renderPassageReader();
  renderArcTracker();
  updateArcDisplay();
  state.rounds.forEach((_, i) => appendRoundCard(i));
  renderSummaryIfDone();
  updateExportBtn();
  setStatus(`已恢复上次训练（${d.savedAt ? new Date(d.savedAt).toLocaleString('zh-CN') : '未知时间'}）`, 'ok');
  return true;
}

// ---------- Prompt ----------

function arcText() {
  return arc().map((a, i) => `第${i + 1}轮 ${a.focus}：${a.desc}`).join('\n');
}

// 已批改轮次的错题明细：让下一轮能点名追打具体错误，而不是只看一句总结
function weaknessDetail() {
  const graded = state.rounds.filter((r) => r.grade);
  if (!graded.length) return '';
  const lines = [];
  graded.forEach((r, i) => {
    (r.grade.items || []).forEach((it) => {
      if (it.verdict === 'correct') return;
      const q = r.gen.questions.find((x) => x.id === it.id);
      if (!q) return;
      lines.push(`- 第${i + 1}轮题「${String(q.prompt_cn).slice(0, 60)}」学员答「${String(r.answers[it.id] || '（未作答）').slice(0, 80)}」`
        + `判定 ${it.verdict}。要点：${String(it.feedback_cn || '').slice(0, 120)}`);
    });
  });
  return lines.length ? `\n【历史错题明细（出题时应针对性追打）】\n${lines.slice(-10).join('\n')}` : '';
}

function historyText() {
  const done = state.rounds.filter((r) => r.grade);
  if (!done.length) return '（这是第一轮，尚无历史）';
  return done.map((r, i) =>
    `第${i + 1}轮「${r.gen.title}」${r.grade.overall_score}/100。${String(r.grade.summary_cn || '').slice(0, 140)}`).join('\n');
}

function rcsBuildComparativePromptRules(roundNo, total) {
  const is3 = Number(total) === 3;
  if (is3) {
    if (roundNo === 1) {
      return `【本轮重点：第 1 轮 核心评级与共识基准 (Rating & Consensus Anchor)】
- 考察核心：两家机构针对标的资产的评级立场、目标价及相对于市场普遍预期（consensus）的预期差（variant view）偏离方向。
- 机构对比要求：明确辨析机构 A 与机构 B 谁更激进乐观、谁更保守谨慎，以及各自依托的核心基准论点。
- 出题建议：出 1-2 道 choice 题考察两家机构预期差偏离方向与核心论点对立点，1 道关键金融术语释义题。`;
    }
    if (roundNo === 2) {
      return `【本轮重点：第 2 轮 认识论对冲与传导对决 (Hedging & Transmission Clash)】
- 考察核心：对比两家机构的认识论审慎语气强弱（如 GS 的 "we are confident" vs MS 的 "remain cautious pending visibility"）与前提约束从句；剖析两家机构商业动能向财务估值的传导假设分野。
- 出题建议：出 1 道 choice 题考察对冲语气温差与情景约束边界，1 道 open/choice 题考察两家机构在业绩传导链条上的关键假设分歧。`;
    }
    return `【本轮重点：第 3 轮 买方视角决策与横向综合输出 (Buy-side Synthesis & Comparative Note)】
- 考察核心：买方投资经理视角的横向综合权衡与跨机构决策备忘录。
- 出题要求：
  - 题 1 (open)：用中文客观复述两家机构的核心分歧点（驱动逻辑差异 + 关键不确定性边界），并阐明买方视角的关键决策权衡。
  - 题 2 (open)：撰写 40-60 词 Institutional Comparative Memo 风格的英文执行摘要，要求严格调用两家机构的关键词汇与对冲表达。`;
  }

  // 5 轮模式
  if (roundNo === 1) {
    return `【本轮重点：第 1 轮 核心评级与共识基准 (Rating & Consensus Anchor)】
- 考察核心：识别两家机构对标的资产的评级、目标价与对市场共识（consensus）的预期差（variant view）偏离方向（A 看多 vs B 谨慎）。
- 机构对比要求：对比两家机构给出的核心投资主题（investment thesis），谁在主张超额收益（alpha / rerating），谁在强调行业基准限制（beta / bounded multiple）。
- 出题建议：出 1-2 道 choice 题考察学员对两家机构评级动因及相对市场共识偏离点的识别，1 道术语释义题。`;
  }
  if (roundNo === 2) {
    return `【本轮重点：第 2 轮 认识论对冲与确信度温差 (Hedging Nuance & Conviction Gap)】
- 考察核心：剖析两家机构在语用语气、情景分析（base case vs bull/bear case）与约束条件从句上的审慎度温差（conviction gap）。
- 机构对比要求：识别一家机构在强调用词（conviction, clear runway, catalyst）时，另一家机构如何使用认识论对冲（contingent upon, barring unexpected slowdown, visibility remains muted）进行制衡。
- 出题建议：出 1-2 道 choice 题考察两家机构措辞强弱梯度的微妙差异，设置「把机构 B 的防御性从句误读为全面看空」等典型思维陷阱。`;
  }
  if (roundNo === 3) {
    return `【本轮重点：第 3 轮 关键假设与风险防御对决 (Assumption Clash & Downside Defense)】
- 考察核心：剖析两家机构在核心商业变量（如 ASP 价格预期、毛利率杠杆、供应链交付、地缘/监管阻力、终端资本开支持续性）上的假设冲突与防御性让步（despite / that said / while acknowledging）。
- 出题建议：考察学员能否精准定位两家机构在哪个具体变量假设上产生决裂，以及各自如何防守下行风险。`;
  }
  if (roundNo === 4) {
    return `【本轮重点：第 4 轮 估值模型与传导逻辑分野 (Valuation Transmission & Multiple Divergence)】
- 考察核心：对比两家机构由业务运营动能到财务报表（revenue, margin, free cash flow）再到估值倍数（P/E, EV/EBITDA, DCF WACC）的因果传导分歧。
- 出题建议：出 1 道 choice 或 open 题考察学员能否理清两家机构目标价差距的财务来源（是盈利预测 EPS 差异，还是估值乘数 Multiple 扩张/压缩差异）。`;
  }
  return `【本轮重点：第 5 轮 买方视角决策与横向综合输出 (Buy-side Synthesis & Comparative Note)】
- 考察核心：买方投资委员会视角（Buy-side Investment Committee）的横向权衡复述与高密度英文比较备忘录。
- 出题要求：
  - 题 1 (open)：中文复述两家机构最根本的预期差决裂点，并指出各自论述中的盲区或过度乐观/悲观之处。
  - 题 2 (open)：撰写 40-60 词的高密度 Institutional Comparative Memo 风格英文执行摘要，要求融合机构 A 与机构 B 的核心术语并保持高阶买方平衡对冲风格。`;
}

function rcsBuildResearchPromptRules(roundNo, total) {
  const is3 = Number(total) === 3;
  if (is3) {
    if (roundNo === 1) {
      return `【本轮重点：第 1 轮 预期差与核心论点 (Variant View & Core Thesis)】
- 考察核心：分析师的核心观点与市场共识（consensus）相比有何预期差或认知修正？评级（Overweight/Neutral/Underweight）与目标价判断的底层驱动力是什么？
- 出题建议：出 1-2 道辨析预期差与驱动因子的 choice 题（设置「混淆市场共识与标的独有预期差」等专业陷阱），1 道重点研报术语释义题。`;
    }
    if (roundNo === 2) {
      return `【本轮重点：第 2 轮 认识论对冲与因果链 (Epistemic Hedging & Transmission)】
- 考察核心：分析师的立场审慎度（cannot rule out < expect < be confident）、情景边界划分（base case vs bull/bear case）及业务动能向财务估值的传导因果。
- 出题建议：出 1 道 choice 题考察对冲语气与条件限定从句（如 contingent upon, barring downturn），1 道 translate/open 题考察宏观/运营催化剂向估值乘数的传导逻辑。`;
    }
    return `【本轮重点：第 3 轮 投行式论述输出 (Institutional Synthesis)】
- 考察核心：综合复述核心投资逻辑与高密度投行 Morning Note 摘要撰写。
- 出题建议：1 道中文复述题（按「核心论据 → 对冲限定 → 最终估值结论」复述）；1 道 30-50 词英文摘要题（要求严谨调用原文核心术语与审慎对冲表达）。`;
  }

  // 5 轮模式
  if (roundNo === 1) {
    return `【本轮重点：第 1 轮 预期差与核心论点 (Variant View & Core Thesis)】
- 考察核心：分析师的核心论点（investment thesis）到底反驳或修正了市场什么样的共识（consensus）？支撑超配/低配或目标价调升的核心催化剂（catalysts）是什么？
- 出题建议：出 1-2 道 choice 题考察学员对 variant view 与主要论点驱动因子的辨析，设置「混淆行业 beta 与公司独有 alpha」、「将历史存量当未来增量」等干扰项；1 道核心术语释义题（如 rerating, headroom, unit economics）。`;
  }
  if (roundNo === 2) {
    return `【本轮重点：第 2 轮 认识论对冲与机构立场 (Epistemic Hedging & Stance)】
- 考察核心：剖析分析师确信度梯度（cannot rule out < see scope for < expect < be confident），区分 base case (基准情景) 与 bull/bear case (乐观/悲观压力测试)，识别带有前提约束的从句（如 contingent upon, subject to, barring unexpected ...）。
- 出题建议：至少出 1 道 choice 题考察情景边界划分或语气强弱档位，设置「将悲观压力测试误当基准结论」或「忽略前提约束直接得出绝对化推论」的陷阱。`;
  }
  if (roundNo === 3) {
    return `【本轮重点：第 3 轮 风险边界与让步防守 (Caveats, Downside & Concession)】
- 考察核心：分析师的让步转折结构（despite, that said, notwithstanding, while acknowledging）与核心下行风险（downside risks, overhangs, headwinds）。
- 出题建议：考察学员能否区分分析师是在做「防御性让步（defensive concession）」还是在「推翻核心观点」，避免把局部短期扰动误读为长期估值逻辑破裂。`;
  }
  if (roundNo === 4) {
    return `【本轮重点：第 4 轮 估值传导与商业因果链 (Financial Transmission & Logic)】
- 考察核心：业务运营动能（如 pricing power, capex cycle, product mix）如何传导至财务报表表现（margin, cash flow），再如何映射到估值乘数（P/E, EV/EBITDA, WACC, DCF）。
- 出题建议：至少出 1 道因果链还原题（open 或 choice），设置「因果倒置（把估值提升当成利润改善原因）」或「偷换财务概念」的干扰项。`;
  }
  return `【本轮重点：第 5 轮 投行式论述输出 (Institutional Synthesis)】
- 考察核心：投资逻辑严密复述与机构 Morning Note 风格英文执行摘要撰写。
- 出题要求：
  - 题 1 (open)：中文复述分析师的完整投资逻辑链条（核心催化剂 + 传导路径 + 对冲限定 + 最终结论）。
  - 题 2 (open)：撰写 30-50 词的高密度机构 Morning Note 风格英文执行摘要，要求必须调用原文的核心术语（如 rerating, headroom, visibility 等）并保持专业的审慎对冲风格。`;
}

function rcsBuildAi4sPromptRules(roundNo, total) {
  const is3 = Number(total) === 3;
  if (is3) {
    if (roundNo === 1) {
      return `【本轮重点：第 1 轮 研究范式与核心突破 (Paradigm Shift & Core Contribution)】
- 考察核心：作者试图解决什么底层科学瓶颈（scientific bottleneck）？相对已有基线（SOTA / baselines）的核心范式跃迁（paradigm shift）是什么？
- 出题建议：出 1-2 道辨析核心科学问题与方法论贡献的 choice 题（设置「混淆已有方法局限与本文创新点」等学术陷阱），1 道核心 AI4S 术语释义题。`;
    }
    if (roundNo === 2) {
      return `【本轮重点：第 2 轮 科学先验机制与实验归因 (Inductive Bias & Ablation Logic)】
- 考察核心：模型如何引入物理/生物先验约束（如 SE(3)-equivariance, conservation laws, energy landscape）？消融实验（ablation study）与泛化结果证明了什么因果归因？作者对局限性做了何种审慎限定？
- 出题建议：出 1 道 choice 题考察先验约束或消融归因逻辑，1 道 translate/open 题考察带认识论对冲的实验结论或局限性长难句。`;
    }
    return `【本轮重点：第 3 轮 顶刊审稿视角复述与摘要输出 (Peer-Review Synthesis & Abstract)】
- 考察核心：顶刊审稿人（Nature / Science / ICLR Reviewer）视角的闭环复述与高密度英文审稿总结。
- 出题建议：1 道中文复述题（按「科学瓶颈 → 先验机制 → 实验归因 → 局限边界」复述）；1 道 35-55 词顶刊 Peer-Review Summary 风格英文摘要题（要求调用原文学术表达与审慎措辞）。`;
  }

  // 5 轮模式
  if (roundNo === 1) {
    return `【本轮重点：第 1 轮 研究范式与核心突破 (Paradigm Shift & Core Contribution)】
- 考察核心：论文旨在攻克哪个长期存在的科学计算或实验瓶颈（bottleneck）？其方法论与传统物理模拟（如 DFT / MD）或传统深度学习基线相比有何本质突破？
- 出题建议：出 1-2 道 choice 题考察科学问题界定与核心贡献，设置「把前人基线工作误判为本文贡献」等干扰项；1 道核心学术词汇释义题。`;
  }
  if (roundNo === 2) {
    return `【本轮重点：第 2 轮 模型架构与物理/生物先验约束 (Architecture & Inductive Bias)】
- 考察核心：剖析作者如何将科学领域的硬约束或归纳偏置（inductive bias，如旋转平移等变性 equivariance、热力学守恒、序列-结构共演化）编码进网络表征中。
- 出题建议：至少出 1 道考察架构机制与科学先验对应关系的题目，检验学员是否真正读懂机制描述句而非仅看懂表面词汇。`;
  }
  if (roundNo === 3) {
    return `【本轮重点：第 3 轮 实验设计与消融因果链 (Ablation Logic & Empirical Rigor)】
- 考察核心：基准测试（benchmark metrics）、零样本/分布外泛化（zero-shot / OOD generalization）与消融实验（ablation study）如何证明性能增益来自所提出的机制而非单纯算力/参数堆叠。
- 出题建议：考察学员还原「移除模块 X → 指标 Y 退化 → 证明机制 Z 必要性」的科学归因链条。`;
  }
  if (roundNo === 4) {
    return `【本轮重点：第 4 轮 认识论审慎与局限性边界 (Epistemic Hedging & Limitations)】
- 考察核心：辨析作者对实验结论的认识论对冲（remains to be validated, suggests plausible mechanism, contingent upon high-quality crystal structures）与方法局限边界（scaling overhead, in vitro / in vivo gap）。
- 出题建议：设置「将体外/计算机模拟结论（in silico）过度外推为临床/真实物理定论」的典型科研阅读陷阱。`;
  }
  return `【本轮重点：第 5 轮 顶刊审稿视角复述与摘要输出 (Peer-Review Synthesis & Abstract)】
- 考察核心：科学论证全链条复述与 Nature / ICLR 审稿人风格英文总结撰写。
- 出题要求：
  - 题 1 (open)：中文完整复述论文的科学逻辑闭环（核心瓶颈 + 先验架构机制 + 归因验证 + 边界局限）。
  - 题 2 (open)：撰写 35-55 词的 Peer-Review Executive Summary 风格英文摘要，要求严谨调用原文学术术语并保持客观审慎的科学评价口吻。`;
}

function roundGenMessages(roundNo, regenNote) {
  const isCompare = rcsIsComparativeMode();
  const isAi4s = rcsIsAi4sGenre(state.genre);
  const isResearch = rcsIsResearchGenre(state.genre);

  let sys;
  if (isCompare) {
    sys = `你是一位精通华尔街外资投行（如高盛、摩根士丹利、摩根大通、瑞银等）研报宏观与个股对比研究、以及买方投资决策分析的资深英语精读教练。
当前训练模式：【多篇研报宏观对比模式（Comparative Reading）】。
研究标的：${state.compareTarget || '重点关注标的'}。
机构 A：${state.brokerA}。
机构 B：${state.brokerB}。
学员定位：${state.level}。材料类型：${state.genre}。

研报对比精读特征：剖析两家机构的“预期差分歧”（Variant View Divergence）、认识论确信度温差（Conviction Gap）、底层关键假设冲突（Assumption Clash）以及估值传导分野。

训练弧线（共 ${state.total} 轮，本次生成第 ${roundNo} 轮）：
${arcText()}

${rcsBuildComparativePromptRules(roundNo, state.total)}

出题规范：
1. 涉及引文时必须指明出处机构（例如：机构 A 或机构 B），且引文（excerpt / text_en）必须逐字来自机构 A 或机构 B 的选段，禁止跨段篡改、拼接或改写。
2. 每轮 3-6 题。题型：open（中文自由作答）、choice（单选，3-4 个选项，以 A. B. C. 开头）、translate（翻译）。
3. 题目设计重点：紧扣两家机构的「预期差、语气温差、假设分歧与估值传导」，设置具有买方实战鉴别度的干扰项（如颠倒两家立场、混淆机构 A 的乐观驱动与机构 B 的审慎边界、将机构 B 的基准情景误判为极限悲观等）。
4. background_notes：解释读懂两篇选段必需的投行黑话、缩写与行业特定语境，注明机构背景，不得剧透答案。
5. intro_cn：本轮对比目标与作答要求，口吻像资深买方研究总监（Buy-side CIO/Director），敏锐、直接、富有洞见。
6. 有历史错题明细时，针对性检验薄弱维度。
7. 最后一轮（第 ${state.total} 轮）是综合输出：包含一道中文买方横向权衡复述题和一道 40-60 词机构比较备忘录（Comparative Memo）风格的高密度英文摘要题。
8. 严格输出 JSON（不要 markdown 代码块）：
{"title":"本轮标题","skill_focus":"技能焦点","intro_cn":"...","excerpt":"选段或空字符串","background_notes":["..."],"questions":[{"id":"q1","type":"open|choice|translate","prompt_cn":"题目要求","text_en":"引用的原句（必须逐字来自选段 A 或 B；open 题可省略）","options":["A. ...","B. ..."]}]}`;
  } else if (isAi4s) {
    sys = `你是一位精通 Nature / Science / Cell 子刊与 NeurIPS / ICLR / ICML 顶会 AI for Science (AI4S) 科研论文精读与审稿分析的资深学术英语教练。学员定位：${state.level}。材料类型：${state.genre}。

AI4S 科研论文语言特征：高度凝练的科学问题界定、物理/生物归纳偏置（inductive bias）向深度架构的映射、严密的消融实验归因链（ablation & causal attribution）、以及对分布外泛化与湿实验边界的认识论审慎（epistemic hedging）。

训练弧线（共 ${state.total} 轮，本次生成第 ${roundNo} 轮）：
${arcText()}

${rcsBuildAi4sPromptRules(roundNo, state.total)}

出题规范：
1. excerpt 必须是学员原文中逐字连续的片段，禁止改写、删节、拼接标点。
2. 每轮 3-6 题。题型只有三种：open（用中文自由作答）、choice（单选，3-4 个选项，选项以 A. B. C. 开头）、translate（把 text_en 翻译成自然准确的学术中文）。
3. 选项陷阱设计：choice 题必须设置具有顶刊审稿鉴别度的干扰项（如：混淆传统基线瓶颈与本文方法论突破、将相关性误读为消融验证的因果必然性、将计算机模拟结论 in silico 过度外推为湿实验定论）。
4. background_notes：解释读懂选段必需的 AI4S 学科术语与缩写（如 SE(3)-equivariance、pLDDT、ab initio、zero-shot generalization），每条一行，不得剧透答案。
5. intro_cn：本轮目标与作答要求，口吻像严谨的顶刊 Senior Area Chair / 课题组 PI，敏锐、扎实、直击科学逻辑本质。
6. 有历史错题明细时，本轮必须至少出 1 题针对其中的错误类型。
7. 最后一轮（第 ${state.total} 轮）是输出任务：包含一道中文科学闭环复述题和一道 35-55 词顶刊 Peer-Review Summary 风格的英文摘要题。
8. 严格输出 JSON（不要 markdown 代码块）：
{"title":"本轮标题","skill_focus":"技能焦点","intro_cn":"...","excerpt":"原文连续片段或空字符串","background_notes":["..."],"questions":[{"id":"q1","type":"open|choice|translate","prompt_cn":"题目要求","text_en":"涉及的原句（逐字来自原文；open 题可省略）","options":["A. ...","B. ..."]}]}`;
  } else if (isResearch) {
    sys = `你是一位精通华尔街外资投行（高盛、摩根士丹利、摩根大通、瑞银等）卖方研报（Sell-side Research）与买方投资研究的资深英语精读教练。学员定位：${state.level}。材料类型：${state.genre}。

研报语言特征：高信息密度、精密的认识论对冲（epistemic hedging）、严密的商业到财务估值传导链、以及针对市场共识的预期差（variant view）。

训练弧线（共 ${state.total} 轮，本次生成第 ${roundNo} 轮）：
${arcText()}

${rcsBuildResearchPromptRules(roundNo, state.total)}

出题规范：
1. excerpt 必须是学员原文中逐字连续的片段，禁止改写、删节、拼接标点。第一轮选承载核心论点的完整段落（80-160 词）；后续轮选与本轮技能最相关的部分，可以为空字符串（题目里用 text_en 给出具体句子，同样必须逐字来自原文）。
2. 每轮 3-6 题。题型只有三种：open（用中文自由作答）、choice（单选，3-4 个选项，选项以 A. B. C. 开头）、translate（把 text_en 翻译成自然中文）。
3. 选项陷阱设计：choice 题必须设置具有投行研究专业鉴别度的干扰项（如：混淆基准预测与悲观压力测试、忽略前提限定从句导致绝对化推论、颠倒商业动能与估值倍数的因果链、普通生活词义与金融专业语境望文生义）。
4. background_notes：解释读懂选段必需的投行黑话、缩写与公司特定语境（如 1H26=2026上半年、rerating=估值重估、WACC=加权平均资本成本），每条一行，但不得剧透任何题目的答案。
5. intro_cn：本轮目标与作答要求（第一轮建议限时阅读），口吻像资深研究总监，直接、敏锐、专业。
6. 有历史错题明细时，本轮必须至少出 1 题直接针对其中的错误类型（同类词汇混淆、同类语气误判、同类因果颠倒），并在 intro_cn 里点明"上轮你在 X 上失分，本轮重点检验"。
7. 最后一轮（第 ${state.total} 轮）是输出任务：至少包含一道中文复述题（还原投资逻辑推导链）和一道 30-50 词机构 Morning Note 风格的英文执行摘要题（要求严谨使用原文关键术语与对冲表达）。
8. 严格输出 JSON（不要 markdown 代码块）：
{"title":"本轮标题","skill_focus":"技能焦点","intro_cn":"...","excerpt":"原文连续片段或空字符串","background_notes":["..."],"questions":[{"id":"q1","type":"open|choice|translate","prompt_cn":"题目要求","text_en":"涉及的原句（逐字来自原文；open 题可省略）","options":["A. ...","B. ..."]}]}`;
  } else {
    sys = `你是一位严谨的英语精读教练，为一名中国学员做逐轮精读训练。学员定位：${state.level}。材料类型：${state.genre}。

训练弧线（共 ${state.total} 轮，本次生成第 ${roundNo} 轮）：
${arcText()}

出题规范：
1. excerpt 必须是学员原文中逐字连续的片段，禁止改写、删节、拼接标点。第一轮选承载核心论点的完整段落（80-160 词）；后续轮选与本轮技能最相关的部分，可以为空字符串（题目里用 text_en 给出具体句子，同样必须逐字来自原文）。
2. 每轮 3-6 题。题型只有三种：open（用中文自由作答）、choice（单选，3-4 个选项，选项以 A. B. C. 开头）、translate（把 text_en 翻译成自然中文）。
3. background_notes：解释读懂选段必需的黑话与缩写（如 1H26=2026上半年、此语境里 landlords 指收租型上市公司），每条一行，但不得剧透任何题目的答案。
4. intro_cn：本轮目标与作答要求（第一轮建议限时阅读），口吻像高水平教练，直接、不客套、不用感叹号堆热情。
5. 有历史错题明细时，本轮必须至少出 1 题直接针对其中的错误类型（同类词汇混淆、同类语气误判、同类因果颠倒），并在 intro_cn 里点明"上轮你在 X 上失分，本轮重点检验"。
6. 最后一轮（第 ${state.total} 轮）是输出任务：至少包含一道中文复述题和一道 30-50 词英文摘要题（要求使用原文的关键表达）。
7. 严格输出 JSON（不要 markdown 代码块）：
{"title":"本轮标题","skill_focus":"技能焦点","intro_cn":"...","excerpt":"原文连续片段或空字符串","background_notes":["..."],"questions":[{"id":"q1","type":"open|choice|translate","prompt_cn":"题目要求","text_en":"涉及的原句（逐字来自原文；open 题可省略）","options":["A. ...","B. ..."]}]}`;
  }

  let user;
  if (isCompare) {
    user = `【研究标的】${state.compareTarget || '重点关注标的'}\n\n`
      + `【机构 A 选段（${state.brokerA}）】\n${state.passageA}\n\n`
      + `【机构 B 选段（${state.brokerB}）】\n${state.passageB}\n\n`
      + `【历史表现】\n${historyText()}${weaknessDetail()}`
      + (regenNote ? `\n\n【换题要求】学员对上一套题不满意（${regenNote}），请换一个对比切入角度重新出题，不要重复上一套题目。` : '')
      + `\n\n请生成第 ${roundNo} 轮对比精读题。`;
  } else {
    user = `【学员粘贴的英文原文】\n${state.passage}\n\n【历史表现】\n${historyText()}${weaknessDetail()}`
      + (regenNote ? `\n\n【换题要求】学员对上一套题不满意（${regenNote}），请换一个切入角度重新出题，不要重复上一套的题目。` : '')
      + `\n\n请生成第 ${roundNo} 轮。`;
  }
  return [{ role: 'system', content: sys }, { role: 'user', content: user }];
}

function gradeMessages(round) {
  const isCompare = rcsIsComparativeMode();
  const isAi4s = rcsIsAi4sGenre(state.genre);
  const isResearch = rcsIsResearchGenre(state.genre);
  const qa = round.gen.questions.map((q) => {
    const a = round.answers[q.id];
    return `题 ${q.id}（${q.type}）：${q.prompt_cn}`
      + (q.text_en ? `\n涉及原句：${q.text_en}` : '')
      + (q.options && q.options.length ? `\n选项：${q.options.join(' ')}` : '')
      + `\n学员回答：${a && a.trim() ? a.trim() : '（未作答）'}`;
  }).join('\n\n');

  let sys;
  if (isCompare) {
    sys = `你是一位精通华尔街外资投行研报横向对比与买方投资研究的严谨精读教练，正在批改学员在【多篇研报宏观对比模式】下的精读作答。
研究标的：${state.compareTarget || '重点关注标的'}。
机构 A：${state.brokerA}。
机构 B：${state.brokerB}。
学员定位：${state.level}。

批改规范：
1. 逐项批改。verdict 只能是 correct / partial / wrong，按理解深度和对比辨析能力评判，未作答记 wrong。
2. feedback_cn 必须做到：
   - 明确指出学员是否准确把握了两家机构的分歧本质；
   - 引用机构 A 或机构 B 的原文原句作为纠错依据；
   - 确信度温差审查：若学员混淆了机构 A 的激进断言与机构 B 的审慎限定（如把 B 的风险对冲误读为全面否定），必须点明其“确信度温差辨析失准”；
   - 假设与估值传导审查：若学员混淆了两家在价格、毛利或估值倍数上的关键假设，明确指出两家机构的分歧源头；
   - 术语与买方视角提炼：纠正金融词汇误区，并补足买方投资决策维度的洞见。
3. 语气专业、敏锐、直接。model_answer_cn 给出凝练精准的参考对比答案。
4. overall_score 为 0-100 整数。summary_cn 总结本轮对比分析强项与盲点。focus_next_cn 说明下一轮对比侧重点。
5. 严格输出 JSON（不要 markdown 代码块）：
{"items":[{"id":"q1","verdict":"correct|partial|wrong","feedback_cn":"...","model_answer_cn":"..."}],"overall_score":75,"summary_cn":"...","focus_next_cn":"..."}`;
  } else if (isAi4s) {
    sys = `你是一位精通 Nature / Science 子刊与 AI4S 顶会审稿标准的严谨学术精读教练，正在批改学员的 AI4S 科研论文精读作业。学员定位：${state.level}。

批改规范：
1. 逐项批改。verdict 只能是 correct / partial / wrong，按科学机制理解深度评判，未作答记 wrong。
2. feedback_cn 必须做到：
   - 指出对在哪、错在哪，纠错时必须引用原文原句做证据；
   - AI4S 学科术语纠偏：遇到交叉学科词汇指出精准学术译法与常见误区（如 inductive bias 译为归纳偏置、equivariance 译为等变性而非不变性 invariance、ablation 译为消融实验、in silico 译为计算机模拟）；
   - 科学审慎边界审查：若学员忽略作者的适用边界或实验限定词而作过度外推，必须点明其“突破科学审慎边界”；
   - 归因逻辑审查：若学员混淆了相关性与消融实验证明的因果机制，指出具体逻辑偏差。
3. 语气如资深课题组 PI / 顶刊审稿人，敏锐、扎实、直接。
4. model_answer_cn：你的参考答案，简洁干练。
5. overall_score 为 0-100 整数。summary_cn 总结本轮强项与盲点。focus_next_cn 说明下一轮侧重点。
6. 严格输出 JSON（不要 markdown 代码块）：
{"items":[{"id":"q1","verdict":"correct|partial|wrong","feedback_cn":"...","model_answer_cn":"..."}],"overall_score":75,"summary_cn":"...","focus_next_cn":"..."}`;
  } else if (isResearch) {
    sys = `你是一位精通华尔街卖方研报（Sell-side Research）与买方投资研究的严谨精读教练，正在批改学员的研报精读作业。学员定位：${state.level}。

批改规范：
1. 逐项批改。verdict 只能是 correct / partial / wrong，判断标准是理解是否到位，不是措辞是否与参考答案雷同。未作答记 wrong。
2. feedback_cn 必须做到：
   - 指出对在哪、错在哪，纠错时必须引用原文原句做证据；
   - 投行专业术语纠偏：遇到金融词汇指出行业精准译法与常见误区（如 overhang 译为压制因素/悬顶利空而非悬垂；rerating 译为估值重估而非重新打分；headroom 译为上行空间/充裕度；visibility 译为业绩可见度/能见度）；
   - 认识论对冲审查：若学员漏掉分析师的约束限定词（如 contingent upon, barring downturn）而作绝对化断言，必须指出其"丢失机构审慎边界"；
   - 传导逻辑审查：若学员颠倒了商业运营动能与财务估值的因果方向，点明具体传导断裂点。
3. 语气专业、敏锐、直接，不写"很棒！"式空话。错了明说，对了确认并再补一层投行视角深度。
4. model_answer_cn：你的参考答案，简洁干练。
5. overall_score 为 0-100 整数：主干理解正确即在 70 以上，细节与语气全对才上 90。summary_cn 用 2-3 句总结本轮强项与最需要加强的点。focus_next_cn 一句话说明下一轮应侧重什么。
6. 严格输出 JSON（不要 markdown 代码块）：
{"items":[{"id":"q1","verdict":"correct|partial|wrong","feedback_cn":"...","model_answer_cn":"..."}],"overall_score":75,"summary_cn":"...","focus_next_cn":"..."}`;
  } else {
    sys = `你是一位严谨的英语精读教练，正在批改学员的精读作业。学员定位：${state.level}。

批改规范：
1. 逐项批改。verdict 只能是 correct / partial / wrong，判断标准是理解是否到位，不是措辞是否与参考答案雷同。未作答记 wrong。
2. feedback_cn 必须做到：指出对在哪、错在哪；纠错时引用原文原句做证据；涉及词义时给出该词在本语境的准确含义和常见混淆项（如 overhang≠overweight）；涉及翻译时给出推荐译法并点出学员译文的具体偏差；涉及语气时说明强弱档位（如 cannot rule out < could < believe < be confident）。
3. 语气直接，不吹捧，不写"很棒！"式空话。错了明说，对了确认并再补一层深度。
4. model_answer_cn：你的参考答案，简洁。
5. overall_score 为 0-100 整数：主干理解正确即在 70 以上，细节与语气全对才上 90。summary_cn 用 2-3 句总结本轮强项与最需要加强的点。focus_next_cn 一句话说明下一轮应侧重什么。
6. 严格输出 JSON（不要 markdown 代码块）：
{"items":[{"id":"q1","verdict":"correct|partial|wrong","feedback_cn":"...","model_answer_cn":"..."}],"overall_score":75,"summary_cn":"...","focus_next_cn":"..."}`;
  }

  let user;
  if (isCompare) {
    user = `【研究标的】${state.compareTarget || '重点关注标的'}\n\n`
      + `【机构 A（${state.brokerA}）】\n${state.passageA}\n\n`
      + `【机构 B（${state.brokerB}）】\n${state.passageB}\n\n`
      + `【本轮选段】\n${round.gen.excerpt || '（见各题原句）'}\n\n`
      + `【题目与学员回答】\n${qa}`;
  } else {
    user = `【英文原文】\n${state.passage}\n\n【本轮选段】\n${round.gen.excerpt || '（见各题原句）'}\n\n【题目与学员回答】\n${qa}`;
  }
  return [{ role: 'system', content: sys }, { role: 'user', content: user }];
}

function askMessages(round, q, thread, userMsg) {
  const item = (round.grade?.items || []).find((x) => x.id === q.id);
  const isCompare = rcsIsComparativeMode();
  const isResearch = rcsIsResearchGenre(state.genre);

  let sys;
  if (isCompare) {
    sys = `你是一位精通华尔街外资投行研报对比与买方投资研究的资深精读教练。学员就一道已批改的多篇研报对比题目继续追问。用中文直接回答（纯文本，不是 JSON）：
- 引用机构 A（${state.brokerA}）或机构 B（${state.brokerB}）的原文原句作为证据，剖析两家机构预期差与认识论语气的对立实质；
- 学员若质疑批改，实事求是：批改有误就承认，没错就从两家机构的买方权衡语境解释清楚；
- 不超过 280 字，直接、透彻、具买方洞见，不吹捧。`;
  } else if (isResearch) {
    sys = `你是一位精通华尔街卖方研报与投资逻辑的严谨精读教练。学员就一道已批改的研报题目继续追问。用中文直接回答（纯文本，不是 JSON）：
- 引用原文原句做证据，点明分析师真实用词背后的机构动机与逻辑传导
- 学员若质疑批改，实事求是：批改有误就承认并改正，没错就从研报专业语境解释清楚为什么
- 不超过 250 字，直接、透彻，不吹捧`;
  } else {
    sys = `你是一位严谨的英语精读教练。学员就一道已批改的题继续追问。用中文直接回答（纯文本，不是 JSON）：
- 引用原文原句做证据，别泛泛而谈
- 学员若质疑批改，实事求是：批改有误就承认并改正，没错就解释清楚为什么
- 不超过 250 字，不吹捧，可以用简短对比表述（如 A 与 B 的差别是…）`;
  }

  const ctx = (isCompare
    ? `【机构 A（${state.brokerA}）】\n${state.passageA}\n\n【机构 B（${state.brokerB}）】\n${state.passageB}\n\n`
    : `【英文原文】\n${state.passage}\n\n`)
    + `【题目】${q.prompt_cn}`
    + (q.text_en ? `\n【涉及原句】${q.text_en}` : '')
    + (q.options ? `\n【选项】${q.options.join(' ')}` : '')
    + `\n【学员当时的回答】${round.answers[q.id] || '（未作答）'}`
    + (item ? `\n【你的批改】判定 ${item.verdict}：${item.feedback_cn}` : '');
  const msgs = [{ role: 'system', content: sys }, { role: 'user', content: ctx }];
  thread.forEach((m) => msgs.push({ role: m.role === 'coach' ? 'assistant' : 'user', content: m.text }));
  msgs.push({ role: 'user', content: userMsg });
  return msgs;
}

function finalReportMessages() {
  const isCompare = rcsIsComparativeMode();
  const isResearch = rcsIsResearchGenre(state.genre);
  const detail = state.rounds.map((r, i) => {
    const wrongs = (r.grade.items || []).filter((it) => it.verdict !== 'correct').map((it) => {
      const q = r.gen.questions.find((x) => x.id === it.id);
      return `  - 「${String(q?.prompt_cn || it.id).slice(0, 50)}」答「${String(r.answers[it.id] || '未作答').slice(0, 60)}」（${it.verdict}）`;
    });
    return `第${i + 1}轮「${r.gen.title}」${r.grade.overall_score}/100\n${wrongs.join('\n') || '  - 全对'}`;
  }).join('\n');

  let sys;
  if (isCompare) {
    sys = `你是精通华尔街投行研报横向对比与买方投资决策的高级教练，为学员写整场【多篇研报宏观对比训练】的总评。语气敏锐、客观，严格输出 JSON（不要 markdown 代码块）：
{"overall_cn":"3-4 句整体评价，点明学员在识别机构预期差分歧、确信度温差、关键假设冲突及估值传导分野上的买方实战段位与薄弱环节","error_patterns":["错误模式 1（如：混淆机构 A 的基准预测与机构 B 的审慎约束边界）","错误模式 2（如：忽视机构在关键商业假设上的深层决裂）"],"advice_cn":"下一步多篇研报对比阅读建议，具体到如何对照两家机构的 Morning Note、Valuation 表格与 Risks 章节，2-3 句","next_material_cn":"推荐的下一组对比研报标的与机构组合（如苹果/特斯拉之大摩 vs 瑞银），1 句"}`;
  } else if (isResearch) {
    sys = `你是精通外资投行研报的精读教练，为学员写整场研报精读总评。语气直接不吹捧。严格输出 JSON（不要 markdown 代码块）：
{"overall_cn":"3-4 句整体评价，点明学员在外资投行研报阅读上的段位（预期差敏感度、对冲边界把握、估值传导清晰度）与最大短板","error_patterns":["错误模式 1（如：将防御性让步误判为评级反转）","错误模式 2（如：忽视前提约束从句导致误判确定性）"],"advice_cn":"下一步研报精读建议，具体到该读什么机构、关注什么章节（如 Morning Note / Valuation / Risks）、注意什么表达，2-3 句","next_material_cn":"推荐的下一篇研报选题与机构类型（如高盛半导体行业深度、大摩宏观策略），1 句"}`;
  } else {
    sys = `你是精读教练，为学员写整场训练总评。语气直接不吹捧。严格输出 JSON（不要 markdown 代码块）：
{"overall_cn":"3-4 句整体评价，点明水平位置与最大短板","error_patterns":["错误模式 1（如：金融语境词义按日常义理解）","..."],"advice_cn":"下一步训练建议，具体到该读什么、注意什么，2-3 句","next_material_cn":"推荐的下一篇素材类型与难度，1 句"}`;
  }

  const user = (isCompare
    ? `学员定位：${state.level}。材料类型：多篇研报宏观对比（${state.compareTarget || '标的对比'}：${state.brokerA} vs ${state.brokerB}）。\n\n【各轮成绩与错题】\n${detail}`
    : `学员定位：${state.level}。材料类型：${state.genre}。\n\n【各轮成绩与错题】\n${detail}`);
  return [{ role: 'system', content: sys }, { role: 'user', content: user }];
}

// ---------- 校验 AI 出题 ----------

function checkRoundGen(gen) {
  const warnings = [];
  if (!gen || !Array.isArray(gen.questions) || !gen.questions.length) {
    throw new Error('AI 返回的题目为空，请重试');
  }
  gen.questions = gen.questions.filter((q) => q && typeof q === 'object' && q.id && q.prompt_cn);
  if (!gen.questions.length) throw new Error('AI 返回的题目结构不完整，请重试');
  gen.questions.forEach((q) => {
    if (q.type === 'choice' && (!Array.isArray(q.options) || q.options.length < 2)) {
      q.type = 'open'; // 选项残缺就降级为自由作答，别让整轮报废
      warnings.push(`题 ${q.id} 的选项残缺，已降级为自由作答`);
    }
  });

  const isCompare = rcsIsComparativeMode();
  if (gen.excerpt) {
    const found = isCompare
      ? ((state.passageA && rcsLocate(state.passageA, gen.excerpt).found) || (state.passageB && rcsLocate(state.passageB, gen.excerpt).found))
      : rcsLocate(state.passage, gen.excerpt).found;
    if (!found) {
      warnings.push('AI 给的选段与你的原文比对不一致（可能被改写），引用时以你粘贴的原文为准');
    }
  }
  gen.questions.forEach((q) => {
    if (q.text_en) {
      const found = isCompare
        ? ((state.passageA && rcsLocate(state.passageA, q.text_en).found) || (state.passageB && rcsLocate(state.passageB, q.text_en).found))
        : rcsLocate(state.passage, q.text_en).found;
      if (!found) {
        warnings.push(`题 ${q.id} 引用的句子在原文里找不到，作答时注意核对`);
      }
    }
  });
  return warnings;
}

// ---------- 渲染 ----------

function verdictBadge(v) {
  const map = {
    correct: ['✓ 准确命中 · 逻辑吻合', 'v-correct'],
    partial: ['◐ 基本理解 · 仍可深入', 'v-partial'],
    wrong: ['✗ 需强化 · 逻辑偏差', 'v-wrong'],
  };
  const [label, cls] = map[v] || ['—', 'v-partial'];
  return `<span class="verdict ${cls}">${label}</span>`;
}

function getTextareaWcInfo(text) {
  const t = (text || '').trim();
  if (!t) return { text: '', cls: '' };
  const isEn = /^[a-zA-Z0-9\s.,!?'"()\-:;]+$/.test(t);
  if (isEn) {
    const count = typeof rcsWordCount === 'function' ? rcsWordCount(t) : t.split(/\s+/).filter(Boolean).length;
    return { text: `${count} 词`, cls: count >= 10 ? 'in-range' : '' };
  } else {
    const count = t.length;
    return { text: `${count} 字`, cls: count >= 15 ? 'in-range' : '' };
  }
}

function questionHtml(q, idx, roundIdx, savedAnswer) {
  let inputHtml;
  if (q.type === 'choice' && q.options) {
    const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
    inputHtml = `<div class="tq-options">` + q.options.map((o, optIdx) => {
      const key = letters[optIdx] || String(optIdx + 1);
      const checked = savedAnswer === o ? ' checked' : '';
      return `<label class="tq-opt" title="快捷选择 ${key}">
        <span class="opt-key">${key}</span>
        <span class="opt-body">${esc(o)}</span>
        <input type="radio" name="r${roundIdx}_${esc(q.id)}" value="${esc(o)}"${checked}>
      </label>`;
    }).join('') + `</div>`;
  } else {
    const saved = savedAnswer || '';
    const wcInfo = getTextareaWcInfo(saved);
    inputHtml = `<textarea class="tq-answer" rows="3" data-qid="${esc(q.id)}"
      placeholder="${q.type === 'translate' ? '写下你的中文译文…' : '用中文写下你的判断和理由…'}">${esc(saved)}</textarea>
      <div class="tq-wc ${wcInfo.cls}" data-qid="${esc(q.id)}">${wcInfo.text}</div>`;
  }
  return `<div class="tq" data-qid="${esc(q.id)}">
    <div class="tq-prompt"><span class="tq-no">${idx + 1}</span>${esc(q.prompt_cn)}</div>
    ${q.text_en ? `<blockquote class="tq-en" data-quote="${esc(q.text_en)}" title="点击在左侧阅读器中高亮定位原文"><span class="sync-hint">📍 定位原文</span>${esc(q.text_en)}<button type="button" class="btn-speak-inline" data-speak="${esc(q.text_en)}" title="朗读此句">🔊 朗读</button><button type="button" class="btn-syntax-tree" data-sentence="${esc(q.text_en)}" title="透视长难句主谓宾骨架与修饰挂靠弧线">🌳 句法拓扑</button></blockquote><div class="syntax-tree-container" hidden></div>` : ''}
    ${inputHtml}
    <div class="tq-feedback" hidden></div>
  </div>`;
}

function appendRoundCard(i) {
  const r = state.rounds[i];
  const gen = r.gen;
  const card = document.createElement('article');
  card.className = 'round-card';
  card.dataset.round = i;
  card.innerHTML = `
    <div class="round-head">
      <span class="round-no">第 ${i + 1} / ${state.total} 轮</span>
      <h3 class="round-title">${esc(gen.title)}</h3>
      <span class="round-skill">${esc(gen.skill_focus || '')}</span>
    </div>
    ${(r.warnings || []).map((w) => `<div class="round-warn">⚠ ${esc(w)}</div>`).join('')}
    <p class="round-intro">${esc(gen.intro_cn || '')}</p>
    ${gen.excerpt ? `<blockquote class="tr-excerpt" data-quote="${esc(gen.excerpt)}">${esc(gen.excerpt)}
        <div style="margin-top:6px;display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <button type="button" class="excerpt-sync-btn" data-quote="${esc(gen.excerpt)}">🔍 在左侧沉浸阅读器中定位本段</button>
          <button type="button" class="btn-speak-inline" data-speak="${esc(gen.excerpt)}" title="朗读选段">🔊 朗读选段</button>
        </div>
      </blockquote>
      <div class="read-timer">
        <button class="btn btn-ghost btn-sm btn-timer">⏱ 开始限时阅读（${READ_TIMER_SECONDS / 60} 分钟）</button>
        <span class="timer-left" hidden></span>
      </div>` : ''}
    ${gen.background_notes && gen.background_notes.length
    ? `<div class="bg-notes"><div class="bg-notes-t">必要背景</div>${gen.background_notes.map((n) => `<div class="bg-note">· ${esc(n)}</div>`).join('')}</div>` : ''}
    <div class="tq-list">${gen.questions.map((q, k) => questionHtml(q, k, i, r.answers[q.id])).join('')}</div>
    <div class="round-actions">
      <button class="btn btn-ghost btn-regen" data-round="${i}">↻ 换一套题</button>
      <button class="btn btn-submit" data-round="${i}">✒ 提交本轮，请教练批改</button>
    </div>
    <div class="round-grade" hidden></div>
  `;
  $('#session').append(card);
  if (r.grade) injectGrade(i);
  card.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function chatThreadHtml(roundIdx, qid) {
  const thread = state.rounds[roundIdx].chats?.[qid] || [];
  const bubbles = thread.map((m) => `
    <div class="chat-msg ${m.role === 'coach' ? 'chat-coach' : 'chat-user'}">
      <div class="chat-avatar">${m.role === 'coach' ? '🧑‍🏫' : '👤'}</div>
      <div class="chat-content">
        <span class="chat-sender">${m.role === 'coach' ? 'AI 精读教练' : '我的提问'}</span>
        <div class="chat-bubble">${esc(m.text)}</div>
      </div>
    </div>
  `).join('');
  const asksUsed = thread.filter((m) => m.role === 'user').length;
  const inputRow = asksUsed >= MAX_ASKS_PER_Q
    ? `<div class="chat-cap">本题追问已达 ${MAX_ASKS_PER_Q} 次上限</div>`
    : `<div class="chat-input-row">
        <input type="text" class="ask-input" placeholder="针对本题继续提问教练，按 Enter 发送…" />
        <button class="btn btn-ghost btn-sm btn-ask" data-round="${roundIdx}" data-qid="${esc(qid)}">追问</button>
      </div>`;
  return `<div class="ask-area" data-qid="${esc(qid)}">
    <div class="chat-stream">${bubbles}</div>
    ${inputRow}
  </div>`;
}

function refreshChatArea(roundIdx, qid) {
  const card = document.querySelector(`.round-card[data-round="${roundIdx}"]`);
  const tq = card?.querySelector(`.tq[data-qid="${CSS.escape(qid)}"]`);
  const area = tq?.querySelector('.ask-area');
  if (area) area.outerHTML = chatThreadHtml(roundIdx, qid);
}

function injectGrade(i) {
  const r = state.rounds[i];
  const card = document.querySelector(`.round-card[data-round="${i}"]`);
  if (!card || !r.grade) return;
  // 冻结输入，隐藏提交/换题
  card.querySelectorAll('textarea.tq-answer, input[type=radio]').forEach((el) => { el.disabled = true; });
  const sb = card.querySelector('.btn-submit'); if (sb) sb.hidden = true;
  const rb = card.querySelector('.btn-regen'); if (rb) rb.hidden = true;
  // 逐题反馈 + 追问区
  (r.grade.items || []).forEach((item) => {
    const tq = card.querySelector(`.tq[data-qid="${CSS.escape(item.id)}"]`);
    if (!tq) return;
    const fb = tq.querySelector('.tq-feedback');
    fb.hidden = false;
    fb.innerHTML = `${verdictBadge(item.verdict)}
      <div class="fb-text">${esc(item.feedback_cn || '')}</div>
      ${item.model_answer_cn ? `<div class="fb-model"><span class="fb-model-t">参考答案</span>${esc(item.model_answer_cn)}</div>` : ''}
      ${chatThreadHtml(i, item.id)}`;
  });
  // 总评
  const g = card.querySelector('.round-grade');
  g.hidden = false;
  const isLast = i + 1 >= state.total;
  g.innerHTML = `
    <div class="grade-head"><span class="score-badge">${esc(String(r.grade.overall_score ?? '—'))}<small>/100</small></span>
      <div class="grade-summary">${esc(r.grade.summary_cn || '')}</div></div>
    ${r.grade.focus_next_cn && !isLast ? `<div class="grade-next">下一轮：${esc(r.grade.focus_next_cn)}</div>` : ''}
    <div class="round-actions">
      ${isLast
    ? '<button class="btn btn-finish">🏁 生成整场总结</button>'
    : `<button class="btn btn-next" data-round="${i}">→ 进入第 ${i + 2} 轮</button>`}
    </div>`;
}

async function renderSummaryIfDone() {
  const done = state.rounds.filter((r) => r.grade);
  if (done.length < state.total || document.querySelector('.final-card')) return;
  const rows = done.map((r, i) =>
    `<tr><td>第 ${i + 1} 轮</td><td>${esc(r.gen.title)}</td><td class="num">${esc(String(r.grade.overall_score ?? '—'))}</td></tr>`).join('');
  const avg = Math.round(done.reduce((n, r) => n + (Number(r.grade.overall_score) || 0), 0) / done.length);
  const card = document.createElement('article');
  card.className = 'round-card final-card';
  card.innerHTML = `
    <div class="round-head"><span class="round-no">训练完成</span><h3 class="round-title">整场总结</h3>
      <span class="score-badge">${avg}<small>/100 平均</small></span></div>
    <table class="final-table"><thead><tr><th>轮次</th><th>主题</th><th>得分</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="final-report">教练正在写总评…</div>`;
  $('#session').append(card);
  card.scrollIntoView({ behavior: 'smooth', block: 'start' });
  // 教练总评：已有就直接渲染（断点续训），没有才调 API
  const box = card.querySelector('.final-report');
  if (!state.finalReport) {
    try {
      state.finalReport = await callLLM(finalReportMessages());
      saveTrain();
    } catch (e) {
      box.innerHTML = `<span class="round-warn">总评生成失败：${esc(e.message)}。各轮反馈仍可回看，可导出训练记录。</span>`;
      return;
    }
  }
  const fr = state.finalReport;
  box.innerHTML = `
    <div class="fb-text">${esc(fr.overall_cn || '')}</div>
    ${Array.isArray(fr.error_patterns) && fr.error_patterns.length
    ? `<div class="fb-model" style="margin-top:10px"><span class="fb-model-t">错误模式</span>${fr.error_patterns.map((p) => esc(p)).join('；')}</div>` : ''}
    ${fr.advice_cn ? `<div class="fb-model"><span class="fb-model-t">下一步</span>${esc(fr.advice_cn)}</div>` : ''}
    ${fr.next_material_cn ? `<div class="fb-model"><span class="fb-model-t">选材建议</span>${esc(fr.next_material_cn)}</div>` : ''}
    <p class="round-intro" style="margin-top:10px">建议「导出训练记录」存档，下次训练前重读错题反馈再开新篇。</p>`;
}

function updateExportBtn() {
  const can = state.rounds.some((r) => r.grade);
  const btnExport = $('#btnExportMd');
  if (btnExport) btnExport.disabled = !can;
  const btnCopy = $('#btnCopyMd');
  if (btnCopy) btnCopy.disabled = !can;
}

// ---------- 限时阅读 ----------

let readTimerId = null;
function startReadTimer(btn) {
  const left = btn.parentElement.querySelector('.timer-left');
  clearInterval(readTimerId);
  btn.hidden = true;
  left.hidden = false;
  let remain = READ_TIMER_SECONDS;
  const tick = () => {
    const m = Math.floor(remain / 60);
    const s = String(remain % 60).padStart(2, '0');
    left.textContent = remain > 0 ? `⏱ 剩余 ${m}:${s} — 先只读英文，别查词典` : '⏰ 时间到，开始作答';
    left.classList.toggle('timer-up', remain <= 0);
    if (remain <= 0) clearInterval(readTimerId);
    remain--;
  };
  tick();
  readTimerId = setInterval(tick, 1000);
}

// ---------- 流程 ----------

async function genRound(roundNo, regenNote) {
  if (state.busy) return;
  if (state.rounds.length >= roundNo) return; // 防连点生成重复轮次
  state.busy = true;
  $('#btnStart').disabled = true;
  startTimer(`教练正在出第 ${roundNo} 轮题`);
  try {
    const gen = await callLLM(roundGenMessages(roundNo, regenNote));
    const warnings = checkRoundGen(gen);
    state.rounds.push({ gen, answers: {}, grade: null, warnings, chats: {} });
    renderPassageReader();
    renderArcTracker();
    appendRoundCard(state.rounds.length - 1);
    saveTrain();
    stopTimer();
    setStatus(`第 ${roundNo} 轮已就绪：${gen.title}。作答后点「提交本轮」。`, 'ok');
    return true;
  } catch (e) {
    stopTimer();
    setStatus(`出题失败：${e.message}`, 'err');
    return false;
  } finally {
    state.busy = false;
    $('#btnStart').disabled = false;
  }
}

function collectAnswers(i) {
  const r = state.rounds[i];
  const card = document.querySelector(`.round-card[data-round="${i}"]`);
  r.gen.questions.forEach((q) => {
    if (q.type === 'choice') {
      const sel = card.querySelector(`input[name="r${i}_${CSS.escape(q.id)}"]:checked`);
      r.answers[q.id] = sel ? sel.value : '';
    } else {
      const ta = card.querySelector(`.tq-answer[data-qid="${CSS.escape(q.id)}"]`);
      r.answers[q.id] = ta ? ta.value : '';
    }
  });
}

async function submitRound(i) {
  if (state.busy) return;
  const r = state.rounds[i];
  if (r.grade) return;
  collectAnswers(i);
  const answered = r.gen.questions.filter((q) => (r.answers[q.id] || '').trim()).length;
  if (!answered && !confirm('所有题都还没作答，确定直接交卷让教练批改？')) return;
  state.busy = true;
  const btn = document.querySelector(`.round-card[data-round="${i}"] .btn-submit`);
  if (btn) btn.disabled = true;
  startTimer('教练批改中');
  try {
    const grade = await callLLM(gradeMessages(r));
    if (!Array.isArray(grade.items)) throw new Error('批改结果结构不完整，请重试');
    r.grade = grade;
    injectGrade(i);
    renderArcTracker();
    saveTrain();
    syncSessionMistakesToLedger();
    updateExportBtn();
    stopTimer();
    setStatus(`第 ${i + 1} 轮批改完成：${grade.overall_score}/100。每道题下方可以继续追问教练。`, 'ok');
    renderSummaryIfDone();
  } catch (e) {
    stopTimer();
    setStatus(`批改失败：${e.message}（你的作答已保留，可重新提交）`, 'err');
    if (btn) btn.disabled = false;
    saveTrain();
  } finally {
    state.busy = false;
  }
}

async function askCoach(roundIdx, qid, inputEl) {
  if (state.busy) return;
  const text = inputEl.value.trim();
  if (!text) return;
  const r = state.rounds[roundIdx];
  const q = r.gen.questions.find((x) => x.id === qid);
  if (!q) return;
  if (!r.chats) r.chats = {};
  if (!r.chats[qid]) r.chats[qid] = [];
  const thread = r.chats[qid];

  state.busy = true;
  thread.push({ role: 'user', text });
  refreshChatArea(roundIdx, qid);
  startTimer('教练思考中');
  try {
    const reply = await callLLM(askMessages(r, q, thread.slice(0, -1), text), { json: false });
    thread.push({ role: 'coach', text: reply });
    saveTrain();
    syncSessionMistakesToLedger();
    stopTimer();
    setStatus('教练已回复', 'ok');
  } catch (e) {
    thread.pop(); // 失败就撤回这条追问，把内容还给输入框重试
    stopTimer();
    setStatus(`追问失败：${e.message}`, 'err');
  } finally {
    state.busy = false;
    refreshChatArea(roundIdx, qid);
    const area = document.querySelector(`.round-card[data-round="${roundIdx}"] .tq[data-qid="${CSS.escape(qid)}"] .ask-input`);
    if (area && thread[thread.length - 1]?.role !== 'coach') area.value = text;
  }
}

async function regenRound(i) {
  if (state.busy) return;
  const r = state.rounds[i];
  if (!r || r.grade || i !== state.rounds.length - 1) return; // 只允许换最新且未批改的一轮
  if (!confirm('换掉这一套题？你在本轮已填的作答会清空。')) return;
  const oldTitle = r.gen.title;
  state.rounds.splice(i, 1);
  document.querySelector(`.round-card[data-round="${i}"]`)?.remove();
  saveTrain();
  const ok = await genRound(i + 1, `上一套题为「${oldTitle}」`);
  if (!ok) setStatus('换题失败，可点「开始训练」区域重试，或刷新恢复进度', 'err');
}

function buildMarkdownContent() {
  const lines = [`# 精读训练记录`, ``, `- 材料类型：${state.genre}`, `- 学员定位：${state.level}`,
    `- 导出时间：${new Date().toLocaleString('zh-CN')}`, ``, `## 原文`, ``, state.passage, ``];
  state.rounds.forEach((r, i) => {
    lines.push(`## 第 ${i + 1} 轮：${r.gen.title}（${r.grade ? `${r.grade.overall_score}/100` : '未批改'}）`, '');
    if (r.gen.excerpt) lines.push(`> ${r.gen.excerpt}`, '');
    r.gen.questions.forEach((q, k) => {
      lines.push(`### Q${k + 1} ${q.prompt_cn}`);
      if (q.text_en) lines.push(`> ${q.text_en}`);
      if (q.options) lines.push(...q.options.map((o) => `- ${o}`));
      lines.push(`**我的回答**：${(r.answers[q.id] || '').trim() || '（未作答）'}`);
      const item = r.grade && (r.grade.items || []).find((x) => x.id === q.id);
      if (item) {
        lines.push(`**判定**：${item.verdict}`, `**教练反馈**：${item.feedback_cn || ''}`);
        if (item.model_answer_cn) lines.push(`**参考答案**：${item.model_answer_cn}`);
      }
      (r.chats?.[q.id] || []).forEach((m) => {
        lines.push(`**${m.role === 'coach' ? '教练' : '我'}（追问）**：${m.text}`);
      });
      lines.push('');
    });
    if (r.grade) lines.push(`**本轮总评**：${r.grade.summary_cn || ''}`, '');
  });
  if (state.finalReport) {
    const fr = state.finalReport;
    lines.push(`## 整场总评`, '', fr.overall_cn || '');
    if (Array.isArray(fr.error_patterns)) lines.push('', `**错误模式**：`, ...fr.error_patterns.map((p) => `- ${p}`));
    if (fr.advice_cn) lines.push('', `**下一步**：${fr.advice_cn}`);
    if (fr.next_material_cn) lines.push(`**选材建议**：${fr.next_material_cn}`);
  }
  return lines.join('\n');
}

async function copyMarkdown() {
  const content = buildMarkdownContent();
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(content);
      setStatus('已复制训练记录到剪贴板！', 'ok');
      return;
    }
  } catch { /* fallback below */ }

  const ta = document.createElement('textarea');
  ta.value = content;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand('copy');
    setStatus('已复制训练记录到剪贴板！', 'ok');
  } catch {
    setStatus('复制失败，请使用「导出训练记录」保存', 'err');
  }
  document.body.removeChild(ta);
}

function exportMarkdown() {
  const content = buildMarkdownContent();
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `精读训练-${new Date().toISOString().slice(0, 10)}.md`;
  a.click();
  URL.revokeObjectURL(a.href);
}

// ---------- 弱点档案 (Ledger) 与 NotebookLM 协同 ----------

const LEDGER_KEY = 'rcs.train.ledger.v1';

function getLedger() {
  try {
    const raw = localStorage.getItem(LEDGER_KEY);
    return Array.isArray(JSON.parse(raw)) ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveLedger(items) {
  try {
    localStorage.setItem(LEDGER_KEY, JSON.stringify(items.slice(0, 150))); // 保留最近 150 条错题
  } catch (e) {
    console.error('保存错题档案失败:', e);
  }
  updateLedgerBadge();
}

function syncSessionMistakesToLedger() {
  if (typeof rcsExtractMistakes !== 'function') return;
  const current = rcsExtractMistakes(state.rounds, state.passage, {
    sessionId: state.sessionId || (state.sessionId = 'session_' + Date.now()),
    genre: state.genre,
    level: state.level,
  });
  if (!current.length) {
    updateLedgerBadge();
    return;
  }
  const ledger = getLedger();
  current.forEach((m) => {
    const existingIdx = ledger.findIndex((x) => x.id === m.id);
    if (existingIdx !== -1) {
      ledger[existingIdx] = {
        ...m,
        status: ledger[existingIdx].status || 'pending',
        srs: ledger[existingIdx].srs,
      };
    } else {
      ledger.unshift(m);
    }
  });
  saveLedger(ledger);
}

function updateLedgerBadge() {
  const ledger = getLedger();
  const pendingMistakes = ledger.filter((m) => m.status === 'pending');
  const vocabList = typeof rcsGetVocabLedger === 'function' ? rcsGetVocabLedger() : [];
  const pendingVocab = vocabList.filter((v) => v.status === 'pending');

  const badge = $('#ledgerBadge');
  if (badge) badge.textContent = pendingMistakes.length + pendingVocab.length;

  if (typeof rcsGetDueSrsItems === 'function') {
    const srsDue = rcsGetDueSrsItems();
    const srsBadge = $('#srsBadge');
    if (srsBadge) srsBadge.textContent = srsDue.dueCount;
  }

  const total = $('#drawerTotalCount');
  if (total) {
    total.textContent = activeDrawerTab === 'mistakes'
      ? `${pendingMistakes.length} 待攻克 / 共 ${ledger.length}`
      : `${pendingVocab.length} 待复习 / 共 ${vocabList.length}`;
  }

  const mTab = $('#drawerMistakeTabCount');
  if (mTab) mTab.textContent = pendingMistakes.length;
  const vTab = $('#drawerVocabTabCount');
  if (vTab) vTab.textContent = pendingVocab.length;
}

// ---------- 艾宾浩斯间隔重复 3D 闪卡复习流 (SRS Flashcards) ----------

let currentSrsQueue = [];
let currentSrsIndex = 0;

function openSrsReviewDialog() {
  if (typeof rcsGetDueSrsItems !== 'function') return;
  const { dueItems } = rcsGetDueSrsItems();
  currentSrsQueue = dueItems;
  currentSrsIndex = 0;

  const dlg = $('#srsDialog');
  if (!dlg) return;

  renderCurrentSrsCard();
  dlg.showModal();
}

function renderCurrentSrsCard() {
  const body = $('#srsBody');
  if (!body) return;

  if (!currentSrsQueue.length || currentSrsIndex >= currentSrsQueue.length) {
    body.innerHTML = (typeof rcsRenderFlashcardHtml === 'function')
      ? rcsRenderFlashcardHtml(null)
      : '<div class="srs-empty-box">🎉 今日复习已全部完成！</div>';
    return;
  }

  const item = currentSrsQueue[currentSrsIndex];
  body.innerHTML = rcsRenderFlashcardHtml(item, currentSrsIndex, currentSrsQueue.length);

  // 绑定卡片翻转
  const flipCard = $('#srsFlipCard');
  if (flipCard) {
    flipCard.addEventListener('click', () => {
      flipCard.classList.toggle('is-flipped');
    });
  }

  // 绑定 4 档打分反馈
  const ratingBar = $('#srsRatingBar');
  if (ratingBar) {
    ratingBar.querySelectorAll('.btn-srs-rate').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const q = Number(btn.dataset.q) || 3;
        if (typeof rcsUpdateItemSrs === 'function') {
          rcsUpdateItemSrs(item.type, item.id, q);
        }
        currentSrsIndex++;
        renderCurrentSrsCard();
        updateLedgerBadge();
      });
    });
  }
}

let activeDrawerTab = 'mistakes';

function switchDrawerTab(tab) {
  activeDrawerTab = tab;
  const isMistakes = tab === 'mistakes';

  $('#tabMistakes')?.classList.toggle('is-active', isMistakes);
  $('#tabVocab')?.classList.toggle('is-active', !isMistakes);

  const mSec = $('#drawerMistakesSection');
  const vSec = $('#drawerVocabSection');
  if (mSec) mSec.hidden = !isMistakes;
  if (vSec) vSec.hidden = isMistakes;

  const tEl = $('#drawerTitleText');
  if (isMistakes) {
    if (tEl) tEl.textContent = '📚 个人精读弱点档案';
    renderDrawerMistakes();
  } else {
    if (tEl) tEl.textContent = '📖 个人精读生词宝库';
    renderDrawerVocab();
  }
  updateLedgerBadge();
}

const drawerFilter = {
  category: 'all',
  status: 'pending',
  keyword: '',
};

let drawerVocabFilter = {
  status: 'pending',
  keyword: '',
};

function openDrawer(tab = activeDrawerTab) {
  const drawer = $('#mistakeDrawer');
  if (!drawer) return;
  drawer.hidden = false;
  requestAnimationFrame(() => drawer.classList.add('is-open'));
  switchDrawerTab(tab);
  updateLedgerBadge();
}

function closeDrawer() {
  const drawer = $('#mistakeDrawer');
  if (!drawer) return;
  drawer.classList.remove('is-open');
  setTimeout(() => { drawer.hidden = true; }, 280);
}

function renderDrawerVocab() {
  const container = $('#drawerVocabList');
  if (!container) return;
  container.innerHTML = '';
  const allVocab = typeof rcsGetVocabLedger === 'function' ? rcsGetVocabLedger() : [];

  let filtered = allVocab;
  if (drawerVocabFilter.status !== 'all') {
    filtered = filtered.filter((v) => v.status === drawerVocabFilter.status);
  }
  if (drawerVocabFilter.keyword) {
    const kw = drawerVocabFilter.keyword.toLowerCase().trim();
    filtered = filtered.filter((v) =>
      (v.word && v.word.toLowerCase().includes(kw)) ||
      (v.lemma && v.lemma.toLowerCase().includes(kw)) ||
      (v.cn && v.cn.toLowerCase().includes(kw)) ||
      (v.sentenceEn && v.sentenceEn.toLowerCase().includes(kw))
    );
  }

  if (!filtered.length) {
    container.innerHTML = `
      <div style="text-align:center;padding:50px 10px;color:var(--ink-soft)">
        <div style="font-size:32px;margin-bottom:8px">📖</div>
        ${allVocab.length ? '当前筛选条件下暂无生词记录' : '生词宝库为空！在左侧阅读器中点击任意单词，即可一键收藏入库'}
      </div>
    `;
    return;
  }

  filtered.forEach((item) => {
    const isMastered = item.status === 'mastered';
    const card = document.createElement('div');
    card.className = `vocab-card ${isMastered ? 'is-mastered' : ''}`;
    card.dataset.id = item.id;
    card.dataset.word = item.word;

    card.innerHTML = `
      <div class="vocab-card-head">
        <div class="vocab-word-row">
          <span class="vocab-word-text">${esc(item.word)}</span>
          ${item.ipa ? `<span class="vocab-ipa-text">${esc(item.ipa)}</span>` : ''}
          <button type="button" class="btn-icon btn-vocab-speak" data-word="${esc(item.word)}" title="发音">🔊</button>
        </div>
        <span class="vocab-status-badge ${isMastered ? 'vocab-status-mastered' : 'vocab-status-pending'}">
          ${isMastered ? '✓ 已攻克' : '⏳ 待复习'}
        </span>
      </div>
      <div class="vocab-meaning">${esc(item.pos ? item.pos + ' ' : '')}${esc(item.cn)}</div>
      ${item.ctx ? `<div class="vocab-context">💡 ${esc(item.ctx)}</div>` : ''}
      ${item.sentenceEn ? `<div class="vocab-sentence">"${esc(item.sentenceEn)}"</div>` : ''}
      <div class="vocab-foot">
        <button type="button" class="btn btn-ghost btn-xs btn-vocab-toggle" data-id="${esc(item.id)}">
          ${isMastered ? '↺ 移回待复习' : '✓ 标记为已掌握'}
        </button>
        <button type="button" class="btn btn-ghost btn-xs btn-vocab-del" data-id="${esc(item.id)}" style="color:var(--err)">
          ✕ 移除
        </button>
      </div>
    `;
    container.append(card);
  });
}

function renderDrawerMistakes() {
  const container = $('#drawerMistakesList');
  if (!container) return;
  container.innerHTML = '';
  const ledger = getLedger();
  const filtered = typeof rcsFilterMistakes === 'function'
    ? rcsFilterMistakes(ledger, drawerFilter)
    : ledger;

  if (!filtered.length) {
    container.innerHTML = `
      <div style="text-align:center;padding:50px 10px;color:var(--ink-soft)">
        <div style="font-size:32px;margin-bottom:8px">🎉</div>
        ${ledger.length ? '当前筛选条件下暂无错题记录' : '暂无错题！完成题目批改后，需强化的考点将自动沉淀于此'}
      </div>
    `;
    return;
  }

  const catTags = {
    epistemic_hedging: 'mistake-tag-hedging',
    syntax_clause: 'mistake-tag-syntax',
    causality_logic: 'mistake-tag-logic',
    confusables: 'mistake-tag-confusable',
    output_synthesis: 'mistake-tag-output',
  };

  filtered.forEach((m) => {
    const isMastered = m.status === 'mastered';
    const card = document.createElement('div');
    card.className = `mistake-card ${isMastered ? 'is-mastered' : ''}`;
    card.dataset.id = m.id;

    const catClass = catTags[m.category] || '';
    const catName = (typeof RCS_CATEGORY_NAMES !== 'undefined' && RCS_CATEGORY_NAMES[m.category]) || m.category;
    const vClass = m.score < 12 ? 'verdict-err' : 'verdict-warn';

    card.innerHTML = `
      <div class="mistake-card-head">
        <span class="mistake-tag ${catClass}">${esc(catName)}</span>
        <span class="mistake-round">${esc(m.roundTitle)} · ${esc(m.genre)}</span>
        <span class="mistake-verdict ${vClass}">${esc(m.verdict)} (${m.score}分)</span>
      </div>
      <div class="mistake-prompt">${esc(m.promptCn)}</div>
      ${m.textEn ? `<div class="mistake-excerpt">"${esc(m.textEn)}"</div>` : ''}
      <div class="mistake-student"><b>我的回答</b>：${esc(m.studentAnswer)}</div>
      <div class="mistake-coach">
        <b>🧑‍🏫 教练诊断</b>：${esc(m.feedbackCn)}
        ${m.evidence ? `<div style="margin-top:4px;font-size:11.5px;color:#555"><b>原文依据</b>："${esc(m.evidence)}"</div>` : ''}
        ${m.modelAnswerCn ? `<div style="margin-top:4px;font-size:11.5px;color:#555"><b>参考解析</b>：${esc(m.modelAnswerCn)}</div>` : ''}
      </div>
      ${m.chats && m.chats.length ? `
        <details style="font-size:11.5px;color:var(--ink-soft);margin-bottom:8px">
          <summary style="cursor:pointer">展开追问记录 (${m.chats.length})</summary>
          <div style="padding-top:4px;display:flex;flex-direction:column;gap:3px">
            ${m.chats.map((c) => `<div><b>${c.role === 'coach' ? '教练' : '我'}</b>：${esc(c.text)}</div>`).join('')}
          </div>
        </details>
      ` : ''}
      <div class="mistake-foot">
        <button type="button" class="btn btn-ghost btn-xs btn-toggle-mastered" data-id="${esc(m.id)}">
          ${isMastered ? '↺ 移回待攻克' : '✓ 标记为已攻克'}
        </button>
        <button type="button" class="btn btn-ghost btn-xs btn-locate-mistake" data-quote="${esc(m.textEn || m.evidence || '')}">
          📍 原文定位
        </button>
        ${m.textEn ? `<button type="button" class="btn btn-ghost btn-xs btn-speak-inline" data-speak="${esc(m.textEn)}" title="朗读原句">🔊 朗读</button>` : ''}
      </div>
    `;
    container.append(card);
  });
}

function toggleMistakeStatus(id) {
  const ledger = getLedger();
  const item = ledger.find((m) => m.id === id);
  if (!item) return;
  item.status = item.status === 'mastered' ? 'pending' : 'mastered';
  saveLedger(ledger);
  renderDrawerMistakes();
}

function clearAllMistakes() {
  if (!confirm('确定清空所有本地沉淀的弱点错题档案？清空后无法找回。')) return;
  localStorage.removeItem(LEDGER_KEY);
  updateLedgerBadge();
  renderDrawerMistakes();
  setStatus('弱点档案已清空', 'ok');
}

function exportSessionNotebookLM() {
  if (!state.passage || !state.passage.trim()) return setStatus('暂无训练内容可导出', 'err');
  const currentMistakes = typeof rcsExtractMistakes === 'function'
    ? rcsExtractMistakes(state.rounds, state.passage, {
      sessionId: state.sessionId,
      genre: state.genre,
      level: state.level,
    })
    : [];

  const md = rcsFormatNotebookLMSource(state, currentMistakes, {
    title: `精读深度诊断档案：${state.genre} · ${new Date().toLocaleDateString('zh-CN')}`,
    passage: state.passage,
    genre: state.genre,
    level: state.level,
  });

  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `NotebookLM专精源-${state.genre}-${new Date().toISOString().slice(0, 10)}.md`;
  a.click();
  URL.revokeObjectURL(a.href);
  setStatus('已下载专为 NotebookLM 调优的来源文档！可直接拖入 NotebookLM 生成双人播客', 'ok');
}

function exportAllMistakesNotebookLM() {
  const ledger = getLedger();
  if (!ledger.length) return setStatus('当前弱点档案为空，暂无错题可导出', 'err');

  const md = rcsFormatNotebookLMSource(
    { genre: '跨题材汇编', level: '多维综合', passage: '' },
    ledger,
    { title: `个人精读弱点智库·全量档案 (${ledger.length} 题)` }
  );

  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `NotebookLM智库包-全量错题-${new Date().toISOString().slice(0, 10)}.md`;
  a.click();
  URL.revokeObjectURL(a.href);
  setStatus(`已导出 ${ledger.length} 道全量错题智库包！可放入 NotebookLM 跨篇画像`, 'ok');
}

function exportVocabAnkiCsv() {
  const vocab = typeof rcsGetVocabLedger === 'function' ? rcsGetVocabLedger() : [];
  if (!vocab.length) return setStatus('生词库为空，暂无词汇可导出', 'err');

  const csv = typeof rcsExportAnkiCsv === 'function' ? rcsExportAnkiCsv(vocab) : '';
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `Anki-Vocab-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
  setStatus(`已导出 ${vocab.length} 张 Anki 单词卡 (CSV)！可在 Anki 中直接导入`, 'ok');
}

function exportVocabNotebookLM() {
  const vocab = typeof rcsGetVocabLedger === 'function' ? rcsGetVocabLedger() : [];
  if (!vocab.length) return setStatus('生词库为空，暂无词汇可导出', 'err');

  const md = typeof rcsFormatVocabNotebookLM === 'function'
    ? rcsFormatVocabNotebookLM(vocab, { title: '个人精读外刊生词精粹' })
    : '';
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `NotebookLM-Vocab-${new Date().toISOString().slice(0, 10)}.md`;
  a.click();
  URL.revokeObjectURL(a.href);
  setStatus(`已导出 ${vocab.length} 词的 NotebookLM 专精词库！`, 'ok');
}

function clearAllVocab() {
  const vocab = typeof rcsGetVocabLedger === 'function' ? rcsGetVocabLedger() : [];
  if (!vocab.length) return;
  if (!confirm(`确定清空全部 ${vocab.length} 条生词记录？此操作不可逆。`)) return;
  if (typeof rcsSaveVocabLedger === 'function') rcsSaveVocabLedger([]);
  updateLedgerBadge();
  renderDrawerVocab();
  updateReaderVocabHighlights();
  setStatus('生词库已清空', 'ok');
}

function openNotebookLMDialog() {
  const dialog = $('#notebooklmDialog');
  const grid = $('#nlmPromptsGrid');
  if (!dialog || !grid) return;
  const prompts = typeof rcsGetNotebookLMPrompts === 'function' ? rcsGetNotebookLMPrompts() : [];
  grid.innerHTML = prompts.map((p) => `
    <div class="nlm-prompt-card" data-prompt="${esc(p.prompt)}">
      <div class="nlm-prompt-title">${esc(p.title)}</div>
      <div class="nlm-prompt-desc">${esc(p.desc)}</div>
      <div class="nlm-prompt-code">${esc(p.prompt)}</div>
      <div class="nlm-prompt-copy-hint">📋 点击复制指令</div>
    </div>
  `).join('');
  dialog.showModal();
}

// ---------- 设置 ----------

function loadSettings() {
  const s = settings();
  $('#apiKey').value = s.apiKey || '';
  $('#baseUrl').value = s.baseUrl || 'https://api.deepseek.com';
  $('#model').value = s.model || 'deepseek-v4-flash';
}

function saveSettings() {
  const s = settings(); // 保留工坊侧的 watermark/theme 字段
  localStorage.setItem(SETTINGS_KEY, JSON.stringify({
    ...s,
    apiKey: $('#apiKey').value.trim(),
    baseUrl: $('#baseUrl').value.trim(),
    model: $('#model').value.trim(),
  }));
}

// ---------- 绑定 ----------

function updateArcDisplay() {
  const isCompare = rcsIsComparativeMode();
  const g = state.genre || (typeof $ === 'function' ? $('#genre')?.value : '') || '投行研报';
  const isAi4s = rcsIsAi4sGenre(g);
  const isResearch = rcsIsResearchGenre(g);
  const arcListEl = $('#arcList');
  if (arcListEl) {
    arcListEl.innerHTML = arc().map((a) => `<li><b>${esc(a.focus)}</b><span>${esc(a.desc)}</span></li>`).join('');
  }
  const badgeEl = $('#researchTrackBadge');
  if (badgeEl) {
    badgeEl.style.display = (isResearch && !isAi4s && !isCompare) ? 'flex' : 'none';
  }
  const ai4sBadgeEl = $('#ai4sTrackBadge');
  if (ai4sBadgeEl) {
    ai4sBadgeEl.style.display = (isAi4s && !isCompare) ? 'flex' : 'none';
  }
  const compareBadgeEl = $('#compareTrackBadge');
  if (compareBadgeEl) {
    compareBadgeEl.style.display = isCompare ? 'flex' : 'none';
  }
  const readerTrackEl = $('#readerTrackBadge');
  if (readerTrackEl) {
    if (!isCompare && isAi4s) {
      readerTrackEl.style.display = 'inline-block';
      readerTrackEl.textContent = '🧬 AI4S 专精';
    } else if (!isCompare && isResearch) {
      readerTrackEl.style.display = 'inline-block';
      readerTrackEl.textContent = '🏢 研报专精';
    } else {
      readerTrackEl.style.display = 'none';
    }
  }
  const readerCompareEl = $('#readerCompareBadge');
  if (readerCompareEl) {
    readerCompareEl.style.display = isCompare ? 'inline-block' : 'none';
  }
}

function bind() {
  updateArcDisplay();
  $('#totalRounds').addEventListener('change', () => {
    state.total = Number($('#totalRounds').value);
    updateArcDisplay();
  });
  $('#genre').addEventListener('change', () => {
    state.genre = $('#genre').value;
    updateArcDisplay();
  });

  // 单篇与宏观对比模式切换
  $('#tabModeSingle')?.addEventListener('click', () => {
    state.trainMode = 'single';
    $('#tabModeSingle')?.classList.add('is-active');
    $('#tabModeCompare')?.classList.remove('is-active');
    const sBox = $('#singlePassageBox'); if (sBox) sBox.hidden = false;
    const cBox = $('#comparePassageBox'); if (cBox) cBox.hidden = true;
    updateArcDisplay();
  });

  $('#tabModeCompare')?.addEventListener('click', () => {
    state.trainMode = 'compare';
    $('#tabModeCompare')?.classList.add('is-active');
    $('#tabModeSingle')?.classList.remove('is-active');
    const sBox = $('#singlePassageBox'); if (sBox) sBox.hidden = true;
    const cBox = $('#comparePassageBox'); if (cBox) cBox.hidden = false;
    updateCompareWordCounts();
    updateArcDisplay();
  });

  // 标杆对比示例一键填入 (NVIDIA: GS vs MS)
  $('#btnDemoComparePair')?.addEventListener('click', () => {
    if (($('#passageA')?.value.trim() || $('#passageB')?.value.trim()) && !confirm('用示例对比研报覆盖当前输入？')) return;
    if ($('#compareTarget')) $('#compareTarget').value = DEMO_COMPARE_PAIR.target;
    if ($('#brokerA')) $('#brokerA').value = DEMO_COMPARE_PAIR.brokerA;
    if ($('#passageA')) $('#passageA').value = DEMO_COMPARE_PAIR.passageA;
    if ($('#brokerB')) $('#brokerB').value = DEMO_COMPARE_PAIR.brokerB;
    if ($('#passageB')) $('#passageB').value = DEMO_COMPARE_PAIR.passageB;
    updateCompareWordCounts();
    setStatus('已载入英伟达 (Goldman Sachs vs Morgan Stanley) 标杆对比示例，点击「开始对比训练」即可体验。', 'ok');
  });

  // 研报库精选对比组
  $('#btnOpenComparePairs')?.addEventListener('click', () => {
    if (typeof window.rcsOpenResearchLibrary === 'function') {
      window.rcsOpenResearchLibrary('compare_pairs');
    }
  });

  // 对比槽 A / B 独立呼出研报智库
  $('#btnOpenPickerA')?.addEventListener('click', () => {
    if (typeof window.rcsOpenResearchLibrary === 'function') {
      window.rcsOpenResearchLibrary('A');
    }
  });
  $('#btnOpenPickerB')?.addEventListener('click', () => {
    if (typeof window.rcsOpenResearchLibrary === 'function') {
      window.rcsOpenResearchLibrary('B');
    }
  });

  // 对比选段智能切片器与清洗
  $('#btnSlicerA')?.addEventListener('click', () => {
    openTrainSlicerDialog('A');
  });
  $('#btnSlicerB')?.addEventListener('click', () => {
    openTrainSlicerDialog('B');
  });

  // 对比选段排版整理
  $('#btnCleanA')?.addEventListener('click', () => {
    const raw = $('#passageA')?.value || '';
    if (!raw.trim()) return;
    const { cleaned, stats } = typeof rcsCleanPassage === 'function' ? rcsCleanPassage(raw) : { cleaned: raw, stats: {} };
    if (cleaned !== raw) {
      $('#passageA').value = cleaned;
      updateCompareWordCounts();
      setStatus(`已整理研报 A 排版：修复 ${stats.fixedHyphens || 0} 处折行，合并 ${stats.joinedLines || 0} 处换行。`, 'ok');
    } else {
      setStatus('研报 A 排版规整，无需处理。', 'info');
    }
  });
  $('#btnCleanB')?.addEventListener('click', () => {
    const raw = $('#passageB')?.value || '';
    if (!raw.trim()) return;
    const { cleaned, stats } = typeof rcsCleanPassage === 'function' ? rcsCleanPassage(raw) : { cleaned: raw, stats: {} };
    if (cleaned !== raw) {
      $('#passageB').value = cleaned;
      updateCompareWordCounts();
      setStatus(`已整理研报 B 排版：修复 ${stats.fixedHyphens || 0} 处折行，合并 ${stats.joinedLines || 0} 处换行。`, 'ok');
    } else {
      setStatus('研报 B 排版规整，无需处理。', 'info');
    }
  });

  // 对比选段深度清洗（免责噪音剥离与断词修复）
  $('#btnDeepCleanA')?.addEventListener('click', () => {
    const raw = $('#passageA')?.value || '';
    if (!raw.trim()) return setStatus('请先粘贴研报 A 选段', 'err');
    if (typeof rcsDeepCleanPassage === 'function') {
      const res = rcsDeepCleanPassage(raw);
      $('#passageA').value = res.cleaned;
      updateCompareWordCounts();
      setStatus(`研报 A 深度清洗完成：剥离 ${res.disclaimersRemoved} 行免责噪音，修复 ${res.hyphensRepaired} 处断词（${res.cleanedWordCount} 词）。`, 'ok');
    }
  });
  $('#btnDeepCleanB')?.addEventListener('click', () => {
    const raw = $('#passageB')?.value || '';
    if (!raw.trim()) return setStatus('请先粘贴研报 B 选段', 'err');
    if (typeof rcsDeepCleanPassage === 'function') {
      const res = rcsDeepCleanPassage(raw);
      $('#passageB').value = res.cleaned;
      updateCompareWordCounts();
      setStatus(`研报 B 深度清洗完成：剥离 ${res.disclaimersRemoved} 行免责噪音，修复 ${res.hyphensRepaired} 处断词（${res.cleanedWordCount} 词）。`, 'ok');
    }
  });

  // 对比输入框事件监听
  $('#passageA')?.addEventListener('input', updateCompareWordCounts);
  $('#passageB')?.addEventListener('input', updateCompareWordCounts);
  $('#brokerA')?.addEventListener('input', updateCompareWordCounts);
  $('#brokerB')?.addEventListener('input', updateCompareWordCounts);
  $('#compareTarget')?.addEventListener('input', updateCompareWordCounts);

  // 阅读器对比 Tab 切换
  $('#tabReaderA')?.addEventListener('click', () => {
    state.readerCompareTab = 'A';
    $('#tabReaderA')?.classList.add('is-active');
    $('#tabReaderB')?.classList.remove('is-active');
    $('#tabReaderBoth')?.classList.remove('is-active');
    renderPassageReader();
  });
  $('#tabReaderB')?.addEventListener('click', () => {
    state.readerCompareTab = 'B';
    $('#tabReaderB')?.classList.add('is-active');
    $('#tabReaderA')?.classList.remove('is-active');
    $('#tabReaderBoth')?.classList.remove('is-active');
    renderPassageReader();
  });
  $('#tabReaderBoth')?.addEventListener('click', () => {
    state.readerCompareTab = 'both';
    $('#tabReaderBoth')?.classList.add('is-active');
    $('#tabReaderA')?.classList.remove('is-active');
    $('#tabReaderB')?.classList.remove('is-active');
    renderPassageReader();
  });

  $('#btnDemoPassage')?.addEventListener('click', () => {
    if ($('#passage').value.trim() && !confirm('用示例选段覆盖当前输入？')) return;
    $('#passage').value = DEMO_TRAIN_PASSAGE;
    updatePassageWordCount();
    setStatus('已载入示例选段，点击「开始训练」即可体验。', 'ok');
  });

  $('#btnCleanPassage')?.addEventListener('click', () => {
    const raw = $('#passage').value;
    if (!raw.trim()) return;
    const { cleaned, stats } = typeof rcsCleanPassage === 'function' ? rcsCleanPassage(raw) : { cleaned: raw, stats: {} };
    if (cleaned !== raw) {
      $('#passage').value = cleaned;
      updatePassageWordCount();
      setStatus(`已整理排版：修复 ${stats.fixedHyphens || 0} 处折行断词，合并 ${stats.joinedLines || 0} 处段内折行，整理后 ${stats.cleanedWords || 0} 词。`, 'ok');
    } else {
      setStatus('文本排版规整，无需处理。', 'info');
    }
  });

  $('#btnDeepCleanPassage')?.addEventListener('click', () => {
    const raw = $('#passage').value;
    if (!raw.trim()) return setStatus('请先粘贴英文选段', 'err');
    if (typeof rcsDeepCleanPassage === 'function') {
      const res = rcsDeepCleanPassage(raw);
      $('#passage').value = res.cleaned;
      updatePassageWordCount();
      setStatus(`深度清洗完成：剥离 ${res.disclaimersRemoved} 行免责噪音，修复 ${res.hyphensRepaired} 处断词，规整为 ${res.paragraphsCount} 段（${res.cleanedWordCount} 词）。`, 'ok');
    }
  });

  $('#passage').addEventListener('input', updatePassageWordCount);
  $('#passage').addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      $('#btnStart').click();
    }
  });

  $('#btnStart').addEventListener('click', () => {
    if (state.busy) return;
    const isCompare = rcsIsComparativeMode();
    if (isCompare) {
      const pA = ($('#passageA')?.value || '').trim();
      const pB = ($('#passageB')?.value || '').trim();
      if (!pA) return setStatus('请先粘贴或选入研报 A 选段', 'err');
      if (!pB) return setStatus('请先粘贴或选入研报 B 选段', 'err');
      const wA = pA.split(/\s+/).length;
      const wB = pB.split(/\s+/).length;
      if (wA < 40) return setStatus('研报 A 选段偏短（不足 40 词），撑不起对比训练', 'err');
      if (wB < 40) return setStatus('研报 B 选段偏短（不足 40 词），撑不起对比训练', 'err');
      if (state.rounds.length && !confirm('已有进行中的训练，开始新训练会清掉它。继续？')) return;
      state.passageA = pA;
      state.passageB = pB;
      state.brokerA = ($('#brokerA')?.value || '机构 A').trim();
      state.brokerB = ($('#brokerB')?.value || '机构 B').trim();
      state.compareTarget = ($('#compareTarget')?.value || '').trim();
      state.passage = `【${state.brokerA}】\n${pA}\n\n【${state.brokerB}】\n${pB}`;
    } else {
      const passage = $('#passage').value.trim();
      if (!passage) return setStatus('请先粘贴英文选段', 'err');
      if (passage.split(/\s+/).length < 60) return setStatus('选段太短（不足 60 词），撑不起一场训练', 'err');
      if (state.rounds.length && !confirm('已有进行中的训练，开始新训练会清掉它。继续？')) return;
      state.passage = passage;
    }
    state.genre = $('#genre').value;
    state.level = $('#tlevel').value;
    state.total = Number($('#totalRounds').value);
    state.rounds = [];
    state.finalReport = null;
    $('#session').innerHTML = '';
    $('#trainEmpty').style.display = 'none';
    genRound(1);
  });

  $('#btnReset').addEventListener('click', () => {
    if (!confirm('清除本次训练的全部进度？')) return;
    if (speechCtrl) speechCtrl.stop();
    localStorage.removeItem(TRAIN_KEY);
    state.rounds = [];
    state.finalReport = null;
    $('#session').innerHTML = '';
    $('#trainEmpty').style.display = '';
    const reader = $('#passageReaderView'); if (reader) reader.hidden = true;
    const inp = $('#passageInputView'); if (inp) inp.hidden = false;
    const arcBar = $('#arcTrackerBar'); if (arcBar) arcBar.hidden = true;
    updateExportBtn();
    setStatus('已重置，可以开始新一篇训练。');
  });

  // 原文阅读器交互控件
  let readerFontSize = 15.5;
  $('#btnZoomIn')?.addEventListener('click', () => {
    if (readerFontSize < 22) {
      readerFontSize += 1;
      const el = $('#passageReaderBody');
      if (el) el.style.fontSize = readerFontSize + 'px';
    }
  });
  $('#btnZoomOut')?.addEventListener('click', () => {
    if (readerFontSize > 13) {
      readerFontSize -= 1;
      const el = $('#passageReaderBody');
      if (el) el.style.fontSize = readerFontSize + 'px';
    }
  });
  $('#btnEditPassage')?.addEventListener('click', () => {
    if (speechCtrl) speechCtrl.stop();
    const r = $('#passageReaderView');
    const inp = $('#passageInputView');
    if (r && inp) {
      const showInp = inp.hidden;
      inp.hidden = !showInp;
      r.hidden = showInp;
    }
  });
  $('#btnReset2')?.addEventListener('click', () => {
    $('#btnReset').click();
  });
  $('#btnReaderTimer')?.addEventListener('click', (e) => {
    startReadTimer(e.currentTarget);
  });

  // 作答自动保存（防抖）+ 字数提示更新
  let ansTimer = null;
  $('#session').addEventListener('input', (e) => {
    if (e.target.closest('.ask-input')) return; // 追问输入不算作答
    if (e.target.classList.contains('tq-answer')) {
      const ta = e.target;
      const qid = ta.dataset.qid;
      const card = ta.closest('.round-card');
      const roundIdx = card ? Number(card.dataset.round) : -1;
      const q = state.rounds[roundIdx]?.gen?.questions?.find((x) => x.id === qid);
      const wcEl = ta.parentElement.querySelector(`.tq-wc[data-qid="${CSS.escape(qid)}"]`) || ta.nextElementSibling;
      if (wcEl && wcEl.classList.contains('tq-wc')) {
        const info = getTextareaWcInfo(ta.value, q);
        wcEl.textContent = info.text;
        wcEl.className = `tq-wc ${info.cls}`;
      }
    }
    const card = e.target.closest('.round-card');
    if (!card) return;
    clearTimeout(ansTimer);
    ansTimer = setTimeout(() => {
      const i = Number(card.dataset.round);
      if (state.rounds[i] && !state.rounds[i].grade) { collectAnswers(i); saveTrain(); }
    }, 600);
  });

  $('#session').addEventListener('click', async (e) => {
    // 题目原句与选段一键朗读
    const speakBtn = e.target.closest('.btn-speak-inline');
    if (speakBtn && speakBtn.dataset.speak) {
      if (!speechCtrl) initSpeechController();
      if (speechCtrl) speechCtrl.speakSnippet(speakBtn.dataset.speak);
      return;
    }

    // 题文联动高亮：点击引文或定位按钮在左侧阅读器中居中高亮
    const quoteTrigger = e.target.closest('[data-quote]');
    if (quoteTrigger && !e.target.closest('.tq-answer, .ask-input, .btn-submit, .btn-regen, .btn-ask, .btn-speak-inline, .btn-syntax-tree')) {
      const quote = quoteTrigger.dataset.quote;
      if (quote) highlightPassageText(quote);
    }

    // 长难句句法挂靠拓扑展开/折叠
    const syntaxBtn = e.target.closest('.btn-syntax-tree');
    if (syntaxBtn && syntaxBtn.dataset.sentence) {
      const parentTq = syntaxBtn.closest('.tq');
      const container = parentTq?.querySelector('.syntax-tree-container');
      if (container) {
        if (!container.hidden) {
          container.hidden = true;
          syntaxBtn.textContent = '🌳 句法拓扑';
        } else {
          if (!container.innerHTML.trim() && typeof rcsRenderSyntaxVisualizerHtml === 'function') {
            container.innerHTML = rcsRenderSyntaxVisualizerHtml({ text: syntaxBtn.dataset.sentence });
          }
          container.hidden = false;
          syntaxBtn.textContent = '✕ 收起拓扑';
        }
      }
      return;
    }

    const submit = e.target.closest('.btn-submit');
    if (submit) return submitRound(Number(submit.dataset.round));
    const regen = e.target.closest('.btn-regen');
    if (regen) return regenRound(Number(regen.dataset.round));
    const timer = e.target.closest('.btn-timer');
    if (timer) return startReadTimer(timer);
    const ask = e.target.closest('.btn-ask');
    if (ask) {
      const input = ask.parentElement.querySelector('.ask-input');
      return askCoach(Number(ask.dataset.round), ask.dataset.qid, input);
    }
    const next = e.target.closest('.btn-next');
    if (next && !state.busy) {
      next.disabled = true;
      const ok = await genRound(Number(next.dataset.round) + 2);
      if (!ok) next.disabled = false; else next.hidden = true;
      return;
    }
    const finish = e.target.closest('.btn-finish');
    if (finish) { finish.disabled = true; renderSummaryIfDone(); }
  });

  // 快捷键支持
  $('#session').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.classList.contains('ask-input')) {
      e.preventDefault();
      const btn = e.target.parentElement.querySelector('.btn-ask');
      if (btn) btn.click();
    } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && e.target.classList.contains('tq-answer')) {
      e.preventDefault();
      const card = e.target.closest('.round-card');
      if (card) {
        const btn = card.querySelector('.btn-submit');
        if (btn && !btn.disabled && !btn.hidden) btn.click();
      }
    }
  });

  $('#btnCopyMd')?.addEventListener('click', copyMarkdown);
  $('#btnExportMd').addEventListener('click', exportMarkdown);

  // 原生 Web Speech 伴读工具条事件绑定
  $('#btnTtsPlay')?.addEventListener('click', () => {
    if (!speechCtrl) initSpeechController();
    if (!speechCtrl) return;
    if (speechCtrl.state.status === 'playing') {
      speechCtrl.pause();
    } else if (speechCtrl.state.status === 'paused') {
      speechCtrl.resume();
    } else {
      if (rcsIsComparativeMode()) {
        const tab = state.readerCompareTab || 'A';
        if (tab === 'A') {
          if (state.passageA) speechCtrl.playFull(state.passageA);
        } else if (tab === 'B') {
          if (state.passageB) {
            const altVoice = ($('#ttsVoice')?.value === 'us' ? 'uk' : 'us');
            speechCtrl.playParagraph(100, state.passageB, { accent: altVoice });
          }
        } else {
          // 双栏并排模式：双角色多模态演播 (Broker A: 主口音 / Broker B: 互补口音)
          const baseVoice = $('#ttsVoice')?.value || 'us';
          const altVoice = baseVoice === 'us' ? 'uk' : 'us';
          if (typeof speechCtrl.playComparative === 'function') {
            speechCtrl.playComparative(state.passageA, state.passageB, {
              accentA: baseVoice,
              accentB: altVoice,
            });
          } else {
            speechCtrl.playFull(state.passage);
          }
        }
      } else {
        if (state.passage) speechCtrl.playFull(state.passage);
      }
    }
  });

  $('#btnTtsStop')?.addEventListener('click', () => {
    if (speechCtrl) speechCtrl.stop();
  });

  $('#ttsVoice')?.addEventListener('change', (e) => {
    if (!speechCtrl) initSpeechController();
    if (speechCtrl) speechCtrl.setAccent(e.target.value);
  });

  $('#ttsRate')?.addEventListener('change', (e) => {
    if (!speechCtrl) initSpeechController();
    if (speechCtrl) speechCtrl.setRate(e.target.value);
  });

  // 单段朗读代理监听 (点击 ¶ 旁 🔊) 与 单词即点即查 (.rw)
  $('#passageReaderBody')?.addEventListener('click', (e) => {
    const btn = e.target.closest('.btn-para-speech');
    if (btn && btn.dataset.pIdx !== undefined) {
      const pIdx = Number(btn.dataset.pIdx);
      let paraText = '';
      let accent = $('#ttsVoice')?.value || 'us';

      if (rcsIsComparativeMode()) {
        if (pIdx < 100) {
          const parasA = (state.passageA || '').split(/\n\s*\n+/).map((p) => p.trim()).filter(Boolean);
          paraText = parasA[pIdx] || '';
          accent = $('#ttsVoice')?.value || 'us';
        } else {
          const parasB = (state.passageB || '').split(/\n\s*\n+/).map((p) => p.trim()).filter(Boolean);
          paraText = parasB[pIdx - 100] || '';
          // 机构 B 采用互补口音，突出双机构演播温差
          accent = ($('#ttsVoice')?.value === 'us' ? 'uk' : 'us');
        }
      } else {
        const paragraphs = (state.passage || '').split(/\n\s*\n+/).map((p) => p.trim()).filter(Boolean);
        paraText = paragraphs[pIdx] || '';
      }

      if (paraText) {
        if (!speechCtrl) initSpeechController();
        if (speechCtrl) speechCtrl.playParagraph(pIdx, paraText, { accent });
      }
      return;
    }

    const rw = e.target.closest('.rw');
    if (rw) {
      e.stopPropagation();
      const sentSpan = rw.closest('.ps-sent');
      const sentence = sentSpan ? sentSpan.textContent.trim() : '';
      showWordPopover(rw.textContent, rw, sentence);
      return;
    }
  });

  // 点击外部、滚动、按 Esc 关闭点词 Popover
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#wordPopover') && !e.target.closest('.rw')) {
      hideWordPopover();
    }
  });
  $('#passageReaderBody')?.addEventListener('scroll', hideWordPopover, { passive: true });
  window.addEventListener('resize', hideWordPopover, { passive: true });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hideWordPopover();
  });

  // Popover 内部按钮
  $('#popoverBtnClose')?.addEventListener('click', hideWordPopover);
  $('#popoverBtnSpeak')?.addEventListener('click', () => {
    if (!currentPopoverWord) return;
    if (!speechCtrl) initSpeechController();
    if (speechCtrl) speechCtrl.speakSnippet(currentPopoverWord.word);
  });
  $('#popoverBtnAdd')?.addEventListener('click', () => {
    if (!currentPopoverWord) return;
    if (typeof rcsAddVocabWord === 'function') {
      rcsAddVocabWord({
        word: currentPopoverWord.word,
        lemma: currentPopoverWord.lemma,
        ipa: currentPopoverWord.ipa,
        pos: currentPopoverWord.pos,
        cn: currentPopoverWord.cn,
        ctx: currentPopoverWord.ctx,
        sentenceEn: currentPopoverSentence,
        deckTitle: state.rounds[0]?.gen?.theme || '外刊研报精读',
      });
    }
    const addBtn = $('#popoverBtnAdd');
    if (addBtn) {
      addBtn.textContent = '✓ 已在生词本';
      addBtn.disabled = true;
    }
    updateLedgerBadge();
    updateReaderVocabHighlights();
    if (activeDrawerTab === 'vocab') {
      renderDrawerVocab();
    }
    setStatus(`已将 "${currentPopoverWord.word}" 存入生词宝库`, 'ok');
  });

  // 文内生词高亮标记开关
  $('#btnToggleVocabHl')?.addEventListener('click', () => {
    showVocabHl = !showVocabHl;
    $('#btnToggleVocabHl')?.classList.toggle('is-active', showVocabHl);
    updateReaderVocabHighlights();
    setStatus(showVocabHl ? '已高亮正文中的生词' : '已关闭正文生词标记', 'info');
  });

  // 弱点档案与 NotebookLM 协同
  $('#btnOpenDrawer')?.addEventListener('click', openDrawer);
  $('#btnCloseDrawer')?.addEventListener('click', closeDrawer);
  $('#drawerBackdrop')?.addEventListener('click', closeDrawer);
  $('#btnNotebookLM')?.addEventListener('click', openNotebookLMDialog);
  $('#btnCloseNlmDialog')?.addEventListener('click', () => $('#notebooklmDialog').close());

  $('#btnDialogExportCurrent')?.addEventListener('click', () => {
    exportSessionNotebookLM();
    $('#notebooklmDialog').close();
  });
  $('#btnDialogExportAll')?.addEventListener('click', () => {
    exportAllMistakesNotebookLM();
    $('#notebooklmDialog').close();
  });
  $('#btnExportSessionNLM')?.addEventListener('click', exportSessionNotebookLM);
  $('#btnExportAllNLM')?.addEventListener('click', exportAllMistakesNotebookLM);
  $('#btnCopySkillErrorLog')?.addEventListener('click', async () => {
    const ledger = getLedger();
    if (!ledger.length) return setStatus('当前弱点档案为空，暂无错题可复制', 'err');
    if (typeof rcsExportSkillErrorLog === 'function') {
      const log = rcsExportSkillErrorLog(ledger);
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(log);
        } else {
          const ta = document.createElement('textarea');
          ta.value = log;
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
        }
        setStatus(`已复制 ${ledger.length} 条错题记录（已转为 SKILL.md Section 7 标准单行日志）`, 'ok');
      } catch {
        setStatus('复制失败，请手动划选复制', 'err');
      }
    }
  });
  $('#btnClearMistakes')?.addEventListener('click', clearAllMistakes);

  // 抽屉分类筛选胶囊
  $('#drawerCategoryPills')?.addEventListener('click', (e) => {
    const pill = e.target.closest('.filter-pill');
    if (!pill || pill.dataset.cat === undefined) return;
    $('#drawerCategoryPills').querySelectorAll('.filter-pill').forEach((p) => p.classList.remove('is-active'));
    pill.classList.add('is-active');
    drawerFilter.category = pill.dataset.cat;
    renderDrawerMistakes();
  });

  $('#drawerStatusFilter')?.addEventListener('change', (e) => {
    drawerFilter.status = e.target.value;
    renderDrawerMistakes();
  });

  let searchTimer = null;
  $('#drawerSearchInput')?.addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      drawerFilter.keyword = e.target.value;
      renderDrawerMistakes();
    }, 250);
  });

  // 抽屉内卡片委托交互（攻克状态切换、原文定位、原句朗读）
  $('#drawerMistakesList')?.addEventListener('click', (e) => {
    const toggle = e.target.closest('.btn-toggle-mastered');
    if (toggle && toggle.dataset.id) {
      return toggleMistakeStatus(toggle.dataset.id);
    }
    const locate = e.target.closest('.btn-locate-mistake');
    if (locate && locate.dataset.quote) {
      highlightPassageText(locate.dataset.quote);
      closeDrawer();
      return;
    }
    const speak = e.target.closest('.btn-speak-inline');
    if (speak && speak.dataset.speak) {
      if (!speechCtrl) initSpeechController();
      if (speechCtrl) speechCtrl.speakSnippet(speak.dataset.speak);
      return;
    }
  });

  // 抽屉 Tab 切换 (🎯 弱点错题 vs 📖 生词宝库)
  $('#tabMistakes')?.addEventListener('click', () => switchDrawerTab('mistakes'));
  $('#tabVocab')?.addEventListener('click', () => switchDrawerTab('vocab'));

  // 生词抽屉筛选与搜索
  $('#drawerVocabStatusFilter')?.addEventListener('change', (e) => {
    drawerVocabFilter.status = e.target.value;
    renderDrawerVocab();
  });
  let vocabSearchTimer = null;
  $('#drawerVocabSearchInput')?.addEventListener('input', (e) => {
    clearTimeout(vocabSearchTimer);
    vocabSearchTimer = setTimeout(() => {
      drawerVocabFilter.keyword = e.target.value;
      renderDrawerVocab();
    }, 250);
  });

  // 生词抽屉卡片交互代理（攻克切换、删除、发音）
  $('#drawerVocabList')?.addEventListener('click', (e) => {
    const toggle = e.target.closest('.btn-vocab-toggle');
    if (toggle && toggle.dataset.id) {
      if (typeof rcsToggleVocabStatus === 'function') rcsToggleVocabStatus(toggle.dataset.id);
      renderDrawerVocab();
      updateLedgerBadge();
      return;
    }
    const del = e.target.closest('.btn-vocab-del');
    if (del && del.dataset.id) {
      if (typeof rcsRemoveVocabWord === 'function') rcsRemoveVocabWord(del.dataset.id);
      renderDrawerVocab();
      updateLedgerBadge();
      updateReaderVocabHighlights();
      return;
    }
    const speak = e.target.closest('.btn-vocab-speak');
    if (speak && speak.dataset.word) {
      if (!speechCtrl) initSpeechController();
      if (speechCtrl) speechCtrl.speakSnippet(speak.dataset.word);
      return;
    }
  });

  // 生词导出与清空
  $('#btnExportAnkiCsv')?.addEventListener('click', exportVocabAnkiCsv);
  $('#btnExportVocabNLM')?.addEventListener('click', exportVocabNotebookLM);
  $('#btnClearVocab')?.addEventListener('click', clearAllVocab);

  // NotebookLM Prompt 卡片点击一键复制
  $('#nlmPromptsGrid')?.addEventListener('click', async (e) => {
    const card = e.target.closest('.nlm-prompt-card');
    if (!card || !card.dataset.prompt) return;
    const text = card.dataset.prompt;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setStatus('Prompt 已复制到剪贴板！可在 NotebookLM 对话框中直接粘贴使用', 'ok');
    } catch {
      setStatus('复制失败，请手动划选复制', 'err');
    }
  });

  $('#btnSettings').addEventListener('click', () => $('#settingsDialog').showModal());
  $('#btnSettingsClose').addEventListener('click', () => {
    saveSettings();
    $('#settingsDialog').close();
    setStatus('设置已保存', 'ok');
  });

  // 长文智能切片弹窗
  $('#btnOpenSlicer')?.addEventListener('click', () => openTrainSlicerDialog('single'));
  $('#btnTriggerSlicer')?.addEventListener('click', () => openTrainSlicerDialog('single'));
  $('#btnSlicerClose')?.addEventListener('click', () => $('#slicerDialog')?.close());
  $('#btnSlicerDismiss')?.addEventListener('click', () => $('#slicerDialog')?.close());
  $('#btnRunSlicer')?.addEventListener('click', renderTrainSlicerResults);

  // 移动端单手操作底栏
  $('#mBtnPlayFull')?.addEventListener('click', () => $('#btnTtsPlay')?.click());
  $('#mBtnToggleVocab')?.addEventListener('click', () => $('#btnToggleVocabHl')?.click());
  $('#mBtnDrawer')?.addEventListener('click', () => openDrawer());
  $('#mBtnSettings')?.addEventListener('click', () => $('#settingsDialog')?.showModal());

  // 移动端抽屉下拉阻尼收起手势
  if (typeof rcsInitDrawerTouchDismiss === 'function') {
    rcsInitDrawerTouchDismiss($('#mistakeDrawer'), $('#drawerDragHandle'), closeDrawer);
  }

  // 智能完形填空模式开关
  $('#btnToggleCloze')?.addEventListener('click', () => {
    isClozeMode = !isClozeMode;
    $('#btnToggleCloze')?.classList.toggle('is-active', isClozeMode);
    renderPassageReader();
    setStatus(isClozeMode ? '已开启【智能挖空回忆模式】点击空白处可翻牌检验' : '已返回正常精读模式', 'info');
  });

  // 阅读器点击代理（完形填空翻牌 & 跟读唤起）
  $('#passageReaderBody')?.addEventListener('click', (e) => {
    const slot = e.target.closest('.cloze-slot');
    if (slot) {
      const isRev = slot.classList.contains('is-revealed');
      if (!isRev) {
        slot.classList.add('is-revealed');
        const mask = slot.querySelector('.cloze-mask');
        const rev = slot.querySelector('.cloze-revealed');
        if (mask) mask.style.display = 'none';
        if (rev) rev.style.display = 'inline';
        slot.title = '已翻牌检验 · 再次点击可将此盲区词收录至弱点档案';
      } else if (!slot.dataset.logged && typeof rcsCreateClozeMistake === 'function' && typeof rcsAddMistake === 'function') {
        const rev = slot.querySelector('.cloze-revealed');
        const targetWord = slot.dataset.word || rev?.textContent || '';
        const paraText = slot.closest('.para-text')?.textContent || '';
        const m = rcsCreateClozeMistake({
          targetWord,
          userGuess: '（挖空回想盲区）',
          sentence: paraText,
          category: slot.dataset.cat || 'confusables',
          genre: state.genre || '投行研报',
        });
        rcsAddMistake(m);
        slot.dataset.logged = '1';
        slot.title = '✓ 已收录至弱点档案';
        updateLedgerBadge();
        setStatus(`已将挖空盲区词 "${targetWord}" 收录至弱点档案`, 'ok');
      }
      return;
    }

    const shadowBtn = e.target.closest('.btn-shadow-trigger');
    if (shadowBtn && shadowBtn.dataset.sentence) {
      openShadowDialog(shadowBtn.dataset.sentence);
      return;
    }
  });

  // 个人精读成长看板
  $('#btnDashboard')?.addEventListener('click', openDashboardDialog);
  $('#btnDashClose')?.addEventListener('click', () => $('#dashDialog')?.close());
  $('#btnDashClose2')?.addEventListener('click', () => $('#dashDialog')?.close());

  // 艾宾浩斯间隔重复 3D 闪卡复习
  $('#btnSrsReview')?.addEventListener('click', openSrsReviewDialog);
  $('#btnSrsClose')?.addEventListener('click', () => $('#srsDialog')?.close());

  // 华尔街核心财务估值术语库
  $('#btnFinGlossary')?.addEventListener('click', openFinGlossaryDialog);
  $('#btnFinGlossaryClose')?.addEventListener('click', () => $('#finGlossaryDialog')?.close());
  $('#btnFinGlossaryClose2')?.addEventListener('click', () => $('#finGlossaryDialog')?.close());

  initShadowEvents();

  updateLedgerBadge();
}

// ---------- 口语跟读与发音评测 ----------
let shadowController = null;
let currentShadowSentence = '';
let currentShadowResult = null;

function openShadowDialog(sentence) {
  currentShadowSentence = sentence;
  currentShadowResult = null;
  const dialog = $('#shadowDialog');
  if (!dialog) return;
  $('#shadowTargetSentence').textContent = sentence;
  $('#shadowInterimText').textContent = '点击下方麦克风，清晰朗读上方英文句子';
  $('#shadowResultBox').style.display = 'none';
  $('#btnShadowRecord')?.classList.remove('is-recording');
  dialog.showModal();
}

function initShadowEvents() {
  if (typeof rcsCreateShadowController === 'function') {
    shadowController = rcsCreateShadowController({ lang: 'en-US' });
  }

  $('#btnShadowClose')?.addEventListener('click', () => {
    if (shadowController && shadowController.isListening()) shadowController.stop();
    $('#shadowDialog')?.close();
  });

  $('#btnShadowRecord')?.addEventListener('click', () => {
    if (!shadowController) {
      alert('当前浏览器环境不支持原生语音识别，建议在 Chrome / Edge 中体验');
      return;
    }
    const btn = $('#btnShadowRecord');
    if (shadowController.isListening()) {
      shadowController.stop();
      btn.classList.remove('is-recording');
    } else {
      btn.classList.add('is-recording');
      $('#shadowInterimText').textContent = '正在聆听录音，请清晰跟读…';
      shadowController.start(currentShadowSentence, {
        onInterim: (txt) => {
          $('#shadowInterimText').textContent = txt || '正在聆听…';
        },
        onComplete: (res) => {
          btn.classList.remove('is-recording');
          currentShadowResult = res;
          $('#shadowInterimText').textContent = `跟读识别结果："${res.spokenText}"`;
          const scoreEl = $('#shadowScoreBadge');
          if (scoreEl) {
            scoreEl.className = `shadow-score-badge shadow-score-${res.rating}`;
            scoreEl.textContent = `★ 吻合度 ${res.score}% (${res.rating === 'excellent' ? '优异' : res.rating === 'good' ? '良好' : '需强化'})`;
          }
          const flow = $('#shadowWordsFlow');
          if (flow) {
            flow.innerHTML = res.words.map((w) =>
              `<span class="shadow-word-tag shadow-word-${w.status}" title="${w.status}">${esc(w.word)}</span>`
            ).join(' ');
          }
          $('#shadowResultBox').style.display = 'block';
        },
        onError: (err) => {
          btn.classList.remove('is-recording');
          $('#shadowInterimText').textContent = `录音提示：${err}`;
        }
      });
    }
  });

  $('#btnSaveShadowMistake')?.addEventListener('click', () => {
    if (!currentShadowResult) return;
    if (typeof rcsCreateShadowMistake === 'function' && typeof rcsAddMistake === 'function') {
      const mistake = rcsCreateShadowMistake(currentShadowResult, currentShadowSentence, state.genre || '口语跟读');
      rcsAddMistake(mistake);
      updateLedgerBadge();
      setStatus('已成功收录跟读难句至弱点档案', 'ok');
      $('#shadowDialog')?.close();
    }
  });
}

// ---------- 个人精读成长画像 ----------
function openDashboardDialog() {
  const dialog = $('#dashDialog');
  if (!dialog) return;
  if (typeof rcsAggregateDashboardStats === 'function' && typeof rcsRenderDashboardContent === 'function') {
    const stats = rcsAggregateDashboardStats();
    $('#dashBody').innerHTML = rcsRenderDashboardContent(stats);
  }
  dialog.showModal();
}

// ---------- 华尔街核心财务估值术语库与研报指标速查 ----------
function openFinGlossaryDialog() {
  const dialog = $('#finGlossaryDialog');
  if (!dialog) return;

  function renderList(terms, metrics = []) {
    const body = $('#finGlossaryBody');
    if (!body) return;
    if (typeof rcsRenderFinancialDrawerHtml === 'function') {
      body.innerHTML = rcsRenderFinancialDrawerHtml(terms, metrics);
    }
    const countEl = $('#finGlossaryCount');
    if (countEl) countEl.textContent = terms.length;
  }

  const allTerms = (typeof RCS_FINANCIAL_GLOSSARY !== 'undefined') ? RCS_FINANCIAL_GLOSSARY : [];
  renderList(allTerms);

  const searchInput = $('#finSearchInput');
  if (searchInput) {
    searchInput.value = '';
    searchInput.oninput = () => {
      const q = searchInput.value.trim().toLowerCase();
      if (!q) {
        renderList(allTerms);
      } else {
        const filtered = allTerms.filter(t =>
          t.term.toLowerCase().includes(q) ||
          t.cn.toLowerCase().includes(q) ||
          t.definition.toLowerCase().includes(q)
        );
        renderList(filtered);
      }
    };
  }

  const btnDetect = $('#btnDetectPassageFin');
  if (btnDetect) {
    btnDetect.onclick = () => {
      const curText = [
        $('#passage')?.value || '',
        state?.passage || '',
        $('#passageA')?.value || '',
        $('#passageB')?.value || '',
        state?.passageA || '',
        state?.passageB || ''
      ].join(' ');
      const detected = (typeof rcsDetectFinancialTerms === 'function') ? rcsDetectFinancialTerms(curText) : [];
      const metrics = (typeof rcsExtractConsensusMetrics === 'function') ? rcsExtractConsensusMetrics(curText) : [];
      renderList(detected.length ? detected : allTerms, metrics);
    };
  }

  dialog.showModal();
}

// ---------- 训练端长文智能切片建议器 ----------

let trainSlicerParagraphs = [];
let trainSlicerTarget = 'single'; // 'single' | 'A' | 'B'

function openTrainSlicerDialog(target = 'single') {
  trainSlicerTarget = target;
  const dlg = $('#slicerDialog');
  if (!dlg) return;
  const input = $('#slicerInput');
  let curPassage = '';
  if (target === 'A') {
    curPassage = ($('#passageA')?.value || '').trim();
  } else if (target === 'B') {
    curPassage = ($('#passageB')?.value || '').trim();
  } else {
    curPassage = ($('#passage')?.value || '').trim();
  }
  if (curPassage && (!input.value || input.value.trim() === '')) {
    input.value = curPassage;
  }
  renderTrainSlicerResults();
  dlg.showModal();
}

function renderTrainSlicerResults() {
  const text = ($('#slicerInput')?.value || '').trim();
  const statsEl = $('#slicerStats');
  const box = $('#slicerCardsList');
  if (!box) return;

  if (!text) {
    if (statsEl) statsEl.textContent = '未输入长文';
    box.innerHTML = `
      <div style="color:var(--ink-soft);font-size:13px;text-align:center;padding:24px;">
        在上方粘贴研报或外刊长文（1000~3000 词），点击「🚀 分析并推荐选段」
      </div>`;
    return;
  }

  trainSlicerParagraphs = rcsSplitParagraphs(text);
  const totalWords = (text.match(/[A-Za-z0-9]+(?:['’\-][A-Za-z0-9]+)*/g) || []).length;
  if (statsEl) {
    statsEl.textContent = `全文共 ${trainSlicerParagraphs.length} 个有效段落 · ${totalWords} 词`;
  }

  const res = rcsFindGoldenSlices(text);
  if (!res.slices || !res.slices.length) {
    box.innerHTML = `
      <div style="color:var(--ink-soft);font-size:13px;text-align:center;padding:24px;">
        ${res.message || '未找到合适篇幅的候选选段，可尝试调整原文或直接选段'}
      </div>`;
    return;
  }

  box.innerHTML = '';
  res.slices.forEach((slice, idx) => {
    const card = document.createElement('div');
    card.className = `slice-card${idx === 0 ? ' is-top' : ''}`;

    const topRow = document.createElement('div');
    topRow.className = 'slice-card-top';

    const titleRow = document.createElement('div');
    titleRow.className = 'slice-title-row';
    const rankEl = document.createElement('span');
    rankEl.className = 'slice-rank';
    rankEl.textContent = slice.label || `黄金选段 #${idx + 1}`;
    const scoreBadge = document.createElement('span');
    scoreBadge.className = 'slice-score-badge';
    scoreBadge.textContent = `${slice.score} 分推荐`;
    titleRow.append(rankEl, scoreBadge);

    const metaEl = document.createElement('div');
    metaEl.className = 'slice-meta';
    metaEl.textContent = `${slice.wordCount} 词 · 预计 5 轮训练完整支撑 · ${slice.paraCount} 个段落`;
    topRow.append(titleRow, metaEl);

    const tagsRow = document.createElement('div');
    tagsRow.className = 'slice-tags';
    (slice.traits || []).forEach((t) => {
      const tag = document.createElement('span');
      tag.className = 'slice-tag';
      tag.textContent = t;
      tagsRow.append(tag);
    });

    const previewEl = document.createElement('div');
    previewEl.className = 'slice-preview';
    previewEl.innerHTML = rcsHighlightSliceHtml(slice.text, slice.markers);

    const actionsRow = document.createElement('div');
    actionsRow.className = 'slice-actions';

    const btnAdopt = document.createElement('button');
    btnAdopt.className = `btn ${idx === 0 ? 'btn-accent' : 'btn-sm'}`;
    btnAdopt.textContent = `✓ 采用此段开始精读训练 (${slice.wordCount} 词)`;
    btnAdopt.addEventListener('click', () => {
      if (trainSlicerTarget === 'A') {
        $('#passageA').value = slice.text;
        updateCompareWordCounts();
        setStatus(`已采用选段至研报 A（第 ${slice.startParaIndex + 1}–${slice.endParaIndex + 1} 段，${slice.wordCount} 词）✓`, 'ok');
      } else if (trainSlicerTarget === 'B') {
        $('#passageB').value = slice.text;
        updateCompareWordCounts();
        setStatus(`已采用选段至研报 B（第 ${slice.startParaIndex + 1}–${slice.endParaIndex + 1} 段，${slice.wordCount} 词）✓`, 'ok');
      } else {
        $('#passage').value = slice.text;
        updatePassageWordCount();
        setStatus(`已采用选段（第 ${slice.startParaIndex + 1}–${slice.endParaIndex + 1} 段，${slice.wordCount} 词）✓ 可直接点击「开始训练」`, 'ok');
      }
      $('#slicerDialog')?.close();
    });

    const expandBtns = document.createElement('div');
    expandBtns.className = 'slice-expand-btns';

    if (slice.startParaIndex > 0) {
      const btnPrev = document.createElement('button');
      btnPrev.className = 'btn btn-ghost btn-xs';
      btnPrev.textContent = '+ 前一段';
      btnPrev.title = '向前提纳前一个自然段';
      btnPrev.addEventListener('click', () => {
        adjustTrainSliceWindow(slice.startParaIndex - 1, slice.endParaIndex);
      });
      expandBtns.append(btnPrev);
    }
    if (slice.endParaIndex < trainSlicerParagraphs.length - 1) {
      const btnNext = document.createElement('button');
      btnNext.className = 'btn btn-ghost btn-xs';
      btnNext.textContent = '+ 后一段';
      btnNext.title = '向后容纳后一个自然段';
      btnNext.addEventListener('click', () => {
        adjustTrainSliceWindow(slice.startParaIndex, slice.endParaIndex + 1);
      });
      expandBtns.append(btnNext);
    }

    actionsRow.append(btnAdopt, expandBtns);
    card.append(topRow, tagsRow, previewEl, actionsRow);
    box.append(card);
  });
}

function adjustTrainSliceWindow(startIdx, endIdx) {
  if (!trainSlicerParagraphs.length) return;
  const analysis = rcsAnalyzeWindow(trainSlicerParagraphs, startIdx, endIdx);
  if (!analysis) return;
  analysis.label = `微调选段（第 ${startIdx + 1}–${endIdx + 1} 段）`;

  const box = $('#slicerCardsList');
  if (!box) return;
  const existingCustom = box.querySelector('.slice-card-custom');
  if (existingCustom) existingCustom.remove();

  const card = document.createElement('div');
  card.className = 'slice-card slice-card-custom is-top';
  card.style.borderColor = 'var(--accent)';

  const topRow = document.createElement('div');
  topRow.className = 'slice-card-top';

  const titleRow = document.createElement('div');
  titleRow.className = 'slice-title-row';
  const rankEl = document.createElement('span');
  rankEl.className = 'slice-rank';
  rankEl.textContent = `✨ ${analysis.label}`;
  const scoreBadge = document.createElement('span');
  scoreBadge.className = 'slice-score-badge';
  scoreBadge.textContent = `${analysis.score} 分微调`;
  titleRow.append(rankEl, scoreBadge);

  const metaEl = document.createElement('div');
  metaEl.className = 'slice-meta';
  metaEl.textContent = `${analysis.wordCount} 词 · ${analysis.paraCount} 个段落`;
  topRow.append(titleRow, metaEl);

  const tagsRow = document.createElement('div');
  tagsRow.className = 'slice-tags';
  (analysis.traits || []).forEach((t) => {
    const tag = document.createElement('span');
    tag.className = 'slice-tag';
    tag.textContent = t;
    tagsRow.append(tag);
  });

  const previewEl = document.createElement('div');
  previewEl.className = 'slice-preview';
  previewEl.innerHTML = rcsHighlightSliceHtml(analysis.text, analysis.markers);

  const actionsRow = document.createElement('div');
  actionsRow.className = 'slice-actions';

  const btnAdopt = document.createElement('button');
  btnAdopt.className = 'btn btn-accent btn-sm';
  btnAdopt.textContent = `✓ 采用调整后选段 (${analysis.wordCount} 词)`;
  btnAdopt.addEventListener('click', () => {
    if (trainSlicerTarget === 'A') {
      $('#passageA').value = analysis.text;
      updateCompareWordCounts();
      setStatus(`已采用微调选段至研报 A（${analysis.wordCount} 词）✓`, 'ok');
    } else if (trainSlicerTarget === 'B') {
      $('#passageB').value = analysis.text;
      updateCompareWordCounts();
      setStatus(`已采用微调选段至研报 B（${analysis.wordCount} 词）✓`, 'ok');
    } else {
      $('#passage').value = analysis.text;
      updatePassageWordCount();
      setStatus(`已采用微调选段（${analysis.wordCount} 词）✓ 可直接点击「开始训练」`, 'ok');
    }
    $('#slicerDialog')?.close();
  });

  const expandBtns = document.createElement('div');
  expandBtns.className = 'slice-expand-btns';
  if (startIdx > 0) {
    const btnP = document.createElement('button');
    btnP.className = 'btn btn-ghost btn-xs';
    btnP.textContent = '+ 前一段';
    btnP.addEventListener('click', () => adjustTrainSliceWindow(startIdx - 1, endIdx));
    expandBtns.append(btnP);
  }
  if (endIdx < trainSlicerParagraphs.length - 1) {
    const btnN = document.createElement('button');
    btnN.className = 'btn btn-ghost btn-xs';
    btnN.textContent = '+ 后一段';
    btnN.addEventListener('click', () => adjustTrainSliceWindow(startIdx, endIdx + 1));
    expandBtns.append(btnN);
  }

  actionsRow.append(btnAdopt, expandBtns);
  card.append(topRow, tagsRow, previewEl, actionsRow);
  box.prepend(card);
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  loadSettings();
  bind();
  if (!resumeTrain()) {
    updatePassageWordCount();
    setStatus('就绪。粘贴选段开始训练；训练素材仅本机自用，与制卡发布互不相干。');
  }
  updateLedgerBadge();
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    ARC5,
    ARC3,
    ARC_RESEARCH_5,
    ARC_RESEARCH_3,
    ARC_COMPARE_5,
    ARC_COMPARE_3,
    ARC_AI4S_5,
    ARC_AI4S_3,
    DEMO_COMPARE_PAIR,
    rcsIsResearchGenre,
    rcsIsAi4sGenre,
    rcsIsComparativeMode,
    rcsGetArc,
    rcsGetComparativeArc,
    rcsBuildResearchPromptRules,
    rcsBuildComparativePromptRules,
    rcsBuildAi4sPromptRules,
  };
}
