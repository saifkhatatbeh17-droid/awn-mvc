// Read-only HTTP acceptance against an explicitly identified disposable QA host.
const assert=require('node:assert/strict'),fs=require('node:fs');
const base=process.env.AWN_ROLE_QA_URL;
assert(['http://localhost:5077','http://localhost:5067'].includes(base),'Reserved local QA listener required');
const state=JSON.parse(fs.readFileSync(process.env.AWN_TEACHER_QA_CONTEXT,'utf8').replace(/^\uFEFF/,''));
assert(/^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$/.test(state.Database),'Isolated QA context required');
const password=process.env.AWN_VISUAL_QA_PASSWORD;
assert(password&&process.env.AWN_QA_TEACHER_USER&&process.env.AWN_QA_UNASSIGNED_TEACHER,'Explicit disposable QA credentials, including an unassigned teacher, required');
let checks=0;
function client(){const jar=new Map();let token='';return {async get(path,options={}){const r=await fetch(base+path,{...options,redirect:'manual',headers:{Cookie:[...jar].map(([k,v])=>k+'='+v).join('; '),...options.headers}});for(const c of r.headers.getSetCookie()){const [name,...value]=c.split(';')[0].split('=');jar.set(name,value.join('='));}return r;},async login(username){token=(await(await this.get('/index.html')).text()).match(/name="awn-csrf-token" content="([^"]+)"/)[1];const r=await this.get('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json','X-XSRF-TOKEN':token},body:JSON.stringify({username,password})});assert.equal(r.status,200,'QA login '+username);checks++;}};}
(async()=>{
 const teacher=client();assert.equal((await teacher.get('/api/timetable/teacher-week')).status,401);checks++;
 await teacher.login(process.env.AWN_QA_TEACHER_USER);
 const response=await teacher.get('/api/timetable/teacher-week');assert.equal(response.status,200);checks++;
 const d=(await response.json()).data;
 assert.equal(d.total,d.records.length);assert(d.total>0);checks++;
 assert(d.records.every(r=>[7,1,2,3,4].includes(r.dayOfWeek)));checks++;
 assert(d.records.every(r=>d.periods.some(p=>p.id===r.periodId)));checks++;
 assert(d.periods.every((p,i)=>!i||p.sequenceNo>=d.periods[i-1].sequenceNo));checks++;
 assert.equal(new Set(d.records.map(r=>r.subjectName)).size,1,'One-subject teacher fixture');checks++;
 assert(new Set(d.records.map(r=>r.className)).size>=2,'Different class sections');checks++;
 const repeat=(await(await teacher.get('/api/timetable/teacher-week?termId='+d.termId)).json()).data;
 assert.deepEqual(repeat.periods,d.periods,'Fixed period order on repeated term reads');checks++;
 assert.equal((await teacher.get('/api/timetable/teacher-week?termId=00000000-0000-0000-0000-000000000001')).status,404);checks++;
 const unassigned=client();await unassigned.login(process.env.AWN_QA_UNASSIGNED_TEACHER);
 const own=(await(await unassigned.get('/api/timetable/teacher-week')).json()).data;
 assert.equal(own.total,0);assert.equal(own.terms.length,0);checks++;
 assert.equal((await unassigned.get('/api/timetable/teacher-week?termId='+d.termId)).status,404,'Another teacher cannot select this teacher\'s term');checks++;
 for(const user of ['principal','parent','awn.admin']){const c=client();await c.login(user);assert.equal((await c.get('/api/timetable/teacher-week')).status,403,user+' is not the teacher');checks++;}
 assert.equal((await teacher.get('/api/timetable/calendar?days=7&limit=1')).status,200,'Existing dated API remains available');checks++;
 console.log('PASS '+checks+' teacher term HTTP checks: school scope, own assignments, fixed periods, one subject/multiple sections, role denials and existing calendar');
})().catch(e=>{console.error(e);process.exitCode=1;});
