// C-014 · 读图组件 walk-through: frame first, tap the bars, find it, chart to table, a question marks the exhibit.
// Page: tmp/promo/exhibits.html, a copy of the INTERNAL tech shelf (x01 is a pending R0d guide: internal sample, never post).
//   cp content/private/build/shelf_tech_industry_internal_v0_1.html tmp/promo/exhibits.html
//   node scripts/promo/record_demo.cjs exhibits tall tmp/promo/out/exhibits_tall.mp4 --tag "内部样片 · 未发布"
const LID = 'x01-bern-dc-pipeline';
const EX = '#' + LID + '-ex4';
module.exports = {
  url: 'practice-room / 科技与产业 / 读图',
  prepare: async A => { await A.load('exhibits.html?rec=1#' + LID); await A.cardNow({}); },
  run: async A => {
    const T = A.tall;
    await A.wait(300);
    await A.card({ k: '读对原文 · 读图', h: '先读框架<br>再读柱子', p: '伯恩斯坦 · 数据中心项目 · 图表 4' });
    await A.wait(2200);
    await A.card(null);
    // 1 · the exhibit plays in
    await A.scroll(EX, T ? 12 : 20, 900);
    await A.cap('按研报印出的数字<b>重画</b>，标签一字不改');
    await A.wait(2300);
    // 2 · frame first
    await A.zoom(EX + ' .ex-frame', T ? 1.08 : 1.25, { fy: .4 });
    await A.cap('先看<b>单位</b>：柱子是 GW，折线是 %');
    await A.click(EX + ' .ex-chip@1', { ax: .5 });
    await A.wait(2400);
    await A.cap('再看<b>统计口径</b>：已运行、已取消的不算');
    await A.click(EX + ' .ex-chip@3', { ax: .5 });
    await A.wait(2600);
    await A.cap('<b>来源</b>：数据来自 Aterio，可信容量是投行估计');
    await A.click(EX + ' .ex-chip@4', { ax: .5 });
    await A.wait(2400);
    await A.click(EX + ' .ex-chip@4', { ax: .5 });
    await A.zoom(null, 1, { dur: 700 });
    // 3 · find it: a wrong tap, then the right one (columns on wide screens, rows on narrow ones)
    const frame = () => A.page.frame({ url: /exhibits\.html/ });
    const cat = async i => ((await frame().$(EX + ' .ex-row')) ? EX + ' .ex-row@' : EX + ' .ex-hit@') + i;
    await A.scroll(EX + ' .ex-plot', T ? 30 : 60, 900);
    await A.cap('找图：哪一类在数据库里<b>容量最多</b>？');
    await A.click(await cat(1), { ax: .5, ay: .5 });
    await A.wait(1900);
    await A.click(await cat(4), { ax: .5, ay: .5 });
    await A.cap('“其他”柱子最高，可信比例却<b>最低</b>');
    await A.wait(2600);
    // 4 · tap a bar: its numbers and a ratio check
    await A.cap('点一列：读数，并<b>复核比例</b>');
    await A.click(await cat(0), { ax: .5, ay: .5 });
    await A.wait(1600);
    await A.cap('印出的数字是<b>四舍五入</b>后的，差一点正常');
    await A.wait(2400);
    // 5 · the same numbers as a table
    await A.cap('同一组数字，切换成<b>表格</b>');
    await A.click(EX + ' .ex-view@1', { ax: .5 });
    await A.wait(2600);
    await A.click(EX + ' .ex-view@0', { ax: .5 });
    await A.wait(900);
    // 6 · a question marks its evidence on the exhibit
    await A.scroll('[data-q="q2"]', T ? 16 : 30, 1100);
    await A.cap('答题：<b>柱子是量，折线是比例</b>');
    await A.click('[data-q="q2"] .choice@0', { ax: .25 });
    await A.click('[data-q="q2"] button.primary', { ax: .5 });
    await A.wait(1800);
    await A.cap('答对后，证据在图上<b>亮起</b>');
    await A.scroll(EX + ' .ex-plot', T ? 30 : 60, 1100);
    await A.wait(2600);
    await A.cap(null);
    await A.card({ k: '读对原文 · 商科英语练习室', h: '读图组件', p: '内部样片 · 研报导读未经批准不公开' });
    await A.wait(2300);
  }
};
