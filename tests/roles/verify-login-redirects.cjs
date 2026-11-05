const { reportRoot: awnReportRoot } = require("../../scripts/output-paths.cjs");
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {JSDOM,VirtualConsole}=require('jsdom');
const root=path.resolve(__dirname,'../..'),web=path.join(root,'awn-mvc/wwwroot');
const base=process.env.AWN_AUTH_TEST_URL||'http://localhost:5065';
(async()=>{
 let role='admin',navigations=0,checks=0;const errors=[],vc=new VirtualConsole();
 vc.on('jsdomError',e=>{if(/Not implemented: navigation/.test(e.message))navigations++;else errors.push(e.message);});
 let html=await(await fetch(base+'/index.html')).text();
 html=html.replace(/<script\b([^>]*?)src="([^"]+)"([^>]*)><\/script>/g,(_,a,url,b)=>{
  if(/^https?:/.test(url)||(a+b).includes('type="module"'))return '';
  const code=fs.readFileSync(path.join(web,url.split('?')[0]),'utf8').replace(/<\/script/gi,'<\\/script');
  return '<script>'+((a+b).includes('defer')&&!/document\.addEventListener\(["']DOMContentLoaded/.test(code)?'document.addEventListener("DOMContentLoaded",()=>{'+code+'});':code)+'</script>';
 });
 const dom=new JSDOM(html,{url:base+'/index.html',runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){
  w.Headers=Headers;w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=()=>{};
  // Only this DOM test's HTTP boundary is simulated. Real credentials are not used.
  w.fetch=async(url,options={})=>{
   const route=new URL(url,base).pathname;
   if(route==='/api/auth/me')return new Response(JSON.stringify({success:false}),{status:401,headers:{'Content-Type':'application/json'}});
   assert.equal(route,'/api/auth/login');assert.equal(options.method,'POST');
   return new Response(JSON.stringify({success:true,data:{user:{id:'form-fixture',username:'login.form.test',name:'Login form test',role,isActive:true}}}),{status:200,headers:{'Content-Type':'application/json'}});
  };
 }});
 const w=dom.window;await new Promise(r=>w.addEventListener('load',r,{once:true}));await w.AwnSession.ready;
 const service=fs.readFileSync(path.join(web,'js/services/auth-service.js'),'utf8').replace(/^export /gm,'');
 Object.assign(w,await w.eval('(async()=>{'+service+';return{authenticate,DASHBOARDS_BY_ROLE};})()'));
 const source=fs.readFileSync(path.join(web,'js/features/auth.js'),'utf8').replace(/^import .*;\r?\n/gm,'');
 const guard=await w.eval('(async()=>{'+source+';return{isLocalDashboardPath};})()');
 const form=w.document.querySelector('[data-auth-form]');
 for(const key of Object.keys(w.AwnRoles.definitions)){
  role=key;const target=w.AwnRoles.dashboards[key];assert(guard.isLocalDashboardPath(target),'Rejected declared route '+target);checks++;
  form.elements.username.value='login.form.test';form.elements.password.value='non-secret-test-value';
  form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  for(let i=0;i<200&&w.document.querySelector('[data-submit]').disabled;i++)await new Promise(r=>setTimeout(r,5));
  assert(w.document.querySelector('[data-error]').hidden,'Login error for '+key+': '+w.document.querySelector('[data-error]').textContent);checks++;
  assert.equal(w.AwnSession.current()?.role,key);checks++;
 }
 assert.equal(navigations,Object.keys(w.AwnRoles.definitions).length);checks++;
 for(const bad of ['https://example.invalid/admin-dashboard.html','//example.invalid/admin-dashboard.html','../admin-dashboard.html','/admin-dashboard.html','unknown-dashboard.html','hr_officer-dashboard.html?redirect=https://example.invalid','javascript:alert(1)','',null]){assert.equal(guard.isLocalDashboardPath(bad),false,'Unsafe or undeclared redirect');checks++;}
 assert.deepEqual(errors,[]);checks++;dom.window.close();
 const report={verifiedAt:new Date().toISOString(),checks,roles:17,scope:'Actual login form, auth-service and session code with simulated HTTP; real account HTTP/SQL verification is separate.',result:'PASS'};
 fs.writeFileSync(path.join(awnReportRoot, 'artifacts/login-redirects-verification.json'),JSON.stringify(report,null,2)+'\n');console.log('PASS '+checks+' login-form and declared-route checks for all 17 roles.');
})().catch(e=>{console.error(e);process.exitCode=1});
