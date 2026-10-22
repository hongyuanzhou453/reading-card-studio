# Gemini 质检 prompt 模板（S5）

用法：替换 {花括号} 后整份交给 Gemini。

---
你是 Gemini。请完成“投行变脸 {期号}”的只读质检。卡里没写的事不做。

## 输入
- 课程数据：`/Users/zhouhongyuan/Desktop/English/{课程文件路径}` 中 id 为 `{课程id}` 的一课。
- 卡片文案：`/Users/zhouhongyuan/Desktop/English/content/private/series/投行变脸/{期号}/cards.md`。
- 事实表：`/Users/zhouhongyuan/Desktop/English/content/private/series/投行变脸/{期号}/timeline.json`。
- 规则：`/Users/zhouhongyuan/Desktop/English/docs/series/投行变脸/SOP.md` 第 2、6、7 节。

## 规则
只读；输出只写到 `/Users/zhouhongyuan/Desktop/English/tmp/gemini/{期号}-QC/`；不做 git 写操作，不装依赖，不联网。

## 检查
1. 数字与日期：课程和卡片里每个数字、日期、期限，在 timeline.json 里找对应条目；找不到、单位或期限不一致的列出。
2. 等级措辞：timeline.json 或任务记录给出的等级（A/B/C）与封面标题用词是否相符（SOP §2 表格）。
3. 红线词：SOP §7 列出的禁用词、表情符号、投资建议说法、个股评级/目标价。
4. 英文校对：拼写、语法、标点、术语前后不一致、超过 30 词的长句（只针对我们写的文字；`doc.sentences` 是转述，也要查，但不要建议改数字）。
5. 页脚免责句是否在每张卡片出现。

## 输出
`issues.csv`（location, type, original, suggestion, confidence）与 `summary.md`（中文：各类问题数、高把握问题列表）。回复我输出目录与各类问题数。
