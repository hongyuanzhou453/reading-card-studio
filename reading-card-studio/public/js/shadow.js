// 原生口语跟读与发音评测引擎 (Shadowing & Pronunciation Matcher)
// 纯原生 JavaScript，零 npm 依赖，可在浏览器与 Node.js 测试环境同构运行。
//
// 核心定位：
// 突破单纯的听觉伴读，实现「听-读-说-测」多模态闭环。
// 借助浏览器原生 Web Speech Recognition (webkitSpeechRecognition) 实现零网络调用、零费用录音识别，
// 结合 Levenshtein 动态规划对齐算法对学员发音与原文进行单词级细粒度打分与变色标注。

(function (global) {
  'use strict';

  // 标点剥离与纯净单词切分
  function tokenizeSentence(str) {
    if (!str || typeof str !== 'string') return [];
    return str
      .replace(/[’']/g, "'")
      .replace(/[“”"]/g, '')
      .replace(/[^\w\s'-]/g, ' ')
      .trim()
      .split(/\s+/)
      .map(w => w.replace(/^[^\w]+|[^\w]+$/g, ''))
      .filter(Boolean);
  }

  // 单词间简易编辑距离
  function wordEditDistance(a, b) {
    const s1 = a.toLowerCase();
    const s2 = b.toLowerCase();
    if (s1 === s2) return 0;
    const len1 = s1.length;
    const len2 = s2.length;
    const d = [];
    for (let i = 0; i <= len1; i++) {
      d[i] = [i];
    }
    for (let j = 0; j <= len2; j++) {
      d[0][j] = j;
    }
    for (let i = 1; i <= len1; i++) {
      for (let j = 1; j <= len2; j++) {
        const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
        d[i][j] = Math.min(
          d[i - 1][j] + 1,
          d[i][j - 1] + 1,
          d[i - 1][j - 1] + cost
        );
      }
    }
    return d[len1][len2];
  }

  // 1. 核心发音评测算法 (基于双序列动态规划对齐)
  function rcsEvaluatePronunciation(spokenText, targetSentence) {
    const targetWords = tokenizeSentence(targetSentence);
    const spokenWords = tokenizeSentence(spokenText);

    if (targetWords.length === 0) {
      return { score: 100, rating: 'excellent', words: [], spokenText: spokenText || '', targetText: targetSentence || '' };
    }

    if (spokenWords.length === 0) {
      return {
        score: 0,
        rating: 'needs_practice',
        words: targetWords.map(w => ({ word: w, status: 'omitted', score: 0 })),
        spokenText: '',
        targetText: targetSentence
      };
    }

    // 针对每个目标词，在 spokenWords 的滑动窗口内寻找最佳匹配
    let spokenIndex = 0;
    const wordEvaluations = [];
    let totalScore = 0;

    for (let i = 0; i < targetWords.length; i++) {
      const target = targetWords[i];
      let bestMatch = { dist: 999, spokenIdx: -1, status: 'omitted', score: 0 };

      // 搜索 spokenWords 中接下来的 4 个词（允许少读或多读）
      const searchEnd = Math.min(spokenWords.length, spokenIndex + 4);
      for (let j = spokenIndex; j < searchEnd; j++) {
        const spoken = spokenWords[j];
        const dist = wordEditDistance(target, spoken);
        const maxLen = Math.max(target.length, spoken.length);
        const relSimilarity = 1 - dist / maxLen;

        if (dist === 0) {
          bestMatch = { dist: 0, spokenIdx: j, status: 'perfect', score: 1.0 };
          break;
        } else if (relSimilarity >= 0.70 && dist < bestMatch.dist) {
          bestMatch = { dist: dist, spokenIdx: j, status: 'near', score: 0.75 };
        }
      }

      if (bestMatch.status !== 'omitted') {
        spokenIndex = bestMatch.spokenIdx + 1; // 游标推进
      }

      wordEvaluations.push({
        word: target,
        status: bestMatch.status, // 'perfect' | 'near' | 'omitted'
        score: bestMatch.score
      });
      totalScore += bestMatch.score;
    }

    const finalPct = Math.round((totalScore / targetWords.length) * 100);
    let rating = 'needs_practice';
    if (finalPct >= 88) rating = 'excellent';
    else if (finalPct >= 70) rating = 'good';

    return {
      score: finalPct,
      rating: rating,
      words: wordEvaluations,
      spokenText: spokenWords.join(' '),
      targetText: targetSentence
    };
  }

  // 2. 将低分发音转换为弱点错题（无缝汇入弱点档案）
  function rcsCreateShadowMistake(evalResult, targetSentence, passageTitle = '精读跟读训练') {
    const omittedOrWrong = (evalResult.words || [])
      .filter(w => w.status !== 'perfect')
      .map(w => `${w.word} (${w.status === 'omitted' ? '漏读/未识别' : '发音偏差'})`)
      .slice(0, 5)
      .join('、');

    const title = `口语跟读评测与发音盲区：${passageTitle}`;
    const userAns = evalResult.spokenText || '（录音未识别到清晰语音）';
    const fb = `跟读得分 ${evalResult.score}% (${evalResult.rating})。主要待纠偏词：${omittedOrWrong || '连读吞音'}。建议结合 🔊 伴读放慢至 0.8x 语速逐词摹读。`;
    const nowIso = new Date().toISOString();

    return {
      id: `shadow_err_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: nowIso,
      sessionDate: nowIso,
      roundTitle: '口语跟读评测',
      questionTitle: title,
      promptCn: title,
      category: 'output_synthesis',
      quote: targetSentence,
      textEn: targetSentence,
      userAnswer: userAns,
      studentAnswer: userAns,
      verdict: evalResult.score >= 70 ? 'partially_understood' : 'need_work',
      score: Math.round((evalResult.score || 0) / 5),
      feedback: fb,
      feedbackCn: fb,
      correctAnswer: targetSentence,
      modelAnswerCn: targetSentence,
      status: 'pending',
      source: 'shadow_eval'
    };
  }

  // 3. 原生浏览器 SpeechRecognition 控制器
  function rcsCreateShadowController(opts = {}) {
    const SpeechRecognition = typeof window !== 'undefined'
      ? (window.SpeechRecognition || window.webkitSpeechRecognition)
      : null;

    let recognition = null;
    let isListening = false;
    let currentTarget = '';
    let interimTranscript = '';
    let finalTranscript = '';

    function isSupported() {
      return Boolean(SpeechRecognition);
    }

    function start(targetSentence, callbacks = {}) {
      if (!isSupported()) {
        if (callbacks.onError) callbacks.onError('当前浏览器不支持原生语音识别，建议使用 Chrome / Edge。');
        return;
      }

      if (isListening) stop();

      currentTarget = targetSentence;
      interimTranscript = '';
      finalTranscript = '';

      recognition = new SpeechRecognition();
      recognition.lang = opts.lang || 'en-US';
      recognition.continuous = false; // 单句识别
      recognition.interimResults = true; // 开启实时临时文本

      recognition.onstart = () => {
        isListening = true;
        if (callbacks.onStart) callbacks.onStart();
      };

      recognition.onresult = (event) => {
        interimTranscript = '';
        for (let i = event.resultIndex; i < event.results.length; ++i) {
          if (event.results[i].isFinal) {
            finalTranscript += event.results[i][0].transcript;
          } else {
            interimTranscript += event.results[i][0].transcript;
          }
        }
        if (callbacks.onInterim) {
          callbacks.onInterim(interimTranscript || finalTranscript);
        }
      };

      recognition.onerror = (event) => {
        isListening = false;
        if (callbacks.onError) callbacks.onError(event.error || '语音识别出错');
      };

      recognition.onend = () => {
        isListening = false;
        const text = (finalTranscript || interimTranscript).trim();
        const evalResult = rcsEvaluatePronunciation(text, currentTarget);
        if (callbacks.onComplete) {
          callbacks.onComplete(evalResult);
        }
      };

      try {
        recognition.start();
      } catch (err) {
        isListening = false;
        if (callbacks.onError) callbacks.onError(err.message || '麦克风启动失败');
      }
    }

    function stop() {
      if (recognition && isListening) {
        try {
          recognition.stop();
        } catch (e) {}
        isListening = false;
      }
    }

    return {
      isSupported,
      start,
      stop,
      isListening: () => isListening
    };
  }

  const exp = {
    tokenizeSentence,
    wordEditDistance,
    rcsEvaluatePronunciation,
    rcsCreateShadowMistake,
    rcsCreateShadowController
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exp;
  } else {
    Object.assign(global, exp);
  }
})(typeof window !== 'undefined' ? window : globalThis);
