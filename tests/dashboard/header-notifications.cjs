const assert=require('node:assert/strict');const fs=require('node:fs');const {JSDOM}=require('jsdom');
const tick=()=>new Promise(r=>setTimeout(r,20));
(async()=>{
 const d=new JSDOM('<header><div class="awn-header__profile"></div></header>',{url:'http://localhost',runScripts:'outside-only'}),w=d.window;
 let user={id:'principal',schoolId:'school'},fail=false,readFail=false,gets=0,posts=0;
 const records=[{id:'1',title:'طلب إجازة',body:'نص <img src=x>',createdAt:'2026-11-06T09:00:00',readAt:null},{id:'2',title:'مقروء',body:'Details',createdAt:'2026-11-05T09:00:00Z',readAt:'2026-11-05T10:00:00Z'}];
 w.AwnUtils={escapeHtml:v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))};w.AwnSession={current:()=>user,ready:Promise.resolve()};w.AwnHttp={data:async url=>{gets++;assert.match(url,/\/api\/integrations\/school\/notifications/);if(fail)throw Error('Offline');return{records:records.map(r=>({...r}))}},post:async url=>{posts++;assert.match(url,/\/notifications\/1\/read$/);if(readFail)throw Error('Failed read');records[0].readAt='2026-11-06T10:00:00Z';}};
 w.eval(fs.readFileSync('awn-mvc/wwwroot/js/components/header-notifications.js','utf8'));const h=w.document.querySelector('header');w.AwnHeaderNotifications.mount(h);await tick();
 const bell=()=>h.querySelector('.ahn-bell'),panel=()=>h.querySelector('.ahn-panel');assert.equal(h.querySelector('.ahn-count').textContent,'1');assert.equal(panel().hidden,true);
 bell().click();await tick();assert.equal(panel().hidden,false);assert.equal(bell().getAttribute('aria-expanded'),'true');assert.equal(h.querySelectorAll('img').length,0,'Notification text must be escaped');
 readFail=true;h.querySelector('[data-ahn-read]').click();await tick();assert.equal(h.querySelector('.ahn-count').textContent,'!');assert.equal(h.querySelectorAll('.is-unread').length,1,'Failed read must preserve unread state');
 readFail=false;h.querySelector('[data-ahn-read]').click();await tick();assert.equal(posts,2);assert.equal(h.querySelector('.ahn-count').hidden,true);assert.equal(h.querySelectorAll('.is-unread').length,0);
 w.document.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert.equal(panel().hidden,true);assert.equal(w.document.activeElement,bell());
 fail=true;bell().click();await tick();assert.match(h.querySelector('.ahn-status').textContent,/تعذر تحميل/);assert.equal(h.querySelector('.ahn-count').textContent,'!');
 fail=false;h.querySelector('[data-ahn-refresh]').click();await tick();assert.equal(h.querySelector('.ahn-count').hidden,true);
 for(const role of ['teacher','student','parent','supervisor','hr_officer']){user={id:role,schoolId:'school'};w.dispatchEvent(new w.Event('awn:session'));await tick();assert.equal(h.querySelectorAll('.ahn-bell').length,1);}
 user={id:'admin',schoolId:null};const before=gets;w.dispatchEvent(new w.Event('awn:session'));await tick();assert.equal(gets,before,'Do not query another school for a global account');
 w.AwnHeaderNotifications.mount(h);await tick();assert.equal(h.querySelectorAll('.ahn-bell').length,1,'Remount must not duplicate bells or listeners');
 d.window.close();console.log('PASS: shared notification bell, unread counts, escaped content, read failure/success, Escape focus, load retry, role/school boundaries and remount cleanup.');
})().catch(e=>{console.error(e);process.exitCode=1;});
