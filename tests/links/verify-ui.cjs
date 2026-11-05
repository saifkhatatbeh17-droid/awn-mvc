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
 const ctx=JSON.parse(fs.readFileSync(path.join(awnReportRoot, 'artifacts/links-api-context.json'),'utf8'));
 const school=context.PrimarySchoolId,host=()=>w.document.querySelector('[data-links-workspace]'),ep=kind=>`/api/school-links/${school}/${kind}`;
 const form=()=>host()?.querySelector('[data-links-form]');
 async function until(predicate,label){for(let i=0;i<300;i++){if(predicate()){checks++;return;}await new Promise(r=>setTimeout(r,20));}throw Error(label+': '+host()?.textContent);}
 function fill(values){for(const[key,value]of Object.entries(values)){const input=form().elements.namedItem(key);assert(input,'Missing '+key);if(input.type==='checkbox')input.checked=Boolean(value);else input.value=String(value??'');input.dispatchEvent(new w.Event('input',{bubbles:true}));input.dispatchEvent(new w.Event('change',{bubbles:true}));}}
 const submit=()=>form().dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 const saved=()=>until(()=>host().querySelector('[data-links-message]')?.textContent==='تم حفظ السجل في قاعدة البيانات.','Save links');
 const rows=async kind=>(await data(ep(kind)+'?limit=200')).records;
 let r=await send(`/api/people/${school}/students`,{givenName:'UI Link Student',familyName:'QA',number:'L-UI',status:'active'});assert.equal(r.status,201);const student=(await r.json()).data.id;
 w.document.querySelector('[data-view="school-links"]').click();await until(()=>form(),'Links mounted');
 if(host().querySelector('[data-links-school]').value!==school){const s=host().querySelector('[data-links-school]');s.value=school;s.dispatchEvent(new w.Event('change',{bubbles:true}));await until(()=>form()&&host().querySelector('[data-links-school]').value===school,'Primary school');}
 host().querySelector('[data-ref-query="studentId"]').value='L-UI';host().querySelector('[data-ref-search="studentId"]').click();await until(()=>form()?.elements.studentId.querySelector('option[value="'+student+'"]'),'Student lookup');
 await until(()=>form()?.elements.guardianId?.querySelector('option[value="'+ctx.parent.id+'"]'),'Guardian lookup');
 fill({studentId:student,guardianId:ctx.parent.id,relationshipCode:'UI father',canViewAttendance:true,canViewFinance:false,canViewGrades:true,isPrimaryContact:true,note:'UI authorization'});submit();await saved();
 let link=(await rows('guardians')).find(x=>x.studentId===student);assert(link?.canViewGrades&&!link.canViewFinance&&link.isPrimaryContact);checks++;
 host().querySelector('[data-links-edit="'+link.id+'"]').click();await until(()=>form()?.elements.relationshipCode.value==='UI father','Edit guardian rights');
 const inputG=x=>Object.fromEntries(Object.entries(x).filter(([k])=>['studentId','guardianId','relationshipCode','canViewGrades','canViewFinance','canViewAttendance','isPrimaryContact','validFrom','validTo','status','revision'].includes(k)));
 r=await send(ep('guardians')+'/'+link.id,{...inputG(link),relationshipCode:'Server relation',note:'Server edit'},'PATCH');assert.equal(r.status,200);
 fill({relationshipCode:'Keep draft',note:'Client draft'});submit();await until(()=>host().querySelector('[data-links-message]')?.textContent.includes('احتُفظ بالقيم'),'Conflict retained');assert.equal(form().elements.relationshipCode.value,'Keep draft');checks++;
 host().querySelector('[data-links-refresh]').click();await until(()=>form()?.elements.relationshipCode.value==='Server relation','Latest guardian snapshot');
 fill({canViewFinance:true,note:'Allow finance'});submit();await saved();link=(await rows('guardians')).find(x=>x.id===link.id);assert(link.canViewFinance);checks++;
 fill({relationshipCode:'Dirty'});w.confirm=()=>false;const s=host().querySelector('[data-links-school]');s.value=context.OtherSchoolId;s.dispatchEvent(new w.Event('change',{bubbles:true}));assert.equal(s.value,school);w.document.querySelector('[data-view="overview"]').click();assert.equal(w.document.querySelector('[data-panel="school-links"]').hidden,false);checks++;
 w.confirm=()=>true;host().querySelector('[data-links-refresh]').click();await until(()=>form()?.elements.studentId,'Discard draft');
 host().querySelector('[data-links-edit="'+link.id+'"]').click();await until(()=>form()?.elements.relationshipCode.value==='Server relation','Open revocation');fill({status:'revoked',validTo:link.validFrom,note:'Withdraw authorization'});submit();await saved();assert.equal((await rows('guardians')).find(x=>x.id===link.id).status,'revoked');assert(!host().querySelector('[data-links-edit="'+link.id+'"]'));checks++;
 host().querySelector('[data-links-kind="teaching"]').click();await until(()=>form()?.elements.employeeId,'Teaching section');
 await until(()=>form()?.elements.employeeId.querySelector('option[value="'+ctx.teacher.id+'"]'),'Teacher options');fill({employeeId:ctx.teacher.id,yearId:ctx.year,note:'UI assignment'});
 await until(()=>form()?.elements.termId.querySelector('option[value="'+ctx.term+'"]')&&form()?.elements.classId.querySelector('option[value="'+ctx.section+'"]'),'Dependent year options');fill({termId:ctx.term,classId:ctx.section});await until(()=>form()?.elements.subjectId.querySelector('option[value="'+ctx.subject+'"]'),'Subject by stage');fill({subjectId:ctx.subject});submit();await until(()=>host().querySelector('[data-links-message]')?.textContent.includes('موجود بالفعل'),'Duplicate assignment feedback');assert.equal(form().elements.note.value,'UI assignment');checks++;
 host().querySelector('[data-links-cancel]')?.click();host().querySelector('[data-links-refresh]').click();await until(()=>form()?.elements.employeeId,'Refresh create');
 host().querySelector('[data-links-edit="'+ctx.teaching+'"]').click();await until(()=>form()&&!form().elements.employeeId,'Immutable teaching references');fill({status:'inactive',note:'UI pause'});submit();await saved();assert.equal((await rows('teaching')).find(x=>x.id===ctx.teaching).status,'inactive');checks++;
 assert.equal(errors.length,0,errors.join('\n'));checks++;
 // Exercise actual connected Razor pages and their own module against real role-scoped SQL reads.
 const today=(await data(ep('guardians'))).today;
 r=await send(ep('guardians'),{studentId:student,guardianId:ctx.parent.id,relationshipCode:'UI view',isPrimaryContact:false,canViewAttendance:true,canViewGrades:true,canViewFinance:false,validFrom:today,validTo:null,status:'active',note:'Verify connected parent screen'});assert.equal(r.status,201);
 const assignment=(await rows('teaching')).find(x=>x.id===ctx.teaching);
 const inputT=Object.fromEntries(Object.entries(assignment).filter(([key])=>['employeeId','yearId','termId','classId','subjectId','status','revision'].includes(key)));
 r=await send(ep('teaching')+'/'+assignment.id,{...inputT,status:'active',note:'Verify connected teacher screen'},'PATCH');assert.equal(r.status,200);
 dom.window.close();await send('/api/auth/logout',{});
 for(const [role,username,expected]of [['parent',ctx.parent.username,'UI Link Student'],['teacher',ctx.teacher.username,'Links subject']]){
  const loginHtml=await(await request('/index.html')).text();csrf=loginHtml.match(/name="awn-csrf-token" content="([^"]+)"/)[1];assert.equal((await send('/api/auth/login',{username,password})).status,200);
  let html=await(await request('/'+role+'-dashboard.html')).text();
  html=html.replace(/<script\b([^>]*?)src="([^"]+)"([^>]*)><\/script>/g,(_,before,url,after)=>{
   if(/^https?:/.test(url)||(before+after).includes('type="module"'))return '';
   return '<script>'+fs.readFileSync(path.join(web,url.split('?')[0]),'utf8').replace(/<\/script/gi,'<\\/script')+'</script>';
  });
  const own=new JSDOM(html,{url:base+'/'+role+'-dashboard.html',runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc,beforeParse(q){q.Headers=Headers;q.fetch=request;}});
  await new Promise(resolve=>own.window.addEventListener('load',resolve,{once:true}));await own.window.AwnSession.ready;
  await own.window.eval('(async()=>{'+fs.readFileSync(path.join(web,'js/features/connected-links.js'),'utf8')+'})()');
  const text=own.window.document.querySelector('[data-connected-links]').textContent;assert(text.includes(expected),text);if(role==='parent'){assert(text.includes('الحضور: مسموح'));assert(text.includes('العلامات: غير مسموح'));}checks++;
  own.window.close();await send('/api/auth/logout',{});
 }
 assert.equal(errors.length,0,errors.join('\n'));checks++;
 fs.writeFileSync(path.join(awnReportRoot, 'artifacts/links-ui-qa-result.json'),JSON.stringify({verifiedAt:new Date().toISOString(),database:context.Database,checks,result:'PASS'},null,2));console.log('PASS '+checks+' school links UI checks: lookup, permissions, snapshot conflicts, revocation, draft guards, dependent teaching references, duplicate prevention and state changes.');
})().catch(e=>{console.error(e.stack);process.exitCode=1});
