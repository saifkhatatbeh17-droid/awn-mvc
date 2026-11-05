const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=process.env.AWN_PROJECT_ROOT||path.resolve(__dirname,'../..');
const {JSDOM}=require(path.join(root,'node_modules/jsdom'));
(async()=>{
 const dom=new JSDOM('<form id="a"><input></form><form id="b"><input></form>',{url:'http://localhost:5067',runScripts:'outside-only'});
 try{
  const w=dom.window;w.AWN_CONFIG={apiBaseUrl:''};w.AWN_CONFIG.apiBaseUrl='http://localhost:5067';w.AwnUtils={};w.Headers=Headers;w.AbortController=AbortController;
  let status=200;w.fetch=async()=>({ok:status===200,status,headers:new Headers(),json:async()=>({success:status===200,data:{},message:'Conflict'})});
  w.eval(fs.readFileSync(process.argv[2]||path.join(root,'awn-mvc/wwwroot/js/services/http-client.js'),'utf8'));
  const a=w.document.querySelector('#a'),b=w.document.querySelector('#b');
  for(const f of [a,b]){f.querySelector('input').value='Draft';f.querySelector('input').dispatchEvent(new w.Event('input',{bubbles:true}));}
  await w.AwnHttp.post('/api/unrelated-notification',{});
  assert(w.AwnUnsavedDrafts.hasDirty(a)&&w.AwnUnsavedDrafts.hasDirty(b),'An unrelated successful request must not discard draft protection');
  status=409;await assert.rejects(w.AwnHttp.post('/api/save',{}));assert(w.AwnUnsavedDrafts.hasDirty(a));
  w.AwnUnsavedDrafts.markClean(a);assert(!w.AwnUnsavedDrafts.hasDirty(a)&&w.AwnUnsavedDrafts.hasDirty(b));
  w.confirm=()=>false;assert.equal(w.AwnUnsavedDrafts.confirmLeave(b),false);assert(w.AwnUnsavedDrafts.hasDirty(b));
  w.confirm=()=>true;assert(w.AwnUnsavedDrafts.canLeave());assert(w.AwnUnsavedDrafts.hasDirty(b),'Permission to navigate must not clear a draft before server success');
  w.AwnUnsavedDrafts.commitLeave();assert(!w.AwnUnsavedDrafts.hasDirty(b));
  const login=w.document.createElement('form');login.dataset.authForm='';login.innerHTML='<input name="username">';w.document.body.append(login);
  login.querySelector('input').value='user';login.querySelector('input').dispatchEvent(new w.Event('input',{bubbles:true}));
  assert(!w.AwnUnsavedDrafts.hasDirty(login),'Login credentials are not an unsaved business draft');
  const unload=new w.Event('beforeunload',{cancelable:true});w.dispatchEvent(unload);assert(!unload.defaultPrevented,'Successful login navigation must not be blocked');
  console.log('PASS request, form draft and login isolation: 6 scenarios');
 }finally{dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
