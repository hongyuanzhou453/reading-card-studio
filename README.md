# 商科英语练习室

**以用户 U 盘数据库里的真实外资投行研报为核心学习内容，用研报学习财经英文。外资投行研报是本项目的内容特色。** 定位见 [D-015](./docs/decisions/D-015-report-core.md)。

面向准备实习的商科本科生，从真实报告中读懂机构观点、预测条件与论证，学习常用表达，再写出有依据的英文分析。官方报告与公司披露作为配套材料，用于核对事实、理解背景。界面以英文为主，中文按需展开。

学员也直接读真实研报原文，具体范围和进入方式另定（[D-016](./docs/decisions/D-016-student-originals-night-batch.md)）。当前内部构建用于实现与内容验证，不把它当成永久仅供主理人使用的限制。

Reading Card Studio 是本项目的后台制卡工具和个人精读教练，按 [D-010](./docs/decisions/D-010-studio-freeze.md) 冻结新功能。项目定位、课程和后台工具各自维护，不把旧版 Studio 功能清单当成学员产品路线图。

## 先从这里打开

| 想做什么 | 入口 |
|---|---|
| 查看真实研报课程与原文精读材料 | [研报导读与精读记录](./docs/reviews/研报导读C-007记录_2026-10-21.md)；本机内部入口见[内容说明](./content/README.md) |
| 复用本项目前端组件与设计令牌 | [前端组件包](./frontend-kit/README.md)（零依赖离线版：设计系统、读图三件套、时间线、动效、Python/Node 直出助手） |
| 查看配套官方宏观课程 | [宏观书架](./deliverables/web/shelf_macro_v0_1.html) |
| 查看配套科技与产业课程 | [科技与产业书架](./deliverables/web/shelf_tech_industry_v0_1.html) |
| 查看旧版逐课页面或 PDF 体验包 | [交付物说明](./deliverables/README.md) |
| 接着开发、编写或核查 | 先完整读 [AGENTS.md](./AGENTS.md) 和 [AGENT_STATUS.md](./AGENT_STATUS.md) |

两个书架都是本地单文件页面，用浏览器打开即可，无需 API 或登录。文件放在公开构建目录不表示已部署或批准发布。含券商原文或待批材料的内部页只在 `content/private/`，不随公开包交付。

当前公开入口以官方材料为主，是现有构建与批准状态；后续选材和课程设计按真实外资投行研报主线推进。原文精读与研报导读的完成、审阅状态以看板为准。

## 项目资料怎么找

| 入口 | 负责什么 |
|---|---|
| [AGENT_STATUS.md](./AGENT_STATUS.md) | 唯一当前进度源：正在做什么、谁认领、哪些文件被占用、下一步 |
| [AGENTS.md](./AGENTS.md) | 工作规则、目录边界、用户授权红线与验证要求 |
| [文档导航](./docs/README.md) | 产品方案、内容规范、来源和历史验证的查找入口 |
| [决策登记](./docs/decisions/README.md) | 已确认决定、待用户决定及已裁定的原提案 |
| [内容说明](./content/README.md) | 两套课程输入、证据、表达库与私有材料边界 |
| [脚本说明](./scripts/README.md) | 检查、构建、浏览器验证和本机研报工具的用法 |
| [轮次日志](./logs/rounds.md) | 各轮结果与证据；历史状态不替代看板 |

原始方案保留形成时的正文。尤其是 R010 的书架数量、宣传名称、发布日程等建议，是否已确认要逐项看决策登记，不能把整份文档当作全部通过。

## 目录结构

```text
English/
├── AGENTS.md / AGENT_STATUS.md  工作规则 / 当前任务与占用
├── CLAUDE.md / GEMINI.md        工具协作入口
├── docs/                       决策、规范、方案、来源与验证记录
├── content/
│   ├── shelf/                  shelf/v1.1-en 公开书架数据
│   ├── lessons/                lesson/v1 公开逐课数据
│   ├── evidence/               公开原文证据快照
│   ├── expressions/            表达库（批准状态单独核对）
│   └── private/                私有材料与构建，独立本地 Git
├── scripts/                    检查器、构建器、模板和本机工具
├── frontend-kit/               可跨项目复用的零构建前端组件包（CSS/ESM/IIFE/Python&Node助手）
├── deliverables/               学员构建文件与首期 PDF 体验包
├── reading-card-studio/        后台制卡与个人训练工具
├── demos/                      历史样例，按目录 README 管理素材
├── personal/                   本人学习资料，不进主仓库
├── logs/                       只追加的轮次记录
├── tmp/                        截图、验证记录、中间文件，不进主仓库
└── 精读示例截图/                既有 Studio 截图
```

## 课程检查与构建

两种课程格式独立保留；[格式并入方案](./docs/specs/书架格式并入方案_2026-10-21.md)仍待确认。先按数据类型检查，不能只跑其中一套就声称全部课程通过：

```sh
node scripts/check_shelf.cjs
node scripts/check_lessons.cjs
```

仅生成公开页面：

```sh
node scripts/build_shelf.cjs public
node scripts/build_web.cjs public
```

这些命令从工作区根目录运行，读取本地输入和快照。0 error 只代表程序门槛通过；数字语境等人工核查、学习效果与真机体验分别记录。完整验证范围与内部构建命令见[脚本说明](./scripts/README.md)。

## 单独运行 Studio

使用 Node.js 18 或以上版本，从工作区根目录执行：

```sh
node reading-card-studio/server.js
```

打开 [制卡工作台](http://127.0.0.1:4870/) 或 [个人精读训练](http://127.0.0.1:4870/train.html)。运行无需安装 npm 包；前端导出库已有本地 vendor。修改前读[应用约定](./reading-card-studio/CLAUDE.md)，修改后执行：

```sh
cd reading-card-studio && node test.js
```

`npm test` 目前仍是占位命令。测试数量以实际输出为准；[HANDOFF.md](./HANDOFF.md)保留的 2026-10-07 功能与测试描述属于历史快照。

## 素材与操作边界

R2/R3 是公开内容的默认范围。R1 引文须用户逐条批准；R0d 导读须检查通过、用户逐篇批准，按 [D-014](./docs/decisions/D-014-research-guides.md)执行。R0 原文当前输出到内部构建；学员原文学习范围按 D-016/P-028 确定，现有公开出口门禁保留。不得把原创观点署名给真实机构。

外部研报源库 `/Volumes/NAMEZY/外资研报/` 默认只读；数据库迁移仍待 P-002。根目录 `start_learning_ecosystem.sh` 会启动研报库服务，D-012 期间不作为日常启动入口，已有只读工具见[脚本说明](./scripts/README.md)。

保留别的会话的改动；每轮只本地提交自己修改的文件。删除、Git 历史改写、合并 master、push、凭证/CI 修改、全局安装、数据库迁移和公开发布，按根规则先取得用户确认。
