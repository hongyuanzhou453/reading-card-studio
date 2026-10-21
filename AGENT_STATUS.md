# 商科英语练习室 · 看板

> 每轮先读本文件和 [AGENTS.md](./AGENTS.md)，结束前更新本文件。本文件只放当前状态，控制在 80 行以内。
> 这是唯一的当前进度源；不要把旧交接、模型回复或建议分工当成正在执行的事实。
> 协作细则与模板：[docs/process/协作流程.md](./docs/process/协作流程.md) · 历史轮次与验证记录：[logs/rounds.md](./logs/rounds.md) · 决定：[docs/decisions/](./docs/decisions/README.md)

更新时间：2026-10-21 21:45（Asia/Seoul）

当前轮次：R011（书架合并已验收并提交；C-007 导读课、C-008 研报数据库由本机 claude-39 会话执行）

本轮维护者：Claude（Claude 应用会话，经 Desktop Commander 在本机执行）

当前状态：E-012、E-014、E-015 已验收；书架 6 课 0 error，已分来源本地提交。Codex CLI 已按用户同意升到 0.163.0（ChatGPT 账号；0.134 不支持可用模型），试跑通过；E-013（第二版）、E-016、E-019 三个 Codex 会话运行中。

状态文件写入者：Claude 应用会话 claude-39（C-007、C-008），收尾时释放

当前分支：`codex/r011-shelf-landing`（R011 本地提交，未合并 `master`，未 push，见 P-004）。`content/private/` 是独立的本地 git 仓库。

## 现在是什么情况

- 产品：商科英语练习室，面向准备实习的商科本科生（D-001），每周 8–10 小时（D-002），首期宏观主题（D-003），界面英文为主、中文按需（D-005）。
- 课程单位是误读点（D-007，[目录](./docs/curriculum/traps.md) 20 条）。课型按 D-014：个股研报三篇一组（公司披露、研报导读、私有原文精读），宏观为官方原文、研报导读、私有原文精读；每篇 3 题、6 个表达、6 道填空。规则见[研报到课程设计规则 v1.1](./docs/specs/研报到课程设计规则_2026-10-21.md)。
- 书架（shelf/v1.1-en，`node scripts/check_shelf.cjs`）：公开 4 课，宏观 m01 议息声明、m02 经济预测摘要、m03 零售，科技与产业 DARPA，都是 R2；私有 2 课，IonQ（R1，P-022）、沃尔玛（R1，P-025）。公开页 `deliverables/web/shelf_macro_v0_1.html`、`shelf_tech_industry_v0_1.html`，内部页在 `content/private/build/`。
- 旧格式 lesson/v1 的 7 课（2 篇 R2、5 篇 R0）仍由 `check_lessons.cjs` 检查；两种格式合一的方案见[书架格式并入方案](./docs/specs/书架格式并入方案_2026-10-21.md)（proposed）。
- 表达库 `content/expressions/bank_v1.json`（54 条，R0d，P-027 待批）；研报库只读统计脚本在 `scripts/library/`，用法见[研报库使用记录](./docs/library/研报库使用记录_2026-10-21.md)。
- Studio 已冻结新功能（D-010）。研报库 `rag_data/reports.db` 已到 FAT32 单文件上限，迁移前禁止写入（D-012）。
- 尚未发生：学生试学、公开发帖、网页部署、收款、push。

## 文件从这里找

| 文件 | 用途 |
|---|---|
| [决策记录](./docs/decisions/README.md) | D-001–D-014、D-013b；待决 P-001–P-027，状态以登记表为准 |
| [书架合并验证记录](./docs/reviews/书架合并验证记录_2026-10-21.md) | R011 合并、裁定、沙箱外实测 |
| [研报到课程设计规则 v1.1](./docs/specs/研报到课程设计规则_2026-10-21.md) · [lesson/v1 规范](./docs/specs/lesson_v1.md) | 课型规则与旧数据格式 |
| [外资研报使用方案](./docs/外资研报使用方案_2026-10-21.md) · [产品与宣传方案](./docs/产品与宣传方案_2026-10-21.md) | R010 方案（待决项以登记表为准） |
| [项目设计优化方案](./docs/项目设计优化方案_2026-10-21.md) | 现状诊断、目标结构、路线图（C-003） |
| [第 01 期可下载文件](./deliverables/macro_english_issue01_v0_1/) · [来源记录](./docs/macro_issue01/source_notes.md) | 美联储公共领域原文（R2）PDF 体验包 |
| [应用约定](./reading-card-studio/CLAUDE.md) · [HANDOFF.md](./HANDOFF.md) | Studio 代码规则与工程背景（旧快照） |

研报源库：`/Volumes/NAMEZY/外资研报/`，默认只读；进入时先读该库 `AGENTS.md` 和 `HANDOFF.md` 顶部的风险提示。

## 进行中与待办

| ID | 任务 | 负责 | 状态 | 下一步 |
|---|---|---|---|---|
| C-007 | 两组导读课：大摩 9-16 FOMC 点评（配 m01、m02）、大摩 8-21 沃尔玛点评（配 c01）；原文精读课只记位置 | Claude 应用会话 claude-39（“项目优化设计”） | IN_PROGRESS | 用户 21:2x 在该会话回复“使用电脑，利用好研报数据库”，即接手其上一条提出的真实研报课；成课放 `content/private/shelf/`，approval pending，交用户审。另一会话请勿并行写同一课 |
| C-008 | 研报数据库只读接入与全库表达统计 | Claude 应用会话 claude-39 | IN_PROGRESS | `scripts/library/db_readonly.py`：sandbox-exec 禁写外接盘 + mode=ro，前后核对三文件大小与 mtime；只出汇总 |
| E-013 | 第 01 期两段（T06、T18）按书架格式成课（第二版） | Codex（运行目录 E-013b） | IN_PROGRESS | 任务卡 `tmp/codex_runs/E-013b/task_card.md`；不构建，交 Claude 统一构建 |
| E-016 | 原文精读课：按位置在本机从 PDF 取原文，只进私有构建 | Codex | IN_PROGRESS | 字段已由 C-007 定（close_reading/v1，样例 p-m04-ms-fomc.json）；任务卡在 `tmp/codex_runs/E-016/` |
| E-019 | 研报数据库覆盖对账 + db_readonly 回归测试 | Codex | IN_PROGRESS | 只读、不读正文；任务卡在 `tmp/codex_runs/E-019/` |
| E-009 | 3 位目标学生试学公开版书架，收回学习回执 | 用户 | READY | 每人约 15 分钟加 5 分钟访谈 |
| E-010 | 从课程数据生成小红书卡片和网盘 PDF | Codex | BACKLOG | 等 P-003、P-014–P-017 |
| E-011 | 真机核查：iPhone Safari、微信内置浏览器 | Codex 或用户 | BACKLOG | 用公开版书架页走一遍 |
| C-005 | 再写 2–3 课 R2（T02、T07、T14），按书架格式 | Claude | READY | 美国联邦机构发布，逐个来源核实条款 |
| C-002 | 第 01 期官方材料专业核查 | Claude | READY | — |
| E-004 | 学生端实现范围 | Codex + Claude | BACKLOG | 等 E-009 结果 |

E-012、E-014、E-015 已完成，见 [logs/rounds.md](./logs/rounds.md)。C-001、G-001 储备（G-001 因 D-011 暂停）。

### 当前文件占用

| 执行者 | 任务 | 允许修改的文件 | 释放条件 |
|---|---|---|---|
| Claude 应用会话 claude-39 | C-007、C-008 | `content/private/shelf/guides_*.json`、`content/private/close_reading/*.json`、`content/private/library/db_*`、`scripts/library/db_readonly.py`、`scripts/library/db_phrase_stats.py`、`docs/library/研报数据库只读接入_2026-10-21.md`、`docs/reviews/研报导读C-007记录_2026-10-21.md`、`content/private/build/`、`tmp/claude_runs/claude-39/`、本看板与 `logs/rounds.md` 追加 | 收尾回报后释放 |
| Codex E-013b | E-013 | `content/shelf/macro_lessons.json`（只追加 m05、m06）、`content/evidence/EV-fomc-202607-mpr*.json`、第01期迁移记录（追加）、测试临时目录 | 回报后释放 |
| Codex E-016 | E-016 | `scripts/private/`、`content/private/close_reading/build/` | 回报后释放 |
| Codex E-019 | E-019 | `scripts/library/db_coverage.py`、`test_db_readonly.py`、`db_readonly.py`（仅测试所需最小改动）、`content/private/library/db_coverage.json`、`docs/library/研报数据库覆盖对账_2026-10-21.md` | 回报后释放 |

## 等你决定

见[决策记录 · 待用户决定](./docs/decisions/README.md#待用户决定)。最急：P-019 评级和目标价的写法；P-022、P-025 两家公司的引文；P-027 表达库；是否给 Codex 续费。

## 下一步

1. 用户指定 C-007 由哪个 Claude 会话做；做的会话先在此登记，再写课，成课放私有目录交你审。
2. 你：定 P-019；按需续费 Codex；批准 P-022、P-025、P-027 后，对应内容才进公开页。
3. Codex 运行中：E-013、E-016、E-019，回报后由 Claude 验收；之后再排 E-010、E-011。
