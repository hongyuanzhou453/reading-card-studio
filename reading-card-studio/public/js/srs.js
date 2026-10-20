// 艾宾浩斯间隔重复与遗忘曲线复习流 (Spaced Repetition & SRS Flashcards)
// 纯原生 JavaScript，零 npm 依赖，可在浏览器与 Node.js 测试环境同构运行。
//
// 核心定位：
// 基于经典认知心理学 SM-2 (SuperMemo 2) 间隔重复算法，
// 追踪每个生词（Vocab）与弱点错题（Mistake）的记忆衰减周期，
// 提供「今日待复习」调度引擎与沉浸式 3D 翻转闪卡交互。

(function (global) {
  'use strict';

  // 1. SM-2 间隔重复核心算法
  // quality: 1 (重来/Again), 2 (困难/Hard), 3 (良好/Good), 4 (轻松/Easy)
  function rcsCalculateSM2(cardState = {}, quality = 3) {
    let repetitions = Number(cardState.repetitions) || 0;
    let interval = Number(cardState.interval) || 0;
    let easeFactor = Number(cardState.easeFactor) || 2.5;

    // 将 1-4 档位映射到标准 SM-2 0-5 评分区间
    const qMap = { 1: 1, 2: 3, 3: 4, 4: 5 };
    const q = qMap[quality] !== undefined ? qMap[quality] : 3;

    if (q < 3) {
      // 遗忘重置
      repetitions = 0;
      interval = 1;
    } else {
      // 成功提取
      if (repetitions === 0) {
        interval = 1;
      } else if (repetitions === 1) {
        interval = 6;
      } else {
        interval = Math.round(interval * easeFactor);
      }
      repetitions += 1;
    }

    // 更新难度因子 (Ease Factor)，硬下限 1.3
    easeFactor = easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02));
    if (easeFactor < 1.3) easeFactor = 1.3;

    // 计算下次复习绝对时间戳
    const now = Date.now();
    const nextReviewDate = new Date(now + interval * 86400000).toISOString();

    return {
      repetitions,
      interval,
      easeFactor: Number(easeFactor.toFixed(2)),
      nextReviewDate,
      lastReviewedAt: new Date(now).toISOString()
    };
  }

  // 2. 获取当前到期待复习队列
  function rcsGetDueSrsItems() {
    let vocabList = [];
    let mistakes = [];

    if (typeof localStorage !== 'undefined') {
      try { vocabList = JSON.parse(localStorage.getItem('rcs.vocab.ledger.v1') || '[]'); } catch (e) {}
      try { mistakes = JSON.parse(localStorage.getItem('rcs.train.ledger.v1') || '[]'); } catch (e) {}
    }

    if (!Array.isArray(vocabList)) vocabList = [];
    if (!Array.isArray(mistakes)) mistakes = [];

    const now = new Date();
    const allNormalized = [];

    // 格式化生词项（兼容 vocab.js 的 sentenceEn/ctx 与旧字段 sentence/context）
    vocabList.forEach(v => {
      if (!v) return;
      const srs = v.srs || { repetitions: 0, interval: 0, easeFactor: 2.5, nextReviewDate: null };
      allNormalized.push({
        id: v.id || `v_${v.word}`,
        type: 'vocab',
        front: v.word,
        back: v.cn || v.definition || '暂无释义',
        ipa: v.ipa || '',
        quote: v.sentenceEn || v.sentence || v.context || v.ctx || '',
        category: 'vocab',
        srs: srs
      });
    });

    // 格式化错题项（兼容 ledger.js 的 promptCn/textEn/feedbackCn/modelAnswerCn 与旧字段 questionTitle/quote/feedback/correctAnswer）
    mistakes.forEach(m => {
      if (!m) return;
      const srs = m.srs || { repetitions: 0, interval: 0, easeFactor: 2.5, nextReviewDate: null };
      allNormalized.push({
        id: m.id,
        type: 'mistake',
        front: m.promptCn || m.questionTitle || '弱点错题复盘',
        back: m.feedbackCn || m.modelAnswerCn || m.feedback || m.correctAnswer || '无解析',
        ipa: '',
        quote: m.textEn || m.quote || m.passageSnippet || '',
        category: m.category || 'epistemic_hedging',
        srs: srs
      });
    });

    // 筛选到期项：无下次复习时间（新卡）或 下次时间 <= 当前时间
    const dueItems = allNormalized.filter(item => {
      if (!item.srs || !item.srs.nextReviewDate) return true;
      return new Date(item.srs.nextReviewDate) <= now;
    });

    return {
      dueItems,
      items: dueItems,
      allItems: allNormalized,
      totalCount: allNormalized.length,
      dueCount: dueItems.length
    };
  }

  // 3. 更新项目的 SRS 记忆状态
  function rcsUpdateItemSrs(itemType, itemId, quality) {
    if (typeof localStorage === 'undefined') return null;

    const storageKey = itemType === 'vocab' ? 'rcs.vocab.ledger.v1' : 'rcs.train.ledger.v1';
    let list = [];
    try { list = JSON.parse(localStorage.getItem(storageKey) || '[]'); } catch (e) {}
    if (!Array.isArray(list)) return null;

    const idx = list.findIndex(item => (item.id === itemId || (itemType === 'vocab' && item.word === itemId)));
    if (idx === -1) return null;

    const currentSrs = list[idx].srs || { repetitions: 0, interval: 0, easeFactor: 2.5, nextReviewDate: null };
    const newSrs = rcsCalculateSM2(currentSrs, quality);
    list[idx].srs = newSrs;

    // 若复习达到 3 次以上且非重来，可自动连带标记为已掌握
    if (newSrs.repetitions >= 3 && quality >= 3) {
      list[idx].status = 'mastered';
    } else if (quality === 1) {
      list[idx].status = 'pending';
    }

    try {
      localStorage.setItem(storageKey, JSON.stringify(list));
    } catch (e) {
      console.error('SRS 状态持久化失败:', e);
    }

    return newSrs;
  }

  // 4. 渲染 3D 闪卡 HTML
  function rcsRenderFlashcardHtml(item, currentIdx = 0, total = 1) {
    if (!item) {
      return `
        <div class="srs-empty-box">
          <div class="srs-empty-icon">🎉</div>
          <h3>今日复习已全部完成！</h3>
          <p>艾宾浩斯记忆曲线处于最佳保持状态，明天再来探索新盲区吧。</p>
        </div>
      `;
    }

    const typeLabel = item.type === 'vocab' ? '📖 生词复盘' : '🎯 弱点考点';
    const hasReps = item.srs && Number(item.srs.repetitions) > 0;
    const ivAgain = hasReps ? rcsCalculateSM2(item.srs, 1).interval : 1;
    const ivHard = hasReps ? rcsCalculateSM2(item.srs, 2).interval : 2;
    const ivGood = hasReps ? rcsCalculateSM2(item.srs, 3).interval : 4;
    const ivEasy = hasReps ? rcsCalculateSM2(item.srs, 4).interval : 7;

    return `
      <div class="srs-flashcard-wrap" data-id="${item.id}" data-type="${item.type}">
        <div class="srs-progress-bar">
          <span>待复习进度: ${currentIdx + 1} / ${total}</span>
          <span class="srs-item-type">${typeLabel}</span>
        </div>
        <div class="srs-card-flip" id="srsFlipCard">
          <!-- 正面 -->
          <div class="srs-face srs-front">
            <div class="srs-face-header">
              <span class="srs-tag">${(item.category || 'vocab').toUpperCase()}</span>
              <span class="srs-hint-flip">点击卡片翻转答案 ⇢</span>
            </div>
            <div class="srs-front-main">
              <div class="srs-front-title">${escapeHtml(item.front)}</div>
              ${item.ipa ? `<div class="srs-front-ipa">${escapeHtml(item.ipa)}</div>` : ''}
              ${item.quote ? `<div class="srs-quote-box">“ ${escapeHtml(item.quote)} ”</div>` : ''}
            </div>
          </div>

          <!-- 背面 -->
          <div class="srs-face srs-back">
            <div class="srs-face-header">
              <span class="srs-tag is-back">✓ 核心解析与释义</span>
            </div>
            <div class="srs-back-main">
              <div class="srs-back-meaning">${escapeHtml(item.back)}</div>
            </div>
          </div>
        </div>

        <!-- 底部 4 档打分栏 -->
        <div class="srs-rating-bar" id="srsRatingBar">
          <button type="button" class="btn-srs-rate rate-again" data-q="1">
            <span class="srs-btn-title">重来 (Again)</span>
            <span class="srs-btn-interval">${ivAgain} 天后</span>
          </button>
          <button type="button" class="btn-srs-rate rate-hard" data-q="2">
            <span class="srs-btn-title">困难 (Hard)</span>
            <span class="srs-btn-interval">${ivHard} 天后</span>
          </button>
          <button type="button" class="btn-srs-rate rate-good" data-q="3">
            <span class="srs-btn-title">良好 (Good)</span>
            <span class="srs-btn-interval">${ivGood} 天后</span>
          </button>
          <button type="button" class="btn-srs-rate rate-easy" data-q="4">
            <span class="srs-btn-title">轻松 (Easy)</span>
            <span class="srs-btn-interval">${ivEasy} 天后</span>
          </button>
        </div>
      </div>
    `;
  }

  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  const exp = {
    rcsCalculateSM2,
    rcsGetDueSrsItems,
    rcsUpdateItemSrs,
    rcsRenderFlashcardHtml
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exp;
  } else {
    Object.assign(global, exp);
  }
})(typeof window !== 'undefined' ? window : globalThis);
