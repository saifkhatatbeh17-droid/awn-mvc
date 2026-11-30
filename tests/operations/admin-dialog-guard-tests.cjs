// Actual Admin dialog functions/listeners, isolated from app boot/imports.
// node admin-dialog-guard-tests.cjs [C:/Users/user/Desktop/awn-mvc]
// No server, fetch, build or SQL. API calls are controlled deferred promises.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createRequire}=require('node:module');
const root=path.resolve(process.argv[2]||process.env.AWN_PROJECT_ROOT||path.resolve(__dirname,'../..'));
const {JSDOM}=createRequire(path.join(root,'package.json'))('jsdom');
const src=fs.readFileSync(path.join(root,'awn-mvc/wwwroot/js/features/admin-dashboard.js'),'utf8');
function section(start,end){const a=src.indexOf(start),b=src.indexOf(end,a);assert(a>=0&&b>a,'Changed source anchors: '+start);return src.slice(a,b);}
// Balanced scanner skips strings/comments so Arabic copy and object literals
// cannot prematurely terminate the extracted function. No source substitutions.
function sourceFunction(name){
 const hit=new RegExp('(?:async\\s+)?function\\s+'+name+'\\s*\\(').exec(src);
 assert(hit,'Missing production function '+name);
 const start=hit.index,open=src.indexOf('{',start);let depth=0,quote=null,line=false,block=false;
 for(let i=open;i<src.length;i++){
  const c=src[i],n=src[i+1];
  if(line){if(c==='\n')line=false;continue;}
  if(block){if(c==='*'&&n==='/'){block=false;i++;}continue;}
  if(quote){if(c==='\\'){i++;continue;}if(c===quote)quote=null;continue;}
  if(c==='/'&&n==='/'){line=true;i++;continue;}
  if(c==='/'&&n==='*'){block=true;i++;continue;}
  if(c==='"'||c==="'"||c==='`'){quote=c;continue;}
  if(c==='{')depth++;
  if(c==='}'&&--depth===0)return src.slice(start,i+1);
 }
 throw Error('Unclosed function '+name);
}
const closeFn=sourceFunction('requestUserDialogClose'),openFn=sourceFunction('openUserDialog');
const submitAndDialogListeners=section('form.addEventListener("submit", async (event) =>','document.addEventListener("keydown", (event) =>');
const clickListener=section('document.addEventListener("click", async (event) =>','document.querySelector("[data-user-search]").addEventListener');
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};};
const settle=async()=>{for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r));};
const user=id=>({id,name:'User '+id,username:'account_'+id,role:'teacher',organization:'School',scope:'school:1',revision:'rev-'+id,grantId:'grant-'+id});

function fixture({optionsPending=false}={}){
 const dom=new JSDOM(`<!doctype html><body><p data-admin-error></p><p data-admin-status></p><div id="admin-sidebar"></div><button data-add-user>Add</button><dialog data-user-dialog><form data-user-form><h2 data-dialog-title></h2><p data-dialog-notice></p><p data-form-error hidden></p><input name="name"><input name="username"><select name="role"><option value="teacher">Teacher</option></select><input name="organization"><select name="scope"></select><fieldset data-departments hidden><div data-department-options></div></fieldset><input name="revision" type="hidden"><input name="grantId" type="hidden"><input name="originallyDisabled" disabled value="unchanged"><button type="button" data-dialog-close>Cancel</button><button type="submit" data-save-user>Save</button></form></dialog></body>`,{url:'https://example.test/admin-dashboard.html',runScripts:'outside-only'});
 const w=dom.window,save=deferred(),options=deferred(),events=[],requests=[];
 const dialog=w.document.querySelector('dialog'),form=dialog.querySelector('form');
 form.reportValidity=()=>true;
 // JSDOM lacks full native dialog behavior. These shims only implement lifecycle;
 // source event listeners remain real, and Escape's default is simulated below.
 dialog.showModal=function(){this.open=true;events.push('show');};
 dialog.close=function(){events.push('close');this.open=false;this.dispatchEvent(new w.Event('close'));};
 w.AWN_CONFIG={demoMode:false};
 w.AwnUtils={unwrap:x=>x?.data??x};
 w.AwnUnsavedDrafts={
  confirmLeave(scope){assert.equal(scope,form,'only the user form is guarded');events.push('confirm');return w.__allowDiscard;},
  markClean(scope){assert.equal(scope,form,'only saved user form marked clean');events.push('clean');w.__draftDirty=false;}
 };
 w.__allowDiscard=false;w.__draftDirty=true;
 const accountOptions={canManage:true,scopes:[{value:'school:1',label:'School'}]};
 w.AwnHttp={data:async url=>{assert.equal(url,'/api/admin/users/options');events.push('options');return optionsPending?options.promise:accountOptions;}};
 w.__adminService={
  updateUser(id,values){requests.push({method:'update',id,values});return save.promise;},
  createUser(values){requests.push({method:'create',values});return save.promise;}
 };
 w.__events=events;
 w.eval(`let editingUserId=null,accountOptions=null,userDialogBusy=false,userDialogOpening=false;
 const connectedMode=true,dialog=document.querySelector('[data-user-dialog]'),form=document.querySelector('[data-user-form]'),status=document.querySelector('[data-admin-status]'),adminService=window.__adminService;
 const session={id:'admin-1',username:'admin'},users=[];
 const escapeHtml=String,showError=message=>{document.querySelector('[data-admin-error]').textContent=message;};
 const refreshUsers=async()=>{window.__events.push('refresh');};
 const setView=()=>{},renderUsers=()=>{},exportUsers=()=>{},exportAudit=()=>{},closeSidebar=()=>{},openSidebar=()=>{};
 ${closeFn}\n${openFn}\n${clickListener}\n${submitAndDialogListeners}
 window.__open=openUserDialog;window.__requestClose=requestUserDialogClose;
 window.__state=()=>({editingUserId,userDialogBusy,userDialogOpening});`);
 return{dom,w,form,dialog,save,options,events,requests,accountOptions,
  submit(){form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));},
  escape(){const e=new w.Event('cancel',{cancelable:true});dialog.dispatchEvent(e);if(!e.defaultPrevented)dialog.close();return e;},
  close(){dom.window.close();}
 };
}

async function pendingSaveProtectsEditor(){
 const f=fixture();try{
  await f.w.__open(user('one'));f.form.elements.name.value='Draft one';
  f.submit();await settle();
  assert.equal(f.w.__state().userDialogBusy,true);
  assert([...f.form.elements].every(c=>c.disabled),'every form control disabled during save');
  assert.equal(f.requests.length,1);assert.equal(f.requests[0].id,'one');assert.equal(f.requests[0].values.name,'Draft one','payload captured before controls disabled');
  const confirms=f.events.filter(x=>x==='confirm').length;
  assert.equal(f.w.__requestClose(),false,'busy close helper refuses');
  f.form.querySelector('[data-dialog-close]').click();
  f.dialog.dispatchEvent(new f.w.MouseEvent('click',{bubbles:true}));
  assert(f.escape().defaultPrevented,'Escape prevented while saving');
  await f.w.__open(user('two'));
  assert.equal(f.w.__state().editingUserId,'one','busy open-other leaves original editor');
  assert.equal(f.form.elements.name.value,'Draft one');assert.equal(f.dialog.open,true);
  assert.equal(f.events.filter(x=>x==='confirm').length,confirms,'busy close never invokes discard prompt');
  f.save.resolve({success:true,data:{id:'one'}});await settle();
  assert.equal(f.dialog.open,false);assert.equal(f.w.__draftDirty,false);
  assert(f.events.indexOf('clean')>=0&&f.events.indexOf('clean')<f.events.indexOf('close'),'successful save marks clean before closing');
  assert.equal(f.w.__state().userDialogBusy,false);
 }finally{f.close();}
}

async function failedSaveRestoresOriginalDisabledAndDraft(){
 const f=fixture();try{
  await f.w.__open(user('one'));f.form.elements.name.value='Retain failed draft';
  const before=[...f.form.elements].map(c=>[c,c.disabled]);
  f.submit();await settle();f.save.reject(new Error('Save rejected by server'));await settle();
  assert.equal(f.dialog.open,true);assert.equal(f.w.__state().editingUserId,'one');
  assert.equal(f.w.__state().userDialogBusy,false);
  for(const [control,disabled]of before)assert.equal(control.disabled,disabled,'restore original disabled state for '+control.name);
  assert.equal(f.form.elements.name.value,'Retain failed draft');assert.equal(f.w.__draftDirty,true);
  assert(!f.events.includes('clean'),'failure must not mark draft clean');
  assert.equal(f.form.querySelector('[data-form-error]').hidden,false);
  assert.equal(f.w.__requestClose(),false,'dirty close cancellation respected');
  assert.equal(f.dialog.open,true);assert.equal(f.events.at(-1),'confirm');
 }finally{f.close();}
}

async function openingGuardPreventsConcurrentEditor(){
 const f=fixture({optionsPending:true});try{
  const first=f.w.__open(user('one'));await settle();
  assert.equal(f.w.__state().userDialogOpening,true);
  await f.w.__open(user('two'));
  assert.equal(f.w.__state().editingUserId,'one');assert.equal(f.events.filter(x=>x==='options').length,1,'one options request despite concurrent open');
  f.options.resolve(f.accountOptions);await first;
  assert.equal(f.w.__state().userDialogOpening,false);assert.equal(f.dialog.open,true);
  assert.equal(f.form.elements.username.value,'account_one');
 }finally{f.close();}
}

(async()=>{
 await pendingSaveProtectsEditor();console.log('PASS pending save freezes editor and blocks helper/backdrop/Escape/open-other');
 await failedSaveRestoresOriginalDisabledAndDraft();console.log('PASS failed save restores original disabled states and retains draft');
 await openingGuardPreventsConcurrentEditor();console.log('PASS pending options load cannot be replaced by concurrent editor open');
})().catch(error=>{console.error(error);process.exitCode=1;});
