# 迁库工具（E-048）

本目录先定结构：`plan.py` 生成只读计划，`copy.py` 复制并核对，`db_check.py` 只检查已验证的目标数据库，`migrate_common.py` 放共同的路径、清单和卷检查，`test_migrate.py` 用合成数据演练。仅依赖 Python 3.9+ 标准库与系统自带的卷信息命令；不联网。

输入是 G-005 的四列 TSV：`sha256\tbytes\tmtime\tpath`，mtime 为 Unix 整秒。输出计划、复制回执和数据库检查记录使用 JSON。输出位置由参数指定；迁移位置由用户决定（P-002）。本目录的工具存在不代表已经批准真实迁移。本轮只在合成数据上运行。

## 文件与参数

| 文件 | 参数与行为 |
|---|---|
| `plan.py` | `SOURCE TARGET MANIFEST --out PLAN`；可选 `--manifest-prefix PREFIX`、`--reserve-bytes N`（默认 1 GiB）、`--speed-mib-s N`（默认假设 30 MiB/s）、`--dry-run`（始终如此）。列出文件/数据库单元、总字节数、目标文件系统、空间和时间估计，写新计划，不创建目标目录、不复制文件、不打开 SQLite。 |
| `copy.py` | `PLAN` 默认只读预览；`PLAN --execute` 才复制；`--db-retries N`（默认 2，表示首次尝试之外的整组重试次数）。同一计划、相同源/目标和工作目录可续传。 |
| `db_check.py` | `PLAN --database RELATIVE_DB --expected-reports N --expected-chunks N`；可选 `--checkpoint`、`--out REPORT`、`--split-by-year DIR --year-column COL --report-id-column COL --chunk-report-column COL`。只打开计划对应、字节校验通过的目标三件套。行数参数必填，没有写死真实库数字。 |
| `migrate_common.py` | 共享模块，无命令行；负责清单、路径、卷类型、空间和三件套分组。macOS 首选 `diskutil info -plist`；DiskManagement 不可用时回退到系统 `mount` 表，以最长匹配挂载点确定类型。无法识别就拒绝。 |
| `test_migrate.py` | 无参数。运行标准库 `unittest`；每次在 `tmp/codex_runs/E-048/sandbox/run-*/` 创建新目录，保留全部证据，不自动清理。 |

卷类型只接受 APFS/exFAT；FAT32、MS-DOS、未知类型及其他类型都拒绝。exFAT 不支持保留符号链接，清单含符号链接时须选 APFS。本工具按字节/链接目标复制，包含隐藏文件与 `._*`，不跟随链接；不保留 ACL、扩展属性、资源分叉、目录时间、硬链接关系及空目录。G-005 的 AppleDouble 普通文件仍按文件保留。

源/目标/工作目录不得重叠。所有输出拒绝源目录、`/Volumes/NAMEZY` 和带符号链接的输出路径。目标必须是新目录或空目录；不覆盖来历不明的现有目标。计划、报告须在指定的独立位置；默认工作目录是目标旁的 `<TARGET>.migration-work/`，必须一并保留才能续传。

空间预算是 `清单总字节 + WAL 总字节 + reserve`，WAL 额外预算供副本 checkpoint 可能产生的主文件增长使用。复制前及各单元前重查空间；续传时扣除已有目标/暂存字节。拆库另查 `2 × (目标主库 + WAL) + 64 MiB`，这是保守估计，不是文件系统配额保证。时间估计只覆盖顺序复制，不包含哈希、多小文件、数据库检查或拆库。

## 合成数据演练

从 English 根目录运行：

```sh
python3 -B scripts/library/migrate/test_migrate.py
```

每个测试创建两个小 PDF 占位文件、隐藏文件、AppleDouble 占位文件，以及 6 条 reports、18 条 chunks 的 SQLite 三件套。生成器在独立目录维持 WAL 写连接，关闭自动 checkpoint；证明主文件单独只有 0 条 reports、带 WAL 有 6 条，再按字节冻结到测试源目录。迁库脚本从不通过 SQLite 打开这个源目录。

完整流程实际调用三个 CLI：计划 → dry-run → 复制 → 每文件大小/SHA-256 核对 → 两种 SQLite 检查与行数 → 目标 checkpoint → 再检查 → 按 2024/2025/2026 拆成三个库，每库 2 reports、6 chunks。其余用例验证不做 checkpoint 的检查、异常回执、源变化整组重试及防误操作门禁。

每个用例结束都比较源目录全文件清单、字节数、纳秒修改时间和 SHA-256。卷类型/空间异常、源变化检测通过测试注入模拟；主 CLI 流程使用实际卷检测，exFAT 只验证分支，未在实体 exFAT 盘上演练。测试输出目录包含 `fixture.json`、清单、计划、复制/检查回执、源前后快照和 `suite-result.json`；主流程另留 CLI 日志。成功时退出 0；任何断言失败退出 1。

## 迁库当天步骤（另行批准的 L-01 轮次）

以下命令是操作模板，本轮没有执行。用户先确定 P-002 目标卷/目录并确认真实迁移；Codex 在该轮执行，Claude 验收。原库仍按 D-012 禁写；这里没有切换应用路径、停启服务、改配置或清理原库的命令。

### 1. 用户/Claude：确认范围并冻结读写活动

确认复制的是 `rag_data/`，还是更大的目录；下面模板仅迁 `rag_data/` 整个目录，含其中备份文件。冻结所有可能访问源数据库的读写进程，不能在源上用 SQLite 读取来确认状态，不能 checkpoint/VACUUM。读者也可能改动 SHM，所以仅停止写者不够。工具检测变化后会拒绝成功，但不能替代应用静止状态。

风险依据是源库 HANDOFF 顶部及 [L-01](../../../docs/library/研报库架构方案_2026-10-22.md)：主文件已到 FAT32 上限，必须带约 2.1 GB 未合并 WAL 和 SHM。`reports_pre_ocr_backup_20260722_1843.db` 截断、`...1855.db` 首页清零，不能拿来替换三件套；`reports_ocr_26019_20260724.db.gz` 未做完整性检查，也不能据此当成已验证回退点。保留原源目录是本流程的回退基础。

### 2. Codex：填写本轮路径，生成新的范围清单

```sh
cd /Users/zhouhongyuan/Desktop/English
migration_source_root='/Volumes/NAMEZY/外资研报/rag_data'
migration_target_root='/Volumes/<用户确认的卷>/<全新目录>/rag_data'
migration_audit_dir="$PWD/tmp/codex_runs/E-048/migration-<本轮唯一编号>"
migration_manifest_dir="$migration_audit_dir/manifest"
migration_plan_file="$migration_audit_dir/plan.json"

python3 -B tmp/gemini/G-005/make_manifest.py \
  --root "$migration_source_root" --out-dir "$migration_manifest_dir"
```

预期：新 `manifest.tsv` 和只有表头的 `errors.tsv`。人工检查 errors 为 0；G-005 脚本即使记录读取错误也可能退出 0。每轮使用全新输出目录，避免它按秒级 size/mtime 复用旧哈希；本轮没有重新扫描真实库。源有变化、读取错误或业务活动未冻结就停在这里。

如使用按 `/Volumes/NAMEZY` 生成的全盘清单，而源仍是上述 rag_data，计划须加 `--manifest-prefix '外资研报/rag_data'`。无前缀的默认清单必须恰好覆盖 SOURCE。全盘 G-005 格式与限制见 [说明](../../../tmp/gemini/G-005/summary.md)；其历史清单不自动代表迁库当天的状态。

### 3. Codex：计划和只读预览；Claude：复核空间及三件套

```sh
python3 -B scripts/library/migrate/plan.py \
  "$migration_source_root" "$migration_target_root" \
  "$migration_manifest_dir/manifest.tsv" --out "$migration_plan_file"

python3 -B scripts/library/migrate/copy.py "$migration_plan_file"
```

预期：`MUST COPY TOGETHER` 列出主库、WAL、SHM；两条命令显示 `DRY_RUN`，目标目录尚未创建。计划应为 APFS/exFAT、空间足够；估计速度是显式假设。FAT32/MS-DOS 或空间不足时退出 2，不能绕过；换目标路径或在用户授权下处理空间后，用新计划重试。

### 4. Codex：复制；Claude：检查字节校验结果

```sh
python3 -B scripts/library/migrate/copy.py "$migration_plan_file" --execute
```

预期：`VERIFIED`，`<TARGET>.migration-work/copy-receipt.json` 的状态为 `VERIFIED`，文件数和字节数符合计划。每个文件先在工作目录暂存，逐个核对清单大小与 SHA-256；三件套全部通过后才逐个改名到目标。逐个改名不是文件系统原子事务，外部程序不可提前访问目标；SQLite 检查以整次复制成功回执为门禁。

复制中断：保留计划/工作目录/目标，用完全相同的 `--execute` 命令续跑。只有完整前缀与源逐字节一致且源签名未变时才续写；前缀损坏拒绝覆盖。数据库任何成员在复制时变化会使三件套暂存全部失效并整组重试，超出上限停止。发生真实内容变化后旧清单仍有效地约束校验，必须冻结访问、重新生成清单、换新目标/计划；工具不会悄悄换成新哈希。

清单不符、目标被改动、读写错误：退出 2、无成功回执；不要打开目标 SQLite。未触及 SQLite 且只是中断或空间暂缺时可原计划续跑；清单过时或前缀损坏则用新目标/计划，保留旧产物供核查。工具不移动/删除源，不自动删除失败产物。

如要做 G-005 的独立交叉核验，须在下一步之前运行：

```sh
python3 -B tmp/gemini/G-005/verify_manifest.py \
  "$migration_manifest_dir/manifest.tsv" "$migration_target_root" \
  --out-dir "$migration_audit_dir/byte-verification"
```

人工确认 Missing/Extra/Mismatch 都为 0 且报告为 PASS；该脚本即使报告 FAIL 也退出 0，不能只看退出码。这里用的是范围清单，不能拿全盘清单直接核验 rag_data 子目录。

### 5. Codex：只检查目标，按需 checkpoint；Claude：验收前后结果

```sh
python3 -B scripts/library/migrate/db_check.py "$migration_plan_file" \
  --database reports.db --expected-reports 26069 --expected-chunks 1086922 \
  --checkpoint
```

数字是 HANDOFF 的历史基线，经当日确认后作为参数传入；不符就停止，不为通过测试而改成实际读到的数字。预期：`PASS`，`db-check.json` 中 before/after 的 quick_check 和 integrity_check 都为 `ok`、两表行数相符、WAL checkpoint busy=0 且 WAL 已截断。省略 `--checkpoint` 时只做目标读取检查，但 SQLite 仍可能更新目标 SHM。

任意检查失败则状态 FAIL，停止后续动作；前置行数/完整性失败不会执行 checkpoint 或拆库。检查器在打开 SQLite 前写入 `database-opened.json`，此后这个目标不可重新字节续拷，也不能再次由该检查器打开；要改参数或重试检查，请保留失败证据，用新的目标/计划重新复制。源库一直保留；没有自动回写、切换应用或“修复”原库的步骤。

checkpoint/SQLite 打开后目标不再应与原三件套逐字节相同；以检查报告中的前后结果及关闭后哈希为准，不再用原清单判这个已处理副本失败。

### 6. 可选：在新副本中按年份拆库演练

须先确定目标库真实字段。以下字段名仅用于合成库，不能假定真实库也一样。在**新的目标/计划且尚未由 SQLite 打开**的副本上，可在第 5 步一次性加这些参数：

```sh
python3 -B scripts/library/migrate/db_check.py "$migration_plan_file" \
  --database reports.db --expected-reports 6 --expected-chunks 18 --checkpoint \
  --split-by-year "$migration_audit_dir/year-rehearsal" \
  --year-column report_date --report-id-column id --chunk-report-column report_id
```

这是合成数据命令，真实迁移必须替换行数和已确认的字段映射。日期/年份字段需要以四位年份开头；报告 ID 唯一且非空，所有 chunk 都能关联到报告。拆库目录必须全新，位于源目录与目标数据库目录之外。输出每年库的 quick_check、integrity_check、foreign_key_check、两表行数，并对年份总数与输入两表对账。失败留下产物并停止，不删除重建。

这里只复制普通 reports/chunks 表和它们自身声明的约束；不迁其他表、FTS、显式索引、触发器或视图，不保证每年库小于 4 GB，不是可直接替换完整 RAG 库的成品方案。schema 涉及其他表、虚表、生成列或跨年关联时需要另做适配，不能用演练通过代替真实结构验证。

## 退出与回退边界

正常命令退出 0，工具错误退出 2，Ctrl-C 退出 130；复制错误回执为 INCOMPLETE，SQLite 检查错误为 FAIL。JSON 写入做 fsync，但不是跨多文件的断电事务，回执损坏时拒绝续跑，需要新目标/计划。进程锁只协调这些工具，不阻止外部程序访问源或目标。

本轮未读取真实 PDF、数据库或全盘清单，没有验证实体 SSD、物理断电、真实库 schema、真实规模耗时/空间及 exFAT 元数据语义。遇到这些范围或需要删除旧产物、改配置、切换应用、提交/push 时，交回用户/Claude，不能把 E-048 当成后续操作授权。
