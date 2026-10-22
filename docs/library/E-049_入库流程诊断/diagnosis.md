# E-049 · 研报库入库与刷新流程诊断

轮次 R024；交付状态 **REVIEW（只读诊断已交付，待 Claude 验收）**。执行者 Codex / 当前会话 / 实际模型版本 unknown。取证与交付检查时间：2026-10-23 00:50–01:03，Asia/Seoul（UTC+09:00）。报告与 [pipeline.json](./pipeline.json) 共同交付；本目录既有运行日志由派工器维护，本卡仅新增这两份文件。

## 结论

1. **这是几条相连但没有自动闭环的流程。** `refresh_research_library.py` 刷新派生报告、预检与页面，不采集新 PDF、不更新正式目录、不执行正文入库/OCR。当前浏览器直接读元数据与摘要 JSONL，搜索的是文件名、分类和核心观点，不接 `chunks_fts`。网页能显示新研报，不能证明全文入库成功。[E02–E05、E19]
2. **最早可证实的失败点是 2026-07-10 的正文抽取环境预检；同日完整刷新在静态视图验收处失败。** 7 月 6 日尚有完整刷新成功记录。随后 7 月 16–17 日批次出现数据库锁，7 月 19–20 日 OCR 出现 PDF 渲染失败；目前数据库还卡在 FAT32 单文件上限。它们是不同层面的故障，不能归成一个日期、一个原因。[E06–E14、E22]
3. **并非“7 月后全部停摆”。** OCR 日志明确记录 7 月 19 日 4 份 `ok`、`db_updated=true`；元数据 mtime 到 9 月 22 日，补充摘要 mtime 到 9 月 28 日。后两项只是文件活动时间。任务卡的“研报日期截止 9 月 20 日”和“约 3,354 份图片版”作为输入条件保留，本轮未读原 PDF、正式元数据内容或数据库，不能独立重算。[E09、E17]

## 范围与证据强度

- 仅读指定根文档、六个指定脚本、`lib/*.py`、配置、诊断/核查报告、允许的运行日志；数据库及摘要正文文件只取文件大小与 mtime。库内 Git 仅运行 `git -C <库> log` 及其路径/提交筛选、`--stat`，没有运行 status、diff、show 或任何写操作。
- 未运行任何库内 Python/Shell 脚本，连 `--help`、`--dry-run` 也没有运行；没有导入库模块、打开任何 DB、读取 PDF/摘要正文、联网、装依赖、复制源库或启停服务。未写 `/Volumes/NAMEZY/`。只读检查采用标准库元数据/文本处理，使用 `python3 -B` 避免字节码缓存。
- **直接证据**：现有代码、日志记录、报告明确字段、当次 stat。**历史核验转述**：HANDOFF 的 10 月 21 日数据库完整性结果，本轮没有复验。**推断**：原因关联与修复设计，均另行说明。mtime 不能等同最后成功时间；无证据的成功时间为 `unknown` / JSON `null`。
- `rag_system/`、采集器、根目录 OCR/T5 驱动脚本不在源代码读取白名单内。本轮只通过允许的 README、预检报告与测试契约识别其接口；其内部实现、事务、模型配置与命令参数不能声称已审查。没有绕过范围去读这些源码或历史补丁。

## 流程图（文字版）

```text
人工/外部采集（具体采集脚本与停止原因 unknown）
  → 2025年/、2026年/ 的原始 PDF（不修改原件）
  → classify_reports.py + config/{brokers,classification_rules,entities}.yaml
  → output/{year}_report_meta.jsonl + 年度 Markdown 索引
      ├→ organize_files.py → 整理后/ 符号链接、年度目录索引
      ├→ rag_system/pipeline.py Step1 或 sync_metadata.py --apply
      │    → reports.db：先登记 reports 元数据
      │    → Step2 + pdf_processor.py：文本抽取、分块
      │        ├→ 有可用文本 → 更新 reports 正文、chunks、chunks_fts
      │        └→ 无可用文本/图片版 → 外部 OCR（迁库后接入，Mac 不做识别）
      │             → 按源文件与页号验收 → 同一正文/分块入库接口
      │    → Step3 / run_summaries.py → DB 摘要及摘要文件（旧路径）
      └→ T5 / 补充速览文件（另一条摘要产物路径，驱动脚本未在白名单）
           → rag_data/t5_summaries/{burn_t5,quick_summaries_supplement}.jsonl
           → lib/summary_classifier.py → 摘要增强元数据
           → launch_report_browser.py → 127.0.0.1:8765
                 ├→ 元数据 + 核心观点的内存搜索（当前没有接 DB FTS）
                 └→ lib/english_study_extractor.py → 即时读取 PDF 前几页

旁路：refresh_research_library.py + config/refresh_workflow.yaml
      → 预检、覆盖率/同步计划、核查报告、派生网页与 generation 闭环
      → 不执行上面的采集、正式元数据写入、DB 入库、OCR 或摘要生成
start_learning_ecosystem.sh 仅启动浏览器与 English 工坊，不承担入库。
```

**顺序修正**：DB 元数据登记发生在抽取之前，Step2 已写正文/chunks/FTS，摘要发生在之后；不存在“先摘要，再把全文第一次写进 DB”的单一路径。T5 文件也不能等同于 DB 的 `has_summary` 或全文覆盖率。[E06、E15、E16、E19、E21]

## 每一步：脚本、读写、环境与最后成功

| 步骤 | 脚本/模块与输入输出（以下写入均为代码行为，本轮未执行） | 环境 | 最后可证实成功 / 最新活动 / 当前判断 |
|---|---|---|---|
| 原件接收 | 外部采集器 unknown；新 PDF 放入年度原件目录。`lib/paths.py:13–16` 定义年度路径。 | 卷挂载、原始来源；没有看到定时器或下载器证据。 | 最后成功 unknown；9/20 是任务卡给定的内容截止日期，无法据此判断下载器停在何日。 |
| 目录登记/分类 | `classify_reports.py`；读原件与三套规则，写正式 `output/*_report_meta.jsonl`、年度索引。README/AGENTS 说明，未读该脚本源码。 | Python；配置实际为 JSON 兼容 YAML，用标准库 `json`，无需据此安装 PyYAML。 | 7/10 同步报告记录 26,069 条正式目录与 DB 一致；当前两年正式与增强元数据 mtime 均为 9/22 11:34:40。分类最新成功 unknown，不能把 mtime 当验收。 |
| 分类目录链接 | `organize_files.py`；读元数据与原件，写 `整理后/` 链接与年度 `_目录索引.txt`。 | 文件系统链接能力、正确目标路径；迁库后必须验证。 | 7/10 预检仍计划补 4,203 个链接、13 个冲突；没有随后成功补齐的日志。[E23] |
| DB 元数据登记 | `rag_system/pipeline.py` Step1；另有 `rag_system/sync_metadata.py --apply`。读正式/指定元数据，更新 `reports.db`。 | SQLite；Python 运行环境。 | 明确写入成功：6/30 22:17:50，新增 20,249、更新 2,283，合计 26,069；7/10 in_sync。10/21 HANDOFF 仍为 26,069。相对文档的 34,229 份原件少 8,160 份，但未经逐项对账，不能称为精确缺失集合。 |
| 原生文本抽取与分块 | `rag_system/pipeline.py --step 2`、`pdf_processor.py`、`database.py`；读 PDF 与未处理队列，更新 reports 正文、chunks、FTS。接口由测试和预检报告确认。 | 应固定 `/opt/anaconda3/bin/python3`，要求 `pypdf`、`requests`；README 另说明 `pdfplumber` 兜底，SQLite 须支持 FTS5。当前安装未探测。 | 原生抽取最后成功时间 unknown；7/10 快照只有 267 份有正文。10/21 历史核验称 1,086,922 chunks，证明后来有增长，但没有本轮可读的逐批成功时间。7/10 已因解释器缺依赖被阻断。 |
| OCR 补正文 | T2 OCR 驱动脚本名 unknown；现存 `t2_ocr/full_run.log`、`ocr_log.jsonl`；渲染依赖 `pdftoppm`，历史模型 `mimo-v2.5`。成功结果回写 DB，具体实现未读。 | 先可渲染 PDF，再调用识别；未来识别运行在外部环境，引擎待定。 | 最后直接成功记录：7/19 09:49:33，4 份、54 页、`db_updated=true`。7/20 所记 45 次全是 raster_failed；不是 2,703 份全量跑完。 |
| DB 摘要 | `pipeline.py` Step3、`rag_system/run_summaries.py`；取有正文未摘要记录，调用模型，`update_report_summary`，写摘要输出。 | Python、requests、外部模型/API；凭证/额度 unknown，本轮未读/未试。 | 最后成功 unknown；7/10 快照 DB 摘要 267。测试有更新/文件写入契约，不能当真实生成成功。 |
| T3/T4/T5 与补充速览 | T3/T4 日志；T5 驱动未确认。T5 写 `burn_t5.jsonl`，补充写 `quick_summaries_supplement.jsonl`；`lib/summary_classifier.py` 读 T5 完善分类。 | 历史 T3 使用 MiMo；具体 T5 模型与补充速览的正文依据 unknown。 | T3 完整批次 4,286 份结果，日志 mtime 7/17；7/20 sweep2、T4 仍见个项成功，但批次未闭合。T5 文件 mtime 7/22 20:11:50，补充文件 9/28 11:10:42；无 T5 运行日志，摘要成功时间/质量 unknown。未读两份摘要正文。 |
| 刷新派生物 | `refresh_research_library.py` 读配置、源元数据及 DB 相关计划；`--write` 写 `output/` 下报告、generation 与网页。其子流程可能只读打开 DB。 | 启动它的 `sys.executable`；macOS `sandbox-exec` + FSEvents；partial write 还受 generation 限制。 | 最后有报告支持的完整成功：7/6 09:59:51；7/10 15:14:05 保存 failed、pending，33/34 ok。10/2 静态验证仍 1 fail（旧 DB mtime 基线）。 |
| 浏览器/工坊 | `launch_report_browser.py` 读增强/基线元数据、T5/补充摘要、HTML；即刻抽前几页 PDF；启动脚本另起 Node 工坊。 | 标准库 HTTP、8765；抽页仍需 pypdf/pdfplumber；工坊 Node>=18、4870，macOS `open`。 | 最后实际启动成功 unknown；9/28、10/2 有功能提交，HTML mtime 到 10/16；HANDOFF 声称稳定运行，本轮未连 localhost 或启动验证。 |

嵌入日志的时间没有时区，上表按项目 Asia/Seoul 解读；原始字符串保留在 JSON。报告生成时间与 FAT 卷 mtime 可不一致，例如 health 内文为 7/6 09:59:51，mtime 为 08:59:50；不能拿一小时偏差推断故障。原生抽取与摘要的缺证据部分明确保留 unknown。

## 故障时间线、原因与能证明的边界

### 1. 7 月 6 日成功 → 7 月 10 日抽取预检失败

- `output/health/library_health.md:3–4,24–27,89–92`：7/6 完整刷新 39/39、post-summary 8/8、静态检查 0 fail；这是历史报告，非本轮测试。
- `output/rag_extract_preflight/rag_extract_preflight_report.md:3–8,31–42`：7/10 ready=false，实际解释器 `/opt/homebrew/opt/python@3.14/bin/python3.14` 报 `ModuleNotFoundError: No module named 'pypdf'`，验证后命令为空。
- `output/rag_execution_packet/rag_execution_packet.md:43–55`：该环境错误传递到执行卡，默认抽取命令与 hard cap 都未形成。**硬上限校验失败在这里是“没有有效命令”的后果，不证明 pipeline 的限额功能坏了。**
- `lib/rag_planning.py:106–116,190–198` 显示回退到调用进程的 `sys.executable`，而非自动寻找 Anaconda。根因是解释器选择与依赖环境不一致；迁库不会自动修复它。7/6 尚 ready、7/10 已 fail，但精确变更时刻/由谁换解释器 unknown。

### 2. 7 月 10 日刷新在最后验收处中止

- `output/refresh/last_refresh.md:3–26,46–79`：`status=failed`、generation pending，首个非零子步骤 `static_view_validation=1`，保护对象未变化。
- **当次错误用保存的 JSON 还原**：`last_refresh.json:9221–9228`，72 项中 60 ok / 3 warn / 9 fail。既有抽取预检/执行命令空缺，也有 `mismatched=health`、`health_pdf_total=None`、health 嵌入字段缺失及下游状态计数失败。
- 直接原因是验收条件未满足，包含环境阻断与 health/generation 产物不一致。究竟为何 health 读取为空，白名单内的刷新代码与历史报告不足以定位到唯一源码缺陷；不能写成已证实“某一行路径坏了”。刷新遇非零立即停，后续 health/final consistency 没有完成本轮闭环。
- 当前 `static_view_validation_report.md` 已是 **10/2** 版本，71 ok / 1 fail，`rag_execution_db_mtime_current` 的基线仍为 1782825468。不能用它替代 7/10 当次错误，也不能把 71 个静态一致性 ok 写成 RAG 预检已修好；它仍展示 ready=false、guard_fail=2/6。[E22]

### 3. 7 月 16–17 日开始可见数据库锁；7 月 19–20 日仍出现

- `burn_t3_all.log:101–107,5276–5307`：首个错误为 `DB 只读查询重试 5 次仍失败: database is locked`。全日志 882 条 `db_error`，最终处理集 5,171，成功结果 4,286；不可把其差额 885 全归锁错误。日志没有逐行时间，mtime 为 7/17 01:41:18、报告耗时 102 分钟，只能把该批次定位在 7/16 深夜至 7/17；不能给首条锁错误编造精确时刻。
- `burn_t3_sweep.log:51–52` 再有 2 条锁错误（mtime 7/19 10:16:12）；`burn_t3_sweep2.log:45–47` 再有 3 条（mtime 7/20 20:06:02）。两份日志分别停在 384/982、97/600，没有批次成功收尾。
- **已证实的是锁争用/访问未能在重试内完成。** 并行写入、长事务、checkpoint 失败可能共同影响；日志没有锁持有者与 SQLite 错误码，不能断言“FAT32 导致每一条锁错误”。迁后应单写入者、小事务、先做副本压力验证，不能仅增加模型并发。

### 4. 7 月 19 日部分 OCR 成功，7 月 20 日渲染阶段失败

- `t2_ocr/ocr_log.jsonl:1–10`：6 次 raster_failed、4 次 ok；成功行 7–10 的 `db_updated=true`，合计 54 页、260,900 字符。该日志共 55 条：51 raster_failed、4 ok。
- 错误是 `pdftoppm 失败 rc=1: Couldn't find trailer dictionary ... Couldn't read xref table`；失败记录 pages=0、tokens_in/out=0、db_updated=false。
- 行 11–55 是 7/20 20:03:32–33 的 45 条失败；`full_run.log:1,2–47` 显示目标 2,703、concurrency=24，却只留下 45 次失败尝试，无全量收尾。
- **直接失败在 OCR 前的 PDF 解析/栅格化，不是模型额度。** 原件损坏、文件内容不符、访问到错误输入等都待原件副本检查；本轮没有读 PDF，不能定位为某一种。日志的 55 个 filename 均不以 `._` 开头，不能把这一批简单解释成 AppleDouble。没有证据把 2,703 的旧目标集等同于如今 3,354 份图片版。

### 5. 当前数据库达到 FAT32 文件上限，WAL 必须保全

当次 stat（Asia/Seoul；**仅元数据，无任何 DB 打开**）：

| 文件 | 字节数 | mtime |
|---|---:|---|
| `rag_data/reports.db` | 4,294,963,200 | 2026-10-16 16:49:06 +09:00 |
| `rag_data/reports.db-wal` | 2,113,934,952 | 2026-07-19 10:05:10 +09:00 |
| `rag_data/reports.db-shm` | 4,128,768 | 2026-10-22 10:34:16 +09:00 |

主文件 = 2^32−4096，符合 4 KiB 页数据库在 FAT32 单文件上限前的最大整页大小。**卷为 FAT32、逻辑页数 1,089,023、40,448 页只在 WAL、完整性检查 ok，来自 HANDOFF:7–13 的 10/21 历史核验，本轮未重新测试文件系统或 DB。** 40,448×4096=165,675,008 字节（158 MiB），不是整份 2.11 GB WAL 都等于“缺失数据”。

当前无法靠 mtime 精确确定首次撞上文件上限的日期；HANDOFF 称 WAL 自 7/19 未合并、7/22 两份备份异常；本轮大小和 WAL mtime 与之相容。主文件 10/16 修改也不证明完整 checkpoint 或新批次入库成功。没有取得直接 `SQLITE_FULL` / `File too large` 报错，结论应写成**强证据的容量阻断及历史核验，不冒充已复现错误栈**。

不要只取主 DB、不要删除/截断 WAL/SHM。HANDOFF 还说 `reports_pre_ocr_backup_20260722_1843.db` 被截断、1855 版本首页清零；压缩的 7/24 备份尚未完整性检查，不能直接选作已验收恢复点。

### 6. 9–10 月展示继续发展，但缺少新的入库闭环

- 最新正式目录/增强目录文件 mtime 9/22，T5 7/22，补充速览 9/28，浏览器 HTML 10/16。[E17] 无 T5 `.log`，不读 `.jsonl` 正文来代替生成日志。
- Git `076b9bf`（7/5）外置刷新流程、`3bf8424`/`7d4002f`（7/8）抽取/编排 RAG **planning**，不是新增入库执行；`5e4b675`（7/4）包含 pipeline 路径修复的历史提交，不能视为 10 月代码和运行均已验证。
- `9d092a6`（9/28）加入浏览器/工坊启动，`300eba6`（9/30）归档 UI/展示产物，`1283512`（10/2）加入对比搜索。提交证明功能变更，不能证明 PDF 刷新或 DB 回填成功。7/8 到 9/28 的提交空档也不等于运行空档。[E18]
- 浏览器 `load():101` 只要任意增强元数据文件存在就优先选整组增强文件，缺少逐年份新鲜度判断；`218,704` 的搜索使用元数据与核心观点 blob；`299` 的“100% 覆盖”启动文案固定出现，不能作为覆盖率断言依据。迁库后需逐项对账，不能拿网页列表数量代替全文覆盖率。[E19]

## 迁库后修复顺序、工时与副本验收

以下全是**建议，不是本卡已获准执行的命令**。迁移、DB 写入/恢复、批量元数据改写与外部识别均须后续任务及用户确认；本卡不扩大授权。人时为估算，不含整库复制耗时、硬盘等待、模型运行和用户验收等待。

| 顺序 | 要改/要做 | 估算人时 | 风险与先在副本上验证的办法 |
|---|---|---:|---|
| A | 确定新卷与结构，先读 E-048 演练结果。Mac 工作库优先 APFS；需要跨平台时再评估 exFAT。工作 DB 放本地连接固态盘，保留旧卷与不可变备份；不在网络文件系统上做活跃 SQLite。 | 0.5–1 h | 本轮未测新卷。另卡验证大于 4 GiB 合成文件、SQLite WAL/文件锁、空间余量与断电恢复；不以格式名称代替实测。 |
| B | 确认没有活跃写者后，稳定快照复制 DB/WAL/SHM 成套文件、代码/配置/输出与所需原件。保留封存副本，再做独立工作副本；先校验大小/hash，稳定前后源三件套不变化。只在工作副本打开 DB、核验并 checkpoint。 | 1–2 h | “连拷三件套”不解决复制期间并发写入；若无法确认静止则暂停。副本检查 quick_check、完整 integrity_check、reports/chunks 与 FTS 一致性，记录 checkpoint 三元返回值并要求 busy=0、全部帧完成。任一失败保留现场，不能退回旧卷跑 VACUUM/删除 WAL。 |
| C | 修迁库路径：`start_learning_ecosystem.sh:9–10` 两个绝对根；`lib/paths.py:6–15` 的 DB/原件位置；正式/增强元数据 filepath、DB filepath、整理后链接与旧 preflight 路径/mtime 基线；`rag_system` 内部路径待扩展只读源码审查。若只迁 rag_data，不能照搬“整体根目录迁移”的方案。 | 2–4 h | 数据行路径回填属于后续授权的迁移，不在本卡做。先列旧根→新根映射、缺失/冲突数；副本抽 2025/2026、中文/空格路径、普通/图片 PDF、链接目标。每种消费者都能解析到同一源文件；不要用未核对的全局替换。 |
| D | 统一解释器，用 `/opt/anaconda3/bin/python3` 驱动预检/刷新及抽取；明确 `RAG_PYTHON`。检查 pypdf、pdfplumber、requests 与 SQLite FTS5。修 guard：数据库保护覆盖 DB/WAL/SHM，不能只监测主 DB mtime。 | 1–2 h | 只在副本 import/测试，避免隐式初始化 DB；缺依赖另行制定环境安装卡。当前 guard 名义只读仍可能触及 DB/SHM，不能为通过而关闭 guard 或乱加 immutable。|
| E | 在副本重建覆盖率/同步计划，重算新增集合，先补 reports 元数据，再原生文本 Step2 小批 10→100；DB 单写入者，重试/失败逐项记录。确认原文、chunks、FTS 同步后再摘要。 | 2–4 h | 8,160 是跨快照数量差，不是输入队列。须以源 hash/稳定 ID 对账，排除重复、日期误判与已有 OCR 文本被覆盖。重复执行同一小批不增加重复 reports/chunks；故障中断可恢复，成功判据含实际写入与 FTS 可检索。 |
| F | 加外部 OCR 适配器和结果入库器，把约 3,354 份候选接在 Step2 的“无可用正文”分支。外部引擎先 20–50 份样本，回传按文件 hash、页号定位的文本与状态，再走统一正文/分块写入。 | 4–8 h | 引擎/额度/费用 unknown，不能沿用旧 MiMo=可用假设。渲染失败单列，不能送入模型反复重试；识别在外部机器/服务运行，Mac 只做允许的结果核验/导入。样本包含表格、双栏、扫描/乱码层；核数字、单位、负号、页序与漏页。 |
| G | 修刷新闭环与消费端新鲜度：解释 7/10 health/generation 不一致，重新建立一致快照；分别统计 metadata、正文、OCR、摘要、FTS 覆盖，按年份选新鲜元数据；明确当前网页搜索范围。 | 2–4 h | 先在副本完整跑 generation 与最终静态校验，不从旧 mtime 基线续跑。若要把 FTS 接到网页，应另开功能卡，本次仅诊断建议。 |

**合计 12.5–25 人时**（约 2–4 个工作日，取决于 B/C/F 缺口），不含 OCR 识别的机器时与整库拷贝。OCR 尚无引擎、总页数、速度与额度，无法给可靠完成日或费用。运行时应按样本实测速率估算：`总页数 / 实测有效页吞吐 + 重试/验收时间`。数据库三件套本轮约 6.41 GB；整库空间不得按这一个数字估算，报告未重算原件体积。

### 后续任务可用的命令草案（只写未跑）

以下新根为占位符，必须换成**已完成成套迁移与 hash 校验的工作副本**。封存副本与旧卷均不作为运行目录。先审查未读源码是否仍硬编码旧库/初始化连接，再执行测试、help 或 pipeline；不能仅靠 `cd` 假设安全。

```sh
# 后续获准的副本会话中，先确认路径；本卡没有执行本段。
cd "/Volumes/NEW_SSD/ResearchLibrary_work"
pwd
export RAG_PYTHON="/opt/anaconda3/bin/python3"

# 环境检查：先不导入项目模块，避免其导入副作用。
/opt/anaconda3/bin/python3 -B -c 'import pypdf, pdfplumber, requests, sqlite3; print(sqlite3.sqlite_version)'

# 仅副本 DB，确认恢复策略与单写入者后执行；这些会打开/可能写 DB。
sqlite3 "rag_data/reports.db" "PRAGMA quick_check; PRAGMA integrity_check;"
sqlite3 "rag_data/reports.db" "PRAGMA wal_checkpoint(FULL);"
# 核对 checkpoint 输出并再次 integrity_check；不要忽略 busy 返回码。

# 源码/路径已审查、使用隔离副本与临时目录后才运行两个契约测试。
/opt/anaconda3/bin/python3 -B validate_rag_pipeline_limits.py
/opt/anaconda3/bin/python3 -B validate_refresh_redline_guard.py

# 正式元数据重建须先审核 classify_reports.py；不能直接覆盖已增强分类。
# 审核后可用的目录命令，限副本：
/opt/anaconda3/bin/python3 -B classify_reports.py --year 2026
/opt/anaconda3/bin/python3 -B organize_files.py --year all --dry-run

# 先生成同步计划，人工核对新增/更新/冲突；授权后才执行 --apply。
/opt/anaconda3/bin/python3 -B rag_system/sync_metadata.py
/opt/anaconda3/bin/python3 -B rag_system/sync_metadata.py --apply

# 先单步小批正文，不使用 --step 0 或无限上限；图片版转外部队列。
/opt/anaconda3/bin/python3 -B rag_system/pipeline.py --year 2026 --step 2 --max-files 10
# 摘要涉及外部费用，确认引擎/额度与成功正文集合后才生成：
/opt/anaconda3/bin/python3 -B rag_system/pipeline.py --year 2026 --step 3 --max-files 10

# 副本中重建预检与 generation；本轮不执行任何 refresh/build。
/opt/anaconda3/bin/python3 -B refresh_research_library.py --group dry_run
/opt/anaconda3/bin/python3 -B refresh_research_library.py --write
```

这些命令只有从现有文档/测试可核对的接口，不代表未读脚本当前所有参数都已现场验证。没有为未知 OCR 驱动、T5 驱动或 FTS 回填杜撰可直接执行命令。`PRAGMA integrity_check` 之外还需确认 FTS 外部内容/触发器契约后执行相应一致性检查；不能只比较 chunks 与 FTS 数量就认定全文索引正确。`validate_refresh_redline_guard.py` 会创建并清理临时文件（源码 40–44）；它的“workspace_writes=0”不代表完全无文件写入，本卡没有运行。

### 约 3,354 份图片版的接入契约（建议）

接入点是 **PDF 登记完成 → Step2 确认无可用正文 → 外部 OCR → 结果验收 → reports 正文/chunks/FTS → 摘要**。不先按文件名生成速览来冒充全文，也不让 OCR 直接改主库。

外部任务清单至少带：稳定 report/source ID、PDF SHA-256、相对路径、候选原因、页数与应处理页号。结果带：同一 SHA-256、逐页文本/页号、识别引擎版本、时间、成功/失败及错误码、用量与重试记录。正文存独立私有产物，运行日志只记状态/计量，避免再次缺日志。入库器只读结果并由本地单写入者提交，保持原 PDF 不变。若需要增加表/字段，另行设计并取得 schema 变更授权；本卡没有假定现有表能无改动容纳全部 provenance。

先在外部样本排除 PDF 结构损坏；同一输入/结果重复导入应保持记录与 chunks 数不变。样本至少验：页面齐全、无页序串位、表格数字与单位、负号/小数点、关键段落；验收后再扩批。历史 2,703 目标与现有 3,354 候选须重新按 hash 对齐，不把 T2 的 51 个失败条目当成全部待处理集合。

## 证据索引

以下路径均相对 `/Volumes/NAMEZY/外资研报/`；行号对应本轮读取的现有版本。产物文件被覆盖时，优先保留本报告所记时间、状态与对应旧运行快照，不能用新报告替代旧错误。

| ID | 文件/行号或证据 | 支持的结论 |
|---|---|---|
| E01 | `HANDOFF.md:7–13,19–23,37–44` | FAT32 风险、历史完整性/备份、Python 红线、26,069 reports 与 chunks 数。 |
| E02 | `lib/paths.py:6–16` | 原件、元数据、DB 与输出路径常量。 |
| E03 | `README.md:1` 起架构/目录章节；`AGENTS.md:7–18,25–34` | classify、organize、pdf_processor、database 的职责（文档声明）。 |
| E04 | `config/refresh_workflow.yaml:56–99,570–595,1007–1074,1441–1582,2382–2937` | 刷新执行检查/计划而非入库；主 DB 被保护；当前四组 35/40/8/6 条命令，历史数不同。 |
| E05 | `refresh_research_library.py:4–9,139–174,185–219,254–285,894–909` | 刷新用途、guard、generation、非零停止与最终 follow-up 顺序。 |
| E06 | `output/rag_extract_preflight/rag_extract_preflight_report.md:3–15,29–42`；`output/rag_execution_packet/rag_execution_packet.md:43–57` | 7/10 缺 pypdf、命令为空、FTS 写入风险与执行阻断。 |
| E07 | `output/refresh/last_refresh.md:3–26,46–79`；`last_refresh.json:9221–9228` | 7/10 首个非零步骤与当时错误尾部，不是 10/2 覆盖后的静态报告。 |
| E08 | `output/health/library_health.md:3–4,24–43,89–92`；`output/refresh/post_summary_commands.md:3–17` | 最后有证据的完整刷新成功为 7/6。 |
| E09 | `rag_data/t2_ocr/ocr_log.jsonl:1–10,11–55` | 时间/状态/错误/用量/DB 更新；本轮仅投影日志元字段与错误，未输出正文。 |
| E10 | `rag_data/t2_ocr/full_run.log:1–47` | 2,703 目标、mimo-v2.5、24 并发，45 次 raster_failed 与无收尾。 |
| E11 | `rag_data/burn_t3_all.log:101–107,5276–5307` | 锁错误、4,286 结果、102 分钟与历史模型。 |
| E12 | `rag_data/burn_t3_sweep.log:51–52,386–393` | 2 次锁错误、只到 384/982。 |
| E13 | `rag_data/burn_t3_sweep2.log:45–47,93–100` | 3 次锁错误、只到 97/600。 |
| E14 | `rag_data/burn_t4_all.log:1,53–65` | 7/20 mtime 的批次仅留 62 次个项结果，没有全量收尾。 |
| E15 | `output/rag_sync_plan/sync_metadata_report.md:3–23` | 7/10 元数据 26,069 与 DB 一致；只有 --apply 写 DB。 |
| E16 | `output/rag_sync_plan/p4_sync_result.json:2–22,34–47` | 6/30 22:17:50 的 DB 元数据成功写入记录。 |
| E17 | 本轮 `Path.stat()`，详见下表与 JSON `artifact_observations` | DB 三件套、摘要与元数据/HTML 的文件活动时间，不代表内容验收。 |
| E18 | `git -C <库> log --date=iso-strict ...`；提交 076b9bf / 3bf8424 / 7d4002f / 5e4b675 / 9d092a6 / 300eba6 / 1283512 | 见时间线；仅代码演进证据。当前最新提交 1283512（10/2），与 10/16 文件 mtime 不同，不能声称现存文件均等于提交版本。 |
| E19 | `launch_report_browser.py:61–75,98–176,217–218,299–313,631–654,704–705`；`lib/summary_classifier.py:26–40,43–75` | 双轨摘要、增强元数据优先、内存搜索、固定覆盖率文案。 |
| E20 | `lib/english_study_extractor.py:117–184`；`start_learning_ecosystem.sh:9–10,16–27,44–63` | 即时抽页只有文本提取兜底；启动器路径硬编码并会强制释放端口，不可用于只读诊断。 |
| E21 | `lib/rag_planning.py:19–31,88–116,190–198`；`validate_rag_pipeline_limits.py:59–101,104–158,198–250`；`validate_refresh_redline_guard.py:19–44` | 解释器选择、待处理查询、Step2/3 与 hard-cap 测试契约；测试不是实际运行证据。 |
| E22 | `output/static_view_validation/static_view_validation_report.md:3–7,20–42` | 10/2 仍因 DB mtime 基线失败，其他一致性 ok 不代表预检 ready。 |
| E23 | `output/catalogue_sync_preflight/catalogue_sync_preflight.md:3–18,28–38` | 7/10 链接缺口、命令与显式确认要求。 |

E17 的其他当次文件元数据：

| 路径 | 字节数 | mtime（+09:00） |
|---|---:|---|
| `output/2025_report_meta.jsonl` | 12,873,490 | 2026-09-22 11:34:40 |
| `output/2026_report_meta.jsonl` | 9,018,411 | 2026-09-22 11:34:40 |
| `output/classified_with_summary/2025_report_meta.jsonl` | 12,873,490 | 2026-09-22 11:34:40 |
| `output/classified_with_summary/2026_report_meta.jsonl` | 9,018,411 | 2026-09-22 11:34:40 |
| `rag_data/t5_summaries/burn_t5.jsonl` | 74,843,358 | 2026-07-22 20:11:50 |
| `rag_data/t5_summaries/quick_summaries_supplement.jsonl` | 15,835,051 | 2026-09-28 11:10:42 |
| `output/report_browser/index.html` | 78,379 | 2026-10-16 16:38:36 |
| `rag_data/burn_t3_all.log` | 523,701 | 2026-07-17 01:41:18 |
| `rag_data/burn_t3_sweep.log` | 34,840 | 2026-07-19 10:16:12 |
| `rag_data/burn_t3_sweep2.log` | 8,891 | 2026-07-20 20:06:02 |
| `rag_data/burn_t4_all.log` | 6,051 | 2026-07-20 20:05:54 |

## 未确定、需决策与交接

**需要用户决定**：新卷布局（整体库迁移还是仅 rag_data、APFS/exFAT）；后续成套迁移/工作副本恢复及 DB 路径回填的授权范围；约 3,354 份图片版的外部识别引擎、运行位置/可传出范围、费用上限与额度。当前模型/API 剩余额度及重置时间均 unknown。

**下一张卡需补证**：原始采集脚本与 9/20 后无新 PDF 的原因；扩展只读范围审查 `rag_system`、OCR/T5 驱动与真实事务/路径；迁后副本重新统计正文/FTS/摘要与完整性，定位锁持有者；确认 7/10 health 读取空值的源码原因。本卡没有为补这些证据打开 DB 或执行被禁流程，也不把缺证据写成已修复。

**交付验证**：标准库校验通过 JSON 解析、11 个步骤的必需字段/连接/证据引用、证据行号范围、12.5–25 人时加总、本地链接、代码块配对与两份文件的末尾换行/无行尾空白。两次 `git diff --no-index --check /dev/null <交付文件>` 没有输出空白错误；返回码均为 1（新文件相对空文件存在差异，不能写成 exit 0）。这是 English 交付文件的无索引比较，不读取研报库 Git。最终仅 stat 复查 DB/WAL/SHM，大小与 mtime 与首次观察一致；此项不是文件内容 hash 或数据库完整性复验。没有运行应用、课程或库内测试。

**收尾（协作流程 §7）**：本轮只新增 diagnosis.md、pipeline.json。一次读取诊断报告的批量命令误包含 `._` 元数据文件，UTF-8 解码失败；改为准确文件名后读取成功，没有修文件或重试业务流程。Claude 为验收者及看板/轮次日志唯一写入者，由其串行记为 REVIEW；本卡不改共享文档、不执行 Git 提交（任务卡禁止 Git 写操作）。文件占用交回 Claude，执行者停止写入；修复均未执行。
