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
 const school=context.PrimarySchoolId,host=()=>w.document.querySelector('[data-enrollment-workspace]'),endpoint='/api/enrollments/'+school;
 async function until(predicate,label){for(let i=0;i<300;i++){if(predicate()){checks++;return;}await new Promise(resolve=>setTimeout(resolve,20));}throw Error(label+': '+host()?.textContent+' CONTROLS '+JSON.stringify([...host().querySelectorAll('input,select,textarea')].map(x=>({name:x.name,value:x.value,disabled:x.disabled,valid:x.checkValidity()}))));}
 const form=()=>host()?.querySelector('[data-enrollment-form]');
 const records=async()=>(await data(endpoint+'?limit=200')).records;
 const current=async id=>(await records()).find(r=>r.id===id);
 const payload=row=>Object.fromEntries(Object.entries(row).filter(([key])=>['studentId','yearId','classId','startDate','endDate','status','revision'].includes(key)));
 function fill(values){for(const[key,value]of Object.entries(values)){const control=form().elements.namedItem(key);assert(control,'Missing '+key);control.value=String(value??'');control.dispatchEvent(new w.Event('input',{bubbles:true}));control.dispatchEvent(new w.Event('change',{bubbles:true}));}}
 const submit=()=>form().dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 const saved=()=>until(()=>host().querySelector('[data-enrollment-message]')?.textContent==='تم حفظ التسجيل في قاعدة البيانات.','Save enrollment');
 let r=await send('/api/people/'+school+'/students',{givenName:'UI Enrollment',familyName:'Student',number:'E-UI',status:'active'});assert.equal(r.status,201);const student=(await r.json()).data.id;
 const year=(await data('/api/academic/'+school+'/years?limit=200')).records.find(y=>y.code==='E-2050');
 const classes=(await data(endpoint+'/options/classes?yearId='+year.id)).records;
 const section=code=>classes.find(c=>c.code===code).id;
 w.document.querySelector('[data-view="enrollments"]').click();await until(()=>form()&&!host().hasAttribute('aria-busy'),'Enrollment screen mounted');
 if(host().querySelector('[data-enrollment-school]').value!==school){const s=host().querySelector('[data-enrollment-school]');s.value=school;s.dispatchEvent(new w.Event('change',{bubbles:true}));await until(()=>form()&&!host().hasAttribute('aria-busy')&&host().querySelector('[data-enrollment-school]').value===school,'Primary school');}
 host().querySelector('[data-student-search]').value='E-UI';host().querySelector('[data-student-lookup]').click();await until(()=>form()?.elements.studentId.querySelector('option[value="'+student+'"]'),'Search active student');
 fill({studentId:student,yearId:year.id,startDate:'2050-09-01'});await until(()=>form()?.elements.classId.querySelector('option[value="'+section('E-C')+'"]'),'Year classes loaded');
 fill({classId:section('E-C')});submit();await saved();
 let row=(await records()).find(r=>r.studentId===student);assert(row&&row.classId===section('E-C'));checks++;
 host().querySelector('[data-enrollment-edit="'+row.id+'"]').click();await until(()=>form()?.elements.startDate.value==='2050-09-01','Edit enrollment');assert(!form().elements.studentId&&!form().elements.classId);checks++;
 r=await send(endpoint+'/'+row.id,{...payload(row),startDate:'2050-09-02'},'PATCH');assert.equal(r.status,200);
 fill({startDate:'2050-09-03'});submit();await until(()=>host().querySelector('[data-enrollment-message]')?.textContent.includes('احتُفظ بالقيم'),'Stale edit retained');assert.equal(form().elements.startDate.value,'2050-09-03');checks++;
 host().querySelector('[data-enrollment-refresh]').click();await until(()=>form()?.elements.startDate.value==='2050-09-02','Refresh latest');
 fill({startDate:'2050-09-03'});submit();await saved();row=await current(row.id);
 fill({startDate:'2050-09-04'});w.confirm=()=>false;const select=host().querySelector('[data-enrollment-school]');select.value=context.OtherSchoolId;select.dispatchEvent(new w.Event('change',{bubbles:true}));assert.equal(select.value,school);checks++;
 w.document.querySelector('[data-view="overview"]').click();assert.equal(w.document.querySelector('[data-panel="enrollments"]').hidden,false);checks++;
 w.confirm=()=>true;host().querySelector('[data-enrollment-refresh]').click();await until(()=>form()&&form().elements.studentId,'Discard create draft');
 host().querySelector('[data-enrollment-transfer="'+row.id+'"]').click();await until(()=>form()?.elements.classId?.querySelector('option[value="'+section('E-B')+'"]'),'Transfer form');
 fill({classId:section('E-B'),startDate:'2050-10-01',note:'UI transfer reason'});submit();await until(()=>host().querySelector('[data-enrollment-message]')?.textContent.includes('السعة')||host().querySelector('[data-enrollment-message]')?.textContent.includes('سعة'),'Full class transfer rejected');
 assert.equal(form().elements.note.value,'UI transfer reason');assert.equal((await current(row.id)).status,'active');checks++;
 fill({classId:section('E-E')});submit();await until(()=>host().querySelector('[data-enrollment-message]')?.textContent==='تم نقل الطالب وحفظ التسجيلين معًا.','Transfer success');
 const transferred=(await records()).find(r=>r.studentId===student&&r.status==='active');assert(transferred&&transferred.id!==row.id);assert.equal((await current(row.id)).endDate,'2050-09-30');assert(!host().querySelector('[data-enrollment-edit="'+row.id+'"]'));checks++;
 host().querySelector('[data-enrollment-edit="'+transferred.id+'"]').click();await until(()=>form()?.elements.startDate.value==='2050-10-01','Close transfer enrollment');
 fill({status:'completed',endDate:'2050-12-01',note:'UI completion'});w.confirm=()=>false;submit();assert.equal((await current(transferred.id)).status,'active');checks++;
 w.confirm=()=>true;submit();await saved();assert.equal((await current(transferred.id)).status,'completed');checks++;
 const filter=host().querySelector('[data-enrollment-search]');filter.elements.status.value='completed';filter.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await until(()=>host().querySelector('[data-enrollment-search]')?.elements.status.value==='completed'&&!host().querySelector('[data-enrollment-edit]'),'Closed records read-only');
 const audit=await data('/api/admin/audit');assert(audit.some(e=>e.targetId===transferred.id&&e.action==='enrollments.completed'));checks++;
 assert.equal(errors.length,0,errors.join('\n'));checks++;
 dom.window.close();await send('/api/auth/logout',{});
 fs.writeFileSync(path.join(awnReportRoot, 'artifacts/enrollment-ui-qa-result.json'),JSON.stringify({verifiedAt:new Date().toISOString(),database:context.Database,checks,result:'PASS'},null,2));
 console.log('PASS '+checks+' enrollment UI checks: real imports, student search, dependent classes, SQL save, conflicts, draft guards, transfer rollback/success, closure, filtering and audit.');
})().catch(error=>{console.error(error.stack);process.exitCode=1});
