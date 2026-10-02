// 语音朗读与多模态伴读驱动引擎 (Native Web Speech TTS Engine)
// 纯原生 JavaScript，零 npm 依赖，利用现代浏览器内置 window.speechSynthesis。
//
// 核心设计：
// 1. 句子级防截断流水线调度：规避 Chromium/WebKit 内核长文本语音合成 15 秒静默假死缺陷；
// 2. 高精度句子视觉同步：当前朗读句子与沉浸式阅读器精准高亮与视口跟随；
// 3. 原生英音 (UK) / 美音 (US) 优选匹配与 0.8x~1.2x 多档语速调节；
// 4. 重点题干与生词一键短语发音 (speakSnippet)。

// ---------- 1. 英语句子切分引擎 ----------

function rcsSplitSentencesForSpeech(text) {
  if (!text || typeof text !== 'string') return [];
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];

  // 保护常见缩写与数字中的小数点，避免误切
  const placeholderMap = new Map();
  let temp = clean;
  let pIdx = 0;

  // 保护小数（如 4.82, 6.1%, 150.5）
  temp = temp.replace(/(\d+)\.(\d+)/g, (m, a, b) => {
    const key = `__NUM_DOT_${pIdx++}__`;
    placeholderMap.set(key, `${a}.${b}`);
    return key;
  });

  // 保护常见专有名词与缩写
  const abbrs = [
    'u\\.s\\.', 'u\\.k\\.', 'e\\.u\\.', 'e\\.g\\.', 'i\\.e\\.', 'vs\\.', 'mr\\.', 'mrs\\.', 'ms\\.',
    'dr\\.', 'prof\\.', 'approx\\.', 'dept\\.', 'etc\\.', 'inc\\.', 'corp\\.', 'co\\.',
    'no\\.', 'vol\\.', 'ye\\.', 'fx\\.', 'bn\\.', 'mn\\.', 'bln\\.', 'fed\\.', 'fomc\\.'
  ];
  const abbrRegex = new RegExp(`\\b(${abbrs.join('|')})`, 'gi');
  temp = temp.replace(abbrRegex, (m) => {
    const key = `__ABBR_${pIdx++}__`;
    placeholderMap.set(key, m);
    return key;
  });

  // 按句末标点 [.!?]+ 结合引号/括号切分
  const rawParts = temp.match(/[^.!?]+[.!?]+(?:["'”’\)]+)?(?:\s+|$)|[^.!?]+$/g) || [temp];

  const sentences = [];
  rawParts.forEach((part) => {
    let s = part.trim();
    if (!s) return;
    // 还原占位符
    placeholderMap.forEach((val, key) => {
      s = s.split(key).join(val);
    });
    sentences.push(s);
  });

  return sentences.length ? sentences : [clean];
}

// ---------- 2. 原生音色优选检索 ----------

function rcsFindBestVoice(voices, accent = 'us') {
  if (!Array.isArray(voices) || !voices.length) return null;

  const isUk = accent === 'uk';
  const targetLang = isUk ? /^en[-_]gb/i : /^en[-_]us/i;
  const langVoices = voices.filter((v) => targetLang.test(v.lang || ''));

  // 操作系统优质音色优先表
  const preferredNames = isUk
    ? ['daniel', 'arthur', 'oliver', 'serena', 'george', 'google uk english', 'hazel', 'fiona', 'stephanie']
    : ['samantha', 'alex', 'allison', 'ava', 'tom', 'victoria', 'google us english', 'karen', 'siri', 'zira'];

  for (const name of preferredNames) {
    const found = langVoices.find((v) => (v.name || '').toLowerCase().includes(name));
    if (found) return found;
  }

  // 其次：任何符合目标口音的英语发音人
  if (langVoices.length) return langVoices[0];

  // 兜底：任何英语发音人
  const anyEn = voices.find((v) => /^en/i.test(v.lang || ''));
  return anyEn || voices[0] || null;
}

// ---------- 3. 语音调度控制器 ----------

function rcsCreateSpeechController(synthInstance, options = {}) {
  const synth = synthInstance || (typeof window !== 'undefined' ? window.speechSynthesis : null);

  const state = {
    status: 'idle', // 'idle' | 'playing' | 'paused'
    accent: options.accent || 'us', // 'uk' | 'us'
    rate: options.rate || 1.0, // 0.8 | 1.0 | 1.2
    pitch: options.pitch || 1.0,
    queue: [], // [{ paraIdx, sentIdx, text }]
    currentIndex: -1,
  };

  const listeners = {
    onSentenceStart: options.onSentenceStart || null,
    onSentenceEnd: options.onSentenceEnd || null,
    onStateChange: options.onStateChange || null,
    onComplete: options.onComplete || null,
  };

  function setStatus(newStatus) {
    if (state.status === newStatus) return;
    state.status = newStatus;
    if (typeof listeners.onStateChange === 'function') {
      listeners.onStateChange(newStatus);
    }
  }

  function getVoices() {
    if (!synth || typeof synth.getVoices !== 'function') return [];
    return synth.getVoices() || [];
  }

  function stop() {
    if (!synth) return;
    state.queue = [];
    state.currentIndex = -1;
    try {
      synth.cancel();
    } catch { /* ignore */ }
    setStatus('idle');
  }

  function pause() {
    if (!synth || state.status !== 'playing') return;
    try {
      synth.pause();
    } catch { /* ignore */ }
    setStatus('paused');
  }

  function resume() {
    if (!synth || state.status !== 'paused') return;
    try {
      synth.resume();
    } catch { /* ignore */ }
    setStatus('playing');
  }

  function speakNextInQueue() {
    if (!synth || state.status === 'idle') return;

    state.currentIndex++;
    if (state.currentIndex >= state.queue.length) {
      // 队列全部播完
      stop();
      if (typeof listeners.onComplete === 'function') {
        listeners.onComplete();
      }
      return;
    }

    const item = state.queue[state.currentIndex];
    const itemAccent = item.accent || state.accent;
    const itemRate = (typeof item.rate === 'number') ? item.rate : state.rate;
    const voices = getVoices();
    const voice = item.voice || rcsFindBestVoice(voices, itemAccent);

    let utterance;
    try {
      if (typeof SpeechSynthesisUtterance === 'function') {
        utterance = new SpeechSynthesisUtterance(item.text);
      } else if (typeof options.UtteranceClass === 'function') {
        utterance = new options.UtteranceClass(item.text);
      } else {
        utterance = { text: item.text };
      }
    } catch {
      // 在无 DOM 或不支持环境安全回退
      speakNextInQueue();
      return;
    }

    if (voice) utterance.voice = voice;
    utterance.rate = Math.max(0.5, Math.min(2.0, itemRate));
    utterance.pitch = Math.max(0.5, Math.min(1.5, state.pitch));
    utterance.lang = itemAccent === 'uk' ? 'en-GB' : 'en-US';

    utterance.onstart = () => {
      if (typeof listeners.onSentenceStart === 'function') {
        listeners.onSentenceStart(item.paraIdx, item.sentIdx, item.text);
      }
    };

    utterance.onend = () => {
      if (typeof listeners.onSentenceEnd === 'function') {
        listeners.onSentenceEnd(item.paraIdx, item.sentIdx);
      }
      if (state.status === 'playing') {
        speakNextInQueue();
      }
    };

    utterance.onerror = (e) => {
      if (e.error !== 'interrupted' && e.error !== 'canceled') {
        console.warn('SpeechSynthesis error:', e);
      }
      if (typeof listeners.onSentenceEnd === 'function') {
        listeners.onSentenceEnd(item.paraIdx, item.sentIdx);
      }
      if (state.status === 'playing') {
        speakNextInQueue();
      }
    };

    try {
      synth.speak(utterance);
    } catch (e) {
      console.warn('SpeechSynthesis speak failed:', e);
      speakNextInQueue();
    }
  }

  // 播放整篇（传入段落数组或带换行的整篇文本）
  function playFull(paragraphsInput) {
    if (!synth) return;
    stop();

    let paras = [];
    if (Array.isArray(paragraphsInput)) {
      paras = paragraphsInput;
    } else if (typeof paragraphsInput === 'string') {
      paras = paragraphsInput.split(/\n\s*\n+/).map((p) => p.trim()).filter(Boolean);
    }
    if (!paras.length) return;

    const queue = [];
    paras.forEach((para, pIdx) => {
      const sentences = rcsSplitSentencesForSpeech(para);
      sentences.forEach((sent, sIdx) => {
        queue.push({ paraIdx: pIdx, sentIdx: sIdx, text: sent, accent: state.accent, rate: state.rate });
      });
    });

    if (!queue.length) return;
    state.queue = queue;
    state.currentIndex = -1;
    setStatus('playing');
    speakNextInQueue();
  }

  // 研报对比双角色多模态伴读：研报 A 与研报 B 差异化音色流水线
  function playComparative(parasAInput, parasBInput, opt = {}) {
    if (!synth) return;
    stop();

    let parasA = [];
    if (Array.isArray(parasAInput)) {
      parasA = parasAInput;
    } else if (typeof parasAInput === 'string') {
      parasA = parasAInput.split(/\n\s*\n+/).map((p) => p.trim()).filter(Boolean);
    }

    let parasB = [];
    if (Array.isArray(parasBInput)) {
      parasB = parasBInput;
    } else if (typeof parasBInput === 'string') {
      parasB = parasBInput.split(/\n\s*\n+/).map((p) => p.trim()).filter(Boolean);
    }

    if (!parasA.length && !parasB.length) return;

    const accentA = opt.accentA || state.accent || 'us';
    const accentB = opt.accentB || (accentA === 'us' ? 'uk' : 'us');
    const rate = (typeof opt.rate === 'number') ? opt.rate : state.rate;

    const queue = [];
    parasA.forEach((para, pIdx) => {
      const sentences = rcsSplitSentencesForSpeech(para);
      sentences.forEach((sent, sIdx) => {
        queue.push({ paraIdx: pIdx, sentIdx: sIdx, text: sent, accent: accentA, rate });
      });
    });

    parasB.forEach((para, pIdx) => {
      const sentences = rcsSplitSentencesForSpeech(para);
      sentences.forEach((sent, sIdx) => {
        queue.push({ paraIdx: 100 + pIdx, sentIdx: sIdx, text: sent, accent: accentB, rate });
      });
    });

    if (!queue.length) return;
    state.queue = queue;
    state.currentIndex = -1;
    setStatus('playing');
    speakNextInQueue();
  }

  // 播放单个指定段落 (支持指定专属 accent，如研报对比模式)
  function playParagraph(paraIdx, paraText, opt = {}) {
    if (!synth) return;
    stop();
    if (!paraText || !paraText.trim()) return;

    const accent = opt.accent || state.accent;
    const rate = (typeof opt.rate === 'number') ? opt.rate : state.rate;

    const sentences = rcsSplitSentencesForSpeech(paraText);
    const queue = sentences.map((sent, sIdx) => ({
      paraIdx,
      sentIdx: sIdx,
      text: sent,
      accent,
      rate,
    }));

    if (!queue.length) return;
    state.queue = queue;
    state.currentIndex = -1;
    setStatus('playing');
    speakNextInQueue();
  }

  // 单次发音简短选句或词汇 (不进主队列，轻量朗读)
  function speakSnippet(snippetText) {
    if (!synth || !snippetText || !snippetText.trim()) return;
    try {
      synth.cancel();
    } catch { /* ignore */ }

    const voices = getVoices();
    const voice = rcsFindBestVoice(voices, state.accent);

    let utterance;
    try {
      if (typeof SpeechSynthesisUtterance === 'function') {
        utterance = new SpeechSynthesisUtterance(snippetText.trim());
      } else if (typeof options.UtteranceClass === 'function') {
        utterance = new options.UtteranceClass(snippetText.trim());
      } else {
        utterance = { text: snippetText.trim() };
      }
    } catch {
      return;
    }
    if (voice) utterance.voice = voice;
    utterance.rate = state.rate;
    utterance.lang = state.accent === 'uk' ? 'en-GB' : 'en-US';

    try {
      synth.speak(utterance);
    } catch (e) {
      console.warn('speakSnippet failed:', e);
    }
  }

  function setAccent(newAccent) {
    if (newAccent === 'uk' || newAccent === 'us') {
      state.accent = newAccent;
    }
  }

  function setRate(newRate) {
    const r = parseFloat(newRate);
    if (!isNaN(r) && r >= 0.5 && r <= 2.0) {
      state.rate = r;
    }
  }

  return {
    state,
    playFull,
    playComparative,
    playParagraph,
    pause,
    resume,
    stop,
    speakSnippet,
    setAccent,
    setRate,
    getVoices,
  };
}

// 供浏览器环境与 Node.js 测试环境复用
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    rcsSplitSentencesForSpeech,
    rcsFindBestVoice,
    rcsCreateSpeechController,
  };
}
