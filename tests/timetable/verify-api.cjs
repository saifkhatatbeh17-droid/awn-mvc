const { reportRoot: awnReportRoot } = require("../../scripts/output-paths.cjs");
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..'),base=process.env.AWN_ACADEMIC_QA_URL||'http://localhost:5067';
const context=JSON.parse(fs.readFileSync(path.join(awnReportRoot, 'artifacts/academic-qa-context.json'),'utf8').replace(/^\uFEFF/,''));
assert(/^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$/.test(context.Database),'Only an isolated QA database may be tested');
const secret=fs.readFileSync(process.env.AWN_ADMIN_CREDENTIAL_FILE,'utf8'),password=secret.match(/^Password: (.+)$/m)[1].trim();
let cases=0;
function client(){const cookies=new Map();let csrf='';return{
 async request(route,options={}){const r=await fetch(base+route,{...options,redirect:'manual',headers:{Cookie:[...cookies].map(([k,v])=>k+'='+v).join('; '),...options.headers}});for(const raw of r.headers.getSetCookie()){const first=raw.split(';')[0],i=first.indexOf('=');cookies.set(first.slice(0,i),first.slice(i+1));}csrf=r.headers.get('X-XSRF-TOKEN')||csrf;return r;},
 send(route,body,method='POST'){return this.request(route,{method,headers:{'Content-Type':'application/json','X-XSRF-TOKEN':csrf},body:JSON.stringify(body)});},
 async login(username){const page=await(await this.request('/index.html')).text();csrf=page.match(/name="awn-csrf-token" content="([^"]+)"/)[1];await expect(await this.send('/api/auth/login',{username,password}),200,'login '+username);},
 async data(route){return(await expect(await this.request(route),200,route)).data;},async logout(){await this.send('/api/auth/logout',{});}
};}
async function expect(response,status,label){const text=await response.text();assert.equal(response.status,status,label+': '+text);cases++;return text?JSON.parse(text):null;}
(async()=>{
 const admin=client(),school=context.PrimarySchoolId,other=context.OtherSchoolId,ctx=JSON.parse(fs.readFileSync(path.join(awnReportRoot, 'artifacts/links-api-context.json'),'utf8'));
 const ep=(kind,s=school)=>`/api/timetable/${s}/${kind}`;
 await expect(await admin.request(ep('periods')),401,'Anonymous timetable denied');await admin.login('awn.admin');assert.equal((await admin.data('/api/academic/qa-context')).database,context.Database);
 const rows=async(kind,s=school)=>(await admin.data(ep(kind,s)+'?limit=200')).records;
 const get=async(kind,id)=>(await rows(kind)).find(r=>r.id===id);
 const create=async(kind,input,s=school)=>(await expect(await admin.send(ep(kind,s),input),201,'Create '+kind)).data.id;
 const input=(kind,r)=>Object.fromEntries(Object.entries(r).filter(([k])=>(kind==='periods'?['code','name','sequenceNo','startTime','endTime','status','revision']:kind==='rooms'?['code','name','capacity','buildingId','status','revision']:['assignmentId','dayOfWeek','periodId','roomId','effectiveFrom','effectiveTo','status','revision']).includes(k)));
 const patch=async(kind,row,changes={},code=200)=>expect(await admin.send(ep(kind)+'/'+row.id,{...input(kind,row),note:'QA update',...changes},'PATCH'),code,'Update '+kind);
 const pBody={code:'TT-P1',name:'First period',sequenceNo:1,startTime:'08:00',endTime:'08:45',status:'active',note:'QA period'};
 await expect(await admin.send(ep('periods'),{...pBody,endTime:'07:00'}),400,'Invalid times');await expect(await admin.send(ep('periods'),{...pBody,sequenceNo:0}),400,'Invalid sequence');await expect(await admin.send(ep('periods'),{...pBody,capacity:20}),400,'Wrong-kind fields');
 await expect(await admin.send(ep('periods'),{...pBody,actorUserId:crypto.randomUUID()}),400,'Unknown fields');
 await expect(await admin.request(ep('periods'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(pBody)}),400,'CSRF');
 const p1=await create('periods',pBody),p2=await create('periods',{...pBody,code:'TT-P2',name:'Overlapping period',sequenceNo:2,startTime:'08:30',endTime:'09:00'}),p3=await create('periods',{...pBody,code:'TT-P3',name:'Adjacent period',sequenceNo:3,startTime:'08:45',endTime:'09:30'});
 await expect(await admin.send(ep('periods'),pBody),409,'Duplicate code');await expect(await admin.send(ep('periods'),{...pBody,code:'TT-P4'}),409,'Duplicate sequence');
 const roomBody={code:'TT-R1',name:'Room one',capacity:40,status:'active',note:'QA room'};
 const r1=await create('rooms',roomBody),r2=await create('rooms',{...roomBody,code:'TT-R2',name:'Room two'}),small=await create('rooms',{...roomBody,code:'TT-SMALL',name:'Small room',capacity:1}),foreignRoom=await create('rooms',roomBody,other);
 await expect(await admin.send(ep('rooms'),{...roomBody,code:'BAD',buildingId:crypto.randomUUID()}),400,'Invalid building');await expect(await admin.send(ep('rooms'),{...roomBody,capacity:0}),400,'Invalid capacity');
 const cls=(await admin.data(`/api/academic/${school}/classes?limit=200`)).records.find(r=>r.id===ctx.section);
 const academic=async(kind,body)=>(await expect(await admin.send(`/api/academic/${school}/${kind}`,body),201,'Academic fixture')).data.id;
 const newClass=await academic('classes',{code:'TT-C2',name:'Other timetable class',yearId:ctx.year,gradeId:cls.gradeId,capacity:30,status:'active'});
 async function identity(role,number){const username='awn.timetable.qa.'+crypto.randomUUID().replaceAll('-','');await expect(await admin.send('/api/admin/users',{name:'Timetable '+role,username,role,scope:'school:'+school}),201,'Create role');const kind=role==='student'?'students':'employees',candidate=(await admin.data(`/api/people/${school}/${kind}/accounts?search=${username}`)).records.find(r=>r.username===username);const id=(await expect(await admin.send(`/api/people/${school}/${kind}`,{givenName:'Timetable '+role,familyName:'QA',number,status:'active',accountId:candidate.id,personRevision:candidate.personRevision}),201,'Create profile')).data.id;return{id,username};}
 const teacher2=await identity('teacher','TT-EMP'),student=await identity('student','TT-ST');
 const assign=async(employee,section)=>(await expect(await admin.send(`/api/school-links/${school}/teaching`,{employeeId:employee,yearId:ctx.year,termId:ctx.term,classId:section,subjectId:ctx.subject,status:'active',note:'Timetable QA'}),201,'Teaching fixture')).data.id;
 const a2=await assign(teacher2.id,newClass),teacherConflict=await assign(ctx.teacher.id,newClass),classConflict=await assign(teacher2.id,ctx.section);
 const term=(await admin.data(`/api/academic/${school}/terms?limit=200`)).records.find(t=>t.id===ctx.term);
 const d=new Date(term.startDate+'T12:00:00Z');while(d.getUTCDay()!==1)d.setUTCDate(d.getUTCDate()+1);const monday=d.toISOString().slice(0,10),plus=n=>{const x=new Date(monday+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10);};
 const lBody={assignmentId:ctx.teaching,dayOfWeek:1,periodId:p1,roomId:r1,effectiveFrom:term.startDate,effectiveTo:term.endDate,status:'active',note:'Publish QA lesson'};
 await expect(await admin.send(ep('lessons'),{...lBody,dayOfWeek:0}),400,'Invalid weekday');await expect(await admin.send(ep('lessons'),{...lBody,effectiveFrom:'2050-01-01'}),400,'Outside term');await expect(await admin.send(ep('lessons'),{...lBody,roomId:foreignRoom}),400,'Foreign room');await expect(await admin.send(ep('lessons'),{...lBody,roomId:small}),409,'Room capacity');
 const lesson=await create('lessons',lBody);
 for(const [assignment,flag]of [[teacherConflict,'teacherConflict'],[classConflict,'classConflict'],[a2,'roomConflict']]){const conflict=await expect(await admin.send(ep('lessons'),{...lBody,assignmentId:assignment,periodId:p2,roomId:flag==='roomConflict'?r1:null}),409,flag);assert(conflict.conflicts.some(c=>c[flag]));cases++;}
 const adjacent=await create('lessons',{...lBody,periodId:p3});const otherLesson=await create('lessons',{...lBody,assignmentId:a2,roomId:r2});
 await patch('periods',await get('periods',p1),{startTime:'07:55:00'},409);await patch('periods',await get('periods',p1),{status:'archived'},409);await patch('rooms',await get('rooms',r1),{capacity:29},409);await patch('rooms',await get('rooms',r1),{status:'inactive'},409);
 const stale=await get('rooms',r2);await patch('rooms',stale,{name:'Updated room'});await patch('rooms',stale,{name:'Stale'},409);
 const race=await Promise.all([admin.send(ep('lessons'),{...lBody,dayOfWeek:2}),admin.send(ep('lessons'),{...lBody,dayOfWeek:2})]);assert.deepEqual(race.map(r=>r.status).sort(),[201,409]);cases++;
 const winner=race.find(r=>r.status===201),tuesday=(await winner.json()).data.id,latest=await get('lessons',tuesday);
 const edits=await Promise.all([admin.send(ep('lessons')+'/'+tuesday,{...input('lessons',latest),roomId:null,note:'A'},'PATCH'),admin.send(ep('lessons')+'/'+tuesday,{...input('lessons',latest),status:'cancelled',note:'B'},'PATCH')]);assert.deepEqual(edits.map(r=>r.status).sort(),[200,409]);cases++;
 await patch('lessons',await get('lessons',tuesday),{status:'active',roomId:r1});
 const enrollment=(await expect(await admin.send(`/api/enrollments/${school}`,{studentId:student.id,yearId:ctx.year,classId:ctx.section,startDate:term.startDate,status:'active'}),201,'Student enrollment')).data.id;
 const today=(await admin.data(`/api/school-links/${school}/guardians`)).today;
 const gBody={studentId:student.id,guardianId:ctx.parent.id,relationshipCode:'QA parent',isPrimaryContact:false,canViewAttendance:true,canViewGrades:false,canViewFinance:false,validFrom:today,validTo:null,status:'active',note:'Calendar permission'};
 const link=(await expect(await admin.send(`/api/school-links/${school}/guardians`,gBody),201,'Parent relation')).data.id;
 const calendar=(c,extra='')=>c.data('/api/timetable/calendar?from='+monday+'&days=7'+extra);
 const t=client();await t.login(ctx.teacher.username);let mine=await calendar(t);assert(mine.records.some(r=>r.id===lesson)&&!mine.records.some(r=>r.id===otherLesson));cases++;
 const s=client();await s.login(student.username);mine=await calendar(s);assert(mine.records.some(r=>r.id===lesson)&&!mine.records.some(r=>r.id===otherLesson));cases++;
 const p=client();await p.login(ctx.parent.username);assert((await calendar(p,'&childId='+student.id)).records.some(r=>r.id===lesson));assert.equal((await calendar(p,'&childId='+crypto.randomUUID())).total,0);cases++;
 await expect(await s.request('/api/timetable/calendar?schoolId='+other),404,'Foreign school self denied');await expect(await s.request(ep('lessons')),403,'Student admin enumeration denied');
 for(const role of ['principal','supervisor']){const c=client();await c.login(role);const all=await calendar(c);assert(all.records.some(r=>r.id===lesson)&&all.records.some(r=>r.id===otherLesson));cases++;await c.logout();}
 // Transfer must filter individual days inside the same displayed week.
 const newTuesday=await create('lessons',{...lBody,assignmentId:a2,roomId:r2,periodId:p3,dayOfWeek:2});
 const er=(await admin.data(`/api/enrollments/${school}?limit=200`)).records.find(r=>r.id===enrollment);
 await expect(await admin.send(`/api/enrollments/${school}/${enrollment}/transfer`,{classId:newClass,startDate:plus(1),revision:er.revision,note:'Midweek transfer'}),201,'Midweek transfer');
 mine=await calendar(s);assert(mine.records.some(r=>r.id===lesson&&r.date===monday));assert(!mine.records.some(r=>r.id===tuesday));assert(mine.records.some(r=>r.id===newTuesday&&r.date===plus(1)));cases++;
 const parentMine=await calendar(p,'&childId='+student.id);assert(!parentMine.records.some(r=>r.id===tuesday)&&parentMine.records.some(r=>r.id===newTuesday));cases++;
 const relation=(await admin.data(`/api/school-links/${school}/guardians?limit=200`)).records.find(r=>r.id===link);const relKeys=['studentId','guardianId','relationshipCode','isPrimaryContact','canViewAttendance','canViewGrades','canViewFinance','validFrom','validTo','status','revision'];
 await expect(await admin.send(`/api/school-links/${school}/guardians/${link}`,{...Object.fromEntries(Object.entries(relation).filter(([k])=>relKeys.includes(k))),canViewAttendance:false,note:'Remove schedule access'},'PATCH'),200,'Remove parent attendance');assert.equal((await calendar(p,'&childId='+student.id)).total,0);cases++;
 const fixture=(action,extra=[])=>require('node:child_process').execFileSync('powershell',['-NoProfile','-File',path.join(__dirname,'fixtures.ps1'),'-Action',action,...extra],{stdio:'pipe'});
 fixture('History',['-LessonId',lesson,'-EnrollmentId',enrollment,'-Date',monday]);
 await patch('lessons',await get('lessons',lesson),{dayOfWeek:3},409);await patch('lessons',await get('lessons',lesson),{status:'cancelled'},409);
 // New enrollments must respect a small room even when the class has no configured capacity.
 const freeClass=await academic('classes',{code:'TT-FREE',name:'Room limited class',yearId:ctx.year,gradeId:cls.gradeId,capacity:null,status:'active'}),freeAssign=await assign(teacher2.id,freeClass);
 await create('lessons',{...lBody,assignmentId:freeAssign,dayOfWeek:4,roomId:small});
 const profile=async number=>(await expect(await admin.send(`/api/people/${school}/students`,{givenName:'Room student',familyName:number,number,status:'active'}),201,'Room capacity fixture')).data.id;
 const n1=await profile('TT-N1'),n2=await profile('TT-N2');await expect(await admin.send(`/api/enrollments/${school}`,{studentId:n1,yearId:ctx.year,classId:freeClass,startDate:term.startDate,status:'active'}),201,'First room seat');await expect(await admin.send(`/api/enrollments/${school}`,{studentId:n2,yearId:ctx.year,classId:freeClass,startDate:term.startDate,status:'active'}),409,'Room capacity enforced during enrollment');
 await expect(await admin.request('/api/timetable/calendar?schoolId='+school+'&days=32'),400,'Calendar bound');await expect(await admin.request(ep('periods')+'?limit=201'),400,'Paging bound');
 await s.logout();await p.logout();await t.logout();
 const qaName='awn.timetable.qa.'+crypto.randomUUID().replaceAll('-','');await expect(await admin.send('/api/admin/users',{name:'Timetable scoped admin',username:qaName,role:'admin',scope:'school:'+school,departments:['admissions']}),201,'Scoped admin');const scoped=client();await scoped.login(qaName);
 await expect(await scoped.request(ep('rooms',other)),404,'Foreign admin scope');fixture('DenyManage',['-Username',qaName]);await expect(await scoped.send(ep('rooms'),{...roomBody,code:'DENIED'}),403,'SQL write deny');fixture('DenyRead',['-Username',qaName]);await expect(await scoped.request(ep('rooms')),403,'SQL read deny');await scoped.logout();
 const audit=await admin.data('/api/admin/audit');assert(audit.some(e=>e.targetId===lesson&&e.action==='timetable.lessons.create'));cases++;
 fs.writeFileSync(path.join(awnReportRoot, 'artifacts/timetable-api-context.json'),JSON.stringify({ctx,student,teacher2,monday,school,period:p1,room:r1,lesson,adjacent,otherLesson,newTuesday},null,2));
 fs.writeFileSync(path.join(awnReportRoot, 'artifacts/timetable-api-qa-result.json'),JSON.stringify({verifiedAt:new Date().toISOString(),database:context.Database,cases,result:'PASS'},null,2));await admin.logout();console.log('PASS '+cases+' timetable API checks: resources, conflict details, concurrency, capacity, history, school scope and role calendars including midweek transfers.');
})().catch(e=>{console.error(e.stack);process.exitCode=1});
