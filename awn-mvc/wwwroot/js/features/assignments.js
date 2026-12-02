/* Shared teacher/student workspace. All interactions stay inside this event boundary. */
window.AwnAssignments = (() => {
  const labels = { draft: 'مسودة', submitted: 'بانتظار التصحيح', graded: 'تم التصحيح', returned: 'أُعيد للتعديل' };
  const esc = value => AwnUtils.escapeHtml(String(value ?? '')).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const unwrap = response => { if (!response.success) throw new Error(response.message); return response.data; };
  let root, items = [], submissions = [], selected = null, attachment, teacherAttachment, editing = false, generation = 0;
  const teacher = () => AwnSession.current()?.role === 'teacher';
  const message = (text, error = false) => {
    const node = root?.querySelector('[data-assignment-status]');
    if (node) { node.textContent = text; node.dataset.error = String(error); node.focus(); }
  };
  function mount() {
    root = document.getElementById('assignment-workspace');
    if (!root) return false;
    if (!root.dataset.bound) {
      root.dataset.bound = 'true';
      root.addEventListener('click', click);
      root.addEventListener('submit', submit);
      root.addEventListener('change', change);
    }
    return true;
  }
  const badge = row => `<span class="assignment-badge" data-state="${esc(row?.status)}">${labels[row?.status] || 'لم يُسلّم'}</span>`;
  const button = (action, text, id = '', primary = false) => `<button type="button" data-assignment-action="${action}" data-id="${esc(id)}" class="${primary ? 'assignment-primary' : ''}">${text}</button>`;
  function fileMarkup(file, removable = false, kind = 'submission') {
    if (!file) return kind==='teacher'?'<small>لا يوجد مرفق للواجب.</small>':'<small>لا يوجد مرفق. يمكنك كتابة الإجابة أو إضافة ملف.</small>';
    return `<div class="assignment-attachment"><span>${esc(file.name)} · ${Math.ceil(file.size / 1024)} كيلوبايت</span>${button(kind==='teacher'?'teacher-download':'download', 'تنزيل المرفق')}${removable ? button(kind==='teacher'?'remove-teacher-file':'remove-file', 'إزالة المرفق') : ''}</div><div data-file-preview="${kind}"></div>`;
  }
  function preview(file,kind='submission') {
    const slot = root.querySelector(`[data-file-preview="${kind}"]`);
    if (slot && file && /^image\/(jpeg|png|webp)$/.test(file.type) && file.data.startsWith('data:' + file.type + ';base64,')) {
      const image = document.createElement('img'); image.src = file.data; image.alt = 'معاينة المرفق: ' + file.name;
      image.className = 'assignment-preview'; slot.append(image);
    }
  }
  function editor(item = {}) {
    teacherAttachment=item.attachment || null;
    return `<form class="assignment-editor" data-assignment-form="assignment"><h3>${item.id ? 'تعديل الواجب' : 'واجب جديد'}</h3><div class="assignment-form-grid">
      <label>عنوان الواجب<input name="title" required maxlength="160" value="${esc(item.title)}"></label>
      <label>المادة<input name="subject" required maxlength="100" value="${esc(item.subject)}"></label>
      <label>آخر موعد للتسليم<input name="dueDate" type="date" required value="${esc(item.dueDate)}"></label>
      <label>العلامة القصوى<input name="maxScore" type="number" min="1" max="1000" step="any" required value="${esc(item.maxScore || 100)}"></label>
      <label class="assignment-wide">تعليمات الواجب<textarea name="instructions" rows="4" maxlength="6000">${esc(item.instructions)}</textarea></label>
      <div class="assignment-wide"><label>صورة أو ملف للواجب (اختياري)<input data-assignment-file type="file" accept=".pdf,.doc,.docx,.txt,.jpg,.jpeg,.png,.webp"></label><small>مرفق واحد: صورة JPG/PNG/WebP أو PDF/Word/TXT حتى 1 ميغابايت. يُتاح للطالب بعد حفظ الواجب.</small><div data-teacher-attachment>${fileMarkup(teacherAttachment,true,'teacher')}</div></div>
      ${item.id ? `<label>حالة الواجب<select name="archived"><option value="false" ${!item.archived ? 'selected' : ''}>مفتوح للتسليم</option><option value="true" ${item.archived ? 'selected' : ''}>مؤرشف</option></select></label>` : ''}
      </div><small>واجب عام لحسابات الطلاب في العرض المحلي. إسناد الشعب ليس ضمن هذه الخطوة.</small><div class="assignment-actions"><button class="assignment-primary" type="submit">حفظ الواجب</button>${button('cancel', 'إلغاء')}</div></form>`;
  }
  function studentDetail(item) {
    const row = submissions.find(row => row.assignmentId === item.id);
    const writable = !item.archived && (!row || ['draft', 'returned'].includes(row.status));
    attachment = row?.attachment || null;
    return `<article class="assignment-card"><div class="assignment-meta"><h3>${esc(item.title)}</h3>${badge(row)}</div><small>${esc(item.subject)} · الموعد: ${esc(item.dueDate)} · العلامة القصوى: ${esc(item.maxScore || 100)}</small><p>${esc(item.instructions || 'لا توجد تعليمات إضافية.')}</p>
      ${item.attachment?`<section class="assignment-feedback"><h3>مرفق المعلم</h3>${fileMarkup(item.attachment,false,'teacher')}</section>`:''}
      ${row?.late ? '<span class="assignment-badge">تسليم متأخر</span>' : ''}
      ${row?.feedback || row?.previousFeedback ? `<div class="assignment-feedback"><strong>ملاحظات المعلم</strong><p>${esc(row.feedback || row.previousFeedback)}</p></div>` : ''}
      ${row?.status === 'graded' ? `<p><strong>العلامة: ${esc(row.score)} / ${esc(item.maxScore || 100)}</strong></p>` : ''}
      ${item.archived ? '<p class="assignment-notice">الواجب مؤرشف؛ لا يقبل تسليمًا جديدًا.</p>' : ''}
      ${writable ? `<form data-assignment-form="submission" class="assignment-editor"><label>إجابتك<textarea name="text" rows="6" maxlength="6000">${esc(row?.text)}</textarea></label>
        <div class="assignment-form-grid"><label>ملف أو صورة<input data-assignment-file type="file" accept="application/pdf,image/jpeg,image/png,image/webp"></label><label>التقاط صورة بالكاميرا<input data-assignment-file type="file" accept="image/jpeg,image/png,image/webp" capture="environment"></label></div>
        <small>مرفق واحد، PDF أو JPG/PNG/WebP حتى 1 ميغابايت. اختيار ملف جديد يستبدل المرفق الحالي.</small><div data-attachment>${fileMarkup(attachment, true)}</div>
        <label>تأكيد التسليم<select name="confirm"><option value="">اختر عند التسليم النهائي</option><option value="yes">راجعت الإجابة وأوافق على تسليمها</option></select></label>
        <small>حفظ المسودة لا يرسلها للمعلم. بعد التسليم لا يمكن تعديلها حتى يعيدها المعلم.</small><div class="assignment-actions"><button type="submit" name="intent" value="draft">حفظ مسودة</button><button type="submit" name="intent" value="submit" class="assignment-primary">تسليم الواجب</button></div></form>` : `<p>${esc(row?.text || '')}</p>${fileMarkup(attachment)}`}
      ${button('back', 'العودة إلى الواجبات')}</article>`;
  }
  function teacherDetail(item) {
    return `<article class="assignment-card"><h3>${esc(item.title)}</h3><small>${esc(item.subject)} · ${esc(item.dueDate)} · من ${esc(item.maxScore || 100)}</small><p>${esc(item.instructions)}</p>${item.attachment?`<section><h3>مرفق الواجب</h3>${fileMarkup(item.attachment,false,'teacher')}</section>`:''}<div class="assignment-actions">${button('edit', 'تعديل الواجب')}${button('back', 'العودة إلى القائمة')}</div></article>
      <h3>تسليمات الطلاب (${submissions.length})</h3>${submissions.length ? submissions.map(row => `<article class="assignment-card"><div class="assignment-meta"><h3>${esc(row.studentName)}</h3>${badge(row)}</div><small>الحساب: ${esc(row.studentId)} · ${esc(row.submittedAt ? new Date(row.submittedAt).toLocaleString('ar-JO-u-nu-latn') : '')}${row.late ? ' · متأخر' : ''}</small><p>${esc(row.text)}</p>${row.attachment ? button('student-file', 'تنزيل مرفق الطالب', row.studentId) : ''}
      ${row.status === 'returned' ? `<div class="assignment-feedback">${esc(row.feedback)}</div><small>بانتظار تعديل الطالب وإعادة التسليم.</small>` : `<form data-assignment-form="review" data-student="${esc(row.studentId)}" class="assignment-editor"><label>العلامة من ${esc(item.maxScore || 100)}<input name="score" type="number" min="0" max="${esc(item.maxScore || 100)}" step="any" value="${esc(row.score ?? '')}"></label><label>التغذية الراجعة<textarea name="feedback" maxlength="3000" rows="3">${esc(row.feedback)}</textarea></label><div class="assignment-actions"><button type="submit" name="intent" value="graded" class="assignment-primary">حفظ التصحيح وإظهاره للطالب</button><button type="submit" name="intent" value="returned" formnovalidate>إعادة للتعديل</button></div></form>`}</article>`).join('') : '<p class="assignment-notice">لا توجد تسليمات بعد. المسودات لا تظهر للمعلم.</p>'}`;
  }
  async function render() {
    if (!mount()) return;
    const version = ++generation;
    root.innerHTML = '<p role="status">جارٍ تحميل الواجبات…</p>';
    try {
      if (!AwnDemo.enabled()) {
        root.innerHTML = '<p class="assignment-notice">دورة التسليم والتصحيح متاحة في النسخة التجريبية المحلية. لم تُربط هذه الدورة بالخادم بعد.</p>'; return;
      }
      const loaded = unwrap(await AssignmentService.list());
      items = teacher() ? loaded.filter(item => item.teacherId ? item.teacherId === AwnSession.current().username : AwnSession.current().username === 'teacher') : loaded;
      const rows = unwrap(await AssignmentWorkflow.list(teacher() && selected ? selected : undefined));
      if (version !== generation) return;
      submissions = rows;
      const item = items.find(item => item.id === selected);
      teacherAttachment=item?.attachment || null;
      root.innerHTML = `<div class="assignment-toolbar"><h2>${teacher() ? 'الواجبات والتصحيح' : 'واجباتي وتسليماتي'}</h2>${teacher() ? button('new', 'إضافة واجب', '', true) : ''}${button('refresh', 'تحديث')}</div><p class="assignment-notice">عرض محلي: تُحفظ الواجبات والتسليمات في هذا المتصفح. لتجربة الدورة بدّل بين حساب المعلم والطالب على العنوان نفسه.</p><p class="assignment-status" data-assignment-status role="status" aria-live="polite" tabindex="-1"></p>
        ${editing && teacher() ? editor(item) : item ? teacher() ? teacherDetail(item) : studentDetail(item) : items.length ? items.map(item => {
          const row = submissions.find(row => row.assignmentId === item.id);
          return `<article class="assignment-card"><div class="assignment-meta"><h3>${esc(item.title)}</h3>${teacher() ? `<span class="assignment-badge">${item.archived ? 'مؤرشف' : 'مفتوح'}</span>` : badge(row)}</div><small>${esc(item.subject)} · موعد التسليم: ${esc(item.dueDate)}</small><div>${button('open', teacher() ? 'التفاصيل والتسليمات' : 'فتح الواجب', item.id, true)}</div></article>`;
        }).join('') : '<p class="assignment-notice">لا توجد واجبات حاليًا.</p>'}`;
      if (item && !teacher()) preview(attachment);
      preview(teacherAttachment,'teacher');
    } catch (error) {
      root.innerHTML = `<p class="assignment-status" role="alert">${esc(error.message)}</p>${button('refresh', 'إعادة المحاولة')}`;
    }
  }
  function download(file) {
    if (!file || !Object.values(AssignmentService.attachmentTypes).includes(file.type) || !file.data.startsWith('data:' + file.type + ';base64,')) throw new Error('تعذر قراءة المرفق.');
    const link = document.createElement('a'); link.href = file.data; link.download = file.name; document.body.append(link); link.click(); link.remove();
  }
  async function click(event) {
    event.stopPropagation();
    const target = event.target.closest('[data-assignment-action]'); if (!target) return;
    event.preventDefault();
    const action = target.dataset.assignmentAction;
    try {
      if (action === 'download') return download(attachment);
      if (action === 'teacher-download') return download(teacherAttachment);
      if (action === 'student-file') return download(submissions.find(row => row.studentId === target.dataset.id)?.attachment);
      if (action === 'remove-file') {
        attachment = null; root.querySelector('[data-attachment]').innerHTML = fileMarkup(null);
        root.querySelectorAll('[data-assignment-file]').forEach(input => { input.value = ''; }); return;
      }
      if(action==='remove-teacher-file'){
        teacherAttachment=null;root.querySelector('[data-teacher-attachment]').innerHTML=fileMarkup(null,true,'teacher');
        root.querySelector('[data-assignment-file]').value='';return;
      }
      if (action === 'new') { selected = null; editing = true; }
      if (action === 'edit') editing = true;
      if (action === 'open') { selected = target.dataset.id; editing = false; }
      if (['back','cancel'].includes(action)) { selected = null; editing = false; }
      await render();
    } catch (error) { message(error.message, true); }
  }
  async function change(event) {
    event.stopPropagation();
    const input = event.target; if (!input.matches('[data-assignment-file]')) return;
    const file = input.files?.[0]; if (!file) return;
    const isTeacher=input.closest('form')?.dataset.assignmentForm==='assignment';
    const controls = [...root.querySelectorAll('button')]; controls.forEach(button => { button.disabled = true; });
    try {
      const type=file.type || (isTeacher?AssignmentService.attachmentTypes[file.name.split('.').pop().toLowerCase()]:null);
      if (file.size < 1 || file.size > 1024 * 1024 || !(isTeacher?Object.values(AssignmentService.attachmentTypes):['application/pdf','image/jpeg','image/png','image/webp']).includes(type)) throw new Error(isTeacher?'اختر صورة أو PDF/Word/TXT حتى 1 ميغابايت.':'اختر PDF أو JPG/PNG/WebP بحجم لا يتجاوز 1 ميغابايت.');
      const data = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error('تعذر قراءة الملف.')); reader.readAsDataURL(file.type?file:new Blob([file],{type})); });
      const chosen={ name:file.name,type,size:file.size,data };
      if(isTeacher){teacherAttachment=AssignmentService.validateAttachment(chosen);root.querySelector('[data-teacher-attachment]').innerHTML=fileMarkup(teacherAttachment,true,'teacher');preview(teacherAttachment,'teacher');}
      else{attachment=chosen;root.querySelector('[data-attachment]').innerHTML=fileMarkup(attachment,true);preview(attachment);}
      message(isTeacher?'تم اختيار المرفق. اضغط حفظ الواجب لحفظه وإتاحته للطالب.':'تم اختيار المرفق. احفظ المسودة أو سلّم الواجب لحفظه.');
    } catch (error) { input.value = ''; message(error.message, true); }
    finally { controls.forEach(button => { button.disabled = false; }); }
  }
  async function submit(event) {
    event.preventDefault(); event.stopPropagation();
    const form = event.target; if (!form.matches('[data-assignment-form]') || form.dataset.busy) return;
    const values = Object.fromEntries(new FormData(form));
    const intent = event.submitter?.value || 'draft';
    form.dataset.busy = 'true'; const controls = [...root.querySelectorAll('button')]; controls.forEach(button => { button.disabled = true; });
    try {
      if (form.dataset.assignmentForm === 'assignment') {
        const input = { ...values, attachment:teacherAttachment, archived: values.archived === 'true' };
        const response = selected ? await AssignmentWorkflow.update(selected, input) : await AssignmentService.create(input);
        selected = unwrap(response).id; editing = false;
      } else if (form.dataset.assignmentForm === 'submission') {
        if (intent === 'submit' && values.confirm !== 'yes') throw new Error('أكد مراجعة الإجابة قبل التسليم النهائي.');
        unwrap(await AssignmentWorkflow.save(selected, { text: values.text, attachment }, intent === 'submit'));
      } else {
        unwrap(await AssignmentWorkflow.review(selected, form.dataset.student, { ...values, status: intent }));
      }
      await render(); message(intent === 'submit' ? 'تم تسليم الواجب محليًا، وأصبح متاحًا للمعلم للتصحيح.' : 'تم الحفظ محليًا بنجاح.');
      await summary();
    } catch (error) { message(error.message, true); }
    finally { delete form.dataset.busy; controls.forEach(button => { button.disabled = false; }); }
  }
  async function summary() {
    const container = document.getElementById('student-assignments-container'); if (!container) return;
    try {
      const list = unwrap(await AssignmentService.list());
      const rows = AwnDemo.enabled() ? unwrap(await AssignmentWorkflow.list()) : [];
      container.innerHTML = list.length ? list.slice(0, 4).map(item => `<div class="assignment-card"><strong>${esc(item.title)}</strong>${badge(rows.find(row => row.assignmentId === item.id))}<a class="assignment-link" href="#view-assignments" data-open-assignment="${esc(item.id)}">فتح الواجب</a></div>`).join('') : '<p>لا توجد واجبات حاليًا.</p>';
      if (!container.dataset.bound) {
        container.dataset.bound = 'true';
        container.addEventListener('click', event => {
          const link = event.target.closest('[data-open-assignment]'); if (!link) return;
          event.preventDefault(); event.stopPropagation(); selected = link.dataset.openAssignment; editing = false; navigateTo('view-assignments'); render();
        });
      }
    } catch { container.textContent = 'تعذر تحميل الواجبات. افتح قسم الواجبات لإعادة المحاولة.'; }
  }
  document.addEventListener('DOMContentLoaded', async () => {
    await AwnSession.ready;
    if (!AwnSession.current() || !['student','teacher'].includes(AwnSession.current().role)) return;
    await render();
  });
  return Object.freeze({ render, summary });
})();
