const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require('jsdom');
const source=fs.readFileSync(path.resolve(__dirname,'../../awn-mvc/wwwroot/js/features/learning-workspace.js'),'utf8').replace(/^\uFEFF/,'');
const settle=async()=>{for(let i=0;i<12;i++)await new Promise(setImmediate);};
(async()=>{
 const dom=new JSDOM('<div id="host"></div>',{url:'http://localhost',runScripts:'outside-only'});
 try{
  const w=dom.window,host=w.document.querySelector('#host'),calls=[],day=864e5;let fail=false;
  const item=(id,offset,extra={})=>({id,title:'واجب '+id,subjectName:'العلوم',className:'الخامس أ',status:'published',dueAt:new Date(Date.now()+offset*day).toISOString(),allowLate:true,maximumScore:10,submissionStatus:null,score:null,actionable:true,...extra});
  let rows=[item('late',-33),item('<img src=x>',3,{submissionStatus:'draft'}),item('hidden',-5,{submissionStatus:'graded',actionable:false}),item('done',-9,{submissionStatus:'graded',score:9,actionable:false})];
  let submission=null,revisions=[],detail=rows[0];
  w.confirm=()=>true;
  w.AwnUtils={escapeHtml:v=>v.replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')};
  w.AwnHttp={async data(url,options={}){
   calls.push([options.method||'GET',url,options.body]);if(fail)throw Error('Network unavailable');
   if(url.startsWith('/api/files'))return {id:'f1',name:'حل.png'};
   if(options.method==='PUT'){const body=JSON.parse(options.body);submission={id:'s',status:body.submit?'late':'draft',revision:'r1'};revisions=[{number:1,text:body.text,files:body.fileIds.map(id=>({id,name:'حل.png'})),savedAt:new Date().toISOString(),submittedAt:body.submit?new Date().toISOString():null,late:true,decision:null,score:null,feedback:null,releasedAt:null},...revisions];return {};}
   if(url.endsWith('/submission'))return {item:detail,submission,revisions};
   if(url.includes('?offset='))return {records:rows,total:rows.length,timeZone:'Asia/Amman'};
   return {item:detail,files:[],timeZone:'Asia/Amman',submissions:[]};
  }};
  w.eval(source);
  fail=true;await w.AwnLearning.mount(host,{school:'x',role:'student'});await settle();
  assert(host.querySelector('[role="alert"]').textContent.includes('Network'),'A failed first load is visible');
  fail=false;host.querySelector('[data-lw-action="list"]').click();await settle();
  assert.deepEqual([...host.querySelectorAll('.sa-group h2')].map(n=>n.textContent),['مطلوب منك','سلّمته أو انتهى']);
  const cells=[...host.querySelectorAll('.sa-row')].map(n=>n.textContent);
  assert(cells[0].includes('33')&&cells[0].includes('ابدأ الحل')&&cells[0].includes('لم يُسلَّم'));
  assert(cells[1].includes('أكمل الحل'));assert(cells[2].includes('بانتظار إعلان النتيجة'));assert(cells[3].includes('9 / 10'));
  assert.equal(host.querySelectorAll('img').length,0);assert(!/[٠-٩]/.test(host.textContent),'Western digits');
  assert(!host.querySelector('[data-lw-action="next"]'),'One page needs no pager');
  host.querySelector('[data-lw-action="open"]').click();await settle();
  let form=host.querySelector('[data-lw-form="submission"]');assert(form,'Opening homework leads straight to the answer');
  assert(host.querySelector('.sa-facts').textContent.includes('متأخرًا'));
  const picker=host.querySelector('[data-lw-file]');Object.defineProperty(picker,'files',{value:[new w.File(['x'],'حل.png')],configurable:true});
  picker.dispatchEvent(new w.Event('change',{bubbles:true}));await settle();
  assert(host.querySelector('[data-lw-files]').textContent.includes('حل.png'),'Chosen files upload at once');
  form.elements.text.value='إجابتي';
  form.dispatchEvent(new w.SubmitEvent('submit',{bubbles:true,cancelable:true,submitter:form.querySelector('[value="submit"]')}));await settle();
  const sent=JSON.parse(calls.find(c=>c[0]==='PUT')[2]);assert.deepEqual([sent.text,sent.fileIds,sent.submit],['إجابتي',['f1'],true]);
  assert(!host.querySelector('form')&&host.querySelector('.sa-answer').textContent.includes('إجابتي'));
  assert.equal(host.querySelector('[data-lw-message]').textContent,'تم التسليم.');
  submission={id:'s',status:'returned',revision:'r2'};revisions[0].decision='returned';revisions[0].feedback='أضف خاتمة';
  host.querySelector('[data-lw-action="list"]').click();await settle();host.querySelector('[data-lw-action="open"]').click();await settle();
  assert(host.querySelector('.sa-note--warn').textContent.includes('أضف خاتمة'));assert.equal(host.querySelector('textarea').value,'إجابتي');
  detail=item('shut',-1,{allowLate:false});submission=null;revisions=[];
  host.querySelector('[data-lw-action="list"]').click();await settle();host.querySelector('[data-lw-action="open"]').click();await settle();
  assert(!host.querySelector('form')&&host.querySelector('.sa-state').textContent==='انتهى التسليم','No form after a deadline that refuses late work');
  rows=[];host.querySelector('[data-lw-action="list"]').click();await settle();assert(host.querySelector('.sa-empty'));
  console.log('PASS student assignments: due groups, own state, hidden grade, one-page answer, automatic upload, returned work, closed deadline, first-load failure and empty list');
 }finally{dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
