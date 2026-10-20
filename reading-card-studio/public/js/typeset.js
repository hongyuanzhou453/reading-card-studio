// 出版级美学排版微调与孤字消除器 (Smart Typesetting & Orphan Eliminator)
// 纯原生 JavaScript，零 npm 依赖，可在浏览器与 Node.js 测试环境同构运行。
//
// 核心定位：
// 1. 自动探测并消除排版孤字掉行（Widow / Orphan lines），保证最后一行不少于两个词或具备合适视觉重心；
// 2. 卡片 828px 临界高度弹性回缩测算（Dynamic Auto-Fit）；
// 3. 8px 经典基准网格与小红书安全区辅助线（Baseline Grid & Safety Margin Overlay）。

(function (global) {
  'use strict';

  // 1. 孤字探测与消除（在倒数第二词与末词之间插入不换行空格 \u00A0）
  function rcsDetectOrphans(text) {
    if (!text || typeof text !== 'string') return { text: '', hasOrphan: false };

    // 匹配段落末尾的最后两个单词：Word1 + 空格 + Word2
    const orphanRegex = /(\b[a-zA-Z0-9\u4e00-\u9fa5]+(?:\-[a-zA-Z0-9]+)*)\s+([a-zA-Z0-9\u4e00-\u9fa5]+[.,!?:;’”"']?)$/;
    const match = text.match(orphanRegex);

    if (match) {
      const lastWord = match[2].replace(/[.,!?:;’”"']/g, '');
      // 若末尾词长度较短 (<= 12 个字母)，容易形成孤零零单字掉行
      if (lastWord.length <= 12) {
        const transformed = text.replace(orphanRegex, '$1\u00A0$2');
        return {
          text: transformed,
          hasOrphan: true
        };
      }
    }

    return {
      text,
      hasOrphan: false
    };
  }

  // 2. HTML 文本安全孤字防掉行处理（不破坏 HTML 标签结构，跳过 .lang-en 逐字英文原文区，仅针对块末尾纯文本部分处理）
  function rcsPreventOrphansHtml(html) {
    if (!html || typeof html !== 'string') return '';
    return html.replace(/(>|^)([^<]+)(<|$)/g, (match, prefix, text, suffix, offset, fullStr) => {
      const trimmed = text.trimEnd();
      if (!trimmed || !trimmed.includes(' ')) return match;

      // 保护红线 3：若当前文本处于 .lang-en 逐字英文原文容器内部，不注入 \u00A0
      if (prefix === '>') {
        const beforeStr = fullStr.slice(0, offset + 1);
        if (/<(?:div|p|span|blockquote)[^/>]*\bclass="[^"]*\blang-en\b[^"]*"[^>]*>(?:(?!<\/(?:div|p|blockquote)>)[\s\S])*$/i.test(beforeStr)) {
          return match;
        }
      }

      // 只有当前文本片段处于块级元素末尾（例如 </p>, </div>, </li> 或字符串末尾），才执行防孤字替换
      if (suffix === '<') {
        const afterTag = fullStr.slice(offset + match.length - 1);
        // 如果后面紧跟的是非块级的闭合标签（如 </mark>, </span>），且在其后还有文本内容，则不作为块级末尾孤字替换
        const isBlockEnd = /^(?:<\/(?:mark|span|em|strong|b|i|a|code)>)*\s*(?:<\/(?:p|div|h[1-6]|li|blockquote|section|article)>|$)/i.test(afterTag);
        if (!isBlockEnd) return match;
      }

      const { text: safeText } = rcsDetectOrphans(trimmed);
      const trailingSpaces = text.slice(trimmed.length);
      return `${prefix}${safeText}${trailingSpaces}${suffix}`;
    });
  }

  // 3. 临界高度自适应微调计算 (Dynamic Fitting)
  // 当卡片内容接近 828px 时计算微调参数，确保 0 溢出与呼吸感
  function rcsCalculateDynamicFit(contentHeight, maxHeight = 828) {
    const h = Number(contentHeight) || 0;
    if (h <= maxHeight) {
      return {
        scale: 1,
        paddingCompact: false,
        isOverflowing: false,
        adjustedHeight: h
      };
    }

    const overflowRatio = h / maxHeight;
    // 轻度溢出 (1.00 ~ 1.08)：通过 0.93 ~ 0.99x 微调与紧凑内边距自适应吸收
    if (overflowRatio <= 1.08) {
      const scale = Number((maxHeight / h).toFixed(3));
      return {
        scale: Math.max(0.93, scale),
        paddingCompact: true,
        isOverflowing: false,
        adjustedHeight: maxHeight
      };
    }

    // 重度溢出 (> 1.08)：触发警示态，封顶缩放到 0.92
    return {
      scale: 0.92,
      paddingCompact: true,
      isOverflowing: true,
      adjustedHeight: Math.round(h * 0.92)
    };
  }

  // 4. 纯原生 SVG 8px 基准网格与安全区辅助线生成器
  function rcsRenderGridOverlaySvg(width = 621, height = 828, opts = {}) {
    const gridStep = opts.gridStep || 8;
    const marginX = opts.marginX || 36;
    const marginY = opts.marginY || 48;
    const safeW = width - marginX * 2;
    const safeH = height - marginY * 2;

    let lines = '';
    // 水平基线
    for (let y = gridStep; y < height; y += gridStep) {
      const isMajor = (y % (gridStep * 4) === 0);
      const stroke = isMajor ? 'rgba(180, 160, 130, 0.28)' : 'rgba(180, 160, 130, 0.12)';
      lines += `<line x1="0" y1="${y}" x2="${width}" y2="${y}" stroke="${stroke}" stroke-width="${isMajor ? 1 : 0.5}" />`;
    }
    // 垂直辅助线
    for (let x = gridStep; x < width; x += gridStep) {
      const isMajor = (x % (gridStep * 4) === 0);
      const stroke = isMajor ? 'rgba(180, 160, 130, 0.24)' : 'rgba(180, 160, 130, 0.1)';
      lines += `<line x1="${x}" y1="0" x2="${x}" y2="${height}" stroke="${stroke}" stroke-width="${isMajor ? 1 : 0.5}" />`;
    }

    return `
      <svg class="grid-overlay-svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" style="position:absolute;inset:0;pointer-events:none;z-index:99;">
        ${lines}
        <!-- 小红书 3:4 安全边距框 -->
        <rect x="${marginX}" y="${marginY}" width="${safeW}" height="${safeH}" rx="6"
              fill="none" stroke="#d97706" stroke-width="1.5" stroke-dasharray="4,4" />
        <text x="${marginX + 8}" y="${marginY + 16}" font-size="10" font-weight="700" fill="#d97706" font-family="monospace">SAFETY MARGIN · 安全区</text>
      </svg>
    `;
  }

  const exp = {
    rcsDetectOrphans,
    rcsPreventOrphansHtml,
    rcsCalculateDynamicFit,
    rcsRenderGridOverlaySvg
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exp;
  } else {
    Object.assign(global, exp);
  }
})(typeof window !== 'undefined' ? window : globalThis);
