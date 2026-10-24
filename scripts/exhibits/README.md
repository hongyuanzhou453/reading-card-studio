# scripts/exhibits · 读图出题工具

规则：[读图出题规则 v1](../../docs/specs/读图出题规则_v1_2026-10-24.md)。组件：[读图组件 C-014](../../docs/specs/读图组件_C-014_2026-10-24.md)。

`draft_exhibit.cjs` 把录好的图表数字变成出题草稿：

1. **核数**：折线（表格是比例列）是哪两组数相除（自动找）、每个比例是否落在四舍五入区间、印出的平均或合计行是否等于各行之和与合计之比、刻度、表头单位、引文是否在研报正文里。
2. **题型**：列出数字支持的题型（X-01 至 X-10），能写的直接写出题干、三个选项、误读点编号、反馈和证据。
3. **找图**：柱线图按 F-01 至 F-05，表格按 F-01、F-02、F-07、F-08 生成候选，剔除并列，选 3 个（柱线图柱、线都有；表格横读、竖读都有）。
4. **框架初稿**：title、units、key 三段写好；note、source 留 `TODO(...)`，必须自己转述。

草稿里的 `TODO` 不能进课：`check_shelf.cjs` 会报 `draft.placeholder`。工具不写任何课程文件。

## 用法

```bash
# 新图：先录 spec（放私有仓库 content/private/exhibits/specs/），再出草稿
node scripts/exhibits/draft_exhibit.cjs content/private/exhibits/specs/<spec>.json --md tmp/<draft>.md [--json tmp/<draft>.json]
# 已写好的课：重新核一遍
node scripts/exhibits/draft_exhibit.cjs --lesson content/private/shelf/exhibits_tech.json [--id x01-bern-dc-pipeline | --id x02-bern-dc-mom]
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
