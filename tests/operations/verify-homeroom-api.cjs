const assert=require('node:assert/strict'),fs=require('node:fs');
const base=process.env.AWN_ROLE_QA_URL,password=process.env.AWN_VISUAL_QA_PASSWORD,context=JSON.parse(fs.readFileSync(process.env.AWN_TEACHER_QA_CONTEXT,'utf8').replace(/^\uFEFF/,''));
assert.equal(base,'http://localhost:5077');assert(/^Awn_AcademicQA_/.test(context.Database));assert(password);
let checks=0;async function expect(p,status=200){const r=await p,b=await r.text();assert.equal(r.status,status,b);checks++;return b?JSON.parse(b).data:null;}
function client(){const jar=new Map();let token='';return{async request(path,options={}){const r=await fetch(base+path,{...options,headers:{Cookie:[...jar].map(([k,v])=>`${k}=${v}`).join('; '),...options.headers}});for(const c of r.headers.getSetCookie()){const [k,...v]=c.split(';')[0].split('=');jar.set(k,v.join('='));}token=r.headers.get('X-XSRF-TOKEN')||token;return r;},write(path,body,method='POST'){return this.request(path,{method,headers:{'Content-Type':'application/json','X-XSRF-TOKEN':token},body:JSON.stringify(body)});},async login(username){token=(await(await this.request('/index.html')).text()).match(/name="awn-csrf-token" content="([^"]+)"/)[1];await expect(this.write('/api/auth/login',{username,password}));}};}

// Requires the isolated visual QA fixture, including Arabic taught by another teacher.
(async()=>{
 const teacher=client(),principal=client(),other=client(),parent=client(),admin=client(),anonymous=client();
 await expect(anonymous.request('/api/homeroom'),401);
 await admin.login('awn.admin');const actual=await expect(admin.request('/api/academic/qa-context'));assert.equal(actual.database,context.Database);checks++;
 await teacher.login(process.env.AWN_QA_TEACHER_USER);await principal.login('principal');await other.login('teacher');await parent.login('parent');
 await expect(parent.request('/api/homeroom'),403);await expect(admin.request('/api/homeroom'),403);
 const opts=await expect(teacher.request('/api/homeroom'));assert(opts.assignments.length);checks++;
 const assignment=opts.assignments.find(x=>x.classId==='85467df6-1b8f-42b5-9628-55baaff4215a');assert(assignment);checks++;
 const url='/api/homeroom/'+assignment.id+'/registry';
 const list=await expect(teacher.request(url));assert.equal(list.students.length,8);checks++;
 await expect(other.request(url),404);await expect(parent.request(url),403);await expect(teacher.request(url+'?studentId=00000000-0000-4000-8000-000000000000'),404);
 await expect(teacher.request(url+'?from=2026-01-01'),400);await expect(teacher.request(url+'?from=2026-11-07&to=2026-11-01'),400);await expect(teacher.request(url+'?limit=201'),400);
 const detail=await expect(teacher.request(url+'?studentId=57e26e2b-fbbc-4b0f-8394-e76493bde98f'));
 await expect(teacher.request('/api/grading/84e4dbdd-6d3c-4e4c-aac6-2b113d955f66/books/f0400000-0000-4000-8000-000000000003'),404);
 assert(detail.attendance.some(x=>x.subjectName==='اللغة العربية'&&x.status==='late'),'Other subject attendance must be visible');checks++;
 assert(detail.grades.some(x=>x.subjectName==='اللغة العربية'&&x.score===92),'Other subject marks must be visible');checks++;
 assert.equal(detail.grades.filter(x=>x.subjectName==='الرياضيات').length,1,'Latest published grade per teaching assignment');checks++;
 assert(detail.grades.find(x=>x.subjectName==='اللغة العربية').details.includes('التقييم الكلي'));checks++;
 const filtered=await expect(teacher.request(url+'?studentId=57e26e2b-fbbc-4b0f-8394-e76493bde98f&from=2026-11-01&to=2026-11-30'));
 assert(!filtered.attendance.some(x=>x.subjectName==='اللغة العربية'),'Attendance respects date range');assert(filtered.grades.some(x=>x.subjectName==='اللغة العربية'),'Grades remain for the whole year');checks+=2;
 await expect(teacher.write('/api/homeroom',{classSectionId:assignment.classId,employeeId:assignment.employeeId}),403);
 await expect(principal.write('/api/homeroom',{classSectionId:assignment.classId,employeeId:assignment.employeeId}),409);
 await expect(principal.write('/api/homeroom',{classSectionId:assignment.classId,employeeId:'00000000-0000-4000-8000-000000000000'}),400);
 const second=await expect(principal.write('/api/homeroom',{classSectionId:'6564f2be-8b62-4a73-beda-e656904e9b03',employeeId:'f2324c47-4580-4828-b251-45e90fd73435'}));
 try{
  const otherOptions=await expect(other.request('/api/homeroom'));assert(otherOptions.assignments.some(x=>x.id===second.id));checks++;
  await expect(teacher.request('/api/homeroom/'+second.id+'/registry'),404); // Math teaching of this section does not grant homeroom access.
  await expect(other.request('/api/homeroom/'+second.id+'/registry'));
  await expect(teacher.write('/api/homeroom/'+second.id+'/end',{revision:'AAAA'}),403);
  await expect(principal.write('/api/homeroom/'+second.id+'/end',{revision:'AAAA'}),409);
 }finally{const fresh=await expect(principal.request('/api/homeroom'));const row=fresh.assignments.find(x=>x.id===second.id);if(row)await expect(principal.write('/api/homeroom/'+row.id+'/end',{revision:row.revision}));}
 await expect(other.request('/api/homeroom/'+second.id+'/registry'),404);
 console.log('PASS '+checks+' homeroom HTTP checks: assignment, cross-subject attendance/grades, scope denials, dates, latest publication and revocation');
})().catch(e=>{console.error(e);process.exitCode=1;});
