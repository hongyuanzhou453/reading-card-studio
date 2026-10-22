#!/usr/bin/env python3
"""E-027 / L-02: rebuildable PDF catalog; standard library only.

Run with PYTHONDONTWRITEBYTECODE=1 python3 -B. Never imports library code,
opens rag_data, stores PDF text, or writes under the source library.

Date rules (priority order): unparsable if any of the three dates is absent
or invalid; filename_vs_meta if those dates differ; folder_far if they agree
but abs(folder - filename) > 7 days; otherwise agree (ingestion lag allowed).
Filename: terminal YYMMDD / YYYYMMDD, optional -hex and 【N页】; legacy 2025
leading YYYYMMDD / YYYY-MM-DD is also supported. No PDF body date inference.
Folder: YYYY年 / [YYYY年]M月 / a folder containing one YYYY-MM-DD or starting
M.D... . Conflicting multiple ISO dates are rejected. Explicit folder year/
month must agree with their parent. mtime is Unix nanoseconds (integer).

text_layer describes ONLY page 1: English word regex below, CJK code points
U+3400..U+9FFF (zh can include Japanese, not verified Chinese). zh if CJK
count > English word count; en if English words
exist; none if neither; error if pdfinfo/pdftotext/hash/stat fails. It is not
OCR, a whole-document language check, or a guarantee of readable prose.

Output directory contract: catalog.jsonl and catalog.sqlite are final views;
checkpoint.jsonl is append-only resumable PDF measurements (no text);
inventory_diff.json contains only paths/counts; run_history.jsonl and
report.md record runs. No file deletion is used, including test cleanup.
"""
from __future__ import annotations

import sys

sys.dont_write_bytecode = True

import argparse
from collections import Counter, defaultdict
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from datetime import date, datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import sqlite3
import subprocess
import time

os.environ["PYTHONDONTWRITEBYTECODE"] = "1"
REPO = Path(__file__).resolve().parents[2]
DEFAULT_ROOT = Path("/Volumes/NAMEZY/外资研报")
DEFAULT_OUTPUT = REPO / "content/private/library/catalog_v1"
RUN_ROOT = REPO / "tmp/codex_runs/E-027"
CACHE_VERSION = 1
YEARS = ("2025年", "2026年")
EN_WORD = re.compile(r"[A-Za-z]+(?:['’\-][A-Za-z]+)*")
CJK = re.compile(r"[\u3400-\u9fff]")
TAIL_DATE = re.compile(
    r"(?:^|[-_\s])(20\d{6}|\d{6})(?:-[0-9a-f]+)?(?:【\d+页】)?$", re.I
)
FIELDS = (
    "report_id", "sha256", "bytes", "mtime", "filepath", "filename",
    "year_folder", "month_folder", "day_folder", "broker", "broker_raw",
    "date_meta", "date_filename", "date_folder", "date_status", "topic",
    "company_name", "stock_code", "industry_l1", "industry_l2",
    "is_industry_report", "rating_raw", "rating_action_raw", "pages",
    "first_page_en_words", "text_layer", "dup_group", "name_conflict",
)
PROBE_FIELDS = ("report_id", "sha256", "pages", "first_page_en_words", "text_layer")
JSON_FIELDS = {"dup_group", "name_conflict"}
INT_FIELDS = {"bytes", "mtime", "pages", "first_page_en_words", "is_industry_report"}


def json_line(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def utc_now():
    return datetime.now(timezone.utc).isoformat()


def iso_date(value):
    if not isinstance(value, str):
        return None
    try:
        return date.fromisoformat(value).isoformat()
    except ValueError:
        return None


def compact_date(value):
    if len(value) == 6:
        value = "20" + value
    return iso_date(f"{value[:4]}-{value[4:6]}-{value[6:8]}")


def filename_date(filename):
    stem = Path(filename).stem
    match = TAIL_DATE.search(stem)
    if match:
        return compact_date(match.group(1))
    match = re.match(r"^(20\d{6})(?=[-_\s])", stem)
    if match:
        return compact_date(match.group(1))
    match = re.match(r"^(20\d{2}-\d{2}-\d{2})(?=[-_\s])", stem)
    return iso_date(match.group(1)) if match else None


def folder_date(filepath):
    parts = Path(filepath).parts
    if len(parts) < 4:
        return None
    ym = re.fullmatch(r"(20\d{2})年", parts[0])
    mm = re.fullmatch(r"(?:(20\d{2})年)?(\d{1,2})月", parts[1])
    if not ym or not mm:
        return None
    year, month = int(ym[1]), int(mm[2])
    if mm[1] and int(mm[1]) != year:
        return None
    matches = list(re.finditer(r"(?<!\d)(20\d{2})-(\d{2})-(\d{2})(?!\d)", parts[2]))
    if len({match.groups() for match in matches}) > 1:
        return None
    if matches:
        dm = matches[0]
        if (int(dm[1]), int(dm[2])) != (year, month):
            return None
        day = int(dm[3])
    else:
        dm = re.match(r"^(\d{1,2})\.(\d{1,2})(?!\d)", parts[2])
        if not dm or int(dm[1]) != month:
            return None
        day = int(dm[2])
    try:
        return date(year, month, day).isoformat()
    except ValueError:
        return None


def date_status(meta, filename, folder):
    values = [iso_date(v) for v in (meta, filename, folder)]
    if not all(values):
        return "unparsable"
    if values[0] != values[1]:
        return "filename_vs_meta"
    if abs((date.fromisoformat(values[2]) - date.fromisoformat(values[1])).days) > 7:
        return "folder_far"
    return "agree"


def normalized_path(value, root):
    if not isinstance(value, str) or not value:
        raise ValueError("missing_filepath")
    path = Path(os.path.abspath(value if Path(value).is_absolute() else root / value))
    try:
        relative = path.relative_to(root)
    except ValueError:
        raise ValueError("filepath_outside_root") from None
    if (len(relative.parts) < 2 or relative.parts[0] not in YEARS
            or relative.name.startswith("._") or relative.suffix.lower() != ".pdf"):
        raise ValueError("filepath_outside_raw_pdf_scope")
    return relative.as_posix()


def read_inventory(root):
    """The load_meta contract: date -> date_meta, rating -> rating_raw.

    Read output/*_report_meta.jsonl, not imports or scripts on the source disk.
    In duplicate metadata paths the first row in sorted file/line order wins;
    all duplicate locations are reported, never silently merged.
    """
    meta, duplicates, invalid, sources = {}, [], [], []
    line_count = 0
    files = [p for p in sorted((root / "output").glob("*_report_meta.jsonl"))
             if not p.name.startswith("._")]
    if not files:
        raise ValueError("no_metadata_files")
    for file in files:
        count = 0
        with file.open(encoding="utf-8") as stream:
            for number, line in enumerate(stream, 1):
                if not line.strip():
                    continue
                count += 1
                line_count += 1
                try:
                    row = json.loads(line)
                    key = normalized_path(row.get("filepath"), root)
                except (ValueError, AttributeError):
                    invalid.append({"file": file.name, "line": number,
                                    "error": "invalid_metadata_row_or_path"})
                    continue
                if key in meta:
                    duplicates.append({"filepath": key, "file": file.name, "line": number})
                else:
                    meta[key] = row
        sources.append({"file": file.relative_to(root).as_posix(), "rows": count})
    command = ["find", *(str(root / y) for y in YEARS), "-type", "f", "-iname",
               "*.pdf", "!", "-name", "._*", "-print0"]
    result = subprocess.run(command, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                            check=True)
    actual = sorted({normalized_path(os.fsdecode(p), root)
                     for p in result.stdout.split(b"\0") if p})
    actual_set = set(actual)
    diff = {
        "metadata_sources": sources, "metadata_rows": line_count,
        "metadata_unique_paths": len(meta), "actual_pdfs": len(actual),
        "actual_by_year": dict(Counter(Path(p).parts[0] for p in actual)),
        "metadata_only": sorted(set(meta) - actual_set),
        "filesystem_only": sorted(actual_set - set(meta)),
        "duplicate_metadata_paths": duplicates, "invalid_metadata_rows": invalid,
        "find_command": shlex.join(command),
    }
    return meta, actual, diff


def first_page_counts(text):
    words = len(EN_WORD.findall(text))
    chinese = len(CJK.findall(text))
    layer = "zh" if chinese > words else "en" if words else "none"
    return words, layer


def pdf_measurements(path, timeout=60):
    """Consume text only in memory. Discard tool stderr (may quote PDF text)."""
    data = dict.fromkeys(PROBE_FIELDS)
    data["text_layer"] = "error"
    errors = []
    try:
        digest = hashlib.sha256()
        with path.open("rb") as stream:
            for block in iter(lambda: stream.read(1024 * 1024), b""):
                digest.update(block)
        data["sha256"] = digest.hexdigest()
        data["report_id"] = digest.hexdigest()[:16]
    except OSError:
        return data, ["hash_read_error"]
    env = dict(os.environ, LC_ALL="C", LANG="C")
    commands = (
        ("pdfinfo", ["pdfinfo", str(path)]),
        ("pdftotext", ["pdftotext", "-f", "1", "-l", "1", "-enc", "UTF-8", str(path), "-"]),
    )
    for name, command in commands:
        try:
            result = subprocess.run(command, stdout=subprocess.PIPE,
                                    stderr=subprocess.DEVNULL, timeout=timeout, env=env)
        except subprocess.TimeoutExpired:
            errors.append(name + "_timeout")
            continue
        except OSError:
            errors.append(name + "_launch_error")
            continue
        if result.returncode:
            errors.append(name + "_exit_" + str(result.returncode))
            continue
        if name == "pdfinfo":
            match = re.search(rb"^Pages:\s+(\d+)\s*$", result.stdout, re.M)
            if match and int(match[1]) > 0:
                data["pages"] = int(match[1])
            else:
                errors.append("pdfinfo_missing_pages")
        else:
            text = result.stdout.decode("utf-8", errors="replace")
            words, layer = first_page_counts(text)
            data["first_page_en_words"] = words
            data["text_layer"] = layer
            del text
        del result
    if errors:
        data["text_layer"] = "error"
    return data, errors


def load_cache(output, root):
    cache = {}
    ignored = 0
    path = output / "checkpoint.jsonl"
    if path.exists():
        with path.open(encoding="utf-8") as stream:
            for line in stream:
                if not line.strip():
                    continue
                try:
                    item = json.loads(line)
                    if item["version"] == CACHE_VERSION and item["root"] == str(root):
                        cache[item["filepath"]] = item
                except (ValueError, KeyError, TypeError):
                    # An interrupted last write may be partial. Other rows remain usable.
                    ignored += 1
    return cache, ignored


def measure_one(root, relative, cached, timeout):
    path = root / relative
    base = {"version": CACHE_VERSION, "root": str(root), "filepath": relative,
            "bytes": None, "mtime": None}
    try:
        # find does not follow symlinks; recheck before opening to avoid path escapes.
        resolved = path.resolve(strict=True)
        if resolved != path or not resolved.is_relative_to(root):
            raise OSError("unsafe_pdf_path")
        before = path.stat()
        base.update(bytes=before.st_size, mtime=before.st_mtime_ns)
        if (cached and cached.get("bytes") == base["bytes"]
                and cached.get("mtime") == base["mtime"] and not cached.get("errors")
                and all(k in cached.get("data", {}) for k in PROBE_FIELDS)):
            return cached, True
        data, errors = pdf_measurements(path, timeout)
        after = path.stat()
        if (before.st_size, before.st_mtime_ns) != (after.st_size, after.st_mtime_ns):
            data = dict.fromkeys(PROBE_FIELDS)
            data["text_layer"] = "error"
            errors.append("source_changed_during_read")
    except OSError:
        data = dict.fromkeys(PROBE_FIELDS)
        data["text_layer"] = "error"
        errors = ["stat_or_path_error"]
    base.update(data=data, errors=errors)
    return base, False


def make_record(relative, meta, measurement):
    row = dict.fromkeys(FIELDS)
    parts = Path(relative).parts
    row.update(filepath=relative, filename=parts[-1], year_folder=parts[0],
               month_folder=parts[1] if len(parts) > 2 else None,
               day_folder=parts[2] if len(parts) > 3 else None,
               bytes=measurement["bytes"], mtime=measurement["mtime"])
    for key in ("broker", "broker_raw", "topic", "company_name", "stock_code",
                "industry_l1", "industry_l2", "is_industry_report"):
        row[key] = meta.get(key)
    row.update(date_meta=meta.get("date"), date_filename=filename_date(parts[-1]),
               date_folder=folder_date(relative), rating_raw=meta.get("rating"),
               rating_action_raw=meta.get("rating_action"))
    row["date_status"] = date_status(row["date_meta"], row["date_filename"], row["date_folder"])
    row.update(measurement["data"])
    row.update(dup_group=[], name_conflict=[])
    return row


def mark_duplicates(records):
    hashes, names, short_ids = defaultdict(list), defaultdict(list), defaultdict(set)
    for row in records:
        if row["sha256"]:
            hashes[row["sha256"]].append(row)
            short_ids[row["report_id"]].add(row["sha256"])
        names[row["filename"]].append(row)
    collisions = [key for key, values in short_ids.items() if len(values) > 1]
    if collisions:
        raise ValueError("report_id_prefix_collision: " + ",".join(collisions))
    groups = [rows for rows in hashes.values() if len(rows) > 1]
    for rows in groups:
        # Identical bytes intentionally share report_id. Keep multiplicity: list
        # length is number of PDF paths, not number of distinct reports.
        ids = sorted(row["report_id"] for row in rows)
        for row in rows:
            row["dup_group"] = ids
    conflicts = 0
    for rows in names.values():
        if len({row["sha256"] for row in rows if row["sha256"]}) > 1:
            conflicts += 1
            for row in rows:
                row["name_conflict"] = sorted(other["filepath"] for other in rows
                    if other["sha256"] and row["sha256"]
                    and other["sha256"] != row["sha256"])
    return {"duplicate_groups": len(groups),
            "duplicate_paths": sum(len(rows) for rows in groups),
            "duplicate_extra_paths": sum(len(rows) - 1 for rows in groups),
            "name_conflict_groups": conflicts, "unique_sha256": len(hashes)}


def write_sqlite(path, records):
    """Single derived table; filepath is PK, since hashes may repeat by path.

    MEMORY rollback journal avoids creating/unlinking -journal/-wal/-shm files.
    No source database is ever connected. Rebuild own table rows transactionally.
    """
    db = sqlite3.connect(path)
    try:
        db.execute("PRAGMA journal_mode=MEMORY")
        columns = [f'"{key}" {"INTEGER" if key in INT_FIELDS else "TEXT"}'
                   + (" PRIMARY KEY" if key == "filepath" else "") for key in FIELDS]
        with db:
            db.execute("CREATE TABLE IF NOT EXISTS catalog (" + ",".join(columns) + ")")
            for key in ("broker", "date_meta", "company_name", "stock_code"):
                db.execute(f'CREATE INDEX IF NOT EXISTS idx_catalog_{key} ON catalog("{key}")')
            db.execute("DELETE FROM catalog")
            db.executemany("INSERT INTO catalog VALUES (" + ",".join("?" for _ in FIELDS) + ")",
                ([json_line(row[k]) if k in JSON_FIELDS else row[k] for k in FIELDS]
                 for row in records))
        if db.execute("PRAGMA quick_check").fetchone()[0] != "ok":
            raise ValueError("catalog_sqlite_quick_check_failed")
        if db.execute("SELECT count(*) FROM catalog").fetchone()[0] != len(records):
            raise ValueError("catalog_sqlite_row_count_mismatch")
    finally:
        db.close()


def table(lines, headers, rows):
    def cell(value):
        return str(value).replace("|", "\\|").replace("\n", " ").replace("\r", " ")
    lines.append("| " + " | ".join(map(cell, headers)) + " |")
    lines.append("| " + " | ".join("---" for _ in headers) + " |")
    lines.extend("| " + " | ".join(map(cell, row)) + " |" for row in rows)
    lines.append("")


def write_report(output, summary, diff, history):
    lines = ["# 研报库 catalog v1（E-027 / R018）", "",
        f"- 生成时间（UTC）：{summary['finished_at']}",
        "- 执行：Codex，本会话工具执行；模型版本 unknown；无子 Agent、外部模型或联网。",
        f"- 源库：`{summary['root']}`；只读 2025年、2026年 PDF 与 output 元数据。",
        "- 结果：构建已完成，待 Claude 验收；本文件不是专业内容核查。", "",
        "## 范围与口径", "",
        "每个实际 PDF 路径一行；元数据以 filepath 连接。元数据缺失的实际 PDF 也入目录，"
        "缺失的 PDF 仅列入差异表，不伪造哈希。mtime 为 Unix 纳秒整数。",
        "report_id 为完整 PDF SHA-256 前 16 位。相同内容跨路径共用 ID，filepath 是 SQLite 主键；"
        "短 ID 如遇不同完整哈希碰撞则停止。dup_group 保留各路径的 ID（因此同组 ID 重复）；"
        "name_conflict 列出同名不同完整哈希的其他路径。", "",
        "date_meta 原样保留 date；rating_raw / rating_action_raw 原样保留元数据 rating / rating_action，"
        "并非重新读取 PDF 评级。文件名支持末尾 YYMMDD / YYYYMMDD、-十六进制后缀、【N页】，"
        "另支持 2025 旧文件的开头 YYYYMMDD / YYYY-MM-DD。文件夹支持 YYYY年/[YYYY年]M月/"
        "包含唯一 YYYY-MM-DD 的名称（含‘外资研报 - YYYY-MM-DD’）或以 M.D 开头；多日期冲突时不推断。",
        "日期优先级：任一缺失/无效 → unparsable；文件名与元数据不同 → filename_vs_meta；"
        "两者相同但与文件夹相差超过 7 个自然日 → folder_far；其余 → agree。"
        "agree 容许 7 天归档延迟，不代表三日期完全相等。未读取首页日期，未证明元数据是真实报告日期。", "",
        "首页经 pdftotext -f 1 -l 1 输出到内存，英文词用 [A-Za-z]+(?:['’\\-][A-Za-z]+)* 计数；"
        "CJK 字符数大于英文词数记 zh，否则有英文词记 en，均无记 none；任一 PDF 工具失败记 error。"
        "text_layer 仅代表首页；zh 表示汉字占优的粗分类，可能含日文，不等于确认中文。"
        "未做 OCR 或逐页可读性判断；工具标准错误不落盘。", "",
        "checkpoint.jsonl 只缓存哈希、页数、词数、语言与错误代码；filepath+bytes+mtime 未变且无错误时复用。"
        "元数据与重复组每次重建；错误项下次重试。--limit 按相对路径排序取前 N 个，差异核对仍是全库。", "",
        "## 数量与覆盖", ""]
    table(lines, ("指标", "数值"), [
        ("元数据行数", diff["metadata_rows"]), ("元数据唯一路径", diff["metadata_unique_paths"]),
        ("find 实际 PDF", diff["actual_pdfs"]), ("本次 catalog 行数", summary["records"]),
        ("未在本次 limit 范围处理", summary["unprocessed"]),
        ("本次重新测量", summary["measured"]), ("本次断点复用", summary["reused"]),
        ("完整哈希种类", summary["unique_sha256"]),
        ("相同内容重复组", summary["duplicate_groups"]),
        ("重复组内路径", summary["duplicate_paths"]),
        ("相对唯一内容多出的路径", summary["duplicate_extra_paths"]),
        ("同名不同内容组", summary["name_conflict_groups"]),
        ("工具或读取出错的 PDF", summary["error_records"]),
        ("中断损坏的缓存行（忽略并重算）", summary["ignored_cache_lines"]),
    ] + list(diff["actual_by_year"].items()))
    lines.extend(["## 日期与文字层分布", ""])
    table(lines, ("date_status", "篇数"), sorted(summary["date_status"].items()))
    table(lines, ("text_layer（首页）", "篇数"), sorted(summary["text_layer"].items()))
    lines.extend(["## 各字段缺失数", "", "null、空字符串和空列表计缺失；false 与 0 不算缺失。"
                  "dup_group/name_conflict 空列表通常表示没有重复/冲突。", ""])
    table(lines, ("字段", "缺失行数"), summary["missing"].items())
    lines.extend(["## 元数据与文件夹差异", "",
        "完整逐路径清单见 [inventory_diff.json](inventory_diff.json)。此处日期差异仅核对路径/元数据，"
        "不把归档日期当作报告日期。", ""])
    table(lines, ("差异", "条数"), [
        ("元数据有路径、实际无 PDF", len(diff["metadata_only"])),
        ("实际有 PDF、元数据无路径", len(diff["filesystem_only"])),
        ("重复元数据路径行", len(diff["duplicate_metadata_paths"])),
        ("无效元数据行/越界路径", len(diff["invalid_metadata_rows"])),
        ("元数据日期与文件夹日期不相同（含 7 天以内）", summary["meta_folder_different"]),
        ("元数据日期与文件夹相差超过 7 天（不论文件名）", summary["meta_folder_far"]),
        ("日期三者完全相同", summary["all_dates_equal"]),
    ])
    for label, key in (("仅元数据路径", "metadata_only"), ("仅实际 PDF 路径", "filesystem_only")):
        lines.extend([f"### {label}", ""])
        if diff[key]:
            table(lines, ("相对路径",), [(p,) for p in diff[key]])
        else:
            lines.extend(["无。", ""])
    lines.extend(["## 耗时与命令", "", f"find：`{diff['find_command']}`", ""])
    table(lines, ("UTC 开始", "limit", "记录", "重算/复用", "秒", "命令"), [
        (r["started_at"], r["limit"] or "全量", r["records"],
         f"{r['measured']}/{r['reused']}", r["elapsed_seconds"], r["command"]) for r in history])
    lines.extend(["本次耗时包括元数据、find、PDF 测量、JSONL/SQLite 输出与校验；"
                  "历史记录来自本目录 run_history.jsonl。", "",
        "## 抽样、测试与未验证项", ""])
    verification = output / "verification.md"
    if verification.exists():
        lines.append(verification.read_text(encoding="utf-8"))
    else:
        lines.append("5 篇独立 SHA-256/页数抽样及单元测试结果尚待执行，不能据构建成功宣称通过。")
    lines.extend(["", "未核对 PDF 正文、实际发行日期、评级、公司/行业语义、逐页文字层、使用条款；"
                  "未访问 rag_data 的任何数据库/WAL/SHM，未运行源库脚本，未修改源库、共享文档或 Git。", ""])
    (output / "report.md").write_text("\n".join(lines), encoding="utf-8")


def allowed_output(output, root):
    if output.is_relative_to(root):
        raise ValueError("refuse_output_inside_source_library")
    if not any(output.is_relative_to(base.resolve()) for base in (DEFAULT_OUTPUT, RUN_ROOT)):
        raise ValueError("output_outside_E027_allowlist")


def build(args):
    started, start_utc = time.monotonic(), utc_now()
    root, output = args.library_root.resolve(), args.output.resolve()
    allowed_output(output, root)
    meta, actual, diff = read_inventory(root)
    if args.dry_run:
        print(json_line({"dry_run": True, "output": str(output), **diff}), flush=True)
        return diff
    for tool in ("pdfinfo", "pdftotext"):
        if not shutil.which(tool):
            raise ValueError("required_tool_missing: " + tool)
    selected = actual[:args.limit] if args.limit else actual
    output.mkdir(parents=True, exist_ok=True)
    cache, ignored = load_cache(output, root)
    records, errors = [], []
    reused = measured = 0
    last_progress = time.monotonic()
    with (output / "checkpoint.jsonl").open("a", encoding="utf-8") as checkpoint:
        # Separate interrupted partial last line before appending fresh JSON.
        if checkpoint.tell():
            checkpoint.write("\n")
        with ThreadPoolExecutor(max_workers=args.workers) as pool:
            paths = iter(selected)
            pending = {}

            def submit_next():
                relative = next(paths, None)
                if relative is not None:
                    future = pool.submit(measure_one, root, relative, cache.get(relative), args.timeout)
                    pending[future] = relative

            for _ in range(args.workers * 2):
                submit_next()
            while pending:
                done, _ = wait(pending, return_when=FIRST_COMPLETED)
                for future in done:
                    relative = pending.pop(future)
                    item, hit = future.result()
                    reused += int(hit)
                    measured += int(not hit)
                    if not hit:
                        checkpoint.write(json_line(item) + "\n")
                        checkpoint.flush()
                    records.append(make_record(relative, meta.get(relative, {}), item))
                    if item["errors"]:
                        errors.append({"filepath": relative, "errors": item["errors"]})
                    submit_next()
                if time.monotonic() - last_progress >= 10:
                    print(json_line({"done": len(records), "total": len(selected),
                                     "measured": measured, "reused": reused,
                                     "elapsed_seconds": round(time.monotonic() - started, 2)}), flush=True)
                    last_progress = time.monotonic()
    records.sort(key=lambda r: r["filepath"])
    dup = mark_duplicates(records)
    with (output / "catalog.jsonl").open("w", encoding="utf-8") as stream:
        for row in records:
            stream.write(json_line(row) + "\n")
    write_sqlite(output / "catalog.sqlite", records)
    (output / "inventory_diff.json").write_text(
        json.dumps(diff, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    with (output / "errors.jsonl").open("w", encoding="utf-8") as stream:
        for error in errors:
            stream.write(json_line(error) + "\n")
    comparisons = [(iso_date(r["date_meta"]), r["date_filename"], r["date_folder"]) for r in records]
    summary = {"started_at": start_utc, "finished_at": utc_now(), "root": str(root),
        "limit": args.limit, "workers": args.workers, "records": len(records),
        "unprocessed": len(actual) - len(records), "measured": measured, "reused": reused,
        "elapsed_seconds": round(time.monotonic() - started, 3),
        "ignored_cache_lines": ignored, "error_records": len(errors),
        "date_status": dict(Counter(r["date_status"] for r in records)),
        "text_layer": dict(Counter(r["text_layer"] for r in records)),
        "missing": {k: sum(r[k] is None or r[k] == "" or r[k] == [] for r in records) for k in FIELDS},
        "meta_folder_different": sum(bool(m and d and m != d) for m, f, d in comparisons),
        "meta_folder_far": sum(bool(m and d and abs((date.fromisoformat(m) - date.fromisoformat(d)).days) > 7)
                               for m, f, d in comparisons),
        "all_dates_equal": sum(bool(m and m == f == d) for m, f, d in comparisons),
        "command": shlex.join(["PYTHONDONTWRITEBYTECODE=1", "python3", "-B", *sys.argv]), **dup}
    history_path = output / "run_history.jsonl"
    history = []
    if history_path.exists():
        history = [json.loads(line) for line in history_path.read_text(encoding="utf-8").splitlines() if line.strip()]
    history.append(summary)
    with history_path.open("a", encoding="utf-8") as stream:
        stream.write(json_line(summary) + "\n")
    write_report(output, summary, diff, history)
    print(json_line({k: v for k, v in summary.items() if k != "missing"}), flush=True)
    return summary


def parser():
    result = argparse.ArgumentParser(description=__doc__)
    result.add_argument("--library-root", type=Path, default=DEFAULT_ROOT)
    result.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    result.add_argument("--limit", type=int, default=None)
    result.add_argument("--workers", type=int, default=4)
    result.add_argument("--timeout", type=int, default=60)
    result.add_argument("--dry-run", action="store_true")
    return result


def main():
    args = parser().parse_args()
    if args.limit is not None and args.limit < 1 or args.workers < 1 or args.timeout < 1:
        raise SystemExit("limit/workers/timeout must be positive")
    try:
        summary = build(args)
    except (ValueError, OSError, subprocess.SubprocessError, sqlite3.Error) as exc:
        # Do not echo exception text: a source/library tool could include body text.
        print(json_line({"error_type": type(exc).__name__, "status": "failed"}), file=sys.stderr)
        return 1
    return 2 if summary.get("error_records") else 0


if __name__ == "__main__":
    raise SystemExit(main())
