const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');
const root = 'awn-mvc/';
const view = fs.readFileSync(root + 'Views/Dashboard/Admin.cshtml', 'utf8');
assert.match(view, /@if \(!Runtime\.DemoMode\)\s*\{\s*<script>AwnShell\.mount\(\{role:"admin"\}\);<\/script>/,
  'Connected admin must mount its shell independently of demo bootstrap');
for (const mobile of [false, true]) {
  const dom = new JSDOM('<body><div class="admin-backdrop" hidden></div><aside class="awn-sidebar admin-sidebar" id="admin-sidebar" data-app-sidebar></aside><div><header data-app-header></header><main></main></div></body>', { runScripts: 'outside-only' });
  const w = dom.window;
  w.matchMedia = () => ({ matches: mobile, addEventListener() {} });
  // The connected admin page loads app-config.js before the shell, with an API base URL.
  w.AWN_CONFIG = { apiBaseUrl: '/api' };
  w.AwnUtils = { escapeHtml: x => String(x) };
  w.AwnSession = { current: () => ({ name: 'مسؤول التجربة', role: 'admin' }), ready: Promise.resolve() };
  w.AwnBrand = { render: () => '<span>عون</span>' };
  w.AwnHeaderNotifications = { mount() {} };
  w.eval(fs.readFileSync(root + 'wwwroot/js/config/roles.js', 'utf8'));
  w.eval(fs.readFileSync(root + 'wwwroot/js/components/app-shell.js', 'utf8'));
  w.AwnShell.mount({ role: 'admin' });
  w.eval(fs.readFileSync(root + 'wwwroot/js/components/sidebar.js', 'utf8'));
  const sidebar = w.document.querySelector('aside');
  const toggle = w.document.querySelector('[data-sidebar-toggle]');
  assert(sidebar.querySelector('[data-view="users"]'));
  assert(sidebar.querySelector('[data-admin-logout]'));
  assert.equal(sidebar.querySelector('[data-change-password]').hidden, false, 'Connected admin can change the password');
  assert.equal(sidebar.getAttribute('aria-hidden'), mobile ? 'true' : null);
  if (mobile) {
    toggle.click();
    assert(sidebar.classList.contains('is-open'));
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(w.document.querySelector('.admin-backdrop').hidden, false);
    w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert(!sidebar.classList.contains('is-open'));
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(w.document.querySelector('.admin-backdrop').hidden, true);
  }
  dom.window.close();
}
console.log('PASS connected admin shell, desktop navigation and mobile drawer');
