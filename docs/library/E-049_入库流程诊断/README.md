# E-049 入库流程诊断（存档）

2026-10-23 从 tmp/codex_runs/E-049/ 原样复制（Codex 只读诊断，Claude 验收通过）。diagnosis.md 里“本目录既有运行日志”指原 tmp 目录；运行日志已移到私有仓库 codex_logs/。

要点：最早可证实的失败是 2026-07-10 正文抽取预检（所用 Python 缺 pypdf）；7 月 16–20 日出现数据库锁和 OCR 渲染失败（pdftoppm 读不了 xref，不是模型额度）；reports.db 已到 FAT32 单文件上限，WAL 必须和主文件一起保全。迁库后修复顺序与工时（约 12.5–25 人时，不含复制与识别运行）见 diagnosis.md 的“迁库后修复顺序”一节；其中命令均为草案，未执行。
