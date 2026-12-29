const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require('jsdom');
const source=fs.readFileSync(path.resolve(__dirname,'../../awn-mvc/wwwroot/js/features/grading-workspace.js'),'utf8').replace(/^\uFEFF/,'');
const settle=async()=>{for(let i=0;i<12;i++)await new Promise(setImmediate);};
(async()=>{
 const dom=new JSDOM('<div id="host"></div>',{url:'http://localhost',runScripts:'outside-only'});
 try{
  const w=dom.window,host=w.document.querySelector('#host');let fail=true;
  const item=(id,termName,extra={})=>({id,enrollmentId:'e',subjectName:'مادة '+id,termName,yearName:'2026/2027',className:'الخامس أ',version:1,publishedAt:'2026-12-20T08:00:00Z',score:8,maximumScore:10,descriptiveResult:null,superseded:false,details:JSON.stringify({components:[{name:'<img src=x>',score:0,maximumScore:4,weight:40,feedback:'<script>1</script>'},{name:'القراءة',score:null,level:'متقن'}]}),...extra});
  let rows=[],certificates=[{id:'c',serial:'AWN-1',revokedAt:null}];
  w.AwnUtils={escapeHtml:v=>v.replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';'),dateTime:()=>'20/12/2026'};
  w.AwnHttp={data:async url=>{if(fail)throw Error('Network unavailable');return url.includes('?offset=')?{records:rows,total:rows.length}:{item:rows.find(r=>url.includes('/'+r.id+'/')),certificates};}};
  w.eval(source);
  const click=async q=>{host.querySelector(q).click();await settle();};
  await w.AwnGrading.mount(host,{school:'x',role:'student'});await settle();
  assert(host.querySelector('[role="alert"]').textContent.includes('Network'));
  fail=false;await click('[data-gr-action="list"]');
  assert(host.querySelector('.sa-empty [data-sql-go="view-assignments"]'),'The empty state says what to expect and where homework marks are');
  assert(!host.querySelector('[data-gr-action]'),'Nothing to page or refresh when empty');
  rows=[item('a','الفصل الثاني'),item('b','الفصل الأول'),item('c','الفصل الأول',{score:null,maximumScore:null,descriptiveResult:'متقدم'})];
  await w.AwnGrading.mount(host,{school:'x',role:'student'});await settle();
  assert.deepEqual([...host.querySelectorAll('.sa-group')].map(g=>g.querySelectorAll('.sa-row').length),[1,2],'Grouped by term');
  assert.deepEqual([...host.querySelectorAll('.gr-score')].map(n=>n.textContent),['8 / 10','8 / 10','متقدم']);
  await click('[data-gr-action="result"]');
  const text=host.textContent;assert(text.includes('0 / 4')&&text.includes('متقن'),'A zero is a real mark');
  assert.equal(host.querySelectorAll('img,script').length,0);assert.equal(host.querySelector('a').getAttribute('href'),'/certificates/x/c');
  await click('[data-gr-action="cancel"]');assert.equal(host.querySelectorAll('.sa-row').length,3);
  await w.AwnGrading.mount(host,{school:'x',role:'parent',student:'s'});await settle();
  assert(host.querySelector('[data-gr-action="tab"]')&&host.querySelector('[data-gr-action="result"]'),'The parent view is unchanged');
  console.log('PASS student results: first-load failure and retry, empty state, terms, numeric and descriptive marks, escaped breakdown, certificate link');
 }finally{dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
