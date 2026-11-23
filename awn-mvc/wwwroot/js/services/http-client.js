/* One HTTP boundary for credentials, envelopes, server failures and expired sessions. */
(() => {
  class ApiError extends Error { constructor(message, status = 0, code = 'API_ERROR') { super(message); this.name='ApiError'; this.status=status; this.code=code; } }
  async function request(path, options = {}) {
    const base = window.AWN_CONFIG?.apiBaseUrl;
    if (!base) throw new ApiError('API_NOT_CONFIGURED');
    if (!/^\/api\//.test(path)) throw new ApiError('API_PATH_INVALID');
    const { skipUnauthorized = false, timeoutMs = 15000, ...settings } = options;
    const headers = new Headers(settings.headers || {});
    headers.set('Accept','application/json');
    const isForm = settings.body instanceof FormData;
    if (settings.body !== undefined && !isForm) {
      headers.set('Content-Type','application/json');
      if (typeof settings.body !== 'string') settings.body = JSON.stringify(settings.body);
    }
    // The backend can inject its anti-forgery token without modifying feature code.
    const csrf = document.querySelector('meta[name="awn-csrf-token"]')?.content;
    if (csrf && !['GET','HEAD'].includes((settings.method || 'GET').toUpperCase())) headers.set('X-XSRF-TOKEN',csrf);
    const controller=new AbortController();
    const abort=()=>controller.abort(settings.signal?.reason);
    if (settings.signal?.aborted) abort();
    settings.signal?.addEventListener('abort',abort,{once:true});
    let timedOut=false;
    const timer=setTimeout(()=>{timedOut=true;controller.abort();},timeoutMs);
    let res;
    try { res = await fetch(base + path, { ...settings, signal:controller.signal, headers, credentials:'include' }); }
    catch (error) {
      if (timedOut) throw new ApiError('انتهت مهلة الاتصال بالخادم',0,'TIMEOUT');
      if (error.name === 'AbortError') throw error;
      throw new ApiError('تعذر الاتصال بالخادم',0,'NETWORK_ERROR');
    } finally { clearTimeout(timer); settings.signal?.removeEventListener('abort',abort); }
    const refreshedCsrf = res.headers?.get('X-XSRF-TOKEN');
    if (refreshedCsrf) { const meta = document.querySelector('meta[name="awn-csrf-token"]'); if (meta) meta.content = refreshedCsrf; }
    if (res.status === 401 && !skipUnauthorized) window.dispatchEvent(new CustomEvent('awn:unauthorized'));
    let payload = null;
    if (res.status !== 204) {
      try { payload = await res.json(); } catch { if (res.ok) throw new ApiError('استجابة الخادم غير صالحة',res.status,'INVALID_RESPONSE'); }
    }
    if (!res.ok) { const error=new ApiError(payload?.message || `API_${res.status}`,res.status); error.conflicts=Array.isArray(payload?.conflicts)?payload.conflicts:[]; throw error; }
    if (payload?.success === false) throw new ApiError(payload.message || 'تعذر تنفيذ الطلب',res.status,'API_REJECTED');
    // nextCursor sits beside data when data is a plain list (the admin audit log's cursor paging).
    return payload && typeof payload.success === 'boolean' ? { success:true, data:payload.data ?? null, message:payload.message || '', ...(payload.nextCursor !== undefined ? { nextCursor:payload.nextCursor } : {}) } : { success:true, data:payload, message:'' };
  }
  const dirtyForms = new WeakSet();
  function isTrackedForm(form) {
    if (!form || !(form instanceof HTMLFormElement)) return false;
    if (form.hasAttribute('data-login-form') || form.hasAttribute('data-auth-form') || form.hasAttribute('data-ignore-dirty')) return false;
    if (form.closest('[data-gr-host],[data-lw-host],[data-as-host],[data-fin-host],[data-wf-host],[data-school-admin-workspace],[data-people-workspace],[data-enrollment-workspace],[data-links-workspace],[data-timetable-workspace]')) return false;
    return true;
  }
  function isFormVisible(form) {
    if (!form || !document.body.contains(form)) return false;
    if (form.closest('[hidden]')) return false;
    let cur = form;
    while (cur && cur !== document.body) {
      if (cur.style && cur.style.display === 'none') return false;
      cur = cur.parentElement;
    }
    return true;
  }
  function hasDirty(scope = document) {
    const root = scope || document;
    const forms = root instanceof HTMLFormElement ? [root] : Array.from(root.querySelectorAll?.('form') || []);
    return forms.some((f) => isTrackedForm(f) && isFormVisible(f) && dirtyForms.has(f));
  }
  function markClean(scope = document) {
    if (!scope) return;
    if (scope instanceof HTMLFormElement) {
      dirtyForms.delete(scope);
      return;
    }
    Array.from(scope.querySelectorAll?.('form') || []).forEach((f) => dirtyForms.delete(f));
  }
  function canLeave(scope = document) {
    return !hasDirty(scope) || (typeof window.confirm === 'function' && window.confirm('لديك تعديلات غير محفوظة. هل تريد المغادرة وتجاهل التغييرات؟'));
  }
  function confirmLeave(scope = document) {
    if (!hasDirty(scope)) return true;
    const ok = typeof window.confirm === 'function'
      ? window.confirm('لديك مسودة أو تعديلات غير محفوظة في النموذج الحالي. هل تريد المغادرة وتجاهل التغييرات؟')
      : true;
    if (ok) markClean(scope);
    return ok;
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('input', (e) => {
      const form = e.target?.closest?.('form');
      if (isTrackedForm(form)) dirtyForms.add(form);
    }, true);
    document.addEventListener('change', (e) => {
      const form = e.target?.closest?.('form');
      if (isTrackedForm(form)) dirtyForms.add(form);
    }, true);
    document.addEventListener('reset', (e) => {
      const form = e.target?.closest?.('form');
      if (form) dirtyForms.delete(form);
    }, true);
    window.addEventListener('beforeunload', (e) => {
      if (hasDirty(document)) {
        e.preventDefault();
        e.returnValue = '';
      }
    });
  }
  window.AwnUnsavedDrafts = Object.freeze({ hasDirty, markClean, confirmLeave, canLeave: () => canLeave(document), commitLeave: () => markClean(document) });

  async function data(path, options) {
    // Only the feature that saved a form may mark that form clean. An unrelated
    // notification, file upload or failed multi-step save must not clear all drafts.
    const res = await request(path, options);
    return res.data;
  }
  async function post(path, body, options = {}) {
    const rawBody = body === undefined ? undefined : (typeof body === 'string' || body instanceof FormData ? body : JSON.stringify(body));
    return data(path, { ...options, method: 'POST', body: rawBody });
  }
  async function put(path, body, options = {}) {
    const rawBody = body === undefined ? undefined : (typeof body === 'string' || body instanceof FormData ? body : JSON.stringify(body));
    return data(path, { ...options, method: 'PUT', body: rawBody });
  }
  async function del(path, options = {}) { return data(path, { ...options, method: 'DELETE' }); }
  window.AwnHttp = Object.freeze({ request, data, post, put, delete: del, ApiError, response:window.AwnUtils.response });
})();
