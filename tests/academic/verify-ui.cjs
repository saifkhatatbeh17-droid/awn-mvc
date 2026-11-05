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
 const audits=await data('/api/admin/audit');if(audits.length)assert(w.document.querySelector('[data-recent-activity]').textContent.includes(audits[0].targetName));
 const host=()=>w.document.querySelector('[data-school-admin-workspace]');
 async function until(predicate,label){for(let i=0;i<200;i++){if(predicate()){checks++;return;}await new Promise(resolve=>setTimeout(resolve,20));}throw Error(label+': '+host().textContent);}
 const form=()=>host().querySelector('[data-academic-form]');
 const endpoint=kind=>'/api/academic/'+context.PrimarySchoolId+'/'+kind;
 async function record(kind,code){return(await data(endpoint(kind)+'?includeArchived=true&limit=200')).records.find(r=>r.code===code);}
 async function section(kind){host().querySelector('[data-academic-section="'+kind+'"]').click();await until(()=>form()&&host().querySelector('[data-academic-section="'+kind+'"][aria-current="page"]'),'Open section '+kind);}
 function fill(values){for(const [key,value] of Object.entries(values)){const control=form().elements.namedItem(key);assert(control,'Missing field '+key);control.value=String(value??'');control.dispatchEvent(new w.Event('input',{bubbles:true}));control.dispatchEvent(new w.Event('change',{bubbles:true}));}}
 async function save(values,expectedName){fill(values);form().dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await until(()=>host().querySelector('[data-academic-message]')?.textContent==='حُفظ السجل في قاعدة البيانات.','Save '+expectedName);assert(host().textContent.includes(expectedName));}
 w.document.querySelector('[data-app-sidebar] [data-view="school-management"]').click();await until(()=>form(),'Academic screen mounted');
 if(host().querySelector('[data-academic-school]').value!==context.PrimarySchoolId){const select=host().querySelector('[data-academic-school]');select.value=context.PrimarySchoolId;select.dispatchEvent(new w.Event('change',{bubbles:true}));await until(()=>form()&&host().querySelector('[data-academic-school]').value===context.PrimarySchoolId,'Select primary school');}
 assert.equal(host().querySelector('[data-academic-school]').value,context.PrimarySchoolId);
 await save({code:'UI-2040',name:'UI Academic Year',startDate:'2040-09-01',endDate:'2041-08-31',status:'active'},'UI Academic Year');const year=await record('years','UI-2040');assert(year?.revision);
 await section('terms');await save({code:'UI-T1',name:'UI Term',yearId:year.id,sequenceNo:1,startDate:'2040-09-01',endDate:'2041-01-15',status:'planned'},'UI Term');
 await section('stages');await save({code:'UI-ST',name:'UI Stage',sortOrder:2,status:'active'},'UI Stage');let stage=await record('stages','UI-ST');
 await section('grades');await save({code:'UI-G',name:'UI Grade',stageId:stage.id,sortOrder:3,status:'active'},'UI Grade');const grade=await record('grades','UI-G');
 await section('classes');await save({code:'UI-C',name:'UI Class',yearId:year.id,gradeId:grade.id,capacity:25,status:'active'},'UI Class');
 await section('subjects');await save({code:'UI-S',name:'UI Subject',stageId:stage.id,status:'active'},'UI Subject');const subject=await record('subjects','UI-S');
 host().querySelector('[data-academic-archive="'+subject.id+'"]').click();await until(()=>host().querySelector('[data-academic-message]')?.textContent==='أُرشف السجل.','Archive from UI');
 const archived=host().querySelector('[data-academic-archived]');archived.checked=true;archived.dispatchEvent(new w.Event('change',{bubbles:true}));await until(()=>form()&&host().textContent.includes('UI Subject'),'Show archive');assert(!host().querySelector('[data-academic-edit="'+subject.id+'"]'));
 await section('stages');host().querySelector('[data-academic-edit="'+stage.id+'"]').click();await until(()=>form()?.elements.namedItem('code').value==='UI-ST','Edit stage');
 const revision=stage.revision;const server=await send(endpoint('stages')+'/'+stage.id,{code:stage.code,name:'Updated elsewhere',status:stage.status,sortOrder:stage.sortOrder,revision},'PATCH');assert.equal(server.status,200);
 fill({name:'Unsaved client change'});form().dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await until(()=>host().querySelector('[data-academic-message]')?.getAttribute('role')==='alert','Conflict displayed');assert.equal(form().elements.namedItem('name').value,'Unsaved client change');
 host().querySelector('[data-academic-refresh]').click();await until(()=>form()?.elements.namedItem('name').value==='Updated elsewhere','Refresh loads latest revision');
 await save({name:'Resolved edit'},'Resolved edit');
 fill({name:'Dirty draft'});w.confirm=()=>false;const selector=host().querySelector('[data-academic-school]');selector.value=context.OtherSchoolId;selector.dispatchEvent(new w.Event('change',{bubbles:true}));assert.equal(selector.value,context.PrimarySchoolId);checks++;
 w.confirm=()=>true;selector.value=context.OtherSchoolId;selector.dispatchEvent(new w.Event('change',{bubbles:true}));await until(()=>form()&&host().querySelector('[data-academic-school]').value===context.OtherSchoolId,'Change school');assert(!host().textContent.includes('Resolved edit'));
 assert.equal(errors.length,0,errors.join('\n'));
 await send('/api/auth/logout',{});dom.window.close();
 fs.writeFileSync(path.join(awnReportRoot, 'artifacts/academic-ui-qa-result.json'),JSON.stringify({verifiedAt:new Date().toISOString(),database:context.Database,checks,result:'PASS'},null,2));
 console.log('PASS '+checks+' academic frontend checks: actual module imports, school selection, six SQL forms, relationships, archive, stale-edit recovery, dirty-draft guard and zero JS initialization errors.');
})().catch(error=>{console.error(error.stack);process.exitCode=1});
