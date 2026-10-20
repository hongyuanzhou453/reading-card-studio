// 个人精读成长看板与资产复盘长图 (Mastery Dashboard & Progress Analytics)
// 纯原生 JavaScript，零 npm 依赖，可在浏览器与 Node.js 测试环境同构运行。
//
// 核心定位：
// 盘活本地三大数据库（训练档案 rcs.train.v1、错题弱点库 rcs.train.ledger.v1、生词宝库 rcs.vocab.ledger.v1），
// 纯原生 SVG 矢量绘制 5 维技能雷达图（审慎对冲、句法长难句、论证逻辑、易混词、输出复述），
// 计算研读词量与里程碑徽章，并支持导出高颜值复盘分享卡片。

(function (global) {
  'use strict';

  // 1. 数据聚合统计提取器
  function rcsAggregateDashboardStats(sessionsOrState) {
    let trainState = {};
    let mistakes = [];
    let vocabList = [];
    let totalSessions = 0;

    if (Array.isArray(sessionsOrState)) {
      totalSessions = sessionsOrState.length;
      trainState = {
        rounds: sessionsOrState.flatMap(s => (s && Array.isArray(s.rounds)) ? s.rounds : (s ? [s] : []))
      };
    } else if (sessionsOrState && typeof sessionsOrState === 'object') {
      trainState = sessionsOrState;
      totalSessions = Array.isArray(trainState.rounds) && trainState.rounds.length ? 1 : 0;
    }

    if (typeof localStorage !== 'undefined') {
      if (!Array.isArray(sessionsOrState) && (!sessionsOrState || !sessionsOrState.rounds)) {
        try { trainState = JSON.parse(localStorage.getItem('rcs.train.v1') || '{}'); } catch (e) {}
      }
      try { mistakes = JSON.parse(localStorage.getItem('rcs.train.ledger.v1') || '[]'); } catch (e) {}
      try { vocabList = JSON.parse(localStorage.getItem('rcs.vocab.ledger.v1') || '[]'); } catch (e) {}
    }

    if (!totalSessions && trainState && Array.isArray(trainState.rounds) && trainState.rounds.length) {
      totalSessions = 1;
    }

    if (!Array.isArray(mistakes)) mistakes = [];
    if (!Array.isArray(vocabList)) vocabList = [];

    const rounds = Array.isArray(trainState.rounds) ? trainState.rounds : [];
    const questions = rounds.flatMap(r => {
      if (!r || typeof r !== 'object') return [];
      if (Array.isArray(r.questions)) return r.questions;
      const genQs = Array.isArray(r.gen?.questions) ? r.gen.questions : [];
      const gradeItems = Array.isArray(r.grade?.items) ? r.grade.items : [];
      return genQs.map(q => {
        const g = gradeItems.find(it => it && it.id === q.id);
        const rawVerdict = g ? String(g.verdict || '') : (q.verdict || '');
        const isCorrect = g
          ? (g.pass === true || /^✓|准确|correct/i.test(rawVerdict) || (typeof g.score === 'number' && g.score >= 17))
          : (rawVerdict === 'correct');
        const cat = q.category || (typeof rcsCategorizeQuestion === 'function' ? rcsCategorizeQuestion(q, r) : 'epistemic_hedging');
        return {
          ...q,
          category: cat,
          verdict: g || q.verdict ? (isCorrect ? 'correct' : (rawVerdict || 'need_work')) : null,
        };
      });
    });
    const gradedQuestions = questions.filter(q => q && q.verdict);

    // 研读字数粗略估算 (兼容单篇 passage 与对比模式 passageA/passageB + 轮次选段)
    let totalWordsStudied = 0;
    [trainState.passage, trainState.passageA, trainState.passageB].forEach(p => {
      if (p && typeof p === 'string') {
        totalWordsStudied += p.split(/\s+/).filter(Boolean).length;
      }
    });
    rounds.forEach(r => {
      const ex = (r && (r.excerpt || r.gen?.excerpt)) || '';
      if (ex) totalWordsStudied += ex.split(/\s+/).filter(Boolean).length;
    });
    // 保底经验值：每完成一题折合阅读约 60 词
    totalWordsStudied = Math.max(totalWordsStudied, gradedQuestions.length * 60);

    // 生词统计
    const vocabTotal = vocabList.length;
    const vocabMastered = vocabList.filter(v => v && v.status === 'mastered').length;
    const vocabPending = vocabTotal - vocabMastered;
    const vocabMasteryRate = vocabTotal > 0 ? Math.round((vocabMastered / vocabTotal) * 100) : 0;

    // 错题统计
    const mistakeTotal = mistakes.length;
    const mistakeMastered = mistakes.filter(m => m && m.status === 'mastered').length;
    const mistakePending = mistakeTotal - mistakeMastered;

    // 将投行与对比专属分类归一化映射到 5 维核心能力雷达轴
    const mapCategoryToDim = (cat) => {
      if (cat === 'variant_view') return 'epistemic_hedging';
      if (cat === 'comparative_divergence' || cat === 'valuation_logic') return 'causality_logic';
      if (cat === 'general') return 'output_synthesis';
      return cat || 'epistemic_hedging';
    };

    // 五维考点技能掌握度雷达测算 (基准 80 分，按待攻克错题扣减，按已攻克错题与答对题加分)
    const dimensions = [
      { key: 'epistemic_hedging', label: '审慎对冲', labelEn: 'Hedging' },
      { key: 'syntax_clause', label: '句法结构', labelEn: 'Syntax' },
      { key: 'causality_logic', label: '论证因果', labelEn: 'Causality' },
      { key: 'confusables', label: '易混词辨析', labelEn: 'Confusables' },
      { key: 'output_synthesis', label: '综合输出', labelEn: 'Synthesis' }
    ];

    const radarScores = {};
    dimensions.forEach(dim => {
      const dimMistakes = mistakes.filter(m => m && mapCategoryToDim(m.category) === dim.key);
      const pendingCount = dimMistakes.filter(m => m.status !== 'mastered').length;
      const masteredCount = dimMistakes.filter(m => m.status === 'mastered').length;

      // 动态计算该维度得分 (基准 80，扣减未攻克，奖励攻克)
      let score = 80 - (pendingCount * 8) + (masteredCount * 4);
      // 有答对记录时加分
      const dimCorrect = gradedQuestions.filter(q => mapCategoryToDim(q.category) === dim.key && q.verdict === 'correct').length;
      score += dimCorrect * 5;

      radarScores[dim.key] = Math.max(35, Math.min(98, score));
    });

    // 计算整体精读评级
    const avgScore = Math.round(
      Object.values(radarScores).reduce((a, b) => a + b, 0) / dimensions.length
    );

    let rankLevel = 'Lv.1 探索学徒';
    if (avgScore >= 90) rankLevel = 'Lv.5 宏观首席精读师';
    else if (avgScore >= 82) rankLevel = 'Lv.4 资深外刊分析员';
    else if (avgScore >= 72) rankLevel = 'Lv.3 进阶研读专员';
    else if (avgScore >= 60) rankLevel = 'Lv.2 稳健精读学员';

    return {
      totalWordsStudied,
      totalSessions,
      gradedQuestionsCount: gradedQuestions.length,
      vocabTotal,
      vocabMastered,
      vocabPending,
      vocabMasteryRate,
      mistakeTotal,
      mistakePending,
      mistakeMastered,
      dimensions,
      radarDimensions: dimensions,
      radarScores,
      avgScore,
      rankLevel
    };
  }

  // 2. 原生纯 SVG 五维雷达图生成器
  function rcsGenerateRadarSvg(dimensions, scores, opts = {}) {
    const size = opts.size || 260;
    const center = size / 2;
    const radius = center - 35; // 边距留给文字标签
    const total = dimensions.length;
    const angleStep = (Math.PI * 2) / total;

    // 背景同心多边形层级 (20%, 40%, 60%, 80%, 100%)
    const levels = [0.2, 0.4, 0.6, 0.8, 1.0];
    let gridPolygons = '';

    levels.forEach(lvl => {
      const pts = [];
      for (let i = 0; i < total; i++) {
        const angle = i * angleStep - Math.PI / 2;
        const x = center + radius * lvl * Math.cos(angle);
        const y = center + radius * lvl * Math.sin(angle);
        pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
      }
      gridPolygons += `<polygon points="${pts.join(' ')}" fill="none" stroke="rgba(0,0,0,0.08)" stroke-width="1" />`;
    });

    // 轴线与文字标签
    let axesAndLabels = '';
    const dataPoints = [];

    dimensions.forEach((dim, i) => {
      const angle = i * angleStep - Math.PI / 2;
      const xEnd = center + radius * Math.cos(angle);
      const yEnd = center + radius * Math.sin(angle);

      // 轴线
      axesAndLabels += `<line x1="${center}" y1="${center}" x2="${xEnd.toFixed(1)}" y2="${yEnd.toFixed(1)}" stroke="rgba(0,0,0,0.12)" stroke-dasharray="2,2" />`;

      // 数据点位置
      const val = (scores[dim.key] || 50) / 100;
      const xData = center + radius * val * Math.cos(angle);
      const yData = center + radius * val * Math.sin(angle);
      dataPoints.push(`${xData.toFixed(1)},${yData.toFixed(1)}`);

      // 文本定位
      const xLabel = center + (radius + 20) * Math.cos(angle);
      const yLabel = center + (radius + 16) * Math.sin(angle);
      const textAnchor = Math.abs(xLabel - center) < 10 ? 'middle' : (xLabel > center ? 'start' : 'end');

      axesAndLabels += `<text x="${xLabel.toFixed(1)}" y="${yLabel.toFixed(1)}" font-size="11" font-weight="600" fill="#3c3732" text-anchor="${textAnchor}" dominant-baseline="middle">${dim.label}</text>`;
      axesAndLabels += `<circle cx="${xData.toFixed(1)}" cy="${yData.toFixed(1)}" r="3.5" fill="#a0522d" stroke="#fff" stroke-width="1.5" />`;
    });

    // 数据填充多边形
    const polygonPts = dataPoints.join(' ');
    const dataPolygon = `
      <polygon points="${polygonPts}" fill="rgba(160, 82, 45, 0.25)" stroke="#a0522d" stroke-width="2.5" />
    `;

    return `
      <svg class="radar-chart-svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg">
        <circle cx="${center}" cy="${center}" r="${radius}" fill="rgba(255,255,255,0.4)" />
        ${gridPolygons}
        ${axesAndLabels}
        ${dataPolygon}
      </svg>
    `;
  }

  // 3. 渲染全景成长看板 HTML 内容
  function rcsRenderDashboardContent(stats) {
    const radarSvg = rcsGenerateRadarSvg(stats.dimensions, stats.radarScores, { size: 240 });

    return `
      <div class="dash-container">
        <div class="dash-header">
          <div class="dash-avatar">📈</div>
          <div>
            <h3 class="dash-title">个人外刊精读能力画像</h3>
            <div class="dash-badge-rank">${stats.rankLevel} · 综合战力指数 <strong>${stats.avgScore}</strong></div>
          </div>
        </div>

        <div class="dash-grid-stats">
          <div class="dash-stat-card">
            <div class="dash-stat-val">${stats.totalWordsStudied}</div>
            <div class="dash-stat-lbl">累计精读研析词量</div>
          </div>
          <div class="dash-stat-card">
            <div class="dash-stat-val">${stats.vocabTotal} <span class="dash-stat-sub">(${stats.vocabMastered}已掌握)</span></div>
            <div class="dash-stat-lbl">生词沉淀库</div>
          </div>
          <div class="dash-stat-card">
            <div class="dash-stat-val">${stats.mistakeTotal} <span class="dash-stat-sub">(${stats.mistakeMastered}已攻克)</span></div>
            <div class="dash-stat-lbl">弱点档案记录</div>
          </div>
        </div>

        <div class="dash-radar-section">
          <div class="dash-radar-title">✦ 五维核心认知深度雷达 ✦</div>
          <div class="dash-radar-wrap">
            ${radarSvg}
          </div>
        </div>

        <div class="dash-dimension-breakdown">
          ${stats.dimensions.map(dim => {
            const score = stats.radarScores[dim.key] || 0;
            return `
              <div class="dash-dim-row">
                <span class="dash-dim-name">${dim.label} <small>(${dim.labelEn})</small></span>
                <div class="dash-dim-bar">
                  <div class="dash-dim-fill" style="width: ${score}%;"></div>
                </div>
                <span class="dash-dim-score">${score}分</span>
              </div>
            `;
          }).join('')}
        </div>

        ${(() => {
          if (typeof rcsRenderRetentionCalendarPanelHtml === 'function') {
            let sessions = [];
            let srsItems = [];
            if (typeof localStorage !== 'undefined') {
              try { sessions = JSON.parse(localStorage.getItem('rcs.train.sessions.v1') || '[]'); } catch (_) {}
              try { srsItems = JSON.parse(localStorage.getItem('rcs.srs.items.v1') || '[]'); } catch (_) {}
            }
            if (!Array.isArray(sessions)) sessions = [];
            if (!Array.isArray(srsItems)) srsItems = [];
            if (!srsItems.length && typeof rcsGetDueSrsItems === 'function') {
              const srsRes = rcsGetDueSrsItems();
              if (srsRes && Array.isArray(srsRes.allItems)) {
                srsItems = srsRes.allItems;
              }
            }
            return rcsRenderRetentionCalendarPanelHtml(sessions, srsItems);
          }
          return '';
        })()}
      </div>
    `;
  }

  const exp = {
    rcsAggregateDashboardStats,
    rcsGenerateRadarSvg,
    rcsRenderDashboardContent
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exp;
  } else {
    Object.assign(global, exp);
  }
})(typeof window !== 'undefined' ? window : globalThis);
