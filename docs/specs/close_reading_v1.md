# 原文精读 close_reading/v1

E-023 · 2026-10-22（Asia/Seoul）。依据 [D-014](../decisions/D-014-research-guides.md)、[D-015](../decisions/D-015-report-core.md)、[D-016](../decisions/D-016-student-originals-night-batch.md)。本规格只定义内部实现；学员也直接读真实研报，具体范围与进入方式仍待 P-028。完整课为每课 3 题、6 表达、6 填空。

## 输入与生成物

定位文件：`content/private/close_reading/*.json`，只收顶层 JSON，不递归进入 `drafts/` 或 `build/`。

| 字段 | 约定 |
| --- | --- |
| `schema`、`id` | `close_reading/v1`；唯一的安全课程 ID，字符为小写字母、数字、连字符 |
| `pair_guide` | 同时读取公开与私有书架后，能够找到的 `kind: guide` 课程 ID；从该导读继承 pair 和书架 |
| `rights`、`anchor_rules` | 原定位说明，保留在定位文件，不进入页面 payload |
| `report` | `institution, title, published, pdf_path, pdf_sha256, page_count, source_card`；`published` 为 YYYY-MM-DD，`page_count` 为正整数 |
| `passages` | 非空数组；每项 `id, page, start, end, focus`；唯一 P1/P2…段号；page 是 PDF 的 1-based 页码，位于报告页数范围内；start/end 各为 1–8 个空白分词 |
| `title`（可选） | 英文；未提供时为 `Close reading: ` 加报告标题 |
| `minutes`（可选） | 正数；未提供时为 15 |
| `questions`（草稿可缺） | 完整课恰好 3 道，见下表 |
| `phrases`（草稿可缺） | 完整课恰好 6 项，见下表 |
| `cloze`（草稿可缺） | 完整课恰好 6 题，见下表 |

取文由既有 [本机确定性工具](../../scripts/private/README.md) 完成，本任务不重新取文、不改定位与原文。生成物 `content/private/close_reading/build/<id>.passages.json` 的 schema 为 `close_reading_passages/v1`，包含 `id`、报告 PDF sha256 和 page_count、tool、extracted_at，以及顺序不变的 `passages[].id/page/words/sha256/text`。text 的 sha256 按原始 UTF-8 字节计算，校验锚点时才折叠空白。检查器不访问 PDF、不访问源库或数据库。

## 活动字段

| questions 每项字段 | 约定 |
| --- | --- |
| `id, label, prompt` | 非空字符串，id 在本课唯一；label/prompt 为英文 |
| `passage` | 一个有效段号 |
| `options` | 恰好 3 个非空英文选项 |
| `answer` | 0-based 整数索引，必须在 options 内 |
| `traps, feedback` | 与 options 等长；正确项 trap 必须 null，其他项允许目录中的 T 编号、非空 `lang:` 语言误读，或 null；feedback 为非空英文 |
| `main`（可选） | T 编号、`lang:` 或 null；本格式不接受普通书架中兼容的布尔 main |
| `evidence` | 非空有效段号数组；答对时对应段落高亮 |
| `zh`（可选） | 非空中文辅助字符串，只在 Need Chinese? 中展示 |

| phrases 每项字段 | 约定 |
| --- | --- |
| `key` | 非空字符串，本课唯一 |
| `phrase` | 不超过 6 词；方括号占位符按一个词计，与普通书架 `phraseIn` 共用固定片段顺序匹配、斜线变体、括号和 X/省略号语义 |
| `from` | 仅一个有效段号，如 P2；不抄出处整句，不写 `P2: 引文` |
| `mean` | 非空英文语境释义 |
| `use` | 原创通用英文例句，不冒充机构观点，不编造真实公司事实 |
| `watch` | 点名具体语言误读的英文说明 |
| `zh`（可选） | 非空中文辅助字符串，只在 Need Chinese? 中展示 |

| cloze 字段 | 约定 |
| --- | --- |
| `title` | 非空英文标题 |
| `items` | 恰好 6 项 |
| `items[].phrase_key` | 引用本课六个表达的 key，每个恰好使用一次，不允许未知、重复或漏配 |
| `items[].before/answer/after` | 均为非空英文字符串，拼接后是自然的原创通用练习句；不要虚构真实公司事实 |
| `items[].options` | 非空且无重复的非空英文字符串数组，answer 恰好出现一次 |
| `items[].why` | 非空英文具体语言原因，不用“理解有偏差”等泛化反馈 |
| `zh`、`items[].zh`（可选） | 非空中文辅助字符串，只在 Need Chinese? 中展示 |

## 检查规则

1. **活动数量与完整模式**：缺少 questions、phrases、cloze 任一字段时，默认每个字段给出 `content pending, C-009` 警告；`--require-complete` 将各缺项变为 error。显式 null、空数组、数量错误或任何已写活动畸形，在两种模式中都是 error。完整活动数量必须为 3/6/6，题目 id、表达 key 唯一。即使 content/private 存在但没有精读文件，最终仍需人工确认两课均存在；不能仅凭 0 error 推断两课齐全。
2. **段号**：questions.passage、questions.evidence、phrases.from 必须引用本课定位 passages 的有效 id；from 仅段号；phrase 固定片段必须在该段原文中找到。cloze 必须完整覆盖六个 phrase_key，答案与选项合法。
3. **答案与误读点**：answer 不越界，feedback/traps 等长，正确项 trap 为 null。其他 trap 与 main 只接受 `docs/curriculum/traps.json` 中的 id、`lang:` 或 null。题目为三选一。
4. **语言边界**：title、focus、label、prompt、options、feedback 以及所有活动必需字符串不含中日韩文字（包括日文假名、韩文）。活动中只有名为 zh 的可选字段允许中文；中文辅助默认折叠。原始 passage.text 是确定性取文，不做英文/转述限制。
5. **连续重合**：title/focus/题目文字，以及新写的释义、例句、错因、填空标题、选项与拼接后的完整练习句，对每个原文段调用 `check_shelf.cjs` 的 `longestSharedRun`；连续超过 8 词为 error。短表达和段号不是改写文本。zh 中文辅助不参与英文重合检查。机器检查不替代金融与语言人工核查。
6. **定位/取文一致**：取文文件存在，schema/id 一致；PDF sha256、页数一致；段数、id、page 和顺序一致；每段 text 的 sha256 正确；折叠空白后 text 以 start 开头、以 end 结尾；start/end 各不超过 8 词。不重新验证外部 PDF 当下是否改变（须由取文工具负责）。
7. **导读配对**：pair_guide 必须为 `content/shelf/` 或 `content/private/shelf/` 的 guide。构建时还检查精读 id 不与任一普通书架课冲突。

命令行逐课打印 ok/FAIL，末行 `close readings N · error E · warn W`。有 error 退出 1。私有目录不存在时打印跳过说明，退出 0。加载失败只报字段/元数据错误，不打印原文或锚点。

## 构建、页面与权利边界

只有 internal 构建调用精读加载校验，全部预检通过后才写任一页面（fail closed）。精读项放入配对导读书架的 `close_readings`，字段仅有 id、pair_guide、pair、title、minutes、report 的 institution/title/published/page_count、passages 的 id/page/focus/text，以及 questions/phrases/cloze。缺失活动在页面中分别以空数组/空值标记 pending。定位路径、原文路径、rights、source_card、sha256 均不进入 payload。

页面将精读卡紧跟配对导读，卡片、总进度及 Not done yet 计入精读。原文只通过 textContent 插入，不解析 HTML。阅读题和填空复用普通课的交互逻辑；保存表达复用同一保存控件。中文辅助放在 Need Chinese? 内。

精读只有在 **三道阅读题、六道填空每道都曾答对过** 后才记 done；还须三个活动集合齐全（3/6/6）。只读原文、只做阅读题、只保存表达都不完成；保存表达不是强制动作。逐题反馈、选中答案、曾答对记录和完成状态可刷新恢复。localStorage 不可用时仍能在本次访问内作答和保存，并显示保存不可用提示。

原文当前为 R0，精读 HTML 只写入 `content/private/build/`。精读表达保存在独立的 close.phrasebook 存储键中，经 `#private-book` 内部记录查看；不接入普通 `#book` 的文本复制/receipt 导出。公开页面不带 close_readings，不显示精读卡；构建另扫取文各段前 60 字符（含 JSON 转义形式）以阻止原文意外进入 HTML。取文文件不存在则跳过该附加原文扫描，原有公开权利门禁仍执行。

定位及原文归 C-009/既有取文工具维护。本规格不新增公开出口，不改变逐篇/逐条批准规则，不代表获准部署或传播。

## 验证与 C-009 交接

```sh
node scripts/check_close_reading.cjs
node scripts/test_check_close_reading.cjs
node scripts/build_shelf.cjs
node scripts/check_shelf_browser.cjs --out tmp/codex_runs/E-023/browser
node scripts/check_shelf_learner.cjs --out tmp/codex_runs/E-023/learner
```

C-009 最终落课后必须运行：

```sh
node scripts/check_close_reading.cjs --require-complete
node scripts/build_shelf.cjs
node scripts/check_shelf_browser.cjs --out tmp/codex_runs/E-023/browser-final
node scripts/check_shelf_learner.cjs --out tmp/codex_runs/E-023/learner-final
```

最终夜间验收须核对两课各 3/6/6、严格模式通过，并在两张真实内部页完成阅读题、表达保存、六道填空及刷新恢复。E-023 用原创临时页验证工程完整路径，不代写 p-*.json；草稿模式 0 error 不等于 C-009 内容完成，也不等于人工专业核查通过。

注入测试只使用自编英文夹具，系统临时目录保留并打印路径；浏览器同样保留原创临时页面。实际研报不复制到日志或临时测试目录。tmp/codex_runs/E-023/ 只保存元数据日志、报告及书架截图；非书架截图只进入 `content/private/build/screens/`。若沙箱不允许 Chrome 启动，记录失败并交由 Claude 在沙箱外复跑，不安装依赖、不改沙箱。
