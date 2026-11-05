const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = process.env.AWN_PROJECT_ROOT || path.resolve(__dirname, '../..');
const { JSDOM } = require(path.join(root, 'node_modules/jsdom'));
const code = fs.readFileSync(path.join(root, 'awn-mvc/wwwroot/js/features/integrations-workspace.js'), 'utf8');
const tick = () => new Promise(setImmediate);
(async () => {
  let scenarios=0;
  for (const kind of ['students', 'employees', 'principal']) {
    const dom = new JSDOM('<main></main>', { url:'http://localhost:5067', runScripts:'outside-only' });
    try {
      const w=dom.window, host=w.document.querySelector('main');
      const entities=kind==='principal'?[{code:'students',label:'Students',canImport:false},{code:'employees',label:'Employees',canImport:false}]:[{code:kind,label:kind,canImport:true}];
      w.AwnHttp={data:async url=>url.endsWith('/capabilities')?{entities}:{records:url.endsWith('/imports')?[{id:'job',entityType:kind==='principal'?'students':kind,status:'ready',totalRows:1,rejectedRows:0}]:[{id:'exp',entityType:kind,formatCode:'csv',fileObjectId:'export-file',createdAt:new Date().toISOString(),status:'completed'}]}};
      w.eval(code); await w.AwnIntegrations.mountIntegrations(host,{school:'school'}); await tick();
      assert(host.querySelector('a[href="/api/files/export-file?schoolId=school"]'),'Export download is actionable');
      const quick=[...host.querySelectorAll('[data-it-quick-exp]')].map(e=>e.dataset.itQuickExp);
      if(kind==='employees') assert.deepEqual(quick,['openemis_staff']);
      if(kind==='students') assert(quick.every(e=>e.includes('students')));
      host.querySelector('#it-custom-exp-btn').click();
      assert.deepEqual([...host.querySelectorAll('#exp-ent option')].map(e=>e.value),entities.map(e=>e.code));
      host.querySelector('[data-it-tab="imports"]').click(); await tick();
      if(kind==='principal') {
        assert(!host.querySelector('#it-new-import-btn')); assert(!host.querySelector('[data-it-commit-import]'));
      } else {
        assert(host.querySelector('[data-it-commit-import]'));host.querySelector('#it-new-import-btn').click();
        assert.deepEqual([...host.querySelectorAll('#imp-ent option')].map(e=>e.value),[kind]);
        assert(host.querySelector('#imp-file-name').value.startsWith(kind));
        assert(host.querySelector('#imp-content').placeholder.startsWith(kind==='employees'?'employeeNumber':'studentNumber'));
        // A rejected preview must preserve the input for correction.
        w.AwnHttp.post=async()=>{throw new Error('Preview denied');};
        host.querySelector('#imp-content').value='keep this draft';
        host.querySelector('#it-new-imp-form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await tick();
        assert.equal(host.querySelector('#imp-content').value,'keep this draft');assert(host.querySelector('[role="alert"]'));
      }
      scenarios++;
    } finally {dom.window.close();}
  }
  const dom=new JSDOM('<main></main>',{url:'http://localhost:5067',runScripts:'outside-only'});
  try {
    const w=dom.window,host=w.document.querySelector('main');let failed=true;
    w.AwnHttp={data:async()=>{if(failed)throw new Error('Unavailable');return {entities:[],records:[]};}};
    w.eval(code);await w.AwnIntegrations.mountIntegrations(host,{school:'s'});
    assert(host.querySelector('[role="alert"]'));failed=false;host.querySelector('[data-it-retry]').click();await tick();
    assert(host.querySelector('.it-workspace'));scenarios++;
  } finally {dom.window.close();}
  console.log(`PASS department integration UI: ${scenarios} scenarios`);
})().catch(e=>{console.error(e);process.exitCode=1;});
