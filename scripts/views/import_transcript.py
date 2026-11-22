#!/usr/bin/env python3
"""Import a transcript exported by another tool (百度网盘文稿/字幕, 飞书妙记, 剪映 …) as zhirun-transcript/v1.

    python3 -B scripts/views/import_transcript.py EXPORT_FILE --id ZR-META-01 --source baidu-netdisk
    python3 -B scripts/views/import_transcript.py EXPORT_FILE --id ZR-MU-01 --source baidu-netdisk --alt
    python3 -B scripts/views/import_transcript.py EXPORT_FILE --id ZR-META-01 --source baidu-netdisk --dry-run

Accepted files
  .srt / .vtt / .lrc  subtitle cues (start and end times)
  .txt / .md          lines that begin with a time, optionally after a speaker label, e.g.
                      "00:12:05 今天讲…", "[12:05] …", "发言人1 00:12:05" (text on the next lines)
  .docx               the same layout inside a Word file (read with the standard library)
  .json               zhirun-transcript/v1, a 百炼 result file, or a raw Gemini response

The export must be of the same recording as the manifest item: the script checks that the last
timestamp fits inside the audio, and check_transcripts.py checks coverage and speaking rate.
Files without any timestamps are refused (view rows need times). Writes the canonical
transcript (or transcripts/alt/ with --alt); never edits the export.
"""
from __future__ import annotations

import argparse
import difflib
import hashlib
import json
import re
import statistics
import sys
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

import tx_common as tx

TS = r"(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?"
CUE = re.compile(rf"^\s*{TS}\s*-->\s*{TS}")
SPEAKER = r"(?:发言人|说话人|讲者|主讲人|讲师|嘉宾|Speaker|SPEAKER|speaker)\s*[A-Za-z0-9一二三四五六七八九十]*"
LINE_TS = re.compile(rf"^\s*(?:{SPEAKER})?\s*[:：]?\s*[\[(（]?\s*{TS}\s*[\])）]?"
                     rf"(?:\s*(?:-|–|—|~|～|-->)\s*[\[(（]?\s*{TS}\s*[\])）]?)?\s*(?:{SPEAKER})?\s*[:：\-–—]?\s*(.*)$")
LRC = re.compile(r"^\s*\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\](.*)$")
SPEAKER_ONLY = re.compile(rf"^\s*(?:{SPEAKER})\s*[:：]?\s*$")


def to_ms(h, m, s, frac) -> int:
    ms = (int(h or 0) * 3600 + int(m) * 60 + int(s)) * 1000
    if frac:
        ms += int((frac + "00")[:3])
    return ms


def parse_cues(text: str) -> list[dict]:
    """SRT and WebVTT: a time line followed by text lines, blocks separated by blank lines."""
    out, cur = [], None
    for line in text.splitlines():
        m = CUE.match(line)
        if m:
            g = m.groups()
            cur = {"start_ms": to_ms(*g[0:4]), "end_ms": to_ms(*g[4:8]), "text": ""}
            out.append(cur)
            continue
        s = line.strip()
        if not s:
            cur = None
            continue
        if cur is not None:
            s = re.sub(r"</?[^>]+>", "", s)  # VTT voice/style tags
            cur["text"] += s if not cur["text"] else (" " + s if re.match(r"[A-Za-z0-9]", s) else s)
    return [c for c in out if c["text"].strip()]


def parse_lrc(text: str) -> list[dict]:
    out = []
    for line in text.splitlines():
        m = LRC.match(line)
        if m and m.group(4).strip():
            out.append({"start_ms": to_ms(0, m.group(1), m.group(2), m.group(3)), "end_ms": None,
                        "text": m.group(4).strip()})
    return out


def parse_lines(lines: list[str]) -> tuple[list[dict], int]:
    """Lines that start with a timestamp open a segment; other lines continue it."""
    out, cur, preamble = [], None, 0
    for raw in lines:
        line = raw.strip()
        if not line:
            continue
        if SPEAKER_ONLY.match(line):
            continue
        m = LINE_TS.match(line)
        if m:
            g = m.groups()
            end = to_ms(*g[4:8]) if g[5] is not None else None
            cur = {"start_ms": to_ms(*g[0:4]), "end_ms": end, "text": g[8].strip()}
            out.append(cur)
        elif cur is not None:
            cur["text"] = (cur["text"] + line) if cur["text"] else line
        else:
            preamble += 1
    return [c for c in out if c["text"].strip()], preamble


def docx_lines(path: Path) -> list[str]:
    ns = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
    with zipfile.ZipFile(path) as z:
        root = ET.fromstring(z.read("word/document.xml"))
    lines = []
    for p in root.iter(f"{{{ns['w']}}}p"):
        buf = []
        for el in p.iter():
            tag = el.tag.rsplit("}", 1)[-1]
            if tag == "t" and el.text:
                buf.append(el.text)
            elif tag == "tab":
                buf.append(" ")
            elif tag in ("br", "cr"):
                buf.append("\n")
        lines += "".join(buf).split("\n")
    return lines


def parse_json(doc: dict) -> tuple[list[dict], str]:
    if doc.get("schema") == tx.SCHEMA:
        return [dict(s) for s in doc["sentences"]], "zhirun-transcript"
    if "transcripts" in doc:
        from transcribe_dashscope import parse_result
        return parse_result(doc), "dashscope-result"
    if "candidates" in doc:
        from transcribe_gemini import parse_transcribe
        return parse_transcribe(doc), "gemini-response"
    raise ValueError("unknown JSON layout (expected zhirun-transcript/v1, a 百炼 result or a Gemini response)")


def read_export(path: Path) -> tuple[list[dict], str, list[str]]:
    notes = []
    ext = path.suffix.lower()
    if ext == ".docx":
        segs, pre = parse_lines(docx_lines(path))
        fmt = "docx"
    elif ext == ".json":
        segs, fmt = parse_json(json.loads(path.read_text(encoding="utf-8")))
        pre = 0
    else:
        text = path.read_text(encoding="utf-8-sig", errors="replace")
        if ext in (".srt", ".vtt") or CUE.search(text):
            segs, fmt, pre = parse_cues(text), "srt" if ext != ".vtt" else "vtt", 0
        elif ext == ".lrc":
            segs, fmt, pre = parse_lrc(text), "lrc", 0
        else:
            segs, pre = parse_lines(text.splitlines())
            fmt = "text"
    if pre:
        notes.append(f"{pre} line(s) before the first timestamp were ignored (title or header?)")
    return segs, fmt, notes


NAME_NOISE = re.compile(r"[\s_\-—–()（）\[\]【】#《》,，。.!！?？:：、]|文稿|字幕|转写|逐字稿|transcript|subtitles?|"
                        r"\.(mp4|mp3|m4a|mov)$|xwt111", re.I)


def match_id(manifest: dict, file_name: str) -> str:
    """Find the manifest item whose title or audio file name matches an export's file name."""
    stem = Path(file_name).name
    for ext in (".docx", ".txt", ".srt", ".vtt", ".lrc", ".md", ".json"):
        if stem.lower().endswith(ext):
            stem = stem[: -len(ext)]
    key = NAME_NOISE.sub("", stem.lower())
    scores: dict[str, float] = {}
    for i in manifest["items"]:
        if i["priority"] == "SKIP":
            continue
        for cand in (i.get("title_zh") or "", Path(i["audio_rel"]).stem):
            ck = NAME_NOISE.sub("", cand.lower())
            if not ck or not key:
                continue
            r = difflib.SequenceMatcher(None, key, ck, autojunk=False).ratio()
            if len(key) >= 8 and (key in ck or ck in key):
                r = max(r, 0.95)
            scores[i["id"]] = max(scores.get(i["id"], 0), r)
    ranked = sorted(scores.items(), key=lambda kv: -kv[1])
    if not ranked or ranked[0][1] < 0.8 or (len(ranked) > 1 and ranked[1][1] > ranked[0][1] - 0.05):
        top = ", ".join(f"{k} {v:.2f}" for k, v in ranked[:3])
        sys.exit(f"cannot tell which lecture {file_name!r} is (best: {top}); pass --id explicitly")
    return ranked[0][0]


def finish(segs: list[dict], duration_ms: int, offset_ms: int) -> list[dict]:
    """Apply the offset, sort, fill missing end times (next start, or reading speed for the last)."""
    for s in segs:
        s["start_ms"] += offset_ms
        if s.get("end_ms") is not None:
            s["end_ms"] += offset_ms
    segs.sort(key=lambda s: s["start_ms"])
    for k, s in enumerate(segs):
        if s.get("end_ms") is None or s["end_ms"] <= s["start_ms"]:
            if k + 1 < len(segs):
                s["end_ms"] = max(s["start_ms"] + 1, segs[k + 1]["start_ms"])
            else:
                guess = s["start_ms"] + max(2000, len(s["text"]) * 250)
                s["end_ms"] = min(guess, duration_ms) if duration_ms > s["start_ms"] else guess
    return tx.renumber([s for s in segs if s["text"].strip()])


def main() -> int:
    tx.require_repo_root()
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("file")
    ap.add_argument("--id", required=True, help="manifest id such as ZR-META-01, or auto (match the file name)")
    ap.add_argument("--source", required=True, help="tool slug, e.g. baidu-netdisk, feishu-minutes, jianying")
    ap.add_argument("--offset-s", type=float, default=0.0, help="add this many seconds to every timestamp")
    ap.add_argument("--alt", action="store_true")
    ap.add_argument("--out-dir", default=None)
    ap.add_argument("--redo", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    tx.use_out_dir(a.out_dir)
    src = Path(a.file)
    if not src.exists():
        sys.exit(f"export not found: {src}")
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{1,30}", a.source):
        sys.exit("--source must be a short lower-case slug such as baidu-netdisk")
    manifest = tx.load_manifest()
    if a.id == "auto":
        a.id = match_id(manifest, src.name)
        print(f"matched {src.name} -> {a.id}")
    item = {i["id"]: i for i in manifest["items"]}.get(a.id)
    if not item:
        sys.exit(f"unknown id {a.id}")
    dur_ms = int((item["duration_s"] or 0) * 1000)
    segs, fmt, notes = read_export(src)
    if not segs:
        sys.exit("no timed text found: export with timestamps (字幕 SRT, or 文稿 with times) and try again")
    sents = finish(segs, dur_ms, int(a.offset_s * 1000))
    if dur_ms and sents[-1]["start_ms"] > dur_ms + 3000:
        sys.exit(f"last timestamp {sents[-1]['start_ms'] / 1000:.0f}s is after the end of {a.id} "
                 f"({dur_ms / 1000:.0f}s): wrong recording or offset")
    lens = [(s["end_ms"] - s["start_ms"]) / 1000 for s in sents]
    med = statistics.median(lens)
    tag = f"import:{a.source}"
    dst = tx.output_path(a.id, tag, a.alt, a.out_dir)
    print(f"{src.name}: {fmt}, {len(sents)} segments, median {med:.1f}s, "
          f"{sents[0]['start_ms'] / 1000:.0f}-{sents[-1]['end_ms'] / 1000:.0f}s of {dur_ms / 1000:.0f}s -> {dst}")
    for n in notes:
        print("   note:", n)
    if a.dry_run:
        for s in sents[:3]:
            print("  ", s)
        return 0
    if dst.exists() and not a.redo:
        sys.exit(f"{dst} exists (use --redo, or --alt for a comparison copy)")
    out = tx.base_record(item, tag)
    out.update({
        "engine": {"provider": a.source, "engine": "import", "format": fmt},
        "timing": "segment" if med <= 15 else "paragraph",
        "hotwords": None,
        "window": None,
        "source": {"file_name": src.name, "sha256": hashlib.sha256(src.read_bytes()).hexdigest(),
                   "format": fmt, "offset_s": a.offset_s, "fingerprint_basis": "asserted by --id"},
        "created_at": tx.now_iso(),
        "runtime_s": 0,
        "text_chars": sum(len(x["text"]) for x in sents),
        "sentences": sents,
    })
    tx.write_json(dst, out)
    tx.append_log({"id": a.id, "engine": tag, "started": out["created_at"], "ok": True, "out": str(dst),
                   "sentences": len(sents), "format": fmt})
    nxt = str(dst) if a.out_dir else ("--alt" if a.alt else a.id)
    print(f"ok. Next: python3 -B scripts/views/check_transcripts.py {nxt}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
