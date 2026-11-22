#!/usr/bin/env python3
"""Transcribe 智润 lecture audio listed in the manifest (resumable, one file at a time).

Local FunASR. Since D-024 (2026-10-28) this is not run on the user's Mac: lecture transcription
goes to cloud models (transcribe_gemini.py, task card G-019). Claude keeps this script for gold
transcripts and spot checks in its cloud workspace.

Run from the English repo root, inside the ASR virtualenv (see scripts/views/README.md):

    python3 -B scripts/views/asr_batch.py --priority P1            # all pending P1 items
    python3 -B scripts/views/asr_batch.py --ids ZR-META-01,ZR-META-02
    python3 -B scripts/views/asr_batch.py --priority P1 --limit 3  # stop after 3 files
    python3 -B scripts/views/asr_batch.py --status                 # what is done / pending

Writes content/private/views/transcripts/<id>.json (zhirun-transcript/v1) and appends one
line per file to content/private/views/asr_log.jsonl. A finished transcript is never
recomputed unless --redo is given. The 智润 folder is only read.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

MANIFEST = Path("content/private/views/manifest.json")
OUT_DIR = Path("content/private/views/transcripts")
LOG = Path("content/private/views/asr_log.jsonl")
SCHEMA = "zhirun-transcript/v1"
# Default punctuation model is the small one: same recognised text, peak memory about 3.5 GB
# instead of about 5.4 GB with ct-punc (measured on the ZR-MU-01 pilot, Claude C-015).
PUNC_CHOICES = ("ct-punc-c", "ct-punc")
MODEL = {"asr": "paraformer-zh", "vad": "fsmn-vad", "punc": "ct-punc-c"}
MODEL_TAGS = {f"funasr:paraformer-zh+fsmn-vad+{p}" for p in PUNC_CHOICES}


def model_tag() -> str:
    return f"funasr:{MODEL['asr']}+{MODEL['vad']}+{MODEL['punc']}"

BASE_HOTWORDS = ("买方 卖方 估值 市盈率 毛利率 自由现金流 资本开支 现金流 指引 财报 同比 环比 "
                 "护城河 专家访谈 管理层 周期 二阶导 预期 目标价 DCF EPS")
ENTITY_HOTWORDS = {
    "MU": "美光 海力士 三星 HBM DRAM NAND 长协 LTA CoWoS 台积电 英伟达 良率 晶圆 硅通孔 先进封装 合约价 现货价 KV Cache SSD 闪迪 铠侠 长鑫 存储",
    "META": "Meta 扎克伯格 Facebook Instagram WhatsApp Reels Llama Muse Alexandr Wang 超级智能 广告 推荐算法 Capex 智能眼镜",
    "MSFT": "微软 Azure Copilot OpenAI GitHub 纳德拉 云服务 推理 算力 订阅 Office 安全业务",
    "GOOGL": "谷歌 Alphabet 搜索 YouTube Gemini TPU 云服务 李录 广告 反垄断 Waymo",
    "LULU": "Lululemon 露露乐蒙 同店 客流 Leggings Under Armour Alo Vuori Nike 库存 折扣 创始人 激进投资者",
    "INTC": "英特尔 代工 18A 制程 晶圆厂 台积电 AMD 陈立武 补贴",
    "TSM": "台积电 CoWoS 先进制程 N3 N2 晶圆 代工 英伟达 苹果 资本开支",
    "NVDA": "英伟达 GPU CUDA 数据中心 Blackwell 黄仁勋 网络 推理",
    "ORCL": "甲骨文 Oracle OCI RPO 剩余履约 数据中心 OpenAI 资本开支",
    "NOW": "ServiceNow 工作流 智能体 SaaS 订阅 席位",
    "ADBE": "Adobe 奥多比 Firefly Photoshop 创意 生成式 Canva Figma 订阅",
    "PYPL": "PayPal 贝宝 Venmo Braintree 支付 品牌结账 电商",
    "ONON": "昂跑 On 跑鞋 耐克 Hoka 渠道 DTC",
    "ALAB": "Astera ALAB PCIe CXL Retimer 交换芯片 互联",
    "UNH": "联合健康 UnitedHealth Optum 医保 Medicare Advantage 医疗成本 巴菲特",
    "STZ": "星座品牌 科罗娜 Modelo 啤酒 大麻 减值",
    "DPZ": "达美乐 披萨 加盟 单店 巴菲特",
    "EL": "雅诗兰黛 免税 代购 海南 中国市场 库存",
    "TSLA": "特斯拉 FSD 自动驾驶 Robotaxi 马斯克 储能",
    "AI": "人工智能 大模型 GPU 推理 训练 智能体 算力 数据中心",
    "MKT": "美股 纳斯达克 标普 关税 降息 美联储 泡沫 消费",
}


# P1 order: Meta first (Z-004 trial), then the companies with the most bank reports in the library
ENTITY_ORDER = ["MU", "META", "MSFT", "GOOGL", "NVDA", "TSM", "INTC", "ORCL", "LULU", "ADBE", "NOW", "TSLA", "AI", "MKT"]


def load_manifest() -> dict:
    if not MANIFEST.exists():
        sys.exit(f"manifest not found: {MANIFEST} (run scripts/views/build_manifest.py first)")
    return json.loads(MANIFEST.read_text(encoding="utf-8"))


def transcript_path(item_id: str) -> Path:
    return OUT_DIR / f"{item_id}.json"


def set_out_dir(path: str | None) -> None:
    """Verification runs write elsewhere so they never replace a checked transcript."""
    global OUT_DIR, LOG
    if path:
        OUT_DIR = Path(path)
        LOG = OUT_DIR / "asr_log.jsonl"


def is_done(item: dict) -> bool:
    p = transcript_path(item["id"])
    if not p.exists():
        return False
    try:
        t = json.loads(p.read_text(encoding="utf-8"))
    except Exception:
        return False
    return t.get("fingerprint") == item["fingerprint"] and t.get("model_tag") in MODEL_TAGS and bool(t.get("sentences"))


def select(manifest: dict, a: argparse.Namespace) -> list[dict]:
    items = [i for i in manifest["items"] if i["priority"] != "SKIP"]
    if a.ids:
        want = [x.strip() for x in a.ids.split(",") if x.strip()]
        by_id = {i["id"]: i for i in items}
        missing = [w for w in want if w not in by_id]
        if missing:
            sys.exit(f"unknown ids: {missing}")
        items = [by_id[w] for w in want]
    else:
        order = {"P1": 0, "P2": 1, "P3": 2}
        allowed = {p.strip() for p in a.priority.split(",")}
        items = [i for i in items if i["priority"] in allowed]
        rank = {e: k for k, e in enumerate(ENTITY_ORDER)}
        items.sort(key=lambda i: (order.get(i["priority"], 9), rank.get(i["entity"], 99), i["id"]))
    if not a.redo:
        items = [i for i in items if not is_done(i)]
    return items[: a.limit] if a.limit else items


def status(manifest: dict) -> None:
    rows = [i for i in manifest["items"] if i["priority"] != "SKIP"]
    for p in ("P1", "P2", "P3"):
        group = [i for i in rows if i["priority"] == p]
        done = [i for i in group if is_done(i)]
        hours = sum(i["duration_s"] or 0 for i in group if not is_done(i)) / 3600
        print(f"{p}: {len(done)}/{len(group)} done, {hours:.1f} h of audio pending")
    rank = {e: k for k, e in enumerate(ENTITY_ORDER)}
    order = {"P1": 0, "P2": 1, "P3": 2}
    pending = [i["id"] for i in sorted(rows, key=lambda i: (order.get(i["priority"], 9), rank.get(i["entity"], 99), i["id"]))
               if not is_done(i)]
    print("next:", ", ".join(pending[:5]) if pending else "nothing pending")


def to_wav(src: Path, dst: Path) -> None:
    exe = shutil.which("ffmpeg") or "/opt/homebrew/bin/ffmpeg"
    subprocess.run([exe, "-nostdin", "-loglevel", "error", "-y", "-i", str(src), "-vn", "-ac", "1",
                    "-ar", "16000", "-c:a", "pcm_s16le", str(dst)], check=True)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--priority", default="P1", help="comma list of P1,P2,P3 (ignored with --ids)")
    ap.add_argument("--ids", default="", help="comma list of manifest ids")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--ncpu", type=int, default=2, help="CPU threads for the model (keep it low on a laptop)")
    ap.add_argument("--zhirun-root", default=None, help="override manifest zhirun_root (e.g. new drive path)")
    ap.add_argument("--redo", action="store_true")
    ap.add_argument("--status", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--out-dir", default=None, help="write transcripts here instead (verification runs)")
    ap.add_argument("--punc", default="ct-punc-c", choices=PUNC_CHOICES,
                    help="punctuation model: ct-punc-c (default, lighter) or ct-punc (larger, ~2 GB more memory)")
    a = ap.parse_args()
    set_out_dir(a.out_dir)
    MODEL["punc"] = a.punc

    manifest = load_manifest()
    if a.status:
        status(manifest)
        return 0
    root = Path(a.zhirun_root or os.environ.get("ZHIRUN_ROOT") or manifest["zhirun_root"])
    todo = select(manifest, a)
    print(f"{len(todo)} file(s) to transcribe; 智润 root: {root}")
    if a.dry_run or not todo:
        for i in todo:
            print(" ", i["id"], f"{(i['duration_s'] or 0)/60:.1f} min", i["audio_rel"][:60])
        return 0
    if not root.exists():
        print(f"智润 folder not found: {root}", file=sys.stderr)
        return 2

    os.environ.setdefault("OMP_NUM_THREADS", str(a.ncpu))
    import funasr  # noqa: E402  (imported late so --status/--dry-run work without the venv)
    from funasr import AutoModel  # noqa: E402

    t_load = time.time()
    model = AutoModel(model=MODEL["asr"], vad_model=MODEL["vad"], punc_model=MODEL["punc"],
                      disable_update=True, ncpu=a.ncpu, log_level="ERROR")
    print(f"model loaded in {time.time() - t_load:.0f}s")
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    failures = 0
    for n, item in enumerate(todo, 1):
        src = root / item["audio_rel"]
        rec = {"id": item["id"], "started": dt.datetime.now().isoformat(timespec="seconds")}
        try:
            if not src.exists():
                raise FileNotFoundError(str(src))
            hot = " ".join([ENTITY_HOTWORDS.get(item["entity"], ""), BASE_HOTWORDS]).strip()
            t0 = time.time()
            with tempfile.TemporaryDirectory(prefix="zr_asr_") as td:
                wav = Path(td) / "a.wav"
                to_wav(src, wav)
                res = model.generate(input=str(wav), batch_size_s=300, hotword=hot, sentence_timestamp=True)
            r = res[0]
            sents = [{"i": k, "start_ms": int(s["start"]), "end_ms": int(s["end"]), "text": s["text"]}
                     for k, s in enumerate(r.get("sentence_info", []))]
            out = {
                "schema": SCHEMA,
                "id": item["id"],
                "audio_rel": item["audio_rel"],
                "fingerprint": item["fingerprint"],
                "duration_s": item["duration_s"],
                "model_tag": model_tag(),
                "model": dict(MODEL, funasr=getattr(funasr, "__version__", "unknown")),
                "hotwords": hot,
                "created_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
                "runtime_s": round(time.time() - t0, 1),
                "text_chars": sum(len(s["text"]) for s in sents),
                "sentences": sents,
            }
            dst = transcript_path(item["id"])
            tmp = dst.with_suffix(".json.tmp")
            tmp.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
            os.replace(tmp, dst)
            rec.update(ok=True, sentences=len(sents), runtime_s=out["runtime_s"])
            print(f"[{n}/{len(todo)}] {item['id']} ok: {len(sents)} sentences, {out['runtime_s']:.0f}s")
        except Exception as e:  # keep going; the log records the failure
            failures += 1
            rec.update(ok=False, error=f"{type(e).__name__}: {e}"[:300])
            print(f"[{n}/{len(todo)}] {item['id']} FAILED: {rec['error']}", file=sys.stderr)
        with LOG.open("a", encoding="utf-8") as f:
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")
    print(f"done; failures: {failures}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
