/* Shared session lifecycle. Server validation is authoritative in connected mode. */
(() => {
  const KEY = 'awn_session';
  const roles = window.AwnRoles;
  function sanitize(raw) {
    if (!raw || !raw.username || !roles.definitions[raw.role] || raw.isActive === false) return null;
    return { username:String(raw.username), name:String(raw.name || ''), role:raw.role, ...(raw.id !== undefined ? { id:raw.id } : {}), ...(raw.organization ? { organization:String(raw.organization) } : {}), ...(raw.school ? { school:String(raw.school) } : {}), ...(raw.schoolId ? { schoolId:String(raw.schoolId) } : {}), ...(raw.organizationId ? { organizationId:String(raw.organizationId) } : {}), ...(raw.timeZone ? { timeZone:String(raw.timeZone) } : {}), ...(raw.mustChangePassword === true ? { mustChangePassword:true } : {}), ...(Array.isArray(raw.departments) ? { departments:raw.departments.filter((d) => typeof d === 'string') } : {}) };
  }
  function current() { return sanitize(AwnUtils.storage.read(KEY)); }
  function set(raw) { const user=sanitize(raw); if (!user) throw new Error('AUTH_RESPONSE_INVALID'); AwnUtils.storage.write(KEY,user); window.dispatchEvent(new CustomEvent('awn:session',{ detail:user })); return user; }
  function clear() { AwnUtils.storage.remove(KEY); window.dispatchEvent(new CustomEvent('awn:session',{detail:null})); }
  function requireRole(expected = roles.pageRole()) {
    const user=current();
    if (user && (!expected || (expected === "operations" ? roles.operations.includes(user.role) : user.role === expected))) return true;
    location.replace(roles.dashboardFor(user));
    return false;
  }
  async function refresh() {
    if (!AWN_CONFIG.apiBaseUrl) {
      if (!AWN_CONFIG.demoMode) { clear(); return null; }
      const user=current();
      const users=AwnUtils.storage.read('awn_users',[]);
      if (user && Array.isArray(users) && users.some((entry) => entry.username === user.username && (entry.isActive === false || entry.role !== user.role))) { clear(); return null; }
      return user;
    }
    try { const payload=await AwnHttp.data('/api/auth/me',{skipUnauthorized:true}); return set(payload?.user ?? payload); }
    catch (error) { clear(); if (error.status !== 401) window.dispatchEvent(new CustomEvent('awn:session-error',{detail:error})); return null; }
  }
  async function login(username,password,{signal}={}) {
    if (AWN_CONFIG.apiBaseUrl) {
      const payload=await AwnHttp.data('/api/auth/login',{method:'POST',body:JSON.stringify({username,password}),signal,skipUnauthorized:true});
      return set(payload?.user ?? payload);
    }
    if (!AWN_CONFIG.demoMode) throw new Error('AUTH_API_NOT_CONFIGURED');
    const users=await AwnDemo.collection("awn_users","users.json");
    const user=users.find((entry) => String(entry.username).trim().toLowerCase() === String(username).trim().toLowerCase() && String(entry.password) === String(password) && entry.isActive !== false);
    if (!user) throw new Error('بيانات الدخول غير صحيحة');
    return set(user);
  }
  const draftProviders = () => [window.AwnAcademicSetup,window.AwnPeople,window.AwnEnrollments,window.AwnSchoolLinks,window.AwnTimetable,window.AwnSchoolWorkflows,window.AwnFinance,window.AwnAssessment,window.AwnLearning,window.AwnGrading,window.AwnUnsavedDrafts].filter(p=>p?.canLeave);
  function canLeave(){return draftProviders().every(p=>p.canLeave());}
  function commitLeave(){for(const provider of draftProviders())provider.commitLeave?.();}
  async function logout() {
    if(!canLeave())return false;
    if (AWN_CONFIG.apiBaseUrl) {
      try { await AwnHttp.request('/api/auth/logout',{method:'POST',skipUnauthorized:true}); }
      catch (error) { if (error.status !== 401) { window.AwnUI?.notify('تعذر إنهاء الجلسة على الخادم. أعد المحاولة.','error'); return false; } }
    }
    commitLeave(); clear(); location.assign('index.html'); return true;
  }
  // Password dialog: forced while the account holds a temporary password, otherwise opened from the sidebar.
  const passwordStyle=`.awn-password-dialog{border:0;border-radius:16px;padding:0;width:min(440px,calc(100vw - 32px));box-shadow:0 24px 60px rgba(15,23,42,.25);color:var(--color-text,#1f2937);background:var(--color-surface,#fff);font-family:var(--font-family-base,inherit)}
.awn-password-dialog::backdrop{background:rgba(15,23,42,.55)}.awn-password-dialog form{display:grid;gap:14px;padding:24px}.awn-password-dialog h2{margin:0;font-size:1.2rem}
.awn-password-dialog p{margin:0;color:var(--color-text-secondary,#4b5563);line-height:1.7;font-size:.92rem}.awn-password-dialog label{display:grid;gap:6px;font-weight:600;font-size:.9rem}
.awn-password-dialog input{min-height:44px;padding:8px 12px;border:1px solid var(--color-border-strong,#cbd5e1);border-radius:10px;font:inherit}.awn-password-dialog input:focus{outline:2px solid var(--color-brand,#8a1538);outline-offset:1px}
.awn-password-dialog [role=alert]{color:var(--color-danger,#b42318);font-weight:600}.awn-password-dialog__actions{display:flex;gap:10px;justify-content:flex-start;flex-wrap:wrap}
.awn-password-dialog button{min-height:44px;padding:8px 18px;border-radius:10px;font:inherit;font-weight:700;cursor:pointer;border:1px solid var(--color-border,#e2e8f0);background:var(--color-surface,#fff);color:inherit}
.awn-password-dialog button[type=submit]{background:var(--color-brand,#8a1538);border-color:var(--color-brand,#8a1538);color:#fff}.awn-password-dialog button:disabled{opacity:.6;cursor:wait}`;
  function openPasswordDialog({forced=false}={}) {
    if (!AWN_CONFIG.apiBaseUrl || document.querySelector('.awn-password-dialog[open]')) return;
    if (!document.getElementById('awn-password-style')) { const style=document.createElement('style'); style.id='awn-password-style'; style.textContent=passwordStyle; document.head.append(style); }
    const dialog=document.createElement('dialog');
    dialog.className='awn-password-dialog'; dialog.setAttribute('aria-labelledby','awn-password-title'); dialog.dir='rtl';
    dialog.innerHTML=`<form novalidate><h2 id="awn-password-title">${forced?'غيّر كلمة المرور المؤقتة':'تغيير كلمة المرور'}</h2>
<p>${forced?'حسابك يستخدم كلمة مرور مؤقتة أصدرتها الإدارة. اختر كلمة مرور خاصة بك لمتابعة العمل.':'ستنتهي جلساتك المفتوحة على الأجهزة الأخرى بعد التغيير.'}</p>
<label>كلمة المرور الحالية<input type="password" name="current" autocomplete="current-password" required></label>
<label>كلمة المرور الجديدة<input type="password" name="next" autocomplete="new-password" minlength="10" required aria-describedby="awn-password-hint"></label>
<p id="awn-password-hint">10 أحرف على الأقل، تجمع بين حروف وأرقام، ولا تحتوي على اسم الدخول.</p>
<label>تأكيد كلمة المرور الجديدة<input type="password" name="confirm" autocomplete="new-password" required></label>
<p role="alert" data-password-error hidden></p>
<div class="awn-password-dialog__actions"><button type="submit">حفظ كلمة المرور</button>${forced?'<button type="button" data-password-logout>تسجيل الخروج</button>':'<button type="button" data-password-cancel>إلغاء</button>'}</div></form>`;
    document.body.append(dialog);
    const form=dialog.querySelector('form'), error=dialog.querySelector('[data-password-error]'), submit=form.querySelector('[type=submit]');
    const fail=(message)=>{error.textContent=message;error.hidden=false;};
    dialog.addEventListener('cancel',(event)=>{ if (forced) event.preventDefault(); });
    dialog.addEventListener('close',()=>dialog.remove());
    dialog.querySelector('[data-password-cancel]')?.addEventListener('click',()=>dialog.close());
    dialog.querySelector('[data-password-logout]')?.addEventListener('click',()=>logout());
    form.addEventListener('submit',async (event)=>{
      event.preventDefault(); error.hidden=true;
      const currentPassword=form.current.value, newPassword=form.next.value;
      if (!currentPassword || !newPassword) return fail('أدخل كلمة المرور الحالية والجديدة.');
      if (newPassword.length<10) return fail('كلمة المرور الجديدة يجب ألا تقل عن 10 أحرف.');
      if (newPassword!==form.confirm.value) return fail('تأكيد كلمة المرور لا يطابق الكلمة الجديدة.');
      submit.disabled=true;
      try {
        const payload=await AwnHttp.data('/api/auth/password',{method:'POST',body:JSON.stringify({currentPassword,newPassword}),skipUnauthorized:true});
        if (payload?.signedOut) { clear(); location.assign('index.html'); return; }
        set(payload?.user ?? payload);
        window.AwnUI?.notify?.('تم تغيير كلمة المرور.','success');
        dialog.close();
        if (forced) location.reload();
      } catch (problem) { fail(problem?.message || 'تعذر تغيير كلمة المرور. حاول مرة أخرى.'); }
      finally { submit.disabled=false; }
    });
    dialog.showModal(); form.current.focus();
  }
  document.addEventListener('click',(event)=>{
    if (!event.target.closest('[data-change-password]')) return;
    event.preventDefault(); openPasswordDialog();
  });
  const ready = refresh().then((user) => {
    const expected=roles.pageRole();
    if (expected && !requireRole(expected)) return null;
    document.documentElement.dataset.authState='ready';
    if (user?.mustChangePassword && expected) openPasswordDialog({forced:true});
    return user;
  });
  if (roles.pageRole()) document.documentElement.dataset.authState='checking';
  window.AwnSession=Object.freeze({ current,set,clear,refresh,login,logout,requireRole,ready,canLeave,commitLeave,changePassword:()=>openPasswordDialog() });
  // Any page behind sign-in (role dashboards and the section portal) returns to sign-in with a reason.
  const publicPage = () => ['', 'index.html', 'about.html'].includes(location.pathname.split('/').pop());
  window.addEventListener('awn:unauthorized',() => { clear(); if (!publicPage()) location.replace('index.html?expired=1'); });
  document.addEventListener('click',(event) => {
    if (!event.target.closest('[data-logout], [data-admin-logout]')) return;
    event.preventDefault(); event.stopImmediatePropagation(); logout();
  },true);
})();
