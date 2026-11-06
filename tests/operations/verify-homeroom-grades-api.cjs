const assert=require('node:assert/strict'),fs=require('node:fs');
const base=process.env.AWN_ROLE_QA_URL,password=process.env.AWN_VISUAL_QA_PASSWORD,context=JSON.parse(fs.readFileSync(process.env.AWN_TEACHER_QA_CONTEXT,'utf8').replace(/^\uFEFF/,''));
assert.equal(base,'http://localhost:5077');assert(/^Awn_AcademicQA_/.test(context.Database));assert(password);
let checks=0;async function expect(p,status=200){const r=await p,b=await r.text();assert.equal(r.status,status,b);checks++;return b?JSON.parse(b).data:null;}
function client(){const jar=new Map();let token='';return{async request(path,options={}){const r=await fetch(base+path,{...options,headers:{Cookie:[...jar].map(([k,v])=>`${k}=${v}`).join('; '),...options.headers}});for(const c of r.headers.getSetCookie()){const [k,...v]=c.split(';')[0].split('=');jar.set(k,v.join('='));}token=r.headers.get('X-XSRF-TOKEN')||token;return r;},write(path,body,method='POST'){return this.request(path,{method,headers:{'Content-Type':'application/json','X-XSRF-TOKEN':token},body:JSON.stringify(body)});},async login(username){token=(await(await this.request('/index.html')).text()).match(/name="awn-csrf-token" content="([^"]+)"/)[1];await expect(this.write('/api/auth/login',{username,password}));}};}


(async()=>{
 const teacher=client(),other=client(),principal=client(),supervisor=client(),parent=client(),admin=client(),anonymous=client();
 await admin.login('awn.admin');assert.equal((await expect(admin.request('/api/academic/qa-context'))).database,context.Database);checks++;
 await teacher.login(process.env.AWN_QA_TEACHER_USER);await other.login('teacher');await principal.login('principal');await supervisor.login('supervisor');await parent.login('parent');
 const school='84e4dbdd-6d3c-4e4c-aac6-2b113d955f66',h=(await expect(teacher.request('/api/homeroom'))).assignments.find(x=>x.classId==='85467df6-1b8f-42b5-9628-55baaff4215a'),base='/api/homeroom/'+h.id+'/grades',books='/api/grading/'+school+'/books/',math='f0410000-0000-4000-8000-000000000011',arabic='f0410000-0000-4000-8000-000000000012';
 const book=(id,c=teacher)=>expect(c.request(books+id));
 const act=async(c,id,action,status=200)=>{const b=await book(id,id===math?teacher:other);return expect(c.write(books+id+'/decision',{action,revision:b.item.revision,note:'QA homeroom '+action}),status);};
 const marks=()=>expect(teacher.request(base));
 for(const [id,owner] of [[math,teacher],[arabic,other]]){
  let current=await book(id,owner);
  if(current.item.status==='reviewed'){await act(principal,id,'return');current=await book(id,owner);}
  if(current.item.status==='approved'){await act(principal,id,'publish');current=await book(id,owner);}
  if(current.item.status==='locked'){if(!current.reopenRequests.some(x=>x.status==='submitted'))await act(owner,id,'request-reopen');await act(principal,id,'approve-reopen');current=await book(id,owner);}
  if(current.item.status==='submitted'&&current.homeroomApproval){await expect(teacher.write(base+'/return',{bookId:id,revision:current.item.revision,note:'Reset isolated QA review fixture'}));current=await book(id,owner);}
  if(['draft','returned'].includes(current.item.status))await act(owner,id,'submit');
 }
 let d=await marks();assert.equal(d.rows.length,16);assert.equal(d.rows.find(x=>x.bookId===math).month1,17);assert.equal(d.rows.find(x=>x.bookId===math).finalExam,41);assert.equal(d.rows.find(x=>x.bookId===math).finalExamMaximum,50);checks+=2;assert.equal(d.rows.find(x=>x.bookId===math).finalScore,85);assert.equal(d.rows.find(x=>x.bookId===arabic).finalScore,92);assert(d.rows.every(x=>x.complete));checks+=5;
 assert((await book(math)).components.some(x=>x.registrySlot==='participation'));checks++;
 await expect(anonymous.request(base),401);await expect(parent.request(base),403);await expect(other.request(base),404);await expect(supervisor.request(base),403);await expect(teacher.request(base+'?termId=00000000-0000-4000-8000-000000000000'),400);await expect(teacher.request(base+'?studentId=00000000-0000-4000-8000-000000000000'),404);
 const selected=(await expect(teacher.request(base+'?studentId=57e26e2b-fbbc-4b0f-8394-e76493bde98f')));assert.equal(selected.rows.length,2);checks++;
 const payload=()=>({termId:d.termId,books:[...new Map(d.rows.map(x=>[x.bookId,{id:x.bookId,revision:x.revision}])).values()],note:'تم تدقيق الشهرين والمشاركة والعلامة النهائية لكل الطلاب'});
 await act(supervisor,math,'review',409);await act(principal,math,'approve',409);
 await expect(principal.write(base+'/approve',payload()),403);await expect(supervisor.write(base+'/approve',payload()),403);await expect(other.write(base+'/approve',payload()),404);
 await expect(teacher.write(base+'/approve',{...payload(),books:[{id:math,revision:999}]}),409);
 await expect(teacher.write(base+'/approve',{...payload(),books:[{id:math,revision:2},{id:math,revision:2}]}),400);
 const scopeUrl='/api/workflows/supervision-scopes?schoolId='+school;const scopes=await expect(principal.request(scopeUrl));
 if(!scopes.records.some(x=>x.employeeId==='f2324c47-4580-4828-b251-45e90fd73435'&&x.subjectId==='8c419aa1-0d1f-46c6-a7fe-0fea302fdd50'&&x.status==='active')){
  await expect(teacher.write(base+'/approve',payload()),409);d=await marks();assert(d.rows.every(x=>!x.homeroomReviewedAt),'Missing supervisor rolls back the entire batch');checks++;
  await expect(principal.write(scopeUrl,{supervisorId:'c93ba3b5-819c-4f66-9c07-b8f2cabde6b3',employeeId:'f2324c47-4580-4828-b251-45e90fd73435',subjectId:'8c419aa1-0d1f-46c6-a7fe-0fea302fdd50',validFrom:'2026-01-01',validTo:null,note:'QA homeroom 041 cross-subject review fixture'}),201);
 }
 const notifications='/api/integrations/'+school+'/notifications';const before=(await expect(supervisor.request(notifications))).records.length;
 const approved=await expect(teacher.write(base+'/approve',payload()));assert.equal(approved.approved,2);assert(approved.notifications>=2);checks+=2;
 d=await marks();assert(d.rows.every(x=>x.homeroomReviewedAt&&x.homeroomReviewerName));checks++;
 const after=(await expect(supervisor.request(notifications))).records;assert(after.length>=before+2);assert(after.some(x=>x.title.includes('مربي الصف')));checks+=2;
 await expect(teacher.write(base+'/approve',payload()),409);
 const principalBefore=(await expect(principal.request(notifications))).records.length;
 await act(supervisor,math,'review');assert((await expect(principal.request(notifications))).records.length>principalBefore);checks++;
 await act(principal,math,'approve');
 await act(principal,math,'return');await act(teacher,math,'submit');d=await marks();assert(d.rows.filter(x=>x.bookId===math).every(x=>!x.homeroomReviewedAt));checks++;
 const corrected=d.rows.find(x=>x.bookId===math);await expect(teacher.write(base+'/approve',{termId:d.termId,books:[{id:math,revision:corrected.revision}],note:'إعادة تدقيق بعد إرجاع المدير قبل النشر'}));await act(supervisor,math,'review');await act(principal,math,'approve');await act(principal,math,'publish');let published=await book(math);assert.equal(published.item.status,'locked');checks++;
 const result=(await expect(teacher.request('/api/grading/'+school+'/results?studentId=57e26e2b-fbbc-4b0f-8394-e76493bde98f'))).records;assert(result.some(x=>x.subjectName==='الرياضيات'&&x.score===85));checks++;
 // Returning a reviewed submission invalidates its homeroom approval and hides unsubmitted marks.
 let ar=await book(arabic,other);await expect(teacher.write(base+'/return',{bookId:arabic,revision:ar.item.revision,note:'أعد تدقيق الشهر الأول'}));
 d=await marks();assert(d.rows.filter(x=>x.bookId===arabic).every(x=>x.month1===null&&!x.homeroomReviewedAt));checks++;
 ar=await book(arabic,other);const component=ar.components.find(x=>x.registrySlot==='month1'),enrollment=ar.roster[0].id;
 await expect(other.write(books+arabic+'/marks',{revision:ar.item.revision,cells:[{enrollmentId:enrollment,componentId:component.id,score:null,level:null,feedback:null}]},'PUT'));
 await act(other,arabic,'submit',409);
 ar=await book(arabic,other);await expect(other.write(books+arabic+'/marks',{revision:ar.item.revision,cells:[{enrollmentId:enrollment,componentId:component.id,score:19,level:null,feedback:null}]},'PUT'));await act(other,arabic,'submit');
 d=await marks();assert(d.rows.filter(x=>x.bookId===arabic).every(x=>!x.homeroomReviewedAt));checks++;await act(supervisor,arabic,'review',409);
 // A published book is reopened through the existing authorised workflow, then must start with homeroom again.
 await act(teacher,math,'request-reopen');await act(principal,math,'approve-reopen');await act(teacher,math,'submit');d=await marks();assert(d.rows.every(x=>!x.homeroomReviewedAt));checks++;await act(supervisor,math,'review',409);
 console.log('PASS '+checks+' term grade HTTP checks: monthly/final totals, scope, mandatory sequence, atomic supervisor handoff, real notifications, duplicate/stale denials, missing mark, return and reopen invalidation');
})().catch(e=>{console.error(e);process.exitCode=1;});
