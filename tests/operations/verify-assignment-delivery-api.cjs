const assert=require('node:assert/strict'),fs=require('node:fs');
const base=process.env.AWN_ROLE_QA_URL,password=process.env.AWN_VISUAL_QA_PASSWORD,context=JSON.parse(fs.readFileSync(process.env.AWN_TEACHER_QA_CONTEXT,'utf8').replace(/^\uFEFF/,''));
assert.equal(base,'http://localhost:5077');assert(/^Awn_AcademicQA_/.test(context.Database));assert(password);
let checks=0;async function expect(p,status=200){const r=await p,b=await r.text();assert.equal(r.status,status,b);checks++;return b?JSON.parse(b).data:null;}
function client(){const jar=new Map();let token='';return{async request(path,options={}){const r=await fetch(base+path,{...options,headers:{Cookie:[...jar].map(([k,v])=>`${k}=${v}`).join('; '),...options.headers}});for(const c of r.headers.getSetCookie()){const [k,...v]=c.split(';')[0].split('=');jar.set(k,v.join('='));}token=r.headers.get('X-XSRF-TOKEN')||token;return r;},upload(path,file,name){const body=new FormData();body.append('file',file,name);return this.request(path,{method:'POST',headers:{'X-XSRF-TOKEN':token},body});},write(path,body,method='POST'){return this.request(path,{method,headers:{'Content-Type':'application/json','X-XSRF-TOKEN':token},body:JSON.stringify(body)});},async login(username){token=(await(await this.request('/index.html')).text()).match(/name="awn-csrf-token" content="([^"]+)"/)[1];await expect(this.write('/api/auth/login',{username,password}));}};}


const {randomUUID}=require('node:crypto');
(async()=>{
 const teacher=client(),student=client(),parent=client(),unrelatedParent=client(),otherTeacher=client(),admin=client(),anonymous=client();
 await admin.login('awn.admin');assert.equal((await expect(admin.request('/api/academic/qa-context'))).database,context.Database);checks++;
 await teacher.login(process.env.AWN_QA_TEACHER_USER);await student.login('flow.qa.student.7f8c211e');await parent.login('flow.qa.parent.7f8c211e');await unrelatedParent.login('parent');await otherTeacher.login('teacher');
 const school='84e4dbdd-6d3c-4e4c-aac6-2b113d955f66',base='/api/learning/'+school,notify='/api/integrations/'+school+'/notifications',title='واجب تحقق الإرسال '+randomUUID().slice(0,8),id=randomUUID();
 const options=await expect(teacher.request(base+'/assignment-options'));assert(options.records.some(x=>x.id==='41d954b0-ed20-4c00-91a4-23cbc6d3d23d'));assert.equal(options.timeZone,'Asia/Amman');checks+=2;
 await expect(student.request(base+'/assignment-options'),403);await expect(parent.request(base+'/assignment-options'),403);await expect(anonymous.request(base+'/assignments'),401);
 const png=await expect(teacher.upload('/api/files?schoolId='+school,new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8WQAAAAASUVORK5CYII=','base64')],{type:'image/png'}),'assignment-example.png'),201);
 const txt=await expect(teacher.upload('/api/files?schoolId='+school,new Blob(['Assignment exercise: solve the questions.'],{type:'text/plain'}),'assignment-example.txt'),201);
 const body={id,teachingAssignmentId:'41d954b0-ed20-4c00-91a4-23cbc6d3d23d',title,instructions:'نص خاص للطالب <script>مرفقات وحل الأسئلة</script>',dueAt:'2026-11-12T00:00:00Z',dueAtLocal:'2026-11-12T17:30',maximumScore:10,allowLate:false,fileIds:[png.id,txt.id],revision:null};
 const before=(await expect(parent.request(notify))).records.length,otherBefore=(await expect(unrelatedParent.request(notify))).records.length;
 await expect(teacher.write(base+'/assignments',{...body,id:randomUUID(),dueAtLocal:'2026-02-30T12:00'}),400);
 const saved=await expect(teacher.write(base+'/assignments',body),201);assert(saved.revision);checks++;
 const draft=await expect(teacher.request(base+'/assignments/'+id));assert.equal(draft.files.length,2);assert.equal(draft.item.fileCount,2);assert.equal(draft.item.dueAt,'2026-11-12T14:30:00Z');assert.equal(draft.item.dueAtLocal,'2026-11-12T17:30:00');assert.equal(draft.timeZone,'Asia/Amman');checks+=5;
 await expect(student.request(base+'/assignments/'+id),404);await expect(parent.request(base+'/assignments/'+id),403);await expect(otherTeacher.request(base+'/assignments/'+id),404);await expect(student.request('/api/files/'+png.id+'?schoolId='+school),404);
 assert.equal((await expect(parent.request(notify))).records.length,before);checks++;
 const edited=await expect(teacher.write(base+'/assignments/'+id,{...body,title:title+' المعدل',revision:saved.revision},'PUT'));assert(edited.revision);checks++;
 await expect(teacher.write(base+'/assignments/'+id+'/decision',{action:'publish',revision:saved.revision}),409);
 const sent=await expect(teacher.write(base+'/assignments/'+id+'/decision',{action:'publish',revision:edited.revision}));assert(sent.guardianNotifications>=1);checks++;
 const received=await expect(student.request(base+'/assignments/'+id));assert.equal(received.files.length,2);assert.equal(received.item.allowLate,false);checks+=2;
 const image=await student.request('/api/files/'+png.id+'?schoolId='+school);assert.equal(image.status,200);assert(image.headers.get('content-type').startsWith('image/png'));assert((await image.arrayBuffer()).byteLength>0);checks+=3;
 await expect(parent.request('/api/files/'+png.id+'?schoolId='+school),404);
 const notifications=(await expect(parent.request(notify))).records;const homework=notifications.filter(x=>x.body.includes(title));assert.equal(homework.length,1);assert(homework[0].body.includes('الرياضيات'));assert(homework[0].body.includes('2026-11-12'));assert(homework[0].body.includes('17:30'));assert(!homework[0].body.includes('نص خاص'));assert(!homework[0].body.includes('/api/files'));checks+=6;
 assert.equal((await expect(unrelatedParent.request(notify))).records.length,otherBefore);checks++;
 const current=await expect(teacher.request(base+'/assignments/'+id));await expect(teacher.write(base+'/assignments/'+id+'/decision',{action:'publish',revision:current.item.revision}),409);
 assert.equal((await expect(parent.request(notify))).records.filter(x=>x.body.includes(title)).length,1);checks++;
 await expect(teacher.write(base+'/assignments/'+id,{...body,revision:current.item.revision},'PUT'),409);
 const filtered=await expect(teacher.request(base+'/assignments?status=published&q='+encodeURIComponent(title)));assert.equal(filtered.total,1);assert.equal(filtered.records[0].id,id);checks+=2;
 assert.equal((await expect(teacher.request(base+'/assignments?status=draft&q='+encodeURIComponent(title)))).total,0);checks++;
 await expect(teacher.request(base+'/assignments?status=invalid'),400);
 const anotherId=randomUUID(),bfile=await expect(teacher.upload('/api/files?schoolId='+school,new Blob(['Private class B assignment'],{type:'text/plain'}),'private-class-b.txt'),201);
 const second=await expect(teacher.write(base+'/assignments',{...body,id:anotherId,title:title+' لشعبة أخرى',teachingAssignmentId:'7d9b7ab2-c64c-4e35-a323-f820609488f3',fileIds:[bfile.id]}),201);
 await expect(teacher.write(base+'/assignments/'+anotherId+'/decision',{action:'publish',revision:second.revision}));await expect(student.request(base+'/assignments/'+anotherId),404);await expect(student.request('/api/files/'+bfile.id+'?schoolId='+school),404);
 assert.equal((await expect(parent.request(notify))).records.filter(x=>x.body.includes(title)).length,1);checks++;
 await expect(teacher.write(base+'/assignments/'+id+'/decision',{action:'close',revision:current.item.revision}));
 console.log('PASS '+checks+' assignment delivery HTTP checks: school-time deadline, draft/send, PNG and document access, target class only, guardian summary notification, no duplicate notice and server filters');
})().catch(e=>{console.error(e);process.exitCode=1;});
