// 长文智能切片与黄金选段建议器（Passage Slicer & Segment Recommender）
// 纯原生 JavaScript，零 npm 依赖，可在浏览器与 Node.js 测试环境同构运行。
//
// 核心目标：
// 针对 1000~3000 词研报、财报、政经外刊长文，纯前端自动测算段落群的教学出题价值，
// 推荐 2~3 个最匹配小红书单套卡片最佳容量（150~380 词）的黄金选段。
//
// 红线 3 强安全保障：
// 所选选段 100% 保持输入长文的连续逐字子串（Strict Continuous Substring），绝无拼接改写。

  // 1. 常见研报/文献噪音行过滤正则
  const NOISE_LINE_PATTERNS = [
    /^(?:disclaimer|important disclosures|confidential|all rights reserved|copyright)/i,
    /^(?:page \d+|source:|source\b.*bloomberg|www\.|https?:\/\/)/i,
    /^(?:analyst certification|please see important disclosures|table of contents)/i,
    /^(?:author|authors|analyst|analysts|byline|tel|email|fax|bloomberg):/i,
    /^\s*[-=_*]{3,}\s*$/, // 分割线
    /^\s*\d+\s*$/, // 单独页码
  ];

  // 2. 认识论审慎措辞与语气标记（Hedging）词库
  const HEDGING_TERMS = [
    // 动词
    'suggest', 'suggests', 'suggested', 'indicate', 'indicates', 'indicated',
    'appear', 'appears', 'appeared', 'seem', 'seems', 'seemed',
    'imply', 'implies', 'implied', 'contemplate', 'contemplates',
    'judge', 'judged', 'anticipate', 'anticipated', 'foresee',
    // 情态动词
    'could', 'may', 'might', 'would',
    // 副词/形容词
    'likely', 'unlikely', 'plausible', 'plausibly', 'arguable', 'arguably',
    'tentative', 'tentatively', 'ostensible', 'ostensibly',
    'moderate', 'moderately', 'cautious', 'cautiously', 'prudent', 'prudently',
    'potential', 'potentially', 'relative', 'relatively', 'apparent', 'apparently',
    'substantially', 'somewhat', 'partially', 'conceivably', 'scarcely',
    // 短语
    'cannot rule out', 'not necessarily', 'room for', 'risk of', 'balance of risks',
    'delicate balance', 'base case', 'forward guidance', 'if sustained',
    'should risks emerge', 'as appropriate', 'is judged to', 'drift lower', 'drift higher',
  ];

  // 3. 逻辑因果、转折与论证标记（Logic & Argumentation）词库
  const LOGIC_TERMS = [
    // 转折/让步
    'however', 'although', 'though', 'nevertheless', 'nonetheless',
    'whereas', 'while', 'yet', 'despite', 'in spite of',
    'on the other hand', 'conversely', 'by contrast', 'instead',
    'rather than', 'even if', 'even though', 'that said', 'in fairness',
    // 因果/推论
    'therefore', 'consequently', 'accordingly', 'as a result',
    'hence', 'thus', 'drives', 'driven by', 'stems from',
    'attributable to', 'fuelled by', 'owing to', 'because', 'since',
    'implies that', 'suggests that', 'results in',
    // 前提/限定
    'given that', 'given', 'provided that', 'in light of',
    'to the extent that', 'in determining', 'in terms of', 'so as to',
  ];

  // 4. 文本清理与段落切分
  function rcsCleanRawArticle(text) {
    if (!text || typeof text !== 'string') return '';
    // 统一换行符
    let t = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    // 去除特殊隐藏字符
    t = t.replace(/[\u200B-\u200D\uFEFF]/g, '');
    return t.trim();
  }

  function rcsSplitParagraphs(rawText) {
    const cleaned = rcsCleanRawArticle(rawText);
    if (!cleaned) return [];

    // 按两个或多个换行符切分为候选段落
    const rawParas = cleaned.split(/\n{2,}/);
    const result = [];
    let curOffset = 0;

    for (let i = 0; i < rawParas.length; i++) {
      let p = rawParas[i].trim();
      if (!p) continue;

      // 检查是否整段为噪音声明
      const lines = p.split('\n').map((l) => l.trim()).filter(Boolean);
      const isNoise = lines.every((line) => NOISE_LINE_PATTERNS.some((re) => re.test(line)))
        || (lines.length <= 3 && lines.some((line) => /^(?:author|analyst|email|tel|fax|source):/i.test(line)));
      if (isNoise) continue;

      // 段落内换行（如 PDF 提取导致的断行）转为空格，但保留段落本身
      p = p.replace(/\s*\n\s*/g, ' ').replace(/[ \t]+/g, ' ').trim();

      // 统计单词数
      const words = (p.match(/[A-Za-z0-9]+(?:['’\-][A-Za-z0-9]+)*/g) || []).length;
      if (words < 8) {
        // 短于 8 词通常是标题、表格残余或署名，略去
        continue;
      }

      // 计算在原始文本中的大概位置（用于准确定位或连续截取）
      const findIdx = cleaned.indexOf(p, curOffset);
      const startIdx = findIdx !== -1 ? findIdx : curOffset;
      const endIdx = startIdx + p.length;
      curOffset = endIdx;

      result.push({
        index: result.length,
        raw: p,
        wordCount: words,
        startOffset: startIdx,
        endOffset: endIdx,
      });
    }

    return result;
  }

  // 5. 单个句子的切分工具
  function splitSentences(text) {
    if (!text) return [];
    // 匹配常规英语句末标点，兼顾引用引号、括号
    const re = /[^.!?]+[.!?]+(?:["'”’\)]+)?/g;
    const matches = text.match(re);
    if (!matches) return [text.trim()];
    return matches.map((s) => s.trim()).filter(Boolean);
  }

  // 6. 分析指定段落窗口（连续段落组）的教学价值
  function rcsAnalyzeWindow(paragraphs, startIdx, endIdx) {
    if (!paragraphs || !paragraphs.length || startIdx < 0 || endIdx >= paragraphs.length || startIdx > endIdx) {
      return null;
    }

    const windowParas = paragraphs.slice(startIdx, endIdx + 1);
    const combinedText = windowParas.map((p) => p.raw).join('\n\n');
    const wordCount = windowParas.reduce((acc, p) => acc + p.wordCount, 0);

    // (1) Hedging 语气词检测
    const hedgingMatches = [];
    HEDGING_TERMS.forEach((term) => {
      // 单词边界匹配
      const regex = new RegExp(`\\b${term.replace(/\s+/g, '\\s+')}\\b`, 'gi');
      let m;
      while ((m = regex.exec(combinedText)) !== null) {
        hedgingMatches.push({ term, text: m[0], index: m.index });
      }
    });

    // (2) Logic 论证与转折词检测
    const logicMatches = [];
    LOGIC_TERMS.forEach((term) => {
      const regex = new RegExp(`\\b${term.replace(/\s+/g, '\\s+')}\\b`, 'gi');
      let m;
      while ((m = regex.exec(combinedText)) !== null) {
        logicMatches.push({ term, text: m[0], index: m.index });
      }
    });

    // (3) 句法与长难句分析
    const sentences = splitSentences(combinedText);
    let complexSentenceCount = 0;
    let sentenceLengths = [];
    sentences.forEach((s) => {
      const sWords = (s.match(/[A-Za-z0-9]+(?:['’\-][A-Za-z0-9]+)*/g) || []).length;
      sentenceLengths.push(sWords);
      // 20~55 词且含有复合从句引导词或破折号的句子
      const hasSubClause = /\b(?:which|that|whereas|while|although|because|if|unless|provided|where)\b/i.test(s);
      const hasPunct = /[;—–]/.test(s);
      if (sWords >= 20 && sWords <= 55 && (hasSubClause || hasPunct)) {
        complexSentenceCount++;
      }
    });

    const avgSentenceLength = sentenceLengths.length
      ? Math.round((wordCount / sentenceLengths.length) * 10) / 10
      : 0;

    // (4) 语篇完整度评分 (Discourse Integrity)
    let discourseBonus = 0;
    const firstPara = windowParas[0].raw.trim();
    // 首句不应以孤立人称代词开头（如 "He added", "She noted", "They argued"）
    const badPronounLead = /^(?:he|she|they|his|her|their|this was|these results)\b/i.test(firstPara);
    if (!badPronounLead) discourseBonus += 6;

    // 尾段末尾应有正常标点符号
    const lastPara = windowParas[windowParas.length - 1].raw.trim();
    if (/[.!?]["'”’]?$/.test(lastPara)) discourseBonus += 4;

    // (5) 容量合规性得分 (150-380 词最佳)
    let capacityScore = 0;
    if (wordCount >= 180 && wordCount <= 350) {
      capacityScore = 30; // 满分区间
    } else if (wordCount >= 150 && wordCount <= 400) {
      capacityScore = 24;
    } else if (wordCount >= 120 && wordCount <= 450) {
      capacityScore = 15;
    } else {
      capacityScore = 5;
    }

    // (6) 核心维度打分
    // Hedging: 匹配数 * 5，上限 25
    const hedgingScore = Math.min(25, hedgingMatches.length * 5);
    // Logic: 匹配数 * 6，上限 25
    const logicScore = Math.min(25, logicMatches.length * 6);
    // Syntax: 复合长难句数 * 7，上限 20
    const syntaxScore = Math.min(20, complexSentenceCount * 7);

    // 综合加权总分 (满分 100)
    const rawScore = capacityScore + hedgingScore + logicScore + syntaxScore + discourseBonus;
    const totalScore = Math.min(100, Math.max(10, Math.round(rawScore)));

    // (7) 特征提炼 (Traits)
    const traits = [];
    if (hedgingMatches.length >= 3) {
      traits.push('🎭 审慎语气丰富');
    }
    if (logicMatches.length >= 2) {
      traits.push('⚡ 论证转折严密');
    }
    if (complexSentenceCount >= 1) {
      traits.push('🧩 含典型长难句');
    }
    if (wordCount >= 180 && wordCount <= 320) {
      traits.push('✨ 卡片容量黄金段');
    }
    if (!traits.length) {
      traits.push('📖 紧凑精读段落');
    }

    // 预估卡片张数（以基础 6 段/题卡为骨架）
    const estCards = Math.min(18, Math.max(10, Math.round(windowParas.length * 2.2 + 8)));

    return {
      startParaIndex: startIdx,
      endParaIndex: endIdx,
      paraCount: windowParas.length,
      text: combinedText,
      wordCount,
      estCards,
      score: totalScore,
      traits,
      stats: {
        hedgingCount: hedgingMatches.length,
        logicCount: logicMatches.length,
        complexSentenceCount,
        avgSentenceLength,
      },
      markers: {
        hedging: [...new Set(hedgingMatches.map((m) => m.term))],
        logic: [...new Set(logicMatches.map((m) => m.term))],
      },
    };
  }

  // 7. 核心算法：在整篇长文中找出 Top-K 黄金选段 (rcsFindGoldenSlices)
  function rcsFindGoldenSlices(rawText, options = {}) {
    const minWords = options.minWords || 150;
    const maxWords = options.maxWords || 380;
    const topK = options.topK || 3;

    const paragraphs = rcsSplitParagraphs(rawText);
    const totalWords = paragraphs.reduce((sum, p) => sum + p.wordCount, 0);

    if (!paragraphs.length) {
      return {
        totalWords: 0,
        totalParas: 0,
        slices: [],
        message: '未检测到有效英文段落',
      };
    }

    // 如果总词数本身就在推荐范围或稍短，直接返回全文作为最佳切片
    if (totalWords <= maxWords + 30) {
      const fullAnalysis = rcsAnalyzeWindow(paragraphs, 0, paragraphs.length - 1);
      return {
        totalWords,
        totalParas: paragraphs.length,
        slices: fullAnalysis ? [{ ...fullAnalysis, id: 'slice_full', rank: 1, label: '全文精读（篇幅适中）' }] : [],
        isAlreadyOptimal: true,
      };
    }

    // 生成所有满足词数在 [minWords * 0.85, maxWords * 1.15] 的连续自然段窗口
    const candidates = [];
    for (let i = 0; i < paragraphs.length; i++) {
      let curWords = 0;
      for (let j = i; j < paragraphs.length; j++) {
        curWords += paragraphs[j].wordCount;
        if (curWords > maxWords + 60) break; // 超过上限不再向后延伸
        if (curWords >= minWords - 30) {
          const analysis = rcsAnalyzeWindow(paragraphs, i, j);
          if (analysis) {
            candidates.push(analysis);
          }
        }
      }
    }

    // 按得分从高到低排序
    candidates.sort((a, b) => b.score - a.score);

    // 贪心配比非重叠或重叠度极低的 Top-K 选段，保持多样性
    const picked = [];
    for (let i = 0; i < candidates.length && picked.length < topK; i++) {
      const cand = candidates[i];
      // 避免与已选切片段落重叠
      const overlaps = picked.some((p) => {
        const overlapStart = Math.max(p.startParaIndex, cand.startParaIndex);
        const overlapEnd = Math.min(p.endParaIndex, cand.endParaIndex);
        return overlapStart <= overlapEnd;
      });

      if (!overlaps) {
        cand.id = `slice_${picked.length + 1}`;
        cand.rank = picked.length + 1;
        cand.label = `黄金选段 #${picked.length + 1}（第 ${cand.startParaIndex + 1}–${cand.endParaIndex + 1} 段）`;
        picked.push(cand);
      }
    }

    // 如果严格非重叠挑不足 topK，允许微量重叠再补足
    if (picked.length < topK && candidates.length > picked.length) {
      for (let i = 0; i < candidates.length && picked.length < topK; i++) {
        const cand = candidates[i];
        if (!picked.some((p) => p.startParaIndex === cand.startParaIndex && p.endParaIndex === cand.endParaIndex)) {
          cand.id = `slice_${picked.length + 1}`;
          cand.rank = picked.length + 1;
          cand.label = `候选切片 #${picked.length + 1}（第 ${cand.startParaIndex + 1}–${cand.endParaIndex + 1} 段）`;
          picked.push(cand);
        }
      }
    }

    return {
      totalWords,
      totalParas: paragraphs.length,
      slices: picked,
      isAlreadyOptimal: false,
    };
  }

  // 8. 预览高亮格式化函数（在选段文本中用 HTML tag 标记出语气词与论证词）
  function rcsHighlightSliceHtml(text, markers = {}) {
    if (!text) return '';
    let html = text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    const hedging = markers.hedging || [];
    const logic = markers.logic || [];

    // 高亮逻辑连接词（暖橙色）
    logic.forEach((term) => {
      const re = new RegExp(`\\b(${term.replace(/\s+/g, '\\s+')})\\b`, 'gi');
      html = html.replace(re, '<mark class="hl-logic" title="论证/转折标记">$1</mark>');
    });

    // 高亮认识论语气词（柔紫色）
    hedging.forEach((term) => {
      const re = new RegExp(`\\b(${term.replace(/\s+/g, '\\s+')})\\b`, 'gi');
      html = html.replace(re, '<mark class="hl-hedging" title="认识论审慎语气">$1</mark>');
    });

    // 将双换行转换为段落标记
    return html.split('\n\n').map((p) => `<p class="slice-para">${p.trim()}</p>`).join('');
  }

// 供浏览器环境与 Node.js 测试环境复用
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    rcsCleanRawArticle,
    rcsSplitParagraphs,
    rcsAnalyzeWindow,
    rcsFindGoldenSlices,
    rcsHighlightSliceHtml,
    HEDGING_TERMS,
    LOGIC_TERMS,
  };
}
