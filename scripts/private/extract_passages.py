#!/usr/bin/env python3
"""Extract close_reading/v1 locations into a local, private passages build."""
from __future__ import annotations

import argparse
import errno
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
from datetime import datetime, timezone

sys.dont_write_bytecode = True
os.environ["PYTHONDONTWRITEBYTECODE"] = "1"

ROOT = Path(__file__).resolve().parents[2]
INPUT_DIR = ROOT / "content/private/close_reading"
BUILD_DIR = INPUT_DIR / "build"
VOLUME = Path("/Volumes/NAMEZY")
LIBRARY = VOLUME / "外资研报"
PROFILE = '(version 1)(allow default)(deny file-write* (subpath "/Volumes/NAMEZY"))'
SANDBOX_MARKER = "ENGLISH_PASSAGES_SANDBOXED"


class ExtractionError(Exception):
    """Only metadata-safe messages; never include anchors or extracted text."""


def collapse_whitespace(value: str) -> str:
    return " ".join(value.split())


def valid_id(value: object) -> bool:
    return isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,119}", value) is not None


def normalize_anchor(value: object, label: str) -> str:
    if not isinstance(value, str):
        raise ExtractionError(f"{label}: expected 1-8 words")
    anchor = collapse_whitespace(value)
    if not 1 <= len(anchor.split()) <= 8:
        raise ExtractionError(f"{label}: expected 1-8 words")
    return anchor


def find_anchor(page_text: str, anchor: str, label: str) -> int:
    # Lookahead counts overlapping occurrences too. Word boundaries avoid a match
    # inside a longer word; punctuation and case are otherwise matched literally.
    pattern = r"(?=((?<!\w)" + re.escape(anchor) + r"(?!\w)))"
    positions = [match.start(1) for match in re.finditer(pattern, page_text)]
    if len(positions) != 1:
        reason = "not found" if not positions else f"occurs {len(positions)} times"
        raise ExtractionError(f"{label}: {reason}")
    return positions[0]


def extract_passage(page_text: str, passage: dict) -> dict:
    label = f"{passage['id']} page={passage['page']}"
    page_text = collapse_whitespace(page_text)
    start = normalize_anchor(passage.get("start"), f"{label} start")
    end = normalize_anchor(passage.get("end"), f"{label} end")
    first = find_anchor(page_text, start, f"{label} start")
    last = find_anchor(page_text, end, f"{label} end")
    if last < first + len(start):
        raise ExtractionError(f"{label} end: must follow start without overlap")
    text = page_text[first:last + len(end)]
    return {
        "id": passage["id"],
        "page": passage["page"],
        "words": len(text.split()),
        "sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(),
        "text": text,
    }


def volume_is_readonly(probe: Path) -> bool:
    """Probe an existing regular source file without creating/truncating/writing."""
    if not probe.is_file() or not probe.resolve().is_relative_to(VOLUME):
        raise ExtractionError("cannot prove external volume write protection")
    try:
        fd = os.open(probe, os.O_WRONLY | os.O_NONBLOCK)
    except OSError as exc:
        if exc.errno in (errno.EPERM, errno.EACCES, errno.EROFS):
            return True
        raise ExtractionError("external volume write protection probe failed") from None
    else:
        os.close(fd)
        return False


def reexec_in_sandbox() -> None:
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", **{SANDBOX_MARKER: "1"})
    args = [
        "/usr/bin/sandbox-exec", "-p", PROFILE,
        sys.executable, "-B", str(Path(__file__).resolve()), *sys.argv[1:],
    ]
    try:
        # execve preserves CLI exit status and never runs extraction unsandboxed.
        os.execve(args[0], args, env)
    except OSError:
        raise ExtractionError("sandbox-exec unavailable; refusing extraction") from None


def ensure_volume_readonly(probe: Path) -> None:
    if volume_is_readonly(probe):
        return
    if os.environ.get(SANDBOX_MARKER) == "1":
        raise ExtractionError("external volume still writable; refusing extraction")
    reexec_in_sandbox()
    raise ExtractionError("sandbox restart did not occur; refusing extraction")


def run_tool(args: list[str], label: str) -> str:
    try:
        result = subprocess.run(
            args, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            encoding="utf-8", errors="strict", check=False,
            env=dict(os.environ, LC_ALL="C", PYTHONDONTWRITEBYTECODE="1"),
        )
    except (OSError, UnicodeError):
        raise ExtractionError(f"{label}: tool execution failed") from None
    if result.returncode:
        raise ExtractionError(f"{label}: tool exit={result.returncode}")
    return result.stdout


def tool_paths() -> tuple[str, str, str]:
    pdftotext = shutil.which("pdftotext")
    pdfinfo = shutil.which("pdfinfo")
    if not pdftotext or not pdfinfo:
        raise ExtractionError("pdftotext and pdfinfo must already be installed")
    # Poppler writes its version to stderr. Keep all raw output in memory.
    try:
        result = subprocess.run(
            [pdftotext, "-v"], capture_output=True, encoding="utf-8",
            env=dict(os.environ, LC_ALL="C", PYTHONDONTWRITEBYTECODE="1"),
        )
    except (OSError, UnicodeError):
        raise ExtractionError("pdftotext version check failed") from None
    match = re.search(r"pdftotext version ([0-9][A-Za-z0-9.+_-]*)", result.stdout + result.stderr)
    if result.returncode or not match:
        raise ExtractionError("pdftotext version check failed")
    return pdftotext, pdfinfo, match.group(1)


def read_lesson(path: Path) -> dict:
    try:
        lesson = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError, UnicodeError):
        raise ExtractionError("cannot read a valid lesson JSON") from None
    if not isinstance(lesson, dict) or lesson.get("schema") != "close_reading/v1":
        raise ExtractionError("expected close_reading/v1")
    if not valid_id(lesson.get("id")):
        raise ExtractionError("invalid lesson id")
    label = lesson["id"]
    report = lesson.get("report")
    if not isinstance(report, dict):
        raise ExtractionError(f"{label}: missing report")
    pdf_path = report.get("pdf_path")
    if not isinstance(pdf_path, str) or not Path(pdf_path).is_absolute():
        raise ExtractionError(f"{label}: pdf_path must be absolute")
    if not Path(pdf_path).resolve().is_relative_to(LIBRARY.resolve()):
        raise ExtractionError(f"{label}: PDF must be in the external research library")
    digest = report.get("pdf_sha256")
    if not isinstance(digest, str) or re.fullmatch(r"[0-9a-fA-F]{64}", digest) is None:
        raise ExtractionError(f"{label}: invalid pdf_sha256")
    page_count = report.get("page_count")
    if type(page_count) is not int or page_count < 1:
        raise ExtractionError(f"{label}: invalid page_count")
    passages = lesson.get("passages")
    if not isinstance(passages, list) or not passages:
        raise ExtractionError(f"{label}: passages must be a nonempty list")
    seen = set()
    for passage in passages:
        if not isinstance(passage, dict) or not isinstance(passage.get("id"), str):
            raise ExtractionError(f"{label}: invalid passage id")
        pid = passage["id"]
        if re.fullmatch(r"P[1-9][0-9]*", pid) is None or pid in seen:
            raise ExtractionError(f"{label}: invalid or duplicate passage id")
        seen.add(pid)
        page = passage.get("page")
        if type(page) is not int or not 1 <= page <= page_count:
            raise ExtractionError(f"{label} {pid}: page outside report")
        for key in ("start", "end"):
            normalize_anchor(passage.get(key), f"{label} {pid} page={page} {key}")
    return lesson


def file_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def build_lesson(lesson: dict, pdftotext: str, pdfinfo: str, version: str, timestamp: str) -> dict:
    label = lesson["id"]
    report = lesson["report"]
    pdf = Path(report["pdf_path"])
    if not pdf.is_file():
        raise ExtractionError(f"{label}: PDF missing")
    ensure_volume_readonly(pdf)
    before = pdf.stat()
    digest = file_sha256(pdf)
    if digest != report["pdf_sha256"].lower():
        raise ExtractionError(f"{label}: PDF sha256 mismatch")
    info = run_tool([pdfinfo, str(pdf)], f"{label} pdfinfo")
    match = re.search(r"^Pages:\s*(\d+)\s*$", info, re.MULTILINE)
    if not match or int(match.group(1)) != report["page_count"]:
        raise ExtractionError(f"{label}: PDF page_count mismatch")
    pages = {}
    passages = []
    for passage in lesson["passages"]:
        page = passage["page"]
        if page not in pages:
            pages[page] = run_tool(
                [pdftotext, "-layout", "-enc", "UTF-8", "-f", str(page), "-l", str(page), str(pdf), "-"],
                f"{label} page={page} pdftotext",
            )
        try:
            passages.append(extract_passage(pages[page], passage))
        except ExtractionError as exc:
            raise ExtractionError(f"{label} {exc}") from None
    after = pdf.stat()
    if (before.st_dev, before.st_ino, before.st_size, before.st_mtime_ns) != (
        after.st_dev, after.st_ino, after.st_size, after.st_mtime_ns
    ):
        raise ExtractionError(f"{label}: PDF changed during extraction")
    return {
        "schema": "close_reading_passages/v1",
        "id": label,
        "report": {"pdf_sha256": digest, "page_count": int(match.group(1))},
        "tool": {"name": "pdftotext", "version": version},
        "extracted_at": timestamp,
        "passages": passages,
    }


def write_build(build: dict) -> None:
    if not valid_id(build.get("id")):
        raise ExtractionError("invalid output id")
    if BUILD_DIR.resolve() != BUILD_DIR:
        raise ExtractionError("private build path must not contain symlinks")
    BUILD_DIR.mkdir(parents=True, exist_ok=True)
    target = BUILD_DIR / f"{build['id']}.passages.json"
    if target.is_symlink() or (target.exists() and not target.is_file()):
        raise ExtractionError("private output must be a regular file, not a symlink")
    data = (json.dumps(build, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    fd = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "wb") as output:
        metadata = os.fstat(output.fileno())
        if not stat.S_ISREG(metadata.st_mode) or metadata.st_nlink != 1:
            raise ExtractionError("private output must be a regular file without hardlinks")
        output.truncate(0)
        output.write(data)


def extraction_time(value: str | None) -> str:
    if value is None:
        dt = datetime.now(timezone.utc)
    else:
        try:
            dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            raise ExtractionError("fixed-time must be ISO 8601 with timezone") from None
        if dt.tzinfo is None or dt.utcoffset() is None:
            raise ExtractionError("fixed-time must include timezone")
    return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("files", nargs="*", type=Path, help="close_reading/v1 JSON files")
    parser.add_argument("--fixed-time", help="ISO 8601 timestamp with timezone")
    args = parser.parse_args(argv)
    try:
        timestamp = extraction_time(args.fixed_time)
        files = args.files or sorted(INPUT_DIR.glob("*.json"))
        if not files:
            raise ExtractionError("no close_reading/v1 input files")
        pdftotext, pdfinfo, version = tool_paths()
        for path in files:
            build = build_lesson(read_lesson(path), pdftotext, pdfinfo, version, timestamp)
            write_build(build)
            for passage in build["passages"]:
                print(json.dumps({key: passage[key] for key in ("id", "page", "words", "sha256")}, ensure_ascii=False))
    except ExtractionError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1
    except (OSError, ValueError, UnicodeError):
        # Exception payloads can contain input bytes or tool output. Never echo them.
        print("ERROR: extraction I/O or data failure", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
