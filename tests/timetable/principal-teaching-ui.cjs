const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const fs=require('node:fs');
const tick=()=>new Promise(r=>setTimeout(r,25));
(async()=>{
 const dom=new JSDOM('<div data-principal-teaching></div>',{url:'http://localhost',runScripts:'outside-only'}),w=dom.window;
 w.confirm=()=>true;
 w.AwnUtils={today:()=> '2026-11-06',escapeHtml:v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))};
 w.HTMLElement.prototype.focus=function(){};
 let fail=false, previewCount=0,applyCount=0,lastSave=null;
 const rows=[1,2].map(n=>({id:'a'+n,employeeId:'t',termId:'term',yearId:'year',subjectId:'math',classId:'c'+n,className:'Class '+n,subjectName:'Math',status:'active',weeklyPeriods:2,scheduledPeriods:0,revision:'rev'+n}));
 w.AwnHttp={data:async(url,options)=>{
  if(url.includes('auto-distribute')){const p=JSON.parse(options.body);assert.equal(p.employeeId,'t');assert.equal(p.termId,'term');if(p.apply){applyCount++;assert.equal(p.token,'preview-token');return{applied:true};}previewCount++;return{token:'preview-token',existing:0,total:4,from:'2026-11-06',to:'2027-01-01',records:[{day:7,label:'Math / C1',startTime:'08:00',endTime:'08:45',periodName:'First',roomName:'Room 1'}]};}
  if(options){lastSave=JSON.parse(options.body);if(fail)throw Error('Save failed');const row=rows.find(r=>url.endsWith('/'+r.id));if(row){row.weeklyPeriods=lastSave.weeklyPeriods;row.revision+='x';}return{id:row?.id||'new'};}
  if(url.includes('/options/teachers'))return{records:[{id:'t',name:'Teacher',specialization:'Mathematics'},{id:'unassigned',name:'New Teacher',specialization:'Science'}],total:2};
  if(url.includes('/options/years'))return{records:[{id:'year',name:'Year',startDate:'2026-08-01',endDate:'2027-07-01'}],total:1};
  if(url.includes('/options/terms'))return{records:[{id:'term',name:'Term',startDate:'2026-08-01',endDate:'2027-01-01'}],total:1};
  if(url.includes('/options/classes'))return{records:[{id:'c3',name:'Class 3'}],total:1};
  if(url.includes('/options/subjects'))return{records:[{id:'math',name:'Math'}],total:1};
  if(url.includes('/teaching'))return{records:rows.map(r=>({...r})),total:2};
  throw Error('Unexpected endpoint '+url);
 }};
 w.eval(fs.readFileSync('awn-mvc/wwwroot/js/features/principal-teaching.js','utf8'));
 const host=w.document.querySelector('[data-principal-teaching]');await w.AwnPrincipalTeaching.mount(host,{school:'school'});
 assert.match(host.textContent,/Mathematics/);assert.equal(host.querySelectorAll('[data-pt-teacher]').length,2,'Unassigned teachers must appear');
 const input=(selector,value)=>{const e=host.querySelector(selector);e.value=value;e.dispatchEvent(new w.Event('input',{bubbles:true}));return e;};
 input('[data-pt-quota="a1"] input','3');input('[data-pt-quota="a2"] input','4');
 host.querySelector('[data-pt-quota="a1"]').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await tick();
 assert.equal(lastSave.weeklyPeriods,3);assert.equal(lastSave.revision,'rev1');assert.equal(host.querySelector('[data-pt-quota="a2"] input').value,'4','Saving one section must preserve other edits');
 host.querySelector('[data-pt-generate]').click();await tick();assert.equal(previewCount,0,'Do not distribute unsaved quotas');
 fail=true;host.querySelector('[data-pt-quota="a2"]').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await tick();assert.equal(host.querySelector('[data-pt-quota="a2"] input').value,'4');assert.match(host.querySelector('[data-pt-message]').textContent,/Save failed/);
 fail=false;host.querySelector('[data-pt-quota="a2"]').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await tick();
 host.querySelector('[data-pt-generate]').click();await tick();assert.equal(previewCount,1);assert.match(host.querySelector('.pt-week section h4').textContent,/الأحد/);assert.equal(applyCount,0,'Preview must not write the timetable');
 host.querySelector('[data-pt-apply]').click();await tick();assert.equal(applyCount,1);assert.match(host.querySelector('[data-pt-message]').textContent,/حُفظ التوزيع/);
 const filter=host.querySelector('[data-pt-specialty]');filter.value='Science';filter.dispatchEvent(new w.Event('change',{bubbles:true}));assert.equal(host.querySelectorAll('[data-pt-teacher]').length,1);
 host.querySelector('[data-pt-teacher="unassigned"]').click();assert.match(host.querySelector('.pt-detail').textContent,/لم تسند شعب/);
 host.querySelector('[data-pt-add]').click();const form=host.querySelector('[data-pt-add-form]');assert.equal(form.hidden,false);form.elements.classId.value='c3';form.elements.classId.dispatchEvent(new w.Event('change',{bubbles:true}));await tick();assert.equal(form.elements.subjectId.disabled,false);
 dom.window.close();console.log('PASS: teacher specialization filters, unassigned teachers, quota revisions, preserving other drafts, failed saves, preview/apply token and Sunday-first presentation.');
})().catch(e=>{console.error(e);process.exitCode=1;});
