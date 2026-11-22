# view/v1 · 买方判断行（智润讲座）

2026-10-27 · Claude C-015（R026）· 状态：草案，随美光金标准样例一起交你确认。10-28 修订：转写改由云端模型完成（D-024），见第 2 节。

## 1. 用途

把智润讲座（主讲 Jeremy Gao）里的投研判断，记成和研报因素表（`human-read-factors/v1`，如 `content/private/series/投行变脸/micron/factors.json`）**同一口径**的数据行。这样同一家公司、同一个问题上，买方怎么判断、各家投行英文原文怎么写，可以自动配对，供公司专题页和“买方判断 × 研报原文”对读课使用。

## 2. 文件与流水线

| 步 | 产物 | 工具 | 谁 |
|---|---|---|---|
| 清单 | `content/private/views/manifest.json`（104 段音频，P1/P2/P3） | `scripts/views/build_manifest.py` | 已建（C-015） |
| 转写 | `content/private/views/transcripts/<id>.json`（`zhirun-transcript/v1`，句级时间戳）；比对用的副本在 `transcripts/alt/` | `transcribe_gemini.py`（默认，Gemini `gemini-3.5-transcribe`）、`transcribe_dashscope.py`（千问 Qwen3-ASR）、`import_transcript.py`（百度网盘等导出）→ `check_transcripts.py`；与金标准比对 `compare_transcripts.py` | Gemini G-019（D-024）；美光三期与 ZR-MKT-10 是 Claude 的 FunASR 金标准 |
| 判断行 | `content/private/views/rows/<id>.json`（`zhirun-views/v1`） | 人工抽取 → `check_views.py` | 美光由 Claude 做金标准；其余见 Z-004 |
| 配对 | `content/private/views/pairs/<实体>.{json,md}` | `pair_views.py` | v0 已建；Z-003 加固 |
| 呈现 | 公司专题页、对读课 | `build_hub`（Z-005）、写课（Claude） | 后续 |

所有产物都在 `content/private/`（独立本地 git），不进主仓库、不进公开构建。

转写稿（`zhirun-transcript/v1`）除逐句的 `start_ms`、`end_ms`、`text` 外，还记：`model_tag`（`funasr:…`、`gemini:…`、`dashscope:…`、`import:<工具>`）、`engine`（服务、模型、参数）、`timing`（word 词级 / sentence 句级 / segment 字幕条 / paragraph 段落 / segment-llm 通用模型写的时间）、`window`（只转了一段时的起止秒数）、`source`（导入文件名与 sha256）。每段讲座只有一份正式稿 `transcripts/<id>.json`；**已经抽了判断行的正式稿不替换**（判断行的原话按它逐字核对），别的引擎的结果放 `transcripts/alt/<id>.<引擎>.json` 做比对。

## 3. 文件结构

```json
{
  "schema": "zhirun-views/v1",
  "video_id": "ZR-MU-01",
  "recorded_at": {"not_before": "2026-08-13", "not_after": "2026-09-28", "basis": "画面中文档日期；下载日期"},
  "speaker": "Jeremy Gao",
  "author": "Claude C-015 (R026)",
  "rows": [ { ...每行见第 4 节... } ]
}
```

`recorded_at` 只写有依据的范围：画面里文档的日期、讲者提到的事件日期、文件下载日期。配对时用 `not_before` 作视频日期。

## 4. 每行字段

| 字段 | 必填 | 说明 |
|---|---|---|
| `id` | ✓ | `<video_id>-Vnn`，按出现时间编号 |
| `video_id` | ✓ | manifest 里的 id |
| `entity` | ✓ | 实体 id（MU、META、MSFT…；行业或大盘用 MEMORY、AI、MKT、MACRO）。Z-002 建好 `entities.json` 后以它为准 |
| `factor` | ✓ | 因素名。**先用研报因素表里已有的写法**（如“内存价格/周期”“长期供货协议”），没有才新起；Z-002 的因素词典落地后改用规范名 |
| `scope` | ✓ | 作用对象与口径，如“美光毛利率上行空间” |
| `polarity` | ✓ | `tailwind` 利好 / `headwind` 利空 / `two_edges` 有条件的两面 / `neutral` 中性或只是框定问题 / `easing` 负担减轻 / `manageable` 压力可控 |
| `condition_zh` | two_edges 必填 | “在什么条件下利好、什么条件下利空” |
| `attribution` | ✓ | `own_view` 主讲人自己的判断 / `reported_sell_side` 转述卖方（点名机构时填 source_broker）/ `reported_market` 转述“市场认为” / `reported_expert` 转述专家访谈 / `reported_management` 转述管理层 / `scenario` 假设情景 |
| `source_broker`、`source_date` | 转述卖方时选填 | 他点名的机构与日期（配对时优先排这份） |
| `horizon` | ✓ | 期限，如 2Q27、2028、near_term、multi-year、unspecified |
| `t_start_ms`、`t_end_ms` | ✓ | 原话所在句子的起止时间（转写稿时间轴） |
| `anchor_zh` | ✓ | 转写稿原文片段，6–40 字（去空格和标点后计），必须逐字出现在该时间段前后 5 秒的句子里 |
| `claim_zh` | ✓ | 我们的中文转述，≤ 60 字；与 anchor 连续重合 ≤ 12 字 |
| `stance` | ✓ | `thesis` 核心判断 / `debate` 他梳理的多空争论 / `risk` 风险或证伪条件 / `method` 方法论 |
| `traps` | 选填 | 读到对应英文研报时最可能踩的误读点（T01–T20） |
| `en_terms` | 选填 | ≤ 6 个英文术语：对读时要在研报里找的词 |
| `status` | ✓ | `draft` / `verified` |
| `verified_by` | verified 必填 | 谁核对、何时、怎么核对的 |

## 5. 抽取规则

1. **只记判断，不记复述。** 要有方向（利好、利空、两面）或明确框定争议；纯背景介绍、讲课闲谈、交易记录不记。
2. **分清是谁的话。** “华尔街认为”“花旗下调”“专家说”是转述，不能记成 own_view。
3. **原话照抄、转述重写。** anchor 从转写稿里照抄（转写有错字也照抄，不改）；claim 用自己的话写，数字带单位与期限。
4. **两面要写条件。** 例：长约“托住下限、封住上限”。条件写不出来就不是 two_edges。
5. 每期 8–20 行为宜；一期视频不要求覆盖全部内容。
6. 讲座里的数字（如 HBM 单价 35→53 美元、毛利率 58%→85%）是讲者口径，进课程前要对研报或公司披露再核，不能当成已核实事实。

## 6. 权利与出口

智润是付费课程。判断行、转写稿、讲座截图属于第三方课程内容，记作 **R0z**：只进 `content/private/` 和内部构建，不进公开书架、卡片、社媒与试学页；也不写进公开课程的署名观点（D-009）。若要在公开课里用，需先取得智润方面授权；未授权时，公开版只能把它改写成不点名的一般性市场争议问题（如“存储是周期还是结构性增长？”），且不复述其独有的分析与数字。云端转写（D-024）会把音频上传到 Google 或阿里云，用已开通计费的项目的 key。这里不构成法律意见。

## 7. 检查

```bash
python3 -B scripts/views/check_transcripts.py      # 转写稿：时间戳、覆盖率、字速、指纹
python3 -B scripts/views/compare_transcripts.py A.json B.json --terms auto   # 两份转写比对：相似度、时间漂移、术语
python3 -B scripts/views/check_views.py            # 判断行：字段、枚举、原话逐字、转述长度与重合、条件、实体
python3 -B scripts/views/pair_views.py MU          # 配对，写 pairs/MU.json 与 pairs/MU.md
```

0 error 只是程序门槛；判断是否抽对、方向是否判对，由 Claude 逐行核对（金标准做法：通读转写稿全文后抽取）。
