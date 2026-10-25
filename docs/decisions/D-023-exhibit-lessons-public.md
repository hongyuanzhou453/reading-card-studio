# D-023 读图课 x01、x02 批准公开

- 日期：2026-10-25（Asia/Seoul）
- 状态：accepted
- 依据：Claude 在 C-014b 报告里问“x01、x02 是否批准公开？”，并请用户“批准某一课时顺便确认那份研报在授权范围内”（D-022）。用户回答：“1，批准公开”。

## 决定

1. x01-bern-dc-pipeline（伯恩斯坦 2026-09-08 图表 3、4，柱线图）与 x02-bern-dc-mom（同一份报告图表 96、92，表格）批准公开：`source.approval` 记 approved、批准人、日期；移入公开书架 `content/shelf/tech_exhibits.json`。公开的科技书架由 1 课（DARPA 原文课）变为 3 课。
2. 按 D-022，这份研报的图表在用户所获授权的范围内（用户批准时一并确认）。

## 执行边界（未由本决定自动完成）

- “公开”指进入本地公开版构建（`deliverables/web/`）和试学页（`deliverables/pilot/`）；部署、上传、发帖仍需用户另行确认（P-001、P-004）。
- 研报正文仍只放私有仓库，公开页不含 `report_text`；页面上的图表与表格是按印出数字重画的。
- 两课未经 Gemini 质检，由用户直接批准。
- 私有仓库原来的 `shelf/exhibits_tech.json` 移到 `shelf/drafts/merged/`（不删除，留作历史），避免与公开书架重复。
