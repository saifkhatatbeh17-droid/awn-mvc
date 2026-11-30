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
 const admin=client(),school=context.PrimarySchoolId,other=context.OtherSchoolId,ep=(kind,s=school)=>`/api/school-links/${s}/${kind}`;
 await expect(await admin.request(ep('guardians')),401,'Anonymous links denied');await admin.login('awn.admin');assert.equal((await admin.data('/api/academic/qa-context')).database,context.Database);
 const today=(await admin.data(ep('guardians'))).today,day=n=>{const d=new Date(today+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
 const student=(await expect(await admin.send(`/api/people/${school}/students`,{givenName:'Links Student',familyName:'QA',number:'L-ST',status:'active'}),201,'Create student')).data.id;
 async function identity(role,profile,number){const username='awn.links.qa.'+crypto.randomUUID().replaceAll('-','');await expect(await admin.send('/api/admin/users',{name:'Links '+role,username,role,scope:'school:'+school}),201,'Create '+role);const candidate=(await admin.data(`/api/people/${school}/${profile}/accounts?search=${username}`)).records.find(r=>r.username===username);const input={givenName:'Links '+role,familyName:'QA',accountId:candidate.id,personRevision:candidate.personRevision,...(number?{number,status:'active'}:{})};return{id:(await expect(await admin.send(`/api/people/${school}/${profile}`,input),201,'Create '+profile)).data.id,username,accountId:candidate.id};}
 const parent=await identity('parent','guardians'),secondParent=await identity('parent','guardians'),teacher=await identity('teacher','employees','L-EMP');
 const get=async(kind,id)=>(await admin.data(ep(kind)+'?limit=200')).records.find(r=>r.id===id);
 const gBody={studentId:student,guardianId:parent.id,relationshipCode:'father',isPrimaryContact:true,canViewAttendance:true,canViewGrades:true,canViewFinance:false,validFrom:day(-2),validTo:null,status:'active',note:'QA authorization'};
 const inputG=row=>Object.fromEntries(Object.entries(row).filter(([k])=>['studentId','guardianId','relationshipCode','isPrimaryContact','canViewAttendance','canViewGrades','canViewFinance','validFrom','validTo','status','revision'].includes(k)));
 const patchG=async(row,changes={},code=200)=>expect(await admin.send(ep('guardians')+'/'+row.id,{...inputG(row),note:'QA permission change',...changes},'PATCH'),code,'Update guardian');
 await expect(await admin.send(ep('guardians'),{...gBody,canViewFinance:undefined}),400,'Explicit permissions required');
 await expect(await admin.send(ep('guardians'),{...gBody,actorUserId:crypto.randomUUID()}),400,'No actor injection');
 await expect(await admin.send(ep('guardians'),{...gBody,validTo:day(-3)}),400,'Invalid guardian dates');
 await expect(await admin.send(ep('guardians'),{...gBody,note:' '}),400,'Reason required');
 await expect(await admin.send(ep('guardians',other),gBody),400,'Cross-school student');
 const foreignStudent=(await admin.data(`/api/people/${other}/students?limit=200`)).records[0];await expect(await admin.send(ep('guardians'),{...gBody,studentId:foreignStudent.id}),400,'Foreign student ID');
 await expect(await admin.request(ep('guardians'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(gBody)}),400,'Guardian CSRF');
 const guardianLink=(await expect(await admin.send(ep('guardians'),gBody),201,'Guardian link')).data.id;
 await expect(await admin.send(ep('guardians'),gBody),409,'Duplicate period');
 await expect(await admin.send(ep('guardians'),{...gBody,guardianId:secondParent.id}),409,'Single primary contact for overlapping interval');
 const second=(await expect(await admin.send(ep('guardians'),{...gBody,guardianId:secondParent.id,isPrimaryContact:false,canViewGrades:false}),201,'Secondary contact')).data.id;
 let link=await get('guardians',guardianLink);assert.equal(Buffer.from(link.revision,'base64').length,32);cases++;
 await patchG(link,{guardianId:secondParent.id},409);await patchG(link,{revision:'stale'},409);
 const p=client();await p.login(parent.username);let mine=await p.data('/api/family/children');assert.equal(mine.records.length,1);assert.equal(mine.records[0].id,student);assert(mine.records[0].canViewGrades&&!mine.records[0].canViewFinance);cases++;
 await expect(await p.request(`/api/family/children/${student}/grades`),200,'Grades allowed');await expect(await p.request(`/api/family/children/${student}/finance`),404,'Finance denied by relationship');
 await expect(await p.request(`/api/family/children/${foreignStudent.id}/grades`),404,'Unrelated child denied');await expect(await p.request(ep('guardians')),403,'Parent cannot enumerate admin links');
 await patchG(link,{canViewFinance:true});await patchG(link,{relationshipCode:'stale'},409);link=await get('guardians',guardianLink);await expect(await p.request(`/api/family/children/${student}/finance`),200,'Permission update immediate');
 const race=await Promise.all([admin.send(ep('guardians')+'/'+link.id,{...inputG(link),note:'A',relationshipCode:'A'},'PATCH'),admin.send(ep('guardians')+'/'+link.id,{...inputG(link),note:'B',relationshipCode:'B'},'PATCH')]);assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);cases++;
 link=await get('guardians',guardianLink);await patchG(link,{validFrom:day(1)});assert.equal((await p.data('/api/family/children')).total,0);cases++;
 await patchG(await get('guardians',guardianLink),{validFrom:day(-2),validTo:day(-1)});assert.equal((await p.data('/api/family/children')).total,0);cases++;
 await patchG(await get('guardians',guardianLink),{validTo:null});
 const fixture=(action,username)=>require('node:child_process').execFileSync('powershell',['-NoProfile','-File',path.join(__dirname,'fixtures.ps1'),'-Action',action,'-Username',username],{stdio:'pipe'});
 fixture('DenyGrades',parent.username);await expect(await p.request(`/api/family/children/${student}/grades`),403,'SQL permission deny overrides link');assert.equal((await p.data('/api/family/children')).records[0].canViewGrades,false);cases++;
 fixture('Suspend',parent.username);assert.equal((await p.data('/api/family/children')).total,0);cases++;fixture('Restore',parent.username);
 await patchG(await get('guardians',guardianLink),{status:'revoked',validTo:today});assert.equal((await p.data('/api/family/children')).total,0);cases++;
 await patchG(await get('guardians',guardianLink),{status:'active',validTo:null},409);await p.logout();
 await patchG(await get('guardians',second),{status:'expired',validTo:today});
 // Concurrent new relationships serialize on the student, including primary-contact selection.
 const primaryRace=await Promise.all([admin.send(ep('guardians'),{...gBody,validFrom:today}),admin.send(ep('guardians'),{...gBody,guardianId:secondParent.id,validFrom:today})]);assert.deepEqual(primaryRace.map(r=>r.status).sort(),[201,409]);cases++;
 const academic=async(kind,input)=>(await expect(await admin.send(`/api/academic/${school}/${kind}`,input),201,'Academic '+kind)).data.id;
 const year=await academic('years',{code:'L-Y',name:'Links year',startDate:'2060-09-01',endDate:'2061-08-31',status:'planned'}),stage=await academic('stages',{code:'L-ST',name:'Links stage',sortOrder:1,status:'active'});
 const grade=await academic('grades',{code:'L-G',name:'Links grade',stageId:stage,sortOrder:1,status:'active'}),section=await academic('classes',{code:'L-C',name:'Links class',yearId:year,gradeId:grade,capacity:30,status:'active'});
 const term=await academic('terms',{code:'L-T',name:'Links term',yearId:year,startDate:'2060-09-01',endDate:'2061-01-31',sequenceNo:1,status:'planned'}),subject=await academic('subjects',{code:'L-S',name:'Links subject',stageId:stage,status:'active'});
 const stage2=await academic('stages',{code:'L-ST2',name:'Other stage',sortOrder:2,status:'active'}),subject2=await academic('subjects',{code:'L-S2',name:'Wrong stage subject',stageId:stage2,status:'active'});
 const tBody={employeeId:teacher.id,yearId:year,termId:term,classId:section,subjectId:subject,status:'active',note:'QA assignment'};
 await expect(await admin.send(ep('teaching'),{...tBody,employeeId:crypto.randomUUID()}),400,'Missing employee');await expect(await admin.send(ep('teaching'),{...tBody,subjectId:subject2}),400,'Subject stage mismatch');
 await expect(await admin.send(ep('teaching'),{...tBody,termId:crypto.randomUUID()}),400,'Wrong term');await expect(await admin.send(ep('teaching',other),tBody),400,'Foreign assignment references');
 const teaching=(await expect(await admin.send(ep('teaching'),tBody),201,'Teaching assignment')).data.id;
 const inputT=row=>Object.fromEntries(Object.entries(row).filter(([k])=>['employeeId','yearId','termId','classId','subjectId','status','revision'].includes(k)));
 const patchT=async(row,changes={},code=200)=>expect(await admin.send(ep('teaching')+'/'+row.id,{...inputT(row),note:'QA state change',...changes},'PATCH'),code,'Update teaching');
 await expect(await admin.send(ep('teaching'),tBody),409,'Logical duplicate assignment');let assignment=await get('teaching',teaching);
 await patchT(assignment,{subjectId:subject2},409);await patchT(assignment,{revision:'stale'},409);
 const t=client();await t.login(teacher.username);assert((await t.data('/api/teaching/mine')).records.some(r=>r.id===teaching));cases++;
 await expect(await t.request('/api/family/children'),403,'Teacher cannot use parent endpoint');await expect(await t.request(ep('teaching')),403,'Teacher cannot enumerate admin assignments');
 await patchT(assignment,{status:'inactive'});assert(!(await t.data('/api/teaching/mine')).records.some(r=>r.id===teaching));cases++;
 await patchT(await get('teaching',teaching),{status:'active'});assignment=await get('teaching',teaching);
 const tr=await Promise.all([admin.send(ep('teaching')+'/'+teaching,{...inputT(assignment),status:'inactive',note:'A'},'PATCH'),admin.send(ep('teaching')+'/'+teaching,{...inputT(assignment),status:'ended',note:'B'},'PATCH')]);assert.deepEqual(tr.map(r=>r.status).sort(),[200,409]);cases++;
 await patchT(await get('teaching',teaching),{status:'active'});await t.logout();
 const qaName='awn.links.qa.'+crypto.randomUUID().replaceAll('-','');await expect(await admin.send('/api/admin/users',{name:'Links scope',username:qaName,role:'admin',scope:'school:'+school,departments:['admissions','setup']}),201,'Scoped manager');
 const scoped=client();await scoped.login(qaName);await expect(await scoped.request(ep('guardians',other)),404,'Cross-school links denied');await expect(await scoped.request(ep('guardians')),200,'Own-school links');
 fixture('DenyManage',qaName);await expect(await scoped.send(ep('guardians'),gBody),403,'Explicit manage deny');assert.equal((await scoped.data(ep('teaching'))).canManage,false);cases++;
 fixture('DenyRead',qaName);await expect(await scoped.request(ep('teaching')),403,'Explicit read deny');await scoped.logout();
 const audit=await admin.data('/api/admin/audit');assert(audit.some(r=>r.targetId===guardianLink&&r.action==='links.guardians.revoked'));assert(audit.some(r=>r.targetId===teaching&&r.action==='links.teaching.update'));cases++;
 await expect(await admin.request(ep('teaching')+'?limit=201'),400,'Page bounds');assert.equal((await admin.data(ep('guardians')+'?search=NO-SUCH-LINK')).total,0);cases++;
 fs.writeFileSync(path.join(awnReportRoot, 'artifacts/links-api-context.json'),JSON.stringify({parent,secondParent,teacher,student,year,term,section,subject,teaching},null,2));
 fs.writeFileSync(path.join(awnReportRoot, 'artifacts/links-api-qa-result.json'),JSON.stringify({verifiedAt:new Date().toISOString(),database:context.Database,cases,result:'PASS'},null,2));await admin.logout();console.log('PASS '+cases+' school links API checks: guardian scope/periods/rights/revocation, self access and SQL denies, teaching references, concurrency and audit.');
})().catch(error=>{console.error(error.stack);process.exitCode=1});
