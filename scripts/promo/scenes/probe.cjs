// R022: layout probe; screenshots the stage at a few scroll positions. Usage: record_demo.cjs probe <fmt>
module.exports = {
  url: 'practice-room / 投行变脸',
  prepare: async A => { await A.load('lesson.html?rec=1#bl01-ms-xiaomi-memory'); },
  run: async A => {
    const dir = require('path').resolve(__dirname, '../../../tmp/promo/probe'); require('fs').mkdirSync(dir, { recursive: true });
    const info = await A.page.evaluate(() => { const d = document.getElementById('frame').contentDocument;
      return ['.tl', '.tl-replay', '.note-text', '.ph', '.term', '.q', '.choice', 'button.primary', 'h2'].map(s => { const e = d.querySelector(s); return s + ' ' + (e ? JSON.stringify(e.getBoundingClientRect().toJSON()) + ' ' + d.querySelectorAll(s).length + ' ' + (e.textContent || '').slice(0, 40) : 'none'); }); });
    console.log(info.join('\n'));
    await A.page.screenshot({ path: dir + '/' + A.fmt + '_0.png' });
    for (const [i, sel] of [[1, '.tl'], [2, '.note-text'], [3, '.q']]) { await A.scroll(sel, 40, 10); await A.wait(2500); await A.page.screenshot({ path: dir + '/' + A.fmt + '_' + i + '.png' }); }
  }
};
