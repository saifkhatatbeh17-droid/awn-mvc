// Actual communication module; first draft save succeeds, first publish fails.
// No server/network/SQL. node communication-publish-retry-test.cjs [project root]
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createRequire}=require('node:module');
const root=path.resolve(process.argv[2]||process.env.AWN_PROJECT_ROOT||path.resolve(__dirname,'../..'));
const {JSDOM}=createRequire(path.join(root,'package.json'))('jsdom');
const source=fs.readFileSync(path.join(root,'awn-mvc/wwwroot/js/features/communication-workspace.js'),'utf8');
const settle=async()=>{for(let i=0;i<6;i++)await new Promise(r=>setImmediate(r));};
(async()=>{
 const dom=new JSDOM('<main><div data-circulars-host></div></main>',{url:'https://example.test/operations-dashboard.html',runScripts:'outside-only'});
 try{
  const w=dom.window,writes=[];let publishCalls=0,newDrafts=0;
  w.AwnUtils={escapeHtml:value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))};
  w.AwnUI={notify(){}};w.confirm=()=>true;
  w.AwnHttp={
   async data(url){if(url==='/api/communication/school-1/circulars/audience-options')return{roles:[{id:7,code:'teacher',name:'المعلم'}]};assert.match(url,/^\/api\/communication\/school-1\/circulars\?/);return{records:[]};},
   async post(url,body){
    writes.push({url,body:{...body}});
    if(url==='/api/communication/school-1/circulars'){
     const allowed=['id','title','body','expiresOn','audiences','eventKind','eventStartsAt','eventEndsAt','eventLocation'];
     for(const key of Object.keys(body))assert(allowed.includes(key),'CircularInput rejects unknown field: '+key);
     assert.equal(body.audiences[0].audienceType,'all_school','UI uses the database canonical school audience');
     if(!body.id)newDrafts++;
     return{id:body.id||'saved-draft-'+newDrafts};
    }
    assert.match(url,/^\/api\/communication\/school-1\/circulars\/saved-draft-\d+\/publish$/);
    if(++publishCalls===1)throw Error('QA publish temporarily unavailable');
    return{id:'saved-draft-1',status:'published'};
   }
  };
  w.eval(source);const host=w.document.querySelector('[data-circulars-host]');
  await w.AwnCommunication.mountCirculars(host,{school:'school-1',role:'admin'});
  host.querySelector('[data-action-toggle-create]').click();
  const form=host.querySelector('[data-form-create-circular]');
  form.elements.title.value='Retry keeps the same draft';form.elements.body.value='QA circular body';
  const publish=form.querySelector('[data-submit-action="published"]');
  publish.click();await settle();
  assert.equal(newDrafts,1);assert.equal(publishCalls,1);
  assert.equal(host.querySelector('[data-form-create-circular]'),form,'partial failure keeps editor available');
  assert.equal(form.elements.title.value,'Retry keeps the same draft');
  assert(['warning','error'].includes(form.querySelector('[data-create-status]').dataset.kind),'partial publish failure is presented');
  assert.match(form.querySelector('[data-create-status]').textContent,/حُفظت.*تعذر|حفظ.*نشر/,'partial success is distinguished from total failure');
  assert.equal(publish.disabled,false,'retry available');
  form.elements.title.value='Edited before retry';
  publish.click();await settle();
  assert.equal(newDrafts,1,'retry must not create another id:null circular');
  assert.equal(publishCalls,2,'retry reaches publishing the original saved draft');
  const publishedIds=writes.filter(x=>x.url.endsWith('/publish')).map(x=>x.url.split('/').at(-2));
  assert.deepEqual(publishedIds,['saved-draft-1','saved-draft-1'],'both publish attempts target original draft');
  for(const update of writes.filter(x=>x.url.endsWith('/circulars')).slice(1))assert.equal(update.body.id,'saved-draft-1','optional re-save updates same draft');
  const lastSave=writes.filter(x=>x.url.endsWith('/circulars')).at(-1);
  assert.equal(lastSave.body.title,'Edited before retry','retry saves visible edits before publishing');
  console.log('PASS partial circular publish failure retries the same saved draft without duplication');
 }finally{dom.window.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
