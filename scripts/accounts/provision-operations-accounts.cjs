const { reportRoot: awnReportRoot } = require("../output-paths.cjs");
// Local, explicit account provisioning. Uses the application's permission, license,
// hashing and audit services through HTTP. Does not reset existing credentials.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),base=process.env.AWN_PROVISION_URL||'http://localhost:5065';
assert(['http://localhost:5065','http://127.0.0.1:5065'].includes(base),'Only the local real Awn endpoint is allowed.');
const file=process.env.AWN_ADMIN_CREDENTIAL_FILE;
if(!file)throw Error('Set AWN_ADMIN_CREDENTIAL_FILE to the private local setup file.');
const secret=fs.readFileSync(file,'utf8'),adminName=secret.match(/^Username: (.+)$/m)?.[1].trim(),password=secret.match(/^Password: (.+)$/m)?.[1].trim();
assert(adminName&&password,'Invalid local credential file.');
const school='84e4dbdd-6d3c-4e4c-aac6-2b113d955f66';
const plan=[
 ['school.admin','school_admin','مسؤول إعداد المدرسة — عون'],
 ['hr.officer','hr_officer','الموارد البشرية — عون'],
 ['admissions','admissions_officer','القبول والتسجيل — عون'],
 ['finance','finance_officer','المالية — عون'],
 ['payroll','payroll_officer','الرواتب — عون'],
 ['reception','receptionist','الاستقبال — عون'],
 ['services','service_staff','الخدمات العامة — عون'],
 ['clinic','clinic_staff','العيادة — عون'],
 ['transport','transport_officer','النقل المدرسي — عون'],
 ['owner','organization_owner','مالك مؤسسة عون'],
];
let checks=0;
function client(){let cookies=new Map(),csrf='';return{
 async request(route,options={}){const response=await fetch(base+route,{...options,redirect:'manual',headers:{Cookie:[...cookies].map(([k,v])=>k+'='+v).join('; '),...options.headers}});for(const raw of response.headers.getSetCookie()){const first=raw.split(';')[0],i=first.indexOf('=');cookies.set(first.slice(0,i),first.slice(i+1));}csrf=response.headers.get('X-XSRF-TOKEN')||csrf;return response;},
 send(route,body){return this.request(route,{method:'POST',headers:{'Content-Type':'application/json','X-XSRF-TOKEN':csrf},body:JSON.stringify(body)});},
 async data(route){const response=await this.request(route);assert.equal(response.status,200,route);checks++;return(await response.json()).data;},
 async login(username){const page=await this.request('/index.html');assert.equal(page.status,200);csrf=(await page.text()).match(/name="awn-csrf-token" content="([^"]+)"/)?.[1];assert(csrf,'Missing CSRF token');const response=await this.send('/api/auth/login',{username,password});assert.equal(response.status,200,'Sign-in failed for '+username);checks++;return(await response.json()).data.user;},
 async logout(){const response=await this.send('/api/auth/logout',{});assert.equal(response.status,204);checks++;}
};}
assert(plan.every(([username])=>username.length>=3&&username.length<=50),'Invalid planned username.');
const results=[];
async function status(c,route,expected){const response=await c.request(route);assert.equal(response.status,expected,route);checks++;return response;}
(async()=>{
 const admin=client();const actor=await admin.login(adminName);assert.equal(actor.role,'admin');
 await status(admin,'/api/academic/qa-context',404);
 const schools=(await admin.data('/api/academic/schools')).schools;
 assert.equal(schools.length,1,'Review the provisioning target if the school inventory changed.');
 assert(schools.some(s=>s.id===school&&s.name==='عون'&&s.organization==='عون'));
 const options=await admin.data('/api/admin/users/options');
 const ownerScopes=options.scopes.filter(s=>s.value.startsWith('org:')&&s.label==='عون');assert.equal(ownerScopes.length,1,'Ambiguous owning institution.');
 const before=(await admin.data('/api/admin/users')).items;
 // Check all proposed names before performing the first write.
 for(const [username,role]of plan){const row=before.find(u=>u.username.toLowerCase()===username.toLowerCase());if(row){assert.equal(row.role,role,'Existing username has another role: '+username);assert.equal(row.scope,role==='organization_owner'?ownerScopes[0].value:'school:'+school,'Existing username has another scope: '+username);assert(row.isActive,'Existing account is inactive: '+username);}}
 for(const [username,role,name]of plan){
  const scope=role==='organization_owner'?ownerScopes[0].value:'school:'+school;
  let row=before.find(u=>u.username.toLowerCase()===username.toLowerCase()),created=false;
  if(!row){const response=await admin.send('/api/admin/users',{name,username,role,scope});if(response.status!==201)throw Error('Account creation failed for '+username+' with status '+response.status+': '+await response.text());row={id:(await response.json()).data.user.id};created=true;}
  results.push({username,role,name,scope,id:row.id,created});
  // Save progress without credentials so an interrupted run remains reviewable.
  fs.writeFileSync(path.join(awnReportRoot, 'artifacts/operations-accounts-progress.json'),JSON.stringify({results},null,2));
 }
 const after=(await admin.data('/api/admin/users')).items;
 for(const row of before){const current=after.find(u=>u.id===row.id);assert(current&&current.username===row.username&&current.role===row.role&&current.scope===row.scope&&current.isActive===row.isActive,'Existing account changed: '+row.username);checks++;}
 await admin.logout();
 for(const row of results){
  const c=client(),user=await c.login(row.username);assert.equal(user.role,row.role);assert.equal(row.role==='organization_owner'?user.organizationId:user.schoolId,row.scope.split(':')[1]);checks+=2;
  if(row.role!=='organization_owner'){const legacy=await status(c,'/'+row.role+'-dashboard.html',302);assert.equal(legacy.headers.get('location'),'/operations-dashboard.html');checks++;}
  const page=await status(c,row.role==='organization_owner'?'/organization_owner-dashboard.html':'/operations-dashboard.html',200);assert((await page.text()).includes('data-ops-navigation'));checks++;
  const workspace=await c.data('/api/workspace');assert.equal(workspace.role,row.role);checks++;
  await status(c,'/admin-dashboard.html',403);await status(c,'/api/admin/users',403);
  if(row.role==='hr_officer'){await c.data(`/api/people/${school}/employees`);await status(c,`/api/people/${school}/students`,403);}
  if(row.role==='admissions_officer'){await c.data(`/api/people/${school}/students`);await c.data(`/api/enrollments/${school}`);await status(c,`/api/people/${school}/employees`,403);}
  if(row.role==='school_admin'){await c.data(`/api/academic/${school}/years`);await status(c,`/api/people/${school}/employees`,403);}
  if(row.role==='organization_owner'){assert(workspace.schools.some(s=>s.id===school));checks++;await status(c,`/api/people/${school}/employees`,403);}
  if(['finance_officer','payroll_officer','receptionist','service_staff','clinic_staff','transport_officer'].includes(row.role)){await status(c,`/api/people/${school}/employees`,403);await status(c,`/api/enrollments/${school}`,403);}
  await c.logout();
  row.verified=true;
 }
 const report={verifiedAt:new Date().toISOString(),url:base,database:'localhost/Awn',school,created:results.filter(r=>r.created).length,checks,existingAccountsPreserved:before.length,employeeProfilesCreated:0,credentials:'Existing configured initial password; never recorded here.',accounts:results,result:'PASS'};
 fs.writeFileSync(path.join(awnReportRoot, 'artifacts/operations-accounts-verification.json'),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({created:report.created,checks,existingAccountsPreserved:before.length,accounts:results.map(r=>({username:r.username,role:r.role,verified:r.verified})),result:'PASS'},null,2));
})().catch(e=>{console.error(e.message);process.exitCode=1});
