"""Read-only helpers for the research library (外资研报).

Ground rules (D-008, D-012 and the library's own AGENTS.md):
- never write inside the library folder, not even bytecode caches;
- never open rag_data/reports.db (it sits at the FAT32 size limit and part of it lives only in the WAL);
- anything that quotes report text goes to content/private/library/ (git-ignored);
- docs/library/ only gets counts and other aggregates.
These scripts are deterministic: no model or API is called.
"""
from __future__ import annotations

import json
import os
import re
import signal
import sys
from pathlib import Path

sys.dont_write_bytecode = True
os.environ.setdefault("PYTHONDONTWRITEBYTECODE", "1")

LIB_ROOT = Path(os.environ.get("RESEARCH_LIB", "/Volumes/NAMEZY/外资研报"))
REPO = Path(__file__).resolve().parents[2]
PRIVATE_DIR = REPO / "content" / "private" / "library"
DOCS_DIR = REPO / "docs" / "library"


def load_meta(years=("2025", "2026")):
    rows = []
    for y in years:
        p = LIB_ROOT / "output" / f"{y}_report_meta.jsonl"
        with p.open(encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line:
                    r = json.loads(line)
                    r["_year"] = y
                    rows.append(r)
    return rows


def pdf_path(row) -> Path:
    p = Path(row["filepath"])
    return p if p.is_absolute() else LIB_ROOT / p


class Timeout(Exception):
    pass


def _alarm(signum, frame):
    raise Timeout()


def page_texts(path, pages, timeout=25):
    """Text of the given page indexes (negative counts from the end). Returns (texts, page_count)."""
    import pypdf
    signal.signal(signal.SIGALRM, _alarm)
    signal.alarm(timeout)
    try:
        reader = pypdf.PdfReader(str(path))
        n = len(reader.pages)
        idx = sorted({(i if i >= 0 else n + i) for i in pages if -n <= i < n})
        out = []
        for i in idx:
            try:
                out.append(reader.pages[i].extract_text() or "")
            except Exception:
                out.append("")
        return out, n
    finally:
        signal.alarm(0)


CJK = re.compile(r"[一-鿿]")
LATIN = re.compile(r"[A-Za-z]")


def language(text: str) -> str:
    """en / zh / mixed / garbled / unreadable, from character counts only."""
    c = len(CJK.findall(text))
    latin = len(LATIN.findall(text))
    if c + latin < 200:
        return "unreadable"
    if latin > 500 and text.count(" ") / max(1, len(text)) < 0.04 and c < 50:
        return "garbled"
    zh_share = c / (c + latin / 5)
    if zh_share > 0.6:
        return "zh"
    if zh_share < 0.1:
        return "en"
    return "mixed"


def write_json(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
