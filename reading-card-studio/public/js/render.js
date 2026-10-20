// JSON 数据 → 卡片 DOM。卡片尺寸恒定 621×828（见 CLAUDE.md）。
//
// 教学序列：一张卡一个动作
//   封面 → [英文首读 → 译文/词汇揭示] ×N → 长难句拆解 → 主动回忆 → 输出任务 → 题目 → 答案
// 英文首读卡不出现任何中文（延迟看中文）；答案卡只进完整版（data-set="full"）。
//
// 编辑：可改字段带 data-path，app.js 监听后回写 state.data。
// 英文原文（passage / 长难句原句 / 引文）不可编辑——它必须与输入原文逐字一致，由 validate.js 把关。

const RCS_HL_CLASSES = ['hl-y', 'hl-p', 'hl-b'];

function rcsEscapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function rcsEscapeReg(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// 模型字段类型防御：坏一个字段最多少一行小字，不整体崩溃
function rcsArr(x) {
  return Array.isArray(x) ? x : [];
}
function rcsSynArr(s) {
  return Array.isArray(s) ? s : (typeof s === 'string' && s.trim() ? [s] : []);
}

// 可编辑字段：data-path 指向 state.data 里的位置。
// 注意：所有 data-path 的下标必须是 state.data 里的真实下标，不能用过滤后的下标，
// 否则数组里混进一个 null 就会让编辑写进错误的对象（app.js 另有 normalizeData 兜底）。
// 空值也照样渲染成占位元素——否则删空一个可选字段后它就从卡片上永久消失，只能回 JSON 改。
function rcsEdit(path, cls, text, tag = 'div', listSep = '') {
  const sep = listSep ? ` data-list="${listSep}"` : '';
  const val = String(text ?? '');
  const empty = val.trim() ? '' : ' is-empty';
  return `<${tag} class="${cls} rcs-edit${empty}" contenteditable="true" spellcheck="false"`
    + ` data-path="${path}"${sep}>${rcsEscapeHtml(val)}</${tag}>`;
}

// 高亮词汇：在纯文本上计算互不重叠的匹配区间，最后一次性拼 HTML。
// 不在带 <mark> 的字符串上迭代替换——那会被 "mark"/"class" 这类词汇打碎标签结构。
// 词按长度降序匹配（短语优先于子词）；颜色按 vocab 原始下标，与词汇表配色对应。
function rcsHighlight(en, vocab) {
  const text = String(en ?? '');
  const entries = rcsArr(vocab)
    .map((v, i) => ({ word: v && typeof v.word === 'string' ? v.word.trim() : '', i }))
    .filter((e) => e.word);
  entries.sort((a, b) => b.word.length - a.word.length);

  const taken = []; // [start, end, cls]
  const overlaps = (s, e) => taken.some(([ts, te]) => s < te && e > ts);
  for (const { word, i } of entries) {
    const esc = rcsEscapeReg(word);
    // 优先整词匹配，找不到再放宽为前缀匹配（应对屈折变化）
    const patterns = [
      new RegExp(`(?<![\\w-])${esc}(?![\\w-])`, 'gi'),
      new RegExp(`(?<![\\w-])${esc}\\w*`, 'gi'),
    ];
    let placed = false;
    for (const re of patterns) {
      let m;
      while (!placed && (m = re.exec(text)) !== null) {
        const s = m.index;
        const e = s + m[0].length;
        if (e > s && !overlaps(s, e)) {
          taken.push([s, e, RCS_HL_CLASSES[i % RCS_HL_CLASSES.length]]);
          placed = true;
        }
      }
      if (placed) break;
    }
  }

  taken.sort((a, b) => a[0] - b[0]);
  let out = '';
  let pos = 0;
  for (const [s, e, cls] of taken) {
    out += rcsEscapeHtml(text.slice(pos, s)) + `<mark class="${cls}">` + rcsEscapeHtml(text.slice(s, e)) + '</mark>';
    pos = e;
  }
  return out + rcsEscapeHtml(text.slice(pos));
}

function rcsPad(n) {
  return String(n).padStart(2, '0');
}

// set: 'both'（公开套图与完整版都收）| 'full'（只进完整版）
function rcsCard(kind, bodyHtml, opts = {}, set = 'both') {
  const density = opts.density || 'normal';
  const stamp = opts.creatorStamp;
  const stampHtml = (stamp && stamp.enabled)
    ? `<div class="card-stamp stamp-${rcsEscapeHtml(stamp.style || 'wax_seal')}">
        <span class="stamp-text">${rcsEscapeHtml(stamp.text || 'ALPHA NOTE')}</span>
        <span class="stamp-sub">${rcsEscapeHtml(stamp.subtext || 'ISSUE #01')}</span>
      </div>`
    : '';

  const finalBodyHtml = (opts && opts.preventOrphans && typeof rcsPreventOrphansHtml === 'function')
    ? rcsPreventOrphansHtml(bodyHtml)
    : bodyHtml;

  const gridOverlay = (opts && opts.showGrid && typeof rcsRenderGridOverlaySvg === 'function')
    ? rcsRenderGridOverlaySvg(621, 828)
    : '';

  return `<article class="card" data-kind="${kind}" data-set="${set}" data-theme="${opts.theme || 'cream'}" data-density="${density}">
    <div class="card-paper"></div>
    ${stampHtml}
    <div class="tape tape-tl"></div>
    <div class="tape tape-tr"></div>
    <div class="card-body">${finalBodyHtml}</div>
    ${gridOverlay}
    <footer class="card-foot">
      <span class="wm">${rcsEscapeHtml(opts.watermark || '')}</span>
      <span class="pageno"></span>
    </footer>
  </article>`;
}

// ---------- 封面 ----------

function rcsCoverCard(data, opts) {
  const tmpl = opts.coverTemplate || 'classic';
  const chips = [
    ['source', '📄'], ['level', '🎯'], ['read_time', '⏱'],
  ].filter(([k]) => String(data[k] || '').trim())
    .map(([k, icon]) => `<span class="chip">${icon} ${rcsEdit(k, 'chip-text', data[k], 'span')}</span>`)
    .join('');

  if (tmpl === 'headline_impact') {
    return rcsCard('cover', `
      <div class="cover-tmpl-headline">
        <div class="cover-kicker-impact">🔥 DEEP DIVE · 深度研读</div>
        ${rcsEdit('title', 'cover-title-impact', data.title, 'h1')}
        <div class="cover-cn-impact-box">
          ${rcsEdit('title_cn', 'cover-cn-impact', data.title_cn, 'div')}
        </div>
        <div class="chips chips-impact">${chips}</div>
        <div class="box summary-box-impact">
          <div class="box-label">核心论点速览</div>
          ${rcsEdit('summary_cn', 'summary-text', data.summary_cn, 'p')}
        </div>
        <div class="cover-hint-impact">右滑开启精读拆解 ➔</div>
      </div>
    `, opts);
  }

  if (tmpl === 'editorial_split') {
    return rcsCard('cover', `
      <div class="cover-tmpl-editorial">
        <div class="editorial-topbar">
          <span class="editorial-brand">THE ANALYST DISPATCH</span>
          <span class="editorial-date">ESSENTIAL READ</span>
        </div>
        ${rcsEdit('title', 'cover-title-editorial', data.title, 'h1')}
        <div class="editorial-rule"></div>
        <div class="editorial-split-grid">
          <div class="editorial-col-quote">
            <span class="editorial-quote-mark">“</span>
            <div class="editorial-quote-text">${rcsEdit('title_cn', 'editorial-cn', data.title_cn, 'div')}</div>
          </div>
          <div class="editorial-col-meta">
            <div class="chips-col">${chips}</div>
          </div>
        </div>
        <div class="box summary-box-editorial">
          <div class="box-label">EXECUTIVE SUMMARY</div>
          ${rcsEdit('summary_cn', 'summary-text', data.summary_cn, 'p')}
        </div>
        <div class="cover-hint">PULL TO READ ⇢</div>
      </div>
    `, opts);
  }

  if (tmpl === 'minimal_clean') {
    return rcsCard('cover', `
      <div class="cover-tmpl-minimal">
        <div class="minimal-header">
          <span class="minimal-mono">FIG. 01 — INTENSIVE STUDY DECK</span>
        </div>
        ${rcsEdit('title', 'cover-title-minimal', data.title, 'h1')}
        ${rcsEdit('title_cn', 'cover-cn-minimal', data.title_cn, 'div')}
        <div class="minimal-table">
          <div class="chips chips-minimal">${chips}</div>
        </div>
        <div class="box summary-box-minimal">
          <div class="box-label">SYNOPSIS</div>
          ${rcsEdit('summary_cn', 'summary-text', data.summary_cn, 'p')}
        </div>
        <div class="minimal-footer-line">
          <span>READING CARD STUDIO</span>
          <span>START READING ⇢</span>
        </div>
      </div>
    `, opts);
  }

  return rcsCard('cover', `
    <div class="cover-kicker">✦ INTENSIVE READING · 精读拆解 ✦</div>
    ${rcsEdit('title', 'cover-title', data.title, 'h1')}
    ${rcsEdit('title_cn', 'cover-cn', data.title_cn, 'div')}
    <div class="chips">${chips}</div>
    <div class="box summary-box">
      <div class="box-label">主题概览</div>
      ${rcsEdit('summary_cn', 'summary-text', data.summary_cn, 'p')}
    </div>
    <div class="cover-hint">滑动开始精读 ⇢</div>
  `, opts);
}

// ---------- ① 英文首读（无中文） ----------

function rcsReadCard(seg, idx, total, opts) {
  return rcsCard('read', `
    <div class="seg-label">PASSAGE ${rcsPad(idx + 1)} <span class="seg-of">/ ${rcsPad(total)}</span></div>
    <div class="read-passage lang-en">${rcsHighlight(seg.en, seg.vocab)}</div>
    <div class="read-hint">👀 先只读英文。遇到高亮词先猜意思，下一张再对答案。</div>
  `, opts);
}

// ---------- ② 译文 + 词汇揭示 ----------

function rcsVocabItems(vocab, base) {
  return rcsArr(vocab).map((v, i) => {
    if (!v || typeof v !== 'object') return '';
    const vb = `${base}.vocab.${i}`;
    const syn = rcsSynArr(v.syn);
    // 有 syn 或 note 的条目保留可编辑占位，删空后还能改回来
    const subParts = [];
    if (syn.length || v.syn !== undefined) subParts.push(`<span class="v-syn">≈ ${rcsEdit(`${vb}.syn`, 'v-syn-t', syn.join(' / '), 'span', '/')}</span>`);
    if (v.note !== undefined) subParts.push(`<span class="v-note">💡 ${rcsEdit(`${vb}.note`, 'v-note-t', v.note, 'span')}</span>`);
    const sub = subParts.length ? `<div class="v-sub">${subParts.join('　')}</div>` : '';
    return `<li>
      <div class="v-line">
        <span class="v-word ${RCS_HL_CLASSES[i % 3]}-t">${rcsEscapeHtml(v.word)}</span>
        <span class="v-ipa">/${rcsEdit(`${vb}.ipa`, 'v-ipa-t', v.ipa, 'span')}/</span>
        ${rcsEdit(`${vb}.pos`, 'v-pos', v.pos, 'span')}
      </div>
      ${rcsEdit(`${vb}.cn`, 'v-cn', v.cn, 'div')}
      ${sub}
    </li>`;
  }).join('');
}

// realIdx 用于 data-path（数据位置），displayIdx 用于卡面序号（展示顺序）
function rcsRevealCard(seg, realIdx, displayIdx, opts) {
  const base = `segments.${realIdx}`;
  return rcsCard('reveal', `
    <div class="seg-label">对照 ${rcsPad(displayIdx + 1)}</div>
    <div class="box trans-box">
      <div class="box-label">参考译文</div>
      ${rcsEdit(`${base}.cn`, 'trans-text', seg.cn, 'p')}
    </div>
    <div class="vocab-title">📌 KEY WORDS</div>
    <ol class="vocab-list">${rcsVocabItems(seg.vocab, base)}</ol>
  `, opts);
}

// ---------- ③ 长难句拆解（结构化） ----------

function rcsSentenceCard(seg, idx, opts) {
  const s = seg.sentence;
  const base = `segments.${idx}.sentence`;
  const chunks = rcsArr(s.chunks).map((c, k) => (c && typeof c === 'object' ? `
    <li class="chunk">
      <span class="chunk-role">${rcsEdit(`${base}.chunks.${k}.role`, 'chunk-role-t', c.role, 'span')}</span>
      <span class="chunk-text lang-en">${rcsEscapeHtml(c.text)}</span>
    </li>` : '')).join('');
  return rcsCard('sentence', `
    <div class="seg-label">SENTENCE STUDY · 长难句</div>
    <blockquote class="sent-text lang-en">${rcsEscapeHtml(s.text)}</blockquote>
    <div class="main-clause">
      <span class="mc-label">主干</span>
      <span class="mc-text lang-en">${rcsEdit(`${base}.main_clause`, 'mc-text-t', s.main_clause, 'span')}</span>
    </div>
    <ul class="chunk-list">${chunks}</ul>
    <div class="box tip-box">
      <div class="box-label">翻译提示</div>
      ${rcsEdit(`${base}.translation_tip`, 'tip-text', s.translation_tip, 'p')}
    </div>
  `, opts);
}

// ---------- ④ 主动回忆 ----------

function rcsRecallCard(data, opts) {
  const items = rcsArr(data.review).map((v, i) => (v && typeof v === 'object' ? `
    <li>
      <span class="r-no">${i + 1}</span>
      <span class="r-word">${rcsEscapeHtml(v.word)}</span>
      <span class="r-ipa">/${rcsEdit(`review.${i}.ipa`, 'r-ipa-t', v.ipa, 'span')}/</span>
      <span class="r-cn-box">${rcsEdit(`review.${i}.cn`, 'r-cn', v.cn, 'span')}</span>
    </li>` : '')).join('');
  return rcsCard('recall', `
    <div class="seg-label">RECALL · 主动回忆</div>
    <div class="recall-tip">🖐 用手遮住右侧，先自己说出词义，再核对</div>
    <ul class="recall-list">${items}</ul>
    <div class="box bg-box">
      <div class="box-label">🧠 背景加餐</div>
      ${rcsEdit('background', 'bg-text', data.background, 'p')}
    </div>
  `, opts);
}

// ---------- ⑤ 输出任务 ----------

function rcsTaskCard(task, opts) {
  return rcsCard('task', `
    <div class="seg-label">YOUR TURN · 动手输出</div>
    <div class="task-icon">✍️</div>
    ${rcsEdit('task.prompt_cn', 'task-prompt', task.prompt_cn, 'div')}
    <div class="box tip-box">
      <div class="box-label">支架提示</div>
      ${rcsEdit('task.hint_cn', 'task-hint', task.hint_cn || '', 'p')}
    </div>
    <div class="task-cta">写完发在评论区，我来改 ✏️</div>
  `, opts);
}

// ---------- 教学装置：易混词 / 语气刻度 / 论证结构 ----------
// 这三张是产品的差异化：普通精读只讲词义，这里讲「怎么分辨」「多确信」「怎么论证的」

// 每卡装 2-3 组：条目短就挤 3 组（省一张卡），长就退回 2 组防溢出。
// 阈值按实测：how_to_tell + 两侧释义合计 ≤200 字符时 3 组能放下。
function rcsConfusablesCards(list, opts) {
  const all = rcsArr(list).map((c, realIdx) => ({ c, realIdx })).filter((x) => x.c && x.c.word);
  const bulk = (x) => String(x.c.how_to_tell || '').length + String(x.c.cn || '').length + String(x.c.confused_cn || '').length;
  const perCard = all.length === 3 && all.every((x) => bulk(x) <= 200) ? 3 : 2;
  const cards = [];
  for (let i = 0; i < all.length; i += perCard) {
    cards.push(rcsConfusablesCard(all.slice(i, i + perCard), opts, all.length > perCard ? i / perCard + 1 : 0));
  }
  return cards;
}

function rcsConfusablesCard(pairs, opts, no) {
  const items = pairs.map(({ c, realIdx: i }) => (c && typeof c === 'object' ? `
    <li class="cf">
      <div class="cf-pair">
        <span class="cf-w cf-a">${rcsEscapeHtml(c.word)}</span>
        <span class="cf-vs">≠</span>
        <span class="cf-w cf-b">${rcsEscapeHtml(c.confused_with)}</span>
      </div>
      <div class="cf-means">
        <span class="cf-m cf-ma">${rcsEdit(`confusables.${i}.cn`, 'cf-cn', c.cn, 'span')}</span>
        <span class="cf-m cf-mb">${rcsEdit(`confusables.${i}.confused_cn`, 'cf-cn', c.confused_cn, 'span')}</span>
      </div>
      <div class="cf-tell">🔍 ${rcsEdit(`confusables.${i}.how_to_tell`, 'cf-tell-t', c.how_to_tell, 'span')}</div>
    </li>` : '')).join('');
  return rcsCard('confusables', `
    <div class="seg-label">EASILY CONFUSED · 别搞混了 ${no ? rcsPad(no) : ''}</div>
    <ul class="cf-list">${items}</ul>
  `, opts);
}

// whose 必须画出来，否则「反驳算子不在确信轴上」这条设计意图在卡片上完全落空——
// 读者看到的还是一根并排的梯子，会得出「could 比 not necessarily 更确信」这种无意义结论。
const RCS_WHOSE = {
  作者: { cls: 'wh-self', label: '' },            // 默认，不占位
  引述: { cls: 'wh-quote', label: '引述他人' },
  反驳算子: { cls: 'wh-neg', label: '不在确信轴上' },
  非人称对冲: { cls: 'wh-veil', label: '非人称对冲' },
};

function rcsHedgingCard(h, opts) {
  const rows = rcsArr(h.ladder).map((r, i) => {
    if (!r || typeof r !== 'object') return '';
    const who = RCS_WHOSE[String(r.whose || '').trim()] || RCS_WHOSE['作者'];
    const offAxis = who.cls === 'wh-neg';
    const st = Math.max(1, Math.min(5, Number(r.strength) || 1));
    // 反驳算子不量确信度，画强度条等于误导——改画一条横杠
    const bars = offAxis
      ? '<span class="hb-off">—</span>'
      : Array.from({ length: 5 }, (_, k) => `<span class="hb ${k < st ? 'hb-on' : ''}"></span>`).join('');
    const tag = who.label ? `<span class="hd-who ${who.cls}">${who.label}</span>` : '';
    return `<li class="hd ${who.cls}">
      <span class="hd-en lang-en">${rcsEscapeHtml(r.en)}</span>
      <span class="hd-bars">${bars}</span>
      <span class="hd-cn">${tag}${rcsEdit(`hedging.ladder.${i}.cn`, 'hd-cn-t', r.cn, 'span')}</span>
    </li>`;
  }).join('');
  return rcsCard('hedging', `
    <div class="seg-label">HEDGING · 语气刻度尺</div>
    ${rcsEdit('hedging.intro_cn', 'hd-intro', h.intro_cn, 'p')}
    <ul class="hd-list">${rows}</ul>
    <div class="hd-axis"><span>仅承认可能</span><span>断言</span></div>
  `, opts);
}

function rcsArgumentCard(m, opts) {
  const steps = rcsArr(m.steps).map((s, i) => (s && typeof s === 'object' ? `
    <li class="am-step">
      <span class="am-marker">${rcsEdit(`argument_map.steps.${i}.marker`, 'am-marker-t', s.marker, 'span')}</span>
      <span class="am-text">${rcsEdit(`argument_map.steps.${i}.text_cn`, 'am-text-t', s.text_cn, 'span')}</span>
    </li>` : '')).join('');
  return rcsCard('argument', `
    <div class="seg-label">ARGUMENT · 作者怎么论证的</div>
    <ol class="am-list">${steps}</ol>
    <div class="box am-claim">
      <div class="box-label">最终判断</div>
      ${rcsEdit('argument_map.claim_cn', 'am-claim-t', m.claim_cn, 'p')}
    </div>
  `, opts);
}

// ---------- ⑥ 题目 / ⑦ 答案 ----------

function rcsQuestionsCards(questions, opts) {
  // 保留真实下标：data-path 必须指回 state.data.questions 的原位置
  const qs = rcsArr(questions).map((q, realIdx) => ({ q, realIdx })).filter((x) => x.q && typeof x.q === 'object');
  const cards = [];
  for (let i = 0; i < qs.length; i += 2) {
    const blocks = qs.slice(i, i + 2).map(({ q, realIdx }, j) => {
      const qb = `questions.${realIdx}`;
      const opts4 = rcsArr(q.options).map((o, k) => `<li>${rcsEdit(`${qb}.options.${k}`, 'opt-t', o, 'span')}</li>`).join('');
      return `
      <div class="q-block">
        <div class="q-head"><span class="q-no">Q${i + j + 1}</span>${rcsEdit(`${qb}.type`, 'q-type', q.type, 'span')}</div>
        ${rcsEdit(`${qb}.q`, 'q-text lang-en', q.q, 'div')}
        <ul class="q-options lang-en">${opts4}</ul>
      </div>`;
    }).join('');
    const isLast = i + 2 >= qs.length;
    cards.push(rcsCard('questions', `
      <div class="seg-label">QUIZ · 练习题 ${qs.length > 2 ? rcsPad(i / 2 + 1) : ''}</div>
      ${blocks}
      ${isLast ? '<div class="q-cta">📮 答案详解见完整版</div>' : ''}
    `, opts));
  }
  return cards;
}

// 答案卡：一题一卡。解析的解剖结构 = 原文依据 → 正确项为什么对 → 逐个干扰项排错 → 可迁移读法。
// 这是产品的核心差异：普通精读只给一段"因为原文说…"，这里把排错过程摊开。
function rcsAnswerCards(questions, opts) {
  const qs = rcsArr(questions).map((q, realIdx) => ({ q, realIdx })).filter((x) => x.q && typeof x.q === 'object');
  return qs.map(({ q, realIdx }, i) => {
    const qb = `questions.${realIdx}`;
    const ev = q.evidence && typeof q.evidence === 'object' ? q.evidence : null;
    const evHtml = ev && String(ev.quote || '').trim()
      ? `<div class="a-evidence">
           <span class="ev-tag">原文依据 ${rcsEscapeHtml(ev.segment_id || '')}</span>
           <span class="ev-quote lang-en">“${rcsEscapeHtml(ev.quote)}”</span>
         </div>`
      : '';
    const traps = rcsArr(q.distractors).map((d, k) => (d && typeof d === 'object' ? `
      <li class="dx">
        <span class="dx-opt">${rcsEscapeHtml(d.option)}</span>
        <span class="dx-trap">${rcsEdit(`${qb}.distractors.${k}.trap`, 'dx-trap-t', d.trap, 'span')}</span>
        <span class="dx-why">${rcsEdit(`${qb}.distractors.${k}.why_wrong`, 'dx-why-t', d.why_wrong, 'span')}</span>
      </li>` : '')).join('');
    return rcsCard('answers', `
      <div class="seg-label">ANSWER ${rcsPad(i + 1)} · 答案详解</div>
      <div class="q-head">
        <span class="q-no">Q${i + 1}</span>
        <span class="q-type">${rcsEscapeHtml(q.type)}</span>
        <span class="a-answer">答案 ${rcsEscapeHtml(q.answer)}</span>
      </div>
      ${evHtml}
      <div class="box why-box">
        <div class="box-label">为什么选它</div>
        ${rcsEdit(`${qb}.why_correct`, 'why-text', q.why_correct, 'p')}
      </div>
      ${traps ? `<div class="dx-title">其余选项错在哪</div><ul class="dx-list">${traps}</ul>` : ''}
      ${String(q.takeaway || '').trim()
    ? `<div class="a-takeaway">🔑 ${rcsEdit(`${qb}.takeaway`, 'tk-text', q.takeaway, 'span')}</div>` : ''}
    `, opts, 'full');
  });
}

// ---------- 入口 ----------

// eslint-disable-next-line no-unused-vars
function rcsRenderCards(data, opts) {
  // 保留真实下标：data-path 必须指回 state.data.segments 的原位置
  const segments = rcsArr(data.segments)
    .map((seg, realIdx) => ({ seg, realIdx }))
    .filter((x) => x.seg && typeof x.seg === 'object');
  const cards = [rcsCoverCard(data, opts)];
  segments.forEach(({ seg, realIdx }, i) => {
    cards.push(rcsReadCard(seg, i, segments.length, opts));
    cards.push(rcsRevealCard(seg, realIdx, i, opts));
  });
  segments.forEach(({ seg, realIdx }) => {
    if (seg.sentence && typeof seg.sentence === 'object' && String(seg.sentence.text || '').trim()) {
      cards.push(rcsSentenceCard(seg, realIdx, opts));
    }
  });
  // 教学装置：有内容才出卡（不同材料能撑起的装置不一样）
  cards.push(...rcsConfusablesCards(data.confusables, opts));
  if (data.hedging && typeof data.hedging === 'object' && rcsArr(data.hedging.ladder).length >= 3) {
    cards.push(rcsHedgingCard(data.hedging, opts));
  }
  if (data.argument_map && typeof data.argument_map === 'object' && rcsArr(data.argument_map.steps).length >= 3) {
    cards.push(rcsArgumentCard(data.argument_map, opts));
  }
  cards.push(rcsRecallCard(data, opts));
  if (data.task && typeof data.task === 'object' && String(data.task.prompt_cn || '').trim()) {
    cards.push(rcsTaskCard(data.task, opts));
  }
  if (opts && opts.includeFinancialCard && typeof rcsRenderFinancialGlossaryCard === 'function') {
    const rawTerms = Array.isArray(data.financial_terms) ? data.financial_terms : [];
    let finTerms = rawTerms;
    if (!finTerms.length && typeof rcsDetectFinancialTerms === 'function') {
      const allText = [data.title, data.title_cn, (data.segments || []).map(s => (s.en || '') + ' ' + (s.cn || '')).join(' ')].join(' ');
      finTerms = rcsDetectFinancialTerms(allText);
    }
    if (finTerms.length) {
      cards.push(rcsCard('financial', rcsRenderFinancialGlossaryCard(finTerms), opts));
    }
  }
  cards.push(...rcsQuestionsCards(data.questions, opts));
  cards.push(...rcsAnswerCards(data.questions, opts));
  return cards;
}

// 页码按导出套组分别编号：'public' 不含答案卡，'full' 含全部
// eslint-disable-next-line no-unused-vars
function rcsApplyNumbering(container, mode) {
  const all = Array.from(container.querySelectorAll('.card'));
  const inSet = (c) => mode === 'full' || c.dataset.set !== 'full';
  const total = all.filter(inSet).length;
  let n = 0;
  all.forEach((card) => {
    const el = card.querySelector('.pageno');
    if (!el) return;
    if (inSet(card)) {
      n += 1;
      el.textContent = `${rcsPad(n)} / ${rcsPad(total)}`;
    } else {
      el.textContent = '完整版专属';
    }
  });
}

// eslint-disable-next-line no-unused-vars
function rcsCheckOverflow(container, opts = {}) {
  let n = 0;
  const allowAutoFit = opts.autoFit !== false;

  container.querySelectorAll('.card').forEach((card) => {
    const body = card.querySelector('.card-body');
    if (!body) return;

    card.classList.remove('is-autofit');
    let diff = body.scrollHeight - body.clientHeight;

    // 智能防溢出：当仅发生 1~35px 轻度溢出时，动态微缩适配
    if (allowAutoFit && diff > 2 && diff <= 35) {
      card.classList.add('is-autofit');
      diff = body.scrollHeight - body.clientHeight;
    }

    const over = diff > 2;
    card.classList.toggle('is-overflow', over);
    const slot = card.closest('.card-slot');
    const hint = slot ? slot.querySelector('.slot-overflow-hint') : null;
    if (over) {
      n += 1;
      card.dataset.overflowPx = String(diff);
      if (hint) {
        const estLines = Math.max(1, Math.round(diff / 22));
        hint.textContent = `⚠ 溢出 +${diff}px (~${estLines}行)`;
      }
    } else {
      delete card.dataset.overflowPx;
      if (hint) hint.textContent = '⚠ 溢出，请删减';
    }
  });
  return n;
}
