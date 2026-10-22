#!/usr/bin/env python3
"""Local RTR1 receipt codec and aggregation; Python standard library only."""

import argparse
import base64
import binascii
from collections import Counter
import csv
from datetime import date
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_OUT = ROOT / "content/private/pilot/receipts"
TRAPS_MD = ROOT / "docs/curriculum/traps.md"
TRAP_ID = re.compile(r"(?:T(?:0[1-9]|1[0-9]|20)|lang:[a-z0-9][a-z0-9 =._-]{0,119})\Z")
MAX_SAFE_INTEGER = 2**53 - 1


def valid_integer(value):
    return type(value) in (int, float) and 0 <= value <= MAX_SAFE_INTEGER and value == int(value)


def valid_text(value):
    # JavaScript string length is measured in UTF-16 code units.
    return (isinstance(value, str) and bool(value.strip())
            and len(value.encode("utf-16-le", errors="surrogatepass")) <= 512
            and not re.search(r"[\x00-\x1f\x7f]", value))


def valid_date(value):
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        return False
    try:
        return date.fromisoformat(value).isoformat() == value
    except ValueError:
        return False


def validate(payload):
    if (not isinstance(payload, dict)
            or set(payload) != {"v", "lesson", "ver", "d", "q", "cloze", "min"}
            or type(payload["v"]) not in (int, float) or payload["v"] != 1):
        raise ValueError("expected RTR1 v=1 fields")
    if not valid_text(payload["lesson"]) or not valid_text(payload["ver"]) or not valid_date(payload["d"]):
        raise ValueError("invalid lesson, version or date")
    questions = payload["q"]
    if not isinstance(questions, list) or len(questions) != 3:
        raise ValueError("expected three questions")
    ids = set()
    for question in questions:
        if (not isinstance(question, dict) or set(question) != {"id", "pick", "ok", "trap"}
                or not valid_text(question["id"]) or question["id"] in ids):
            raise ValueError("invalid or duplicate question id")
        ids.add(question["id"])
        pick, ok, trap = question["pick"], question["ok"], question["trap"]
        if pick is None:
            if ok is not None or trap is not None:
                raise ValueError("unanswered question must use nulls")
        elif not valid_integer(pick) or pick > 2 or type(ok) is not bool:
            raise ValueError("invalid first choice or result")
        if trap is not None and (not isinstance(trap, str) or not TRAP_ID.fullmatch(trap)):
            raise ValueError("invalid trap id")
    cloze = payload["cloze"]
    if (not isinstance(cloze, list) or len(cloze) != 2 or not valid_integer(cloze[1])
            or (cloze[0] is not None and (not valid_integer(cloze[0]) or cloze[0] > cloze[1]))):
        raise ValueError("invalid cloze counts")
    if not valid_integer(payload["min"]):
        raise ValueError("invalid minutes")
    return payload


def encode_receipt(payload):
    raw = json.dumps(validate(payload), ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")
    return "RTR1:" + base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def decode_receipt(line):
    if not isinstance(line, str) or len(line) > 16384 or not re.fullmatch(r"RTR1:[A-Za-z0-9_-]+", line):
        raise ValueError("invalid RTR1 base64url line")
    token = line[5:]
    try:
        raw = base64.b64decode(token + "=" * (-len(token) % 4), altchars=b"-_", validate=True)
    except (ValueError, binascii.Error):
        raise ValueError("invalid base64url") from None
    if base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=") != token:
        raise ValueError("non-canonical base64url")
    try:
        decoded = raw.decode("utf-8")
    except UnicodeDecodeError:
        raise ValueError("invalid UTF-8") from None
    try:
        def reject_constant(_):
            raise ValueError("non-JSON number")
        payload = json.loads(decoded, parse_constant=reject_constant)
    except (ValueError, RecursionError):
        raise ValueError("invalid JSON") from None
    return validate(payload)


def trap_names():
    """Read the canonical Chinese names without opening course/report bodies."""
    return dict(re.findall(r"^\| (T\d{2}) \| [^|]+ \| ([^|]+?) \|", TRAPS_MD.read_text(encoding="utf-8"), re.M))


def parse_receipts(text):
    """Return learner -> records and safe diagnostics; a bad line never aborts the batch."""
    learners, errors = {}, []
    learner = "未分组"
    for line_number, raw_line in enumerate(text.splitlines(), 1):
        line = raw_line.strip()
        heading = re.fullmatch(r"##\s+(.+?)\s*", line)
        if heading:
            learner = heading[1]
            learners.setdefault(learner, [])
        elif line.startswith("RTR1:"):
            try:
                record = decode_receipt(line)
            except (ValueError, UnicodeError) as error:
                # Never echo pasted payloads, names or free-text answers into logs.
                errors.append(f"line {line_number}: {error}")
            else:
                learners.setdefault(learner, []).append(record)
    return learners, errors


def summarize(records):
    errors, occurrences = Counter(), Counter()
    for record in records:
        for question in record["q"]:
            trap = question["trap"]
            if trap is not None:
                occurrences[trap] += 1
                if question["ok"] is False:
                    errors[trap] += 1
    return errors, occurrences


def markdown(value):
    return re.sub(r"([\\`*_{}\[\]()#+.!|<>])", r"\\\1", str(value))


def write_outputs(learners, out, output_date, diagnostics=()):
    if not valid_date(output_date):
        raise ValueError("invalid output date")
    names = trap_names()
    all_records = [record for records in learners.values() for record in records]
    if not all_records:
        raise ValueError("no valid RTR1 receipts; no outputs written")
    lines = [f"# 误读档案 · {output_date}", "",
             f"有效回执：{len(all_records)} 份。坏行：{len(diagnostics)} 行。只统计手动交回的首次答案，不评价能力或学习效果。", "",
             "出现次数 = 首次选项带该编号的次数；不是训练机会数，不能据此计算答错率。每条有效编码计一次，不自动去重。", ""]
    for learner, records in learners.items():
        lines.extend([f"## {markdown(learner)}", "", "### 做了哪些课", ""])
        for record in records:
            answered = sum(q["pick"] is not None for q in record["q"])
            lines.append(f"- {markdown(record['lesson'])} · {record['d']} · {record['min']} 分钟 · {answered}/3 题已答 · 版本 {markdown(record['ver'])}")
        if not records:
            lines.append("没有有效回执。")
        errors, occurrences = summarize(records)
        lines.extend(["", "### 各误读的出错次数", "", "| 误读编号 | 名称 | 出错次数 | 出现次数 |", "|---|---|---:|---:|"])
        for trap in sorted(occurrences):
            lines.append(f"| {markdown(trap)} | {markdown(names.get(trap, '未登记中文名（语言项）'))} | {errors[trap]} | {occurrences[trap]} |")
        if not occurrences:
            lines.append("| — | 未记录选中带编号的误读项 | 0 | 0 |")
        lines.extend(["", "### 最常错的 3 类", ""])
        top = sorted(((trap, count) for trap, count in errors.items() if count), key=lambda item: (-item[1], item[0]))[:3]
        for trap, count in top:
            lines.append(f"- {markdown(trap)} · {markdown(names.get(trap, '未登记中文名（语言项）'))}：{count} 次")
        if not top:
            lines.append("没有记录到带误读编号的错误；未答题不计为答对。")
        unmapped = sum(q["ok"] is False and q["trap"] is None for record in records for q in record["q"])
        if unmapped:
            lines.append(f"\n另有 {unmapped} 次错误选项未附误读编号，未分配给任何误读类别。")
        lines.append("")
    errors, occurrences = summarize(all_records)
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    report = out / f"误读档案_{output_date}.md"
    summary = out / "traps_summary.csv"
    report.write_text("\n".join(lines), encoding="utf-8")
    with summary.open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(["trap_id", "error_count", "occurrence_count"])
        for trap in sorted(set(names) | set(occurrences)):
            writer.writerow([trap, errors[trap], occurrences[trap]])
    return report, summary


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path, help="UTF-8 text; separate students with ## headings")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    parser.add_argument("--date", default=date.today().isoformat(), dest="output_date")
    args = parser.parse_args(argv)
    if not valid_date(args.output_date):
        parser.error("--date must be a valid YYYY-MM-DD date")
    try:
        learners, errors = parse_receipts(args.input.read_text(encoding="utf-8-sig"))
        for error in errors:
            print(error, file=sys.stderr)
        files = write_outputs(learners, args.out, args.output_date, errors)
    except (OSError, ValueError) as error:
        print(f"receipts: {error}", file=sys.stderr)
        return 2
    print(f"Parsed {sum(map(len, learners.values()))} receipts; {len(errors)} bad lines.")
    for file in files:
        print(file)
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
