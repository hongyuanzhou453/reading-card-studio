// 外资研报智库选材抽屉与跨项目通信引擎 (Research Library Picker & Bridge)
// 纯原生 JavaScript，零 npm 依赖，零构建。
// 联通本地外资研报浏览器 (http://127.0.0.1:8765)，支持 28,000+ 篇研报检索、
// 纯净英文提取、Slicer 智能黄金切片及一键载入精读训练与制卡工坊。

/* global rcsSlicePassage, rcsCleanPassage, updatePassageWordCount, updateWordCount */

(function () {
  const REPORT_SERVER = 'http://127.0.0.1:8765';

  const state = {
    isOpen: false,
    curated: null,
    activeTab: 'macro', // 'macro' | 'tech' | 'mega_cap' | 'consumer_global' | 'search'
    searchQuery: '',
    searchResults: [],
    selectedReport: null,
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
    if (btnTrain) btnTrain.addEventListener('click', openDrawer);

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
      btnStudio.addEventListener('click', openDrawer);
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
    document.getElementById('btnRefreshResearchPicker').addEventListener('click', loadCuratedReports);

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

  function openDrawer() {
    const drawer = document.getElementById('researchPickerDrawer');
    if (!drawer) return;
    drawer.hidden = false;
    // 强制触发 reflow 产生平滑滑动
    void drawer.offsetWidth;
    drawer.classList.add('is-open');
    state.isOpen = true;

    // 加载推荐列表
    if (!state.curated) {
      loadCuratedReports();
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
      <div style="display:flex; gap:8px; margin-bottom:10px;">
        <button type="button" class="btn btn-sm" id="btnAdoptGoldenSlice" style="flex:1; font-weight:600;">
          ✓ 采纳黄金选段并开始
        </button>
        <button type="button" class="btn btn-ghost btn-sm" id="btnAdoptFullClean" style="flex:1;">
          📄 采纳整篇正文 (${data.word_count} 词)
        </button>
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

  function adoptPassage(text, report, wordCount) {
    if (!text) return;
    const isTrain = window.location.pathname.includes('train.html');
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
