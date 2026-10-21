#!/usr/bin/env node
'use strict';
// R010 browser scenarios plus E-012 isolation, offline, storage and all-step 390px checks.
const fs=require('fs'), path=require('path'), os=require('os');
const {pathToFileURL}=require('url');
const C=require('./check_shelf.cjs');
const DEFAULT_FILES=['deliverables/web/shelf_macro_v0_1.html','deliverables/web/shelf_tech_industry_v0_1.html','content/private/build/shelf_macro_internal_v0_1.html','content/private/build/shelf_companies_internal_v0_1.html','content/private/build/shelf_tech_industry_internal_v0_1.html'];
function options(argv,folder='browser') {
  const args=[...argv];
  const take=(key,fallback)=>{const i=args.indexOf(key);return i<0?fallback:args.splice(i,2)[1];};
  const out=path.resolve(take('--out',path.join(C.ROOT,'tmp/codex_runs/E-014',folder)));
  const executablePath=take('--chromium','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
  return {out,executablePath,files:(args.length?args:DEFAULT_FILES).map(f=>path.resolve(C.ROOT,f))};
}
function playwright() {
  const candidates=['playwright',path.join(C.ROOT,'tmp/browser_check_web/node_modules/playwright'),'/private/tmp/node_modules/playwright'];
  const cache=path.join(os.homedir(),'.npm/_npx');
  if(fs.existsSync(cache))for(const dir of fs.readdirSync(cache).sort())candidates.push(path.join(cache,dir,'node_modules/playwright'));
  for(const name of candidates)try{return {api:require(name),installation:require.resolve(name)};}catch{}
  throw Error('No existing Playwright found; nothing installed');
}
function payload(file) {
  const m=fs.readFileSync(file,'utf8').match(/<script type="application\/json" id="lesson-data">([\s\S]*?)<\/script>/);
  if(!m)throw Error('missing R010 lesson-data payload: '+file);return JSON.parse(m[1]);
}
function preflight(files) {
  const content=C.checkFiles();if(content.totals.errors)throw Error('Current shelf has '+content.totals.errors+' error(s); build gate must pass first');
  const missing=files.filter(f=>!fs.existsSync(f));if(missing.length)throw Error('Missing validated builds: '+missing.join(', '));
  // Compare exact bytes to the current builder so stale HTML cannot pass.
  const expected=['public','internal'].flatMap(n=>require('./build_shelf.cjs').prepare(n));
  for(const f of files){const e=expected.find(o=>path.resolve(C.ROOT,o.out)===f);if(!e||fs.readFileSync(f,'utf8')!==e.html)throw Error('Stale or unknown build: '+f);}
}
async function main(argv=process.argv.slice(2)) {
  const opt=options(argv);fs.mkdirSync(opt.out,{recursive:true});
  const checks=[],errors=[],external=[];
  const report={checked_at:new Date().toISOString(),status:'BLOCKED',checks,errors,external};
  let n=0,failed=0,browser;
  const check=(name,cond,detail='')=>{n++;if(!cond)failed++;checks.push({name,ok:!!cond,detail:cond?'':String(detail)});console.log((cond?'ok   ':'FAIL ')+name+(cond?'':' — '+detail));};
  try {
    preflight(opt.files);
    const installed=playwright();report.playwright=installed.installation;
    try{browser=await installed.api.chromium.launch({headless:true,executablePath:opt.executablePath});}catch(e){report.status='未运行：Chrome 启动失败';throw e;}
    report.browser=browser.version();
    const preview=opt.files.find(f=>payload(f).meta.variant==='public'&&payload(f).shelf.id==='macro');
    if(!preview)throw Error('R010 scenarios require the public macro shelf');
    const out=name=>path.join(opt.out,name),file=pathToFileURL(preview).href;
  async function open(opts, init, hash = '') {
    const ctx = await browser.newContext(opts);
    await ctx.route(/^https?:\/\//, r => { external.push(r.request().url()); return r.abort(); });
    if (init) await ctx.addInitScript(init);
    const page = await ctx.newPage();
    page.on('request', r => { if (/^https?:/i.test(r.url())) external.push(r.url()); });
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    await page.goto(file + hash);
    return { ctx, page };
  }
  const noFiction = async (page, where) => { const t = await page.innerText('body'); check(where + ': no fictional wording', !/fictional|practice note|虚构/i.test(t), (t.match(/.{0,40}(fictional|practice note|虚构).{0,40}/i) || [''])[0]); };

  const macro = payload(preview), N = macro.lessons.length, PAIRS = new Set(macro.lessons.map(l => l.pair)).size;
  const lastId = macro.lessons[N - 1].id;
  const { page } = await open({ viewport: { width: 1280, height: 900 } });
  check('title', (await page.title()) === 'Macro & Markets Shelf');
  check(`shelf: ${N} lesson cards in ${PAIRS} pairs`, (await page.locator('.lcard').count()) === N && (await page.locator('.pair').count()) === PAIRS);
  check('shelf: progress line', (await page.textContent('#shelf-progress')).startsWith(`0 of ${N} lessons done · ${N} of 20 planned`), await page.textContent('#shelf-progress'));
  const chips = await page.locator('.filters .chip').evaluateAll(b => b.map(x => x.dataset.filter).join(','));
  check('filters: only kinds on the shelf (all, official, todo)', chips === 'all,official,todo', chips);
  await page.click('[data-filter="official"]');
  check('filter: official texts', (await page.locator('.lcard.k-official').count()) === macro.lessons.filter(l => l.kind === 'official').length);
  await page.click('[data-filter="all"]');
  check('shelf intro and coming-next line', (await page.textContent('#app')).includes('two original texts on the same event') && (await page.textContent('.planned')).startsWith('Coming next on this shelf'));
  await noFiction(page, 'shelf');
  await page.screenshot({ path: out('shelf_desktop.png'), fullPage: true });

  await page.click('[data-lesson="m01-fomc"]');
  await page.waitForSelector('#lesson-title');
  check('lesson 1 opens from the card', (await page.textContent('#lesson-title')) === 'Decided, or expected?');
  check('lesson 1: nine sentences, six cards, seven highlights (remains elevated appears twice)', (await page.locator('.s').count()) === 9 && (await page.locator('.card').count()) === 6 && (await page.locator('.ph').count()) === 7, [await page.locator('.s').count(), await page.locator('.card').count(), await page.locator('.ph').count()].join(','));
  const q = id => page.locator(`[data-q="${id}"]`);
  await q('q1').locator('button.primary').click();
  check('q1 empty submit asks to pick', (await q('q1').locator('.hint').textContent()) === 'Pick an answer first.');
  await q('q1').locator('input').nth(0).check(); await q('q1').locator('button.primary').click();
  check('q1 A names T08', (await q('q1').locator('.feedback').textContent()).includes('This choice falls into T08'));
  await q('q1').locator('input').nth(1).check(); await q('q1').locator('button.primary').click();
  check('q1 B correct, S1 and S8 highlighted', (await q('q1').locator('.feedback').getAttribute('data-correct')) === 'true' && (await page.locator('.s.is-evidence').count()) === 2);
  await q('q2').locator('input').nth(1).check(); await q('q2').locator('button.primary').click();
  check('q2 B names T07', (await q('q2').locator('.feedback').textContent()).includes('This choice falls into T07'));
  await q('q3').locator('input').nth(0).check(); await q('q3').locator('button.primary').click();
  const fb3 = await q('q3').locator('.feedback').textContent();
  check('q3 "although" correct with no trap line', (await q('q3').locator('.feedback').getAttribute('data-correct')) === 'true' && !fb3.includes('trains'), fb3);
  await page.locator('.term[data-term="range"]').click();
  check('glossary opens for this lesson', await page.locator('#popover').isVisible() && (await page.textContent('#popover')).includes('目标区间'));
  check('glossary Chinese defaults closed', await page.locator('#popover details').getAttribute('open') === null);
  await page.keyboard.press('Escape');
  check('Escape closes glossary', await page.locator('#popover').isHidden());
  await page.click('[data-save="m01-fomc:byto"]'); await page.click('[data-save="m01-fomc:little"]');
  check('two phrases saved, nav count updates', (await page.textContent('#nav-book')) === 'My phrasebook (2)');
  check('cloze title has no fictional framing', (await page.textContent('.cloze')).includes('Practice: the same phrases in new sentences'));
  const answers = ['by', 'to', 'remains', 'pace', 'at', 'little'];
  for (let i = 0; i < 6; i++) await page.selectOption('#m01-fomc-cz-' + i, answers[i]);
  await page.locator('.cloze button.primary').click();
  check('cloze 6 of 6', (await page.locator('.cloze .hint').textContent()).startsWith('6 of 6'));
  for (const t of ['The central bank', 'raised', 'its policy rate', 'by 0.5 percentage point', 'to 5%.']) await page.click(`.piece:has-text("${t}")`);
  check('built sentence text', (await page.textContent('.answer-line')) === 'The central bank raised its policy rate by 0.5 percentage point to 5%.');
  await page.locator('.build button.primary').click();
  check('build correct', (await page.locator('.build .feedback').getAttribute('data-correct')) === 'true');
  await page.fill('#m01-fomc-say-0', 'On 16 September 2026, the Fed raised its target range by a quarter point to 3.75–4%.');
  await page.click('text=Make my receipt');
  const receipt = await page.inputValue('.receipt');
  check('receipt for lesson 1', receipt.startsWith('Receipt · m01-fomc · Decided, or expected?') && receipt.includes('Q1: first choice A (not correct, T08)') && receipt.includes('Q3: first choice A (correct)') && receipt.includes('Phrase practice: 6/6 on the first check') && receipt.includes('Build the sentence: right first time') && receipt.includes('Phrases saved from this lesson: 2/6'), receipt);
  check('next-lesson link points to lesson 2 (projections)', (await page.getAttribute('.lesson-nav a.primary', 'href')) === '#m02-sep');
  const foot1 = await page.textContent('footer.foot');
  check('lesson 1 footer: source quoted word for word, trap names filled in', foot1.includes('Text: Federal Reserve') && foot1.includes('Quoted word for word') && !foot1.includes('undefined'), foot1);
  await noFiction(page, 'lesson 1');
  await page.screenshot({ path: out('lesson1_desktop.png'), fullPage: true });

  await page.click('.lesson-nav a.ghost');
  await page.waitForSelector('#shelf-progress');
  check('shelf shows lesson 1 done', (await page.textContent('#shelf-progress')).startsWith(`1 of ${N} lessons done`) && (await page.locator('[data-lesson="m01-fomc"] .status-done').count()) === 1);
  await page.click('[data-filter="todo"]');
  check('filter: not done yet', (await page.locator('.lcard').count()) === N - 1);

  await page.goto(file + '#m02-sep');
  await page.waitForSelector('#lesson-title');
  check('lesson 2 opens: whose projection', (await page.textContent('#lesson-title')) === 'Whose projection is it?');
  await q('q1').locator('input').nth(2).check(); await q('q1').locator('button.primary').click();
  check('lesson 2 q1 C names T09', (await q('q1').locator('.feedback').textContent()).includes('This choice falls into T09'));
  check('lesson 2 key figures box shows the medians', (await page.textContent('.rating')).includes('4.1% (June: 3.8%)'));
  await noFiction(page, 'lesson 2');

  await page.goto(file + '#m03-retail');
  await page.waitForSelector('#lesson-title');
  check('direct link opens lesson 3', (await page.textContent('#lesson-title')) === 'Sales still rising?');
  await q('q2').locator('input').nth(2).check(); await q('q2').locator('button.primary').click();
  check('lesson 3 q2 C names T04', (await q('q2').locator('.feedback').textContent()).includes('This choice falls into T04'));
  for (const t of ['Sales in September were', 'up 0.8%', 'from the previous month', 'and up 6.3%', 'from a year earlier.']) await page.click(`.piece:has-text("${t}")`);
  await page.locator('.build button.primary').click();
  check('lesson 3 build correct', (await page.locator('.build .feedback').getAttribute('data-correct')) === 'true');
  check('lesson 3 links on unless it is last', (await page.locator('.lesson-nav a.primary').count()) === (lastId === 'm03-retail' ? 0 : 1));
  await page.goto(file + '#' + lastId);
  await page.waitForSelector('#lesson-title');
  check('last lesson: no next link', (await page.locator('.lesson-nav a.primary').count()) === 0);
  await page.goto(file + '#m03-retail');
  await page.waitForSelector('#lesson-title');
  await page.click('details.bg summary');
  check('optional background opens', (await page.textContent('details.bg')).includes('advance estimate'));
  const foot2 = await page.textContent('footer.foot');
  check('lesson 3 footer lists T01, T04, T05 by name', foot2.includes('T01 Slower growth is not a fall') && foot2.includes('T05 Nominal is not real') && !foot2.includes('undefined'), foot2);
  await noFiction(page, 'lesson 3');

  await page.goto(file + '#book');
  await page.waitForSelector('#book-title');
  check('phrasebook lists the two saved phrases', (await page.locator('#book-list li').count()) === 2 && (await page.textContent('#book-list')).includes('by [size] to [level]'));
  await page.reload();
  check('phrasebook persists after reload', (await page.locator('#book-list li').count()) === 2);

  const phone = (await open({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).page;
  const ov1 = await phone.evaluate(() => document.scrollingElement.scrollWidth - window.innerWidth);
  await phone.screenshot({ path: out('shelf_phone.png'), fullPage: true });
  await phone.click('[data-lesson="m03-retail"]');
  await phone.waitForSelector('#lesson-title');
  const ov2 = await phone.evaluate(() => document.scrollingElement.scrollWidth - window.innerWidth);
  check('phone 390px: shelf and lesson without horizontal overflow', ov1 <= 0 && ov2 <= 0, ov1 + ',' + ov2);
  await phone.screenshot({ path: out('lesson2_phone.png'), fullPage: true });

  const blocked = (await open({ viewport: { width: 1000, height: 800 } }, () => { Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } }); }, '#m01-fomc')).page;
  await blocked.waitForSelector('#lesson-title');
  await blocked.click('[data-save="m01-fomc:little"]');
  check('storage blocked: lesson works and saving works for the visit', (await blocked.textContent('#nav-book')) === 'My phrasebook (1)');


  // E-012 assertions merged into the R010 interface. IonQ's NAME in DARPA is allowed.
  const privateExcerpt = 'Under an agreement with {{a potential value of up to}}';
  for (const filename of opt.files) {
    const data = payload(filename), html = fs.readFileSync(filename, 'utf8');
    const isPublic = data.meta.variant === 'public';
    check(data.meta.variant + '/' + data.shelf.id + ': title follows shelf.page_title', data.meta.title === data.shelf.page_title);
    if (isPublic) {
      check(data.shelf.id + ': public contains no unapproved R1 or R0d', data.lessons.every(C.publicAllowed));
      check(data.shelf.id + ': public contains no IonQ company lesson', !data.lessons.some(l => l.id === 'ionq-qbi-stage-c-release' || l.source.evidence === 'EV-ionq-20261007-qbi-stage-c'));
      check(data.shelf.id + ': public contains no IonQ company excerpt or private path', !html.includes(privateExcerpt) && !/content\/private|\/Volumes\//.test(html));
      check(data.shelf.id + ': public contains no pending Walmart lesson', !data.lessons.some(l => l.id === 'c01-walmart-q2' && !C.publicAllowed(l)));
    } else {
      await page.goto(pathToFileURL(path.resolve(filename)).href);
      check(data.shelf.id + ': internal warning visible', await page.locator('#internal-warning').isVisible() && await page.textContent('#internal-warning') === '内部预览，含未批准材料');
      if (data.shelf.id === 'companies') check('internal includes pending Walmart', data.lessons.some(l => l.id === 'c01-walmart-q2'));
      if (data.shelf.id === 'tech-industry') check('internal includes pending IonQ alongside DARPA', data.lessons.length === 2 && data.lessons.some(l => l.id === 'ionq-qbi-stage-c-release' && l.source.approval === 'pending'));
      // C-007 research guides: internal only while approval is pending (D-014); footer names the bank and the public report.
      for (const g of data.lessons.filter(l => l.kind === 'guide')) {
        await page.goto(pathToFileURL(path.resolve(filename)).href + '#' + g.id);
        await page.waitForSelector('#lesson-title');
        const gfoot = await page.textContent('footer.foot'), geyebrow = await page.textContent('.eyebrow');
        check(`internal ${g.id}: shown as a research guide with the paraphrase footer`, geyebrow.includes('Research guide') && gfoot.includes('Our paraphrase of ' + g.source.institution) && gfoot.includes('not reproduced'), gfoot);
        check(`internal ${g.id}: footer lists the dated public report`, (g.source.public_reports || []).every(r => gfoot.includes(r.outlet + ', ' + r.date)), gfoot);
        check(`internal ${g.id}: approval still pending`, g.source.approval && g.source.approval.status === 'pending');
      }
    }
    await phone.goto(pathToFileURL(path.resolve(filename)).href);
    check('390px '+data.meta.variant+'/'+data.shelf.id+' shelf: no horizontal scroll', await phone.evaluate(() => document.scrollingElement.scrollWidth <= innerWidth));
    for (const l of data.lessons) {
      await phone.goto(pathToFileURL(path.resolve(filename)).href+'#'+l.id);
      await phone.waitForSelector('#lesson-title');
      for (const id of ['h-read','h-check','h-phrases','h-sentence','h-say','h-keep']) {
        await phone.locator('#'+id).scrollIntoViewIfNeeded();
        const overflow = await phone.evaluate(() => document.scrollingElement.scrollWidth - innerWidth);
        check(`390px ${data.meta.variant} ${l.id} ${id}: no horizontal scroll`, overflow <= 0, overflow);
      }
    }
  }
  await page.goto(file + '#m01-fomc');
  await page.fill('#m01-fomc-say-0', 'A note stays in this browser.');
  await page.reload(); await page.waitForSelector('#lesson-title');
  check('notes restore after reload', await page.inputValue('#m01-fomc-say-0') === 'A note stays in this browser.');
  await page.getByRole('button', {name:'Make my receipt',exact:true}).click();
  check('first choice restores after reload', (await page.inputValue('.receipt')).includes('Q1: first choice A (not correct, T08)'));
  for (const mode of ['read','write']) {
    const init = mode === 'read'
      ? () => Object.defineProperty(window, 'localStorage', {get(){throw Error('blocked');}})
      : () => { Storage.prototype.setItem = function(){throw Error('blocked');}; };
    const p = (await open({viewport:{width:1000,height:800}}, init, '#m01-fomc')).page;
    await p.click('[data-save="m01-fomc:little"]');
    check('storage '+mode+' blocked: usable and warns', (await p.textContent('#nav-book')) === 'My phrasebook (1)' && (await p.textContent('#save-status')).includes('unavailable'));
  }
  check('no external requests', external.length === 0, external.join(' | '));

  check('no JavaScript errors', errors.length === 0, errors.join(' | '));
  console.log(`${n - failed} passed, ${failed} failed`);
  report.status = failed ? 'FAIL' : 'PASS';
  process.exitCode = failed ? 1 : 0;

  } catch(e) {report.reason=e.message;console.error(report.status+': '+e.message.split('\n')[0]);process.exitCode=2;}
  finally {if(browser)await browser.close();report.passed=checks.filter(x=>x.ok).length;report.failed=checks.filter(x=>!x.ok).length;fs.writeFileSync(path.join(opt.out,'browser_results.json'),JSON.stringify(report,null,2)+'\n');}
  return report;
}
module.exports={options,playwright,payload,preflight,DEFAULT_FILES};
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=2;});
