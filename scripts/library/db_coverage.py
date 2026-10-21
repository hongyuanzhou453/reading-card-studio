#!/usr/bin/env python3
"""E-019: reconcile metadata against reports metadata, exclusively via db_readonly.

Run with PYTHONDONTWRITEBYTECODE=1. No PDF, report text, summary or chunk is read.
Only the two E-019 deliverables are written, after finish() confirms unchanged files.
"""
from __future__ import annotations

import json
import posixpath
import re
import sys
import time
import unicodedata
from collections import Counter, defaultdict
from datetime import date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

sys.dont_write_bytecode = True

import db_readonly as db
from libcommon import load_meta


REPO = Path(__file__).resolve().parents[2]
JSON_OUT = REPO / "content/private/library/db_coverage.json"
DOC_OUT = REPO / "docs/library/研报数据库覆盖对账_2026-10-21.md"
METRICS = (
    "metadata_reports", "in_database", "in_database_with_text",
    "image_pdf", "image_pdf_with_text", "not_in_database",
)
SELECT_METADATA = "SELECT filepath, year, date, broker, is_image_pdf, text_length FROM reports"


def path_key(value):
    """Keep the complete year-relative path, with NFC and lexical slash normalization.

    No filesystem resolution, filename-only fallback, case folding or fuzzy matching.
    An unrecognized path is unmatched, never guessed.
    """
    if not isinstance(value, str) or not value.strip():
        return None
    path = posixpath.normpath(unicodedata.normalize("NFC", value.replace("\\", "/")))
    parts = path.split("/")
    for i, part in enumerate(parts):
        if part in ("2025年", "2026年"):
            return "/".join(parts[i:]) if len(parts) > i + 1 else None
    return None


def date_info(value, source_year, as_of):
    text = value if isinstance(value, str) else ""
    if not text:
        return "unknown", ["missing_date"]
    try:
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", text):
            raise ValueError("not ISO date")
        parsed = date.fromisoformat(text)
    except ValueError:
        return "unknown", ["invalid_date"]
    issues = []
    if str(parsed.year) != str(source_year):
        issues.append("directory_year_mismatch")
    if parsed > as_of:
        issues.append("future_date")
    return text[:7], issues


def broker_of(row):
    return row.get("broker") or "未知券商"


def with_text(row):
    return row.get("text_length") is not None and row["text_length"] > 500


def unique_index(rows, label):
    index = {}
    for row in rows:
        key = path_key(row.get("filepath"))
        if key is None:
            continue
        if key in index:
            raise ValueError(f"{label}: duplicate normalized paths; reconciliation refused")
        index[key] = row
    return index


def metric_rows(groups, dimensions):
    return [dict(zip(dimensions, key), **{m: counts[m] for m in METRICS})
            for key, counts in sorted(groups.items())]


def analyze(metadata, reports, as_of):
    meta_index = unique_index(metadata, "metadata")
    db_index = unique_index(reports, "database")
    by_month_broker = defaultdict(Counter)
    by_month = defaultdict(Counter)
    by_broker = defaultdict(Counter)
    by_source_year = defaultdict(Counter)
    totals = Counter()
    issues = Counter()
    issues_by_year = defaultdict(Counter)
    issues_by_month_broker = defaultdict(Counter)
    disagreements = Counter()
    path_stats = {}
    for label, rows in (("metadata", metadata), ("database", reports)):
        path_stats[label] = dict(Counter(
            "unrecognized" if path_key(r.get("filepath")) is None else
            "absolute" if r["filepath"].startswith("/") else "relative"
            for r in rows))
    for meta in metadata:
        key = path_key(meta.get("filepath"))
        report = db_index.get(key) if key else None
        month, anomalies = date_info(meta.get("date"), meta["_year"], as_of)
        broker = broker_of(meta)
        counts = Counter(metadata_reports=1)
        if report is None:
            counts["not_in_database"] = 1
        else:
            counts["in_database"] = 1
            counts["in_database_with_text"] = int(with_text(report))
            counts["image_pdf"] = int(report.get("is_image_pdf") == 1)
            counts["image_pdf_with_text"] = int(report.get("is_image_pdf") == 1 and with_text(report))
            for field in ("date", "broker"):
                if (meta.get(field) or "") != (report.get(field) or ""):
                    disagreements[field] += 1
        for group in (totals, by_month_broker[(month, broker)], by_month[(month,)],
                      by_broker[(broker,)], by_source_year[(meta["_year"],)]):
            group.update(counts)
        if anomalies:
            for group in (issues, issues_by_year[(meta["_year"],)],
                          issues_by_month_broker[(month, broker)]):
                group["any_anomaly"] += 1
                group.update(anomalies)

    db_only = Counter()
    db_issues = Counter()
    db_only_issues = Counter()
    length_buckets = Counter()
    image_flags = Counter()
    for report in reports:
        key = path_key(report.get("filepath"))
        month, anomalies = date_info(report.get("date"), report.get("year"), as_of)
        if anomalies:
            db_issues["any_anomaly"] += 1
            db_issues.update(anomalies)
        if key is None or key not in meta_index:
            db_only[(month, broker_of(report))] += 1
            if anomalies:
                db_only_issues["any_anomaly"] += 1
                db_only_issues.update(anomalies)
        length = report.get("text_length")
        bucket = "null" if length is None else "negative" if length < 0 else "0_to_500" if length <= 500 else "gt_500"
        length_buckets[bucket] += 1
        image_flags[str(report.get("is_image_pdf"))] += 1

    db_only_count = sum(db_only.values())
    assert totals["metadata_reports"] == totals["in_database"] + totals["not_in_database"]
    assert len(reports) == totals["in_database"] + db_only_count
    for groups in (by_month_broker, by_month, by_broker, by_source_year):
        for metric in METRICS:
            assert sum(c[metric] for c in groups.values()) == totals[metric]
        for c in groups.values():
            assert c["image_pdf_with_text"] <= c["image_pdf"] <= c["in_database"]
            assert c["image_pdf_with_text"] <= c["in_database_with_text"] <= c["in_database"]
    return {
        "totals": {**{m: totals[m] for m in METRICS}, "database_reports": len(reports),
                   "database_only": db_only_count,
                   "net_count_gap": len(metadata) - len(reports)},
        "by_month_broker": metric_rows(by_month_broker, ("month", "broker")),
        "by_month": metric_rows(by_month, ("month",)),
        "by_broker": metric_rows(by_broker, ("broker",)),
        "by_source_year": metric_rows(by_source_year, ("source_year",)),
        "database_only_by_month_broker": [
            {"month": m, "broker": b, "reports": n} for (m, b), n in sorted(db_only.items())],
        "date_anomalies": {
            "metadata": dict(issues), "database": dict(db_issues),
            "database_only": dict(db_only_issues),
            "metadata_by_source_year": [dict(zip(("source_year",), key), **c)
                                        for key, c in sorted(issues_by_year.items())],
            "metadata_by_month_broker": [dict(zip(("month", "broker"), key), **c)
                                         for key, c in sorted(issues_by_month_broker.items())],
        },
        "matched_field_disagreements": {f: disagreements[f] for f in ("date", "broker")},
        "database_text_length_buckets": dict(length_buckets),
        "database_image_flags": dict(image_flags), "path_forms": path_stats,
        "checks": {"unique_normalized_paths": True, "counts_reconcile": True},
    }


def table(rows, dimensions):
    headers = [label for _, label in dimensions] + ["元数据", "在库", "在库有正文", "在库图片版", "图片版有正文", "不在库"]
    lines = ["| " + " | ".join(headers) + " |", "|" + "---|" * len(headers)]
    for row in rows:
        values = [str(row[key]).replace("|", "\\|").replace("\n", " ") for key, _ in dimensions]
        values += [f"{row[m]:,}" for m in METRICS]
        lines.append("| " + " | ".join(values) + " |")
    return "\n".join(lines)


def render_doc(result):
    total = result["totals"]
    anomalies = result["date_anomalies"]
    missing_months = sorted((r for r in result["by_month"] if r["not_in_database"]),
                            key=lambda r: -r["not_in_database"])
    top_months = "、".join(f"{r['month']}（{r['not_in_database']:,} 篇）" for r in missing_months[:4]) or "无"
    no_text = total["in_database"] - total["in_database_with_text"]
    text_rate = total["in_database_with_text"] / max(1, total["metadata_reports"])
    coverage_rate = total["in_database"] / max(1, total["metadata_reports"])
    lines = [
        "# 研报数据库覆盖对账（2026-10-21）", "",
        f"核对时间：{result['generated_at']}；日期异常以 {result['as_of_date']} 为准。单位均为篇。", "",
        f"元数据 {total['metadata_reports']:,} 篇，数据库 {total['database_reports']:,} 篇；按完整路径匹配 "
        f"{total['in_database']:,} 篇（{coverage_rate:.2%}），不在库 {total['not_in_database']:,} 篇，"
        f"数据库独有 {total['database_only']:,} 篇。净篇数差 {total['net_count_gap']:,}，"
        "等于不在库篇数减数据库独有篇数；不能用净差直接代替补库量。", "",
        f"匹配篇目中 text_length > 500 的有 {total['in_database_with_text']:,} 篇，占全部元数据 {text_rate:.2%}。"
        "这一阈值只表示存有一定长度文字，不能证明语言、OCR、内容完整性或教学可用性。"
        "图片版只按已匹配数据库中的 is_image_pdf=1 计数；未入库篇目的图片状态未知。", "",
        "匹配规则：两边路径统一为 Unicode NFC、统一斜杠并消去路径中的点号；从第一个 2025年 或 2026年 "
        "目录起保留完整相对路径，去掉挂载点或旧根目录前缀。保留大小写，不只比 basename，不做模糊匹配，"
        "不读取 PDF、不解析符号链接。无法识别的路径计为未匹配；归一化路径重复时拒绝对账。", "",
        "年月及机构以当前元数据的 date、broker 分组，空或非法日期放入 unknown；源目录年份单独统计。"
        "数据库独有篇目以数据库自身的 date、broker 分组。", "",
        "## 总量与源目录", "",
        table([{**total, "source_year": "全部"}, *result["by_source_year"]], [("source_year", "源目录年份")]),
        "", "## 按报告年月", "", table(result["by_month"], [("month", "报告年月")]),
        "", "## 按机构", "", table(result["by_broker"], [("broker", "机构")]),
        "", "## 按报告年月 × 机构", "",
        table(result["by_month_broker"], [("month", "报告年月"), ("broker", "机构")]),
        "", "## 数据库独有", "", "| 报告年月 | 机构 | 数据库独有篇数 |", "|---|---|---|",
    ]
    lines.extend(f"| {r['month']} | {r['broker']} | {r['reports']:,} |" for r in result["database_only_by_month_broker"])
    if not result["database_only_by_month_broker"]:
        lines.append("| 全部 | 全部 | 0 |")
    lines += ["", "## 日期与字段差异", "",
              "日期异常包括空日期、非法日期、报告年与源目录年不一致、晚于核对日。各原因可重叠；"
              "跨年可能是正常收录，不自动判作错误。数据库的源目录年使用其 year 字段。", "",
              "| 范围 | 异常篇数（去重） | 空日期 | 非法日期 | 跨年 | 未来日期 |", "|---|---|---|---|---|---|"]
    for label, counts in [("元数据", anomalies["metadata"]), ("数据库", anomalies["database"]),
                          ("数据库独有", anomalies["database_only"]),
                          *((f"元数据 {r['source_year']} 年目录", r) for r in anomalies["metadata_by_source_year"])]:
        nums = [counts.get(k, 0) for k in ("any_anomaly", "missing_date", "invalid_date", "directory_year_mismatch", "future_date")]
        lines.append("| " + label + " | " + " | ".join(f"{n:,}" for n in nums) + " |")
    diff = result["matched_field_disagreements"]
    lines += ["", f"已匹配篇目中，日期字段不同 {diff['date']:,} 篇，机构字段不同 {diff['broker']:,} 篇。"
              "本轮只报告差异，不修改任一来源。", "",
              "| 数据库 text_length 范围 | 篇数 |", "|---|---|"]
    lines.extend(f"| {label} | {result['database_text_length_buckets'].get(key, 0):,} |"
                 for key, label in (("null", "空值"), ("negative", "负值"), ("0_to_500", "0–500"), ("gt_500", ">500")))
    lines += ["", "## 结论与验证", "",
              f"缺口最大的报告年月为 {top_months}。按源目录统计，"
              + "；".join(f"{r['source_year']} 年目录缺 {r['not_in_database']:,} 篇" for r in result["by_source_year"])
              + "。", "",
              f"已入库篇目仍有 {no_text:,} 篇未达到文字长度阈值；"
              f"其中图片版 {total['image_pdf'] - total['image_pdf_with_text']:,} 篇。"
              "补库与已有记录的文字长度缺口应分开安排；本轮未读取正文，不能据此判定具体缺失原因。", "",
              "补库应按未匹配集合及年月、机构分组安排，先核对日期异常与字段差异；"
              "本次计数不构成执行补库、迁移或重新 OCR 的授权。迁移位置仍由 P-002 决定。", "",
              "所有查询仅取路径、年份、日期、机构、图片标志与文字长度；未读正文、摘要或切片。"
              "元数据分组总和、集合总数及图片/文字子集关系均已断言通过。", "",
              f"本次运行耗时 {result['duration_seconds']:.3f} 秒；三文件大小和 mtime_ns 前后相同。", "",
              "| 数据库组成 | 大小（字节） | 修改时间（Unix 纳秒） |", "|---|---|---|"]
    for key, label in (("reports.db", "主库"), ("reports.db-wal", "WAL"), ("reports.db-shm", "SHM")):
        state = result["file_state_after"][key]
        lines.append(f"| {label} | {state['size']:,} | {state['mtime_ns']} |")
    return "\n".join(lines) + "\n"


def main():
    started = time.monotonic()
    now = datetime.now(ZoneInfo("Asia/Seoul"))
    metadata = load_meta()
    con, before = db.open_readonly(__file__)
    try:
        columns = ("filepath", "year", "date", "broker", "is_image_pdf", "text_length")
        reports = [dict(zip(columns, row)) for row in con.execute(SELECT_METADATA)]
    finally:
        code = db.finish(con, before)
        if code == 3:
            raise SystemExit(3)
    result = analyze(metadata, reports, now.date())
    result.update(schema="db-coverage/v1", generated_at=now.isoformat(timespec="seconds"),
                  as_of_date=now.date().isoformat(), duration_seconds=round(time.monotonic() - started, 3),
                  file_state_before=before, file_state_after=db.file_state())
    # A concurrent change after close also stops output; never reopen to investigate.
    if result["file_state_after"] != before:
        db.emit({"error": "library database files changed after finish"})
        return 3
    JSON_OUT.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    DOC_OUT.write_text(render_doc(result), encoding="utf-8")
    db.emit({"totals": result["totals"], "duration_seconds": result["duration_seconds"]})
    return 0


if __name__ == "__main__":
    sys.exit(main())
