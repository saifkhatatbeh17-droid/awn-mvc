const assert=require('node:assert/strict'),fs=require('node:fs');
const base=process.env.AWN_AUTH_TEST_URL||'http://localhost:5065';
const file=process.env.AWN_ADMIN_CREDENTIAL_FILE;
if(!file)throw Error('Set AWN_ADMIN_CREDENTIAL_FILE to the private local setup file; never pass passwords on the command line.');
const text=fs.readFileSync(file,'utf8'),username=text.match(/^Username: (.+)$/m)?.[1].trim(),password=text.match(/^Password: (.+)$/m)?.[1].trim();
const jar=new Map();let csrf;
async function request(path,options={}){
 const headers={Cookie:[...jar].map(([k,v])=>k+'='+v).join('; '),...options.headers};
 const response=await fetch(base+path,{...options,headers,redirect:'manual'});
 for(const entry of response.headers.getSetCookie()){const first=entry.split(';')[0],separator=first.indexOf('=');jar.set(first.slice(0,separator),first.slice(separator+1));}
 return response;
}
const login=(user,pass,token=true)=>request('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json',...(token?{'X-XSRF-TOKEN':csrf}:{})},body:JSON.stringify({username:user,password:pass})});
(async()=>{
 assert.equal((await request('/api/auth/me')).status,401);
 const blocked=await request('/admin-dashboard.html');assert.equal(blocked.status,302);assert.equal(blocked.headers.get('location'),'/index.html');
 const page=await request('/index.html');const html=await page.text();assert(html.includes('name="awn-demo-mode" content="false"'));
 csrf=html.match(/name="awn-csrf-token" content="([^"]+)"/)?.[1];assert(csrf,'Server injected antiforgery token');
 assert.equal((await login(username,password,false)).status,400,'CSRF required for login');
 assert.equal((await login(username,'intentionally-wrong-password')).status,401,'Wrong password rejected');
 assert.equal((await login("' OR 1=1 --",'irrelevant')).status,401,'SQL injection fails');
 const response=await login(username,password);assert.equal(response.status,200);
 assert(response.headers.getSetCookie().some(c=>c.startsWith('Awn.Session=')&&/httponly/i.test(c)&&/samesite=strict/i.test(c)));
 const payload=await response.json();assert.equal(payload.data.user.username,username);assert.equal(payload.data.user.role,'admin');assert(!JSON.stringify(payload).includes('CredentialHash'));
 csrf=response.headers.get('X-XSRF-TOKEN');assert(csrf,'CSRF rotated after authentication');
 assert.equal((await request('/api/auth/me')).status,200);
 const dashboard=await request('/admin-dashboard.html');assert.equal(dashboard.status,200);assert((await dashboard.text()).includes(username));
 assert.equal((await request('/teacher-dashboard.html')).status,403,'Server rejects role mismatch');
 assert.equal((await request('/api/auth/logout',{method:'POST'})).status,400,'CSRF required for logout');
 const capturedCookie=[...jar].map(([k,v])=>k+'='+v).join('; ');
 assert.equal((await request('/api/auth/logout',{method:'POST',headers:{'X-XSRF-TOKEN':csrf}})).status,204);
 assert.equal((await request('/api/auth/me')).status,401);
 assert.equal((await fetch(base+'/api/auth/me',{headers:{Cookie:capturedCookie}})).status,401,'Logged-out session cannot be replayed');
 console.log('PASS real SQL login/me/dashboard/logout, wrong credentials, SQL injection, anonymous rejection, role mismatch, CSRF, HttpOnly/SameSite cookie and logout replay revocation.');
})().catch(e=>{console.error(e.message);process.exitCode=1});
