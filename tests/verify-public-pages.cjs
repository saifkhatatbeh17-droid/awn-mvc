const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {JSDOM,VirtualConsole}=require('jsdom');const root=path.resolve('awn-mvc/wwwroot');const base=process.env.MVC_URL||'http://localhost:5063';
(async()=>{for(const page of ['index','about']){
 const errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
 let html=await(await fetch(base+'/'+page+'.html')).text();
 html=html.replace(/<script\b([^>]*?)src="([^"]+)"([^>]*)><\/script>/g,(_,a,url,b)=>{
 if(/^https?:/.test(url)||(a+b).includes('type="module"'))return '';
 const code=fs.readFileSync(path.join(root,url.split('?')[0]),'utf8').replace(/<\/script/gi,'<\\/script');
 return '<script>'+((a+b).includes('defer') && !/document\.addEventListener\(["']DOMContentLoaded/.test(code)?'document.addEventListener("DOMContentLoaded",()=>{'+code+'});':code)+'</script>';
 });
 const dom=new JSDOM(html,{url:base+'/'+page+'.html',runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){w.Headers=Headers;w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=()=>{};w.fetch=async url=>({ok:true,status:200,json:async()=>JSON.parse(fs.readFileSync(path.join(root,new URL(url,base).pathname),'utf8'))});}});
 const w=dom.window;await new Promise(resolve=>w.addEventListener('load',resolve,{once:true}));await w.AwnSession.ready;
 if(page==='about'){
  for(const tab of w.document.querySelectorAll('[role="tab"]')){tab.click();assert.equal(tab.getAttribute('aria-selected'),'true');assert.equal(w.document.querySelector('#role-panel').getAttribute('aria-labelledby'),tab.id);}
  for(const button of w.document.querySelectorAll('[data-theme].theme-option')){button.click();assert.equal(w.document.querySelector('.school-stationery').dataset.theme,button.dataset.theme);}
  const motion=w.document.querySelector('.motion-control');motion.click();assert.equal(motion.getAttribute('aria-pressed'),'true');motion.click();assert.equal(motion.getAttribute('aria-pressed'),'false');
  const menu=w.document.querySelector('#menu-toggle');menu.click();assert.equal(w.document.querySelector('#mobile-nav').hidden,false);w.document.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape'}));assert(w.document.querySelector('#mobile-nav').hidden);
  for(const button of w.document.querySelectorAll('.node-explore')){button.click();assert(w.document.querySelector('[role="tab"][aria-selected="true"]'));}
 }else{
  const service=fs.readFileSync(path.join(root,'js/services/auth-service.js'),'utf8').replace(/^export /gm,'');
  Object.assign(w,await w.eval('(async()=>{'+service+';return {authenticate,DASHBOARDS_BY_ROLE};})()'));
  await w.eval('(async()=>{'+fs.readFileSync(path.join(root,'js/features/auth.js'),'utf8').replace(/^import .*;\r?\n/gm,'')+'})()');
  const language=w.document.querySelector('[data-language-toggle]');language.click();assert.equal(w.document.documentElement.lang,'en');language.click();assert.equal(w.document.documentElement.lang,'ar');
  const password=w.document.querySelector('#password'),toggle=w.document.querySelector('[data-password-toggle]');toggle.click();assert.equal(password.type,'text');toggle.click();assert.equal(password.type,'password');
 }
 assert.equal(errors.length,0,errors.join('\n'));console.log('PASS public page '+page+': initialization and interactive controls');dom.window.close();
}})().catch(e=>{console.error(e.stack);process.exitCode=1});
