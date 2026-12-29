// The leave balances page, without a server.
const assert=require('node:assert/strict'),fs=require('node:fs'),{JSDOM}=require('jsdom');
const tick=async()=>{for(let i=0;i<14;i++)await new Promise(setImmediate);};
(async()=>{
 const dom=new JSDOM('<div data-wf-host></div>',{url:'http://localhost',runScripts:'outside-only'}),w=dom.window,host=w.document.querySelector('[data-wf-host]');
 try{
  w.AwnUtils={escapeHtml:v=>String(v??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';'),dateTime:String};w.confirm=()=>true;
  const bal=(id,employeeId,employeeName,leaveType,entitledDays,usedDays,x={})=>({id,employeeId,employeeName,leaveType,entitledDays,usedDays,remainingDays:entitledDays-usedDays,periodStart:'2026-01-01',periodEnd:'2026-12-31',revision:'v-'+id,...x});
  const employees=[{id:'a',name:'أحمد علي'},{id:'b',name:'سناء <img src=x>'},{id:'c',name:'هدى ناصر'}];
  let rows=[bal('1','a','أحمد علي','annual',14,2),bal('2','a','أحمد علي','sick',14,14),bal('3','c','هدى ناصر','annual',10,0,{periodStart:'2026-09-01',periodEnd:'2027-08-31'})],fail=false,manage=true;const calls=[],reads=[];
  let plan={today:'2026-12-29',ready:0,skipped:[{employeeName:'سناء <img src=x>',leaveType:null,reason:'none'},{employeeName:'هدى ناصر',leaveType:'annual',reason:'period'}],groups:[{periodStart:'2027-01-01',periodEnd:'2027-12-31',revision:'plan-1',records:[{employeeId:'a',employeeName:'أحمد علي',leaveType:'annual',entitledDays:14},{employeeId:'a',employeeName:'أحمد علي',leaveType:'sick',entitledDays:14},{employeeId:'z',employeeName:'زيد',leaveType:'annual',entitledDays:21}]}]};
  w.AwnHttp={data:async(url,o)=>{if(!o&&url.includes('/renewal'))return structuredClone(plan);if(o){calls.push([o.method,url,JSON.parse(o.body)]);if(fail)throw Object.assign(Error('تغير السجل.'),{status:409});return {id:'n',count:3};}reads.push(url);
   if(url.includes('options/employees'))return {records:structuredClone(employees),total:employees.length};
   const p=new URL(url,'http://x').searchParams,off=+p.get('offset'),all=p.get('current')==='false'?[bal('9','a','أحمد علي','annual',14,3,{periodStart:'2025-01-01',periodEnd:'2025-12-31'})]:rows;
   return {records:structuredClone(all.slice(off,off+2)),total:all.length,today:'2026-12-29',canManage:manage,policy:''};}};
  w.eval(fs.readFileSync('awn-mvc/wwwroot/js/features/school-workflows.js','utf8'));
  const mount=()=>w.AwnSchoolWorkflows.mount(host,'balances',{role:'admin',school:'s',ownOnly:false});await mount();
  const press=async(action,id='')=>{[...host.querySelectorAll(`[data-wf-action="${action}"]`)].find(b=>b.dataset.wfId===id).click();await tick();},form=()=>host.querySelector('form'),row=id=>[...host.querySelectorAll('.lb-row')].find(n=>n.textContent.includes(id));
  const save=async v=>{for(const [k,x] of Object.entries(v))form().elements[k].value=x;form().dispatchEvent(new w.SubmitEvent('submit',{bubbles:true,cancelable:true,submitter:form().querySelector('.sa-primary')}));await tick();};
  const err=n=>w.document.getElementById(form().elements[n].getAttribute('aria-describedby')||'-')?.textContent;
  assert.deepEqual([...host.querySelectorAll('.sa-group h2')].map(n=>n.textContent),['بلا رصيد لليوم (1)','الأرصدة الحالية (2)']);
  assert.equal(host.querySelectorAll('.lb-balance').length,3,'Every page of balances is read');assert(!form()&&!host.querySelector('img')&&!host.querySelector('.sql-pagination'));
  assert(row('أحمد').textContent.includes('المتبقي 12')&&row('أحمد').querySelector('.lb-empty')&&!row('أحمد').querySelector('small')&&row('هدى').querySelector('small').textContent.includes('2027'),'Only an unusual period is spelled out');
  assert(!/\d{4}-\d\d-\d\d/.test(host.textContent)&&!/[٠-٩]/.test(host.textContent));

  const read=reads.length;await press('balance-add','b');assert.equal(reads.length,read,'Opening a form reads nothing again');
  assert.deepEqual(['leaveType','periodStart','periodEnd','entitledDays'].map(n=>form().elements[n].value),['annual','2026-01-01','2026-12-31','']);assert.equal(w.document.activeElement.name,'leaveType');assert(form().textContent.includes('جميع الحقول مطلوبة'));
  await save({periodEnd:'2025-01-01'});assert(err('periodEnd').includes('قبل')&&err('entitledDays')&&err('note'));assert.equal(calls.length,0);
  await save({periodEnd:'2026-12-31',entitledDays:'14',note:'سياسة'});assert.deepEqual(calls.at(-1),['POST','/api/workflows/leave-balances?schoolId=s',{employeeId:'b',leaveType:'annual',periodStart:'2026-01-01',periodEnd:'2026-12-31',entitledDays:14,revision:null,note:'سياسة'}]);
  assert(!form()&&w.document.activeElement.textContent.startsWith('تم حفظ رصيد سناء')&&reads.length>read);

  await press('balance-add','a');assert.equal(form().elements.leaveType.value,'personal','Offers a type the person lacks');await save({leaveType:'sick',entitledDays:'3',note:'x'});assert(err('leaveType'));
  await press('balance-open','1');assert(!form().elements.leaveType&&form().textContent.includes('استُهلك 2'));await save({entitledDays:'1',note:'x'});assert(err('entitledDays').includes('2'));
  fail=true;const before=calls.length;await save({entitledDays:'20'});assert(calls.length===before+1&&form().elements.entitledDays.value==='20'&&host.textContent.includes('تغير السجل'));
  fail=false;await press('balance-close');assert(!form()&&w.document.activeElement.dataset.wfId==='1','Focus returns to the balance');
  await press('balance-open','1');await save({entitledDays:'20',note:'زيادة'});const [method,url,body]=calls.at(-1);assert(method==='PUT'&&url.includes('/leave-balances/1?')&&body.revision==='v-1'&&body.periodStart==='2026-01-01'&&body.leaveType==='annual');

  const search=host.querySelector('[data-lb-search]'),find=v=>{search.value=v;search.dispatchEvent(new w.Event('input',{bubbles:true}));};
  find('احمد');assert(!row('أحمد').hidden&&row('هدى').hidden&&host.querySelector('[data-lb-group]').hidden);assert.equal(host.querySelector('[role="status"][data-lb-count]').textContent,'النتائج: 1 من 3');find('لا أحد');assert(!host.querySelector('[data-lb-none]').hidden);assert(w.AwnSchoolWorkflows.canLeave(),'Searching is not an unsaved change');
  await press('balance-past');assert(host.textContent.includes('الفترات السابقة')&&row('أحمد').textContent.includes('2025')&&!host.querySelector('.lb-add'));await press('balance-current');assert(host.querySelector('[data-lb-search]').value==='لا أحد');

  await press('balance-renew');const head=host.querySelector('[data-lb-plan]');assert(head&&w.document.activeElement===head&&!host.querySelector('.lb-row'));
  assert(host.textContent.includes('1 كانون الثاني – 31 كانون الأول 2027')&&host.textContent.includes('الموظفون: 2 · الأرصدة الجديدة: 3')&&host.textContent.includes('لا تُرحّل الأيام المتبقية'));
  assert.deepEqual([...host.querySelectorAll('.lb-plan tbody tr')].map(r=>[...r.children].map(c=>c.textContent).join('|')),['سنوية|14|1','سنوية|21|1','مرضية|14|1']);assert(host.textContent.includes('ليس لهم رصيد سابق (1)')&&!host.querySelector('img'));
  let sent=calls.length;await press('balance-close');assert(calls.length===sent&&w.document.activeElement.dataset.wfAction==='balance-renew','Leaving the summary saves nothing');
  const approve=async()=>{const f=host.querySelector('[data-wf-form="balance-renew"]');f.dispatchEvent(new w.SubmitEvent('submit',{bubbles:true,cancelable:true,submitter:f.querySelector('button')}));await tick();};
  await press('balance-renew');fail=true;await approve();assert(host.querySelector('[data-lb-plan]')&&host.querySelector('[data-wf-message]').textContent==='تغير السجل.');
  fail=false;await approve();assert.deepEqual(calls.at(-1),['POST','/api/workflows/leave-balances/renewal?schoolId=s',{periodStart:'2027-01-01',periodEnd:'2027-12-31',revision:'plan-1'}]);assert(host.querySelector('.lb-row')&&w.document.activeElement.textContent.includes('(3)'));
  plan={...plan,ready:3,skipped:[],groups:[]};await press('balance-renew');assert(host.textContent.includes('موجودة مسبقًا')&&!host.querySelector('form'));

  // January: every balance has ended, and the new year's are not there yet.
  const kept=rows;rows=[];await mount();assert(host.querySelector('[data-wf-action="balance-renew"]')&&host.textContent.includes('بلا رصيد لليوم (3)'));
  rows=[...kept,bal('4','a','أحمد علي','annual',14,0,{periodStart:'2027-01-01',periodEnd:'2027-12-31'})];await mount();assert(row('أحمد').textContent.includes('سنة 2027')&&[...host.querySelectorAll('.lb-balance')].find(n=>n.dataset.wfId==='4').getAttribute('aria-label').endsWith('سنة 2027'));rows=kept;await mount();

  manage=false;const own=w.document.createElement('div');own.dataset.wfHost='';w.document.body.append(own);await w.AwnSchoolWorkflows.mount(own,'balances',{role:'principal',school:'s',ownOnly:true});
  assert(own.querySelector('table')&&!own.querySelector('form')&&!own.querySelector('[data-wf-action^="balance"]'));
  console.log('PASS leave balances UI: people without a balance, balances, search, add, edit, inline problems, conflict, focus, past periods, next year with approval, own balances');
 }finally{w.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
