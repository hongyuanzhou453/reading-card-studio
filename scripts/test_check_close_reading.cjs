#!/usr/bin/env node
'use strict';
// Original fixtures only. Temporary directories intentionally retained.
const assert=require('assert/strict'),fs=require('fs'),os=require('os'),path=require('path'),crypto=require('crypto');
const CR=require('./check_close_reading.cjs'),C=require('./check_shelf.cjs');
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const copy=v=>JSON.parse(JSON.stringify(v));
function fixture(){
  const text='Read the note with care before drawing any firm conclusion about the next step. The plan may change over time. In contrast, the current rule remains in place. On balance, this is a limited change. Keep track of the dates and look for the source. A forecast depends on a stated condition.';
  const guide={id:'guide-sample',kind:'guide',pair:'Test reading pair',shelf_id:'sample',title:'Read a short note',minutes:15,points:{read:'Identify the source.'},phrases:[]};
  const phrases=['with care','over time','in contrast','on balance','keep track of','depends on'];
  const sentences=[['Read the draft','with care','before signing it.'],['Skills can improve','over time','with regular practice.'],['The first room is quiet;','in contrast','the second is noisy.'],['The journey was slow but,','on balance',', it was useful.'],['Please','keep track of','the books you borrow.'],['The route','depends on','the weather tomorrow.']];
  const means=['paying close attention','as time passes','showing a difference','after weighing both sides','continue to record','needs a certain condition'];
  const watches=['Care describes attention here, not a fee.','Read this as gradual change rather than one date.','This links a difference rather than a cause.','This signals a judgement after weighing the details.','Track means keeping a record here.','Keep on after depends to introduce its condition.'];
  const whys=['With care describes how to read the draft.','Over time describes a gradual change.','In contrast links two different descriptions.','On balance introduces a judgement after weighing details.','Keep track of is followed by the thing to record.','Depends on links an outcome to its condition.'];
  const data={schema:'close_reading/v1',id:'p-sample',pair_guide:guide.id,title:'Read what the writer means',minutes:15,
    report:{institution:'Sample research group',title:'A short reading note',published:'2026-10-01',pdf_sha256:'a'.repeat(64),page_count:2},
    passages:[{id:'P1',page:1,start:'Read the note',end:'a stated condition.',focus:'Find a condition and the words that limit certainty.'}],
    questions:Array.from({length:3},(_,i)=>({id:'q'+(i+1),label:'Question '+(i+1),main:'T08',passage:'P1',prompt:['Which statement refers to a possible future?','What does a condition limit?','Which word signals uncertainty?'][i],options:['A fixed decision','An uncertain outcome','A past event'],answer:1,traps:['T08',null,'lang:time'],feedback:['This treats a possibility as fixed.','The outcome can still change.','This places the statement in the past.'],evidence:['P1']})),
    phrases:phrases.map((phrase,i)=>({key:'p'+i,phrase,mean:means[i],from:'P1',use:sentences[i][0]+' '+sentences[i][1]+(/^[.,]/.test(sentences[i][2])?'':' ')+sentences[i][2],watch:watches[i],zh:'按语境理解'})),
    cloze:{title:'Use the phrases in new sentences',items:sentences.map(([before,answer,after],i)=>({phrase_key:'p'+i,before,after,answer,options:[answer,'without'],why:whys[i]}))}};
  const build={schema:'close_reading_passages/v1',id:data.id,report:{pdf_sha256:data.report.pdf_sha256,page_count:2},passages:[{id:'P1',page:1,sha256:sha(text),text}]};
  return {data,build,guide};
}
function samplePayload(){
  const {data,build,guide}=fixture();
  const {report}=data;
  const close={id:data.id,pair_guide:data.pair_guide,pair:guide.pair,title:data.title,minutes:data.minutes,report:Object.fromEntries(['institution','title','published','page_count'].map(k=>[k,report[k]])),passages:data.passages.map((p,i)=>({id:p.id,page:p.page,focus:p.focus,text:build.passages[i].text})),questions:data.questions,phrases:data.phrases,cloze:data.cloze};
  return {schema:'shelf/v1.1-en',meta:{variant:'internal',title:'Sample shelf'},shelf:{id:'sample',title:'Sample shelf',page_title:'Sample shelf',intro:'Read a short note.',planned:3},trap_names:C.TRAP_NAMES,lessons:[guide],close_readings:[close]};
}
function sampleHtml(){
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+fs.readFileSync(path.join(C.ROOT,'scripts/templates/shelf_page.html'),'utf8').replace('__PAGE_TITLE__','Sample shelf').replace('__INTERNAL_WARNING__','').replace('__LESSON_DATA__',()=>JSON.stringify(samplePayload()).replace(/</g,'\\u003c'))+'</html>';
}
function run(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'close-reading-e023-'));
  console.log('temporary fixtures retained: '+dir);
  let n=0;
  function test(name,fn){try{fn();n++;console.log('ok '+name);}catch(e){console.error('FAIL '+name);throw e;}}
  function validate(mutate=()=>{},opts={}){const f=copy(fixture());mutate(f.data,f.build);return CR.checkReading(f.data,f.build,{guides:new Map([[f.guide.id,f.guide]]),...opts});}
  const has=(mutate,code)=>assert(validate(mutate).some(f=>f.level==='error'&&f.code===code));
  test('complete 3/6/6 valid',()=>assert.deepEqual(validate(),[]));
  test('draft warns for all missing activities',()=>{const f=validate(d=>{delete d.questions;delete d.phrases;delete d.cloze;});assert.equal(f.filter(x=>x.level==='warn').length,3);assert.equal(f.filter(x=>x.level==='error').length,0);});
  test('require-complete rejects missing activities',()=>{const f=validate(d=>{delete d.questions;delete d.phrases;delete d.cloze;},{requireComplete:true});assert.equal(f.filter(x=>x.level==='error').length,3);});
  for(const k of ['questions','phrases','cloze'])test(k+' explicitly null is malformed',()=>has(d=>d[k]=null,k==='cloze'?'cloze.type':k+'.count'));
  test('missing build',()=>assert(CR.checkReading(fixture().data,undefined,{guides:new Map([[fixture().guide.id,fixture().guide]])}).some(f=>f.code==='build.missing')));
  test('PDF fingerprint mismatch',()=>has((d,b)=>b.report.pdf_sha256='b'.repeat(64),'build.report'));
  test('page count mismatch',()=>has((d,b)=>b.report.page_count=9,'build.report'));
  test('stale start anchor',()=>has(d=>d.passages[0].start='Different beginning','build.anchors'));
  test('stale end anchor',()=>has(d=>d.passages[0].end='Different ending','build.anchors'));
  test('anchor over 8 words',()=>has(d=>d.passages[0].start='one two three four five six seven eight nine','anchors.length'));
  test('text sha mismatch',()=>has((d,b)=>b.passages[0].sha256='0'.repeat(64),'build.sha'));
  test('build order/page mismatch',()=>has((d,b)=>b.passages[0].page=2,'build.order'));
  test('build schema mismatch',()=>has((d,b)=>b.schema='wrong','build.schema'));
  test('question count',()=>has(d=>d.questions.pop(),'questions.count'));
  test('question ids unique',()=>has(d=>d.questions[1].id=d.questions[0].id,'questions.id'));
  test('unknown passage',()=>has(d=>d.questions[0].passage='P9','questions.passage'));
  test('unknown evidence',()=>has(d=>d.questions[0].evidence=['P9'],'questions.evidence'));
  test('answer out of range',()=>has(d=>d.questions[0].answer=9,'questions.answer'));
  test('traps wrong length',()=>has(d=>d.questions[0].traps.pop(),'questions.traps'));
  test('feedback wrong length',()=>has(d=>d.questions[0].feedback.pop(),'questions.feedback'));
  test('correct trap must be null',()=>has(d=>d.questions[0].traps[1]='T08','questions.traps'));
  test('unknown trap',()=>has(d=>d.questions[0].traps[0]='T99','questions.traps'));
  test('unknown main',()=>has(d=>d.questions[0].main='T99','questions.main'));
  test('wrong null trap accepted',()=>assert.equal(validate(d=>d.questions[0].traps[0]=null).length,0));
  test('prompt 9 word overlap',()=>has(d=>d.questions[0].prompt='Read the note with care before drawing any firm','teaching.overlap'));
  test('question Chinese rejected',()=>has(d=>d.questions[0].prompt='读这段','language.english'));
  test('unknown pair guide',()=>has(d=>d.pair_guide='absent','pair.guide'));
  test('six phrases valid',()=>assert(!validate().some(f=>f.code.startsWith('phrases.'))));
  test('phrase key duplicate',()=>has(d=>d.phrases[1].key=d.phrases[0].key,'phrases.key'));
  for(const k of ['key','phrase','mean','from','use','watch'])test('phrase required '+k,()=>has(d=>delete d.phrases[0][k],'field.required'));
  test('phrase source missing',()=>has(d=>d.phrases[0].from='P9','phrases.from'));
  test('phrase source cannot copy a sentence',()=>has(d=>d.phrases[0].from='P1: source quote','phrases.from'));
  test('phrase absent',()=>has(d=>d.phrases[0].phrase='a vanished fragment','phrases.absent'));
  test('phrase count',()=>has(d=>d.phrases.pop(),'phrases.count'));
  test('phrase max length',()=>has(d=>d.phrases[0].phrase='one two three four five six seven','phrases.length'));
  test('placeholder uses shelf matching',()=>assert(!validate(d=>d.phrases[0].phrase='with [manner] care').some(f=>f.code==='phrases.absent')));
  for(const k of ['mean','use','watch'])test('phrase '+k+' overlap',()=>has(d=>d.phrases[0][k]='Read the note with care before drawing any firm','teaching.overlap'));
  test('six clozes valid',()=>assert(!validate().some(f=>f.code.startsWith('cloze.'))));
  test('unknown cloze key',()=>has(d=>d.cloze.items[0].phrase_key='missing','cloze.phrase'));
  test('duplicate cloze key',()=>has(d=>d.cloze.items[1].phrase_key='p0','cloze.phrase'));
  test('missing phrase coverage',()=>has(d=>d.cloze.items.pop(),'cloze.coverage'));
  test('cloze count',()=>has(d=>d.cloze.items.pop(),'cloze.count'));
  test('duplicate options',()=>has(d=>d.cloze.items[0].options.push(d.cloze.items[0].answer),'cloze.options'));
  test('answer absent',()=>has(d=>d.cloze.items[0].answer='absent','cloze.answer'));
  test('empty options',()=>has(d=>d.cloze.items[0].options=[],'cloze.options'));
  for(const k of ['phrase_key','before','after','answer','why'])test('cloze required '+k,()=>has(d=>d.cloze.items[0][k]='  ','field.required'));
  for(const [name,ch]of [['Chinese','中'],['Japanese','かな'],['Korean','한글']])test(name+' outside zh rejected',()=>has(d=>d.cloze.items[0].why=ch,'language.english'));
  test('optional zh only',()=>assert.equal(validate(d=>{d.questions[0].zh='问题';d.cloze.zh='练习';d.cloze.items[0].zh='解释';}).length,0));
  for(const k of ['key','phrase','mean','from','use','watch'])test('phrase '+k+' English only',()=>has(d=>d.phrases[0][k]='中','language.english'));
  for(const k of ['phrase_key','before','after','answer','why'])test('cloze '+k+' English only',()=>has(d=>d.cloze.items[0][k]='かな','language.english'));
  test('cloze option English only',()=>has(d=>d.cloze.items[0].options[1]='한글','language.english'));
  test('cloze title English only',()=>has(d=>d.cloze.title='中文','language.english'));
  test('focus English only',()=>has(d=>d.passages[0].focus='中文','language.english'));
  test('title English only',()=>has(d=>d.title='中文','language.english'));
  test('empty zh rejected',()=>has(d=>d.phrases[0].zh='','field.required'));
  test('unknown English field cannot hide CJK',()=>has(d=>d.phrases[0].extra='隐藏','language.english'));
  test('cloze overlap across assembled sentence',()=>has(d=>Object.assign(d.cloze.items[0],{before:'Read the note',answer:'with care',after:'before drawing any firm conclusion.'}),'teaching.overlap'));
  test('malformed nested activity types produce errors without throwing',()=>{for(const value of [null,2,'bad',{}])for(const k of ['questions','phrases'])assert(validate(d=>d[k]=[value]).some(f=>f.level==='error'));});
  const f=fixture(),root=path.join(dir,'root'),loc=path.join(root,'content/private/close_reading');fs.mkdirSync(path.join(loc,'build'),{recursive:true});fs.mkdirSync(path.join(loc,'drafts'));fs.mkdirSync(path.join(root,'content/shelf'),{recursive:true});
  fs.writeFileSync(path.join(loc,'p-sample.json'),JSON.stringify(f.data));fs.writeFileSync(path.join(loc,'build/p-sample.passages.json'),JSON.stringify(f.build));fs.writeFileSync(path.join(loc,'drafts/ignored.json'),'{}');fs.writeFileSync(path.join(root,'content/shelf/sample.json'),JSON.stringify({shelf:{id:'sample'},lessons:[f.guide]}));
  test('file loading and strict mode',()=>assert.equal(CR.checkFiles(undefined,{root,requireComplete:true}).totals.errors,0));
  test('only top-level JSON collected',()=>assert.equal(CR.collectFiles(root).length,1));
  test('missing private folder yields no files',()=>assert.equal(CR.checkFiles(undefined,{root:dir}).totals.errors,0));
  test('public payload and HTML isolation',()=>{const prefixes=CR.passagePrefixes();for(const o of require('./build_shelf.cjs').prepare('public')){const data=JSON.parse(o.html.match(/id="lesson-data">([\s\S]*?)<\/script>/)[1]);assert(!Object.hasOwn(data,'close_readings'));assert(!prefixes.some(t=>o.html.includes(t)||o.html.includes(JSON.stringify(t).slice(1,-1))));}});
  test('CLI draft versus --require-complete',()=>{
    const draft=copy(f.data);delete draft.questions;delete draft.phrases;delete draft.cloze;
    const draftFile=path.join(loc,'draft.json');fs.writeFileSync(draftFile,JSON.stringify(draft));
    const {spawnSync}=require('child_process');
    const command="process.exitCode=require("+JSON.stringify(__dirname+'/check_close_reading.cjs')+").main(process.argv.slice(1),{root:"+JSON.stringify(root)+"});";
    const plain=spawnSync(process.execPath,['-e',command,'--',draftFile],{encoding:'utf8'}),strict=spawnSync(process.execPath,['-e',command,'--','--require-complete',draftFile],{encoding:'utf8'});
    assert.equal(plain.status,0);assert(plain.stdout.includes('error 0 · warn 3'));assert.equal(strict.status,1);assert(strict.stdout.includes('error 3 · warn 0'));
  });
  test('CLI absent private folder skips',()=>{
    const {spawnSync}=require('child_process');
    const code="process.exitCode=require("+JSON.stringify(__dirname+'/check_close_reading.cjs')+").main([],{root:"+JSON.stringify(dir)+"});";
    const r=spawnSync(process.execPath,['-e',code],{encoding:'utf8'});assert.equal(r.status,0);assert(r.stdout.includes('skipping'));
  });
  test('falsy JSON is an error',()=>{const file=path.join(dir,'invalid.json');for(const v of [null,false,0]){fs.writeFileSync(file,JSON.stringify(v));assert(CR.checkFiles([file],{root}).totals.errors>0);}});
  test('internal preflight failure writes no variants',()=>{
    const original=CR.loadValidated,write=fs.writeFileSync;let writes=0;
    try{CR.loadValidated=()=>{throw Error('fixture validation failed');};fs.writeFileSync=()=>{writes++;};assert.throws(()=>require('./build_shelf.cjs').main(['public','internal']),/fixture validation failed/);assert.equal(writes,0);}
    finally{CR.loadValidated=original;fs.writeFileSync=write;}
  });
  test('public prefix guard catches original fixture and JSON escapes',()=>{
    const original=CR.passagePrefixes,read=fs.readFileSync,prefix='Original fixture words '+String.fromCharCode(34)+' never shared '+String.fromCharCode(60)+' extra text';
    try{CR.passagePrefixes=()=>[prefix];fs.readFileSync=function(file,...args){const v=read.call(fs,file,...args);return String(file).endsWith('templates/shelf_page.html')?String(v)+JSON.stringify(prefix).slice(1,-1).replace(/</g,'\\u003c'):v;};assert.throws(()=>require('./build_shelf.cjs').prepare('public'),/public rights boundary failed/);}
    finally{CR.passagePrefixes=original;fs.readFileSync=read;}
  });
  fs.writeFileSync(path.join(dir,'sample.html'),sampleHtml());
  console.log(`temporary fixtures retained: ${dir}`);console.log(`${n}/${n} passed`);
  return {passed:n,total:n,temporary_dir:dir};
}
module.exports={fixture,samplePayload,sampleHtml,run};
if(require.main===module)run();
