// Focused regression tests against actual router/sidebar source, without a server.
// node navigation-guard-tests.cjs [C:/Users/user/Desktop/awn-mvc]
// The router function and its real child/hash listeners are extracted to avoid
// booting imports, session APIs or unrelated business modules. Guards are spies.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createRequire}=require('node:module');
const root=path.resolve(process.argv[2]||process.env.AWN_PROJECT_ROOT||path.resolve(__dirname,'../..'));
const {JSDOM}=createRequire(path.join(root,'package.json'))('jsdom');
const read=name=>fs.readFileSync(path.join(root,'awn-mvc/wwwroot/js',name),'utf8');
const router=read('features/sql-role-dashboard.js');
function between(text,start,end){const a=text.indexOf(start),b=text.indexOf(end,a);assert(a>=0&&b>a,'Source extraction anchor missing: '+start);return text.slice(a,b);}
const navigate=between(router,'async function navigate(', 'document.addEventListener("click", async (event) =>');
const childListener=between(router,'main.querySelector("[data-sql-child]")?.addEventListener(', 'window.addEventListener("hashchange"');
const hashListener=between(router,'window.addEventListener("hashchange"', 'document.documentElement.dataset.sqlDashboard');
const providers=['AwnGrading','AwnLearning','AwnAssessment','AwnSchoolWorkflows','AwnFinance','AwnUnsavedDrafts'];
const settle=async()=>{for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r));};

function fixture({deny=null,initial='view-assessment',sidebar=false,mobile=false,operations=false,role='parent'}={}){
 const dom=new JSDOM(`<!doctype html><body><aside id="sidebar" class="awn-sidebar" data-app-sidebar><button data-awn-sidebar-close>Close</button><nav><a href="#${initial}" data-path="${initial}" aria-current="page">Current</a><a href="#view-dashboard" data-path="view-dashboard">Dashboard</a></nav></aside><div id="sidebar-overlay" class="hidden"></div><div><header><button data-awn-sidebar-toggle>Menu</button></header><main class="sql-role-dashboard" data-sql-role="parent"><h1 data-sql-page-title>Current title</h1><p data-sql-page-description></p><select data-sql-child><option value="child-A" selected>A</option><option value="child-B">B</option></select><p data-sql-child-status></p><section id="${initial}" data-sql-panel><form><input value="draft retained"></form></section><section id="view-dashboard" data-sql-panel hidden></section><section id="view-calendar" data-sql-panel hidden></section><section id="view-schedule" data-sql-panel hidden></section><section id="view-leave-requests" data-sql-panel hidden></section></main></div></body>`,{url:'https://example.test/parent-dashboard.html#'+initial,runScripts:'outside-only'});
 const w=dom.window,calls=[],frames=[];
 w.__calls=calls;
 w.HTMLElement.prototype.scrollIntoView=function(){};
 w.AwnSession={current:()=>({})};w.AWN_CONFIG={demoMode:false};
 w.matchMedia=()=>({matches:mobile,addEventListener(){},removeEventListener(){}});
 w.requestAnimationFrame=fn=>{frames.push(fn);return frames.length;};
 w.AwnSidebar={close(){calls.push('sidebar:close');}};
 w.AwnUI={enhance(){}};
 w.AwnScheduleView={selectChild(id){calls.push('schedule:'+id);}};
 for(const name of providers)w[name]={
  canLeave(){calls.push('check:'+name);return name!==deny;},
  commitLeave(){calls.push('commit:'+name);},
  confirmLeave(){throw Error('Router must not call committing confirmLeave during guard checks');}
 };
 w.eval(`let view=${JSON.stringify(initial)}, selectedChild='child-A', generation=0;
 const role=${JSON.stringify(role)},scheduleId=role==='teacher'?'view-schedule':'view-calendar',user={schoolId:'school-1'},definition={label:'Parent'};
 const main=document.querySelector('main');
 const descriptors=new Map([${JSON.stringify(initial)},'view-dashboard','view-calendar','view-schedule','view-leave-requests'].map(id=>[id,{label:id}]));
 const panel=id=>document.getElementById(id),card=(title,body)=>'<section>'+body+'</section>',esc=String;
 const principalDescriptions={},supervisorDescriptions={},parentDescriptions={},studentDescriptions={},navigationGroups=[];
 const renderContent=async id=>{window.__calls.push('render:'+id);return '<p>Loaded</p>';};
 const loadChildren=async()=>{};
 ${navigate}
 ${childListener}
 ${hashListener}
 window.__navigate=navigate;
 window.__state=()=>({view,selectedChild,generation});`);
 if(operations){
  const nav=w.document.querySelector('aside nav');nav.setAttribute('data-ops-navigation','');
  for(const anchor of [...nav.querySelectorAll('[data-path]')]){
   const button=w.document.createElement('button');button.type='button';button.className='admin-nav__item';button.dataset.view=anchor.dataset.path;button.textContent=anchor.textContent;
   if(anchor.hasAttribute('aria-current'))button.setAttribute('aria-current',anchor.getAttribute('aria-current'));
   anchor.replaceWith(button);
  }
  w.document.querySelector('main').removeAttribute('data-sql-role');
 }
 if(sidebar){w.eval(read('components/sidebar.js'));calls.length=0;}
 return {dom,w,calls,flushFrames:()=>{while(frames.length)frames.shift()();},close:()=>dom.window.close()};
}

async function hashCancellation(provider){
 const f=fixture({deny:provider,initial:provider==='AwnSchoolWorkflows'?'view-plans':'view-assessment'});
 try{
  const old=f.w.__state().view,form=f.w.document.querySelector('#'+old+' form');
  f.w.history.replaceState(null,'','#view-dashboard');
  f.w.dispatchEvent(new f.w.HashChangeEvent('hashchange'));
  await settle();
  assert.equal(f.w.__state().view,old,'cancelled hash navigation keeps current view');
  assert.equal(f.w.location.hash,'#'+old,'cancel restores current hash');
  assert.equal(f.w.document.getElementById(old).hidden,false);
  assert.equal(f.w.document.querySelector('#'+old+' form'),form,'preserve draft DOM identity');
  assert.equal(f.w.document.querySelector('input').value,'draft retained');
  assert(!f.calls.some(c=>c.startsWith('commit:')),'no provider may commit when a later guard refuses');
  assert(!f.calls.some(c=>c.startsWith('render:')),'cancel must not render replacement content');
 }finally{f.close();}
}

async function childCancellation(){
 const f=fixture({deny:'AwnFinance',initial:'view-grades'});
 try{
  const select=f.w.document.querySelector('[data-sql-child]');select.value='child-B';
  select.dispatchEvent(new f.w.Event('change',{bubbles:true}));await settle();
  assert.equal(f.w.__state().selectedChild,'child-A','context changes only after guard approval');
  assert.equal(select.value,'child-A','cancel rolls back visible child selector');
  assert.equal(f.w.__state().view,'view-grades');
  assert.equal(f.w.location.hash,'#view-grades');
  assert(!f.calls.some(c=>c.startsWith('commit:')));
 }finally{f.close();}
}

async function allChecksPrecedeCommits(){
 for(const deny of ['AwnFinance','AwnUnsavedDrafts']){
  const f=fixture({deny});try{
   assert.equal(await f.w.__navigate('view-dashboard'),false,'refusal returns false');
   assert(f.calls.includes('check:'+deny),'guard was consulted');
   assert(!f.calls.some(c=>c.startsWith('commit:')),'commit cannot happen before every guard succeeds');
  }finally{f.close();}
 }
 const f=fixture();try{
  assert.equal(await f.w.__navigate('view-dashboard',true,'child-B'),true,'successful navigation returns true');
  const checks=f.calls.map((c,i)=>c.startsWith('check:')?i:-1).filter(i=>i>=0);
  const commits=f.calls.map((c,i)=>c.startsWith('commit:')?i:-1).filter(i=>i>=0);
  for(const p of providers){assert(f.calls.includes('check:'+p),p+' checked');assert(f.calls.includes('commit:'+p),p+' committed');}
  assert(Math.min(...commits)>Math.max(...checks),'all checks precede first commit');
  assert.equal(f.w.__state().selectedChild,'child-B');
  assert.equal(f.w.__state().view,'view-dashboard');
 }finally{f.close();}
}

async function sidebarCancelledClick(){
 const f=fixture({deny:'AwnUnsavedDrafts',initial:'view-grades',sidebar:true,mobile:true});
 try{
  f.w.AwnSidebar.open();f.calls.length=0;
  const previous=f.w.document.querySelector('[data-path="view-grades"]'),next=f.w.document.querySelector('[data-path="view-dashboard"]');
  f.w.document.addEventListener('click',e=>{const a=e.target.closest('[data-path]');if(a){e.preventDefault();f.w.__navigate(a.dataset.path);}});
  next.click();await settle();f.flushFrames();
  assert.equal(previous.getAttribute('aria-current'),'page','cancel keeps accepted current item');
  assert.notEqual(next.getAttribute('aria-current'),'page','rejected item never becomes current');
  assert(f.w.document.querySelector('aside').classList.contains('is-open'),'managed router owns closing; cancelled transition keeps drawer open');
 }finally{f.close();}
}

async function operationsSidebarWaitsForRouterCommit(){
 const f=fixture({initial:'overview',sidebar:true,mobile:true,operations:true});
 try{
  f.w.AwnSidebar.open();
  const previous=f.w.document.querySelector('[data-ops-navigation] [data-view="overview"]');
  const next=f.w.document.querySelector('[data-ops-navigation] [data-view="view-dashboard"]');
  const aside=f.w.document.querySelector('aside');
  // Simulate an Operations router refusing its guard: it does not commit attrs.
  f.w.document.addEventListener('click',e=>{if(e.target.closest('[data-ops-navigation] [data-view]'))e.preventDefault();});
  next.click();await settle();f.flushFrames();await settle();
  assert.equal(previous.getAttribute('aria-current'),'page','rejected Operations transition preserves current item');
  assert.notEqual(next.getAttribute('aria-current'),'page');
  assert(aside.classList.contains('is-open'),'rejected Operations click leaves drawer open');
  // Now simulate show() accepting a later transition and committing aria-current.
  // No click handler should need to guess whether asynchronous guards succeeded.
  previous.setAttribute('aria-current','false');
  next.setAttribute('aria-current','page');
  await settle();f.flushFrames();await settle();
  assert.equal(next.getAttribute('aria-current'),'page');
  assert(!aside.classList.contains('is-open'),'Operations router aria-current commit closes drawer after observer microtask');
  assert.equal(f.w.document.querySelector('[data-awn-sidebar-toggle]').getAttribute('aria-expanded'),'false');
 }finally{f.close();}
}

(async()=>{
 const teacher=fixture({role:'teacher'});
 try{await teacher.w.__navigate('view-cover-assignments',false);assert.equal(teacher.w.__state().view,'view-schedule');assert.equal(teacher.w.location.hash,'#view-schedule');console.log('PASS retired teacher cover route opens the timetable');}finally{teacher.close();}
 const teaching=fixture({role:'teacher'});
 try{await teaching.w.__navigate('view-teaching',false);assert.equal(teaching.w.__state().view,'view-schedule');assert.equal(teaching.w.location.hash,'#view-schedule');console.log('PASS retired teaching section opens the timetable');}finally{teaching.close();}
 const balances=fixture({role:'teacher'});
 try{await balances.w.__navigate('view-leave-balances',false);assert.equal(balances.w.__state().view,'view-leave-requests');assert.equal(balances.w.location.hash,'#view-leave-requests');console.log('PASS retired teacher balance route opens leave requests');}finally{balances.close();}
 for(const role of ['teacher','student']){const resources=fixture({role});
 try{await resources.w.__navigate('view-resources',false);assert.equal(resources.w.__state().view,'view-dashboard');assert.equal(resources.w.location.hash,'#view-dashboard');console.log('PASS removed '+role+' resources route opens home');}finally{resources.close();}}
 await hashCancellation('AwnAssessment');console.log('PASS assessment hash cancel preserves draft/hash');
 await hashCancellation('AwnSchoolWorkflows');console.log('PASS workflow hash cancel preserves draft/hash');
 await childCancellation();console.log('PASS child cancel rolls back context and selector');
 await allChecksPrecedeCommits();console.log('PASS all guard checks precede commit, including finance/generic refusal');
 await sidebarCancelledClick();console.log('PASS sidebar rejected click preserves current item and drawer');
 await operationsSidebarWaitsForRouterCommit();console.log('PASS Operations cancellation keeps drawer open; committed aria-current closes it');
})().catch(e=>{console.error(e);process.exitCode=1;});
