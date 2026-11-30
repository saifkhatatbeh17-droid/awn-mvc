const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');

async function run() {
  const dom = new JSDOM(`
    <nav data-ops-navigation></nav>
    <main id="admin-main">
      <h1 data-ops-title></h1><p data-ops-active-role></p><p data-ops-description></p>
      <select data-ops-school></select><p data-ops-status></p>
      <section data-panel="overview"><div data-ops-overview></div></section>
      <section data-panel="academic" hidden></section>
    </main>`, { url: 'http://localhost/admin-operations.html?schoolId=school-2', runScripts: 'outside-only' });
  const w = dom.window;
  const requests = [];
  const selected = [];
  w.AwnSession = { ready: Promise.resolve(), current: () => ({role:'admin'}), requireRole: role => role === 'admin' };
  w.AwnRoles = { definitions: {admin:{label:'مسؤول النظام'}}, inDepartment: () => true };
  w.AwnHttp = {data: async url => {
    requests.push(url);
    return {
      role:'admin', schoolId:'school-2', school:'مدرسة ثانية', organization:'عون',
      schools:[{id:'school-1',name:'مدرسة أولى'}, {id:'school-2',name:'مدرسة ثانية'}],
      modules:[{id:'academic',label:'الإعداد الأكاديمي',group:'department'}]
    };
  }};
  w.AwnAcademicSetup = {render: async options => selected.push(options.schoolId), canLeave: () => false};
  w.AwnUnsavedDrafts = {confirmLeave: () => true};
  const source = fs.readFileSync('awn-mvc/wwwroot/js/features/operations-workspace.js','utf8').replace(/^\uFEFF/,'').replace(/^import .*;\r?\n/gm,'');
  await w.eval(`(async()=>{${source}})()`);
  assert.equal(requests[0], '/api/workspace?schoolId=school-2');
  assert.equal(w.document.querySelector('[data-ops-school]').value, 'school-2');
  assert(w.document.querySelector('[data-ops-description]').textContent.includes('مدرسة ثانية'));
  w.document.querySelector('[data-ops-open="academic"]').click();
  await new Promise(setImmediate);
  assert.deepEqual(selected, ['school-2']);
  const selector = w.document.querySelector('[data-ops-school]');
  selector.value = 'school-1';
  selector.dispatchEvent(new w.Event('change', {bubbles:true}));
  assert.equal(selector.value, 'school-2', 'Unsaved-work rejection keeps the current school');
  assert.equal(w.location.search, '?schoolId=school-2');
  dom.window.close();
  console.log('PASS admin school services: selected-school request and module payload, service entry and unsaved-work school guard');
}
run().catch(error => { console.error(error); process.exitCode=1; });
