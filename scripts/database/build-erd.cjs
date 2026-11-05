const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'../..');
const out=path.join(root,'database','docs','erd');

const raw=fs.readFileSync(path.join(root,'database','catalog','erd-metadata.json'),'utf8').replace(/^\uFEFF/,'').trim();
const data=JSON.parse(raw);
const ids=new Set(data.tables.map(t=>t.schema+'.'+t.name));
if(!ids.size||ids.size!==data.tables.length||!data.foreignKeys.length)throw Error('Invalid or empty live catalog');
const count={tables:ids.size,columns:data.tables.reduce((n,t)=>n+t.columns.length,0),foreignKeys:data.foreignKeys.length,schemas:new Set(data.tables.map(t=>t.schema)).size};
const baseline=JSON.parse(fs.readFileSync(path.join(root,'database/catalog/schema-baseline.json'),'utf8'));
const catalogHash=require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(root,'database/catalog/erd-metadata.json'))).digest('hex');
if(baseline.catalogSha256!==catalogHash||baseline.tables!==count.tables||baseline.columns!==count.columns||baseline.foreignKeys!==count.foreignKeys)throw Error('Catalog differs from reviewed schema baseline');
const snapshot={migrations:baseline.migrationVersion,verifiedAt:baseline.verifiedAt};
const latest=String(snapshot.migrations).padStart(3,'0');
const extractedAt=snapshot.verifiedAt;
for(const f of data.foreignKeys){if(!ids.has(f.child)||!ids.has(f.parent)||!f.columns.length)throw Error('Invalid catalog edge '+f.name);}

// Diagrams are maintained in the standalone diagram repository.
// Opt in only when a temporary local export is explicitly needed.
if(process.argv.includes('--include-diagrams')) {
fs.mkdirSync(out,{recursive:true});
const id=n=>n.replaceAll('.','_');
let mermaid='flowchart LR\n';
for(const t of data.tables)mermaid+=`  ${id(t.schema+'.'+t.name)}["${t.schema}.${t.name}"]\n`;
for(const f of data.foreignKeys)mermaid+=`  ${id(f.child)} -->|"${f.name}"| ${id(f.parent)}\n`;
fs.writeFileSync(path.join(out,'AWN-ERD.mmd'),mermaid);
const payload=JSON.stringify(data).replace(/</g,'\\u003c');
const html=`<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>عون — مخطط قاعدة البيانات الفعلي</title>
<style>*{box-sizing:border-box}body{margin:0;background:#f5f3f0;color:#172b3e;font:16px system-ui,Segoe UI,sans-serif}header,main{max-width:1440px;margin:auto;padding:24px}header{background:#fff;border-bottom:3px solid #87163c}h1{margin:0 0 12px;font-size:26px}p{line-height:1.8}.controls{display:flex;gap:16px;flex-wrap:wrap;background:white;padding:16px;border-radius:12px}label{display:grid;gap:8px;flex:1;min-width:220px}select,input,button{font:inherit;padding:10px;border:1px solid #aab6bf;border-radius:7px;background:#fff;color:#172b3e}button{cursor:pointer}button:focus-visible,select:focus-visible,input:focus-visible{outline:3px solid #b58421;outline-offset:2px}.card{background:white;border:1px solid #dedbd6;border-radius:12px;padding:20px;margin-top:20px;overflow:auto}.graph{direction:ltr;overflow:auto;background:#fff}svg{display:block;min-width:850px;width:100%}svg text{font:13px monospace;fill:#172b3e}.node{cursor:pointer}.node:hover rect{stroke-width:3}.edge{stroke:#8496a4;stroke-width:1.4;opacity:.55;fill:none}.node rect{fill:#fcfbf9;stroke:#9dabb6}.node.selected rect{fill:#f8e9ee;stroke:#87163c;stroke-width:2}table{border-collapse:collapse;width:100%;font-size:14px}th,td{padding:10px;border-bottom:1px solid #ddd;text-align:start;vertical-align:top}th{background:#f3f5f6}code,.ltr{direction:ltr;unicode-bidi:embed;font-family:monospace}code{overflow-wrap:anywhere}small{color:#526575}.legend{font-size:14px;color:#526575}#status{min-height:26px}a{color:#87163c}@media print{.controls,.graph{display:none}header,main{padding:10px}.card{break-inside:avoid}body{background:#fff}table{font-size:10px}h1{font-size:20px}}</style>
<header><h1>عون — مخطط قاعدة البيانات الفعلي</h1><p>${count.tables} جدولًا · ${count.columns} عمودًا · ${count.foreignKeys} علاقة FK · ${count.schemas} مخططًا · SQL Server · الترحيلات 001–${latest}</p><small>مستخرج من كتالوج Awn بتاريخ ${extractedAt}. يعمل هذا الملف دون اتصال بالإنترنت.</small></header><main>
<div class="controls"><label>المخطط<select id="schema"><option value="">كل المخططات</option></select></label><label>الجدول<select id="table"><option value="">عرض المخطط المحدد</option></select></label><label>بحث في أسماء الجداول<input id="search" placeholder="Student أو finance" dir="ltr"></label><button id="print">طباعة العرض الحالي</button></div>
<p id="status" role="status" aria-live="polite"></p><p class="legend">السهم من الجدول الذي يحتوي المفتاح الأجنبي إلى الجدول المرجعي. يعرض الرسم الجداول المختارة وجيرانها المباشرين؛ تفاصيل حقول كل علاقة موجودة أدناه. هذا رسم للعلاقات الفيزيائية، ولا يفترض أن كل علاقة واحد إلى متعدد.</p>
<div class="card graph"><svg id="graph" role="img" aria-label="رسم العلاقات بين الجداول المختارة"></svg></div>
<section class="card" id="details"><h2>أعمدة الجدول</h2><div id="columns"></div></section><section class="card"><h2>العلاقات في العرض الحالي</h2><div id="relations"></div></section>
<p class="legend">PK مفتاح أساسي. NULL عمود اختياري. الأطوال النصية محسوبة بالحروف لـ nvarchar/nchar، وبالبايت لـ varchar/varbinary. يتضمن قاموس البيانات المنفصل أوصاف العمل، وتتضمن ملفات SQL جميع قيود CHECK والقيم الافتراضية والفهارس والمشغلات.</p></main>
<script>const data=${payload};
const $=id=>document.getElementById(id),key=t=>t.schema+'.'+t.name,esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
for(const s of [...new Set(data.tables.map(t=>t.schema))])$('schema').add(new Option(s,s));
function options(){let previous=$('table').value;$('table').length=1;for(const t of data.tables.filter(t=>(!$('schema').value||t.schema===$('schema').value)&&key(t).toLowerCase().includes($('search').value.toLowerCase())))$('table').add(new Option(key(t),key(t)));if([...$('table').options].some(o=>o.value===previous))$('table').value=previous;}
function type(c){if(['nvarchar','nchar','varchar','char','varbinary','binary'].includes(c.type))return c.type+'('+(c.max_length===-1?'max':c.max_length/(c.type.startsWith('n')?2:1))+')';if(['decimal','numeric'].includes(c.type))return c.type+'('+c.precision+','+c.scale+')';if(['datetime2','datetimeoffset','time'].includes(c.type))return c.type+'('+c.scale+')';return c.type;}
function render(){const selected=$('table').value,roots=new Set(data.tables.filter(t=>selected?key(t)===selected:(!$('schema').value||t.schema===$('schema').value)&&key(t).toLowerCase().includes($('search').value.toLowerCase())).map(key));const edges=data.foreignKeys.filter(f=>roots.has(f.child)||roots.has(f.parent));const visible=new Set(roots);for(const f of edges){visible.add(f.child);visible.add(f.parent);}const nodes=data.tables.filter(t=>visible.has(key(t)));const positions=new Map(nodes.map((t,i)=>[key(t),{x:20+(i%3)*370,y:20+Math.floor(i/3)*106}]));$('graph').setAttribute('viewBox','0 0 1120 '+Math.max(140,Math.ceil(nodes.length/3)*106+20));let svg='<defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto"><path d="M0,0 L7,3 L0,6" fill="#8496a4"/></marker></defs>';
for(const f of edges){const a=positions.get(f.child),b=positions.get(f.parent);if(!a||!b)continue;const x1=a.x+165,y1=a.y+64,x2=b.x+165,y2=b.y;svg+='<path class="edge" marker-end="url(#arrow)" d="M'+x1+','+y1+' C'+x1+','+(y1+30)+' '+x2+','+(y2-30)+' '+x2+','+y2+'"><title>'+esc(f.name)+': '+esc(f.child)+' → '+esc(f.parent)+'</title></path>';}
for(const t of nodes){const n=key(t),p=positions.get(n);svg+='<g class="node '+(n===selected?'selected':'')+'" data-name="'+esc(n)+'" role="button" tabindex="0" aria-label="'+esc(n)+'"><rect x="'+p.x+'" y="'+p.y+'" width="330" height="64" rx="9"/><text x="'+(p.x+12)+'" y="'+(p.y+25)+'">'+esc(n)+'</text><text x="'+(p.x+12)+'" y="'+(p.y+47)+'">'+t.columns.length+' columns · '+t.columns.filter(c=>c.is_primary_key).length+' PK columns</text></g>';}$('graph').innerHTML=svg;
$('status').textContent='العرض الحالي: '+nodes.length+' جدولًا و'+edges.length+' علاقة من إجمالي ${count.tables} جدولًا و${count.foreignKeys} علاقة.';
const t=data.tables.find(t=>key(t)===selected);$('columns').innerHTML=t?'<h3 class="ltr">'+esc(selected)+'</h3><table><thead><tr><th>العمود</th><th>النوع</th><th>الخصائص</th></tr></thead><tbody>'+t.columns.map(c=>'<tr><td><code>'+esc(c.name)+'</code></td><td><code>'+esc(type(c))+'</code></td><td>'+[c.is_primary_key?'PK':'',c.is_nullable?'NULL':'NOT NULL',c.is_identity?'IDENTITY':'',c.is_computed?'COMPUTED':''].filter(Boolean).join(' · ')+'</td></tr>').join('')+'</tbody></table>':'اختر جدولًا لعرض أعمدته وأنواعها.';
$('relations').innerHTML='<table><thead><tr><th>المفتاح الأجنبي</th><th>من الجدول</th><th>إلى الجدول</th><th>مطابقة الأعمدة</th><th>عند الحذف / التحديث</th></tr></thead><tbody>'+edges.map(f=>'<tr><td><code>'+esc(f.name)+'</code></td><td><button data-name="'+esc(f.child)+'">'+esc(f.child)+'</button></td><td><button data-name="'+esc(f.parent)+'">'+esc(f.parent)+'</button></td><td>'+f.columns.map(c=>'<code>'+esc(c.childColumn)+' → '+esc(c.parentColumn)+(c.nullable?' (NULL)':'')+'</code>').join('<br>')+'</td><td><code>'+esc(f.onDelete)+' / '+esc(f.onUpdate)+'</code></td></tr>').join('')+'</tbody></table>';}
function choose(name){$('schema').value='';$('search').value='';options();$('table').value=name;render();}
$('schema').onchange=()=>{$('table').value='';options();render();};$('search').oninput=()=>{$('table').value='';options();render();};$('table').onchange=render;$('print').onclick=()=>window.print();document.addEventListener('click',e=>{const el=e.target.closest('[data-name]');if(el)choose(el.dataset.name);});$('graph').addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.dataset.name){e.preventDefault();choose(e.target.dataset.name);}});options();choose('core.School');
</script></html>`;
fs.writeFileSync(path.join(out,'AWN-ERD.html'),html);
fs.writeFileSync(path.join(out,'AWN-ERD-AR.md'),`# مخطط العلاقات الفعلي — عون\n\nالمصدر: كتالوج Awn بعد الترحيل ${latest}. ${count.tables} جدولًا، ${count.columns} عمودًا، ${count.foreignKeys} مفتاحًا أجنبيًا عبر ${count.schemas} مخططًا.\n\nافتح AWN-ERD.html للرسم التفاعلي المحلي والأعمدة والعلاقات القابلة للبحث. AWN-ERD.mmd هو الرسم الكامل بصيغة Mermaid؛ يشير السهم من جدول FK إلى الجدول المرجعي. [لقطة الكتالوج](../../catalog/erd-metadata.json) تحفظ أسماء الأعمدة وأنواعها وحقول كل FK الفعلية.\n\nالرسم مفهرس من العلاقات الفيزيائية ولا يتضمن كيانات مفاهيمية غير منفذة. ملفات migrations هي مرجع قيم DEFAULT وCHECK والفهارس والمشغلات.\n`);
console.log(JSON.stringify({tables:ids.size,columns:data.tables.reduce((n,t)=>n+t.columns.length,0),foreignKeys:data.foreignKeys.length,files:['AWN-ERD.html','AWN-ERD.mmd','AWN-ERD-AR.md']}));


}

// Keep the searchable ERD and column dictionary generated from the same verified catalog.
function sqlType(c){
 if(['nvarchar','nchar','varchar','char','varbinary','binary'].includes(c.type))return c.type+'('+(c.max_length===-1?'max':(['nvarchar','nchar'].includes(c.type)?c.max_length/2:c.max_length))+')';
 if(['decimal','numeric'].includes(c.type))return `${c.type}(${c.precision},${c.scale})`;
 if(['datetime2','datetimeoffset','time'].includes(c.type))return `${c.type}(${c.scale})`;
 return c.type;
}
let dictionary=`# قاموس البيانات الفعلي — إصدار ${latest}\n\n${count.tables} جدولًا، ${count.columns} عمودًا، ${count.foreignKeys} علاقة FK. مستخرج من localhost/Awn بعد التحقق من النسخة المستعادة. SQL والترحيلات مرجع القيود والإجراءات؛ الأعداد لا تعني اكتمال ربط جميع الوحدات.\n\n`;
for(const t of data.tables){const id=t.schema+'.'+t.name;dictionary+='## '+id+'\n\n| العمود | النوع | NULL | PK |\n|---|---|---|---|\n';for(const c of t.columns)dictionary+='| `'+c.name+'` | `'+sqlType(c)+'` | '+(c.is_nullable?'نعم':'لا')+' | '+(c.is_primary_key?'نعم':'—')+' |\n';dictionary+='\n';for(const fk of data.foreignKeys.filter(f=>f.child===id))dictionary+='- '+fk.name+' → `'+fk.parent+'`: '+JSON.stringify(fk.columns)+'\n';dictionary+='\n';}
fs.writeFileSync(path.join(root,'database/docs/AS-BUILT-DICTIONARY-AR.md'),dictionary);
