#!/usr/bin/env python3
"""E-028 / R019 / L-06: per-PDF terms signals, standard library only.

Run with PYTHONDONTWRITEBYTECODE=1 python3 -B. Only the catalog and raw PDFs
are read; never import source-library code or open rag_data. PDF text exists
only in memory (including stderr); never serialize it, even on failure.

Output directory contract (defined before building): terms.jsonl and
terms.sqlite are equivalent per-path views; checkpoint.jsonl is append-only
resumable flags; run_history.jsonl records timing/commands; report.md contains
Chinese statistics/comparison and manual_review.json judgment summaries.
Tests and run receipts live under tmp/codex_runs/E-028 and are never removed.
false means no rule hit on the selected pages, NOT permission to use a PDF.
"""
from __future__ import annotations

import sys
sys.dont_write_bytecode = True

import argparse
from collections import Counter, defaultdict
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from datetime import datetime, timezone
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
DEFAULT_CATALOG = REPO / "content/private/library/catalog_v1/catalog.jsonl"
DEFAULT_OLD = REPO / "content/private/library/terms_scan.json"
DEFAULT_OUTPUT = REPO / "content/private/library/terms_v1"
RUN_ROOT = REPO / "tmp/codex_runs/E-028"
FLAGS = ("no_redistribution", "ai_restriction", "automated_processing", "personal_use_only")

# Rule predicates are AND-ed within one sentence ON ONE PAGE. Each ID is
# permanent within v1; changing the script invalidates all cached measurements.
# Consent alone is NOT redistribution: a reproduction/transmission verb and
# document context are required. Securities-sale restrictions are not verbs.
DOC = r"\b(?:reports?|documents?|materials?|publications?|research|contents?|information|communication)\b"
REDIST = r"\b(?:reproduc\w*|redistribut\w*|re-distribut\w*|reprint\w*|cop(?:y|ied|ies|ying)|forward\w*|publish\w*|transmi\w*|distribut\w*|disclos\w*|shar(?:e|ed|ing)|circulat\w*|passed? (?:on|onto))\b"
DENY = (r"\b(?:may not|must not|shall not|should not|cannot|can not|is not to|are not to|"
        r"not to|not (?:be )?permitted|not (?:be )?allowed|agree\w* not to|"
        r"(?<!not )(?<!not be )prohibit\w*|forbidden|refrain from)\b")
CONSENT = r"\bwithout\b.{0,100}?\b(?:consent|permission|authori[sz]ation|approval)\b"
AI = (r"\b(?:artificial intelligence|AI|A\.I\.|machine[- ]learning|large[- ]language[- ]models?|"
      r"LLMs?|generative AI|GenAI|text and data mining)\b")
AUTO = r"\b(?:automated(?: processing)?|scrap(?:e|es|ed|ing)|data[- ]mining|text and data mining|robots?|crawlers?)\b"
USE = (r"\b(?:use[ds]?|using|input\w*|upload\w*|ingest\w*|train\w*|fine[- ]?tun\w*|finetun\w*|"
       r"prompts?|process\w*|scrap\w*|feed\w*|fed|develop\w*|cop(?:y|ied)|reproduc\w*|"
       r"redistribut\w*|transmit\w*|disclos\w*|distribut\w*|extract\w*)\b")
RULES = (
    # Explicit label, including cover banners without a document noun.
    ("NR01", "no_redistribution", (r"\bnot for (?:re-?)?distribution\b",)),
    # A prohibition followed by a transmission/reproduction action.
    ("NR02", "no_redistribution", (DOC, DENY + r".{0,180}?" + REDIST)),
    # Reproduction/transmission is conditional on consent, in either order.
    ("NR03", "no_redistribution", (DOC, REDIST, CONSENT)),
    # No part / none of the material may be copied; modal itself is positive.
    ("NR04", "no_redistribution", (DOC, r"\b(?:no part|none of (?:the|this) (?:material|report|content))\b.{0,180}?\bmay\b.{0,60}?" + REDIST)),
    # AI subject, document use and explicit denial in the SAME sentence.
    ("AI01", "ai_restriction", (DOC, AI, USE, DENY)),
    # AI use conditional on consent is a restriction even without 'prohibited'.
    ("AI02", "ai_restriction", (DOC, AI, USE, CONSENT)),
    # Automated processing/scraping/mining must be restricted, not merely named.
    ("AP01", "automated_processing", (DOC, AUTO, USE, DENY)),
    ("AP02", "automated_processing", (DOC, AUTO, USE, CONSENT)),
    # Personal/internal use labels are independent of redistribution clauses.
    ("PU01", "personal_use_only", (r"\bfor (?:the )?use of\b.{1,160}?\bonly\b",)),
    ("PU02", "personal_use_only", (r"\bintended recipients?\b",)),
    ("PU03", "personal_use_only", (r"\b(?:for (?:your |the recipient.s )?(?:personal|internal|private)(?: and (?:personal|internal|private))? use only|solely for (?:your |the recipient.s )?(?:personal|internal|private) use)\b",)),
)
COMPILED_RULES = [(key, flag, tuple(re.compile(p, re.I) for p in patterns))
                  for key, flag, patterns in RULES]
FIELDS = ("report_id", "filepath", "broker", "date_meta", *FLAGS,
          "evidence", "selected_pages", "scanned_pages", "status", "errors")
JSON_FIELDS = {"evidence", "selected_pages", "scanned_pages", "errors"}


def json_line(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def utc_now():
    return datetime.now(timezone.utc).isoformat()


def sentences(text):
    """Repair line wrapping; protect common abbreviations, preserve boundaries.

    Never join separate pages, and never trim long sentences (BMO's clause is
    long). Semicolons do not end an English sentence. Decimal dots stay intact.
    """
    text = text.replace("\u00ad", "").replace("\u2019", "'")
    text = re.sub(r"(?<=[A-Za-z])-\s*\n\s*(?=[a-z])", "", text)
    text = re.sub(r"\s+", " ", text).strip()
    text = re.sub(r"\b(?:[A-Za-z]\.){2,}", lambda m: m[0].replace(".", "\ue000"), text)
    text = re.sub(r"\b(?:Inc|Corp|Ltd|LLC|Co|Mr|Ms|Dr|e\.g|i\.e)\.",
                  lambda m: m[0].replace(".", "\ue000"), text, flags=re.I)
    return [s.replace("\ue000", ".") for s in re.split(r"(?<=[.!?])\s+", text) if s]


def match_page(text):
    """Only return rule IDs, never matched strings or source snippets."""
    found = {flag: set() for flag in FLAGS}
    for sent in sentences(text):
        for key, flag, patterns in COMPILED_RULES:
            if all(pattern.search(sent) for pattern in patterns):
                found[flag].add(key)
    return {flag: sorted(keys) for flag, keys in found.items()}


def selected_pages(pages):
    if type(pages) is not int or pages < 1:
        raise ValueError("invalid_catalog_pages")
    return sorted({1, max(1, pages - 1), pages})


def page_ranges(pages):
    ranges = []
    for page in pages:
        if ranges and ranges[-1][1] == page - 1:
            ranges[-1][1] = page
        else:
            ranges.append([page, page])
    return ranges


def safe_source(root, relative):
    path = Path(relative)
    if (path.is_absolute() or ".." in path.parts or len(path.parts) < 2
            or path.parts[0] not in ("2025年", "2026年")
            or path.name.startswith("._") or path.suffix.lower() != ".pdf"):
        raise ValueError("unsafe_source_path")
    absolute = root / path
    if absolute.resolve(strict=True) != absolute:
        raise ValueError("source_symlink_or_escape")
    return absolute


def read_pages(path, pages, timeout):
    """stdout pipe only. -f/-l are physical PDF pages (1-based).

    Adjacent selected pages share one invocation; form-feed separators map
    them back to their physical pages. Missing separators are extraction errors.
    """
    texts, errors = {}, []
    for first, last in page_ranges(pages):
        command = ["pdftotext", "-layout", "-enc", "UTF-8", "-f", str(first),
                   "-l", str(last), str(path), "-"]
        try:
            result = subprocess.run(command, stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL, timeout=timeout,
                env=dict(os.environ, LC_ALL="C", LANG="C"))
            if result.returncode:
                errors.append(f"pdftotext_exit_{result.returncode}_pages_{first}_{last}")
                continue
            parts = result.stdout.decode("utf-8", errors="replace").split("\f")
            if len(parts) != last - first + 2 or parts[-1].strip():
                errors.append(f"page_separator_mismatch_{first}_{last}")
                continue
            texts.update({first + offset: text for offset, text in enumerate(parts[:-1])})
        except subprocess.TimeoutExpired:
            errors.append(f"pdftotext_timeout_pages_{first}_{last}")
        except OSError:
            errors.append(f"pdftotext_launch_error_pages_{first}_{last}")
    return texts, errors


def cache_identity(row, root, fingerprint):
    return {"script_sha256": fingerprint, "root": str(root), **{
        key: row[key] for key in ("filepath", "report_id", "sha256", "bytes", "mtime", "pages", "text_layer")}}


def scan_one(root, row, cached, fingerprint, timeout):
    identity = cache_identity(row, root, fingerprint)
    result = {flag: False for flag in FLAGS}
    result.update(evidence={flag: [] for flag in FLAGS}, selected_pages=[],
                  scanned_pages=[], status="skipped_no_text", errors=[])
    if row["text_layer"] != "en":
        return {"identity": identity, "result": result}, bool(
            cached and cached.get("identity") == identity and cached.get("result") == result)
    try:
        path = safe_source(root, row["filepath"])
        before = path.stat()
        if (before.st_size, before.st_mtime_ns) != (row["bytes"], row["mtime"]):
            raise ValueError("source_differs_from_catalog")
        result["selected_pages"] = selected_pages(row["pages"])
        if (cached and cached.get("identity") == identity
                and cached.get("result", {}).get("status") == "ok"):
            return cached, True
        texts, errors = read_pages(path, result["selected_pages"], timeout)
        result["scanned_pages"] = sorted(texts)
        result["errors"] = errors
        if not any(text.strip() for text in texts.values()) and not errors:
            result["errors"].append("no_text_on_selected_pages")
        for page, text in sorted(texts.items()):
            for flag, rules in match_page(text).items():
                result["evidence"][flag].extend({"page": page, "rule_id": key} for key in rules)
        result.update({flag: bool(result["evidence"][flag]) for flag in FLAGS})
        result["status"] = "error" if result["errors"] else "ok"
        after = path.stat()
        if (before.st_size, before.st_mtime_ns) != (after.st_size, after.st_mtime_ns):
            raise ValueError("source_changed_during_read")
    except (ValueError, OSError) as exc:
        # Fixed codes only: an exception from an external tool may quote text.
        code = str(exc) if isinstance(exc, ValueError) else "source_stat_or_path_error"
        result.update({flag: False for flag in FLAGS})
        result.update(evidence={flag: [] for flag in FLAGS}, status="error", errors=[code])
    return {"identity": identity, "result": result}, False


def load_cache(output):
    cache, ignored = {}, 0
    path = output / "checkpoint.jsonl"
    if path.exists():
        with path.open(encoding="utf-8") as stream:
            for line in stream:
                if not line.strip():
                    continue
                try:
                    item = json.loads(line)
                    if set(item["result"]) != set(FLAGS) | {"evidence", "selected_pages", "scanned_pages", "status", "errors"}:
                        raise ValueError("invalid_cache_fields")
                    cache[item["identity"]["filepath"]] = item
                except (ValueError, KeyError, TypeError):
                    ignored += 1
    return cache, ignored


def write_sqlite(path, records):
    # Only this newly authorized derived DB. MEMORY prevents sidecar deletion.
    db = sqlite3.connect(path)
    try:
        db.execute("PRAGMA journal_mode=MEMORY")
        columns = [f'"{key}" {"INTEGER" if key in FLAGS else "TEXT"}'
                   + (" PRIMARY KEY" if key == "filepath" else "") for key in FIELDS]
        with db:
            db.execute("CREATE TABLE IF NOT EXISTS terms (" + ",".join(columns) + ")")
            db.execute("CREATE INDEX IF NOT EXISTS idx_terms_broker ON terms(broker)")
            db.execute("CREATE INDEX IF NOT EXISTS idx_terms_report_id ON terms(report_id)")
            db.execute("DELETE FROM terms")
            db.executemany("INSERT INTO terms VALUES (" + ",".join("?" for _ in FIELDS) + ")",
                ([json_line(row[k]) if k in JSON_FIELDS else row[k] for k in FIELDS] for row in records))
        if db.execute("PRAGMA quick_check").fetchone()[0] != "ok":
            raise ValueError("terms_sqlite_quick_check_failed")
        if db.execute("SELECT count(*) FROM terms").fetchone()[0] != len(records):
            raise ValueError("terms_sqlite_count_mismatch")
    finally:
        db.close()


def table(lines, headers, rows):
    def cell(value):
        return str(value).replace("|", "\\|").replace("\n", " ")
    lines.extend(["| " + " | ".join(map(cell, headers)) + " |",
                  "| " + " | ".join("---" for _ in headers) + " |"])
    lines.extend("| " + " | ".join(map(cell, row)) + " |" for row in rows)
    lines.append("")


def rate(count, total):
    return f"{count}/{total} ({count / total:.2%})" if total else "0/0（无成功扫描）"


def old_comparison(records, old, root):
    by_path = {r["filepath"]: r for r in records}
    comparisons, conflicts = [], []
    for broker, samples in old["per_broker"].items():
        pairs = []
        for sample in samples:
            try:
                relative = Path(sample["filepath"]).relative_to(root).as_posix()
            except ValueError:
                continue
            current = by_path.get(relative)
            if current and current["status"] == "ok":
                pairs.append((sample, current))
                for old_flag, flag in (("no_redistrib", "no_redistribution"), ("ai_prohibit", "ai_restriction")):
                    before, after = bool(sample.get("flags", {}).get(old_flag)), current[flag]
                    if before != after:
                        conflicts.append((broker, current["report_id"], relative, flag, before, after))
        comparisons.append((broker, len(samples), len(pairs),
            rate(sum(bool(s.get("flags", {}).get("no_redistrib")) for s in samples), len(samples)),
            rate(sum(bool(s.get("flags", {}).get("ai_prohibit")) for s in samples), len(samples)),
            rate(sum(r["no_redistribution"] for _, r in pairs), len(pairs)),
            rate(sum(r["ai_restriction"] for _, r in pairs), len(pairs))))
    return comparisons, conflicts


def write_report(output, summary, records, old, history):
    lines = ["# 逐篇条款标记 terms v1（E-028 / R019 / L-06）", "",
        f"生成时间（UTC）：{summary['finished_at']}。执行：Codex CLI / model unknown；无子 Agent、外部模型或联网。结果待 Claude 验收。", "",
        "## 目录与数据口径", "",
        "terms.jsonl、terms.sqlite 是逐路径结果（相同内容的 report_id 可重复，filepath 为主键）；"
        "evidence 为每个标记的 page/rule_id 对，页码从 1 开始，为物理 PDF 页。broker、date_meta 原样来自 catalog。"
        "checkpoint.jsonl 只追加标记缓存；run_history.jsonl 记命令和耗时；manual_review.json 只存人工判断；本报告不含研报原文。", "",
        "仅处理 catalog 的 text_layer=en；读取首页和最后 2 页，短 PDF 去重，非英文记 skipped_no_text。"
        "text_layer 仅是 E-027 的首页分类。比例分母为 status=ok 的路径，跳过和错误不作为阴性。"
        "false 仅表示指定页面未命中规则，不等于没有条款或获得使用授权；本次未检索中间页、未 OCR、未作法律结论。", "",
        "同页按句匹配，换行连字和常见英文缩写作归一化；AI/自动处理须同句具备文档、技术、使用动作和限制。"
        "仅出现 AI demand、机构使用 AI 编写研究、证券发行地域限制，不会据此标记禁止使用或转发。"
        "跨页断句、复杂双栏或文字抽取错误可能漏检；不拼接非连续页以免制造虚假证据。", "",
        "## 总数与总体比例", ""]
    status = Counter(r["status"] for r in records)
    ok = [r for r in records if r["status"] == "ok"]
    table(lines, ("指标", "数量"), [("catalog 路径", summary["catalog_records"]),
        ("本次输出路径", len(records)), ("唯一 report_id", len({r["report_id"] for r in records})),
        ("limit 外未处理", summary["unprocessed"]), *sorted(status.items()),
        ("本次实际计算 / 复用", f"{summary['measured']} / {summary['reused']}"),
        ("忽略的损坏缓存行", summary["ignored_cache_lines"])])
    table(lines, ("标记", "命中 / 成功扫描（比例）"),
          [(flag, rate(sum(r[flag] for r in ok), len(ok))) for flag in FLAGS])
    lines.extend(["## 按机构比例", "", "按 catalog 的机构归属汇总，未重新识别封面机构；每个 PDF 路径等权。", ""])
    brokers = defaultdict(list)
    for row in records:
        brokers[row["broker"] or "未知券商"].append(row)
    table(lines, ("机构", "路径", "ok / 跳过 / 错误", *FLAGS), [
        (b, len(rs), " / ".join(str(sum(r['status'] == s for r in rs)) for s in ("ok", "skipped_no_text", "error")),
         *(rate(sum(r[f] for r in rs if r['status'] == 'ok'), sum(r['status'] == 'ok' for r in rs)) for f in FLAGS))
        for b, rs in sorted(brokers.items(), key=lambda pair: (-len(pair[1]), pair[0]))])
    comparisons, conflicts = old_comparison(records, old, Path(summary["root"]))
    lines.extend(["## 与 terms_scan.json 机构抽样对照", "",
        "旧结果抽取末 10 页并抽机构样本，新结果读首页及末 2 页、覆盖全部 catalog。"
        "旧 no_redistrib → 新 no_redistribution；旧 ai_prohibit → 新 ai_restriction。"
        "ai_own_use 是机构自行使用 AI 的披露，不是用户使用限制，不映射为 ai_restriction。"
        "旧扫描没有 automated_processing/personal_use_only，故不能把其缺项当成 false。", "",
        "下表右两列只对同路径且新扫描成功的旧样本重算，与上表全机构比例分开。", ""])
    table(lines, ("机构", "旧样本", "同篇成功对齐", "旧禁止转发", "旧 AI 限制", "新同篇禁止转发", "新同篇 AI 限制"), comparisons)
    lines.extend([f"同篇标记不一致共 {len(conflicts)} 项（同一篇可有多项）；不能仅据新 false 推翻旧条款，"
                  "可能原因包括新窗口未覆盖旧命中页、规则消除旧误报或新规则漏检。逐项复核见人工核对记录；其余未作原因裁定。", ""])
    table(lines, ("机构", "report_id", "路径", "标记", "旧", "新"), conflicts)
    lines.extend(["## 规则表", "", "正则常量与注释在 scripts/library/build_terms.py 顶部；每条规则均有自编英文命中和不命中测试。", ""])
    table(lines, ("规则 ID", "标记"), [(key, flag) for key, flag, _ in RULES])
    lines.extend(["## 耗时与命令", ""])
    table(lines, ("UTC 开始", "limit", "路径", "重算 / 复用", "秒", "命令"), [
        (r["started_at"], r["limit"] or "全量", r["records"], f"{r['measured']} / {r['reused']}", r["elapsed_seconds"], r["command"])
        for r in history])
    lines.extend(["耗时包括 catalog 载入、PDF 提取、规则计算和 JSONL/SQLite 构建校验，不含人工核对。"
        "复跑前按源文件 size/mtime、catalog 指纹字段和脚本 SHA-256 核查缓存；error 会重试。"
        "缓存逐篇 flush，中断残行忽略且保留；追加前换行隔离。仅复用标记，不存原文或工具 stderr。", "",
        "## 人工核对（重新提取，不贴原文）", ""])
    manual = output / "manual_review.json"
    if manual.exists():
        review = json.loads(manual.read_text(encoding="utf-8"))
        lines.extend([review["method"], ""])
        table(lines, ("机构", "report_id", "页面", "四项判断（转发 / AI / 自动处理 / 个人使用）", "结论与限制"), [
            (r["broker"], r["report_id"], ", ".join(map(str, r["pages"])),
             " / ".join(str(r["judgments"][f]).lower() for f in FLAGS), r["assessment"])
            for r in review["records"]])
    else:
        lines.extend(["尚未完成，不据自动扫描声称人工核查通过。", ""])
    verification = output / "verification.md"
    lines.extend(["## 测试与交付核验", "", verification.read_text(encoding="utf-8")
                  if verification.exists() else "测试与最终一致性核验尚待执行。", "",
        "## 未验证项与边界", "",
        "未核对扫描窗口之外条款、所有阴性和所有机构语义；10 篇抽查不能估计全库准确率。"
        "未确认合同适用性或授权状态；没有改源库、catalog、旧抽样、课程、docs、看板、日志或 Git，未访问 rag_data 数据库。"
        "本任务禁止改共享看板/日志，由 Claude 在验收后串行更新。", ""])
    (output / "report.md").write_text("\n".join(lines), encoding="utf-8")


def allowed_output(output, root):
    if output.is_relative_to(root) or not any(output.is_relative_to(base.resolve()) for base in (DEFAULT_OUTPUT, RUN_ROOT)):
        raise ValueError("output_outside_E028_allowlist")


def build(args):
    started, start_utc = time.monotonic(), utc_now()
    root, output = args.library_root.resolve(), args.output.resolve()
    allowed_output(output, root)
    catalog_bytes = args.catalog.read_bytes()
    rows = [json.loads(line) for line in catalog_bytes.decode("utf-8").splitlines() if line.strip()]
    if len({row["filepath"] for row in rows}) != len(rows):
        raise ValueError("duplicate_catalog_path")
    rows.sort(key=lambda r: r["filepath"])
    selected = rows[:args.limit] if args.limit else rows
    if args.dry_run:
        summary = {"dry_run": True, "catalog_records": len(rows), "selected": len(selected),
            "text_layer": dict(Counter(r["text_layer"] for r in selected)), "output": str(output),
            "duplicate_ids_allowed": True, "scan": "physical page 1 and last 2 pages"}
        print(json_line(summary), flush=True)
        return summary
    if not shutil.which("pdftotext"):
        raise ValueError("pdftotext_missing")
    old = json.loads(args.old_scan.read_text(encoding="utf-8"))
    fingerprint = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
    output.mkdir(parents=True, exist_ok=True)
    cache, ignored = load_cache(output)
    records, measured, reused = [], 0, 0
    last_progress = time.monotonic()
    with (output / "checkpoint.jsonl").open("a", encoding="utf-8") as checkpoint:
        if checkpoint.tell():
            checkpoint.write("\n")
        with ThreadPoolExecutor(max_workers=args.workers) as pool:
            pending, iterator = {}, iter(selected)

            def submit_next():
                row = next(iterator, None)
                if row is not None:
                    future = pool.submit(scan_one, root, row, cache.get(row["filepath"]), fingerprint, args.timeout)
                    pending[future] = row

            for _ in range(args.workers * 2):
                submit_next()
            while pending:
                done, _ = wait(pending, timeout=1, return_when=FIRST_COMPLETED)
                for future in done:
                    row = pending.pop(future)
                    item, hit = future.result()
                    reused += int(hit)
                    measured += int(not hit)
                    if not hit:
                        checkpoint.write(json_line(item) + "\n")
                        checkpoint.flush()
                    records.append({**{k: row[k] for k in ("report_id", "filepath", "broker", "date_meta")}, **item["result"]})
                    submit_next()
                if time.monotonic() - last_progress >= 10:
                    print(json_line({"done": len(records), "total": len(selected), "measured": measured,
                        "reused": reused, "elapsed_seconds": round(time.monotonic() - started, 2)}), flush=True)
                    last_progress = time.monotonic()
    records.sort(key=lambda r: r["filepath"])
    with (output / "terms.jsonl").open("w", encoding="utf-8") as stream:
        for row in records:
            stream.write(json_line(row) + "\n")
    write_sqlite(output / "terms.sqlite", records)
    summary = {"started_at": start_utc, "finished_at": utc_now(), "root": str(root),
        "catalog": str(args.catalog.resolve()), "catalog_sha256": hashlib.sha256(catalog_bytes).hexdigest(),
        "script_sha256": fingerprint, "limit": args.limit, "workers": args.workers,
        "catalog_records": len(rows), "records": len(records), "unprocessed": len(rows) - len(records),
        "measured": measured, "reused": reused, "ignored_cache_lines": ignored,
        "error_records": sum(r["status"] == "error" for r in records),
        "status_counts": dict(Counter(r["status"] for r in records)),
        "flag_counts": {f: sum(r[f] for r in records if r['status'] == 'ok') for f in FLAGS},
        "elapsed_seconds": round(time.monotonic() - started, 3),
        "command": shlex.join(["PYTHONDONTWRITEBYTECODE=1", "python3", "-B", *sys.argv])}
    history_path = output / "run_history.jsonl"
    history = [json.loads(line) for line in history_path.read_text(encoding="utf-8").splitlines() if line.strip()] if history_path.exists() else []
    with history_path.open("a", encoding="utf-8") as stream:
        stream.write(json_line(summary) + "\n")
    write_report(output, summary, records, old, [*history, summary])
    print(json_line(summary), flush=True)
    return summary


def parser():
    result = argparse.ArgumentParser(description=__doc__)
    result.add_argument("--library-root", type=Path, default=DEFAULT_ROOT)
    result.add_argument("--catalog", type=Path, default=DEFAULT_CATALOG)
    result.add_argument("--old-scan", type=Path, default=DEFAULT_OLD)
    result.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    result.add_argument("--limit", type=int)
    result.add_argument("--workers", type=int, default=4)
    result.add_argument("--timeout", type=int, default=60)
    result.add_argument("--dry-run", action="store_true")
    return result


def main():
    args = parser().parse_args()
    if (args.limit is not None and args.limit < 1) or args.workers < 1 or args.timeout < 1:
        raise SystemExit("limit/workers/timeout must be positive")
    try:
        summary = build(args)
    except (ValueError, KeyError, OSError, subprocess.SubprocessError, sqlite3.Error) as exc:
        print(json_line({"status": "failed", "error_type": type(exc).__name__}), file=sys.stderr)
        return 1
    return 2 if summary.get("error_records") else 0


if __name__ == "__main__":
    raise SystemExit(main())
