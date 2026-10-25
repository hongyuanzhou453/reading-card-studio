#!/usr/bin/env node
'use strict';
// shelf/v1.1-en gate. Node built-ins only. No network, PDFs or external volumes.
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const DIRS = ['content/shelf', 'content/private/shelf'];
const clean = s => String(s ?? '').replace(/\[\[([^|\]]+)\|([\s\S]*?)\]\]/g, '$2').replace(/\{\{([\s\S]*?)\}\}/g, '$1');
// Verbatim checks allow ONLY quote folding and whitespace collapse (case/dashes stay significant).
const norm = s => clean(s).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
const words = s => norm(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(/\s+/).filter(Boolean);
const lemma = t => ({kept:'keep',changed:'change',changes:'change',remains:'remain',estimates:'estimate'}[t] || t);
const tokens = s => words(s).map(lemma);
const rel = p => path.relative(ROOT, path.resolve(p)).split(path.sep).join('/');
// Canonical names/ids come from the curriculum, never from a shelf's cached names.
function trapNames() {
  const names={};
  const md=fs.readFileSync(path.join(ROOT,'docs/curriculum/traps.md'),'utf8');
  for(const m of md.matchAll(/^\| (T\d{2}) \| ([^|]+) \|/gm))names[m[1]]=m[2].trim();
  if(Object.keys(names).length!==20)throw Error('canonical trap directory must contain 20 names');
  return names;
}
const TRAP_NAMES=trapNames();
const validTrap = t => typeof t==='string' && (Object.hasOwn(TRAP_NAMES,t) || /^lang:.+/.test(t));
const KINDS={official:'R2',company:'R1',guide:'R0d'};
const approved = a => !!a && typeof a==='object' && a.status==='approved' && typeof a.by==='string' && !!a.by.trim() && /^\d{4}-\d{2}-\d{2}$/.test(a.date||'');
const publicAllowed = l => ['R2','R3'].includes(l.source?.tier) || ['R1','R0d'].includes(l.source?.tier) && approved(l.source.approval);
// Keep R010's case-sensitive rating names: the ordinary verb 'hold' is not a rating.
const RATING=/\b(?:price targets?|target prices?|price objectives?|PTs?|ratings?|Buy|Sell|Hold|Overweight|Underweight|Equal[- ]?weight|Neutral|Outperform|Underperform|Market[- ]perform|Sector[- ]perform)\b/;
const publicReportsOk = src => Array.isArray(src.public_reports) && src.public_reports.length>0 && src.public_reports.every(r=>r && r.outlet && /^\d{4}-\d{2}-\d{2}$/.test(r.date||'') && /^https:\/\//.test(r.url||''));
// D-020's alternative requires attribution in EACH rating/target sentence. These
// explicit forms accept straight/curly quotes via norm(); another sentence cannot supply it.
const RATING_ATTRIBUTION=[/\bthe bank's\b/i,/\bits view\b/i,/\brated\b/i];
const ratingBasisOk = b => !!b && typeof b==='object' && !Array.isArray(b) && b.decision==='D-020' &&
  Array.isArray(b.ratings) && b.ratings.length>0 && b.ratings.every(r=>r &&
    typeof r.date==='string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date) &&
    typeof r.label==='string' && !!r.label.trim() && Number.isInteger(r.page) && r.page>0);
const reportWords = s => String(s).toLowerCase().replace(/[’‘]/g,"'").match(/[a-z0-9$%]+(?:[.,'-][a-z0-9%]+)*/g)||[];
function longestSharedRun(text,source) {
  const a=reportWords(text),b=reportWords(source),pos=new Map();
  b.forEach((w,j)=>{if(!pos.has(w))pos.set(w,[]);pos.get(w).push(j);});
  let best=0,end=-1,prev=new Map();
  for(let i=0;i<a.length;i++){const cur=new Map();for(const j of pos.get(a[i])||[]){const n=(prev.get(j-1)||0)+1;cur.set(j,n);if(n>best){best=n;end=i;}}prev=cur;}
  return {length:best,words:best?a.slice(end-best+1,end+1).join(' '):''};
}
const cjk = /[\u3400-\u9fff\uf900-\ufaff]/;
const forbidden = /guaranteed|insider|独家|重磅|爆款|华尔街级|专精|你将收获|这一期你会带走什么|理解有偏差|\p{Emoji_Presentation}|[\u2600-\u27bf]\ufe0f|⚔/u;
// Merge the D-009 and R010 fictional-wording gates.
const fiction = /\b(?:fictional|hypothetical company|mock research|practice note|Larkfield|Analyst [AB])\b|虚构|练习研报/i;
const FICTIONAL=fiction;
const json = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const permutation = (a,n) => Array.isArray(a) && a.length===n && new Set(a).size===n && a.every(i=>Number.isInteger(i)&&i>=0&&i<n);
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
function buildAnswers(b) {
  return (b.accept || []).map(a => Array.isArray(a) ? a.map(x => typeof x==='number' ? b.pieces[x] : x) : []);
}
function phraseParts(phrase) {
  // Fixed fragments around [size]/[level]/X/ellipsis are ordered, not loose keyword matches.
  // Parentheses describe an optional insert; slash separates alternative source forms.
  return String(phrase).split(/\s*\/\s*/).map(alt=>alt.replace(/\([^)]*\)/g,'').split(/\[[^\]]+\]|\bX\b|…|\.{3}/).map(tokens).filter(a=>a.length));
}
function containsParts(text,parts) {
  const ts=tokens(text);let cursor=0;
  for(const part of parts){let at=-1;for(let i=cursor;i<=ts.length-part.length;i++)if(part.every((t,k)=>ts[i+k]===t)){at=i;break;}if(at<0)return false;cursor=at+part.length;}
  return parts.length>0;
}
function phraseIn(text,phrase) {
  // ± is a symbol phrase; its parenthetical reading is explanatory, not part of the source.
  if(String(phrase).startsWith('±'))return String(text).includes('±');
  const forms=[String(phrase).replace(/\(([^)]*)\)/g,'$1'),String(phrase).replace(/\([^)]*\)/g,'')];
  return forms.some(form=>phraseParts(form).some(parts=>containsParts(text,parts)));
}
function englishWalk(value,visit,keys=[]) {
  if(typeof value==='string'){visit(value,keys);return;}
  if(value&&typeof value==='object')for(const [k,v] of Object.entries(value))englishWalk(v,visit,keys.concat(k));
}
function isChineseField(keys) {
  const key=keys.at(-1);
  return keys.some(k=>['zh','zh_intro','intro_zh'].includes(k)) ||
    keys[0]==='terms'&&keys.length===3&&key==='2' ||
    keys[0]==='phrases'&&['zh','cat'].includes(key) || same(keys,['build','prompt']);
}
function checkTimeline(t,err) {
  if(!t||typeof t!=='object'||Array.isArray(t)){err('timeline.type','doc.timeline must be an object');return;}
  const field=(o,k,name,required=false)=>{
    if(required||Object.hasOwn(o,k))if(typeof o[k]!=='string'||!o[k].trim())err('timeline.field',name+' must be a non-empty string');
  };
  field(t,'factor','doc.timeline.factor',true);
  field(t,'who','doc.timeline.who');
  field(t,'question','doc.timeline.question');
  if(typeof t.question==='string'&&!t.question.trim().endsWith('?'))err('timeline.question','doc.timeline.question must end with ?');
  // SOP v1.2: L1/L2 need a turn across dates; L3 is a condition stated inside one report (R024).
  if(Object.hasOwn(t,'level')&&!['L1','L2','L3'].includes(t.level))err('timeline.level','doc.timeline.level must be L1, L2 or L3');
  if(Object.hasOwn(t,'zh')&&typeof t.zh!=='string')err('timeline.field','doc.timeline.zh must be a string');
  if(!Array.isArray(t.points)){err('timeline.points','doc.timeline.points must contain 3–6 points');return;}
  if(t.points.length<3||t.points.length>6)err('timeline.points','doc.timeline.points must contain 3–6 points');
  const stances=new Set(['tailwind','headwind','manageable','easing','neutral']);
  const positive=new Set(['tailwind','manageable','easing']);
  let previous='',hasPositive=false,hasHeadwind=false,hasCondition=false;
  for(const [i,p] of t.points.entries()){
    const name='doc.timeline.points.'+i;
    if(!p||typeof p!=='object'||Array.isArray(p)){err('timeline.point',name+' must be an object');continue;}
    if(typeof p.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(p.date)||!Number.isFinite(Date.parse(p.date))||new Date(p.date).toISOString().slice(0,10)!==p.date)err('timeline.date',name+'.date must be a valid YYYY-MM-DD date');
    else{if(previous&&p.date<=previous)err('timeline.order',name+'.date must be strictly ascending without duplicates');previous=p.date;}
    if(!stances.has(p.stance))err('timeline.stance',name+'.stance is unknown');
    if(positive.has(p.stance))hasPositive=true;
    if(p.stance==='headwind')hasHeadwind=true;
    field(p,'label',name+'.label',true);
    if(typeof p.label==='string'&&reportWords(clean(p.label)).length>14)err('timeline.label',name+'.label exceeds 14 words');
    field(p,'figure',name+'.figure');
    if(Object.hasOwn(p,'condition')){
      field(p,'condition',name+'.condition');
      if(p.stance!=='neutral')err('timeline.condition',name+'.condition belongs on a neutral (two-sided) point');
      else if(typeof p.condition==='string'&&p.condition.trim())hasCondition=true;
    }
  }
  // Neutral does not establish a turn; positive stances and headwind must both occur.
  // L3: one neutral point must state both edges in `condition`, and at least one dated point must take a side.
  if(t.level==='L3'){if(!hasCondition||!(hasPositive||hasHeadwind))err('timeline.l3','L3 时间线需要一个写明两端条件的中性节点（condition），且至少一个有方向的节点');}
  else if(!hasPositive||!hasHeadwind)err('timeline.flip','时间线没有逻辑转向');
}
// C-014: doc.exhibits, a bank exhibit redrawn from its printed numbers. Printed fields are quotes and must appear in
// report_text; frame and find texts are our words and stay inside the guide overlap gate.
const EX_PARTS=['title','units','key','note','source'];
const EX_PRINTED=new Set(['id','number','page','type','title','units','categories','series','refs','axes','note','source','totals','rows','periods','columns','values','row_label','total','steps','unit']);
const exSlug=s=>String(s).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');
const halfStep=v=>{const m=String(v).match(/\.(\d+)$/);return 0.5*Math.pow(10,-(m?m[1].length:0));};
// What a printed rate may be when the bank divided unrounded figures and printed rounded labels.
function rateInterval(a,b,v){const ha=halfStep(a),hb=halfStep(b),hv=halfStep(v);if(b-hb<=0)return null;return [Math.max(a-ha,0)/(b+hb)*100-hv,(a+ha)/(b-hb)*100+hv];}
function exhibitRefOk(l,ref){
  const m=/^(ex\d{1,2}):([a-z0-9-]+)$/.exec(String(ref));if(!m)return false;
  const ex=(Array.isArray(l.doc?.exhibits)?l.doc.exhibits:[]).find(e=>e&&e.id===m[1]);if(!ex)return false;
  const cats=Array.isArray(ex.categories)?ex.categories:Array.isArray(ex.rows)?ex.rows:Array.isArray(ex.steps)?ex.steps.map(s=>s&&s.label):[];
  return EX_PARTS.includes(m[2])||cats.map(exSlug).includes(m[2]);
}
function checkExhibits(l,err) {
  const list=l.doc.exhibits;
  if(l.kind!=='guide')err('exhibits.kind','doc.exhibits is supported on research guides only (printed labels are checked against report_text)');
  if(!Array.isArray(list)||list.length<1||list.length>3){err('exhibits.type','doc.exhibits must contain 1–3 exhibits');return;}
  const ids=new Set();
  const str=(v,name,max)=>{if(typeof v!=='string'||!v.trim()){err('exhibits.field',name+' must be a non-empty string');return false;}if(max&&reportWords(v).length>max)err('exhibits.length',name+' exceeds '+max+' words');return true;};
  const ok=s=>s&&Array.isArray(s.values)&&s.values.every(v=>typeof v==='number'&&Number.isFinite(v));
  list.forEach((ex,x)=>{
    const at='doc.exhibits.'+x;
    if(!ex||typeof ex!=='object'||Array.isArray(ex)){err('exhibits.type',at+' must be an object');return;}
    if(typeof ex.id!=='string'||!/^ex\d{1,2}$/.test(ex.id)||ids.has(ex.id))err('exhibits.id',at+'.id must be a unique exN');else ids.add(ex.id);
    if(typeof ex.number!=='string'||!/^Exhibit \d{1,3}$/.test(ex.number))err('exhibits.field',at+'.number must read "Exhibit N"');
    if(!Number.isInteger(ex.page)||ex.page<1)err('exhibits.field',at+'.page must be a positive integer');
    if(!['bar-line','table','waterfall'].includes(ex.type))err('exhibits.type',at+'.type must be bar-line, table or waterfall');
    // C-014c: some exhibits print no note (Exhibit 2); the frame still explains what is counted in our words.
    str(ex.title,at+'.title',20);str(ex.units,at+'.units',4);if(Object.hasOwn(ex,'note'))str(ex.note,at+'.note',30);str(ex.source,at+'.source',12);
    const isTable=ex.type==='table',isFall=ex.type==='waterfall';
    const cats=isTable?(Array.isArray(ex.rows)?ex.rows:[]):isFall?(Array.isArray(ex.steps)?ex.steps.map(s=>s&&s.label):[]):(Array.isArray(ex.categories)?ex.categories:[]);
    if(isTable)checkExhibitTable(ex,at,err,str);
    else if(isFall)checkExhibitFall(ex,at,err,str);
    else{
    if(Object.hasOwn(ex,'category_label'))str(ex.category_label,at+'.category_label',4);
    if(cats.length<2||cats.length>12||cats.some(c=>typeof c!=='string'||!c.trim()||!exSlug(c)||reportWords(c).length>4))err('exhibits.categories',at+'.categories must be 2–12 short labels');
    else if(new Set(cats.map(exSlug)).size!==cats.length)err('exhibits.categories',at+'.categories must have distinct slugs');
    const series=Array.isArray(ex.series)?ex.series:[];
    if(!series.length||series.length>4)err('exhibits.series',at+'.series must contain 1–4 series');
    const keys=new Set();
    series.forEach((s,j)=>{
      const sn=at+'.series.'+j;
      if(!s||typeof s!=='object'||Array.isArray(s)){err('exhibits.series',sn+' must be an object');return;}
      if(typeof s.key!=='string'||!/^[a-z]{1,12}$/.test(s.key)||keys.has(s.key))err('exhibits.series',sn+'.key must be unique lowercase letters');else keys.add(s.key);
      str(s.label,sn+'.label',6);str(s.unit,sn+'.unit',3);
      if(!['bar','line'].includes(s.mark))err('exhibits.series',sn+'.mark must be bar or line');
      if(!ok(s)||s.values.length!==cats.length)err('exhibits.values',sn+'.values must give one number per category');
      else if(s.mark==='bar'&&s.values.some(v=>v<0))err('exhibits.values',sn+'.values: a bar cannot be negative');
    });
    const bars=series.filter(s=>s&&s.mark==='bar'),lines=series.filter(s=>s&&s.mark==='line'),byKey=k=>series.find(s=>s&&s.key===k);
    if(!bars.length||bars.length>2||lines.length>1)err('exhibits.series',at+': 1–2 bar series and at most 1 line series');
    const fits=s=>ok(s)&&s.values.length===cats.length;
    for(const s of lines)if(Object.hasOwn(s,'ratio')){
      const pair=Array.isArray(s.ratio)&&s.ratio.length===2?s.ratio.map(byKey):[];
      if(pair.length!==2||pair.some(p=>!p||p.mark!=='bar')){err('exhibits.ratio',at+': ratio must name two bar series');continue;}
      const [num,den]=pair;if(!fits(s)||!fits(num)||!fits(den))continue;
      // The bank divides unrounded figures; a printed rate must fall inside what the rounded labels allow.
      s.values.forEach((v,i)=>{
        const a=num.values[i],b=den.values[i],ha=halfStep(a),hb=halfStep(b),hv=halfStep(v);
        if(b-hb<=0)return;
        const lo=Math.max(a-ha,0)/(b+hb)*100,hi=(a+ha)/(b-hb)*100;
        if(v<lo-hv-1e-9||v>hi+hv+1e-9)err('exhibits.ratio',at+': '+cats[i]+' '+v+s.unit+' cannot come from '+a+' ÷ '+b+' with rounded labels');
      });
    }
    const refs=Object.hasOwn(ex,'refs')?ex.refs:[];
    if(!Array.isArray(refs)||refs.length>2)err('exhibits.refs',at+'.refs must be an array of at most 2');
    else refs.forEach((r,j)=>{
      const rn=at+'.refs.'+j;
      if(!r||typeof r!=='object'||Array.isArray(r)){err('exhibits.refs',rn+' must be an object');return;}
      str(r.label,rn+'.label',4);str(r.unit,rn+'.unit',3);
      if(typeof r.value!=='number'||!Number.isFinite(r.value))err('exhibits.refs',rn+'.value must be a number');
      if(typeof r.printed!=='boolean')err('exhibits.refs',rn+'.printed must be true or false');
      if(r.printed===false){
        const src=list.find(e=>e&&e!==ex&&e.id===r.from),twin=src&&Array.isArray(src.refs)&&src.refs.find(q=>q&&q.label===r.label&&q.printed===true);
        if(!twin||twin.value!==r.value)err('exhibits.refs',rn+': a value not printed here must equal the same printed reference in another exhibit (from)');
      }
      const ratio=lines[0]&&Array.isArray(lines[0].ratio)&&lines[0].ratio.map(byKey);
      if(r.printed===true&&ex.totals===true&&ratio&&ratio.every(fits)&&r.unit===lines[0].unit&&Number.isFinite(r.value)){
        const [num,den]=ratio,sa=num.values.reduce((p,v)=>p+v,0),sb=den.values.reduce((p,v)=>p+v,0);
        const ha=num.values.reduce((p,v)=>p+halfStep(v),0),hb=den.values.reduce((p,v)=>p+halfStep(v),0),hv=halfStep(r.value);
        const lo=Math.max(sa-ha,0)/(sb+hb)*100,hi=(sa+ha)/(sb-hb)*100;
        if(r.value<lo-hv-1e-9||r.value>hi+hv+1e-9)err('exhibits.refs',rn+': '+r.value+r.unit+' does not match the totals ('+sa+' ÷ '+sb+')');
      }
    });
    if(Object.hasOwn(ex,'totals')&&typeof ex.totals!=='boolean')err('exhibits.field',at+'.totals must be true or false');
    if(Object.hasOwn(ex,'axes')){
      const ax=ex.axes,pair=r=>Array.isArray(r)&&r.length===2&&r.every(v=>typeof v==='number'&&Number.isFinite(v))&&r[0]<r[1];
      if(!ax||typeof ax!=='object'||Array.isArray(ax)||Object.hasOwn(ax,'bar')&&!pair(ax.bar)||Object.hasOwn(ax,'line')&&!pair(ax.line))err('exhibits.axes',at+'.axes must hold [min, max] pairs');
      else{
        if(ax.bar&&bars.some(s=>fits(s)&&s.values.some(v=>v<ax.bar[0]||v>ax.bar[1])))err('exhibits.axes',at+': a bar falls outside axes.bar');
        if(ax.line&&(lines.some(s=>fits(s)&&s.values.some(v=>v<ax.line[0]||v>ax.line[1]))||Array.isArray(refs)&&refs.some(r=>r&&Number.isFinite(r.value)&&(r.value<ax.line[0]||r.value>ax.line[1]))))err('exhibits.axes',at+': a line or reference value falls outside axes.line');
      }
    }
    }
    const fr=ex.frame;
    if(!fr||typeof fr!=='object'||Array.isArray(fr))err('exhibits.frame',at+'.frame must explain title, units, key, note and source');
    else{
      for(const k of EX_PARTS)str(fr[k],at+'.frame.'+k,40);
      if(Object.hasOwn(fr,'zh')&&(!fr.zh||typeof fr.zh!=='object'||Array.isArray(fr.zh)||Object.values(fr.zh).some(v=>typeof v!=='string')))err('exhibits.frame',at+'.frame.zh must map parts to strings');
    }
    if(Object.hasOwn(ex,'find')){
      if(!Array.isArray(ex.find)||ex.find.length>3)err('exhibits.find',at+'.find must hold at most 3 tasks');
      else ex.find.forEach((f,j)=>{
        const fn=at+'.find.'+j;
        if(!f||typeof f!=='object'||Array.isArray(f)){err('exhibits.find',fn+' must be an object');return;}
        if(str(f.ask,fn+'.ask',16)&&!/[.?]$/.test(f.ask.trim()))err('exhibits.find',fn+'.ask must end with . or ?');
        str(f.right,fn+'.right',20);str(f.hint,fn+'.hint',16);
        if(!cats.includes(f.target))err('exhibits.find',fn+'.target must be one of the '+(isTable?'rows':isFall?'steps':'categories'));
      });
    }
    if(Object.hasOwn(ex,'zh')&&typeof ex.zh!=='string')err('exhibits.field',at+'.zh must be a string');
  });
}
function checkExhibitTable(ex,at,err,str){
  // C-014b: a printed table, one group of columns per period. Rates are checked against their two columns like bar-line ratios;
  // a printed total row must be the sum of its rows within rounding. Our own total (totals: true) and a printed one never both.
  str(ex.row_label,at+'.row_label',4);
  const rows=Array.isArray(ex.rows)?ex.rows:[];
  if(rows.length<2||rows.length>12||rows.some(c=>typeof c!=='string'||!c.trim()||!exSlug(c)||reportWords(c).length>4))err('exhibits.rows',at+'.rows must be 2–12 short labels');
  else if(new Set(rows.map(exSlug)).size!==rows.length)err('exhibits.rows',at+'.rows must have distinct slugs');
  const periods=Array.isArray(ex.periods)?ex.periods:[];
  if(!periods.length||periods.length>4||periods.some(p=>typeof p!=='string'||!p.trim()||reportWords(p).length>3)||new Set(periods).size!==periods.length)err('exhibits.periods',at+'.periods must be 1–4 distinct short labels');
  const cols=Array.isArray(ex.columns)?ex.columns:[],keys=new Set();
  if(!cols.length||cols.length>4)err('exhibits.columns',at+'.columns must contain 1–4 columns');
  cols.forEach((c,j)=>{
    const cn=at+'.columns.'+j;
    if(!c||typeof c!=='object'||Array.isArray(c)){err('exhibits.columns',cn+' must be an object');return;}
    if(typeof c.key!=='string'||!/^[a-z]{1,12}$/.test(c.key)||keys.has(c.key))err('exhibits.columns',cn+'.key must be unique lowercase letters');else keys.add(c.key);
    str(c.label,cn+'.label',6);str(c.unit,cn+'.unit',3);
  });
  const V=ex.values,byKey=k=>cols.find(c=>c&&c.key===k);
  const col=(p,k)=>V&&V[p]&&Array.isArray(V[p][k])&&V[p][k].length===rows.length&&V[p][k].every(v=>typeof v==='number'&&Number.isFinite(v))?V[p][k]:null;
  if(!V||typeof V!=='object'||Array.isArray(V)||Object.keys(V).sort().join('|')!==[...periods].sort().join('|'))err('exhibits.values',at+'.values must hold exactly one entry per period');
  else for(const p of periods)for(const c of cols)if(c&&typeof c.key==='string'){
    const v=col(p,c.key);
    if(!v)err('exhibits.values',at+'.values.'+p+'.'+c.key+' must give one number per row');
    else if(c.unit!=='%'&&v.some(x=>x<0))err('exhibits.values',at+'.values.'+p+'.'+c.key+': an amount cannot be negative');
  }
  for(const c of cols)if(c&&Object.hasOwn(c,'ratio')){
    const pair=Array.isArray(c.ratio)&&c.ratio.length===2?c.ratio.map(byKey):[];
    if(pair.length!==2||pair.some(q=>!q||q===c||q.unit==='%')){err('exhibits.ratio',at+': '+c.key+'.ratio must name two amount columns');continue;}
    if(c.unit!=='%'){err('exhibits.ratio',at+': '+c.key+' has a ratio, so its unit must be %');continue;}
    for(const p of periods){
      const r=col(p,c.key),a=col(p,pair[0].key),b=col(p,pair[1].key);if(!r||!a||!b)continue;
      r.forEach((v,i)=>{const iv=rateInterval(a[i],b[i],v);if(iv&&(v<iv[0]-1e-9||v>iv[1]+1e-9))err('exhibits.ratio',at+': '+p+' '+rows[i]+' '+v+'% cannot come from '+a[i]+' ÷ '+b[i]+' with rounded labels');});
    }
  }
  if(Object.hasOwn(ex,'totals')&&typeof ex.totals!=='boolean')err('exhibits.field',at+'.totals must be true or false');
  if(Object.hasOwn(ex,'total')){
    const t=ex.total;
    if(ex.totals===true)err('exhibits.total',at+': a printed total row and our own total cannot both be shown');
    if(!t||typeof t!=='object'||Array.isArray(t)||!str(t.label,at+'.total.label',3)||!t.values||typeof t.values!=='object'){err('exhibits.total',at+'.total must have a label and values per period');return;}
    for(const p of periods)for(const c of cols){
      if(!c||typeof c.key!=='string')continue;
      const tv=t.values[p]&&t.values[p][c.key];
      if(typeof tv!=='number'||!Number.isFinite(tv)){err('exhibits.total',at+'.total.values.'+p+'.'+c.key+' must be a number');continue;}
      const v=col(p,c.key);if(!v)continue;
      if(c.unit!=='%'){const sum=v.reduce((q,x)=>q+x,0),slack=v.reduce((q,x)=>q+halfStep(x),0)+halfStep(tv);if(Math.abs(sum-tv)>slack+1e-9)err('exhibits.total',at+': '+p+' '+c.label+' total '+tv+' is not the sum of its rows ('+sum+')');}
      else if(Array.isArray(c.ratio)){const nt=t.values[p][c.ratio[0]],dt=t.values[p][c.ratio[1]],iv=typeof nt==='number'&&typeof dt==='number'?rateInterval(nt,dt,tv):null;if(iv&&(tv<iv[0]-1e-9||tv>iv[1]+1e-9))err('exhibits.total',at+': '+p+' total '+tv+'% cannot come from '+nt+' ÷ '+dt);}
    }
  }
}
function checkExhibitFall(ex,at,err,str){
  // C-014c: a waterfall walks from a printed total, step by step, to the next printed total. Every later total must be what the
  // steps add up to, within the rounding of every label used since the total before it.
  str(ex.unit,at+'.unit',3);
  const steps=Array.isArray(ex.steps)?ex.steps:[];
  if(steps.length<3||steps.length>12){err('exhibits.steps',at+'.steps must hold 3–12 steps');return;}
  const slugs=new Set();
  steps.forEach((s,j)=>{
    const sn=at+'.steps.'+j;
    if(!s||typeof s!=='object'||Array.isArray(s)){err('exhibits.steps',sn+' must be an object');return;}
    if(str(s.label,sn+'.label',6)){const g=exSlug(s.label);if(!g||slugs.has(g))err('exhibits.steps',sn+'.label must have a distinct slug');else slugs.add(g);}
    if(!['total','step'].includes(s.kind))err('exhibits.steps',sn+'.kind must be total or step');
    if(typeof s.value!=='number'||!Number.isFinite(s.value))err('exhibits.values',sn+'.value must be a number');
    else if(s.kind==='total'&&s.value<0)err('exhibits.values',sn+': a total cannot be negative');
    else if(s.kind==='step'&&s.value===0)err('exhibits.values',sn+': a step of 0 draws nothing');
  });
  if(steps[0]&&steps[0].kind!=='total')err('exhibits.steps',at+': the first step must be a total (where the walk starts)');
  if(!steps.some(s=>s&&s.kind==='step'))err('exhibits.steps',at+': at least one step must change the total');
  let run=null,slack=0,top=0;
  for(const s of steps){
    if(!s||typeof s.value!=='number'||!Number.isFinite(s.value))return;
    if(s.kind==='total'){
      if(run!==null&&Math.abs(run-s.value)>slack+halfStep(s.value)+1e-9)err('exhibits.total',at+': '+s.label+' '+s.value+' is not what the steps add up to ('+Math.round(run*1000)/1000+')');
      run=s.value;slack=halfStep(s.value);
    }else if(run!==null){
      run+=s.value;slack+=halfStep(s.value);
      if(run<-slack-1e-9)err('exhibits.values',at+': the walk goes below zero at '+s.label);
    }
    if(run!==null)top=Math.max(top,run);
  }
  if(Object.hasOwn(ex,'axes')){
    const ax=ex.axes,okPair=Array.isArray(ax?.bar)&&ax.bar.length===2&&ax.bar.every(v=>typeof v==='number'&&Number.isFinite(v))&&ax.bar[0]<ax.bar[1];
    if(!ax||typeof ax!=='object'||Array.isArray(ax)||!okPair)err('exhibits.axes',at+'.axes must hold a [min, max] bar pair');
    else if(top>ax.bar[1]||ax.bar[0]>0)err('exhibits.axes',at+': a bar falls outside axes.bar');
  }
}
function checkExhibitsPrinted(list,text,err) {
  // Quotes must be in the report: whitespace collapsed; category words may wrap across layout lines.
  const fold=s=>String(s).replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/\s+/g,' ').trim();
  const flat=fold(text),lower=flat.toLowerCase(),vocab=new Set(reportWords(text));
  (Array.isArray(list)?list:[]).forEach((ex,x)=>{
    if(!ex||typeof ex!=='object')return;
    const at='doc.exhibits.'+x,need=[['number',ex.number,true],['title',ex.title],['units',ex.units],['note',ex.note],['source',ex.source]];
    for(const s of Array.isArray(ex.series)?ex.series:[])need.push(['series label',s&&s.label]);
    if(ex.type==='waterfall')need.push(['unit',ex.unit]);
    if(ex.type==='table'){need.push(['row label',ex.row_label]);for(const p of Array.isArray(ex.periods)?ex.periods:[])need.push(['period',p]);if(ex.total&&typeof ex.total==='object')need.push(['total label',ex.total.label]);}
    for(const r of Array.isArray(ex.refs)?ex.refs:[])need.push(['reference label',r&&r.label]);
    for(const [what,s,ci] of need)if(typeof s==='string'&&s.trim()&&!(ci?lower.includes(fold(s).toLowerCase()):flat.includes(fold(s))))err('exhibits.printed',at+': '+what+' is not in the report text: '+s);
    // Category, row and column words may wrap across layout lines (table headers are often stacked), so they are checked word by word.
    const loose=[...(Array.isArray(ex.categories)?ex.categories:[]).map(c=>['category',c]),...(Array.isArray(ex.rows)?ex.rows:[]).map(c=>['row',c]),...(Array.isArray(ex.columns)?ex.columns:[]).map(c=>['column label',c&&c.label]),...(Array.isArray(ex.steps)?ex.steps:[]).map(c=>['step label',c&&c.label])];
    for(const [what,c] of loose)if(typeof c==='string'&&reportWords(c).some(w=>!vocab.has(w)))err('exhibits.printed',at+': '+what+' is not in the report text: '+c);
  });
}
function evidenceFor(l,file,opts) {
  if(opts.evidence)return opts.evidence;
  const id=l.source?.evidence;
  if(typeof id!=='string'||!/^EV-[a-zA-Z0-9-]+$/.test(id))throw Error('source.evidence must be a snapshot id');
  // Public lessons never search private evidence directories.
  const dirs=rel(file).startsWith('content/private/')?['content/private/evidence','content/evidence']:['content/evidence'];
  const found=dirs.map(d=>path.join(ROOT,d,id+'.json')).find(f=>fs.existsSync(f));
  if(!found)throw Error('snapshot not found: '+id);
  const ev=json(found);if(ev.id!==id||ev.schema!=='evidence/v1'||!Array.isArray(ev.units)||!ev.units.length)throw Error('invalid or empty evidence/v1: '+id);
  return ev;
}
function checkLesson(file,l,opts={}) {
  const issues=[];const add=(level,code,msg)=>issues.push({level,code,msg});const err=(code,msg)=>add('error',code,msg);
  const result=()=>({file:rel(file),id:l?.id||null,tier:l?.source?.tier||null,issues});
  if(!l||typeof l!=='object'||Array.isArray(l)){err('schema.lesson','lesson must be an object');return result();}
  for(const k of ['id','kind','title','minutes','points','doc','terms','questions','phrases','cloze','sentence','build','say','background','source','traps'])if(l[k]==null)err('schema.missing',k+' missing');
  if(issues.length)return result();
  if(!['official','company','guide'].includes(l.kind))err('schema.kind','kind must be official/company/guide');
  if(!/^[a-z0-9-]+$/.test(l.id)||typeof l.title!=='string'||!l.title)err('schema.identity','id/title invalid');
  for(const k of ['doc','terms','points','cloze','sentence','build','say','background','source'])if(typeof l[k]!=='object'||Array.isArray(l[k]))err('schema.type',k+' must be an object');
  if(issues.some(i=>i.code==='schema.type'))return result();
  for(const [name,block,fields] of [['points',l.points,['read','learn','say']],['doc',l.doc,['title','meta']],['sentence',l.sentence,['intro']],['build',l.build,['prompt','right','wrong']],['say',l.say,['lead']],['background',l.background,['title']]])for(const k of fields)if(typeof block[k]!=='string'||!block[k])err('schema.missing',name+'.'+k+' missing');
  if(!Array.isArray(l.say.frames)||l.say.frames.length!==3||l.say.frames.some(s=>typeof s!=='string'||!s))err('say.frames','3 non-empty sentence frames required');
  if(!Array.isArray(l.background.paras)||!l.background.paras.length||l.background.paras.some(s=>typeof s!=='string'||!s))err('background.paras','background paragraphs required');
  if(!Number.isFinite(l.minutes)||l.minutes<=0)err('schema.minutes','minutes must be positive');
  for(const k of (l.kind==='guide'?['institution','title','published','tier']:['institution','title','published','url','tier','evidence']))if(typeof l.source[k]!=='string'||!l.source[k])err('source.missing','source.'+k+' missing');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(l.source.published))err('source.date','published must be YYYY-MM-DD');
  const priv=rel(file).startsWith('content/private/');const tier=l.source.tier;
  if(!['R0','R0d','R1','R2','R3'].includes(tier))err('rights.tier','unknown tier');
  if(KINDS[l.kind] && tier!==KINDS[l.kind])err('rights.kind',l.kind+' requires '+KINDS[l.kind]);
  if(!priv&&!publicAllowed(l))err('rights.location',tier+' in content/shelf requires an approved record with by/date');
  if(['R1','R0d'].includes(tier)&&!Object.hasOwn(l.source,'approval')&&!(priv&&opts.approval))err('rights.approval',tier+' requires approval metadata');
  if(opts.channel==='public_web'&&!publicAllowed(l))err('channel.denied',tier+' cannot enter public_web without approval');
  const traps=Array.isArray(l.traps)?l.traps:[l.traps.primary,...(l.traps.secondary||[])];
  if(!traps.length||traps.some(t=>!validTrap(t)))err('traps.invalid','unknown lesson trap');
  const sentences=Array.isArray(l.doc.sentences)?l.doc.sentences:[];const ids=new Set(sentences.map(s=>s?.id));
  if(!sentences.length||ids.size!==sentences.length||sentences.some(s=>!/^S\d+$/.test(s?.id)||typeof s?.text!=='string'||!s.text))err('doc.sentences','unique sentence ids and text required');
  if(!l.doc.title||!l.doc.meta||!(typeof l.doc.band==='string'||Array.isArray(l.doc.band)&&l.doc.band.every(s=>typeof s==='string')))err('doc.fields','title, meta and string/array band required');
  if(Object.hasOwn(l.doc,'timeline'))checkTimeline(l.doc.timeline,err);
  if(Object.hasOwn(l.doc,'exhibits'))checkExhibits(l,err);
  // D-022 (2026-10-24): the user has authorization for bank exhibits, so they may go public with an approved guide (D-014).
  // scripts/exhibits/draft_exhibit.cjs marks what it cannot write for you as TODO(...); a lesson must not keep one.
  englishWalk(l,(s,k)=>{if(/\bTODO\b/.test(s))err('draft.placeholder',k.join('.')+': draft text left in (TODO)');});
  let ev=null;if(l.kind!=='guide')try{ev=evidenceFor(l,file,opts);}catch(e){err('evidence.missing',e.message);}
  if(ev){
    if(ev.rights_tier!==tier)err('rights.mismatch','snapshot tier differs');
    const body=norm(ev.units.map(u=>u.text).join(' '));let end=0;
    for(let i=0;i<sentences.length;i++){
      const s=sentences[i],text=norm(s.text);const at=body.indexOf(text,end);
      if(!text||at<0){err('passage.verbatim',s.id+' not found in source order');continue;}
      // A gap made only of footnote labels (e.g. "1.") is layout, not omitted content (R011, F-11).
      const rawGap=body.slice(end,at).trim();const gap=/^(?:\d{1,2}[.)]?\s*)+$/.test(rawGap)?"":rawGap;
      if(s.omit_before===true&&!gap)err('passage.omission',s.id+' marks an omission but no text was omitted');
      // Leading/trailing omissions need not be tagged; between excerpt sentences every gap must be marked.
      if(i>0&&s.omit_before!==true&&gap)err('passage.omission',s.id+' has unmarked intervening source text: '+gap.slice(0,100));
      end=at+text.length;
    }
  }
  const used=new Set();for(const s of [...sentences,{id:'headline',text:l.doc.headline||''}])for(const m of s.text.matchAll(/\[\[([^|\]]+)\|([^\]]+)\]\]/g)){used.add(m[1]);if(!Object.hasOwn(l.terms,m[1]))err('terms.undefined',s.id+': '+m[1]);}
  for(const [key,v]of Object.entries(l.terms)){if(!Array.isArray(v)||v.length!==3||v.some(x=>typeof x!=='string'||!x))err('terms.shape',key+' requires [term, en, zh]');if(!used.has(key))add('warn','terms.unused',key+' unused');}
  if(!Array.isArray(l.questions)||l.questions.length!==3)err('questions.count','exactly 3 questions required');
  for(const q of Array.isArray(l.questions)?l.questions:[]){
    for(const k of ['id','label','prompt'])if(typeof q[k]!=='string'||!q[k])err('questions.field',k+' missing');
    for(const k of ['options','feedback'])if(Array.isArray(q[k])&&q[k].some(s=>typeof s!=='string'||!s))err('questions.field',q.id+': '+k+' requires non-empty strings');
    if(!Array.isArray(q.options)||q.options.length!==3)err('questions.options',q.id+': exactly 3 options');
    if(!Number.isInteger(q.answer)||q.answer<0||q.answer>=q.options?.length)err('questions.answer',q.id+': invalid answer');
    if(!Array.isArray(q.feedback)||q.feedback.length!==3)err('questions.feedback',q.id+': 3 feedback entries');
    if(!Array.isArray(q.traps)||q.traps.length!==q.options?.length)err('questions.traps',q.id+': trap count');
    else q.traps.forEach((t,i)=>{if(i===q.answer?t!==null:!validTrap(t))err('questions.traps',q.id+' option '+(i+1)+': correct trap must be null; wrong traps T01–T20/lang:');});
    if(!Array.isArray(q.evidence)||!q.evidence.length||q.evidence.some(id=>!ids.has(id)&&!exhibitRefOk(l,id)))err('questions.evidence',q.id+': unknown sentence or exhibit part');
    if(!(q.main===null||typeof q.main==='boolean'||validTrap(q.main)))err('questions.main',q.id+': main must be boolean or trap id');
  }
  if(!Array.isArray(l.phrases)||l.phrases.length!==6)err('phrases.count','exactly 6 expressions required');
  for(const p of Array.isArray(l.phrases)?l.phrases:[]){
    const refs=String(p.from||'').match(/\bS\d+\b/g)||[];
    if(!refs.length||refs.some(id=>!ids.has(id)))err('phrases.from',p.key+': unknown/missing sentence');
    const text=sentences.filter(s=>refs.includes(s.id)).map(s=>s.text).join(' ');
    if(!phraseIn(text,p.phrase))err('phrases.absent',p.key+': fixed expression fragments not found in referenced sentences');
    // E-012 accepts bare sentence ids; when R010 provides source quotes, validate every fragment too.
    const fullText=norm([l.doc.headline||'',...sentences.map(s=>s.text)].join(' '));
    for(const m of String(p.from||'').matchAll(/“([^”]+)”/g))for(const fragment of m[1].split('…').map(norm).filter(Boolean))if(!fullText.includes(fragment))err('phrases.quote',p.key+': quoted source fragment absent: '+fragment);
    if(reportWords(String(p.phrase).replace(/\[[^\]]*\]/g,'x')).length>6)err('phrases.length',p.key+': expression longer than 6 words');
    for(const k of ['key','phrase','mean','from','use','watch'])if(typeof p[k]!=='string'||!p[k])err('phrases.field',k+' missing');
  }
  if(l.phrases.some?.(p=>Object.hasOwn(p,'cat'))&&new Set(l.phrases.map(p=>p.cat).filter(Boolean)).size<4)err('phrases.categories','at least 4 categories required');
  if(!Array.isArray(l.cloze.items)||l.cloze.items.length!==6)err('cloze.count','exactly 6 cloze items required');
  for(const c of Array.isArray(l.cloze.items)?l.cloze.items:[])if(!Array.isArray(c.options)||!c.options.includes(c.answer))err('cloze.answer','answer must be an option');
  const chunks=l.sentence.chunks;
  // Strictest rule supported by both source shapes: the ordered chunks, separated only by
  // whitespace, must exactly equal ONE complete doc sentence after the same quote/space normalization.
  if(!Array.isArray(chunks)||!chunks.length||chunks.some(c=>typeof c.t!=='string'||!c.t)||!sentences.some(s=>norm(s.text)===norm((chunks||[]).map(c=>c.t).join(' '))))err('sentence.coverage','ordered chunks must cover one full source sentence exactly');
  const b=l.build,n=Array.isArray(b.pieces)?b.pieces.length:0;
  if(!n||b.pieces.some(p=>typeof p!=='string'||!p))err('build.pieces','non-empty string pieces required');
  if(!n||!permutation(b.order,n))err('build.order','order must be a permutation of piece indexes');
  const answers=buildAnswers(b);
  if(!Array.isArray(b.accept)||!answers.length)err('build.accept','accepted answers required');
  for(let i=0;i<answers.length;i++){
    const raw=b.accept[i],a=answers[i];
    if(!Array.isArray(raw)||raw.some(x=>typeof x!==typeof raw[0])||typeof raw[0]==='number'&&!permutation(raw,n)||!same([...a].sort(),[...(b.pieces||[])].sort()))err('build.accept','each accept must use every piece once, as indexes or strings');
  }
  // order is always the initial display order, irrespective of accept's element type.
  if(permutation(b.order,n)&&answers.some(a=>same(a,b.order.map(i=>b.pieces[i]))))err('build.initial_correct','initial order already equals an accepted answer');
  if(!Array.isArray(l.say.answer)||l.say.answer.length!==3)err('say.count','3 answer sentences required');
  if(!Array.isArray(l.say.checks)||l.say.checks.length!==3)err('say.checks','3 self-checks required');
  const said=(l.say.answer||[]).join(' '),matched=(l.phrases||[]).filter(p=>phraseIn(said,p.phrase));
  if(matched.length<2)err('say.phrases','model answer uses fewer than 2 expressions: '+matched.map(p=>p.key).join(', '));
  englishWalk(l,(s,keys)=>{
    if(!isChineseField(keys)&&cjk.test(s))err('lang.cjk_in_en',keys.join('.')+' contains Chinese');
    if(forbidden.test(s))err('copy.forbidden',keys.join('.')+' contains a banned phrase or emoji');
    if(fiction.test(s))err('copy.fiction',keys.join('.')+' contains fictional-example wording');
  });
  if(l.kind==='guide'){
    const rawReport=l.report_text||l.source.report_text;
    const report=typeof rawReport==='string' && !rawReport.startsWith('content/private/')?path.posix.join('content/private',rawReport):rawReport;
    let text=null;
    // Reject traversal, symlink escape and external paths before opening anything.
    const target=typeof report==='string'?path.resolve(ROOT,report):'';
    if(!report||path.isAbsolute(rawReport)||rawReport.startsWith('content/')&&!rawReport.startsWith('content/private/')||rawReport.startsWith('tmp/')||!report.startsWith('content/private/')||!target.startsWith(path.join(ROOT,'content/private')+path.sep))err('guide.report_text','report_text must point inside content/private/');
    else try{
      if(opts.reportLoader)text=opts.reportLoader(report);
      else{if(!fs.realpathSync(target).startsWith(fs.realpathSync(path.join(ROOT,'content/private'))+path.sep))throw Error('symlink escape');text=fs.readFileSync(target,'utf8');}
      if(typeof text!=='string'||!text.trim())throw Error('empty report');
    }catch(e){err('guide.report_text','report text missing/unreadable: '+e.message);}
    // Includes timeline labels/figures/question in the existing report-overlap gate.
    // C-014: printed exhibit labels are quotes (checked below against the report); frame and find texts are ours and stay in.
    const docStrings=[];englishWalk(l.doc,(s,k)=>{if(k[0]==='exhibits'&&EX_PRINTED.has(k[2]))return;docStrings.push(clean(s));});
    const teaching=[...sentences.map(s=>clean(s.text)),...docStrings].join(' ');
    if(text){const tw=words(teaching),rw=words(text);const report9=new Set();for(let i=0;i+9<=rw.length;i++)report9.add(rw.slice(i,i+9).join(' '));
      const compact=rw.join('');let overlap=false;
      for(let i=0;i+9<=tw.length;i++){const nine=tw.slice(i,i+9);if(report9.has(nine.join(' '))||compact.includes(nine.join(''))){overlap=true;break;}}
      if(longestSharedRun(teaching,text).length>8)overlap=true;
      if(overlap)err('guide.overlap','guide has a run of at least 9 words shared with report (also checked without spaces)');
      if(Array.isArray(l.doc.exhibits))checkExhibitsPrinted(l.doc.exhibits,text,err);
    }
    // Includes timeline labels/figures/question and the rest of the English teaching text.
    const all=[];englishWalk(l,(s,k)=>{if(!isChineseField(k)&&k[0]!=='source'&&k[0]!=='report_text'&&k[0]!=='public_reports')all.push({text:s,field:k.join('.')});});
    if(RATING.test([...all.map(s=>s.text),l.source.title||''].join(' '))){
      const reports=l.public_reports||l.source.public_reports;
      if(!publicReportsOk({public_reports:reports})){
        const basis=l.source.rating_basis;
        if(!ratingBasisOk(basis))err(basis==null?'guide.public_reports':'guide.rating_basis','rating/target needs public_reports with outlet, date, url OR source.rating_basis with decision D-020 and non-empty ratings [{date: YYYY-MM-DD, label: non-empty text, page: positive integer}]');
        else{
          // The guide.report_text gate above also applies to this route, including
          // existence, non-empty text, traversal and symlink checks. Do not open a new path.
          const labels=basis.ratings.map(r=>norm(r.label));
          for(const s of all)for(const sentence of clean(s.text).split(/(?<=[.!?])\s+|[\r\n]+/).map(norm)){
            // A target label (e.g. $505) may occur without a RATING keyword in its sentence.
            if((RATING.test(sentence)||labels.some(label=>sentence.includes(label)))&&!RATING_ATTRIBUTION.some(a=>a.test(sentence)))err('guide.rating_attribution',s.field+': rating/target sentence needs bank attribution: '+sentence.slice(0,140));
          }
        }
      }
    }
  }
  // Only explicit, mechanical equality conversions are inferred. Broader economic claims stay gaps.
  const text=JSON.stringify(l);const conversion=/1\/4\s+percentage point\s*(?:=|equals|is)\s*([\d.]+)\s+percentage point/gi;let m;
  while((m=conversion.exec(text)))if(Math.abs(Number(m[1])-0.25)>1e-10)err('numbers.conversion','1/4 percentage point must equal 0.25 percentage point');
  const byNote=text.match(/raised by\s*([\d.]+)\s*point to\s*([\d.]+)[–-]([\d.]+)%/i);
  if(byNote&&sentences.some(s=>s.text.includes('by 1/4 percentage point to 3-3/4 to 4 percent'))&&[Number(byNote[1]),Number(byNote[2]),Number(byNote[3])].some((v,i)=>v!==[0.25,3.75,4][i]))err('numbers.conversion','FOMC fraction conversion must be 0.25 point to 3.75–4%');
  add('gap','numbers.context','Units, dates, attribution and non-mechanical numerical/economic claims still need human review.');
  return result();
}
function collectFiles(args=[]) {return args.length?args.map(f=>path.resolve(f)):DIRS.flatMap(d=>fs.existsSync(path.join(ROOT,d))?fs.readdirSync(path.join(ROOT,d)).filter(f=>f.endsWith('.json')).sort().map(f=>path.join(ROOT,d,f)):[]);}
function checkContainer(file,data,opts={}) {
  const issues=[];const add=(code,msg)=>issues.push({level:'error',code,msg});
  if(data?.schema!=='shelf/v1.1-en')add('schema.version','schema must be shelf/v1.1-en');
  if(!data?.shelf?.id||!data.shelf.title||!data.shelf.intro||!Array.isArray(data.lessons)||!data.lessons.length)add('schema.container','shelf id/title/intro and non-empty lessons required; trap_names is optional');
  if(data?.trap_names)englishWalk(data.trap_names,(s,k)=>{if(cjk.test(s))add('lang.cjk_in_en','trap_names.'+k.join('.'));if(forbidden.test(s)||fiction.test(s))add('copy.forbidden','trap_names.'+k.join('.'));});
  if(data?.shelf)englishWalk(data.shelf,(s,k)=>{if(!isChineseField(k)&&cjk.test(s))add('lang.cjk_in_en','shelf.'+k.join('.'));if(forbidden.test(s)||fiction.test(s))add('copy.forbidden','shelf.'+k.join('.'));});
  if(issues.length)return [{file:rel(file),id:null,tier:null,issues}];
  return data.lessons.map(l=>{let r;try{r=checkLesson(file,l,{...opts,approval:data.approval});}catch(e){r={file:rel(file),id:l?.id||null,tier:l?.source?.tier||null,issues:[{level:'error',code:'schema.type',msg:e.message}]};}if(l.shelf&&l.shelf!==data.shelf.id)r.issues.push({level:'error',code:'shelf.id',msg:'lesson shelf differs from container'});return r;});
}
function checkFiles(files=collectFiles(),opts={}) {
  const results=[];const seen=new Set();
  for(const file of files){try{results.push(...checkContainer(file,json(file),opts));}catch(e){results.push({file:rel(file),id:null,tier:null,issues:[{level:'error',code:'json',msg:e.message}]});}}
  for(const r of results){if(r.id&&seen.has(r.id))r.issues.push({level:'error',code:'id.duplicate',msg:r.id});if(r.id)seen.add(r.id);}
  const count=level=>results.reduce((n,r)=>n+r.issues.filter(i=>i.level===level).length,0);
  return {results,totals:{lessons:results.length,errors:count('error'),warns:count('warn'),gaps:count('gap')}};
}
function main(argv){let out=null,quiet=false;const files=[],opts={};for(let i=0;i<argv.length;i++){if(argv[i]==='--json')out=argv[++i];else if(argv[i]==='--quiet')quiet=true;else if(argv[i]==='--channel')opts.channel=argv[++i];else files.push(argv[i]);}const report=checkFiles(collectFiles(files),opts);for(const r of report.results){const count=l=>r.issues.filter(i=>i.level===l).length;console.log(`${count('error')?'FAIL':'ok  '} ${String(r.id).padEnd(28)} ${String(r.tier).padEnd(3)} error ${count('error')} warn ${count('warn')} gap ${count('gap')}  ${r.file}`);if(!quiet)for(const i of r.issues)console.log(`       [${i.level}] ${i.code}: ${i.msg}`);}console.log(`lessons ${report.totals.lessons} · error ${report.totals.errors} · warn ${report.totals.warns} · gap ${report.totals.gaps}`);if(out)fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n');return report.totals.errors?1:0;}
module.exports={ROOT,exSlug,exhibitRefOk,checkExhibits,checkExhibitsPrinted,trapNames,TRAP_NAMES,approved,publicAllowed,longestSharedRun,publicReportsOk,RATING,FICTIONAL,clean,norm,words,phraseIn,permutation,buildAnswers,checkLesson,checkContainer,checkFiles,collectFiles};
if(require.main===module)process.exitCode=main(process.argv.slice(2));
