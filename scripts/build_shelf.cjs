#!/usr/bin/env node
'use strict';
// Validate every requested variant before writing. One page per shelf preserves R010's data interface.
const fs=require('fs');
const path=require('path');
const crypto=require('crypto');
const C=require('./check_shelf.cjs');
const CR=require('./check_close_reading.cjs');
const VARIANTS={
  public:{dir:'deliverables/web',dirs:['content/shelf']},
  internal:{dir:'content/private/build',dirs:['content/shelf','content/private/shelf']}
};
const escape=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
function prepare(name){
  const v=VARIANTS[name];if(!v)throw Error('unknown variant: '+name);
  const files=C.collectFiles().filter(f=>v.dirs.includes(path.relative(C.ROOT,path.dirname(f)).split(path.sep).join('/')));
  const report=C.checkFiles(files,{channel:name==='public'?'public_web':'internal_preview'});
  if(report.totals.errors)throw Error(`${name}: ${report.totals.errors} error(s); nothing written. Run node scripts/check_shelf.cjs for findings.`);
  if(!files.length)throw Error(name+': no shelf data');
  const groups=new Map();
  for(const file of files){
    const c=JSON.parse(fs.readFileSync(file,'utf8'));
    if(!groups.has(c.shelf.id))groups.set(c.shelf.id,{shelf:{...c.shelf},lessons:[]});
    groups.get(c.shelf.id).lessons.push(...c.lessons);
  }
  const closeReadings=name==='internal'?CR.loadValidated():[];
  const sourcePrefixes=name==='public'?CR.passagePrefixes():[];
  const lessonIds=new Set([...groups.values()].flatMap(c=>c.lessons.map(l=>l.id)));
  for(const {data,guide} of closeReadings){
    if(lessonIds.has(data.id))throw Error('close reading id collides with shelf lesson');
    if(!guide||!groups.has(guide.shelf_id))throw Error('close reading guide shelf missing');
  }
  return [...groups.values()].map(c=>{
    if(!/^[a-z0-9-]+$/.test(c.shelf.id))throw Error('unsafe shelf id');
    // E-012's technology container has no page_title; derive display metadata without mutating its lessons.
    const shelf={...c.shelf,page_title:c.shelf.page_title||c.shelf.title+' Shelf'};
    const title=shelf.page_title;
    const lessons=c.lessons.map(l=>{
      const result={...l,source:{...l.source}};
      // Private input references serve validation only; do not ship them in public teaching payloads.
      if(name==='public'){delete result.report_text;delete result.source.report_text;}
      return result;
    });
    const payload={schema:'shelf/v1.1-en',meta:{variant:name,title},shelf,trap_names:C.TRAP_NAMES,lessons};
    if(name==='internal'){
      const selected=closeReadings.filter(r=>r.guide.shelf_id===c.shelf.id);
      if(selected.length)payload.close_readings=selected.map(({data:d,build:b,guide:g})=>({
        id:d.id,pair_guide:d.pair_guide,pair:g.pair,
        title:d.title||'Close reading: '+d.report.title,minutes:d.minutes||15,
        report:Object.fromEntries(['institution','title','published','page_count'].map(k=>[k,d.report[k]])),
        passages:d.passages.map((p,i)=>({id:p.id,page:p.page,focus:p.focus,text:b.passages[i].text})),
        questions:d.questions||[],phrases:d.phrases||[],cloze:d.cloze||null
      }));
    }
    let html=fs.readFileSync(path.join(C.ROOT,'scripts/templates/shelf_page.html'),'utf8');
    for(const key of ['__LESSON_DATA__','__PAGE_TITLE__','__INTERNAL_WARNING__'])if(!html.includes(key))throw Error('template placeholder missing: '+key);
    html=html.replace('__PAGE_TITLE__',()=>escape(title))
      .replace('__INTERNAL_WARNING__',()=>name==='internal'?'<p id="internal-warning" role="note" style="margin:0;padding:12px 16px;background:#f3e6dc">内部预览，含未批准材料</p>':'')
      .replace('__LESSON_DATA__',()=>JSON.stringify(payload).replace(/</g,'\\u003c'));
    html='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'+html.replace('</style>','</style></head><body>')+'</body></html>\n';
    if(/<script[^>]+src=|<link[^>]+href=|@import|url\(\s*['"]?https?:/i.test(html))throw Error('external resources in template');
    if(name==='public'&&(/content\/private|\/Volumes\//.test(html)||lessons.some(l=>!C.publicAllowed(l))))throw Error('public rights boundary failed');
    if(name==='public'&&(Object.hasOwn(payload,'close_readings')||sourcePrefixes.some(t=>html.includes(t)||html.includes(JSON.stringify(t).slice(1,-1).replace(/</g,'\\u003c')))))throw Error('public rights boundary failed: original passage text');
    const slug=shelf.id.replace(/-/g,'_');
    const out=`${v.dir}/shelf_${slug}${name==='internal'?'_internal':''}_v0_1.html`;
    return {name,shelf:shelf.id,out,html,ids:lessons.map(l=>l.id).concat((payload.close_readings||[]).map(l=>l.id)),sha256:crypto.createHash('sha256').update(html).digest('hex')};
  });
}
function main(names=[]){
  if(!names.length)names=['public','internal'];
  const outputs=names.flatMap(prepare); // An internal failure cannot leave a new public package behind.
  for(const o of outputs){const file=path.join(C.ROOT,o.out);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,o.html);console.log(`${o.name}/${o.shelf}: ${o.ids.length} lessons [${o.ids.join(', ')}] → ${o.out}; sha256 ${o.sha256}`);}
  return outputs.map(({html,...rest})=>rest);
}
if(require.main===module)try{main(process.argv.slice(2));}catch(e){console.error(e.message);process.exitCode=1;}
module.exports={prepare,main,VARIANTS};
