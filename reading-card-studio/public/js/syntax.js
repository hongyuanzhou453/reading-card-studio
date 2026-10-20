// 长难句句法树状图与挂靠修饰弧线可视化 (Syntax Dependency Arcs & Chunk Visualizer)
// 纯原生 JavaScript，零 npm 依赖，可在浏览器与 Node.js 测试环境同构运行。
//
// 核心定位：
// 攻克非母语学习者在外刊精读中最常遭遇的「主干被长修饰层层掩盖」难题。
// 纯原生 SVG 绘制修饰语（定语从句、分词短语、介词短语、状语从句）与主谓宾骨架的挂靠弧线（Dependency Arcs），
// 透视修饰路径，支持点击高亮整条句法修饰链。

(function (global) {
  'use strict';

  // 智能自动分块探测器（当未提供结构化 chunks 时自动切分修饰成分）
  function rcsAutoDetectChunks(text) {
    if (!text || typeof text !== 'string') return [];
    const chunks = [];
    const parts = text.split(/[,;—–]\s*/).map(p => p.trim()).filter(Boolean);
    if (parts.length <= 1) {
      const m = text.match(/^(.*?\b(?:although|while|because|if|as|since|when)\b.*?)\s+(.*)$/i);
      if (m) {
        return [
          { role: '从句状语 (Adverbial Clause)', text: m[1].trim() }
        ];
      }
      return [];
    }

    parts.forEach((part, idx) => {
      if (idx === 0 && /^(?:while|although|though|if|unless|because|since|given|despite|in light of)\b/i.test(part)) {
        chunks.push({ role: '让步/条件状语从句 (Adverbial)', text: part });
      } else if (/^(?:which|that|who|whose|where)\b/i.test(part)) {
        chunks.push({ role: '定语从句 (Attributive Clause)', text: part });
      } else if (/^(?:having|being|[a-z]+ing)\b/i.test(part)) {
        chunks.push({ role: '现在分词短语 (Participle)', text: part });
      } else if (/^(?:in|on|at|by|with|under|without|through|amid)\b/i.test(part)) {
        chunks.push({ role: '介词短语修饰 (Prepositional)', text: part });
      } else if (idx > 1 || (idx === 1 && chunks.length === 0)) {
        chunks.push({ role: '修饰成分 (Modifier)', text: part });
      }
    });

    return chunks;
  }

  // 1. 句法成分修饰关系拓扑分析器
  function rcsAnalyzeSyntaxDependencies(sentenceData = {}) {
    const fullText = sentenceData.text || '';
    let chunks = Array.isArray(sentenceData.chunks) ? [...sentenceData.chunks] : [];
    if (chunks.length === 0 && fullText) {
      chunks = rcsAutoDetectChunks(fullText);
    }

    const mainClause = sentenceData.main_clause || (chunks.length ? (fullText.replace(chunks[0].text, '').replace(/^[,;\s]+|[,;\s]+$/g, '') || fullText) : fullText);

    const nodes = [];
    // 节点 0：主干主谓宾 (Main Backbone)
    nodes.push({
      id: 'node-main',
      type: 'backbone',
      text: mainClause || (fullText.slice(0, 35) + '...'),
      role: '主句骨架 (Main Clause)',
      isMain: true
    });

    const dependencies = [];

    chunks.forEach((chunk, i) => {
      const cText = (chunk && chunk.text) || '';
      const cRole = (chunk && chunk.role) || '';
      if (!cText) return;

      const nodeId = `node-chunk-${i + 1}`;
      let depType = 'adverbial';
      let label = '修饰主谓';
      let targetId = 'node-main';

      const roleLower = cRole.toLowerCase();
      if (roleLower.includes('定语') || roleLower.includes('attributive') || roleLower.includes('限定') || roleLower.includes('which') || roleLower.includes('that')) {
        depType = 'attributive';
        label = '限定先行词 (修饰名词)';
      } else if (roleLower.includes('分词') || roleLower.includes('participle') || roleLower.includes('伴随') || roleLower.includes('ing') || roleLower.includes('ed')) {
        depType = 'participle';
        label = '伴随/状语挂靠';
      } else if (roleLower.includes('介词') || roleLower.includes('preposition') || roleLower.includes('prep')) {
        depType = 'prep';
        label = '介词短语修饰';
      } else if (roleLower.includes('同位') || roleLower.includes('appositive')) {
        depType = 'appositive';
        label = '同位语解释';
      } else if (roleLower.includes('状语') || roleLower.includes('让步') || roleLower.includes('条件') || roleLower.includes('原因')) {
        depType = 'adverbial';
        label = '语境状语约束';
      }

      nodes.push({
        id: nodeId,
        type: 'modifier',
        text: cText,
        role: cRole,
        depType: depType,
        isMain: false
      });

      dependencies.push({
        from: nodeId,
        to: targetId,
        label: label,
        depType: depType
      });
    });

    return {
      fullText,
      mainClause,
      nodes,
      dependencies
    };
  }

  // 2. 纯原生 SVG 挂靠弧线图生成器
  function rcsRenderSyntaxArcsSvg(analysis, opts = {}) {
    const nodes = analysis.nodes || [];
    const deps = analysis.dependencies || [];
    if (nodes.length <= 1) return '';

    const width = opts.width || 560;
    const height = Math.max(160, 60 + nodes.length * 28);
    const nodeY = height - 45; // 节点基准线
    const nodeCount = nodes.length;
    const colWidth = (width - 40) / nodeCount;

    // 计算各节点水平中心点
    const positions = {};
    nodes.forEach((node, i) => {
      positions[node.id] = {
        x: 20 + i * colWidth + colWidth / 2,
        y: nodeY,
        node: node
      };
    });

    // 生成挂靠贝塞尔弧线
    let arcsSvg = '';
    deps.forEach((dep, dIdx) => {
      const fromPos = positions[dep.from];
      const toPos = positions[dep.to];
      if (!fromPos || !toPos) return;

      const x1 = fromPos.x;
      const x2 = toPos.x;
      const midX = (x1 + x2) / 2;
      const span = Math.abs(x1 - x2);
      const arcHeight = Math.min(80, 25 + span * 0.25 + dIdx * 10);
      const peakY = nodeY - arcHeight;

      // 颜色阶梯
      const colorMap = {
        attributive: '#2563eb', // 蓝: 定语
        participle: '#7c3aed',  // 紫: 分词
        adverbial: '#d97706',   // 琥珀: 状语
        prep: '#059669',        // 绿: 介词
        appositive: '#dc2626'   // 红: 同位语
      };
      const strokeColor = colorMap[dep.depType] || '#854d0e';

      // 贝塞尔曲线: M x1 y1 Q midX peakY x2 y2
      arcsSvg += `
        <g class="syntax-arc-group" data-from="${dep.from}" data-to="${dep.to}">
          <path d="M ${x1.toFixed(1)} ${nodeY - 14} Q ${midX.toFixed(1)} ${peakY.toFixed(1)} ${x2.toFixed(1)} ${nodeY - 14}"
                fill="none" stroke="${strokeColor}" stroke-width="2" stroke-dasharray="3,3" class="syntax-curve" />
          <!-- 箭头 -->
          <polygon points="${x2.toFixed(1)},${nodeY - 14} ${(x2 + (x1 > x2 ? 5 : -5)).toFixed(1)},${nodeY - 20} ${(x2 + (x1 > x2 ? 5 : -5)).toFixed(1)},${nodeY - 8}"
                   fill="${strokeColor}" />
          <!-- 关系标签 -->
          <rect x="${(midX - 35).toFixed(1)}" y="${(peakY - 10).toFixed(1)}" width="70" height="18" rx="9" fill="#fff" stroke="${strokeColor}" stroke-width="1" />
          <text x="${midX.toFixed(1)}" y="${(peakY + 2).toFixed(1)}" font-size="9.5" font-weight="600" fill="${strokeColor}" text-anchor="middle" dominant-baseline="middle">${dep.label}</text>
        </g>
      `;
    });

    // 生成底部节点词块
    let nodesSvg = '';
    nodes.forEach((node) => {
      const pos = positions[node.id];
      const isMain = node.isMain;
      const boxW = Math.min(colWidth - 8, 160);
      const boxH = 32;
      const rectX = pos.x - boxW / 2;
      const rectY = pos.y - boxH / 2;

      const fill = isMain ? '#fef3c7' : '#f8fafc';
      const stroke = isMain ? '#d97706' : '#cbd5e1';
      const textColor = isMain ? '#78350f' : '#334155';

      nodesSvg += `
        <g class="syntax-node-group${isMain ? ' is-main' : ''}" data-id="${node.id}">
          <rect x="${rectX.toFixed(1)}" y="${rectY.toFixed(1)}" width="${boxW.toFixed(1)}" height="${boxH}" rx="6"
                fill="${fill}" stroke="${stroke}" stroke-width="${isMain ? 2 : 1.2}" />
          <text x="${pos.x.toFixed(1)}" y="${pos.y.toFixed(1)}" font-size="11" font-weight="${isMain ? '700' : '500'}"
                fill="${textColor}" text-anchor="middle" dominant-baseline="middle">${escapeXml(truncateText(node.text, 22))}</text>
        </g>
      `;
    });

    return `
      <svg class="syntax-diagram-svg" width="100%" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
        ${arcsSvg}
        ${nodesSvg}
      </svg>
    `;
  }

  // 3. 渲染完整长难句句法图解 HTML
  function rcsRenderSyntaxVisualizerHtml(sentenceData) {
    if (!sentenceData || !sentenceData.text) return '';
    const analysis = rcsAnalyzeSyntaxDependencies(sentenceData);
    const svg = rcsRenderSyntaxArcsSvg(analysis, { width: 560 });

    return `
      <div class="syntax-visualizer-box">
        <div class="syntax-viz-header">
          <span class="syntax-viz-title">🌳 长难句修饰挂靠拓扑 (Dependency Tree)</span>
          <span class="syntax-viz-sub">透视主谓宾骨架与从句修饰路径</span>
        </div>
        <div class="syntax-svg-wrap">
          ${svg}
        </div>
        <div class="syntax-roles-legend">
          ${(analysis.nodes || []).filter(n => !n.isMain).map(n => `
            <div class="syntax-legend-item">
              <span class="syntax-legend-role">${escapeXml(n.role)}:</span>
              <span class="syntax-legend-text">“${escapeXml(n.text)}”</span>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  function truncateText(str, max = 20) {
    if (!str) return '';
    return str.length > max ? str.slice(0, max - 1) + '…' : str;
  }

  function escapeXml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  const exp = {
    rcsAnalyzeSyntaxDependencies,
    rcsRenderSyntaxArcsSvg,
    rcsRenderSyntaxVisualizerHtml
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exp;
  } else {
    Object.assign(global, exp);
  }
})(typeof window !== 'undefined' ? window : globalThis);
