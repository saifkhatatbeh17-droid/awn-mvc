const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=process.env.AWN_PROJECT_ROOT||path.resolve(__dirname,'../..');
const {JSDOM}=require(path.join(root,'node_modules/jsdom'));
(async()=>{
 const dom=new JSDOM('<button id="trigger">Action</button><main><form><input value="Retained draft"></form><div id="feedback"></div></main>',{url:'http://localhost',runScripts:'outside-only'});
 try{
  const w=dom.window;w.AwnRoles={can:()=>true};
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(value){this.returnValue=value;this.open=false;this.dispatchEvent(new w.Event('close'));};
  w.eval(fs.readFileSync(path.join(root,'awn-mvc/wwwroot/js/components/ui.js'),'utf8'));
  const trigger=w.document.querySelector('#trigger');trigger.focus();
  await w.AwnUI.notify(w.document.querySelector('main'),'<img src=x onerror=alert(1)>','error');
  assert(w.document.querySelector('form input'));assert.equal(w.document.querySelector('form input').value,'Retained draft');
  assert(!w.document.querySelector('img'));assert.equal(w.document.querySelector('[data-awn-feedback]').getAttribute('role'),'alert');assert.equal(w.document.activeElement,trigger);
  await w.AwnUI.notify('Section not found','info');assert(w.document.querySelector('[data-awn-toast-stack]'));assert(!w.document.querySelector('dialog'));
  // A success or warning outlives the section re-rendering right after it.
  const section=w.document.querySelector('#feedback');
  await w.AwnUI.notify(section,'Saved','success');section.innerHTML='';
  const saved=[...w.document.querySelectorAll('[data-awn-toast-stack] [data-awn-feedback]')].find(n=>n.textContent.includes('Saved'));
  assert(saved);assert.equal(saved.dataset.kind,'success');assert.equal(saved.getAttribute('role'),'status');
  await w.AwnUI.notify(section,'Left out','warning');section.innerHTML='';
  assert.equal(w.document.querySelector('[data-awn-toast-stack] [data-awn-feedback]').dataset.kind,'warning');
  const cancelled=w.AwnUI.confirm({title:'Danger',body:'<script>unsafe</script>',danger:true});
  let modal=w.document.querySelector('dialog');assert(!modal.querySelector('script'));assert.equal(w.document.activeElement.textContent,'إلغاء');
  modal.querySelector('button[type="button"]').click();assert.equal(await cancelled,false);assert.equal(w.document.activeElement,trigger);
  const confirmed=w.AwnUI.confirm({title:'Confirm',body:'Continue',confirmLabel:'Save'});modal=w.document.querySelector('dialog');
  assert.equal(w.document.activeElement.textContent,'Save');modal.querySelector('form').dispatchEvent(new w.Event('submit',{cancelable:true,bubbles:true}));assert.equal(await confirmed,true);assert.equal(w.document.activeElement,trigger);
  const escaped=w.AwnUI.confirm({title:'Escape'});modal=w.document.querySelector('dialog');modal.dispatchEvent(new w.Event('cancel',{cancelable:true}));modal.close();assert.equal(await escaped,false);
  const legacy=w.AwnUI.dialog({title:'Legacy',text:'Preserved API',showCancelButton:true});modal=w.document.querySelector('dialog');modal.querySelector('form').dispatchEvent(new w.Event('submit',{cancelable:true,bubbles:true}));assert.equal((await legacy).isConfirmed,true);
  console.log('PASS shared feedback: inline draft preservation, safe text, nonblocking legacy notify, cancel/focus, confirm/focus, Escape and legacy dialog');
 }finally{dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
