# HANDOFF — Reading Card Studio 历史工程背景

> 当前协作入口：每轮先读 [AGENTS.md](./AGENTS.md) 和 [AGENT_STATUS.md](./AGENT_STATUS.md)。本文件保留工程背景；下文日期、测试数量与功能结论是历史快照，不代替当前任务板或本次验证结果。

> 2026-10-21 整理：整个 English 项目的入口见 [README.md](./README.md)，课程与书架工具见 [scripts/README.md](./scripts/README.md)，文档见 [docs/README.md](./docs/README.md)。Studio 已按 [D-010](./docs/decisions/D-010-studio-freeze.md) 冻结新功能；其下述功能清单不是学员产品的开发清单。

> 工程快照日期：2026-10-07 · 工作目录：`/Users/zhouhongyuan/Desktop/English`
> GitHub 私有仓库：`https://github.com/hongyuanzhou453/reading-card-studio`
> 维护 Studio 时：先读 [应用约定](./reading-card-studio/CLAUDE.md)，改后运行 `cd reading-card-studio && node test.js`，按实际输出记录结果；319 项是历史数量。仅整理文档不要求跑应用回归。

---

## 1. 系统现状与最新里程碑

- **最新进展 (2026-10)**：**全方位深度优化与高阶功能矩阵交付**，覆盖 28 个测试大项，AI4S 科研论文专精、多篇研报宏观对比模式、投行财务估值抽取、艾宾浩斯复习日历与本地 **[外资研报智能分析系统 (foreign-research-reports)](https://github.com/hongyuanzhou453/foreign-research-reports)** 达到无缝协同。
  - **全库 3.4 万篇研报动态对比挖掘**：研报库 `/api/study-pairs?q=...` 支持对任意公司或主题（如 NVDA, 苹果, 比亚迪, ASML, 降息）动态匹配不同顶级投行的对决研报；
  - **华尔街财务估值术语库与共识抽取 (`financial_glossary.js`)**：内置 70+ 核心行话（WACC, EV/EBITDA, Rerating, Capex 等），智能抽取目标价 (PT)、评级与估值倍数；
  - **出版级美学排版与防孤字消除 (`typeset.js`)**：智能消除排版孤字掉行、8px 基准网格与安全辅助线、828px 临界高度弹性回缩自适应；
  - **艾宾浩斯复习日历与年度贡献热力图 (`retention_calendar.js`, `srs.js`)**：365 天 GitHub 风格 SVG 热力图、连续打卡天数统计与未来 14 天到期复习负荷预测；
  - **双语精读执行简报与社交长图拼接 (`briefing.js`)**：一键生成适配 Notion/Obsidian 高密度双语简报，纯前端 Canvas 无损拼接小红书/知乎爆款竖向长图；
  - **长难句句法挂靠弧线图 (`syntax.js`) 与 原生口语跟读评测 (`shadow.js`)**；
  - **自动化测试套件扩充至 319 项（28 个测试大项，100% 全部通过）**。
- **零 npm 运行时依赖与零构建契约**：
  - 前端为纯原生 Vanilla JS 全局脚本，切勿引入 Webpack/Vite/Rollup 等构建打包器；
  - 服务端使用 Node.js 18+ 内置原生 `http` 模块，保持单文件极简架构。

---

## 2. 核心模块与文件地图

| 文件路径 | 职责定位 | 维护要点与红线约束 |
|---|---|---|
| `reading-card-studio/server.js` | 静态服务 + DeepSeek API 代理 | 仅监听 `127.0.0.1:4870`；API Key 绝不落盘；放行环回地址 HTTP 以支持本地模型。 |
| `reading-card-studio/public/train.html` | 精读训练模式前端单页 | 5 轮单篇/对比对练主界面；引入 `research_picker.js`、`tts.js`、`vocab.js` 等核心引擎。 |
| `reading-card-studio/public/index.html` | 精读制卡工坊前端单页 | 小红书尺寸（1242×1656）套图制作；人工审校与门禁系统。 |
| `reading-card-studio/public/js/research_picker.js` | 研报智库选材与跨项目桥接 | 连接 `http://127.0.0.1:8765`；支持 4 类推荐流、即时标的挖掘与对比精选；联动 A/B 槽位与 Slicer 黄金切片。 |
| `reading-card-studio/public/js/slicer.js` | 长文智能切片建议器 | 纯前端四维教学价值测算；严格遵循连续逐字子串原则（Strict Continuous Substring）。 |
| `reading-card-studio/public/js/tts.js` | 原生 Web Speech 伴读引擎 | 句子级防截断调度、双角色多模态流水线 (`playComparative`)、单段/选句独立音色匹配。 |
| `reading-card-studio/public/js/vocab.js` | 划词点查与生词本引擎 | 三级阶梯匹配（Deck教研 > 内置核心词库 > 词干派生）；收录 250+ 高频金融专精词汇；RFC 4180 Anki CSV 导出。 |
| `reading-card-studio/public/js/ledger.js` | 弱点错题与 NotebookLM 协同 | 6 维考点分类（含 `comparative_divergence`）；导出带段落编号锚点的 Markdown 专精源与多空辩论播客调优 Prompt。 |
| `reading-card-studio/public/js/train.js` | AI 精读教练业务流 | 5 轮单篇进阶、投行专精与多篇宏观对比对练；弱点追打机制；每题上限 3 次追问；整场总评生成。 |
| `reading-card-studio/public/js/typeset.js` | 出版级美学排版与孤字消除 | 纯原生 HTML 防孤字掉行处理、8px 经典网格、小红书安全区辅助线与临界高度自适应。 |
| `reading-card-studio/public/js/financial_glossary.js` | 财务估值行话库与共识指标 | 收录 70+ 外资投行专业财务词汇与避坑提示；智能抽取评级、目标价 (PT) 与估值倍数。 |
| `reading-card-studio/public/js/retention_calendar.js` | 贡献热力图与复习排程日历 | 365 天 GitHub 风格 SVG 热力图、打卡连击统计与 SM-2 未来 14 天复习负荷预测。 |
| `reading-card-studio/public/js/briefing.js` | 执行简报与长图拼接器 | 生成双语 Markdown 执行简报；纯原生 Canvas 竖向长图无损拼接导出。 |
| `reading-card-studio/public/js/cloze.js` | 智能完形填空与主动回忆流 | 考点自适应挖空、提示掩码、即时翻牌判定与失误转错题。 |
| `reading-card-studio/public/js/shadow.js` | 原生口语跟读与发音评测 | 原生 Web Speech 识别、动态规划对齐打分、逐词标色。 |
| `reading-card-studio/public/js/dashboard.js` | 个人能力画像与成长看板 | 原生 SVG 5 维雷达图、资产聚合、精读词量统计与等级判定。 |
| `reading-card-studio/public/js/srs.js` | 艾宾浩斯间隔重复闪卡 | 原生 SM-2 算法调度、3D 翻转卡片与 4 档复习反馈。 |
| `reading-card-studio/public/js/syntax.js` | 句法树状图与挂靠弧线图 | 纯原生 SVG 贝塞尔曲线修饰成分弧线图、主干提纯。 |
| `reading-card-studio/public/js/cleaner.js` | PDF 断词与合规噪音深度清洗 | 印刷合字还原、连字符断词修复、免责声明剥离。 |
| `reading-card-studio/public/js/prompt.js` | 制卡数据契约与规范 | 严格限制卡片容量预算；必须与 `validate.js` 保持完全一致的阈值。 |
| `reading-card-studio/public/js/validate.js` | 形式合规性程序校验 | 拦截一切改写原文、引文无依据、选项不全或排版溢出的错误。 |
| `reading-card-studio/public/sw.js` | 原生离线 Service Worker | 离线断网预缓存清单（`rcs-v5-cache`）；添加新 JS 文件时务必同步加入 `PRECACHE_ASSETS`。 |
| `reading-card-studio/test.js` | 自动化全栈回归测试套件 | 319 项断言覆盖契约一致、错误注入、生态联动、双角色伴读、宏观对比挖掘及 AI4S 科研闭环；任何修改必须全部通过。 |

---

## 3. 接手维护与开发日常准则

### 3.1 四处同步法则
若未来修改卡片数据契约（例如新增字段或调整字符上限）：
必须同时同步以下 4 处，否则 `node test.js` 契约一致性测试将报错拦截：
1. `public/js/prompt.js`（模型输出契约与 System Prompt）
2. `public/js/validate.js`（校验器规则与字符预算检查）
3. `public/js/render.js`（卡片 HTML 生成与 DOM 挂载）
4. `public/js/sample.js`（基准示例数据回归用例）

### 3.2 离线 PWA 缓存同步
只要在 `public/` 目录下新增了静态脚本或资源（如本次新增的 `research_picker.js`）：
必须在 `public/sw.js` 的 `PRECACHE_ASSETS` 数组中同步注册，以确保弱网或高铁离线场景下能完整预缓存。

### 3.3 真实素材版权红线
- 真实的投行研报、年报与外刊（如 J.P. Morgan 宏观报告）草稿**统一放置在 `demos/` 目录下**；
- 严禁将任何受版权保护的商业研报全文硬编码进 `public/js/sample.js` 或公共代码中；
- 训练模式仅供私人自用学习，不得利用研报素材导出公开发布卡片。

---

## 4. 常用维护命令

```bash
# 1. 验证全部回归测试（开工与提交流程必跑）
cd reading-card-studio && node test.js

# 2. 本地启动精读教练与工坊
node server.js --port 4870

# 3. 启动【研报库 × 英语精读】一键协同生态
cd .. && ./start_learning_ecosystem.sh
```
