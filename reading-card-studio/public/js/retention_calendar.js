// 精读学习热力图与艾宾浩斯复习日历 (Study Heatmap & Retention Calendar)
// 纯原生 JavaScript，零 npm 依赖，可在浏览器与 Node.js 测试环境同构运行。
//
// 核心定位：
// 1. 纯原生 SVG 绘制 GitHub 风格 365 天年度精读贡献热力图 (Contribution Heatmap)；
// 2. 连续打卡天数 (Streaks) 统计与坚持度徽章；
// 3. 基于 SM-2 算法的未来 14 天每日遗忘复习负荷预测柱状图 (Review Load Forecast)。

(function (global) {
  'use strict';

  // 1. 连续学习天数 (Streaks) 计算
  function rcsCalculateStreaks(activityDates = []) {
    if (!Array.isArray(activityDates) || !activityDates.length) {
      return { currentStreak: 0, longestStreak: 0, totalDaysActive: 0 };
    }

    // 格式化为 YYYY-MM-DD 唯一日期集合（兼容字符串日期与 { date, savedAt, timestamp, count } 对象）
    const dateSet = new Set();
    activityDates.forEach((d) => {
      try {
        const raw = (d && typeof d === 'object') ? (d.date || d.savedAt || d.timestamp) : d;
        if (!raw) return;
        const dt = new Date(raw);
        if (!isNaN(dt.getTime())) {
          dateSet.add(dt.toISOString().slice(0, 10));
        }
      } catch (e) {}
    });

    const sortedDates = Array.from(dateSet).sort();
    if (!sortedDates.length) {
      return { currentStreak: 0, longestStreak: 0, totalDaysActive: 0 };
    }

    let currentStreak = 0;
    let longestStreak = 0;
    let tempStreak = 1;

    for (let i = 1; i < sortedDates.length; i++) {
      const prev = new Date(sortedDates[i - 1]);
      const curr = new Date(sortedDates[i]);
      const diffDays = Math.round((curr - prev) / (1000 * 60 * 60 * 24));

      if (diffDays === 1) {
        tempStreak++;
      } else {
        longestStreak = Math.max(longestStreak, tempStreak);
        tempStreak = 1;
      }
    }
    longestStreak = Math.max(longestStreak, tempStreak);

    // 判定当前连续天数（截至今日或昨日）
    const todayStr = new Date().toISOString().slice(0, 10);
    const yesterdayStr = new Date(Date.now() - 86400000).toISOString().slice(0, 10);

    const lastDate = sortedDates[sortedDates.length - 1];
    if (lastDate === todayStr || lastDate === yesterdayStr) {
      currentStreak = 1;
      let checkDate = new Date(lastDate);
      for (let j = sortedDates.length - 2; j >= 0; j--) {
        const dObj = new Date(sortedDates[j]);
        const diff = Math.round((checkDate - dObj) / (1000 * 60 * 60 * 24));
        if (diff === 1) {
          currentStreak++;
          checkDate = dObj;
        } else {
          break;
        }
      }
    } else {
      currentStreak = 0;
    }

    return {
      currentStreak,
      longestStreak,
      totalDaysActive: sortedDates.length
    };
  }

  // 2. 纯原生 SVG 365 天 GitHub 风格精读热力图
  function rcsGenerateStudyHeatmapSvg(activities = [], year = 2026, opts = {}) {
    const width = opts.width || 640;
    const height = opts.height || 120;
    const cellSize = 9.5;
    const cellGap = 2.5;
    const startX = 32;
    const startY = 22;

    // 汇总每日活动次数
    const countsByDate = {};
    activities.forEach((item) => {
      const d = item.date || item.savedAt || item.timestamp || item;
      if (!d) return;
      const str = String(d).slice(0, 10);
      countsByDate[str] = (countsByDate[str] || 0) + (item.count || 1);
    });

    const isLeapYear = (year % 4 === 0 && year % 100 !== 0) || (year % 400 === 0);
    const totalDays = isLeapYear ? 366 : 365;

    // 颜色梯度（GitHub 绿阶）
    const colors = [
      '#ebedf0', // 0: 无
      '#9be9a8', // 1-2: 轻度
      '#40c463', // 3-4: 中度
      '#30a14e', // 5-7: 重度
      '#216e39'  // 8+: 极度
    ];

    let cellsSvg = '';
    const startDate = new Date(`${year}-01-01T00:00:00Z`);
    const startDayOfWeek = startDate.getUTCDay(); // 0 是周日

    let currentWeek = 0;
    for (let dayIdx = 0; dayIdx < totalDays; dayIdx++) {
      const d = new Date(startDate.getTime() + dayIdx * 86400000);
      const dayOfWeek = (startDayOfWeek + dayIdx) % 7;
      if (dayIdx > 0 && dayOfWeek === 0) currentWeek++;

      const dateStr = d.toISOString().slice(0, 10);
      const count = countsByDate[dateStr] || 0;

      let colorIdx = 0;
      if (count >= 8) colorIdx = 4;
      else if (count >= 5) colorIdx = 3;
      else if (count >= 3) colorIdx = 2;
      else if (count >= 1) colorIdx = 1;

      const x = startX + currentWeek * (cellSize + cellGap);
      const y = startY + dayOfWeek * (cellSize + cellGap);

      cellsSvg += `<rect x="${x}" y="${y}" width="${cellSize}" height="${cellSize}" rx="2"
                         fill="${colors[colorIdx]}" data-date="${dateStr}" data-count="${count}">
                    <title>${dateStr}: ${count} 次精读训练</title>
                   </rect>`;
    }

    // 月份标签 (简要标记 Jan, Apr, Jul, Oct)
    const monthLabels = [
      { name: '1月', week: 0 },
      { name: '3月', week: 8 },
      { name: '5月', week: 17 },
      { name: '7月', week: 26 },
      { name: '9月', week: 35 },
      { name: '11月', week: 44 }
    ];
    let monthsSvg = '';
    monthLabels.forEach((m) => {
      const mx = startX + m.week * (cellSize + cellGap);
      monthsSvg += `<text x="${mx}" y="14" font-size="9" fill="#9ca3af" font-family="sans-serif">${m.name}</text>`;
    });

    // 星期标签 (周一/周三/周五)
    const daysSvg = `
      <text x="10" y="${startY + 1 * (cellSize + cellGap) + 8}" font-size="8.5" fill="#9ca3af">一</text>
      <text x="10" y="${startY + 3 * (cellSize + cellGap) + 8}" font-size="8.5" fill="#9ca3af">三</text>
      <text x="10" y="${startY + 5 * (cellSize + cellGap) + 8}" font-size="8.5" fill="#9ca3af">五</text>
    `;

    return `
      <svg class="heatmap-svg" width="100%" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
        ${monthsSvg}
        ${daysSvg}
        ${cellsSvg}
      </svg>
    `;
  }

  // 3. 基于 SM-2 的未来 14 天复习负荷预测计算
  function rcsCalculateReviewForecast(srsItems = [], daysAhead = 14) {
    const forecast = [];
    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);

    for (let i = 0; i < daysAhead; i++) {
      const targetDate = new Date(now.getTime() + i * 86400000);
      const targetStr = targetDate.toISOString().slice(0, 10);
      forecast.push({
        date: targetStr,
        dayOffset: i,
        label: i === 0 ? '今日' : `${targetDate.getMonth() + 1}/${targetDate.getDate()}`,
        count: 0,
        vocabCount: 0,
        mistakeCount: 0,
        isToday: i === 0
      });
    }

    srsItems.forEach((item) => {
      if (!item) return;
      const reviewDate = (item.srs && item.srs.nextReviewDate) || item.nextReviewDate || item.nextReview || todayStr;
      const reviewDateStr = String(reviewDate).slice(0, 10);
      
      // 过期积压的卡片全部并入「今日」
      if (reviewDateStr <= todayStr) {
        forecast[0].count++;
        if (item.type === 'vocab') forecast[0].vocabCount++; else forecast[0].mistakeCount++;
      } else {
        const slot = forecast.find((f) => f.date === reviewDateStr);
        if (slot) {
          slot.count++;
          if (item.type === 'vocab') slot.vocabCount++; else slot.mistakeCount++;
        }
      }
    });

    return forecast;
  }

  // 4. 纯原生 SVG 渲染未来复习负荷预测柱状图
  function rcsRenderRetentionForecastSvg(forecast = [], opts = {}) {
    if (!forecast.length) return '';
    const width = opts.width || 560;
    const height = opts.height || 100;
    const colWidth = (width - 40) / forecast.length;
    const maxCount = Math.max(5, ...forecast.map((f) => f.count));

    let barsSvg = '';
    forecast.forEach((slot, idx) => {
      const barH = (slot.count / maxCount) * (height - 35);
      const x = 20 + idx * colWidth + 4;
      const y = (height - 20) - barH;
      const barW = Math.max(6, colWidth - 8);

      const color = slot.isToday ? '#ef4444' : (slot.count > 0 ? '#3b82f6' : '#e5e7eb');
      barsSvg += `
        <g class="forecast-bar-group">
          <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="3" fill="${color}">
            <title>${slot.label}: ${slot.count} 张待复习</title>
          </rect>
          <text x="${(x + barW / 2).toFixed(1)}" y="${Math.max(12, y - 4).toFixed(1)}" font-size="9" font-weight="700" fill="${slot.isToday ? '#dc2626' : '#4b5563'}" text-anchor="middle">${slot.count}</text>
          <text x="${(x + barW / 2).toFixed(1)}" y="${(height - 6)}" font-size="8.5" fill="#6b7280" text-anchor="middle">${slot.label}</text>
        </g>
      `;
    });

    return `
      <svg class="retention-forecast-svg" width="100%" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
        <line x1="20" y1="${height - 20}" x2="${width - 20}" y2="${height - 20}" stroke="#e5e7eb" stroke-width="1" />
        ${barsSvg}
      </svg>
    `;
  }

  // 5. 组装完整热力图与复习排程面板 HTML
  function rcsRenderRetentionCalendarPanelHtml(historySessions = [], srsItems = [], year) {
    const streaks = rcsCalculateStreaks(historySessions);
    const forecast = rcsCalculateReviewForecast(srsItems, 14);
    const targetYear = year || new Date().getFullYear() || 2026;
    const heatmapSvg = rcsGenerateStudyHeatmapSvg(historySessions, targetYear);
    const forecastSvg = rcsRenderRetentionForecastSvg(forecast);

    return `
      <div class="retention-calendar-panel">
        <div class="retention-streak-bar">
          <div class="streak-pill is-current">
            <span class="streak-icon">🔥</span>
            <div class="streak-info">
              <span class="streak-num">${streaks.currentStreak} 天</span>
              <span class="streak-lbl">当前连续打卡</span>
            </div>
          </div>
          <div class="streak-pill">
            <span class="streak-icon">🏆</span>
            <div class="streak-info">
              <span class="streak-num">${streaks.longestStreak} 天</span>
              <span class="streak-lbl">最长连击记录</span>
            </div>
          </div>
          <div class="streak-pill">
            <span class="streak-icon">📅</span>
            <div class="streak-info">
              <span class="streak-num">${streaks.totalDaysActive} 天</span>
              <span class="streak-lbl">累计研读天数</span>
            </div>
          </div>
        </div>

        <div class="retention-section">
          <div class="retention-header">
            <h4>🌱 365 天精读沉淀热力图 (Study Heatmap)</h4>
            <span class="retention-sub">每一格皆是研报精读思考的复利印记</span>
          </div>
          <div class="retention-svg-box">${heatmapSvg}</div>
        </div>

        <div class="retention-section" style="margin-top:16px;">
          <div class="retention-header">
            <h4>📈 艾宾浩斯未来 14 天复习负荷预测 (Review Load)</h4>
            <span class="retention-sub">红柱为今日积压，蓝柱为未来排程</span>
          </div>
          <div class="retention-svg-box">${forecastSvg}</div>
        </div>
      </div>
    `;
  }

  const exp = {
    rcsCalculateStreaks,
    rcsGenerateStudyHeatmapSvg,
    rcsCalculateReviewForecast,
    rcsRenderRetentionForecastSvg,
    rcsRenderRetentionCalendarPanelHtml
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exp;
  } else {
    Object.assign(global, exp);
  }
})(typeof window !== 'undefined' ? window : globalThis);
