# 商科英语练习室 · 看板

> 每轮先读本文件和 [AGENTS.md](./AGENTS.md)，结束前更新本文件。本文件只放当前状态，控制在 80 行以内。
> 这是唯一的当前进度源；不要把旧交接、模型回复或建议分工当成正在执行的事实。
> 协作细则与模板：[docs/process/协作流程.md](./docs/process/协作流程.md) · 历史轮次与验证记录：[logs/rounds.md](./logs/rounds.md) · 决定：[docs/decisions/](./docs/decisions/README.md)

更新时间：2026-10-21 23:44（Asia/Seoul）

当前轮次：R013（E-021 定位校准完成，D-015 已登记）

本轮维护者：Codex 桌面会话（模型版本 unknown），E-021 执行兼协调

当前状态：D-015 明确 U 盘真实外资投行研报是核心学习内容与特色，入口与规则已同步。R011/R012 的课程及验证基线见日志；本轮仅改文档，未运行课程、应用、浏览器或数据库检查。

状态文件写入者：无；Codex E-021 已释放

当前分支：`codex/r011-shelf-landing`（R011 工程成果、R012 整理及 R013 定位校准；未合并 `master`，未 push，见 P-004）。`content/private/` 是独立的本地 git 仓库。

## 现在是什么情况

- 产品：以用户 U 盘数据库中的真实外资投行研报为核心学习内容与项目特色（[D-015](./docs/decisions/D-015-report-core.md)）；官方报告、公司披露配套。面向准备实习的商科本科生（D-001），每周 8–10 小时（D-002），首期宏观主题（D-003），英文为主、中文按需（D-005）。
- 课程单位是误读点（D-007，[目录](./docs/curriculum/traps.md) 20 条）。课型按 D-014：个股研报三篇一组（公司披露、研报导读、私有原文精读），宏观为官方原文、研报导读、私有原文精读；每篇 3 题、6 个表达、6 道填空。规则见[研报到课程设计规则 v1.1](./docs/specs/研报到课程设计规则_2026-10-21.md)。
- 书架（shelf/v1.1-en，`node scripts/check_shelf.cjs`，10 课 0 error）：公开 6 课，宏观 m01 议息声明、m02 经济预测摘要、m03 零售、m05/m06 货币政策报告，科技与产业 DARPA，都是 R2；私有 4 课：IonQ（R1，P-022）、沃尔玛（R1，P-025）、两篇摩根士丹利导读（R0d，待批）。公开页 `deliverables/web/shelf_macro_v0_1.html`、`shelf_tech_industry_v0_1.html`，内部页在 `content/private/build/`。
- 旧格式 lesson/v1 的 7 课（2 篇 R2、5 篇 R0）仍由 `check_lessons.cjs` 检查；两种格式合一的方案见[书架格式并入方案](./docs/specs/书架格式并入方案_2026-10-21.md)（proposed）。
- 表达库 `content/expressions/bank_v1.json`（54 条，R0d，P-027 待批）。研报数据库可只读使用：`scripts/library/db_readonly.py`（沙箱禁写外接盘、mode=ro、前后核对三文件），全库表达统计 22,138 篇；库内只到 2026-06 初，7 月后的研报读 PDF。私有原文精读按位置取文：`scripts/private/extract_passages.py`。
- Studio 已冻结新功能（D-010）。研报库 `rag_data/reports.db` 已到 FAT32 单文件上限，迁移前禁止写入（D-012）。
- 尚未发生：学生试学、公开发帖、网页部署、收款、push。

## 文件从这里找

| 文件 | 用途 |
|---|---|
| [项目入口](./README.md) · [文档导航](./docs/README.md) · [脚本说明](./scripts/README.md) | 打开体验、找资料、按改动选择验证 |
| [决策记录](./docs/decisions/README.md) | D-001–D-015、D-013b；待决 P-001–P-027，状态以登记表为准 |
| [书架合并验证记录](./docs/reviews/书架合并验证记录_2026-10-21.md) | R011 合并、裁定、沙箱外实测 |
| [研报导读 C-007 记录](./docs/reviews/研报导读C-007记录_2026-10-21.md) | 两篇导读、私有精读锚点、E-013/E-016/E-019 验收与实测 |
| [研报数据库只读接入](./docs/library/研报数据库只读接入_2026-10-21.md) · [覆盖对账](./docs/library/研报数据库覆盖对账_2026-10-21.md) | reports.db 只读用法、全库表达统计、覆盖缺口 |
| [研报到课程设计规则 v1.1](./docs/specs/研报到课程设计规则_2026-10-21.md) · [lesson/v1 规范](./docs/specs/lesson_v1.md) | 课型规则与旧数据格式 |
| [外资研报使用方案](./docs/外资研报使用方案_2026-10-21.md) · [产品与宣传方案](./docs/产品与宣传方案_2026-10-21.md) | R010 方案（待决项以登记表为准） |
| [项目设计优化方案](./docs/项目设计优化方案_2026-10-21.md) | 现状诊断、目标结构、路线图（C-003） |
| [第 01 期可下载文件](./deliverables/macro_english_issue01_v0_1/) · [来源记录](./docs/macro_issue01/source_notes.md) | 美联储公共领域原文（R2）PDF 体验包 |
| [应用约定](./reading-card-studio/CLAUDE.md) · [HANDOFF.md](./HANDOFF.md) | Studio 代码规则与工程背景（旧快照） |

研报源库：`/Volumes/NAMEZY/外资研报/`，默认只读；进入时先读该库 `AGENTS.md` 和 `HANDOFF.md` 顶部的风险提示。

## 进行中与待办

| ID | 任务 | 负责 | 状态 | 下一步 |
|---|---|---|---|---|
| C-007 | 两篇导读：m04-ms-fomc-guide、c02-ms-walmart-guide（R0d，私有）；精读锚点 p-m04、p-c02 | Claude claude-39 | REVIEW | 等用户逐篇批准（D-014）；精读题待写 |
| C-009 | 两篇私有原文精读课的题目（按 close_reading/v1 段落） | Claude | READY | 原文不由 Claude 抄写，只引段号 |
| E-009 | 3 位目标学生试学公开版书架，收回学习回执 | 用户 | READY | 每人约 15 分钟加 5 分钟访谈 |
| E-010 | 从课程数据生成小红书卡片和网盘 PDF | Codex | BACKLOG | 等 P-003、P-014–P-017 |
| E-011 | 真机核查：iPhone Safari、微信内置浏览器 | Codex 或用户 | BACKLOG | 用公开版书架页走一遍 |
| C-005 | 再写 2–3 课 R2（T02、T07、T14），按书架格式 | Claude | READY | 美国联邦机构发布，逐个来源核实条款 |
| C-002 | 第 01 期官方材料专业核查 | Claude | READY | — |
| E-004 | 学生端实现范围 | Codex + Claude | BACKLOG | 等 E-009 结果 |

E-012–E-016、E-019、C-008、E-020、E-021 已完成，见 [logs/rounds.md](./logs/rounds.md)。C-001、G-001 储备（G-001 因 D-011 暂停）。

### 当前文件占用

| 执行者 | 任务 | 允许修改的文件 | 释放条件 |
|---|---|---|---|
| 无 | — | E-021 文件范围已释放 | 下一位认领者先在此登记 |

## 等你决定

见[决策记录 · 待用户决定](./docs/decisions/README.md#待用户决定)。最急：两篇导读能否公开（D-014，逐篇批准）；P-019 评级和目标价的写法；P-022、P-025 两家公司的引文；P-027 表达库（全库统计建议 10 条改频率档）。

## 下一步

1. 你：审两篇导读（内部页 `content/private/build/shelf_macro_internal_v0_1.html`、`shelf_companies_internal_v0_1.html`），定 P-019。
2. Claude：C-009 精读题；C-005 再写 R2 课。
3. Codex：等 P-003 后做 E-010；需要时再派按位置取文、表达库 v2 统计之类的工程任务。
