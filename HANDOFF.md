# HANDOFF — Reading Card Studio 工程交接与架构维护指南

> 最后更新：2026-09-28 · 工作目录：`/Users/zhouhongyuan/Desktop/English`
> GitHub 私有仓库：`https://github.com/hongyuanzhou453/reading-card-studio`
> 接手第一步：`cd reading-card-studio && node test.js`（确保 184 项全绿）→ 读本文件 → 读 `CLAUDE.md`

---

## 1. 系统现状与最新里程碑

- **最新进展 (2026-09)**：已全面打通本地 **[外资研报智能分析系统 (foreign-research-reports)](https://github.com/hongyuanzhou453/foreign-research-reports)**。
  - 新增 `public/js/research_picker.js`：原生嵌入抽屉，支持与本地 8765 端口研报浏览器进行双向跨域握手（`postMessage` 与 REST API 协同）；
  - `public/js/vocab.js` 扩充 50+ 投行专精金融核心术语；
  - 配套生态一键协同启动脚本 `start_learning_ecosystem.sh`；
  - 自动化测试用例扩充至 184 项（100% 通过）。
- **零 npm 运行时依赖与零构建契约**：
  - 前端为纯原生 Vanilla JS 全局脚本，切勿引入 Webpack/Vite/Rollup 等构建打包器；
  - 服务端使用 Node.js 18+ 内置原生 `http` 模块，保持单文件极简架构。

---

## 2. 核心模块与文件地图

| 文件路径 | 职责定位 | 维护要点与红线约束 |
|---|---|---|
| `reading-card-studio/server.js` | 静态服务 + DeepSeek API 代理 | 仅监听 `127.0.0.1:4870`；API Key 绝不落盘；放行环回地址 HTTP 以支持本地模型。 |
| `reading-card-studio/public/train.html` | 精读训练模式前端单页 | 5 轮交互对练主界面；引入 `research_picker.js`、`tts.js`、`vocab.js` 等核心引擎。 |
| `reading-card-studio/public/index.html` | 精读制卡工坊前端单页 | 小红书尺寸（1242×1656）套图制作；人工审校与门禁系统。 |
| `reading-card-studio/public/js/research_picker.js` | 研报智库选材与跨项目桥接 | 连接 `http://127.0.0.1:8765`；支持 4 类推荐流与关键词检索；联动 Slicer 黄金切片。 |
| `reading-card-studio/public/js/slicer.js` | 长文智能切片建议器 | 纯前端四维教学价值测算；严格遵循连续逐字子串原则（Strict Continuous Substring）。 |
| `reading-card-studio/public/js/vocab.js` | 划词点查与生词本引擎 | 三级阶梯匹配（Deck教研 > 内置核心词库 > 词干派生）；RFC 4180 Anki CSV 导出。 |
| `reading-card-studio/public/js/ledger.js` | 弱点错题与 NotebookLM 协同 | 5 维考点分类；导出带段落编号锚点的 Markdown 专精源与播客调优 Prompt。 |
| `reading-card-studio/public/js/train.js` | 5 轮进阶 AI 精读教练业务流 | 弱点追打机制；每题上限 3 次追问；整场总评生成。 |
| `reading-card-studio/public/js/prompt.js` | 制卡数据契约与规范 | 严格限制卡片容量预算；必须与 `validate.js` 保持完全一致的阈值。 |
| `reading-card-studio/public/js/validate.js` | 形式合规性程序校验 | 拦截一切改写原文、引文无依据、选项不全或排版溢出的错误。 |
| `reading-card-studio/public/sw.js` | 原生离线 Service Worker | 离线断网预缓存清单；添加新 JS 文件时务必同步加入 `PRECACHE_ASSETS`。 |
| `reading-card-studio/test.js` | 自动化全栈回归测试套件 | 184 项断言覆盖契约一致、错误注入与生态联动；任何修改必须全部通过。 |

---

## 3. 接手维护与开发日常准则

### 3.1 四处同步法则
若未来修改卡片数据契约（例如新增字段或调整字符上限）：
必须同时同步以下 4 处，否则 `node test.js` 契约一致性测试将报错拦截：
1. `public/js/prompt.js`（模型输出契约与 System Prompt）
2. `public/js/validate.js`（校验器规则与字符预算检查）
3. `public/js/render.js`（卡片 HTML 生成与 DOM 挂载）
4. `public/js/sample.js`（基准示例数据回归用例）

### 3.2 离线 PWA 缓存同步
只要在 `public/` 目录下新增了静态脚本或资源（如本次新增的 `research_picker.js`）：
必须在 `public/sw.js` 的 `PRECACHE_ASSETS` 数组中同步注册，以确保弱网或高铁离线场景下能完整预缓存。

### 3.3 真实素材版权红线
- 真实的投行研报、年报与外刊（如 J.P. Morgan 宏观报告）草稿**统一放置在 `demos/` 目录下**；
- 严禁将任何受版权保护的商业研报全文硬编码进 `public/js/sample.js` 或公共代码中；
- 训练模式仅供私人自用学习，不得利用研报素材导出公开发布卡片。

---

## 4. 常用维护命令

```bash
# 1. 验证全部回归测试（开工与提交流程必跑）
cd reading-card-studio && node test.js

# 2. 本地启动精读教练与工坊
node server.js --port 4870

# 3. 启动【研报库 × 英语精读】一键协同生态
cd .. && ./start_learning_ecosystem.sh
```
