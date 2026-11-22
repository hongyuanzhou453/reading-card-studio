# 智谱工作入口

每轮工作前，完整读取：

1. [项目规则](./AGENTS.md)
2. [共享进度与任务认领](./AGENT_STATUS.md)

用户 2026-10-27 起把任务交给智谱（GLM）。任务卡在 [docs/library/zhipu/](./docs/library/zhipu/README.md)，一张卡一个文件；用户说“请读 docs/library/zhipu/Z-00x_….md 并按卡执行”或“继续 Z-00x”时开工。

能做：任务卡写明输入、命令、允许修改的文件、输出格式和验收标准的工作，包括按规则建表与映射、带测试的工程实现。智润讲座转写不归智谱：用户 10-28 定改由云端大模型做（D-024，Gemini 任务卡 G-019）。

不做：产品定位与课程教学设计、金融判断的最终裁定、批准公开或发布、改动别的 Agent 占用的文件、跨模块重构。遇到卡里没写的情况，记下具体问题交给 Claude/Codex，不猜测、不扩大范围。

共同规则（每张卡都适用）：

- 智润文件夹 `/Volumes/NAMEZY/智润` 与研报库 `/Volumes/NAMEZY/外资研报` 只读：不写入、不移动、不改名、不删除。
- 智润是付费课程：转写稿、判断行只放 `content/private/views/`，回复和其他文件里不抄转写原文。
- 不用智润文件夹里的 107 篇“深度研究报告”HTML、`flagship-data.js`、`zhirun_app_dataset.json` 当来源：它们是模型一次生成的，时间戳与部分数字没有依据（C-015 审计）。只用音频转写稿。
- 不做 git 写操作（commit、checkout、reset、stash），不删除文件，不装全局依赖（任务卡里的虚拟环境除外），不改看板 `AGENT_STATUS.md`、`logs/`、`docs/decisions/`；进度写在卡里指定的文件，回报交给 Claude 汇总。
- 每次会话结束时，回复：做了哪些、检查命令的结果、失败或卡住的条目与原因、下一步。
