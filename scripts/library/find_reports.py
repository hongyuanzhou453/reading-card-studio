#!/usr/bin/env python3
"""Query events v1 metadata read-only; no PDF, catalog or source DB access."""

import argparse
from contextlib import closing
from datetime import date, timedelta
import json
from pathlib import Path
import re
import sqlite3
import unicodedata

from build_events import DEFAULT_OUT, RUN_ROOT


def nonnegative(value):
    value = int(value)
    if not 0 <= value <= 36500:
        raise argparse.ArgumentTypeError("days must be between 0 and 36500")
    return value


def month(value):
    if not re.fullmatch(r"\d{4}-(?:0[1-9]|1[0-2])", value) or value.startswith("0000"):
        raise argparse.ArgumentTypeError("month must be YYYY-MM")
    return value


def parser():
    result = argparse.ArgumentParser(description=__doc__, epilog=(
        "month = inferred event month; previews use report month. days N = indexed members "
        "in [inferred date, inferred date+N], inclusive; does not discover more reports. "
        "window_candidate is unverified membership. --days cannot be used with previews."))
    selector = result.add_mutually_exclusive_group(required=True)
    selector.add_argument("--company", help="full stock code, ticker stem, or literal company-name substring")
    selector.add_argument("--macro", help="literal macro-theme/region substring, e.g. CPI or 美国 CPI")
    selector.add_argument("--event", help="exact event_id")
    result.add_argument("--kind", choices=("earnings", "macro", "preview"))
    result.add_argument("--month", type=month)
    result.add_argument("--preferred-only", action="store_true")
    result.add_argument("--days", type=nonnegative)
    result.add_argument("--json", action="store_true")
    result.add_argument("--db", type=Path, default=DEFAULT_OUT / "events.sqlite")
    return result


def query(args):
    path = args.db.resolve()
    if not (path == DEFAULT_OUT / "events.sqlite" or path.is_relative_to(RUN_ROOT)):
        raise ValueError("--db must be events_v1/events.sqlite or an E-029 test database")
    if not path.is_file():
        raise ValueError("events database missing; run python3 -B scripts/library/build_events.py")
    if args.days is not None and args.kind == "preview":
        raise ValueError("previews have no inferred event date; omit --days")
    if (args.company is not None and not args.company.strip()) or (args.macro is not None and not args.macro.strip()):
        raise ValueError("company/macro must not be empty")
    clauses, params = [], []
    if args.company:
        value = args.company.strip()
        clauses.append("macro_topic='' AND (upper(stock_code)=? OR upper(substr(stock_code,1,instr(stock_code||'.','.')-1))=? OR instr(lower(company_name),lower(?))>0)")
        params.extend((value.upper(), value.upper(), value))
    if args.macro:
        clauses.append("macro_topic<>'' AND (instr(lower(macro_topic),lower(?))>0 OR instr(lower(subject),lower(?))>0)")
        params.extend((args.macro.strip(), args.macro.strip()))
    if args.event:
        clauses.append("event_id=?")
        params.append(args.event)
    if args.kind:
        clauses.append("kind=?")
        params.append(args.kind)
    if args.month:
        clauses.append("substr(coalesce(event_date_inferred,window_start),1,7)=?")
        params.append(args.month)
    if args.days is not None:
        clauses.append("kind<>'preview'")
    events = []
    # Immutable avoids creating journals/SHM files. Builder closes the DB before
    # delivery; queries do not write or connect to any source-library database.
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro&immutable=1", uri=True)) as conn:
        conn.row_factory = sqlite3.Row
        for row in conn.execute("SELECT * FROM events WHERE " + " AND ".join(clauses) + " ORDER BY coalesce(event_date_inferred,window_start),event_id", params):
            event = dict(row)
            report_clauses, report_params = ["event_id=?"], [event["event_id"]]
            if args.preferred_only:
                report_clauses.append("d014_preferred_institution=1")
            if args.days is not None:
                anchor = date.fromisoformat(event["event_date_inferred"])
                try:
                    end = anchor + timedelta(days=args.days)
                except OverflowError as exc:
                    raise ValueError("days exceeds supported calendar range") from exc
                report_clauses.append("date>=? AND date<=?")
                report_params.extend((anchor.isoformat(), end.isoformat()))
            reports = []
            for r in conn.execute("SELECT * FROM event_reports WHERE " + " AND ".join(report_clauses) + " ORDER BY d014_preferred_institution DESC,date,broker,report_id", report_params):
                item = dict(r)
                item.pop("event_id")
                item["d014_preferred_institution"] = bool(item["d014_preferred_institution"])
                reports.append(item)
            if reports:
                event["reports"] = reports
                event["returned_reports_count"] = len(reports)
                event["returned_brokers_count"] = len({r["broker"] for r in reports} - {"unknown"})
                events.append(event)
    return {"schema": "events-query/v1", "filters": {k: getattr(args, k) for k in (
        "company", "macro", "event", "kind", "month", "preferred_only", "days")},
        "note": "事件日和成员关系仅由元数据推断；window_candidate 待核；days 只筛索引内成员。",
        "events_count": len(events), "events": events}


def width(value):
    return sum(2 if unicodedata.east_asian_width(c) in "WF" else 1 for c in value)


def table(rows):
    rows = [[str(v).replace("\n", " ").replace("\t", " ") for v in row] for row in rows]
    widths = [max(width(row[i]) for row in rows) for i in range(len(rows[0]))]
    return "\n".join(" | ".join(cell + " " * (widths[i] - width(cell)) for i, cell in enumerate(row)) for row in rows)


def main(argv=None):
    cli = parser()
    args = cli.parse_args(argv)
    try:
        result = query(args)
    except (ValueError, OSError, sqlite3.Error) as exc:
        cli.exit(1, f"find_reports: {exc}\n")
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return
    print(result["note"])
    if not result["events"]:
        print("未找到符合条件的索引成员。")
    for event in result["events"]:
        print(f"\n{event['event_id']} | {event['subject']} | {event['kind']} | "
              f"推断日 {event['event_date_inferred'] or '无（预览）'} | {event['confidence']} | "
              f"返回 {event['returned_reports_count']}/{event['reports_count']} 篇")
        rows = [["机构", "日期", "标题", "页数", "文字层/首页英文词数", "归入依据"]]
        for r in event["reports"]:
            rows.append([r["broker"], r["date"], r["topic"], r["pages"] if r["pages"] is not None else "unknown",
                         f"{r['text_layer']}/{r['first_page_en_words'] if r['first_page_en_words'] is not None else 'unknown'}",
                         r["match_basis"]])
        print(table(rows))


if __name__ == "__main__":
    main()
