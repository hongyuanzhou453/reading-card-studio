# Reading Card Studio · 投行研报与商业英语精读工坊

> 本仓库为面向高阶英语学习者与商业投研人士的**内容编辑工作台 + AI 交互精读教练**。
> 深度打通 [外资研报智能分析系统 (foreign-research-reports)](https://github.com/hongyuanzhou453/foreign-research-reports)，构建“一手研报语料检索 → 纯净正文抽取 → Slicer 黄金切片 → 5 轮 AI 精读对练 → 生词与错题沉淀”的闭环学习生态。

---

## 🌟 核心双模式与功能矩阵

### 1. 🎯 交互式精读训练 (`/train.html`)
- **5 轮技能递进训练弧线**：
  1. **第 1 轮 · 核心判断与整体理解**：定位核心观点、语境猜词、句子主干与代词指代；
  2. **第 2 轮 · 审慎措辞与语气强弱**：识别认识论 Hedging（`base case`, `rule out`, `could`, `not necessarily` 等确信度梯级）；
  3. **第 3 轮 · 让步与转折结构**：剖析 `while`, `even if`, `that said` 在论证中的逻辑功能；
  4. **第 4 轮 · 隐藏因果与推论**：因果链还原、反事实推断与逻辑有效性检视；
  5. **第 5 轮 · 综合输出**：中文复述核心论证 + 借用原文地道表达撰写 30–50 词英文摘要。
- **📚 外资研报智库选材抽屉 (`research_picker.js`)**：
  - 本地直连外资研报库（端口 8765），聚合 28,000+ 篇高盛、大摩、小摩等顶级外资研报；
  - 4 大精选推荐流（宏观与策略、前沿科技与芯片、跨国巨头深度、消费与出海）+ 全库即时关键词检索；
  - 无缝联动 Slicer 测算黄金段落，一键采纳注入训练。
- **✂️ 长文智能切片器 (`slicer.js`)**：
  - 针对 1000~3000 词长研报，本地测算认识论语气（Hedging）、转折论证（Logic）、长难句密度（Syntax）与语篇完整性四维价值，推荐 150~380 词黄金选段。
- **📖 划词点查与个人生词本闭环 (`vocab.js`)**：
  - 零网络依赖的轻量气泡查词（音标、原形、投行专业释义与原生长音伴读）；
  - 内置 200+ 投行研报与经济学人高频核心金融词汇（覆盖 `capex`, `rerating`, `underweight`, `monetization`, `inflection`, `visibility` 等）；
  - 支持一键导出符合 RFC 4180 双引号转义标准的 **Anki CSV 卡片包**。
- **🎯 弱点档案与 NotebookLM 协同包 (`ledger.js`)**：
  - 自动捕获需强化错题，五维智能考点分类；
  - 一键导出专为 Google NotebookLM 调优的双人播客（Audio Overview）Prompt 指令与精读智库源。
- **🔊 原生 Web Speech 伴读引擎 (`tts.js`)**：
  - 单句防截断智能切分、英/美双音色优选、单句流水线队列与视口跟随。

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
    ├── test.js                  # 184 项全功能自动化回归测试套件
    ├── public/                  # 前端静态源码
    │   ├── index.html           # 制卡工坊主页
    │   ├── train.html           # 交互式精读训练主页
    │   ├── manifest.webmanifest # PWA 独立安装清单配置
    │   ├── sw.js                # 原生离线 Service Worker 缓存脚本
    │   ├── css/style.css        # 全局设计规范、排版主题与自适应微调样式
    │   └── js/                  # 模块化纯原生 JavaScript 引擎库
    │       ├── research_picker.js # 研报智库选材抽屉与跨项目通信桥接
    │       ├── slicer.js        # 长文四维教学价值测算与黄金切片器
    │       ├── vocab.js         # 即时划词点查、词干还原与生词宝库
    │       ├── tts.js           # 原生 Web Speech 朗读伴读引擎
    │       ├── ledger.js        # 弱点错题沉淀与 NotebookLM 协同包
    │       ├── train.js         # 5 轮技能递进出题与批改核心业务流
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

本项目配备了完整的自动化回归测试（涵盖契约一致性、基准回归、注入错误有效性、边界鲁棒性、Slicer、TTS、Vocab 及研报智库协同）：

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

==============================================
✓ 全部 184 项通过
```

---

## 🚫 项目开发三条红线

1. **API Key 安全**：API Key 仅保存在用户浏览器的 `localStorage` 中，经由本地轻量代理转发，严禁写进代码、提交至 Git 或输出到控制台日志中；
2. **版权素材隔离**：示例素材必须原创或公版；投行研报等受版权保护素材仅供私人自用学习，严禁作为演示示例写进公共前端代码中；
3. **英文原文不可变**：输入原文在卡片与训练流程中保持连续逐字真实（Strict Continuous Substring），绝不允许模型擅自改写或篡改。
