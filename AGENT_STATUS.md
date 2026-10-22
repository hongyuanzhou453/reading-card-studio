# 商科英语练习室 · 看板

> 每轮先读本文件和 [AGENTS.md](./AGENTS.md)，结束前更新本文件。本文件只放当前状态，控制在 80 行以内。
> 这是唯一的当前进度源；不要把旧交接、模型回复或建议分工当成正在执行的事实。
> 协作细则与模板：[docs/process/协作流程.md](./docs/process/协作流程.md) · 历史轮次与验证记录：[logs/rounds.md](./logs/rounds.md) · 决定：[docs/decisions/](./docs/decisions/README.md)

更新时间：2026-10-22 19:21（Asia/Seoul）

当前轮次：R023（盘点与派工；E-010/E-041/E-042 已验收；Codex E-043/E-044 逐份因素表进行中；Gemini G-011/G-012 待转交）

本轮维护者：Claude 会话（配置 claude-opus-5-5，实际服务模型未核实），R023 协调

当前状态：第一批目标 60 节，现有 20 节（公开 11），差 40（[生产计划](./docs/series/第一批60节_生产计划.md) · [R023 盘点](./docs/reviews/R023_进度盘点与派工_2026-10-22.md)）。BL-01 两节课＋6 张卡片已出图（内部样片），待 G-011 质检与你批准。第 2–6 期：E-041/E-042 的 5 个候选无一确认转向；推荐第 2 期腾讯 · 游戏（L1/L2）、第 3 期德银 · 泡泡玛特（L3），其余等 E-043/E-044。试学（E-009）现在就能开始。迁库等硬盘。

状态文件写入者：Claude R023

当前分支：`codex/r011-shelf-landing`（未合并 `master`，未 push，见 P-004）。`content/private/` 是独立的本地 git 仓库。

## 现在是什么情况

- 产品：以 U 盘真实外资投行研报为核心（[D-015](./docs/decisions/D-015-report-core.md)）；只用研报库作来源（D-018）；先跑通试验、条款暂停（D-019）；学员可读原文（D-017，学员区未建）。人群 D-001、每周 8–10 小时 D-002、英文为主 D-005。
- 课程单位是误读点（D-007，[目录](./docs/curriculum/traps.md) 20 条）；每篇 3 题、6 表达、6 填空（D-014）。规则见[课程规则 v1.1](./docs/specs/研报到课程设计规则_2026-10-21.md)、[投行变脸 SOP v1.2](./docs/series/投行变脸/SOP.md)。
- 书架（shelf/v1.1-en，`node scripts/check_shelf.cjs`，16 课 0 error）：公开 11 课（宏观 m01–m03、m05–m09，DARPA，c03 博通、c04 大摩导读）；私有待批：IonQ、沃尔玛 c01/c02、m04 导读、bl01 小米导读；原文精读 p-m04、p-c02、p-c04、p-bl01 只在内部页。公开页 `deliverables/web/`，试学入口 `deliverables/pilot/`，内部页 `content/private/build/`。
- 卡片：`scripts/cards/`（cards/v1 检查器与出图，E-010）；`node scripts/cards/render_cards.cjs <cards.json>` 须在沙箱外跑。宣传录屏 `scripts/promo/`。
- 研报库只读：catalog v1、条款标记、事件索引与 find_reports、使用登记、变脸探测、逻辑转向探测（`content/private/library/`）。`rag_data/reports.db` 迁移前禁止写入（D-012）。库内研报只到 2026-09-20；约三分之一候选报告无文字层（未做 OCR）。
- 旧格式 lesson/v1 的 7 课仍由 `check_lessons.cjs` 检查。Studio 冻结新功能（D-010）。
- 尚未发生：学生试学、公开发帖、网页部署、收款、push。

## 文件从这里找

| 文件 | 用途 |
|---|---|
| [项目入口](./README.md) · [文档导航](./docs/README.md) · [脚本说明](./scripts/README.md) | 打开体验、找资料、按改动选择验证 |
| [决策记录](./docs/decisions/README.md) | D-001–D-021；待决 P 项以登记表为准 |
| [R023 盘点与派工](./docs/reviews/R023_进度盘点与派工_2026-10-22.md) | 已完成、在跑、下一步、风险 |
| [第一批 60 节计划](./docs/series/第一批60节_生产计划.md) · [题材库](./docs/series/投行变脸/题材库.md) | 节奏、分工、选题与验收结论 |
| [研报库架构方案](./docs/library/研报库架构方案_2026-10-22.md) · [只读接入](./docs/library/研报数据库只读接入_2026-10-21.md) | 迁库、catalog、事件索引 |
| [Gemini prompt](./docs/library/gemini/) | G-002–G-012 |

研报源库：`/Volumes/NAMEZY/外资研报/`，默认只读；进入时先读该库 `AGENTS.md` 和 `HANDOFF.md` 顶部的风险提示。

## 进行中与待办

| ID | 任务 | 负责 | 状态 | 下一步 |
|---|---|---|---|---|
| BL-01 | 投行变脸第 1 期：导读＋精读（私有）、6 张卡片已出图 | Claude | REVIEW | G-011 质检 → 你批准（S6），封面三选一；见该期 checklist.md |
| E-043 | 逐份因素表 A：英伟达、苹果、台积电 | Codex CLI | IN_PROGRESS（19:19 起） | Claude 验收，选第 4–6 期 |
| E-044 | 逐份因素表 B：阿里巴巴、美团、比亚迪 | Codex CLI | IN_PROGRESS（19:19 起） | 同上 |
| G-011 / G-012 | BL-01 课程与卡片质检；备料时间线对页核查（现有 7 个目录） | Gemini（用户转交） | READY | prompt 在 docs/library/gemini/；G-010 巡检也请重跑 |
| BL-02 / BL-03 | 第 2 期腾讯 · 游戏、第 3 期德银 · 泡泡玛特（推荐，待你定题） | Claude | 待定题 | 写课需读原文段落，见“等你决定”第 4 项 |
| C-012 | 前端视觉下一批：系列字段与筛选、数字条/声音条、深色、回执卡；卡片版式留白 | Claude | 待做 | docs/specs/前端视觉_C-012_2026-10-22.md |
| C-007 | 两篇导读 m04、c02（R0d，私有） | Claude | REVIEW | 等你批准（D-014） |
| E-022 | 事件导读备料（德银 CPI / 花旗杰克逊霍尔 / 大摩 Salesforce） | Codex CLI | DONE | 等你选组，或交 Claude 按热度选 |
| E-009 | 3–5 位目标学生试学，收回学习回执 | 你 | READY | 现在可开始；真机核查 E-011 未做 |

已完成项（E-010、E-012–E-042、C-005、C-008–C-010、G-002–G-010 等）见 [logs/rounds.md](./logs/rounds.md)。迁库 L-01 等硬盘（P-002）；条款工作按 D-019 暂停。

### 当前文件占用

| 执行者 | 任务 | 允许修改的文件 | 释放条件 |
|---|---|---|---|
| Codex CLI | E-043 | content/private/series/投行变脸/nvda/、aapl/、tsmc/；content/private/reports/（只新增）；tmp/codex_runs/E-043/ | Claude 验收后 |
| Codex CLI | E-044 | 同上目录下 alibaba/、meituan/、byd/；reports/（只新增）；tmp/codex_runs/E-044/ | Claude 验收后 |
| Claude | C-012 下一批 | scripts/templates/、scripts/build_pilot.cjs、重建页面 | 下一批完成后释放 |
| Gemini | G-011 / G-012 | 只写 tmp/gemini/G-011/、G-012/ | 交回后 Claude 验收 |

## 等你决定

1. BL-01 批准公开（G-011 之后）、封面三选一；看样片 bl01 与 6 张卡。2. 第 2 期腾讯 · 游戏、第 3 期德银 · 泡泡玛特是否定题。3. 是否允许 A/B/C 类单独成期（如高盛内存镜像、高盛黄金；D-021 要你点头）。4. 写课时 Claude 读研报原文段落会被会话安全检查拦下，需要你在弹出确认时放行（P-021 已否决“原文不交 Claude”）。5. 是否允许对无文字层研报做本地 OCR（只为核实、只进私有目录）。6. C-007、E-022、P-003、P-004、P-002，见[待用户决定](./docs/decisions/README.md#待用户决定)。

## 下一步

1. 你：把 G-011、G-012、G-010 交给 Gemini；开始找试学同学（E-009）；回复上面 1–5。
2. Claude：验收 E-043/E-044，给第 4–6 期建议；定题后写第 2、3 期。
3. Codex：E-043/E-044 交回后，视额度派迁库演练脚本（硬盘到货前）或下一批因素表。
