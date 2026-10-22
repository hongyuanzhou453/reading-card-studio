# 投行变脸卡片工具（cards/v1）

本目录结构：`check_cards.cjs` 校验文案，`render_cards.cjs` 生成卡片 HTML 与 PNG，`render_poster.cjs` 从误读目录生成海报，`brand.json` 保存账号名，`tokens.json` 保存设计令牌快照，`test_check_cards.cjs` 做无浏览器测试；`fixtures/valid.json` 是完整虚构样例，`fixtures/invalid_cases.json` 按 JSON 路径修改它，形成可独立执行的反例。除 Node 内置模块外，只复用本机已有 Playwright 与 Chrome，不安装依赖。

输入、规则、完整样例和验证方法见下文。产物默认写到输入文件同级 `cards/`，指定 `--out` 时写到该目录。工具不代表批准发布。

## 使用

从工作区根目录运行：

```sh
node scripts/cards/test_check_cards.cjs
node scripts/cards/check_cards.cjs scripts/cards/fixtures/valid.json
node scripts/cards/render_cards.cjs scripts/cards/fixtures/valid.json --out tmp/codex_runs/E-010/out
node scripts/cards/render_cards.cjs content/private/series/投行变脸/BL-01/cards.json
node scripts/cards/render_poster.cjs
```

检查失败会打印 `卡片序号 + JSON字段路径 + 规则代码 + 原因` 并退出 1，顶层字段标为“顶层”。渲染器先调用同一个检查器；失败时不创建输出目录、不启动浏览器。HTML 生成函数 `buildHtml(data)` 可直接导入，也会先检查。

渲染器只尝试一次 `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`。Playwright 查找顺序沿用 `../check_shelf_browser.cjs`：现有模块、`tmp/browser_check_web/node_modules/playwright`、`/private/tmp/node_modules/playwright`、用户 `.npm/_npx/` 缓存。Chrome 路径沿用 `../promo/record_demo.cjs` 的默认值。缺依赖或启动失败时记录报告、退出 1，不安装、不换浏览器、不调整沙箱参数。

## 账号名与误读图谱

改名只需修改 [brand.json](./brand.json) 的 `handle`，再重新运行渲染命令，不需改卡片数据或脚本。当前为“读对原文”，`status: pending`、`note` 记录账号名待用户定（P-014）；两者不显示在图上，也不代替卡片的 `approval`。`handle` 必须是字符串，空字符串或只有空白时不显示。水印文本经过 HTML 转义。

六张卡的水印位于顶部色带最右侧，22px 小字，内部样片角标保留在它左侧。海报的水印位于底部免责句上方、靠右，同样使用22px本地字体。

海报固定从 [traps.md](../../docs/curriculum/traps.md) 的四张表逐行读取编号、英文名、中文名、检查问题、常见信号词，不读取 `traps.json` 或复制一份目录。表头、分隔行、列数、五个字段非空及 T01–T20 唯一连续升序均需通过；不是恰好20条就报错退出，在失败时不写输出、不启动浏览器。表格中的文字原样转义显示；支持 CRLF 与转义竖线。

默认输出目录 `content/private/posters/traps/`；可用 `node scripts/cards/render_poster.cjs --out tmp/codex_runs/E-047/posters` 指定其他目录。目录结构固定为 `traps-T01-T10.html/.png`、`traps-T11-T20.html/.png`、`contact_sheet.png`、`render_report.json`。每张海报1242×1656，2列×5行；顶部写“20 种误读 · 1/2”或“20 种误读 · 2/2”，底部固定免责句和账号名。拼图为2列×1行、1242×828。

海报直接复用卡片的令牌、字体栈、`inspectLayout` 溢出算法和 CDP 实际字体采集，离线渲染；两页均通过后才写 PNG。报告含解析条数、全部编号、分组、品牌配置、尺寸、溢出字段、字体及 `png_written`。浏览器未启动时几何与字体均为 `null`，不能把 HTML 或旧 PNG 当成本次出图成功。启动失败即停止，交由 Claude 在沙箱外运行上述 BL-01 与海报命令并目视检查。

## 数据格式

所有文字字段均为非空字符串。卡片用 `type` 区分，顺序固定；数组长度和数字类型不能用字符串代替。字符数按 Unicode 码点计，去掉所有 JavaScript `\s` 空白后每个字符计 1，英文标点也计数。

| 顶层字段 | 约束 |
|---|---|
| `schema` | 固定 `cards/v1` |
| `series` / `issue` | 系列名 / 期号（如 `BL-01`） |
| `grade` | `L1` / `L2` / `L3` / `A` / `B` / `C` |
| `institution` | 中文机构名，用于匹配卡内观点归属 |
| `family` | `companies` / `macro` |
| `shelf_code` / `shelf_name` | 顶部家族色带中的代码 / 名称 |
| `approval` | `pending` / `approved`；pending 显示“内部样片 · 未发布” |
| `source_line` | 英文“机构 · 报告 · 日期范围”，每张底部显示 |
| `post` | 发布配文，≤300 字；不印在六张图上，但参与检查 |
| `cards` | 固定六张对象，顺序如下 |

| 序号 / type | 必填字段与上限 |
|---|---|
| 1 / `cover` | `title` ≤22；`contrast` 恰好2项，每项≤16 |
| 2 / `timeline` | `nodes` 3–5项；每项 `date`、`text` ≤20、`reason`、`stance` |
| 3 / `quiz` | `question` ≤40；`options` 恰好3项，每项≤15；`answer_index` 整数0–2 |
| 4 / `answer` | `text` ≤80；`trap` 为 [误读点目录](../../docs/curriculum/traps.md) 中的 T01–T20 |
| 5 / `expression` | `en` ≤40；`zh` ≤30；`example` ≤120（英文原创例句） |
| 6 / `entry` | `text` ≤40 |

节点日期必须是有效日历日期 `YYYY-MM` 或 `YYYY-MM-DD`，严格升序；月份按当月1日比较，`2026-01` 与 `2026-01-01` 视为同一天。`reason` 必须非空且是 `text` 的原样子串，渲染时高亮第一次出现的位置。`stance` 仅允许：

| 值 | 显示 |
|---|---|
| `tailwind` | ↑ Tailwind |
| `headwind` | ↓ Headwind |
| `manageable` | → Manageable |
| `easing` | ↘ Easing |
| `neutral` | · Neutral |

L1/L2/L3 必须同时有 headwind 和 tailwind/manageable/easing 中至少一个，否则报“时间线没有逻辑转向”。A/B/C 仍检查日期、数量和 stance，不要求逻辑转向。

封面的标题与两项反差中，禁用“目标价”字样、币种紧挨数字，以及买入、卖出、增持、减持、超配、低配、Buy、Sell、Overweight、Underweight。英文评级忽略大小写，按英文单词边界匹配，避免误伤 buyer、seller。币种为港元、美元、元、HK$、US$、$、HKD、USD、RMB、CNY，支持前置/后置、小数和千分位，英文币种忽略大小写；按任务卡定义只匹配紧挨数字的写法。

时间线每个节点分别核查归属；其他卡以整张为范围。出现评级、上述数字或“目标价”，同一范围内必须有“该行”或完整 `institution` 值。顶层的机构、来源或其他节点不能代替归属。`post` 和 `source_line` 不执行节点/卡片归属规则，但接受全局禁用词检查。

所有字符串值（包括嵌套扩展字段、post 和 source_line）禁用：拙劣、打脸、翻车、割韭菜、神预测、独家、重磅、爆款、华尔街级；要不要买、抄底、建议买入、建议卖出、可以买、赶紧上车；U+1F000–U+1FAFF、U+2600–U+27BF、U+FE0F。方向箭头不在这些范围内。

## 输出与溢出检查

输出 `01-cover` 到 `06-entry` 的六份 HTML 与六张 1242×1656 PNG；`contact_sheet.png` 为3列×2行的1242×1104缩略拼图；`render_report.json` 保存运行状态、每张文件名、尺寸、溢出字段和实际字体。HTML 行内 CSS、自包含，无标志、图片、脚本、字体文件或外部资源。拼图在内存中用六张 PNG 的 data URL 合成。

每张底部按两个文字区块显示英文来源和写死的免责句：`English reading practice, not investment advice. AI-assisted.`。长来源可换行；若不适合底部空间，会触发溢出错误。小测 HTML 只有问题和 A/B/C，不含答案索引；答案卡从小测的索引读取正确字母。

浏览器离线打开 file URL，等待本地字体就绪。检测每个包含文字的元素：纵/横 scroll 溢出、元素包围盒超出卡片或父容器、文字行超出自身元素或卡片。包围盒容差1 CSS像素以避免浮点舍入；scroll 检测无容差。六张都检查通过后才开始保存 PNG，溢出会 exit 1，报告列明卡片与字段。错误前已存在的文件保留，不主动清理目录；以本次报告的 `png_written` / `contact_sheet.written` 判断是否成功，不能只看旧图片是否存在。

`tokens.json` 逐项复制14个令牌，记录来源和复制日期；测试读取源文件所有 `:root`，按 CSS 顺序取最后的值比对，值改变就提示同步。字体栈保留原顺序，在尚未包含中文回退的栈里、通用字体族之前加 `"PingFang SC"`。报告同时记录 CSS 字体栈与 Chrome CDP `CSS.getPlatformFontsForNode` 返回的实际字体、字形数；无法取得字体信息时失败，不把 CSS 声明当成实际字体。Chrome 未启动时，尺寸、溢出与字体保持 `null`，不宣称检查通过。

## 反例与验证对应表

`fixtures/invalid_cases.json` 有131个具名反例：以 `valid.json` 为基底，按 `patches` 中的路径设置/移除内存字段；`expected` 指定必须命中的规则与字段。测试逐一生成完整 JSON 到 `tmp/codex_runs/E-047/test-artifacts/run-*/`，分别验证 API 结果、CLI exit 1、卡片序号和字段。不会删除测试目录或修改基底。

| 规则 | 具名反例（同前缀的一组均执行） |
|---|---|
| schema、六张与固定顺序、对象类型 | `schema-wrong`、`cards-count`、`card-order`、`card-object`、`node-object` |
| 顶层必填、卡片必填、非空文字 | `missing-*`、`missing-card-*`、`blank-title`、`contrast-type`、`option-type` |
| 等级、家族、批准状态枚举 | `enum-grade`、`enum-family`、`enum-approval` |
| 反差/选项数量、答案整数范围、误读点 | `contrast-count`、`options-count`、`answer-index-*`、`missing-answer-index`、`trap-*`、`missing-trap` |
| 全部11类字数上限 | `length-cover-title`、`length-contrast`、`length-node-text`、`length-quiz-question`、`length-quiz-option`、`length-answer-text`、`length-expression-en`、`length-expression-zh`、`length-expression-example`、`length-entry`、`length-post` |
| 时间线3–5节点、日期格式/有效性/严格升序 | `timeline-count-2/6`、`date-format`、`date-calendar`、`date-non-leap`、`date-invalid-month`、`date-year-zero`、`date-equal`、`date-descending`、`date-mixed-same-day` |
| stance、reason非空与子串、逻辑转向 | `stance-invalid`、`missing-stance`、`reason-empty`、`reason-not-substring`、`turn-no-headwind`、`turn-no-positive`、`turn-neutral-only` |
| 封面禁用全部10个评级词 | `cover-rating-1` 至 `cover-rating-10`、`cover-contrast-rating` |
| 封面禁用10种币种数字的前后写法、“目标价” | `cover-price-*`（20个数字例＋1个文字例） |
| 节点/卡片观点归属与隔离 | `node-rating-no-attribution`、`node-price-no-attribution`、`answer-rating-no-attribution`、`quiz-price-no-attribution`、`expression-price-no-attribution`、`entry-rating-no-attribution`、`attribution-cannot-cross-nodes` |
| 9个禁用词、来源行与嵌套文字 | `banned-*`（含 `banned-source-line`、`banned-nested-extension`） |
| 6种投资建议说法 | `advice-*` |
| 表情范围边界与变体选择符 | `emoji-supplement-start/end`、`emoji-symbol-start/end`、`emoji-variation-selector` |

此外无浏览器测试验证：字数恰好到上限、所有等级和误读点、正向 stance、5节点、混合月/日排序、正确归属、英文单词边界、每张 HTML 的来源/免责/角标/尺寸/令牌、approved 与 macro、答案不泄漏、reason 高亮、入口固定文字、HTML 转义、无网络与字体下载、溢出几何算法、CDP 字体报告和拼图结构；E-047 增加品牌空值/转义/审批隔离、海报20条解析、错误表格提前退出、两页分组和拼图测试。测试报告写到 `tmp/codex_runs/E-047/test_results.json`。这些测试不代替 Chrome 的实际排版、字体与截图验收。

## 人工核查边界

检查器检查任务卡列明的机械规则，无法判定例句是否原创、英文是否自然、转述与来源是否相符、金融判断是否可靠、封面是否确实提出问题、是否已获批准发布。日期混用的精度、数字期间、字体授权和学员文案适配仍需人工确认。`approval: approved` 是输入状态，不会联网查审批。

Chrome 启动失败后，由 Claude 在沙箱外运行上面的渲染命令，检查报告为 `passed`，确认六张 PNG、实际字体与拼图，再逐张目视检查。不得把仅生成 HTML 写成已出图。

## 完整虚构样例

以下数据与 `fixtures/valid.json` 相同。机构“示例银行 / Example Bank”、公司“Sample Co.”以及时间线均为工具测试用虚构内容。

```json
{
  "schema": "cards/v1",
  "series": "投行变脸",
  "issue": "BL-01",
  "grade": "L3",
  "institution": "示例银行",
  "family": "companies",
  "shelf_code": "C1",
  "shelf_name": "Companies & deals",
  "approval": "pending",
  "source_line": "Example Bank · Sample Co. practice notes · Jan–Aug 2026 (fictional)",
  "post": "同一项成本，年初可消化，年中却压缩利润。条件变了，还是判断错了？读 Sample Co. 的虚构案例，找出每次判断的理由。打开试学，读材料并做三道题。",
  "cards": [
    {
      "type": "cover",
      "title": "成本变了，示例银行改了什么？",
      "contrast": ["1月：成本可消化", "6月：利润受挤压"]
    },
    {
      "type": "timeline",
      "nodes": [
        {"date": "2026-01", "text": "成本可消化，需求仍稳", "reason": "需求仍稳", "stance": "manageable"},
        {"date": "2026-06-12", "text": "成本上升挤压利润", "reason": "成本上升", "stance": "headwind"},
        {"date": "2026-08-19", "text": "供应恢复，成本压力缓解", "reason": "供应恢复", "stance": "easing"}
      ]
    },
    {
      "type": "quiz",
      "question": "成本从可消化变成压力，先核对什么？",
      "options": ["机构名是否相同", "需求和供应条件", "标题是否更长"],
      "answer_index": 1
    },
    {
      "type": "answer",
      "text": "先核对需求与供应条件。你若只看成本方向，就漏掉了作者改变判断的理由；作者的归因仍需证据支持。",
      "trap": "T17"
    },
    {
      "type": "expression",
      "en": "ease the pressure",
      "zh": "缓解压力",
      "example": "A new supplier may ease the pressure on Sample Co.'s costs."
    },
    {"type": "entry", "text": "读虚构案例原文，找出判断变化的理由。"}
  ]
}
```
