/* Shared role navigation and keyboard-friendly mobile drawer. */
(() => {
  const sidebar = document.querySelector('aside.awn-sidebar');
  if (!sidebar) return;
  const mobile = window.matchMedia('(max-width: 1023px)');
  const toggles = [...document.querySelectorAll('[data-awn-sidebar-toggle], [data-sidebar-toggle]')];
  const backdrop = document.querySelector('#sidebar-overlay, .admin-backdrop');
  let returnFocus;
  let savedOverflow;
  const inertRegions = new Map();

  sidebar.setAttribute('aria-label', 'القائمة الرئيسية');
  sidebar.querySelectorAll('nav .material-symbols-outlined').forEach((icon) => icon.setAttribute('aria-hidden', 'true'));
  const user = AwnSession.current() || {};
  const name = user?.name || user?.username;
  if (name) {
    sidebar.querySelectorAll('[data-user-name], [data-admin-name]').forEach((element) => { element.textContent = name; });
    sidebar.querySelector('[data-user-initials]').textContent = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('');
  }
  const mode = sidebar.querySelector('[data-awn-mode]');
  if (mode) mode.textContent = window.AWN_CONFIG?.demoMode ? 'وضع تجريبي · بيانات محلية' : 'مساحة المدرسة';

  function updateToggles(open) {
    toggles.forEach((toggle) => {
      toggle.setAttribute('aria-controls', sidebar.id);
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'إغلاق القائمة' : 'فتح القائمة');
    });
  }
  function setBackdrop(open) {
    if (!backdrop) return;
    if (backdrop.id === 'sidebar-overlay') backdrop.classList.toggle('hidden', !open);
    else backdrop.hidden = !open;
    backdrop.setAttribute('aria-hidden', 'true');
  }
  function close({ restoreFocus = true } = {}) {
    const wasOpen = sidebar.classList.contains('is-open');
    sidebar.classList.remove('is-open');
    sidebar.classList.add('translate-x-full');
    updateToggles(false);
    setBackdrop(false);
    sidebar.removeAttribute('aria-modal');
    sidebar.removeAttribute('role');
    for (const [region, wasInert] of inertRegions) region.inert = wasInert;
    inertRegions.clear();
    if (savedOverflow !== undefined) { document.body.style.overflow = savedOverflow; savedOverflow = undefined; }
    if (restoreFocus && (wasOpen || (mobile.matches && sidebar.contains(document.activeElement)))) {
      const destination = returnFocus?.isConnected ? returnFocus : toggles[0];
      destination?.focus();
    }
    sidebar.inert = mobile.matches;
    if (mobile.matches) sidebar.setAttribute('aria-hidden', 'true');
    else sidebar.removeAttribute('aria-hidden');
  }
  function open() {
    if (!mobile.matches || sidebar.classList.contains('is-open')) return;
    returnFocus = document.activeElement;
    savedOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    sidebar.inert = false;
    sidebar.removeAttribute('aria-hidden');
    sidebar.setAttribute('role', 'dialog');
    sidebar.setAttribute('aria-modal', 'true');
    sidebar.classList.remove('translate-x-full');
    sidebar.classList.add('is-open');
    // Cover siblings at each ancestor level, including the nested admin workspace.
    for (let branch = sidebar; branch && branch !== document.body; branch = branch.parentElement) {
      [...branch.parentElement.children].forEach((region) => {
        if (region === branch || region === backdrop || ['SCRIPT', 'STYLE', 'LINK'].includes(region.tagName)) return;
        inertRegions.set(region, region.inert);
        region.inert = true;
      });
    }
    updateToggles(true);
    setBackdrop(true);
    sidebar.querySelector('[data-awn-sidebar-close]').focus();
  }
  // Desktop icon rail: same links, labels kept for assistive tech, names shown as tooltips.
  const railToggle = sidebar.querySelector('[data-awn-sidebar-rail]');
  const railItems = 'nav [data-path], nav .admin-nav__item, nav .awn-teacher-group > summary, .awn-sidebar__footer > a';
  const isRail = () => document.documentElement.classList.contains('awn-nav-rail') && !mobile.matches;
  function syncRailTitles() {
    const rail = isRail();
    sidebar.querySelectorAll(railItems).forEach((item) => {
      if (rail && !item.hasAttribute('title')) {
        const label = item.querySelector('.awn-nav-label, :scope > span:not(.material-symbols-outlined):not(.awn-logout__icon)');
        item.title = label?.textContent.trim() || '';
        item.dataset.awnRailTitle = '';
      }
      if (!rail && item.hasAttribute('data-awn-rail-title')) { item.removeAttribute('title'); item.removeAttribute('data-awn-rail-title'); }
    });
  }
  function setRail(on, { persist = true } = {}) {
    document.documentElement.classList.toggle('awn-nav-rail', on);
    if (railToggle) {
      railToggle.setAttribute('aria-expanded', String(!on));
      railToggle.querySelector('.material-symbols-outlined').textContent = on ? 'right_panel_open' : 'right_panel_close';
      railToggle.querySelector('.awn-sidebar__rail-label').textContent = on ? 'توسيع القائمة' : 'طيّ القائمة';
      railToggle.title = on ? 'توسيع القائمة' : 'طيّ القائمة';
    }
    if (persist) { try { localStorage.setItem('awn-sidebar-rail', on ? '1' : '0'); } catch { /* storage unavailable */ } }
    syncRailTitles();
  }
  // Capture phase: demo pages treat unknown buttons as "unavailable" in a delegated handler.
  document.addEventListener('click', (event) => {
    if (!railToggle || !railToggle.contains(event.target)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    setRail(!document.documentElement.classList.contains('awn-nav-rail'));
  }, true);
  setRail(document.documentElement.classList.contains('awn-nav-rail'), { persist: false });
  // Routers replace the nav's children after mount; label the new items too.
  const navigationRoot = sidebar.querySelector('nav');
  if (navigationRoot) new MutationObserver(() => { if (isRail()) syncRailTitles(); }).observe(navigationRoot, { childList: true, subtree: true });
  // In the rail a group has no room to unfold: widen the sidebar and open it.
  sidebar.addEventListener('click', (event) => {
    const summary = event.target.closest('.awn-teacher-group > summary');
    if (!summary || !isRail()) return;
    event.preventDefault();
    setRail(false);
    summary.parentElement.open = true;
    summary.focus();
  }, true);

  window.AwnSidebar = Object.freeze({ open, close, setRail });

  // Operations commits aria-current only after its navigation guard accepts.
  // Observe that commitment instead of guessing success from the original click.
  const operationsNavigation = sidebar.querySelector('[data-ops-navigation]');
  if (operationsNavigation) {
    new MutationObserver((records) => {
      if (mobile.matches && sidebar.classList.contains('is-open') && records.some(record =>
        record.target.matches('[data-view][aria-current="page"]'))) close();
    }).observe(operationsNavigation, { subtree: true, attributes: true, attributeFilter: ['aria-current'] });
  }
  // Capture drawer controls so legacy delegated "unavailable action" handlers don't intercept them.
  document.addEventListener('click', (event) => {
    const toggle = event.target.closest('[data-awn-sidebar-toggle], [data-sidebar-toggle]');
    const closeButton = event.target.closest('[data-awn-sidebar-close]');
    if (!toggle && !closeButton && event.target !== backdrop) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (toggle && !sidebar.classList.contains('is-open')) open();
    else close();
  }, true);

  sidebar.addEventListener('click', (event) => {
    const item = event.target.closest('[data-path], .admin-nav__item[data-view]');
    if (!item) return;
    // Managed routers update selection only after draft guards accept navigation.
    if (document.querySelector('[data-sql-role]') || item.matches('.admin-nav__item[data-view]')) return;
    requestAnimationFrame(() => {
      sidebar.querySelectorAll('[data-path], .admin-nav__item[data-view]').forEach((link) => {
        if (link === item) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      });
      if (mobile.matches) close();
    });
  });
  document.addEventListener('keydown', (event) => {
    if (!mobile.matches || !sidebar.classList.contains('is-open')) return;
    if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); close(); return; }
    if (event.key !== 'Tab') return;
    const focusable = [...sidebar.querySelectorAll('a[href], button:not([disabled]), summary, [tabindex="0"]')].filter((element) => element.getClientRects().length);
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }, true);
  mobile.addEventListener('change', () => { close(); syncRailTitles(); });
  window.addEventListener('pagehide', () => close({ restoreFocus: false }));
  close({ restoreFocus: false });
})();
