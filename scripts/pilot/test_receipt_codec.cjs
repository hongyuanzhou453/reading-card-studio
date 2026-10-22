#!/usr/bin/env node
'use strict';
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const {ROOT, loadCodec} = require('./receipt_codec.cjs');
const codec = loadCodec();
const sample = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/private/pilot/codec_sample.json'), 'utf8'));
const plain = value => JSON.parse(JSON.stringify(value));
let checks = 0;
function test(name, run) { run(); checks++; console.log('ok ' + name); }
test('UTF-8 base64url round-trip uses only RTR1 fields', () => {
  const line = codec.encode(sample);
  assert.match(line, /^RTR1:[A-Za-z0-9_-]+$/);
  assert.deepEqual(plain(codec.decode(line)), sample);
  assert.deepEqual(JSON.parse(Buffer.from(line.slice(5), 'base64url').toString()), sample);
});
test('first choices, unanswered nulls and original option traps survive retries', () => {
  const l = {id:'sample', questions:[{id:'q1',answer:1,traps:['T08',null,'T10']},{id:'q2',answer:0,traps:[null,'lang:by-to','T07']},{id:'q3',answer:2,traps:['T07','T10',null]}], cloze:{items:[1,2,3,4,5,6]}};
  const st = {first:{q1:0,q2:1},cloze:null,notes:['not exported'],checks:[true]};
  const before = JSON.stringify(st);
  const p = codec.payload(l, st, 'shelf/v1.1-en', '2026-10-22', 0);
  assert.equal(JSON.stringify(st), before);
  assert.deepEqual(plain(p.q), [{id:'q1',pick:0,ok:false,trap:'T08'},{id:'q2',pick:1,ok:false,trap:'lang:by-to'},{id:'q3',pick:null,ok:null,trap:null}]);
  assert.deepEqual(plain(p.cloze), [null,6]);
  assert.deepEqual(plain(codec.decode(codec.encode(p))), plain(p));
  assert.equal(codec.version(l, 'shelf/v1.1-en'), p.ver);
  l.questions[0].answer = 2;
  assert.notEqual(codec.version(l, 'shelf/v1.1-en'), p.ver);
});
test('reject bad base64, padding, invalid UTF-8 and JSON', () => {
  for (const line of ['RTR1:!!!','RTR1:A','RTR1:AB','RTR1:_w','RTR1:e30=','RTR1:bm90LWpzb24','RTR2:abcd']) assert.throws(() => codec.decode(line));
});
test('existing language trap identifiers retain spaces', () => {
  const p=plain(sample);p.q[0].trap='lang:growth rate=share of sales';
  assert.equal(codec.decode(codec.encode(p)).q[0].trap,p.q[0].trap);
});
test('reject invalid dates, duplicate IDs, extra personal fields and impossible counts', () => {
  const changes = [p=>p.d='2026-02-30',p=>p.d='0000-01-01',p=>p.name='forbidden',p=>p.v=true,p=>p.min=-1,p=>p.min=1.5,p=>p.cloze=[7,6],p=>p.q[1].id='q1',p=>p.q[0].trap='T21',p=>p.q[0].pick=true,p=>p.q[0].pick=3,p=>p.q[0].ok=1,p=>p.q[0].pick=null];
  for (const change of changes) { const p = plain(sample); change(p); assert.throws(() => codec.encode(p)); }
});
test('Chinese card names exactly match T01-T20 in traps.md', () => {
  const template = fs.readFileSync(path.join(ROOT, 'scripts/templates/shelf_page.html'), 'utf8');
  const map = vm.runInNewContext('(' + template.match(/var RECEIPT_TRAP_ZH = (\{[\s\S]*?\n    \});/)[1] + ')');
  const names = Object.fromEntries([...fs.readFileSync(path.join(ROOT, 'docs/curriculum/traps.md'), 'utf8').matchAll(/^\| (T\d{2}) \| [^|]+ \| ([^|]+?) \|/gm)].map(m=>[m[1],m[2]]));
  assert.equal(Object.keys(names).length,20);
  assert.deepEqual(plain(map),names);
});
test('all page JavaScript parses without running course or DOM code', () => {
  const html = fs.readFileSync(path.join(ROOT, 'scripts/templates/shelf_page.html'), 'utf8');
  for (const match of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) if (!/application\/json/.test(match[1])) new vm.Script(match[2]);
});
test('actual receipt click handler retains text, appends one code and replaces its card', () => {
  // A small DOM stub checks event wiring and content only; it cannot verify browser layout.
  class Element {
    constructor(tag,attrs={},text='') { this.tag=tag;this.attrs=attrs;this._text=text;this.children=[];this.listeners={};this.style={};this.value='';this.validity={valid:true};this.isConnected=true;this.clientWidth=320;this.scrollHeight=720; }
    get clientHeight(){return parseFloat(this.style.height)||800;}
    get textContent(){return this._text+this.children.map(c=>c.textContent).join('');}
    set textContent(value){this._text=value;this.children=[];}
    appendChild(child){child.parent=this;this.children.push(child);return child;}
    remove(){if(this.parent)this.parent.children=this.parent.children.filter(c=>c!==this);}
    addEventListener(event,callback){this.listeners[event]=callback;}
    querySelector(selector){const cls=selector.slice(1);return this.find(e=>(e.attrs.class||'').split(' ').includes(cls))[0];}
    find(predicate){return [this,...this.children.flatMap(c=>c.find(predicate))].filter(predicate);}
  }
  const el=(tag,attrs,text)=>new Element(tag,attrs,text);
  const add=(parent,...children)=>{for(const child of children)if(child)parent.appendChild(child);return parent;};
  const l={id:'sample',title:'Synthetic receipt lesson',questions:[{id:'q1',answer:1,traps:['T08',null,'T10']},{id:'q2',answer:0,traps:[null,'T07','lang:by-to']},{id:'q3',answer:2,traps:['T10','T08',null]}],cloze:{items:[1,2,3,4,5,6]},phrases:Array.from({length:6},(_,i)=>({key:'p'+i,phrase:'expression '+(i+1)}))};
  const st={first:{q1:0,q2:0},cloze:null,build:false};
  const fields=[{value:'A written fact.'},{value:''},{value:''}],boxes=[{checked:true},{checked:false},{checked:false}],receiptBox=el('textarea');
  const context={el,add,app:el('main'),stepHead:()=>el('h2'),l,st,book:[],fields,boxes,names:['Fact','Interpretation','Limit'],receiptBox,receiptStartedAt:Date.now(),DATA:{schema:'shelf/v1.1-en'},ReceiptCodec:codec,trapName:t=>t==='T08'?'A forecast is not a decision':t,setProgress:()=>{},copyText:()=>{}};
  const html=fs.readFileSync(path.join(ROOT,'scripts/templates/shelf_page.html'),'utf8');
  const block=html.split('/* 6 keep */')[1].split('/* optional background */')[0];
  vm.runInNewContext(block,context);
  context.receiptMinutes.value='7';
  context.mk.listeners.click();
  const original=receiptBox.value;
  assert.ok(original.startsWith('Receipt · sample · Synthetic receipt lesson\nQ1: first choice A (not correct, T08)\nQ2: first choice A (correct)\nQ3: not answered\nPhrase practice: not checked'));
  assert.ok(original.includes('Fact: A written fact.\nRTR1:'));
  const p=codec.decode(original.split('\n').at(-1));
  assert.equal(p.min,7);assert.equal(p.q[0].trap,'T08');assert.equal(p.q[2].pick,null);
  assert.deepEqual(Object.keys(p).sort(),['cloze','d','lesson','min','q','v','ver']);
  assert.equal(context.s6.find(e=>e.attrs.class==='receipt-card-phrases')[0].children.length,6);
  assert.equal(context.s6.find(e=>e.attrs.class==='receipt-card-foot')[0].textContent,'English reading practice, not investment advice. AI-assisted.');
  context.mk.listeners.click();
  assert.equal(context.s6.find(e=>e.attrs.class==='receipt-card').length,1);
  context.receiptMinutes.value='-1';context.mk.listeners.click();assert.equal(receiptBox.value,original);
});
console.log(`PASS: ${checks} Node receipt checks`);
