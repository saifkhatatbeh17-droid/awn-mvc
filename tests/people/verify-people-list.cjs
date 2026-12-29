// The people list and its form, without a server.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require('jsdom');
const read=f=>fs.readFileSync(path.resolve(__dirname,'../../awn-mvc/wwwroot/js',f),'utf8').replace(/^\uFEFF/,'');
const settle=async()=>{for(let i=0;i<15;i++)await new Promise(setImmediate);};
(async()=>{
 const dom=new JSDOM('<div data-people-workspace data-people-kinds="employees,guardians"></div>',{url:'http://localhost',runScripts:'outside-only',pretendToBeVisual:true});
 try{
  const w=dom.window,host=w.document.querySelector('div'),calls=[],confirms=[];let manage=true;
  w.HTMLElement.prototype.scrollIntoView=()=>{};w.confirm=m=>{confirms.push(m);return true;};
  const person=(i,x={})=>({id:'e'+i,personId:'p'+i,givenName:'سالم',middleName:null,familyName:'رقم'+i,preferredName:null,number:'E'+i,status:'active',specialization:'علوم',phone:'0780 000-00'+i,email:`a${i}@school.example`,accountId:'a'+i,username:'user'+i,revision:'r',...x});
  let all=Array.from({length:57},(_,i)=>person(i));all[1]=person(1,{status:'on_leave'});all[2]=person(2,{familyName:'<img src=x>',phone:null,email:null,username:null,accountId:null});
  w.AwnHttp={async data(url,options={}){
   calls.push([options.method||'GET',url,options.body&&JSON.parse(options.body)]);
   if(url.endsWith('/schools'))return {schools:[{id:'s',organization:'م',name:'مدرسة'}]};
   if(url.includes('/accounts?'))return {records:[],total:0};
   if(options.method)return {id:'x'};
   const q=new URL(url,'http://x').searchParams,found=all.filter(r=>(r.familyName+r.number).includes(q.get('search'))),from=+q.get('offset');
   return {records:found.slice(from,from+50),total:found.length,canManage:manage};
  }};
  w.eval(read('components/record-workspace.js'));w.eval(read('features/people-management.js'));
  const $=q=>host.querySelector(q),click=async q=>{$(q).click();await settle();},find=async text=>{$('[data-people-search] input').value=text;$('[data-people-search]').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await settle();};
  await w.AwnPeople.render({schoolId:'s'});await settle();
  const rows=()=>[...host.querySelectorAll('.people-row')];
  assert.equal(rows().length,50);assert($('.people-summary').textContent.includes('57 ملفًا'));assert($('.record-pagination').textContent.includes('1–50 من 57'));
  assert(!rows()[0].querySelector('.people-state'),'An active employee needs no label');assert.equal(rows()[1].querySelector('.people-state').textContent,'في إجازة');
  assert.equal(host.querySelectorAll('img').length,0);assert(rows()[2].textContent.includes('بلا حساب')&&rows()[2].textContent.includes('لا توجد بيانات تواصل'));
  assert.equal(rows()[0].querySelector('a').getAttribute('href'),'tel:0780000000');
  assert($('[data-people-edit="e0"]').getAttribute('aria-label').includes('سالم'));assert($('.record-editor').hidden);

  await find('رقم5');assert.equal(rows().length,8);assert.equal(w.document.activeElement,$('.people-summary p'),'Focus moves to the result count');assert($('.people-summary').textContent.includes('8 ملفات للبحث عن «رقم5»'));assert(!$('.record-pagination'),'One page needs no paging');
  await click('[data-people-edit="e51"]');
  assert(!$('.record-editor').hidden&&$('.record-grid').classList.contains('has-editor')&&$('.record-editor h3').textContent.includes('سالم رقم51'));
  await click('.record-editor-heading [data-people-cancel]');
  assert($('.record-editor').hidden);assert.equal(w.document.activeElement.dataset.peopleEdit,'e51','Leaving the form returns to the same person');
  await click('[data-people-edit="e51"]');$('[data-people-form]').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await settle();
  const saved=calls.find(c=>c[0]==='PATCH');assert(saved[1].endsWith('/e51')&&saved[2].email==='a51@school.example'&&saved[2].specialization==='علوم'&&saved[2].revision==='r');
  assert.equal(rows().length,8,'Saving keeps the search');assert.equal(w.document.activeElement.dataset.peopleEdit,'e51');assert($('[data-people-message]').textContent.includes('تم حفظ'));

  await find('لا أحد');assert(!rows().length&&$('.record-editor').hidden,'A search without results does not open the add form');assert($('.people-empty'));
  await click('[data-people-clear]');assert.equal(rows().length,50);assert.equal($('[data-people-search] input').value,'');
  await click('[data-people-next]');assert.equal(rows().length,7);await click('[data-people-archive="e55"]');
  assert(confirms.at(-1).includes('سالم رقم55'));assert.equal(calls.filter(c=>c[0]==='PATCH').at(-1)[2].status,'archived');

  await click('[data-people-clear], [data-people-refresh]');await click('[data-people-edit="e0"], [data-people-edit]');
  const email=$('[name=email]'),section=$('.record-optional'),writes=calls.filter(c=>c[0]==='PATCH').length;assert(section.open,'Contact details that exist are visible');
  section.open=false;email.value='خطأ';$('[name=givenName]').value='';$('.record-form-actions [type=submit]').click();await settle();
  assert.equal(calls.filter(c=>c[0]==='PATCH').length,writes,'Invalid data is not sent');assert(section.open,'An error inside a closed section opens it');
  assert.equal(w.document.activeElement.name,'givenName');assert.equal(host.querySelectorAll('.people-error').length,2);
  assert.equal($('#'+email.getAttribute('aria-describedby')).textContent.includes('بريدًا'),true);
  email.value='a@b.jo';email.dispatchEvent(new w.Event('input',{bubbles:true}));assert(!email.hasAttribute('aria-invalid')&&host.querySelectorAll('.people-error').length===1);
  await click('.record-editor-heading [data-people-cancel]');
  [...host.querySelectorAll('.record-list-heading button')].find(b=>b.textContent==='إضافة موظف').click();assert(!$('.record-editor').hidden);
  $('[name=givenName]').value='مسودة';$('.record-editor-close').click();assert($('.record-editor').hidden&&$('[name=givenName]').value==='مسودة','Folding keeps the draft');
  await find('E1');host.dataset.peopleInitial='guardians';await w.AwnPeople.render({schoolId:'s'});await settle();
  assert.equal($('[data-people-search] input').value,'','A search does not follow to another list');assert(!$('[data-people-archived]')&&!$('[data-people-archive]'));
  manage=false;await click('[data-people-refresh]');assert(!$('[data-people-edit]')&&!$('[data-people-form]')&&host.textContent.includes('عرض فقط'));
  console.log('PASS people list: rows, exceptions, contacts, escaping, counts, search, edit and return, save payload, archive, draft, guardians, read only');
 }finally{dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
