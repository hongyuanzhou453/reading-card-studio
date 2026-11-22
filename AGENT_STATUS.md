# 商科英语练习室 · 看板

> 每轮先读本文件和 [AGENTS.md](./AGENTS.md)，结束前更新本文件。本文件只放当前状态，控制在 80 行以内。
> 这是唯一的当前进度源；不要把旧交接、模型回复或建议分工当成正在执行的事实。
> 协作细则与模板：[docs/process/协作流程.md](./docs/process/协作流程.md) · 历史轮次与验证记录：[logs/rounds.md](./logs/rounds.md) · 决定：[docs/decisions/](./docs/decisions/README.md)

更新时间：2026-10-30 10:45（Asia/Seoul）

当前轮次：R027（10-28：D-024 智润并入 eng 作素材层、讲座转写交云端；Gemini 长线卡 G-019 与云端转写脚本）；R026（10-27：C-015 智润接入方案与美光试点）

本轮维护者：Claude 会话（配置 claude-opus-5-5，实际服务模型未核实），R027；状态文件写入者：Claude R027

当前状态：第一批目标 60 节，现有 39 节（公开 13）。BL-01、BL-02 质检问题已改，待你批准；BL-03（瑞银 · 美光）、三组误读点课、三组事件导读已并入，待 Gemini 质检（G-015、G-017）；读图课 x03（瀑布图）待你批准。试学页分发方式后续再定。研报库目录 v1.1 已完成；Gemini 的全库筛题 G-016 验收不通过（[验收记录](./docs/library/gemini/G-016_验收记录_2026-10-25.md)），只留用清单与全文，筛题改由 Codex；Gemini 改做长线 G-018（读图素材普查与录数，脚本逐项核对）。迁库等硬盘（本周）。智润课程并入作素材层（D-024），讲座转写交 Gemini 云端做（G-019，等 key）。

当前分支：`codex/r011-shelf-landing`（未合并 `master`，未 push，见 P-004）。`content/private/` 是独立的本地 git 仓库。

## 现在是什么情况

- 产品：以 U 盘真实外资投行研报为核心（[D-015](./docs/decisions/D-015-report-core.md)）；只用研报库作来源（D-018）；先跑通试验、条款暂停（D-019）；学员可读原文（D-017，学员区未建）；智润讲座只作素材层，提供买方观点与选题线索，不作数字出处（D-024，R0z 只进内部）。人群 D-001、每周 8–10 小时 D-002、英文为主 D-005。
- 课程单位是误读点（D-007，[目录](./docs/curriculum/traps.md) 20 条）；每篇 3 题、6 表达、6 填空（D-014）。规则见[课程规则 v1.1](./docs/specs/研报到课程设计规则_2026-10-21.md)、[投行变脸 SOP v1.2](./docs/series/投行变脸/SOP.md)。
- 书架（shelf/v1.1-en，`node scripts/check_shelf.cjs`，27 课 0 error）：公开 13 课（含读图课 x01 柱线图、x02 表格，D-023 批准）；私有待批 IonQ、读图课 x03（瀑布图）、沃尔玛 c01/c02、m04 导读、bl01–bl03 导读、误读点导读（腾讯、美团、英伟达）、事件导读 m10（德银 CPI）、m11（花旗杰克逊霍尔）、c06（大摩 Salesforce）；原文精读 12 节只在内部页。时间线支持 L3 两面节点（condition，显示 Two edges）。公开页 `deliverables/web/`，试学入口 `deliverables/pilot/`，内部页 `content/private/build/`。
- 卡片：`scripts/cards/`（cards/v1，出图须在沙箱外跑）。宣传录屏 `scripts/promo/`。
- 研报库只读：目录 v1.1 `content/private/library/catalog_v1_1/`（可读性分级、发布日期、首页评级与目标价、多版本归并）；变脸与逻辑转向探测；`rag_data/reports.db` 迁移前禁止写入（D-012）。7 月 MiMo OCR 的结果在 reports.db；7 月后约 3,354 份图片版无正文。不在 Mac 本机做 OCR。
- 尚未发生：学生试学、公开发帖、网页部署、收款、push。

## 文件从这里找

| 文件 | 用途 |
|---|---|
| [项目入口](./README.md) · [文档导航](./docs/README.md) · [脚本说明](./scripts/README.md) | 打开体验、找资料、按改动选择验证 |
| [决策记录](./docs/decisions/README.md) | D-001–D-024；待决 P 项以登记表为准 |
| [试学包](./docs/pilot/试学包_v0.1.md) · [R023 盘点与派工](./docs/reviews/R023_进度盘点与派工_2026-10-22.md) | 邀请、回执、访谈；上一轮全记录 |
| [第一批 60 节计划](./docs/series/第一批60节_生产计划.md) · [题材库](./docs/series/投行变脸/题材库.md) | 节奏、分工、选题与验收结论 |
| [研报库架构方案](./docs/library/研报库架构方案_2026-10-22.md) · [诊断与正文层方案](./docs/library/研报库诊断与正文层方案_2026-10-22.md) | 迁库、目录、正文层 L-08 至 L-12 |
| [读图出题规则 v1.2](./docs/specs/读图出题规则_v1_2026-10-24.md) · [读图组件](./docs/specs/读图组件_C-014_2026-10-24.md) | 研报图表、表格与瀑布图怎么选、录数、出题（题型库 X-01–X-11、找图 F-01–F-09）；录数后跑 `scripts/exhibits/draft_exhibit.cjs`；全库普查 `census.cjs`（G-018） |
| [Gemini prompt](./docs/library/gemini/) | G-002–G-019 |

研报源库：`/Volumes/NAMEZY/外资研报/`，默认只读；进入时先读该库 `AGENTS.md` 和 `HANDOFF.md` 顶部的风险提示。

## 进行中与待办

| ID | 任务 | 负责 | 状态 | 下一步 |
|---|---|---|---|---|
| BL-02 | 投行变脸第 2 期 · 德银 · 泡泡玛特：导读课 bl02（Claude）＋精读课 p-bl02（E-053 Codex 起草，Claude 审）＋6 张卡 | Claude＋Codex | REVIEW | G-014 的 6 条问题已改，等你批准；清单 BL-02/checklist.md |
| BL-03 | 投行变脸第 3 期 · 瑞银 · 美光长约（L3，你 10-23 定）：导读课 bl03 与 6 张卡（Claude）、精读课 p-bl03（E-058 起草，Claude 审）均已并入 | Claude＋Codex | REVIEW | G-015 质检 → 你批准 |
| E-059 / E-060 / E-061 | 误读点课（你 10-23 定开）：腾讯 · 游戏 T01、美团 · 到店 T15、英伟达 · H200 T08，各一节导读＋一节精读；Codex 起草、Claude 审改，均已并入 | Codex CLI → Claude | REVIEW | G-015 质检 → 你批准 |
| 试学分发 | 试学页（deliverables/pilot/）怎么交到同学手里 | 你 | 等你决定 | Claude 把试学页传到外部托管的操作被会话安全检查拦下，未做；由你选择分发方式 |
| BL-01 | 投行变脸第 1 期：两节课＋6 张卡片（内部样片） | Claude | REVIEW | G-011 问题已改，等你批准，封面三选一 |
| G-016 | Gemini 长线筛题（26 个对象） | Gemini | 验收不通过 | 候选等级判错、后半程模板化；只留用清单与全文（见验收记录） |
| G-015 / G-017 | Gemini 质检：BL-03 与三组误读点课（G-015，8 节；10-24 22:20 已交回 9 条，tmp/gemini/G-015/）；三组事件导读（G-017，6 节） | Gemini（用户转交） | G-015 REVIEW · G-017 READY | Claude 验收 G-015；G-017 可另开会话跑 |
| G-018 | **长线**：读图素材普查与录数。已抽全文的 1,018 份研报、15,501 张带编号的图表按档排队：逐页看图分类；组件能画、数字全印、大小在范围内的照抄录数。`census.cjs` 逐项核对；说“继续 G-018”续跑 | Gemini（用户转交） | 进行中（通过 B0306，完成 3,933/15,501 项 25.4%，录数 137 项核实率 100%，告警 0 批） | 磁盘剩余 2.5GB 触发脚本安全停机（需 ≥3GB），等待磁盘清理后继续 B0307 |
| E-009 | 3–5 位目标学生试学 | 你 | READY | 按试学包发邀请；分发方式见上一行 |
| C-015 / G-019 / Z-002–Z-005 | 智润并入 eng 作素材层（D-024，10-28）：美光试点（三期转写＋57 行买方判断＋与研报因素表配对）、实体表；讲座转写改由 Gemini 云端做（G-019：`transcribe_gemini.py`，千问、百度网盘导出可替代；离线 26 项测试、模拟全流程、真实接口连通已验证）；智谱做因素词典、配对器、Meta 试做、专题页（Z-001 作废、Z-006 取消）。[方案](./docs/reviews/C-015_智润接入与贯通方案_2026-10-27.md) §7 | Claude → Gemini、智谱 | C-015 REVIEW · G-019 READY（等 key）· Z READY | 你：在启动 Gemini 的终端设 GEMINI_API_KEY 后交 G-019；Z-002 交智谱 |
| C-012 | 前端视觉下一批：系列字段与筛选、数字条/声音条、深色（回执卡已转给 E-046） | Claude | 待做 | docs/specs/前端视觉_C-012_2026-10-22.md |
| C-014 / C-014b / C-014c | 读图组件：柱线图（C-014）、印出的表格（C-014b）、瀑布图（C-014c：同一报告图表 2，582 GW 一步步扣到 170 GW）（[规范](./docs/specs/读图组件_C-014_2026-10-24.md)、记录 [C-014](./docs/reviews/C-014_读图记录_2026-10-24.md) · [C-014b](./docs/reviews/C-014b_表格组件记录_2026-10-24.md) · [C-014c](./docs/reviews/C-014c_瀑布图记录_2026-10-25.md)）；x01、x02 已公开（D-023），x03 在内部页 | Claude（并行会话） | REVIEW | x03 等你批准（D-014）；部署与发布另行确认 |
| C-007 | 两篇导读 m04、c02（R0d，私有） | Claude | REVIEW | 等你批准（D-014） |
| E-064 / E-065 / E-066 | 事件导读（你 10-24 交 Claude 选组，三组都做）：德银 · 美国 8 月 CPI（与官方课 m07-cpi 成对）、花旗 · 杰克逊霍尔（沃什讲话）、大摩 · Salesforce 二季度；各一节导读＋一节原文精读；Codex 起草，Claude 审改，10-25 已并入 | Codex CLI → Claude | REVIEW | G-017 质检 → 你批准 |
| E-067 / E-068 | 第 4 期起逐页筛题（借用 G-016 的清单与全文）：特斯拉、阿里巴巴（E-067）；英伟达全因素、腾讯全因素（E-068）。自报：特斯拉 L3 1 条、阿里 L3 2 条；英伟达不成立、腾讯 L3 1 条 | Codex CLI | REVIEW（10-25 10:36、10:44 交回） | Claude 验收 → 题材库 |

已完成项（E-010、E-012–E-057、E-062–E-063（第 4 期备料，储备）、E-064–E-066（事件导读）、C-005、C-008–C-010、C-013、G-002–G-012、G-014 等）见 [logs/rounds.md](./logs/rounds.md)；迁库工具 `scripts/library/migrate/`，入库诊断 [E-049](./docs/library/E-049_入库流程诊断/README.md)。条款工作按 D-019 暂停。

### 当前文件占用

| 执行者 | 任务 | 允许修改的文件 | 释放条件 |
|---|---|---|---|
| Claude | BL-01、BL-02、BL-03 课程与卡片；误读点课并入 | guides_companies.json（bl01–bl03 及误读点导读并入）、close_reading/ 下 p-bl0x 与并入的 p-r0d-*、shelf/drafts/ 与 close_reading/drafts/（并入后移入 merged/）、series/投行变脸/BL-0x/ | 你批准后释放 |
| Claude | C-012 下一批 | scripts/templates/（回执部分除外）、scripts/build_pilot.cjs | 下一批完成后释放 |
| Gemini | G-017；G-018；G-019 | tmp/gemini/G-017/；content/private/exhibits/census_g018/ 下 items/、batches/、selfcheck/、progress.*、summary.md，tmp/gemini/G-018/；G-019：content/private/views/transcripts/（新文件与 alt/）、asr_log.jsonl、tmp/views/、tmp/gemini/G-019/ | 交回后 Claude 验收 |
| Claude＋智谱 | C-015；Z-002–Z-005 | scripts/views/、scripts/hub/、docs/specs/view_v1.md、docs/library/zhipu/、ZHIPU.md；content/private/views/（转写稿归 G-019）、content/private/index/、content/private/build/hub/（各卡只改卡上列的文件）；智润仓库只读（Z-006 已取消） | 各卡由 Claude 验收后释放 |

## 等你决定

1. BL-01、BL-02 批准公开（BL-01 封面三选一；G-011、G-014 的问题已改）。2. 第 4 期起：备选高盛 · 微软内部算力配置（L3）、高盛 · 茅台直营配额（L3，与泡泡玛特题材相近，建议隔开）。3. 是否允许 A/B/C 类单独成期（D-021）。4. 写课时 Claude 读原文段落会被会话安全检查拦下，弹出确认时请放行。5. 研报库：2026 年 1–3 月研报在不在别处；7 月后图片版用什么识别、预算多少；全文检索放固态硬盘；房地产、金融按行业主题覆盖；迁库后新盘目录布局与数据库写入授权（E-049）。6. 账号名（P-014，水印暂用“读对原文”）、承接方式（P-003）、是否注册商标。7. C-007、P-004、P-002，见[待用户决定](./docs/decisions/README.md#待用户决定)。8. 试学页的分发方式（见待办表“试学分发”）。9. 读图课 x03（瀑布图，[C-014c 记录](./docs/reviews/C-014c_瀑布图记录_2026-10-25.md)）是否批准公开。 10. C-015 第 6、7 节：G-019 用哪把 key（或说“G-019 用 CLI／用千问”）；智润内容能否公开（授权，未定前 R0z 只进内部）；书架格式并入；学员本机学习记录页。（10-28 已定：两课合并以 eng 为主、转写交云端，D-024）

## 下一步

1. 你：把 G-018 交给 Gemini（长线；G-017 可另开会话）；设 GEMINI_API_KEY 后把 G-019 交给 Gemini（可与 G-018 分开会话）；把 Z-002 交给智谱；回复上面 1–10。
2. Claude：验收 G-015、E-067、E-068；G-018 分档验收；G-019 试点验收（定比对阈值）；C-012 下一批；验收智谱 Z 卡；写美光“买方判断 × 研报原文”对读课（R0z，内部）。
3. Codex：暂无在跑任务。
