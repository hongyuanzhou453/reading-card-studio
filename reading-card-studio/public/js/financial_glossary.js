// 华尔街财务估值术语库与研报指标抽取器 (Financial Glossary Hub & Consensus Extractor)
// 纯原生 JavaScript，零 npm 依赖，可在浏览器与 Node.js 测试环境同构运行。
//
// 核心定位：
// 1. 内置 60+ 顶级外资投行（高盛、摩根士丹利、摩根大通、瑞银）核心财务估值与行话知识库；
// 2. 自动检测研报文本中的专业术语并标明行业标准译法与业余直译陷阱（Pitfalls）；
// 3. 抽取共识指标（目标价、评级、估值倍数、增速与盈利空间）；
// 4. 支持渲染「投行财务估值深度卡」与训练端速查胶囊。

(function (global) {
  'use strict';

  // 1. 华尔街投行核心术语权威知识库
  const RCS_FINANCIAL_GLOSSARY = [
    // --- 估值与乘数 (Valuation & Multiples) ---
    {
      term: 'WACC',
      cn: '加权平均资本成本',
      category: 'valuation',
      definition: '企业通过股权与债权融资的综合资本成本率，DCF 现金流折现模型的关键分母。',
      pitfall: '切忌字面直译为“加权平均资金花费”。'
    },
    {
      term: 'EV/EBITDA',
      cn: '企业价值倍数',
      category: 'valuation',
      definition: '企业价值与税息折旧摊销前利润之比，剔除资本结构与税率干扰的常用估值乘数。',
      pitfall: 'EV 是企业价值 (Enterprise Value)，非股票市值 (Market Cap)。'
    },
    {
      term: 'Rerating',
      cn: '估值重估 / 乘数扩张',
      category: 'valuation',
      definition: '市场因基本面预期改善或商业模式升级，给予该资产更高的估值乘数（如 P/E 从 15x 升至 25x）。',
      pitfall: '极易错译为“重新评级”或“重新打分”。'
    },
    {
      term: 'Derating',
      cn: '估值折价 / 乘数收缩',
      category: 'valuation',
      definition: '因行业成长放缓或治理风险，市场下调该资产的合理估值倍数。',
      pitfall: '切忌字面误解为“降级”；降级通常为 Downgrade。'
    },
    {
      term: 'Terminal Value',
      cn: '终值 / 终期价值',
      category: 'valuation',
      definition: '预测期之后企业在永续经营假设下的未来现金流折现总和。',
      pitfall: '避免直译为“末端价值”或“终止价值”。'
    },
    {
      term: 'Discount Rate',
      cn: '折现率',
      category: 'valuation',
      definition: '将未来现金流折算为当前现值所采用的时间价值与风险补偿率。',
      pitfall: '不能与商业零售中的折扣率混淆。'
    },
    {
      term: 'DCF',
      cn: '现金流折现模型',
      category: 'valuation',
      definition: '通过预测未来自由现金流并用折现率折算为现值的基础估值方法。',
      pitfall: 'DCF 对终值增长率与 WACC 假设极其敏感。'
    },
    {
      term: 'Multiple Expansion',
      cn: '估值倍数扩张',
      category: 'valuation',
      definition: '股价上涨主要由市场愿意支付的 P/E 或 EV/EBITDA 倍数提升驱动，而非单纯盈利增长。',
      pitfall: '不同于盈利增长推动的戴维斯双击。'
    },
    {
      term: 'Multiple Compression',
      cn: '估值倍数收缩',
      category: 'valuation',
      definition: '宏观加息或情绪转冷时，股票估值乘数被压缩下调。',
      pitfall: '即使净利润增长，倍数收缩也可能导致股价下跌。'
    },
    {
      term: 'P/E',
      cn: '市盈率 (Price-to-Earnings)',
      category: 'valuation',
      definition: '股票价格与每股收益的比率，衡量投资回收期的基础指标。',
      pitfall: '周期股高景气顶点时常出现低 P/E 价值陷阱。'
    },
    {
      term: 'P/B',
      cn: '市净率 (Price-to-Book)',
      category: 'valuation',
      definition: '每股股价与每股净资产的比率，常用于重资产与金融机构估值。',
      pitfall: '不能反映轻资产科技公司的核心无形资产。'
    },
    {
      term: 'EV/Sales',
      cn: '市销率企业倍数',
      category: 'valuation',
      definition: '企业价值与营业收入的比率，常用于未盈利成长期 SaaS 与科技独角兽。',
      pitfall: '不能体现毛利结构与盈利转正能力。'
    },
    {
      term: 'SOTP',
      cn: '分部估值法 (Sum-of-the-parts)',
      category: 'valuation',
      definition: '对综合集团的不同业务板块分别采用最适估值法后加总。',
      pitfall: '需扣减集团控股层面的集团折价 (Conglomerate Discount)。'
    },
    {
      term: 'Implied Multiple',
      cn: '隐含估值倍数',
      category: 'valuation',
      definition: '根据当前市值倒推市场所隐含假设的 P/E 或 EV 乘数。',
      pitfall: '常用于检验分析师假设是否脱离现实。'
    },
    {
      term: 'Net Asset Value',
      cn: '资产净值 (NAV)',
      category: 'valuation',
      definition: '资产总值扣除负债后的净值，常用于房地产 REITs 与封闭式基金。',
      pitfall: '不同于按公允价值折现的动态现值。'
    },
    {
      term: 'Exit Multiple',
      cn: '退出倍数',
      category: 'valuation',
      definition: '私募股权 PE 投资在退出转让时假定的估值乘数。',
      pitfall: '过度乐观的退出倍数假设会严重高估 IRR。'
    },
    {
      term: 'Cost of Equity',
      cn: '股权资本成本',
      category: 'valuation',
      definition: '基于 CAPM 模型测算的股票投资者所要求的必要最低回报率。',
      pitfall: '切忌当成借债利息支出。'
    },
    {
      term: 'Cost of Debt',
      cn: '债务资本成本',
      category: 'valuation',
      definition: '企业发行债券或银行借款的税后融资成本。',
      pitfall: '计算 WACC 时需考虑利息税盾扣除。'
    },

    // --- 运营与商业动能 (Operations & Transmission) ---
    {
      term: 'Capex',
      cn: '资本性支出',
      category: 'operations',
      definition: '用于购置厂房、AI 算力 GPU、晶圆产线等长期资产的开支。',
      pitfall: '在现金流量表投资活动中扣除，非利润表直接费用。'
    },
    {
      term: 'Capex Cycle',
      cn: '资本开支周期',
      category: 'operations',
      definition: '企业用于厂房、芯片算力、设备等固定资产投资的扩张与收缩周期。',
      pitfall: 'Capex 是资本性支出 (Capital Expenditure)，非日常运营费用 (Opex)。'
    },
    {
      term: 'Opex',
      cn: '运营费用 / 营运成本',
      category: 'operations',
      definition: '研发、销售及行政等日常经营活动所发生的费用支出。',
      pitfall: '直接计入当期利润表，与资本化开支相对。'
    },
    {
      term: 'Operating Leverage',
      cn: '经营杠杆 / 营运杠杆',
      category: 'operations',
      definition: '固定成本占比较高时，收入的微小增长带来营业利润更大幅度放大的能力。',
      pitfall: '不能与借债带来的财务杠杆 (Financial Leverage) 混同。'
    },
    {
      term: 'Financial Leverage',
      cn: '财务杠杆',
      category: 'operations',
      definition: '企业通过负债融资放大股东净资产收益率的杠杆效应。',
      pitfall: '高负债杠杆在下行期会迅速恶化为偿债流动性危机。'
    },
    {
      term: 'Visibility',
      cn: '业绩可见度 / 预期能见度',
      category: 'operations',
      definition: '未来营收与订单在现有合同支持下可被确信预测的程度与清晰度。',
      pitfall: '常被业余直译为“可见性/知名度”；投行语境中指未来订单确凿度。'
    },
    {
      term: 'Headroom',
      cn: '上行空间 / 估值裕量',
      category: 'operations',
      definition: '当前财务指标（如杠杆率、信贷额度）与监管上限或债务契约之间的安全缓冲空间。',
      pitfall: '字面直译为“净空高度”完全不合金融语境。'
    },
    {
      term: 'Free Cash Flow',
      cn: '自由现金流',
      category: 'operations',
      definition: '经营活动现金流扣除维持业务所需的资本开支后的净流入金额。',
      pitfall: '非账面净利润 (Net Income)。'
    },
    {
      term: 'Gross Margin',
      cn: '毛利率',
      category: 'operations',
      definition: '毛利占营业收入的百分比，体现企业产品定价权与生产壁垒。',
      pitfall: '不可与净利率 (Net Margin) 混为一谈。'
    },
    {
      term: 'Margin Compression',
      cn: '利润率承压 / 毛利收缩',
      category: 'operations',
      definition: '因上游原材料涨价、价格战竞争或研发开支高企导致的利润率下滑。',
      pitfall: '常被业余错译为“边缘压缩”。'
    },
    {
      term: 'Margin Expansion',
      cn: '利润率扩张 / 盈利改善',
      category: 'operations',
      definition: '因规模效应释放或高毛利产品占比提升带来的利润率提升。',
      pitfall: '研报中推动 EPS 超预期上修的关键动力。'
    },
    {
      term: 'Working Capital',
      cn: '营运资本',
      category: 'operations',
      definition: '流动资产减去流动负债，衡量公司短期运营的资金占用。',
      pitfall: '营运资本激增通常意味着存货积压或应收账款账期恶化。'
    },
    {
      term: 'ROIC',
      cn: '投入资本回报率',
      category: 'operations',
      definition: '息前税后净利润占全部投资资本的比例，衡量巴菲特式护城河质量的核心指标。',
      pitfall: 'ROIC 持续高于 WACC 方能真正为股东创造经济增加值 (EVA)。'
    },
    {
      term: 'ROE',
      cn: '净资产收益率',
      category: 'operations',
      definition: '净利润与股东权益的比率，杜邦分析法的核心顶层指标。',
      pitfall: '单纯依靠放大财务杠杆提升的 ROE 蕴含潜在债务风险。'
    },
    {
      term: 'Top-line',
      cn: '营业收入 / 顶线营收',
      category: 'operations',
      definition: '利润表最顶部的总营业收入。',
      pitfall: '与利润表底部的净利润 Bottom-line 形成呼应。'
    },
    {
      term: 'Bottom-line',
      cn: '净利润 / 底线盈利',
      category: 'operations',
      definition: '利润表最底部的归母净利润。',
      pitfall: '字面不能误解为“做人底线”。'
    },
    {
      term: 'Run-rate',
      cn: '年化运行速率 / 年化收入',
      category: 'operations',
      definition: '将单月或单季营收按当前速度线性年化所得出的参考规模。',
      pitfall: '具有季节性波动的行业不能直接年化 Run-rate。'
    },
    {
      term: 'EBITDA',
      cn: '税息折旧及摊销前利润',
      category: 'operations',
      definition: '剔除利息、所得税、折旧与摊销后的核心经营现金利润。',
      pitfall: '巴菲特批评其忽视了维持业务运营必须支出的资本开支。'
    },
    {
      term: 'Cash Conversion Cycle',
      cn: '现金周转期 (CCC)',
      category: 'operations',
      definition: '从垫付生产采购现金到最终收回销售回款的平均天数。',
      pitfall: '负 CCC（如苹果、京东）代表企业免费无息占用上下游资金。'
    },
    {
      term: 'Accretive',
      cn: '增厚型 (增厚每股收益的)',
      category: 'operations',
      definition: '并购交易或股份回购完成后，使标的公司 EPS 提高的效果。',
      pitfall: '反义词为摊薄型 (Dilutive)。'
    },
    {
      term: 'Dilutive',
      cn: '摊薄型 (摊薄每股收益的)',
      category: 'operations',
      definition: '增发新股或高估值收购导致原有股东 EPS 被稀释摊薄。',
      pitfall: '极易引发二级市场股东用脚投票。'
    },
    {
      term: 'De-leveraging',
      cn: '去杠杆 / 减债修复',
      category: 'operations',
      definition: '企业通过偿还债务或出售资产降低资产负债率。',
      pitfall: '去杠杆阶段通常伴随 Capex 缩减与股息回购暂停。'
    },
    {
      term: 'Burn Rate',
      cn: '烧钱速率 (资金消耗率)',
      category: 'operations',
      definition: '创业型公司每月消耗账面现金的净支出速度。',
      pitfall: '直接决定初创企业的生死时速。'
    },
    {
      term: 'Runway',
      cn: '现金跑道 / 现金存续期',
      category: 'operations',
      definition: '当前可用现金储备按当前烧钱速率能维持正常运营的月数。',
      pitfall: '跑道短于 6 个月通常触发紧急折价股权融资。'
    },

    // --- 市场共识与预期差 (Consensus & Variant View) ---
    {
      term: 'Consensus EPS',
      cn: '市场共识每股收益',
      category: 'consensus',
      definition: '买方与卖方分析师对标的公司每股盈利预期的平均中位数基准。',
      pitfall: '非单家机构预测，代表市场主流定价锚。'
    },
    {
      term: 'Variant View',
      cn: '预期差 / 非共识观点',
      category: 'consensus',
      definition: '分析师相对市场主流共识 (Consensus) 产生重大偏离的独家核心推论。',
      pitfall: '不能直译为“变体看法”，它是超额收益 (Alpha) 的来源。'
    },
    {
      term: 'Overhang',
      cn: '压制因素 / 悬顶利空',
      category: 'consensus',
      definition: '因股权减持、监管反垄断调查或债务违约等不确定性，在较长时间内压制股价表现的潜在利空。',
      pitfall: '千万不可直译为“悬垂物”或“伸出部分”。'
    },
    {
      term: 'Catalyst',
      cn: '催化剂 / 行情触发点',
      category: 'consensus',
      definition: '推动资产价格向内在价值迅速修复的具体事件（如新产品发布、财报超预期、FDA获批）。',
      pitfall: '金融学中指特定驱动事件，非化学试剂。'
    },
    {
      term: 'De-risking',
      cn: '风险出清 / 去风险化',
      category: 'consensus',
      definition: '通过计提坏账、出售非核心资产或政策明朗化，消除不确定性使投资逻辑更清晰。',
      pitfall: '常用于指公司基本面最坏时期已过。'
    },
    {
      term: 'Margin of Safety',
      cn: '安全边际',
      category: 'consensus',
      definition: '买入价格与合理内在价值之间的保守折扣空间，防范分析师假设失误。',
      pitfall: '切忌混淆于利润率 (Profit Margin)。'
    },
    {
      term: 'Beat and Raise',
      cn: '业绩超预期并上调指引',
      category: 'consensus',
      definition: '季度实际财务数据击败市场预期，并同步上调下一季度乃至全年业绩指引。',
      pitfall: '美股季报季最强劲的股价催化剂组合。'
    },
    {
      term: 'Guidance',
      cn: '业绩指引 / 盈利展望',
      category: 'consensus',
      definition: '管理层在财报电话会议中对未来财务表现的前瞻性区间指引。',
      pitfall: '指引往往比当季已披露的历史业绩对股价具有更强定价权。'
    },
    {
      term: 'Whisper Number',
      cn: '买方私下共识预期 (私聊预期)',
      category: 'consensus',
      definition: '对冲基金与买方资管私下交流达成的真实预期，常高于官方卖方共识。',
      pitfall: '只击败官方共识但未达 Whisper Number 仍可能引发股价大跌。'
    },
    {
      term: 'TAM',
      cn: '潜在市场全量空间 (Total Addressable Market)',
      category: 'consensus',
      definition: '某项产品或服务在无竞争限制下的理论潜在市场总容量。',
      pitfall: '卖方研报常盲目放大 TAM 假设来合理化高估值泡沫。'
    },
    {
      term: 'Moat',
      cn: '经济护城河',
      category: 'consensus',
      definition: '保护企业长期享有超额投资回报率免受竞争侵蚀的结构性竞争优势。',
      pitfall: '包括专利网络效应、高转换成本、品牌溢价与规模优势。'
    },
    {
      term: 'Pricing Power',
      cn: '产品提价权',
      category: 'consensus',
      definition: '企业在不损失市场份额的前提下转嫁通胀并提高售价的能力。',
      pitfall: '通胀环境中抵御毛利收缩的核心护甲。'
    },
    {
      term: 'Churn Rate',
      cn: '客户流失率',
      category: 'consensus',
      definition: '订阅期内终止续费的客户百分比，SaaS 模式的生命线指标。',
      pitfall: '高流失率会导致获客成本无法在生命周期内收回。'
    },
    {
      term: 'Net Retention Rate',
      cn: '金额净留存率 (NDR)',
      category: 'consensus',
      definition: '扣除流失并包含现有客户增购加购后的营收留存比例（大于 100% 代表负流失）。',
      pitfall: '顶级企业级软件通常维持 115%~130% NDR。'
    },
    {
      term: 'LTV/CAC',
      cn: '客户终身价值获客成本比',
      category: 'consensus',
      definition: '单个客户全生命周期毛利贡献与获取该客户所花费费用的比率。',
      pitfall: '健康标准通常需维持在 3.0x 以上。'
    },
    {
      term: 'Unit Economics',
      cn: '单体经济模型',
      category: 'consensus',
      definition: '衡量单笔订单或单台机器直接营收与可变边际成本的微观盈利能力。',
      pitfall: '单体模型未转正前盲目烧钱规模扩张必然导致崩盘。'
    },
    {
      term: 'Trophy Asset',
      cn: '核心旗舰资产 / 标杆资产',
      category: 'consensus',
      definition: '具备绝版稀缺性、不可复制且长期享有高溢价的优质资产。',
      pitfall: '不可简单视作普通经营性固定资产。'
    },
    {
      term: 'Tailwind',
      cn: '顺风动能 / 行业利好红利',
      category: 'consensus',
      definition: '宏观政策、技术范式转移或人口结构带给标的的外部驱动红利。',
      pitfall: '与逆风阻力 (Headwind) 相对。'
    },
    {
      term: 'Headwind',
      cn: '逆风阻力 / 行业外部利空',
      category: 'consensus',
      definition: '外汇汇率波动、监管风向收紧或供应链扰动造成的外部逆风。',
      pitfall: '研报中分析师归咎短期业绩不达预期的常用理由。'
    },
    {
      term: 'Inflection Point',
      cn: '基本面拐点',
      category: 'consensus',
      definition: '业务经历长期下行磨底后迎来供需反转的战略性拐点。',
      pitfall: '通常是风险回报比最高 (Asymmetric Risk/Reward) 的建仓时机。'
    },

    // --- 机构评级与宏观语气 (Ratings & Stance) ---
    {
      term: 'Overweight',
      cn: '超配 / 跑赢行业 (增持)',
      category: 'ratings',
      definition: '机构建议配置该股票的权重高于其在基准指数中的自然权重，等同于强烈看多。',
      pitfall: '切勿直译为“超重”。'
    },
    {
      term: 'Underweight',
      cn: '低配 / 跑输大市 (减持)',
      category: 'ratings',
      definition: '机构建议在资产组合中给予低于基准指数的仓位，等同于谨慎看空。',
      pitfall: '切勿直译为“体重不足”。'
    },
    {
      term: 'Equal-weight',
      cn: '平配 / 标配 (中性)',
      category: 'ratings',
      definition: '建议给予与基准基数持平的基准配置比例，等同于中性评级。',
      pitfall: '切勿误读为平均分配。'
    },
    {
      term: 'Outperform',
      cn: '跑赢大盘 (增持)',
      category: 'ratings',
      definition: '预测未来 12 个月该股票收益率将显著跑赢对应基准行业指数。',
      pitfall: '麦格理与伯恩斯坦等券商常用评级体系。'
    },
    {
      term: 'Underperform',
      cn: '跑输大盘 (减持)',
      category: 'ratings',
      definition: '预测未来收益率将落后于大盘基准指数。',
      pitfall: '投行在维护上市公司关系时一般极少直接出具 Sell，常用此替代。'
    },
    {
      term: 'Buy',
      cn: '买入评级',
      category: 'ratings',
      definition: '分析师给出的明确看多增持建仓建议，预期上行空间显著。',
      pitfall: '需核对目标价计算基准与时间窗口。'
    },
    {
      term: 'Sell',
      cn: '卖出评级',
      category: 'ratings',
      definition: '建议清仓或大幅减持的明确看空评级。',
      pitfall: '外资投行极为罕见的严厉看空信号。'
    },
    {
      term: 'Hold',
      cn: '持有评级',
      category: 'ratings',
      definition: '建议维持现有仓位，观望基本面催化剂明朗。',
      pitfall: '在机构研报语境中常等同于隐性减持信号。'
    },
    {
      term: 'Base Case',
      cn: '基准情景',
      category: 'ratings',
      definition: '分析师测算发生概率最高的中枢假设情景，对应目标价锚点。',
      pitfall: '与乐观情景 (Bull Case) 及悲观情景 (Bear Case) 互为情景分析三元组。'
    },
    {
      term: 'Bull Case',
      cn: '乐观情景 / 上行极端情景',
      category: 'ratings',
      definition: '假设所有潜在催化剂与商业扩张均完美兑现下的最高目标价预测。',
      pitfall: '用于测算非对称赔率的上行上限。'
    },
    {
      term: 'Bear Case',
      cn: '悲观情景 / 下行下限情景',
      category: 'ratings',
      definition: '假设核心风险全部暴露时的保守估值底线。',
      pitfall: '用于测算投资组合下行本金永久性损失风险。'
    },
    {
      term: 'Hawkish',
      cn: '鹰派立场',
      category: 'macro',
      definition: '央行倾向于加息以控制通胀的紧缩倾向。',
      pitfall: '反义为鸽派立场 (Dovish)。'
    },
    {
      term: 'Dovish',
      cn: '鸽派立场',
      category: 'macro',
      definition: '央行倾向于降息降准以刺激经济增长与就业的宽松偏好。',
      pitfall: '通常是流动性敏感型成长股估值扩张的温床。'
    },
    {
      term: 'Soft Landing',
      cn: '经济软着陆',
      category: 'macro',
      definition: '央行加息抑制通胀的同时成功避免经济陷入严重衰退。',
      pitfall: '不同于硬着陆 (Hard Landing)。'
    },
    {
      term: 'Hard Landing',
      cn: '经济硬着陆',
      category: 'macro',
      definition: '加息过猛导致失业率攀升、企业破产与经济严重衰退。',
      pitfall: '通常伴随股市剧烈抛售与周期股盈利崩溃。'
    },
    {
      term: 'Quantitative Tightening',
      cn: '量化紧缩 (QT)',
      category: 'macro',
      definition: '央行缩减资产负债表规模以抽离市场过剩流动性。',
      pitfall: '往往加剧金融机构流动性摩擦。'
    },
    {
      term: 'Yield Curve Inversion',
      cn: '收益率曲线倒挂',
      category: 'macro',
      definition: '短端国债利率高于长端国债利率，历史上极为准确的经济衰退前兆。',
      pitfall: '不可简单误读为债市崩盘。'
    },
    {
      term: 'Risk-off',
      cn: '避险情绪升温',
      category: 'macro',
      definition: '投资者规避权益资产，抛售股票买入黄金、美债或现金避险。',
      pitfall: '与追逐风险的 Risk-on 互为情绪镜像。'
    }
  ];

  // 2. 文本中投行术语自动扫描器
  function rcsDetectFinancialTerms(text) {
    if (!text || typeof text !== 'string') return [];

    const matches = [];

    RCS_FINANCIAL_GLOSSARY.forEach((entry) => {
      const esc = escapeReg(entry.term);
      let regex;
      // Buy/Sell/Hold 等普通日常动词需保持大写或评级语境，避免一般动词（如 "buy time"、"hold cash"）产生假阳性
      if (entry.term === 'Buy' || entry.term === 'Sell' || entry.term === 'Hold') {
        regex = new RegExp(`(?:\\b(?:reiterate|maintain|upgrade|downgrade|stance on|rating)\\s+(?:our\\s+)?(?:a\\s+)?${esc}\\b|\\b${esc}\\s+(?:rating|stance|recommendation)\\b|\\b${esc}\\b)`);
      } else {
        regex = new RegExp(`(^|[^a-zA-Z0-9])${esc}(?![a-zA-Z0-9])`, 'i');
      }
      if (regex.test(text)) {
        matches.push(entry);
      }
    });

    return matches;
  }

  // 3. 研报共识财务指标与目标价自动抽取器
  function rcsExtractConsensusMetrics(text) {
    if (!text || typeof text !== 'string') return [];

    const metrics = [];

    // 匹配机构评级 (Overweight, Underweight, Outperform, Underperform, Equal-weight, Neutral, Buy, Sell, Hold)
    const ratingRegex = /\b(Overweight|Underweight|Outperform|Underperform|Equal-weight|Neutral|Buy|Sell|Hold)\b/i;
    const ratingMatch = text.match(ratingRegex);
    if (ratingMatch) {
      metrics.push({
        type: 'rating',
        label: '机构评级',
        value: ratingMatch[1],
        snippet: ratingMatch[0]
      });
    }

    // 匹配目标价 (Price Target / PT / TP)
    const ptRegex = /\b(?:price target|target price|PT|TP)\b(?:\s+(?:of|at|to|raised to|cut to))?\s*([$¥€£]?\s*[0-9]+(?:\.[0-9]+)?)/gi;
    let m;
    while ((m = ptRegex.exec(text)) !== null) {
      metrics.push({
        type: 'price_target',
        label: '目标价 (PT)',
        value: m[1].replace(/\s+/g, ''),
        snippet: text.slice(Math.max(0, m.index - 20), Math.min(text.length, m.index + m[0].length + 20)).trim()
      });
    }

    // 匹配估值倍数 (e.g. 32x FY26 P/E, 28x, 24x P/E, 14.5x EV/EBITDA)
    const multRegex = /([0-9]+(?:\.[0-9]+)?\s*x)(?:\s+(?:FY[0-9]{2,4}\s+)?(?:P\/E|EV\/EBITDA|EV\/Sales|P\/B|forward|multiple))?/gi;
    while ((m = multRegex.exec(text)) !== null) {
      metrics.push({
        type: 'multiple',
        label: '估值倍数',
        value: m[1].replace(/\s+/g, ''),
        snippet: text.slice(Math.max(0, m.index - 20), Math.min(text.length, m.index + m[0].length + 20)).trim()
      });
    }

    // 匹配复合增速或百分比 (e.g. 25% YoY, 45% revenue CAGR)
    const yoyRegex = /([+-]?[0-9]+(?:\.[0-9]+)?%)\s*(?:(?:revenue|earnings|EPS)\s+)?(?:YoY|CAGR|growth|margin)/gi;
    while ((m = yoyRegex.exec(text)) !== null) {
      metrics.push({
        type: 'growth',
        label: '增速/复合增速',
        value: m[1],
        snippet: text.slice(Math.max(0, m.index - 20), Math.min(text.length, m.index + m[0].length + 20)).trim()
      });
    }

    return metrics;
  }

  // 4. 渲染专属「投行财务估值深度卡」HTML (适配 621×828 卡片工坊)
  function rcsRenderFinancialGlossaryCard(terms, opts = {}) {
    if (!Array.isArray(terms) || !terms.length) return '';

    const displayTerms = terms.slice(0, 3);
    const itemsHtml = displayTerms.map((t, idx) => `
      <div class="fin-term-item">
        <div class="fin-term-header">
          <span class="fin-term-en">${escapeHtml(t.term)}</span>
          <span class="fin-term-cn">${escapeHtml(t.cn)}</span>
          <span class="fin-term-badge">${escapeHtml(t.category.toUpperCase())}</span>
        </div>
        <p class="fin-term-def">${escapeHtml(t.definition)}</p>
        <div class="fin-term-pitfall">
          <span class="pitfall-tag">⚠ 避坑提示:</span>
          <span>${escapeHtml(t.pitfall)}</span>
        </div>
      </div>
    `).join('');

    return `
      <div class="financial-card-box">
        <div class="seg-label">INSTITUTIONAL GLOSSARY · 投行研报术语解密</div>
        <div class="fin-card-intro">掌握买方/卖方核心估值黑话，透视机构超额预期差：</div>
        <div class="fin-terms-container">${itemsHtml}</div>
        <div class="fin-card-footer">投行精读专属装置 · 拒绝业余直译</div>
      </div>
    `;
  }

  // 5. 渲染速查抽屉/小胶囊组件 HTML (用于训练端)
  function rcsRenderFinancialDrawerHtml(terms = [], metrics = []) {
    return `
      <div class="fin-drawer-body">
        ${metrics.length ? `
          <div class="fin-section-title">📊 检出研报共识指标</div>
          <div class="fin-metrics-grid">
            ${metrics.map(m => `
              <div class="fin-metric-pill">
                <span class="metric-lbl">${escapeHtml(m.label)}</span>
                <strong class="metric-val">${escapeHtml(m.value)}</strong>
              </div>
            `).join('')}
          </div>
        ` : ''}

        <div class="fin-section-title" style="margin-top:14px">📖 华尔街核心专业术语 (${terms.length})</div>
        <div class="fin-terms-list">
          ${terms.length ? terms.map(t => `
            <div class="fin-drawer-term-row">
              <div class="fin-row-top">
                <strong class="fin-en">${escapeHtml(t.term)}</strong>
                <span class="fin-cn">${escapeHtml(t.cn)}</span>
              </div>
              <p class="fin-desc">${escapeHtml(t.definition)}</p>
              <div class="fin-pitfall-box">💡 避坑：${escapeHtml(t.pitfall)}</div>
            </div>
          `).join('') : '<p class="fin-empty">当前选段未检出典型预设金融专有行话</p>'}
        </div>
      </div>
    `;
  }

  function escapeReg(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  const exp = {
    RCS_FINANCIAL_GLOSSARY,
    rcsDetectFinancialTerms,
    rcsExtractConsensusMetrics,
    rcsRenderFinancialGlossaryCard,
    rcsRenderFinancialDrawerHtml
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exp;
  } else {
    Object.assign(global, exp);
  }
})(typeof window !== 'undefined' ? window : globalThis);
