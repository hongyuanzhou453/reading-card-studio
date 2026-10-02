// 外资研报智库选材抽屉与跨项目通信引擎 (Research Library Picker & Bridge)
// 纯原生 JavaScript，零 npm 依赖，零构建。
// 联通本地外资研报浏览器 (http://127.0.0.1:8765)，支持 28,000+ 篇研报检索、
// 纯净英文提取、Slicer 智能黄金切片及一键载入精读训练与制卡工坊。

/* global rcsSlicePassage, rcsCleanPassage, updatePassageWordCount, updateWordCount */

(function () {
  const REPORT_SERVER = 'http://127.0.0.1:8765';

  function esc(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  const state = {
    isOpen: false,
    curated: null,
    comparativePairs: null,
    compareSearchQuery: '',
    targetSlot: 'single', // 'single' | 'A' | 'B' | 'compare_pairs'
    activeTab: 'macro', // 'macro' | 'tech' | 'mega_cap' | 'consumer_global' | 'compare_pairs' | 'search'
    searchQuery: '',
    searchResults: [],
    selectedReport: null,
    selectedPair: null,
    extractedData: null,
    goldenSlices: [],
    selectedSliceIndex: 0,
    loading: false,
    serverConnected: false,
  };

  const TAB_NAMES = {
    macro: '🌟 宏观与策略',
    tech: '🚀 前沿科技与芯片',
    mega_cap: '🏢 跨国巨头深度',
    consumer_global: '🌏 消费与全球化',
    compare_pairs: '⚔️ 机构对比精选组',
    search: '🔍 全库即时检索',
  };

  // ---------- 1. 跨窗口握手监听 (从研报浏览器一键直通) ----------

  function applyIncomingStudyData(payload) {
    if (!payload || !payload.passage) return;
    const isTrain = window.location.pathname.includes('train.html');
    const targetInput = isTrain ? document.querySelector('#passage') : document.querySelector('#article');
    if (!targetInput) return;

    targetInput.value = payload.passage;

    // 触发词数统计与界面刷新
    if (isTrain) {
      if (typeof updatePassageWordCount === 'function') updatePassageWordCount();
      const genreSelect = document.querySelector('#genre');
      if (genreSelect) {
        genreSelect.value = payload.genre || '投行研报';
        genreSelect.dispatchEvent(new Event('change'));
      }
    } else {
      if (typeof updateWordCount === 'function') updateWordCount();
      const srcInput = document.querySelector('#sourceNote');
      if (srcInput && payload.source) srcInput.value = payload.source;
    }

    // 弹出优雅提示横幅
    showToastBanner(`🎉 已从外资研报库载入：《${payload.title || '研报精选'}》（${payload.broker || ''}），共 ${payload.word_count || ''} 词！`);

    // 清理 hash
    if (window.location.hash.includes('from=report_browser')) {
      history.replaceState(null, '', window.location.pathname);
    }
  }

  function showToastBanner(msg) {
    let banner = document.getElementById('rcsStudyToastBanner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'rcsStudyToastBanner';
      banner.style.cssText = `
        position: fixed; top: 16px; left: 50%; transform: translateX(-50%);
        background: linear-gradient(135deg, #1e3a8a, #3b82f6);
        color: #fff; padding: 12px 22px; border-radius: 8px; font-size: 13.5px;
        box-shadow: 0 8px 24px rgba(0,0,0,0.22); z-index: 9999;
        display: flex; align-items: center; gap: 10px; font-weight: 600;
        animation: rcsFadeInDown 0.3s ease;
      `;
      document.body.appendChild(banner);
    }
    banner.textContent = msg;
    banner.style.display = 'flex';
    setTimeout(() => {
      if (banner) banner.style.display = 'none';
    }, 4500);
  }

  window.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'RCS_INCOMING_STUDY') {
      applyIncomingStudyData(e.data.payload);
      if (e.source && typeof e.source.postMessage === 'function') {
        e.source.postMessage({ type: 'RCS_STUDY_ACK', status: 'received' }, '*');
      }
    }
  });

  // 页面载入时检查待处理的学习数据
  window.addEventListener('DOMContentLoaded', () => {
    // 1. 尝试从 localStorage 恢复
    try {
      const pendingRaw = localStorage.getItem('rcs_pending_study');
      if (pendingRaw) {
        const item = JSON.parse(pendingRaw);
        if (item && Date.now() - item.timestamp < 60000) {
          applyIncomingStudyData(item);
          localStorage.removeItem('rcs_pending_study');
        }
      }
    } catch (e) {}

    // 2. 注入抽屉 DOM 与按钮监听
    initDrawerDom();
  });

  // ---------- 2. 研报智库选材抽屉 DOM 与交互 ----------

  function initDrawerDom() {
    // 查找打开选材抽屉的按钮
    const btnTrain = document.querySelector('#btnOpenResearchLibrary');
    if (btnTrain) btnTrain.addEventListener('click', () => openDrawer('single'));
    document.querySelector('#btnOpenPickerA')?.addEventListener('click', () => openDrawer('A'));
    document.querySelector('#btnOpenPickerB')?.addEventListener('click', () => openDrawer('B'));
    document.querySelector('#btnOpenComparePairs')?.addEventListener('click', () => openDrawer('compare_pairs'));

    // 制卡工坊也允许有入口
    const btnArticleClean = document.querySelector('#btnCleanArticle');
    if (btnArticleClean && !document.querySelector('#btnOpenResearchLibraryStudio')) {
      const btnStudio = document.createElement('button');
      btnStudio.type = 'button';
      btnStudio.id = 'btnOpenResearchLibraryStudio';
      btnStudio.className = 'btn-text-tool';
      btnStudio.style.color = 'var(--accent, #8a5a1f)';
      btnStudio.style.fontWeight = '600';
      btnStudio.title = '从本地 2.8 万篇外资投行研报库直接选材与黄金切片';
      btnStudio.textContent = '📚 研报智库选材';
      btnStudio.addEventListener('click', () => openDrawer('single'));
      btnArticleClean.parentNode.insertBefore(btnStudio, btnArticleClean);
    }

    if (document.getElementById('researchPickerDrawer')) return;

    const drawerHtml = `
      <div id="researchPickerDrawer" class="drawer" hidden>
        <div class="drawer-backdrop" id="researchPickerBackdrop"></div>
        <div class="drawer-content" style="width: 720px; max-width: 95vw;">
          <div class="drawer-header" style="background:#f4f1ea; border-bottom:1px solid var(--line);">
            <div>
              <h3 style="font-size:16px; font-weight:700; color:var(--ink); display:flex; align-items:center; gap:8px;">
                <span>📚</span> 外资投行研报智库选材
                <span style="font-size:11px; font-weight:600; padding:2px 7px; border-radius:4px; background:#e2ded4; color:#5c5549;">28,000+ 篇原版研报</span>
              </h3>
              <div class="drawer-sub">
                一键调取高盛、大摩、小摩等原版研报英文正文，配合 Slicer 黄金切片直接开练
              </div>
            </div>
            <button class="btn btn-ghost btn-xs" id="btnCloseResearchPicker" style="font-size:16px;">✕</button>
          </div>

          <!-- 抽屉顶部选项卡 -->
          <div class="drawer-tabs" style="padding:10px 16px 8px; margin-bottom:0; background:#fff; border-bottom:1px solid var(--line); overflow-x:auto;">
            <button class="drawer-tab is-active" data-tab="macro">🌟 宏观与策略</button>
            <button class="drawer-tab" data-tab="tech">🚀 前沿科技与芯片</button>
            <button class="drawer-tab" data-tab="mega_cap">🏢 跨国巨头深度</button>
            <button class="drawer-tab" data-tab="consumer_global">🌏 消费与出海</button>
            <button class="drawer-tab" data-tab="compare_pairs">⚔️ 机构对比精选组</button>
            <button class="drawer-tab" data-tab="search">🔍 全库搜索</button>
          </div>

          <!-- 搜索条（仅在搜索 tab 或辅助筛选） -->
          <div id="researchPickerSearchBar" style="display:none; padding:10px 16px; background:#faf8f5; border-bottom:1px solid var(--line); gap:8px;">
            <input type="text" id="researchPickerSearchInput" class="drawer-search" placeholder="输入股票代码、公司名或关键词 (如 NVDA, 腾讯, Federal Reserve, inflation)..." style="font-size:13px; padding:7px 12px;" />
            <button type="button" class="btn btn-sm" id="btnDoResearchSearch" style="padding:4px 14px;">搜索</button>
          </div>

          <!-- 抽屉主体：左列表 + 右预览切片 -->
          <div class="drawer-body" id="researchPickerBody" style="display:flex; flex-direction:row; padding:0; gap:0; overflow:hidden;">
            <!-- 左侧报告列表 -->
            <div id="researchReportList" style="flex:1; border-right:1px solid var(--line); overflow-y:auto; padding:14px 16px; display:flex; flex-direction:column; gap:10px;">
              <div style="color:var(--ink-soft); font-size:13px; text-align:center; padding:30px 0;">
                ⏳ 正在连接本地研报数据中枢...
              </div>
            </div>

            <!-- 右侧详情与黄金切片采纳面板 -->
            <div id="researchReportPreview" style="flex:1.2; overflow-y:auto; padding:16px 18px; background:#fff; display:flex; flex-direction:column; gap:12px;">
              <div style="color:var(--ink-soft); font-size:13px; text-align:center; padding:60px 0;">
                👈 请在左侧选择一篇研报查看英文正文与黄金选段
              </div>
            </div>
          </div>

          <!-- 抽屉底部状态栏 -->
          <div class="drawer-footer" style="display:flex; justify-content:space-between; align-items:center; background:#f4f1ea; padding:10px 18px;">
            <div id="researchPickerServerStatus" style="font-size:12px; color:var(--ink-soft); display:flex; align-items:center; gap:6px;">
              <span style="display:inline-block; width:7px; height:7px; border-radius:50%; background:#9ca3af;"></span>
              <span>检查研报服务连接...</span>
            </div>
            <div style="display:flex; gap:8px;">
              <a href="${REPORT_SERVER}" target="_blank" class="btn btn-ghost btn-xs" style="text-decoration:none;">
                🌐 打开研报智能浏览器 (8765) ↗
              </a>
              <button type="button" class="btn btn-ghost btn-xs" id="btnRefreshResearchPicker">🔄 刷新列表</button>
            </div>
          </div>
        </div>
      </div>
    `;

    document.body.insertAdjacentHTML('beforeend', drawerHtml);

    // 绑定抽屉交互
    document.getElementById('btnCloseResearchPicker').addEventListener('click', closeDrawer);
    document.getElementById('researchPickerBackdrop').addEventListener('click', closeDrawer);
    document.getElementById('btnRefreshResearchPicker').addEventListener('click', () => {
      if (state.activeTab === 'compare_pairs') {
        loadComparativePairs();
      } else {
        loadCuratedReports();
      }
    });

    // Tab 切换
    document.querySelectorAll('#researchPickerDrawer .drawer-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('#researchPickerDrawer .drawer-tab').forEach((t) => t.classList.remove('is-active'));
        tab.classList.add('is-active');
        state.activeTab = tab.dataset.tab;
        const searchBar = document.getElementById('researchPickerSearchBar');
        if (state.activeTab === 'search') {
          if (searchBar) searchBar.style.display = 'flex';
          renderReportList(state.searchResults, '请输入关键词搜索 28,000+ 篇研报');
        } else if (state.activeTab === 'compare_pairs') {
          if (searchBar) searchBar.style.display = 'none';
          loadComparativePairs();
        } else {
          if (searchBar) searchBar.style.display = 'none';
          renderCurrentTabReports();
        }
      });
    });

    // 搜索执行
    const searchBtn = document.getElementById('btnDoResearchSearch');
    const searchInput = document.getElementById('researchPickerSearchInput');
    if (searchBtn && searchInput) {
      const doSearch = () => {
        const q = searchInput.value.trim();
        if (!q) return;
        executeSearch(q);
      };
      searchBtn.addEventListener('click', doSearch);
      searchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') doSearch();
      });
    }
  }

  function openDrawer(slot = 'single') {
    state.targetSlot = slot;
    const drawer = document.getElementById('researchPickerDrawer');
    if (!drawer) return;
    drawer.hidden = false;
    // 强制触发 reflow 产生平滑滑动
    void drawer.offsetWidth;
    drawer.classList.add('is-open');
    state.isOpen = true;

    if (slot === 'compare_pairs') {
      const tab = document.querySelector('#researchPickerDrawer .drawer-tab[data-tab="compare_pairs"]');
      if (tab) tab.click();
    } else {
      // 若处于普通分类 Tab
      if (state.activeTab === 'compare_pairs') {
        const defaultTab = document.querySelector('#researchPickerDrawer .drawer-tab[data-tab="macro"]');
        if (defaultTab) defaultTab.click();
      } else if (!state.curated) {
        loadCuratedReports();
      }
    }
  }

  function closeDrawer() {
    const drawer = document.getElementById('researchPickerDrawer');
    if (!drawer) return;
    drawer.classList.remove('is-open');
    state.isOpen = false;
    setTimeout(() => {
      if (!state.isOpen) drawer.hidden = true;
    }, 280);
  }

  // ---------- 3. API 请求与数据渲染 ----------

  async function loadCuratedReports() {
    updateServerStatus('loading', '正在连接研报服务 (8765)...');
    try {
      const res = await fetch(`${REPORT_SERVER}/api/study-curated`, { signal: AbortSignal.timeout(5000) });
      const data = await res.json();
      state.curated = data;
      state.serverConnected = true;
      updateServerStatus('online', '已连接本地研报智库 (8765)');
      renderCurrentTabReports();
    } catch (err) {
      state.serverConnected = false;
      updateServerStatus('offline', '研报服务未连接');
      const listEl = document.getElementById('researchReportList');
      if (listEl) {
        listEl.innerHTML = `
          <div style="padding: 30px 16px; text-align: center; color: var(--ink-soft); font-size: 13px;">
            <div style="font-size: 24px; margin-bottom: 8px;">⚠️</div>
            <div style="font-weight: 600; color: var(--ink); margin-bottom: 6px;">本地研报服务尚未启动</div>
            <p style="margin-bottom: 12px; line-height: 1.5;">请在终端进入研报目录并运行：<br><code style="background:#eee; padding:2px 6px; border-radius:4px;">python launch_report_browser.py</code></p>
            <button class="btn btn-sm" onclick="rcsOpenResearchLibrary()" style="font-size:12px;">重试连接</button>
          </div>
        `;
      }
    }
  }

  function updateServerStatus(status, text) {
    const el = document.getElementById('researchPickerServerStatus');
    if (!el) return;
    const color = status === 'online' ? '#10b981' : status === 'loading' ? '#f59e0b' : '#ef4444';
    el.innerHTML = `
      <span style="display:inline-block; width:7px; height:7px; border-radius:50%; background:${color};"></span>
      <span>${text}</span>
    `;
  }

  function renderCurrentTabReports() {
    if (!state.curated) return;
    const reports = state.curated[state.activeTab] || [];
    renderReportList(reports, '暂无该分类推荐研报');
  }

  let compareSearchDebounceTimer = null;

  async function loadComparativePairs(query = '') {
    state.compareSearchQuery = query;
    const listEl = document.getElementById('researchReportList');
    const previewEl = document.getElementById('researchReportPreview');
    if (listEl) {
      listEl.innerHTML = `<div style="text-align:center; padding:30px; color:var(--ink-soft);">⏳ 正在获取机构对比研报${query ? `（检索 “${query}”）` : '精选组'}...</div>`;
    }
    if (previewEl) {
      previewEl.innerHTML = `
        <div style="color:var(--ink-soft); font-size:13px; text-align:center; padding:60px 0;">
          👈 请在左侧选择一组机构研报对，查看两家机构的预期差与分歧论点
        </div>`;
    }

    const url = query ? `${REPORT_SERVER}/api/study-pairs?q=${encodeURIComponent(query)}` : `${REPORT_SERVER}/api/study-pairs`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
      const data = await res.json();
      state.comparativePairs = data.pairs || [];
      state.serverConnected = true;
      updateServerStatus('online', '已连接本地研报智库 (8765)');
    } catch (err) {
      // 离线/服务未开时的内置标杆对比组兜底
      const basePairs = [
        {
          pair_id: 'demo_nvda',
          target: '英伟达 (NVIDIA)',
          theme: 'AI 算力与终端生态预期差',
          passageA: typeof DEMO_COMPARE_PAIR !== 'undefined' ? DEMO_COMPARE_PAIR.passageA : '',
          passageB: typeof DEMO_COMPARE_PAIR !== 'undefined' ? DEMO_COMPARE_PAIR.passageB : '',
          report_a: { broker: '高盛 (Goldman Sachs)', rating: '买入 (Buy)', topic: 'Blackwell NVL72 资本开支持续性深度测算', date: '2025-01' },
          report_b: { broker: '摩根士丹利 (Morgan Stanley)', rating: '平配 (Equal-weight)', topic: 'CSP 资本回报率放缓与定制 ASIC 分流预警', date: '2025-01' },
        },
        {
          pair_id: 'demo_aapl',
          target: '苹果 (Apple)',
          theme: '端侧 AI 换机周期与生态变现',
          passageA: '', passageB: '',
          report_a: { broker: '摩根士丹利 (Morgan Stanley)', rating: '超配 (Overweight)', topic: 'Apple Intelligence 驱动 iPhone 换机超级周期', date: '2025-02' },
          report_b: { broker: '瑞银 (UBS)', rating: '中性 (Neutral)', topic: '大中华区竞争加剧与端侧算力变现节奏递延', date: '2025-02' },
        },
        {
          pair_id: 'demo_fomc',
          target: '美联储与宏观降息',
          theme: '中性利率与政策宽松路径分歧',
          passageA: '', passageB: '',
          report_a: { broker: '摩根大通 (J.P. Morgan)', rating: '宽松加速 (Dovish)', topic: '就业下行风险加剧与预防式连续降息路线图', date: '2025-01' },
          report_b: { broker: '高盛 (Goldman Sachs)', rating: '循序渐进 (Hawkish Hold)', topic: '结构性生产率繁荣与中性利率抬升假说', date: '2025-01' },
        }
      ];

      if (query) {
        const qL = query.toLowerCase();
        state.comparativePairs = basePairs.filter((p) =>
          (p.target || '').toLowerCase().includes(qL) ||
          (p.theme || '').toLowerCase().includes(qL) ||
          (p.report_a?.broker || '').toLowerCase().includes(qL) ||
          (p.report_b?.broker || '').toLowerCase().includes(qL)
        );
      } else {
        state.comparativePairs = basePairs;
      }
    }
    renderComparativePairsList();
  }

  function bindCompareSearchEvents() {
    const input = document.getElementById('comparePairsQuickSearch');
    if (input) {
      input.addEventListener('input', (e) => {
        clearTimeout(compareSearchDebounceTimer);
        const val = e.target.value.trim();
        compareSearchDebounceTimer = setTimeout(() => {
          loadComparativePairs(val);
        }, 350);
      });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          clearTimeout(compareSearchDebounceTimer);
          loadComparativePairs(e.target.value.trim());
        }
      });
    }

    document.querySelectorAll('.btn-compare-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        const chip = btn.dataset.chip || '';
        loadComparativePairs(chip);
      });
    });
  }

  function renderComparativePairsList() {
    const listEl = document.getElementById('researchReportList');
    if (!listEl) return;
    const pairs = state.comparativePairs || [];

    const searchBarHtml = `
      <div class="compare-search-header" style="padding-bottom:10px; margin-bottom:10px; border-bottom:1px solid var(--line); display:flex; flex-direction:column; gap:6px;">
        <input type="text" id="comparePairsQuickSearch" placeholder="🔍 检索标的/公司/代码（如 NVDA, 比亚迪, ASML, 降息...）" value="${esc(state.compareSearchQuery || '')}" style="width:100%; padding:6px 10px; font-size:12px; border:1px solid var(--line); border-radius:4px; box-sizing:border-box;">
        <div style="display:flex; gap:4px; flex-wrap:wrap;">
          <button type="button" class="btn-compare-chip ${!state.compareSearchQuery ? 'is-active' : ''}" data-chip="" style="font-size:11px; padding:2px 7px; border-radius:3px; border:1px solid var(--line); background:${!state.compareSearchQuery ? 'var(--accent)' : '#f4f1ea'}; color:${!state.compareSearchQuery ? '#fff' : 'var(--ink)'}; cursor:pointer;">全部</button>
          <button type="button" class="btn-compare-chip ${state.compareSearchQuery === 'NVDA' ? 'is-active' : ''}" data-chip="NVDA" style="font-size:11px; padding:2px 7px; border-radius:3px; border:1px solid var(--line); background:${state.compareSearchQuery === 'NVDA' ? 'var(--accent)' : '#f4f1ea'}; color:${state.compareSearchQuery === 'NVDA' ? '#fff' : 'var(--ink)'}; cursor:pointer;">英伟达</button>
          <button type="button" class="btn-compare-chip ${state.compareSearchQuery === '苹果' ? 'is-active' : ''}" data-chip="苹果" style="font-size:11px; padding:2px 7px; border-radius:3px; border:1px solid var(--line); background:${state.compareSearchQuery === '苹果' ? 'var(--accent)' : '#f4f1ea'}; color:${state.compareSearchQuery === '苹果' ? '#fff' : 'var(--ink)'}; cursor:pointer;">苹果</button>
          <button type="button" class="btn-compare-chip ${state.compareSearchQuery === '美联储' ? 'is-active' : ''}" data-chip="美联储" style="font-size:11px; padding:2px 7px; border-radius:3px; border:1px solid var(--line); background:${state.compareSearchQuery === '美联储' ? 'var(--accent)' : '#f4f1ea'}; color:${state.compareSearchQuery === '美联储' ? '#fff' : 'var(--ink)'}; cursor:pointer;">美联储</button>
          <button type="button" class="btn-compare-chip ${state.compareSearchQuery === '比亚迪' ? 'is-active' : ''}" data-chip="比亚迪" style="font-size:11px; padding:2px 7px; border-radius:3px; border:1px solid var(--line); background:${state.compareSearchQuery === '比亚迪' ? 'var(--accent)' : '#f4f1ea'}; color:${state.compareSearchQuery === '比亚迪' ? '#fff' : 'var(--ink)'}; cursor:pointer;">比亚迪</button>
        </div>
      </div>
    `;

    if (!pairs.length) {
      listEl.innerHTML = searchBarHtml + `<div style="text-align:center; padding:30px 16px; color:var(--ink-soft); font-size:13px;">未在研报库中找到匹配的机构对比组，可尝试更换关键词或点击「全部」</div>`;
      bindCompareSearchEvents();
      return;
    }

    const cardsHtml = pairs.map((p, idx) => {
      const isSelected = state.selectedPair && state.selectedPair.pair_id === p.pair_id;
      const bA = p.report_a?.broker || '机构 A';
      const bB = p.report_b?.broker || '机构 B';

      return `
        <div class="report-item-card pair-item-card" data-pair-idx="${idx}" style="
          padding: 11px 13px; border-radius: var(--radius-xs); border: 1px solid ${isSelected ? 'var(--accent)' : 'var(--line)'};
          background: ${isSelected ? '#fffdfa' : '#fff'}; cursor: pointer; transition: all 0.15s ease; box-shadow: 0 1px 3px rgba(0,0,0,0.04);
        ">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
            <span style="font-size:11px; font-weight:700; color:#8a5a1f; background:#faede0; padding:2px 6px; border-radius:3px;">
              ⚔️ 对比组 #${idx + 1}
            </span>
            <span style="font-size:11px; color:var(--ink-soft); font-weight:600;">${esc(p.target)}</span>
          </div>
          <div style="font-size:13px; font-weight:700; color:var(--ink); line-height:1.4; margin-bottom:5px;">
            ${esc(p.theme || '预期差分歧')}
          </div>
          <div style="display:flex; gap:6px; font-size:11px; color:var(--ink-soft);">
            <span style="background:#f4f1ea; padding:2px 5px; border-radius:3px;">🏢 ${esc(bA)}</span>
            <span style="color:#b45309; font-weight:700;">vs</span>
            <span style="background:#f4f1ea; padding:2px 5px; border-radius:3px;">🏢 ${esc(bB)}</span>
          </div>
        </div>
      `;
    }).join('');

    listEl.innerHTML = searchBarHtml + cardsHtml;
    bindCompareSearchEvents();

    listEl.querySelectorAll('.pair-item-card').forEach((card) => {
      card.addEventListener('click', () => {
        const idx = parseInt(card.dataset.pairIdx, 10);
        const pair = pairs[idx];
        if (pair) selectComparativePair(pair);
      });
    });

    // 默认高亮选择第一组
    if (!state.selectedPair && pairs[0]) {
      selectComparativePair(pairs[0]);
    }
  }

  function selectComparativePair(pair) {
    state.selectedPair = pair;
    // 高亮选中项
    document.querySelectorAll('#researchReportList .pair-item-card').forEach((c) => {
      c.style.borderColor = 'var(--line)';
      c.style.background = '#fff';
    });
    const clicked = document.querySelector(`#researchReportList .pair-item-card[data-pair-idx="${state.comparativePairs.indexOf(pair)}"]`);
    if (clicked) {
      clicked.style.borderColor = 'var(--accent)';
      clicked.style.background = '#fffdfa';
    }

    const previewEl = document.getElementById('researchReportPreview');
    if (!previewEl) return;

    const rA = pair.report_a || {};
    const rB = pair.report_b || {};

    previewEl.innerHTML = `
      <div style="border-bottom:1px solid var(--line); padding-bottom:12px; margin-bottom:10px;">
        <div style="display:flex; align-items:center; gap:8px; margin-bottom:4px;">
          <span style="font-size:16px;">⚔️</span>
          <span style="font-size:15px; font-weight:700; color:var(--ink);">${pair.target}</span>
        </div>
        <div style="font-size:12.5px; color:var(--ink-soft); line-height:1.45;">
          核心分歧：<b>${pair.theme || '预期差与估值传导分歧'}</b>
        </div>
      </div>

      <!-- 机构 A 与 机构 B 对决卡片 -->
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-bottom:14px;">
        <div style="border:1px solid var(--line); border-radius:var(--radius-xs); padding:10px 12px; background:#faf9f5;">
          <div style="font-size:11px; font-weight:700; color:#1e40af; margin-bottom:3px;">🏢 机构 A 视角</div>
          <div style="font-size:13px; font-weight:700; color:var(--ink);">${rA.broker || '高盛'}</div>
          <div style="font-size:11px; color:#15803d; font-weight:600; margin-top:2px;">${rA.rating || '买入评级'}</div>
          <div style="font-size:11.5px; color:var(--ink-soft); line-height:1.4; margin-top:5px;">${rA.topic || ''}</div>
        </div>

        <div style="border:1px solid var(--line); border-radius:var(--radius-xs); padding:10px 12px; background:#faf9f5;">
          <div style="font-size:11px; font-weight:700; color:#b45309; margin-bottom:3px;">🏢 机构 B 视角</div>
          <div style="font-size:13px; font-weight:700; color:var(--ink);">${rB.broker || '大摩'}</div>
          <div style="font-size:11px; color:#b45309; font-weight:600; margin-top:2px;">${rB.rating || '平配/审慎'}</div>
          <div style="font-size:11.5px; color:var(--ink-soft); line-height:1.4; margin-top:5px;">${rB.topic || ''}</div>
        </div>
      </div>

      <div style="margin-bottom:14px;">
        <button type="button" class="btn btn-accent" id="btnAdoptComparePair" style="width:100%; padding:9px; font-weight:700; font-size:13.5px;">
          ⚔️ 采纳此机构对比组并开始精读
        </button>
      </div>

      <div style="font-size:12px; color:var(--ink-soft); line-height:1.5; background:#f4f1ea; padding:10px 12px; border-radius:var(--radius-xs);">
        💡 <b>AI 教练导引提点</b>：本组研报将自动填入精读训练的「研报 A」与「研报 B」输入槽，由 AI 教练带领你完成 5 轮针对「预期差共识偏离 · 语气确信度温差 · 关键假设对决 · 估值乘数分野」的深度博弈训练。
      </div>
    `;

    document.getElementById('btnAdoptComparePair')?.addEventListener('click', () => {
      adoptComparativePair(pair);
    });
  }

  async function adoptComparativePair(pair) {
    const isTrain = window.location.pathname.includes('train.html');
    if (!isTrain) return;

    // 切换至对比模式
    const tabCompare = document.querySelector('#tabModeCompare');
    if (tabCompare) tabCompare.click();

    const elTarget = document.querySelector('#compareTarget');
    if (elTarget) elTarget.value = `${pair.target}: ${pair.theme || '预期差分歧'}`;
    const elBrokerA = document.querySelector('#brokerA');
    if (elBrokerA) elBrokerA.value = `${pair.report_a?.broker || '机构 A'} · ${pair.report_a?.rating || '买入评级'}`;
    const elBrokerB = document.querySelector('#brokerB');
    if (elBrokerB) elBrokerB.value = `${pair.report_b?.broker || '机构 B'} · ${pair.report_b?.rating || '平配评级'}`;

    let textA = pair.passageA || '';
    let textB = pair.passageB || '';

    // 若有远程报告文件名且本地未存纯净正文，尝试抓取提取正文
    if (!textA && pair.report_a?.filename) {
      try {
        const resA = await fetch(`${REPORT_SERVER}/api/extract-study-text?filename=${encodeURIComponent(pair.report_a.filename)}&pages=3`);
        const dataA = await resA.json();
        if (dataA.status === 'success') {
          if (typeof rcsSlicePassage === 'function') {
            const slices = rcsSlicePassage(dataA.clean_text);
            textA = (slices && slices[0]) ? slices[0].text : dataA.clean_text;
          } else {
            textA = dataA.clean_text;
          }
        }
      } catch (e) {}
    }

    if (!textB && pair.report_b?.filename) {
      try {
        const resB = await fetch(`${REPORT_SERVER}/api/extract-study-text?filename=${encodeURIComponent(pair.report_b.filename)}&pages=3`);
        const dataB = await resB.json();
        if (dataB.status === 'success') {
          if (typeof rcsSlicePassage === 'function') {
            const slices = rcsSlicePassage(dataB.clean_text);
            textB = (slices && slices[0]) ? slices[0].text : dataB.clean_text;
          } else {
            textB = dataB.clean_text;
          }
        }
      } catch (e) {}
    }

    // 若仍为空则回退到 DEMO 标杆段落
    if (!textA && typeof DEMO_COMPARE_PAIR !== 'undefined') textA = DEMO_COMPARE_PAIR.passageA;
    if (!textB && typeof DEMO_COMPARE_PAIR !== 'undefined') textB = DEMO_COMPARE_PAIR.passageB;

    const elPassageA = document.querySelector('#passageA');
    if (elPassageA) elPassageA.value = textA;
    const elPassageB = document.querySelector('#passageB');
    if (elPassageB) elPassageB.value = textB;

    if (typeof updateCompareWordCounts === 'function') updateCompareWordCounts();
    closeDrawer();
    showToastBanner(`⚔️ 已载入机构对比组：《${pair.target}》！可直接点击「开始对比训练」`);
  }

  async function executeSearch(query) {
    const listEl = document.getElementById('researchReportList');
    if (listEl) {
      listEl.innerHTML = `<div style="text-align:center; padding:30px; color:var(--ink-soft);">🔍 正在全库检索 "${query}"...</div>`;
    }
    try {
      const res = await fetch(`${REPORT_SERVER}/api/reports?q=${encodeURIComponent(query)}&page_size=25`);
      const data = await res.json();
      state.searchResults = data.items || [];
      renderReportList(state.searchResults, `未找到与 "${query}" 匹配的研报`);
    } catch (err) {
      if (listEl) listEl.innerHTML = `<div style="text-align:center; padding:30px; color:#ef4444;">检索失败: ${err.message}</div>`;
    }
  }

  function renderReportList(reports, emptyMsg) {
    const listEl = document.getElementById('researchReportList');
    if (!listEl) return;
    if (!reports || reports.length === 0) {
      listEl.innerHTML = `<div style="text-align:center; padding:40px 16px; color:var(--ink-soft); font-size:13px;">${emptyMsg}</div>`;
      return;
    }

    listEl.innerHTML = reports.map((r, idx) => {
      const broker = r.broker || '外资券商';
      const date = r.date || '';
      const topic = r.topic || r.company_name || r.filename;
      const thesis = r.core_thesis || '';
      const isSelected = state.selectedReport && state.selectedReport.filename === r.filename;

      return `
        <div class="report-item-card" data-idx="${idx}" style="
          padding: 10px 12px; border-radius: var(--radius-xs); border: 1px solid ${isSelected ? 'var(--accent)' : 'var(--line)'};
          background: ${isSelected ? '#fffdfa' : '#fff'}; cursor: pointer; transition: all 0.15s ease; box-shadow: 0 1px 3px rgba(0,0,0,0.04);
        ">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
            <span style="font-size:11px; font-weight:700; color:var(--ink-soft); background:#f4f1ea; padding:2px 6px; border-radius:3px;">
              ${broker}
            </span>
            <span style="font-size:11px; color:var(--ink-soft);">${date}</span>
          </div>
          <div style="font-size:13px; font-weight:600; color:var(--ink); line-height:1.4; margin-bottom:5px;">
            ${topic}
          </div>
          ${thesis ? `<div style="font-size:11.5px; color:var(--ink-soft); line-height:1.4; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden;">${thesis}</div>` : ''}
        </div>
      `;
    }).join('');

    // 点击单篇研报事件
    listEl.querySelectorAll('.report-item-card').forEach((card) => {
      card.addEventListener('click', () => {
        const idx = parseInt(card.dataset.idx, 10);
        const report = reports[idx];
        if (!report) return;
        selectReport(report);
      });
    });
  }

  async function selectReport(report) {
    state.selectedReport = report;
    state.extractedData = null;
    state.goldenSlices = [];

    // 高亮左侧列表选中项
    document.querySelectorAll('#researchReportList .report-item-card').forEach((c) => {
      c.style.borderColor = 'var(--line)';
      c.style.background = '#fff';
    });
    const clickedCard = document.querySelector(`#researchReportList .report-item-card[data-idx]`);
    if (clickedCard) {
      clickedCard.style.borderColor = 'var(--accent)';
      clickedCard.style.background = '#fffdfa';
    }

    const previewEl = document.getElementById('researchReportPreview');
    if (!previewEl) return;

    previewEl.innerHTML = `
      <div style="text-align:center; padding:50px 0; color:var(--ink-soft);">
        <div style="font-size:20px; margin-bottom:8px;">⏳</div>
        <div>正在从原版 PDF 提取纯净英文正文...</div>
        <div style="font-size:11.5px; margin-top:4px;">已自动剔除免责条款、图表与分析师联系方式</div>
      </div>
    `;

    try {
      const res = await fetch(`${REPORT_SERVER}/api/extract-study-text?filename=${encodeURIComponent(report.filename)}&pages=3`);
      const data = await res.json();
      state.extractedData = data;

      if (data.status !== 'success') {
        previewEl.innerHTML = `
          <div style="padding:20px; text-align:center; color:#ef4444; font-size:13px;">
            ⚠️ 文本提取提示: ${data.message || '未提取到正文文本（可能为加密扫描件）'}
          </div>
        `;
        return;
      }

      // 联动 Slicer 进行黄金切片测算
      if (typeof rcsSlicePassage === 'function') {
        state.goldenSlices = rcsSlicePassage(data.clean_text) || [];
      }

      renderReportPreview();
    } catch (err) {
      previewEl.innerHTML = `
        <div style="padding:20px; text-align:center; color:#ef4444; font-size:13px;">
          提取失败: ${err.message}
        </div>
      `;
    }
  }

  function renderReportPreview() {
    const previewEl = document.getElementById('researchReportPreview');
    const data = state.extractedData;
    const report = state.selectedReport;
    if (!previewEl || !data || !report) return;

    const hasSlices = state.goldenSlices && state.goldenSlices.length > 0;
    const slicesHtml = hasSlices ? `
      <div style="margin-top:14px; border-top:1px dashed var(--line); padding-top:12px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
          <span style="font-size:13px; font-weight:700; color:var(--ink); display:flex; align-items:center; gap:6px;">
            <span>✂️</span> Slicer 智能推荐黄金精读选段
          </span>
          <span style="font-size:11.5px; color:var(--ink-soft);">
            共测算推荐 ${state.goldenSlices.length} 个最佳教学切片
          </span>
        </div>
        <div style="display:flex; flex-direction:column; gap:8px;">
          ${state.goldenSlices.map((sl, idx) => `
            <div class="slice-card-item" data-slice-idx="${idx}" style="
              padding:10px 12px; border:1px solid ${state.selectedSliceIndex === idx ? 'var(--accent)' : 'var(--line)'};
              border-radius:var(--radius-xs); background:${state.selectedSliceIndex === idx ? '#fbf8f2' : '#fafafa'}; cursor:pointer;
            ">
              <div style="display:flex; justify-content:space-between; margin-bottom:4px; font-size:11.5px;">
                <span style="font-weight:700; color:${state.selectedSliceIndex === idx ? 'var(--accent)' : 'var(--ink)'};">
                  选段 ${idx + 1}（${sl.word_count} 词 · 教学价值分 ${sl.score}）
                </span>
                <span style="color:var(--ink-soft);">
                  含语气词 ${sl.hedging_terms?.length || 0} 个 · 论证标记 ${sl.logic_terms?.length || 0} 个
                </span>
              </div>
              <div style="font-size:12px; color:var(--ink); line-height:1.45; font-family:ui-monospace, Menlo, monospace; display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; overflow:hidden;">
                ${sl.text}
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    ` : '';

    previewEl.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:8px;">
        <div>
          <div style="font-size:14px; font-weight:700; color:var(--ink); line-height:1.4;">
            ${report.topic || report.company_name || report.filename}
          </div>
          <div style="font-size:11.5px; color:var(--ink-soft); margin-top:2px;">
            ${report.broker || ''} · ${report.date || ''} · 提取前 ${data.pages_extracted} 页纯净正文（共 ${data.word_count} 词）
          </div>
        </div>
      </div>

      <!-- 操作按钮条 -->
      <div style="display:flex; flex-direction:column; gap:6px; margin-bottom:10px;">
        ${window.location.pathname.includes('train.html') ? `
          <div style="display:flex; gap:8px;">
            <button type="button" class="btn btn-sm btn-adopt-slot" data-slot="A" style="flex:1; font-weight:600; background:#1e3a8a; color:#fff;" title="将当前黄金选段填入研报 A 槽位">
              🏢 填入研报 A
            </button>
            <button type="button" class="btn btn-sm btn-adopt-slot" data-slot="B" style="flex:1; font-weight:600; background:#854d0e; color:#fff;" title="将当前黄金选段填入研报 B 槽位">
              🏢 填入研报 B
            </button>
          </div>
        ` : ''}
        <div style="display:flex; gap:8px;">
          <button type="button" class="btn btn-sm" id="btnAdoptGoldenSlice" style="flex:1; font-weight:600;">
            ✓ 采纳黄金选段并开始
          </button>
          <button type="button" class="btn btn-ghost btn-sm" id="btnAdoptFullClean" style="flex:1;">
            📄 采纳整篇正文 (${data.word_count} 词)
          </button>
        </div>
      </div>

      <!-- 黄金切片推荐区 -->
      ${slicesHtml}

      <!-- 纯净英文正文预览 -->
      <div style="margin-top:12px; border-top:1px dashed var(--line); padding-top:10px;">
        <div style="font-size:12px; font-weight:600; color:var(--ink-soft); margin-bottom:6px;">
          📖 提取原汁原味纯净英文正文（可滚动查看）:
        </div>
        <div style="
          padding:12px; border-radius:var(--radius-xs); background:#faf8f5; border:1px solid var(--line);
          font-family:ui-monospace, Menlo, monospace; font-size:12px; line-height:1.55; color:var(--ink);
          max-height:260px; overflow-y:auto; white-space:pre-wrap;
        ">${data.clean_text}</div>
      </div>
    `;

    // 绑定选段点击
    previewEl.querySelectorAll('.slice-card-item').forEach((item) => {
      item.addEventListener('click', () => {
        state.selectedSliceIndex = parseInt(item.dataset.sliceIdx, 10);
        renderReportPreview();
      });
    });

    // 填入 Slot A 或 B
    previewEl.querySelectorAll('.btn-adopt-slot').forEach((btn) => {
      btn.addEventListener('click', () => {
        const slot = btn.dataset.slot;
        const slice = (state.goldenSlices && state.goldenSlices[state.selectedSliceIndex]) || null;
        const textToUse = slice ? slice.text : data.clean_text;
        adoptPassage(textToUse, report, slice ? slice.word_count : data.word_count, slot);
      });
    });

    // 采纳切片
    const btnAdoptSlice = document.getElementById('btnAdoptGoldenSlice');
    if (btnAdoptSlice) {
      btnAdoptSlice.addEventListener('click', () => {
        const slice = (state.goldenSlices && state.goldenSlices[state.selectedSliceIndex]) || null;
        const textToUse = slice ? slice.text : data.clean_text;
        adoptPassage(textToUse, report, slice ? slice.word_count : data.word_count);
      });
    }

    // 采纳整篇
    const btnAdoptFull = document.getElementById('btnAdoptFullClean');
    if (btnAdoptFull) {
      btnAdoptFull.addEventListener('click', () => {
        adoptPassage(data.clean_text, report, data.word_count);
      });
    }
  }

  function adoptPassage(text, report, wordCount, targetSlot) {
    if (!text) return;
    const isTrain = window.location.pathname.includes('train.html');
    const slot = targetSlot || state.targetSlot;

    if (isTrain && (slot === 'A' || slot === 'B')) {
      const tabCompare = document.querySelector('#tabModeCompare');
      if (tabCompare) tabCompare.click();

      if (slot === 'A') {
        const pA = document.querySelector('#passageA');
        if (pA) pA.value = text;
        const bA = document.querySelector('#brokerA');
        if (bA) bA.value = `${report.broker || '外资券商'} · ${report.rating || '买入评级'}`;
      } else {
        const pB = document.querySelector('#passageB');
        if (pB) pB.value = text;
        const bB = document.querySelector('#brokerB');
        if (bB) bB.value = `${report.broker || '外资券商'} · ${report.rating || '平配评级'}`;
      }

      if (typeof updateCompareWordCounts === 'function') updateCompareWordCounts();
      closeDrawer();
      showToastBanner(`✓ 已将《${report.topic || report.company_name || '研报'}》填入研报 ${slot}（${wordCount} 词）！`);
      return;
    }

    const targetInput = isTrain ? document.querySelector('#passage') : document.querySelector('#article');
    if (!targetInput) return;

    targetInput.value = text;

    if (isTrain) {
      if (typeof updatePassageWordCount === 'function') updatePassageWordCount();
      const genreSelect = document.querySelector('#genre');
      if (genreSelect) {
        genreSelect.value = '投行研报';
        genreSelect.dispatchEvent(new Event('change'));
      }
    } else {
      if (typeof updateWordCount === 'function') updateWordCount();
      const srcInput = document.querySelector('#sourceNote');
      if (srcInput) {
        srcInput.value = `${report.broker || '外资券商'}《${report.topic || report.company_name || '研报精选'}》(${report.date || ''})`;
      }
    }

    closeDrawer();
    showToastBanner(`✓ 已载入研报选段：《${report.topic || report.company_name || '研报精讲'}》（${wordCount} 词）！`);
  }

  // 暴露给全局调用
  window.rcsOpenResearchLibrary = openDrawer;
  window.rcsCloseResearchLibrary = closeDrawer;
})();
