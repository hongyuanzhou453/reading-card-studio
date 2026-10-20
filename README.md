# Reading Card Studio · 投行研报与商业英语精读工坊

> 本仓库为面向高阶英语学习者与商业投研人士的**内容编辑工作台 + AI 交互精读教练**。
> 深度打通 [外资研报智能分析系统 (foreign-research-reports)](https://github.com/hongyuanzhou453/foreign-research-reports)，构建“一手研报语料检索 → 纯净正文抽取 → Slicer 黄金切片 → 5 轮 AI 精读对练 → 生词与错题沉淀”的闭环学习生态。

---

## 🌟 核心双模式与功能矩阵

### 1. 🎯 交互式精读训练 (`/train.html`)

支持 **「单篇精读」** 与 **「多篇宏观对比」** 双模式自由切换：

- **⚔️ 多篇研报宏观对比模式（Comparative Reading · 独家重磅）**：
  - **双槽位独立录入与容量监控**：提供研报 A 与研报 B 独立输入槽位、券商评级标签与字数健康指示条（50–350 词最佳容量）；
  - **5 轮预期差博弈专精弧线 (`ARC_COMPARE_5`)**：
    1. **第 1 轮 · 核心评级与共识基准 (Rating & Consensus Anchor)**：识别两家机构对标的资产的评级、目标价与对市场共识的偏离方向（A 看多 vs B 谨慎）；
    2. **第 2 轮 · 认识论对冲与确信度温差 (Hedging Nuance & Conviction Gap)**：剖析两家机构在语用语气、情景分析（base case vs bull/bear case）与约束条件从句上的审慎度温差（conviction gap）；
    3. **第 3 轮 · 关键假设与风险防御对决 (Assumption Clash & Downside Defense)**：剖析两家机构在核心商业变量（如 ASP 价格预期、毛利率杠杆、供应链交付、下游客户 capex）上的假设决裂与防御性让步（`despite` / `that said`）；
    4. **第 4 轮 · 估值模型与传导逻辑分野 (Valuation Transmission & Multiple Divergence)**：对比两家机构由催化剂到财务报表再到估值倍数（P/E, EV/EBITDA, DCF WACC）的因果传导分歧，理清目标价差距的财务来源（EPS 预测差还是 Multiple 乘数扩张差）；
    5. **第 5 轮 · 买方视角决策与横向综合输出 (Buy-side Synthesis & Comparative Note)**：中文复述两家机构核心分歧与论证盲区 + 撰写 **40–60 词 Institutional Comparative Memo** 风格的英文比较备忘录；
  - **沉浸式双栏伴读与题文联动**：阅读器支持「研报 A / 研报 B / 双栏并排 (Side-by-Side)」无缝切换，打标 `¶ A-1`, `¶ B-1`，引文点击跨栏自动定位并高亮；
  - **离线虚构示例**：内置英伟达虚构教学示例（Analyst A 买入 vs Analyst B 平配，不代表任何机构观点），离线即开即练（D-009）；
  - **NotebookLM 多空双雄闭门辩论播客**：一键导出 `comparative_debate` Prompt，在 Google NotebookLM Audio Overview 中让两位主播分别扮演机构 A 与 B 首席分析师展开激烈逻辑交锋。
- **🏢 投行研报单篇专精模式 (`ARC_RESEARCH_5` / `ARC_RESEARCH_3`)**：
  - 针对外资投行卖方研报（Sell-side Research）高信息密度、认识论对冲（Epistemic Hedging）与估值传导链特征，专精拆解预期差、情景边界、防御性让步与 30–50 词机构 Morning Note 执行摘要。
- **📚 外资研报智库选材抽屉 (`research_picker.js`)**：
  - 本地直连外资研报库（端口 8765），聚合 34,000+ 篇高盛、大摩、小摩等顶级外资研报；
  - **「⚔️ 机构对比精选组」标签页**：调取 `/api/study-pairs` 接口，支持全库动态关键词挖掘与即时分类芯片筛选，内置英伟达、苹果、美联储、比亚迪等标杆对决组；
  - 4 大常规精选推荐流（宏观策略、前沿科技与芯片、跨国巨头深度、消费出海）+ 全库即时关键词检索；
  - 支持「🏢 填入研报 A」与「🏢 填入研报 B」定向槽位注入。
- **✂️ 长文智能切片器 (`slicer.js`)**：
  - 针对 1000~3000 词长研报，本地测算认识论语气（Hedging）、转折论证（Logic）、长难句密度（Syntax）与语篇完整性四维价值，推荐 150~380 词黄金选段。
- **📖 划词点查与个人生词本闭环 (`vocab.js`)**：
  - 零网络依赖的轻量气泡查词（音标、原形、投行专业释义与原生长音伴读）；
  - 内置 250+ 投行研报与经济学人高频核心金融词汇（覆盖 `capex`, `rerating`, `derating`, `divergence`, `dispersion`, `consensus`, `headwind`, `ebitda`, `moat`, `overhang` 等）；
  - 支持一键导出符合 RFC 4180 双引号转义标准的 **Anki CSV 卡片包**。
- **🎯 弱点档案与 NotebookLM 协同包 (`ledger.js`)**：
  - 自动捕获需强化错题，新增 `comparative_divergence` (机构对比与分歧) 专属考点归类；
  - 一键导出专为 Google NotebookLM 调优的双人播客（Audio Overview）Prompt 指令与精读智库源。
- **🔊 原生 Web Speech 伴读引擎 (`tts.js`)**：
  - 单句防截断智能切分、英/美双音色优选、单句流水线队列与视口跟随；
  - **双角色多模态伴读流水线 (`playComparative`)**：研报 A（美音）与研报 B（英音）交替演播，营造华尔街首席分析师双向辩论沉浸听感。

### 2. 🗂 精读制卡工作台 (`/`)
- 粘贴英文原文 → 智能生成精读初稿 → **程序严格校验**（引文逐字存在性、干扰项陷阱 9 分类核验、字符预算防溢出）→ 人工审校（带内容指纹绑定与 AI Critic 深度审校补丁体系）→ 过发布门禁；
- **三大出版与媒体排版风格**：
  - **FT 典雅报纸风 (`ft`)**：标志性三文鱼粉纸底、庄重衬线体、双线铅印排版；
  - **Bloomberg 终端暗黑风 (`bloomberg`)**：黑曜石高对比背景、晶体白正文、荧光绿高亮；
  - **Monocle 杂志风 (`monocle`)**：北欧冷白极简纸底、细单线极简构图；
- 导出小红书 3:4 比例超清套图（1242×1656 PNG）。

---

## 🏗️ 项目架构

```
.
├── start_learning_ecosystem.sh  # 研报库 × 精读工坊一键协同生态启动脚本
├── README.md                    # 项目总体说明文档
├── HANDOFF.md                   # 深度工程交接文档与维护指南
├── demos/                       # 真实研报精读草稿与样例库
│   ├── README.md                # 真实版权素材使用约定
│   ├── jpm-macro-2026-08-03.json# J.P. Morgan 宏观研报示范精读草稿
│   └── cards/                   # 导出示范样张
├── 精读示例截图/                 # 核心界面与卡片视觉效果截图
└── reading-card-studio/         # 精读工坊核心工程代码
    ├── server.js                # 本地静态服务 + DeepSeek API 代理（零 npm 依赖）
    ├── package.json             # 项目元信息（Node >= 18）
    ├── CLAUDE.md                # 架构设计原则、契约阈值与三条红线约定
    ├── test.js                  # 319 项全功能自动化回归测试套件 (28 个测试大项)
    ├── public/                  # 前端静态源码
    │   ├── index.html           # 制卡工坊主页
    │   ├── train.html           # 交互式精读训练主页（单篇精读 + 多篇宏观对比）
    │   ├── manifest.webmanifest # PWA 独立安装清单配置
    │   ├── sw.js                # 原生离线 Service Worker 缓存脚本 (rcs-v5-cache)
    │   ├── css/style.css        # 全局设计规范、双栏排版、主题与自适应微调样式
    │   └── js/                  # 模块化纯原生 JavaScript 引擎库
    │       ├── research_picker.js # 研报智库选材抽屉、对比组装载与跨项目通信桥接
    │       ├── slicer.js        # 长文四维教学价值测算与黄金切片器
    │       ├── vocab.js         # 即时划词点查、词干还原与生词宝库
    │       ├── tts.js           # 原生 Web Speech 朗读伴读引擎
    │       ├── ledger.js        # 弱点错题沉淀与 NotebookLM 协同包（含多空辩论 Prompt）
    │       ├── train.js         # 5 轮技能递进、投行专精与多篇对比出题批改核心业务流
    │       ├── typeset.js       # 出版级美学排版微调与孤字消除器
    │       ├── financial_glossary.js # 华尔街财务估值行话库与核心指标抽取器
    │       ├── retention_calendar.js # 学习热力图与艾宾浩斯复习日历
    │       ├── briefing.js      # 双语精读执行简报与长图拼接器
    │       ├── cloze.js         # 智能完形填空与主动回忆流
    │       ├── shadow.js        # 原生口语跟读与发音评测
    │       ├── dashboard.js     # 个人能力画像与成长看板 (5 维 SVG 雷达图)
    │       ├── srs.js           # 艾宾浩斯间隔重复闪卡流 (SM-2)
    │       ├── syntax.js        # 长难句句法挂靠弧线图 (SVG 贝塞尔拓扑)
    │       ├── cleaner.js       # 研报/外刊 PDF 深度清洗管道
    │       ├── prompt.js        # 制卡数据契约与 System Prompt 定义
    │       ├── validate.js      # 形式合规性与排版预算程序校验器
    │       ├── critic.js        # AI Critic 深度审校与补丁合成引擎
    │       ├── render.js        # 卡片 DOM 组装与自适应排版
    │       └── export.js        # 高清光栅化导出引擎
```

---

## ⚡ 快速启动

### 运行环境
- Node.js ≥ 18（使用内置 `fetch`、零外部 npm 依赖）
- 现代 Chromium 内核浏览器

### 1. 独立启动精读工坊 (4870 端口)
```bash
cd reading-card-studio
node server.js
```
访问：
- **精读教练**：`http://127.0.0.1:4870/train.html`
- **制卡工坊**：`http://127.0.0.1:4870/`

### 2. 一键启动研报 × 英语协同生态
```bash
./start_learning_ecosystem.sh
```
该脚本将一键拉起研报浏览器服务（8765 端口）与精读工坊服务（4870 端口），并在默认浏览器中自动打开双端协同工作台。

---

## 🧪 自动化测试套件

本项目配备了完整的自动化回归测试（涵盖契约一致性、基准回归、注入错误有效性、边界鲁棒性、Slicer、TTS、Vocab、研报智库协同、投行专精模式、宏观对比、完形填空、印章、口语评测、看板、SRS、封面、句法弧线、PDF 清洗、出版排版、财务术语、热力图日历、执行简报长图以及 AI4S 论文专精与跨模块全链路闭环）：

```bash
cd reading-card-studio
node test.js
```

运行结果输出：
```text
[1] 契约一致性
[2] 基准回归
[3] 检查项有效性（注入错误必须报出）
[4] 边界与鲁棒（畸形数据不能崩）
[5] 辅助工具与导出
[6] AI 深度审校 (Critic)
[7] 弱点档案与 NotebookLM 协同包
[8] 长文智能切片与黄金选段建议器
[9] 语音朗读与多模态伴读引擎 (Web Speech TTS)
[10] 划词即查与生词本引擎 (Vocab Ledger)
[11] 版式美学与排版自适应 (Visual Typography & Dynamic Fitting)
[12] 离线 PWA 与移动端手势 (PWA & Touch Gestures)
[13] 研报智库选材与生态协同 (Research Library & Ecosystem Bridge)
[14] 投行研报精读专精模式 (Institutional Research Track)
[15] 多篇研报宏观对比模式 (Comparative Reading Track)
[16] 智能完形填空与主动回忆流 (Cloze Retrieval & Active Recall)
[17] 创作者印章美学与荧光笔高亮 (Creator Styling & Highlighting)
[18] 原生口语跟读与发音评测 (Shadowing & Pronunciation)
[19] 个人精读成长画像与资产看板 (Mastery Dashboard & Progress Analytics)
[20] 艾宾浩斯间隔重复与遗忘曲线复习流 (Spaced Repetition & SRS Flashcards)
[21] 小红书爆款封面模板与移动端相册一键保存 (Viral Cover Studio & Mobile Photo Saver)
[22] 长难句句法树状图与挂靠修饰弧线可视化 (Syntax Dependency Arcs & Chunk Visualizer)
[23] 研报/外刊 PDF 复制断词与合规噪声智能深度清洗管道 (Smart PDF Ingestion Pipeline)
[24] 【出版级美学】排版自适应微调与孤字消除器 (Smart Typesetting & Orphan Eliminator)
[25] 【专业研报】华尔街财务估值术语库与核心指标抽取器 (Financial Glossary Hub & Consensus Extractor)
[26] 【学习进阶】精读学习热力图与艾宾浩斯复习日历 (Study Heatmap & Retention Calendar)
[27] 【跨端沉淀】双语精读执行简报与社交竖向长图拼接器 (Executive Briefing & Social Strip Stitcher)
[28] 【跨模块全链路闭环】AI4S 科研论文专精与错题-闪卡-成长画像契约集成 (AI4S Track & Cross-Module Contract Integration)

==============================================
✓ 全部 319 项通过
```

---

## 🚫 项目开发三条红线

1. **API Key 安全**：API Key 仅保存在用户浏览器的 `localStorage` 中，经由本地轻量代理转发，严禁写进代码、提交至 Git 或输出到控制台日志中；
2. **版权素材隔离**：示例素材必须原创或公版；投行研报等受版权保护素材仅供私人自用学习，严禁作为演示示例写进公共前端代码中；
3. **英文原文不可变**：输入原文在卡片与训练流程中保持连续逐字真实（Strict Continuous Substring），绝不允许模型擅自改写或篡改。
