# 商科英语练习室 · 看板

> 每轮先读本文件和 [AGENTS.md](./AGENTS.md)，结束前更新本文件。本文件只放当前状态，控制在 80 行以内。
> 这是唯一的当前进度源；不要把旧交接、模型回复或建议分工当成正在执行的事实。
> 协作细则与模板：[docs/process/协作流程.md](./docs/process/协作流程.md) · 历史轮次与验证记录：[logs/rounds.md](./logs/rounds.md) · 决定：[docs/decisions/](./docs/decisions/README.md)

更新时间：2026-12-04 18:45（Asia/Seoul）

当前轮次：R030（12-04：将 `.agents/` 加入 `.gitignore`，把 `codex/r011-shelf-landing` 快进合并进 `master`，推送 GitHub 并将仓库改为公开，关闭 P-004）

本轮维护者：Antigravity（Gemini 4 Neon），R030；状态文件写入者：Antigravity R030

当前状态：第一批目标 60 节，现有 39 节（公开 13）。BL-01、BL-02、BL-03（瑞银 · 美光）、三组误读点课（腾讯/美团/英伟达）质检问题已全部改完并过浏览器/学习全检，均待你批准；三组事件导读待 G-017 质检；读图课 x03（瀑布图）待你批准。E-067/E-068 筛题已验收写入题材库（首推大摩 · 阿里 `AL-C01`、大摩 · 特斯拉 `TS-C01`）。G-018 已过 B0306（3,933/15,501，25.4%，本机余 9.7 GiB 已解除停机）并存档。研报库 v2 只读代码（`db_readonly.py`、`db_phrase_stats.py`）已完成离线 18 项测试，待插 `/Volumes/NAMEZY` 做真库回归与 G-023 4 片核查。智润整合：Z-002（862/862 0 error）、Z-003（配对器 v1，MU 185 对、金标准 5/5）、Z-005（28 页专题页 324+21 项通过）均已收口；G-019 云端转写待插盘并确认付费 Key 后启动。

当前分支：`master`（与 `codex/r011-shelf-landing` 快进同步，已推送 `origin/master`，仓库 `hongyuanzhou453/reading-card-studio` 设为 Public，P-004 已关闭）。`content/private/` 是独立本地 git 仓库，未推送。

## 现在是什么情况

- 产品：以 U 盘真实外资投行研报为核心（[D-015](./docs/decisions/D-015-report-core.md)）；只用研报库作来源（D-018）；先跑通试验、条款暂停（D-019）；学员可读原文（D-017，学员区未建）；智润讲座只作素材层，提供买方观点与选题线索，不作数字出处（D-024，R0z 只进内部）。人群 D-001、每周 8–10 小时 D-002、英文为主 D-005。
- 课程单位是误读点（D-007，[目录](./docs/curriculum/traps.md) 20 条）；每篇 3 题、6 表达、6 填空（D-014）。规则见[课程规则 v1.1](./docs/specs/研报到课程设计规则_2026-10-21.md)、[投行变脸 SOP v1.2](./docs/series/投行变脸/SOP.md)。
- 书架（shelf/v1.1-en，`node scripts/check_shelf.cjs`，27 课 0 error）：公开 13 课（含读图课 x01/x02，D-023 批准）；私有待批 IonQ、x03（瀑布图）、沃尔玛 c01/c02、m04、bl01–bl03、三组误读点课（腾讯/美团/英伟达）、三组事件导读（m10/m11/c06）；原文精读 12 节只在内部页。公开页 `deliverables/web/`，试学入口 `deliverables/pilot/`，内部页 `content/private/build/`，内部专题页 `content/private/build/hub/`。
- 研报库只读：`/Volumes/NAMEZY/外资研报/` 当前未挂载；本仓 `db_readonly.py`（`v2-stat/v2-sql`）与 `db_phrase_stats.py --source v2` 已支持 v2 只读分片；旧 `reports.db` 冻结禁写（D-012）。11 月迁移档案在 `eng项目迁移包_20261122/`（已 `.gitignore`）。
- 尚未发生：学生试学、公开发帖、网页部署、收款。GitHub 仓库 `hongyuanzhou453/reading-card-studio` 已同步最新 `master` 并设为公开（仅含公开可追踪内容；`content/private/`、`personal/`、`eng项目迁移包_20261122/`、`.agents/` 均已 `.gitignore` 隔离）。

## 文件从这里找

| 文件 | 用途 |
|---|---|
| [项目入口](./README.md) · [前端组件包](./frontend-kit/README.md) · [文档导航](./docs/README.md) · [脚本说明](./scripts/README.md) | 打开体验、跨项目前端复用、找资料、验证 |
| [决策记录](./docs/decisions/README.md) | D-001–D-024；待决 P 项以登记表为准 |
| [试学包](./docs/pilot/试学包_v0.1.md) · [第一批 60 节计划](./docs/series/第一批60节_生产计划.md) · [题材库](./docs/series/投行变脸/题材库.md) | 试学邀请、生产节奏、变脸选题与验收结论 |
| [研报库架构方案](./docs/library/研报库架构方案_2026-10-22.md) · [诊断与正文层方案](./docs/library/研报库诊断与正文层方案_2026-10-22.md) | 迁库、目录、正文层 L-08 至 L-12 |
| [读图出题规则 v1.2](./docs/specs/读图出题规则_v1_2026-10-24.md) · [读图组件](./docs/specs/读图组件_C-014_2026-10-24.md) | 图表/表格/瀑布图出题；`draft_exhibit.cjs`；`census.cjs`（G-018） |
| [Gemini prompt](./docs/library/gemini/) · [智谱任务卡](./docs/library/zhipu/README.md) | G-002–G-019；Z-002–Z-005（Z-001 作废、Z-006 取消） |

研报源库：`/Volumes/NAMEZY/外资研报/`，默认只读；进入时先读该库 `AGENTS.md` 和 `HANDOFF.md` 顶部的风险提示。

## 进行中与待办

| ID | 任务 | 负责 | 状态 | 下一步 |
|---|---|---|---|---|
| BL-01 / BL-02 / BL-03 | 投行变脸第 1–3 期（大摩小米、德银泡泡玛特、瑞银美光）：导读＋精读＋6 卡 | Antigravity | REVIEW | G-011/G-014/G-015 问题已全改并过检，等你批准（BL-01 封面三选一） |
| E-059 / E-060 / E-061 | 误读点课：腾讯游戏 T01、美团到店 T15、英伟达 H200 T08（各导读＋精读） | Antigravity | REVIEW | G-015 9 条问题已全改并过检，等你批准 |
| E-064 / E-065 / E-066 | 事件导读：德银 CPI（m10）、花旗杰克逊霍尔（m11）、大摩 Salesforce（c06） | Gemini → 验收 | READY（待 G-017） | 跑 G-017 质检 → 你批准 |
| C-014c / C-007 | 读图课 x03（瀑布图）；旧导读 m04、c02（R0d 私有） | Antigravity | REVIEW | 等你批准公开（D-014） |
| 试学分发 / E-009 | 试学页（`deliverables/pilot/`）分发方式与 3–5 位目标学生试学 | 你 | 等你决定 | 选定分发方式并按试学包发邀请 |
| G-018 | **长线**：读图素材普查与录数（15,501 项） | Gemini（用户转交） | 进行中（通过 B0306，3,933/15,501 25.4%，录数 137 核实率 100%，已存档） | 磁盘余 9.7 GiB 已解除停机，可随时“继续 G-018”跑 B0307 |
| G-019 / Z-004 | 智润云端转写（现有 8/104 份 funasr，待转 96 份）；Meta 判断行试做（ZR-META-01/02 已有转写） | Gemini / 智谱 | G-019 READY · Z-004 READY | 插盘并确认付费 Key 后跑 G-019 试点；可派 Z-004 试做 Meta 判断行 |
| G-022 / G-023 | 研报库 v2 只读接入（本仓代码已测通 18/18）；新研报 7,906 篇抽取（4 片） | Antigravity / Gemini | 本仓 DONE · 盘内待核 | 插 `/Volumes/NAMEZY` 后跑真库 v2 回归、重跑 `db_phrase_stats --source v2`、核查 G-023 4 片进度 |
| C-012 | 前端视觉下一批：系列字段与筛选、数字条/声音条、深色 | Antigravity | 待做 | `docs/specs/前端视觉_C-012_2026-10-22.md` |

已完成项（R029 新增：`frontend-kit/` 跨项目前端组件包 + 全局 Skill `rtr-frontend-kit`；R028 验收关闭：G-015、E-067、E-068、Z-002、Z-003、Z-005；以及 E-010–E-066、C-005–C-015、G-002–G-014 等）见 [logs/rounds.md](./logs/rounds.md)。G-016 验收不通过（只留清单与全文）。条款工作按 D-019 暂停。

### 当前文件占用

| 执行者 | 任务 | 允许修改的文件 | 释放条件 |
|---|---|---|---|
| Antigravity | BL-01–03 / 误读点课 / x03 待批 | `content/private/shelf/guides_companies.json`、`close_reading/`、`series/投行变脸/BL-0x/` | 你批准公开后释放 |
| Gemini | G-017；G-018；G-019 | `tmp/gemini/G-017/`；`content/private/exhibits/census_g018/`；`content/private/views/transcripts/`、`asr_log.jsonl`、`tmp/gemini/G-019/` | 交回后验收释放 |
| 智谱 | Z-004（Meta 判断行试做，待派） | `content/private/views/rows/ZR-META-01.json`、`ZR-META-02.json` | 验收后释放 |

## 等你决定

1. 批准公开：BL-01（封面三选一）、BL-02、BL-03、三组误读点课、x03（瀑布图）、C-007（m04/c02）。2. 第 4 期起选题：推荐大摩 · 阿里 `AL-C01` 或大摩 · 特斯拉 `TS-C01`（均在 D-014 优先名单，避开高盛）；另有高盛 · 微软/茅台、小摩 · 腾讯备选。3. 是否允许 A/B/C 类单独成期（D-021）。4. 试学页分发方式（`deliverables/pilot/`）。5. 研报库：插 `/Volumes/NAMEZY` 核查 G-023；7 月后图片版识别方案与预算；P-002/P-014/P-003 见[决策索引](./docs/decisions/README.md#待用户决定)。6. G-019 确认当前 env 中 `GEMINI_API_KEY` 是否为付费项目（或改走千问/百度网盘）；智润内容授权边界（未定前 R0z 只进内部）。

## 下一步

1. 你：插上 `/Volumes/NAMEZY`（解锁 v2 真库回归、G-023 进度核查与 G-019 试点）；拍板上面 1–6；按需转交 G-017 / 续跑 G-018 / 派发 Z-004。
2. Antigravity：待插盘跑 v2 真库回归与 G-023 验收；写美光“买方判断 × 研报原文”对读课（R0z 内部）；推进 C-012 下一批或第 4 期备料。
3. Codex：暂无在跑任务。
