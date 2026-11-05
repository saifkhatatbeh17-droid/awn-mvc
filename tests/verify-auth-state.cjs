const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const base=process.env.AWN_AUTH_TEST_URL||'http://localhost:5065';
const secret=fs.readFileSync(process.env.AWN_ADMIN_CREDENTIAL_FILE,'utf8');const password=secret.match(/^Password: (.+)$/m)[1].trim();
const username='awn.auth.qa.'+crypto.randomUUID().replaceAll('-','');
const fixture=action=>execFileSync('powershell',['-NoProfile','-File',path.join(__dirname,'auth-fixture.ps1'),'-Action',action,'-Username',username],{stdio:'pipe'});
let cookies=new Map(),csrf;
async function request(route,options={}){
 const response=await fetch(base+route,{...options,redirect:'manual',headers:{Cookie:[...cookies].map(([k,v])=>k+'='+v).join('; '),...options.headers}});
 for(const c of response.headers.getSetCookie()){const first=c.split(';')[0],i=first.indexOf('=');cookies.set(first.slice(0,i),first.slice(i+1));}return response;
}
async function prepare(){cookies=new Map();const html=await(await request('/index.html')).text();csrf=html.match(/name="awn-csrf-token" content="([^"]+)"/)[1];}
async function login(pass){const response=await request('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json','X-XSRF-TOKEN':csrf},body:JSON.stringify({username,password:pass})});csrf=response.headers.get('X-XSRF-TOKEN')||csrf;return response;}
(async()=>{
 fixture('Create');
 try{
  await prepare();assert.equal((await login(password)).status,200);assert.equal((await request('/teacher-dashboard.html')).status,200);
  fixture('Suspend');assert.equal((await request('/api/auth/me')).status,401,'Disabling account invalidates existing session');
  fixture('Activate');await prepare();assert.equal((await login(password)).status,200);
  fixture('Revoke');assert.equal((await request('/api/auth/me')).status,401,'Revoking SQL role invalidates existing session');
  await prepare();assert.equal((await login(password)).status,401,'Account without a role cannot sign in');
 }finally{fixture('Cleanup');}
 fixture('Create');
 try{
  await prepare();for(let i=0;i<5;i++)assert.equal((await login('wrong-password')).status,401);
  assert.equal((await login(password)).status,401,'Correct password cannot bypass active account lockout');
  fixture('Activate');await prepare();assert.equal((await login(password)).status,200,'Unlocked QA account can sign in');
  const statuses=await Promise.all(Array.from({length:24},()=>login('wrong-password').then(r=>r.status)));
  assert(statuses.includes(429),'Login rate limit enforced under concurrent requests');
 }finally{fixture('Cleanup');}
 console.log('PASS disabled-account revocation, SQL role revocation, roleless rejection, five-attempt lockout, unlock and concurrent rate limiting; QA account removed.');
})().catch(e=>{console.error(e.message);process.exitCode=1;});
