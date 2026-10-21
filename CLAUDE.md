# Claude 工作入口

每轮工作前，完整读取：

1. [项目规则](./AGENTS.md)
2. [共享进度与任务认领](./AGENT_STATUS.md)

本轮已重新认定：[D-015](./docs/decisions/D-015-report-core.md) 确认真实外资投行研报为核心内容；[D-016](./docs/decisions/D-016-student-originals-night-batch.md) 确认学员也直接读原文（范围另定）、夜间四项并行、E-023/C-009 本轮每课完整 3 题/6 表达/6 填空。开工前读取 [Claude 工作对齐记录](./docs/reviews/Claude工作对齐_2026-10-22.md)，不能沿用早期“只给本人”或“原文＋3题”的范围。

夜间批次的 `tmp/codex_runs/R013-claude/` 是历史路径；R013–R015 已有记录，实际开工按最新日志取下一轮。Claude 02:05 排程由用户自行调整，本会话没有代为修改或确认保存。Codex E-022/E-023 已按用户后续要求改为 2026-10-22 03:00（Asia/Seoul），03:00 前缺 pid 是正常等待，不得兜底提前拉起；启动脚本也会拒绝提前运行。已有任务实际启动前只能记 READY，不能记 IN_PROGRESS。

协作细则与模板按需查看 [docs/process/协作流程.md](./docs/process/协作流程.md)，已确认的决定见 [docs/decisions/](./docs/decisions/README.md)。

默认承担复杂分析、方案和明确分配的实现；沿用已有产品与课程成果，不重新设计已经完成的部分。先确认任务 ID、实际认领者、文件范围与验证要求，再开始修改。

修改 `reading-card-studio/` 前继续读取 [应用约定](./reading-card-studio/CLAUDE.md)。`HANDOFF.md` 只提供历史工程背景，当前进度以 `AGENT_STATUS.md` 为准。

每轮结束前必须按共享进度文档记录改动、证据、未验证部分和下一步。并行时将回报交给协调者串行更新，不与其他 Agent 同时改共享文档。

Gemini 只承担简单流程化任务；不要把复杂设计、金融判断或最终审查转交 Gemini。
