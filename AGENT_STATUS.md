# 商科英语练习室 · 看板

> 每轮先读本文件和 [AGENTS.md](./AGENTS.md)，结束前更新本文件。本文件只放当前状态，控制在 80 行以内。
> 这是唯一的当前进度源；不要把旧交接、模型回复或建议分工当成正在执行的事实。
> 协作细则与模板：[docs/process/协作流程.md](./docs/process/协作流程.md) · 历史轮次与验证记录：[logs/rounds.md](./logs/rounds.md) · 决定：[docs/decisions/](./docs/decisions/README.md)

更新时间：2026-10-24 22:48（Asia/Seoul）

当前轮次：R024（三组事件导读已选组、Codex E-064 至 E-066 在写；E-062、E-063 备料已验收；Gemini G-016 在跑，已加补充说明 v1.1）

本轮维护者：Claude 会话（配置 claude-opus-5-5，实际服务模型未核实），R024 协调

当前状态：第一批目标 60 节，现有 30 节（公开 11）。BL-01、BL-02 质检问题已改，待你批准；BL-03（瑞银 · 美光）与三组误读点课（腾讯、美团、英伟达）已并入，待 G-015 质检。试学页分发方式后续再定。研报库目录 v1.1 已完成；全库逐页筛题 G-016（取代 G-013b）Gemini 在跑，前 4 家按补充说明 v1.1 重做（[诊断与正文层方案](./docs/library/研报库诊断与正文层方案_2026-10-22.md)）。迁库等硬盘（下周）。

状态文件写入者：Claude R024

当前分支：`codex/r011-shelf-landing`（未合并 `master`，未 push，见 P-004）。`content/private/` 是独立的本地 git 仓库。

## 现在是什么情况

- 产品：以 U 盘真实外资投行研报为核心（[D-015](./docs/decisions/D-015-report-core.md)）；只用研报库作来源（D-018）；先跑通试验、条款暂停（D-019）；学员可读原文（D-017，学员区未建）。人群 D-001、每周 8–10 小时 D-002、英文为主 D-005。
- 课程单位是误读点（D-007，[目录](./docs/curriculum/traps.md) 20 条）；每篇 3 题、6 表达、6 填空（D-014）。规则见[课程规则 v1.1](./docs/specs/研报到课程设计规则_2026-10-21.md)、[投行变脸 SOP v1.2](./docs/series/投行变脸/SOP.md)。
- 书架（shelf/v1.1-en，`node scripts/check_shelf.cjs`，21 课 0 error，另有 C-014 读图示例课 x01（待批，已提交））：公开 11 课；私有待批 IonQ、沃尔玛 c01/c02、m04 导读、bl01–bl03 导读、误读点导读（腾讯、美团、英伟达）；原文精读 9 节（p-m04、p-c02、p-c04、p-bl01–p-bl03、三节 p-r0d）只在内部页。时间线支持 L3 两面节点（condition，显示 Two edges）。公开页 `deliverables/web/`，试学入口 `deliverables/pilot/`，内部页 `content/private/build/`。
- 卡片：`scripts/cards/`（cards/v1，出图须在沙箱外跑）。宣传录屏 `scripts/promo/`。
- 研报库只读：目录 v1.1 `content/private/library/catalog_v1_1/`（可读性分级、发布日期、首页评级与目标价、多版本归并）；变脸与逻辑转向探测；`rag_data/reports.db` 迁移前禁止写入（D-012）。7 月 MiMo OCR 的结果在 reports.db；7 月后约 3,354 份图片版无正文。不在 Mac 本机做 OCR。
- 尚未发生：学生试学、公开发帖、网页部署、收款、push。

## 文件从这里找

| 文件 | 用途 |
|---|---|
| [项目入口](./README.md) · [文档导航](./docs/README.md) · [脚本说明](./scripts/README.md) | 打开体验、找资料、按改动选择验证 |
| [决策记录](./docs/decisions/README.md) | D-001–D-021；待决 P 项以登记表为准 |
| [试学包](./docs/pilot/试学包_v0.1.md) · [R023 盘点与派工](./docs/reviews/R023_进度盘点与派工_2026-10-22.md) | 邀请、回执、访谈；上一轮全记录 |
| [第一批 60 节计划](./docs/series/第一批60节_生产计划.md) · [题材库](./docs/series/投行变脸/题材库.md) | 节奏、分工、选题与验收结论 |
| [研报库架构方案](./docs/library/研报库架构方案_2026-10-22.md) · [诊断与正文层方案](./docs/library/研报库诊断与正文层方案_2026-10-22.md) | 迁库、目录、正文层 L-08 至 L-12 |
| [读图出题规则 v1](./docs/specs/读图出题规则_v1_2026-10-24.md) · [读图组件](./docs/specs/读图组件_C-014_2026-10-24.md) | 研报图表与表格怎么选、录数、出题（题型库 X-01–X-10、找图 F-01–F-07）；录数后跑 `scripts/exhibits/draft_exhibit.cjs` |
| [Gemini prompt](./docs/library/gemini/) | G-002–G-016 |

研报源库：`/Volumes/NAMEZY/外资研报/`，默认只读；进入时先读该库 `AGENTS.md` 和 `HANDOFF.md` 顶部的风险提示。

## 进行中与待办

| ID | 任务 | 负责 | 状态 | 下一步 |
|---|---|---|---|---|
| BL-02 | 投行变脸第 2 期 · 德银 · 泡泡玛特：导读课 bl02（Claude）＋精读课 p-bl02（E-053 Codex 起草，Claude 审）＋6 张卡 | Claude＋Codex | REVIEW | G-014 的 6 条问题已改，等你批准；清单 BL-02/checklist.md |
| BL-03 | 投行变脸第 3 期 · 瑞银 · 美光长约（L3，你 10-23 定）：导读课 bl03 与 6 张卡（Claude）、精读课 p-bl03（E-058 起草，Claude 审）均已并入 | Claude＋Codex | REVIEW | G-015 质检 → 你批准 |
| E-059 / E-060 / E-061 | 误读点课（你 10-23 定开）：腾讯 · 游戏 T01、美团 · 到店 T15、英伟达 · H200 T08，各一节导读＋一节精读；Codex 起草、Claude 审改，均已并入 | Codex CLI → Claude | REVIEW | G-015 质检 → 你批准 |
| 试学分发 | 试学页（deliverables/pilot/）怎么交到同学手里 | 你 | 等你决定 | Claude 把试学页传到外部托管的操作被会话安全检查拦下，未做；由你选择分发方式 |
| BL-01 | 投行变脸第 1 期：两节课＋6 张卡片（内部样片） | Claude | REVIEW | G-011 问题已改，等你批准，封面三选一 |
| G-016 | **长线**：逐页读研报筛第 4 期起的题（20 家公司＋6 个宏观主题；说“继续 G-016”续跑）；取代 G-013b | Gemini（用户转交） | IN_PROGRESS（约 21:50 起，22:28 做完 4 家） | 22:33 卡顶加补充说明 v1.1（等级判定、误读点编号、字段取值），前 4 家重做，请你转告 Gemini；Claude 分阶段验收 |
| G-015 | BL-03 与三组误读点课质检（8 节课） | Gemini（用户转交） | READY | docs/library/gemini/G-015_BL-03与误读点课质检.md；可排在 G-016 之后或另开会话 |
| E-009 | 3–5 位目标学生试学 | 你 | READY | 按试学包发邀请；分发方式见上一行 |
| C-012 | 前端视觉下一批：系列字段与筛选、数字条/声音条、深色（回执卡已转给 E-046） | Claude | 待做 | docs/specs/前端视觉_C-012_2026-10-22.md |
| C-014 | 读图组件：柱线图重绘（窄屏改横排）、表格视图、先读框架、点柱读数与比例复核、找图、答对后在图上标证据（[规范](./docs/specs/读图组件_C-014_2026-10-24.md)、[记录](./docs/reviews/C-014_读图记录_2026-10-24.md)）；示例课 x01 用伯恩斯坦 2026-09-08 图表 3、4（私有 R0d，待批） | Claude（并行会话） | REVIEW | 你看内部页 x01 与演示视频；建议下一批：同一报告的印出表格（图表 96）与瀑布图（图表 2） |
| C-014b | 表格组件（印出的表格按原样重画、两期对比、我们算的变化、窄屏行卡片）；D-022 放开研报图表公开（用户已获授权） | Claude（并行会话） | IN_PROGRESS | 做完给你看内部页 |
| C-007 | 两篇导读 m04、c02（R0d，私有） | Claude | REVIEW | 等你批准（D-014） |
| E-064 / E-065 / E-066 | 事件导读（你 10-24 交 Claude 选组，三组都做）：德银 · 美国 8 月 CPI（与官方课 m07-cpi 成对）、花旗 · 杰克逊霍尔（沃什讲话）、大摩 · Salesforce 二季度；各一节导读＋一节原文精读，Codex 备料并起草 | Codex CLI | IN_PROGRESS（22:47 起） | Claude 审改并入书架 → Gemini 质检 → 你批准 |

已完成项（E-010、E-012–E-057、E-062–E-063（第 4 期备料，储备）、C-005、C-008–C-010、C-013、G-002–G-012、G-014 等）见 [logs/rounds.md](./logs/rounds.md)；迁库工具 `scripts/library/migrate/`，入库诊断 [E-049](./docs/library/E-049_入库流程诊断/README.md)。条款工作按 D-019 暂停。

### 当前文件占用

| 执行者 | 任务 | 允许修改的文件 | 释放条件 |
|---|---|---|---|
| Claude | BL-01、BL-02、BL-03 课程与卡片；误读点课并入 | guides_companies.json（bl01–bl03 及误读点导读并入）、close_reading/ 下 p-bl0x 与并入的 p-r0d-*、shelf/drafts/ 与 close_reading/drafts/（并入后移入 merged/）、series/投行变脸/BL-0x/ | 你批准后释放 |
| Claude | C-012 下一批 | scripts/templates/（回执部分除外）、scripts/build_pilot.cjs | 下一批完成后释放 |
| Claude（并行会话） | C-014b | scripts/templates/shelf_page.html 的读图部分；scripts/check_shelf.cjs、test_check_shelf.cjs 的 exhibits 校验；scripts/exhibits/；content/private/shelf/exhibits_tech.json；content/private/exhibits/；docs/specs/读图*；docs/decisions/D-022（新） | 完成并提交后释放 |
| Codex CLI | E-064 / E-065 / E-066 | content/private/events/（新）；shelf/drafts/ 与 close_reading/drafts/ 下 m10、m11、c06 三组新文件及其 build；各自 tmp 目录 | Claude 验收后 |
| Gemini | G-016（长线）/ G-015 | G-016：content/private/library/flip_screen_g016/、content/private/reports/（只新增 *-g016-*）；G-015：tmp/gemini/G-015/ | 交回后 Claude 验收 |

## 等你决定

1. BL-01、BL-02 批准公开（BL-01 封面三选一；G-011、G-014 的问题已改）。2. 第 4 期起：备选高盛 · 微软内部算力配置（L3）、高盛 · 茅台直营配额（L3，与泡泡玛特题材相近，建议隔开）。3. 是否允许 A/B/C 类单独成期（D-021）。4. 写课时 Claude 读原文段落会被会话安全检查拦下，弹出确认时请放行。5. 研报库：2026 年 1–3 月研报在不在别处；7 月后图片版用什么识别、预算多少；全文检索放固态硬盘；房地产、金融按行业主题覆盖；迁库后新盘目录布局与数据库写入授权（E-049）。6. 账号名（P-014，水印暂用“读对原文”）、承接方式（P-003）、是否注册商标。7. C-007、P-004、P-002，见[待用户决定](./docs/decisions/README.md#待用户决定)。8. 试学页的分发方式（见待办表“试学分发”）。

## 下一步

1. 你：转告 Gemini 读 G-016 卡顶的补充说明 v1.1（前 4 家重做）；G-015 可以交；回复上面 1–8。
2. Claude：G-016 分阶段验收；C-012 下一批。
3. Codex：E-064 至 E-066（三组事件导读）在跑。
