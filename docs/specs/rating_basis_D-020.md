# D-020 评级与目标价依据

适用于“投行变脸”的 `kind=guide` 导读课；依据：[D-020](../decisions/D-020-bianlian-scope-ratings.md)、[SOP §5、§7](../series/投行变脸/SOP.md)。其他课程保留原有规则。

当现有 `RATING` 关键词检查命中时，以下两条通道满足其一即可：有效 `public_reports`（原规则），或 `source.rating_basis` 加逐句归属检查。后者不需要外部报道，不联网核查。

| 字段 | 规则 |
|---|---|
| `source.rating_basis.decision` | 必须为 `"D-020"` |
| `source.rating_basis.ratings` | 非空数组；每项含以下三个字段 |
| `ratings[].date` | 字符串，格式 `YYYY-MM-DD` |
| `ratings[].label` | 非空字符串，评级或目标价原文，如 `"Overweight"`、`"$505"` |
| `ratings[].page` | 正整数，原文页码 |
| `report_text` 或 `source.report_text` | 沿用现有导读规则：指向 `content/private/` 内存在且非空的全文；支持相对私有目录的路径；拒绝越界、路径穿越与符号链接逃逸 |

```json
{
  "source": {
    "report_text": "reports/example.txt",
    "rating_basis": {
      "decision": "D-020",
      "ratings": [
        {"date": "2026-10-22", "label": "Overweight", "page": 1},
        {"date": "2026-10-22", "label": "$505", "page": 2}
      ]
    }
  }
}
```

以上仅为字段片段，须合入完整导读数据；文件路径为示意。

替代通道逐句检查英文教学文字（含正文、题目、反馈等，不含 source 元数据和中文按需字段）：命中评级关键词或已登记 label 的句子必须含 `the bank's`、`its view`、`rated` 之一。不区分归属词大小写，兼容弯引号；归属词不能借用另一句。例：`On 2026-10-22, the bank's rating was Overweight. In its view, the price target was $505.`

日期、页码、label 与原文是否对应、机构观点是否准确，以及数字的单位与期限仍须人工核对；日期字段仅检查格式。现有逐篇公开批准、连续重合不超过 8 词等门禁保持不变。封面不属于课程数据，本检查器不处理封面规则。
