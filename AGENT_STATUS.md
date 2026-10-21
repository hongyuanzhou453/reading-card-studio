# 商科英语练习室 · 看板

> 每轮先读本文件和 [AGENTS.md](./AGENTS.md)，结束前更新本文件。本文件只放当前状态，控制在 80 行以内。
> 这是唯一的当前进度源；不要把旧交接、模型回复或建议分工当成正在执行的事实。
> 协作细则与模板：[docs/process/协作流程.md](./docs/process/协作流程.md) · 历史轮次与验证记录：[logs/rounds.md](./logs/rounds.md) · 决定：[docs/decisions/](./docs/decisions/README.md)

更新时间：2026-10-21（Asia/Seoul）

当前轮次：R011（E-014 合并；E-015 备料已交；Claude 接手 C-007–C-009）

本轮维护者：Claude 应用会话 / R011（电脑已连接；用户 10-21 晚指示“使用电脑，利用好研报数据库”）

当前状态：E-012 DONE；E-014 REVIEW（F-08–F-13 由 C-007 裁定修正）；E-015 REVIEW（备料已交，C-008 验收使用）；C-007–C-009 IN_PROGRESS；E-013 BLOCKED。

状态文件写入者：Claude 应用会话 / R011（C-007–C-009），收尾时释放。

当前分支：`codex/r011-shelf-landing`（从 R009 本地提交切出；R011 未提交，未合并 `master`，未 push，见 P-004）。`content/private/` 是独立的本地 git 仓库。

## 现在是什么情况

- 产品：商科英语练习室，面向准备实习的商科本科生（D-001），每周 8–10 小时（D-002），首期宏观主题、网盘交付（D-003），界面英文为主、中文按需（D-005）。
- 课程单位是误读点（D-007）：[目录](./docs/curriculum/traps.md) 20 条；数据格式 [lesson/v1](./docs/specs/lesson_v1.md)；`node scripts/check_lessons.cjs` 统一检查。
- 课程现状：公开可用 R2 两课（`content/lessons/`：L-T01-us-retail、L-T08-fomc-sep）；内部 R0 五课（`content/private/lessons/`，已按 F1–F8 修订并补迁移题）。E-014 实测既有 7 课全部 0 error/0 warn/0 gap，检查器测试 28/28；书架另有 6 课，见合并记录。
- 学员网页 v0.3：公开版 [deliverables/web/read_the_research_v0_3.html](./deliverables/web/read_the_research_v0_3.html)（只含 R2）；内部版在 `content/private/build/`。R009 文档记录 38 项浏览器检查通过（本轮未重跑），见[验证记录](./docs/reviews/网页v0.3验证记录_2026-10-21.md)。
- Studio 已冻结新功能（D-010），虚构署名已清理（D-009），R009 记录 `node test.js` 321 项通过（本轮未重跑）。
- 研报库 `rag_data/reports.db` 已到 FAT32 单文件上限，约 166 MB 只在 WAL 里；迁移前禁止写入（D-012，详见[核验记录](./docs/reviews/研报库数据库核验_2026-10-21.md)）。
- 尚未发生：学生试学、公开发帖、网页部署、收款、push。

## 文件从这里找

| 文件 | 用途 |
|---|---|
| [项目设计优化方案](./docs/项目设计优化方案_2026-10-21.md) | 现状诊断、目标结构、路线图（C-003） |
| [决策记录](./docs/decisions/README.md) | 含 D-014、D-013b；P-001–P-027，状态以登记表为准 |
| [误读点目录](./docs/curriculum/traps.md) · [lesson/v1 规范](./docs/specs/lesson_v1.md) | 课程主线与数据格式 |
| [产品与小红书运营方案](./docs/产品与小红书运营方案_2026-10-20.md) · [宏观体验包框架](./docs/宏观研报网盘体验包_引流框架_2026-10-20.md) | 定位、运营、首期交付框架 |
| [第 01 期可下载文件](./deliverables/macro_english_issue01_v0_1/) · [来源记录](./docs/macro_issue01/source_notes.md) | 美联储公共领域原文（R2）PDF 体验包 |
| [网页 v0.3 验证记录](./docs/reviews/网页v0.3验证记录_2026-10-21.md) | 构建命令、浏览器检查结果、未验证项 |
| [应用约定](./reading-card-studio/CLAUDE.md) · [HANDOFF.md](./HANDOFF.md) | Studio 代码规则与工程背景（旧快照） |

研报源库：`/Volumes/NAMEZY/外资研报/`，默认只读；进入时先读该库 `AGENTS.md` 和 `HANDOFF.md` 顶部的风险提示。

## 进行中与待办

| ID | 任务 | 负责 | 状态 | 下一步 |
|---|---|---|---|---|
| E-012 | 书架两课与量子案例落库、恢复检查器 | Codex / E-012 | DONE | 已由 E-014 按 Claude 裁定修正并收口；原四课 0 error |
| E-013 | 第 01 期迁移 | Claude 待重派 | BLOCKED | 按 D-014 改为书架格式，E-014 之后由 Claude 重派 |
| E-014 | 合并 R010/E-012、修正、重建与登记 | 本 codex exec 会话 | REVIEW | [合并验证记录](./docs/reviews/书架合并验证记录_2026-10-21.md)；F-08–F-13 待 Claude 裁定；未出正式页 |
| E-015 | 研报导读备料 | 另一个 Codex 会话 | REVIEW | 已交：A 摩根士丹利 9-16、B 摩根士丹利 8-21；由 C-008 验收 |
| C-007 | 裁定并修正 F-08–F-13，复跑书架门禁 | Claude 应用会话 | IN_PROGRESS | 只改省略标记相关字段 |
| C-008 | 两篇真实研报导读（A FOMC、B 沃尔玛），approval pending | Claude 应用会话 | IN_PROGRESS | 公开前须用户逐篇批准（D-014） |
| C-009 | 研报数据库只读接入（沙箱禁写外接盘） | Claude 应用会话 | IN_PROGRESS | 不写 rag_data、不 checkpoint（D-012） |
| E-009 | 3 位目标学生试学公开版网页（桌面），收回学习回执 | 用户 | READY | 每人约 15 分钟加 5 分钟访谈；结果写入 logs/rounds.md |
| E-010 | 从 lesson/v1 生成小红书卡片（Studio 适配器）和网盘 PDF | Codex | BACKLOG | 先等 P-003；只用 R2/R3 课程 |
| E-011 | 真机核查：iPhone Safari、微信内置浏览器、所选网盘预览 | Codex 或用户 | BACKLOG | 用公开版网页和第 01 期 PDF 各走一遍 |
| C-002 | 第 01 期官方材料专业核查 | Claude | READY | 可在 Claude 应用会话中执行 |
| C-005 | 第 01 期两段原文迁成 lesson/v1（T06、T18），再写 2–3 课 R2（T02、T07、T14） | Claude | READY | 美国联邦机构发布，逐个来源核实条款 |
| E-004 | 学生端实现范围 | Codex + Claude | BACKLOG | 等 E-009 结果 |
| C-001 | 咖啡店样例核查 | Claude | BACKLOG | 储备 |
| G-001 | 旧选题转运营表 | Gemini | BACKLOG | Gemini 暂停（D-011） |

已完成任务见 [logs/rounds.md](./logs/rounds.md)。

### 当前文件占用

| 执行者 | 任务 | 允许修改的文件 | 释放条件 |
|---|---|---|---|
| Codex / R011 | E-014 | 全部已释放；文件清单见合并验证记录 | 已交 Claude REVIEW；本会话不提交 |
| Claude 应用会话 | C-007–C-009 | content/shelf/macro_lessons.json、content/private/shelf/companies_lessons.json、content/private/library/db_*、content/private/shelf/private_*、scripts/library/db_readonly.py、docs/reviews/研报导读与数据库接入记录_2026-10-21.md、deliverables/web/shelf_*、content/private/build/shelf_*、tmp/claude_runs/、AGENT_STATUS.md、logs/rounds.md | 收尾回报后释放 |

## 等你决定

见 [决策记录 · 待用户决定](./docs/decisions/README.md#待用户决定)：P-019 评级写法、P-022 IonQ、P-025 沃尔玛、P-027 表达库等；D-014 已确认三篇一组、3 题/6 表达/6 填空。

## 下一步

1. Claude 先裁定 E-014 的 F-08–F-13，另行明确课程字段修订许可；不得放宽门禁直接出包。
2. 内容门禁通过后按合并验证记录构建、沙箱外浏览器验收、审 diff 并分来源本地提交；本轮无 Git 写操作。
3. E-013 按 D-014 改为书架格式，由 Claude 重派；E-015 保持独立执行，仅待回报，不汇总结果。
