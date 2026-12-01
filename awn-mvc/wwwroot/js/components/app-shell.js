/* One shell renderer. Role definitions contain data, not copied sidebar markup. */
(() => {
  const escape = (value) => AwnUtils.escapeHtml(value);
  function navItem(item, admin, initial) {
    const current=item.id === initial ? ' aria-current="page"' : '';
    const icon=`<span class="material-symbols-outlined" aria-hidden="true">${escape(item.icon)}</span>`;
    const badge=item.badgeId ? `<span id="${escape(item.badgeId)}" class="awn-nav-badge" aria-label="طلبات قيد المراجعة">0</span>` : '';
    const content=`${icon}<span class="awn-nav-label">${escape(item.label)}</span>${badge}`;
    return (item.group ? `<div class="awn-nav-group">${escape(item.group)}</div>` : '') + (admin ? `<button class="admin-nav__item${current ? ' is-active' : ''}" type="button" data-view="${escape(item.id)}"${current}>${content}</button>` : `<a href="#${escape(item.id)}" data-path="${escape(item.id)}"${current}>${content}</a>`);
  }
  function mount(options = {}) {
    const roleKey=options.role || AwnRoles.pageRole();
    const role=AwnRoles.definitions[roleKey];
    if (!role) return;
    document.body.classList.add('awn-dashboard');
    // Restore the desktop icon rail before first paint; sidebar.js owns the toggle.
    try { if (localStorage.getItem('awn-sidebar-rail') === '1') document.documentElement.classList.add('awn-nav-rail'); } catch { /* storage unavailable */ }
    const admin=roleKey === 'admin' || options.buttonNavigation;
    const navigation=options.navigation || AwnRoles.navigationFor(roleKey);
    const sidebar=document.querySelector('[data-app-sidebar]');
    const header=document.querySelector('[data-app-header]');
    const main=document.querySelector('main');
    header.parentElement.classList.add('awn-workspace');
    main.classList.add('awn-content');
    main.id=options.mainId || (admin ? 'admin-main' : 'dashboard-main'); main.tabIndex=-1;
    const name=AwnSession.current()?.name || role.label;
    sidebar.innerHTML=`<div class="awn-sidebar__brand-row">${AwnBrand.render()}<button class="awn-sidebar__close" type="button" data-awn-sidebar-close aria-label="إغلاق القائمة"><span aria-hidden="true">×</span></button></div><div class="awn-sidebar__identity"><span class="awn-sidebar__avatar" data-user-initials aria-hidden="true">ع</span><div><strong ${admin ? 'data-admin-name' : 'data-user-name'}>${escape(name)}</strong><span data-user-role>${escape(AwnRoles.roleLabelFor(AwnSession.current(), roleKey))}</span></div></div><nav class="awn-sidebar__nav${admin ? ' admin-nav' : ''}" aria-label="أقسام لوحة ${escape(role.label)}">${navigation.map((item)=>navItem(item,admin,navigation[0]?.id)).join('')}</nav><div class="awn-sidebar__footer"><div class="awn-sidebar__mode"><span aria-hidden="true"></span><span ${admin ? 'data-mode-label' : 'data-awn-mode'}>مساحة المدرسة</span></div><a href="#" data-change-password${AWN_CONFIG.apiBaseUrl ? '' : ' hidden'}><span class="awn-logout__icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg></span><span>تغيير كلمة المرور</span></a><a href="index.html" ${admin ? 'data-admin-logout' : 'data-logout'}><span class="awn-logout__icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h4M14 8l4 4-4 4M8 12h10"/></svg></span><span>تسجيل الخروج</span></a><button class="awn-sidebar__rail-toggle" type="button" data-awn-sidebar-rail aria-controls="${sidebar.id}" aria-expanded="true"><span class="material-symbols-outlined" aria-hidden="true">right_panel_close</span><span class="awn-sidebar__rail-label">طيّ القائمة</span></button></div>`;
    header.innerHTML=`<button class="awn-header__menu" type="button" ${admin ? 'data-sidebar-toggle' : 'data-awn-sidebar-toggle'} aria-controls="${sidebar.id}" aria-label="فتح القائمة" aria-expanded="false"><span class="material-symbols-outlined" aria-hidden="true">menu</span></button><div class="awn-header__context"><span>مساحة المدرسة</span><span aria-hidden="true">/</span><strong>${escape(AwnRoles.roleLabelFor(AwnSession.current(), roleKey))}</strong></div><label class="awn-header__search"><span class="material-symbols-outlined" aria-hidden="true">search</span><span class="awn-sr-only">ابحث في أقسام اللوحة</span><input type="search" placeholder="ابحث عن قسم…" data-shell-search></label><div class="awn-header__profile"><span data-user-initials aria-hidden="true">ع</span><div><strong ${admin ? 'data-admin-name' : 'data-user-name'}>${escape(name)}</strong><small data-user-role>${escape(AwnRoles.roleLabelFor(AwnSession.current(), roleKey))}</small></div></div>`;
    header.classList.add('awn-header');
    if (window.AwnHeaderNotifications) window.AwnHeaderNotifications.mount(header);
    else {
      let script=document.querySelector('[data-header-notifications-script]');
      if(!script){script=document.createElement('script');script.src='/js/components/header-notifications.js?v=2';script.dataset.headerNotificationsScript='';document.head.append(script);}
      script.addEventListener('load',()=>window.AwnHeaderNotifications?.mount(header),{once:true});
    }
    document.querySelector('[data-shell-search]').addEventListener('keydown',(event)=>{
      if (event.key !== 'Enter') return;
      event.preventDefault();
      const query=event.target.value.trim();
      if (!query) return;
      if(options.buttonNavigation){
        const target=[...sidebar.querySelectorAll('[data-view]')].find(entry=>entry.textContent.includes(query)||entry.dataset.searchAliases?.includes(query));
        if(target)target.click();else AwnUI.notify('لم يُعثر على قسم بهذا الاسم.');
        return;
      }
      const item=navigation.find((entry)=>entry.label.includes(query));
      const original=item && sidebar.querySelector(admin ? `[data-view="${item.id}"]` : `[data-path="${item.id}"]`);
      const target=original || [...sidebar.querySelectorAll('[data-path]')].find(entry =>
        entry.textContent.includes(query) || entry.dataset.searchAliases?.includes(query));
      if(target)target.click();
      else if(roleKey!=='teacher')AwnUI.notify('لم يُعثر على قسم بهذا الاسم.');
    });
    function profile() {
      const user=AwnSession.current(); if (!user) return;
      document.querySelectorAll('[data-user-name],[data-admin-name]').forEach((el)=>{el.textContent=user.name || user.username;});
      document.querySelectorAll('[data-user-role]').forEach((el)=>{el.textContent=AwnRoles.roleLabelFor(user);});
      document.querySelectorAll('[data-user-initials]').forEach((el)=>{el.textContent=(user.name || user.username).trim().split(/\s+/).slice(0,2).map((part)=>part[0]).join('');});
    }
    profile(); window.addEventListener('awn:session',profile);
    AwnSession.ready.then(profile);
  }
  window.AwnShell=Object.freeze({ mount });
})();
