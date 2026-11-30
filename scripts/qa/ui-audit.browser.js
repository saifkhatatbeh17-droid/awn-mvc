// UX audit for Awn dashboards. Run in the page (browser console or a devtools snippet).
//
// The dashboards' CSP blocks eval(), so to reuse it across page loads the source is stored in
// localStorage and injected as an inline <script> (CSP allows 'unsafe-inline'):
//   localStorage.awnAuditSrc = 'window.awnAudit=' + awnAudit.toString();
//   localStorage.awnRunSrc   = 'window.awnRunRole=' + awnRunRole.toString();
//   // after each navigation:
//   const s = document.createElement('script'); s.textContent = localStorage.awnAuditSrc + ';' + localStorage.awnRunSrc; document.head.appendChild(s);
//
// awnAudit()     -> findings for what is currently visible.
// awnRunRole()   -> clicks every sidebar link "#view-*" and audits each view (role dashboards).
// Admin uses buttons with data-view instead: click aside [data-view="…"] and call awnAudit().
//
// Limits: contrast ignores gradient/background-image (false positives on hero banners).

window.awnAudit = function () {
  const R = {}, vis = el => { const r = el.getBoundingClientRect(); if (!r.width || !r.height) return false; const cs = getComputedStyle(el); return cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0'; };
  const name = el => (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '').replace(/\s+/g, ' ').trim();
  const sel = el => (el.id ? '#' + el.id : el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/)[0] : '')).slice(0, 50);
  const lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  const parse = s => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return { c: p.slice(0, 3), a: p.length > 3 ? p[3] : 1 }; };
  const bgOf = el => { let e = el; while (e) { const p = parse(getComputedStyle(e).backgroundColor); if (p && p.a > .9) return p.c; e = e.parentElement; } return [255, 255, 255]; };
  const all = [...document.querySelectorAll('main *, [id^="view-"] *')].filter(vis);
  const small = {}, lowc = {}, tiny = [], noLabel = [], noName = [], noAlt = [];
  for (const el of all) {
    const cs = getComputedStyle(el);
    const own = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    if (own) {
      const fs = parseFloat(cs.fontSize);
      if (fs < 12) { const k = sel(el) + ' ' + fs + 'px'; small[k] = (small[k] || 0) + 1; }
      const fg = parse(cs.color), bg = bgOf(el);
      if (fg && cs.fontFamily.indexOf('Symbols') < 0) { const a = lum(fg.c), b = lum(bg), cr = (Math.max(a, b) + .05) / (Math.min(a, b) + .05); const large = fs >= 24 || (fs >= 18.66 && +cs.fontWeight >= 700); if (cr < (large ? 3 : 4.5) && fg.a > .5) { const k = sel(el) + ' ' + cr.toFixed(1); lowc[k] = (lowc[k] || 0) + 1; } }
    }
    if (el.matches('button,a[href],[role=button],select,input:not([type=hidden]),summary')) {
      const r = el.getBoundingClientRect();
      if ((r.height < 36 || r.width < 36) && !(el.type === 'checkbox' || el.type === 'radio')) tiny.push(sel(el) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
      if (el.matches('button,a[href],[role=button]') && !name(el) && !el.querySelector('img[alt]')) noName.push(sel(el));
    }
    if (el.matches('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=submit]):not([type=button]),select,textarea')) {
      const has = el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || (el.id && document.querySelector('label[for="' + CSS.escape(el.id) + '"]')) || el.closest('label');
      if (!has) noLabel.push(sel(el) + (el.placeholder ? ' ph="' + el.placeholder.slice(0, 20) + '"' : ''));
    }
    if (el.tagName === 'IMG' && !el.hasAttribute('alt')) noAlt.push(sel(el));
  }
  const h = [...document.querySelectorAll('main h1, main h2, main h3, main h4')].filter(vis).map(e => +e.tagName[1]);
  let skip = 0; for (let i = 1; i < h.length; i++) if (h[i] - h[i - 1] > 1) skip++;
  const d = document.documentElement;
  const tables = [...document.querySelectorAll('main table')].filter(vis);
  const wide = [...document.querySelectorAll('main *')].filter(vis).filter(e => { if (e.closest('[style*="overflow"], .overflow-x-auto, .overflow-auto')) return false; const r = e.getBoundingClientRect(); return r.right > innerWidth + 2 || r.left < -2; }).slice(0, 4).map(sel);
  R.overflowX = d.scrollWidth > d.clientWidth + 1; if (wide.length) R.wideEls = wide;
  R.h1 = h.filter(x => x === 1).length; if (skip) R.headSkips = skip;
  if (Object.keys(small).length) R.small = small; if (Object.keys(lowc).length) R.lowC = lowc;
  if (tiny.length) R.tiny = [...new Set(tiny)].slice(0, 6); if (noLabel.length) R.noLabel = [...new Set(noLabel)].slice(0, 6); if (noName.length) R.noName = [...new Set(noName)].slice(0, 5); if (noAlt.length) R.imgNoAlt = noAlt.length;
  if (tables.length) { R.tables = tables.length; const n = tables.filter(t => !t.querySelector('th')).length; if (n) R.tablesNoTh = n; }
  R.text = (document.querySelector('main') || document.body).innerText.trim().length;
  return R;
};

window.awnRunRole = async function () {
  const links = [...document.querySelectorAll('aside a[href^="#view-"]')];
  const out = {};
  for (const a of links) {
    a.click(); await new Promise(r => setTimeout(r, 900));
    const k = a.getAttribute('href').slice(6);
    try { out[k] = { views: [...document.querySelectorAll('[id^="view-"]')].filter(v => v.offsetParent).map(v => v.id), ...window.awnAudit() }; } catch (e) { out[k] = { err: e.message }; }
  }
  return out;
};
