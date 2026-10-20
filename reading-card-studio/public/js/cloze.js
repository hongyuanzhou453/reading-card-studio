// 智能完形填空与主动回忆流 (Cloze Retrieval & Active Recall Stream)
// 纯原生 JavaScript，零 npm 依赖，可在浏览器与 Node.js 测试环境同构运行。
//
// 核心定位：
// 将研报与外刊的「被动通读」升级为「高强度主动提取记忆（Active Recall）」。
// 自动针对材料中的对冲词（hedging）、论证逻辑词（logic）与重点金融专业词汇（vocab）
// 进行智能挖空，支持首字母轻提示、4选1多项选择、交互翻牌与自动收录错题。

(function (global) {
  'use strict';

  // 基础备选核心对冲词与逻辑词（当 slicer.js 未加载时的安全回退）
  const DEFAULT_HEDGING_TERMS = [
    'suggest', 'indicates', 'indicated', 'appear', 'imply', 'could', 'would', 'might',
    'likely', 'unlikely', 'plausible', 'cautious', 'prudent', 'potential', 'apparently',
    'tentative', 'moderate', 'conceivably'
  ];

  const DEFAULT_LOGIC_TERMS = [
    'however', 'although', 'nevertheless', 'nonetheless', 'whereas', 'despite',
    'therefore', 'consequently', 'accordingly', 'hence', 'thus', 'because',
    'given', 'provided', 'instead'
  ];

  // 辅助函数：提取单词词干与纯净形态
  function cleanWord(str) {
    if (!str) return '';
    return str.replace(/^[^\w]+|[^\w]+$/g, '').toLowerCase();
  }

  // 1. 智能挖空候选词识别提取
  function rcsExtractClozeCandidates(text, opts = {}) {
    if (!text || typeof text !== 'string') return [];

    const hedgingList = (typeof HEDGING_TERMS !== 'undefined' ? HEDGING_TERMS : DEFAULT_HEDGING_TERMS);
    const logicList = (typeof LOGIC_TERMS !== 'undefined' ? LOGIC_TERMS : DEFAULT_LOGIC_TERMS);
    const customVocab = Array.isArray(opts.vocab) ? opts.vocab.map(cleanWord) : [];

    // 匹配连续英文单词（至少 3 个字母）
    const wordRegex = /\b[A-Za-z][A-Za-z'-]{2,}[A-Za-z]\b/g;
    const candidates = [];
    const seenWords = new Set();

    let match;
    while ((match = wordRegex.exec(text)) !== null) {
      const rawWord = match[0];
      const norm = cleanWord(rawWord);
      const index = match.index;

      if (!norm || seenWords.has(norm)) continue;

      let category = null;
      let score = 0;

      // 优先级 1: 自定义/教研词库
      if (customVocab.includes(norm)) {
        category = 'vocab';
        score = 90;
      }
      // 优先级 2: 审慎对冲词
      else if (hedgingList.some(h => norm === cleanWord(h) || (h.includes(' ') && text.toLowerCase().includes(h)))) {
        category = 'hedging';
        score = 85;
      }
      // 优先级 3: 论证逻辑词
      else if (logicList.some(l => norm === cleanWord(l))) {
        category = 'logic';
        score = 80;
      }
      // 优先级 4: 一般高阶长词（7个字符以上）
      else if (norm.length >= 7) {
        category = 'academic';
        score = 50 + Math.min(norm.length * 2, 25);
      }

      if (category) {
        seenWords.add(norm);
        candidates.push({
          word: rawWord,
          normalized: norm,
          index: index,
          length: rawWord.length,
          category: category,
          score: score
        });
      }
    }

    // 按价值得分降序排序
    return candidates.sort((a, b) => b.score - a.score);
  }

  // 生成提示掩码（例如 "suggest" -> "s____t"）
  function makeHint(word, level = 1) {
    if (!word) return '';
    if (level === 2) {
      // 纯空
      return '_'.repeat(Math.max(word.length, 5));
    }
    // level 1: 首尾保留，中间下划线
    if (word.length <= 3) {
      return word[0] + '_'.repeat(word.length - 1);
    }
    return word[0] + '_'.repeat(word.length - 2) + word[word.length - 1];
  }

  // 生成干扰项（针对选择题模式）
  function makeDistractors(correctWord, category) {
    const pools = {
      hedging: ['guaranteed', 'impossible', 'definitely', 'inconceivable', 'proven', 'certainly', 'inevitable'],
      logic: ['incidentally', 'furthermore', 'meanwhile', 'regardless', 'supposedly', 'likewise'],
      vocab: ['aggregate', 'benchmark', 'disparity', 'liquidity', 'volatility', 'momentum'],
      academic: ['comprehensive', 'substantial', 'preliminary', 'sustainable', 'transparent']
    };
    const pool = pools[category] || pools.academic;
    const shuffled = pool.filter(w => cleanWord(w) !== cleanWord(correctWord)).sort(() => 0.5 - Math.random());
    const options = [correctWord, shuffled[0] || 'alternative', shuffled[1] || 'arbitrary', shuffled[2] || 'conditional'];
    return options.sort(() => 0.5 - Math.random());
  }

  // 2. 生成智能完形填空试卷
  function rcsGenerateClozeTest(text, opts = {}) {
    if (!text || typeof text !== 'string') {
      return { html: '', blanks: [], totalBlanks: 0, rawText: text || '' };
    }

    const maxBlanks = typeof opts.maxBlanks === 'number' ? opts.maxBlanks : 6;
    const level = opts.level || 1; // 1: 首尾提示, 2: 纯挖空, 3: 4选1
    const allCandidates = rcsExtractClozeCandidates(text, opts);

    // 挑选不重叠且最具教学价值的候选词
    const selected = [];
    const minDistance = 25; // 两次挖空至少间隔 25 字符，防止过于密集

    for (const cand of allCandidates) {
      if (selected.length >= maxBlanks) break;
      const tooClose = selected.some(s => Math.abs(s.index - cand.index) < minDistance);
      if (!tooClose) {
        selected.push(cand);
      }
    }

    // 按在文中的出现顺序重新排序
    selected.sort((a, b) => a.index - b.index);

    // 构建挖空数据与高亮 HTML
    let lastPos = 0;
    let htmlPieces = [];
    const blanks = [];

    selected.forEach((cand, idx) => {
      const blankId = `cloze-blank-${idx + 1}`;
      const prefix = text.substring(lastPos, cand.index);
      htmlPieces.push(escapeHtml(prefix));

      const hint = makeHint(cand.word, level);
      const options = level === 3 ? makeDistractors(cand.word, cand.category) : null;

      blanks.push({
        id: blankId,
        index: idx + 1,
        word: cand.word,
        normalized: cand.normalized,
        category: cand.category,
        hint: hint,
        level: level,
        options: options,
        revealed: false,
        userAnswer: null,
        isCorrect: null
      });

      // HTML 插槽
      htmlPieces.push(
        `<span class="cloze-slot" data-id="${blankId}" data-answer="${escapeAttr(cand.word)}" data-cat="${cand.category}" data-level="${level}" title="点击揭晓 / 填空">` +
        `<span class="cloze-mask">${escapeHtml(hint)}</span>` +
        `<span class="cloze-revealed" style="display:none;">${escapeHtml(cand.word)}</span>` +
        `</span>`
      );

      lastPos = cand.index + cand.length;
    });

    htmlPieces.push(escapeHtml(text.substring(lastPos)));

    return {
      html: htmlPieces.join(''),
      blanks: blanks,
      totalBlanks: blanks.length,
      rawText: text
    };
  }

  // 3. 校验填空答案
  function rcsCheckClozeAnswer(userAnswer, targetWord) {
    const cleanUser = cleanWord(userAnswer);
    const cleanTarget = cleanWord(targetWord);
    if (!cleanUser) return { correct: false, similarity: 0, target: targetWord };

    if (cleanUser === cleanTarget) {
      return { correct: true, similarity: 1, target: targetWord };
    }

    // 计算简易编辑距离
    const dist = levenshteinDistance(cleanUser, cleanTarget);
    const maxLen = Math.max(cleanUser.length, cleanTarget.length);
    const similarity = Math.max(0, 1 - dist / maxLen);

    // 容差 1 个字母（如单复数或拼写微小失误）算 80% 相似
    return {
      correct: similarity >= 0.85,
      similarity: Number(similarity.toFixed(2)),
      target: targetWord
    };
  }

  // 4. 将填空失误转换为弱点错题对象（无缝集成 ledger.js）
  function rcsCreateClozeMistake(blankOrOpts, userAnswer, contextSnippet) {
    let blank = blankOrOpts;
    if (blankOrOpts && typeof blankOrOpts === 'object' && (blankOrOpts.targetWord || blankOrOpts.userGuess || blankOrOpts.sentence)) {
      blank = {
        word: blankOrOpts.targetWord || blankOrOpts.word || '',
        category: blankOrOpts.category || 'vocab',
        genre: blankOrOpts.genre
      };
      userAnswer = blankOrOpts.userGuess || blankOrOpts.userAnswer || userAnswer;
      contextSnippet = blankOrOpts.sentence || blankOrOpts.contextSnippet || contextSnippet;
    }
    if (!blank || typeof blank !== 'object') blank = { word: '', category: 'vocab' };
    const targetWord = blank.word || blank.targetWord || '';

    const categoryMap = {
      hedging: 'epistemic_hedging',
      logic: 'causality_logic',
      vocab: 'confusables',
      academic: 'syntax_clause',
      confusables: 'confusables',
      epistemic_hedging: 'epistemic_hedging',
      causality_logic: 'causality_logic',
      syntax_clause: 'syntax_clause'
    };

    const mappedCat = categoryMap[blank.category] || 'epistemic_hedging';
    const cleanAns = userAnswer || '（未答或跳过）';
    const title = `完形填空记忆提取：[${(blank.category || 'vocab').toUpperCase()}] 核心表达还原`;
    const quoteText = contextSnippet || `... ${targetWord} ...`;
    const fb = `主动提取失误：目标词为 "${targetWord}"，学员作答 "${cleanAns}"。该词作为 ${blank.category} 考点，属于关键论证语境词，需强化即时提取记忆。`;
    const nowIso = new Date().toISOString();

    return {
      id: `cloze_err_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: nowIso,
      sessionDate: nowIso,
      roundTitle: '完形挖空回忆',
      questionTitle: title,
      promptCn: title,
      category: mappedCat,
      quote: quoteText,
      textEn: quoteText,
      userAnswer: cleanAns,
      studentAnswer: cleanAns,
      verdict: 'need_work',
      score: 10,
      feedback: fb,
      feedbackCn: fb,
      correctAnswer: targetWord,
      modelAnswerCn: targetWord,
      status: 'pending',
      source: 'cloze_recall'
    };
  }

  // 辅助字符串防转义
  function escapeHtml(str) {
    if (!str) return '';
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function escapeAttr(str) {
    return escapeHtml(str).replace(/\n/g, ' ');
  }

  function levenshteinDistance(a, b) {
    const matrix = [];
    for (let i = 0; i <= b.length; i++) matrix[i] = [i];
    for (let j = 0; j <= a.length; j++) matrix[0][j] = j;
    for (let i = 1; i <= b.length; i++) {
      for (let j = 1; j <= a.length; j++) {
        if (b.charAt(i - 1) === a.charAt(j - 1)) {
          matrix[i][j] = matrix[i - 1][j - 1];
        } else {
          matrix[i][j] = Math.min(
            matrix[i - 1][j - 1] + 1,
            Math.min(matrix[i][j - 1] + 1, matrix[i - 1][j] + 1)
          );
        }
      }
    }
    return matrix[b.length][a.length];
  }

  // 导出到全局 / Node
  const exp = {
    rcsExtractClozeCandidates,
    rcsGenerateClozeTest,
    rcsCheckClozeAnswer,
    rcsCreateClozeMistake,
    cleanWord
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exp;
  } else {
    Object.assign(global, exp);
  }
})(typeof window !== 'undefined' ? window : globalThis);
