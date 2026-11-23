/* Common controls and feedback. Domain features provide content, never their own dialog engine. */
(() => {
  let dialogSequence = 0;
  function enhance(root = document) {
    root.querySelectorAll('[data-permission]').forEach((element) => { element.hidden=!AwnRoles.can(element.dataset.permission); });
    root.querySelectorAll('main input:not([type="checkbox"]):not([type="radio"]), main select, main textarea, dialog input, dialog select').forEach((el) => el.classList.add('awn-control'));
    root.querySelectorAll('main table').forEach((el) => el.classList.add('awn-table'));
    root.querySelectorAll('main button[type="submit"], .admin-primary-button, .admin-secondary-button').forEach((el) => el.classList.add('awn-button'));
  }
  function setBusy(button, busy) { button.disabled=busy; button.setAttribute('aria-busy',String(busy)); }
  function message(target, text, type = 'info') { target.textContent=text; target.classList.add('awn-message'); target.dataset.kind=type; target.setAttribute('role',type === 'error' ? 'alert' : 'status'); target.hidden=!text; }
  function empty(target, text = 'لا توجد بيانات لعرضها.') { target.replaceChildren(); const p=document.createElement('p'); p.className='awn-empty'; p.textContent=text; target.append(p); }
  async function dialog(options = {}) {
    if (window.Swal?.fire) return window.Swal.fire({ confirmButtonColor:'#7d2442', cancelButtonColor:'#76646c', ...options, customClass:{ popup:'awn-dialog', ...(options.customClass || {}) } });
    const modal=document.createElement('dialog'); modal.className='awn-native-dialog awn-dialog';
    const form=document.createElement('form'); form.method='dialog';
    const title=document.createElement('h2'); title.textContent=options.title || ''; title.id='awn-dialog-title-'+(++dialogSequence); modal.setAttribute('aria-labelledby',title.id); form.append(title);
    if (options.html) { const content=document.createElement('div'); content.innerHTML=options.html; form.append(content); }
    else if (options.text) { const p=document.createElement('p'); p.textContent=options.text; form.append(p); }
    let input;
    if (options.input) {
      const label=document.createElement('label'); label.textContent=options.inputLabel || options.title || '';
      input=document.createElement(options.input === 'textarea' ? 'textarea' : options.input === 'select' ? 'select' : 'input');
      if (options.input === 'select') Object.entries(options.inputOptions || {}).forEach(([value,text]) => { const option=document.createElement('option'); option.value=value; option.textContent=text; input.append(option); });
      else input.type=options.input === 'textarea' ? '' : options.input;
      input.value=options.inputValue || ''; input.placeholder=options.inputPlaceholder || ''; input.className='awn-control'; label.append(input); form.append(label);
    }
    const actions=document.createElement('div'); actions.className='awn-dialog-actions';
    const confirm=document.createElement('button'); confirm.type='submit'; confirm.className='awn-button'; confirm.textContent=options.confirmButtonText || 'حسنًا'; actions.append(confirm);
    if (options.showCancelButton) { const cancel=document.createElement('button'); cancel.type='button'; cancel.textContent=options.cancelButtonText || 'إلغاء'; cancel.className='awn-button'; cancel.addEventListener('click',()=>modal.close('cancel')); actions.append(cancel); }
    form.append(actions); modal.append(form); document.body.append(modal);
    return new Promise((resolve) => {
      let result={isConfirmed:false,isDismissed:true};
      form.addEventListener('submit',async (event) => { event.preventDefault(); if (!form.reportValidity()) return; const value=options.preConfirm ? await options.preConfirm(input?.value) : input?.value; if (value === false) return; result={isConfirmed:true,isDismissed:false,value}; modal.close('confirm'); });
      modal.addEventListener('close',()=>{ modal.remove(); resolve(result); },{once:true});
      modal.showModal();
      if (options.timer) setTimeout(()=>{ if (modal.isConnected) modal.close('timer'); },options.timer);
    });
  }
  // A nonblocking notification preserves the caller's form and focus.
  function notify(target, text, kind = 'info') {
    let host;
    // Successes and warnings are announced on the page, not inside a section that is about to re-render.
    // Errors stay next to the form the user is correcting.
    if (target?.nodeType === 1 && (kind === 'success' || kind === 'warning')) { const message = String(text ?? ''); text = kind; target = message; }
    if (target?.nodeType === 1) host = target;
    else {
      kind = text || 'info'; text = String(target ?? '');
      host = document.querySelector('[data-awn-toast-stack]');
      if (!host) {
        host = document.createElement('section'); host.dataset.awnToastStack = '';
        host.className = 'awn-toast-stack'; host.setAttribute('aria-label', 'الإشعارات'); document.body.append(host);
      }
    }
    kind = ['info', 'success', 'warning', 'error'].includes(kind) ? kind : 'info';
    host.querySelector(':scope > [data-awn-feedback]')?.remove();
    const banner = document.createElement('div'); banner.className = 'awn-banner'; banner.dataset.awnFeedback = ''; banner.dataset.kind = kind;
    banner.setAttribute('role', kind === 'error' ? 'alert' : 'status'); banner.setAttribute('aria-atomic', 'true');
    const message = document.createElement('span'); message.textContent = String(text ?? '');
    const close = document.createElement('button'); close.type = 'button'; close.className = 'awn-banner__close'; close.textContent = '×'; close.setAttribute('aria-label', 'إغلاق الإشعار');
    close.addEventListener('click', () => banner.remove()); banner.append(message, close); host.prepend(banner);
    if (kind === 'success' && host.hasAttribute('data-awn-toast-stack')) setTimeout(() => banner.remove(), 6000);
    return Promise.resolve({ isConfirmed: true, isDismissed: false });
  }
  function confirmAction({ title = 'تأكيد الإجراء', body = '', confirmLabel = 'تأكيد', danger = false } = {}) {
    const previous = document.activeElement;
    const modal = document.createElement('dialog'); modal.className = 'awn-dialog awn-confirm-dialog';
    const heading = document.createElement('h2'); heading.id = `awn-confirm-${++dialogSequence}`; heading.textContent = title;
    const description = document.createElement('p'); description.id = `${heading.id}-description`; description.textContent = body;
    modal.setAttribute('aria-labelledby', heading.id); modal.setAttribute('aria-describedby', description.id);
    const form = document.createElement('form'); form.method = 'dialog'; form.dataset.ignoreDirty = '';
    const actions = document.createElement('div'); actions.className = 'awn-dialog-actions';
    const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'awn-btn awn-btn--secondary'; cancel.textContent = 'إلغاء';
    const accept = document.createElement('button'); accept.type = 'submit'; accept.className = `awn-btn ${danger ? 'awn-btn--danger' : 'awn-btn--primary'}`; accept.textContent = confirmLabel;
    actions.append(cancel, accept); form.append(heading, description, actions); modal.append(form); document.body.append(modal);
    return new Promise((resolve) => {
      let accepted = false;
      cancel.addEventListener('click', () => modal.close('cancel'));
      form.addEventListener('submit', (event) => { event.preventDefault(); accepted = true; modal.close('confirm'); });
      modal.addEventListener('cancel', () => { accepted = false; });
      modal.addEventListener('close', () => { modal.remove(); if (previous?.isConnected) previous.focus(); resolve(accepted); }, { once: true });
      modal.showModal(); (danger ? cancel : accept).focus();
    });
  }
  window.AwnUI=Object.freeze({ enhance,setBusy,message,empty,dialog,notify,confirm:confirmAction });
  document.addEventListener('DOMContentLoaded',() => enhance());
})();
