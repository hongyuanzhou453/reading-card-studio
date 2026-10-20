# D-012 研报库数据库只读核验，迁移前禁止写入

- 状态：accepted（2026-10-21，用户同意方案 D7）
- 决定：在 `rag_data` 迁到非 FAT32 卷之前，不对它做任何写入、checkpoint 或 VACUUM；备份时 `reports.db`、`-wal`、`-shm` 三个文件一起复制。
- 核验结果（R009）：数据库逻辑上完整（quick_check 和逐表 integrity_check 均为 ok；reports 26,069、chunks 1,086,922），但约 166 MB 数据只存在于 WAL；两份 7 月 22 日的备份不能直接使用。详见 [研报库数据库核验](../reviews/研报库数据库核验_2026-10-21.md)。
- 研报库 `HANDOFF.md` 已加风险提示。
- 待决：迁移位置（P-002）。
