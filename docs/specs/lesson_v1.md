# lesson/v1 规范

2026-10-21 · R009 · 对应决定 [D-007](../decisions/D-007-trap-curriculum.md)、[D-008](../decisions/D-008-rights-tiers.md)

一份 lesson/v1 文件就是一课：一个误读点、一段原文、一套固定的学习动作。小红书卡片、网盘 PDF 和交互网页都从它生成，检查器 `node scripts/check_lessons.cjs` 统一把关。机器可读的结构在 [lesson_v1.schema.json](./lesson_v1.schema.json)；下面写清每个字段的用法和结构之外的规则。

## 文件放在哪里

| 内容 | 位置 | 是否进主仓库 |
|---|---|---|
| R2/R3 课程 | `content/lessons/<id>.json` | 是 |
| R2 原文证据快照 | `content/evidence/<evidence-id>.json` | 是 |
| R0/R1 课程 | `content/private/lessons/<id>.json` | 否（`content/private/` 有独立的本地 git） |
| R0 证据快照（研报页文本） | `content/private/evidence/<evidence-id>.json` | 否 |

R0/R1 课程放进 `content/lessons/`、R0 快照放进 `content/evidence/`，检查器直接报错。

## 学习动作（不变量）

先判断（`hook`）→ 回原文找依据（`passage` + `evidence_task`）→ 看语境词义（`glossary`）→ 写三栏（`output_task`）→ 迁移题（`transfer`）→ 学习回执（页面生成）。

## 字段

| 字段 | 说明 |
|---|---|
| `schema` | 固定为 `lesson/v1` |
| `id` | `L-T<误读点编号>-<短名>`，例如 `L-T01-us-retail` |
| `version` | `主.次.修`：只改措辞升修订号；改题目、加迁移题升次版本；换原文升主版本 |
| `status` | `draft` → `reviewed`（有专业复核记录）→ `published`（可以进入对外出口） |
| `label` | 书架上显示的短问题，英文 |
| `topic` | `地区 · 主题`，英文 |
| `trap.primary` / `trap.secondary` | 误读点编号，必须在 [traps.json](../curriculum/traps.json) 里 |
| `source.kind` | `broker`、`official`、`original` |
| `source.institution` / `title` / `published` | 机构、原文标题、发布日期（YYYY-MM-DD） |
| `source.info_cutoff` | 信息截止日，可选 |
| `source.display` | 给学生看的出处行，例如 `Federal Reserve · FOMC statement · 16 Sep 2026` |
| `source.evidence.ref` / `unit` | 证据快照的仓库相对路径和其中的单元编号（如 `p1`、`statement`） |
| `source.rights` | `tier`（R0–R3）、`basis`（为什么是这个等级）、`terms_url`、`checked`（核实日期） |
| `passage.sentences` | 1–5 句原文，逐字取自证据快照 |
| `passage.contiguous` | 整段是否连续；不连续时必须填 `omissions` |
| `passage.omissions` | `[{ "before_sentence": n }]`，n 是从 0 开始的句子下标，表示在第 n 句之前有省略 |
| `facts` | 原文里每个 %、bp、pp 数字的口径：`text`、`measure`、`unit`、`period`、`kind`（reported / forecast / forecast (baseline) / assumption / definition）、`by`，可选 `official_check`、`note` |
| `hook` | `prompt`、`context`、2–4 个 `options`、`answer`（下标）、逐项 `feedback`、逐项 `option_traps`（正确项为 `null`，干扰项填它代表的误读点） |
| `evidence_task` | 找依据题：`prompt`、`choices`、`answer`、`feedback` |
| `glossary` | 最多 4 条：`term`（必须原样出现在原文里）、`meaning`、`context`（在这句话里的意思） |
| `output_task` | `prompt`、固定的 `frame`（fact / interpretation / limit）、3 条 `placeholders`、`reference`（一种参考说法）、`reference_note`、`self_check` |
| `transfer` | 迁移题：`kind`（original 或 official）、`label`（原创时写明虚构，如 `Practice case (fictional)`）、`passage`、`prompt`、`options`、`answer`、`feedback`、`option_traps`；official 时还要有 `source`（含 `evidence`） |
| `widgets` | 可选小工具，目前只有 `growth_sign_slider` |
| `scaffold_zh` | 全部中文辅助：`translation`、`hook`、`evidence_task`、`glossary`、`output_task`、`transfer`，结构与英文对应 |
| `notes` | 编辑备注，不对学生显示 |
| `review.expert_review` | 专业复核记录：`by`、`date`、`scope`、`result`（pass / changes_applied / changes_requested）、`findings` |

## 证据快照 evidence/v1

```json
{
  "schema": "evidence/v1",
  "id": "EV-fomc-20260916",
  "kind": "web",
  "institution": "Federal Reserve",
  "title": "Federal Reserve issues FOMC statement",
  "published": "2026-09-16",
  "url": "https://www.federalreserve.gov/...",
  "accessed": "2026-10-21",
  "retrieved_sha256": "<原始网页字节的 sha256>",
  "rights_tier": "R2",
  "units": [{ "id": "statement", "text": "<规范化后的正文>" }]
}
```

PDF 快照用 `file` 和 `sha256`（PDF 文件的哈希），单元编号用 `p1`、`p2`。规范化只合并空白，不改字词和标点。构建和检查只读快照，不读 PDF、不联网，外接盘不在也能跑。

## 检查器规则（结构之外）

**报错（error，不能交付）**

- 误读点编号不在目录里；证据快照或单元不存在。
- 原文句子不在快照单元里；声明连续但整段不是连续子串；不连续却没标省略。
- 词条不在原文里；答案下标越界；选项、反馈、`option_traps` 条数不一致；正确项的 `option_traps` 不是 `null`。
- `facts` 里标注的数字不在原文里。
- 英文字段里有中文。
- R0/R1 文件放在公开位置。
- `status` 为 `reviewed` 或 `published` 时，干扰项没有绑定误读点；为 `published` 时缺迁移题或缺专业复核。
- 指定出口（`--channel`）不接受这一课的权利等级。

**提醒（warn）**

- 原文里的 %、bp、pp 数字没有口径标注；口径字段不全。
- 中文辅助缺失或条数对不上。
- 三栏提示不是 3 条；缺参考说法。

## 出口与权利等级

| 出口 | `--channel` | 接受的等级 |
|---|---|---|
| 内部预览 | `internal_preview` | R0、R1、R2、R3 |
| 公开网页 | `public_web` | R2、R3 |
| 网盘 PDF | `netdisk_pdf` | R2、R3 |
| 小红书卡片 | `xhs_cards` | R2、R3 |

R1 默认不进公开出口；需要你逐条批准后再改规则（D-008）。

## 常用命令

```sh
node scripts/check_lessons.cjs                         # 检查 content/lessons 和 content/private/lessons
node scripts/check_lessons.cjs --channel public_web    # 只看能否进入公开网页
node scripts/test_check_lessons.cjs                    # 检查器自身的注入测试
node scripts/build_web.cjs                             # 生成公开版与内部版网页
```
