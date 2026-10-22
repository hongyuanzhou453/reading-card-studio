# 试学回执工具（E-046）

只在本机运行，无依赖、网络、后端或自动收集。目录结构先约定如下：

- `receipts.py`：Python 标准库编码、解码、校验与汇总；`test_receipts.py` 只用自造数据。
- `receipt_codec.cjs`、`test_receipt_codec.cjs`：从书架模板读取同一份编码函数供 Node 验证，不维护另一份页面实现。
- `check_receipt_card.cjs`：复用已有 Playwright，在沙箱外验证回执、手机卡片与截图；不安装软件。

自造样例放 `content/private/pilot/`，本轮测试报告和临时输出放 `tmp/codex_runs/E-046/`。真实回执只由操作者之后手动提供，不随公开页面打包。当前进度仍由根看板维护。

## 编码约定

回执原有文字不变，末尾追加 `RTR1:` + 无填充的 UTF-8 JSON base64url。

```json
{"v":1,"lesson":"sample-lesson","ver":"shelf/v1.1-en:fnv1a32-12345678","d":"2026-10-22","q":[{"id":"q1","pick":0,"ok":false,"trap":"T08"},{"id":"q2","pick":1,"ok":true,"trap":null},{"id":"q3","pick":null,"ok":null,"trap":null}],"cloze":[null,6],"min":3}
```

`pick` 为从 0 开始的首次提交选项编号，未答题时 `pick/ok/trap` 都为 `null`；`trap` 为该选项原有编号，包含 `lang:`，不改成题目主要训练编号。`cloze[0]` 未检查时为 `null`，不是 0。只接受上述字段，不允许夹带姓名等额外字段。

`d` 取生成回执时的本机日期。`min` 为非负整数分钟；默认取本次打开课程到生成回执的时间向上取整，包含停留，刷新或离开课程重算；可在生成前手填。只在页面内计算，不新增存储项。`ver` 由容器格式版本与当前课程 JSON 的 FNV-1a 32 位指纹组成，用于区分改稿；不是官方课程修订号、签名或防伪校验。

卡片沿用设计令牌；误读中文名来自 `docs/curriculum/traps.md`，对应表由测试核对。没有登记中文名的 `lang:` 项显示原编号和现有英文解释。“Need Chinese?” 控件位于缩放画布外以保留触控面积，展开时中文也进入卡片。截图预览严格保持 3:4，长内容先扩大源画布再等比缩小；手机实际字形会随预览缩小，需要缩放阅读，视觉可读性须经 Claude 沙箱外验收。

首次答案沿用页面已有的本地状态；本任务不更换其存储键，也不在课程改稿时自动清空旧答案。分析改稿前后差异时，须核对课程版本与试学批次。

## 汇总

```sh
python3 -B scripts/pilot/receipts.py input.txt
python3 -B scripts/pilot/receipts.py content/private/pilot/sample_receipts.txt --date 2026-10-22 --out tmp/codex_runs/E-046/sample-output
```

输入用 `## 同学A` 这样的二级标题分组；同名标题合并，标题前的编码归入“未分组”。忽略回执的人类可读文字，只读取独占一行的 `RTR1:`。坏行向 stderr 报行号与原因，继续解析其余行；有坏行而有有效记录时写出结果并退出 1，无有效记录时退出 2 且不写输出。全部成功退出 0。

默认写入 `content/private/pilot/receipts/误读档案_<当天日期>.md` 与 `traps_summary.csv`；同路径重跑会重写派生文件，输入不变。档案按同学列出课程、日期、版本及每项误读计数，最常错 3 项按出错次数降序、编号升序打破平局。每条有效编码算一次回执，不自动去重或合并不同版本。

CSV 列为 `trap_id,error_count,occurrence_count`，含 T01–T20 的零计数和实际遇到的 `lang:` 项。**出现次数只计首次选项带该编号的次数**；出错次数是其中 `ok=false` 的次数。编码没有保存所有干扰项、题目主误读点或训练机会，因而出现次数不是全体接触该误读的机会数，不能计算该误读答错率。全对或未答题不会增加误读计数。档案只反映交回的回执，不能证明学习效果。

## 验证

```sh
node scripts/pilot/test_receipt_codec.cjs
python3 -B scripts/pilot/test_receipts.py
node scripts/pilot/check_receipt_card.cjs --out tmp/codex_runs/E-046/receipt-browser
```

最后一条需要沙箱外现有 Chrome/Playwright；会检查全部公开课程，在 320、375、390、430px 下为每个书架首课截图，覆盖未答题、首次答错后改正、填空首次成绩、再次生成及中文展开；没有浏览器结果时不可声称视觉验收通过。Node 的事件接线测试使用小型 DOM 替身，只验证回执内容，不验证排版。
