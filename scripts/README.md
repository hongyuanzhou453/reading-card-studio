# 检查与构建

命令均从 `/Users/zhouhongyuan/Desktop/English` 根目录运行。课程检查读取本地数据与证据快照，不联网、不调用模型、不访问外部数据库。当前任务、文件占用与验收状态只看 [AGENT_STATUS.md](../AGENT_STATUS.md)。

## 按改动选择验证

| 改了什么 | 需要运行 |
|---|---|
| 文档 | 本地链接、路径、来源日期和状态核对；`git diff --check` |
| `shelf/v1.1-en` 课程 | `node scripts/check_shelf.cjs`；再构建相关出口；页面变化后跑书架浏览器及学习流程检查 |
| `lesson/v1` 课程 | `node scripts/check_lessons.cjs`；再构建相关出口；页面变化后跑 v0.3 浏览器检查 |
| 检查器或构建代码 | 对应内容检查与注入测试；构建器变化还需核对输出及公开/私有边界 |
| Studio 代码 | 先读 [应用约定](../reading-card-studio/CLAUDE.md)，至少 `cd reading-card-studio && node test.js` |

0 error 是程序检查门槛；`gap` 和数字语境等人工判断仍需记录。不要把历史测试数量写成这次运行结果。仅整理文档无需重建页面、PDF 或跑整套应用测试。

## 书架流程：shelf/v1.1-en

```sh
node scripts/check_shelf.cjs
node scripts/test_check_shelf.cjs
node scripts/build_shelf.cjs public
node scripts/build_shelf.cjs internal
```

| 输入 | 模板 | 输出 |
|---|---|---|
| `content/shelf/*.json` | `templates/shelf_page.html` | `deliverables/web/shelf_*_v0_1.html` |
| 上述公开课 + `content/private/shelf/*.json` | 同上 | `content/private/build/shelf_*_internal_v0_1.html` |

不带参数的 `build_shelf.cjs` 会准备公开和内部两种出口，全部预检通过才写文件。只需公开包时明确传 `public`，不要求本机具备完整私有材料。

已有页面的浏览器检查：

```sh
node scripts/check_shelf_browser.cjs --out tmp/shelf_checks/browser
node scripts/check_shelf_learner.cjs --out tmp/shelf_checks/learner
```

两者默认检查本机的公开与内部书架页面；缺少私有材料时不能据此声称全量检查通过。需要现有 Playwright 和 Chrome；可用 `--chromium` 指定已安装浏览器。报告和截图写到 `--out`，不要覆盖别的 Agent 的验证目录。脚本会先核对页面和当前数据，不以旧页面代替新构建。

## 逐课流程：lesson/v1

```sh
node scripts/check_lessons.cjs
node scripts/test_check_lessons.cjs
node scripts/build_web.cjs public
node scripts/build_web.cjs internal
```

| 输入 | 模板 | 输出 |
|---|---|---|
| `content/lessons/*.json` | `templates/lesson_page.html` | `deliverables/web/read_the_research_v0_3.html` |
| 上述公开课 + `content/private/lessons/*.json` | 同上 | `content/private/build/read_the_research_internal_v0_3.html` |

只检查公开课是否满足公开出口时，明确列出公开文件；不带文件参数的检查默认会收集私有课，它们被公开门禁拒绝是预期行为：

```sh
node scripts/check_lessons.cjs --channel public_web content/lessons/*.json
```

已有 v0.3 页面的浏览器检查：

```sh
node scripts/browser_check_web.cjs deliverables/web/read_the_research_v0_3.html content/private/build/read_the_research_internal_v0_3.html --out tmp/browser_check_web
```

此脚本需要 Node 可解析到 Playwright；可选 `--chromium` 指定现有 Chrome。缺少私有页时只传公开页；未执行的内部路径要另行标明。内容规范见 [lesson/v1](../docs/specs/lesson_v1.md)；格式并入仍[待确认](../docs/specs/书架格式并入方案_2026-10-21.md)。

## 第 01 期 PDF

`build_macro_pack.py` 读取 `docs/macro_issue01/content.json`，生成 `deliverables/macro_english_issue01_v0_1/` 下三份文件，并写回 `docs/macro_issue01/layout_checks.json`。来源检查和产物清单需另行核对、更新。它依赖 ReportLab 和脚本指定的 macOS 字体，不是无依赖的通用构建器。

需要重建该期 PDF 时，在已具备依赖的 Python 环境中运行：

```sh
python3 -B scripts/build_macro_pack.py
```

重建后按[本期来源说明](../docs/macro_issue01/source_notes.md)和[产物清单](../docs/macro_issue01/artifact_manifest.json)核对 PDF、页数、末页与关键页布局，并核对清单中的哈希、版本和范围；不把脚本退出成功当成视觉验收。文档整理不触发重建。

## 研报与私有工具

| 位置 | 用途与前置条件 |
|---|---|
| `library/db_readonly.py` | 数据库只读入口（支持旧库 `stat/schema/sql` 与 v2 `v2-stat/v2-sql`）；必须使用写保护证明与运行前后文件核对；离线回归 `PYTHONDONTWRITEBYTECODE=1 python3 -B scripts/library/test_db_readonly.py` |
| `library/db_phrase_stats.py`、`library/db_coverage.py` | 全库表达统计（`--source v2` 按 `meta.db` `text_id = id` 读分片正文，保留 `--source v1`）、覆盖对账；不作为日常文档检查运行 |
| `library/inventory.py`、`terms_scan.py`、`terms_ai_mentions.py`、`phrase_mine.py`、`phrase_lookup.py`、`radar.py` | R010 元数据/条款/短语/选题工具，参数和历史结果见[使用记录](../docs/library/研报库使用记录_2026-10-21.md) |
| [private/README.md](./private/README.md) | 按私有定位从 PDF 取文，正文只进私有构建；包含依赖、写保护与测试说明 |
| `ops/rag_db_verify.py` | D-012 历史只读核验工具；运行前先读[核验记录](../docs/reviews/研报库数据库核验_2026-10-21.md)，不当成修库或迁移命令 |
| `migrate_v02_to_v1.cjs` | R009 五课迁移脚本，会写课程；已有产物不重复迁移，不代替书架格式并入方案 |

外部源库默认只读。进入前先读该库 `AGENTS.md` 和 `HANDOFF.md` 风险提示；本说明不授权扫描整库或迁移数据库。Python 运行推荐 `python3 -B`，缓存留在本地并由根 `.gitignore` 忽略。

根目录 `start_learning_ecosystem.sh` 会启动研报库服务并强制结束占用 8765/4870 的进程。D-012 期间不使用它作为日常入口；静态页直接打开，Studio 按[项目总览](../README.md)单独启动。
