// Actual clinic module + actual generic dirty tracker, isolated JSDOM, no network.
// node clinic-profile-regression-tests.cjs [C:/Users/user/Desktop/awn-mvc]
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createRequire}=require('node:module');
const root=path.resolve(process.argv[2]||process.env.AWN_PROJECT_ROOT||path.resolve(__dirname,'../..'));
const {JSDOM}=createRequire(path.join(root,'package.json'))('jsdom');
const source=file=>fs.readFileSync(path.join(root,'awn-mvc/wwwroot/js',file),'utf8');
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};};
const settle=async()=>{for(let i=0;i<6;i++)await new Promise(r=>setImmediate(r));};
const profile=id=>({studentId:id,emergencyContact:'Contact '+id,allergies:'Allergy '+id,chronicConditions:'Condition '+id,emergencyPlan:'Plan '+id});
const fieldIds=['prof-emg','prof-alg','prof-chr','prof-plan'];
async function fixture(){
 const dom=new JSDOM('<main><div data-clinic-host></div></main>',{url:'https://example.test/operations-dashboard.html',runScripts:'outside-only'});
 const w=dom.window,reads=[],posts=[],messages=[];
 w.AwnUtils={escapeHtml:value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))};
 w.confirm=()=>true;w.HTMLElement.prototype.scrollIntoView=function(){};w.matchMedia=()=>({matches:true});
 w.AwnUI={notify(host,message,kind){messages.push({message,kind});const p=w.document.createElement('p');p.setAttribute('role',kind==='error'?'alert':'status');p.textContent=message;host.append(p);}};
 w.eval(source('services/http-client.js')); // install real draft tracking only
 w.AwnHttp={
  async data(url){
   if(url==='/api/clinic/school-1/options')return{students:[{id:'A',name:'Student A',code:'A'},{id:'B',name:'Student B',code:'B'}]};
   if(url==='/api/clinic/school-1/encounters'||url==='/api/clinic/school-1/profiles')return{records:[]};
   const m=/\/profiles\/([AB])$/.exec(url);if(m){const request={id:m[1],...deferred()};reads.push(request);return request.promise;}
   throw Error('Unexpected GET '+url);
  },
  post(url,body){assert.equal(url,'/api/clinic/school-1/profiles');const request={url,body,...deferred()};posts.push(request);return request.promise;}
 };
 w.eval(source('features/clinic-workspace.js'));
 const host=w.document.querySelector('[data-clinic-host]');
 await w.AwnClinic.mountClinic(host,{school:'school-1',role:'clinic_staff'});await settle();
 host.querySelector('[data-cl-tab="profiles"]').click();await settle();
 host.querySelector('#cl-new-prof-btn').click();await settle();
 const form=host.querySelector('#cl-new-prof-form');assert(form,'Profile form mounted');
 return{dom,w,host,form,reads,posts,messages,
  student:()=>host.querySelector('#prof-std'),field:id=>host.querySelector('#'+id),
  async select(id){const s=host.querySelector('#prof-std');s.value=id;s.dispatchEvent(new w.Event('change',{bubbles:true}));await settle();return reads.at(-1);},
  submit(){form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));},
  close(){dom.window.close();}
 };
}
async function loadA(f){const request=await f.select('A');request.resolve({profile:profile('A')});await settle();assert.equal(f.field('prof-alg').value,'Allergy A');}
function expectBlank(f){for(const id of fieldIds)assert.equal(f.field(id).value,'',id+' clears when selected student changes');}

async function changingStudentClearsAndEmptyDoesNotInherit(){
 const f=await fixture();try{
  await loadA(f);const b=await f.select('B');expectBlank(f);
  f.submit();await settle();assert.equal(f.posts.length,0,'submit during profile GET must not POST');
  b.resolve({profile:null});await settle();expectBlank(f);assert.equal(f.student().value,'B');
 }finally{f.close();}
}
async function staleResponsesCannotFillAnotherStudent(){
 const f=await fixture();try{
  const a=await f.select('A'),b=await f.select('B');
  assert.equal(b.id,'B','latest selection has its own request');
  b.resolve({profile:profile('B')});await settle();a.resolve({profile:profile('A')});await settle();
  assert.equal(f.student().value,'B');assert.equal(f.field('prof-emg').value,'Contact B');assert.equal(f.field('prof-alg').value,'Allergy B','late A response cannot overwrite B');
 }finally{f.close();}
}
async function failedGetShowsErrorAndBlocksSave(){
 const f=await fixture();try{
  const a=await f.select('A');a.reject(new Error('QA profile load failed'));await settle();
  assert(f.messages.some(m=>m.kind==='error')||f.host.querySelector('[role="alert"]')?.textContent.trim(),'GET failure must be shown');
  assert(f.form.querySelector('[data-prof-submit]').disabled,'save remains disabled until a selected student profile is loaded successfully');
  f.submit();await settle();assert.equal(f.posts.length,0,'failed GET must not allow overwriting existing medical data');
 }finally{f.close();}
}
async function dirtyStudentChangeCancellationKeepsOriginal(){
 const f=await fixture();try{
  await loadA(f);f.field('prof-alg').value='Unsaved edited allergy';f.field('prof-alg').dispatchEvent(new f.w.Event('input',{bubbles:true}));
  const count=f.reads.length;let prompts=0;f.w.confirm=()=>{prompts++;return false;};
  await f.select('B');
  assert.equal(prompts,1,'dirty student replacement asks once');assert.equal(f.student().value,'A','cancel restores student A');
  assert.equal(f.field('prof-alg').value,'Unsaved edited allergy');assert.equal(f.reads.length,count,'cancel does not start B request');
  assert(f.w.AwnUnsavedDrafts.hasDirty(f.form),'cancel preserves real generic dirty state');
 }finally{f.close();}
}
async function pendingPostFreezesEditorAndCancel(){
 const f=await fixture();try{
  await loadA(f);f.submit();await settle();assert.equal(f.posts.length,1);assert.equal(f.posts[0].body.studentId,'A');
  assert([...f.form.querySelectorAll('input,select,textarea')].every(el=>el.disabled),'all editing controls frozen during POST');
  f.host.querySelector('#cl-cancel-prof-btn').click();await settle();assert.equal(f.host.querySelector('#cl-new-prof-form'),f.form,'pending save cannot be cancelled out of DOM');
  f.submit();await settle();assert.equal(f.posts.length,1,'duplicate submit ignored during POST');
  f.posts[0].reject(new Error('QA save rejected'));await settle();assert.equal(f.host.querySelector('#cl-new-prof-form'),f.form);
  assert.equal(f.student().value,'A');assert.equal(f.field('prof-alg').value,'Allergy A');assert(!f.field('prof-alg').disabled,'failed POST restores editable draft');
 }finally{f.close();}
}
(async()=>{
 for(const test of [changingStudentClearsAndEmptyDoesNotInherit,staleResponsesCannotFillAnotherStudent,failedGetShowsErrorAndBlocksSave,dirtyStudentChangeCancellationKeepsOriginal,pendingPostFreezesEditorAndCancel]){
  await test();console.log('PASS '+test.name);
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
