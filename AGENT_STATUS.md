# 商科英语练习室 · 看板

> 每轮先读本文件和 [AGENTS.md](./AGENTS.md)，结束前更新本文件。本文件只放当前状态，控制在 80 行以内。
> 这是唯一的当前进度源；不要把旧交接、模型回复或建议分工当成正在执行的事实。
> 协作细则与模板：[docs/process/协作流程.md](./docs/process/协作流程.md) · 历史轮次与验证记录：[logs/rounds.md](./logs/rounds.md) · 决定：[docs/decisions/](./docs/decisions/README.md)

更新时间：2026-10-22 19:15（Asia/Seoul）

当前轮次：R023（进度盘点与派工：Codex E-041/E-042 备料核实、E-010 卡片图；Gemini G-011/G-012 待转交；Claude BL-01 卡片文案）

本轮维护者：Claude 会话（配置 claude-opus-5-5，实际服务模型未核实），R023 协调

当前状态：第一批目标 60 节，现有 20 节（公开 11），差 40（[生产计划](./docs/series/第一批60节_生产计划.md) · [R023 盘点](./docs/reviews/R023_进度盘点与派工_2026-10-22.md)）。投行变脸以逻辑转向为核心（D-021）；第 1 期 BL-01（大摩·小米·内存成本）两节课与 6 张卡片文案已成，待出图、G-011 质检、你批准；样片 bl01 待你看。第 2–6 期候选备料核实中（E-041/E-042）。试学（E-009）现在就能开始。迁库等硬盘。

状态文件写入者：Claude R023

当前分支：`codex/r011-shelf-landing`（未合并 `master`，未 push，见 P-004）。`content/private/` 是独立的本地 git 仓库。

## 现在是什么情况

- 产品：以 U 盘真实外资投行研报为核心（[D-015](./docs/decisions/D-015-report-core.md)）；只用研报库作来源（D-018）；先跑通试验、条款暂停（D-019）；学员可读原文（D-017，学员区未建）。人群 D-001、每周 8–10 小时 D-002、英文为主 D-005。
- 课程单位是误读点（D-007，[目录](./docs/curriculum/traps.md) 20 条）；每篇 3 题、6 表达、6 填空（D-014）。规则见[课程规则 v1.1](./docs/specs/研报到课程设计规则_2026-10-21.md)、[投行变脸 SOP v1.2](./docs/series/投行变脸/SOP.md)。
- 书架（shelf/v1.1-en，`node scripts/check_shelf.cjs`，16 课 0 error）：公开 11 课（宏观 m01–m03、m05–m09，DARPA，c03 博通、c04 大摩导读）；私有待批：IonQ、沃尔玛 c01/c02、m04 导读、bl01 小米导读；原文精读 p-m04、p-c02、p-c04、p-bl01 只在内部页。公开页 `deliverables/web/`，试学入口 `deliverables/pilot/`，内部页 `content/private/build/`。
- 旧格式 lesson/v1 的 7 课仍由 `check_lessons.cjs` 检查；并入方案见[书架格式并入方案](./docs/specs/书架格式并入方案_2026-10-21.md)（proposed）。
- 研报库只读：catalog v1、条款标记、事件索引与 find_reports、使用登记、变脸探测 v1/v2、逻辑转向探测（`content/private/library/`）。`rag_data/reports.db` 迁移前禁止写入（D-012）。库内研报只到 2026-09-20。
- 工具：宣传录屏 `scripts/promo/`；卡片 `scripts/cards/`（E-010 进行中）；前端视觉说明 `docs/specs/前端视觉_C-012_2026-10-22.md`。Studio 冻结新功能（D-010）。
- 尚未发生：学生试学、公开发帖、网页部署、收款、push。

## 文件从这里找

| 文件 | 用途 |
|---|---|
| [项目入口](./README.md) · [文档导航](./docs/README.md) · [脚本说明](./scripts/README.md) | 打开体验、找资料、按改动选择验证 |
| [决策记录](./docs/decisions/README.md) | D-001–D-021；待决 P 项以登记表为准 |
| [R023 盘点与派工](./docs/reviews/R023_进度盘点与派工_2026-10-22.md) | 已完成、在跑、下一步、风险 |
| [第一批 60 节计划](./docs/series/第一批60节_生产计划.md) · [题材库](./docs/series/投行变脸/题材库.md) | 节奏、分工、选题 |
| [研报库架构方案](./docs/library/研报库架构方案_2026-10-22.md) · [只读接入](./docs/library/研报数据库只读接入_2026-10-21.md) | 迁库、catalog、事件索引 |
| [Gemini prompt](./docs/library/gemini/) | G-002–G-012 |

研报源库：`/Volumes/NAMEZY/外资研报/`，默认只读；进入时先读该库 `AGENTS.md` 和 `HANDOFF.md` 顶部的风险提示。

## 进行中与待办

| ID | 任务 | 负责 | 状态 | 下一步 |
|---|---|---|---|---|
| BL-01 | 投行变脸第 1 期：导读＋精读（私有）、卡片文案 cards.json | Claude | REVIEW | E-010 交回后出图 → G-011 质检 → 你批准（S6）；清单见该期 checklist.md |
| E-041 | 备料核实 A：中国房地产（高盛/汇丰/瑞银）、高盛港股/A股 | Codex CLI | IN_PROGRESS（16:48 起） | Claude 验收，按打分卡出第 2–6 期建议 |
| E-042 | 备料核实 B：德银·泡泡玛特、瑞银·特斯拉、高盛·内存价格镜像 | Codex CLI | IN_PROGRESS（16:48 起） | 同上 |
| E-010 | 卡片图生成器（卡片部分）：cards/v1、文案检查、1242×1656 出图 | Codex CLI | IN_PROGRESS（16:48 起） | Claude 沙箱外出图与目视检查 |
| G-011 / G-012 | BL-01 课程与卡片质检；备料时间线对页核查（可重复） | Gemini（用户转交） | READY | prompt 在 docs/library/gemini/；G-010 巡检也请重跑 |
| C-012 | 前端视觉下一批：系列字段与筛选、数字条/声音条、深色、回执卡 | Claude | 待做 | docs/specs/前端视觉_C-012_2026-10-22.md |
| BL-03 | 腾讯 · 游戏（E-039 已备料） | Claude | 待读正文 | 判断是否 L2 |
| C-007 | 两篇导读 m04、c02（R0d，私有） | Claude | REVIEW | 等你批准（D-014） |
| E-022 | 事件导读备料（德银 CPI / 花旗杰克逊霍尔 / 大摩 Salesforce） | Codex CLI | DONE | 等你选组，或交 Claude 按热度选 |
| E-009 | 3–5 位目标学生试学，收回学习回执 | 你 | READY | 现在可开始；真机核查 E-011 未做 |

已完成项（E-012–E-040、C-005、C-008–C-010、G-002–G-010 等）见 [logs/rounds.md](./logs/rounds.md)。迁库 L-01 等硬盘（P-002）；条款工作按 D-019 暂停。

### 当前文件占用

| 执行者 | 任务 | 允许修改的文件 | 释放条件 |
|---|---|---|---|
| Codex CLI | E-041 | content/private/series/投行变脸/cn-property/、gs-china-equity/；content/private/reports/（只新增）；tmp/codex_runs/E-041/ | Claude 验收后 |
| Codex CLI | E-042 | 同上目录下 db-popmart/、ubs-tesla/、gs-memory-mirror/；reports/（只新增）；tmp/codex_runs/E-042/ | Claude 验收后 |
| Codex CLI | E-010 | scripts/cards/（新建）、tmp/codex_runs/E-010/ | Claude 验收后 |
| Claude | C-012 下一批 | scripts/templates/、scripts/build_pilot.cjs、重建页面 | 下一批完成后释放 |
| Gemini | G-011 / G-012 | 只写 tmp/gemini/G-011/、G-012/ | 交回后 Claude 验收 |

## 等你决定

1. BL-01 批准公开（G-011 之后），封面三选一（默认 ①）；看样片 bl01。2. 第 2–6 期选题（E-041/E-042 交回后我给建议）。3. C-007 两篇导读、E-022 选组。4. P-003 小红书承接方式（发第一篇前）。5. P-004 合并/push；P-002 迁库位置（硬盘到后）。其余见[待用户决定](./docs/decisions/README.md#待用户决定)。

## 下一步

1. 你：把 G-011、G-012、G-010 交给 Gemini；开始找试学同学（E-009）。
2. Claude：验收 E-041/E-042/E-010 并给 BL-01 出图；第 2–6 期选题建议与写课；BL-03 读正文。
3. Codex：交回后视额度派第二批（AI 资本开支 L2、英伟达、美联储路径等）或迁库演练脚本（硬盘到货前）。
