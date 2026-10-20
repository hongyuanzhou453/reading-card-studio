# 商科英语练习室 · 看板

> 每轮先读本文件和 [AGENTS.md](./AGENTS.md)，结束前更新本文件。本文件只放当前状态，控制在 80 行以内。
> 这是唯一的当前进度源；不要把旧交接、模型回复或建议分工当成正在执行的事实。
> 协作细则与模板：[docs/process/协作流程.md](./docs/process/协作流程.md) · 历史轮次与验证记录：[logs/rounds.md](./logs/rounds.md) · 决定：[docs/decisions/](./docs/decisions/README.md)

更新时间：2026-10-21（Asia/Seoul）

当前轮次：R009

本轮维护者：Claude

当前状态：R009进行中。用户2026-10-21回复“你按照方案推进下去”，按推荐同意D1–D7（记为D-006至D-012）；Claude执行C-003路线图中由Agent完成的部分（C-004）。学生试学、平台发布、部署与push仍待用户。

状态文件写入者：Claude / R009（进行中，完成后释放）。

当前分支：`claude/r009-roadmap`（本地提交，未合并 `master`，未 push，见 P-004）。

## 现在是什么情况

- 产品：商科英语练习室，面向准备实习的商科本科生（D-001），运营预算每周 8–10 小时（D-002），首期宏观主题、网盘交付（D-003）。
- 课程单位是误读点（D-007）：目录 [docs/curriculum/traps.md](./docs/curriculum/traps.md)；数据格式 [lesson/v1](./docs/specs/lesson_v1.md)；检查器 `node scripts/check_lessons.cjs`。
- 公开内容只用 R2/R3（D-008）；R0 课程与证据快照在 `content/private/`（独立本地 git，不进主仓库）。
- 学习界面英文为主，中文按需展开（D-005）；学员端文案守则写在 AGENTS.md。
- Studio 冻结新功能（D-010），只修 bug、清理虚构署名（D-009）、加适配器和测试。
- 研报库 `rag_data/reports.db` 已到 FAT32 单文件上限，约 166 MB 只在 WAL 里；迁移前禁止写入（D-012，P-002）。
- 尚未发生：学生试学、公开发帖、网页部署、收款、push。

## 文件从这里找

| 文件 | 用途 |
|---|---|
| [项目设计优化方案](./docs/项目设计优化方案_2026-10-21.md) | 现状诊断、目标结构、路线图（C-003） |
| [决策记录](./docs/decisions/README.md) | 已确认的决定与待决事项 |
| [误读点目录](./docs/curriculum/traps.md) · [lesson/v1 规范](./docs/specs/lesson_v1.md) | 课程主线与数据格式 |
| [产品与小红书运营方案](./docs/产品与小红书运营方案_2026-10-20.md) · [宏观体验包框架](./docs/宏观研报网盘体验包_引流框架_2026-10-20.md) | 定位、运营、首期交付框架 |
| [第 01 期可下载文件](./deliverables/macro_english_issue01_v0_1/) · [来源记录](./docs/macro_issue01/source_notes.md) | 美联储公共领域原文（R2）体验包 |
| [v0.2 选材与交互改版](./docs/macro_interactive_v0_2/选材与交互改版.md) · [验证记录](./docs/macro_interactive_v0_2/验证记录.md) | 五篇券商样例（R0，内部） |
| [研报库数据库核验](./docs/reviews/研报库数据库核验_2026-10-21.md) | D-012 核验结果与迁移步骤 |
| [应用约定](./reading-card-studio/CLAUDE.md) · [HANDOFF.md](./HANDOFF.md) | Studio 代码规则与工程背景（旧快照） |

研报源库：`/Volumes/NAMEZY/外资研报/`，默认只读；进入时读取该库 `AGENTS.md` 和 `HANDOFF.md` 顶部的风险提示。

## 进行中与待办

| ID | 任务 | 负责 | 状态 | 下一步 |
|---|---|---|---|---|
| C-004 | 执行 C-003 路线图（阶段 0–2 中 Agent 可完成部分） | Claude / R009 | IN_PROGRESS | 见下方文件占用 |
| C-002 | 第 01 期官方材料专业核查 | Claude | READY | 原阻塞是 CLI 403；现可在 Claude 应用会话中执行 |
| E-004 | 学生端实现范围 | Codex + Claude | BACKLOG | 等 3 位学生试学结果 |
| C-001 | 咖啡店样例核查 | Claude | BACKLOG | 储备 |
| G-001 | 旧选题转运营表 | Gemini | BACKLOG | Gemini 暂停（D-011） |

已完成任务（E-001–E-003、E-005–E-008、G-002、C-003）见 [logs/rounds.md](./logs/rounds.md)。

### 当前文件占用

| 执行者 | 任务 | 允许修改的文件 | 释放条件 |
|---|---|---|---|
| Claude / R009 | C-004 | `AGENT_STATUS.md`、`AGENTS.md`、`CLAUDE.md`、`GEMINI.md`、`.gitignore`、`docs/decisions/**`、`docs/process/**`、`docs/curriculum/**`、`docs/specs/**`、`docs/reviews/**`、`logs/**`、`content/**`、`scripts/**`（新增）、`personal/**`、Studio 的 `train.js`、`research_picker.js`、`train.html`、`test.js`，以及 `README.md`、`reading-card-studio/CLAUDE.md` 中的示例描述（仅虚构署名清理）、`deliverables/**`（新增）；研报库仅 `HANDOFF.md` 风险提示 | 各子项完成、验证并写入轮次记录后释放 |

## 等你决定

见 [决策记录 · 待用户决定](./docs/decisions/README.md#待用户决定)：P-001 网页部署、P-002 研报库迁移位置、P-003 小红书承接方式、P-004 合并与 push。

## 下一步

R009 结束时更新。
