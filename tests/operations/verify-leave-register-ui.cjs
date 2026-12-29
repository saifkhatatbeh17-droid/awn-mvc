// The administration's leave register, without a server.
const assert=require('node:assert/strict'),fs=require('node:fs'),{JSDOM}=require('jsdom');
const tick=async()=>{for(let i=0;i<14;i++)await new Promise(setImmediate);};
(async()=>{
 const dom=new JSDOM('<div data-wf-host></div>',{url:'http://localhost',runScripts:'outside-only'}),w=dom.window,host=w.document.querySelector('[data-wf-host]');
 try{
  w.AwnUtils={escapeHtml:v=>String(v??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';'),dateTime:String};
  let answer=true,fail=false;const asked=[],calls=[];w.confirm=m=>{asked.push(m);return answer;};
  const leave=(id,phase,status,x={})=>({id,phase,status,revision:'v-'+id,isOwn:false,employeeName:'موظف '+id,leaveType:'annual',startDate:'2026-12-29',endDate:'2026-12-31',startTime:null,endTime:null,reason:'سبب '+id,fileId:null,balanceDays:null,decisionNote:null,reviewerName:null,...x});
  let rows=[leave('a','waiting','submitted',{balanceDays:4.5,fileId:'f1'}),leave('b','waiting','submitted',{leaveType:'departure',endDate:'2026-12-29',startTime:'10:00:00',endTime:'12:00:00'}),leave('c','waiting','submitted',{isOwn:true}),leave('d','principal','submitted'),leave('e','current','approved'),leave('f','current','approved',{startDate:'2027-01-03',endDate:'2027-01-14'}),leave('g','past','rejected',{startDate:'2026-12-01',endDate:'2026-12-01',reason:'<img src=x>',decisionNote:'لا يوجد بديل',reviewerName:'المدير'}),leave('h','past','approved')];
  w.AwnHttp={data:async(url,o)=>{if(!o)return {records:structuredClone(rows),total:rows.length,today:'2026-12-29'};calls.push([url,JSON.parse(o.body)]);if(fail)throw Error('تعذر الحفظ');return {};}};
  w.eval(fs.readFileSync('awn-mvc/wwwroot/js/features/school-workflows.js','utf8'));
  await w.AwnSchoolWorkflows.mount(host,'leaves',{role:'admin',school:'s',ownOnly:false});
  const row=id=>[...host.querySelectorAll('.lv-row')].find(n=>n.textContent.includes('موظف '+id)),form=id=>row(id).querySelector('form');
  const send=async(id,action,values={})=>{const f=form(id);for(const [k,v] of Object.entries(values))f.elements[k].value=v;f.dispatchEvent(new w.SubmitEvent('submit',{bubbles:true,cancelable:true,submitter:f.querySelector(`[value="${action}"]`)}));await tick();};
  assert.deepEqual([...host.querySelectorAll('.sa-group h2')].map(n=>n.textContent),['بانتظار قرارك','بانتظار قرار المدير','الحالية والقادمة','السابقة']);
  assert(row('a').textContent.includes('3 أيام')&&row('b').textContent.includes('من 10:00 إلى 12:00')&&row('g').textContent.includes('يوم واحد')&&row('f').textContent.includes('12 يومًا')&&row('f').textContent.includes('2027'));
  assert(!/\d{4}-\d\d-\d\d/.test(host.textContent)&&!/[٠-٩]/.test(host.textContent),'Dates are readable, with Western digits');
  assert(row('e').textContent.includes('في إجازة اليوم')&&row('f').textContent.includes('قادمة')&&row('g').textContent.includes('مرفوضة')&&row('g').textContent.includes('لا يوجد بديل'));
  assert.equal(host.querySelectorAll('img').length,0);assert(row('a').querySelector('a').getAttribute('href').includes('/api/files/f1?schoolId=s'));
  assert(!form('g'),'A rejected request has nothing left to decide');assert(form('c').querySelector('[value="withdrawn"]')&&!form('c').querySelector('[value="approved"]'),'Nobody decides their own request');
  assert(!form('b').elements.daysUsed&&!form('d').elements.daysUsed&&form('a').textContent.includes('4.5'));assert(form('e').querySelector('[value="cancelled"]'));

  await send('a','approved',{note:'موافق'});assert.equal(calls.length,0,'A balance needs its days first');assert.equal(w.document.activeElement.name,'daysUsed');
  const err=n=>w.document.getElementById(form('a').elements[n].getAttribute('aria-describedby')||'-')?.textContent;
  assert(err('daysUsed').includes('أدخل الأيام')&&!err('note'),'The problem sits under its own field');
  await send('a','approved',{note:' ',daysUsed:'4'});assert(err('note')&&err('daysUsed').includes('3'),'No more days than the request lasts');assert.equal(w.document.activeElement.name,'note');
  await send('a','approved',{note:'موافق',daysUsed:'-1'});assert(err('daysUsed')&&!err('note'));assert.equal(calls.length,0);
  answer=false;await send('a','approved',{daysUsed:'3'});assert.equal(calls.length,0);assert(asked.at(-1).includes('اعتماد طلب موظف a'));
  answer=true;fail=true;await send('a','approved');assert(host.textContent.includes('تعذر الحفظ')&&form('a').elements.note.value==='موافق'&&form('a').querySelector('[value="approved"]').textContent==='اعتماد','A failure keeps what was typed');assert(!err('daysUsed'));
  fail=false;await send('a','approved');assert.deepEqual(calls.at(-1),['/api/workflows/leaves/a/decision?schoolId=s',{action:'approved',revision:'v-a',note:'موافق',daysUsed:3}]);assert(w.document.activeElement.hasAttribute('data-wf-message')&&w.document.activeElement.textContent==='تم اعتماد طلب موظف a.');
  await send('a','rejected',{note:'لا',daysUsed:'99'});assert.deepEqual([calls.at(-1)[1].action,calls.at(-1)[1].daysUsed],['rejected',null],'A refusal needs no days');
  await send('h','cancelled',{note:'خطأ'});assert(asked.at(-1).includes('إلغاء إجازة موظف h'));assert.equal(calls.at(-1)[1].action,'cancelled');
  rows=[];await w.AwnSchoolWorkflows.mount(host,'leaves',{role:'admin',school:'s',ownOnly:false});assert(host.querySelector('.sa-empty'));

  rows=[leave('x','waiting','submitted',{isOwn:true}),leave('y','past','approved',{isOwn:true})];const own=w.document.createElement('div');own.dataset.wfHost='';w.document.body.append(own);
  await w.AwnSchoolWorkflows.mount(own,'leaves',{role:'principal',school:'s',ownOnly:true});
  assert(own.querySelector('[data-wf-form="leave-create"]'));assert.deepEqual([...own.querySelectorAll('[data-wf-form="leave-decision"] button')].map(b=>b.value),['withdrawn']);

  // The server refuses a decision without a note, so the principal's form asks for one too.
  rows=[leave('p','principal','submitted'),leave('q','current','approved')];const lead=w.document.createElement('div');lead.dataset.wfHost='';w.document.body.append(lead);
  await w.AwnSchoolWorkflows.mount(lead,'leaves',{role:'principal',school:'s',ownOnly:false});
  const notes=[...lead.querySelectorAll('[name="note"]')];assert(notes.length===2&&notes.every(n=>n.required)&&!lead.textContent.includes('اختيارية'));
  const before=calls.length,ask=async()=>{notes[0].form.dispatchEvent(new w.SubmitEvent('submit',{bubbles:true,cancelable:true,submitter:notes[0].form.querySelector('[value="approved"]')}));await tick();};
  await ask();assert.equal(calls.length,before,'No note, no request');notes[0].value='موافق';await ask();assert.equal(calls.at(-1)[1].note,'موافق');
  console.log('PASS leave register UI: groups, periods, states, escaping, balance days, confirmation, failure, decisions, own requests, empty list');
 }finally{w.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
