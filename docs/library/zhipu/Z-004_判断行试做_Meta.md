# Z-004 判断行试做：Meta 两期（试用卡）

你是智谱，在用户的 Mac 上、工作目录 `/Users/zhouhongyuan/Desktop/English` 执行。先读根目录 [ZHIPU.md](../../../ZHIPU.md)。不要提问；卡里没写的事不做。

**这是试用卡。** 从转写稿里抽“判断”需要读懂内容、分清是谁的话，属于判断类工作。项目里另一个 Agent 曾在这类活上模板化填写、判错等级（见 `docs/library/gemini/G-016_验收记录_2026-10-25.md`）。所以这张卡只做两期，Claude 逐行复核：准确率达标，后续公司才继续交给你；不达标就停在这里，不是你的错，是分工要调整。

## 开始条件

`content/private/views/transcripts/ZR-META-01.json`、`ZR-META-02.json` 已存在，且 `python3 -B scripts/views/check_transcripts.py ZR-META-01 ZR-META-02` 没有 ✗（Gemini 按 G-019 转出来的；Z-001 已作废，D-024）。不满足就停下回报。

## 先读这些（按顺序，全部读完再动手）

1. [view/v1 规范](../../specs/view_v1.md)：字段、抽取规则、权利。
2. 美光金标准：`content/private/views/rows/ZR-MU-01.json`、`ZR-MU-02.json`（Claude 通读转写稿后抽的，共 38 行）。看它们**记了什么、没记什么**、claim 怎么转述、两面的条件怎么写。
3. 两期转写稿的**全部句子**（`sentences[].text`，每期约两万字）。从头读到尾，不跳读。

## 怎么做

1. 每期写一个文件：`content/private/views/rows/ZR-META-01.json`、`ZR-META-02.json`，结构照美光样例（`schema`、`video_id`、`recorded_at`、`speaker`、`author`、`rows`）。
2. 每期 10–20 行，`entity` 写 `META`，`status` 写 `draft`，不写 `verified_by`。`author` 写 `Zhipu Z-004`。
3. `anchor_zh`：从转写稿里**复制**原话（识别错字也照抄），6–40 字；可以跨相邻两三句。`t_start_ms`、`t_end_ms` 取这几句的起止。
4. `claim_zh`：自己的话，≤ 60 字，数字带单位和期限；不能照抄原话（脚本查连续重合 ≤ 12 字）。
5. `factor`：先在 `tmp/zhipu/Z-002/factor_names.tsv` 里找意思相同、用得最多的写法（例如“广告”“AI资本开支”）；没有合适的再起一个短名。
6. `recorded_at`：只用有依据的信息。转写稿里讲者提到的、能确定日期的事件（写进 `basis`，说是哪一句、几分几秒），作 `not_before`；`not_after` 用 `manifest.json` 里该条的 `downloaded_on`。找不到依据就把 `not_before` 写 null，basis 写“转写稿未提到可定日期的事件”。
7. 每写完一期跑 `python3 -B scripts/views/check_views.py ZR-META-01`（或 02），改到 0 error。

## 硬性规则

1. 只记**判断**（有方向，或明确框定一个争议），不记背景介绍、闲谈、个人交易记录。
2. 分清是谁说的：讲者自己的判断才是 `own_view`；“华尔街认为”“某行下调”“专家说”“管理层说”“市场认为”分别用对应的 attribution。点名机构时写 `source_broker`（中文简称，如“摩根士丹利”）和 `source_date`（讲者说出的日期，没有就不写）。
3. **不用智润文件夹里的报告 HTML、flagship-data.js 或任何网页当来源**——那些是模型生成的，时间戳和数字没有依据。只用转写稿。
4. 不编数字、不补数字；转写稿里数字听不清就不写进 claim。
5. 不写脚本、正则或模板批量生成行；每行都要读过上下文再写。
6. 只新建这两个文件；不改金标准、规范、脚本、词典、实体表和其他任何文件。共同规则见 ZHIPU.md。

## 回复

```text
Z-004：ZR-META-01 n 行，ZR-META-02 m 行；check_views 0 error
recorded_at：两期各写了什么、依据
最没把握的 5 行（id + 为什么）
你认为讲者最重要的 3 个判断（各一句）
```

## 验收（Claude）

Claude 通读两期转写稿，逐行判：对 / 部分对 / 错，并列出漏掉的重要判断。**对的比例 ≥ 90%、重要判断漏掉 ≤ 2 条**，就开 Z-004b（微软 6 期、谷歌 5 期……），写法照本卡；否则这类工作改回 Claude 做。
