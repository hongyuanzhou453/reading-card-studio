// 内容校验：把 prompt.js 里的编辑规范变成程序检查。
// 有 error 的稿子不允许导出（app.js 的门禁）；warn 只提示不拦截。
// 每条结果带 path，可点击定位到卡片上对应字段。
//
// 比对策略：宽松定位 + 严格比对。
// 定位时忽略大小写与破折号族差异（容错），命中后再逐字比一次——
// 因为「把句中截取的片段首字母改成大写伪装成完整句」正是要抓的作弊。

// 只归一空白（含 NBSP / 全角空格），不动大小写、引号、破折号
function rcsCollapseWs(s) {
  return String(s ?? '').replace(/[ 　]/g, ' ').replace(/\s+/g, ' ').trim();
}

// 比对基线：直/弯引号视为等价（模型常做这个替换，不算改写原文），
// 但大小写与破折号严格保留。
function rcsNormStrict(s) {
  return rcsCollapseWs(s)
    .replace(/[‘’‛′]/g, "'")
    .replace(/[“”″]/g, '"');
}

// 破折号族折叠成 '-'，逐字符 1:1，不改变长度（定位阶段用）
function rcsFoldDash(s) {
  return String(s).replace(/[‐-―−]/g, '-');
}

// 兼容旧调用：词形匹配等场景下大小写不敏感是正确的
function rcsNorm(s) {
  return rcsFoldDash(rcsNormStrict(s));
}

function rcsWordCount(s) {
  const t = rcsCollapseWs(s);
  return t ? t.split(' ').length : 0;
}

// 文本智能清洗器：整理从 PDF / 研报复制产生的断词、软回车、特殊空格和页码噪声
function rcsCleanPassage(raw) {
  if (!raw || typeof raw !== 'string') {
    return { cleaned: '', stats: { originalWords: 0, cleanedWords: 0, fixedHyphens: 0, joinedLines: 0 } };
  }
  let s = raw;

  // 1. 替换常见印刷连字 (ligatures)
  s = s.replace(/ﬁ/g, 'fi')
    .replace(/ﬂ/g, 'fl')
    .replace(/ﬀ/g, 'ff')
    .replace(/ﬃ/g, 'ffi')
    .replace(/ﬄ/g, 'ffl')
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae');

  // 2. 规范化空白字符（NBSP, narrow NBSP, full-width space, zero-width, tabs）
  s = s.replace(/[\u00A0\u202F\u2000-\u200A\u3000]/g, ' ')
    .replace(/\u200B/g, '')
    .replace(/\r\n?/g, '\n');

  // 2.1 规范化弯引号为直引号（避免与模型输出直引号比对失配）
  s = s.replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'");

  // 3. 统计并修复跨行断词 (hyphenation at line breaks, e.g. "con-\nstraint" -> "constraint")
  let fixedHyphens = 0;
  s = s.replace(/([a-zA-Z]+)-[ \t]*\n[ \t]*([a-zA-Z]+)/g, (match, p1, p2) => {
    fixedHyphens++;
    return p1 + p2;
  });

  // 4. 去除孤立的页码行或页眉标记（如 "Page 1 of 5", "12", "- 12 -" 等）
  s = s.replace(/^[ \t]*(?:Page\s+\d+(?:\s+of\s+\d+)?|\d+|[-—]\s*\d+\s*[-—])[ \t]*$/gmi, '');

  // 5. 合并段内软换行（一行末尾不是句号/问号/感叹号/冒号/引号，且下一行首为字母，说明是同一句被排版折行）
  let joinedLines = 0;
  const paragraphs = s.split(/\n\s*\n+/);
  const cleanedParagraphs = paragraphs.map((para) => {
    const lines = para.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return '';
    let merged = lines[0];
    for (let i = 1; i < lines.length; i++) {
      const prev = merged;
      const curr = lines[i];
      const endsWithSentencePunct = /[.!?:;]$|[.!?]["'”’]$/.test(prev);
      const startsWithList = /^[-*•–—]|\d+\./.test(curr);
      if (!endsWithSentencePunct && !startsWithList) {
        merged += ' ' + curr;
        joinedLines++;
      } else {
        merged += '\n' + curr;
      }
    }
    return merged.replace(/[ \t]+/g, ' ').trim();
  }).filter(Boolean);

  const cleaned = cleanedParagraphs.join('\n\n');
  const originalWords = rcsWordCount(raw);
  const cleanedWords = rcsWordCount(cleaned);

  return {
    cleaned,
    stats: {
      originalWords,
      cleanedWords,
      fixedHyphens,
      joinedLines,
    },
  };
}

// 宽松定位 + 严格比对
// 返回 { found, exact, actual, pos }：actual 是原文里的真实写法，用于报错时贴出差异
function rcsLocate(container, piece) {
  const C = rcsNormStrict(container);
  const P = rcsNormStrict(piece);
  if (!P) return { found: false, exact: false, actual: '', pos: -1 };
  const cl = rcsFoldDash(C).toLowerCase();
  const pl = rcsFoldDash(P).toLowerCase();
  // 极少数字符大小写折叠会改变长度，此时偏移不可信，退回宽松判断
  if (cl.length !== C.length || pl.length !== P.length) {
    return { found: cl.includes(pl), exact: true, actual: '', pos: -1 };
  }
  const pos = cl.indexOf(pl);
  if (pos === -1) return { found: false, exact: false, actual: '', pos: -1 };
  const actual = C.slice(pos, pos + P.length);
  return { found: true, exact: actual === P, actual, pos };
}

// 命中处是否落在词边界上（防止 "the" 命中 "there" 里的片段）
function rcsBoundaryOk(container, pos, len) {
  if (pos < 0) return true;
  const C = rcsNormStrict(container);
  const before = pos > 0 ? C[pos - 1] : ' ';
  const after = pos + len < C.length ? C[pos + len] : ' ';
  return !/[\w-]/.test(before) && !/[\w-]/.test(after);
}

// 词在文本中的出现情况（与 render.js 的高亮匹配规则保持一致）
// 词形层面大小写不敏感是对的：句首大写属正常词形，不是改写。
function rcsWordMatch(text, word) {
  const w = rcsNorm(word);
  if (!w) return { found: false, exact: false, actual: '' };
  const esc = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const t = rcsNorm(text);
  const exact = new RegExp(`(?<![\\w-])${esc}(?![\\w-])`, 'i').exec(t);
  if (exact) return { found: true, exact: true, actual: exact[0] };
  const loose = new RegExp(`(?<![\\w-])${esc}\\w*`, 'i').exec(t);
  if (loose) return { found: true, exact: false, actual: loose[0] };
  return { found: false, exact: false, actual: '' };
}

const RCS_MAX_PUBLIC_CARDS = 18; // 小红书单条图文上限

// 干扰项陷阱的八类（与 prompt.js 的 RCS_TRAPS 保持一致）
const RCS_TRAP_SET = new Set(['方向颠倒', '张冠李戴', '无中生有', '过度推断', '望文生义', '偷换主语', '绝对化表述', '以偏概全', '逻辑错位']);
// 解析里的空话：出现即说明没落到具体引文上
// 与 render.js 的 RCS_WHOSE 保持一致：不在此列的值渲染时会静默退回「作者」
const RCS_WHOSE_SET = new Set(['作者', '引述', '反驳算子', '非人称对冲']);
const RCS_VAGUE = ['根据原文可知', '由原文可知', '文中提到', '原文表明', '显而易见', '不言而喻'];

// 引文实质性判断用的虚词表
const RCS_STOPWORDS = new Set(['the', 'a', 'an', 'and', 'or', 'but', 'of', 'to', 'in', 'on', 'for',
  'with', 'is', 'are', 'was', 'were', 'be', 'been', 'that', 'this', 'it', 'as', 'at', 'by', 'from', 'not']);

function rcsContentWords(s) {
  return rcsNormStrict(s).toLowerCase().split(/[^a-z0-9'-]+/).filter((w) => w && !RCS_STOPWORDS.has(w));
}

// data: 待校验数据；article: 用户输入的英文原文
// 返回 { errors:[{path,msg}], warns:[{path,msg}] }
// eslint-disable-next-line no-unused-vars
function rcsValidate(data, article) {
  const errors = [];
  const warns = [];
  const E = (path, msg) => errors.push({ path, msg });
  const W = (path, msg) => warns.push({ path, msg });

  if (!data || typeof data !== 'object') {
    return { errors: [{ path: '', msg: '数据不是对象' }], warns: [] };
  }

  // ---- 顶层字段 ----
  if (!String(data.title || '').trim()) E('title', '缺少英文标题');
  if (!String(data.title_cn || '').trim()) E('title_cn', '缺少中文标题');
  if (!String(data.summary_cn || '').trim()) E('summary_cn', '缺少主题概览');

  const segments = Array.isArray(data.segments) ? data.segments : [];
  if (!segments.length) E('segments', '没有任何正文片段');

  // 没有原文基准 = 核心检查跑不了，必须拦住导出（不能降级成提示）
  const hasArticle = !!String(article || '').trim();
  if (!hasArticle && segments.length) {
    E('segments', '没有原文基准：无法核对卡片上的英文是否被模型改写或编造。请把这一篇的英文原文粘进左侧「英文原文」框');
  }

  // ---- 片段 ----
  const ids = new Set();
  let lastPos = -1;
  segments.forEach((seg, i) => {
    const base = `segments.${i}`;
    if (!seg || typeof seg !== 'object') return E(base, '片段不是对象');

    const id = String(seg.id || '').trim();
    if (!id) E(`${base}.id`, '片段缺少 id');
    else if (ids.has(id)) E(`${base}.id`, `片段 id 重复：${id}`);
    else ids.add(id);

    const en = String(seg.en || '').trim();
    if (!en) {
      E(`${base}.en`, '片段没有英文原文');
    } else if (hasArticle) {
      // 核心检查：展示的英文必须是输入原文里逐字存在的连续片段
      const loc = rcsLocate(article, en);
      if (!loc.found) {
        E(`${base}.en`, `片段 ${id || i + 1} 不是原文的连续片段（模型可能改写/精简/拼接了原文），请比对后手动改回原文`);
      } else if (!loc.exact) {
        E(`${base}.en`, `片段 ${id || i + 1} 与原文大小写或破折号不一致（可能是截取句中片段后伪装成完整句）。原文写法：「${loc.actual.slice(0, 60)}…」`);
      } else {
        if (loc.pos >= 0 && loc.pos < lastPos) W(`${base}.en`, `片段 ${id || i + 1} 在原文中的位置早于上一段，顺序可能乱了`);
        if (loc.pos >= 0) lastPos = loc.pos;
      }
    }

    const wc = rcsWordCount(en);
    if (en && (wc < 30 || wc > 75)) W(`${base}.en`, `片段 ${wc} 词，偏离 40-60 词的排版容量，手机端可能过挤或过空`);

    if (!String(seg.cn || '').trim()) E(`${base}.cn`, `片段 ${id || i + 1} 缺少译文`);

    const vocab = Array.isArray(seg.vocab) ? seg.vocab : [];
    if (!vocab.length) W(`${base}.vocab`, `片段 ${id || i + 1} 没有词汇`);
    if (vocab.length > 3) W(`${base}.vocab`, `片段 ${id || i + 1} 有 ${vocab.length} 个词，超过每卡 3 个的上限`);
    vocab.forEach((v, j) => {
      const vb = `${base}.vocab.${j}`;
      if (!v || typeof v !== 'object') return E(vb, '词条不是对象');
      const w = String(v.word || '').trim();
      if (!w) {
        E(`${vb}.word`, '词条缺少 word');
      } else if (en) {
        const m = rcsWordMatch(en, w);
        if (!m.found) E(`${vb}.word`, `「${w}」在本片段原文里找不到，无法高亮`);
        else if (!m.exact) W(`${vb}.word`, `词表写「${w}」，原文里是「${m.actual}」——卡片会高亮原文形式，确认这是你要的呈现`);
      }
      if (!String(v.cn || '').trim()) E(`${vb}.cn`, `「${w}」缺少中文释义`);
      if (!String(v.ipa || '').trim()) W(`${vb}.ipa`, `「${w}」缺少音标`);
    });

    // ---- 长难句 ----
    const s = seg.sentence;
    if (s && typeof s === 'object' && String(s.text || '').trim()) {
      const sb = `${base}.sentence`;
      const stext = String(s.text).trim();
      if (en) {
        const sloc = rcsLocate(en, stext);
        if (!sloc.found) E(`${sb}.text`, `片段 ${id || i + 1} 的长难句不是该段原句（模型可能编造或改写了句子）`);
        else if (!sloc.exact) E(`${sb}.text`, `长难句与原文大小写/破折号不一致。原文写法：「${sloc.actual.slice(0, 60)}…」`);
      }
      if (!String(s.main_clause || '').trim()) E(`${sb}.main_clause`, '长难句缺少主干');
      const chunks = Array.isArray(s.chunks) ? s.chunks : [];
      if (chunks.length < 2) E(`${sb}.chunks`, '长难句成分拆解少于 2 块，起不到拆句作用');
      if (chunks.length > 5) W(`${sb}.chunks`, `成分有 ${chunks.length} 块，超过 5 块一张卡放不下`);
      chunks.forEach((c, k) => {
        const cb = `${sb}.chunks.${k}`;
        if (!c || typeof c !== 'object') return E(cb, '成分不是对象');
        const ct = String(c.text || '').trim();
        if (!ct) {
          E(`${cb}.text`, '成分缺少文本');
        } else {
          const cloc = rcsLocate(stext, ct);
          if (!cloc.found) E(`${cb}.text`, `成分「${ct.slice(0, 24)}…」不是该长难句里的连续片段`);
          else if (!cloc.exact) E(`${cb}.text`, `成分「${ct.slice(0, 24)}…」与原句大小写/破折号不一致`);
        }
        if (!String(c.role || '').trim()) E(`${cb}.role`, '成分缺少语法角色');
      });
      // chunks 是线性切分：一条包住另一条会被读成「并列成分里混进一个句子」
      const cts = chunks.map((c) => (c && typeof c === 'object' ? rcsNormStrict(c.text || '') : ''));
      cts.forEach((a, x) => {
        if (!a) return;
        cts.forEach((b, y) => {
          if (y <= x || !b) return;
          if (a.includes(b) || b.includes(a)) {
            E(`${sb}.chunks.${y}.text`, `成分 ${x + 1} 与 ${y + 1} 有包含关系，长难句切分必须是平级不重叠的`);
          }
        });
      });
      const tip = String(s.translation_tip || '').trim();
      if (!tip) W(`${sb}.translation_tip`, '长难句缺少翻译提示');
      else if (tip.length > 110) W(`${sb}.translation_tip`, `翻译提示 ${tip.length} 字，超过一张卡的容量（≤110 字），排版会溢出`);
    }
  });

  // ---- 背景 / 输出任务 ----
  if (!String(data.background || '').trim()) W('background', '缺少背景知识');
  const task = data.task;
  if (!task || !String(task.prompt_cn || '').trim()) W('task.prompt_cn', '缺少输出任务（读者没有动手环节）');

  // ---- 三个教学装置（产品的差异化，都是可选字段，但给了就要给对）----
  const allEn = segments.map((s) => (s && s.en) || '').join(' ');

  (Array.isArray(data.confusables) ? data.confusables : []).forEach((c, i) => {
    const cb = `confusables.${i}`;
    if (!c || typeof c !== 'object') return E(cb, '易混词条目不是对象');
    const w = String(c.word || '').trim();
    if (!w) return E(`${cb}.word`, `第 ${i + 1} 组易混词缺少 word`);
    // 辨析的词必须真的出现在本文里，否则是脱离语境的词典搬运
    if (hasArticle && !rcsWordMatch(allEn, w).found) {
      W(`${cb}.word`, `易混词「${w}」在展示的片段里没出现，读者对不上号`);
    }
    const cw = String(c.confused_with || '').trim();
    if (!cw) E(`${cb}.confused_with`, `「${w}」没给出对照的易混词`);
    // 一词多义冒充易混词对：两侧是同一个词，读者看不出在辨析什么
    else if (rcsNormStrict(cw).toLowerCase() === rcsNormStrict(w).toLowerCase()) {
      E(`${cb}.confused_with`, `「${w}」的对照词是它自己——一词多义不是易混词对，该并进 vocab.note`);
    }
    if (!String(c.cn || '').trim()) E(`${cb}.cn`, `「${w}」缺少本文语境释义`);
    if (!String(c.confused_cn || '').trim()) E(`${cb}.confused_cn`, `「${w}」的对照词缺少释义`);
    const tell = String(c.how_to_tell || '').trim();
    if (!tell) E(`${cb}.how_to_tell`, `「${w}」没给分辨判据，这组辨析就白做了`);
    else if (tell.length < 15) W(`${cb}.how_to_tell`, `「${w}」的分辨判据只有 ${tell.length} 字，可能不够可操作`);
    else if (tell.length > 85) W(`${cb}.how_to_tell`, `「${w}」的分辨判据 ${tell.length} 字，超过卡片容量（≤85 字）`);
  });

  const hedging = data.hedging;
  if (hedging && typeof hedging === 'object') {
    const ladder = Array.isArray(hedging.ladder) ? hedging.ladder : [];
    if (ladder.length < 3) {
      E('hedging.ladder', `语气刻度只有 ${ladder.length} 档，排不出强弱对比（需要 4-6 档）`);
    } else if (ladder.length > 6) {
      W('hedging.ladder', `语气刻度有 ${ladder.length} 档，超过 6 档一张卡放不下`);
    }
    let prev = -Infinity;
    let ordered = true;
    const seenStrength = new Set();
    // 同一句话被拆成两档：从句不做断言，它是主句确信度的来源，不是并列的另一档
    const ens = ladder.map((r) => (r && typeof r === 'object' ? String(r.en || '').trim() : ''));
    ens.forEach((a, i) => {
      if (!a) return;
      ens.forEach((b, j) => {
        if (j <= i || !b) return;
        const A = rcsNormStrict(a).toLowerCase();
        const B = rcsNormStrict(b).toLowerCase();
        if (A.includes(B) || B.includes(A)) {
          E(`hedging.ladder.${j}.en`, `语气刻度第 ${i + 1} 档与第 ${j + 1} 档有包含关系（多半是同一句被拆成从句+主句），从句不构成独立一档`);
          return;
        }
        // 两档挨得极近（同一句的从句+主句）：从句不做断言，不构成独立一档
        segments.forEach((seg) => {
          const en = rcsNormStrict((seg && seg.en) || '').toLowerCase();
          if (!en) return;
          const pa = en.indexOf(A);
          const pb = en.indexOf(B);
          if (pa === -1 || pb === -1) return;
          const [s1, e1, s2] = pa < pb ? [pa, pa + A.length, pb] : [pb, pb + B.length, pa];
          const between = en.slice(e1, s2);
          // 隔着句号/分号/冒号的两档是各自独立的句子单位，属正常；
          // 中间只有逗号或空白才可疑——那多半是「条件从句 + 主句」被拆开了
          if (s1 >= 0 && between.length < 15 && !/[.;:?!]/.test(between)) {
            W(`hedging.ladder.${j}.en`, `第 ${i + 1} 档与第 ${j + 1} 档取自同一子句相邻的两半（中间只隔「${between.trim() || '空白'}」），若是「条件从句 + 主句」应合并为一档`);
          }
        });
      });
    });
    ladder.forEach((r, i) => {
      const rb = `hedging.ladder.${i}`;
      if (!r || typeof r !== 'object') return E(rb, '刻度条目不是对象');
      if (!String(r.en || '').trim()) E(`${rb}.en`, `第 ${i + 1} 档缺少英文表达`);
      const rcn = String(r.cn || '').trim();
      if (!rcn) E(`${rb}.cn`, `第 ${i + 1} 档缺少中文语气说明`);
      else if (rcn.length > 55) W(`${rb}.cn`, `第 ${i + 1} 档说明 ${rcn.length} 字，超过卡片容量（≤55 字）`);
      const who = String(r.whose || '').trim();
      if (!who) W(`${rb}.whose`, `第 ${i + 1} 档没标 whose，卡片会默认按「作者」渲染`);
      else if (!RCS_WHOSE_SET.has(who)) E(`${rb}.whose`, `第 ${i + 1} 档的 whose「${who}」不在四类里（作者/引述/反驳算子/非人称对冲），卡片渲染会退回默认`);
      const st = Number(r.strength);
      if (!Number.isFinite(st) || st < 1 || st > 5) E(`${rb}.strength`, `第 ${i + 1} 档的 strength「${r.strength}」不在 1-5`);
      else {
        if (st < prev) ordered = false;
        if (seenStrength.has(st)) E(`${rb}.strength`, `strength ${st} 出现了两次——一根梯子上不能有两档同强度，读者看不出先后`);
        seenStrength.add(st);
        prev = st;
      }
    });
    if (!ordered) E('hedging.ladder', '语气刻度没有按 strength 从弱到强排序，读者看不出阶梯');
    if (!String(hedging.intro_cn || '').trim()) W('hedging.intro_cn', '语气刻度缺少一句话导语');
  }

  const amap = data.argument_map;
  if (amap && typeof amap === 'object') {
    if (!String(amap.claim_cn || '').trim()) E('argument_map.claim_cn', '论证结构没写出作者最终要立的判断');
    const steps = Array.isArray(amap.steps) ? amap.steps : [];
    if (steps.length < 3) E('argument_map.steps', `论证结构只有 ${steps.length} 步，画不出推理链（需要 3-5 步）`);
    else if (steps.length > 5) W('argument_map.steps', `论证结构有 ${steps.length} 步，超过 5 步一张卡放不下`);
    const markers = steps.filter((x) => x && typeof x === 'object').map((x) => String(x.marker || '').trim());
    if (markers.length >= 3 && new Set(markers).size === 1) {
      E('argument_map.steps', `论证链每步都标「${markers[0]}」，那不是推理链而是罗列——marker 要标出各步的不同功能`);
    }
    steps.forEach((s, i) => {
      if (!s || typeof s !== 'object') return E(`argument_map.steps.${i}`, '论证步骤不是对象');
      if (!String(s.marker || '').trim()) E(`argument_map.steps.${i}.marker`, `第 ${i + 1} 步没标功能（让步/转折/因果/递进/结论）`);
      const stx = String(s.text_cn || '').trim();
      if (!stx) E(`argument_map.steps.${i}.text_cn`, `第 ${i + 1} 步没有内容`);
      else if (stx.length > 60) W(`argument_map.steps.${i}.text_cn`, `第 ${i + 1} 步 ${stx.length} 字，超过卡片容量（≤60 字）`);
    });
  }

  // ---- 题目 ----
  const questions = Array.isArray(data.questions) ? data.questions : [];
  if (!questions.length) W('questions', '没有练习题');
  const segById = {};
  segments.forEach((seg, i) => { if (seg && seg.id) segById[String(seg.id).trim()] = { seg, i }; });

  questions.forEach((q, i) => {
    const qb = `questions.${i}`;
    if (!q || typeof q !== 'object') return E(qb, '题目不是对象');
    if (!String(q.q || '').trim()) E(`${qb}.q`, `第 ${i + 1} 题缺少题干`);

    const opts = Array.isArray(q.options) ? q.options : [];
    if (opts.length !== 4) E(`${qb}.options`, `第 ${i + 1} 题有 ${opts.length} 个选项，必须是 4 个`);

    const seen = new Set();
    opts.forEach((o, j) => {
      const t = String(o || '').trim();
      if (!t) return E(`${qb}.options.${j}`, `第 ${i + 1} 题第 ${j + 1} 个选项为空`);
      // 去掉 "A. " 前缀后比对，防止四个选项里混进重复项
      const body = rcsNormStrict(t).replace(/^[A-D][.、)]\s*/i, '').toLowerCase();
      if (seen.has(body)) E(`${qb}.options.${j}`, `第 ${i + 1} 题有内容重复的选项：「${t.slice(0, 30)}」`);
      seen.add(body);
      if (rcsWordCount(t) > 18) W(`${qb}.options.${j}`, `第 ${i + 1} 题选项过长（${rcsWordCount(t)} 词），卡片会挤`);
    });

    const ans = String(q.answer || '').trim().toUpperCase();
    const letters = ['A', 'B', 'C', 'D'].slice(0, Math.max(opts.length, 1));
    if (!ans) E(`${qb}.answer`, `第 ${i + 1} 题缺少答案`);
    else if (!letters.includes(ans)) E(`${qb}.answer`, `第 ${i + 1} 题答案「${ans}」不是合法选项字母`);

    // ---- 解析质量：产品差异化的命脉，按 prompt.js 的解析规范逐条检查 ----
    const why = String(q.why_correct || '').trim();
    if (!why) {
      E(`${qb}.why_correct`, `第 ${i + 1} 题没有说明正确项为什么对`);
    } else {
      if (why.length < 60) W(`${qb}.why_correct`, `第 ${i + 1} 题的正确项说明只有 ${why.length} 字，装不下「复述引文 + 论证」两件事`);
      else if (why.length > 160) W(`${qb}.why_correct`, `第 ${i + 1} 题的正确项说明 ${why.length} 字，超过卡片容量（80-160 字）`);
      // 「根据原文可知」这类空话正是要挡的：解析必须落到具体引文上
      const hit = RCS_VAGUE.find((v) => why.includes(v));
      if (hit) W(`${qb}.why_correct`, `第 ${i + 1} 题的说明里有「${hit}」这类空话，应改成复述引文原意再论证`);
    }

    const ds = Array.isArray(q.distractors) ? q.distractors : [];
    if (!ds.length) {
      E(`${qb}.distractors`, `第 ${i + 1} 题没有逐项排错（distractors），干扰项错在哪没交代`);
    } else {
      const covered = new Set();
      ds.forEach((d, j) => {
        const db = `${qb}.distractors.${j}`;
        if (!d || typeof d !== 'object') return E(db, '排错条目不是对象');
        const letter = String(d.option || '').trim().toUpperCase();
        if (!letter) E(`${db}.option`, `第 ${i + 1} 题第 ${j + 1} 条排错没指明是哪个选项`);
        else if (letter === ans) E(`${db}.option`, `第 ${i + 1} 题把正确项 ${letter} 当成干扰项排错了`);
        else if (covered.has(letter)) E(`${db}.option`, `第 ${i + 1} 题的选项 ${letter} 被排错了两次`);
        else covered.add(letter);
        const trap = String(d.trap || '').trim();
        if (!trap) E(`${db}.trap`, `第 ${i + 1} 题选项 ${letter} 没标陷阱类型`);
        else if (!RCS_TRAP_SET.has(trap)) W(`${db}.trap`, `第 ${i + 1} 题选项 ${letter} 的陷阱类型「${trap}」不在约定的九类里`);
        const ww = String(d.why_wrong || '').trim();
        if (!ww) E(`${db}.why_wrong`, `第 ${i + 1} 题选项 ${letter} 没说明错在哪`);
        else if (ww.length < 20) W(`${db}.why_wrong`, `第 ${i + 1} 题选项 ${letter} 的排错只有 ${ww.length} 字，太薄`);
        else if (ww.length > 80) W(`${db}.why_wrong`, `第 ${i + 1} 题选项 ${letter} 的排错 ${ww.length} 字，超过卡片容量（30-80 字）`);
        else if (/^(与原文不符|原文没提|不符合原文|文中未提及)[。．.]?$/.test(ww)) {
          W(`${db}.why_wrong`, `第 ${i + 1} 题选项 ${letter} 的排错太笼统，要具体到它篡改了原文的哪个成分`);
        }
      });
      // 4 个选项应有 3 条排错，缺哪个点名
      if (opts.length > 1 && covered.size !== opts.length - 1) {
        const missing = ['A', 'B', 'C', 'D'].slice(0, opts.length).filter((L) => L !== ans && !covered.has(L));
        if (missing.length) E(`${qb}.distractors`, `第 ${i + 1} 题缺少选项 ${missing.join('/')} 的排错说明`);
      }
    }

    // 证据链：答案必须能落回某个片段的原文，且引文要有实质内容
    const ev = q.evidence;
    if (!ev || typeof ev !== 'object') {
      E(`${qb}.evidence`, `第 ${i + 1} 题没有原文依据（evidence），无法确认答案不是编的`);
    } else {
      const sid = String(ev.segment_id || '').trim();
      const quote = String(ev.quote || '').trim();
      if (!sid) E(`${qb}.evidence.segment_id`, `第 ${i + 1} 题的依据没有指明片段`);
      else if (!segById[sid]) E(`${qb}.evidence.segment_id`, `第 ${i + 1} 题指向不存在的片段「${sid}」`);

      if (!quote) {
        E(`${qb}.evidence.quote`, `第 ${i + 1} 题的依据没有引文`);
      } else {
        const qwc = rcsWordCount(quote);
        if (qwc < 5 || quote.length < 20) {
          E(`${qb}.evidence.quote`, `第 ${i + 1} 题的依据引文只有 ${qwc} 词「${quote}」，短到不构成依据（契约 8-35 词）`);
        } else if (qwc > 50) {
          E(`${qb}.evidence.quote`, `第 ${i + 1} 题的依据引文 ${qwc} 词，超过硬上限 50——再长就不是「定位句」而是整段了`);
        } else if (qwc < 8 || qwc > 35) {
          W(`${qb}.evidence.quote`, `第 ${i + 1} 题的依据引文 ${qwc} 词，偏离契约的 8-35 词`);
        }
        if (!rcsContentWords(quote).length) {
          E(`${qb}.evidence.quote`, `第 ${i + 1} 题的依据引文全是虚词，无法支撑答案`);
        }
        if (segById[sid]) {
          let qloc = rcsLocate(segById[sid].seg.en, quote);
          let actualQuote = quote;
          if (!qloc.found) {
            const stripped = quote.replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
            if (stripped && stripped !== quote) {
              const sloc = rcsLocate(segById[sid].seg.en, stripped);
              if (sloc.found) {
                qloc = sloc;
                actualQuote = stripped;
              }
            }
          }
          if (!qloc.found) {
            E(`${qb}.evidence.quote`, `第 ${i + 1} 题的依据引文在片段 ${sid} 里找不到（答案可能是编的）`);
          } else if (!rcsBoundaryOk(segById[sid].seg.en, qloc.pos, rcsNormStrict(actualQuote).length)) {
            E(`${qb}.evidence.quote`, `第 ${i + 1} 题的依据引文只匹配到单词内部，不是完整的原文片段`);
          } else if (!qloc.exact) {
            W(`${qb}.evidence.quote`, `第 ${i + 1} 题的引文与原文大小写/破折号不一致，原文写法：「${qloc.actual.slice(0, 40)}…」`);
          }
        }
      }
    }
  });

  // ---- 复习表 ----
  const review = Array.isArray(data.review) ? data.review : [];
  if (!review.length) W('review', '没有词汇复盘');
  if (review.length > 8) W('review', `复盘有 ${review.length} 个词，超过 8 个一张卡放不下`);
  review.forEach((v, i) => {
    if (!v || typeof v !== 'object') return E(`review.${i}`, '复习条目不是对象');
    if (!String(v.word || '').trim()) E(`review.${i}.word`, `第 ${i + 1} 个复习词缺少 word`);
    if (!String(v.cn || '').trim()) E(`review.${i}.cn`, `复习词「${v.word || i + 1}」缺少释义`);
  });

  return { errors, warns };
}

// 公开套图张数预估（与 render.js 的卡片序列保持一致）
// eslint-disable-next-line no-unused-vars
function rcsEstimatePublicCards(data, opts) {
  const segs = (Array.isArray(data.segments) ? data.segments : []).filter((s) => s && typeof s === 'object');
  const sentences = segs.filter((s) => s.sentence && typeof s.sentence === 'object' && String(s.sentence.text || '').trim()).length;
  const qs = (Array.isArray(data.questions) ? data.questions : []).filter((q) => q && typeof q === 'object').length;
  // 与 render.js 的 rcsConfusablesCards 打包规则保持一致（条目短则 3 组一卡）
  const cfList = (Array.isArray(data.confusables) ? data.confusables : []).filter((c) => c && c.word);
  const cfBulk = (c) => String(c.how_to_tell || '').length + String(c.cn || '').length + String(c.confused_cn || '').length;
  const cfPer = cfList.length === 3 && cfList.every((c) => cfBulk(c) <= 200) ? 3 : 2;
  const confusables = Math.ceil(cfList.length / cfPer);
  const hedging = data.hedging && Array.isArray(data.hedging.ladder) && data.hedging.ladder.length >= 3 ? 1 : 0;
  const amap = data.argument_map && Array.isArray(data.argument_map.steps) && data.argument_map.steps.length >= 3 ? 1 : 0;
  let finCard = 0;
  if (opts && opts.includeFinancialCard) {
    const rawTerms = Array.isArray(data.financial_terms) ? data.financial_terms : [];
    let finTerms = rawTerms;
    if (!finTerms.length && typeof rcsDetectFinancialTerms === 'function') {
      const allText = [data.title, data.title_cn, segs.map((s) => (s.en || '') + ' ' + (s.cn || '')).join(' ')].join(' ');
      finTerms = rcsDetectFinancialTerms(allText);
    }
    if (finTerms.length) finCard = 1;
  }
  return 1 /* cover */ + segs.length * 2 /* read + reveal */ + sentences
    + confusables + hedging + amap
    + 1 /* recall */ + (data.task && String(data.task.prompt_cn || '').trim() ? 1 : 0)
    + finCard + Math.ceil(qs / 2);
}
