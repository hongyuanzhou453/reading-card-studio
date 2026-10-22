#!/usr/bin/env node
'use strict';
// E-046-specific browser scenarios; run outside the sandbox with existing software.
const fs = require('fs');
const path = require('path');
const {pathToFileURL} = require('url');
const B = require('../check_shelf_browser.cjs');
const P = require('../build_pilot.cjs');
const {ROOT, loadCodec} = require('./receipt_codec.cjs');
const codec = loadCodec();
function options(argv) {
  const result = {out:path.join(ROOT,'tmp/codex_runs/E-046/receipt-browser'),executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'};
  for (let i=0;i<argv.length;i+=2) {
    if (!['--out','--chromium'].includes(argv[i]) || !argv[i+1]) throw Error('Usage: check_receipt_card.cjs [--out DIR] [--chromium PATH]');
    result[argv[i] === '--out' ? 'out' : 'executablePath'] = path.resolve(argv[i+1]);
  }
  return result;
}
async function main(argv=process.argv.slice(2)) {
  const opt=options(argv);
  fs.mkdirSync(opt.out,{recursive:true});
  const report={task:'E-046',status:'BLOCKED',checked_at:new Date().toISOString(),checks:[],errors:[],external:[],screenshots:[],note:'Chromium viewports; not real Safari or WeChat. The 3:4 card is a scaled screenshot preview.'};
  const check=(name,ok,detail='')=>{report.checks.push({name,ok:!!ok,detail:ok?'':detail});console.log((ok?'ok ':'FAIL ')+name);};
  let browser;
  try {
    const prepared=P.prepare();
    const files=P.FILES.map(file=>path.join(P.OUT,file));
    for (const output of prepared.outputs) if(fs.readFileSync(path.join(P.OUT,output.file),'utf8')!==output.html) throw Error('Pilot package stale; rebuild first');
    B.preflight(P.FILES.map(file=>path.join(ROOT,'deliverables/web',file)));
    const installed=B.playwright();
    report.playwright=installed.installation;
    browser=await installed.api.chromium.launch({headless:true,executablePath:opt.executablePath});
    report.browser=browser.version();
    for (const width of [320,375,390,430]) {
      const ctx=await browser.newContext({viewport:{width,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true,offline:true,serviceWorkers:'block'});
      await ctx.route('**/*',route=>/^file:/i.test(route.request().url())?route.continue():route.abort());
      const page=await ctx.newPage();
      page.on('request',r=>{if(!/^(file|data|blob):/i.test(r.url()))report.external.push(r.url());});
      page.on('pageerror',e=>report.errors.push(e.message));
      page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());});
      for (const filename of files) {
        const data=B.payload(filename);
        for (const [index,l] of data.lessons.entries()) {
          const tag=`${width}px/${l.id}`;
          await page.goto(pathToFileURL(filename).href+'#'+l.id);
          await page.waitForSelector('#lesson-title');
          const make=page.getByRole('button',{name:'Make my receipt',exact:true});
          await page.locator('#receipt-minutes').fill('7');
          await make.click();
          const decode=async()=>codec.decode((await page.locator('textarea.receipt').inputValue()).split('\n').at(-1));
          let receipt=await decode();
          check(tag+': unanswered choices and unchecked cloze stay null',receipt.q.every(q=>q.pick===null&&q.ok===null&&q.trap===null)&&receipt.cloze[0]===null);
          const first=[];
          for(const q of l.questions){
            const box=page.locator(`[data-q="${q.id}"]`);
            const wrong=q.traps.findIndex((t,i)=>t&&i!==q.answer);
            const pick=wrong>=0?wrong:q.answer;
            first.push(pick);
            await box.locator('input').nth(pick).check();await box.locator('button.primary').click();
            await box.locator('input').nth(q.answer).check();await box.locator('button.primary').click();
          }
          for(let i=0;i<l.cloze.items.length;i++)await page.selectOption(`#${l.id}-cz-${i}`,l.cloze.items[i].answer);
          const wrongGap=l.cloze.items[0].options.find(x=>x!==l.cloze.items[0].answer);
          await page.selectOption(`#${l.id}-cz-0`,wrongGap);await page.locator('.cloze button.primary').click();
          await page.selectOption(`#${l.id}-cz-0`,l.cloze.items[0].answer);await page.locator('.cloze button.primary').click();
          await make.click();receipt=await decode();
          check(tag+': receipt keeps first choices after correction',receipt.q.every((q,i)=>q.id===l.questions[i].id&&q.pick===first[i]&&q.ok===(first[i]===l.questions[i].answer)&&q.trap===(l.questions[i].traps[first[i]]||null)));
          check(tag+': first cloze check and explicit minutes kept',receipt.cloze[0]===5&&receipt.cloze[1]===6&&receipt.min===7);
          check(tag+': version matches current lesson',receipt.ver===codec.version(l,data.schema));
          const original=await page.locator('textarea.receipt').inputValue();
          await page.locator('#receipt-minutes').fill('-1');await make.click();
          check(tag+': invalid minutes preserve existing receipt',await page.locator('textarea.receipt').inputValue()===original);
          await page.locator('#receipt-minutes').fill('7');await make.click();
          check(tag+': repeated generation replaces the card',await page.locator('.receipt-card').count()===1);
          const inspect=async(suffix)=>{
            const layout=await page.locator('.receipt-card').evaluate(frame=>{
              const c=frame.querySelector('.receipt-card-canvas'),r=frame.getBoundingClientRect(),s=c.getBoundingClientRect();
              const children=[...c.children].filter(e=>!e.hidden).map(e=>e.getBoundingClientRect());
              return {width:r.width,height:r.height,pageOverflow:document.scrollingElement.scrollWidth-innerWidth,canvasOverflow:c.scrollHeight-c.clientHeight,bounded:children.every(b=>b.right<=s.right+1&&b.bottom<=s.bottom+1),texts:[...c.querySelectorAll('.receipt-card-result')].map(e=>e.textContent)};
            });
            check(tag+suffix+': 3:4, no clipping or horizontal overflow',Math.abs(layout.height-layout.width*4/3)<1&&layout.pageOverflow<=1&&layout.canvasOverflow<=1&&layout.bounded,layout);
            check(tag+suffix+': three symbol and word results',layout.texts.length===3&&layout.texts.every(t=>/✓ Right|× Review|— Open/.test(t)));
            check(tag+suffix+': six exact expressions',JSON.stringify(await page.locator('.receipt-card-phrases span').allTextContents())===JSON.stringify(l.phrases.map(p=>p.phrase)));
            check(tag+suffix+': exact footer',await page.locator('.receipt-card-foot').textContent()==='English reading practice, not investment advice. AI-assisted.');
            if(index===0){const screen=path.join(opt.out,`${width}_${data.shelf.id}_${suffix||'en'}.png`);await page.locator('.receipt-card').screenshot({path:screen});report.screenshots.push(screen);}
          };
          await inspect('');
          await page.locator('.receipt-card-wrap details summary').click();
          await page.waitForFunction(()=>document.querySelector('.receipt-card-zh').hidden===false);
          await inspect('zh');
          check(tag+': Chinese names are available on the card',await page.locator('.receipt-card-zh').isVisible());
        }
      }
      await ctx.close();
    }
    check('no external request attempts',report.external.length===0);
    check('no page or console errors',report.errors.length===0);
    report.status=report.checks.every(c=>c.ok)?'PASS':'FAIL';
  } catch(error){report.reason=error.message;report.status=browser?'FAIL':'BLOCKED_BROWSER';console.error(error.message.split('\n')[0]);}
  finally{
    if(browser)await browser.close();
    report.passed=report.checks.filter(c=>c.ok).length;report.failed=report.checks.length-report.passed;
    fs.writeFileSync(path.join(opt.out,'receipt_results.json'),JSON.stringify(report,null,2)+'\n');
  }
  console.log(`${report.status}: ${report.passed} passed, ${report.failed} failed`);
  process.exitCode=report.status==='PASS'?0:2;
  return report;
}
module.exports={main};
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=2;});
