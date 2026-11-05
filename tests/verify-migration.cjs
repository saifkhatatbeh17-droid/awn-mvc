const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const target=path.resolve(__dirname,"..");
const {JSDOM}=require('jsdom');
const base=process.env.MVC_URL||'http://localhost:5063';
const manifest=JSON.parse(fs.readFileSync(path.join(target,'docs/frontend-migration-manifest.json'),'utf8'));
const normalize=html=>{
 const document=new JSDOM(html).window.document;
 document.querySelector('meta[name="awn-demo-mode"]').content='false';
 document.querySelector('meta[name="awn-api-base-url"]').content='';
 const walk=node=>node.nodeType===3 ? (node.textContent.trim()?['text',node.textContent.trim()]:null) : node.nodeType===1 ? [node.tagName,[...node.attributes].map(a=>[a.name,a.value]).sort(),[...node.childNodes].map(walk).filter(Boolean)] : null;
 return walk(document.documentElement);
};
(async()=>{
 const links=new Set();
 for(const page of manifest.pages){
  const r=await fetch(base+page.route);assert.equal(r.status,200,page.route);
  const html=await r.text();
  assert.equal(crypto.createHash('sha256').update(JSON.stringify(normalize(html))).digest('hex'),page.domSha256,'DOM parity '+page.route);
  const document=new JSDOM(html).window.document;
  assert.equal(document.querySelector('meta[name="awn-demo-mode"]').content,'true');
  for(const el of document.querySelectorAll('[src],[href]')){
   const raw=el.getAttribute('src')||el.getAttribute('href');
   if(!raw||/^(#|data:|mailto:|tel:|https?:|\/\/)/.test(raw))continue;
   const url=new URL(raw,base+page.route);links.add(url.pathname+url.search);
  }
  assert(!fs.existsSync(path.join(target,'awn-mvc/wwwroot',page.source)),'Page must be Razor, not static HTML');
  console.log('PASS Razor route, DOM parity, demo mode: '+page.route);
 }
 for(const link of links){const r=await fetch(base+link);assert.equal(r.status,200,'Local reference '+link);}
 for(const file of manifest.assets){
  const copied=fs.readFileSync(path.join(target,'awn-mvc/wwwroot',file.path));
  assert.equal(crypto.createHash('sha256').update(copied).digest('hex'),file.sha256,'Asset parity '+file.path);
 }
 for(const route of ['/Program.cs','/appsettings.json','/Views/Home/Index.cshtml','/database/scripts/INSTALL-AWN.sql','/nonexistent.html']) assert.equal((await fetch(base+route)).status,404,route);
 assert.equal((await fetch(base+'/')).status,200);
 console.log(`PASS ${links.size} local references, ${manifest.assets.length} exact asset hashes, private-file 404s, default route.`);
})().catch(e=>{console.error(e);process.exitCode=1});
