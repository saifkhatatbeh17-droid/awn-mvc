const { reportRoot: awnReportRoot } = require("../../scripts/output-paths.cjs");
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),web=path.join(root,'awn-mvc/wwwroot'),base=process.env.AWN_ACADEMIC_QA_URL||'http://localhost:5067';
const {JSDOM,VirtualConsole}=require(path.join(root,'node_modules/jsdom'));
const context=JSON.parse(fs.readFileSync(path.join(awnReportRoot, 'artifacts/academic-qa-context.json'),'utf8').replace(/^\uFEFF/,''));
const password=fs.readFileSync(process.env.AWN_ADMIN_CREDENTIAL_FILE,'utf8').match(/^Password: (.+)$/m)[1].trim();
const cookies=new Map();let csrf='',checks=0;
async function request(route,options={}){
 const {signal,...settings}=options;
 const response=await fetch(new URL(route,base),{...settings,headers:{...Object.fromEntries(new Headers(options.headers)),Cookie:[...cookies].map(([k,v])=>k+'='+v).join('; ')}});
 for(const raw of response.headers.getSetCookie()){const first=raw.split(';')[0],i=first.indexOf('=');cookies.set(first.slice(0,i),first.slice(i+1));}csrf=response.headers.get('X-XSRF-TOKEN')||csrf;return response;
}
const send=(route,body,method='POST')=>request(route,{method,headers:{'Content-Type':'application/json','X-XSRF-TOKEN':csrf},body:JSON.stringify(body)});
const data=async route=>{const r=await request(route);assert.equal(r.status,200,route);return(await r.json()).data;};
(async()=>{
 const loginPage=await(await request('/index.html')).text();csrf=loginPage.match(/name="awn-csrf-token" content="([^"]+)"/)[1];assert.equal((await send('/api/auth/login',{username:'awn.admin',password})).status,200);
 assert.equal((await data('/api/academic/qa-context')).database,context.Database);
 const errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));vc.on('error',(...args)=>errors.push(args.join(' ')));
 let source=await(await request('/admin-dashboard.html')).text();
 source=source.replace(/<script\b([^>]*?)src="([^"]+)"([^>]*)><\/script>/g,(_,before,url,after)=>{
  if(/^https?:/.test(url)||(before+after).includes('type="module"'))return '';
  const code=fs.readFileSync(path.join(web,url.split('?')[0]),'utf8').replace(/<\/script/gi,'<\\/script');
  const defer=(before+after).includes('defer')&&!/document\.addEventListener\(["']DOMContentLoaded/.test(code);
  return '<script>'+(defer?'document.addEventListener("DOMContentLoaded",()=>{'+code+'});':code)+'</script>';
 });
 const dom=new JSDOM(source,{url:base+'/admin-dashboard.html',runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){w.Headers=Headers;w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});w.fetch=request;w.scrollTo=()=>{};w.confirm=()=>true;w.HTMLElement.prototype.scrollIntoView=()=>{};}});
 const w=dom.window;await new Promise(resolve=>w.addEventListener('load',resolve,{once:true}));await w.AwnSession.ready;
 const loaded=new Set();
 async function module(file){
  file=path.resolve(file);assert(file.startsWith(path.join(web,'js')+path.sep));if(loaded.has(file))return;loaded.add(file);
  let code=fs.readFileSync(file,'utf8');const imports=[...code.matchAll(/^import\s+["']([^"']+)["'];?\r?$/gm)];for(const entry of imports)await module(path.resolve(path.dirname(file),entry[1].split("?")[0]));code=code.replace(/^import .*;\r?\n/gm,'');await w.eval('(async()=>{'+code+'})()');
 }
 await module(path.join(web,'js/features/admin-dashboard.js'));
 const tc=JSON.parse(fs.readFileSync(path.join(awnReportRoot, 'artifacts/timetable-api-context.json'),'utf8')),school=tc.school,host=()=>w.document.querySelector('[data-timetable-workspace]');
 const form=()=>host()?.querySelector('[data-timetable-form]'),ep=kind=>`/api/timetable/${school}/${kind}`;
 async function until(predicate,label){for(let i=0;i<300;i++){if(predicate()){checks++;return;}await new Promise(r=>setTimeout(r,20));}throw Error(label+': '+host()?.textContent);}
 function fill(values){for(const[key,value]of Object.entries(values)){const control=form().elements.namedItem(key);assert(control,'Missing '+key);control.value=String(value??'');control.dispatchEvent(new w.Event('input',{bubbles:true}));control.dispatchEvent(new w.Event('change',{bubbles:true}));}}
 const submit=()=>form().dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 const saved=()=>until(()=>host().querySelector('[data-timetable-message]')?.textContent==='تم حفظ السجل في قاعدة البيانات.','Save schedule');
 const rows=async kind=>(await data(ep(kind)+'?limit=200')).records;
 async function section(kind){host().querySelector('[data-timetable-kind="'+kind+'"]').click();await until(()=>form()&&!host().hasAttribute('aria-busy')&&(kind==='lessons'?form().elements.dayOfWeek:kind==='rooms'?form().elements.capacity:form().elements.sequenceNo),'Section '+kind);}
 w.document.querySelector('[data-view="timetable"]').click();await until(()=>form()&&!host().hasAttribute('aria-busy'),'Timetable mounted');
 if(host().querySelector('[data-timetable-school]').value!==school){const select=host().querySelector('[data-timetable-school]');select.value=school;select.dispatchEvent(new w.Event('change',{bubbles:true}));await until(()=>form()&&!host().hasAttribute('aria-busy')&&host().querySelector('[data-timetable-school]').value===school,'Select school');}
 fill({code:'TT-UI-P',name:'UI period',sequenceNo:4,startTime:'10:00',endTime:'10:45',note:'Create UI period'});submit();await saved();let period=(await rows('periods')).find(r=>r.code==='TT-UI-P');assert(period);checks++;
 host().querySelector('[data-timetable-edit="'+period.id+'"]').click();await until(()=>form()?.elements.name.value==='UI period','Edit period');
 let r=await send(ep('periods')+'/'+period.id,{code:period.code,name:'Server period',sequenceNo:period.sequenceNo,startTime:period.startTime,endTime:period.endTime,status:period.status,revision:period.revision,note:'Other edit'},'PATCH');assert.equal(r.status,200);
 fill({name:'Keep period draft',note:'Client change'});submit();await until(()=>host().querySelector('[data-timetable-message]')?.textContent.includes('احتُفظ بالقيم'),'Conflict draft');assert.equal(form().elements.name.value,'Keep period draft');checks++;
 host().querySelector('[data-timetable-refresh]').click();await until(()=>form()?.elements.name.value==='Server period','Refresh snapshot');fill({name:'UI period resolved',note:'Resolve'});submit();await saved();
 fill({name:'Unsaved'});w.confirm=()=>false;const select=host().querySelector('[data-timetable-school]');select.value=context.OtherSchoolId;select.dispatchEvent(new w.Event('change',{bubbles:true}));assert.equal(select.value,school);w.document.querySelector('[data-view="overview"]').click();assert.equal(w.document.querySelector('[data-panel="timetable"]').hidden,false);checks++;
 w.confirm=()=>true;await section('rooms');fill({code:'TT-UI-R',name:'UI room',capacity:40,note:'Create room'});submit();await saved();const room=(await rows('rooms')).find(r=>r.code==='TT-UI-R');assert(room);checks++;
 await section('lessons');await until(()=>form()?.elements.assignmentId?.querySelector('option[value="'+tc.ctx.teaching+'"]'),'Assignment lookup');fill({assignmentId:tc.ctx.teaching,dayOfWeek:3,periodId:period.id,roomId:room.id,note:'UI publish'});submit();await saved();
 const lesson=(await rows('lessons')).find(r=>r.periodId===period.id&&r.dayOfWeek===3);assert(lesson?.assignmentName&&lesson.roomName==='UI room');checks++;
 await until(()=>form()?.elements.assignmentId?.querySelector('option[value="'+tc.ctx.teaching+'"]'),'Assignment reload');fill({assignmentId:tc.ctx.teaching,dayOfWeek:3,periodId:period.id,roomId:room.id,note:'Keep duplicate draft'});submit();await until(()=>host().querySelector('[data-timetable-conflicts]')?.textContent.includes('الشعبة'),'Detailed conflicts');assert.equal(form().elements.note.value,'Keep duplicate draft');checks++;
 host().querySelector('[data-timetable-refresh]').click();await until(()=>form()&&!host().hasAttribute('aria-busy'),'Clear duplicate draft');host().querySelector('[data-timetable-edit="'+lesson.id+'"]').click();await until(()=>form()&&!form().elements.assignmentId,'Immutable assignment');fill({status:'cancelled',note:'Cancel unused lesson'});submit();await saved();assert.equal((await rows('lessons')).find(r=>r.id===lesson.id).status,'cancelled');checks++;
 host().querySelector('[data-timetable-calendar]').click();await until(()=>w.document.querySelector('[data-admin-calendar] [data-schedule-filter]'),'Admin calendar');
 let filter=w.document.querySelector('[data-admin-calendar] [data-schedule-filter]');filter.elements.from.value=tc.monday;filter.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await until(()=>w.document.querySelector('[data-admin-calendar] table')?.textContent.includes('Links subject'),'Admin dated view');w.document.querySelector('[data-schedule-back]').click();assert.equal(host().hidden,false);checks++;
 w.document.querySelector('[data-view="overview"]').click();w.document.querySelector('[data-view="timetable"]').click();await until(()=>form()&&!host().hidden&&w.document.querySelector('[data-admin-calendar]').hidden,'Return to timetable setup');
 // Re-enable the relationship's attendance bit for positive role-view checks.
 const relation=(await data(`/api/school-links/${school}/guardians?limit=200`)).records.find(x=>x.studentId===tc.student.id&&x.guardianId===tc.ctx.parent.id);
 const fields=['studentId','guardianId','relationshipCode','isPrimaryContact','canViewAttendance','canViewGrades','canViewFinance','validFrom','validTo','status','revision'];
 r=await send(`/api/school-links/${school}/guardians/${relation.id}`,{...Object.fromEntries(Object.entries(relation).filter(([k])=>fields.includes(k))),canViewAttendance:true,note:'UI calendar access'},'PATCH');assert.equal(r.status,200);
 assert.equal(errors.length,0,errors.join('\n'));checks++;dom.window.close();await send('/api/auth/logout',{});
 for(const[role,username]of [['teacher',tc.ctx.teacher.username],['student',tc.student.username],['parent',tc.ctx.parent.username],['principal','principal'],['supervisor','supervisor']]){
  const loginHtml=await(await request('/index.html')).text();csrf=loginHtml.match(/name="awn-csrf-token" content="([^"]+)"/)[1];assert.equal((await send('/api/auth/login',{username,password})).status,200);
  let html=await(await request('/'+role+'-dashboard.html')).text();html=html.replace(/<script\b([^>]*?)src="([^"]+)"([^>]*)><\/script>/g,(_,before,url,after)=>{if(/^https?:/.test(url)||(before+after).includes('type="module"'))return '';return '<script>'+fs.readFileSync(path.join(web,url.split('?')[0]),'utf8').replace(/<\/script/gi,'<\\/script')+'</script>';});
  const own=new JSDOM(html,{url:base+'/'+role+'-dashboard.html',runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc,beforeParse(q){q.Headers=Headers;q.fetch=request;}});await new Promise(resolve=>own.window.addEventListener('load',resolve,{once:true}));await own.window.AwnSession.ready;own.window.eval(fs.readFileSync(path.join(web,'js/features/schedule-view.js'),'utf8'));
  const ownHost=()=>own.window.document.querySelector('[data-own-timetable]');for(let i=0;i<300&&!ownHost().querySelector('[data-schedule-filter]');i++)await new Promise(r=>setTimeout(r,20));filter=ownHost().querySelector('[data-schedule-filter]');assert(filter,ownHost().textContent);filter.elements.from.value=tc.monday;filter.dispatchEvent(new own.window.Event('submit',{bubbles:true,cancelable:true}));
  for(let i=0;i<300&&!ownHost().querySelector('table');i++)await new Promise(r=>setTimeout(r,20));assert(ownHost().textContent.includes('Links subject'),role+': '+ownHost().textContent);checks++;own.window.close();await send('/api/auth/logout',{});
 }
 assert.equal(errors.length,0,errors.join('\n'));checks++;
 fs.writeFileSync(path.join(awnReportRoot, 'artifacts/timetable-ui-qa-result.json'),JSON.stringify({verifiedAt:new Date().toISOString(),database:context.Database,checks,result:'PASS'},null,2));console.log('PASS '+checks+' timetable UI checks: SQL forms, resource edits, snapshot recovery, detailed conflicts, admin calendar and five role pages.');
})().catch(e=>{console.error(e.stack);process.exitCode=1});
