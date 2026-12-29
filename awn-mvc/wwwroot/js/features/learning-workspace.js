(() => {
  const states = new Set(),
    esc = (v) => AwnUtils.escapeHtml(String(v ?? ""));
  const labels = {
    draft: "مسودة",
    published: "منشور",
    closed: "مغلق",
    archived: "مؤرشف",
    submitted: "مسلّم",
    late: "متأخر",
    returned: "معاد للتعديل",
    graded: "مصحح",
    book: "كتاب",
    document: "مستند",
    video: "فيديو",
    link: "رابط",
    worksheet: "ورقة عمل",
    other: "أخرى",
  };
  const txt = (v) => esc(labels[v] || v),
    date = (v, zone) => (v ? new Date(v).toLocaleString("ar-JO-u-nu-latn",zone?{timeZone:zone}:undefined) : "—");
  const button = (action, label, extra = "") =>
    `<button type="button" data-lw-action="${action}" ${extra}>${label}</button>`;
  const field = (name, label, type = "text", attrs = "") =>
    `<label>${label}<input name="${name}" type="${type}" ${attrs}></label>`;
  const assignmentTeacher=s=>s.kind==='assignments'&&s.role==='teacher';
  const svg=(name)=>{const paths={plus:'M12 5v14M5 12h14',refresh:'M20 10a8 8 0 1 0 0 5M20 3v7h-7',book:'M5 3h14v18H5zM8 7h8M8 11h8M8 15h5',calendar:'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2',file:'M14 2H5v20h14V7zM14 2v6h5M8 12h8M8 16h6',send:'m22 2-7 20-4-9L2 9zM22 2 11 13',check:'m5 12 4 4L19 6',arrow:'M4 12h16m-6-6 6 6-6 6',people:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M22 21v-2a4 4 0 0 0-3-4M16 3a4 4 0 0 1 0 8',search:'m21 21-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0'};return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]||paths.book}"/></svg>`;};
  const schoolDate=(v,zone)=>v?new Intl.DateTimeFormat('ar-JO-u-nu-latn',{timeZone:zone,dateStyle:'medium',timeStyle:'short'}).format(new Date(v)):'—';
  const statusLabel=r=>({draft:'مسودة',published:'مرسل للطلاب',closed:'التسليم مغلق',archived:'مؤرشف'})[r.status]||txt(r.status);
  const badge=r=>`<span class="lw-status lw-status-${esc(r.status)}">${r.status==='published'?svg('check'):''}${esc(statusLabel(r))}</span>`;
  function teacherList(s,d){return `<form data-lw-filter class="lw-filter"><label class="lw-search">${svg('search')}<input type="search" name="q" maxlength="200" aria-label="البحث عن واجب" placeholder="ابحث بعنوان الواجب…" value="${esc(s.query||'')}"></label><label>حالة الواجب<select name="status">${Object.entries({'':'جميع الواجبات',draft:'المسودات',published:'المرسلة للطلاب',closed:'المغلقة',archived:'المؤرشفة'}).map(([v,l])=>`<option value="${v}" ${(s.status||'')===v?'selected':''}>${l}</option>`).join('')}</select></label><button type="submit" class="lw-button-outline">تطبيق</button>${s.query||s.status?button('clear-filter','إلغاء التصفية'):''}<span class="lw-total">${esc(d.total)} واجب</span></form>${d.records.length?`<div class="lw-assignment-grid">${d.records.map(r=>`<article class="lw-assignment-card"><div class="lw-card-top"><span class="lw-card-icon">${svg('book')}</span>${badge(r)}</div><h3>${esc(r.title)}</h3><p class="lw-course">${esc(r.subjectName)}<span>·</span>${esc(r.className)}</p><div class="lw-deadline">${svg('calendar')}<div><span>موعد التسليم · بتوقيت المدرسة</span><strong>${schoolDate(r.dueAt,s.zone)}</strong></div></div><div class="lw-card-meta"><span>${svg('file')}${r.fileCount||0} مرفقات</span>${r.status==='published'&&new Date(r.dueAt)<new Date()?'<span class="lw-expired">انتهى الموعد</span>':''}</div><footer>${button('open',`${r.status==='draft'?'متابعة الإعداد':'عرض الواجب'} ${svg('arrow')}`,`data-id="${esc(r.id)}"`)}<span>${r.allowLate?'التسليم المتأخر مسموح':'الالتزام بموعد التسليم'}</span></footer></article>`).join('')}</div>`:`<div class="lw-empty">${svg('book')}<h3>${s.query||s.status?'لا توجد واجبات مطابقة للتصفية':'جهّز أول واجب لطلابك'}</h3><p>حدد الشعبة والتعليمات وموعد التسليم، وأرفق الصورة أو الملف الذي يحتاجه الطالب.</p>${button('new',`${svg('plus')} إعداد واجب جديد`)}</div>`}<nav class="lw-pagination" aria-label="صفحات الواجبات">${button('prev','السابق',s.offset===0?'disabled':'')}<span>${d.records.length?s.offset+1:0}–${s.offset+d.records.length} من ${esc(d.total)}</span>${button('next','التالي',s.offset+d.records.length>=d.total?'disabled':'')}</nav>`;}
  function teacherEditor(s,r,choices,due){return `<form data-lw-form="item" class="lw-assignment-editor"><fieldset><div class="lw-form-heading"><div><span class="lw-overline">إعداد الواجب</span><h2>${r?'تعديل مسودة الواجب':'واجب جديد'}</h2><p>يظهر الواجب لطلاب الشعبة بعد الإرسال، وتصل لأولياء أمورهم رسالة بالمادة وموعد التسليم.</p></div><span class="lw-draft-label">مسودة · لم تُرسل</span></div><section class="lw-form-section"><div class="lw-section-title"><span>01</span><div><h3>بيانات الواجب</h3><p>اختر الشعبة، ثم اكتب المطلوب من الطالب بوضوح.</p></div></div><div class="lw-form-grid"><label>المادة والشعبة<select name="teachingAssignmentId" required>${choices.records.map(x=>`<option value="${esc(x.id)}" ${x.id===r?.teachingAssignmentId?'selected':''}>${esc(x.name)}</option>`).join('')}</select></label>${field('title','عنوان الواجب','text',`required maxlength="200" placeholder="مثال: تطبيق على المعادلات الخطية" value="${esc(r?.title||'')}"`)}<label class="lw-full">تعليمات الواجب<textarea name="instructions" rows="4" maxlength="10000" placeholder="اكتب الأسئلة أو الصفحات المطلوبة وطريقة الحل…">${esc(r?.instructions||'')}</textarea></label></div></section><section class="lw-form-section"><div class="lw-section-title"><span>02</span><div><h3>موعد التسليم</h3><p>التاريخ والوقت بتوقيت المدرسة.</p></div></div><div class="lw-form-grid">${field('dueAt','آخر موعد للتسليم','datetime-local',`required value="${esc(due)}"`)}<div class="lw-recipient-note">${svg('people')}<p>يرسل إلى طلاب الشعبة المختارة فقط.<small>ولي الأمر يتلقى إشعارًا بالمادة والموعد؛ تفاصيل الواجب ومرفقاته في حساب الطالب.</small></p></div></div><details class="lw-advanced"><summary>خيارات التسليم والتقييم</summary><div class="lw-form-grid">${field('maximumScore','العلامة القصوى للواجب','number',`required min="0.0001" max="10000" step="0.0001" value="${esc(r?.maximumScore??100)}"`)}<label class="lw-checkbox"><input type="checkbox" name="allowLate" ${r?.allowLate?'checked':''}><span>السماح بالتسليم المتأخر<small>يظهر للمعلم أن التسليم تم بعد الموعد.</small></span></label></div></details></section><section class="lw-form-section"><div class="lw-section-title"><span>03</span><div><h3>صورة أو ملف مرفق</h3><p>اختياري · يمكنك إرفاق ورقة الأسئلة أو صورة توضيحية.</p></div></div>${attachments(s)}</section><div class="lw-save-bar"><div><strong>جاهز لإرساله إلى الطلاب؟</strong><p>احفظه كمسودة للمراجعة أو أرسله الآن مع إشعار أولياء الأمور.</p></div><div class="lw-save-actions"><button type="submit" name="intent" value="send" class="lw-button-primary">${svg('send')} حفظ وإرسال للطلاب</button><button type="submit" name="intent" value="save" class="lw-button-outline">حفظ مسودة</button>${button('cancel','إلغاء')}</div></div></fieldset></form>`;}
  function teacherDetail(s,d){const r=d.item;return `<div class="lw-assignment-detail"><div class="lw-detail-head"><div>${badge(r)}<h2>${esc(r.title)}</h2><p>${esc(r.subjectName)} · ${esc(r.className)}</p></div>${button('list',`${svg('arrow')} كل الواجبات`)}</div><div class="lw-detail-summary"><div>${svg('calendar')}<span>موعد التسليم<strong>${schoolDate(r.dueAt,s.zone)}</strong></span></div><div>${svg('people')}<span>الشعبة المستهدفة<strong>${esc(r.className)}</strong></span></div><div>${svg('book')}<span>العلامة القصوى<strong>${esc(r.maximumScore)}</strong></span></div></div><section class="lw-detail-section"><h3>تعليمات الواجب</h3><p class="lw-prose">${esc(r.instructions||'لا توجد تعليمات إضافية.')}</p></section><section class="lw-detail-section"><h3>مرفقات الواجب <span>(${d.files.length})</span></h3>${files(s,d.files)}</section><div class="lw-audience">${svg('people')}<p>الواجب ومرفقاته لطلاب هذه الشعبة فقط. عند الإرسال، يصل إشعار بالمادة وموعد التسليم إلى ولي الأمر المرتبط بالطالب.</p></div><div class="lw-detail-actions">${r.status==='draft'?button('publish',`${svg('send')} إرسال للطلاب وإشعار أولياء الأمور`)+button('edit','تعديل المسودة'):r.status==='published'?button('close','إغلاق التسليم'):r.status==='closed'?button('archive','أرشفة الواجب'):''}</div><section class="lw-submissions"><div class="lw-section-title"><span>${svg('check')}</span><div><h3>تسليمات الطلاب <small>(${d.submissions.length})</small></h3><p>تابع التسليم وافتح الإجابة للتصحيح.</p></div></div>${d.submissions.length?`<div class="lw-submission-list">${d.submissions.map(x=>`<article><div><strong>${esc(x.studentName)}</strong><span>${txt(x.status)} · النسخة ${esc(x.currentRevisionNo)}</span></div>${button('submission','مراجعة التسليم',`data-id="${esc(x.id)}"`)}</article>`).join('')}</div>`:'<p class="lw-no-submissions">لم تصل تسليمات لهذا الواجب بعد.</p>'}</section></div>`;}
  // Both sides of an assignment upload files as soon as they are chosen.
  const autoUpload=s=>s.kind==='assignments';
  const studentAssignments=s=>s.kind==='assignments'&&s.role==='student';
  const dayKey=(v,zone)=>new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(v);
  const dueDate=(v,zone)=>new Intl.DateTimeFormat('ar-JO-u-ca-gregory-nu-latn',{timeZone:zone,weekday:'long',day:'numeric',month:'long',hour:'numeric',minute:'2-digit'}).format(new Date(v)).replace(/ (?=\d+:)| (?=[صم]$)/g,'\u00a0');
  function dueDistance(v,zone){
    const due=new Date(v),now=new Date(),days=Math.round((Date.parse(dayKey(due,zone))-Date.parse(dayKey(now,zone)))/864e5);
    if(due<now)return days===0?'فات الموعد اليوم':'فات الموعد '+new Intl.RelativeTimeFormat('ar-u-nu-latn').format(days,'day');
    return days===0?'ينتهي اليوم':days===1?'ينتهي غدًا':'ينتهي '+new Intl.RelativeTimeFormat('ar-u-nu-latn').format(days,'day');
  }
  // [tone, text] of the student's own work; a grade is named only after the teacher releases it.
  function ownState(status,score,maximum,open){
    if(status==='graded')return score==null?['info','صُحّح، بانتظار إعلان النتيجة']:['done',`العلامة: ${score} / ${maximum}`];
    if(status==='submitted')return ['info','سُلّم، بانتظار التصحيح'];
    if(status==='late')return ['info','سُلّم متأخرًا، بانتظار التصحيح'];
    if(!open)return ['closed','انتهى التسليم'];
    return status==='returned'?['warn','أعاده المعلم للتعديل']:status==='draft'?['warn','مسودة لم تُسلَّم']:['todo','لم يُسلَّم بعد'];
  }
  const ownBadge=([tone,text])=>`<span class="sa-state sa-state--${tone}">${esc(text)}</span>`;
  function studentList(s,d){
    const row=r=>{const open=r.actionable,overdue=open&&new Date(r.dueAt)<new Date();return `<li class="sa-row"><div class="sa-row-main"><h3>${esc(r.title)}</h3><p>${esc(r.subjectName)}</p></div><div class="sa-row-due"><strong>${esc(dueDate(r.dueAt,s.zone))}</strong>${open?`<span${overdue?' class="is-overdue"':''}>${esc(dueDistance(r.dueAt,s.zone))}</span>`:''}</div><div class="sa-row-state">${ownBadge(ownState(r.submissionStatus,r.score,r.maximumScore,open))}</div>${button('open',open?({draft:'أكمل الحل',returned:'عدّل إجابتك'}[r.submissionStatus]||'ابدأ الحل'):'عرض',`data-id="${esc(r.id)}" class="${open?'sa-primary':''}" aria-label="${open?'حل':'عرض'}: ${esc(r.title)}"`)}</li>`;};
    const group=(title,rows)=>rows.length?`<section class="sa-group"><h2>${title}</h2><ul class="sa-list">${rows.map(row).join('')}</ul></section>`:'';
    if(!d.records.length)return '<div class="sa-empty"><h2>لا توجد واجبات حتى الآن</h2><p>يظهر الواجب هنا فور أن يرسله معلمك إلى شعبتك.</p></div>';
    return group('مطلوب منك',d.records.filter(r=>r.actionable))+group('سلّمته أو انتهى',d.records.filter(r=>!r.actionable))+
      (d.total>d.records.length?`<div class="sql-actions">${button('prev','السابق',s.offset===0?'disabled':'')}<span>${s.offset+1}–${s.offset+d.records.length} من ${esc(d.total)}</span>${button('next','التالي',s.offset+d.records.length>=d.total?'disabled':'')}</div>`:'');
  }
  function studentDetail(s,d){
    const r=d.item,own=s.sub.submission,[latest,...older]=s.sub.revisions,overdue=new Date(r.dueAt)<new Date();
    const open=r.status==='published'&&(!own||['draft','returned'].includes(own.status))&&(!overdue||r.allowLate);
    const returned=own?.status==='returned',released=latest?.releasedAt;
    const revision=v=>`<p class="lw-prose">${esc(v.text||'دون إجابة مكتوبة.')}</p>${v.files.length?files(s,v.files):''}`;
    const old=v=>`<li><h4>النسخة ${esc(v.number)} · ${v.submittedAt?(v.late?'سُلّمت متأخرة':'سُلّمت'):'مسودة'}</h4><p class="sa-muted">${schoolDate(v.submittedAt||v.savedAt,s.zone)}</p>${revision(v)}${v.feedback?`<p class="lw-prose"><strong>ملاحظة المعلم:</strong> ${esc(v.feedback)}</p>`:''}</li>`;
    return `<div class="sa-detail">${button('list',`${svg('arrow')} كل الواجبات`,'class="sa-back"')}
    <header class="sa-head"><div><h2>${esc(r.title)}</h2><p>${esc(r.subjectName)}</p></div>${ownBadge(ownState(own?.status,latest?.score,r.maximumScore,open))}</header>
    ${returned&&latest?.feedback?`<div class="sa-note sa-note--warn"><h3>ما طلبه المعلم</h3><p class="lw-prose">${esc(latest.feedback)}</p></div>`:''}
    ${released&&latest.feedback?`<div class="sa-note"><h3>ملاحظة المعلم</h3><p class="lw-prose">${esc(latest.feedback)}</p></div>`:''}
    <dl class="sa-facts"><div><dt>موعد التسليم</dt><dd>${esc(dueDate(r.dueAt,s.zone))}${open?`<small${overdue?' class="is-overdue"':''}>${esc(dueDistance(r.dueAt,s.zone))}${overdue?'، وسيُسجَّل تسليمك متأخرًا':''}</small>`:''}</dd></div><div><dt>العلامة القصوى</dt><dd>${esc(r.maximumScore)}</dd></div></dl>
    <section><h3>المطلوب</h3><p class="lw-prose">${esc(r.instructions||'لا توجد تعليمات مكتوبة.')}</p>${d.files.length?files(s,d.files):''}</section>
    <section class="sa-answer"><h3>إجابتك</h3>${open?`<form data-lw-form="submission"><fieldset><label class="sa-text"><span class="sa-hidden">نص الإجابة</span><textarea name="text" maxlength="10000" rows="7" placeholder="اكتب إجابتك هنا، أو أرفق صورة أو ملفًا.">${esc(latest?.text||'')}</textarea></label>${attachments(s)}<div class="sql-actions"><button type="submit" name="intent" value="submit" class="sa-primary">تسليم للمعلم</button><button type="submit" name="intent" value="save">حفظ مسودة</button></div><p class="sa-muted">بعد التسليم لا يمكنك التعديل إلا إذا أعاده المعلم.</p></fieldset></form>`:latest?`<p class="sa-muted">${latest.submittedAt?'سُلّمت':'آخر حفظ'} ${schoolDate(latest.submittedAt||latest.savedAt,s.zone)}</p>${revision(latest)}`:'<p class="sa-muted">لم تسلّم إجابة لهذا الواجب.</p>'}</section>
    ${older.length?`<details class="sa-history"><summary>النسخ السابقة (${older.length})</summary><ol>${older.map(old).join('')}</ol></details>`:''}</div>`;
  }
  function pendingFiles(s){return (s.pendingFiles||[]).length?`<ul class="lw-pending-files">${s.pendingFiles.map((f,i)=>`<li>${svg('file')}<span>${esc(f.name)}<small>بانتظار اكتمال الرفع</small></span>${button('remove-pending','إزالة',`data-index="${i}" aria-label="إزالة الملف المحدد ${esc(f.name)}"`)}</li>`).join('')}</ul>`:'';}
  function paintFiles(s){const target=s.host.querySelector('[data-lw-files]');if(target)target.innerHTML=files(s,s.files,true)+pendingFiles(s);const retry=s.host.querySelector('[data-lw-action=upload]');if(retry&&autoUpload(s))retry.hidden=!(s.pendingFiles?.length);}

  const live = () => {
    for (const s of states) if (!s.host.isConnected) states.delete(s);
    return [...states];
  };
  const discard = (s) => !s.dirty || window.confirm("توجد تعديلات غير محفوظة. هل تريد تركها؟");
  const api = (s, p, o) => AwnHttp.data(s.base + p, o);
  const post = (s, p, b, method = "POST") => api(s, p, { method, body: JSON.stringify(b) });
  function note(s, m, error = false) {
    const n = s.host.querySelector("[data-lw-message]");
    if (n) {
      n.textContent = m;
      n.setAttribute("role", error ? "alert" : "status");
    }
  }
  async function busy(s, fn) {
    if (s.busy) return;
    s.busy = true;
    s.host.setAttribute("aria-busy", "true");
    try {
      const work = fn();
      s.host.querySelectorAll("fieldset").forEach((f) => (f.disabled = true));
      s.host.querySelectorAll(".lw-header-actions button").forEach(b=>b.disabled=true);
      return await work;
    } catch (e) {
      if(!s.host.querySelector("[data-lw-message]"))shell(s,button("list","إعادة المحاولة"));
      note(s, e.message || "تعذر إتمام العملية. احتفظ بقيمك وحاول بعد تحديث البيانات.", true);
    } finally {
      s.busy = false;
      s.host.removeAttribute("aria-busy");
      s.host.querySelectorAll("fieldset").forEach((f) => (f.disabled = false));
      s.host.querySelectorAll(".lw-header-actions button").forEach(b=>b.disabled=false);
    }
  }
  function shell(s, body) {
    if(studentAssignments(s)){
      s.host.innerHTML=`<section class="sql-card lw-workspace sa-workspace"><p data-lw-message role="status" aria-live="polite" tabindex="-1"></p><div data-lw-body>${body}</div></section>`;return;
    }
    if(assignmentTeacher(s)){
      s.host.innerHTML=`<section class="sql-card lw-workspace lw-teacher-assignments"><header class="lw-assignment-header"><div class="lw-header-title"><span>${svg('book')}</span><div><h2>واجباتي الدراسية</h2><p>إعداد الواجب وإرساله، ثم متابعة تسليمات الطلاب.</p></div></div><div class="lw-header-actions">${button('new',`${svg('plus')} إعداد واجب`,s.busy?'disabled':'')}${button('list',`${svg('refresh')} تحديث القائمة`,s.busy?'disabled':'')}</div></header><p data-lw-message role="status" aria-live="polite" tabindex="-1"></p><div data-lw-body>${body}</div></section>`;return;
    }
    s.host.innerHTML = `<section class="sql-card lw-workspace"><div class="sql-actions lw-primary-actions">${button("list", '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10a8 8 0 1 0 0 5M20 3v7h-7"/></svg><span>تحديث القائمة</span>')}${s.role === "teacher" ? button("new", '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><span>' + (s.kind === "resources" ? "إضافة مصدر" : "إضافة واجب") + '</span>') : ""}</div><p data-lw-message role="status" aria-live="polite"></p><div data-lw-body>${body}</div></section>`;
  }
  function files(s, rows, removable = false) {
    if(autoUpload(s))return rows.length?`<ul class="lw-file-cards">${rows.map(f=>`<li><span class="lw-file-icon">${svg('file')}</span><a href="/api/files/${esc(f.id)}?schoolId=${esc(s.school)}" download>${esc(f.name)}<small>تحميل المرفق</small></a>${removable?button('remove-file','إزالة',`data-id="${esc(f.id)}" aria-label="إزالة الملف ${esc(f.name)}"`):''}<span class="lw-uploaded">✓ مرفق</span></li>`).join('')}</ul>`:'<p class="lw-files-empty">لا توجد مرفقات حتى الآن.</p>';
    return rows.length
      ? `<ul class="lw-files">${rows.map((f) => `<li><a href="/api/files/${esc(f.id)}?schoolId=${esc(s.school)}" download>${esc(f.name)}</a>${removable ? button("remove-file", "إزالة", `data-id="${esc(f.id)}" aria-label="إزالة الملف ${esc(f.name)}"`) : ""}</li>`).join("")}</ul>`
      : '<p class="sql-muted">لا توجد مرفقات.</p>';
  }
  const attachments = (s) => autoUpload(s)?`<div class="lw-upload lw-assignment-upload"><label>${svg('file')}<strong>اختر صورة أو ملفًا من جهازك</strong><span>PNG، JPEG، PDF، TXT، DOCX · حتى 10 ملفات، 10 ميغابايت للملف</span><input type="file" data-lw-file multiple accept="image/png,image/jpeg,application/pdf,text/plain,.docx" aria-label="إرفاق صورة أو ملف للواجب"></label><p class="lw-upload-help">${s.role==='teacher'?'تُرفع المرفقات المختارة تلقائيًا، ثم ترتبط بالواجب عند الحفظ.':'تُرفع الملفات تلقائيًا، ثم تُحفظ مع إجابتك عند الحفظ أو التسليم.'}</p><div data-lw-files>${files(s,s.files,true)}${pendingFiles(s)}</div>${button('upload','إعادة محاولة رفع الملفات',s.pendingFiles?.length?'':'hidden')}</div>`:
    `<div class="lw-upload"><label>صورة أو ملف (حتى 10 ملفات؛ 10 ميغابايت لكل ملف)<input type="file" data-lw-file multiple accept="image/png,image/jpeg,application/pdf,text/plain,.docx"></label>${button("upload", "رفع الملفات المختارة")}<p class="sql-muted">PNG، JPEG، PDF، TXT، DOCX. اضغط رفع الملفات، ثم احفظ النموذج.</p><div data-lw-files>${files(s, s.files, true)}</div></div>`;
  async function list(s) {
    const d = await api(s, `${s.kind}?offset=${s.offset}&limit=20${assignmentTeacher(s)?`&status=${encodeURIComponent(s.status||'')}&q=${encodeURIComponent(s.query||'')}`:''}`);
    s.zone=d.timeZone||s.zone;
    s.dirty=false;s.detail=null;s.sub=null;
    if(assignmentTeacher(s)){shell(s,teacherList(s,d));return;}
    if(studentAssignments(s)){shell(s,studentList(s,d));return;}
    shell(
      s,
      `<p>${s.kind === "resources" ? "المصادر المنشورة للشعب المسندة" : "الواجبات والتسليم والتصحيح"} · ${esc(d.total)} سجل</p>${d.records.length ? `<div class="sql-grid">${d.records.map((r) => `<article class="sql-card"><h2>${esc(r.title)}</h2><p>${esc(r.subjectName)} · ${esc(r.className)}</p><p>${txt(r.status)}${s.kind === "assignments" ? ` · التسليم: ${date(r.dueAt,s.zone)} · ${r.allowLate ? "يسمح بالتأخير" : "لا يسمح بالتأخير"}` : ""}</p>${button("open", "فتح", `data-id="${esc(r.id)}"`)}</article>`).join("")}</div>` : "<p>لا توجد سجلات متاحة لحسابك حاليًا.</p>"}<div class="sql-actions">${button("prev", "السابق", s.offset === 0 ? "disabled" : "")}<span>${d.records.length ? s.offset + 1 : 0}–${s.offset + d.records.length} من ${esc(d.total)}</span>${button("next", "التالي", s.offset + d.records.length >= d.total ? "disabled" : "")}</div>`,
    );
  }
  async function open(s, id) {
    const [loaded,own]=await Promise.all([api(s,`${s.kind}/${id}`),studentAssignments(s)?api(s,`assignments/${id}/submission`):null]);
    s.dirty=false;s.sub=own;s.files=own?.revisions[0]?[...own.revisions[0].files]:[];s.detail=loaded;s.pendingFiles=[];s.zone=loaded.timeZone||s.zone;
    const d = s.detail,
      r = d.item;
    if(assignmentTeacher(s)){shell(s,teacherDetail(s,d));return;}
    if(studentAssignments(s)){shell(s,studentDetail(s,d));return;}
    shell(
      s,
      `<h2>${esc(r.title)}</h2><p>${esc(r.subjectName)} · ${esc(r.className)} · ${txt(r.status)}</p><p class="lw-prose">${esc(r.instructions || r.description || "")}</p>${s.kind === "assignments" ? `<p>آخر موعد: ${date(r.dueAt,s.zone)} · العلامة القصوى: ${esc(r.maximumScore)} · ${r.allowLate ? "يسمح بالتسليم المتأخر مع وسمه" : "التسليم المتأخر غير مسموح"}</p>` : `<p>${txt(r.type)}</p>${r.url ? `<p><a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">فتح رابط المصدر</a></p>` : ""}`}${files(s, d.files)}<div class="sql-actions">${s.role === "teacher" && r.status === "draft" ? button("edit", "تعديل المسودة") + button("publish", "نشر") : ""}${s.role === "teacher" && r.status === "published" ? button(s.kind === "resources" ? "archive" : "close", s.kind === "resources" ? "أرشفة المصدر" : "إغلاق التسليم") : ""}${s.role === "teacher" && s.kind === "assignments" && r.status === "closed" ? button("archive", "أرشفة") : ""}</div>${s.role === "teacher" && s.kind === "assignments" ? `<h3>تسليمات الطلاب</h3>${d.submissions.length ? d.submissions.map((x) => `<article class="sql-card"><h3>${esc(x.studentName)}</h3><p>${txt(x.status)} · النسخة ${esc(x.currentRevisionNo)}</p>${button("submission", "عرض التسليم", `data-id="${esc(x.id)}"`)}</article>`).join("") : "<p>لم يحفظ الطلاب تسليمات لهذا الواجب بعد.</p>"}` : ""}`,
    );
  }
  async function editor(s, existing = false) {
    const r = existing ? s.detail.item : null;
    const choices = assignmentTeacher(s)?await api(s,'assignment-options'):await AwnHttp.data(`/api/assessment/${s.school}/assignments`);
    if (!choices.records.length) {
      shell(s, "<p>يلزم إسناد مادة وشعبة فعالة لحساب المعلم أولًا.</p>");
      return;
    }
    s.editing=!!r;s.id=r?.id||crypto.randomUUID();s.files=existing?[...s.detail.files]:[];s.pendingFiles=[];s.dirty=false;s.zone=choices.timeZone||s.zone;
    if(assignmentTeacher(s)){const due=r?.dueAtLocal?.slice(0,16)||new Intl.DateTimeFormat("sv-SE",{timeZone:s.zone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(r?.dueAt||Date.now()+86400000)).replace(" ","T");shell(s,teacherEditor(s,r,choices,due));return;}
    let due = r?.dueAt ? new Date(r.dueAt) : new Date(Date.now() + 86400000);
    due = new Date(due.getTime() - due.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    shell(
      s,
      `<h2>${existing ? "تعديل مسودة" : s.kind === "resources" ? "مصدر جديد" : "واجب جديد"}</h2><form data-lw-form="item"><fieldset><label>المادة والشعبة<select name="teachingAssignmentId" required>${choices.records.map((x) => `<option value="${esc(x.id)}" ${x.id === r?.teachingAssignmentId ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>${field("title", "العنوان", "text", `required maxlength="200" value="${esc(r?.title || "")}"`)}${s.kind === "assignments" ? `${field("dueAt", "آخر موعد للتسليم", "datetime-local", `required value="${due}"`)}${field("maximumScore", "العلامة القصوى", "number", `required min="0.0001" max="10000" step="0.0001" value="${esc(r?.maximumScore ?? 100)}"`)}<label><input name="allowLate" type="checkbox" ${r?.allowLate !== false ? "checked" : ""}>السماح بالتسليم بعد الموعد مع وسم «متأخر»</label><label>تعليمات الواجب<textarea name="instructions" maxlength="10000">${esc(r?.instructions || "")}</textarea></label>` : `<label>نوع المصدر<select name="type">${["document", "worksheet", "book", "video", "link", "other"].map((t) => `<option value="${t}" ${t === r?.type ? "selected" : ""}>${txt(t)}</option>`).join("")}</select></label><label>الوصف<textarea name="description" maxlength="2000">${esc(r?.description || "")}</textarea></label>${field("url", "رابط المصدر (اختياري)", "url", `maxlength="2048" value="${esc(r?.url || "")}"`)}<p class="sql-muted">يُنشر المصدر لطلاب المادة والشعبة المختارتين.</p>`}${attachments(s)}<div class="sql-actions"><button type="submit">حفظ المسودة</button>${button("cancel", "العودة")}</div></fieldset></form>`,
    );
  }
  async function submission(s, id = null) {
    s.dirty = false;
    s.sub = await api(
      s,
      `assignments/${s.detail.item.id}/submission${id ? "?submissionId=" + encodeURIComponent(id) : ""}`,
    );
    const d = s.sub,
      r = d.item,
      current = d.revisions[0];
    s.files = current ? [...current.files] : [];
    shell(
      s,
      `<h2>${esc(r.title)} · ${esc(d.submission?.studentName)}</h2><p>${txt(d.submission?.status || "draft")} · الموعد ${date(r.dueAt,s.zone)}</p>${button("cancel", "العودة للواجب")}
      ${s.role === "teacher" && d.submission && ["submitted", "late"].includes(d.submission.status) ? `<form data-lw-form="review"><fieldset><h3>تصحيح النسخة الحالية</h3>${field("score", "العلامة", "number", `min="0" max="${esc(r.maximumScore)}" step="0.0001"`)}<label>ملاحظة التصحيح / سبب الإعادة<textarea name="feedback" maxlength="3000"></textarea></label><div class="sql-actions"><button name="intent" value="grade">حفظ التصحيح</button><button name="intent" value="return">إعادة للتعديل</button></div><p class="sql-muted">العلامة والملاحظة محجوبتان حتى إعلان النتيجة. سبب الإعادة يظهر للطالب فورًا ليستطيع التعديل.</p></fieldset></form>` : ""}
      ${s.role === "teacher" && d.submission?.status === "graded" && !current?.releasedAt ? button("release", "إعلان النتيجة للطالب") : ""}
      <h3>سجل النسخ والتصحيح</h3><p class="sql-muted">أحدث 200 نسخة؛ النسخ السابقة محفوظة ولا تُستبدل.</p>${d.revisions.length ? d.revisions.map((v) => `<article class="sql-card"><h3>نسخة ${esc(v.number)} · ${v.submittedAt ? (v.late ? "مسلّمة متأخرة" : "مسلّمة") : "مسودة"}</h3><p>${date(v.submittedAt || v.savedAt)}</p><p class="lw-prose">${esc(v.text || "")}</p>${files(s, v.files)}${v.decision ? `<p>${txt(v.decision)} · ${v.releasedAt ? "النتيجة معلنة" : v.decision === "returned" ? "تحتاج تعديلًا" : "بانتظار إعلان المعلم"}</p>${v.score !== null ? `<p>العلامة: ${esc(v.score)} / ${esc(r.maximumScore)}</p>` : ""}${v.feedback ? `<p class="lw-prose">${esc(v.feedback)}</p>` : ""}` : ""}</article>`).join("") : "<p>لم تحفظ إجابة بعد.</p>"}`,
    );
  }
  async function upload(s) {
    const input=s.host.querySelector('[data-lw-file]');
    if(!s.pendingFiles?.length)s.pendingFiles=Array.from(input.files||[]);
    if(!s.pendingFiles.length)throw Error('اختر صورة أو ملفًا أولًا.');
    if(s.files.length+s.pendingFiles.length>10)throw Error('الحد الأقصى عشرة ملفات؛ أزل الملفات الزائدة.');
    if(s.pendingFiles.some(f=>!f.size||f.size>10*1024*1024))throw Error('حجم كل ملف يجب أن يكون بين بايت واحد و10 ميغابايت.');
    note(s,'جارٍ رفع المرفقات المختارة…');
    while(s.pendingFiles.length){
      const file=s.pendingFiles[0],body=new FormData();body.append('file',file);
      const data=await AwnHttp.data(`/api/files?schoolId=${s.school}`,{method:'POST',body});
      s.files.push({id:data.id,name:data.name||file.name});s.pendingFiles.shift();s.dirty=true;
      if(autoUpload(s))paintFiles(s);else s.host.querySelector('[data-lw-files]').innerHTML=files(s,s.files,true);
    }
    input.value='';note(s,s.role==='teacher'?'أضيفت المرفقات. احفظ المسودة أو أرسل الواجب للطلاب.':'رُفعت الملفات. احفظ المسودة أو سلّم إجابتك.');
  }
  async function action(s, b) {
    const a = b.dataset.lwAction;
    if (
      ["list", "new", "open", "prev", "next", "edit", "cancel", "submission"].includes(a) &&
      !discard(s)
    )
      return;
    if(a==="clear-filter"){s.query="";s.status="";s.offset=0;await list(s);}
    else if(a==="remove-pending"){s.pendingFiles.splice(Number(b.dataset.index),1);s.dirty=true;paintFiles(s);}
    else if (a === "list") {
      s.offset = 0;
      await list(s);
    } else if (a === "prev" || a === "next") {
      s.offset += a === "next" ? 20 : -20;
      await list(s);
    } else if (a === "new") await editor(s);
    else if (a === "edit") await editor(s, true);
    else if (a === "open") await open(s, b.dataset.id);
    else if (a === "cancel") {
      s.dirty = false;
      if (s.detail) await open(s, s.detail.item.id);
      else await list(s);
    } else if (a === "upload") await upload(s);
    else if (a === "remove-file") {
      s.files = s.files.filter((f) => f.id !== b.dataset.id);
      s.dirty = true;
      if(autoUpload(s))paintFiles(s);else s.host.querySelector("[data-lw-files]").innerHTML = files(s, s.files, true);
    } else if (a === "submission") await submission(s, b.dataset.id || null);
    else if (["publish", "close", "archive"].includes(a)) {
      if (
        !window.confirm(
          a === "publish"
            ? (assignmentTeacher(s)?"إرسال الواجب لطلاب الشعبة وإشعار أولياء الأمور بالمادة وموعد التسليم؟":"نشر المحتوى وقفل تعديله؟")
            : a === "close"
              ? "إغلاق حفظ وتسليم إجابات الطلاب لهذا الواجب؟"
              : "أرشفة المحتوى؟",
        )
      )
        return;
      const decision=await post(s, `${s.kind}/${s.detail.item.id}/decision`, {
        action: a,
        revision: s.detail.item.revision,
      });
      await open(s, s.detail.item.id);
      note(s, assignmentTeacher(s)&&a==="publish"?`أُرسل الواجب للطلاب. إشعارات أولياء الأمور: ${decision.guardianNotifications??0}.`:"تم تحديث الحالة.");
    } else if (a === "release") {
      if (!window.confirm("إعلان العلامة وملاحظة التصحيح للطالب؟")) return;
      await post(s, `assignments/${s.detail.item.id}/submissions/${s.sub.submission.id}/review`, {
        action: "release",
        revision: s.sub.submission.revision,
        score: null,
        feedback: null,
      });
      await submission(s, s.sub.submission.id);
      note(s, "أُعلنت النتيجة.");
    }
  }
  async function save(s, form, intent) {
    const f = new FormData(form);
    if (form.dataset.lwForm === "item") {
      const send=assignmentTeacher(s)&&intent==='send';
      if(send&&!window.confirm('إرسال الواجب لطلاب الشعبة وإشعار أولياء الأمور بموعد التسليم؟'))return;
      if(assignmentTeacher(s)&&s.pendingFiles?.length)await upload(s);
      const body = {
        id: s.id,
        teachingAssignmentId: f.get("teachingAssignmentId"),
        title: f.get("title"),
        fileIds: s.files.map((x) => x.id),
        revision: s.editing ? s.detail.item.revision : null,
      };
      if (s.kind === "assignments")
        Object.assign(body, {
          instructions: f.get("instructions") || null,
          dueAt: new Date(f.get("dueAt")).toISOString(),
          ...(assignmentTeacher(s)?{dueAtLocal:f.get("dueAt")}:{}),
          maximumScore: Number(f.get("maximumScore")),
          allowLate: f.has("allowLate"),
        });
      else
        Object.assign(body, {
          description: f.get("description") || null,
          type: f.get("type"),
          url: f.get("url") || null,
        });
      const saved=await post(s,s.kind+(s.editing?"/"+s.id:""),body,s.editing?"PUT":"POST");
      s.dirty=false;
      if(assignmentTeacher(s)){
        s.editing=true;
        s.detail=saved?.revision?{item:{...body,status:'draft',revision:saved.revision},files:[...s.files],submissions:[]}:await api(s,`${s.kind}/${s.id}`);
        if(send){
          let result;
          try{result=await post(s,`${s.kind}/${s.id}/decision`,{action:'publish',revision:s.detail.item.revision});}
          catch(error){throw Error('حُفظت المسودة، لكن تعذر تأكيد الإرسال. '+error.message);}
          await open(s,s.id);note(s,`أُرسل الواجب إلى طلاب الشعبة. إشعارات أولياء الأمور: ${result.guardianNotifications??0}.`);return;
        }
      }
      await open(s,s.id);note(s,'حُفظت المسودة ولم تُرسل للطلاب بعد.');
    } else if (form.dataset.lwForm === "submission") {
      if (intent === "submit" && !window.confirm("تسليم إجابتك للمعلم؟ لن تستطيع تعديلها إلا إذا أعادها إليك.")) return;
      if(s.pendingFiles?.length)await upload(s);
      await post(
        s,
        `assignments/${s.detail.item.id}/submission`,
        {
          revision: s.sub.submission?.revision || null,
          text: f.get("text") || null,
          fileIds: s.files.map((x) => x.id),
          submit: intent === "submit",
        },
        "PUT",
      );
      s.dirty = false;
      await open(s, s.detail.item.id);
      note(s, intent === "submit" ? "تم التسليم." : "حُفظت المسودة.");
    } else {
      if (
        !window.confirm(
          intent === "return"
            ? "إعادة النسخة للطالب مع إظهار سبب الإعادة؟"
            : "حفظ التصحيح دون إعلان النتيجة؟",
        )
      )
        return;
      await post(s, `assignments/${s.detail.item.id}/submissions/${s.sub.submission.id}/review`, {
        revision: s.sub.submission.revision,
        action: intent,
        score: intent === "grade" && f.get("score") !== "" ? Number(f.get("score")) : null,
        feedback: f.get("feedback") || null,
      });
      s.dirty = false;
      await submission(s, s.sub.submission.id);
      note(s, intent === "return" ? "أعيد الواجب للتعديل." : "حُفظ التصحيح؛ أعلن النتيجة عندما تصبح جاهزة.");
    }
  }
  window.AwnLearning = {
    async mount(host, options) {
      const s = {
        ...options,
        host,
        base: `/api/learning/${options.school}/`,
        kind: options.kind || "assignments",
        offset: 0,
        dirty: false,
        busy: false,
        files: [],
      };
      states.add(s);
      host.addEventListener("input", (e) => {
        if (e.target.closest("[data-lw-form]")) s.dirty = true;
      });
      host.addEventListener("change", (e) => {
        if (e.target.closest("[data-lw-form]")) s.dirty = true;
        if(autoUpload(s)&&e.target.matches('[data-lw-file]')){
          s.pendingFiles=[...(s.pendingFiles||[]),...Array.from(e.target.files||[])];e.target.value='';paintFiles(s);if(s.pendingFiles.length)busy(s,()=>upload(s));
        }
      });
      host.addEventListener("click", (e) => {
        const b = e.target.closest("[data-lw-action]");
        if (b) {
          e.preventDefault();
          busy(s, () => action(s, b));
        }
      });
      host.addEventListener("submit", (e) => {
        if(e.target.matches('[data-lw-filter]')){e.preventDefault();if(s.busy||!discard(s))return;const f=new FormData(e.target);s.query=String(f.get('q')||'');s.status=String(f.get('status')||'');s.offset=0;busy(s,()=>list(s));return;}
        const f = e.target.closest("[data-lw-form]");
        if (f) {
          e.preventDefault();
          const intent = e.submitter?.value || "save";
          busy(s, () => save(s, f, intent));
        }
      });
      await busy(s, () => list(s));
    },
    canLeave: () => live().every((s) => !s.busy && discard(s)),
    commitLeave: () => {
      for (const s of live()) s.dirty = false;
    },
  };
  document.addEventListener(
    "click",
    (e) => {
      if (!e.target.closest("[data-path],[data-view],[data-sql-go],[data-sql-refresh],[data-sql-retry]"))
        return;
      const visible = live().filter((s) => !s.host.closest("[hidden]"));
      if (visible.some((s) => s.busy || !discard(s))) {
        e.preventDefault();
        e.stopImmediatePropagation();
      } else visible.forEach((s) => (s.dirty = false));
    },
    true,
  );
  window.addEventListener("beforeunload", (e) => {
    if (live().some((s) => s.dirty || s.busy)) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
})();
