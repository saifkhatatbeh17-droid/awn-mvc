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
      for(const view of ['fees','transport','appointments']){w.document.querySelector(`[data-path="view-${view}"]`).click();assert(!w.document.getElementById('view-'+view).classList.contains('hidden'),'Parent '+view+' navigation works');assert(!w.document.getElementById('parentQuickActions'),'The floating quick actions were removed (2026-12-02) and must not come back over parent workflows');}
    }
    if(role==='student')assert(!source.includes('services/family-operations-service.js'),'Student does not load financial service');
    assert(w.document.getElementById('gradebook-workspace'), role + ': gradebook workspace mounted');
    if (role === 'admin') {
      // Grading policies are part of the school set-up, run by the admissions and registration department (migration 072).
      assert(w.document.querySelector('a[href*="dept=admissions"][href*="view=grading-policies"]'), 'Admin reaches grading policies through the admissions department');
      assert(w.document.getElementById('view-grading-policies'), 'Grading policy panel remains available');
    }
    console.log('PASS full page '+role+': scripts, initialization, session, shell and initial feature rendering');
    dom.window.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
