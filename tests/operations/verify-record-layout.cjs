const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');
const source = fs.readFileSync('awn-mvc/wwwroot/js/components/record-workspace.js', 'utf8');
for (const module of ['people', 'enrollments', 'links']) {
  const formHook = module === 'people' ? 'people' : module === 'enrollments' ? 'enrollment' : 'links';
  const dom = new JSDOM(`<main><div id="host">
    <section class="school-admin-boundary">Context</section>
    <div class="school-admin-form"><label>School<select data-${formHook}-school><option>s</option></select></label></div>
    <p data-${formHook}-message></p>
    <section class="school-admin-records">
      <div class="school-admin-record-heading"><h2>Records</h2><button data-${formHook}-refresh>Refresh</button></div>
      <form data-${formHook}-search><input name="search"><button type="submit">Search</button></form>
      <article class="school-admin-record"><div class="school-admin-record-heading"><strong>Teacher</strong><span>على رأس عمله</span></div><dl><dt>Account</dt><dd>teacher.name</dd></dl><button data-${formHook}-edit="record">Edit</button></article>
      <div class="school-admin-actions"><button disabled>Previous</button><span>1 of 1</span><button disabled>Next</button></div>
    </section>
    <form class="school-admin-form" data-${formHook}-form>
      <h3>Editor</h3>
      <fieldset><legend>Account</legend><input data-candidate-query><button type="button" data-candidate-search>Find</button><label>Account<select name="accountId"><option value="a" selected>Account</option></select></label></fieldset>
      <label>First<input name="givenName" value="First" required></label>
      <label>Last<input name="familyName" value="Last" required></label>
      <label>Number<input name="number" value="E1" required></label>
      <label>Subject<input name="specialization" value="Math"></label>
      <label>Email<input type="email" name="email" value="teacher@example.test"></label>
      <label>Phone<input name="phone" value="123"></label>
      <label>Attendance<input type="checkbox" name="canViewAttendance" checked></label>
      <label>Grades<input type="checkbox" name="canViewGrades"></label>
      <p>Important workflow information</p>
      <div class="school-admin-actions"><button type="submit">Save</button></div>
    </form></div></main>`, { runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, host = w.document.querySelector('#host');
  const form = host.querySelector(`[data-${formHook}-form]`);
  const originalControls = [...form.elements];
  const valuesBefore = [...new w.FormData(form)].sort(([a],[b])=>a.localeCompare(b));
  let edits = 0, lookups = 0;
  host.addEventListener('click', event => {
    if (event.target.closest(`[data-${formHook}-edit]`)) edits++;
    if (event.target.closest('[data-candidate-search]')) lookups++;
  });
  w.eval(source);
  w.AwnRecordLayout.mount(host, { module, embedded: true, editing: false, addLabel: 'Add', formHint: 'Hint', kind: 'employees' });
  assert.deepEqual([...new w.FormData(form)].sort(([a],[b])=>a.localeCompare(b)), valuesBefore, 'all payload fields retain values after layout');
  for (const control of originalControls) assert.equal(control.form, form, 'controls retain the original form owner');
  assert.equal(host.querySelector('.record-editor').hidden, true);
  const add = [...host.querySelectorAll('button')].find(button => button.textContent === 'Add');
  add.click();
  assert.equal(host.querySelector('.record-editor').hidden, false);
  assert(host.querySelector('.record-grid').classList.contains('has-editor'));
  assert.equal(form.elements.canViewAttendance.checked, true);
  assert.equal(form.elements.canViewGrades.checked, false);
  if (module === 'people') {
    assert.equal(form.querySelector('.record-optional').open, false);
    assert.equal(form.elements.email.value, 'teacher@example.test');
  }
  host.querySelector('[data-candidate-search]').click();
  host.querySelector(`[data-${formHook}-edit]`).click();
  assert.equal(lookups, 1); assert.equal(edits, 1);
  host.querySelector('.record-editor-close').click();
  assert.equal(host.querySelector('.record-editor').hidden, true);
  assert.deepEqual([...new w.FormData(form)].sort(([a],[b])=>a.localeCompare(b)), valuesBefore, 'folding the editor preserves the draft');
  dom.window.close();
}
console.log('PASS record layouts: form ownership, payloads, account lookup, edit hooks, permissions and draft preservation');
