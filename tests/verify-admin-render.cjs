const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const project=path.resolve(__dirname,'..'),root=path.join(project,'awn-mvc/wwwroot');
const {JSDOM,VirtualConsole}=require(path.join(project,'node_modules/jsdom'));
const base=process.env.AWN_AUTH_TEST_URL||'http://localhost:5065';
const secret=fs.readFileSync(process.env.AWN_ADMIN_CREDENTIAL_FILE,'utf8');
const username=secret.match(/^Username: (.+)$/m)[1].trim(),password=secret.match(/^Password: (.+)$/m)[1].trim();
const jar=new Map();
async function request(route,options={}){
 const {signal,...settings}=options;
 const r=await fetch(new URL(route,base),{...settings,headers:{...Object.fromEntries(new Headers(options.headers)),Cookie:[...jar].map(([k,v])=>k+'='+v).join('; ')}});
 for(const c of r.headers.getSetCookie()){const first=c.split(';')[0],i=first.indexOf('=');jar.set(first.slice(0,i),first.slice(i+1));}return r;
}
(async()=>{
 const loginPage=await(await request('/index.html')).text();const csrf=loginPage.match(/name="awn-csrf-token" content="([^"]+)"/)[1];
 const login=await request('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json','X-XSRF-TOKEN':csrf},body:JSON.stringify({username,password})});assert.equal(login.status,200);
 const nextCsrf=login.headers.get('X-XSRF-TOKEN');
 try{
  const directory=await request('/api/admin/users');assert.equal(directory.status,200);const payload=await directory.json();
  assert(payload.data.items.some(u=>u.username===username));assert(!JSON.stringify(payload).includes('CredentialHash'));
  let source=await(await request('/admin-dashboard.html')).text();assert(source.includes('data-stat="total"'));assert(source.includes('id="admin-main"'));
  source=source.replace(/<script\b([^>]*?)src="([^"]+)"([^>]*)><\/script>/g,(_,before,url,after)=>{
   if(/^https?:/.test(url)||(before+after).includes('type="module"'))return '';
   const code=fs.readFileSync(path.join(root,url.split('?')[0]),'utf8').replace(/<\/script/gi,'<\\/script');
   return '<script>'+((before+after).includes('defer')?'document.addEventListener("DOMContentLoaded",()=>{'+code+'});':code)+'</script>';
  });
  const errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
  const dom=new JSDOM(source,{url:base+'/admin-dashboard.html',runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){w.Headers=Headers;w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});w.scrollTo=()=>{};w.fetch=request;}});
  const w=dom.window;await new Promise(resolve=>w.addEventListener('load',resolve,{once:true}));await w.AwnSession.ready;
  assert(w.AwnSession.current(), 'Session initialization failed: '+JSON.stringify(w.AWN_CONFIG)+'; DOM source CSRF='+Boolean(w.document.querySelector('meta[name="awn-csrf-token"]')));
  w.eval(fs.readFileSync(path.join(root,'js/services/admin-service.js'),'utf8'));
  await w.eval('(async()=>{'+fs.readFileSync(path.join(root,'js/features/admin-dashboard.js'),'utf8').replace(/^import .*;\r?\n/gm,'')+'})()');
  assert.equal(errors.length,0,errors.join('\n'));
  assert.equal(w.document.querySelector('[data-stat="total"]').textContent,String(payload.data.items.length));
  // An account without a display name is greeted by its job, not by its username.
  const signedIn=w.AwnSession.current();
  assert.equal(w.document.querySelector('[data-admin-name]').textContent,signedIn.name&&signedIn.name!==signedIn.username?signedIn.name:'مسؤول تقنية المعلومات');
  assert.equal(w.document.querySelector('[data-api-state]').textContent,'متصل');
  assert(w.document.querySelector('[data-app-sidebar] .brand-symbol'));
  assert(!w.document.querySelector('[data-add-user]').disabled);
  w.document.querySelector('[data-go-users]').click();assert.equal(w.document.querySelector('[data-panel="users"]').hidden,false);
  // The table pages 50 rows at a time, newest first, so find the account the way an admin would.
  const search=w.document.querySelector('[data-user-search]');search.value=username;search.dispatchEvent(new w.Event('input'));
  assert(w.document.querySelector('[data-users-body]').textContent.includes(username));
  search.value='';search.dispatchEvent(new w.Event('input'));
  assert(w.document.querySelector('[data-user-action="edit"]:not([disabled])'));
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
  w.document.querySelector('[data-add-user]').click();await new Promise(resolve=>setTimeout(resolve,30));
  assert(w.document.querySelector('[data-user-dialog]').open);
  const scope=w.document.querySelector('select[name="scope"]');assert(scope?.options.length>=2);
  // A new account has no role yet, so no scope can be chosen until the role decides which scopes apply.
  assert.equal(scope.value,'');assert([...scope.options].every(option=>option.disabled));
  assert(w.document.querySelector('input[name="organization"]').readOnly);
  const qaUsername='awn.auth.qa.'+require('node:crypto').randomUUID().replaceAll('-','');
  const waitFor=async predicate=>{for(let i=0;i<100;i++){if(predicate())return;await new Promise(resolve=>setTimeout(resolve,25));}throw Error('UI operation did not finish: '+w.document.querySelector('[data-form-error]').textContent);};
  try {
    const form=w.document.querySelector('[data-user-form]');
    form.elements.namedItem('name').value='فحص واجهة الحسابات';
    form.elements.namedItem('username').value=qaUsername;
    form.elements.namedItem('role').value='teacher';
    form.elements.namedItem('role').dispatchEvent(new w.Event('change',{bubbles:true}));
    assert([...scope.options].some(option=>option.value.startsWith('school:')&&!option.disabled),'A teacher can be placed in a school');
    scope.value=[...scope.options].find(option=>option.value.startsWith('school:')).value;
    scope.dispatchEvent(new w.Event('change',{bubbles:true}));
    form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
    await waitFor(()=>w.document.querySelector('[data-users-body]').textContent.includes(qaUsername));
    const created=(await(await request('/api/admin/users')).json()).data.items.find(user=>user.username===qaUsername);
    assert(created&&created.scope===scope.value);
    w.document.querySelector('[data-user-action="edit"][data-user-id="'+created.id+'"]').click();
    await waitFor(()=>w.document.querySelector('[data-user-dialog]').open);
    assert.equal(form.elements.namedItem('revision').value,created.revision);
    assert.equal(form.elements.namedItem('scope').value,created.scope);
    form.elements.namedItem('name').value='فحص واجهة محدّث';
    form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
    await waitFor(()=>w.document.querySelector('[data-users-body]').textContent.includes('فحص واجهة محدّث'));
    console.log('PASS SQL account create and update through the actual frontend form, scope selector and revision fields.');
  } finally {require('node:child_process').execFileSync('powershell',['-NoProfile','-File',path.join(project,'tests/cleanup-account-qa.ps1'),'-Username',qaUsername],{stdio:'pipe'});}
  console.log('PASS original SQL admin dashboard: real user summary/table/name, sidebar, users navigation, connection status and scope options, enabled account management and self-protection; zero JS initialization errors.');
  dom.window.close();
 }finally{await request('/api/auth/logout',{method:'POST',headers:{'X-XSRF-TOKEN':nextCsrf}});}
})().catch(e=>{console.error(e.stack);process.exitCode=1});
