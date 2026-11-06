const assert=require('node:assert/strict'),fs=require('node:fs');
const base=process.env.AWN_ROLE_QA_URL,password=process.env.AWN_VISUAL_QA_PASSWORD,context=JSON.parse(fs.readFileSync(process.env.AWN_TEACHER_QA_CONTEXT,'utf8').replace(/^\uFEFF/,''));
assert.equal(base,'http://localhost:5077');assert(/^Awn_AcademicQA_/.test(context.Database));assert(password);
let checks=0;async function expect(p,status=200){const r=await p,b=await r.text();assert.equal(r.status,status,b);checks++;return b?JSON.parse(b).data:null;}
function client(){const jar=new Map();let token='';return{async request(path,options={}){const r=await fetch(base+path,{...options,headers:{Cookie:[...jar].map(([k,v])=>`${k}=${v}`).join('; '),...options.headers}});for(const c of r.headers.getSetCookie()){const [k,...v]=c.split(';')[0].split('=');jar.set(k,v.join('='));}token=r.headers.get('X-XSRF-TOKEN')||token;return r;},upload(path,file,name){const body=new FormData();body.append('file',file,name);return this.request(path,{method:'POST',headers:{'X-XSRF-TOKEN':token},body});},write(path,body,method='POST'){return this.request(path,{method,headers:{'Content-Type':'application/json','X-XSRF-TOKEN':token},body:JSON.stringify(body)});},async login(username){token=(await(await this.request('/index.html')).text()).match(/name="awn-csrf-token" content="([^"]+)"/)[1];await expect(this.write('/api/auth/login',{username,password}));}};}


const {randomUUID}=require('node:crypto');
(async()=>{const t=client(),other=client(),student=client(),hr=client(),payroll=client(),principal=client(),admin=client();await admin.login('awn.admin');assert.equal((await expect(admin.request('/api/academic/qa-context'))).database,context.Database);
await t.login(process.env.AWN_QA_TEACHER_USER);await other.login('teacher');await student.login('flow.qa.student.7f8c211e');await hr.login('hr.officer');await payroll.login('payroll');await principal.login('principal');
const school='84e4dbdd-6d3c-4e4c-aac6-2b113d955f66',emp='60da61a3-2caf-44e4-983e-4c5795638691',otherEmp='f2324c47-4580-4828-b251-45e90fd73435',p='/api/payroll/'+school,nonce=randomUUID().slice(0,8);
const initial=await expect(t.request(p+'/my-employment'));assert(initial.today);await expect(student.request(p+'/my-employment'),403);await expect(t.request('/api/payroll/'+randomUUID()+'/my-employment'),403);
const file=await expect(hr.upload('/api/files?schoolId='+school,new Blob(['QA employment contract for the visual test teacher.'],{type:'text/plain'}),'qa-teacher-contract.txt'),201);
const input={id:null,employeeId:emp,contractNumber:'QA-EMP-'+nonce,contractType:'fixed_term',startDate:'2026-08-01',endDate:'2027-07-31',status:'active',documentFileObjectId:file.id,revision:null};
const saved=await expect(hr.write(p+'/contracts',input),201);const own=await expect(t.request(p+'/my-employment'));assert(own.contracts.some(c=>c.id===saved.id&&c.documentFileId===file.id));assert(!('employeeId' in own));
const downloaded=await t.request('/api/files/'+file.id+'?schoolId='+school);assert.equal(downloaded.status,200);assert((await downloaded.text()).includes('QA employment contract'));await expect(other.request('/api/files/'+file.id+'?schoolId='+school),404);await expect(student.request('/api/files/'+file.id+'?schoolId='+school),404);
assert(!(await expect(other.request(p+'/my-employment?employeeId='+emp))).contracts.some(c=>c.id===saved.id));
await expect(t.write(p+'/contracts',{...input,contractNumber:'DENIED-'+nonce}),403);await expect(t.request(p+'/contracts'),403);
const privateFile=await expect(hr.upload('/api/files?schoolId='+school,new Blob(['QA unpublished draft contract.'],{type:'text/plain'}),'qa-draft-contract.txt'),201);const draft=await expect(hr.write(p+'/contracts',{...input,contractNumber:'QA-DRAFT-'+nonce,status:'draft',documentFileObjectId:privateFile.id}),201);assert(!(await expect(t.request(p+'/my-employment'))).contracts.some(c=>c.id===draft.id));await expect(t.request('/api/files/'+privateFile.id+'?schoolId='+school),404);
await expect(hr.write('/api/files/'+file.id+'?schoolId='+school,{},'DELETE'),409);
const salaryBefore=await expect(t.request(p+'/my-payslips'));
if(initial.salaryComponents.length===0){
 const catalog=(await expect(hr.request(p+'/components'))).records;
 for(const [code,name,type,amount] of [['QA_EP_BASE','راتب أساسي تجريبي','earning',1000],['QA_EP_DED','خصم مسجل تجريبي','deduction',75]]){
  const comp=catalog.find(c=>c.code===code)||await expect(hr.write(p+'/components',{id:null,code,name,componentType:type}),201);
  await expect(hr.write(p+'/employees/'+emp+'/components',{id:null,employeeId:emp,salaryComponentId:comp.id,effectiveFrom:'2026-01-01',effectiveTo:'2027-12-31',amount,currencyCode:'JOD'}),201);
 }
}
const currentSalary=await expect(t.request(p+'/my-employment'));assert(currentSalary.salaryComponents.some(c=>c.type==='earning'));assert(currentSalary.salaryComponents.some(c=>c.type==='deduction'));
const runs=(await expect(payroll.request(p+'/runs?limit=100'))).records;
let run=runs.find(r=>String(r.periodStart).startsWith('2026-11-01')&&r.runNo===100);
if(!run){run=await expect(payroll.write(p+'/runs',{periodStart:'2026-11-01',periodEnd:'2026-11-30',runNo:100,currencyCode:'JOD'}),201);
 await expect(payroll.write(p+'/runs/'+run.id+'/calculate',{}));
 const d=await expect(payroll.request(p+'/runs/'+run.id));const line=d.lines.find(v=>v.employeeId===emp);assert(line);assert(!(await expect(t.request(p+'/my-payslips'))).records.some(r=>r.id===line.id),'unapproved salary hidden');
 await expect(payroll.write(p+'/runs/'+run.id+'/decision',{action:'submit',note:'QA employment visual fixture'}));await expect(principal.write(p+'/runs/'+run.id+'/decision',{action:'approve',note:'QA independent salary approval'}));
 const slip=(await expect(t.request(p+'/my-payslips'))).records.find(r=>r.id===line.id);assert.equal(slip.netAmount,925);assert.equal(slip.deductionAmount,75);assert.equal(slip.runStatus,'approved');assert(!(await expect(other.request(p+'/my-payslips'))).records.some(r=>r.id===line.id),'another employee never receives the salary');
}
const published=(await expect(t.request(p+'/my-payslips'))).records.find(r=>r.runNo===100&&String(r.periodStart).startsWith('2026-11-01'));assert(published);assert.equal(published.netAmount,925);assert.equal(published.deductionAmount,75);assert(!(await expect(other.request(p+'/my-payslips?employeeId='+emp))).records.some(r=>r.id===published.id));await expect(student.request(p+'/my-payslips'),403);
const ownBalances='/api/workflows/leave-balances?schoolId='+school+'&ownOnly=true';const balances=(await expect(t.request(ownBalances))).records;
for(const [type,days] of [['annual',20],['sick',10]])if(!balances.some(b=>b.leaveType===type&&String(b.periodStart).startsWith('2026-01-01')))await expect(hr.write('/api/workflows/leave-balances?schoolId='+school,{employeeId:emp,leaveType:type,periodStart:'2026-01-01',periodEnd:'2026-12-31',entitledDays:days,revision:null,note:'QA employment profile balances'}),201);
assert((await expect(t.request(ownBalances))).records.every(b=>b.employeeId===emp));
console.log('PASS '+checks+' employment HTTP checks: own contracts, no arbitrary employee selection, teacher read-only, hidden HR drafts, own contract attachment access and denial to another teacher/student. Existing components: '+initial.salaryComponents.length);
})().catch(e=>{console.error(e);process.exitCode=1;});

