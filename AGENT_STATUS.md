# 商科英语练习室 · 看板

> 每轮先读本文件和 [AGENTS.md](./AGENTS.md)，结束前更新本文件。本文件只放当前状态，控制在 80 行以内。
> 这是唯一的当前进度源；不要把旧交接、模型回复或建议分工当成正在执行的事实。
> 协作细则与模板：[docs/process/协作流程.md](./docs/process/协作流程.md) · 历史轮次与验证记录：[logs/rounds.md](./logs/rounds.md) · 决定：[docs/decisions/](./docs/decisions/README.md)

更新时间：2026-10-23 01:09（Asia/Seoul）

当前轮次：R024（前期准备与派工：E-046 至 E-050 已验收提交；Codex E-051（续跑）、E-052 在跑）

本轮维护者：Claude 会话（配置 claude-opus-5-5，实际服务模型未核实），R024 协调

当前状态：第一批目标 60 节，现有 20 节（公开 11）。BL-01 两节课＋6 张卡片（已带账号水印）待 G-011 与你批准。试学页已加回执卡（E-046 验收通过），见[试学包](./docs/pilot/试学包_v0.1.md)；分发方式等你决定。第 2 期建议德银 · 泡泡玛特（E-050 确认 L3），腾讯 · 游戏不成立。研报库目录 v1.1 已完成；因素表 G-013 退回、G-013b 待转交 Gemini（[诊断与正文层方案](./docs/library/研报库诊断与正文层方案_2026-10-22.md)）。迁库等硬盘（下周）。

状态文件写入者：Claude R024

当前分支：`codex/r011-shelf-landing`（未合并 `master`，未 push，见 P-004）。`content/private/` 是独立的本地 git 仓库。

## 现在是什么情况

- 产品：以 U 盘真实外资投行研报为核心（[D-015](./docs/decisions/D-015-report-core.md)）；只用研报库作来源（D-018）；先跑通试验、条款暂停（D-019）；学员可读原文（D-017，学员区未建）。人群 D-001、每周 8–10 小时 D-002、英文为主 D-005。
- 课程单位是误读点（D-007，[目录](./docs/curriculum/traps.md) 20 条）；每篇 3 题、6 表达、6 填空（D-014）。规则见[课程规则 v1.1](./docs/specs/研报到课程设计规则_2026-10-21.md)、[投行变脸 SOP v1.2](./docs/series/投行变脸/SOP.md)。
- 书架（shelf/v1.1-en，`node scripts/check_shelf.cjs`，16 课 0 error）：公开 11 课；私有待批 IonQ、沃尔玛 c01/c02、m04 导读、bl01 小米导读；原文精读 p-m04、p-c02、p-c04、p-bl01 只在内部页。公开页 `deliverables/web/`，试学入口 `deliverables/pilot/`，内部页 `content/private/build/`。
- 卡片：`scripts/cards/`（cards/v1，出图须在沙箱外跑）。宣传录屏 `scripts/promo/`。
- 研报库只读：目录 v1.1 `content/private/library/catalog_v1_1/`（可读性分级、发布日期、首页评级与目标价、多版本归并）；变脸与逻辑转向探测；`rag_data/reports.db` 迁移前禁止写入（D-012）。7 月 MiMo OCR 的结果在 reports.db；7 月后约 3,354 份图片版无正文。不在 Mac 本机做 OCR。
- 尚未发生：学生试学、公开发帖、网页部署、收款、push。

## 文件从这里找

| 文件 | 用途 |
|---|---|
| [项目入口](./README.md) · [文档导航](./docs/README.md) · [脚本说明](./scripts/README.md) | 打开体验、找资料、按改动选择验证 |
| [决策记录](./docs/decisions/README.md) | D-001–D-021；待决 P 项以登记表为准 |
| [试学包](./docs/pilot/试学包_v0.1.md) · [R023 盘点与派工](./docs/reviews/R023_进度盘点与派工_2026-10-22.md) | 邀请、回执、访谈；上一轮全记录 |
| [第一批 60 节计划](./docs/series/第一批60节_生产计划.md) · [题材库](./docs/series/投行变脸/题材库.md) | 节奏、分工、选题与验收结论 |
| [研报库架构方案](./docs/library/研报库架构方案_2026-10-22.md) · [诊断与正文层方案](./docs/library/研报库诊断与正文层方案_2026-10-22.md) | 迁库、目录、正文层 L-08 至 L-12 |
| [Gemini prompt](./docs/library/gemini/) | G-002–G-013b |

研报源库：`/Volumes/NAMEZY/外资研报/`，默认只读；进入时先读该库 `AGENTS.md` 和 `HANDOFF.md` 顶部的风险提示。

## 进行中与待办

| ID | 任务 | 负责 | 状态 | 下一步 |
|---|---|---|---|---|
| E-051 | 第 2 期写课备料：德银 · 泡泡玛特（精读定位与取文、时间线节点、表达与填空候选、出题角度） | Codex CLI | IN_PROGRESS（首跑停在取文：第 3 段混入侧栏；01:07 续跑） | Claude 验收后写两节课和 6 张卡（你定题后公开） |
| E-052 | 候选证据包：美团 · 瑞银 · 到店竞争；英伟达 · 伯恩斯坦 · 中国 H200 | Codex CLI | IN_PROGRESS（01:03 起） | Claude 验收，交你定第 3 期 |
| 试学分发 | 试学页（deliverables/pilot/）怎么交到同学手里 | 你 | 等你决定 | Claude 把试学页传到外部托管的操作被会话安全检查拦下，未做；由你选择分发方式 |
| BL-01 | 投行变脸第 1 期：两节课＋6 张卡片（内部样片） | Claude | REVIEW | G-011 质检 → 你批准，封面三选一 |
| G-013b / G-011 / G-012 | 因素表逐条阅读重做；BL-01 质检；备料对页核查 | Gemini（用户转交） | READY | prompt 在 docs/library/gemini/ |
| E-009 | 3–5 位目标学生试学 | 你 | READY | 按试学包发邀请；分发方式见上一行 |
| C-012 | 前端视觉下一批：系列字段与筛选、数字条/声音条、深色（回执卡已转给 E-046） | Claude | 待做 | docs/specs/前端视觉_C-012_2026-10-22.md |
| C-013 | 前端动效 v1：按压与波纹、答题对错、证据扫亮、填空逐个、拼句与收藏飞行、展开、回执扫光（[规范](./docs/specs/动效规范_C-013_2026-10-23.md)、[记录](./docs/reviews/C-013_动效v1记录_2026-10-23.md)） | Claude（并行会话） | REVIEW | 你在真机（iPhone、微信）看一遍；演示视频 tmp/codex_runs/C-013/demo/motion_v1_tall.mp4 |
| C-007 | 两篇导读 m04、c02（R0d，私有） | Claude | REVIEW | 等你批准（D-014） |
| E-022 | 事件导读备料（德银 CPI / 花旗杰克逊霍尔 / 大摩 Salesforce） | Codex CLI | DONE | 等你选组，或交 Claude 按热度选 |

已完成项（E-010、E-012–E-050、C-005、C-008–C-010、G-002–G-010 等）见 [logs/rounds.md](./logs/rounds.md)；迁库工具 `scripts/library/migrate/`，入库诊断 [E-049](./docs/library/E-049_入库流程诊断/README.md)。条款工作按 D-019 暂停。

### 当前文件占用

| 执行者 | 任务 | 允许修改的文件 | 释放条件 |
|---|---|---|---|
| Codex CLI | E-051 | close_reading/p-bl02-db-popmart.json 与其 build 文件、db-popmart/lesson_prep.*、tmp/codex_runs/E-051/ | Claude 验收后 |
| Codex CLI | E-052 | meituan/、nvda/ 下新增 evidence.*；content/private/reports/（只新增）；tmp/codex_runs/E-052/ | Claude 验收后 |
| Claude | C-012 下一批 | scripts/templates/（回执部分除外）、scripts/build_pilot.cjs | 下一批完成后释放 |
| Claude（并行会话） | C-013 动效 v1 | scripts/templates/shelf_page.html、pilot_index.html 的动效段与 rr-motion 脚本；scripts/promo/scenes/motion.cjs | 已提交（主仓库 a6216de、私有 1d7f844）；真机看过后释放 |
| Gemini | G-011 / G-012 / G-013b | 只写 tmp/gemini/、content/private/library/factor_table_v1/ | 交回后 Claude 验收 |

## 等你决定

1. BL-01 批准公开、封面三选一。2. 第 2 期定德银 · 泡泡玛特（L3 成立）？腾讯 · 游戏不构成转向，建议改作 T01 误读点课；第 3 期等 E-052。3. 是否允许 A/B/C 类单独成期（D-021）。4. 写课时 Claude 读原文段落会被会话安全检查拦下，弹出确认时请放行。5. 研报库：2026 年 1–3 月研报在不在别处；7 月后图片版用什么识别、预算多少；全文检索放固态硬盘；房地产、金融按行业主题覆盖；迁库后新盘目录布局与数据库写入授权（E-049）。6. 账号名（P-014，水印暂用“读对原文”）、承接方式（P-003）、是否注册商标。7. C-007、E-022、P-004、P-002，见[待用户决定](./docs/decisions/README.md#待用户决定)。8. 试学页的分发方式（见待办表“试学分发”）。

## 下一步

1. 你：按试学包邀请 3–5 位同学；把 G-013b、G-011、G-012、G-010 交给 Gemini；回复上面 1–7。
2. Claude：验收 E-051、E-052；E-051 通过后写第 2 期两节课与卡片（私有，等你定题）。
3. Codex：跑完队列；之后按你对第 2、5 项的答复派下一批。
