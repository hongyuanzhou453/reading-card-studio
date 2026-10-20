# Reading Card Studio · 精读卡片工坊

> 多 Agent 开工入口：先读 [根目录规则](../AGENTS.md) 与 [共享进度](../AGENT_STATUS.md)，确认任务归属和文件范围；每轮结束更新共享进度。以下保留既有应用约定，涉及“自用/对外产品”的阶段差异按用户最新确认与具体任务卡处理，不能自行重构。Gemini 只做简单流程化任务。

主理人自用工具，两个模式：

1. **制卡工作台**（`/`）：粘贴英文原文 → DeepSeek 生成精读初稿 → **程序校验** → 卡片上人工审校（自动存草稿）→ 过发布门禁 → 导出小红书尺寸 PNG（1242×1656, 3:4）。
2. **精读训练**（`/train.html`）：AI 教练逐轮出题 → 本人作答 → 逐项批改（引原文证据）→ 针对弱点出下一轮。纯自用学习，**不经过发布门禁**——训练素材（如投行研报）属私人使用，不发布即无版权暴露；但绝不允许把训练素材做成卡片导出发布，也不得把受版权素材写进代码。

**定位**：内容编辑工作台 + 自用精读教练，不是对外的学习平台（无账号/无备案/无转售问题）。
未经人工审校的内容不发布、不售卖。工具的价值在于让审校**快且可信**，不在于功能多。

## 运行

```bash
node server.js        # http://127.0.0.1:4870
```

无构建步骤，无运行时 npm 依赖（server 用 Node 内置模块；前端 vendor 了 html-to-image）。要求 Node ≥ 18。

注意：项目在 `~/Desktop` 下，受 macOS 隐私权限（TCC）管控。若页面全部 404（服务日志无报错），是运行 node 的终端没有「桌面」访问权——去 系统设置 → 隐私与安全性 → 文件与文件夹 给终端授权，或把项目移出 Desktop。

## 结构

```
server.js              # 静态服务 + POST /api/generate（DeepSeek 代理，解决浏览器 CORS）
public/
  index.html           # 单页：左控制面板（素材/检查报告/发布确认/外观）+ 右卡片预览
  css/style.css        # 工具界面（纸感工作台）+ 卡片样式（Studygram）
  js/prompt.js         # 生成规范：system prompt + 数据契约
  js/validate.js       # 内容校验：把契约变成程序检查，产出 errors/warns
  js/glossary.js       # 术语一致性：术语→释义索引、同类重复检测、LLM 复查的引文验证
  js/sample.js         # 示例数据 + 对应原文（原创短文），无 key 也能预览；同时是校验的回归用例
  js/render.js         # JSON → 卡片 DOM、页码分套编号、溢出检测
  js/export.js         # toSvg → canvas 2x 光栅化，按套导出
  js/app.js            # 状态、草稿、字段级回写、校验门禁、双模式导出
  train.html           # 训练模式页（共用 style.css 与 API 设置）
  js/train.js          # 训练弧线（5 轮技能递进）、出题/批改 prompt、进度持久化、md 导出
  js/ledger.js         # 弱点档案核心：考点分类、错题抽取/过滤、NotebookLM 专精源导出、黄金 Prompt 库
  js/slicer.js         # 长文智能切片与黄金选段建议器：四维教学价值测算、连续自然段滑动窗口、150-380 词选段推荐
  js/tts.js            # 原生 Web Speech 伴读引擎：单句切分与缩写防截断、英/美音色优选、单句流水线队列与视口跟随
  js/vocab.js          # 即时划词查词与个人生词本引擎：词形归一化与词干还原、三级释义检索（Deck>词典>词干）、RFC 4180 Anki CSV 导出、NotebookLM 专精词库导出
  js/touch.js          # 移动端触控手势引擎：弱点错题/生词抽屉下拉阻尼弹性收起 (Pull to dismiss)
  js/cloze.js          # 智能完形填空与主动回忆引擎：考点提取、挖空生成、提示掩码、失误转弱点错题
  js/shadow.js         # 原生口语跟读评测引擎：Web Speech 录音识别、动态规划对齐打分、单词级变色标定
  js/dashboard.js      # 个人精读成长画像与看板：原生 SVG 5 维技能雷达图、资产聚合、能力画像渲染
  js/srs.js            # 艾宾浩斯间隔重复记忆流：SM-2 算法调度器、今日到期队列检索、3D 翻转闪卡交互与四档记忆反馈
  js/syntax.js         # 长难句句法挂靠弧线图：纯原生 SVG 贝塞尔曲线修饰图、主谓宾骨架提纯与智能自动分块
  js/cleaner.js        # 研报/外刊 PDF 深度清洗管道：印刷合字规范化、跨页断词修复、免责声明/页眉页脚剥离、清洗统计
  js/typeset.js        # 出版级美学排版自适应与孤字防掉行：动态孤字消除、828px临界高度弹性回缩测算、8px基准网格与3:4安全区
  js/financial_glossary.js # 华尔街财务估值术语库与研报指标抽取：80+顶级投行行话与避坑指南、目标价/评级/倍数/增速抽取
  js/retention_calendar.js # 学习热力图与艾宾浩斯复习日历：Streaks连续打卡计算、365天GitHub风热力图、未来14天SM-2复习负荷预测
  js/briefing.js       # 双语精读执行简报与社交长图拼接：高密度Markdown简报生成、纯前端Canvas无损长图拼接
  manifest.webmanifest # PWA 独立安装清单：配置应用名、图标、主题色与 standalone 模式
  sw.js                # 原生离线 Service Worker：静态资产预缓存与断网可用策略
  vendor/html-to-image.js   # ⚠ 有本地补丁，见下
```

**vendor 本地补丁**：已删除 `copyStyle` 里的 `font-size` floor-0.1 处理
（原代码 `Math.floor(parseFloat(o))-.1`，会把每个字号减 0.1px，导致导出 PNG 的换行位置与预览不一致）。
这是上游为 Safari/WebKit 加的 hack，本项目只跑 Chromium，删掉无风险。
**重新 vendor 时必须重删，否则静默复发。**

## 卡片序列（一张卡一个教学动作）

```
封面 → [英文首读 → 译文·词汇] ×N → 长难句拆解 → 易混词辨析 → 语气刻度 → 论证结构
     → 主动回忆 → 输出任务 → 练习题(2题/卡) → 答案详解(1题/卡)
```

- **英文首读卡不出现任何中文**（延迟看中文）；每段目标 40-60 词、硬边界 30-75，**句子完整优先于字数**；最多 3 个重点词
- **长难句卡**要画出主干与成分挂靠（`main_clause` + `chunks[{text, role}]`），不是一段中文说明
- **输出任务卡**必须有（造句 / 30-50 词摘要），读者要动手
- 答案卡 `data-set="full"`，只进完整版；其余两套都收
- 教学装置（易混词/语气刻度/论证结构）是**可选**的：材料撑得起才出卡，`rcsRenderCards` 按内容判断

## 解析的解剖结构（产品的差异化所在）

质量基准来自一份真实的高水平精读带读转录。普通精读只给一段「因为原文说…」，本产品把过程摊开：

| 教学装置 | 数据字段 | 要点 |
|---|---|---|
| 证据先行 | `evidence.{segment_id,quote}` | 逐字来自该片段、**能独立支撑答案优先于字数**（8-35 词，硬上限 50）|
| 正确项论证 | `why_correct` | **先复述引文原意再论证**；出现「根据原文可知」这类空话即告警 |
| 逐项排错 | `distractors[{option,trap,why_wrong}]` | 每个干扰项点名陷阱类型，具体到篡改了原文哪个成分 |
| 易混词辨析 | `confusables[]` | `how_to_tell` 必须是可操作判据（看主语/看搭配/看句型），不是复述释义 |
| 语气刻度 | `hedging.ladder[]` | strength 1-5 不重复；`whose` 四类（作者/引述/反驳算子/非人称对冲）**必须渲染到卡片上**，否则读者会以为 could 比 not necessarily 更确信 |
| 论证结构 | `argument_map.steps[]` | 3-5 步，marker 标功能，能看出「先认风险、再框住风险」 |

**干扰项陷阱九类**：方向颠倒、张冠李戴、无中生有、过度推断、望文生义、偷换主语、绝对化表述、以偏概全、逻辑错位。

**卡片容量上限**（超了排版必溢出，validate.js 会告警）：
`translation_tip` ≤110 · `hedging.ladder[].cn` ≤55 · `confusables[].how_to_tell` ≤85 ·
`argument_map.steps[].text_cn` ≤60 · `why_correct` 80-160 · `why_wrong` 30-80 · 片段 30-75 词 · `evidence.quote` 8-35 词。
**这套数字必须与 prompt.js 完全一致**——两边不一致时模型会学宽的那套（2026-08-14 实测，7/9 篇生成器点名）。
宁可讲透一个点，不要罗列三个点。

**sample.js 是内容质量基准**，不只是排版预览：新 prompt 产出什么水平，对着它比。
它当前的状态是 22 张卡（公开 18 张，正好卡住小红书上限）、0 错误 0 告警 0 溢出——改动后必须维持这个状态。

**易混词卡自适应打包**：`rcsConfusablesCards` 按条目长度决定每卡装 2 还是 3 组
（3 组且每组 `how_to_tell + cn + confused_cn` ≤200 字符时装 3）。
改这个阈值必须同步 `validate.js` 的 `rcsEstimatePublicCards`，否则张数预估会误报。

**真实素材草稿放 `../demos/`**，不进 sample.js（红线 2）。见该目录 README。

## 术语一致性与 AI 深度审校 (Critic)（2026-08 加，升级为 AI Critic 补丁体系）

用真实研报跑生产时统计到 **0:3**，后 9 篇跑出 **0:45**——引文类问题程序全拦住了，但 45 处概念错误全靠人眼，
且集中于五类（内部自相矛盾 18、教学点错误 17、术语讲错 14、逻辑错误 14、装置误用 10）。
校验器判不了「这句金融解释对不对」，但判得了「形式合规性」；语义层必须引入 **AI Critic 深度审校**：

| 层 | 位置 | 抓什么 | 机制 | 成本 |
|---|---|---|---|---|
| 术语对照表 | `glossary.js` + 面板 | 把同一术语的所有释义并置、高亮多处解释的词 | 纯前端确定性提取，让人 10 秒扫完 | 免费，常开 |
| AI 深度审校 (Critic) | `critic.js` + `app.js` | 5 大深层缺陷（矛盾/假规则/装置误用/做题双标/术语错译） | 输出精准补丁（suggested_patch），支持 Diff 对比与一键采纳 | 约 1-2 分钱，手动触发 |

**Critic 与补丁机制的三条硬约束（改动时严禁破坏）：**

1. **红线 3 绝对禁止：不得对 `segments[].en`（英文原文）提补丁或回写**。
   英文必须逐字与输入原文一致。补丁只能修正中文解析、教学装置参数（如 `whose`）、易混词判据等衍生字段。
   `rcsVerifyCriticFinding` 与 `rcsApplyCriticPatch` 在程序层对任何以 `.en` 结尾的路径做硬拦截。
2. **防幻觉与契约防线**：
   同一个模型自查极易编造看似合理的矛盾或给出虚假路径。所有 findings 必须经 `rcsVerifyCriticFinding` 核验：
   - 路径在 `state.data` 中真实存在；
   - `suggested_patch.original` 必须与当前字段完全吻合（支持全值或子串精确匹配，若已被手动编辑则安全降级为仅提示）；
   - `suggested_patch.replacement` 必须严格满足 `validate.js` 的字符预算（如 `how_to_tell` ≤85、`why_correct` ≤165、`ladder[].cn` ≤55、`whose` 仅四类枚举），超限一律拦截补丁。
3. **一键采纳与批量应用**：
   提供单条「✓ 采纳修复」与「✓ 一键采纳全部补丁」，采纳后通过 `rcsApplyCriticPatch` 安全合入，联动重渲染卡片、更新数据 JSON、过门禁校验并存入草稿。

审校结论绑定内容指纹（`fingerprint`），换稿或修改原文即自动作废；结论随草稿持久化。
人工确认第 5 项「术语解释前后一致，无自相矛盾」由 Critic 与术语表双重辅助。

## 划词即查与个人生词本闭环 (Vocab Ledger)（2026-09 加）

针对外刊与研报精读中的高频词汇盲区，训练端沉浸式阅读器内置零网络依赖的即时划词点查与生词宝库（`vocab.js`）：
- **即点即查 Popover**：点击阅读器任意单词（`<span class="rw">`）即刻弹出轻量气泡，展示音标、原形、上下文教研释义、本地发音（🔊）与「+ 存入生词本」。
- **三级智能检索阶梯**：
  1. 优先级 1（Deck 上下文）：命中当前材料关联的 `vocab` / `confusables` / `review`，获得最切合研报语境的专业释义；
  2. 优先级 2（内置核心词库）：命中 150+ 投行研报与经济学人高频词（含 IPA、词性、精准金融内涵与例句）；
  3. 优先级 3（词干派生还原）：基于 `-ically`, `-ies`, `-ed`, `-ing` 等规则及不规则变体字典还原原形并反查词典；保底给出原形推断并支持一键入库。
- **生词宝库抽屉与文内高亮**：
  弱点抽屉支持双 Tab（🎯 弱点错题 vs 📖 生词宝库），支持待复习/已攻克状态切换、即时朗读、搜索与批量清空；阅读器工具栏提供「🏷 标生词」开关，以淡金点状下划线联动标注已收藏生词。
- **双轨无缝导出**：
  1. **Anki CSV 卡片包**：严格遵循 RFC 4180 双引号转义标准，提供 Word, Phonetic & POS, Definition, Context Sentence, Deck & Tags 5 字段映射，导入 Anki 零报错；
  2. **NotebookLM 专精词库**：一键导出 Markdown，按掌握状态分组排版，附带专属 Audio Overview 双人播客生成 Prompt 指令。

## 版式美学与排版自适应 (Visual Typography & Dynamic Fitting)（2026-09 加）

卡片制卡工坊新增三大高端出版与主流媒体排版风格，兼顾印刷美学与防溢出自适应：
- **FT 典雅报纸风 (`ft`)**：英国《金融时报》标志性三文鱼粉纸（`#fff1e5`）、庄重衬线体（Georgia/Songti）、双线铅印排版、牛津暗青（`#00475b`）点缀；
- **Bloomberg 终端暗黑风 (`bloomberg`)**：黑曜石高对比背景（`#11161b`）、晶体白正文（`#e8ecf0`）、荧光绿与琥珀橙高亮、等宽数据感；
- **Monocle 杂志风 (`monocle`)**：北欧冷白极简纸底（`#f4f5f2`）、细单线极简构图、森林绿（`#1e3b2b`）与黄铜金（`#c29b38`）点缀；
- **排版密度与智能防溢出 (Auto-fit)**：支持标准（normal）、紧凑（compact）、舒缓（relaxed）密度调节。当卡片因字数略多产生 1~35px 轻度溢出时，自动启用微缩紧凑规则（`.is-autofit`），消除红框报错，人工无需繁琐删字；严重超长（>35px）仍守住红线提示删改。

## 离线 PWA 与移动端触摸手势 (PWA & Touch Gestures)（2026-09 加）

- **离线 PWA 架构**：通过 `manifest.webmanifest` 与原生 `sw.js` (Service Worker) 预缓存所有核心页面与脚本，支持断网环境（飞机/高铁）完整使用精读训练模式；支持「添加到主屏幕」全屏运行。
- **移动端触控交互**：弱点档案/生词抽屉支持向下滑动阻尼弹性收起手势（Pull to dismiss，`touch.js`）；移动端底部配备单手拇指热区快捷底栏（伴读、生词、档案、设置）。

## 三条红线

1. **API key** 只存 localStorage，经本地代理转发，绝不写进代码、commit、日志
2. **示例/演示素材**必须原创或公版，不得内置受版权保护的原文（研报/外刊/codex 均不可）
3. **英文原文在卡片上不可编辑**——它必须与输入原文逐字一致，由 validate.js 把关；要改只能走「数据 JSON」

## 校验与门禁

`rcsValidate(data, article)` 产出 `errors`（拦截导出）与 `warns`（仅提示）。核心检查：

- 每个 `segments[].en` 必须是输入原文的**连续子串**（挡住模型改写/精简/拼接）
- `vocab[].word`、`sentence.text`、`sentence.chunks[].text` 必须在对应上级文本里存在
- 每题 4 个选项、答案是合法字母、`evidence.quote` 必须在 `evidence.segment_id` 指向的片段里逐字存在（挡住无依据的编造答案）

导出按钮的开启条件（全部满足）：0 条 error + 0 张溢出 + 有原文基准 + **5 项**人工确认勾齐且指纹匹配 + 已选素材权利状态。

**门禁的三条易漏规则**（都因为绕过它就等于门禁不存在）：

1. **人工确认绑定内容指纹**：4 项勾选记录「是针对哪份内容做的」（指纹 = title + 各段 id/en）。
   换稿、改原文、按 JSON 重排都会让确认失效——否则上一篇的勾会把下一篇直接放行。
   改错别字不弹（指纹只取原文骨架），这是刻意的取舍。
2. **单卡「导出此张」同样过门禁**：未过时二次确认并加 `preview-` 前缀，产物与正式套图在下载目录里可分辨。
3. **无原文基准是 error 不是 warn**：没有原文就无法核对片段是否被改写，此时一切校验都是假的。
   `#article` 输入框与 `state.article` 实时同步（防抖 400ms）。

导出期间 `state.exporting` 互斥：锁住生成/示例/重排/单卡导出与卡片编辑，并发导出请求直接丢弃。

## 约定

- 卡片尺寸恒定 621×828 CSS px，导出 pixelRatio=2；改尺寸需同步 export.js 与溢出检测
- 卡片字体只用 macOS 自带字体（Chalkboard SE / Arial Rounded MT Bold / Kaiti SC / PingFang SC / Georgia），保证离线导出不缺字
- 数据契约改动必须四处同步：prompt.js（schema+规范）↔ validate.js（检查）↔ render.js（消费）↔ sample.js（示例）
- `source` / `level` / `read_time` 由用户输入直通，**不让模型生成**
- 默认模型 `deepseek-v4-flash`（2026-08 现役），UI 可改
- **三处 payload 都显式设 `max_tokens`**（制卡 16000 / 训练 8000 / 一致性复查 4000）。
  实测一份完整 deck ≈6.3k tokens，不显式设置就吃平台默认值，很容易静默截断——
  代码里虽有 `finish_reason === 'length'` 的兜底提示，但那是事后补救，不是预防。
- 前端为无构建 vanilla JS 全局脚本，保持这个形态，别引入打包器

## 验证

```bash
node test.js      # 回归测试，319 项（28 个大项），改任何一处都要跑
node server.js    # 再手动过一遍：加载示例 → 0 错误 0 提示 → 无溢出 → 勾齐后导出 1242×1656
```

`test.js` 覆盖四类，**每加一条检查就要补一条注入用例**（否则会出现「写了但不生效」）：

1. **契约一致性**——阈值与枚举必须在 prompt.js / validate.js / render.js / CLAUDE.md 同步。
   其中一条专门盯 **render 是否真的消费 whose**：2026-08-14 就是靠它发现「whose 标了但卡片不显示」，
   导致「反驳算子不在确信轴上」这条设计意图在成品上完全不存在。
2. **基准回归**——sample.js 与 `demos/*.json` 必须 0 错误、张数不超上限。
3. **检查项有效性**——每条检查配一个「注入错误 → 必须报出指定关键词」的用例。
4. **边界与鲁棒**——7 种畸形数据不能让校验/术语表/渲染崩溃；模型输出必须转义（XSS）；
   渲染张数必须等于 `rcsEstimatePublicCards` 的预估（两处算法分散在不同文件，最容易走偏）。

### 离线联调（无 API key 时验证整条请求链路）

`scratchpad/mock-upstream.js` 是个 DeepSeek 兼容的假上游，按 model 名切换场景：
`mock-ok` / `mock-fenced`（代码块包裹）/ `mock-prose`（前后带客套话）/ `mock-truncated`
/ `mock-garbage` / `mock-empty` / `mock-rewritten`（改写原文）/ `mock-consis`（1 真 1 假引文）。

起它之后把「API 地址」填 `http://127.0.0.1:4871` 即可跑通请求构造 → 代理 → 解析 → 校验 → 渲染 → 门禁全程。
**server.js 对环回地址放行 http**（远程仍强制 https），既是为了这个联调，也是为了能接本地模型（Ollama / LM Studio）。

## 训练模式（train.html）约定

- 训练弧线 5 轮技能递进：核心判断 → 审慎措辞语气 → 让步转折 → 隐藏因果推论 → 综合输出（复述+英文摘要）；
  **3 轮版取「理解→语气→综合输出」（ARC3），最后一轮必须是输出任务**——prompt 规则 6 依赖这一点，改弧线时同步
- 出题必须逐字引用学员原文：`excerpt` / `text_en` 用 rcsLocate 比对，不一致就在轮次卡上亮警告
- **弱点追打传错题明细**：weaknessDetail() 把已批改轮次的错题（题干+学员答案+判定+反馈摘要，最近 10 条）
  传给下一轮出题 prompt，并要求至少 1 题直接针对；只传总结句教练点不出具体错误
- **每题可追问**（批改后）：askMessages 走纯文本模式（callLLM `{json:false}`），带题目+学员答案+批改上下文，
  每题上限 MAX_ASKS_PER_Q=3 次防止无限烧 token；追问线程存进 round.chats 随进度持久化
- 限时阅读：有 excerpt 的轮次卡带 4 分钟倒计时按钮（READ_TIMER_SECONDS）
- 换一套题：只允许最新且未批改的一轮，重出时把旧题标题写进「换题要求」避免重复
- 整场总评：全部批改完自动调一次 API 生成（错误模式+建议+选材推荐），存 state.finalReport，断点续训不重复调
- 进度存 `rcs.train.v1`（localStorage），刷新可续；训练记录（含追问对话和总评）可导出 markdown
- API 设置与工坊共用 `rcs.settings.v1`
- 选项残缺的 choice 题自动降级为 open，不让整轮报废
- 防重复生成：genRound 有 `state.rounds.length >= roundNo` 守卫，「下一轮」按钮点击即禁用、成功即隐藏
- **弱点档案与 NotebookLM 协同包（2026-09 升级）**：
  - **错题档案沉淀**：自动捕获判为「✗ 需强化」或「◐ 基本理解」的题目，去重沉淀到 `rcs.train.ledger.v1`，包含题干、逐字引文、学员作答、教练诊断、标准答案与追问实录。
  - **五维智能考点分类**：`rcsCategorizeQuestion` 自动判定考点（语气立场 `epistemic_hedging`、句法长难句 `syntax_clause`、因果逻辑 `causality_logic`、易混词辨析 `confusables`、复述输出 `output_synthesis`）。
  - **交互式抽屉检索**：顶栏徽章实时显示待攻克数；侧拉抽屉支持 5 维考点分类过滤、待攻克/已攻克状态切换、全文检索、原文段落定位、清空与单篇/全量导出。
  - **NotebookLM 专精源导出**：
    1. **红线 3 强遵循**：原汁原味导出英文选段，严禁篡改原文；引入 `**¶ 1**`、`**¶ 2**` 编号锚点，专供 NotebookLM 精准引述。
    2. **四大结构分区**：Part 1 Verbatim English Reading Passage、Part 2 Granular Error Diagnostics（学员作答 vs 教练诊断思维交锋）、Part 3 Transferable Reading Rules（可迁移精读法则）、Part 4 Audio Overview Discussion Prompts。
    3. 支持当前训练单篇导出（`rcsFormatNotebookLMSource`）与全量错题智库导出。
  - **NotebookLM 黄金 Prompt 库**：内置 4 套预设指令（双人播客定制、跨篇盲区深度画像、迁移变式题生成、易混词与语气速查单），一键复制直接投入 NotebookLM 对话框。
  - **回归覆盖**：`test.js` [7] 专项涵盖 5 大断言（分类算法、抽取精度、筛选检索、源文件格式契约、Prompt 完整性）。

## 长文智能切片与黄金选段建议器 (Passage Slicer)（2026-09 加）

针对真实宏观研报、年报与外刊长文（1000~3000 词）超出小红书卡片容量（150~380 词最佳）的问题，引入纯前端智能切片引擎：

- **零依赖与零外部请求**：基于 `slicer.js` 纯本地快速运算，绝无未公开材料外泄风险；
- **红线 3 严格遵循**：所有推荐选段均为长文原文的**连续逐字子串（Strict Continuous Substring）**，绝无模型拼接与改写；
- **四维教学价值测算**：
  1. 认识论审慎语气（Hedging：`suggest/indicate/could/unlikely/room for` 等）；
  2. 因果与转折论证标记（Logic：`however/although/given that/therefore/attributable to` 等）；
  3. 复合长难句密度（Syntax：20~55 词且带从句或破折号的主干句）；
  4. 语篇完整性（首段避免孤立代词，尾段标点规整）。
- **交互与微调**：
  - 输入框字数 > 400 词时自动浮现提示条；
  - 弹窗呈现 Top 2~3 个非重叠黄金选段卡片（推荐分、词数/卡数、特征标签、双色高亮预览）；
  - 支持一键采纳填入（制卡工坊 `#article` 或训练端 `#passage`）；
  - 支持「+ 前一段 / + 后一段」灵活微调扩展。

## 多篇研报宏观对比模式与智库生态协同 (Comparative Reading & Research Bridge)（2026-09 加）

针对同一核心投资标的（如英伟达、苹果、特斯拉、美联储 FOMC 等）在不同顶级外资投行（高盛 vs 大摩、小摩 vs 瑞银等）之间的**预期差与认知分歧（Variant View Divergence）**，推出多篇宏观对比模式：

- **双槽位录入与比对**：
  - 训练端支持切换「单篇精读」与「多篇宏观对比」两种模式；
  - 提供研报 A 与研报 B 独立输入槽位、券商评级标签与字数容量指示条；
  - 配套英伟达虚构教学示例（Analyst A 买入 vs Analyst B 平配，不代表任何机构观点，D-009），断网也可离线开练。
- **专精对比训练弧线 (`ARC_COMPARE_5` / `ARC_COMPARE_3`)**：
  - 第 1 轮：核心评级与共识基准 (Rating & Consensus Anchor) —— 剖析相对市场普遍预期的偏离方向；
  - 第 2 轮：认识论对冲与确信度温差 (Hedging Nuance & Conviction Gap) —— 辨析审慎语气强弱与约束从句；
  - 第 3 轮：关键假设与风险防御对决 (Assumption Clash & Downside Defense) —— 撕开底层核心变量假设冲突；
  - 第 4 轮：估值模型与传导逻辑分野 (Valuation Transmission & Multiple Divergence) —— 对比 EPS vs Multiple 乘数来源；
  - 第 5 轮：买方视角决策与横向综合输出 (Buy-side Synthesis & Comparative Note) —— 撰写 40-60 词机构比较备忘录。
- **沉浸式双栏伴读与题文联动**：
  - 阅读器支持「研报 A / 研报 B / 双栏并排」无缝切换；
  - 区分 `¶ A-1`, `¶ B-1` 自然段标识，引文点击跨栏自动定位并高亮；
- **跨项目研报智库选材抽屉 (`research_picker.js`)**：
  - 直通外资研报库本地服务 (`127.0.0.1:8765`)，支持 28,000+ 篇研报检索；
  - 提供「⚔️ 机构对比精选组」标签页（调取 `/api/study-pairs`），一键装载同一标的顶级投行对比对；
  - 单篇研报详情页支持「🏢 填入研报 A」与「🏢 填入研报 B」精准定点注入；
- **弱点档案与 NotebookLM 辩论播客**：
  - 弱点档案新增 `comparative_divergence` (机构对比与分歧) 分类；
  - 导出专精多空对决 Prompt（`comparative_debate`），在 Google NotebookLM Audio Overview 中让两位主播分别扮演机构 A 与 B 首席分析师展开闭门辩论。

## 智能完形填空、创作者印章、口语跟读与成长看板（2026-10 加）

- **智能完形填空与主动回忆流 (Cloze Retrieval & Active Recall, `cloze.js`)**：
  将通读升级为主动提取训练，自动针对审慎对冲词（`hedging`）、逻辑转折词（`logic`）与核心生词（`vocab`）挖空；提供首尾字母轻提示（`s____t`），点击交互翻牌揭晓，失误一键无缝转化并汇入弱点档案（`rcsCreateClozeMistake`）。
- **创作者定制印章美学与荧光笔高亮 (Creator Styling & Highlighting, `render.js` / `style.css`)**：
  支持 4 款高端质感印章（火漆红蜡印 `wax_seal`、双圈仿红墨 `red_stamp`、极简和纸胶带 `tape_tag`、金箔流光浮雕 `gold_foil`）与自定义期号水印（如 "ALPHA NOTE · ISSUE #01"）；提供 4 款荧光笔与富文本修饰标记（黄高亮、绿高亮、墨黑双下划线、橘红波浪线），增强小红书视觉张力且严格坚守红线 3。
- **原生口语跟读与发音评测引擎 (Shadowing & Pronunciation, `shadow.js`)**：
  利用现代浏览器原生 Web Speech Recognition (无需外部接口与零 API 成本) 实现单句录音跟读；采用 Levenshtein 动态规划对齐算法，提供细粒度单词级状态标定（绿色准确、橙色偏差、红色漏读），计算百分比吻合度打分，低分句一键归档弱点。
- **个人精读成长画像与看板 (Mastery Dashboard & Progress Analytics, `dashboard.js`)**：
  聚合训练进度、错题档案与生词库三大本地资产；采用**纯原生 SVG 矢量绘制 5 维技能雷达图**（审慎对冲、句法结构、论证因果、易混词辨析、综合输出），零第三方 Chart 依赖；计算精读总词量、评定能力等级（如 "Lv.4 资深外刊分析员"）。

## 明确不做（2026-08-13 定调）

更多主题模板、答案合集 PDF、账号/数据库/云同步/积分/SRS、同时扩展多个应试人群、靠换模型解决内容质量。
训练模式不做：打卡/积分/词库沉淀/多人使用——那是 LMS 的路，明确不走。

**PDF 导入**排在真实生产验证之后，且必须有「选页 → 清理页眉页脚 → 确认纯文本」预览步骤。

## 10 篇批量验证的结论（2026-08-14）

第 1 篇 JPM 研报 0:3；后 9 篇（原创语料，覆盖央行/年报/财经评论/科技/学术/访谈/文学/足球/影视）
跑出 **0:45**——校验器一条错误没抓到，人眼抓到 45 条高置信概念错误。

**这个结果推翻了原先的判据**（「偏人眼→加检查，偏校验器→收紧 prompt」）。原判据假设两边错误来自同一个池子，
但 0 错误说明模型 **100% 遵守了所有形式约束**，质量问题全部落在形式检查够不到的地方。所以正确动作是两件：

1. **把还能程序化的那一小片切出来**：45 条里「装置误用」10 条，其中 5 类结构问题可判定，已加进 validate.js
   （易混词两侧同词、strength 重复、刻度两档取自同一子句、论证 marker 全同、长难句 chunks 相互嵌套）。
   实测在这 9 篇上抓到 3 错 2 提示，且都与质检独立标注的位置吻合；sample.js / JPM 零误报。
2. **其余靠收紧 prompt 的内容规范**（见下），不是加更多格式检查。

### 生成器自报的规范张力（9 篇统计，已全部处理）

| 张力 | 提及 | 处理 |
|---|---|---|
| 引文 8-25 词 vs 要能独立支撑答案 | 14 | 改 8-35 词（硬上限 50），**支撑力优先于字数**；同步 validate |
| 片段 40-60 词 vs 句子完整性 | 9 篇全部 | 改「**句子完整 > 字数**」，硬边界 30-75 |
| **prompt.js 与 validate.js 阈值不一致** | 7 | 真 bug：模型会学宽的那套。已全部对齐，灰带消除 |
| 可选装置「不适用」的出口写法不一致 | 6 | 统一为**省略整个字段**，并加元规则「宁缺毋滥」 |
| 18 张预算暗中约束段数/长难句/装置 | 3 | 写成显式算式，让模型自己权衡 |
| hedging.whose 三分类不够用 | 3 | 加第四类**非人称对冲**（把判断挂到数据/被动上） |
| why_correct 60-120 字 vs 必须先复述引文 | 2 | 改 80-160（复述引文本身占 35-45 字） |

### 装置误用是本轮最大的系统性问题

9 篇**全部**做了易混词卡（1-3 组的范围，模型永远给 2-3 组），访谈转录还硬造了 6 档语气刻度
（把 I think / maybe 这类口语填充词当成认识论限定）。已在 prompt 里给每个装置写死**排除判据**：
confusables 要求真实混淆对且在本文语境会读错方向；hedging 要求 ≥4 个真实认识论限定、口语填充词不算；
argument_map 要求有标记词串起推理链，叙事/访谈一律省略。

### 下一轮怎么跑

这 9 篇是**用子模型当生成器**跑的，测的是规范不是 DeepSeek——比值是**规范质量的下限估计**。
配上 key 后用 `deepseek-v4-flash` 重跑同一批语料（`demos/batch/corpus.json`），
`node demos/batch/tally.js demos/batch/critique.json` 出比值，与本轮对比即可分离「规范问题」和「模型能力问题」。

三类高频错误（内部自相矛盾 18 / 教学点错误 17 / 术语讲错 14）已写进 prompt 的**产出前自查**清单。
下轮重点看这三个数字降没降——降了说明自查有效，没降说明得换机制（例如把自查拆成第二次 API 调用）。

## 进阶功能系统矩阵（方向十二 ~ 方向十五）

1. **方向十二：艾宾浩斯间隔重复与遗忘曲线复习流（Spaced Repetition & SRS Flashcards）**
   - 算法：纯原生 SM-2 间隔算法（`rcsCalculateSM2`），追踪生词与弱点复习周期；
   - 交互：3D 翻转闪卡（`rcsRenderFlashcardHtml`）+ 4 档反馈（重来 1d / 困难 2d / 良好 4d / 轻松 7d）；
   - 调度：顶栏 `🔔 闪卡复习 (Due Today)` 即时徽章，支持到期项目智能排程。

2. **方向十三：小红书爆款封面模板与相册一键保存（Viral Cover Studio & Mobile Photo Saver）**
   - 模板：三款高点击率小红书封面模板（大字报冲击 `headline_impact`、左右社论 `editorial_split`、瑞士极简 `minimal_clean`）；
   - 导出：集成 Web Share API（`rcsShareOrSaveDeck`），移动端与 PWA 支持一键将卡片批量写入手机系统相册，免除解压 ZIP 繁琐流程。

3. **方向十四：长难句句法树状图与挂靠修饰弧线可视化（Syntax Dependency Arcs & Chunk Visualizer）**
   - 核心：攻克长难句主干被长从句掩盖问题，纯原生 SVG 贝塞尔曲线（`M x1 y1 Q midX peakY x2 y2`）绘制修饰成分挂靠弧线；
   - 拓扑：自动识别定语从句、分词短语、介词短语、状语从句与同位语修饰路径；
   - 联动：在训练端做题时提供 `🌳 句法拓扑` 一键展开透视。

4. **方向十五：研报/外刊 PDF 复制断词与合规噪声智能深度清洗管道（Smart PDF Ingestion Pipeline）**
   - 管道：一键修复 PDF 常见排版污染（连字符折行断词 `in- flation` -> `inflation`、印刷合字 `ﬁ` -> `fi`）；
   - 剥离：精准剥离券商免责声明（Disclaimer / Disclosure）、页眉页脚、页码与分析师签名；
   - 统计：提供清洗前后词数对比与噪音削减比率报告。
