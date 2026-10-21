#!/usr/bin/env node
'use strict';
// R010 generic learner walk-through, adapted to all current public/internal builds and string accept entries.
const fs=require('fs'),path=require('path');
const {pathToFileURL}=require('url');
const C=require('./check_shelf.cjs');
const B=require('./check_shelf_browser.cjs');
async function walk(browser,filename,check,errors,external) {
  const file=pathToFileURL(filename).href;
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  await ctx.route(/^https?:\/\//, r => { external.push(r.request().url()); return r.abort(); });
  const page = await ctx.newPage();
  page.on('request', r => { if (/^https?:/i.test(r.url())) external.push(r.url()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(file);
  const data = await page.evaluate(() => JSON.parse(document.getElementById('lesson-data').textContent));
  const total = data.lessons.length + (data.close_readings || []).length;
  check(`shelf lists ${total} lessons`, (await page.locator('.lcard').count()) === total);

  for (const l of data.lessons) {
    await page.goto(file + '#' + l.id);
    await page.waitForSelector('#lesson-title');
    const tag = l.id + ':';
    check(`${tag} optional background defaults closed`, await page.locator('details.bg').getAttribute('open') === null);
    check(`${tag} opens by link`, (await page.textContent('#lesson-title')) === l.title);
    check(`${tag} ${l.doc.sentences.length} sentences, 6 phrase cards`, (await page.locator('.s').count()) === l.doc.sentences.length && (await page.locator('.card').count()) === 6);
    for (const q of l.questions) {
      const box = page.locator(`[data-q="${q.id}"]`);
      const wrong = q.traps.findIndex((t, i) => t && i !== q.answer);
      if (wrong >= 0) {
        await box.locator('input').nth(wrong).check(); await box.locator('button.primary').click();
        const fb = await box.locator('.feedback').textContent();
        check(`${tag} ${q.id} wrong choice names ${q.traps[wrong]}`, fb.includes('This choice falls into ' + q.traps[wrong]) && !fb.includes('undefined'), fb);
      }
      await box.locator('input').nth(q.answer).check(); await box.locator('button.primary').click();
      const ok = (await box.locator('.feedback').getAttribute('data-correct')) === 'true';
      check(`${tag} ${q.id} right answer accepted`, ok && !(await box.locator('.feedback').textContent()).includes('undefined'));
    }
    for (let i = 0; i < l.cloze.items.length; i++) await page.selectOption(`#${l.id}-cz-${i}`, l.cloze.items[i].answer);
    const wrongGap = l.cloze.items[0].options.find(x => x !== l.cloze.items[0].answer);
    await page.selectOption(`#${l.id}-cz-0`, wrongGap);
    await page.locator('.cloze button.primary').click();
    check(`${tag} wrong gap is marked`, await page.locator(`#${l.id}-cz-0`).getAttribute('class') === 'no');
    await page.selectOption(`#${l.id}-cz-0`, l.cloze.items[0].answer);
    await page.locator('.cloze button.primary').click();
    check(`${tag} phrase practice ${l.cloze.items.length} of ${l.cloze.items.length}`, (await page.locator('.cloze .hint').textContent()).startsWith(`${l.cloze.items.length} of ${l.cloze.items.length}`));
    await page.locator('.build button.primary').click();
    check(`${tag} incomplete build asks for all pieces`, (await page.locator('.build .hint').textContent()) === 'Use all the pieces first.');
    for (const i of l.build.order) await page.click(`.build [data-piece="${i}"]`);
    await page.locator('.build button.primary').click();
    check(`${tag} initial order is graded wrong`, (await page.locator('.build .feedback').getAttribute('data-correct')) === 'false');
    await page.locator('.build').getByRole('button', {name:'Start again',exact:true}).click();
    for (const i of l.build.accept[0].map(x => typeof x === "number" ? x : l.build.pieces.indexOf(x))) await page.click(`.build [data-piece="${i}"]`);
    await page.locator('.build button.primary').click();
    check(`${tag} sentence builds`, (await page.locator('.build .feedback').getAttribute('data-correct')) === 'true');
    const chunks = l.sentence.chunks.map(c => c.t).join(' ');
    const plain = s => s.replace(/\[\[[a-z0-9]+\|([^\]]+)\]\]|\{\{([^}]+)\}\}/g, (m, a, b) => a || b);
    check(`${tag} sentence chunks rebuild a sentence from the text`, l.doc.sentences.some(s => C.norm(s.text) === C.norm(chunks)), chunks);
    const foot = await page.textContent('footer.foot');
    check(`${tag} footer names the source, no gaps`, foot.includes(l.source.institution) && !foot.includes('undefined'), foot);
    const text = await page.innerText('body');
    check(`${tag} no fictional wording`, !/fictional|practice note|虚构/i.test(text));
  }
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await phone.route(/^https?:\/\//, r => { external.push(r.request().url()); return r.abort(); });
  const p2 = await phone.newPage();
  p2.on('request', r => { if (/^https?:/i.test(r.url())) external.push(r.url()); });
  p2.on('pageerror', e => errors.push('pageerror: ' + e.message));
  for (const hash of ['', ...data.lessons.map(l => '#' + l.id)]) {
    await p2.goto(file + hash);
    await p2.waitForSelector(hash ? '#lesson-title' : '#shelf-title');
    const ov = await p2.evaluate(() => document.scrollingElement.scrollWidth - window.innerWidth);
    check(`phone 390px ${hash || '#shelf'}: no horizontal scroll`, ov <= 0, String(ov));
  }
  await ctx.close(); await phone.close();
}
async function main(argv=process.argv.slice(2)) {
  const opt=B.options(argv,'learner');fs.mkdirSync(opt.out,{recursive:true});
  const checks=[],errors=[],external=[],report={checked_at:new Date().toISOString(),status:'BLOCKED',checks,errors,external};
  let browser;
  const check=(name,cond,detail='')=>{checks.push({name,ok:!!cond,detail:cond?'':String(detail)});console.log((cond?'ok   ':'FAIL ')+name+(cond?'':' — '+detail));};
  try {
    B.preflight(opt.files);const installed=B.playwright();report.playwright=installed.installation;
    try{browser=await installed.api.chromium.launch({headless:true,executablePath:opt.executablePath});}catch(e){report.status='未运行：Chrome 启动失败';throw e;}
    report.browser=browser.version();
    for(const file of opt.files)await walk(browser,file,(name,ok,detail)=>check(path.basename(file)+': '+name,ok,detail),errors,external);
    check('no external requests',external.length===0,external.join(' | '));
    check('no JavaScript errors',errors.length===0,errors.join(' | '));
    report.status=checks.every(x=>x.ok)?'PASS':'FAIL';process.exitCode=report.status==='PASS'?0:1;
  } catch(e){report.reason=e.message;console.error(report.status+': '+e.message.split('\n')[0]);process.exitCode=2;}
  finally{if(browser)await browser.close();report.passed=checks.filter(x=>x.ok).length;report.failed=checks.filter(x=>!x.ok).length;fs.writeFileSync(path.join(opt.out,'learner_results.json'),JSON.stringify(report,null,2)+'\n');}
  return report;
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=2;});
