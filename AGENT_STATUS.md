# 商科英语练习室 · 看板

> 每轮先读本文件和 [AGENTS.md](./AGENTS.md)，结束前更新本文件。本文件只放当前状态，控制在 80 行以内。
> 这是唯一的当前进度源；不要把旧交接、模型回复或建议分工当成正在执行的事实。
> 协作细则与模板：[docs/process/协作流程.md](./docs/process/协作流程.md) · 历史轮次与验证记录：[logs/rounds.md](./logs/rounds.md) · 决定：[docs/decisions/](./docs/decisions/README.md)

更新时间：2026-10-22 11:20（Asia/Seoul）

当前轮次：R019（研报库架构：E-027 catalog 验收、G-002–G-004 验收；E-028 条款、E-029 事件索引进行中；迁库推迟）

本轮维护者：Claude 会话（配置 claude-opus-5-5，实际服务模型未核实），R017 协调兼 C-010

当前状态：用户下周用固态硬盘整盘迁移，约需两周；迁库（L-01）前先做其他工作。E-027 catalog 34,229 篇已验收；Gemini G-002–G-004 已验收；G-005 全盘校验清单 prompt 待转交。[架构方案](./docs/library/研报库架构方案_2026-10-22.md)。

状态文件写入者：Claude R019

当前分支：`codex/r011-shelf-landing`（R011 工程成果，R012–R016 整理/决定/排期/夜间批次；未合并 `master`，未 push，见 P-004）。`content/private/` 是独立的本地 git 仓库。

## 现在是什么情况

- 产品：以 U 盘真实外资投行研报为核心内容与特色（[D-015](./docs/decisions/D-015-report-core.md)）；学员也直接读原文，具体范围待 P-028（[D-016](./docs/decisions/D-016-student-originals-night-batch.md)）。官方报告/公司披露配套；人群 D-001、每周 8–10 小时 D-002、首期宏观 D-003、英文为主中文按需 D-005。
- 课程单位是误读点（D-007，[目录](./docs/curriculum/traps.md) 20 条）。三篇一组：官方原文/公司披露、研报导读、原文精读；每篇 3 题、6 表达、6 填空（D-014/D-016）。原文当前内部实现，不能据此永久限制学员受众。规则见[课程规则 v1.1](./docs/specs/研报到课程设计规则_2026-10-21.md)。
- 书架（shelf/v1.1-en，`node scripts/check_shelf.cjs`，15 课 0 error）：公开 11 课：宏观 m01–m03、m05–m09，科技与产业 DARPA（R2），公司与财报 c03 博通（R1）、c04 大摩导读（R0d），后两篇 D-017 批准；私有：IonQ、沃尔玛 c01/c02、m04 导读（待批）；原文精读 p-m04、p-c02、p-c04 只在内部页。公开页 `deliverables/web/`，内部页 `content/private/build/`。
- 旧格式 lesson/v1 的 7 课（2 篇 R2、5 篇 R0）仍由 `check_lessons.cjs` 检查；两种格式合一的方案见[书架格式并入方案](./docs/specs/书架格式并入方案_2026-10-21.md)（proposed）。
- 表达库 `content/expressions/bank_v1.json`（54 条，R0d，P-027 待批）。研报数据库可只读使用：`scripts/library/db_readonly.py`（沙箱禁写外接盘、mode=ro、前后核对三文件），全库表达统计 22,138 篇；库内只到 2026-06 初，7 月后的研报读 PDF。私有原文精读按位置取文：`scripts/private/extract_passages.py`。
- Studio 已冻结新功能（D-010）。研报库 `rag_data/reports.db` 已到 FAT32 单文件上限，迁移前禁止写入（D-012）。
- 尚未发生：学生试学、公开发帖、网页部署、收款、push。

## 文件从这里找

| 文件 | 用途 |
|---|---|
| [项目入口](./README.md) · [文档导航](./docs/README.md) · [脚本说明](./scripts/README.md) | 打开体验、找资料、按改动选择验证 |
| [决策记录](./docs/decisions/README.md) | D-001–D-016、D-013b；待决 P-001–P-028，状态以登记表为准 |
| [Claude 工作对齐记录](./docs/reviews/Claude工作对齐_2026-10-22.md) | 已交付 / 已排期 / 未启动的证据，用户重新认定，额度与排程不确定项 |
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
| E-022 | 下一批投行研报备料（CPI / 杰克逊霍尔 / Salesforce） | Codex CLI | DONE（R016 验收） | 推荐见记录；选材与条款补核随 C-010 |
| C-007 | 两篇导读：m04-ms-fomc-guide、c02-ms-walmart-guide（R0d，私有） | Claude claude-39 | REVIEW | 等用户逐篇批准（D-014）；配套精读课已由 C-009 完成 |
| C-009 | 两篇原文精读各 3 题、6 表达、6 填空 | Claude R016 | DONE | 内部页；学员范围待 P-028 |
| E-009 | 3 位目标学生试学公开版书架，收回学习回执 | 用户 | READY | 每人约 15 分钟加 5 分钟访谈 |
| E-010 | 从课程数据生成小红书卡片和网盘 PDF | Codex | BACKLOG | 等 P-003、P-014–P-017 |
| E-011 | 真机核查：iPhone Safari、微信内置浏览器 | Codex 或用户 | BACKLOG | 用公开版书架页走一遍 |
| C-010 | 半导体组三篇：c03、c04 已公开（D-017），p-c04 精读 3/6/6 内部 | Claude R017 | DONE | 学员区随 P-028 后续工程 |
| E-027 | 研报库 catalog v1（L-02） | Codex CLI | DONE（R019 验收） | content/private/library/catalog_v1/ |
| E-028 / E-029 | 逐篇条款标记 terms v1（L-06）／事件索引 events v1 与查询工具（L-05） | Codex CLI | IN_PROGRESS | Claude 验收 |
| L-01 | reports.db 迁出 FAT32（整盘复制到固态硬盘） | 用户 + Codex + Claude | BLOCKED | 等用户下周的固态硬盘，约两周 |
| G-002–G-005 | G-002–G-004 只读盘点已验收；G-005 全盘校验清单（迁移准备） | Gemini（用户转交） | G-005 READY | prompt 在 docs/library/gemini/ |
| E-004 | 学生端实现范围 | Codex + Claude | BACKLOG | 等 E-009 结果 |

E-012–E-016、E-019、E-020–E-025、C-008、C-009、C-005 已完成，见 [logs/rounds.md](./logs/rounds.md)。C-001、G-001 储备（G-001 因 D-011 暂停）。

### 当前文件占用

| 执行者 | 任务 | 允许修改的文件 | 释放条件 |
|---|---|---|---|
| Codex CLI | E-028、E-029 | scripts/library/build_terms.py、build_events.py、find_reports.py 及测试；content/private/library/terms_v1/、events_v1/；tmp/codex_runs/E-028、E-029 | 交付并验收 |

## 等你决定

见[待用户决定](./docs/decisions/README.md#待用户决定)。P-028 学员原文范围/进入方式；C-007 两篇导读公开；新 3 课是否部署（P-004）；E-022 推荐的下一组导读选哪组（C-010）；P-019、P-022/P-025、P-027 仍待决。

## 下一步

1. 你：定 P-028、审 C-007 与 3 篇新课；决定 C-010 用哪组研报（E-022 推荐：德银 8 月 CPI、花旗杰克逊霍尔、摩根士丹利 Salesforce）。
2. Claude：C-010 导读（按用户选组，逐篇核条款与配套链接）；C-002 专业核查。
3. Codex 或用户：E-011 真机核查新课与精读页。
