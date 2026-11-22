"""Canonical factors v1 (Claude C-015, 2026-10-27). One question per factor, any sector.

Each entry: id, zh name, what belongs here, what does not (goes elsewhere).
Used by list_factor_names.py (to seed the dictionary) and check_dictionary.py.
"""

CANON = [
    # demand, price, cost, margin
    ("DEMAND", "终端需求与销量", "需求、销量、出货、客流、订单、换机周期、储能/乘用车需求", "客户的 AI 算力开支 → AI_DEMAND"),
    ("PRICING", "产品价格与折扣", "提价、降价、促销、价格战、批价、ASP（存储芯片价格除外）", "存储价格 → MEM_PRICE；金价 → GOLD_PRICE"),
    ("COST", "原料与成本", "原料、元器件、内存成本上涨（对买方）、运费、成本通胀", "存储厂商自己的售价 → MEM_PRICE"),
    ("MARGIN", "利润率与经营杠杆", "毛利率、营业利润率、经营杠杆、费用率、高毛利业务结构", "只因价格引起的毛利变化仍可放这里"),
    # supply, capex, competition, product
    ("CAPACITY", "产能与供给", "扩产、产能约束、产能利用率、良率、新厂投产、供给纪律", "HBM 挤占产能 → MEM_HBM"),
    ("CAPEX_OWN", "公司自身的投入与资本开支", "公司自己的资本开支、AI 投入、新业务投入、实体 AI 资本投入", "客户的 AI 资本开支 → AI_DEMAND"),
    ("COMPETITION", "竞争格局与份额", "竞争、份额、对手动作、ASIC 竞争、电商竞争", ""),
    ("PRODUCT", "产品与技术周期", "新品、新架构爬坡、技术领先、路线图、电池技术", "药品管线 → PHARMA_PIPELINE"),
    ("CHANNEL", "渠道与库存", "渠道库存、去库存、直销改革、配额、经销商", ""),
    ("BRAND", "品牌与 IP 热度", "品牌、IP、热度、高净值客群", ""),
    ("OVERSEAS", "海外扩张与海外业务", "海外业务、出海、海外门店", "关税 → GEOPOLITICS"),
    # policy, macro, finance
    ("REGULATION", "政策、监管与补贴", "监管、反垄断、补贴与抵免、医保与集采、实体清单以外的国内政策", "出口管制、关税、实体清单 → GEOPOLITICS"),
    ("GEOPOLITICS", "地缘、关税与出口管制", "关税、出口管制、实体清单、地缘冲突", ""),
    ("FX", "汇率", "汇率、本币升值或贬值", ""),
    ("MACRO_ENV", "宏观与消费环境", "地产、财富效应、宏观增长、消费信心", "利率 → RATES；通胀 → INFLATION"),
    ("RATES", "利率路径", "加息、降息、利率预期、美联储路径", ""),
    ("INFLATION", "通胀", "通胀、CPI、价格水平", ""),
    ("VALUATION", "估值与预期", "估值、已定价、市场预期、风险回报", ""),
    ("SHAREHOLDER", "股东回报", "回购、分红、注销", ""),
    ("CAPITAL", "融资、上市与资本结构", "ADR 上市、新股发行、分拆、融资", ""),
    ("GOVERNANCE", "管理层、员工与治理", "管理层变动、员工奖金、劳资", ""),
    ("PARTNERSHIP", "合作、授权与大客户", "合作、授权、客户合同（存储长约除外）、产品合作", "存储长约 → MEM_LTA"),
    # AI and internet
    ("AI_DEMAND", "客户的 AI 需求与算力开支", "客户 AI 资本开支、推理需求、AI 计算需求、AI 泡沫担忧", ""),
    ("AI_MONETIZATION", "自身 AI 产品与变现", "AI 应用、AI 搜索、AI 广告、Copilot、智能体、AI 付费", "云业务收入 → CLOUD"),
    ("CLOUD", "云业务", "Azure、阿里云、AI 云、算力分配给云客户", ""),
    ("ADS", "广告", "广告收入、广告加载率、广告疲弱", "AI 广告产品 → AI_MONETIZATION"),
    ("GAMES", "游戏", "游戏收入、新游戏、游戏流水", ""),
    ("ECOMMERCE", "电商与本地生活", "电商、即时零售、外卖、到店", ""),
    ("AUTONOMY", "智驾与 Robotaxi", "FSD、自动驾驶、Robotaxi、Cybercab", ""),
    # semis and memory
    ("MEM_PRICE", "存储价格与周期", "DRAM、NAND 的合约价与现货价，存储周期的位置与见顶时间", "HBM 定价 → MEM_HBM"),
    ("MEM_LTA", "存储长期供货协议", "长约、固定量与固定价、价格底与上限", ""),
    ("MEM_HBM", "HBM", "HBM 定价、认证、份额、技术竞争、挤占普通 DRAM 产能", ""),
    ("PACKAGING", "先进封装", "CoWoS、封装产能、封装良率", ""),
    # other sectors
    ("PHARMA_PIPELINE", "临床与管线", "临床数据、管线、授权交易（BD）", ""),
    ("GOLD_PRICE", "金价", "金价、央行购金", ""),
]

IDS = {c[0] for c in CANON}
