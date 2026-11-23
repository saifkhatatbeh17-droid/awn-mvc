const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require('jsdom');
const source=fs.readFileSync(path.resolve(__dirname,'../../awn-mvc/wwwroot/js/features/school-workflows.js'),'utf8');
const settle=async()=>{for(let i=0;i<8;i++)await new Promise(setImmediate);};
function fixture({locked=false,empty=false}={}){
 const dom=new JSDOM('<main><div data-wf-host></div></main>',{url:'http://localhost',runScripts:'outside-only'}),w=dom.window;
 const rows=empty?[]:[{enrollmentId:'e1',name:'أحمد <img src=x>',code:'001',status:null,reason:null},{enrollmentId:'e2',name:'ليان',code:'002',status:'absent',reason:null},{enrollmentId:'e3',name:'عمر',code:'003',status:'late',reason:null},{enrollmentId:'e4',name:'نور',code:'004',status:'excused',reason:'ملاحظة سابقة'}];
 let fail=false,allowLeave=true,resolveSave=null;const writes=[];
 w.AwnUtils={escapeHtml:v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))};
 w.confirm=()=>allowLeave;
 w.AwnHttp={async data(url,opts={}){if(opts.method){writes.push(JSON.parse(opts.body));if(resolveSave)await new Promise(r=>{resolveSave=r;});if(fail)throw Object.assign(Error('Network failure'),{status:503});return{};}
 if(url.startsWith('/api/timetable/'))return {from:'2026-11-04',records:[{id:'lesson',subjectName:'الرياضيات',className:'السابع أ',startTime:'08:00:00'}]};
 if(url.startsWith('/api/workflows/covers'))return {records:[],total:0};
 if(url.startsWith('/api/attendance/lessons/'))return {records:rows,className:'السابع أ',subjectName:'الرياضيات',status:locked?'submitted':'new',revision:'r1',canRecord:true,canApprove:false};
 throw Error(url);}};
 w.eval(source);const host=w.document.querySelector('[data-wf-host]');
 return {dom,w,host,rows,writes,setFail(v){fail=v;},setLeave(v){allowLeave=v;},defer(){resolveSave=true;},release(){resolveSave?.();resolveSave=null;}};
}
(async()=>{
 const f=fixture();try{
  const {w,host}=f;await w.AwnSchoolWorkflows.mount(host,'attendance',{school:'school',role:'teacher'});
  assert.equal(host.querySelectorAll('.ta-choices').length,4);
  assert.equal(host.querySelectorAll('input[type=radio]').length,12);
  assert.equal(host.querySelectorAll('select[name^="status-"]').length,0);
  assert.equal(host.querySelectorAll('img').length,0);
  assert(!host.querySelector('[name="status-0"]:checked'),'No fabricated default attendance');
  assert(host.querySelector('[name="status-1"][value="absent"]').checked);
  assert(host.querySelector('[name="status-2"][value="late"]').checked);
  assert(host.querySelector('[data-ta-legacy]'),'Existing excused status is preserved');
  const submit=()=>{const form=host.querySelector('[data-wf-form="attendance-save"]');form.dispatchEvent(new w.SubmitEvent('submit',{bubbles:true,cancelable:true,submitter:form.querySelector('[value="submit"]')}));};
  submit();await settle();assert.equal(f.writes.length,0,'Incomplete roster blocked before posting');
  host.querySelector('[name="status-3"][value="late"]').click();assert(!host.querySelector('[data-ta-legacy]'));
  host.querySelector('[data-wf-action="all-present"]').click();
  assert.equal(host.querySelectorAll('input[type=radio]:checked').length,4);
  assert([...host.querySelectorAll('input[type=radio]:checked')].every(n=>n.value==='present'));
  host.querySelector('[name="status-1"][value="absent"]').click();
  host.querySelector('[name="status-2"][value="late"]').click();
  assert(host.querySelector('[data-ta-summary]').textContent.includes('2 حاضر · 1 غائب · 1 متأخر'));
  f.setLeave(false);assert.equal(w.AwnSchoolWorkflows.canLeave(),false,'Radio changes protect unsaved work');f.setLeave(true);
  f.setFail(true);f.defer();submit();await settle();
  assert([...host.querySelectorAll('button,input,select')].every(n=>n.disabled),'Filter and roster freeze during save');
  f.release();await settle();
  assert.equal(f.writes[0].records[1].status,'absent');assert.equal(f.writes[0].records[2].status,'late');
  assert.equal(f.writes[0].records[3].reason,'ملاحظة سابقة','Existing notes survive simplified UI');
  assert(f.writes[0].note.trim(),'Audit reason generated when optional note is empty');
  assert(host.querySelector('[role="alert"]'));assert(host.querySelector('[name="status-1"][value="absent"]').checked);
  assert(!host.querySelector('[name="lesson"]').disabled,'Failure restores controls without losing marks');
  f.setLeave(false);const filter=host.querySelector('[data-wf-form="attendance-filter"]');filter.elements.date.value='2026-11-03';filter.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await settle();assert.equal(filter.elements.date.value,'2026-11-04');
 }finally{f.dom.window.close();}
 const readOnly=fixture({locked:true});try{await readOnly.w.AwnSchoolWorkflows.mount(readOnly.host,'attendance',{school:'school',role:'teacher'});assert([...readOnly.host.querySelectorAll('input[type=radio]')].every(n=>n.disabled));assert(!readOnly.host.querySelector('[data-wf-action="all-present"]'));assert(!readOnly.host.querySelector('[value="submit"]'));
  // Found walking the school cycle: a submitted sheet disables its choices and the tally read 0 for everything.
  const tally=readOnly.host.querySelector('[data-ta-summary]').textContent;assert(tally.includes('0 حاضر · 1 غائب · 1 متأخر · 1 حالة أخرى مسجلة · 1 لم يُحدد'),tally);}finally{readOnly.dom.window.close();}
 const empty=fixture({empty:true});try{await empty.w.AwnSchoolWorkflows.mount(empty.host,'attendance',{school:'school',role:'teacher'});assert(empty.host.querySelector('.ta-empty'));}finally{empty.dom.window.close();}
 console.log('PASS simplified teacher attendance: direct marks, all-present, no fabricated defaults, legacy data, validation, payloads, pending/failure recovery, context cancellation, locked and empty states');
})().catch(e=>{console.error(e);process.exitCode=1;});
