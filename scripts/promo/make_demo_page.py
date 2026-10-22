#!/usr/bin/env python3
"""R022: build a single-lesson demo page for screen-recorded promo videos.

Takes a built shelf page (for the current template + shelf metadata) and swaps its
lesson payload for one fixture lesson. Output goes to tmp/promo/ (git-ignored).
Usage: python3 scripts/promo/make_demo_page.py <built_shelf.html> <fixture.json> <out.html>
"""
import json, re, sys

src, fixture, out = sys.argv[1:4]
html = open(src, encoding="utf-8").read()
m = re.search(r'(<script type="application/json" id="lesson-data">)(.*?)(</script>)', html, re.S)
payload = json.loads(m.group(2))
base = payload["lessons"][-1]
lesson = {k: v for k, v in json.load(open(fixture, encoding="utf-8")).items() if not k.startswith("_")}
# Fields the demo never shows keep a minimal shape so later steps still render.
lesson.setdefault("phrases", [
    {"key": "passon", "phrase": "pass [cost] on to", "mean": "Make someone else pay a cost.", "zh": "把（成本）转嫁给", "from": "S1", "use": "Airlines pass fuel costs on to travellers.", "watch": "Ask who ends up paying."},
    {"key": "eatinto", "phrase": "eat into", "mean": "Slowly use up or reduce.", "zh": "侵蚀；蚕食", "from": "S2", "use": "Rising rents ate into the shop's profit.", "watch": "Check what shrinks: a margin, savings or market share."},
    {"key": "keep", "phrase": "keep a rating", "mean": "Leave a recommendation unchanged.", "zh": "维持评级", "from": "S3", "use": "The bank kept its Buy rating after the results.", "watch": "A rating can stay while the target moves."},
    {"key": "headwind", "phrase": "headwind", "mean": "Something that holds growth or profit back.", "zh": "逆风；不利因素", "from": "S4", "use": "A strong dollar is a headwind for exporters.", "watch": "The opposite is a tailwind."},
    {"key": "edgeup", "phrase": "edge up", "mean": "Rise by a small amount.", "zh": "小幅上升", "from": "S5", "use": "Unemployment edged up to 4.3%.", "watch": "Small. Do not translate it as 大涨."},
    {"key": "thatsaid", "phrase": "that said", "mean": "Introduces a point that limits what came before.", "zh": "话虽如此", "from": "S6", "use": "Margins improved. That said, the target barely moved.", "watch": "The caution often comes after it."}])
for k in ("cloze", "sentence", "build", "say", "background", "traps"):
    lesson.setdefault(k, base.get(k))
lesson["source"] = {**base["source"], "title": "Internal sample (not published)", "published": "2026-08-19",
                    "checked_against": ["internal sample"]}
payload["lessons"] = [lesson]
payload["shelf"] = {**payload["shelf"], "title": "投行变脸 · Bank U-turns", "zh": "投行变脸", "planned": 14,
                    "intro": "When a bank changes its mind, read what changed: the facts or the logic.",
                    "intro_zh": "投行改口时，看清变的是事实还是逻辑。", "next": "", "page_title": "投行变脸 · Demo"}
data = json.dumps(payload, ensure_ascii=False).replace("<", "\\u003c")
html = html[:m.start(2)] + data + html[m.end(2):]
open(out, "w", encoding="utf-8").write(html)
print("wrote", out)
