// 页面装配：设置持久化、草稿自动保存、生成、字段级审校回写、校验门禁、双模式导出。
/* global rcsBuildMessages, RCS_SAMPLE_DATA, RCS_SAMPLE_ARTICLE, rcsRenderCards, rcsApplyNumbering,
   rcsCheckOverflow, rcsExportCard, rcsExportSet, rcsExportZip, rcsSlug, rcsValidate, rcsEstimatePublicCards,
   RCS_MAX_PUBLIC_CARDS, rcsBuildGlossary, rcsVerifyContradiction, rcsCleanPassage, rcsWordCount,
   rcsBuildCriticMessages, rcsVerifyCriticFinding, rcsApplyCriticPatch, rcsBatchApplyCriticPatches */

const $ = (sel) => document.querySelector(sel);

const SETTINGS_KEY = 'rcs.settings.v1';
const DRAFT_KEY = 'rcs.draft.v2';
const DRAFTS_LIST_KEY = 'rcs.drafts.list.v1';
const CHECK_IDS = ['ckEn', 'ckCn', 'ckWord', 'ckQuiz', 'ckTerm'];

const state = {
  data: null,
  article: '',        // 校验「片段是否原文子串」的基准
  busy: false,        // 生成中
  exporting: false,   // 导出中（与一切会改动 #cards 的操作互斥）
  confirmedFor: null, // 人工确认是针对哪份内容做的（内容指纹）
  report: { errors: [], warns: [] },
  glossary: { entries: [], errors: [], notes: [] },
  // AI 深度审校 (Critic)：findings 绑定内容指纹，内容一变即作废
  critic: { findings: [], checkedFor: null, running: false },
  zoom: 0.55,
  filter: 'all',      // 'all' | 'public' | 'full' | 'overflow'
  draftId: null,      // 当前草稿 ID
};

// ---------- 设置 ----------

function loadSettings() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'); } catch { /* ignore */ }
  $('#apiKey').value = s.apiKey || '';
  $('#baseUrl').value = s.baseUrl || 'https://api.deepseek.com';
  $('#model').value = s.model || 'deepseek-v4-flash';
  $('#watermark').value = s.watermark || '@我的精读账号';
  $('#theme').value = s.theme || 'cream';
  if ($('#coverTemplate')) $('#coverTemplate').value = s.coverTemplate || 'classic';
  if ($('#density')) $('#density').value = s.density || 'normal';
  if ($('#chkAutoFit')) $('#chkAutoFit').checked = s.autoFit !== false;
  if ($('#chkPreventOrphans')) $('#chkPreventOrphans').checked = s.preventOrphans !== false;
  if ($('#chkShowGrid')) $('#chkShowGrid').checked = !!s.showGrid;
  if ($('#chkFinancialCard')) $('#chkFinancialCard').checked = !!s.includeFinancialCard;
  if ($('#chkCreatorStamp')) $('#chkCreatorStamp').checked = !!s.creatorStampEnabled;
  if ($('#stampStyle')) $('#stampStyle').value = s.stampStyle || 'wax_seal';
  if ($('#stampText')) $('#stampText').value = s.stampText || 'ALPHA NOTE';
  if ($('#stampSubtext')) $('#stampSubtext').value = s.stampSubtext || 'ISSUE #01';
}

function saveSettings() {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify({
    apiKey: $('#apiKey').value.trim(),
    baseUrl: $('#baseUrl').value.trim(),
    model: $('#model').value.trim(),
    watermark: $('#watermark').value.trim(),
    theme: $('#theme').value,
    coverTemplate: $('#coverTemplate') ? $('#coverTemplate').value : 'classic',
    density: $('#density') ? $('#density').value : 'normal',
    autoFit: $('#chkAutoFit') ? $('#chkAutoFit').checked : true,
    preventOrphans: $('#chkPreventOrphans') ? $('#chkPreventOrphans').checked : true,
    showGrid: $('#chkShowGrid') ? $('#chkShowGrid').checked : false,
    includeFinancialCard: $('#chkFinancialCard') ? $('#chkFinancialCard').checked : false,
    creatorStampEnabled: $('#chkCreatorStamp') ? $('#chkCreatorStamp').checked : false,
    stampStyle: $('#stampStyle') ? $('#stampStyle').value : 'wax_seal',
    stampText: $('#stampText') ? $('#stampText').value.trim() : 'ALPHA NOTE',
    stampSubtext: $('#stampSubtext') ? $('#stampSubtext').value.trim() : 'ISSUE #01',
  }));
}

// ---------- 人工确认与内容指纹 ----------

// 指纹只取「原文骨架」：改错别字不该把 4 个勾全弹掉，但换稿/改原文必须弹掉
function fingerprint(d) {
  if (!d) return null;
  const segs = (Array.isArray(d.segments) ? d.segments : [])
    .filter((s) => s && typeof s === 'object')
    .map((s) => `${s.id}|${s.en}`);
  return JSON.stringify({ t: d.title, segs });
}

function resetConfirmations(alsoRights) {
  CHECK_IDS.forEach((id) => { $('#' + id).checked = false; });
  if (alsoRights) $('#rights').value = '';
  state.confirmedFor = null;
  // 换了内容，上一稿的审校结论作废
  state.critic = { findings: [], checkedFor: null, running: false };
}

// ---------- 词数与容量健康度监控 ----------

function updateArticleWordCount() {
  const text = $('#article').value || '';
  state.article = text;
  const words = rcsWordCount(text);
  const time = Math.max(1, Math.round(words / 25));
  const el = $('#articleWordCount');
  if (!el) return;
  const wcText = el.querySelector('.wc-text');
  const wcTime = el.querySelector('.wc-time');
  const wcHealth = el.querySelector('.wc-health');
  if (wcText) wcText.textContent = `${words} 词`;
  if (wcTime) wcTime.textContent = `约 ${time} min`;
  if (wcHealth) {
    wcHealth.className = 'wc-health';
    if (words === 0) {
      wcHealth.textContent = '未输入';
      wcHealth.classList.add('wc-empty');
    } else if (words < 150) {
      wcHealth.textContent = '偏短（可能撑不起全部教学装置）';
      wcHealth.classList.add('wc-short');
    } else if (words <= 400) {
      wcHealth.textContent = '容量最佳（150-400 词）';
      wcHealth.classList.add('wc-ok');
    } else {
      wcHealth.textContent = '偏长（建议精选核心段落以防超 18 张）';
      wcHealth.classList.add('wc-long');
    }
  }
  const hintBar = $('#slicerHintBar');
  if (hintBar) {
    hintBar.style.display = words > 400 ? 'flex' : 'none';
  }
}

// ---------- 多草稿与历史版本管理 ----------

function getDraftsList() {
  try {
    const list = JSON.parse(localStorage.getItem(DRAFTS_LIST_KEY) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function saveDraftsList(list) {
  try {
    localStorage.setItem(DRAFTS_LIST_KEY, JSON.stringify(list.slice(0, 20))); // 保留最近 20 篇
  } catch (e) {
    console.error('草稿列表保存失败:', e);
  }
}

function syncActiveDraftToList(draftObj) {
  if (!draftObj || !draftObj.data) return;
  const list = getDraftsList();
  const id = state.draftId || (state.draftId = 'draft_' + Date.now());
  const title = draftObj.data.title_cn || draftObj.data.title || '未命名精读';
  const words = rcsWordCount(draftObj.article);
  const idx = list.findIndex((d) => d.id === id);
  const record = {
    id,
    title,
    words,
    savedAt: draftObj.savedAt || new Date().toISOString(),
    draft: draftObj,
  };
  if (idx !== -1) {
    list[idx] = record;
  } else {
    list.unshift(record);
  }
  saveDraftsList(list);
}

function renderDraftsDialog() {
  const box = $('#draftsList');
  if (!box) return;
  box.textContent = '';
  const list = getDraftsList();
  if (!list.length) {
    const li = document.createElement('li');
    li.className = 'rp-none';
    li.textContent = '暂无历史草稿。点「存为新草稿」可保存当前稿件。';
    box.append(li);
    return;
  }
  list.forEach((item) => {
    const li = document.createElement('li');
    li.className = 'draft-item' + (item.id === state.draftId ? ' is-current' : '');
    const meta = document.createElement('div');
    meta.className = 'draft-item-meta';
    const t = document.createElement('span');
    t.className = 'draft-item-title';
    t.textContent = item.title;
    const sub = document.createElement('span');
    sub.className = 'draft-item-sub';
    const timeStr = item.savedAt ? new Date(item.savedAt).toLocaleString('zh-CN') : '';
    sub.textContent = `${item.words || 0} 词 · ${timeStr}${item.id === state.draftId ? ' · [当前活跃]' : ''}`;
    meta.append(t, sub);

    const actions = document.createElement('div');
    actions.className = 'draft-item-actions';
    const btnLoad = document.createElement('button');
    btnLoad.className = 'btn btn-ghost btn-xs';
    btnLoad.textContent = item.id === state.draftId ? '已载入' : '载入';
    btnLoad.disabled = item.id === state.draftId;
    btnLoad.addEventListener('click', () => {
      loadDraftById(item.id);
      $('#draftsDialog').close();
    });

    const btnDel = document.createElement('button');
    btnDel.className = 'btn btn-ghost btn-xs';
    btnDel.textContent = '删除';
    btnDel.addEventListener('click', () => {
      if (confirm(`确定删除草稿「${item.title}」？`)) {
        deleteDraftById(item.id);
        renderDraftsDialog();
      }
    });

    actions.append(btnLoad, btnDel);
    li.append(meta, actions);
    box.append(li);
  });
}

function loadDraftById(id) {
  const list = getDraftsList();
  const item = list.find((d) => d.id === id);
  if (!item || !item.draft) return;
  state.draftId = item.id;
  applyDraftData(item.draft);
  saveDraft(true);
  setStatus(`已切换至草稿：「${item.title}」`, 'ok');
}

function deleteDraftById(id) {
  const list = getDraftsList().filter((d) => d.id !== id);
  saveDraftsList(list);
  if (state.draftId === id) state.draftId = null;
}

function saveCurrentAsNewDraft() {
  if (!state.data) return setStatus('当前尚无精读数据可存', 'err');
  state.draftId = 'draft_' + Date.now();
  saveDraft(true);
  renderDraftsDialog();
  setStatus('已存为新草稿分支', 'ok');
}

function exportAllDraftsJson() {
  const list = getDraftsList();
  const blob = new Blob([JSON.stringify({ drafts: list, exportedAt: new Date().toISOString() }, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `rcs-drafts-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function importDraftsJson(file) {
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const parsed = JSON.parse(e.target.result);
      const incoming = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.drafts) ? parsed.drafts : null);
      if (!incoming) throw new Error('文件结构不包含草稿列表');
      const current = getDraftsList();
      const existingIds = new Set(current.map((d) => d.id));
      let added = 0;
      incoming.forEach((item) => {
        if (!item || !item.id) return;
        if (!existingIds.has(item.id)) {
          current.push(item);
          existingIds.add(item.id);
          added++;
        }
      });
      saveDraftsList(current);
      renderDraftsDialog();
      setStatus(`成功导入 ${added} 篇草稿备份`, 'ok');
    } catch (err) {
      setStatus('导入草稿失败：' + err.message, 'err');
    }
  };
  reader.readAsText(file);
}

// ---------- 草稿保存与恢复 ----------

let draftTimer = null;
function saveDraft(immediate) {
  clearTimeout(draftTimer);
  const write = () => {
    if (!state.data) return;
    try {
      const draftObj = {
        data: state.data,
        article: state.article,
        source: $('#sourceNote').value,
        level: $('#level').value,
        focus: $('#focusNote').value,
        rights: $('#rights').value,
        checks: CHECK_IDS.map((id) => $('#' + id).checked),
        confirmedFor: state.confirmedFor,
        critic: state.critic,
        savedAt: new Date().toISOString(),
      };
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draftObj));
      syncActiveDraftToList(draftObj);
      $('#draftInfo').textContent = `草稿已保存 ${new Date().toLocaleTimeString('zh-CN')}`;
    } catch (e) {
      $('#draftInfo').textContent = '草稿保存失败：' + e.message;
    }
  };
  if (immediate) write(); else draftTimer = setTimeout(write, 600);
}

function applyDraftData(d) {
  state.data = d.data;
  state.article = d.article || '';
  state.confirmedFor = d.confirmedFor || null;
  if (d.critic && typeof d.critic === 'object') {
    state.critic = { ...d.critic, running: false };
  } else if (d.consistency && typeof d.consistency === 'object') {
    state.critic = { ...d.consistency, running: false };
  }
  $('#article').value = state.article;
  if (d.source !== undefined) $('#sourceNote').value = d.source;
  if (d.level) $('#level').value = d.level;
  if (d.focus !== undefined) $('#focusNote').value = d.focus;
  if (d.rights) $('#rights').value = d.rights;
  (d.checks || []).forEach((v, i) => { $('#' + CHECK_IDS[i]).checked = !!v; });
  updateArticleWordCount();
  mountCards();
}

function restoreDraft() {
  let d = null;
  try { d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch { /* ignore */ }
  if (!d || !d.data) return false;
  applyDraftData(d);
  const when = d.savedAt ? new Date(d.savedAt).toLocaleString('zh-CN') : '未知时间';
  setStatus(`已恢复上次草稿（${when}），含你之前的人工审校。`, 'ok');
  return true;
}

// ---------- 状态栏 ----------

function setStatus(msg, kind = 'info') {
  const el = $('#status');
  el.textContent = msg;
  el.dataset.kind = kind;
}

let timerId = null;
function startTimer() {
  const t0 = Date.now();
  stopTimer();
  timerId = setInterval(() => {
    setStatus(`生成中… ${Math.round((Date.now() - t0) / 1000)}s（长文可能需要 1-3 分钟）`, 'busy');
  }, 1000);
}
function stopTimer() {
  if (timerId) { clearInterval(timerId); timerId = null; }
}

// ---------- 数据归一化 ----------

// 剔除数组里的非对象元素并写回，保证 render 的 data-path 下标
// 与 validate 的下标是同一套（否则编辑会写进错误的片段）
function normalizeData(d) {
  if (!d || typeof d !== 'object') return 0;
  let dropped = 0;
  const clean = (a) => {
    if (!Array.isArray(a)) return a;
    const out = a.filter((x) => x && typeof x === 'object');
    dropped += a.length - out.length;
    return out;
  };
  if (Array.isArray(d.segments)) {
    d.segments = clean(d.segments);
    d.segments.forEach((s) => {
      if (Array.isArray(s.vocab)) s.vocab = clean(s.vocab);
      if (s.sentence && typeof s.sentence === 'object' && Array.isArray(s.sentence.chunks)) {
        s.sentence.chunks = clean(s.sentence.chunks);
      }
    });
  }
  if (Array.isArray(d.questions)) {
    d.questions = clean(d.questions);
    d.questions.forEach((q) => {
      if (Array.isArray(q.distractors)) q.distractors = clean(q.distractors);
    });
  }
  if (Array.isArray(d.review)) d.review = clean(d.review);
  if (Array.isArray(d.confusables)) d.confusables = clean(d.confusables);
  if (d.hedging && typeof d.hedging === 'object' && Array.isArray(d.hedging.ladder)) {
    d.hedging.ladder = clean(d.hedging.ladder);
  }
  if (d.argument_map && typeof d.argument_map === 'object' && Array.isArray(d.argument_map.steps)) {
    d.argument_map.steps = clean(d.argument_map.steps);
  }
  return dropped;
}

// ---------- 字段级回写 ----------

function setByPath(obj, path, value) {
  const keys = path.split('.');
  let cur = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    const k = /^\d+$/.test(keys[i]) ? Number(keys[i]) : keys[i];
    if (cur[k] === undefined || cur[k] === null) cur[k] = /^\d+$/.test(keys[i + 1]) ? [] : {};
    cur = cur[k];
  }
  const last = /^\d+$/.test(keys[keys.length - 1]) ? Number(keys[keys.length - 1]) : keys[keys.length - 1];
  cur[last] = value;
}

function handleFieldEdit(el) {
  const path = el.dataset.path;
  if (!path || !state.data) return;
  // innerText（不是 textContent）才能把 <br> 与块边界还原成换行；
  // 契约里这些字段都是单段文本，统一压平并还原防孤字不换行空格 (\u00A0)，保证「所见 = 所存」
  const raw = el.innerText.replace(/[\s\u00A0]+/g, ' ').trim();
  const sep = el.dataset.list;
  setByPath(state.data, path, sep ? raw.split(sep).map((s) => s.trim()).filter(Boolean) : raw);
  $('#jsonArea').value = JSON.stringify(state.data, null, 2);
  saveDraft();
}

// ---------- 校验与门禁 ----------

function runValidation() {
  if (!state.data) {
    state.report = { errors: [], warns: [] };
  } else {
    state.report = rcsValidate(state.data, state.article);
    // 术语一致性：硬冲突进 errors（同一术语两种解释是无歧义的错），并置提示进 warns
    state.glossary = rcsBuildGlossary(state.data);
    state.report.errors.push(...state.glossary.errors);
    state.report.warns.push(...state.glossary.notes.map((n) => ({ path: n.path, msg: n.msg })));
    const includeFinancialCard = $('#chkFinancialCard') ? $('#chkFinancialCard').checked : false;
    const est = rcsEstimatePublicCards(state.data, { includeFinancialCard });
    if (est > RCS_MAX_PUBLIC_CARDS) {
      state.report.warns.push({ path: 'segments', msg: `公开套图约 ${est} 张，超过小红书单条 ${RCS_MAX_PUBLIC_CARDS} 张上限，建议减少片段` });
    }
  }
  renderReport();
  renderGlossary();
  renderCritic();
  updateGate();
}

function renderReport() {
  const { errors, warns } = state.report;
  const box = $('#report');
  box.textContent = '';
  const add = (item, kind) => {
    const li = document.createElement('li');
    li.className = `rp-${kind}`;
    li.dataset.path = item.path || '';
    const tag = document.createElement('span');
    tag.className = 'rp-tag';
    tag.textContent = kind === 'err' ? '错误' : '提示';
    li.append(tag, document.createTextNode(item.msg)); // 用 textContent 而非 innerHTML：报文里含模型原文
    box.append(li);
  };
  if (!state.data) {
    const li = document.createElement('li');
    li.className = 'rp-none';
    li.textContent = '尚未生成内容';
    box.append(li);
  } else if (!errors.length && !warns.length) {
    const li = document.createElement('li');
    li.className = 'rp-ok';
    li.textContent = '✓ 全部检查通过';
    box.append(li);
  } else {
    errors.forEach((e) => add(e, 'err'));
    warns.forEach((w) => add(w, 'warn'));
  }
  $('#reportCount').textContent = state.data ? `${errors.length} 错误 / ${warns.length} 提示` : '';
}

// ---------- 术语对照表 ----------

function renderGlossary() {
  const box = $('#glossary');
  box.textContent = '';
  const { entries } = state.glossary;
  const multi = entries.filter((e) => e.defs.length > 1).length;
  $('#glossaryCount').textContent = state.data ? `${entries.length} 个术语 / ${multi} 个多处解释` : '';
  if (!entries.length) {
    const p = document.createElement('div');
    p.className = 'gl-none';
    p.textContent = state.data ? '没有可比对的术语定义' : '尚未生成内容';
    box.append(p);
    return;
  }
  entries.forEach((e) => {
    const wrap = document.createElement('div');
    wrap.className = 'gl-term' + (e.defs.length > 1 ? ' is-multi' : '');
    const h = document.createElement('div');
    h.className = 'gl-head';
    const t = document.createElement('span');
    t.className = 'gl-word';
    t.textContent = e.term;                       // textContent：术语来自模型输出
    const n = document.createElement('span');
    n.className = 'gl-count';
    n.textContent = e.defs.length > 1 ? `${e.defs.length} 处` : '';
    h.append(t, n);
    wrap.append(h);
    e.defs.forEach((d) => {
      const row = document.createElement('div');
      row.className = 'gl-def';
      row.dataset.path = d.path;
      const k = document.createElement('span');
      k.className = 'gl-kind';
      k.textContent = d.kind;
      row.append(k, document.createTextNode(d.def));
      wrap.append(row);
    });
    box.append(wrap);
  });
}

// ---------- LLM 一致性复查 ----------
// ---------- AI 深度审校 (Critic) ----------

function getCategoryClass(cat) {
  switch (cat) {
    case '内部自相矛盾': return 'critic-tag-contra';
    case '教学点错误': return 'critic-tag-pedagogy';
    case '装置误用': return 'critic-tag-apparatus';
    case '逻辑错误': return 'critic-tag-logic';
    case '术语讲错': return 'critic-tag-term';
    default: return 'critic-tag';
  }
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function runCritic() {
  if (state.busy || state.exporting || state.critic.running || !state.data) return;
  const apiKey = $('#apiKey').value.trim();
  if (!apiKey) return setStatus('深度审校需要 API key：点右上角「⚙ 设置」填入', 'err');

  state.critic.running = true;
  $('#btnCritic').disabled = true;
  $('#criticInfo').textContent = 'AI 深度审校中（约需 10-25 秒）…';
  try {
    const payload = {
      model: $('#model').value.trim() || 'deepseek-v4-flash',
      messages: rcsBuildCriticMessages(state.data, state.article),
      temperature: 0.1, // 挑错审校要求极度严谨与确定性
      max_tokens: 6000,
      response_format: { type: 'json_object' },
      stream: false,
    };
    const resp = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ apiKey, baseUrl: $('#baseUrl').value.trim(), payload }),
    });
    const raw = await resp.text();
    let json;
    try { json = JSON.parse(raw); } catch { throw new Error('服务返回非 JSON'); }
    if (!resp.ok) throw new Error(json.error?.message || json.error || `HTTP ${resp.status}`);
    const content = json.choices?.[0]?.message?.content;
    if (!content) throw new Error('返回为空');
    const parsed = extractJson(content);
    const all = Array.isArray(parsed.findings) ? parsed.findings : [];

    // 防幻觉核验：校验 path、quote 与 patch 合法性
    let dropped = 0;
    const evaluated = [];
    all.forEach((f) => {
      const v = rcsVerifyCriticFinding(state.data, f);
      if (!v.ok) {
        dropped++;
      } else {
        evaluated.push({
          ...f,
          status: 'pending',
          patchValid: v.patchValid,
          verifyReason: v.reason || '',
        });
      }
    });

    state.critic.findings = evaluated;
    state.critic.checkedFor = fingerprint(state.data);
    renderCritic();
    saveDraft();
    const patches = evaluated.filter((f) => f.patchValid).length;
    setStatus(evaluated.length
      ? `深度审校完成：发现 ${evaluated.length} 处问题，提供 ${patches} 处可采纳补丁${dropped ? `（另有 ${dropped} 条未通过契约核验被过滤）` : ''}`
      : `深度审校完成 ✓ 未发现深层语义与教学缺陷${dropped ? `（${dropped} 条不合规项已丢弃）` : ''}`, evaluated.length ? 'warn' : 'ok');
  } catch (e) {
    setStatus('深度审校失败：' + e.message, 'err');
  } finally {
    state.critic.running = false;
    $('#btnCritic').disabled = false;
    renderCritic();
  }
}

function applySinglePatch(idx) {
  const f = state.critic.findings[idx];
  if (!f || !f.suggested_patch || f.status !== 'pending') return;
  const res = rcsApplyCriticPatch(state.data, f.suggested_patch);
  if (res.success) {
    f.status = 'accepted';
    $('#jsonArea').value = JSON.stringify(state.data, null, 2);
    mountCards();
    runValidation();
    saveDraft();
    renderCritic();
    setStatus(`已成功采纳修复：「${f.suggested_patch.path}」`, 'ok');
  } else {
    setStatus(`采纳失败：${res.error}`, 'err');
  }
}

function dismissSinglePatch(idx) {
  const f = state.critic.findings[idx];
  if (!f) return;
  f.status = 'dismissed';
  renderCritic();
  saveDraft();
}

function applyAllPatches() {
  const pending = state.critic.findings.filter((f) => f.status === 'pending' && f.patchValid);
  if (!pending.length) return;
  const res = rcsBatchApplyCriticPatches(state.data, pending);
  if (res.applied > 0) {
    pending.forEach((f) => {
      const r = res.results.find((x) => x.path === (f.suggested_patch?.path || f.path));
      if (r && r.success) f.status = 'accepted';
    });
    $('#jsonArea').value = JSON.stringify(state.data, null, 2);
    mountCards();
    runValidation();
    saveDraft();
    renderCritic();
    setStatus(`批量采纳完成 ✓ 成功应用 ${res.applied} 处修复${res.failed ? `（${res.failed} 处跳过）` : ''}`, 'ok');
  } else {
    setStatus(`批量采纳失败：${res.results[0]?.error || '无可应用补丁'}`, 'err');
  }
}

function dismissAllPatches() {
  state.critic.findings.forEach((f) => {
    if (f.status === 'pending') f.status = 'dismissed';
  });
  renderCritic();
  saveDraft();
  setStatus('已忽略全部审校建议', 'info');
}

function renderCritic() {
  const box = $('#criticList');
  const info = $('#criticInfo');
  const countEl = $('#criticCount');
  const batchBar = $('#criticBatchActions');
  const patchCountEl = $('#patchCount');
  if (!box || !info) return;

  box.innerHTML = '';
  const { findings, checkedFor, running } = state.critic;
  const stale = state.data && checkedFor && checkedFor !== fingerprint(state.data);

  if (running) {
    info.textContent = 'AI 深度审校中…';
    if (countEl) countEl.textContent = '';
    if (batchBar) batchBar.style.display = 'none';
    return;
  }

  if (!state.data) {
    info.textContent = '排查自相矛盾、假语法规则、装置误用与做题逻辑';
    if (countEl) countEl.textContent = '';
    if (batchBar) batchBar.style.display = 'none';
    return;
  }

  if (!checkedFor) {
    info.textContent = '尚未审校（约 1-2 分钱一次）';
    if (countEl) countEl.textContent = '';
    if (batchBar) batchBar.style.display = 'none';
    return;
  }

  if (stale) {
    info.textContent = '⚠ 内容已变更，审校结论作废，请重跑';
    if (countEl) countEl.textContent = '已作废';
    if (batchBar) batchBar.style.display = 'none';
    return;
  }

  const pending = findings.filter((f) => f.status === 'pending');
  const pendingPatches = pending.filter((f) => f.patchValid);
  const accepted = findings.filter((f) => f.status === 'accepted');

  if (countEl) {
    countEl.textContent = findings.length
      ? `${pending.length} 待处理 / ${accepted.length} 已采纳`
      : '';
  }

  info.textContent = findings.length
    ? `${pending.length} 处待处理（共检出 ${findings.length} 项）`
    : '✓ 未检出深层语义与教学缺陷';

  if (batchBar) {
    if (pendingPatches.length > 1) {
      batchBar.style.display = 'flex';
      if (patchCountEl) patchCountEl.textContent = pendingPatches.length;
    } else {
      batchBar.style.display = 'none';
    }
  }

  if (!findings.length) {
    const li = document.createElement('li');
    li.className = 'rp-ok';
    li.textContent = '✓ 未发现内部矛盾、假语法规则、装置误用或做题逻辑缺陷';
    box.append(li);
    return;
  }

  findings.forEach((f, idx) => {
    const li = document.createElement('li');
    const isAcc = f.status === 'accepted';
    const isDis = f.status === 'dismissed';
    li.className = `critic-item ${isAcc ? 'is-accepted' : (isDis ? 'is-dismissed' : '')}`;
    li.dataset.idx = idx;

    const patch = f.suggested_patch;
    const catCls = getCategoryClass(f.category);

    li.innerHTML = `
      <div class="critic-item-header">
        <span class="critic-tag ${catCls}">${escapeHtml(f.category || '审校项')}</span>
        <span class="critic-path" data-path="${escapeHtml(f.path)}">📍 ${escapeHtml(f.path)}</span>
        ${f.confidence === 'high' ? '<span class="critic-conf">高置信</span>' : ''}
        ${isAcc ? '<span class="badge-accepted">✓ 已采纳</span>' : ''}
        ${isDis ? '<span class="dim" style="font-size:11px">已忽略</span>' : ''}
      </div>
      <div class="critic-problem">${escapeHtml(f.problem)}</div>
      ${patch && patch.original && patch.replacement ? `
        <div class="critic-diff">
          <div class="diff-line diff-del"><span class="diff-icon">−</span> ${escapeHtml(patch.original)}</div>
          <div class="diff-line diff-ins"><span class="diff-icon">+</span> ${escapeHtml(patch.replacement)}</div>
        </div>
      ` : (f.quote ? `
        <div class="rp-quotes">原句：${escapeHtml(f.quote)}</div>
      ` : '')}
      <div class="critic-actions">
        ${patch && f.status === 'pending' && f.patchValid ? `
          <button type="button" class="btn btn-xs btn-ok btn-accept-patch" data-idx="${idx}">✓ 采纳修复</button>
        ` : ''}
        <button type="button" class="btn btn-ghost btn-xs btn-jump-card" data-path="${escapeHtml(f.path)}">📍 定位卡片</button>
        ${f.status === 'pending' ? `
          <button type="button" class="btn btn-ghost btn-xs btn-dismiss-patch" data-idx="${idx}">✕ 忽略</button>
        ` : ''}
      </div>
    `;
    box.append(li);
  });
}

// 点检查报告 / 术语表 / 一致性发现，跳到卡片上对应字段
function jumpToPath(path) {
  const target = document.querySelector(`#cards [data-path="${path}"]`)
    || document.querySelector(`#cards [data-path^="${path}."]`);
  if (!target) return setStatus('该字段不在卡片上（多为英文原文或 background），请在「数据 JSON」里改', 'info');
  target.closest('.card-slot').scrollIntoView({ behavior: 'smooth', block: 'center' });
  target.classList.add('rcs-flash');
  setTimeout(() => target.classList.remove('rcs-flash'), 1600);
}

// 门禁条件，供按钮状态与单卡导出共用
function gateBlockers() {
  const b = [];
  if (!state.data) { b.push('尚未生成内容'); return b; }
  if (state.report.errors.length) b.push(`${state.report.errors.length} 条校验错误`);
  const autoFit = $('#chkAutoFit') ? $('#chkAutoFit').checked : true;
  const overflow = rcsCheckOverflow($('#cards'), { autoFit });
  if (overflow) b.push(`${overflow} 张卡片内容溢出`);
  if (!String(state.article || '').trim()) b.push('无原文基准，核心校验被跳过');
  if (!CHECK_IDS.every((id) => $('#' + id).checked)) b.push('人工确认未勾齐');
  else if (state.confirmedFor !== fingerprint(state.data)) b.push('内容已变更，人工确认失效，请重新核对');
  if (!$('#rights').value) b.push('未标注来源权利状态');
  return b;
}

function updateGate() {
  const blockers = gateBlockers();
  const ok = blockers.length === 0;
  $('#btnExportPublic').disabled = !ok || state.exporting;
  $('#btnExportFull').disabled = !ok || state.exporting;
  if ($('#btnExportLongStrip')) $('#btnExportLongStrip').disabled = !ok || state.exporting;
  if ($('#btnExportBriefing')) $('#btnExportBriefing').disabled = !state.data || state.exporting;
  $('#gateInfo').textContent = ok ? '✓ 可以导出' : '未达发布门槛：' + blockers.join('、');
  $('#gateInfo').dataset.kind = ok ? 'ok' : 'block';
}

// 导出期间锁住一切会改动 #cards 的入口
function setExportBusy(on) {
  ['#btnGenerate', '#btnDemo', '#btnApplyJson'].forEach((s) => { $(s).disabled = on; });
  document.querySelectorAll('#cards .btn-export').forEach((b) => { b.disabled = on; });
  document.querySelectorAll('#cards .rcs-edit').forEach((e) => { e.contentEditable = on ? 'false' : 'true'; });
  $('#cards').classList.toggle('is-export-locked', on);
}

// ---------- 视图过滤与缩放 ----------

function setZoom(z) {
  state.zoom = Math.max(0.3, Math.min(1.2, Math.round(z * 100) / 100));
  document.documentElement.style.setProperty('--zoom', String(state.zoom));
  const btn = $('#btnZoomReset');
  if (btn) btn.textContent = Math.round(state.zoom * 100) + '%';
}

function updateCardFilter() {
  const container = $('#cards');
  if (!container) return;
  const filter = state.filter || 'all';
  container.querySelectorAll('.card-slot').forEach((slot) => {
    const card = slot.querySelector('.card');
    if (!card) return;
    let match = true;
    if (filter === 'public') {
      match = card.dataset.set !== 'full';
    } else if (filter === 'full') {
      match = card.dataset.set === 'full';
    } else if (filter === 'overflow') {
      match = card.classList.contains('is-overflow');
    }
    slot.classList.toggle('is-filtered-out', !match);
  });
}

function updateViewTabCounts() {
  const container = $('#cards');
  if (!container) return;
  const allCards = Array.from(container.querySelectorAll('.card'));
  const total = allCards.length;
  const pub = allCards.filter((c) => c.dataset.set !== 'full').length;
  const full = allCards.filter((c) => c.dataset.set === 'full').length;
  const over = allCards.filter((c) => c.classList.contains('is-overflow')).length;

  if ($('#tabCountAll')) $('#tabCountAll').textContent = String(total);
  if ($('#tabCountPublic')) $('#tabCountPublic').textContent = String(pub);
  if ($('#tabCountFull')) $('#tabCountFull').textContent = String(full);
  if ($('#tabCountOverflow')) $('#tabCountOverflow').textContent = String(over);

  const tabOver = $('#tabOverflow');
  if (tabOver) {
    tabOver.style.display = over > 0 ? 'inline-flex' : 'none';
  }
}

// ---------- 渲染 ----------

function mountCards() {
  if (!state.data) return;
  const dropped = normalizeData(state.data);
  const opts = {
    watermark: $('#watermark').value.trim(),
    theme: $('#theme').value,
    density: $('#density') ? $('#density').value : 'normal',
    coverTemplate: $('#coverTemplate') ? $('#coverTemplate').value : 'classic',
    preventOrphans: $('#chkPreventOrphans') ? $('#chkPreventOrphans').checked : true,
    showGrid: $('#chkShowGrid') ? $('#chkShowGrid').checked : false,
    includeFinancialCard: $('#chkFinancialCard') ? $('#chkFinancialCard').checked : false,
    creatorStamp: {
      enabled: $('#chkCreatorStamp') ? $('#chkCreatorStamp').checked : false,
      style: $('#stampStyle') ? $('#stampStyle').value : 'wax_seal',
      text: $('#stampText') ? $('#stampText').value.trim() : 'ALPHA NOTE',
      subtext: $('#stampSubtext') ? $('#stampSubtext').value.trim() : 'ISSUE #01',
    },
  };
  const cards = rcsRenderCards(state.data, opts);
  const kindLabel = {
    cover: '封面', read: '英文首读', reveal: '译文·词汇', sentence: '长难句',
    confusables: '易混词辨析', hedging: '语气刻度', argument: '论证结构',
    recall: '主动回忆', task: '输出任务', questions: '练习题', answers: '答案详解',
    financial: '投行术语',
  };
  const container = $('#cards');
  container.innerHTML = cards.map((html, i) => `
    <div class="card-slot">
      <div class="card-scale">${html}</div>
      <div class="slot-bar">
        <span class="slot-kind"></span>
        <span class="slot-overflow-hint">⚠ 溢出，请删减</span>
        <button class="btn btn-ghost btn-export" data-index="${i}">导出此张</button>
      </div>
    </div>
  `).join('');
  container.querySelectorAll('.card-slot').forEach((slot) => {
    const card = slot.querySelector('.card');
    const label = kindLabel[card.dataset.kind] || card.dataset.kind;
    slot.querySelector('.slot-kind').textContent = card.dataset.set === 'full' ? `${label}（仅完整版）` : label;
  });
  rcsApplyNumbering(container, 'public');
  $('#jsonArea').value = JSON.stringify(state.data, null, 2);
  $('#previewEmpty').style.display = 'none';
  runValidation();
  updateViewTabCounts();
  updateCardFilter();
  if (dropped) setStatus(`数据里有 ${dropped} 个空条目已被清理（否则编辑会写错位置）`, 'err');
}

// ---------- 生成 ----------

function extractJson(text) {
  let t = String(text).trim();
  t = t.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('返回内容里找不到 JSON 对象');
  return JSON.parse(t.slice(start, end + 1));
}

function estimateReadTime(data) {
  const words = (Array.isArray(data.segments) ? data.segments : [])
    .reduce((n, s) => n + String((s && s.en) || '').split(/\s+/).filter(Boolean).length, 0);
  return `${Math.max(3, Math.round(words / 25))} min`;
}

function confirmOverwrite() {
  return !state.data || confirm('这会覆盖当前稿件（含你已做的人工审校）。继续？');
}

async function generate() {
  if (state.busy || state.exporting) return;
  const article = $('#article').value.trim();
  const apiKey = $('#apiKey').value.trim();
  if (!article) return setStatus('请先粘贴英文原文', 'err');
  if (article.split(/\s+/).length < 40) return setStatus('原文太短（不足 40 词），不值得做成精读', 'err');
  if (!apiKey) return setStatus('未配置 API key：点右上角「⚙ 设置」填入；或先点「加载示例」预览排版', 'err');
  if (!confirmOverwrite()) return;

  saveSettings();
  state.busy = true;
  $('#btnGenerate').disabled = true;
  startTimer();

  let content = null; // 失败时把已付费的原始输出抢救到 JSON 编辑器
  try {
    const payload = {
      model: $('#model').value.trim() || 'deepseek-v4-flash',
      messages: rcsBuildMessages({ article, level: $('#level').value, focusNote: $('#focusNote').value.trim() }),
      temperature: 0.3,
      // 实测一份完整 deck ≈6.3k tokens；不显式设置就吃平台默认值，容易静默截断
      max_tokens: 16000,
      response_format: { type: 'json_object' },
      stream: false,
    };
    const resp = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ apiKey, baseUrl: $('#baseUrl').value.trim(), payload }),
    });
    const raw = await resp.text();
    let json;
    try { json = JSON.parse(raw); } catch { throw new Error('服务返回非 JSON：' + raw.slice(0, 200)); }
    if (!resp.ok) throw new Error(json.error?.message || json.error || `API 错误（HTTP ${resp.status}）`);

    content = json.choices?.[0]?.message?.content;
    if (!content) throw new Error('API 返回为空（可能被内容过滤）');
    if (json.choices?.[0]?.finish_reason === 'length') {
      throw new Error('输出被 max_tokens 截断，请缩短原文或减少段落再试');
    }
    const data = extractJson(content);
    if (!data.title || !Array.isArray(data.segments) || !data.segments.length) {
      throw new Error('返回的 JSON 缺少 title/segments');
    }
    // 来源与难度由用户输入直通，不让模型自己编
    data.source = $('#sourceNote').value.trim() || '未注明';
    data.level = $('#level').value;
    data.read_time = estimateReadTime(data);

    state.data = data;
    state.article = article;
    resetConfirmations(true); // 换稿了，4 项确认与权利状态都必须重来
    mountCards();
    saveDraft(true);
    stopTimer();
    const u = json.usage;
    const errs = state.report.errors.length;
    const tokens = u ? ` · tokens 输入 ${u.prompt_tokens} / 输出 ${u.completion_tokens}` : '';
    setStatus(errs
      ? `生成完成，但有 ${errs} 条校验错误需要处理（见下方检查报告）${tokens}`
      : `生成完成 ✓ 校验通过。人工确认已重置，请逐项审校后再导出${tokens}`, errs ? 'err' : 'ok');
  } catch (e) {
    stopTimer();
    state.article = article; // 保住原文，便于「修 JSON → 重新排版」时仍能核对
    if (content) {
      $('#jsonArea').value = content;
      $('#jsonDetails').open = true;
      setStatus(`生成失败：${e.message}。原始输出已放入下方「数据 JSON」，修复后可点「按 JSON 重新排版」。`, 'err');
    } else {
      setStatus('生成失败：' + e.message, 'err');
    }
  } finally {
    state.busy = false;
    $('#btnGenerate').disabled = false;
  }
}

// ---------- 导出 ----------

async function exportSet(mode) {
  if (state.exporting || gateBlockers().length) return;
  state.exporting = true;
  setExportBusy(true);
  updateGate();
  const format = $('#exportFormat')?.value || 'zip';
  try {
    let n = 0;
    if (format === 'zip') {
      n = await rcsExportZip($('#cards'), rcsSlug(state.data?.title), mode,
        (i, total) => setStatus(`打包${mode === 'full' ? '完整版' : '公开套图'} ${i}/${total}…`, 'busy'));
      setStatus(`${mode === 'full' ? '完整版' : '公开套图'} ZIP 导出完成 ✓ 共 ${n} 张（1242×1656），在浏览器下载目录查看`, 'ok');
    } else {
      n = await rcsExportSet($('#cards'), rcsSlug(state.data?.title), mode,
        (i, total) => setStatus(`导出${mode === 'full' ? '完整版' : '公开套图'} ${i}/${total}…（浏览器若询问"下载多个文件"请允许）`, 'busy'));
      setStatus(`${mode === 'full' ? '完整版' : '公开套图'} 导出完成 ✓ 共 ${n} 张（1242×1656），在浏览器下载目录查看`, 'ok');
    }
  } catch (err) {
    setStatus('导出失败：' + err.message, 'err');
  } finally {
    state.exporting = false;
    setExportBusy(false);
    rcsApplyNumbering($('#cards'), 'public'); // 页码必须回到预览模式，否则残留 full 编号
    updateGate();
    updateViewTabCounts();
    updateCardFilter();
  }
}

async function exportLongStrip() {
  if (state.exporting || gateBlockers().length) return;
  state.exporting = true;
  setExportBusy(true);
  updateGate();
  try {
    setStatus('正在光栅化卡片并无损拼接长图条…', 'busy');
    const { count } = await rcsExportLongStrip($('#cards'), rcsSlug(state.data?.title),
      (i, total) => setStatus(`正在光栅化第 ${i}/${total} 张卡片…`, 'busy'));
    setStatus(`长图条无损拼接完成 ✓ 共拼接 ${count} 张卡片，已保存至下载目录`, 'ok');
  } catch (err) {
    setStatus('长图拼接失败：' + err.message, 'err');
  } finally {
    state.exporting = false;
    setExportBusy(false);
    updateGate();
  }
}

function exportBriefing() {
  if (!state.data) return setStatus('暂无已排版精读数据', 'err');
  try {
    const md = rcsExportExecutiveBriefing(state.data, state.article, rcsSlug(state.data?.title));
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(md).catch(() => {});
    }
    setStatus('双语执行简报导出成功 ✓ 已下载 .md 文件并同步复制到剪贴板，可直接粘贴至 Notion / Obsidian', 'ok');
  } catch (err) {
    setStatus('简报导出失败：' + err.message, 'err');
  }
}

// ---------- 事件绑定 ----------

function bind() {
  $('#btnGenerate').addEventListener('click', generate);

  // 原文一键排版整理（合并断词、去除软回车、规范标点）
  $('#btnCleanArticle')?.addEventListener('click', () => {
    const raw = $('#article').value;
    if (!raw.trim()) return setStatus('请先粘贴英文原文', 'err');
    const { cleaned, stats } = rcsCleanPassage(raw);
    $('#article').value = cleaned;
    state.article = cleaned;
    updateArticleWordCount();
    if (state.data) { runValidation(); saveDraft(); }
    setStatus(`排版已整理：修复 ${stats.fixedHyphens} 处折行断词，合并 ${stats.joinedLines} 处段内折行，整理后 ${stats.cleanedWords} 词。`, 'ok');
  });

  // 研报/外刊 PDF 深度清洗（剥离免责合规噪音、修复连字符断词与印刷合字）
  $('#btnDeepCleanArticle')?.addEventListener('click', () => {
    const raw = $('#article').value;
    if (!raw.trim()) return setStatus('请先粘贴英文原文', 'err');
    if (typeof rcsDeepCleanPassage === 'function') {
      const res = rcsDeepCleanPassage(raw);
      $('#article').value = res.cleaned;
      state.article = res.cleaned;
      updateArticleWordCount();
      if (state.data) { runValidation(); saveDraft(); }
      setStatus(`深度清洗完成：剥离 ${res.disclaimersRemoved} 行免责噪音，修复 ${res.hyphensRepaired} 处断词，规整为 ${res.paragraphsCount} 段（${res.cleanedWordCount} 词）。`, 'ok');
    }
  });

  // 原文输入框是校验基准，必须与 state.article 保持同步并更新词数指示
  let articleTimer = null;
  $('#article').addEventListener('input', () => {
    state.article = $('#article').value;
    updateArticleWordCount();
    clearTimeout(articleTimer);
    articleTimer = setTimeout(() => {
      if (state.data) { runValidation(); saveDraft(); }
    }, 400);
  });
  ['#sourceNote', '#focusNote', '#level'].forEach((sel) =>
    $(sel).addEventListener('change', () => { if (state.data) saveDraft(); }));

  $('#btnDemo').addEventListener('click', () => {
    if (state.exporting) return;
    if (state.data && !confirm('这会覆盖当前稿件与「英文原文」框（含你已做的人工审校）。继续？')) return;
    state.data = JSON.parse(JSON.stringify(RCS_SAMPLE_DATA));
    state.article = RCS_SAMPLE_ARTICLE;
    $('#article').value = RCS_SAMPLE_ARTICLE;
    updateArticleWordCount();
    $('#sourceNote').value = state.data.source || '';
    resetConfirmations(false);
    $('#rights').value = 'original'; // 示例素材是自写原创
    mountCards();
    saveDraft(true);
    setStatus('已加载示例（原创研报风格短文）。卡片上的中文字段可直接点击修改。', 'ok');
  });

  $('#btnSettings').addEventListener('click', () => $('#settingsDialog').showModal());
  $('#btnSettingsClose').addEventListener('click', () => {
    saveSettings();
    $('#settingsDialog').close();
    setStatus('设置已保存（仅存于本机浏览器 localStorage）', 'ok');
  });

  // 封面模板切换：重渲染卡片
  $('#coverTemplate')?.addEventListener('change', () => {
    saveSettings();
    mountCards();
  });

  // 主题/密度/水印：直接改已挂载卡片，不重渲染（保住编辑焦点）
  $('#theme').addEventListener('change', () => {
    saveSettings();
    document.querySelectorAll('#cards .card').forEach((c) => { c.dataset.theme = $('#theme').value; });
    runValidation();
  });
  $('#density')?.addEventListener('change', () => {
    saveSettings();
    document.querySelectorAll('#cards .card').forEach((c) => { c.dataset.density = $('#density').value; });
    runValidation();
  });
  $('#chkAutoFit')?.addEventListener('change', () => {
    saveSettings();
    runValidation();
  });
  $('#watermark').addEventListener('input', () => {
    document.querySelectorAll('#cards .wm').forEach((w) => { w.textContent = $('#watermark').value.trim(); });
  });
  $('#watermark').addEventListener('change', saveSettings);

  const updateStamp = () => {
    saveSettings();
    mountCards();
    runValidation();
  };
  $('#chkCreatorStamp')?.addEventListener('change', updateStamp);
  $('#stampStyle')?.addEventListener('change', updateStamp);
  $('#stampText')?.addEventListener('input', updateStamp);
  $('#stampSubtext')?.addEventListener('input', updateStamp);

  // 字段级审校回写
  let gateTimer = null;
  $('#cards').addEventListener('input', (e) => {
    const el = e.target.closest('.rcs-edit');
    if (el) handleFieldEdit(el);
    clearTimeout(gateTimer);
    gateTimer = setTimeout(runValidation, 400);
  });
  // 契约里这些字段都是单段文本：从源头挡掉换行，避免「所见 ≠ 所存」
  $('#cards').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.closest('.rcs-edit')) e.preventDefault();
  });
  $('#cards').addEventListener('paste', (e) => {
    if (!e.target.closest('.rcs-edit')) return;
    e.preventDefault();
    const text = (e.clipboardData || window.clipboardData).getData('text').replace(/\s+/g, ' ').trim();
    document.execCommand('insertText', false, text);
  });

  // 单卡导出：同样过门禁，未过则标记为预览图
  $('#cards').addEventListener('click', async (e) => {
    const btn = e.target.closest('.btn-export');
    if (!btn || state.exporting) return;
    const card = btn.closest('.card-slot').querySelector('.card');
    const blockers = gateBlockers();
    if (blockers.length && !confirm(
      `这张未过审校门禁（${blockers.join('、')}），导出仅作排版预览，不要直接发布。继续？`)) return;
    const idx = Array.from(document.querySelectorAll('#cards .card')).indexOf(card);
    const prefix = blockers.length ? 'preview-' : 'one-';
    state.exporting = true;
    setExportBusy(true);
    try {
      await rcsExportCard(card, `${prefix}${String(idx + 1).padStart(2, '0')}-${card.dataset.kind}-${rcsSlug(state.data?.title)}.png`);
      setStatus(blockers.length
        ? '已导出 1 张排版预览（未过门禁，勿直接发布）'
        : '已导出 1 张（1242×1656）', blockers.length ? 'err' : 'ok');
    } catch (err) {
      setStatus('导出失败：' + err.message, 'err');
    } finally {
      state.exporting = false;
      setExportBusy(false);
      updateGate();
    }
  });

  // 检查报告点击定位
  $('#report').addEventListener('click', (e) => {
    const li = e.target.closest('li[data-path]');
    if (li && li.dataset.path) jumpToPath(li.dataset.path);
  });

  CHECK_IDS.forEach((id) => $('#' + id).addEventListener('change', () => {
    // 勾齐的那一刻，记录这些确认是针对哪份内容做的
    state.confirmedFor = CHECK_IDS.every((x) => $('#' + x).checked) ? fingerprint(state.data) : null;
    updateGate();
    saveDraft();
  }));
  $('#rights').addEventListener('change', () => { updateGate(); saveDraft(); });

  $('#btnCritic')?.addEventListener('click', runCritic);
  $('#btnAcceptAllPatches')?.addEventListener('click', applyAllPatches);
  $('#btnDismissAllPatches')?.addEventListener('click', dismissAllPatches);

  // 术语表点击定位
  $('#glossary')?.addEventListener('click', (e) => {
    const el = e.target.closest('.gl-def');
    if (el && el.dataset.path) jumpToPath(el.dataset.path);
  });

  // AI 深度审校委托交互：采纳、忽略、定位
  $('#criticList')?.addEventListener('click', (e) => {
    const btnAccept = e.target.closest('.btn-accept-patch');
    if (btnAccept && btnAccept.dataset.idx !== undefined) {
      return applySinglePatch(Number(btnAccept.dataset.idx));
    }
    const btnDismiss = e.target.closest('.btn-dismiss-patch');
    if (btnDismiss && btnDismiss.dataset.idx !== undefined) {
      return dismissSinglePatch(Number(btnDismiss.dataset.idx));
    }
    const jump = e.target.closest('.btn-jump-card, .critic-path');
    if (jump && jump.dataset.path) {
      return jumpToPath(jump.dataset.path);
    }
  });

  $('#btnExportPublic').addEventListener('click', () => exportSet('public'));
  $('#btnExportFull').addEventListener('click', () => exportSet('full'));
  $('#btnExportLongStrip')?.addEventListener('click', exportLongStrip);
  $('#btnExportBriefing')?.addEventListener('click', exportBriefing);
  $('#chkPreventOrphans')?.addEventListener('change', () => { saveSettings(); mountCards(); saveDraft(); });
  $('#chkShowGrid')?.addEventListener('change', () => { saveSettings(); mountCards(); });
  $('#chkFinancialCard')?.addEventListener('change', () => { saveSettings(); mountCards(); });

  // JSON 编辑器
  $('#btnApplyJson').addEventListener('click', () => {
    if (state.exporting) return;
    let parsed;
    try {
      parsed = JSON.parse($('#jsonArea').value);
    } catch (e) {
      return setStatus('JSON 解析失败：' + e.message, 'err');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return setStatus('JSON 顶层必须是对象（{...}），当前不是，已忽略本次操作', 'err');
    }
    if (!Array.isArray(parsed.segments)) {
      return setStatus('JSON 缺少 segments 数组，不符合数据契约，已忽略本次操作', 'err');
    }
    try {
      state.data = parsed;
      resetConfirmations(false); // 内容整体换过，确认必须重做
      mountCards();
      saveDraft(true);
      setStatus('已按 JSON 重新排版。人工确认已重置，请重新核对。', 'ok');
    } catch (e) {
      setStatus('渲染失败（JSON 结构可能不符合契约）：' + e.message, 'err');
    }
  });
  $('#btnCopyJson').addEventListener('click', async () => {
    await navigator.clipboard.writeText($('#jsonArea').value);
    setStatus('JSON 已复制（含你的人工审校）', 'ok');
  });

  $('#btnClearDraft')?.addEventListener('click', () => {
    if (!confirm('清空当前草稿？这会清空当前内容与原文。')) return;
    localStorage.removeItem(DRAFT_KEY);
    state.data = null;
    state.article = '';
    state.draftId = null;
    $('#article').value = '';
    $('#cards').innerHTML = '';
    $('#previewEmpty').style.display = '';
    $('#jsonArea').value = '';
    resetConfirmations(true);
    runValidation();
    updateArticleWordCount();
    updateViewTabCounts();
    $('#draftInfo').textContent = '当前草稿已清空';
    setStatus('已清空当前工作区。');
  });
  // 缩放控制
  $('#btnZoomIn')?.addEventListener('click', () => setZoom(state.zoom + 0.05));
  $('#btnZoomOut')?.addEventListener('click', () => setZoom(state.zoom - 0.05));
  $('#btnZoomReset')?.addEventListener('click', () => setZoom(0.55));
  $('#btnZoom100')?.addEventListener('click', () => setZoom(1.0));
  $('#btnZoomFit')?.addEventListener('click', () => {
    const preview = $('.preview');
    if (preview) {
      const w = preview.clientWidth - 48;
      setZoom(Math.max(0.3, Math.min(1.0, w / 650)));
    }
  });

  // 视图筛选 Tab
  $('#viewTabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('.tab-btn');
    if (!btn || !btn.dataset.filter) return;
    $('#viewTabs').querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('is-active'));
    btn.classList.add('is-active');
    state.filter = btn.dataset.filter;
    updateCardFilter();
  });

  // 草稿箱弹窗
  $('#btnOpenDrafts')?.addEventListener('click', () => {
    renderDraftsDialog();
    $('#draftsDialog')?.showModal();
  });
  $('#btnDraftsClose')?.addEventListener('click', () => $('#draftsDialog')?.close());
  $('#btnSaveNewDraft')?.addEventListener('click', saveCurrentAsNewDraft);
  $('#btnExportAllDrafts')?.addEventListener('click', exportAllDraftsJson);
  $('#btnImportDraftJson')?.addEventListener('click', () => $('#draftFileInput')?.click());
  $('#draftFileInput')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) importDraftsJson(file);
    e.target.value = '';
  });

  // 长文智能切片弹窗
  $('#btnOpenSlicer')?.addEventListener('click', openSlicerDialog);
  $('#btnTriggerSlicer')?.addEventListener('click', openSlicerDialog);
  $('#btnSlicerClose')?.addEventListener('click', () => $('#slicerDialog')?.close());
  $('#btnSlicerDismiss')?.addEventListener('click', () => $('#slicerDialog')?.close());
  $('#btnRunSlicer')?.addEventListener('click', renderSlicerResults);
}

// ---------- 长文智能切片建议器 ----------

let slicerCurrentParagraphs = [];

function openSlicerDialog() {
  const dlg = $('#slicerDialog');
  if (!dlg) return;
  const input = $('#slicerInput');
  const curArticle = ($('#article')?.value || '').trim();
  if (curArticle && (!input.value || input.value.trim() === '')) {
    input.value = curArticle;
  }
  renderSlicerResults();
  dlg.showModal();
}

function renderSlicerResults() {
  const text = ($('#slicerInput')?.value || '').trim();
  const statsEl = $('#slicerStats');
  const box = $('#slicerCardsList');
  if (!box) return;

  if (!text) {
    if (statsEl) statsEl.textContent = '未输入长文';
    box.innerHTML = `
      <div style="color:var(--ink-soft);font-size:13px;text-align:center;padding:24px;">
        在上方粘贴研报或外刊长文（1000~3000 词），点击「🚀 分析并推荐选段」
      </div>`;
    return;
  }

  slicerCurrentParagraphs = rcsSplitParagraphs(text);
  const totalWords = (text.match(/[A-Za-z0-9]+(?:['’\-][A-Za-z0-9]+)*/g) || []).length;
  if (statsEl) {
    statsEl.textContent = `全文共 ${slicerCurrentParagraphs.length} 个有效段落 · ${totalWords} 词`;
  }

  const res = rcsFindGoldenSlices(text);
  if (!res.slices || !res.slices.length) {
    box.innerHTML = `
      <div style="color:var(--ink-soft);font-size:13px;text-align:center;padding:24px;">
        ${res.message || '未找到合适篇幅的候选选段，可尝试调整原文或直接选段'}
      </div>`;
    return;
  }

  box.innerHTML = '';
  res.slices.forEach((slice, idx) => {
    const card = document.createElement('div');
    card.className = `slice-card${idx === 0 ? ' is-top' : ''}`;

    const topRow = document.createElement('div');
    topRow.className = 'slice-card-top';

    const titleRow = document.createElement('div');
    titleRow.className = 'slice-title-row';
    const rankEl = document.createElement('span');
    rankEl.className = 'slice-rank';
    rankEl.textContent = slice.label || `黄金选段 #${idx + 1}`;
    const scoreBadge = document.createElement('span');
    scoreBadge.className = 'slice-score-badge';
    scoreBadge.textContent = `${slice.score} 分推荐`;
    titleRow.append(rankEl, scoreBadge);

    const metaEl = document.createElement('div');
    metaEl.className = 'slice-meta';
    metaEl.textContent = `${slice.wordCount} 词 · 预计 ${slice.estCards} 张卡片 · ${slice.paraCount} 个段落`;
    topRow.append(titleRow, metaEl);

    const tagsRow = document.createElement('div');
    tagsRow.className = 'slice-tags';
    (slice.traits || []).forEach((t) => {
      const tag = document.createElement('span');
      tag.className = 'slice-tag';
      tag.textContent = t;
      tagsRow.append(tag);
    });

    const previewEl = document.createElement('div');
    previewEl.className = 'slice-preview';
    previewEl.innerHTML = rcsHighlightSliceHtml(slice.text, slice.markers);

    const actionsRow = document.createElement('div');
    actionsRow.className = 'slice-actions';

    const btnAdopt = document.createElement('button');
    btnAdopt.className = `btn ${idx === 0 ? 'btn-accent' : 'btn-sm'}`;
    btnAdopt.textContent = `✓ 采用此段进入制卡 (${slice.wordCount} 词)`;
    btnAdopt.addEventListener('click', () => {
      $('#article').value = slice.text;
      updateArticleWordCount();
      $('#slicerDialog')?.close();
      saveDraft();
      setStatus(`已采用选段（第 ${slice.startParaIndex + 1}–${slice.endParaIndex + 1} 段，${slice.wordCount} 词，预估 ${slice.estCards} 张卡片）✓ 容量最佳`, 'ok');
    });

    const expandBtns = document.createElement('div');
    expandBtns.className = 'slice-expand-btns';

    if (slice.startParaIndex > 0) {
      const btnPrev = document.createElement('button');
      btnPrev.className = 'btn btn-ghost btn-xs';
      btnPrev.textContent = '+ 前一段';
      btnPrev.title = '向前提纳前一个自然段';
      btnPrev.addEventListener('click', () => {
        adjustSliceWindow(slice.startParaIndex - 1, slice.endParaIndex);
      });
      expandBtns.append(btnPrev);
    }
    if (slice.endParaIndex < slicerCurrentParagraphs.length - 1) {
      const btnNext = document.createElement('button');
      btnNext.className = 'btn btn-ghost btn-xs';
      btnNext.textContent = '+ 后一段';
      btnNext.title = '向后容纳后一个自然段';
      btnNext.addEventListener('click', () => {
        adjustSliceWindow(slice.startParaIndex, slice.endParaIndex + 1);
      });
      expandBtns.append(btnNext);
    }

    actionsRow.append(btnAdopt, expandBtns);
    card.append(topRow, tagsRow, previewEl, actionsRow);
    box.append(card);
  });
}

function adjustSliceWindow(startIdx, endIdx) {
  if (!slicerCurrentParagraphs.length) return;
  const analysis = rcsAnalyzeWindow(slicerCurrentParagraphs, startIdx, endIdx);
  if (!analysis) return;
  analysis.label = `微调选段（第 ${startIdx + 1}–${endIdx + 1} 段）`;
  analysis.id = 'slice_custom';

  const box = $('#slicerCardsList');
  if (!box) return;
  const existingCustom = box.querySelector('.slice-card-custom');
  if (existingCustom) existingCustom.remove();

  const card = document.createElement('div');
  card.className = 'slice-card slice-card-custom is-top';
  card.style.borderColor = 'var(--accent)';

  const topRow = document.createElement('div');
  topRow.className = 'slice-card-top';

  const titleRow = document.createElement('div');
  titleRow.className = 'slice-title-row';
  const rankEl = document.createElement('span');
  rankEl.className = 'slice-rank';
  rankEl.textContent = `✨ ${analysis.label}`;
  const scoreBadge = document.createElement('span');
  scoreBadge.className = 'slice-score-badge';
  scoreBadge.textContent = `${analysis.score} 分微调`;
  titleRow.append(rankEl, scoreBadge);

  const metaEl = document.createElement('div');
  metaEl.className = 'slice-meta';
  metaEl.textContent = `${analysis.wordCount} 词 · 预计 ${analysis.estCards} 张卡片 · ${analysis.paraCount} 个段落`;
  topRow.append(titleRow, metaEl);

  const tagsRow = document.createElement('div');
  tagsRow.className = 'slice-tags';
  (analysis.traits || []).forEach((t) => {
    const tag = document.createElement('span');
    tag.className = 'slice-tag';
    tag.textContent = t;
    tagsRow.append(tag);
  });

  const previewEl = document.createElement('div');
  previewEl.className = 'slice-preview';
  previewEl.innerHTML = rcsHighlightSliceHtml(analysis.text, analysis.markers);

  const actionsRow = document.createElement('div');
  actionsRow.className = 'slice-actions';

  const btnAdopt = document.createElement('button');
  btnAdopt.className = 'btn btn-accent btn-sm';
  btnAdopt.textContent = `✓ 采用调整后选段 (${analysis.wordCount} 词)`;
  btnAdopt.addEventListener('click', () => {
    $('#article').value = analysis.text;
    updateArticleWordCount();
    $('#slicerDialog')?.close();
    saveDraft();
    setStatus(`已采用微调选段（${analysis.wordCount} 词）✓`, 'ok');
  });

  const expandBtns = document.createElement('div');
  expandBtns.className = 'slice-expand-btns';
  if (startIdx > 0) {
    const btnP = document.createElement('button');
    btnP.className = 'btn btn-ghost btn-xs';
    btnP.textContent = '+ 前一段';
    btnP.addEventListener('click', () => adjustSliceWindow(startIdx - 1, endIdx));
    expandBtns.append(btnP);
  }
  if (endIdx < slicerCurrentParagraphs.length - 1) {
    const btnN = document.createElement('button');
    btnN.className = 'btn btn-ghost btn-xs';
    btnN.textContent = '+ 后一段';
    btnN.addEventListener('click', () => adjustSliceWindow(startIdx, endIdx + 1));
    expandBtns.append(btnN);
  }

  actionsRow.append(btnAdopt, expandBtns);
  card.append(topRow, tagsRow, previewEl, actionsRow);
  box.prepend(card);
}

loadSettings();
bind();
if (!restoreDraft()) {
  renderReport();
  updateGate();
  updateArticleWordCount();
  setStatus('就绪。粘贴原文生成，或点「加载示例」先看排版效果。');
}
