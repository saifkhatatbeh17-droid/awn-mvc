// No server/network/database. Uses the checkout's installed JSDOM.
// node academic-guard-tests.cjs [C:/Users/user/Desktop/awn-mvc]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const root = path.resolve(process.argv[2] || 'C:/Users/user/Desktop/awn-mvc');
const { JSDOM } = createRequire(path.join(root, 'package.json'))('jsdom');
const source = name => fs.readFileSync(path.join(root, 'awn-mvc/wwwroot/js/features', name), 'utf8');
const settle = async () => { for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve)); };
const school = { id: 'school-1', organization: 'Org', name: 'School' };

async function peopleEnterRoutesToLookup() {
  const dom = new JSDOM('<div data-people-workspace></div>', { runScripts: 'outside-only', url: 'https://example.test/' });
  try {
    const w = dom.window, calls = [];
    w.confirm = () => { throw Error('Lookup must not ask to discard a profile'); };
    w.AwnHttp = { data: async (url, options) => {
      calls.push({ url, options });
      assert.equal(options?.method || 'GET', 'GET', 'lookup must never save a profile');
      if (url === '/api/academic/schools') return { schools: [school] };
      if (url.startsWith('/api/people/school-1/students/accounts?')) return { records: [], total: 0 };
      if (url.startsWith('/api/people/school-1/students?')) return { records: [], total: 0, canManage: true };
      throw Error('Unexpected request: ' + url);
    } };
    w.eval(source('people-management.js'));
    await w.AwnPeople.render();
    const query = w.document.querySelector('[data-candidate-query]');
    query.value = 'Alice & Bob';
    const before = calls.length;
    const enter = new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    query.dispatchEvent(enter);
    await settle();
    assert.equal(enter.defaultPrevented, true, 'prevent implicit profile submission');
    assert.equal(calls.length, before + 1, 'one account lookup per Enter');
    assert.match(calls.at(-1).url, /\/accounts\?limit=20&offset=0&search=Alice%20%26%20Bob$/);
    const unrelated = new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    w.document.querySelector('[name="givenName"]').dispatchEvent(unrelated);
    assert.equal(unrelated.defaultPrevented, false, 'ordinary form fields retain Enter behavior');
    assert.equal(calls.length, before + 1);
    console.log('PASS people Enter cancels implicit submit and searches accounts only');
  } finally { dom.window.close(); }
}

async function academicArchiveCancelPreservesDraft() {
  const dom = new JSDOM('<div data-school-admin-workspace></div>', { runScripts: 'outside-only', url: 'https://example.test/' });
  try {
    const w = dom.window, calls = [], confirmations = [];
    w.AwnUtils = { escapeHtml: value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])) };
    w.confirm = text => { confirmations.push(text); return false; };
    w.AwnHttp = { data: async (url, options) => {
      calls.push({ url, options });
      assert.equal(options?.method || 'GET', 'GET', 'cancel must prevent archive writes');
      if (url === '/api/academic/schools') return { schools: [school] };
      if (url.startsWith('/api/academic/school-1/years?')) return {
        canManage: true, total: 1,
        records: [{ id: 'year-1', code: '2026', name: 'Year', status: 'active', startDate: '2026-09-01', endDate: '2027-06-30', revision: 'revision-1' }],
      };
      throw Error('Unexpected request: ' + url);
    } };
    w.eval(source('academic-setup.js'));
    await w.AwnAcademicSetup.render();
    const form = w.document.querySelector('[data-academic-form]');
    form.elements.name.value = 'Unsaved draft';
    form.elements.name.dispatchEvent(new w.Event('input', { bubbles: true }));
    const before = calls.length;
    w.document.querySelector('[data-academic-archive="year-1"]').click();
    await settle();
    assert.equal(confirmations.length, 1, 'ask about the dirty draft before archive confirmation');
    assert.match(confirmations[0], /غير محفوظة/);
    assert.equal(calls.length, before, 'cancel issues no request and causes no rerender');
    assert.equal(w.document.querySelector('[data-academic-form]'), form, 'keep the same draft form');
    assert.equal(form.elements.name.value, 'Unsaved draft');
    assert.equal(w.AwnAcademicSetup.canLeave(), false, 'draft remains dirty');
    console.log('PASS academic archive draft cancellation preserves values and prevents writes');
  } finally { dom.window.close(); }
}

(async () => {
  await peopleEnterRoutesToLookup();
  await academicArchiveCancelPreservesDraft();
})().catch(error => { console.error(error); process.exitCode = 1; });
