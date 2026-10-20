# D-011 协作精简、每轮本地提交、Gemini 暂停

- 状态：accepted（2026-10-21，用户同意方案 D6）
- 决定：
  - `AGENT_STATUS.md` 只放当前状态（约 60–80 行）；历史移到 [logs/rounds.md](../../logs/rounds.md)，协作细则和模板移到 [docs/process/协作流程.md](../process/协作流程.md)，决定放在本目录。
  - 每轮结束只提交本轮自己的文件；push 仍需用户确认。
  - Gemini 在认证修好前暂停；固定转录类工作改用确定性脚本。
  - Claude 通过 Claude 应用会话直接读写文件夹，不依赖 CLI 密钥。
- 实施说明：方案原写“新建 `BOARD.md`”。为避免改动 5 处入口引用，保留文件名 `AGENT_STATUS.md` 作为看板，效果相同。
- 实施（R009）：已做快照提交，未提交的成果按主题拆成 4 个提交，放在本地分支 `claude/r009-roadmap`；没有合并进 `master`，也没有 push（见 P-004）。
