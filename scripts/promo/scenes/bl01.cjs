// R022 · 投行变脸 01 promo: Morgan Stanley × Xiaomi, memory costs. Cursor-led walk through one lesson.
// Page: tmp/promo/lesson.html, built by scripts/promo/make_demo_page.py from the BL-01 demo fixture (internal sample).
const LESSON = 'lesson.html?rec=1#bl01-ms-xiaomi-memory';
module.exports = {
  url: 'practice-room / 投行变脸 / 摩根士丹利 × 小米',
  prepare: async A => { await A.load(LESSON); await A.cardNow({}); },
  run: async A => {
    const T = A.tall;
    // 1 · title card
    await A.wait(400);
    await A.card({ k: '投行变脸 · 01', h: '摩根士丹利 × 小米', p: '同一个因素，八个月里两次转向' });
    await A.wait(2300);
    await A.card(null);
    // 2 · cursor enters, names the factor
    await A.move('h1', { ax: .3, ay: .6 });
    await A.cap('一节课，只追一个因素：<b>内存成本</b>');
    await A.wait(1000);
    // 3 · timeline: zoom in, replay, follow the turns
    await A.scroll('.tl', T ? 16 : 26, 1100);
    await A.move('.tl-replay', { ax: .45 });
    await A.zoom('.tl', T ? 1.12 : 1.42, { fy: T ? .5 : .47 });
    await A.click(null);
    await A.cap('12月　内存涨价，小米<b>能转嫁</b>');
    await A.move('.tl-pt@0', { ax: .3, ay: .5 });
    await A.wait(T ? 700 : 900);
    await A.cap('3月　成本涨太快，<b>吃掉手机毛利</b>');
    await A.move('.tl-pt@1', { ax: .3, ay: .55 });
    await A.wait(1500);
    await A.move('.tl-pt@2', { ax: .3, ay: .55 });
    await A.wait(900);
    await A.cap('8月　涨势放缓，<b>最坏可能已过</b>');
    await A.move('.tl-pt@3', { ax: .3, ay: .55 });
    await A.wait(1700);
    await A.cap('同一个因素，从<b>可控</b>变成<b>拖累</b>');
    await A.move('.tl-q', { ax: .25 });
    await A.wait(1700);
    // 4 · the note itself: a phrase and a term
    await A.zoom(null, 1, { dur: 800 });
    await A.scroll('.note-text', T ? 24 : 70, 1000);
    await A.cap('读我们转述的研报原句');
    await A.move('.ph|ate into', { ax: .5, ay: .8 });
    await A.zoom('[data-sid="S2"]', T ? 1.32 : 1.75, { fy: .42 });
    await A.cap('<b>ate into</b>　侵蚀、蚕食');
    await A.wait(1300);
    await A.click('.term|gross margin', { ax: .45, ay: .75 });
    await A.cap('点虚线词，随手看释义');
    await A.wait(1900);
    await A.click('.term|gross margin', { ax: .45, ay: .75 });
    // 5 · a question: wrong first, then right
    await A.zoom(null, 1, { dur: 800 });
    await A.scroll('.q', T ? 20 : 40, 1100);
    await A.zoom('.q', T ? 1.08 : 1.28, { fy: .5 });
    await A.cap('看完就考：12月到3月，变的是什么？');
    await A.click('.choice@1', { ax: .25 });
    await A.click('button.primary@0', { ax: .5 });
    await A.cap('选错了，告诉你<b>错在哪</b>');
    await A.wait(2300);
    await A.click('.choice@0', { ax: .25 });
    await A.click('button.primary@0', { ax: .5 });
    await A.cap('因素没变，变的是<b>它有多大</b>');
    await A.wait(2400);
    // 6 · end card
    await A.cap(null);
    await A.zoom(null, 1, { dur: 700 });
    await A.card({ k: '商科英语练习室', h: '投行改口时<br>看清变的是哪条逻辑', p: '投行变脸 · 用真实研报学商务英语' });
    await A.wait(2600);
  }
};
