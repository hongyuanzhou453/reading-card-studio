# 交付物说明

这里放面向学员的构建文件。可在本机预览；公开上传、部署、发布仍需用户确认。制作稿、来源记录、课程输入和验证截图不放进交付包。

| 位置 | 用途 | 来源与构建 |
|---|---|---|
| [宏观书架](./web/shelf_macro_v0_1.html) | 书架格式的官方宏观原文课程 | `content/shelf/` → `node scripts/build_shelf.cjs public` |
| [科技与产业书架](./web/shelf_tech_industry_v0_1.html) | 书架格式的科技与产业课程 | 同上；按书架生成独立单文件页面 |
| [Read the Research v0.3](./web/read_the_research_v0_3.html) | `lesson/v1` 逐课格式的既有公开内容页面 | `content/lessons/` → `node scripts/build_web.cjs public` |
| [第 01 期 PDF 体验包](./macro_english_issue01_v0_1/) | 官方历史报告的下载体验版；两份 PDF 和一个简报文本模板 | [来源说明](../docs/macro_issue01/source_notes.md)、[产物清单](../docs/macro_issue01/artifact_manifest.json)；`scripts/build_macro_pack.py` |

网页直接用本机浏览器打开，无需登录或 API。笔记保存在当前浏览器；需要留存时使用页面自带的笔记/学习回执导出。不同页面的记录不视为已经互通。

`content/private/build/` 和 `content/private/close_reading/build/` 是内部出口，不属于这个目录，也不能随公开包一起交付。表达库、公司引文和导读的批准状态分别查[决策登记](../docs/decisions/README.md)。

PDF 包保持原来的三个文件，不把本说明、内部核查稿或截图放入包内。重建与检查命令见[脚本说明](../scripts/README.md)；历史版本不因存在于此目录而变成最新消息或已完成学习效果验证的产品。
