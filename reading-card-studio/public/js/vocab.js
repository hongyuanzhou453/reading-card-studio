// 原生生词本与即时划词查词引擎 (In-Context Word Popover & Vocab Ledger)
// 纯原生 JavaScript，零 npm 依赖，离线可用。

// ---------- 1. 词形归一化与词干还原 (Stemming / Lemmatization) ----------

function rcsNormalizeWord(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .trim()
    .replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, '')
    .trim();
}

const RCS_IRREGULAR_STEMS = {
  indices: 'index',
  crises: 'crisis',
  theses: 'thesis',
  analyses: 'analysis',
  hypotheses: 'hypothesis',
  phenomena: 'phenomenon',
  criteria: 'criterion',
  data: 'datum',
  axes: 'axis',
  matrices: 'matrix',
};

function rcsStemWord(word) {
  const norm = rcsNormalizeWord(word);
  const w = norm.toLowerCase();
  if (!w || w.length <= 3) return w;

  if (RCS_IRREGULAR_STEMS[w]) return RCS_IRREGULAR_STEMS[w];

  // 1. 副词
  if (w.endsWith('ically') && w.length > 6) {
    return w.slice(0, -4); // dramatically -> dramatic
  }
  if (w.endsWith('ily') && w.length > 4) {
    return w.slice(0, -3) + 'y';
  }
  if (w.endsWith('ly') && w.length > 4) {
    return w.slice(0, -2);
  }

  // 2. 复数/第三人称单数
  if (w.endsWith('ies') && w.length > 4) return w.slice(0, -3) + 'y';
  if (w.endsWith('es') && (w.endsWith('shes') || w.endsWith('ches') || w.endsWith('sses') || w.endsWith('xes'))) {
    return w.slice(0, -2);
  }
  if (w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us') && !w.endsWith('is')) {
    return w.slice(0, -1);
  }

  // 3. 过去式/分词 -ed
  if (w.endsWith('ied') && w.length > 4) return w.slice(0, -3) + 'y';
  if (w.endsWith('ed') && w.length > 4) {
    const b = w.slice(0, -2);
    // stopped -> stop
    if (b.length >= 3 && b[b.length - 1] === b[b.length - 2]) {
      return b.slice(0, -1);
    }
    if (typeof RCS_BUILTIN_LEXICON !== 'undefined') {
      if (RCS_BUILTIN_LEXICON[b]) return b;
      if (RCS_BUILTIN_LEXICON[b + 'e']) return b + 'e';
    }
    // 辅音群结尾如 yield, adapt, accept, confirm -> 不加 e
    if (/[bcdfghjklmnpqrstvwxyz]{2}$/.test(b)) return b;
    // 弱读尾音如 et, er, en, el, or -> 不加 e (e.g. targeted, buffered)
    if (/(?:et|er|en|el|or|ow|ay|ey|oy)$/.test(b)) return b;
    // 元音+单辅音结尾如 moderated, calibrated -> 加 e
    if (/[aeiou][bcdfghjklmnpqrstvwxyz]$/.test(b)) return b + 'e';
    return b;
  }

  // 4. 现在分词 -ing
  if (w.endsWith('ing') && w.length > 5) {
    const b = w.slice(0, -3);
    if (b.length >= 3 && b[b.length - 1] === b[b.length - 2]) {
      return b.slice(0, -1);
    }
    if (typeof RCS_BUILTIN_LEXICON !== 'undefined') {
      if (RCS_BUILTIN_LEXICON[b]) return b;
      if (RCS_BUILTIN_LEXICON[b + 'e']) return b + 'e';
    }
    // 弱读结尾如 plummet, taper, flatten, steer, follow -> 直接返回
    if (/(?:et|er|en|el|or|ow|ay|ey|oy)$/.test(b)) return b;
    if (/[bcdfghjklmnpqrstvwxyz]{2}$/.test(b)) return b;
    if (/[aeiou][bcdfghjklmnpqrstvwxyz]$/.test(b)) return b + 'e';
    return b;
  }

  return w;
}

// ---------- 2. 内置高频学术与金融外刊精选核心词典 ----------
// 覆盖考研英语、雅思托福、投行研报、FT/WSJ 专栏高频核心词

const RCS_BUILTIN_LEXICON = {
  hedging: { ipa: 'ˈhedʒɪŋ', pos: 'n.', cn: '审慎语气；对冲防范', ctx: '语篇中指作者使用非绝对化措辞以规避断言风险' },
  hedge: { ipa: 'hedʒ', pos: 'v./n.', cn: '防范；对冲；审慎保留', ctx: '避免承担绝对化陈述的责任' },
  taper: { ipa: 'ˈteɪpə(r)', pos: 'v./n.', cn: '逐步收窄；放缓购债规模', ctx: '央行放缓资产购买速度，区别于直接加息' },
  tapering: { ipa: 'ˈteɪpərɪŋ', pos: 'n.', cn: '逐步缩减（QE）', ctx: '缩减资产购买规模的过渡进程' },
  steepening: { ipa: 'ˈstiːpənɪŋ', pos: 'n.', cn: '收益率曲线陡峭化', ctx: '长端利率与短端利率利差扩大的走势' },
  steepen: { ipa: 'ˈstiːp(ə)n', pos: 'v.', cn: '（利差）扩大；变得陡峭', ctx: '收益率利差拉大' },
  flattening: { ipa: 'ˈflætnɪŋ', pos: 'n.', cn: '收益率曲线平坦化', ctx: '长短期利差收窄的走势' },
  moderate: { ipa: 'ˈmɒdərət', pos: 'v./adj.', cn: '放缓；适度的；温和的', ctx: '增长动能减速但未进入衰退' },
  moderated: { ipa: 'ˈmɒdəreɪtɪd', pos: 'v.', cn: '有所放缓；适度收缩', ctx: '指标增速从高位平稳回落' },
  moderation: { ipa: 'ˌmɒdəˈreɪʃn', pos: 'n.', cn: '放缓；适度；缓和', ctx: '经济扩张节奏减速' },
  hawkish: { ipa: 'ˈhɔːkɪʃ', pos: 'adj.', cn: '鹰派的；主张紧缩防通胀的', ctx: '倾向于收紧货币政策、抑制过热' },
  dovish: { ipa: 'ˈdʌvɪʃ', pos: 'adj.', cn: '鸽派的；主张宽松稳增长的', ctx: '倾向于降息以刺激经济和就业' },
  overhang: { ipa: 'ˈəʊvəhæŋ', pos: 'n.', cn: '悬顶隐患；存量压力', ctx: '未出清的遗留库存、债务或供给压力' },
  overweight: { ipa: 'ˌəʊvəˈweɪt', pos: 'v./adj.', cn: '增持；高配', ctx: '对特定资产或行业给予高于基准的配置比例' },
  restraint: { ipa: 'rɪˈstreɪnt', pos: 'n.', cn: '克制；自我节制', ctx: '基于主观意志的审慎与自律' },
  constraint: { ipa: 'kənˈstreɪnt', pos: 'n.', cn: '约束；客观限制', ctx: '受到外部资金、法律或物理条件的强制性制约' },
  disinflation: { ipa: 'ˌdɪsɪnˈfleɪʃn', pos: 'n.', cn: '通胀放缓；通胀降温', ctx: '物价涨幅缩小，仍高于零，并非通缩(deflation)' },
  deflation: { ipa: 'dɪˈfleɪʃn', pos: 'n.', cn: '通货紧缩', ctx: '物价总水平出现持续绝对下跌' },
  substantiate: { ipa: 'səbˈstænʃieɪt', pos: 'v.', cn: '证实；提供充分证据支持', ctx: '用数据和事实佐证核心假设' },
  corroborate: { ipa: 'kəˈrɒbəreɪt', pos: 'v.', cn: '确证；交叉佐证', ctx: '来自多方独立信号的相互确认' },
  exacerbate: { ipa: 'ɪɡˈzæsəbeɪt', pos: 'v.', cn: '加剧；使恶化', ctx: '使既有矛盾或下行压力雪上加霜' },
  calibrate: { ipa: 'ˈkælɪbreɪt', pos: 'v.', cn: '精准校准；审慎微调', ctx: '政策制定者根据最新数据精细修正参数' },
  mitigate: { ipa: 'ˈmɪtɪɡeɪt', pos: 'v.', cn: '缓和；减轻风险', ctx: '降低负面冲击的剧烈程度' },
  scrutinize: { ipa: 'ˈskruːtənaɪz', pos: 'v.', cn: '细致审视；严密检视', ctx: '以挑剔眼光核验论据有效性' },
  resilient: { ipa: 'rɪˈzɪliənt', pos: 'adj.', cn: '具韧性的；抗冲击的', ctx: '遭遇外部冲击后依然维持稳固' },
  transient: { ipa: 'ˈtrænziənt', pos: 'adj.', cn: '短暂的；过度的', ctx: '预期很快自然消退，无需过度政策干预' },
  transitory: { ipa: 'ˈtrænzətəri', pos: 'adj.', cn: '暂时的；阶段性的', ctx: '临时性供给瓶颈造成的扰动' },
  persistent: { ipa: 'pəˈsɪstənt', pos: 'adj.', cn: '顽固的；持续黏性的', ctx: '短期难以自然消解的结构性压力' },
  precautionary: { ipa: 'prɪˈkɔːʃənri', pos: 'adj.', cn: '预防性的；防患未然的', ctx: '为抵御尾部风险而提前采取的预防动作' },
  contingent: { ipa: 'kənˈtɪndʒənt', pos: 'adj.', cn: '视条件而定的；附带条件的', ctx: '其落地与否取决于特定前置数据' },
  plausible: { ipa: 'ˈplɔːzəbl', pos: 'adj.', cn: '看似合理的；有解释力的', ctx: '逻辑上讲得通但尚未被最终证实的假说' },
  unprecedented: { ipa: 'ʌnˈpresɪdentɪd', pos: 'adj.', cn: '史无前例的；空前的', ctx: '历史回溯中从未出现过的极端情形' },
  stringent: { ipa: 'ˈstrɪndʒənt', pos: 'adj.', cn: '严格的；紧缩的', ctx: '标准极为严苛的信贷或监管条件' },
  elusive: { ipa: 'ɪˈluːsɪv', pos: 'adj.', cn: '难以捉摸的；难以企及的', ctx: '目标（如软着陆）难以稳定达成' },
  moratorium: { ipa: 'ˌmɒrəˈtɔːriəm', pos: 'n.', cn: '暂停；延期履行令', ctx: '官方宣布暂停某一政策或债务支付' },
  incumbent: { ipa: 'ɪnˈkʌmbənt', pos: 'n./adj.', cn: '既得利益者；在位者；现任的', ctx: '占据优势地位的既有龙头机构' },
  abstention: { ipa: 'æbˈstenʃn', pos: 'n.', cn: '弃权；不干预；戒除', ctx: '主动放弃行动或政策干预' },
  subsidize: { ipa: 'ˈsʌbsɪdaɪz', pos: 'v.', cn: '给予补贴；资助', ctx: '政府动用财政资金补贴特定产业' },
  viable: { ipa: 'ˈvaɪəbl', pos: 'adj.', cn: '可持续发展的；切实可行的', ctx: '具备自我造血并长期生存的能力' },
  bandwidth: { ipa: 'ˈbændwɪdθ', pos: 'n.', cn: '精力；心智带宽；处理能力', ctx: '团队或个人同时兼顾新事务的脑力余裕' },
  frictionless: { ipa: 'ˈfrɪkʃənləs', pos: 'adj.', cn: '无摩擦的；理想化的', ctx: '教科书式、无任何现实交易阻力的假想市场' },
  rebuttal: { ipa: 'rɪˈbʌtl', pos: 'n.', cn: '反驳；抗辩', ctx: '针对对立论点的逻辑反击' },
  caricature: { ipa: 'ˈkærɪkətʃʊə(r)', pos: 'n./v.', cn: '夸张讽刺；歪曲描绘', ctx: '把对方论点极化、简单化并加以批判' },
  unilateral: { ipa: 'ˌjuːnɪˈlætrəl', pos: 'adj.', cn: '单方面的；单边的', ctx: '未与其他博弈方协同的独立决策' },
  empirical: { ipa: 'ɪmˈpɪrɪkl', pos: 'adj.', cn: '实证的；基于经验数据的', ctx: '依赖历史观测与统计检验而非纯理论推导' },
  speculative: { ipa: 'ˈspekjələtɪv', pos: 'adj.', cn: '投机性的；推测性的', ctx: '缺乏坚实基本面支撑的高风险押注' },
  preliminary: { ipa: 'prɪˈlɪmɪnri', pos: 'adj.', cn: '初步的；预备性的', ctx: '未来可能随着更多数据出炉而被修正' },
  delineate: { ipa: 'dɪˈlɪnieɪt', pos: 'v.', cn: '勾勒；界定边界', ctx: '清晰明确各方职责或情景划分' },
  correlate: { ipa: 'ˈkɒrəleɪt', pos: 'v.', cn: '相互关联；互为参照', ctx: '两组变量之间存在统计伴生关系' },
  trajectory: { ipa: 'trəˈdʒektəri', pos: 'n.', cn: '轨道；发展路径', ctx: '中长期宏观变量运行的方向与斜率' },
  threshold: { ipa: 'ˈθreʃhəʊld', pos: 'n.', cn: '门槛；触发阈值', ctx: '引发政策转向或机制突变的关键临界点' },
  bottleneck: { ipa: 'ˈbɒtlnek', pos: 'n.', cn: '瓶颈；制约通道', ctx: '限制整体运转节奏的局部狭窄环节' },
  benchmark: { ipa: 'ˈbentʃmɑːk', pos: 'n.', cn: '基准；参照坐标', ctx: '衡量超额表现或偏离度的锚定标准' },
  disparity: { ipa: 'dɪˈspærəti', pos: 'n.', cn: '落差；不均等', ctx: '群体或数据之间显著拉开的鸿沟' },
  divergence: { ipa: 'daɪˈvɜːdʒəns', pos: 'n.', cn: '分化；走势分道扬镳', ctx: '原本同步的指标朝不同方向演变' },
  consensus: { ipa: 'kənˈsensəs', pos: 'n.', cn: '市场共识；主流预期', ctx: '主流分析师一致性预测中枢' },
  reiterate: { ipa: 'riˈɪtəreɪt', pos: 'v.', cn: '重申；再次强调', ctx: '政策制定者再次重申既有既定立场' },
  underscore: { ipa: 'ˌʌndəˈskɔː(r)', pos: 'v.', cn: '强调；凸显重要性', ctx: '借由数据表现强化某一核心警示' },
  dampen: { ipa: 'ˈdæmpən', pos: 'v.', cn: '压制；抑制热情', ctx: '给过热预期或通胀动能浇冷水' },
  curtail: { ipa: 'kɜːˈteɪl', pos: 'v.', cn: '削减；缩短；压缩', ctx: '主动限制支出或减少业务规模' },
  hamper: { ipa: 'ˈhæmpə(r)', pos: 'v.', cn: '阻碍；束缚发展', ctx: '外部负向扰动延缓复苏步伐' },
  bolster: { ipa: 'ˈbəʊlstə(r)', pos: 'v.', cn: '提振；巩固支持', ctx: '政策托底为市场情绪注入强心剂' },
  undermine: { ipa: 'ˌʌndəˈmaɪn', pos: 'v.', cn: '削弱；暗中破坏基础', ctx: '持续暗流潜移默化地侵蚀根基' },
  precarious: { ipa: 'prɪˈkeəriəs', pos: 'adj.', cn: '岌岌可危的；不稳定的', ctx: '平衡极为脆弱、稍有风吹草动即失衡' },
  buoyant: { ipa: 'ˈbɔɪənt', pos: 'adj.', cn: '繁荣向上的；有浮力的', ctx: '市场情绪热烈、需求充沛' },
  sluggish: { ipa: 'ˈslʌɡɪʃ', pos: 'adj.', cn: '疲软的；停滞迟缓的', ctx: '增长动能微弱、复苏乏力' },
  stringency: { ipa: 'ˈstrɪndʒənsi', pos: 'n.', cn: '紧缩度；严格程度', ctx: '流动性或信用条件的紧缩水准' },
  prudent: { ipa: 'ˈpruːdnt', pos: 'adj.', cn: '审慎的；精明的', ctx: '充分考虑不确定性后的稳妥举措' },
  tenuous: { ipa: 'ˈtenjuəs', pos: 'adj.', cn: '脆弱单薄的；站不住脚的', ctx: '论据支撑力薄弱、经不起推敲' },
  formidable: { ipa: 'ˈfɔːmɪdəbl', pos: 'adj.', cn: '严峻艰巨的；令人敬畏的', ctx: '需要付出极大代价方能攻克的阻力' },
  profound: { ipa: 'prəˈfaʊnd', pos: 'adj.', cn: '深远的；剧烈的', ctx: '结构性巨变对长期格局的深远重塑' },
  drastic: { ipa: 'ˈdræstɪk', pos: 'adj.', cn: '剧烈的；急剧猛烈的', ctx: '大开大合、幅度巨大的调整' },
  subtle: { ipa: 'ˈsʌtl', pos: 'adj.', cn: '微妙的；不易察觉的', ctx: '官方公报措辞中细微但关键的微调' },
  pivotal: { ipa: 'ˈpɪvətl', pos: 'adj.', cn: '关键中枢的；决定性的', ctx: '左右全局走向的战略转折点' },
  imperative: { ipa: 'ɪmˈperətɪv', pos: 'adj./n.', cn: '当务之急；紧迫必要的', ctx: '不可拖延的必然任务' },
  tailwind: { ipa: 'ˈteɪlwɪnd', pos: 'n.', cn: '顺风；有利因素；利好支撑', ctx: '对经济增长或企业盈利产生积极助推的宏观外力' },
  headwind: { ipa: 'ˈhedwɪnd', pos: 'n.', cn: '逆风；阻力；外部抑制', ctx: '对增长形成压制的外部宏观困难' },
  plummet: { ipa: 'ˈplʌmɪt', pos: 'v.', cn: '急剧下坠；断崖式暴跌', ctx: '资产价格或指标快速跳水' },
  stagnate: { ipa: 'stæɡˈneɪt', pos: 'v.', cn: '停滞不前；陷入不景气', ctx: '经济活力长期缺乏增长动能' },
  retaliate: { ipa: 'rɪˈtælieɪt', pos: 'v.', cn: '报复；采取反制措施', ctx: '在关税与经贸博弈中进行对等反制' },
  // --- 投行研报与商业金融专精核心词库 (Research Report & Finance Corpus) ---
  rerating: { ipa: 'riːˈreɪtɪŋ', pos: 'n.', cn: '估值重估；评级上调', ctx: '市场对企业增长空间或质地预期发生根本性好转而提升估值倍数' },
  derating: { ipa: 'diːˈreɪtɪŋ', pos: 'n.', cn: '估值压缩；杀估值', ctx: '市场调低企业前景预期导致的估值倍数回落' },
  capex: { ipa: 'ˈkæpeks', pos: 'n.', cn: '资本支出 (Capital Expenditure)', ctx: '企业购置厂房、设备、算力芯片等固定资产的长期投资' },
  opex: { ipa: 'ˈɒpeks', pos: 'n.', cn: '运营支出 (Operating Expense)', ctx: '企业日常经营维持所必需的人员、租金、研发等期间费用' },
  guidance: { ipa: 'ˈɡaɪdns', pos: 'n.', cn: '业绩指引；前瞻展望', ctx: '管理层在财报电话会中对未来季度收入、利润等指标的官方预测' },
  underweight: { ipa: 'ˌʌndəˈweɪt', pos: 'v./adj.', cn: '低配；减持评级', ctx: '建议对该资产或股票的配置权重低于基准指数' },
  outperform: { ipa: 'ˌaʊtpəˈfɔːm', pos: 'v.', cn: '跑赢大盘；优于同行', ctx: '预期收益率将超越行业基准或指数表现' },
  underperform: { ipa: 'ˌʌndəpəˈfɔːm', pos: 'v.', cn: '跑输大盘；劣于同行', ctx: '预期收益率将滞后于行业基准或指数' },
  catalyst: { ipa: 'ˈkætəlɪst', pos: 'n.', cn: '催化剂；事件触发因素', ctx: '预期能刺激股价发生剧烈重估的新品发布、财报超预期或政策催化' },
  inflection: { ipa: 'ɪnˈflekʃn', pos: 'n.', cn: '拐点；转折临界点', ctx: '增长轨迹或盈利动能发生实质性反转的关键时期' },
  inflect: { ipa: 'ɪnˈflekt', pos: 'v.', cn: '发生拐点；迎来反转', ctx: '关键经营指标从下滑转向回升或反向发展' },
  deleveraging: { ipa: 'diːˈlevərɪdʒɪŋ', pos: 'n.', cn: '去杠杆；偿债降负债', ctx: '企业或宏观经济削减债务负担、修复资产负债表' },
  compression: { ipa: 'kəmˈpreʃn', pos: 'n.', cn: '压缩；估值收缩', ctx: '外部利率上行或竞争加剧迫使市盈率倍数承压下行' },
  expansion: { ipa: 'ɪkˈspænʃn', pos: 'n.', cn: '扩张；估值倍数抬升', ctx: '商业模式升级或降息周期引发的估值倍数与利润双击' },
  trough: { ipa: 'trɒf', pos: 'n./v.', cn: '谷底；触底', ctx: '产业周期或单季度盈利指标见底' },
  upside: { ipa: 'ˈʌpsaɪd', pos: 'n.', cn: '上行空间；潜在增幅', ctx: '当前股价相较于目标价（PT）的潜在溢价比例' },
  downside: { ipa: 'ˈdaʊnsaɪd', pos: 'n.', cn: '下行风险；潜在跌幅', ctx: '悲观情景或熊市目标价所暗示的资产回撤空间' },
  traction: { ipa: 'ˈtrækʃn', pos: 'n.', cn: '市场势头；商业化渗透力', ctx: '新业务或 AI 应用在客户群体中获得真实签单与留存' },
  flywheel: { ipa: 'ˈflaɪwiːl', pos: 'n.', cn: '飞轮效应；正向自驱网络', ctx: '各业务模块相互强化形成自我加速的内生壁垒' },
  cannibalize: { ipa: 'ˈkænɪbəlaɪz', pos: 'v.', cn: '侵蚀；自我蚕食', ctx: '新推出的低价或换代产品削弱老产品的销售与利润' },
  cannibalization: { ipa: 'ˌkænɪbəlaɪˈzeɪʃn', pos: 'n.', cn: '同门蚕食；业务相撞', ctx: '内部新品对存量成熟业务市场份额的内部转移' },
  monetize: { ipa: 'ˈmʌnɪtaɪz', pos: 'v.', cn: '商业化变现；盈利落地', ctx: '将技术、流量或活跃用户转化为实际现金流' },
  monetization: { ipa: 'ˌmʌnɪtaɪˈzeɪʃn', pos: 'n.', cn: '商业化；变现模式', ctx: '把产品价值转换为经常性收入的路径机制' },
  headcount: { ipa: 'ˈhedkaʊnt', pos: 'n.', cn: '员工总数；编制规模', ctx: '企业用工规模及薪酬等刚性开支的考核维度' },
  accretive: { ipa: 'əˈkriːtɪv', pos: 'adj.', cn: '增厚收益的；增厚 EPS 的', ctx: '兼并收购或新项目投资能够直接提升每股收益' },
  dilutive: { ipa: 'daɪˈluːtɪv', pos: 'adj.', cn: '摊薄收益的；稀释的', ctx: '增发股票或交易导致每股收益指标被摊薄降低' },
  pipeline: { ipa: 'ˈpaɪplaɪn', pos: 'n.', cn: '产品管线；项目储备池', ctx: '医药研发各阶段候选药物或企业在手推进的储备订单' },
  stagflation: { ipa: 'stæɡˈfleɪʃn', pos: 'n.', cn: '滞胀', ctx: '经济停滞（高失业与低增长）与高通胀并存的宏观困局' },
  decoupling: { ipa: 'diːˈkʌplɪŋ', pos: 'n.', cn: '脱钩；相关性弱化', ctx: '两个原本高度绑定的市场或经济体走势分道扬镳' },
  rebalancing: { ipa: 'riːˈbælənsɪŋ', pos: 'n.', cn: '再平衡；仓位结构调仓', ctx: '机构基于既定权重定期调仓以维持风险收益比' },
  drawdown: { ipa: 'ˈdrɔːdaʊn', pos: 'n.', cn: '回撤；净值跌幅', ctx: '资产价格从历史峰值跌落至谷底的幅度' },
  headroom: { ipa: 'ˈhedruːm', pos: 'n.', cn: '余裕空间；缓冲余量', ctx: '距离负债上限或监管警戒线之间的安全缓冲距离' },
  visibility: { ipa: 'ˌvɪzəˈbɪləti', pos: 'n.', cn: '能见度；确定性', ctx: '管理层或分析师对中长期在手订单与收入的可预测程度' },

  // --- 机构研报宏观对比与卖方投研专精核心词汇 ---
  divergence: { ipa: 'daɪˈvɜːdʒəns', pos: 'n.', cn: '分歧；走势背离', ctx: '研报中指两家机构在评级、目标价或核心商业假设上的对立分化' },
  dispersion: { ipa: 'dɪˈspɜːʃn', pos: 'n.', cn: '离散度；预期离散', ctx: '市场分析师预测值（如每股收益或营收）的离散差异程度' },
  outperform: { ipa: 'ˌaʊtpəˈfɔːm', pos: 'v.', cn: '跑赢大市；超额收益', ctx: '券商评级术语，预计个股表现将超越行业基准或大盘' },
  underperform: { ipa: 'ˌʌndəpəˈfɔːm', pos: 'v.', cn: '跑输大市；落后基准', ctx: '券商评级术语，预计个股走势将弱于行业平均表现' },
  rerating: { ipa: 'riːˈreɪtɪŋ', pos: 'n.', cn: '估值重估；倍数扩张', ctx: '因基本面拐点或护城河拓宽，市场给予更高的市盈率或估值倍数' },
  derating: { ipa: 'diːˈreɪtɪŋ', pos: 'n.', cn: '估值下修；倍数压缩', ctx: '因行业增速放缓或竞争恶化，市场压缩其估值倍数' },
  conviction: { ipa: 'kənˈvɪkʃn', pos: 'n.', cn: '确信度；坚定信心', ctx: '机构对核心投资逻辑的确定程度，如 high-conviction buy' },
  thesis: { ipa: 'ˈθiːsɪs', pos: 'n.', cn: '投资论点；核心假设框架', ctx: '支撑买入或卖出决策的最本质逻辑基石' },
  consensus: { ipa: 'kənˈsensəs', pos: 'n.', cn: '市场一致预期', ctx: '卖方所有分析师对业绩、营收及目标价的平均中位预测' },
  catalyst: { ipa: 'ˈkætəlɪst', pos: 'n.', cn: '催化剂；触发事件', ctx: '推动股价向内在价值回归的具体事件（如新品发布、财报超预期）' },
  headwind: { ipa: 'ˈhedwɪnd', pos: 'n.', cn: '逆风；不利阻力', ctx: '对营收、毛利或行业增长构成压制的外部负面因素' },
  tailwind: { ipa: 'ˈteɪlwɪnd', pos: 'n.', cn: '顺风；利好推力', ctx: '宏观政策、技术浪潮或供需红利带来的顺势正向驱动' },
  downside: { ipa: 'ˈdaʊnsaɪd', pos: 'n.', cn: '下行风险；潜在跌幅', ctx: '在悲观情景（bear case）下资产价值的回撤空间' },
  upside: { ipa: 'ˈʌpsaɪd', pos: 'n.', cn: '上行空间；潜在涨幅', ctx: '当前股价距离券商目标价或内在价值的上涨百分比' },
  capex: { ipa: 'ˈkæpeks', pos: 'n.', cn: '资本支出；资本开支 (Capital Expenditure)', ctx: '企业用于购置厂房设备、算力芯片或数据中心的长期重资产投入' },
  traction: { ipa: 'ˈtrækʃn', pos: 'n.', cn: '市场牵引力；业务起量', ctx: '新产品或服务在客户侧获得实质采用与订单动能的商业表现' },
  guidance: { ipa: 'ˈɡaɪdns', pos: 'n.', cn: '业绩指引；管理层展望', ctx: '上市公司在财报季对下季度或全财年营收利润的官方预期' },
  leverage: { ipa: 'ˈliːvərɪdʒ', pos: 'n.', cn: '经营杠杆；财务杠杆', ctx: '固定成本效应（经营杠杆）或负债资金比例（财务杠杆）' },
  deleveraging: { ipa: 'diːˈliːvərɪdʒɪŋ', pos: 'n.', cn: '去杠杆；偿债降负', ctx: '企业通过自由现金流偿还债务、压缩资产负债率的过程' },
  ebitda: { ipa: 'ɪˈbɪtdɑː', pos: 'n.', cn: '息税折旧摊销前利润', ctx: '衡量核心主营业务实际经营获利能力的现金流代理指标' },
  moat: { ipa: 'məʊt', pos: 'n.', cn: '经济护城河；竞争壁垒', ctx: '企业阻击竞争对手侵蚀超额利润率的可持续竞争优势' },
  overhang: { ipa: 'ˈəʊvəhæŋ', pos: 'n.', cn: '悬顶利空；估值压制', ctx: '悬而未决的监管调查、大股东减持或地缘风险对股价的持续压制' },
  runway: { ipa: 'ˈrʌnweɪ', pos: 'n.', cn: '现金跑道；资金维持期', ctx: '企业在无需外部股权融资下仅靠存量现金可支撑正常运营的月数' },
  defensibility: { ipa: 'dɪˌfensəˈbɪləti', pos: 'n.', cn: '防御性；抗风险壁垒', ctx: '商业模式在宏观下行周期或价格战中维系利润率的韧性' },
  unwind: { ipa: 'ʌnˈwaɪnd', pos: 'v.', cn: '平仓；逻辑逆转拆解', ctx: '对冲基金平掉套利头寸或宏观拥挤交易逻辑的迅速逆转' },

  // --- AI 顶会与生物计算/AI制药专精核心词库 (AI-for-Science & Computational Biology Corpus) ---
  affinity: { ipa: 'əˈfɪnəti', pos: 'n.', cn: '结合亲和力；亲和度', ctx: '小分子配体与靶点蛋白结合强度指标（如 Kd, Ki, IC50），AI 虚拟筛选的核心打分目标' },
  conformation: { ipa: 'ˌkɒnfɔːˈmeɪʃn', pos: 'n.', cn: '三维构象；空间构象', ctx: '蛋白质或生物大分子在特定自由能状态下的三维空间拓扑排布与柔性形变' },
  conformational: { ipa: 'ˌkɒnfɔːˈmeɪʃənl', pos: 'adj.', cn: '构象变化的；空间构象的', ctx: '配体诱导契合引发的蛋白口袋剧烈构象跃迁' },
  generalization: { ipa: 'ˌdʒenrəlaɪˈzeɪʃn', pos: 'n.', cn: '泛化能力；分布外稳健性', ctx: '机器学习模型在未见测试集或全新蛋白靶点家族上的预测迁移稳健性' },
  spurious: { ipa: 'ˈspjʊəriəs', pos: 'adj.', cn: '伪相关的；虚假表面特征的', ctx: '模型在训练集中拟合的假象捷径特征（如实验批次效应或骨架偏差）' },
  ablation: { ipa: 'æbˈleɪʃn', pos: 'n.', cn: '消融实验；模块剥离验证', ctx: '逐一剥离模型网络组件以证明特定注意力机制或物理先验的不可替代贡献' },
  scaffold: { ipa: 'ˈskæfəʊld', pos: 'n.', cn: '分子骨架；母核母环', ctx: '小分子化合物的核心环系骨架，如 scaffold hopping 骨架跃迁' },
  pharmacophore: { ipa: 'fɑːˈmækəfɔː(r)', pos: 'n.', cn: '药效团；关键相互作用特征群', ctx: '确保与生物大分子靶点产生最优结合活性的三维空间几何几何电荷特征组合' },
  equivariant: { ipa: 'ˌiːkwɪˈveəriənt', pos: 'adj.', cn: '等变的；几何变换协变的', ctx: 'SE(3)/E(3) 几何深度学习中，输入点云旋转平移导致输出物理场产生对称对应变换' },
  homophily: { ipa: 'həˈmɒfəli', pos: 'n.', cn: '同质性；同配偏好', ctx: '图神经网络中相邻节点倾向于拥有相似生物表型或化学属性的先验假设' },
  'out-of-distribution': { ipa: 'ˌaʊt əv ˌdɪstrɪˈbjuːʃn', pos: 'adj.', cn: '分布外的 (OOD)', ctx: '测试样本偏离训练集化学空间，考验 AI4S 模型的物理底层外推能力' },
};

// ---------- 3. 智能查词 (三级阶梯匹配：Deck教研 > 内置核心词库 > 词干派生) ----------

function rcsLookupWord(rawWord, deckContext = null) {
  const norm = rcsNormalizeWord(rawWord);
  if (!norm) return null;
  const lower = norm.toLowerCase();
  const stem = rcsStemWord(norm);

  // 1. 优先检索当前 Deck 教研精讲（最懂上下文的释义）
  if (deckContext && typeof deckContext === 'object') {
    // A. 检索 top-level vocab 或 segments.vocab
    const vocabSources = [];
    if (Array.isArray(deckContext.vocab)) vocabSources.push(deckContext.vocab);
    if (Array.isArray(deckContext.segments)) {
      deckContext.segments.forEach((seg) => {
        if (Array.isArray(seg.vocab)) vocabSources.push(seg.vocab);
      });
    }

    for (const vList of vocabSources) {
      const found = vList.find((v) => rcsNormalizeWord(v.word).toLowerCase() === lower || rcsNormalizeWord(v.word).toLowerCase() === stem);
      if (found) {
        return {
          found: true,
          def: found.cn || '',
          word: norm,
          lemma: found.word,
          ipa: found.ipa ? `/${found.ipa.replace(/^\/|\/$/g, '')}/` : '',
          pos: found.pos || '',
          cn: found.cn || '',
          ctx: found.ctx || '本文核心生词',
          source: 'deck_vocab',
        };
      }
    }

    // B. 检索 confusables (兼容 word/confused_with 与 word_a/word_b 两种规范)
    if (Array.isArray(deckContext.confusables)) {
      for (const c of deckContext.confusables) {
        const wA = c.word || c.word_a || '';
        const wB = c.confused_with || c.word_b || '';
        const normA = rcsNormalizeWord(wA).toLowerCase();
        const normB = rcsNormalizeWord(wB).toLowerCase();

        if (normA && (normA === lower || normA === stem)) {
          return {
            found: true,
            def: c.cn || c.cn_a || '',
            word: norm,
            lemma: wA,
            ipa: c.ipa || c.ipa_a || '',
            pos: c.pos || c.pos_a || '',
            cn: c.cn || c.cn_a || '',
            ctx: `易混辨析：区别于 ${wB} (${c.confused_cn || c.cn_b || ''}) · ${c.how_to_tell || ''}`,
            source: 'deck_confusable',
          };
        }
        if (normB && (normB === lower || normB === stem)) {
          return {
            found: true,
            def: c.confused_cn || c.cn_b || '',
            word: norm,
            lemma: wB,
            ipa: c.confused_ipa || c.ipa_b || '',
            pos: c.confused_pos || c.pos_b || '',
            cn: c.confused_cn || c.cn_b || '',
            ctx: `易混辨析：区别于 ${wA} (${c.cn || c.cn_a || ''}) · ${c.how_to_tell || ''}`,
            source: 'deck_confusable',
          };
        }
      }
    }

    // C. 检索 review
    if (Array.isArray(deckContext.review)) {
      const found = deckContext.review.find((r) => rcsNormalizeWord(r.word).toLowerCase() === lower || rcsNormalizeWord(r.word).toLowerCase() === stem);
      if (found) {
        return {
          found: true,
          def: found.cn || '',
          word: norm,
          lemma: found.word,
          ipa: found.ipa ? `/${found.ipa.replace(/^\/|\/$/g, '')}/` : '',
          pos: found.pos || '',
          cn: found.cn || '',
          ctx: '重点复习词汇',
          source: 'deck_review',
        };
      }
    }
  }

  // 2. 检索内置高频精研词典 (精准原形)
  if (RCS_BUILTIN_LEXICON[lower]) {
    const item = RCS_BUILTIN_LEXICON[lower];
    return {
      found: true,
      def: item.cn || '',
      word: norm,
      lemma: lower,
      ipa: item.ipa ? `/${item.ipa}/` : '',
      pos: item.pos || '',
      cn: item.cn || '',
      ctx: item.ctx || '',
      source: 'lexicon_exact',
    };
  }

  // 3. 检索内置词典 (词干派生)
  if (stem !== lower && RCS_BUILTIN_LEXICON[stem]) {
    const item = RCS_BUILTIN_LEXICON[stem];
    return {
      found: true,
      def: item.cn || '',
      word: norm,
      lemma: stem,
      ipa: item.ipa ? `/${item.ipa}/` : '',
      pos: item.pos || '',
      cn: item.cn || '',
      ctx: item.ctx ? `原形 ${stem}：${item.ctx}` : `原形为 ${stem}`,
      source: 'lexicon_stem',
    };
  }

  // 4. 未收录单词兜底：提供词形还原基础结构
  return {
    found: false,
    def: '',
    word: norm,
    lemma: stem !== lower ? stem : norm,
    ipa: '',
    pos: '',
    cn: stem !== lower ? `原形词推测：${stem}` : '可加入生词本',
    ctx: '未收录词条，支持随时添加释义与笔记',
    source: 'fallback',
  };
}

// ---------- 4. 生词本存储管理 (Vocab Ledger Store) ----------

const RCS_VOCAB_STORAGE_KEY = 'rcs.vocab_ledger.v1';

function rcsGetVocabLedger(storageKey = RCS_VOCAB_STORAGE_KEY) {
  try {
    const raw = (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function')
      ? localStorage.getItem(storageKey)
      : null;
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function rcsSaveVocabLedger(list, storageKey = RCS_VOCAB_STORAGE_KEY) {
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.setItem === 'function') {
      localStorage.setItem(storageKey, JSON.stringify(list));
    }
    return true;
  } catch (e) {
    console.error('rcsSaveVocabLedger failed:', e);
    return false;
  }
}

function rcsAddVocabWord(entry, storageKey = RCS_VOCAB_STORAGE_KEY) {
  if (!entry || !entry.word) return null;
  const list = rcsGetVocabLedger(storageKey);
  const cleanWord = rcsNormalizeWord(entry.word);
  const lower = cleanWord.toLowerCase();

  const id = `vocab_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const record = {
    id,
    word: cleanWord,
    lemma: entry.lemma || cleanWord,
    ipa: entry.ipa || '',
    pos: entry.pos || '',
    cn: entry.cn || '',
    ctx: entry.ctx || '',
    sentenceEn: entry.sentenceEn || '',
    genre: entry.genre || '经济研报',
    addedAt: new Date().toISOString(),
    status: entry.status || 'pending', // 'pending' | 'mastered'
  };

  // 排重并置顶：若已存在则移到最前并更新例句/释义，同时保留 SRS 复习进度
  const existingIdx = list.findIndex((item) => item.word.toLowerCase() === lower);
  if (existingIdx !== -1) {
    const existing = list[existingIdx];
    record.id = existing.id;
    record.status = existing.status;
    if (existing.srs) record.srs = existing.srs;
    list.splice(existingIdx, 1);
  }
  list.unshift(record);
  rcsSaveVocabLedger(list, storageKey);
  return record;
}

function rcsRemoveVocabWord(id, storageKey = RCS_VOCAB_STORAGE_KEY) {
  const list = rcsGetVocabLedger(storageKey);
  const filtered = list.filter((item) => item.id !== id);
  rcsSaveVocabLedger(filtered, storageKey);
  return filtered;
}

function rcsToggleVocabStatus(id, storageKey = RCS_VOCAB_STORAGE_KEY) {
  const list = rcsGetVocabLedger(storageKey);
  const item = list.find((i) => i.id === id);
  if (!item) return null;
  item.status = item.status === 'mastered' ? 'pending' : 'mastered';
  rcsSaveVocabLedger(list, storageKey);
  return item;
}

function rcsIsWordInVocab(word, storageKey = RCS_VOCAB_STORAGE_KEY) {
  if (!word) return false;
  const target = rcsNormalizeWord(word).toLowerCase();
  const list = rcsGetVocabLedger(storageKey);
  return list.some((item) => item.word.toLowerCase() === target || (item.lemma && item.lemma.toLowerCase() === target));
}

// ---------- 5. 跨平台导出引擎 (Anki CSV + NotebookLM 专精源) ----------

// 导出为标准 RFC 4180 Anki 卡片导入 CSV (5 字段专业词汇卡规范)
function rcsExportAnkiCsv(vocabList) {
  if (!Array.isArray(vocabList) || !vocabList.length) return '';

  const escapeCsv = (str) => {
    const s = String(str ?? '');
    if (s.includes('"') || s.includes(',') || s.includes('\n') || s.includes('\r')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const rows = [];
  // 表头：标准 Anki 词汇卡 5 字段映射规范
  rows.push(['Word', 'Phonetic & POS', 'Definition', 'Context Sentence', 'Deck & Tags'].map(escapeCsv).join(','));

  vocabList.forEach((item) => {
    const word = item.word || '';
    const ipaPos = [item.ipa || '', item.pos || ''].filter(Boolean).join(' ');
    const def = [item.cn || '', item.ctx ? `(${item.ctx})` : ''].filter(Boolean).join(' ');
    const sentence = item.sentenceEn || '';
    const tags = [item.deckTitle || 'English', item.status || 'pending'].filter(Boolean).join(' ');

    rows.push([
      escapeCsv(word),
      escapeCsv(ipaPos),
      escapeCsv(def),
      escapeCsv(sentence),
      escapeCsv(tags),
    ].join(','));
  });

  return rows.join('\r\n');
}

// 导出为面向 NotebookLM 的词汇深度探究源
function rcsFormatVocabNotebookLM(vocabList, meta = {}) {
  const list = Array.isArray(vocabList) ? vocabList : [];
  const title = meta.title || '英语精读生词宝库与语境探究源 (Reading Card Studio Vocab Corpus)';
  const pending = list.filter((x) => x.status !== 'mastered');
  const mastered = list.filter((x) => x.status === 'mastered');

  const lines = [
    `# ${title}`,
    '',
    `> 导出时间：${new Date().toLocaleString('zh-CN')}`,
    `> 词汇总量：共收录 ${list.length} 个重点单词 (${pending.length} 待掌握 · ${mastered.length} 已攻克) · 出处类型：${meta.genre || '金融外刊 / 考研研报'}`,
    '',
    '---',
    '',
    '## 一、核心生词精要表',
    '',
    '| 单词 | 原型 | 音标 | 词性 | 中文释义 | 语境考点 | 状态 |',
    '|---|---|---|---|---|---|---|',
  ];

  list.forEach((item) => {
    const w = item.word || '';
    const l = item.lemma || w;
    const ipa = item.ipa || '-';
    const pos = item.pos || '-';
    const cn = (item.cn || '-').replace(/\|/g, '、');
    const ctx = (item.ctx || '-').replace(/\|/g, '、');
    const status = item.status === 'mastered' ? '✓ 已掌握' : '⏳ 待复盘';
    lines.push(`| **${w}** | ${l} | ${ipa} | ${pos} | ${cn} | ${ctx} | ${status} |`);
  });

  lines.push('', '---', '', '## 二、待掌握核心词汇', '');
  if (!pending.length) {
    lines.push('*（当前无待掌握生词）*');
  } else {
    pending.forEach((item, idx) => {
      lines.push(`### ${idx + 1}. ${item.word} ${item.ipa ? `\`${item.ipa}\`` : ''}`);
      lines.push(`- **释义与词性**：${item.pos ? `*${item.pos}* ` : ''}${item.cn}`);
      if (item.ctx) lines.push(`- **教研精析**：${item.ctx}`);
      if (item.sentenceEn) lines.push('- **原文例句**：', `  > "${item.sentenceEn}"`);
      lines.push('');
    });
  }

  lines.push('', '---', '', '## 三、已攻克词汇归档', '');
  if (!mastered.length) {
    lines.push('*（暂无已攻克词汇）*');
  } else {
    mastered.forEach((item, idx) => {
      lines.push(`### ${idx + 1}. ${item.word} ${item.ipa ? `\`${item.ipa}\`` : ''}`);
      lines.push(`- **释义与词性**：${item.pos ? `*${item.pos}* ` : ''}${item.cn}`);
      if (item.ctx) lines.push(`- **教研精析**：${item.ctx}`);
      lines.push('');
    });
  }

  lines.push(
    '---',
    '',
    '## 四、音频播客 (Audio Overview) 调优 Prompt 指南',
    '',
    '【双人播客拆解指引】复制以下提示词在 NotebookLM 聊天框或 Audio Overview 自定义说明中直接使用：',
    '',
    '```markdown',
    '【指令：词汇深度辨析与听力播客】',
    '作为两位母语级英语学者与资深金融分析师，请根据上方生词库展开一期 10 分钟的 Audio Overview 播客对话：',
    '1. 挑选出词库中 5 个最容易被中国学生误读、误解或误用的高级词汇（如 hedging, taper, overhang, restraint）；',
    '2. 结合语境例句，深入探讨它们在严肃商业报道与金融研报中的微妙语感（Nuance）和搭配陷阱；',
    '3. 对比各词在日常英语与专业英语中的含义反差，帮助听众建立牢固的场景联想记忆。',
    '```'
  );

  return lines.join('\n');
}

// 供浏览器与 Node.js 测试环境复用
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    rcsNormalizeWord,
    rcsStemWord,
    rcsLookupWord,
    rcsGetVocabLedger,
    rcsSaveVocabLedger,
    rcsAddVocabWord,
    rcsRemoveVocabWord,
    rcsToggleVocabStatus,
    rcsIsWordInVocab,
    rcsExportAnkiCsv,
    rcsFormatVocabNotebookLM,
    RCS_BUILTIN_LEXICON,
    RCS_VOCAB_STORAGE_KEY,
  };
}
