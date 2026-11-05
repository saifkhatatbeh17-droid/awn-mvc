// Actual payroll module + generic draft tracker. No server/network/SQL.
// node payroll-filter-draft-regression-test.cjs [project root]
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createRequire}=require('node:module');
const root=path.resolve(process.argv[2]||process.env.AWN_PROJECT_ROOT||path.resolve(__dirname,'../..'));
const {JSDOM}=createRequire(path.join(root,'package.json'))('jsdom');
const source=file=>fs.readFileSync(path.join(root,'awn-mvc/wwwroot/js',file),'utf8');
const settle=async()=>{for(let i=0;i<6;i++)await new Promise(r=>setImmediate(r));};
(async()=>{
 const dom=new JSDOM('<main><div data-payroll-host></div></main>',{url:'https://example.test/operations-dashboard.html',runScripts:'outside-only'});
 try{
  const w=dom.window,reads=[];let allow=false,prompts=0;
  w.confirm=()=>{prompts++;return allow;};w.AwnUtils={escapeHtml:String};w.AwnUI={notify(){}};
  w.eval(source('services/http-client.js'));
  w.AwnHttp={
   async data(url,options){assert.equal(options?.method||'GET','GET','test must never submit payroll');assert.match(url,/^\/api\/payroll\/school-1\/runs\?limit=50(?:&status=\w+)?$/);reads.push(url);return{records:[]};},
   post(){throw Error('Unexpected business POST');}
  };
  w.eval(source('features/payroll-workspace.js'));const host=w.document.querySelector('[data-payroll-host]');
  await w.AwnPayroll.mountPayroll(host,{school:'school-1',role:'payroll_officer'});
  host.querySelector('[data-action-toggle-create]').click();
  const form=host.querySelector('[data-form-create-run]'),filter=host.querySelector('[data-filter-status]');
  const values={periodStart:'2026-11-01',periodEnd:'2026-11-30',runNo:'17',currencyCode:'JOD'};
  for(const [key,value]of Object.entries(values)){form.elements[key].value=value;form.elements[key].dispatchEvent(new w.Event('input',{bubbles:true}));}
  assert(w.AwnUnsavedDrafts.hasDirty(form));const count=reads.length;
  filter.value='draft';filter.dispatchEvent(new w.Event('change',{bubbles:true}));await settle();
  assert.equal(prompts,1,'filter replacement consults real draft guard');
  assert.equal(filter.value,'','cancel restores prior filter');assert.equal(reads.length,count,'cancel issues no GET/rebuild');
  assert.equal(host.querySelector('[data-form-create-run]'),form,'cancel retains same draft DOM');
  for(const [key,value]of Object.entries(values))assert.equal(form.elements[key].value,value,'cancel retains '+key);
  assert(w.AwnUnsavedDrafts.hasDirty(form),'cancel leaves draft dirty');
  allow=true;filter.value='calculated';filter.dispatchEvent(new w.Event('change',{bubbles:true}));await settle();
  assert.equal(prompts,2);assert.equal(reads.length,count+1,'confirmed replacement issues one GET');
  assert.match(reads.at(-1),/&status=calculated$/);assert.equal(host.querySelector('[data-filter-status]').value,'calculated');
  assert.notEqual(host.querySelector('[data-form-create-run]'),form,'confirmed replacement may rebuild form');
  console.log('PASS payroll filter cancel retains draft/filter without GET; confirm permits one filtered reload');
 }finally{dom.window.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
