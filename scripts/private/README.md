# 本机原文取文工具（E-016）

本目录只放 `extract_passages.py`、`test_extract_passages.py` 和本说明。
课程定位数据由 Claude 维护；这里不写课程、不改锚点、不构建公开页面。
原文生成物唯一目录是 `content/private/close_reading/build/`。

## 用法

在 English 工作区根目录运行，使用本机已有 Python 3、`pdftotext` 和同套 Poppler 的 `pdfinfo`，不安装依赖：

```sh
PYTHONDONTWRITEBYTECODE=1 python3 -B scripts/private/extract_passages.py
PYTHONDONTWRITEBYTECODE=1 python3 -B scripts/private/extract_passages.py content/private/close_reading/p-m04-ms-fomc.json
PYTHONDONTWRITEBYTECODE=1 python3 -B scripts/private/extract_passages.py --fixed-time 2026-10-21T00:00:00Z content/private/close_reading/p-m04-ms-fomc.json
PYTHONDONTWRITEBYTECODE=1 python3 -B scripts/private/test_extract_passages.py
```

不指定文件时按文件名排序处理 `content/private/close_reading/*.json`。
也可指定一个或多个定位 JSON；输出目录固定，没有公共构建或临时正文输出选项。
`--fixed-time` 接受带时区的 ISO 8601 时间，统一为 UTC；相同输入、PDF、工具版本与固定时间生成相同字节。
命令成功退出 0；任一课程失败退出非 0，并停止本次后续课程处理。
每课必须先完成全部校验和提取，再写该课文件；失败时既有旧构建不会删除，不应当作本次成功结果。

## 输入与匹配规则

输入格式保持 `close_reading/v1`：

- `id` 是课程 ID；`report.pdf_path` 是 `/Volumes/NAMEZY/外资研报/` 内 PDF 的绝对路径；先检查文件存在、`report.pdf_sha256` 和 `report.page_count`。
- `passages[]` 含唯一 `id`（P1、P2…）、从 1 起的 `page`、各 1–8 词的 `start` 和 `end`；`focus` 等课程字段不参与取文。
- 每页运行 `pdftotext -layout -enc UTF-8 -f P -l P <pdf> -`；页文字与锚点均折叠空白，以大小写敏感的完整词边界匹配。从 start 首词起到 end 末词止，包含两个锚点。两个锚点在该页各出现一次，end 必须位于 start 之后且不重叠；不做 OCR、断词修复、模糊匹配或跨页拼接。

## 输出字段

`content/private/close_reading/build/<id>.passages.json`：

| 字段 | 含义 |
| --- | --- |
| `schema` | `close_reading_passages/v1`，仅为提取生成物标识，不修改输入格式 |
| `id` | 输入课程 ID |
| `report.pdf_sha256`、`report.page_count` | 实测并与输入核对过的 PDF 指纹、页数 |
| `tool.name`、`tool.version` | `pdftotext` 和实际版本 |
| `extracted_at` | UTC ISO 8601 时间；可用 `--fixed-time` 固定 |
| `passages[].id`、`page` | 段落 ID 和 PDF 页码 |
| `passages[].words` | 折叠空白后的词数，按空白分词 |
| `passages[].sha256` | `text` 的 UTF-8 字节 SHA-256，不含额外换行 |
| `passages[].text` | 折叠空白后、包含起止锚点的原文 |

## 安全约束与验证

脚本不调用模型、接口或数据库连接，不向外接盘写文件；子进程也设置 `PYTHONDONTWRITEBYTECODE=1`。
读取 PDF 内容前，对源 PDF 使用不带 `O_CREAT`、`O_TRUNC` 的写模式打开探测，立即关闭成功的描述符，绝不写字节。
若内核已拒绝写打开（EPERM、EACCES 或 EROFS），沿用当前保护；否则通过 `/usr/bin/sandbox-exec` 重启自身，使用：

```text
(version 1)(allow default)(deny file-write* (subpath "/Volumes/NAMEZY"))
```

重启后仍必须探测到写打开被拒绝，不能只信环境标记。
无法证明保护、无法启动沙箱或依赖缺失时立即失败。
本会话的 workspace-write 已拒绝外接盘写打开，故无需尝试会失败的嵌套沙箱。

PDF 页面和正文只在内存中流转，正文只写上述私有目录；不打印正文、锚点值或 Poppler 的原始错误信息。
成功时终端每行只含段落 `id`、`page`、`words`、`sha256`；失败只报课程/段落 ID、页码、锚点名称（start/end）与原因。
构建目录及输出文件拒绝符号链接，输出文件还拒绝硬链接，避免正文经链接写出私有目录。新输出文件权限为 0600。
不清理旧输出、不写 Git、不发布。原文构建仍属 D-014 的用户本人私有用途。

测试使用原创文本夹具检查正常、缺失、重复、倒序、跨行空白等匹配；真实样例跑两次固定时间构建，断言 4 段、每段 40–250 词、段落 SHA-256 相同、整文件逐字节相同。
测试失败信息仅含元数据和错误标签，不展示真实段落；测试不使用 `/tmp` 存放原文。
本轮命令、退出码和写保护证明保存在 `tmp/codex_runs/E-016/verification.json`，其中不含段落正文。
