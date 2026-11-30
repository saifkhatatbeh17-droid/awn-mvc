const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),base=process.env.AWN_AUTH_TEST_URL||'http://localhost:5065';
const secret=fs.readFileSync(process.env.AWN_ADMIN_CREDENTIAL_FILE,'utf8'),username=secret.match(/^Username: (.+)$/m)[1].trim(),password=secret.match(/^Password: (.+)$/m)[1].trim();
function client(){let csrf='';const cookies=new Map();return{
 async request(route,options={}){const r=await fetch(base+route,{...options,redirect:'manual',headers:{Cookie:[...cookies].map(([k,v])=>k+'='+v).join('; '),...options.headers}});for(const raw of r.headers.getSetCookie()){const first=raw.split(';')[0],i=first.indexOf('=');cookies.set(first.slice(0,i),first.slice(i+1));}csrf=r.headers.get('X-XSRF-TOKEN')||csrf;return r;},
 async login(name){const html=await(await this.request('/index.html')).text();csrf=html.match(/name="awn-csrf-token" content="([^"]+)"/)[1];const r=await this.send('/api/auth/login','POST',{username:name,password});assert.equal(r.status,200,'login '+name);return(await r.json()).data.user;},
 send(route,method,body){return this.request(route,{method,headers:{'Content-Type':'application/json','X-XSRF-TOKEN':csrf},body:JSON.stringify(body)});},
 cookieHeader(){return [...cookies].map(([k,v])=>k+"="+v).join("; ");},
 async users(){const r=await this.request('/api/admin/users');assert.equal(r.status,200);return(await r.json()).data.items;},
 async logout(){await this.send('/api/auth/logout','POST',{});}
};}
(async()=>{
 const admin=client();const actor=await admin.login(username);const options=await(await admin.request('/api/admin/users/options')).json();assert(options.data.canManage);
 const scope=options.data.scopes.find(s=>s.value.startsWith('school:'))?.value;assert(scope,'Approved school required');
 const testName='awn.auth.qa.'+crypto.randomUUID().replaceAll('-','');const second='awn.auth.qa.'+crypto.randomUUID().replaceAll('-','');
 try{
  const input={name:'حساب فحص',username:testName,role:'teacher',scope};
  assert.equal((await admin.request('/api/admin/users',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)})).status,400,'CSRF enforced on create');
  assert.equal((await admin.send('/api/admin/users','POST',{...input,scope:'global'})).status,400,'School roles cannot get global scope');
  assert.equal((await admin.send('/api/admin/users','POST',{...input,scope:'school:'+crypto.randomUUID()})).status,400,'Unknown school rejected');
  const create=await admin.send('/api/admin/users','POST',input);assert.equal(create.status,201,await create.clone().text());const id=(await create.json()).data.user.id;
  assert.equal((await admin.send('/api/admin/users','POST',input)).status,409,'Duplicate username rejected atomically');
  let user=(await admin.users()).find(u=>u.id===id);assert(user?.revision&&user.grantId&&user.scope===scope,JSON.stringify({user,scope}));
  const learner=client();await learner.login(testName);assert.equal((await learner.request('/api/admin/users')).status,403);
  user=(await admin.users()).find(u=>u.id===id);
  const update={...input,name:'حساب فحص محدّث',revision:user.revision,grantId:user.grantId};
  assert.equal((await admin.send('/api/admin/users/'+id,'PATCH',update)).status,200);
  assert.equal((await admin.send('/api/admin/users/'+id,'PATCH',update)).status,409,'Stale update rejected');
  user=(await admin.users()).find(u=>u.id===id);assert.equal(user.name,update.name);
  assert.equal((await admin.send('/api/admin/users/'+id+'/status','PATCH',{revision:user.revision})).status,400,'Missing boolean cannot disable account');
  assert.equal((await admin.send('/api/admin/users/'+id+'/status','PATCH',{isActive:false,revision:user.revision})).status,200);
  assert.equal((await learner.request('/api/auth/me')).status,401,'Deactivation revokes the existing session');
  user=(await admin.users()).find(u=>u.id===id);
  assert.equal((await admin.send('/api/admin/users/'+id+'/status','PATCH',{isActive:true,revision:user.revision})).status,200);
  await learner.login(testName);const revokedCookie=learner.cookieHeader();
  user=(await admin.users()).find(u=>u.id===id);
  assert.equal((await admin.send('/api/admin/users/'+id+'/status','PATCH',{isActive:false,revision:user.revision})).status,200);
  user=(await admin.users()).find(u=>u.id===id);
  assert.equal((await admin.send('/api/admin/users/'+id+'/status','PATCH',{isActive:true,revision:user.revision})).status,200);
  assert.equal((await fetch(base+'/api/auth/me',{headers:{Cookie:revokedCookie}})).status,401,'A session revoked by disable must stay revoked after reactivation');
  await learner.login(testName);await learner.logout();
  const own=(await admin.users()).find(u=>u.id===actor.id);
  assert.equal((await admin.send('/api/admin/users/'+actor.id+'/status','PATCH',{isActive:false,revision:own.revision})).status,409,'Cannot disable self');
  assert.equal((await admin.send('/api/admin/users/'+actor.id,'PATCH',{name:own.name,username:own.username,role:'teacher',scope,revision:own.revision,grantId:own.grantId})).status,409,'Cannot alter own authority');
  assert.equal((await admin.send('/api/admin/users','POST',{name:'مدير نطاق فحص',username:second,role:'admin',scope,departments:['hr']})).status,201);
  const scoped=client();await scoped.login(second);
  assert.equal((await scoped.send('/api/admin/users','POST',{name:'غير مسموح',username:'forbidden-account',role:'admin',scope:'global'})).status,403,'Scoped admin cannot create a global admin');
  const directory=await scoped.users();assert(!directory.some(u=>u.id===actor.id),'School admin cannot read global admin account');
  execFileSync('powershell',['-NoProfile','-File',path.join(root,'tests/deny-qa-permission.ps1'),'-Username',second],{stdio:'pipe'});
  assert.equal((await scoped.request('/api/admin/users')).status,403,'SQL explicit deny overrides role permission');
  await scoped.logout();
  const audit=await admin.request('/api/admin/audit');assert.equal(audit.status,200);const events=(await audit.json()).data;
  for(const action of ['create','update','deactivate','activate'])assert(events.some(e=>e.targetId===id&&e.action===action),'Persisted audit '+action);
  console.log('PASS account create/update/activate/deactivate, SQL audit, role/school scope, CSRF, duplicate rollback, missing-flag validation, optimistic concurrency, self-protection, revoked sessions and scoped-admin isolation.');
 }finally{
  for(const name of [testName,second])execFileSync('powershell',['-NoProfile','-File',path.join(root,'tests/cleanup-account-qa.ps1'),'-Username',name],{stdio:'pipe'});
  await admin.logout();
 }
})().catch(e=>{console.error(e.stack);process.exitCode=1});
