const assert=require('node:assert/strict'),fs=require('node:fs');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,''));
const state=read(process.env.AWN_TEACHER_QA_CONTEXT),fixture=read(process.env.AWN_COVER_QA_FIXTURE);
assert(/^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$/.test(state.Database));
const base=process.env.AWN_ROLE_QA_URL,password=process.env.AWN_VISUAL_QA_PASSWORD;
assert(['http://localhost:5077','http://localhost:5067'].includes(base));assert(password&&process.env.AWN_QA_TEACHER_USER);
let checks=0;
function client(){const jar=new Map();let csrf='';return {async request(path,options={}){const r=await fetch(base+path,{...options,redirect:'manual',headers:{Cookie:[...jar].map(([k,v])=>k+'='+v).join('; '),...options.headers}});for(const c of r.headers.getSetCookie()){const [k,...v]=c.split(';')[0].split('=');jar.set(k,v.join('='));}csrf=r.headers.get('X-XSRF-TOKEN')||csrf;return r;},post(path,body){return this.request(path,{method:'POST',headers:{'Content-Type':'application/json','X-XSRF-TOKEN':csrf},body:JSON.stringify(body)});},async data(path){const r=await this.request(path);assert.equal(r.status,200,path);checks++;return(await r.json()).data;},async login(username){csrf=(await(await this.request('/index.html')).text()).match(/name="awn-csrf-token" content="([^"]+)"/)[1];await expect(this.post('/api/auth/login',{username,password}),200);}};}
async function expect(promise,status){const r=await promise;const body=await r.text();assert.equal(r.status,status,body);checks++;return body?JSON.parse(body).data:null;}
(async()=>{
 const admin=client(),principal=client(),owner=client(),teacher=client();await admin.login('awn.admin');
 assert.equal((await admin.data('/api/academic/qa-context')).database,state.Database,'Verify actual runtime QA before domain writes');checks++;
 await principal.login('principal');await owner.login('teacher');await teacher.login(process.env.AWN_QA_TEACHER_USER);
 const q='?schoolId='+fixture.school;
 // Resume safely after an interrupted run; touch only this test's marked requests.
 const prior=(await principal.data('/api/workflows/leaves'+q+'&limit=200')).records.filter(r=>['غياب معلم اختباري لدمج الإشغال','مغادرة QA لاختبار تعارض الإشغال'].includes(r.reason)&&[fixture.absentEmployeeId.toLowerCase(),process.env.AWN_QA_SUBSTITUTE_ID.toLowerCase()].includes(r.employeeId.toLowerCase())&&['approved','submitted'].includes(r.status));
 for(const r of prior)await expect(principal.post('/api/workflows/leaves/'+r.id+'/decision'+q,{action:r.status==='approved'?'cancelled':'rejected',revision:r.revision,note:'تنظيف طلب اختبار سابق قبل إعادة القبول'}),200);
 const initial=await teacher.data('/api/timetable/teacher-week');assert.equal(initial.covers.length,0);checks++;
 const leave=await expect(owner.post('/api/workflows/leaves'+q,{leaveType:'sick',startDate:fixture.date,endDate:fixture.date,reason:'غياب معلم اختباري لدمج الإشغال'}),201);
 const findLeave=async id=>(await principal.data('/api/workflows/leaves'+q+'&limit=200')).records.find(r=>r.id===id);
 let row=await findLeave(leave.id);await expect(principal.post('/api/workflows/leaves/'+leave.id+'/decision'+q,{action:'approved',revision:row.revision,note:'اعتماد غياب QA'}),200);
 const candidates=await principal.data('/api/workflows/covers/candidates'+q+'&leaveId='+leave.id+'&lessonId='+fixture.freeLesson+'&date='+fixture.date);
 const candidate=candidates.records.find(r=>r.id===process.env.AWN_QA_SUBSTITUTE_ID);assert(candidate&&!candidate.hasLesson&&!candidate.hasCover&&!candidate.onLeave);checks++;
 const input={leaveId:leave.id,lessonId:fixture.freeLesson,substituteId:candidate.id,date:fixture.date,note:'إشغال تجريبي مسند من المدير في وقت فراغ'};
 let assigned=await expect(principal.post('/api/workflows/covers'+q,input),201);
 let view=await teacher.data('/api/timetable/teacher-week');assert.equal(view.total,initial.total,'Cover does not inflate recurring teaching load');assert.equal(view.covers.length,1);assert.equal(view.covers[0].id,assigned.id);assert.equal(view.covers[0].gradeName,'الثامن');assert.equal(view.covers[0].className,'ب');assert.equal(view.covers[0].periodId,fixture.periodId.toLowerCase());checks+=6;
 assert.equal((await owner.data('/api/timetable/teacher-week')).covers.length,0,'Original teacher does not receive substitute assignments');checks++;
 await expect(principal.post('/api/workflows/covers'+q,{...input,lessonId:fixture.busyLesson}),409);
 await expect(teacher.post('/api/workflows/covers'+q,input),403);
 await expect(principal.post('/api/workflows/covers/'+assigned.id+'/cancel'+q,{note:'اختبار سحب الإشغال من الجدول'}),200);
 assert.equal((await teacher.data('/api/timetable/teacher-week')).covers.length,0,'Cancelled assignment disappears');checks++;
 // A substitute's overlapping approved departure must also block assignment.
 const departure=await expect(teacher.post('/api/workflows/leaves'+q,{leaveType:'departure',startDate:fixture.date,endDate:fixture.date,startTime:'08:00:00',endTime:'10:00:00',reason:'مغادرة QA لاختبار تعارض الإشغال'}),201);
 row=await findLeave(departure.id);await expect(principal.post('/api/workflows/leaves/'+departure.id+'/decision'+q,{action:'approved',revision:row.revision,note:'اعتماد مغادرة QA'}),200);
 await expect(principal.post('/api/workflows/covers'+q,input),409);
 row=await findLeave(departure.id);await expect(principal.post('/api/workflows/leaves/'+departure.id+'/decision'+q,{action:'cancelled',revision:row.revision,note:'إنهاء اختبار المغادرة'}),200);
 assigned=await expect(principal.post('/api/workflows/covers'+q,input),201);
 view=await teacher.data('/api/timetable/teacher-week');assert.equal(view.covers.length,1);assert.equal(view.total,initial.total);checks+=2;
 fs.writeFileSync(process.env.AWN_COVER_QA_FIXTURE+'.result.json',JSON.stringify({result:'PASS',checks,database:state.Database,activeCoverId:assigned.id,date:fixture.date,regularLoad:view.total,coverCount:view.covers.length},null,2));
 console.log('PASS '+checks+' cover integration checks: principal assignment, own scope, correct cell/date, unchanged load, lesson/leave conflicts, cancellation and teacher denial');
})().catch(e=>{console.error(e);process.exitCode=1;});
