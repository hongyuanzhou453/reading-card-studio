# 内容目录

核心学习内容来自用户 U 盘数据库中的真实外资投行研报，源库为 `/Volumes/NAMEZY/外资研报/`，按 [D-015](../docs/decisions/D-015-report-core.md)执行。选题、原文阅读、表达与论证练习从实际研报出发；官方报告和公司披露用于配套理解与核对。

这里保存课程输入与证据；生成页面放在 `deliverables/web/` 或私有构建目录。任务归属和批准状态以[看板](../AGENT_STATUS.md)与[决策登记](../docs/decisions/README.md)为准。

## 真实研报学习入口

研报导读的本机内部页面在 `private/build/shelf_macro_internal_v0_1.html` 和 `private/build/shelf_companies_internal_v0_1.html`。来源与核对证据见[研报导读 C-007 记录](../docs/reviews/研报导读C-007记录_2026-10-21.md)；课程和题目完成状态查根看板。

原文精读定位在 `private/close_reading/`，通过[本机取文工具](../scripts/private/README.md)生成私有原文段落。先用[只读数据库工具](../docs/library/研报数据库只读接入_2026-10-21.md)检索、定位报告；数据库未覆盖的材料按对应 PDF 取文，不改源库。

## 数据放在哪里

| 目录 | 内容 | 检查与输出 |
|---|---|---|
| `shelf/` | `shelf/v1.1-en` 公开书架容器与课程 | `check_shelf.cjs` → `build_shelf.cjs public` |
| `lessons/` | `lesson/v1` 的 R2/R3 逐课文件 | `check_lessons.cjs` → `build_web.cjs public` |
| `evidence/` | 公开课程引用的原始文本快照及来源元数据 | 两种检查器逐字核对，不在检查时联网抓取 |
| `expressions/` | 表达库；`bank_v1.json` 为 R0d、P-027 待批 | 入主仓库不等于获准公开使用，不直接作为对外交付物 |
| `private/` | 私有课程、研报/快照、待批书架、精读定位及构建 | 独立本地 Git，根仓库忽略；不加入公开包 |

## 两套课程流程

书架流程：`shelf/*.json` → `scripts/check_shelf.cjs` → `scripts/templates/shelf_page.html` → `deliverables/web/shelf_*_v0_1.html`。内部构建还读取 `private/shelf/`，输出到 `private/build/`。

逐课流程：`lessons/*.json` → `scripts/check_lessons.cjs` → `scripts/templates/lesson_page.html` → `deliverables/web/read_the_research_v0_3.html`。内部构建还读取 `private/lessons/`，输出到 `private/build/`。

同一来源可以出现在两种格式里，不能把两套课数当成不同材料的篇数。格式并入仍是[待确认的工程方案](../docs/specs/书架格式并入方案_2026-10-21.md)，不做双向同步或自动迁移。

## 私有边界

学员也直接读真实研报原文，具体范围与进入方式按 [D-016](../docs/decisions/D-016-student-originals-night-batch.md)/P-028 后续确定。R0 原文当前输出在内部构建，不能把这个工程位置写成永久仅供主理人使用的限制。R1 引文默认待批；D-014/D-013b 允许 R0d 导读在检查通过、用户逐篇批准后公开。当前待批课继续留在 `private/shelf/`，不能通过移动文件或改字段代替批准。

`lesson/v1` 公开检查器仍只接受 R2/R3；书架检查器另有 R1/R0d 批准记录检查。具体实现不能互相冒充。

私有精读定位在 `private/close_reading/`，按 [本机取文工具说明](../scripts/private/README.md)生成 `private/close_reading/build/`；不向公开页面或临时公共目录输出原文。

## 修改前后

先读[课程设计规则](../docs/specs/研报到课程设计规则_2026-10-21.md)、[误读点目录](../docs/curriculum/traps.md)与对应数据规范。改完运行[相应检查](../scripts/README.md)，人工复核数字的单位、期间、出处和推理。0 error 不能代替人工内容验收；`gap` 必须保留说明。
