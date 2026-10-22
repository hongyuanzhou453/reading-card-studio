// C-013 · 动效 v1 walk-through: every tap answers where the finger is; results show where they come from and go to.
// Page: tmp/promo/motion.html, a plain copy of deliverables/web/shelf_macro_v0_1.html (public shelf, official texts only).
//   cp deliverables/web/shelf_macro_v0_1.html tmp/promo/motion.html
//   node scripts/promo/record_demo.cjs motion tall tmp/promo/out/motion_tall.mp4
const LESSON = 'm03-retail';
module.exports = {
  url: 'practice-room / 宏观与市场 / 动效 v1',
  prepare: async A => { await A.load('motion.html?rec=1#shelf'); await A.cardNow({}); },
  run: async A => {
    const T = A.tall, frame = () => A.page.frame({ url: /motion\.html/ });
    const lesson = () => frame().evaluate(id => JSON.parse(document.getElementById('lesson-data').textContent).lessons.find(l => l.id === id), LESSON);
    await A.wait(300);
    await A.card({ k: '读对原文 · 动效 v1', h: '每一次点击<br>都有回应', p: '按压、波纹、对错、去向' });
    await A.wait(2100);
    await A.card(null);
    // 1 · shelf: a filter, then a lesson card
    await A.move('h1', { ax: .3, ay: .6 });
    await A.cap('手指落在哪，<b>波纹</b>就从哪里起');
    await A.click('.chip|Not done yet', { ax: .3 });
    await A.wait(1500);
    await A.click('.chip|All lessons', { ax: .6 });
    await A.wait(1100);
    await A.cap('卡片按下会<b>轻轻收一下</b>');
    await A.scroll('.lcard|Sales still rising', T ? 120 : 160, 900);
    await A.click('.lcard|Sales still rising', { ax: .35, ay: .4 });
    await A.wait(1600);
    // 2 · a glossary word
    await A.scroll('.note-text', T ? 30 : 60, 1000);
    await A.cap('虚线词：释义<b>淡入</b>');
    await A.click('.term@0', { ax: .4, ay: .7 });
    await A.wait(1700);
    await A.click('.term@0', { ax: .4, ay: .7 });
    // 3 · a question, wrong first, then right
    const l = await lesson(), q = l.questions[0], wrong = [0, 1, 2].find(i => i !== q.answer);
    await A.scroll('.q', T ? 20 : 40, 1000);
    await A.zoom('.q', T ? 1.06 : 1.22, { fy: .45 });
    await A.cap('选错：<b>轻轻摇头</b>，说清错在哪');
    await A.click('.choice@' + wrong, { ax: .25 });
    await A.click('.q button.primary@0', { ax: .5 });
    await A.wait(2200);
    await A.cap('选对：<b>绿色确认</b>');
    await A.click('.choice@' + q.answer, { ax: .25 });
    await A.click('.q button.primary@0', { ax: .5 });
    await A.wait(1700);
    await A.zoom(null, 1, { dur: 700 });
    await A.cap('回看原文：<b>证据句</b>从左扫亮');
    await A.scroll('.note-text', T ? 30 : 60, 1200);
    await A.wait(2400);
    // 4 · keep a phrase
    await A.scroll('.cards', T ? 30 : 50, 1200);
    await A.cap('收藏表达：<b>飞进</b>“我的表达本”');
    await A.click('button[data-save]@0', { ax: .5 });
    await A.wait(2800);
    // 5 · blanks, answered one by one
    await A.scroll('.cloze', T ? 20 : 40, 1100);
    for (let i = 0; i < l.cloze.items.length; i++) { const it = l.cloze.items[i]; await frame().selectOption('#' + LESSON + '-cz-' + i, i === 1 ? it.options.find(o => o !== it.answer) : it.answer); }
    await A.cap('填空：<b>逐个</b>给出对错');
    await A.click('.cloze button.primary', { ax: .5 });
    await A.wait(2400);
    // 6 · build the sentence: pieces travel into the line
    await A.scroll('.build', T ? 20 : 40, 1100);
    await A.cap('拼句：词块<b>飞进</b>句子');
    for (const x of l.build.accept[0]) { const i = typeof x === 'number' ? x : l.build.pieces.indexOf(x); await A.click('[data-piece="' + i + '"]', { ax: .5 }); await A.wait(450); }
    await A.click('.build button.primary', { ax: .5 });
    await A.wait(1800);
    // 7 · the receipt
    await A.scroll('[aria-labelledby="h-keep"]', 20, 1100);
    await A.cap('最后：生成<b>学习回执</b>');
    await A.click('[aria-labelledby="h-keep"] button.primary', { ax: .5 });
    await A.wait(900);
    await A.scroll('.receipt-card', T ? 30 : 40, 1000);
    await A.wait(2200);
    await A.cap(null);
    await A.card({ k: '读对原文 · 商科英语练习室', h: '动效 v1', p: '系统设置“减少动态”时全部关闭' });
    await A.wait(2400);
  }
};
