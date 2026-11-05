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
 const host=()=>w.document.querySelector('[data-people-workspace]');
 async function until(predicate,label){for(let i=0;i<250;i++){if(predicate()){checks++;return;}await new Promise(resolve=>setTimeout(resolve,20));}throw Error(label+': '+host()?.textContent);}
 const form=()=>host()?.querySelector('[data-people-form]');
 const endpoint=kind=>'/api/people/'+context.PrimarySchoolId+'/'+kind;
 const record=async(kind,number)=>(await data(endpoint(kind)+'?includeArchived=true&limit=200')).records.find(r=>r.number===number);
 async function section(kind){host().querySelector('[data-people-kind="'+kind+'"]').click();await until(()=>form()&&host().querySelector('[data-people-kind="'+kind+'"][aria-current="page"]'),'Open '+kind);}
 function fill(values){for(const [key,value]of Object.entries(values)){const control=form().elements.namedItem(key);assert(control,'Missing '+key);control.value=String(value??'');control.dispatchEvent(new w.Event('input',{bubbles:true}));control.dispatchEvent(new w.Event('change',{bubbles:true}));}}
 async function save(values){fill(values);form().dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await until(()=>host().querySelector('[data-people-message]')?.textContent==='تم حفظ الملف في قاعدة البيانات.','Save profile');}
 w.document.querySelector('[data-view="people"]').click();await until(()=>form(),'People screen mounted');
 if(host().querySelector('[data-people-school]').value!==context.PrimarySchoolId){const select=host().querySelector('[data-people-school]');select.value=context.PrimarySchoolId;select.dispatchEvent(new w.Event('change',{bubbles:true}));await until(()=>form()&&host().querySelector('[data-people-school]').value===context.PrimarySchoolId,'Select school');}
 await save({givenName:'UI Student',familyName:'Family',number:'UI-P-ST',status:'active',dateOfBirth:'2012-01-01',email:'ui@example.invalid'});
 let student=await record('students','UI-P-ST');assert(student&&student.accountId===null);checks++;
 host().querySelector('[data-people-edit="'+student.id+'"]').click();await until(()=>form()?.elements.givenName.value==='UI Student','Open edit');
 let r=await send(endpoint('students')+'/'+student.id,{...Object.fromEntries(Object.entries(student).filter(([key])=>!['id','personId','username'].includes(key))),givenName:'Server edit'},'PATCH');assert.equal(r.status,200);
 fill({givenName:'Keep my draft'});form().dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await until(()=>host().querySelector('[data-people-message]')?.textContent.includes('القيم المدخلة'),'Conflict visible');assert.equal(form().elements.givenName.value,'Keep my draft');checks++;
 host().querySelector('[data-people-refresh]').click();await until(()=>form()?.elements.givenName.value==='Server edit','Refresh latest revision');
 await save({givenName:'UI Student updated'});
 student=await record('students','UI-P-ST');assert.equal(student.givenName,'UI Student updated');checks++;
 fill({givenName:'Dirty draft'});w.confirm=()=>false;const schoolSelect=host().querySelector('[data-people-school]');schoolSelect.value=context.OtherSchoolId;schoolSelect.dispatchEvent(new w.Event('change',{bubbles:true}));assert.equal(schoolSelect.value,context.PrimarySchoolId);checks++;
 w.document.querySelector('[data-view="overview"]').click();assert.equal(w.document.querySelector('[data-panel="people"]').hidden,false);checks++;
 w.confirm=()=>true;host().querySelector('[data-people-refresh]').click();await until(()=>form()?.elements.givenName.value==='','Clear draft');
 host().querySelector('[data-people-archive="'+student.id+'"]').click();await until(()=>host().querySelector('[data-people-message]')?.textContent==='تمت أرشفة الملف.','Archive profile');assert.equal((await record('students','UI-P-ST')).status,'archived');checks++;
 await section('employees');await save({givenName:'UI Employee',familyName:'Family',number:'UI-P-EMP',status:'active',hireDate:'2020-01-01',dateOfBirth:'1990-01-01'});assert(await record('employees','UI-P-EMP'));checks++;
 const username='awn.people.ui.'+Date.now();r=await send('/api/admin/users',{name:'UI Parent',username,role:'parent',scope:'school:'+context.PrimarySchoolId});assert.equal(r.status,201);
 await section('guardians');const candidate=(await data(endpoint('guardians')+'/accounts?search='+username)).records.find(r=>r.username===username);assert(candidate);
 host().querySelector('[data-candidate-query]').value=username;host().querySelector('[data-candidate-search]').click();await until(()=>form()?.elements.accountId.querySelector('option[value="'+candidate.id+'"]'),'Search parent account');
 fill({accountId:candidate.id});assert.equal(form().elements.givenName.value,candidate.givenName);checks++;
 await save({givenName:'UI Guardian',familyName:'Family'});const guardian=(await data(endpoint('guardians')+'?search=UI%20Guardian')).records.find(r=>r.accountId===candidate.id);assert(guardian);checks++;
 host().querySelector('[data-people-edit="'+guardian.id+'"]').click();await until(()=>form()?.elements.givenName.value==='UI Guardian','Edit guardian');assert(!form().elements.accountId);assert(host().textContent.includes(username));checks++;
 await save({phone:'0711111111'});
 const audit=await data('/api/admin/audit');assert(audit.some(e=>e.targetId===guardian.id&&e.action==='people.guardians.update'));checks++;
 assert.equal(errors.length,0,errors.join('\n'));checks++;
 dom.window.close();await send('/api/auth/logout',{});
 fs.writeFileSync(path.join(awnReportRoot, 'artifacts/people-ui-qa-result.json'),JSON.stringify({verifiedAt:new Date().toISOString(),database:context.Database,checks,result:'PASS'},null,2));
 console.log('PASS '+checks+' people UI checks: actual imports, profile forms, school scope, account search/link, edits, conflict recovery, draft guards, archive and audit.');
})().catch(error=>{console.error(error.stack);process.exitCode=1});
