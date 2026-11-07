'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM,VirtualConsole}=require('jsdom');
const root=path.resolve('awn-mvc/wwwroot');
(async()=>{
  for(const role of ['teacher','principal','supervisor','student','parent','admin']) {
    const errors=[];const vc=new VirtualConsole();vc.on('jsdomError',error=>errors.push(error.message));vc.on('error',(...args)=>errors.push(args.join(' ')));
    let source=await (await fetch((process.env.MVC_URL || "http://localhost:5063")+`/${role}-dashboard.html`)).text();
    // Inline local classic scripts for a deterministic, offline page smoke test.
    // Native modules are evaluated below after their common dependencies exist.
    source=source.replace(/<script\b([^>]*?)src="([^"]+)"([^>]*)><\/script>/g,(_,before,url,after)=>{
      if(/^https?:/.test(url))return '';
      const file=path.resolve(root,url.split('?')[0]);
      assert(file.startsWith(root+path.sep)&&fs.existsSync(file),'Missing dependency '+url);
      if((before+after).includes('type="module"'))return '';
      const code=fs.readFileSync(file,'utf8').replace(/<\/script/gi,'<\\/script');
      return '<script>'+((before+after).includes('defer')?'document.addEventListener("DOMContentLoaded",()=>{'+code+'});':code)+'</script>';
    });
    const dom=new JSDOM(source,{url:`http://localhost/${role}-dashboard.html`,runScripts:'dangerously',virtualConsole:vc,pretendToBeVisual:true,beforeParse(w){
      w.Headers=Headers;w.tailwind={};w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
      w.localStorage.setItem('awn_session',JSON.stringify({username:role,role,name:'حساب الاختبار'}));
      w.fetch=async url=>{if(String(url).includes('/api/auth/me'))return {ok:true,status:200,json:async()=>({user:{username:role,role,name:'حساب الاختبار',isActive:true}})};return {ok:true,status:200,json:async()=>JSON.parse(fs.readFileSync(path.join(root,new URL(url,'http://localhost/').pathname),'utf8'))};};
      w.scrollTo=()=>{};
    }});
    await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error(role+': load timeout')),5000);dom.window.addEventListener('load',()=>{clearTimeout(timer);resolve();},{once:true});});
    const w=dom.window;await w.AwnSession.ready;
    if(role==='admin'){
      w.eval(fs.readFileSync('awn-mvc/wwwroot/js/services/admin-service.js','utf8'));
      const script=fs.readFileSync('awn-mvc/wwwroot/js/features/admin-dashboard.js','utf8').replace(/^import .*;\r?\n/gm,'');
      await w.eval('(async()=>{'+script+'})()');
    }
    await new Promise(resolve=>setTimeout(resolve,50));
    assert.equal(errors.length,0,role+': '+errors.join('\n'));
    assert.equal(w.document.documentElement.dataset.authState,'ready',role+': session ready');
    assert.equal(w.document.querySelectorAll('[data-app-sidebar] .brand-symbol').length,1,role+': shared logo rendered');
    assert.equal(w.document.querySelectorAll('[data-app-header] [data-shell-search]').length,1,role+': shared header rendered');
    assert.equal(w.document.querySelectorAll('aside [aria-current="page"]').length,1,role+': one active page');
    if (role === 'teacher') assert(w.document.getElementById('teacherCalendar'), 'Teacher calendar survives assignment workspace changes');
    if(role==='parent'){
      assert.equal(w.document.querySelectorAll('[data-family-child] option').length,2,'Parent family switcher initialized');
      for(const view of ['fees','transport','appointments']){w.document.querySelector(`[data-path="view-${view}"]`).click();assert(!w.document.getElementById('view-'+view).classList.contains('hidden'),'Parent '+view+' navigation works');assert(w.document.getElementById('parentQuickActions').classList.contains('hidden'),'Floating actions must not cover parent workflows');}
    }
    if(role==='student')assert(!source.includes('services/family-operations-service.js'),'Student does not load financial service');
    assert(w.document.getElementById('gradebook-workspace'), role + ': gradebook workspace mounted');
    if (role === 'admin') {
      w.document.querySelector('[data-view="grade-reopening"]').click();
      assert.equal(w.document.getElementById('view-grade-reopening').hidden, false, 'Admin reopening navigation works');
      w.document.querySelector('[data-view="grading-policies"]').click();
      assert.equal(w.document.getElementById('view-grading-policies').hidden, false, 'Grading policy navigation works');
      assert(w.document.querySelector('[data-policy-form]'), 'Grading policy editor initialized');
    }
    for (const entry of w.AwnRoles.definitions[role].navigation) {
      const selector=role==='admin'?'[data-app-sidebar] [data-view="'+entry.id+'"]':'[data-app-sidebar] [data-path="'+entry.id+'"]';
      const button=w.document.querySelector(selector);assert(button,role+': missing navigation '+entry.id);
      button.click();await new Promise(resolve=>setTimeout(resolve,35));
      const panel=role==='admin'?w.document.querySelector('[data-panel="'+entry.id+'"]'):w.document.getElementById(entry.id);
      assert(panel,role+': missing target '+entry.id);
      assert(!panel.hidden&&!panel.classList.contains('hidden'),role+': target still hidden '+entry.id);
    }
    assert.equal(errors.length,0,role+': navigation errors: '+errors.join(' / '));
    console.log('PASS '+role+': '+w.AwnRoles.definitions[role].navigation.length+' internal navigation targets');
    console.log('PASS full page '+role+': scripts, initialization, session, shell and initial feature rendering');
    dom.window.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
