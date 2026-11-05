window.AwnGradebook = (() => {
  const states = { draft: 'مسودة', submitted: 'بانتظار تدقيق المشرف', returned: 'أُعيد للمعلم', reviewed: 'بانتظار اعتماد المدير', published: 'منشور ومقفل' };
  const events = { schema:'تحديث مخطط التقييم', save: 'حفظ مسودة', submit: 'إرسال للتدقيق', audit: 'اجتياز التدقيق', return: 'إعادة للتعديل', publish: 'اعتماد ونشر', 'request-reopen': 'طلب فتح القفل', 'allow-reopen': 'السماح بفتح القفل', 'deny-reopen': 'رفض فتح القفل' };
  const esc = value => AwnUtils.escapeHtml(String(value ?? '')).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const unwrap = response => { if (!response.success) throw new Error(response.message); return response.data; };
  const role = () => AwnSession.current()?.role;
  const stamp = value => value ? new Date(value).toLocaleString('ar-JO', { timeZone: 'Asia/Amman' }) : '—';
  let root, selected = '', child = '', previewDocument=null, stageFilter='', gradeFilter='', programFilter='', data = { sheets: [], children: [] }, dirty = false;
  function announce(text, error = false) {
    const node = root?.querySelector('[data-grade-status]'); if (!node) return;
    node.textContent = text; node.dataset.error = String(error); node.focus();
  }
  const option = (value, text, current) => `<option value="${esc(value)}" ${value === current ? 'selected' : ''}>${esc(text)}</option>`;
  const title = sheet => `${sheet.subject} · ${sheet.className} · ${GradingPolicy.catalog.programs.find(item=>item.id===sheet.program)?.label || ''} · الفصل ${sheet.term} · ${sheet.year}`;
  const displayScore=(schema,value)=>value===null||value===''?'—':schema.mode==='descriptive'?(schema.levels.find(level=>level.id===value)?.label || '—'):value;
  const button = (action, label, primary = false) => `<button type="submit" name="action" value="${action}" class="${primary ? 'assignment-primary' : ''}">${label}</button>`;
  const DOC_TOKEN_KEY='awn_grade_certificate_tokens_v1';
  function certificateToken(sheet,row){const saved=AwnDemo.read(DOC_TOKEN_KEY,[]),tokens=Array.isArray(saved)?saved:[],match=tokens.find(item=>item.sheetId===sheet.id&&item.studentId===row.studentId);if(match)return match.token;const token='AWN-RESULT-'+(globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10));AwnDemo.write(DOC_TOKEN_KEY,[...tokens,{token,sheetId:sheet.id,studentId:row.studentId,issuedAt:new Date().toISOString()}]);return token;}
  function certificateUrl(token){const url=new URL(location.href);url.search='';url.searchParams.set('verify-grade',token);url.hash='view-grades';return url.href;}
  function certificate(sheet,row,verified=false){const token=certificateToken(sheet,row),url=certificateUrl(token);let qr='';if(typeof qrcode==='function'){try{const code=qrcode(0,'M');code.addData(url);code.make();qr=code.createSvgTag(3,8);}catch{qr='';}}return `<article class="grade-certificate"><strong class="grade-certificate-stamp">${verified?'نتيجة مطابقة لسجل العرض المحلي — ليست وثيقة رسمية':'معاينة تجريبية — ليست شهادة رسمية'}</strong><header><span>عوْن · ${verified?'التحقق من نتيجة منشورة':'بيان نتيجة طالب'}</span><h2>${esc(row.name)}</h2><p>${esc(sheet.className)} · ${esc(sheet.subject)}</p></header><dl><div><dt>السنة الدراسية</dt><dd>${esc(sheet.year)}</dd></div><div><dt>الفصل</dt><dd>${esc(sheet.term)}</dd></div><div><dt>حالة السجل</dt><dd>منشور ومقفل</dd></div><div><dt>تاريخ النشر</dt><dd>${esc(stamp(sheet.publishedAt))}</dd></div></dl><div class="grade-certificate-table">${table({...sheet,rows:[row]})}</div><div class="grade-certificate-verification"><div><strong>رمز تحقق تجريبي</strong><bdi dir="ltr">${esc(token)}</bdi><p>يفتح هذا الرمز تحققًا محليًا بعد تسجيل الدخول لحساب يملك صلاحية عرض النتيجة.</p></div><div class="grade-certificate-qr" role="img" aria-label="رمز تحقق محلي للنتيجة">${qr||'<span>QR غير متاح</span>'}</div></div><p class="assignment-notice">هذا الرمز لا يستخدم توقيعًا رقميًا أو اتصالًا بخدمة تحقق رسمية؛ النتيجة مستمدة من بيانات هذا المتصفح فقط.</p><div class="assignment-actions no-print"><button type="button" data-grade-doc-action="back">العودة للنتائج</button><button type="button" data-grade-doc-action="print">طباعة المعاينة</button></div></article>`;}
  function table(sheet, editable = false) {
    const schema=sheet.schema;if(!schema)return '<p class="assignment-notice">لم يُحدد مخطط تقييم لهذا الصف والمبحث والبرنامج بعد. يضبطه مسؤول النظام من «أنظمة التقييم» قبل إدخال النتائج.</p>';
    return `<div class="gradebook-table-wrap"><table class="gradebook-table"><caption>${esc(title(sheet))}</caption><thead><tr><th scope="col">الطالب</th>${schema.components.map(component => `<th scope="col">${esc(component.label)}${schema.mode==='numeric'?`<small>من ${esc(component.max)} · وزن ${esc(component.weight)}%</small>`:''}</th>`).join('')}<th scope="col">${schema.mode==='numeric'?'المجموع / '+esc(schema.totalMaximum):'حالة التقييم'}</th></tr></thead><tbody>${sheet.rows.map(row => `<tr data-student="${esc(row.studentId)}"><th scope="row">${esc(row.name)}${editable ? `<small class="assignment-muted">${esc(row.studentId)}</small>` : ''}</th>${row.scores.map((score, i) => `<td>${editable ? schema.mode==='descriptive'?`<select aria-label="${esc(row.name)} — ${esc(schema.components[i].label)}" data-score="${i}">${option('','لم يُقيّم',score ?? '')}${schema.levels.map(level=>option(level.id,level.label,score)).join('')}</select>`:`<input aria-label="${esc(row.name)} — ${esc(schema.components[i].label)}" type="number" min="0" max="${schema.components[i].max}" step="any" data-score="${i}" value="${esc(score ?? '')}">` : esc(displayScore(schema,score))}</td>`).join('')}<td data-total>${esc(row.outcome || (row.total ?? 'غير مكتمل'))}</td></tr>`).join('')}</tbody></table></div>`;
  }
  function history(sheet) {
    return `<details class="gradebook-history"><summary>سجل الإجراءات (${sheet.history.length})</summary><ol>${sheet.history.map(event => `<li><strong>${esc(events[event.action] || event.action)}</strong> · ${esc(event.name)} (${esc(event.actor)})<small>${esc(stamp(event.at))} · الإصدار ${event.revision}</small><p>${esc(event.note)}</p></li>`).join('') || '<li>لم تُحفظ تغييرات بعد.</li>'}</ol></details>`;
  }
  function staffDetail(sheet) {
    const editable = role() === 'teacher' && sheet.schema && ['draft','returned'].includes(sheet.status);
    const latest = [...sheet.history].reverse().find(event => ['return','allow-reopen'].includes(event.action));
    let actions = '';
    if (editable) actions = button('save', 'حفظ مسودة') + button('submit', 'إرسال لتدقيق المشرف', true);
    if (role() === 'supervisor' && sheet.status === 'submitted') actions = button('audit', 'اعتماد التدقيق وإرساله للمدير', true) + button('return', 'إعادة للمعلم');
    if (role() === 'principal' && sheet.status === 'reviewed') actions = '<label>تأكيد النشر<select name="confirmation"><option value="">اختر للتأكيد</option><option value="yes">أوافق على نشر النتائج وقفل التعديل</option></select></label>' + button('publish', 'اعتماد ونشر النتائج', true) + button('return', 'إعادة للمعلم');
    if (role() === 'teacher' && sheet.status === 'published' && sheet.reopenRequest?.status !== 'pending') actions = button('request-reopen', 'طلب فتح القفل من مسؤول النظام');
    if (role() === 'admin' && sheet.status === 'published' && sheet.reopenRequest?.status === 'pending') actions = '<label>تأكيد فتح القفل<select name="confirmation"><option value="">اختر عند السماح</option><option value="yes">أوافق على سحب النتائج من عرض الأسرة وإعادتها للمعلم</option></select></label>' + button('allow-reopen', 'السماح بالتعديل', true) + button('deny-reopen', 'رفض الطلب');
    const newer=sheet.availableSchema&&sheet.schema&&(sheet.availableSchema.id!==sheet.schema.id||sheet.availableSchema.version!==sheet.schema.version);
    return `<section class="assignment-card"><div class="assignment-meta"><h3>${esc(title(sheet))}</h3><span class="assignment-badge" data-state="${sheet.status}">${states[sheet.status]}</span></div><p class="assignment-muted">المعلم: ${esc(sheet.teacherId)} · الإصدار ${sheet.revision}.</p>
      ${sheet.schema?`<div class="assignment-feedback"><strong>${esc(sheet.schema.name)} · نسخة ${sheet.schema.version}</strong><p>${sheet.schema.mode==='numeric'?`تقييم رقمي موزون · العلامة النهائية من ${esc(sheet.schema.totalMaximum)}. يُحسب كل مكون بحسب حده الأعلى ووزنه.`:'تقييم وصفي للمهارات، دون تحويل المستويات إلى مجموع رقمي.'}</p>${sheet.schema.source?`<small>المرجع: ${esc(sheet.schema.source)}</small>`:''}</div>`:''}
      ${newer?`<p class="assignment-notice">يوجد مخطط أحدث. يحتفظ هذا السجل بنسخته السابقة؛ لا تُغيَّر تقييماته تلقائيًا.</p>${editable&&!sheet.rows.some(row=>row.scores.some(value=>value!==null&&value!==''))?'<button type="button" data-grade-action="adopt">اعتماد المخطط الأحدث للسجل الفارغ</button>':''}`:''}
      ${latest && sheet.status === 'returned' ? `<div class="assignment-feedback"><strong>سبب الإعادة</strong><p>${esc(latest.note)}</p></div>` : ''}
      ${sheet.reopenRequest ? `<div class="assignment-feedback"><strong>طلب فتح القفل: ${esc({ pending: 'قيد المراجعة', approved: 'مقبول', rejected: 'مرفوض' }[sheet.reopenRequest.status])}</strong><p>${esc(sheet.reopenRequest.reason)}</p>${sheet.reopenRequest.decision ? `<p>القرار: ${esc(sheet.reopenRequest.decision)}</p>` : ''}</div>` : ''}
      ${sheet.status === 'published' ? `<p class="assignment-notice">نُشرت النتائج في ${esc(stamp(sheet.publishedAt))}. الإدخال مقفل. فتحه يتطلب طلبًا وقرارًا إداريًا مسجلًا؛ وبعد الفتح يُعاد التدقيق والاعتماد قبل ظهور النتائج مجددًا.</p>` : ''}
      <form data-grade-form data-sheet="${esc(sheet.id)}" data-schema="${esc(sheet.schema?sheet.schema.id+':'+sheet.schema.version:'')}" data-revision="${sheet.revision}">${table(sheet, editable)}
        ${actions ? `${editable ? '<p class="assignment-muted">يمكن حفظ تقييم غير مكتمل كمسودة؛ يتطلب الإرسال إكمال جميع مكونات المخطط لكل طالب.</p>' : '<label class="gradebook-note">ملاحظة القرار أو سبب الإعادة / طلب فتح القفل<textarea name="note" rows="3" maxlength="2000"></textarea></label>'}<div class="assignment-actions">${actions}</div>` : '<p class="assignment-muted">هذا السجل للقراءة فقط في المرحلة الحالية.</p>'}</form>${history(sheet)}</section>`;
  }
  function results() {
    const verificationCode=new URLSearchParams(location.search).get('verify-grade');
    if(verificationCode){const tokens=AwnDemo.read(DOC_TOKEN_KEY,[]),token=Array.isArray(tokens)?tokens.find(item=>item.token===verificationCode):null,sheet=token&&data.sheets.find(item=>item.id===token.sheetId),row=sheet?.rows.find(item=>item.studentId===token.studentId);return sheet&&row?certificate(sheet,row,true):'<section class="assignment-card"><h2>تعذر التحقق من النتيجة</h2><p>لا يوجد سجل منشور مطابق لهذا الرمز ضمن الحساب الحالي أو بيانات العرض.</p></section>';}
    if(previewDocument){const sheet=data.sheets.find(item=>item.id===previewDocument.sheetId),row=sheet?.rows.find(item=>item.studentId===previewDocument.studentId);if(sheet&&row)return certificate(sheet,row);previewDocument=null;}
    if (role() === 'parent') {
      child=AwnFamilyDirectory.current()?.id || child;
      if (!data.children.some(entry => entry.id === child)) child = data.children[0]?.id || '';
    }
    const sheets = data.sheets.map(sheet => ({ ...sheet, rows: sheet.rows.filter(row => role() !== 'parent' || row.studentId === child) })).filter(sheet => sheet.rows.length);
    return `${role() === 'parent'&&!document.getElementById('parent-family-switcher') ? `<label class="gradebook-filter">الابن / الابنة<select data-grade-child>${data.children.map(entry => option(entry.id, entry.name, child)).join('')}</select></label>` : ''}
      <p class="assignment-notice">تظهر هنا النتائج التي اعتمدها المدير ونشرها فقط. لا تظهر المسودات أو السجلات قيد التدقيق أو المعادة للتعديل.</p>
      ${sheets.length ? sheets.map(sheet => `<section class="assignment-card"><h3>${esc(sheet.subject)} · الفصل ${esc(sheet.term)} · ${esc(sheet.year)}</h3><small>منشور في ${esc(stamp(sheet.publishedAt))}</small>${table(sheet)}${sheet.rows.map(row=>`<button type="button" class="no-print" data-grade-doc-action="preview" data-sheet-id="${esc(sheet.id)}" data-student-id="${esc(row.studentId)}">معاينة بيان النتيجة وQR</button>`).join('')}</section>`).join('') : '<p class="assignment-notice">لا توجد نتائج منشورة لهذا الحساب أو الابن المختار حتى الآن.</p>'}`;
  }
  function render() {
    root = document.getElementById('gradebook-workspace'); if (!root) return;
    if (!root.dataset.bound) {
      root.dataset.bound = 'true'; root.addEventListener('submit', submit);
      root.addEventListener('click', click); root.addEventListener('change', change);
      root.addEventListener('input', event => {
        event.stopPropagation();
        if (!event.target.closest('[data-grade-form]')) return;
        dirty = true;
        const row = event.target.closest('[data-student]');
        if (row) {
          const schema=data.sheets.find(sheet=>sheet.id===selected)?.schema;if(!schema)return;
          const values = [...row.querySelectorAll('[data-score]')].map(field => field.value === '' ? null : schema.mode==='numeric'?Number(field.value):field.value);
          const valid = values.every((score, i) => score !== null && (schema.mode==='descriptive'?schema.levels.some(level=>level.id===score):Number.isFinite(score) && score >= 0 && score <= schema.components[i].max));
          const calculated=valid?GradingPolicy.calculate(schema,values):{};
          row.querySelector('[data-total]').textContent = calculated.outcome || (calculated.total ?? 'غير مكتمل');
        }
      });
    }
    try {
      if (!AwnDemo.enabled()) { root.innerHTML = '<p class="assignment-notice">دورة اعتماد العلامات متاحة في العرض المحلي فقط؛ لم تُربط بالخادم بعد.</p>'; return; }
      data = unwrap(GradebookService.list());
      const staff = ['teacher','supervisor','principal','admin'].includes(role());
      let sheets = data.sheets;
      if (role() === 'supervisor') sheets = sheets.filter(sheet => ['submitted','reviewed','returned','published'].includes(sheet.status));
      if (role() === 'principal') sheets = sheets.filter(sheet => ['reviewed','published','returned'].includes(sheet.status));
      if (role() === 'admin') sheets = sheets.filter(sheet => sheet.reopenRequest);
      const filters=staff?`<div class="assignment-form-grid gradebook-filters"><label>المرحلة<select data-grade-filter="stage">${option('','كل المراحل',stageFilter)}${GradingPolicy.catalog.stages.map(item=>option(item.id,item.label,stageFilter)).join('')}</select></label><label>الصف<select data-grade-filter="grade">${option('','كل الصفوف',gradeFilter)}${GradingPolicy.catalog.grades.filter(item=>!stageFilter||item.stage===stageFilter).map(item=>option(item.id,item.label,gradeFilter)).join('')}</select></label><label>البرنامج<select data-grade-filter="program">${option('','كل البرامج',programFilter)}${GradingPolicy.catalog.programs.map(item=>option(item.id,item.label,programFilter)).join('')}</select></label></div>`:'';
      sheets=sheets.filter(sheet=>(!stageFilter||sheet.stage===stageFilter)&&(!gradeFilter||sheet.gradeId===gradeFilter)&&(!programFilter||sheet.program===programFilter));
      if (!sheets.some(sheet => sheet.id === selected)) selected = sheets[0]?.id || '';
      root.innerHTML = `<div class="assignment-toolbar"><h2>${staff ? role() === 'admin' ? 'طلبات فتح قفل النتائج' : 'اعتماد العلامات ونشرها' : 'النتائج المنشورة'}</h2><div class="assignment-actions"><button type="button" data-grade-action="refresh">تحديث</button><button type="button" data-grade-action="export">تصدير المحفوظ CSV</button></div></div>
        <p class="assignment-notice">نسخة تجريبية: تُحفظ التغييرات في هذا المتصفح. البيانات الدراسية لسنة 2026–2027 توضيحية، والنتائج ليست شهادات رسمية.</p>
        <p class="assignment-status" data-grade-status role="status" aria-live="polite" tabindex="-1"></p>
        ${staff ? `<ol class="gradebook-steps"><li>إدخال المعلم</li><li>تدقيق المشرف</li><li>اعتماد المدير ونشره</li><li>عرض النتائج وقفلها</li></ol>${filters}${sheets.length ? `<label class="gradebook-filter">السجل الدراسي<select data-grade-sheet>${sheets.map(sheet => option(sheet.id, `${title(sheet)} — ${sheet.schema?states[sheet.status]:'بانتظار إعداد مخطط التقييم'}`, selected)).join('')}</select></label>${staffDetail(sheets.find(sheet => sheet.id === selected))}` : '<p class="assignment-notice">لا توجد سجلات مطابقة لهذه التصفية.</p>'}` : results()}`;
      dirty = false;
    } catch (error) { root.innerHTML = `<p role="alert">${esc(error.message)}</p><button type="button" data-grade-action="refresh">إعادة المحاولة</button>`; }
  }
  function confirmDiscard() { return !dirty || window.confirm('لديك تغييرات غير محفوظة. هل تريد المتابعة وتجاهلها؟'); }
  function click(event) {
    const documentAction=event.target.closest('[data-grade-doc-action]');if(documentAction){event.preventDefault();event.stopPropagation();if(documentAction.dataset.gradeDocAction==='back'){previewDocument=null;const url=new URL(location.href);url.search='';history.replaceState(null,'',url.pathname+url.hash);render();return;}if(documentAction.dataset.gradeDocAction==='print'){document.body.classList.add('grade-certificate-print');window.addEventListener('afterprint',()=>document.body.classList.remove('grade-certificate-print'),{once:true});window.print();return;}previewDocument={sheetId:documentAction.dataset.sheetId,studentId:documentAction.dataset.studentId};render();return;}
    event.stopPropagation(); const target = event.target.closest('[data-grade-action]'); if (!target) return;
    event.preventDefault();
    if (target.dataset.gradeAction === 'refresh') { if (confirmDiscard()) render(); return; }
    try {
      if(target.dataset.gradeAction==='adopt') {if(confirmDiscard()){const sheet=data.sheets.find(item=>item.id===selected);unwrap(GradebookService.adoptSchema(selected,sheet.revision));render();announce('اعتمد السجل الفارغ المخطط الأحدث.');}return;}
      const current = unwrap(GradebookService.list());
      let sheets = current.sheets;
      if (['teacher','supervisor','principal','admin'].includes(role())) sheets = sheets.filter(sheet => sheet.id === selected);
      const rows = sheets.flatMap(sheet => !sheet.schema?[]:sheet.rows.filter(row => role() !== 'parent' || row.studentId === child).flatMap(row => sheet.schema.components.map((component,i)=>[sheet.year,sheet.term,sheet.className,sheet.subject,row.name,states[sheet.status],sheet.schema.name,sheet.schema.version,sheet.schema.mode,component.label,displayScore(sheet.schema,row.scores[i]),component.max ?? '',component.weight ?? '',row.total ?? row.outcome ?? '',sheet.schema.totalMaximum ?? '',sheet.publishedAt || ''])));
      if (!rows.length) throw new Error('لا توجد نتائج محفوظة قابلة للتصدير.');
      AwnUtils.downloadCsv('awn-grades-local.csv', [['عرض محلي تجريبي — ليس شهادة رسمية'], ['السنة','الفصل','الشعبة','المادة','الطالب','الحالة','المخطط','نسخة المخطط','نوع التقييم','المكون','التقييم','حد المكون','وزن المكون %','النتيجة','النهاية العظمى','تاريخ النشر'], ...rows]);
    } catch (error) { announce(error.message, true); }
  }
  function change(event) {
    event.stopPropagation();
    if(event.target.matches('[data-grade-filter]')) {const kind=event.target.dataset.gradeFilter;if(confirmDiscard()){if(kind==='stage'){stageFilter=event.target.value;gradeFilter='';}if(kind==='grade')gradeFilter=event.target.value;if(kind==='program')programFilter=event.target.value;selected='';render();}else event.target.value={stage:stageFilter,grade:gradeFilter,program:programFilter}[kind];return;}
    if (event.target.matches('[data-grade-sheet]')) {
      if (confirmDiscard()) { selected = event.target.value; render(); } else event.target.value = selected;
    }
    if (event.target.matches('[data-grade-child]')) { child = event.target.value; AwnFamilyDirectory.select(child); render(); }
  }
  function submit(event) {
    event.preventDefault(); event.stopPropagation(); const form = event.target;
    if (!form.matches('[data-grade-form]') || form.dataset.busy) return;
    const action = event.submitter?.value || 'save';
    const fields = Object.fromEntries(new FormData(form)); const id = form.dataset.sheet, revision = Number(form.dataset.revision);
    form.dataset.busy = 'true';
    try {
      if (['publish','allow-reopen'].includes(action) && fields.confirmation !== 'yes') throw new Error('اختر التأكيد المطلوب قبل تنفيذ القرار.');
      if (['save','submit'].includes(action)) {
        const rows = [...form.querySelectorAll('[data-student]')].map(row => ({ studentId: row.dataset.student, scores: [...row.querySelectorAll('[data-score]')].map(field => field.value) }));
        unwrap(GradebookService.save(id, rows, action === 'submit', revision,form.dataset.schema));
      } else unwrap(GradebookService.transition(id, action, fields.note, revision));
      render(); announce({ save: 'حُفظت المسودة محليًا.', submit: 'أُرسل السجل إلى المشرف وأُقفل الإدخال.', audit: 'اجتاز السجل التدقيق؛ بانتظار المدير.', return: 'أُعيد السجل للمعلم مع سبب الإعادة.', publish: 'نُشرت النتائج للطالب وولي الأمر وأُقفل السجل.', 'request-reopen': 'سُجل الطلب؛ تبقى النتائج منشورة ومقفلة حتى قرار المسؤول.', 'allow-reopen': 'فُتح السجل للتعديل وسُحبت النتائج من عرض الأسرة حتى إعادة النشر.', 'deny-reopen': 'رُفض الطلب؛ بقيت النتائج منشورة ومقفلة.' }[action]);
    } catch (error) { announce(error.message, true); }
    finally { delete form.dataset.busy; }
  }
  document.addEventListener('DOMContentLoaded', async () => { await AwnSession.ready; if (AwnSession.current()) render(); });
  window.addEventListener('awn:family-child',()=>{if(role()==='parent')render();});
  window.addEventListener('storage', event => {
    if (['awn_gradebooks_v1','awn_grading_policies_v1'].includes(event.key) && root) announce('تغيرت العلامات أو مخططات التقييم في نافذة أخرى. اضغط تحديث قبل المتابعة.');
  });
  return Object.freeze({ render });
})();
