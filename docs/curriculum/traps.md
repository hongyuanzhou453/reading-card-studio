# 误读点目录 v0

2026-10-21 · R009 · 对应决定 [D-007](../decisions/D-007-trap-curriculum.md)

课程单位是“误读点”：财经英文里学生最容易读错的一处。每课只练一个误读点；每个干扰项绑定一个误读点编号，学习回执按编号统计。机器可读版本是 [traps.json](./traps.json)，检查器会核对课程里用到的编号都在这里。

英文名用于学员界面；中文名用于备课和看板。“检查问题”是学生读到信号词时应该问自己的那一句。

## 数字口径

| 编号 | 英文名 | 中文名 | 检查问题 | 常见信号词 | 现有课程 |
|---|---|---|---|---|---|
| T01 | Slower growth is not a fall | 增速放缓不等于下降 | 这是增速还是总量？是否仍大于零？ | slowed, slipped, eased | L-T01-china（R0）、L-T01-us-retail（R2） |
| T02 | Percentage points are not percent | 百分点不等于百分比 | 是两个比率之差，还是相对变化？ | percentage point, pp | L-T02-spain（R0） |
| T03 | A ratio change is not an amount change | 比率变化不等于数量变化 | 分子、分母各自怎么变？ | ratio, share of, % of GDP | L-T02-spain（R0，次要） |
| T04 | Year on year, month on month, annualized | 同比、环比、年化混用 | 和哪个时期比？是否年化？ | yoy, m/m, annualized | L-T01-china、L-T01-us-retail（次要） |
| T05 | Nominal is not real | 名义不等于实际 | 是否剔除了价格变化？ | nominal, real, not adjusted for price changes | L-T01-us-retail（次要） |
| T06 | Wrong period or cut-off date | 看错期间和截止日 | 数字覆盖哪段时间、何时测量？ | ending in, as of, FY, CY | 第 01 期 PDF |
| T07 | Basis points are not percent | 基点不等于百分比 | 1bp = 0.01 个百分点，这里是多少个百分点？ | bp, 1/4 percentage point | L-T08-fed（R0）、L-T08-fomc-sep（R2） |

## 归属与确信

| 编号 | 英文名 | 中文名 | 检查问题 | 常见信号词 | 现有课程 |
|---|---|---|---|---|---|
| T08 | A forecast is not a decision | 预测不等于已发生 | 谁决定了什么？谁预计什么、截至何时？ | we now project, we expect, projections | L-T08-fed（R0）、L-T08-fomc-sep（R2） |
| T09 | Whose view is it? | 把作者的话当成官方的话 | 是机构本身的表态、引述，还是作者的解读？ | according to, characterized, suggesting | L-T08-fed（次要） |
| T10 | A risk scenario is not the base case | 风险情景不等于基准判断 | 基准是什么？风险在什么条件下成立？ | in our baseline, would, risks tilted to | L-T10-energy（R0）、L-T02-spain（次要） |
| T11 | The headline is not the conclusion | 只看标题下结论 | 正文的主要判断是什么？ | headline vs body | L-T10-energy（次要） |
| T12 | Hedging strength flattened | 把语气强弱读平 | 作者有多确定、确定的是什么？ | may, could, likely, we think | Studio 语气刻度卡 |
| T13 | Beat whose expectations? | 超预期不问是谁的预期 | 共识、公司指引，还是作者自己的预测？ | beat, miss, consensus, guidance | 无 |

## 因果与边界

| 编号 | 英文名 | 中文名 | 检查问题 | 常见信号词 | 现有课程 |
|---|---|---|---|---|---|
| T14 | Spending is not GDP contribution | 支出不等于 GDP 贡献 | 哪部分在国内生产？哪部分是进口或中间品？ | capex, imported, value added | L-T14-ai（R0） |
| T15 | One indicator is not the whole picture | 一个指标不代表整体 | 这个指标覆盖什么、漏掉什么？ | retail sales, proxy | L-T01-china（次要） |
| T16 | Revenue growth is not profit growth | 收入增长不等于利润增长 | 成本和利润率怎么变？ | revenue, margin | 咖啡店首课 BE-001 |
| T17 | Attributed to is not proven cause | 归因于不等于已证实的因果 | 谁在归因？证据是什么？ | attributed to, driven by | 咖啡店首课 BE-001 |
| T18 | A rate move is not an instant change in funding costs | 加息不等于融资成本立即同步上升 | 哪些借款人、通过什么渠道、多快？ | transmission, financial conditions | 第 01 期 PDF |

## 估值与预期（进阶，首期不做）

| 编号 | 英文名 | 中文名 | 检查问题 | 常见信号词 | 现有课程 |
|---|---|---|---|---|---|
| T19 | A multiple change is not an earnings change | 估值倍数变化不等于盈利变化 | 变的是盈利预测、倍数，还是两者？ | multiple, re-rating, priced in | 无 |
| T20 | A rating is not a fact | 评级、目标价不等于事实 | 谁的观点、什么期限、基于哪些假设？ | rating, price target, upside | 无 |

## 选课顺序建议

先 T01、T07、T08（数字和归属的基本功，公开原文最容易找到），再 T02/T03、T10/T11、T14/T15，最后 T05、T06、T18。T13、T16、T17 用原创案例；T19、T20 等学生基础够了再开。

## 公开原文从哪里找

美国联邦机构的发布（美联储理事会、FOMC、BLS、BEA、人口普查局、CBO）是 R2 的主要来源。美联储理事会网站说明，除另有标注外其信息属于公共领域；其他机构使用前逐个核实页面条款和第三方材料，记录链接与访问日期（D-008）。券商研报只用于幕后选题和内部精读。
