const { reportRoot: awnReportRoot } = require("../../scripts/output-paths.cjs");
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),web=path.join(root,'awn-mvc/wwwroot');
const {JSDOM,VirtualConsole}=require(path.join(root,'node_modules/jsdom'));
const base=process.env.AWN_ACADEMIC_QA_URL||'http://localhost:5067';
const context=JSON.parse(fs.readFileSync(path.join(awnReportRoot, 'artifacts/academic-qa-context.json'),'utf8').replace(/^\uFEFF/,''));
const tc=JSON.parse(fs.readFileSync(path.join(awnReportRoot, 'artifacts/timetable-api-context.json'),'utf8'));
const password=fs.readFileSync(process.env.AWN_ADMIN_CREDENTIAL_FILE,'utf8').match(/^Password: (.+)$/m)[1].trim();
let checks=0,csrf='',failNext=false;const cookies=new Map(),requests=[];
async function request(route,options={}){
 const url=new URL(route,base);requests.push(url.pathname+url.search);
 if(failNext&&url.pathname==='/api/teaching/mine'){failNext=false;return new Response(JSON.stringify({message:'QA temporary outage'}),{status:503,headers:{'Content-Type':'application/json'}});}
 const {signal,...settings}=options;
 const response=await fetch(url,{...settings,headers:{...Object.fromEntries(new Headers(options.headers)),Cookie:[...cookies].map(([k,v])=>k+'='+v).join('; ')}});
 for(const raw of response.headers.getSetCookie()){const first=raw.split(';')[0],i=first.indexOf('=');cookies.set(first.slice(0,i),first.slice(i+1));}csrf=response.headers.get('X-XSRF-TOKEN')||csrf;return response;
}
const send=(route,body)=>request(route,{method:'POST',headers:{'Content-Type':'application/json','X-XSRF-TOKEN':csrf},body:JSON.stringify(body)});
const check=(condition,label)=>{assert(condition,label);checks++;};
async function until(predicate,label){for(let i=0;i<300;i++){if(predicate()){checks++;return;}await new Promise(r=>setTimeout(r,20));}throw Error(label);}
(async()=>{
 const first=await(await request('/index.html')).text();csrf=first.match(/name="awn-csrf-token" content="([^"]+)"/)[1];
 assert.equal((await send('/api/auth/login',{username:'awn.admin',password})).status,200);
 check((await(await request('/api/academic/qa-context')).json()).data.database===context.Database,'Isolated QA context');await send('/api/auth/logout',{});
 for(const[role,username]of [['teacher',tc.ctx.teacher.username],['student',tc.student.username],['parent',tc.ctx.parent.username],['principal','principal'],['supervisor','supervisor']]){
  const login=await(await request('/index.html')).text();csrf=login.match(/name="awn-csrf-token" content="([^"]+)"/)[1];assert.equal((await send('/api/auth/login',{username,password})).status,200);
  let source=await(await request('/'+role+'-dashboard.html')).text();
  check(source.includes('data-sql-role="'+role+'"'),role+' role workspace rendered');
  check(!/src="[^\"]*(demo-store|dashboard-demo|parent-dashboard|teacher-dashboard)\.js/.test(source),role+' legacy demo scripts excluded');
  const errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));vc.on('error',(...args)=>errors.push(args.join(' ')));
  source=source.replace(/<script\b([^>]*?)src="([^"]+)"([^>]*)><\/script>/g,(_,before,url,after)=>{
   if(/^https?:/.test(url)||(before+after).includes('type="module"'))return '';
   const code=fs.readFileSync(path.join(web,url.split('?')[0]),'utf8').replace(/<\/script/gi,'<\\/script');
   return '<script>'+((before+after).includes('defer')?'document.addEventListener("DOMContentLoaded",()=>{'+code+'});':code)+'</script>';
  });
  const dom=new JSDOM(source,{url:base+'/'+role+'-dashboard.html'+(role==='parent'?'#view-children':''),runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){w.Headers=Headers;w.fetch=request;w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=()=>{};w.localStorage.setItem('awn.demo.data','POISON_DEMO_VALUE');}});
  const w=dom.window;await new Promise(resolve=>w.addEventListener('load',resolve,{once:true}));await w.AwnSession.ready;
  const loaded=new Set();async function module(file){file=path.resolve(file);if(loaded.has(file))return;loaded.add(file);let code=fs.readFileSync(file,'utf8');for(const entry of code.matchAll(/^import\s+["']([^"']+)["'];?\r?$/gm))await module(path.resolve(path.dirname(file),entry[1].split('?')[0]));code=code.replace(/^import .*;\r?\n/gm,'');await w.eval('(async()=>{'+code+'})()');}
  await module(path.join(web,'js/features/sql-role-dashboard.js'));
  const visible=()=>w.document.querySelector('[data-sql-panel]:not([hidden])');
  check(w.document.documentElement.dataset.sqlDashboard==='ready',role+' bridge ready');
  check(w.document.querySelectorAll('[data-app-sidebar] [data-path]').length>=8,role+' complete menu');
  if(role==='parent')check(visible().id==='view-children'&&visible().textContent.includes('جدول الابن'), 'Parent direct link and actual children');
  for(const link of [...w.document.querySelectorAll('[data-app-sidebar] [data-path]')]){
   link.click();await until(()=>visible()?.id===link.dataset.path&&!visible().hasAttribute('aria-busy'),role+' navigation '+link.dataset.path);
   check(w.document.querySelector('[data-sql-page-title]').textContent.trim().length>0,'Page heading');
   check(!visible().querySelector('[data-sql-retry]'),role+' route loads '+link.dataset.path);
  }
  if(role==='parent'){const select=w.document.querySelector('[data-sql-child]');select.value=tc.student.id;select.dispatchEvent(new w.Event('change',{bubbles:true}));await until(()=>!visible().hasAttribute('aria-busy'),'Selected timetable child');}
  const schedule=role==='parent'?'view-calendar':'view-schedule';w.document.querySelector('[data-path="'+schedule+'"]').click();
  await until(()=>visible()?.querySelector('[data-schedule-filter]')&&!visible().querySelector('[data-own-timetable]').hasAttribute('aria-busy'),role+' calendar loads');
  const filter=visible().querySelector('[data-schedule-filter]');filter.elements.from.value=tc.monday;filter.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  await until(()=>visible()?.querySelector('table')?.textContent.includes('Links subject'),role+' actual SQL lesson');
  if(role==='teacher'){
   check(!w.document.querySelector('[data-path="view-teaching"]'),'Redundant teaching section removed');
   failNext=true;w.document.querySelector('[data-path="view-dashboard"]').click();await until(()=>visible()?.querySelector('[data-sql-retry]'),'Real service error state');
   check(!visible().querySelector('.sql-kpis'),'No fabricated totals on outage');visible().querySelector('[data-sql-retry]').click();await until(()=>visible()?.querySelector('.sql-kpis'),'Retry actual timetable service');
  }
  if(role==='parent'){
   w.document.querySelector('[data-path="view-grades"]').click();await until(()=>!visible().hasAttribute('aria-busy'),'Parent grades resolved');check(visible().textContent.includes('لا توجد صلاحية فعالة'),'Effective grade deny respected');
   check(w.document.querySelector('[data-sql-child]').options.length>0,'Real child switcher');
  }
  w.location.hash='#unknown-route';await until(()=>visible()?.id==='view-dashboard'&&!visible().hasAttribute('aria-busy'),'Unknown route resolves overview');
  check(!w.document.body.textContent.includes('POISON_DEMO_VALUE'),'No poisoned local demo data');check(!errors.length,role+' browser errors: '+errors.join('\n'));
  dom.window.close();await send('/api/auth/logout',{});
 }
 check(!requests.some(url=>/assets\/data|demo.*\.json/.test(url)),'No demo data request');
 fs.writeFileSync(path.join(awnReportRoot, 'artifacts/dashboard-ui-qa-result.json'),JSON.stringify({verifiedAt:new Date().toISOString(),database:context.Database,checks,result:'PASS'},null,2));console.log('PASS '+checks+' real SQL role dashboard checks.');
})().catch(e=>{console.error(e.stack);process.exitCode=1});
