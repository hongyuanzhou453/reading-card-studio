#!/usr/bin/env python3
"""Shared pieces for cloud transcription and transcript import (智润 lectures -> zhirun-transcript/v1).

Used by transcribe_gemini.py, transcribe_dashscope.py and import_transcript.py. Standard library
only (plus ffmpeg on PATH), so the scripts run with the system python3 on the Mac without a
virtualenv. Run every script from the English repo root.
"""
from __future__ import annotations

import datetime as dt
import json
import os
import re
import shutil
import ssl
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

from asr_batch import BASE_HOTWORDS, ENTITY_HOTWORDS, ENTITY_ORDER  # noqa: F401  (shared lists)
from asr_batch import MODEL_TAGS as FUNASR_TAGS
from build_manifest import fingerprint
from zh_norm import plain

MANIFEST = Path("content/private/views/manifest.json")
TX_DIR = Path("content/private/views/transcripts")
ALT_DIR = TX_DIR / "alt"
LOG = Path("content/private/views/asr_log.jsonl")
WORK = Path("tmp/views")
SCHEMA = "zhirun-transcript/v1"
CLOUD_PREFIXES = ("gemini:", "dashscope:", "import:")
END_PUNCT = set("。！？!?；;…")
SOFT_PUNCT = set("，,、：:")
ATTACH_PUNCT = set("，。、？！：；,.?!:;…")


# ---------------------------------------------------------------- manifest and selection

def require_repo_root() -> None:
    if not Path("content/private/views").is_dir():
        sys.exit("run this from the English repo root (content/private/views/ not found)")


def load_manifest() -> dict:
    if not MANIFEST.exists():
        sys.exit(f"manifest not found: {MANIFEST} (run scripts/views/build_manifest.py first)")
    return json.loads(MANIFEST.read_text(encoding="utf-8"))


def accepted_tag(tag: str | None) -> bool:
    return bool(tag) and (tag in FUNASR_TAGS or tag.startswith(CLOUD_PREFIXES))


def canonical_path(item_id: str) -> Path:
    return TX_DIR / f"{item_id}.json"


def alt_path(item_id: str, tag: str) -> Path:
    slug = re.sub(r"[^A-Za-z0-9.]+", "-", tag).strip("-")
    return ALT_DIR / f"{item_id}.{slug}.json"


def is_done(item: dict) -> bool:
    """A finished, complete transcript of this exact audio exists in the canonical folder."""
    p = canonical_path(item["id"])
    if not p.exists():
        return False
    try:
        t = json.loads(p.read_text(encoding="utf-8"))
    except Exception:
        return False
    return (t.get("fingerprint") == item["fingerprint"] and accepted_tag(t.get("model_tag"))
            and bool(t.get("sentences")) and not t.get("window"))


def select(manifest: dict, ids: str, priority: str, limit: int, redo: bool) -> list[dict]:
    items = [i for i in manifest["items"] if i["priority"] != "SKIP"]
    if ids:
        want = [x.strip() for x in ids.split(",") if x.strip()]
        by_id = {i["id"]: i for i in manifest["items"]}
        missing = [w for w in want if w not in by_id]
        if missing:
            sys.exit(f"unknown ids: {missing}")
        items = [by_id[w] for w in want]
    else:
        order = {"P1": 0, "P2": 1, "P3": 2}
        allowed = {p.strip() for p in priority.split(",")}
        rank = {e: k for k, e in enumerate(ENTITY_ORDER)}
        items = [i for i in items if i["priority"] in allowed]
        items.sort(key=lambda i: (order.get(i["priority"], 9), rank.get(i["entity"], 99), i["id"]))
        if not redo:
            items = [i for i in items if not is_done(i)]
    return items[:limit] if limit else items


def status() -> None:
    manifest = load_manifest()
    rows = [i for i in manifest["items"] if i["priority"] != "SKIP"]
    engines: dict[str, int] = {}
    for i in rows:
        if is_done(i):
            tag = json.loads(canonical_path(i["id"]).read_text(encoding="utf-8"))["model_tag"]
            engines[tag.split(":")[0]] = engines.get(tag.split(":")[0], 0) + 1
    for p in ("P1", "P2", "P3"):
        group = [i for i in rows if i["priority"] == p]
        done = [i for i in group if is_done(i)]
        hours = sum(i["duration_s"] or 0 for i in group if not is_done(i)) / 3600
        print(f"{p}: {len(done)}/{len(group)} done, {hours:.1f} h of audio pending")
    print("done by engine:", json.dumps(engines, ensure_ascii=False))
    nxt = select(manifest, "", "P1,P2,P3", 5, False)
    print("next:", ", ".join(i["id"] for i in nxt) if nxt else "nothing pending")


def zhirun_root(manifest: dict, override: str | None) -> Path:
    return Path(override or os.environ.get("ZHIRUN_ROOT") or manifest["zhirun_root"])


def audio_source(root: Path, item: dict, verify: bool = True) -> Path:
    src = root / item["audio_rel"]
    if not src.exists():
        raise FileNotFoundError(f"audio not found: {src}")
    if verify and fingerprint(src) != item["fingerprint"]:
        raise RuntimeError(f"{item['id']}: audio fingerprint differs from the manifest (file changed?)")
    return src


def hotwords(item: dict) -> list[str]:
    words = (ENTITY_HOTWORDS.get(item["entity"], "") + " " + BASE_HOTWORDS).split()
    seen, out = set(), []
    for w in words:
        if w not in seen:
            seen.add(w)
            out.append(w)
    return out


# ---------------------------------------------------------------- audio

def ffmpeg() -> str:
    for c in (shutil.which("ffmpeg"), "/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg"):
        if c and Path(c).exists():
            return c
    sys.exit("ffmpeg not found (brew install ffmpeg)")


def extract(src: Path, dst: Path, start_s: float | None = None, dur_s: float | None = None,
            bitrate: str = "48k") -> Path:
    """Mono 16 kHz MP3 of the whole file or of one span. Small enough to upload quickly."""
    cmd = [ffmpeg(), "-nostdin", "-loglevel", "error", "-y"]
    if start_s:
        cmd += ["-ss", f"{start_s:.3f}"]
    cmd += ["-i", str(src)]
    if dur_s:
        cmd += ["-t", f"{dur_s:.3f}"]
    cmd += ["-vn", "-ac", "1", "-ar", "16000", "-c:a", "libmp3lame", "-b:a", bitrate, str(dst)]
    dst.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(cmd, check=True)
    return dst


def silences(src: Path, noise: str = "-35dB", min_d: float = 0.4) -> list[tuple[float, float]]:
    """(start, end) of pauses in seconds, from ffmpeg silencedetect over the whole file."""
    p = subprocess.run([ffmpeg(), "-nostdin", "-hide_banner", "-i", str(src), "-vn", "-af",
                        f"silencedetect=noise={noise}:d={min_d}", "-f", "null", "-"],
                       capture_output=True, text=True, check=True)
    out, start = [], None
    for line in p.stderr.splitlines():
        m = re.search(r"silence_start: (-?[\d.]+)", line)
        if m:
            start = max(0.0, float(m.group(1)))
            continue
        m = re.search(r"silence_end: ([\d.]+)", line)
        if m and start is not None:
            out.append((start, float(m.group(1))))
            start = None
    return out


def plan_chunks(t0: float, t1: float, chunk_s: float, pauses: list[tuple[float, float]],
                search_s: float = 45.0, min_last_s: float | None = None) -> list[tuple[float, float]]:
    """Cut [t0, t1] into spans of about chunk_s, cutting in the middle of a nearby pause.

    Each cut is the pause midpoint closest to the target (ties: the longer pause). Without a
    pause within search_s the cut falls on the target itself. A tail shorter than a quarter of
    chunk_s is merged into the previous span.
    """
    if min_last_s is None:
        min_last_s = chunk_s / 4
    cuts = [t0]
    target = t0 + chunk_s
    while target < t1 - min_last_s:
        best = None
        for s, e in pauses:
            mid = (s + e) / 2
            if abs(mid - target) <= search_s and mid > cuts[-1] + chunk_s / 2 and mid < t1 - 1:
                key = (round(abs(mid - target), 1), -(e - s))
                if best is None or key < best[0]:
                    best = (key, mid)
        cut = best[1] if best else target
        cuts.append(round(cut, 3))
        target = cut + chunk_s
    cuts.append(t1)
    return list(zip(cuts[:-1], cuts[1:]))


# ---------------------------------------------------------------- words -> sentences

def join_tokens(tokens: list[str]) -> str:
    out = ""
    for t in tokens:
        t = t.strip()
        if not t:
            continue
        if out and re.search(r"[A-Za-z0-9%]$", out) and re.match(r"[A-Za-z0-9$]", t):
            out += " "
        out += t
    return out


def attach_punct(words: list[dict], full_text: str) -> list[dict]:
    """Copy punctuation that follows each word in the plain transcript text onto the word.

    Walks the text character by character, so a word is found even when the text has
    punctuation or spaces inside it; punctuation inside a word is dropped, punctuation right
    after it is attached (at most two marks). Words that cannot be found keep their text.
    """
    if not full_text:
        return words
    p, n_text = 0, len(full_text)
    skip = ATTACH_PUNCT | {" "}
    for w in words:
        n = w["text"].strip()
        if not n:
            continue
        q = full_text.find(n[0], p, p + 40)
        if q < 0:
            continue
        ok = True
        for ch in n:
            while q < n_text and full_text[q] != ch and full_text[q] in skip:
                q += 1
            if q < n_text and full_text[q] == ch:
                q += 1
            else:
                ok = False
                break
        if not ok:
            continue
        p = q
        tail = ""
        while p < n_text and full_text[p] in skip:
            if full_text[p] != " ":
                tail += full_text[p]
            p += 1
        tail = tail[:2]
        if tail and n[-1] not in ATTACH_PUNCT:
            w["text"] = n + tail
    return words


def words_to_sentences(words: list[dict], max_chars: int = 50, gap_ms: int = 800) -> list[dict]:
    """Group timed words into sentences.

    A sentence ends at sentence-final punctuation, at a pause longer than gap_ms, at a comma
    once it has max_chars characters, or unconditionally at 1.6 x max_chars.
    """
    out, cur = [], []

    def flush() -> None:
        if cur:
            text = join_tokens([w["text"] for w in cur])
            if text:
                out.append({"start_ms": cur[0]["start_ms"], "end_ms": max(cur[-1]["end_ms"], cur[0]["start_ms"] + 1),
                            "text": text})
        cur.clear()

    for w in words:
        if cur and w["start_ms"] - cur[-1]["end_ms"] > gap_ms:
            flush()
        cur.append(w)
        last = w["text"].strip()[-1:] if w["text"].strip() else ""
        size = len(plain(join_tokens([x["text"] for x in cur])))
        if last in END_PUNCT or (size >= max_chars and last in SOFT_PUNCT) or size >= int(max_chars * 1.6):
            flush()
    flush()
    for k, s in enumerate(out):
        s["i"] = k
    return [{"i": s["i"], "start_ms": s["start_ms"], "end_ms": s["end_ms"], "text": s["text"]} for s in out]


def renumber(sentences: list[dict]) -> list[dict]:
    sentences.sort(key=lambda s: (s["start_ms"], s["end_ms"]))
    return [{"i": k, "start_ms": int(s["start_ms"]), "end_ms": int(s["end_ms"]), "text": s["text"]}
            for k, s in enumerate(sentences)]


# ---------------------------------------------------------------- output

def now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


def write_json(path: Path, obj: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def use_out_dir(out_dir: str | None) -> None:
    """Verification runs (--out-dir) keep their log next to their output, not in the shared log."""
    global LOG
    if out_dir:
        LOG = Path(out_dir) / "asr_log.jsonl"


def append_log(rec: dict) -> None:
    LOG.parent.mkdir(parents=True, exist_ok=True)
    with LOG.open("a", encoding="utf-8") as f:
        f.write(json.dumps(rec, ensure_ascii=False) + "\n")


def output_path(item_id: str, tag: str, alt: bool, out_dir: str | None) -> Path:
    if out_dir:
        return Path(out_dir) / f"{item_id}.json"
    return alt_path(item_id, tag) if alt else canonical_path(item_id)


def base_record(item: dict, tag: str) -> dict:
    return {"schema": SCHEMA, "id": item["id"], "audio_rel": item["audio_rel"],
            "fingerprint": item["fingerprint"], "duration_s": item["duration_s"], "model_tag": tag}


# ---------------------------------------------------------------- HTTP (keys never printed)

RETRY_CODES = {408, 429, 500, 502, 503, 504}


def ssl_context() -> ssl.SSLContext:
    if os.environ.get("SSL_CERT_FILE"):
        return ssl.create_default_context(cafile=os.environ["SSL_CERT_FILE"])
    try:
        import certifi  # type: ignore
        return ssl.create_default_context(cafile=certifi.where())
    except Exception:
        return ssl.create_default_context()


def api_key(*names: str) -> str | None:
    for n in names:
        v = os.environ.get(n, "").strip()
        if v:
            return v
    return None


def http(method: str, url: str, *, headers: dict | None = None, data: bytes | None = None,
         timeout: float = 300, retries: int = 4, raw: bool = False):
    """Return (status, headers, body). body is parsed JSON unless raw=True. Retries 429/5xx."""
    ctx = ssl_context()
    for k in range(retries + 1):
        req = urllib.request.Request(url, data=data, method=method, headers=headers or {})
        try:
            with urllib.request.urlopen(req, timeout=timeout, context=ctx) as r:
                body = r.read()
                if raw:
                    return r.status, dict(r.headers), body
                return r.status, dict(r.headers), (json.loads(body) if body else {})
        except urllib.error.HTTPError as e:
            msg = e.read()[:1500].decode("utf-8", "replace")
            if e.code in RETRY_CODES and k < retries:
                time.sleep(min(90, 5 * 2 ** k))
                continue
            raise RuntimeError(f"HTTP {e.code} on {method} {url.split('?')[0]}: {msg}") from None
        except (urllib.error.URLError, TimeoutError, ConnectionError, ssl.SSLError) as e:
            if k < retries:
                time.sleep(min(90, 5 * 2 ** k))
                continue
            hint = " (TLS: set SSL_CERT_FILE or pip install certifi)" if "CERTIFICATE" in str(e).upper() else ""
            raise RuntimeError(f"network error on {method} {url.split('?')[0]}: {e}{hint}") from None
    raise RuntimeError("unreachable")
