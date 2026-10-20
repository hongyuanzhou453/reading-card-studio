# D-010 Studio 冻结新功能，模块不删除

- 状态：accepted（2026-10-21，用户同意方案 D5）
- 决定：
  - 核心，继续维护：prompt、validate、glossary、critic、render、export、app、sample、slicer、cleaner、typeset、vendor/html-to-image。
  - 自用训练，保留不对外：train、ledger、vocab、tts、research_picker、touch。
  - 冻结，能用但不再扩展，也不搬到学员端：srs、retention_calendar、dashboard、shadow、syntax、cloze、briefing、financial_glossary，以及 train 里的 AI4S 和对比模式扩展。
- 允许的改动：修 bug、清理虚构署名（D-009）、为 lesson/v1 增加卡片适配器、补行为测试。
- 不允许：新增功能模块、等级与打卡类功能。
