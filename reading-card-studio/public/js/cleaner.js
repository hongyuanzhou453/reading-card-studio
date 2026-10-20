// 研报/外刊 PDF 复制断词与合规噪声智能深度清洗管道 (Smart PDF Ingestion Pipeline)
// 纯原生 JavaScript，零 npm 依赖，可在浏览器与 Node.js 测试环境同构运行。
//
// 核心定位：
// 攻克从投行研报、彭博终端、金融界外刊或 PDF 复制文本时最常见的 4 大排版污染：
// 1. 跨行断词连字符污染 (例如 "in-\nflation"、"sub- stantially" 恢复为 "inflation"、"substantially")
// 2. 印刷合字 (Ligatures) 字符断裂 (如 ﬁ -> fi, ﬂ -> fl, ﬀ -> ff)
// 3. 券商免责声明、分析师签名、评级合规噪音块 (Disclaimer / Disclosure / Page numbers)
// 4. PDF 换行粘连与畸形空白字符

(function (global) {
  'use strict';

  // 1. 印刷合字与特殊字符规范化
  function rcsNormalizeLigatures(text) {
    if (!text || typeof text !== 'string') return '';
    return text
      .replace(/\uFB00/g, 'ff')
      .replace(/\uFB01/g, 'fi')
      .replace(/\uFB02/g, 'fl')
      .replace(/\uFB03/g, 'ffi')
      .replace(/\uFB04/g, 'ffl')
      .replace(/\uFB05/g, 'ft')
      .replace(/\uFB06/g, 'st')
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/[\u2013\u2014]/g, '—')
      .replace(/[\u00A0\u2000-\u200A\u202F\u205F]/g, ' ')
      .replace(/[\u200B-\u200D\uFEFF]/g, '');
  }

  // 2. 常见已知真正连字符复合词前缀，避免误合并
  const KNOWN_HYPHEN_PREFIXES = new Set([
    'pre', 'post', 'multi', 'inter', 'cross', 'macro', 'micro', 'anti', 'non', 'ex',
    'self', 'well', 'short', 'long', 'high', 'low', 'mid', 'year', 'debt', 'risk',
    'balance', 'near', 'broad', 'first', 'second', 'third', 'supply', 'demand',
    'trade', 'cost', 'fee', 'price', 'real', 'wage', 'rate', 'peer', 'rule'
  ]);

  // 3. 连字符断词修复器
  // 将 PDF 因两端对齐换行产生的 "in-\nflation" 或 "sub- stantially" 智能复原为单词
  // 同时保护 "short-lived", "balance-sheet", "pre-pandemic", "debt-to-GDP" 等真正的复合词
  function rcsRepairHyphenation(text) {
    if (!text || typeof text !== 'string') return { text: '', repairedCount: 0 };

    let count = 0;
    // 匹配: 单词 + 连字符 + 空白/换行 + 单词片段
    const repaired = text.replace(/([A-Za-z]{2,})-\s*(?:\r?\n\s*|\s+)([A-Za-z]{2,})/g, (match, p1, p2) => {
      const lower1 = p1.toLowerCase();
      const lower2 = p2.toLowerCase();

      // 如果第二部分是大写（如 Franco-Prussian），通常是专有名词复合，保留
      if (/[A-Z]/.test(p2[0]) && /[a-z]/.test(p2.slice(1))) {
        return `${p1}-${p2}`;
      }

      // 如果前缀是强复合词前缀（如 pre-pandemic, multi-year, risk-reward），即使跨行也保留连字符
      if (KNOWN_HYPHEN_PREFIXES.has(lower1)) {
        return `${p1}-${p2}`;
      }

      // 常见词缀结尾（明显属于断裂单词）或一般断词，消除断行连字符拼接为单词
      count++;
      return `${p1}${p2}`;
    });

    return {
      text: repaired,
      repairedCount: count
    };
  }

  // 4. 券商合规免责声明与页眉页脚噪音行过滤正则
  const DISCLAIMER_BLOCK_PATTERNS = [
    /^(?:CONFIDENTIAL|STRICTLY CONFIDENTIAL)\s*[-–—]?\s*(?:DO NOT DISTRIBUTE)?$/im,
    /^IMPORTANT (?:DISCLOSURES|NOTICE|DISCLAIMER).*$/im,
    /^DISCLAIMER\s*:.*$/im,
    /^Please see (?:analyst certifications|important disclosures).*$/im,
    /^This (?:report|document|publication) is (?:prepared|intended) (?:solely )?for.*$/im,
    /^Not for (?:redistribution|public distribution).*$/im,
    /^(?:All rights reserved|Copyright\s*©\s*\d{4}).*$/im,
    /^(?:Author|Analyst|Macro Strategy Team|Email|Tel|Fax|Bloomberg)\s*:.*$/im,
    /^Table of Contents$/im,
    /^(?:Source|Sources)\s*:\s*(?:Bloomberg|Haver|Refinitiv|CEIC|Company Data).*$/im,
    /^Page\s+\d+(?:\s+of\s+\d+)?$/im,
    /^\s*[-=_*]{3,}\s*$/, // 分割线
    /^\s*\d+\s*$/         // 纯数字孤行 (页码)
  ];

  function rcsStripDisclaimersAndHeaders(text) {
    if (!text || typeof text !== 'string') return { text: '', removedLinesCount: 0 };

    const lines = text.split(/\r?\n/);
    const cleanedLines = [];
    let removedCount = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) {
        cleanedLines.push('');
        continue;
      }

      let isNoise = false;
      for (const pattern of DISCLAIMER_BLOCK_PATTERNS) {
        if (pattern.test(line)) {
          isNoise = true;
          break;
        }
      }

      if (isNoise) {
        removedCount++;
      } else {
        cleanedLines.push(lines[i]);
      }
    }

    return {
      text: cleanedLines.join('\n'),
      removedLinesCount: removedCount
    };
  }

  // 5. 段落聚合与空白规范化
  function rcsNormalizeParagraphs(text) {
    if (!text) return '';
    // 统一换行并消除行尾空白
    const lines = text.split(/\r?\n/).map(l => l.trimEnd());
    
    // 合并同一段落内因 PDF 栏宽强制折行的普通文本行，
    // 但保留空行作为段落分隔
    const paragraphs = [];
    let currentPara = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) {
        if (currentPara.length) {
          paragraphs.push(currentPara.join(' '));
          currentPara = [];
        }
      } else {
        currentPara.push(line);
      }
    }
    if (currentPara.length) {
      paragraphs.push(currentPara.join(' '));
    }

    return paragraphs.join('\n\n');
  }

  // 6. 词数统计辅助函数
  function countWords(str) {
    if (!str || typeof str !== 'string') return 0;
    const matches = str.match(/[a-zA-Z0-9]+(?:[-'][a-zA-Z0-9]+)*/g);
    return matches ? matches.length : 0;
  }

  // 7. 研报/外刊 PDF 深度清洗总管道入口
  function rcsDeepCleanPassage(rawText, opts = {}) {
    if (!rawText || typeof rawText !== 'string') {
      return {
        cleaned: '',
        originalWordCount: 0,
        cleanedWordCount: 0,
        hyphensRepaired: 0,
        disclaimersRemoved: 0,
        reductionRatio: 0,
        paragraphsCount: 0
      };
    }

    const originalWordCount = countWords(rawText);

    // Step 1: 印刷合字与符号规范化
    let step1 = rcsNormalizeLigatures(rawText);

    // Step 2: 连字符断词修复
    const hyphenResult = rcsRepairHyphenation(step1);
    let step2 = hyphenResult.text;

    // Step 3: 免责声明与页眉页脚剥离
    const stripResult = rcsStripDisclaimersAndHeaders(step2);
    let step3 = stripResult.text;

    // Step 4: 段落重构与多余空行折叠
    let cleaned = rcsNormalizeParagraphs(step3);

    const cleanedWordCount = countWords(cleaned);
    const reductionRatio = originalWordCount > 0
      ? Number(((originalWordCount - cleanedWordCount) / originalWordCount).toFixed(2))
      : 0;

    const paras = cleaned.split(/\n\n+/).filter(p => p.trim().length > 0);

    return {
      cleaned,
      originalWordCount,
      cleanedWordCount,
      hyphensRepaired: hyphenResult.repairedCount,
      disclaimersRemoved: stripResult.removedLinesCount,
      reductionRatio: Math.max(0, reductionRatio),
      paragraphsCount: paras.length
    };
  }

  const exp = {
    rcsNormalizeLigatures,
    rcsRepairHyphenation,
    rcsStripDisclaimersAndHeaders,
    rcsNormalizeParagraphs,
    rcsDeepCleanPassage
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exp;
  } else {
    Object.assign(global, exp);
  }
})(typeof window !== 'undefined' ? window : globalThis);
