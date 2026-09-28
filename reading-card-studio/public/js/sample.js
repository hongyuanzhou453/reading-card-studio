// 示例数据：自写的研报风格原创短文（无版权问题）。
// 它有三重身份：无 key 时的排版预览、validate.js 的回归用例、以及**产品的内容质量基准**——
// 新写的 prompt 产出什么水平，对着这份比。
//
// 硬约束：所有声称来自原文的文本（segments[].en / sentence.text / chunks[].text /
// evidence.quote / hedging.ladder[].en）必须是 RCS_SAMPLE_ARTICLE 的逐字连续片段，
// 否则 validate.js 会（正确地）报错。

// eslint-disable-next-line no-unused-vars
const RCS_SAMPLE_ARTICLE = `Hyperscalers' capital expenditure hit another record this quarter, with aggregate spending on data centres up 62% year-over-year. The market's initial euphoria is giving way to a more sober question: when does this torrent of investment translate into earnings? Depreciation schedules are unforgiving, and the payback period on GPU clusters remains a matter of faith rather than arithmetic.

Bulls point to utilisation rates that have stayed stubbornly high. Bears counter that utilisation says nothing about pricing power, and that a glut of capacity arriving in 2027 could compress margins precisely when the depreciation charges peak. Both camps are arguing from the same disclosure footnotes, which tells you how thin the evidence base still is.

Our view is more constructive. Margin compression over the next eight quarters is the price of admission, not a red flag: firms that flinch now will forfeit share in what is shaping up to be a winner-take-most market. The genuine tail risk is not overspending but underspending — being priced out of the compute arms race just as inference demand inflects.

None of this means the path is smooth. Regulatory scrutiny of power consumption remains an overhang, and we cannot rule out a quarter in which capex guidance is cut outright. But a pause is not necessarily a reversal: our base case still has aggregate spending rising through 2028, and we would treat any sharp drawdown as an entry point rather than an exit signal.`;

// eslint-disable-next-line no-unused-vars
const RCS_SAMPLE_DATA = {
  title: 'The AI Capex Supercycle',
  title_cn: 'AI 资本开支超级周期：谁来买单？',
  source: '自制研报风格素材 · 原创',
  level: '考研英语一',
  read_time: '8 min',
  summary_cn:
    '一篇研报风格短文，讨论 AI 基建投资热潮能不能持续。先摆现象：云厂商资本开支创新高，但市场开始追问何时能转化为盈利。再摆多空双方分歧：利用率高 vs. 产能过剩将压缩利润率。第三段亮出作者立场——短期利润率承压是入场券。最后一段是研报的标准收尾：先认风险，再用 not necessarily 把风险框成「暂停而非反转」。',
  segments: [
    {
      id: 's1',
      en: "Hyperscalers' capital expenditure hit another record this quarter, with aggregate spending on data centres up 62% year-over-year. The market's initial euphoria is giving way to a more sober question: when does this torrent of investment translate into earnings? Depreciation schedules are unforgiving, and the payback period on GPU clusters remains a matter of faith rather than arithmetic.",
      cn: '超大规模云厂商的资本开支本季度再创纪录，数据中心总投入同比增长 62%。市场最初的狂热正让位于一个更冷静的问题：这股投资洪流何时才能转化为盈利？折旧计划毫不留情，而 GPU 集群的回本周期，至今仍是信仰问题而非算术问题。',
      vocab: [
        {
          word: 'capital expenditure',
          ipa: 'ˈkæpɪtl ɪkˈspendɪtʃə',
          pos: 'phr.',
          cn: '资本开支（研报缩写 capex）',
          syn: ['capex', 'capital outlay'],
          note: '与 opex 运营开支相对',
        },
        {
          word: 'euphoria',
          ipa: 'juːˈfɔːriə',
          pos: 'n.',
          cn: '（市场）狂热情绪，亢奋',
          syn: ['elation', 'frenzy'],
          note: '写市场情绪必备，反义 panic',
        },
        {
          word: 'payback period',
          ipa: 'ˈpeɪbæk ˈpɪəriəd',
          pos: 'phr.',
          cn: '投资回收期，回本周期',
          syn: ['recovery period'],
        },
      ],
    },
    {
      id: 's2',
      en: 'Bulls point to utilisation rates that have stayed stubbornly high. Bears counter that utilisation says nothing about pricing power, and that a glut of capacity arriving in 2027 could compress margins precisely when the depreciation charges peak. Both camps are arguing from the same disclosure footnotes, which tells you how thin the evidence base still is.',
      cn: '多头指出利用率一直居高不下。空头反驳说，利用率说明不了定价权，而且 2027 年到来的产能过剩，可能恰好在折旧费用见顶时压缩利润率。双方是在拿同一份披露附注争论，这就说明证据基础还有多薄。',
      vocab: [
        {
          word: 'stubbornly',
          ipa: 'ˈstʌbənli',
          pos: 'adv.',
          cn: '顽固地；（数据）居高不下地',
          syn: ['persistently', 'doggedly'],
          note: '描述数据不肯回落的常用词',
        },
        {
          word: 'glut',
          ipa: 'ɡlʌt',
          pos: 'n.',
          cn: '供过于求，过剩',
          syn: ['surplus', 'oversupply'],
          note: '反义 shortage 短缺',
        },
        {
          word: 'compress',
          ipa: 'kəmˈpres',
          pos: 'v.',
          cn: '压缩（利润率）',
          syn: ['squeeze', 'erode'],
        },
      ],
    },
    {
      id: 's3',
      en: 'Our view is more constructive. Margin compression over the next eight quarters is the price of admission, not a red flag: firms that flinch now will forfeit share in what is shaping up to be a winner-take-most market. The genuine tail risk is not overspending but underspending — being priced out of the compute arms race just as inference demand inflects.',
      cn: '我们的观点更偏积极。未来八个季度的利润率收缩是入场的代价，而非危险信号：现在退缩的公司，将在这个正在成型的赢家通吃市场中拱手让出份额。真正的尾部风险不是花得太多，而是花得太少——在推理需求即将拐点向上之际，被挤出算力军备竞赛。',
      vocab: [
        {
          word: 'constructive',
          ipa: 'kənˈstrʌktɪv',
          pos: 'adj.',
          cn: '（研报行话）看多的，偏积极的',
          syn: ['bullish', 'positive'],
          note: '研报黑话 ≈ 温和看多',
        },
        {
          word: 'forfeit',
          ipa: 'ˈfɔːfɪt',
          pos: 'v.',
          cn: '（因失误而）丧失，让出',
          syn: ['surrender', 'relinquish'],
          note: '考研真题词，名词同形',
        },
        {
          word: 'tail risk',
          ipa: 'teɪl rɪsk',
          pos: 'phr.',
          cn: '尾部风险（小概率大冲击）',
          syn: ['black-swan risk'],
          note: '来自收益分布曲线的尾部',
        },
      ],
      sentence: {
        text: 'Margin compression over the next eight quarters is the price of admission, not a red flag: firms that flinch now will forfeit share in what is shaping up to be a winner-take-most market.',
        main_clause: 'Margin compression is the price of admission, not a red flag',
        chunks: [
          { text: 'Margin compression', role: '主语' },
          { text: 'over the next eight quarters', role: '后置定语（限定时间范围）' },
          { text: 'is the price of admission, not a red flag', role: '系表结构；用 not 做对比' },
          { text: 'firms that flinch now will forfeit share', role: '冒号后的解释分句' },
          { text: 'in what is shaping up to be a winner-take-most market', role: '介词短语；what 引导宾语从句' },
        ],
        translation_tip: '注意 X is A, not B 这个句式：作者承认 X 会发生，只是重新定性它。译「是入场代价，而非危险信号」，不能译成「不会有利润率压缩」。what 从句直接压成名词短语「正在成型的赢家通吃市场」。',
      },
    },
    {
      id: 's4',
      en: 'None of this means the path is smooth. Regulatory scrutiny of power consumption remains an overhang, and we cannot rule out a quarter in which capex guidance is cut outright. But a pause is not necessarily a reversal: our base case still has aggregate spending rising through 2028, and we would treat any sharp drawdown as an entry point rather than an exit signal.',
      cn: '以上这些都不意味着前路平坦。监管机构对电力消耗的审查仍是悬在头上的不利因素，我们也无法排除某个季度资本开支指引被直接下调的可能。不过，暂歇不一定就是反转：我们的基准情景仍预计总支出会一路增长到 2028 年；因此，任何大幅回撤我们都会当作入场时机，而不是离场信号。',
      vocab: [
        {
          word: 'overhang',
          ipa: 'ˈəʊvəhæŋ',
          pos: 'n.',
          cn: '（长期压在市场头上的）不利因素、悬而未决的压力',
          syn: ['headwind', 'drag'],
          note: '别和 overweight（超配）混',
        },
        {
          word: 'rule out',
          ipa: 'ˌruːl ˈaʊt',
          pos: 'phr. v.',
          cn: '排除（某种可能性）',
          syn: ['exclude', 'preclude'],
          note: 'cannot rule out = 不排除，非「没打算」',
        },
        {
          word: 'drawdown',
          ipa: 'ˈdrɔːdaʊn',
          pos: 'n.',
          cn: '（价格从高点的）回撤、下跌幅度',
          syn: ['pullback', 'decline'],
          note: '此处是回撤，不是「支取」',
        },
      ],
      sentence: {
        text: 'But a pause is not necessarily a reversal: our base case still has aggregate spending rising through 2028, and we would treat any sharp drawdown as an entry point rather than an exit signal.',
        // 抽主干可以删修饰，但 not necessarily 是命题算子，删了意思就反了
        main_clause: 'A pause is not necessarily a reversal: our base case has spending rising, and we would treat any drawdown as an entry point.',
        chunks: [
          { text: 'But a pause is not necessarily a reversal', role: '主句一：not necessarily 是部分否定' },
          { text: 'our base case still has', role: '冒号后并列主句；has = 让…处于某状态' },
          { text: 'aggregate spending rising through 2028', role: '宾语 + 现在分词作宾补' },
          { text: 'and we would treat any sharp drawdown', role: '并列分句；would 比 will 弱' },
          { text: 'as an entry point rather than an exit signal', role: 'as 短语作宾补' },
        ],
        translation_tip: '关键在 not necessarily：它是部分否定，推荐译「不一定就是／未必等于反转」。常见偏差是译成「暂歇绝不是反转」，那是全否定，把作者留的余地抹掉了——而这恰恰是作者框住风险的手法。',
      },
    },
  ],
  background:
    '读科技研报的钥匙是「资本开支周期」：买地、建数据中心、囤 GPU 都记作 capex，这笔钱不直接进利润表，而是之后若干年以折旧形式慢慢吃掉利润——这就是文中说「折旧计划毫不留情」的原因。分析师吵的从来不是要不要投，而是回本到底要 4 年还是 8 年。',
  confusables: [
    {
      word: 'overhang',
      ipa: 'ˈəʊvəhæŋ',
      cn: '悬而未决的负面压力。本文 remains an overhang = 监管审查一直压着，没解除',
      confused_with: 'overweight (OW)',
      confused_cn: '超配、增持——评级和仓位建议里的「看好」，是正面的',
      how_to_tell: '方向相反：overhang 一定是悬着没落地的坏消息；overweight（缩写 OW）出现在评级栏，是加仓建议。句子在夸就不是 overhang。',
    },
    {
      word: 'drawdown',
      ipa: 'ˈdrɔːdaʊn',
      cn: '回撤——价格从高点往下跌的幅度。本文 any sharp drawdown = 任何一次急跌',
      confused_with: 'draw down（动词短语）',
      confused_cn: '动用、支取（如动用授信额度、消耗储备）',
      how_to_tell: '看主语：价格、股价、净值 → 回撤；人或公司，或后接 of reserves → 支取。一句话记：钱被人 draw down，价格自己 drawdown。',
    },
  ],
  hedging: {
    intro_cn:
      '同一篇里作者的确信度是分层的，但不能只看有没有情态动词：已经存在的压力他照样硬句直陈（remains an overhang / are unforgiving），只有还没发生、且他不押注的坏情形才套壳（cannot rule out）。所以看到硬句先别急着当成作者立场——要分清那是「既成事实」还是「他的主张」。',
    ladder: [
      {
        en: 'we cannot rule out a quarter in which capex guidance is cut outright',
        cn: '最弱一档：只承认逻辑上可能，对概率完全不表态。潜台词常是「我不认为会，但先说一声」。译成「很可能」就是加戏。',
        strength: 1,
        whose: '作者',
      },
      {
        en: 'But a pause is not necessarily a reversal',
        cn: '这不是确信度，是反驳算子：只否定「跌了＝趋势变了」的必然性，不给替代判断。见到它要问「他在拆谁的逻辑」。',
        strength: 2,
        whose: '反驳算子',
      },
      {
        en: 'a glut of capacity arriving in 2027 could compress margins',
        cn: '这句 could 出自空头论点，作者借情态与那个观点保持距离，不等于认同。最容易在这里把别人的话记成作者的话。',
        strength: 3,
        whose: '引述',
      },
      {
        en: 'our base case still has aggregate spending rising through 2028',
        cn: '作者押注的那一种情景，语气明显变实；但 base case 这个词本身就承认还有别的情景，仍不是断言。',
        strength: 4,
        whose: '作者',
      },
      {
        en: 'Margin compression over the next eight quarters is the price of admission, not a red flag',
        cn: '一般现在时下定义、零情态。全文最硬的一句，也是作者真正的立场——先找这种「不设防」的句子。',
        strength: 5,
        whose: '作者',
      },
    ],
  },
  argument_map: {
    claim_cn:
      'capex 的下行风险是真实的，但作者只否认「下行＝趋势反转」这个推论的必然性；既然趋势线到 2028 年仍向上，急跌就该当买入点看，而不是离场信号。',
    steps: [
      {
        marker: '让步',
        text_cn: '刚说完「少花钱才是真风险」，立刻主动承认路不平坦，并点名监管审查这个具体压力。主动认风险，是为了不让读者替他认。',
      },
      {
        marker: '递进',
        text_cn: '连「某季度资本开支指引被直接砍掉」这种最难看的情况都认了。让步越彻底，后面那个 But 的分量越重。',
      },
      {
        marker: '转折',
        text_cn: '作者不否认坏事会发生，他否认的是「坏事必然意味着趋势反转」。风险的量级就在这一句里被框住——研报最常用的一招。',
      },
      {
        marker: '因果',
        text_cn: '基准情景里支出到 2028 年仍在上升。趋势线向上，单季度下调就只能算趋势内的波动，前一步才不是空话。',
      },
      {
        marker: '结论',
        text_cn: '落到可执行的判断：急跌视为入场点而非离场信号。这不是新信息，而是前四步框定后唯一剩下的选项。',
      },
    ],
  },
  task: {
    prompt_cn: '用 cannot rule out 和 not necessarily 各写一句话，描述你研究领域里的一个不确定结论',
    hint_cn: '句型：We cannot rule out that… / A does not necessarily mean B. 注意前者是「承认可能」，后者是「否定必然」，别写成同一个意思。',
  },
  questions: [
    {
      id: 'q1',
      type: '细节理解',
      q: "According to the second paragraph, the bears' central objection to the bull case is that",
      options: [
        'A. high utilisation does not prove firms can charge higher prices',
        'B. utilisation rates have already fallen from their 2027 peak',
        'C. depreciation charges will peak before any new capacity arrives',
        'D. the disclosure footnotes contain no information about capacity',
      ],
      answer: 'A',
      evidence: {
        segment_id: 's2',
        quote: 'utilisation says nothing about pricing power, and that a glut of capacity arriving in 2027 could compress margins',
      },
      why_correct:
        '这句话的意思是：利用率说明不了定价能力，而 2027 年涌来的过剩产能可能压缩利润率。空头攻击的正是多头唯一的论据本身——设备满负荷运转不等于能提价。A 把「高利用率无法证明企业能提价」原样说出，与 counter that 后面的从句一一对应。',
      distractors: [
        {
          option: 'B',
          trap: '张冠李戴',
          why_wrong: '原文说利用率 stayed stubbornly high（一直居高不下），从未说下跌；2027 是产能过剩到来的年份，被挪来当成利用率的峰值年。',
        },
        {
          option: 'C',
          trap: '逻辑错位',
          why_wrong: '原文用 precisely when，指产能过剩与折旧高峰同时发生，这正是空头担心的叠加效应；C 改成「折旧先于产能到来」，把同时说成了先后。',
        },
        {
          option: 'D',
          trap: '无中生有',
          why_wrong: '原文说多空双方引用同一批披露附注，证明证据基础太薄（thin），不是说附注里没有产能信息。薄不等于无。',
        },
      ],
      takeaway: '读 X counter that… 时把 that 从句逐条拆开——反方观点通常就是原句的字面内容，不需要再加工。',
    },
    {
      id: 'q2',
      type: '推理判断',
      q: 'By calling the payback period "a matter of faith rather than arithmetic", the author implies that',
      options: [
        'A. investors currently have no hard numbers proving when returns arrive',
        'B. GPU clusters will never generate a positive return on investment',
        'C. investors are religiously devoted to artificial intelligence technology',
        'D. accounting rules prevent firms from disclosing payback periods',
      ],
      answer: 'A',
      evidence: {
        segment_id: 's1',
        quote: 'the payback period on GPU clusters remains a matter of faith rather than arithmetic',
      },
      why_correct:
        '这句说 GPU 集群的回本周期仍属于「信仰」而非「算术」——即眼下算不出来，只能靠相信。arithmetic（可计算的硬数字）本是读者默认该有的东西，作者特意否定它，信息量就落在「没有硬数字」这一半，正是 A。',
      distractors: [
        {
          option: 'B',
          trap: '绝对化表述',
          why_wrong: '原文否定的是 arithmetic（现在算不出来），B 否定的是 return 本身（将来赚不到），换了论域；never 又把暂时状态锁成永久。',
        },
        {
          option: 'C',
          trap: '望文生义',
          why_wrong: 'faith 在此是与 arithmetic 对举的修辞，意为「缺乏可计算依据、只能凭信念」，不是宗教式狂热。第二句的 euphoria 才涉及情绪，且已在消退。',
        },
        {
          option: 'D',
          trap: '无中生有',
          why_wrong: '原文提到 depreciation schedules are unforgiving，是说折旧压力大，没有任何一处说会计准则禁止披露回本周期。',
        },
      ],
      takeaway: '遇到 A rather than B，先确认作者肯定 A、否定 B；重心落在哪一半，看哪一半是新信息——读者默认存在的东西被否定时，信息量就在 not B 这边。',
    },
    {
      id: 'q3',
      type: '语气强度',
      q: 'In "we cannot rule out a quarter in which capex guidance is cut outright", the author',
      options: [
        'A. regards the cut as next quarter\'s likely outcome',
        'B. admits the possibility but does not expect it',
        'C. denies that guidance could ever be cut',
        'D. has already revised the base case downward',
      ],
      answer: 'B',
      evidence: {
        segment_id: 's4',
        quote: 'we cannot rule out a quarter in which capex guidance is cut outright. But a pause is not necessarily a reversal',
      },
      why_correct:
        '前半句直译是「我们无法排除某个季度资本开支指引被直接下调」，cannot rule out 只承认该情形在可能性范围内，处在确信阶梯最低一档；紧接的 But 又把它挡回去，说这未必是反转。承认可能 + 不改变主判断，正是 B。',
      distractors: [
        {
          option: 'A',
          trap: '过度推断',
          why_wrong: '把「无法排除」直接读成「最可能」，跨过了 could、base case 两档。cannot rule out 恰恰暗示概率不高，只是不能完全否定。',
        },
        {
          option: 'C',
          trap: '方向颠倒',
          why_wrong: 'cannot rule out 是双重否定表「有可能」，不是否认。把「不能排除」读成「排除」，正好读反了这个短语。',
        },
        {
          option: 'D',
          trap: '无中生有',
          why_wrong: '原文没有一处说作者调过预测，base case still has… 说明它一字未动；被下调的是企业的 capex guidance。',
        },
      ],
      takeaway: 'hedging 排成阶梯：cannot rule out < could < base case < 一般现在时下定义。看到最左端就把确信度按到最低。',
    },
    {
      id: 'q4',
      type: '逻辑判断',
      q: "Which of the following best reflects the author's position in the third paragraph?",
      options: [
        'A. A capacity glut could never compress margins',
        'B. Compression is accepted, but read as entry cost',
        'C. Only firms cutting spending now will keep share',
        'D. Margins should recover within eight quarters',
      ],
      answer: 'B',
      evidence: {
        segment_id: 's3',
        quote: 'Margin compression over the next eight quarters is the price of admission, not a red flag',
      },
      why_correct:
        '这句说未来八个季度的利润率压缩是「入场费，不是危险信号」。作者并没有否认压缩会发生——他承认它会来，只是把它重新定性为必要成本。「接受事实 + 改变评价」这个双层结构，正好对应 B。',
      distractors: [
        {
          option: 'A',
          trap: '过度推断',
          why_wrong: '作者说的是 not a red flag，针对的是这件事的性质判断，不是它会不会发生。把「不担心」推成「不会发生」，多走了一步。',
        },
        {
          option: 'C',
          trap: '方向颠倒',
          why_wrong: '原文是 firms that flinch now will forfeit share——退缩的企业会丢份额。C 把退缩者说成守住份额的一方，正好相反。',
        },
        {
          option: 'D',
          trap: '无中生有',
          why_wrong: '原文只界定「未来八季度是压缩期」，之后如何没给判断；第四段 rising through 2028 说的是 spending，不是 margins。',
        },
      ],
      takeaway: '作者说「X 不是危险信号」时，他是在承认 X 会发生并重估其性质，绝不是在否认 X。',
    },
  ],
  review: [
    { word: 'capital expenditure', ipa: 'ˈkæpɪtl ɪkˈspendɪtʃə', pos: 'phr.', cn: '资本开支 (capex)' },
    { word: 'euphoria', ipa: 'juːˈfɔːriə', pos: 'n.', cn: '（市场）狂热情绪' },
    { word: 'glut', ipa: 'ɡlʌt', pos: 'n.', cn: '供过于求，过剩' },
    { word: 'constructive', ipa: 'kənˈstrʌktɪv', pos: 'adj.', cn: '（研报）看多的' },
    { word: 'overhang', ipa: 'ˈəʊvəhæŋ', pos: 'n.', cn: '悬而未决的压力' },
    { word: 'rule out', ipa: 'ˌruːl ˈaʊt', pos: 'phr. v.', cn: '排除（可能性）' },
  ],
};
