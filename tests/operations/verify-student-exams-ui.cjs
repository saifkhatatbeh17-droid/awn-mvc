const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require('jsdom');
const source=fs.readFileSync(path.resolve(__dirname,'../../awn-mvc/wwwroot/js/features/assessment-workspace.js'),'utf8').replace(/^\uFEFF/,'');
const settle=async()=>{for(let i=0;i<12;i++)await new Promise(setImmediate);};
(async()=>{
 const dom=new JSDOM('<div id="host"></div>',{url:'http://localhost',runScripts:'outside-only'});
 try{
  const w=dom.window,host=w.document.querySelector('#host'),calls=[],confirms=[],at=m=>new Date(Date.now()+m*6e4).toISOString();
  let fail=true,ticks=[];
  w.setInterval=fn=>{ticks=[fn];return 1;};w.clearInterval=()=>{ticks=[];};
  w.confirm=m=>{confirms.push(m);return true;};
  const exam=(id,phase,opens,closes,extra={})=>({id,title:'اختبار '+id,subjectName:'العلوم',status:'published',opensAt:at(opens),closesAt:at(closes),durationMinutes:20,maximumAttempts:1,attemptCount:0,activeAttemptId:null,attemptStatus:null,score:null,maximumScore:10,resultsReleasedAt:null,phase,...extra});
  let rows=[exam('now','open',-10,90),exam('<img src=x>','upcoming',3000,4000),exam('missed','done',-900,-800),exam('wait','done',-900,-800,{attemptStatus:'graded',attemptCount:1}),exam('mark','done',-900,-800,{attemptStatus:'graded',attemptCount:1,score:7.5})];
  let attempts=[],attempt=null,visible=false;
  const questions=[{questionId:'q1',type:'single_choice',prompt:'<script>1</script>',maximumScore:4,options:[{code:'1',text:'نعم'},{code:'2',text:'لا'}],answer:null},{questionId:'q2',type:'numeric',prompt:'كم؟',maximumScore:4,options:[],answer:null},{questionId:'q3',type:'text',prompt:'اشرح',maximumScore:2,options:[],answer:null}];
  w.AwnUtils={escapeHtml:v=>v.replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';'),dateTime:(v,o)=>new Intl.DateTimeFormat('ar-JO-u-nu-latn',o).format(new Date(v))};
  w.AwnHttp={async data(url,options={}){
   const body=options.body&&JSON.parse(options.body);calls.push([options.method||'GET',url,body]);if(fail)throw Error('Network unavailable');
   if(url.includes('/exams?'))return {records:rows,total:rows.length,offset:0,limit:50,serverNow:at(0)};
   if(options.method==='POST'){attempt={id:'a1',examId:'now',title:'اختبار now',status:'in_progress',examStatus:'published',startedAt:at(0),deadline:at(4),revision:'r1'};return {id:'a1'};}
   if(options.method==='PUT'){for(const a of body.answers)questions.find(q=>q.questionId===a.examQuestionId).answer=a.answer;if(body.submit)attempt.status='submitted';return {id:'a1'};}
   if(url.includes('/attempts/'))return {attempt,questions,resultsVisible:visible,serverNow:at(0)};
   return {exam:rows.find(r=>url.endsWith('/exams/'+r.id)),attempts,serverNow:at(0)};
  }};
  w.eval(source);
  const click=async q=>{host.querySelector(q).click();await settle();};
  await w.AwnAssessment.mount(host,{school:'x',role:'student'});await settle();
  assert(host.querySelector('[role="alert"]').textContent.includes('Network')&&!host.querySelector('[data-as-loading]'));
  fail=false;await click('[data-as-refresh]');
  assert.deepEqual([...host.querySelectorAll('.sa-group h2')].map(n=>n.textContent),['متاح الآن','القادمة','السابقة']);
  const text=[...host.querySelectorAll('.sa-row')].map(n=>n.textContent);
  assert(text[0].includes('يُغلق')&&text[0].includes('افتح الاختبار'));assert(text[1].includes('يبدأ خلال'));
  assert(text[2].includes('لم تقدّمه'));assert(text[3].includes('بانتظار النتيجة'));assert(text[4].includes('7.5 / 10'));
  assert.equal(host.querySelectorAll('img').length,0);assert(!/[٠-٩]/.test(host.textContent),'Western digits');
  await click('[data-as-exam="now"]');
  assert(host.querySelector('.as-start').textContent.includes('لا يتوقف'),'The rules come before the clock starts');
  assert(!calls.some(c=>c[0]==='POST'),'Opening an exam does not start it');
  await click('[data-as-start]');
  const form=host.querySelector('[data-as-form="answers"]'),clock=host.querySelector('[data-as-countdown]');
  assert.match(clock.textContent,/^(4:00|3:59)$/);assert(clock.classList.contains('is-low'));assert(host.querySelector('[data-as-warning]').textContent.includes('5'));
  assert.equal(host.querySelectorAll('script').length,0);
  const radio=form.querySelector('[value="2"]');radio.checked=true;radio.dispatchEvent(new w.Event('input',{bubbles:true}));
  form.querySelector('[type=number]').value='0';form.querySelector('[type=number]').dispatchEvent(new w.Event('input',{bubbles:true}));
  assert.equal(host.querySelector('[data-as-progress]').textContent,'أجبت عن 2 من 3','Zero is an answer');
  ticks[0]();await settle();
  assert.equal(calls.filter(c=>c[0]==='PUT').length,1,'Answers save themselves');assert(host.querySelector('.as-exam-bar').textContent.includes('تم حفظ الإجابات'));assert(form.isConnected);
  await click('[data-as-submit-attempt]');
  assert(confirms.at(-1).includes('السؤال 3')&&!confirms.at(-1).includes('1،'),'The student is told what is still empty');
  const sent=calls.filter(c=>c[0]==='PUT').at(-1)[2];assert.equal(sent.submit,true);assert.deepEqual(sent.answers.map(a=>a.answer),[['2'],0,null]);
  assert(!host.querySelector('form')&&!ticks.length&&host.textContent.includes('تم تسليم المحاولة'));assert(!host.textContent.includes('الدرجة:'));
  attempt.status='graded';visible=true;Object.assign(questions[0],{score:0,answerKey:{correctCodes:['1']}});Object.assign(questions[1],{score:4,answerKey:{numericValue:0}});Object.assign(questions[2],{score:0,answerKey:{},feedback:'اكتب جملة كاملة'});
  attempts=[{id:'a1',attemptNo:1,status:'graded',startedAt:at(-20)}];
  await click('[data-as-cancel]');await click('[data-as-attempt="a1"]');
  assert(host.querySelector('.sa-head').textContent.includes('4 / 10'));assert(host.textContent.includes('الدرجة: 4 / 4')&&host.textContent.includes('اكتب جملة كاملة')&&host.textContent.includes('نعم'));
  await click('[data-as-cancel]');rows=[];await click('[data-as-cancel]');assert(host.querySelector('.sa-empty'));
  console.log('PASS student exams: retry, groups and own state, rules before start, countdown, autosave, unanswered warning, submission, hidden then released result, empty list');
 }finally{dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
