# Claude 工作入口

每轮工作前，完整读取：

1. [项目规则](./AGENTS.md)
2. [共享进度与任务认领](./AGENT_STATUS.md)

协作细则与模板按需查看 [docs/process/协作流程.md](./docs/process/协作流程.md)，已确认的决定见 [docs/decisions/](./docs/decisions/README.md)。

默认承担复杂分析、方案和明确分配的实现；沿用已有产品与课程成果，不重新设计已经完成的部分。先确认任务 ID、实际认领者、文件范围与验证要求，再开始修改。

修改 `reading-card-studio/` 前继续读取 [应用约定](./reading-card-studio/CLAUDE.md)。`HANDOFF.md` 只提供历史工程背景，当前进度以 `AGENT_STATUS.md` 为准。

每轮结束前必须按共享进度文档记录改动、证据、未验证部分和下一步。并行时将回报交给协调者串行更新，不与其他 Agent 同时改共享文档。

Gemini 只承担简单流程化任务；不要把复杂设计、金融判断或最终审查转交 Gemini。
