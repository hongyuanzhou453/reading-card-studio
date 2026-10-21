#!/usr/bin/env node
'use strict';
// Local metadata/build validation only: never opens a PDF or prints passage text.
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const C=require('./check_shelf.cjs');
const ROOT=C.ROOT;
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const list=v=>Array.isArray(v)?v:[];
const nonempty=v=>typeof v==='string'&&!!v.trim();
const fold=s=>String(s).replace(/\s+/g,' ').trim();
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const CJK=/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3100-\u312f\u31a0-\u31bf]/u;
function collectFiles(root=ROOT){
  const dir=path.join(root,'content/private/close_reading');
  return fs.existsSync(dir)?fs.readdirSync(dir).filter(f=>f.endsWith('.json')&&fs.statSync(path.join(dir,f)).isFile()).sort().map(f=>path.join(dir,f)):[];
}
function loadGuides(root=ROOT){
  const guides=new Map();
  for(const dir of ['content/shelf','content/private/shelf']){
    const full=path.join(root,dir);if(!fs.existsSync(full))continue;
    for(const f of fs.readdirSync(full).filter(f=>f.endsWith('.json')).sort()){
      const container=JSON.parse(fs.readFileSync(path.join(full,f),'utf8'));
      for(const l of list(container.lessons))if(l.kind==='guide')guides.set(l.id,{...l,shelf_id:container.shelf?.id});
    }
  }
  return guides;
}
function checkReading(data,build,{guides=new Map(),requireComplete=false,trapIds}={}){
  const findings=[];
  const add=(level,code,message)=>findings.push({level,code,message});
  const err=(code,msg)=>add('error',code,msg);
  const req=(v,label)=>{if(!nonempty(v))err('field.required',label+' requires a non-empty string');};
  const english=(v,label)=>{req(v,label);if(typeof v==='string'&&CJK.test(v))err('language.english',label+' must be English; use zh for Chinese');};
  const walk=(v,keys=[])=>{
    if(typeof v==='string'){if(!keys.includes('zh')&&CJK.test(v))err('language.english',keys.join('.')+' must be English; use zh');}
    else if(v&&typeof v==='object')for(const [k,x]of Object.entries(v))walk(x,keys.concat(k));
  };
  const traps=trapIds||new Set(JSON.parse(fs.readFileSync(path.join(ROOT,'docs/curriculum/traps.json'),'utf8')).traps.map(t=>t.id));
  const validTrap=t=>t===null||typeof t==='string'&&(traps.has(t)||/^lang:\S/.test(t)&&!CJK.test(t));
  if(!object(data)){err('schema.type','location must be an object');return findings;}
  if(data.schema!=='close_reading/v1')err('schema.version','expected close_reading/v1');
  if(!nonempty(data.id)||!/^[a-z0-9-]+$/.test(data.id))err('schema.id','safe non-empty course id required');
  if(!nonempty(data.pair_guide)||!guides.has(data.pair_guide))err('pair.guide','pair_guide must refer to an internal shelf guide');
  if(data.title!==undefined)english(data.title,'title');
  if(data.minutes!==undefined&&(!Number.isFinite(data.minutes)||data.minutes<=0))err('minutes.invalid','minutes must be positive');
  const r=object(data.report)?data.report:{};
  for(const k of ['institution','title','published'])english(r[k],'report.'+k);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(r.published||''))err('report.date','published must be YYYY-MM-DD');
  if(!/^[a-f0-9]{64}$/.test(r.pdf_sha256||''))err('report.sha','PDF sha256 required');
  if(!Number.isInteger(r.page_count)||r.page_count<1)err('report.pages','positive PDF page count required');
  const ps=list(data.passages),ids=new Set();
  if(!ps.length)err('passages.empty','non-empty passages required');
  ps.forEach((p,i)=>{
    if(!object(p)){err('passages.type','passage '+i+' must be an object');return;}
    if(!/^P[1-9]\d*$/.test(p.id||'')||ids.has(p.id))err('passages.id','passage ids must be unique P numbers');ids.add(p.id);
    if(!Number.isInteger(p.page)||p.page<1||p.page>r.page_count)err('passages.page','passage '+i+' page out of range');
    english(p.focus,'passages.'+i+'.focus');
    for(const k of ['start','end']){req(p[k],'passages.'+i+'.'+k);if(nonempty(p[k])&&fold(p[k]).split(' ').length>8)err('anchors.length','passage '+i+' '+k+' exceeds 8 words');}
  });
  const bp=list(build?.passages);
  if(!object(build))err('build.missing','passage build missing or invalid');
  else{
    if(build.schema!=='close_reading_passages/v1'||build.id!==data.id)err('build.schema','build schema or course id differs');
    if(build.report?.pdf_sha256!==r.pdf_sha256||build.report?.page_count!==r.page_count)err('build.report','build PDF fingerprint or page count differs');
    if(bp.length!==ps.length)err('build.passages','build passage count differs');
    ps.forEach((p,i)=>{
      const b=bp[i];if(!object(p)||!object(b)){err('build.passages','build passage '+i+' missing or invalid');return;}
      if(b.id!==p.id||b.page!==p.page)err('build.order','build passage '+i+' id, page or order differs');
      if(!nonempty(b.text))err('build.text','build passage '+i+' text required');
      else{
        if(sha(b.text)!==b.sha256)err('build.sha','build passage '+i+' text fingerprint differs');
        const t=fold(b.text);
        if(!nonempty(p.start)||!nonempty(p.end)||!t.startsWith(fold(p.start))||!t.endsWith(fold(p.end)))err('build.anchors','build passage '+i+' anchors are stale');
      }
    });
  }
  const original=bp.filter(object).map(p=>p.text).filter(nonempty);
  const teaching=(v,label)=>{english(v,label);if(typeof v==='string'&&original.some(t=>C.longestSharedRun(v,t).length>8))err('teaching.overlap',label+' overlaps source by more than 8 words');};
  if(data.title!==undefined)teaching(data.title,'title');
  ps.filter(object).forEach((p,i)=>teaching(p.focus,'passages.'+i+'.focus'));
  function activity(k){
    if(!Object.hasOwn(data,k)){add(requireComplete?'error':'warn','content.pending',k+' content pending, C-009'+(requireComplete?' (--require-complete)':''));return false;}
    walk(data[k],[k]);return true;
  }
  if(activity('questions')){
    const qs=list(data.questions),qids=new Set();
    if(!Array.isArray(data.questions)||qs.length!==3)err('questions.count','exactly 3 questions required');
    qs.forEach((q,i)=>{
      if(!object(q)){err('questions.type','question '+i+' must be an object');return;}
      req(q.id,'question id');if(qids.has(q.id))err('questions.id','duplicate question id');qids.add(q.id);
      for(const k of ['label','prompt'])teaching(q[k],'questions.'+i+'.'+k);
      if(!ids.has(q.passage))err('questions.passage','question '+i+' passage not found');
      if(!Array.isArray(q.evidence)||!q.evidence.length||q.evidence.some(id=>!ids.has(id)))err('questions.evidence','question '+i+' evidence not found');
      const opts=list(q.options);
      if(!Array.isArray(q.options)||opts.length!==3)err('questions.options','question '+i+' requires 3 options');
      opts.forEach((v,j)=>teaching(v,'questions.'+i+'.options.'+j));
      if(!Number.isInteger(q.answer)||q.answer<0||q.answer>=opts.length)err('questions.answer','question '+i+' answer out of range');
      if(!Array.isArray(q.feedback)||q.feedback.length!==opts.length)err('questions.feedback','question '+i+' feedback length differs');
      list(q.feedback).forEach((v,j)=>teaching(v,'questions.'+i+'.feedback.'+j));
      if(!Array.isArray(q.traps)||q.traps.length!==opts.length)err('questions.traps','question '+i+' traps length differs');
      else q.traps.forEach((v,j)=>{if(j===q.answer?v!==null:!validTrap(v))err('questions.traps','question '+i+' trap invalid');});
      if(q.main!==undefined&&!validTrap(q.main))err('questions.main','question '+i+' main invalid');
      if(q.zh!==undefined)req(q.zh,'questions.'+i+'.zh');
    });
  }
  const keys=new Set();
  if(activity('phrases')){
    if(!Array.isArray(data.phrases)||data.phrases.length!==6)err('phrases.count','exactly 6 phrases required');
    list(data.phrases).forEach((p,i)=>{
      if(!object(p)){err('phrases.type','phrase '+i+' must be an object');return;}
      for(const k of ['key','phrase','mean','from','use','watch'])english(p[k],'phrases.'+i+'.'+k);
      if(keys.has(p.key))err('phrases.key','duplicate phrase key');keys.add(p.key);
      if(!ids.has(p.from))err('phrases.from','phrase '+i+' from must be one valid passage id');
      const text=bp.find(b=>object(b)&&b.id===p.from)?.text;
      if(!nonempty(p.phrase)||!text||!C.phraseIn(text,p.phrase))err('phrases.absent','phrase '+i+' fixed fragments absent from referenced passage');
      const wc=String(p.phrase||'').replace(/\[[^\]]*\]/g,'x').toLowerCase().match(/[a-z0-9$%]+(?:[.,'-][a-z0-9%]+)*/g)||[];
      if(wc.length>6)err('phrases.length','phrase '+i+' exceeds 6 words');
      for(const k of ['mean','use','watch'])teaching(p[k],'phrases.'+i+'.'+k);
      if(p.zh!==undefined)req(p.zh,'phrases.'+i+'.zh');
    });
  }
  if(activity('cloze')){
    const cz=data.cloze,items=list(cz?.items),used=new Set();
    if(!object(cz)){err('cloze.type','cloze must be an object');}
    teaching(cz?.title,'cloze.title');
    if(!Array.isArray(cz?.items)||items.length!==6)err('cloze.count','exactly 6 cloze items required');
    items.forEach((c,i)=>{
      if(!object(c)){err('cloze.type','cloze item '+i+' must be an object');return;}
      for(const k of ['phrase_key','before','after','answer','why'])english(c[k],'cloze.'+i+'.'+k);
      if(!keys.has(c.phrase_key)||used.has(c.phrase_key))err('cloze.phrase','cloze item '+i+' unknown or repeated phrase_key');used.add(c.phrase_key);
      const opts=list(c.options);
      if(!Array.isArray(c.options)||!opts.length||new Set(opts).size!==opts.length)err('cloze.options','cloze item '+i+' requires unique non-empty options');
      opts.forEach((v,j)=>teaching(v,'cloze.'+i+'.options.'+j));
      if(opts.filter(v=>v===c.answer).length!==1)err('cloze.answer','cloze item '+i+' answer must occur once in options');
      for(const k of ['before','after','answer','why'])teaching(c[k],'cloze.'+i+'.'+k);
      if(nonempty(c.before)&&nonempty(c.answer)&&nonempty(c.after))teaching([c.before,c.answer,c.after].join(' '),'cloze.'+i+'.sentence');
      if(c.zh!==undefined)req(c.zh,'cloze.'+i+'.zh');
    });
    if(used.size!==keys.size||[...keys].some(k=>!used.has(k)))err('cloze.coverage','each phrase must be used exactly once');
    if(cz?.zh!==undefined)req(cz.zh,'cloze.zh');
  }
  return findings;
}
function checkFiles(files,opts={}){
  const root=opts.root||ROOT;
  const results=[],readings=[];
  let guides;
  try{guides=opts.guides||loadGuides(root);}catch{guides=new Map();results.push({file:'shelf guides',findings:[{level:'error',code:'pair.load',message:'cannot load shelf guide metadata'}]});}
  const seen=new Set();
  for(const file of files||collectFiles(root)){
    let data,build,loaded=false,findings=[];
    try{data=JSON.parse(fs.readFileSync(file,'utf8'));loaded=true;}catch{findings.push({level:'error',code:'location.read',message:'cannot read location JSON'});}
    if(loaded && !object(data))findings.push(...checkReading(data,undefined,{...opts,guides}));
    if(object(data)){
      const buildFile=path.join(path.dirname(file),'build',String(data.id)+'.passages.json');
      if(typeof data.id==='string'&&/^[a-z0-9-]+$/.test(data.id))try{build=JSON.parse(fs.readFileSync(buildFile,'utf8'));}catch{}
      findings.push(...checkReading(data,build,{...opts,guides}));
      if(seen.has(data.id))findings.push({level:'error',code:'schema.id',message:'duplicate course id'});seen.add(data.id);
      if(guides.has(data.id))findings.push({level:'error',code:'schema.id',message:'course id collides with a guide'});
      readings.push({data,build,guide:guides.get(data.pair_guide)});
    }
    results.push({file,findings});
  }
  const all=results.flatMap(r=>r.findings);
  return {results,readings,totals:{readings:readings.length,errors:all.filter(f=>f.level==='error').length,warnings:all.filter(f=>f.level==='warn').length}};
}
function loadValidated(opts={}){const report=checkFiles(undefined,opts);if(report.totals.errors)throw Error('close readings: '+report.totals.errors+' error(s); nothing written. Run node scripts/check_close_reading.cjs');return report.readings;}
// Public boundary scan reads builds directly, without requiring private course completion.
function passagePrefixes(root=ROOT){
  const dir=path.join(root,'content/private/close_reading/build');if(!fs.existsSync(dir))return [];
  return fs.readdirSync(dir).filter(f=>f.endsWith('.passages.json')).flatMap(f=>{
    const b=JSON.parse(fs.readFileSync(path.join(dir,f),'utf8'));
    return list(b.passages).filter(p=>nonempty(p?.text)).map(p=>p.text.slice(0,60));
  });
}
function main(argv=process.argv.slice(2),{root=ROOT}={}){
  if(!fs.existsSync(path.join(root,'content/private'))){console.log('content/private/ absent; skipping private close readings.');return 0;}
  const requireComplete=argv.includes('--require-complete'),files=argv.filter(a=>a!=='--require-complete');
  const report=checkFiles(files.length?files.map(f=>path.resolve(f)):undefined,{requireComplete,root});
  for(const r of report.results){console.log(`${r.findings.some(f=>f.level==='error')?'FAIL':'ok'} ${path.basename(r.file)}`);for(const f of r.findings)console.log(`  ${f.level} ${f.code}: ${f.message}`);}
  const t=report.totals;console.log(`close readings ${t.readings} · error ${t.errors} · warn ${t.warnings}`);return t.errors?1:0;
}
if(require.main===module)process.exitCode=main();
module.exports={collectFiles,loadGuides,checkReading,checkFiles,loadValidated,passagePrefixes,main};
