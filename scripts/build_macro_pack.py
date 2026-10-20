"""Build the first downloadable macro-English reading pack from reviewed content."""

from __future__ import annotations

import html
import json
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
from reportlab.platypus import Paragraph


ROOT = Path(__file__).resolve().parents[1]
DATA = json.loads((ROOT / "docs/macro_issue01/content.json").read_text())
OUT = ROOT / "deliverables/macro_english_issue01_v0_1"
W, H, M = 420, 560, 32
INK = colors.HexColor("#18332F")
TEAL = colors.HexColor("#176F63")
PAPER = colors.HexColor("#F5F2E9")
PALE = colors.HexColor("#E3ECE4")
WHITE = colors.HexColor("#FFFFFF")
MUTED = colors.HexColor("#5A6B64")
RUST = colors.HexColor("#A44F35")
LINE = colors.HexColor("#D0D8CF")
ALL_CHECKS = []
LAYOUT_ERRORS = []


def register_fonts():
    pdfmetrics.registerFont(TTFont("CN", "/System/Library/Fonts/STHeiti Light.ttc", subfontIndex=0))
    pdfmetrics.registerFont(TTFont("CNDisplay", "/System/Library/Fonts/Supplemental/Songti.ttc", subfontIndex=0))
    pdfmetrics.registerFont(TTFont("EN", "/System/Library/Fonts/Supplemental/Arial.ttf"))
    pdfmetrics.registerFont(TTFont("ENBold", "/System/Library/Fonts/Supplemental/Arial Bold.ttf"))


class Book:
    def __init__(self, filename, title, total):
        self.path = OUT / filename
        self.c = canvas.Canvas(str(self.path), pagesize=(W, H), pageCompression=1)
        self.c.setTitle(title)
        self.c.setAuthor("商科英语练习室")
        self.c.setSubject("官方报告历史阅读案例；2026-07-10；试读稿v0.1")
        self.n = 0
        self.total = total
        self.y = 0

    def page(self, kicker, title, subtitle=None):
        if self.n:
            self.finish_page()
        self.n += 1
        c = self.c
        c.setFillColor(PAPER)
        c.rect(0, 0, W, H, fill=1, stroke=0)
        c.setFillColor(TEAL)
        c.setFont("ENBold", 9)
        c.drawString(M, H - 28, "BUSINESS ENGLISH / ISSUE 01")
        c.setFillColor(MUTED)
        c.setFont("CN", 9)
        c.drawRightString(W - M, H - 28, "试读稿 v0.1")
        self.y = H - 61
        self.p(kicker, size=10, color=TEAL, gap=7)
        self.p(title, font="CNDisplay", size=27, leading=34, gap=13)
        if subtitle:
            self.p(subtitle, size=11, color=MUTED, leading=17, gap=15)

    def measure(self, text, font="CN", size=13, width=None, leading=None):
        style = ParagraphStyle(
            "text", fontName=font, fontSize=size,
            leading=leading or size * 1.55, textColor=INK,
            wordWrap="CJK" if font.startswith("CN") else None,
            alignment=TA_LEFT, spaceAfter=0, splitLongWords=False,
        )
        para = Paragraph(html.escape(text).replace("\n", "<br/>"), style)
        _, height = para.wrap(width or W - 2 * M, H)
        return para, height

    def p(self, text, font="CN", size=13, color=INK, leading=None, gap=10, x=None, width=None):
        para, height = self.measure(text, font, size, width, leading)
        para.style.textColor = color
        para.drawOn(self.c, M if x is None else x, self.y - height)
        self.y -= height + gap
        if self.y < 47:
            LAYOUT_ERRORS.append(f"Page {self.n} overflows: y={self.y:.1f}; {text[:40]}")
        return height

    def box(self, title, body, fill=WHITE, size=12, font="CN"):
        inner = W - 2 * M - 28
        tp, th = self.measure(title, "CN", 12, inner, 18)
        bp, bh = self.measure(body, font, size, inner, size * 1.5)
        height = th + bh + 34
        self.c.setFillColor(fill)
        self.c.roundRect(M, self.y - height, W - 2 * M, height, 8, fill=1, stroke=0)
        tp.style.textColor = TEAL
        tp.drawOn(self.c, M + 14, self.y - 14 - th)
        bp.style.textColor = INK
        bp.drawOn(self.c, M + 14, self.y - 20 - th - bh)
        self.y -= height + 11
        if self.y < 47:
            LAYOUT_ERRORS.append(f"Page {self.n} box overflows: {title}; y={self.y:.1f}")

    def quote(self, excerpt):
        self.p(f"英文选段 {excerpt['id']} / {len(excerpt['text'].split())} words", size=10, color=TEAL, gap=8)
        para, height = self.measure(excerpt["text"], "EN", 13.5, W - 2 * M - 28, 21)
        self.c.setFillColor(WHITE)
        self.c.roundRect(M, self.y - height - 28, W - 2 * M, height + 28, 8, fill=1, stroke=0)
        para.drawOn(self.c, M + 14, self.y - 14 - height)
        self.y -= height + 39
        self.p("来源：Board of Governors，Monetary Policy Report，2026-07-10，Summary。", size=9, color=MUTED, leading=14, gap=12)

    def link(self, label, url):
        top = self.y
        self.c.setFillColor(TEAL)
        self.c.roundRect(M, top - 34, W - 2 * M, 34, 6, fill=1, stroke=0)
        self.c.setFillColor(WHITE)
        self.c.setFont("CN", 12)
        self.c.drawString(M + 12, top - 22, label)
        self.c.linkURL(url, (M, top - 34, W - M, top), relative=0)
        self.y -= 48

    def rule(self):
        self.c.setStrokeColor(LINE)
        self.c.line(M, self.y, W - M, self.y)
        self.y -= 15

    def finish_page(self):
        c = self.c
        c.setStrokeColor(LINE)
        c.line(M, 38, W - M, 38)
        c.setFillColor(MUTED)
        c.setFont("CN", 8)
        c.drawString(M, 22, "历史材料练习 · 报告发布于2026-07-10")
        c.setFont("EN", 8)
        c.drawRightString(W - M, 22, f"{self.n:02d} / {self.total:02d}")
        ALL_CHECKS.append({"file": self.path.name, "page": self.n, "body_bottom": round(self.y, 2)})
        c.showPage()

    def save(self):
        self.finish_page()
        if self.n != self.total:
            raise ValueError(f"Expected {self.total} pages, got {self.n}")
        if LAYOUT_ERRORS:
            raise ValueError("\n".join(LAYOUT_ERRORS))
        self.c.save()


def quiz(book, item):
    book.p(item["id"] + "  " + item["question"], size=13, color=TEAL, gap=8)
    for letter, option in zip("ABC", item["options"]):
        book.p(f"{letter}. {option}", size=12, leading=18, gap=5)
    book.y -= 9


def guide():
    b = Book("00_先看这里.pdf", "先看这里｜宏观英语体验包", 1)
    b.page("START HERE / 开始说明", "先完成一件小事", "读懂一段英文，再写出自己的三句分析。")
    b.box("适合谁", "准备商科实习，能读一般英文，但遇到宏观术语和分析逻辑容易卡住的学生。", fill=PALE)
    b.p("先打开 01_宏观英语体验册.pdf。", size=14, color=TEAL, gap=10)
    b.p("3分钟：看概念图和学习路径。\n10分钟：读选段A，做第一道判断题。\n约30分钟：查一次原文，完成三句总结。", size=12, leading=20, gap=12)
    b.p("把02_我的宏观简报模板.txt复制到备忘录里填写。先作答，再看体验册第12–13页的解析与示范。", size=12, leading=19, gap=12)
    b.rule()
    b.p("正文可离线阅读；打开官方原文需要联网。本版使用美联储2026年7月官方报告的历史材料，供试读，不代表当前行情。版本0.1，制作日期2026-10-20。", size=10, color=MUTED, leading=16, gap=0)
    b.save()


def booklet():
    b = Book("01_宏观英语体验册.pdf", "读懂通胀与融资｜宏观英语体验册", 15)
    src = DATA["source"]
    a, e = DATA["excerpts"]

    b.page("MACRO READING / 第01期", "读懂通胀与融资", "官方报告体验版 · 面向准备实习的商科学生")
    b.p("读懂英文源头信息，\n讲出自己的宏观判断。", font="CNDisplay", size=23, leading=34, color=TEAL, gap=22)
    b.box("这一期，你会带走什么", "一条读得懂的宏观事实\n一条带条件的企业影响分析\n一页自己完成的英文简报", fill=PALE, size=14)
    b.p("从一篇报告开始练。先看懂，再解释，最后写出自己的三句话。", size=13, leading=21, gap=15)
    b.p("阅读材料：美联储 Monetary Policy Report，2026年7月。历史材料；本版为独立制作的学习试读稿。", size=10, color=MUTED, leading=16, gap=0)

    b.page("01 / 学习路径", "从原文到自己的表达", "首次不必读完整篇报告，也不用先背完所有术语。")
    b.box("3分钟 · 认清概念", "看第3–4页：通胀率、价格水平、利率与融资条件。", fill=PALE)
    b.box("10分钟 · 完成一次理解", "读第5页选段A，圈出指标和期间，再做第7页的题。")
    b.box("约30分钟 · 完成一份简报", "继续读选段B，回到官方网页核对来源，写三句话。第12–13页给解析与示范。")
    b.p("用时是试读预算，按自己的速度来。判断依据比写得复杂更重要。", size=11, color=MUTED, leading=17)

    b.page("02 / 概念地图", "三个概念，先对上位置", "以下是基础解释，不是对下一次政策或市场走势的预测。")
    b.box("通胀 · 价格上涨有多快", "关注一个时期内价格指数的变化率。上涨速度减慢，仍可能意味着物价继续上涨。", fill=PALE)
    b.box("利率 · 资金在时间上的价格", "政策利率会影响金融条件；具体贷款和债券利率还受到期限、信用风险等因素影响。")
    b.box("融资条件 · 能否借到、成本多少", "融资不只有利率。信贷是否可获得、抵押要求、期限和融资渠道同样重要。")
    b.p("练习顺序：先确定数据在说什么，再问政策与企业可能受到什么影响。", size=11, color=MUTED, leading=17)

    b.page("03 / 一眼看懂", "通胀放缓，价格仍可上涨", "教学模拟：下面的数字不是美国官方数据。")
    chart_y = b.y - 120
    c = b.c
    c.setStrokeColor(LINE)
    c.line(M + 12, chart_y, W - M - 12, chart_y)
    for x, value, label in [(64, 100, "第0年"), (177, 104, "第1年"), (290, 106.08, "第2年")]:
        bh = value / 106.08 * 118
        c.setFillColor(TEAL if value == 106.08 else colors.HexColor("#8FB4A1"))
        c.roundRect(x, chart_y, 65, bh, 4, fill=1, stroke=0)
        c.setFillColor(INK)
        c.setFont("ENBold", 15)
        c.drawCentredString(x + 32.5, chart_y + bh + 10, str(value))
        c.setFont("CN", 11)
        c.drawCentredString(x + 32.5, chart_y - 19, label)
    b.y = chart_y - 42
    b.box("上涨速度：4% → 2%", "100 × 1.04 = 104\n104 × 1.02 = 106.08", fill=PALE, font="EN", size=14)
    b.p("两年价格水平都上升；第二年只是涨得更慢。读到 inflation slowed 时，先别把它翻成“物价下降”。", size=13, leading=21)
    b.p("通缩是整体价格水平下降，与这个例子不同。", size=11, color=MUTED, leading=17)

    b.page("04 / 英文首读 A", "先读出指标、期间和变化", "先不看中文解析，试着回答：这段究竟在比较什么？")
    b.quote(a)
    b.p("圈出4.1%与3.4%对应的指标，再划出共同的比较期间。May对应2026年5月。", size=11, color=TEAL, leading=17)

    b.page("05 / 英文精读 A", "数字要带着口径一起读", "报告记录的是截至2026年5月的12个月。")
    b.box("4.1% / 整体PCE", "total PCE包含整体个人消费支出价格；本段不是在说5月单月上涨4.1%。", fill=PALE)
    b.box("3.4% / 核心PCE", "core PCE剔除食品和能源。核心指标不等于全部物价，也不能替换整体指标。")
    b.p("over the 12 months ending in May\n截至5月的12个月：先锁定期间。", font="CN", size=12, leading=19, gap=10)
    b.p("year-earlier readings\n上年同期读数：这里比较的是通胀指标的读数。", size=12, leading=19, gap=10)
    b.p("读句子时保留三件事：什么指标、什么期间、与谁比较。不要只摘一个数字。", size=11, color=MUTED, leading=17)

    b.page("06 / 主动判断", "先作答，再看解析", "每题只选一个。答案和原因在第12页。")
    quiz(b, DATA["quiz"][0])
    b.rule()
    quiz(b, DATA["quiz"][1])

    b.page("07 / 英文首读 B", "总体可得，不等于人人轻松", "观察although：它在限制前面的哪一个判断？")
    b.quote(e)
    b.p("yields on corporate bonds：公司债收益率，不能译成企业利润率。", size=12, leading=19, gap=10)
    b.p("broadly available：总体仍可获得；available不表示便宜，也不保证每个借款人都能借到。", size=12, leading=19, gap=10)
    b.p("although：把整体情况与部分借款人的困难放在同一句里。复述时，两部分都要保留。", size=12, leading=19, gap=10)

    b.page("08 / 推理边界", "把事实、解释和假设分开", "以下蓝色框是教学分析，不是报告逐字结论。")
    b.box("报告记录", "整体与核心PCE通胀读数偏高；信贷整体仍可获得，但不同借款人的条件并不一致。")
    b.box("可能的企业影响", "若某企业需要近期再融资，而其可用融资成本上升，利息负担可能增加。", fill=PALE)
    b.box("还需要什么证据", "债务何时到期？利率是否浮动？是否有充足现金？实际通过什么渠道融资？")
    b.p("原文没有直接证明某家公司的利润会下降，也没有给出下一次利率决议的确定答案。", size=11, color=MUTED, leading=17)

    b.page("09 / 回到源头", "自己核对一次官方原文", "这一步需要联网；PDF正文和练习仍可离线使用。")
    b.link("打开官方报告 Summary", src["url"])
    b.box("按三个位置找", "1. 页首确认报告名称与发布日期。\n2. 找到Inflation，核对4.1%和3.4%的期间。\n3. 找到Financial conditions，查看although后面是谁的融资条件。", fill=PALE, size=12)
    b.p("辨认来源类型：这是官方宏观报告，包含已发布数据和报告归纳；它不是券商评级，也不能代表每个借款人的原始微观数据。", size=12, leading=20, gap=13)
    b.p("回到笔记里写下：报告名、发布日期、网页链接。读到旧报告时，说明这是当时的信息。", size=11, color=MUTED, leading=17)

    b.page("10 / 写三句话", "让面试官能追问你的依据", "先用中文想清楚，再写35–60词英文。不求复杂句式。")
    b.box("第1句 / Fact", "原文支持的事实是什么？保留时间和指标。", fill=PALE)
    b.box("第2句 / Possible implication", "可能影响企业的哪一项经营或融资决策？写出条件。")
    b.box("第3句 / Limitation", "还缺什么证据？你接下来会看什么？")
    b.p("复制02_我的宏观简报模板.txt到备忘录填写。写完后再看第13页参考。", size=12, leading=20, gap=12)
    b.p("可用表达", size=11, color=TEAL, leading=17, gap=4)
    b.p("could affect / would depend on / further evidence is needed", font="EN", size=11, leading=17)

    b.page("11 / 答案与错因", "判断有依据，才算读明白", "检查自己的理由，不只对答案字母。")
    for q in DATA["quiz"]:
        b.p(q["id"] + " / " + q["answer"], size=12, color=TEAL, gap=5)
        b.p(q["reason"], size=11.5, leading=18, gap=14)
    b.p("Q3、Q4的题干与选项在第14页。也可以先做完迁移练习，再返回核对。", size=10, color=MUTED, leading=16)

    b.page("12 / 制作方示范", "一种写法，不是统一答案", "原创教学示范；不是美联储原文，也不代表真实学员成果。")
    b.box(str(len(DATA["model_brief"].split())) + "-word sample", DATA["model_brief"], fill=WHITE, font="EN", size=13.5)
    b.p("第1句：交代报告时间和观察。\n第2句：提出有条件的企业影响。\n第3句：说明仍需检查债务结构与融资渠道。", size=12, leading=20, gap=8)
    b.box("用0–2分分别检查", "语言是否清楚；概念与期间是否正确；推断是否超出证据。每项0–2分，只作练习反馈。", fill=PALE, size=11)

    b.page("13 / 换材料再试", "这次不靠记住原文", "以下是原创模拟情景，不是现实宏观数据或政策。")
    b.p(DATA["transfer"]["text"], font="EN", size=12.5, leading=19, gap=12)
    b.p("通胀放缓是否表示物价下降？请指出依据。", size=12, leading=19, gap=10)
    quiz(b, DATA["quiz"][2])
    quiz(b, DATA["quiz"][3])

    b.page("14 / 带走与复核", "把方法用到下一段原文", "不用背结论。能解释依据和限制，才有可展示的东西。")
    b.box("迁移题的关键", "通胀仍为正，价格仍可上升；部分大企业可获得信贷，不等于小企业同样宽松。", fill=PALE, size=12)
    b.p("下一次读材料，先写四项：\n来源与日期 → 指标与期间 → 可能影响 → 仍缺的证据。", size=12, leading=20, gap=15)
    b.link("核对来源与完整报告", src["url"])
    b.p("本期来源：Board of Governors of the Federal Reserve System，Monetary Policy Report，2026-07-10，Summary。网页更新于2026-07-14；本包制作于2026-10-20。", size=10, color=MUTED, leading=16, gap=10)
    b.p("引文按官方正文选取；中文解释、图示、模拟例子与练习由制作方编写。官网版权政策允许复用未另作限制的Board信息；本包未使用官方标识或第三方图表。", size=9.5, color=MUTED, leading=15, gap=8)
    b.link("查看官方使用说明", src["rights_url"])
    b.save()


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    register_fonts()
    guide()
    booklet()
    (OUT / "02_我的宏观简报模板.txt").write_text("\n".join(DATA["template"]) + "\n", encoding="utf-8")
    checks = ROOT / "docs/macro_issue01/layout_checks.json"
    checks.write_text(json.dumps(ALL_CHECKS, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps({"output": str(OUT), "files": [p.name for p in sorted(OUT.iterdir())], "pages": {"guide": 1, "booklet": 15}, "lowest_body_y": min(x["body_bottom"] for x in ALL_CHECKS)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
