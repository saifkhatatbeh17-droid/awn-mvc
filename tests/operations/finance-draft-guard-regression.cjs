// Separate known-regression probe: do not mix a peer-owned failure into router QA.
// No network/server/SQL. Executes actual generic tracker and finance discard().
// node finance-draft-guard-regression.cjs [C:/Users/user/Desktop/awn-mvc]
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createRequire}=require('node:module');
const root=path.resolve(process.argv[2]||process.env.AWN_PROJECT_ROOT||path.resolve(__dirname,'../..'));
const {JSDOM}=createRequire(path.join(root,'package.json'))('jsdom');
const read=file=>fs.readFileSync(path.join(root,'awn-mvc/wwwroot/js',file),'utf8');
const text=read('features/finance-workspace.js'),a=text.indexOf('function discard(s)'),b=text.indexOf('function live()',a);
assert(a>=0&&b>a,'Finance discard source anchors changed');
const dom=new JSDOM('<main><div data-fin-host><form><input name="amount" value="100"></form></div></main>',{url:'https://example.test/operations-dashboard.html',runScripts:'outside-only'});
try{
 const w=dom.window;let prompts=0;w.AwnUtils={};
 w.confirm=()=>{prompts++;return false;};
 w.eval(read('services/http-client.js'));
 w.eval(text.slice(a,b)+'\nwindow.__financeDiscard=discard;');
 const host=w.document.querySelector('[data-fin-host]'),input=host.querySelector('input');
 input.value='150';input.dispatchEvent(new w.Event('input',{bubbles:true}));
 assert.equal(w.AwnUnsavedDrafts.hasDirty(host),false,'generic tracker excludes finance, so it cannot stand in for its local dirty flag');
 const state={host,dirty:true};
 assert.equal(w.__financeDiscard(state),false,'cancel must reject leaving a locally dirty finance form');
 assert.equal(prompts,1,'finance local dirty state must produce a confirmation');
 assert.equal(state.dirty,true,'cancel preserves local finance dirty state');
 assert.equal(input.value,'150');
 console.log('PASS finance cancellation protects locally tracked draft');
}finally{dom.window.close();}
