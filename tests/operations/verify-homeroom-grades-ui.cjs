const assert=require('node:assert/strict'),fs=require('node:fs'),{JSDOM}=require('jsdom');
const tick=async()=>{for(let i=0;i<10;i++)await new Promise(setImmediate);};
(async()=>{const dom=new JSDOM('<div id="host"></div>',{url:'http://localhost',runScripts:'outside-only'}),w=dom.window,host=w.document.getElementById('host');w.AwnUtils={escapeHtml:v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')};let calls=[],fail=false,confirmed=true,approved=false;w.confirm=()=>confirmed;
const rows=()=>['s1','s2'].flatMap((s,i)=>[{studentId:s,studentName:i?'ليان':'<script>أحمد</script>',studentNumber:i+1,bookId:'b1',revision:7,status:'submitted',subjectName:'رياضيات',month1:0,month1Maximum:20,month2:18,month2Maximum:20,participation:9,participationMaximum:10,finalScore:85,maximumScore:100,complete:true,mapped:true,homeroomReviewedAt:approved?'2026-11-05':null,homeroomReviewerName:approved?'مربي الصف':null},{studentId:s,studentName:i?'ليان':'أحمد',bookId:'b2',revision:3,status:'submitted',subjectName:'عربية',month1:null,month2:18,participation:9,finalScore:null,maximumScore:100,complete:false,mapped:true}] );
w.AwnHttp={data:async(url,opts)=>{if(opts){calls.push({url,body:opts.body});if(fail)throw Error('فشل الحفظ');approved=true;return{approved:1,notifications:1};}return{terms:[{id:'t1',name:'الأول'},{id:'t2',name:'الثاني'}],termId:url.includes('t2')?'t2':'t1',rows:rows()};}};
w.eval(fs.readFileSync('awn-mvc/wwwroot/js/features/homeroom-marks.js','utf8'));await w.AwnHomeroomMarks.mount(host,{id:'h1',role:'teacher'});
assert(host.textContent.includes('الشهر الأول'));assert(host.textContent.includes('الشهر الثاني'));assert(host.textContent.includes('المشاركة'));assert(host.textContent.includes('النهائية للفصل'));assert.equal(host.querySelectorAll('tbody tr').length,4);assert.equal(host.querySelectorAll('script').length,0);assert(host.textContent.includes('غير مسجلة'));assert.equal(host.querySelector('tbody .hm-number').textContent.trim(),'0 / 20');assert.equal(host.querySelector('.hm-final bdi').textContent.trim(),'85 / 100');
const search=host.querySelector('[data-hm-search]');search.value='ليان';search.dispatchEvent(new w.Event('input',{bubbles:true}));assert.equal(host.querySelectorAll('tbody tr:not([hidden])').length,2);
confirmed=false;host.querySelector('[data-hm-approve]').click();await tick();assert.equal(calls.length,0);confirmed=true;fail=true;host.querySelector('[data-hm-note]').value='ملاحظة محفوظة';host.querySelector('[data-hm-approve]').click();await tick();assert.equal(calls.length,1);assert.deepEqual(JSON.parse(JSON.stringify(calls[0].body.books.map(x=>[x.id,x.revision]))),[['b1',7]],'Only complete ready books are approved with exact revisions');assert.equal(host.querySelector('[data-hm-note]').value,'ملاحظة محفوظة');assert(!host.querySelector('[data-hm-approve]').disabled);assert(host.textContent.includes('فشل الحفظ'));
fail=false;host.querySelector('[data-hm-approve]').click();await tick();assert(host.textContent.includes('تم اعتماد 1 كشوف'));assert(host.querySelector('[data-hm-approve]').disabled);assert(host.textContent.includes('مربي الصف: مربي الصف'));
const ret=host.querySelector('[data-hm-return="b2"]');ret.click();await tick();assert(host.textContent.includes('اكتب سبب إعادة الكشف'));host.querySelector('[data-hm-note]').value='أكمل علامة الشهر الأول';ret.click();await tick();assert.equal(calls.at(-1).body.bookId,'b2');assert.equal(calls.at(-1).body.note,'أكمل علامة الشهر الأول');assert.equal(calls.at(-1).body.revision,3);
const descriptiveHost=w.document.createElement('div');
w.document.body.append(descriptiveHost);
w.AwnHttp.data=async()=>({termId:'t1',terms:[{id:'t1',name:'الأول'}],rows:[{
  ...rows()[0], assessmentMode:'descriptive', mapped:false, homeroomReviewedAt:null,
  descriptiveMarks:JSON.stringify([{name:'<script>القراءة</script>',level:'متقن'}]),
}]});
await w.AwnHomeroomMarks.mount(descriptiveHost,{id:'h1',role:'teacher'});
assert(descriptiveHost.textContent.includes('التقييم الوصفي'));
assert(descriptiveHost.textContent.includes('<script>القراءة</script>: متقن'));
assert.equal(descriptiveHost.querySelectorAll('script').length,0);
assert(!descriptiveHost.querySelector('[data-hm-approve]').disabled);
console.log('PASS term mark UI: explicit columns and zero/missing states, final emphasis, scoped batch revision, incomplete exclusion, cancellation, failed-save preservation, notification feedback and return note');w.close();})().catch(e=>{console.error(e);process.exitCode=1;});

