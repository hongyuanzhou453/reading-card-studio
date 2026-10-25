#!/usr/bin/env node
'use strict';
// Test-only clones are mutated in memory; no source course/evidence/report file is edited.
const assert=require('assert/strict');
const fs=require('fs');
const path=require('path');
const C=require('./check_shelf.cjs');
const clone=o=>JSON.parse(JSON.stringify(o));
const results=[];
function test(name,fn){try{fn();results.push({name,ok:true});console.log('ok   '+name);}catch(e){results.push({name,ok:false,error:e.message});console.log('FAIL '+name+' — '+e.message);}}
const corpus=C.checkFiles();
for(const r of corpus.results)test('corpus: '+r.id+' has 0 error',()=>assert.equal(r.issues.filter(i=>i.level==='error').length,0,JSON.stringify(r.issues.filter(i=>i.level==='error'))));
const publicFile=path.join(C.ROOT,'content/shelf/quantum-stage-c.json');
const original=JSON.parse(fs.readFileSync(publicFile)).lessons[0];
const fixture=clone(original);
// Test scaffold: use a valid initial order; corpus acceptance above checks the real files.
fixture.build.order=[0,1,2,3,4,5];
const run=(l,opts={},file=publicFile)=>C.checkLesson(file,l,opts).issues;
const errors=(l,opts,file)=>run(l,opts,file).filter(i=>i.level==='error');
test('unit fixture is valid',()=>assert.deepEqual(errors(fixture),[]));
function inject(name,code,mutate,opts={},file=publicFile){test(name,()=>{const l=clone(fixture);mutate(l);assert(run(l,opts,file).some(i=>i.level==='error'&&i.code===code),'missing '+code);});}
inject('changed source number','passage.verbatim',l=>l.doc.sentences[0].text=l.doc.sentences[0].text.replace('2033','2034'));
inject('unmarked omission','passage.omission',l=>l.doc.sentences[1].omit_before=false);
inject('false omission between adjacent sentences','passage.omission',l=>l.doc.sentences[3].omit_before=true);
const gapCase=(between)=>{const l=clone(fixture);l.doc.sentences=[{id:'S1',text:'Alpha one.'},{id:'S2',text:'Beta two.'}];const ev={id:'EV-test',schema:'evidence/v1',rights_tier:l.source.tier,units:[{id:'p1',text:'Alpha one. '+between+' Beta two.'}]};return run(l,{evidence:ev}).filter(i=>i.code==='passage.omission');};
test('footnote label between sentences is not an omission',()=>assert.equal(gapCase('1.').length,0));
test('text between sentences still needs an omission mark',()=>assert(gapCase('Gamma three.').length>0));
inject('English field contains Chinese','lang.cjk_in_en',l=>l.title+=' 中文');
inject('correct option carries trap','questions.traps',l=>l.questions[0].traps[l.questions[0].answer]='T08');
inject('wrong option has no trap','questions.traps',l=>l.questions[0].traps[(l.questions[0].answer+1)%3]=null);
inject('unknown sentence in question','questions.evidence',l=>l.questions[0].evidence=['S99']);
inject('two choices','questions.options',l=>l.questions[0].options.pop());
inject('invalid answer index','questions.answer',l=>l.questions[0].answer=3);
inject('missing feedback','questions.feedback',l=>l.questions[0].feedback.pop());
inject('initial order is accepted (strings)','build.initial_correct',l=>l.build.order=[2,4,1,5,3,0]);
inject('initial order is accepted (indexes)','build.initial_correct',l=>{l.build.accept=[[0,1,2,3,4,5]];});
inject('accept omits a piece','build.accept',l=>l.build.accept[0].pop());
inject('order repeats a piece','build.order',l=>l.build.order=[0,1,2,3,4,4]);
inject('undefined term','terms.undefined',l=>l.doc.sentences[0].text+=' [[undefined|test]]');
inject('five expression cards','phrases.count',l=>l.phrases.pop());
inject('expression has bad sentence ref','phrases.from',l=>l.phrases[0].from='S99');
inject('expression not in its source sentence','phrases.absent',l=>l.phrases[0].phrase='totally absent phrase');
inject('too few categories','phrases.categories',l=>l.phrases.forEach(p=>p.cat='同一类'));
inject('five cloze questions','cloze.count',l=>l.cloze.items.pop());
inject('cloze answer not in options','cloze.answer',l=>l.cloze.items[0].answer='absent');
inject('long-sentence chunk gap','sentence.coverage',l=>l.sentence.chunks.pop());
inject('long-sentence chunk order','sentence.coverage',l=>l.sentence.chunks.reverse());
inject('answer has fewer than two expressions','say.phrases',l=>l.say.answer=['One.','Two.','Three.']);
inject('only two model sentences','say.count',l=>l.say.answer.pop());
inject('banned promotional wording','copy.forbidden',l=>l.zh_intro+=' 独家');
inject('banned emoji','copy.forbidden',l=>l.title+=' 🚀');
inject('fictional example wording','copy.fiction',l=>l.title+=' hypothetical company');
inject('D-009 invented attribution name','copy.fiction',l=>l.title+=' Analyst A');
inject('R1 lesson in public','rights.location',l=>{l.source.tier='R1';l.source.approval='pending';});
inject('R1 missing approval','rights.approval',l=>l.source.tier='R1',{},path.join(C.ROOT,'content/private/shelf/test.json'));
inject('wrong simple fraction conversion','numbers.conversion',l=>l.background.paras.push('1/4 percentage point = 0.5 percentage point'));
inject('guide missing report','guide.report_text',l=>l.kind='guide');
inject('guide report outside private','guide.report_text',l=>{l.kind='guide';l.report_text='tmp/report.txt';});
inject('guide private traversal','guide.report_text',l=>{l.kind='guide';l.report_text='content/private/../../tmp/report.txt';});
const setGuide=l=>{l.kind='guide';l.source.tier='R0d';l.source.approval={status:'approved',by:'test fixture',date:'2026-10-21'};l.report_text='content/private/test-only-report.txt';};
const first=C.clean(fixture.doc.sentences[0].text);
inject('guide copies nine words','guide.overlap',setGuide,{reportLoader:()=>first});
inject('guide copies PDF glued words','guide.overlap',setGuide,{reportLoader:()=>C.words(first).join('')});
inject('guide rating lacks public source','guide.public_reports',l=>{setGuide(l);l.title='A price target and Buy rating';},{reportLoader:()=> 'unrelated private test text'});
inject('guide malformed public source','guide.public_reports',l=>{setGuide(l);l.title='Overweight';l.source.public_reports=[{outlet:'Public outlet',date:'unknown',url:'invalid'}];},{reportLoader:()=> 'unrelated private test text'});
test('valid guide public source allowed',()=>{const l=clone(fixture);setGuide(l);l.title='Price objective';l.source.public_reports=[{outlet:'Public outlet',date:'2026-10-07',url:'https://example.org/public'}];assert.deepEqual(errors(l,{reportLoader:()=> 'unrelated private test text'}),[]);});
test('8-word overlap allowed',()=>{const l=clone(fixture);setGuide(l);assert(!run(l,{reportLoader:()=>C.words(first).slice(0,8).join(' ')}).some(i=>i.code==='guide.overlap'));});
test('quote folding allowed',()=>{const l=clone(fixture);l.doc.sentences.forEach(s=>s.text=s.text.replace(/[’]/g,"'"));assert.deepEqual(errors(l),[]);});
test('source case change rejected',()=>{const l=clone(fixture);l.doc.sentences[0].text=l.doc.sentences[0].text.replace('Four','four');assert(run(l).some(i=>i.code==='passage.verbatim'));});
test('copyright symbol is not a promotional emoji',()=>{const l=clone(fixture);l.source.license='© Owner, all rights reserved';assert.deepEqual(errors(l),[]);});
test('unused term warns',()=>{const l=clone(fixture);l.terms.unused=['test','meaning','释义'];assert(run(l).some(i=>i.level==='warn'&&i.code==='terms.unused'));});
test('checker does not mutate its input',()=>{const l=clone(fixture),before=JSON.stringify(l);run(l);assert.equal(JSON.stringify(l),before);});
test('macro legacy field variants do not cause schema errors',()=>{const data=JSON.parse(fs.readFileSync(path.join(C.ROOT,'content/shelf/macro_lessons.json')));const rs=C.checkContainer(path.join(C.ROOT,'content/shelf/macro_lessons.json'),data);assert(!rs.some(r=>r.issues.some(i=>/^schema|questions.main|doc.fields/.test(i.code))));});
// R010 coverage imported as in-memory tests. No temporary report files or cleanup/deletion.
test('R010 overlap: finds the 12-word shared run',()=>{const r=C.longestSharedRun('The bank cut its target to $42 from $45 on weaker margins.','Analysts said the bank cut its target to $42 from $45 on weaker margins and costs.');assert.equal(r.length,12);assert.equal(r.words,'the bank cut its target to $42 from $45 on weaker margins');});
test('R010 overlap: unrelated wording stays short',()=>assert(C.longestSharedRun('Margins were weaker than the bank expected.','Gross margin fell 40bp y/y, below our estimate.').length<=2));
test('R010 overlap: curly and straight apostrophes',()=>assert.equal(C.longestSharedRun('the bank’s view',"the bank's view").length,3));
test('R010 rating scan: Buy and price target',()=>assert(C.RATING.test('It maintains Buy')&&C.RATING.test('raised its price target')));
test('R010 rating scan: ordinary hold and neutral are not ratings',()=>assert(!C.RATING.test('rates will hold steady near the neutral rate')));
test('R010 dated public reports require HTTPS',()=>{assert(C.publicReportsOk({public_reports:[{outlet:'Reuters',date:'2026-10-20',url:'https://www.reuters.com/x'}]}));assert(!C.publicReportsOk({public_reports:[{outlet:'Reuters',date:'20 Oct',url:'https://www.reuters.com/x'}]}));assert(!C.publicReportsOk({}));assert(!C.publicReportsOk({public_reports:[{outlet:'Reuters',date:'2026-10-20',url:'http://example.org'}]}));});
test('R010 fictional scan: English and Chinese',()=>assert(C.FICTIONAL.test('a fictional company')&&C.FICTIONAL.test('公司为虚构')&&!C.FICTIONAL.test('a real bank note')));
test('R010 guide with its own wording passes',()=>{const l=clone(fixture);setGuide(l);assert.deepEqual(errors(l,{reportLoader:()=> 'Gross margin fell forty basis points; we lower estimates and see risks to the downside.'}),[]);});
inject('R010 missing report fails closed','guide.report_text',setGuide,{reportLoader:()=>{throw Error('test report missing');}});
inject('R010 retired note kind fails','schema.kind',l=>{l.kind='note';l.source.tier='R3';});
inject('R010 private kind fails','schema.kind',l=>{l.kind='private';l.source.tier='R0';});
inject('R010 fictional cloze wording fails','copy.fiction',l=>{l.cloze.title='Practice: a statement from a fictional central bank';});
inject('R010 practice note wording fails','copy.fiction',l=>{l.title='A practice note';});
inject('R010 retired fictional company name fails','copy.fiction',l=>{l.title='Larkfield';});
inject('R010 guaranteed hype fails','copy.forbidden',l=>{l.title='guaranteed';});
inject('R010 insider hype fails','copy.forbidden',l=>{l.title='insider';});
inject('R010 source quote fragments must exist','phrases.quote',l=>{l.phrases[0].from='S1: “absent source quotation”';});
inject('R010 expressions are at most six words','phrases.length',l=>{l.phrases[0].phrase='one two three four five six seven';});
inject('R010 official kind requires R2','rights.kind',l=>{l.source.tier='R3';});
inject('R010 company kind requires R1','rights.kind',l=>{l.kind='company';});
inject('R010 guide kind requires R0d','rights.kind',l=>{l.kind='guide';});
test('R010 optional trap_names and canonical names',()=>{const data=JSON.parse(fs.readFileSync(publicFile));delete data.trap_names;assert(C.checkContainer(publicFile,data).every(r=>!r.issues.some(i=>i.level==='error')));assert.equal(C.TRAP_NAMES.T01,'Slower growth is not a fall');assert.equal(Object.keys(C.TRAP_NAMES).length,20);});
test('R010 source.report_text relative to private supported',()=>{const l=clone(fixture);setGuide(l);delete l.report_text;l.source.report_text='test-only-report.txt';let requested;assert.deepEqual(errors(l,{reportLoader:p=>{requested=p;return 'unrelated private test text';}}),[]);assert.equal(requested,'content/private/test-only-report.txt');});
inject('R010 guide doc headline overlap is checked','guide.overlap',l=>{setGuide(l);l.doc.headline='one two three four five six seven eight nine';},{reportLoader:()=> 'one two three four five six seven eight nine'});
inject('R010 Outperform rating needs public source','guide.public_reports',l=>{setGuide(l);l.title='Outperform';},{reportLoader:()=> 'unrelated private test text'});
const evidence=JSON.parse(fs.readFileSync(path.join(C.ROOT,'content/evidence',fixture.source.evidence+'.json')));
function companyFixture(approval){const l=clone(fixture);l.kind='company';l.source.tier='R1';l.source.approval=approval;return l;}
const companyOpts={evidence:{...evidence,rights_tier:'R1'}};
test('approved R1 with by/date allowed publicly',()=>assert.deepEqual(errors(companyFixture({status:'approved',by:'test fixture',date:'2026-10-21'}),{...companyOpts,channel:'public_web'}),[]));
for(const approval of ['pending',{status:'pending'},{status:'approved'},{status:'approved',by:'test fixture',date:'yesterday'}])test('unapproved or incomplete R1 rejected: '+JSON.stringify(approval),()=>assert(errors(companyFixture(approval),{...companyOpts,channel:'public_web'}).some(i=>i.code==='rights.location')));
test('pending R1 allowed privately',()=>assert.deepEqual(errors(companyFixture('pending'),companyOpts,path.join(C.ROOT,'content/private/shelf/test.json')),[]));
test('private pending container approval supported without editing lesson',()=>{const l=companyFixture('pending');delete l.source.approval;const data={schema:'shelf/v1.1-en',shelf:{id:'tech-industry',title:'Technology',intro:'Read the text.'},approval:{status:'pending',decision:'test'},lessons:[l]};assert(C.checkContainer(path.join(C.ROOT,'content/private/shelf/test.json'),data,companyOpts).every(r=>!r.issues.some(i=>i.level==='error')));assert(C.checkContainer(publicFile,data,companyOpts).some(r=>r.issues.some(i=>i.code==='rights.location')));});
test('R0d pending rejected publicly and permitted privately',()=>{const l=clone(fixture);setGuide(l);l.source.approval={status:'pending'};const opts={reportLoader:()=> 'unrelated private test text'};assert(errors(l,{...opts,channel:'public_web'}).some(i=>i.code==='channel.denied'));assert.deepEqual(errors(l,opts,path.join(C.ROOT,'content/private/shelf/test.json')),[]);});
test('approved R0d allowed publicly',()=>{const l=clone(fixture);setGuide(l);assert.deepEqual(errors(l,{channel:'public_web',reportLoader:()=> 'unrelated private test text'}),[]);});

inject('R010 rating in displayed source title needs public source','guide.public_reports',l=>{setGuide(l);l.source.title='Buy rating';},{reportLoader:()=> 'unrelated private test text'});

// E-036: D-020 is an explicit alternative; existing public_reports tests remain intact.
const ratingOpts={reportLoader:()=> 'unrelated private test text'};
function ratingGuide(){
  const l=clone(fixture);setGuide(l);
  l.source.rating_basis={decision:'D-020',ratings:[{date:'2026-10-22',label:'Overweight',page:1},{date:'2026-10-22',label:'$505.50',page:2}]};
  l.background.paras.push("On 2026-10-22, the bank's rating was Overweight. In its view, the price target was $505.50.");
  return l;
}
function ratingReject(name,code,mutate,opts=ratingOpts){test('D-020 '+name,()=>{const l=ratingGuide();mutate(l);assert(errors(l,opts).some(i=>i.code===code),'missing '+code);});}
test('D-020 dated, paged ratings with attribution pass without public reports',()=>assert.deepEqual(errors(ratingGuide(),ratingOpts),[]));
ratingReject('missing page fails','guide.rating_basis',l=>delete l.source.rating_basis.ratings[0].page);
for(const page of [0,-1,1.5,'1'])ratingReject('invalid page fails: '+JSON.stringify(page),'guide.rating_basis',l=>l.source.rating_basis.ratings[0].page=page);
ratingReject('date format fails','guide.rating_basis',l=>l.source.rating_basis.ratings[0].date='22 Oct 2026');
ratingReject('another decision fails','guide.rating_basis',l=>l.source.rating_basis.decision='D-014');
ratingReject('empty ratings fail','guide.rating_basis',l=>l.source.rating_basis.ratings=[]);
ratingReject('blank label fails','guide.rating_basis',l=>l.source.rating_basis.ratings[0].label='  ');
ratingReject('every rating entry is validated','guide.rating_basis',l=>delete l.source.rating_basis.ratings[1].page);
ratingReject('missing attribution fails','guide.rating_attribution',l=>l.background.paras.push('The rating was Overweight.'));
ratingReject('attribution in a different sentence cannot qualify','guide.rating_attribution',l=>l.background.paras.push("The bank's view changed. The price target was $505.50."));
ratingReject('bare target label also needs attribution','guide.rating_attribution',l=>l.doc.sentences.push({id:'S99',text:'It moved to $505.50.'}));
ratingReject('attribution inside a longer word fails','guide.rating_attribution',l=>l.background.paras.push('The unrated price target was $505.50.'));
for(const text of ["The bank’s rating was Overweight.",'In its view, the price target was $505.50.','On 2026-10-22, it rated the shares Overweight.'])test('D-020 attribution form passes: '+text,()=>{const l=ratingGuide();l.background.paras.push(text);assert.deepEqual(errors(l,ratingOpts),[]);});
ratingReject('private report still must exist','guide.report_text',()=>{},{reportLoader:()=>{throw Error('test report missing');}});
ratingReject('empty private report fails','guide.report_text',()=>{},{reportLoader:()=>''});
ratingReject('report traversal remains blocked','guide.report_text',l=>l.report_text='content/private/../../tmp/report.txt');
test('D-020 supports the existing source.report_text reference',()=>{const l=ratingGuide();delete l.report_text;l.source.report_text='test-only-report.txt';let requested;assert.deepEqual(errors(l,{reportLoader:p=>{requested=p;return 'unrelated private test text';}}),[]);assert.equal(requested,'content/private/test-only-report.txt');});
test('D-020 cannot substitute for approval to publish',()=>{const l=ratingGuide();l.source.approval={status:'pending'};assert(errors(l,{...ratingOpts,channel:'public_web'}).some(i=>i.code==='channel.denied'));});
test('public_reports still qualifies independently of D-020 and attribution',()=>{const l=ratingGuide();l.source.rating_basis.decision='D-014';l.source.public_reports=[{outlet:'Public outlet',date:'2026-10-07',url:'https://example.org/public'}];l.background.paras.push('The rating was Overweight.');assert.deepEqual(errors(l,ratingOpts),[]);});
test('D-020 can qualify when public_reports is malformed',()=>{const l=ratingGuide();l.source.public_reports=[{outlet:'Public outlet',date:'unknown',url:'invalid'}];assert.deepEqual(errors(l,ratingOpts),[]);});

// E-040: timeline structure and the existing guide gates, using only in-memory clones.
function timelineLesson(guide=false){
  const l=clone(fixture);if(guide)setGuide(l);
  l.doc.timeline={
    factor:'Memory costs for phones',who:'The bank on phone makers',
    points:[
      {date:'2025-12-05',stance:'manageable',label:'Premium models can absorb higher costs',figure:'Phone gross margin 10%'},
      {date:'2026-03-24',stance:'headwind',label:'Rising costs squeeze phone margins'},
      {date:'2026-08-19',stance:'easing',label:'Cost pressure starts to ease'}
    ],
    question:'Did the cost increase change the view?',zh:'成本变化后，机构的判断怎样改变？'
  };
  return l;
}
function timelineReject(name,code,mutate){test('timeline '+name,()=>{const l=timelineLesson();mutate(l.doc.timeline);assert(errors(l).some(i=>i.code===code),'missing '+code);});}
test('timeline valid three-point course passes with Chinese zh',()=>assert.deepEqual(errors(timelineLesson()),[]));
test('timeline optional fields may be omitted',()=>{const l=timelineLesson(),t=l.doc.timeline;for(const k of ['who','question','zh'])delete t[k];delete t.points[0].figure;assert.deepEqual(errors(l),[]);});
test('timeline six points are allowed',()=>{const l=timelineLesson(),t=l.doc.timeline;t.points=Array.from({length:6},(_,i)=>({...t.points[i%3],date:'2026-01-0'+(i+1)}));assert.deepEqual(errors(l),[]);});
for(const stance of ['tailwind','manageable','easing'])test('timeline '+stance+' to headwind passes',()=>{const l=timelineLesson();l.doc.timeline.points[0].stance=stance;assert.deepEqual(errors(l),[]);});
test('timeline reverse turn through neutral passes',()=>{const l=timelineLesson();['headwind','neutral','tailwind'].forEach((s,i)=>l.doc.timeline.points[i].stance=s);assert.deepEqual(errors(l),[]);});
for(const value of [null,[],42])test('timeline rejects non-object '+JSON.stringify(value),()=>{const l=timelineLesson();l.doc.timeline=value;assert(errors(l).some(i=>i.code==='timeline.type'));});
timelineReject('factor missing','timeline.field',t=>delete t.factor);
timelineReject('blank factor','timeline.field',t=>t.factor='  ');
timelineReject('points must be an array','timeline.points',t=>t.points={});
timelineReject('two points fail','timeline.points',t=>t.points.pop());
timelineReject('seven points fail','timeline.points',t=>t.points=Array.from({length:7},(_,i)=>({...t.points[i%3],date:'2026-01-0'+(i+1)})));
timelineReject('point must be an object','timeline.point',t=>t.points[0]=null);
timelineReject('date missing','timeline.date',t=>delete t.points[0].date);
timelineReject('date format','timeline.date',t=>t.points[0].date='2025-12-5');
timelineReject('impossible calendar date','timeline.date',t=>t.points[0].date='2025-02-30');
timelineReject('dates out of order','timeline.order',t=>t.points.reverse());
timelineReject('duplicate dates','timeline.order',t=>t.points[1].date=t.points[0].date);
timelineReject('unknown stance','timeline.stance',t=>t.points[0].stance='bullish');
timelineReject('missing stance','timeline.stance',t=>delete t.points[0].stance);
timelineReject('blank label','timeline.field',t=>t.points[0].label=' ');
timelineReject('15-word label','timeline.label',t=>t.points[0].label=Array(15).fill('cost').join(' '));
test('timeline 14-word label is allowed',()=>{const l=timelineLesson();l.doc.timeline.points[0].label=Array(14).fill('cost').join(' ');assert.deepEqual(errors(l),[]);});
for(const stances of [['tailwind','manageable','easing'],['headwind','neutral','headwind'],['tailwind','neutral','manageable']])timelineReject('no direction change '+stances.join('/'),'timeline.flip',t=>stances.forEach((s,i)=>t.points[i].stance=s));
test('timeline no-turn error names the logical problem',()=>{const l=timelineLesson();l.doc.timeline.points.forEach(p=>p.stance='neutral');assert(errors(l).some(i=>i.code==='timeline.flip'&&i.msg==='时间线没有逻辑转向'));});
timelineReject('question needs a question mark','timeline.question',t=>t.question='What changed');
for(const k of ['who','question','zh'])timelineReject('non-string '+k,'timeline.field',t=>t[k]=42);
// R024: L3 (a condition stated inside one report) instead of a turn across dates.
function l3(t){t.level='L3';['headwind','neutral','headwind'].forEach((s,i)=>t.points[i].stance=s);t.points[1].condition='More supply could lift revenue soon but hurt scarcity over time';}
test('timeline L3 with a two-sided neutral point passes',()=>{const l=timelineLesson();l3(l.doc.timeline);assert.deepEqual(errors(l),[]);});
for(const level of ['L1','L2'])test('timeline '+level+' still needs a turn across dates',()=>{const l=timelineLesson();l3(l.doc.timeline);l.doc.timeline.level=level;assert(errors(l).some(i=>i.code==='timeline.flip'));});
timelineReject('L3 without condition','timeline.l3',t=>{l3(t);delete t.points[1].condition;});
timelineReject('L3 with only neutral points','timeline.l3',t=>{l3(t);t.points[0].stance='neutral';t.points[2].stance='neutral';});
timelineReject('condition on a non-neutral point','timeline.condition',t=>{l3(t);t.points[0].condition='Both edges';});
timelineReject('blank condition','timeline.field',t=>{l3(t);t.points[1].condition=' ';});
timelineReject('unknown level','timeline.level',t=>t.level='L4');
timelineReject('non-string label','timeline.field',t=>t.points[0].label=42);
timelineReject('non-string figure','timeline.field',t=>t.points[0].figure=42);
for(const [name,mutate] of [
  ['factor',t=>t.factor+=' 中文'],['who',t=>t.who+=' 中文'],
  ['label',t=>t.points[0].label+=' 中文'],['figure',t=>t.points[0].figure+=' 中文'],
  ['question',t=>t.question='What changed 中文?']
])timelineReject('Chinese in English '+name,'lang.cjk_in_en',mutate);

const timelineTextField=(t,key,value)=>{if(key==='question')t.question=value;else t.points[0][key]=value;};
test('timeline valid guide passes',()=>assert.deepEqual(errors(timelineLesson(true),ratingOpts),[]));
for(const key of ['label','figure','question']){
  test('timeline guide '+key+' copies nine report words',()=>{const l=timelineLesson(true),text='one two three four five six seven eight nine';timelineTextField(l.doc.timeline,key,text+(key==='question'?'?':''));assert(errors(l,{reportLoader:()=>text}).some(i=>i.code==='guide.overlap'));});
  test('timeline guide '+key+' rating needs a basis',()=>{const l=timelineLesson(true);timelineTextField(l.doc.timeline,key,"The bank's price target was $505.50"+(key==='question'?'?':'.'));assert(errors(l,ratingOpts).some(i=>i.code==='guide.public_reports'));});
  test('timeline guide '+key+' accepts D-020 attribution',()=>{const l=timelineLesson(true);l.source.rating_basis=ratingGuide().source.rating_basis;timelineTextField(l.doc.timeline,key,"The bank's price target was $505.50"+(key==='question'?'?':'.'));assert.deepEqual(errors(l,ratingOpts),[]);});
  test('timeline guide '+key+' needs its own attribution',()=>{const l=timelineLesson(true);l.source.rating_basis=ratingGuide().source.rating_basis;timelineTextField(l.doc.timeline,key,'The price target was $505.50'+(key==='question'?'?':'.'));assert(errors(l,ratingOpts).some(i=>i.code==='guide.rating_attribution'&&i.msg.startsWith('doc.timeline.')));});
}
test('timeline guide eight report words are allowed',()=>{const l=timelineLesson(true),text='one two three four five six seven eight';l.doc.timeline.points[0].label=text;assert.deepEqual(errors(l,{reportLoader:()=>text}),[]);});
test('timeline guide glued report words are checked',()=>{const l=timelineLesson(true),text='one two three four five six seven eight nine';l.doc.timeline.points[0].label=text;assert(errors(l,{reportLoader:()=>text.replace(/ /g,'')}).some(i=>i.code==='guide.overlap'));});
// C-014: exhibits, using in-memory clones of the real x01 lesson; the checker reads its private report text.
// D-023: x01 and x02 are public now; the checker still reads their report text from the private repo.
const exFile=path.join(C.ROOT,'content/shelf/tech_exhibits.json');
if(fs.existsSync(exFile)){
  const exLesson=JSON.parse(fs.readFileSync(exFile,'utf8')).lessons.find(l=>Array.isArray(l.doc.exhibits));
  const exErrors=l=>C.checkLesson(exFile,l).issues.filter(i=>i.level==='error');
  const exReject=(name,code,mutate)=>test('exhibits '+name,()=>{const l=clone(exLesson);mutate(l);const e=exErrors(l);assert(e.some(i=>i.code===code),'missing '+code+': '+JSON.stringify(e.map(i=>i.code)));});
  test('exhibits real lesson passes',()=>assert.deepEqual(exErrors(clone(exLesson)),[]));
  test('exhibits printed labels are quotes, not paraphrase overlap',()=>assert(!exErrors(clone(exLesson)).some(i=>i.code==='guide.overlap')));
  test('exhibits slug of "Hyperscaler (Self)"',()=>assert.equal(C.exSlug('Hyperscaler (Self)'),'hyperscaler-self'));
  test('exhibits evidence may name a part or a category',()=>{assert(C.exhibitRefOk(exLesson,'ex4:note'));assert(C.exhibitRefOk(exLesson,'ex3:stack-infra'));assert(!C.exhibitRefOk(exLesson,'ex4:legend'));});
  exReject('rate that rounding cannot explain','exhibits.ratio',l=>l.doc.exhibits[0].series[2].values[0]=60);
  exReject('ratio naming a line series','exhibits.ratio',l=>l.doc.exhibits[0].series[2].ratio=['rate','db']);
  exReject('values shorter than categories','exhibits.values',l=>l.doc.exhibits[0].series[0].values.pop());
  exReject('negative bar','exhibits.values',l=>l.doc.exhibits[0].series[1].values[0]=-1);
  exReject('two line series','exhibits.series',l=>l.doc.exhibits[0].series.push({...l.doc.exhibits[0].series[2],key:'rate2'}));
  exReject('printed note not in the report','exhibits.printed',l=>l.doc.exhibits[0].note='Capacity includes every project ever announced');
  exReject('printed series label not in the report','exhibits.printed',l=>l.doc.exhibits[0].series[0].label='Planned Capacity GW');
  exReject('category not in the report','exhibits.printed',l=>l.doc.exhibits[0].categories[0]='Zebracorp');
  exReject('duplicate category slug','exhibits.categories',l=>l.doc.exhibits[1].categories[1]='amazon');
  exReject('find target outside the categories','exhibits.find',l=>l.doc.exhibits[0].find[0].target='Nobody');
  exReject('evidence names a missing part','questions.evidence',l=>l.questions[0].evidence=['ex4:legend']);
  exReject('evidence names a missing exhibit','questions.evidence',l=>l.questions[0].evidence=['ex9:note']);
  exReject('unprinted reference differs from its source','exhibits.refs',l=>l.doc.exhibits[1].refs[0].value=36);
  exReject('printed average does not match the totals','exhibits.refs',l=>{l.doc.exhibits[0].refs[0].value=42;l.doc.exhibits[1].refs[0].value=42;});
  exReject('bar outside the printed axis','exhibits.axes',l=>l.doc.exhibits[0].axes.bar=[0,200]);
  exReject('frame text copies nine report words','guide.overlap',l=>l.doc.exhibits[0].frame.note='Capacity shown only includes Under Construction, Announced and Land Bank. Excludes Active');
  exReject('frame missing a part','exhibits.field',l=>delete l.doc.exhibits[0].frame.source);
  exReject('Chinese in an English frame text','lang.cjk_in_en',l=>l.doc.exhibits[0].frame.key+=' 中文');
  exReject('exhibits on a company text','exhibits.kind',l=>{l.kind='company';});
  exReject('four exhibits','exhibits.type',l=>{l.doc.exhibits=[0,1,2,3].map(i=>({...clone(l.doc.exhibits[0]),id:'ex'+(i+5)}));});
  // 读图出题规则 v1: drafts cannot slip through, and bank exhibits cannot sit in a public shelf file.
  exReject('TODO left in a frame text','draft.placeholder',l=>{l.doc.exhibits[0].frame.note='TODO(say what is counted)';});
  test('exhibits may sit in a public shelf file once the guide is approved (D-022)',()=>{const e=C.checkLesson(path.join(C.ROOT,'content/shelf/x.json'),clone(exLesson)).issues;assert(!e.some(i=>i.code==='exhibits.public'),JSON.stringify(e.map(i=>i.code)));});
  // C-014b: the x02 table lesson (Exhibits 96 and 92), when present.
  const tbLesson=JSON.parse(fs.readFileSync(exFile,'utf8')).lessons.find(l=>Array.isArray(l.doc.exhibits)&&l.doc.exhibits.some(e=>e.type==='table'));
  if(tbLesson){
    const tbReject=(name,code,mutate)=>test('table lesson '+name,()=>{const l=clone(tbLesson);mutate(l);const e=exErrors(l);assert(e.some(i=>i.code===code),'missing '+code+': '+JSON.stringify(e.map(i=>i.code)));});
    test('table lesson passes',()=>assert.deepEqual(exErrors(clone(tbLesson)),[]));
    test('table lesson evidence may name a row',()=>{assert(C.exhibitRefOk(tbLesson,'ex96:hyperscaler-self'));assert(C.exhibitRefOk(tbLesson,'ex92:land-bank'));assert(!C.exhibitRefOk(tbLesson,'ex92:rate'));});
    tbReject('rate that rounding cannot explain','exhibits.ratio',l=>{l.doc.exhibits[0].values['Aug-26'].rate[1]=70;});
    tbReject('printed total that is not the sum of its rows','exhibits.total',l=>{l.doc.exhibits[1].total.values['Jul-26'].db=420;});
    tbReject('row not in the report','exhibits.printed',l=>{l.doc.exhibits[0].rows[4]='Zebracorp';});
    tbReject('period not in the report','exhibits.printed',l=>{l.doc.exhibits[0].periods=['Q3-26','Aug-26'];l.doc.exhibits[0].values={'Q3-26':l.doc.exhibits[0].values['Jul-26'],'Aug-26':l.doc.exhibits[0].values['Aug-26']};});
    tbReject('find target that is a column, not a row','exhibits.find',l=>{l.doc.exhibits[0].find[0].target='Completion Rate';});
  }
  test('checkExhibitsPrinted is exported for the draft tool',()=>{const errs=[];C.checkExhibitsPrinted(exLesson.doc.exhibits,'nothing printed here',(c,m)=>errs.push(c));assert(errs.length>0&&errs.every(c=>c==='exhibits.printed'));});
}
// C-014b: printed tables (type "table"), on made-up numbers; the real x02 lesson is checked above when the private repo is present.
{
  const tbl=()=>({id:'ex1',number:'Exhibit 1',page:3,type:'table',title:'Pipeline by region',units:'GW',row_label:'Region',
    rows:['North','South','West'],periods:['Q1','Q2'],
    columns:[{key:'all',label:'All GW',unit:'GW'},{key:'ok',label:'Firm GW',unit:'GW'},{key:'rate',label:'Firm Rate',unit:'%',ratio:['ok','all']}],
    values:{Q1:{all:[10,20,30],ok:[5,5,3],rate:[50,25,10]},Q2:{all:[12,20,40],ok:[6,4,4],rate:[50,20,10]}},
    note:'Only projects with a permit.',source:'Example data',frame:{title:'t',units:'u',key:'k',note:'n',source:'s'},
    find:[{ask:'Which region has the most?',right:'West.',hint:'Read down the column.',target:'West'}]});
  const tLesson=ex=>({kind:'guide',doc:{exhibits:[ex]}});
  const tErr=ex=>{const e=[];C.checkExhibits(tLesson(ex),(c,m)=>e.push(c+' '+m));return e;};
  const tReject=(name,code,mutate)=>test('table '+name,()=>{const ex=tbl();mutate(ex);const e=tErr(ex);assert(e.some(x=>x.startsWith(code+' ')),'missing '+code+': '+JSON.stringify(e));});
  test('table made-up exhibit passes',()=>assert.deepEqual(tErr(tbl()),[]));
  test('table printed total within rounding passes',()=>{const ex=tbl();ex.total={label:'Total',values:{Q1:{all:61,ok:13,rate:21},Q2:{all:72,ok:14,rate:19}}};assert.deepEqual(tErr(ex),[]);});
  tReject('rate that rounding cannot explain','exhibits.ratio',ex=>{ex.values.Q1.rate[0]=60;});
  tReject('ratio on a column that is not %','exhibits.ratio',ex=>{ex.columns[2].unit='GW';});
  tReject('ratio naming a % column','exhibits.ratio',ex=>{ex.columns[2].ratio=['rate','all'];});
  tReject('values missing a period','exhibits.values',ex=>{delete ex.values.Q2;});
  tReject('values shorter than the rows','exhibits.values',ex=>{ex.values.Q1.all.pop();});
  tReject('negative amount','exhibits.values',ex=>{ex.values.Q2.ok[1]=-1;});
  tReject('printed total that is not the sum of its rows','exhibits.total',ex=>{ex.total={label:'Total',values:{Q1:{all:70,ok:13,rate:19},Q2:{all:72,ok:14,rate:19}}};});
  tReject('printed total rate that the totals cannot give','exhibits.total',ex=>{ex.total={label:'Total',values:{Q1:{all:60,ok:13,rate:40},Q2:{all:72,ok:14,rate:19}}};});
  tReject('printed total next to our own total','exhibits.total',ex=>{ex.totals=true;ex.total={label:'Total',values:{Q1:{all:60,ok:13,rate:22},Q2:{all:72,ok:14,rate:19}}};});
  tReject('find target outside the rows','exhibits.find',ex=>{ex.find[0].target='East';});
  tReject('duplicate row slug','exhibits.rows',ex=>{ex.rows[1]='north';});
  tReject('five periods','exhibits.periods',ex=>{ex.periods=['Q1','Q2','Q3','Q4','Q5'];});
  tReject('missing row label','exhibits.field',ex=>{delete ex.row_label;});
  tReject('unknown type','exhibits.type',ex=>{ex.type='pie';});
  test('table evidence may name a row or a part, not a column',()=>{const l=tLesson(tbl());assert(C.exhibitRefOk(l,'ex1:west'));assert(C.exhibitRefOk(l,'ex1:key'));assert(!C.exhibitRefOk(l,'ex1:rate'));});
  test('table printed labels are checked against the report text',()=>{
    const text='EXHIBIT 1: Pipeline by region (GW) Q1 Q2 Region All Firm GW Rate North South West Total Only projects with a permit. Source: Example data';
    const run=(ex,t)=>{const e=[];C.checkExhibitsPrinted([ex],t,(c,m)=>e.push(m));return e;};
    const ex=tbl();ex.total={label:'Total',values:{Q1:{all:60,ok:13,rate:22},Q2:{all:72,ok:14,rate:19}}};
    assert.deepEqual(run(ex,text),[]);
    assert(run(ex,text.replace('Region','')).some(m=>m.includes('row label')));
    assert(run(ex,text.replace(' Q2','')).some(m=>m.includes('period')));
    assert(run(ex,text.replace('Firm','')).some(m=>m.includes('column label')));
    assert(run(ex,text.replace('Total','')).some(m=>m.includes('total label')));
  });
}
// C-014c: waterfalls (type "waterfall"), on made-up numbers; the real x03 lesson is checked below when the private repo holds it.
{
  const fall=()=>({id:'ex1',number:'Exhibit 1',page:3,type:'waterfall',title:'Pipeline walk by haircut',units:'GW',unit:'GW',
    steps:[{label:'Start total',kind:'total',value:100},{label:'Closed',kind:'step',value:-10},{label:'Stage haircut',kind:'step',value:-20},{label:'Tenant haircut',kind:'step',value:-15},{label:'End total',kind:'total',value:55}],
    source:'Example data',frame:{title:'t',units:'u',key:'k',note:'n',source:'s'},
    find:[{ask:'Which step is the biggest?',right:'Stage haircut.',hint:'Compare the floating bars.',target:'Stage haircut'}]});
  const fLesson=ex=>({kind:'guide',doc:{exhibits:[ex]}});
  const fErr=ex=>{const e=[];C.checkExhibits(fLesson(ex),(c,m)=>e.push(c+' '+m));return e;};
  const fReject=(name,code,mutate)=>test('waterfall '+name,()=>{const ex=fall();mutate(ex);const e=fErr(ex);assert(e.some(x=>x.startsWith(code+' ')),'missing '+code+': '+JSON.stringify(e));});
  test('waterfall made-up exhibit passes without a printed note',()=>assert.deepEqual(fErr(fall()),[]));
  test('waterfall end total within the rounding of every label passes',()=>{const ex=fall();ex.steps[4].value=57;assert.deepEqual(fErr(ex),[]);});
  test('waterfall subtotal in the middle is checked too',()=>{const ex=fall();ex.steps.splice(3,0,{label:'Sub total',kind:'total',value:70});assert.deepEqual(fErr(ex),[]);ex.steps[3].value=75;assert(fErr(ex).some(x=>x.startsWith('exhibits.total ')));});
  test('waterfall a step that adds is allowed',()=>{const ex=fall();ex.steps[1].value=10;ex.steps[4].value=75;assert.deepEqual(fErr(ex),[]);});
  fReject('end total the steps cannot reach','exhibits.total',ex=>{ex.steps[4].value=58;});
  fReject('first step that is not a total','exhibits.steps',ex=>{ex.steps[0].kind='step';});
  fReject('step of zero','exhibits.values',ex=>{ex.steps[1].value=0;});
  fReject('negative total','exhibits.values',ex=>{ex.steps[0].value=-5;});
  fReject('walk below zero','exhibits.values',ex=>{ex.steps=[{label:'Start total',kind:'total',value:10},{label:'Closed',kind:'step',value:-30},{label:'Stage haircut',kind:'step',value:25},{label:'End total',kind:'total',value:5}];});
  fReject('unknown kind','exhibits.steps',ex=>{ex.steps[1].kind='cut';});
  fReject('duplicate step slug','exhibits.steps',ex=>{ex.steps[3].label='Stage Haircut';});
  fReject('only totals','exhibits.steps',ex=>{ex.steps=[{label:'Start total',kind:'total',value:10},{label:'Mid total',kind:'total',value:10},{label:'End total',kind:'total',value:10}];});
  fReject('two steps','exhibits.steps',ex=>{ex.steps=ex.steps.slice(0,2);});
  fReject('thirteen steps','exhibits.steps',ex=>{ex.steps=[{label:'Start total',kind:'total',value:100}].concat(Array.from({length:12},(_,i)=>({label:'Cut '+(i+1),kind:'step',value:-1})));});
  fReject('missing unit','exhibits.field',ex=>{delete ex.unit;});
  fReject('empty printed note','exhibits.field',ex=>{ex.note='';});
  fReject('step label over six words','exhibits.length',ex=>{ex.steps[1].label='Closed for good in the last year';});
  fReject('find target that is not a step','exhibits.find',ex=>{ex.find[0].target='Nobody';});
  fReject('bar above axes.bar','exhibits.axes',ex=>{ex.axes={bar:[0,50]};});
  test('waterfall evidence may name a step or a part',()=>{const l=fLesson(fall());assert(C.exhibitRefOk(l,'ex1:stage-haircut'));assert(C.exhibitRefOk(l,'ex1:source'));assert(!C.exhibitRefOk(l,'ex1:haircut'));});
  test('waterfall printed labels are checked against the report text',()=>{
    const text='EXHIBIT 1: Pipeline walk by haircut (GW) Start total Closed Stage haircut Tenant haircut End total Source: Example data';
    const run=(ex,t)=>{const e=[];C.checkExhibitsPrinted([ex],t,(c,m)=>e.push(m));return e;};
    assert.deepEqual(run(fall(),text),[]);
    assert(run(fall(),text.replace('Tenant','')).some(m=>m.includes('step label')));
    assert(run(fall(),text.replace('(GW)','')).some(m=>m.includes(': unit is not')));
  });
}
// C-014c: the x03 waterfall lesson (Exhibit 2), private until the user approves it.
const fallFile=path.join(C.ROOT,'content/private/shelf/exhibits_tech.json');
const fallLesson=fs.existsSync(fallFile)?JSON.parse(fs.readFileSync(fallFile,'utf8')).lessons.find(l=>Array.isArray(l.doc?.exhibits)&&l.doc.exhibits.some(e=>e.type==='waterfall')):null;
if(fallLesson){
  const wErrors=l=>C.checkLesson(fallFile,l).issues.filter(i=>i.level==='error');
  const wReject=(name,code,mutate)=>test('waterfall lesson '+name,()=>{const l=clone(fallLesson);mutate(l);const e=wErrors(l);assert(e.some(i=>i.code===code),'missing '+code+': '+JSON.stringify(e.map(i=>i.code)));});
  test('waterfall lesson passes',()=>assert.deepEqual(wErrors(clone(fallLesson)),[]));
  test('waterfall lesson evidence may name a step',()=>{assert(C.exhibitRefOk(fallLesson,'ex2:developer-company-haircut'));assert(C.exhibitRefOk(fallLesson,'ex2:cancelled'));assert(!C.exhibitRefOk(fallLesson,'ex2:haircut'));});
  test('waterfall lesson end total may differ from the steps by their rounding (169 vs 170; 173 still passes)',()=>{const l=clone(fallLesson);l.doc.exhibits[0].steps[7].value=173;assert.deepEqual(wErrors(l),[]);});
  wReject('end total the steps cannot reach','exhibits.total',l=>{l.doc.exhibits[0].steps[7].value=175;});
  wReject('step label not in the report','exhibits.printed',l=>{l.doc.exhibits[0].steps[3].label='Zebra haircut';});
  wReject('a note that is not printed in the report','exhibits.printed',l=>{l.doc.exhibits[0].note='Only credible projects are shown';});
  wReject('find target that is not a step','exhibits.find',l=>{l.doc.exhibits[0].find[0].target='Haircut';});
  wReject('frame text that copies nine report words','guide.overlap',l=>{l.doc.exhibits[0].frame.note='we strip out what is already active and what is knowingly dead';});
}
const out=process.argv.indexOf('--json');if(out>=0)fs.writeFileSync(process.argv[out+1],JSON.stringify({passed:results.filter(r=>r.ok).length,failed:results.filter(r=>!r.ok).length,results},null,2)+'\n');
console.log(`${results.filter(r=>r.ok).length} passed, ${results.filter(r=>!r.ok).length} failed (includes current corpus acceptance)`);
process.exitCode=results.some(r=>!r.ok)?1:0;
