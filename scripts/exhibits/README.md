# scripts/exhibits · 读图出题工具

规则：[读图出题规则 v1](../../docs/specs/读图出题规则_v1_2026-10-24.md)。组件：[读图组件 C-014](../../docs/specs/读图组件_C-014_2026-10-24.md)。

`draft_exhibit.cjs` 把录好的图表数字变成出题草稿：

1. **核数**：折线（表格是比例列）是哪两组数相除（自动找）、每个比例是否落在四舍五入区间、印出的平均或合计行是否等于各行之和与合计之比、刻度、表头单位、引文是否在研报正文里；瀑布图逐步走数，后面的总数要等于各步相加（四舍五入范围内）。
2. **题型**：列出数字支持的题型（X-01 至 X-11），能写的直接写出题干、三个选项、误读点编号、反馈和证据。
3. **找图**：柱线图按 F-01 至 F-05，表格按 F-01、F-02、F-07、F-08，瀑布图按 F-01、F-02、F-09 生成候选，剔除并列，选 3 个（柱线图柱、线都有；表格横读、竖读都有；瀑布图量、比例、余额都有）。
4. **框架初稿**：title、units、key 三段写好；note、source 留 `TODO(...)`，必须自己转述。

草稿里的 `TODO` 不能进课：`check_shelf.cjs` 会报 `draft.placeholder`。工具不写任何课程文件。

## 用法

```bash
# 新图：先录 spec（放私有仓库 content/private/exhibits/specs/），再出草稿
node scripts/exhibits/draft_exhibit.cjs content/private/exhibits/specs/<spec>.json --md tmp/<draft>.md [--json tmp/<draft>.json]
# 已写好的课：重新核一遍
node scripts/exhibits/draft_exhibit.cjs --lesson content/shelf/tech_exhibits.json [--id x01-bern-dc-pipeline | --id x02-bern-dc-mom]
node scripts/exhibits/draft_exhibit.cjs --lesson content/private/shelf/exhibits_tech.json   # x03（瀑布图，待批准）
# 测试
node scripts/exhibits/test_draft_exhibit.cjs
```

数字有错（比例算不出、平均或合计行对不上、超出刻度、引文不在正文里）时退出码为 1。

## spec 格式

```json
{
  "title": "Bernstein 2026-09-08 · Exhibits 3 and 4",
  "report_text": "reports/20260908-bernstein-dc-pipeline-18f40faa.txt",
  "exhibits": [
    {
      "id": "ex4", "number": "Exhibit 4", "page": 10, "type": "bar-line",
      "category_label": "Developer type", "category_noun": "type",
      "title": "In Dataset & Credible Capacity by Developer Type", "units": "GW, %",
      "categories": ["Colocation", "Hyperscaler (Self)", "Miner Pivot", "Neoclouds", "Others"],
      "series": [
        {"key": "db", "label": "In Database GW", "mark": "bar", "unit": "GW", "values": [81, 93, 26, 20, 268], "say": "capacity in the dataset"},
        {"key": "cr", "label": "Credible GW", "mark": "bar", "unit": "GW", "values": [55, 73, 6, 6, 30], "say": "credible capacity"},
        {"key": "rate", "label": "Completion Rate", "mark": "line", "unit": "%", "values": [67, 79, 23, 30, 11]}
      ],
      "refs": [{"label": "Average Completion", "unit": "%", "value": 35, "printed": true}],
      "axes": {"bar": [0, 500], "line": [-100, 100]},
      "note": "Capacity shown only includes Under Construction, Announced and Land Bank. Excludes Active and Cancelled",
      "source": "Aterio, Bernstein analysis and estimates"
    }
  ]
}
```

- 第一组柱子画浅色，第二组画深色。`ratio` 可不写，工具会找出并提示。
- `say`、`category_noun`、`quirks` 只给工具写草稿用，输出的 exhibit 会去掉。
- 没印数字的参考线写 `"printed": false, "from": "ex4"`。
- 表格用 `"type": "table"`（页面组件 C-014b：宽屏整表、窄屏一行一张卡片）：

```json
{
  "id": "ex92", "number": "Exhibit 92", "page": 45, "type": "table",
  "title": "In Dataset & Credible Capacity MoM Overview", "units": "GW",
  "row_label": "Stage", "category_noun": "stage",
  "quirks": ["the credible column is headed “Credible MW”, but its values are GW"],
  "rows": ["Under Construction", "Announced", "Land Bank"], "periods": ["Jul-26", "Aug-26"],
  "columns": [
    {"key": "db", "label": "In Dataset GW", "unit": "GW", "say": "capacity in the dataset"},
    {"key": "cr", "label": "Credible MW", "unit": "GW", "say": "credible capacity"},
    {"key": "rate", "label": "Weighted P(build)", "unit": "%"}
  ],
  "values": {"Jul-26": {"db": [63, 345, 2], "cr": [54, 80, 1], "rate": [86, 23, 43]}, "Aug-26": {"db": [73, 413, 2], "cr": [63, 106, 1], "rate": [87, 26, 43]}},
  "total": {"label": "Total", "values": {"Jul-26": {"db": 411, "cr": 136, "rate": 33}, "Aug-26": {"db": 488, "cr": 170, "rate": 35}}},
  "note": "…", "source": "Aterio, Bernstein Analysis"
}
```

  - `label` 照抄（连印错的单位一起），`unit` 写数字真正的单位；比例列的 `ratio` 可不写，工具会找出。
  - 印出的合计行写 `total`；没印合计、但各行能加成整个数据集时写 `"totals": true`（同一份 spec 里另一张表印了合计，工具会自动核对并提示）。两者不能同时有。
  - 1–4 期，每期 1–4 列，行 2–12。示例：`content/private/exhibits/specs/20260908-bernstein-dc-pipeline_ex96.json`（图表 96 与 92）。
- 瀑布图用 `"type": "waterfall"`（页面组件 C-014c：宽屏按原图画实心总数柱和悬空的步骤柱，窄屏一步一行）：

```json
{
  "id": "ex2", "number": "Exhibit 2", "page": 9, "type": "waterfall",
  "title": "Data Center Pipeline Impact by Credibility Haircut", "units": "GW, North America", "unit": "GW",
  "quirks": ["no note is printed under the exhibit; page 8 says what the steps take out", "the step labels carry no minus signs"],
  "steps": [
    {"label": "Database Total", "kind": "total", "value": 582},
    {"label": "Operating today", "kind": "step", "value": -53},
    {"label": "Cancelled", "kind": "step", "value": -41},
    {"label": "Stage haircut", "kind": "step", "value": -134},
    {"label": "Tenant haircut", "kind": "step", "value": -80},
    {"label": "Developer / Company haircut", "kind": "step", "value": -83},
    {"label": "State haircut", "kind": "step", "value": -22},
    {"label": "Forward credible pipeline", "kind": "total", "value": 170}
  ],
  "source": "Aterio, Bernstein Research and Analysis"
}
```

  - `label` 照抄；`kind`：实心柱（起点、小计、终值）写 `total`，悬空柱写 `step`；`value` 带符号（往下走为负，原图标签没有负号也要写）。
  - 3–12 步，第一步必须是总数；后面每个总数都要等于各步相加，误差不超过所用标签的四舍五入（图表 2：各步加起来 169，印出 170，在范围内，工具记 X-09）。
  - 没印注释就不写 `note`，工具会提醒在框架 note 段说明各步扣掉了什么。步骤名里有 operating、cancelled、closed 等的算记录，有 haircut、adjustment、weight 等的算投行判断（X-01、X-03 草稿据此分开写）。
  - 示例：`content/private/exhibits/specs/20260908-bernstein-dc-pipeline_ex2.json`（图表 2）。

## census.cjs · 读图素材普查（G-018）

把 `content/private/reports/` 里已抽出全文的研报中每一张带编号的图表（Exhibit / Figure / Fig. / Table / Chart）排成队列，逐页看图分类；组件能画、数字全印、大小在范围内的照抄录数（格式同上面的 spec，去掉 id、number、page、type）。任务卡：[G-018](../../docs/library/gemini/G-018_读图素材普查与录数_长线.md)。

```bash
node scripts/exhibits/census.cjs status              # 进度与下一步
node scripts/exhibits/census.cjs next [--pages 6]    # 开一批：页面图与该页文字（tmp/gemini/G-018/pages/）、条目文件
node scripts/exhibits/census.cjs check [--item <id>] # 核对本批或一个条目
node scripts/exhibits/census.cjs report              # 汇总 summary.md（类型分布、候选、一课两图）
node scripts/exhibits/census.cjs queue [--force]     # 建队列（Claude）
node scripts/exhibits/census.cjs audit [--n 30]      # 验收：与已有课的录数对照、抽样清单（Claude）
```

- 产出都在私有仓库 `content/private/exhibits/census_g018/`：`queue.jsonl`（按档排序：已有课的研报 → D-014 优先机构 2026 年 → 其他 2026 年 → 2025 年）、`items/<id>.json`（每张图一个，填写区是 `fill`）、`batches/`、`selfcheck/`、`progress.md`、`summary.md`。
- `check` 核对：字段取值与跳过理由是否自洽（支持的类型、数字全印、数量在范围内的必须录数）；录数的每个数都在该页文字层里（只印在图上的最多 2 个，记 `image_only_values`）；标签在该页（标题、注释、来源按词序）；数字过 `draft_exhibit.cjs` 的比例、平均、合计、走数核对；结构过 `check_shelf.cjs` 的读图规则（长度上限、重复类别名只记标记）。还会提示落在图题到来源行之外的数，记录写入时间（5 个以上条目 1 秒内写入记为批量写入）。
- 候选 = 核实（数都在文字层）+ 印了来源 + 计分题型 ≥ 2。写课前注意 `summary.md` 第 7 节的标记，例如 `number_format`：图号是 Figure / Table / Chart 的，课程检查器暂只认 “Exhibit N”，写课时要先放开。
- 研报库根目录默认 `/Volumes/NAMEZY/外资研报`；迁到新盘后用 `G018_LIB_ROOT=<新路径>` 运行。测试用 `G018_OUT=<临时目录>`，不碰正式产出。
