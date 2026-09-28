// 术语一致性：把一份 deck 里所有「术语 → 释义」并置，让人快速比对。
//
// 由来：用真实研报跑生产时，引文类问题被程序全部拦住，但 3 处概念错误全靠人眼——
// 且三处都是「同一份 deck 内部自相矛盾」（background 把陡峭化定义成了熊陡、
// summary 把风险提示写成仓位表态、takeaway 把条件句教成基准情形）。
// 校验器判不了「这句金融解释对不对」，但判得了「这份稿子有没有自打嘴巴」。
//
// 这里只做**确定性**的部分：
//   - 结构化字段里同一术语被定义多次且文本不同 → error（这是硬冲突，无歧义）
//   - 散文字段里用「X：Y」「X 是 Y」形式重新解释了某术语 → 并置出来供人核对
// 不做字符串相似度判「异词同义」：中文改写下相似度极低（实测 Jaccard≈0.17），
// 阈值调到能抓住就会淹没在噪音里。语义矛盾交给 app.js 的「一致性复查」（LLM + 引文验证）。

// 归一化：比对术语时忽略大小写、空白与全半角差异
function rcsTermKey(s) {
  return String(s ?? '').toLowerCase()
    .replace(/[\s 　]/g, '')
    .replace(/[（）]/g, (m) => (m === '（' ? '(' : ')'))
    .trim();
}

// 释义文本归一化：只用于判「是不是同一段话」，不做模糊匹配
function rcsDefKey(s) {
  return String(s ?? '').replace(/[\s 　]/g, '').trim();
}

// ---------- 结构化定义（术语 → 释义，位置明确，无歧义）----------

function rcsCollectDefs(data) {
  const defs = [];
  const push = (term, def, path, kind) => {
    const t = String(term ?? '').trim();
    const d = String(def ?? '').trim();
    if (t && d) defs.push({ term: t, def: d, path, kind });
  };

  (Array.isArray(data.confusables) ? data.confusables : []).forEach((c, i) => {
    if (!c || typeof c !== 'object') return;
    push(c.word, c.cn, `confusables.${i}.cn`, '易混词');
    push(c.confused_with, c.confused_cn, `confusables.${i}.confused_cn`, '易混词·对照');
  });

  (Array.isArray(data.segments) ? data.segments : []).forEach((s, i) => {
    if (!s || typeof s !== 'object') return;
    (Array.isArray(s.vocab) ? s.vocab : []).forEach((v, j) => {
      if (v && typeof v === 'object') push(v.word, v.cn, `segments.${i}.vocab.${j}.cn`, '词汇');
    });
  });

  (Array.isArray(data.review) ? data.review : []).forEach((v, i) => {
    if (v && typeof v === 'object') push(v.word, v.cn, `review.${i}.cn`, '复盘');
  });

  const ladder = data.hedging && Array.isArray(data.hedging.ladder) ? data.hedging.ladder : [];
  ladder.forEach((r, i) => {
    if (r && typeof r === 'object') push(r.en, r.cn, `hedging.ladder.${i}.cn`, '语气');
  });

  return defs;
}

// ---------- 散文里的「就地解释」----------
// 只认两种明确句式，宁可漏也不要噪音：
//   X：Y      （冒号式，最常见）
//   X 是 Y     （判断句，X 必须含英文或是已知术语）
const RCS_PROSE_FIELDS = [
  ['background', '背景'],
  ['summary_cn', '概览'],
];

function rcsProseDefs(data) {
  const out = [];
  RCS_PROSE_FIELDS.forEach(([key, label]) => {
    const text = String(data[key] ?? '');
    if (!text.trim()) return;
    // 冒号式：句首（或上一句结束后）到冒号之间是术语
    const re = /(?:^|[。；！？\n])\s*([^。；！？\n：:]{2,24})[：:]\s*([^。；\n]{4,140})/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      out.push({ term: m[1].trim(), def: m[2].trim(), path: key, kind: label });
    }
    // 判断句：「refunding 不是退款，是财政部季度发债安排」
    const re2 = /(?:^|[。；！？\n])\s*([A-Za-z][A-Za-z0-9\s/-]{1,24}?)\s*(?:不是[^，。；]{1,12}[，,])?\s*是\s*([^。；\n]{4,140})/g;
    while ((m = re2.exec(text)) !== null) {
      out.push({ term: m[1].trim(), def: m[2].trim(), path: key, kind: label });
    }
  });
  return out;
}

// ---------- 主入口 ----------
// 返回 { entries, errors, notes }
//   entries: [{ term, defs:[{def,path,kind}] }]  — 面板用，按「多处定义」优先排序
//   errors:  硬冲突（同一术语在结构化字段里被定义成两段不同的话）
//   notes:   需要人核对的并置（散文里重新解释了某个已定义术语）
// eslint-disable-next-line no-unused-vars
function rcsBuildGlossary(data) {
  if (!data || typeof data !== 'object') return { entries: [], errors: [], notes: [] };

  const structured = rcsCollectDefs(data);
  const prose = rcsProseDefs(data);

  // 按归一化术语聚合
  const byTerm = new Map();
  const add = (d, isProse) => {
    const k = rcsTermKey(d.term);
    if (!k) return;
    if (!byTerm.has(k)) byTerm.set(k, { term: d.term, defs: [] });
    byTerm.get(k).defs.push({ def: d.def, path: d.path, kind: d.kind, prose: !!isProse });
  };
  structured.forEach((d) => add(d, false));
  prose.forEach((d) => add(d, true));

  const errors = [];
  const notes = [];

  byTerm.forEach((rec) => {
    const struct = rec.defs.filter((d) => !d.prose);
    const inProse = rec.defs.filter((d) => d.prose);

    // 硬冲突只认「同一类里重复定义」——例如两条词汇卡都定义了同一个词却说法不同。
    // 跨类重复（词汇卡 + 复盘卡 + 易混词卡）是设计如此：复盘本就是精简复述，
    // 把它算成错误会在干净稿子上刷出一堆噪音，反而让人不看检查报告。
    // 跨类的比对交给下面的术语对照表（并置 + 高亮）与人工确认那一项。
    const byKind = new Map();
    struct.forEach((d) => {
      if (!byKind.has(d.kind)) byKind.set(d.kind, []);
      byKind.get(d.kind).push(d);
    });
    byKind.forEach((list, kind) => {
      const uniq = [...new Set(list.map((d) => rcsDefKey(d.def)))];
      if (uniq.length > 1) {
        errors.push({
          path: list[1].path,
          msg: `术语「${rec.term}」在${kind}里被定义了 ${list.length} 次且说法不同，同一类里只能留一条`,
        });
      }
    });

    // 需人核对：散文里又解释了一遍已在别处定义的术语
    if (inProse.length && struct.length) {
      notes.push({
        term: rec.term,
        path: inProse[0].path,
        msg: `「${rec.term}」在${inProse[0].kind}里又解释了一遍，与${struct[0].kind}卡的说法比对一下`,
      });
    }
    // 散文里同一术语解释了两次
    if (inProse.length > 1) {
      const uniqProse = [...new Set(inProse.map((d) => rcsDefKey(d.def)))];
      if (uniqProse.length > 1) {
        notes.push({
          term: rec.term,
          path: inProse[1].path,
          msg: `「${rec.term}」在散文里被解释了两次，说法不同`,
        });
      }
    }
  });

  // 面板排序：多处定义的排前面，其余按术语长度（长的通常是短语术语，更值得核对）
  const entries = [...byTerm.values()]
    .sort((a, b) => (b.defs.length - a.defs.length) || (b.term.length - a.term.length));

  return { entries, errors, notes };
}

// ---------- LLM 一致性复查的引文验证 ----------
// 模型只负责提出矛盾，程序负责核对它引的两段话在 deck 里真实存在。
// 对不上的发现直接丢弃——这是防幻觉的关键，没有它这层就不能信。
// eslint-disable-next-line no-unused-vars
function rcsVerifyContradiction(data, finding) {
  const hay = JSON.stringify(data).replace(/\s+/g, '');
  const ok = (q) => {
    const t = String(q ?? '').replace(/\s+/g, '');
    // 太短的「引文」无法定位，视为未验证
    return t.length >= 8 && hay.includes(t);
  };
  return ok(finding && finding.quote_a) && ok(finding && finding.quote_b);
}
