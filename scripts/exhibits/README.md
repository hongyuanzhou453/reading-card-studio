# scripts/exhibits · 读图出题工具

规则：[读图出题规则 v1](../../docs/specs/读图出题规则_v1_2026-10-24.md)。组件：[读图组件 C-014](../../docs/specs/读图组件_C-014_2026-10-24.md)。

`draft_exhibit.cjs` 把录好的图表数字变成出题草稿：

1. **核数**：折线是哪两组柱子相除（自动找）、每个比例是否落在四舍五入区间、印出的平均是否等于合计之比、刻度、引文是否在研报正文里。
2. **题型**：列出数字支持的题型（X-01 至 X-10），能写的直接写出题干、三个选项、误读点编号、反馈和证据。
3. **找图**：按 F-01 至 F-05、F-07 生成候选，剔除并列，选 3 个（柱、线都有）。
4. **框架初稿**：title、units、key 三段写好；note、source 留 `TODO(...)`，必须自己转述。

草稿里的 `TODO` 不能进课：`check_shelf.cjs` 会报 `draft.placeholder`。工具不写任何课程文件。

## 用法

```bash
# 新图：先录 spec（放私有仓库 content/private/exhibits/specs/），再出草稿
node scripts/exhibits/draft_exhibit.cjs content/private/exhibits/specs/<spec>.json --md tmp/<draft>.md [--json tmp/<draft>.json]
# 已写好的课：重新核一遍
node scripts/exhibits/draft_exhibit.cjs --lesson content/private/shelf/exhibits_tech.json [--id x01-bern-dc-pipeline]
# 测试
node scripts/exhibits/test_draft_exhibit.cjs
```

数字有错（比例算不出、平均对不上合计、超出刻度、引文不在正文里）时退出码为 1。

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
- 两期表格用 `"type": "table"`，字段为 `rows`、`periods`、`columns`（`key`、`label`、`unit`）、`values`（`{"Jul-26": {"db": [...], ...}}`）、`row_label`；页面暂不能显示表格（C-014b），工具只做核数和 X-05、X-06 草稿。示例：`content/private/exhibits/specs/20260908-bernstein-dc-pipeline_ex96.json`。
