const fs=require('node:fs'),assert=require('node:assert/strict'),{JSDOM}=require('jsdom');
const source=fs.readFileSync('awn-mvc/wwwroot/js/components/smart-assistant.js','utf8');
const flush=()=>new Promise(r=>setImmediate(r));
(async()=>{for(const role of ['student','principal','supervisor','parent','teacher','admin']){
 const dom=new JSDOM('<body><main></main></body>',{runScripts:'outside-only',url:'http://localhost/test'}),w=dom.window;let allowed=true,queries=0;
 w.AwnSession={ready:Promise.resolve(),current:()=>({id:'test',role})};
 w.AwnHttp={data:async(path,options)=>{if(path.endsWith('/status'))return {allowed,configured:true,serverNow:new Date().toISOString()};queries++;return {answer:'<script>unsafe()</script> شرح تعليمي'};}};
 w.eval(source);await flush();await flush();const root=w.document.querySelector('.awn-ai');
 if(['admin'].includes(role)){assert.equal(root,null);dom.window.close();continue;}
 assert(root);const trigger=root.querySelector('.awn-ai-launcher');assert.equal(trigger.hidden,false);trigger.click();await flush();assert.equal(root.querySelector('.awn-ai-panel').hidden,false);
 const input=root.querySelector('textarea');input.value='كيف أفهم الفكرة؟';root.querySelector('form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await flush();await flush();assert.equal(queries,1);assert.equal(root.querySelectorAll('.awn-ai-messages script').length,0);assert(root.querySelector('.awn-ai-messages').textContent.includes('<script>'));w.document.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert(root.querySelector('.awn-ai-panel').hidden);
 if(role==='student'){allowed=false;const form=w.document.createElement('form');form.dataset.asForm='answers';w.document.querySelector('main').append(form);await flush();assert.equal(trigger.hidden,true);assert.equal(root.querySelector('.awn-ai-messages').textContent,'');assert.equal(input.value,'');form.remove();await flush();await flush();assert.equal(trigger.hidden,true,'Server block persists after leaving exam view');}
 console.log('PASS widget',role);dom.window.close();}
console.log('PASS five educational roles rendered (admin excluded); text-only rendering; Escape; immediate exam hide/clear and persistent server block');})().catch(e=>{console.error(e);process.exitCode=1;});
