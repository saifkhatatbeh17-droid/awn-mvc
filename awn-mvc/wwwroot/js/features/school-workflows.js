// Live school workflows. No local demo persistence or optimistic success messages.
(() => {
  const states = new WeakMap(),
    active = new Set();
  const esc = (v) => AwnUtils.escapeHtml(String(v ?? ""));
  const labels = {
    new: "غير مسجل",
    draft: "مسودة",
    submitted: "مرسل",
    locked: "مقفل",
    present: "حاضر",
    absent: "غائب",
    late: "متأخر",
    excused: "بعذر",
    left_early: "غادر مبكرًا",
    approved: "معتمد",
    rejected: "مرفوض",
    returned: "معاد للتعديل",
    archived: "مؤرشف",
    cancelled: "ملغى",
    withdrawn: "مسحوب",
    active: "فعال",
    on_leave: "في إجازة",
    revoked: "مسحوب",
    completed: "مكتمل",
    scheduled: "مجدول",
    in_progress: "قيد التنفيذ",
    annual: "سنوية",
    sick: "مرضية",
    personal: "شخصية",
    unpaid: "دون راتب",
    departure: "مغادرة",
  };
  const text = (v) => esc(labels[v] || v),
    option = (id, name, selected) =>
      `<option value="${esc(id)}" ${id === selected ? "selected" : ""}>${esc(name)}</option>`;
  const button = (action, title, id = "") =>
    `<button type="button" data-wf-action="${action}" data-wf-id="${esc(id)}">${esc(title)}</button>`;
  const field = (name, title, type = "text", value = "", required = true, max = 500) =>
    `<label>${esc(title)}<input name="${name}" type="${type}" value="${esc(value)}" ${required ? "required" : ""} ${type === "number" ? 'step="any"' : ""} ${type === "text" ? 'maxlength="' + max + '"' : ""}></label>`;
  const area = (name, title, value = "", max = 3000) =>
    `<label>${esc(title)}<textarea name="${name}" rows="3" maxlength="${max}" required>${esc(value)}</textarea></label>`;
  const box = (title, html) => `<section class="sql-card"><h2>${esc(title)}</h2>${html}</section>`;
  const stamp = (v) => {
    if (!v) return "";
    return AwnUtils.dateTime(v);
  };
  const page = (s, total, length) =>
    `<div class="sql-pagination">${button("prev", "السابق")}<span>${length ? s.offset + 1 : 0}–${s.offset + length} من ${total}</span>${button("next", "التالي")}</div>`;
  const query = (s) => "schoolId=" + encodeURIComponent(s.school) + (s.ownOnly ? "&ownOnly=true" : "");
  const api = (s, kind, id = "") => "/api/workflows/" + kind + (id ? "/" + id : "") + "?" + query(s);
  async function all(url) {
    const out = [];
    let offset = 0;
    do {
      const data = await AwnHttp.data(
        url + (url.includes("?") ? "&" : "?") + "offset=" + offset + "&limit=200",
      );
      out.push(...data.records);
      offset += data.records.length;
      if (!data.records.length || offset >= data.total) break;
    } while (true);
    return out;
  }
  function message(s, value, error = false) {
    const e = s.host.querySelector("[data-wf-message]");
    if (e) {
      e.textContent = value;
      e.setAttribute("role", error ? "alert" : "status");
    }
  }
  function shell(s, html) {
    s.host.innerHTML = `<div data-wf-message role="status" tabindex="-1"></div>${html}`;
    s.host.querySelectorAll('[data-wf-action="prev"]').forEach((b) => (b.disabled = s.offset === 0));
    s.host
      .querySelectorAll('[data-wf-action="next"]')
      .forEach((b) => (b.disabled = s.offset + 20 >= s.total));
  }
  async function upload(s, input) {
    const file = input?.files?.[0];
    if (!file) throw Error("اختر ملفًا أولًا.");
    if(s.role==='teacher'&&s.kind==='leaves'&&s.files.length>=1)throw Error("يسمح بمرفق واحد للطلب. أزل المرفق الحالي قبل إرفاق بديل.");
    const form = new FormData();
    form.append("file", file);
    const result = await AwnHttp.data("/api/files?" + query(s), {
      method: "POST",
      body: form,
      timeoutMs: 60000,
    });
    s.files.push(result.id);
    s.dirty = true;
    const node = s.host.querySelector("[data-wf-files]");
    if (node) node.innerHTML = files(s);
    input.value = "";
    message(s, "تم رفع الملف وحفظه. أكمِل حفظ النموذج لربطه بالسجل.");
  }
  function files(s, editable = true) {
    return s.files
      .map(
        (id, i) =>
          `<span class="sql-badge"><a href="/api/files/${esc(id)}?${query(s)}" target="_blank" rel="noopener">مرفق ${i + 1}</a> ${editable ? button("remove-file", "إزالة من النموذج", id) : ""}</span>`,
      )
      .join("");
  }
  function attachments(s) {
    return `<div class="wf-attachments"><label>مرفق خاص — حتى 10 ميجابايت<input type="file" data-wf-file accept=".png,.jpg,.jpeg,.pdf,.txt,.docx"></label>${button("upload", "رفع المرفق")}<div data-wf-files>${files(s)}</div></div>`;
  }
  function attendanceSummary(s) {
    const form = s.host.querySelector('[data-wf-form="attendance-save"]');
    if (!form?.closest('.teacher-attendance')) return;
    // Read the checked choice itself: a submitted sheet disables its choices, and FormData skips disabled inputs.
    const status = (i) => form.querySelector(`[name="status-${i}"]:checked`)?.value || form.querySelector(`[name="status-${i}"][data-ta-legacy]`)?.value || '';
    const counts = { present: 0, absent: 0, late: 0, other: 0, unmarked: 0 };
    s.marks.forEach((_, i) => { const value = status(i); if (!value) counts.unmarked++; else if (value in counts) counts[value]++; else counts.other++; });
    const summary = s.host.querySelector('[data-ta-summary]');
    if (summary) summary.textContent = `${counts.present} حاضر · ${counts.absent} غائب · ${counts.late} متأخر${counts.other ? ` · ${counts.other} حالة أخرى مسجلة` : ''}${counts.unmarked ? ` · ${counts.unmarked} لم يُحدد` : ''}`;
    form.querySelectorAll('[data-ta-student]').forEach((row, i) => row.dataset.status = status(i) || 'unmarked');
  }
  function teacherAttendance(s, r, editable, filter) {
    const choices = [['present', 'حاضر', '✓'], ['absent', 'غائب', '−'], ['late', 'متأخر', '◷']];
    const rows = r.records.map((row, i) => {
      const legacy = row.status && !choices.some(([value]) => value === row.status);
      return `<li class="ta-student" data-ta-student><div class="ta-name"><strong>${esc(row.name)}</strong><small>${esc(row.code)}</small>${legacy ? `<span class="ta-previous">الحالة المسجلة: ${text(row.status)}</span><input type="hidden" name="status-${i}" value="${esc(row.status)}" data-ta-legacy>` : ''}</div><div class="ta-choices" role="radiogroup" aria-label="حضور ${esc(row.name)}">${choices.map(([value, label, icon]) => `<label class="ta-choice ta-${value}"><input type="radio" name="status-${i}" value="${value}" aria-label="${label} — ${esc(row.name)}" ${row.status === value ? 'checked' : ''} ${editable ? '' : 'disabled'}><span><i aria-hidden="true">${icon}</i>${label}</span></label>`).join('')}</div><input type="hidden" name="reason-${i}" value="${esc(row.reason || '')}">${row.reason ? `<p class="ta-reason">الملاحظة المسجلة: ${esc(row.reason)}</p>` : ''}</li>`;
    }).join('');
    shell(s, `<section class="sql-card teacher-attendance"><header class="ta-heading"><div><h2>كشف حضور الطلاب</h2><p>${esc(r.className)} <span>·</span> ${esc(r.subjectName)}</p></div><span class="ta-state">${text(r.status)}</span></header>${filter}${r.records.length ? `<form data-wf-form="attendance-save"><div class="ta-toolbar"><div><strong>الطلاب: ${r.records.length}</strong><p data-ta-summary role="status" aria-live="polite"></p></div>${editable ? button('all-present', 'حضور للجميع') : '<span class="ta-readonly">الكشف للقراءة فقط</span>'}</div><div class="ta-roster-head" aria-hidden="true"><span>اسم الطالب</span><span>حالة الحضور</span></div><ul class="ta-roster" aria-label="كشف حضور الطلاب">${rows}</ul><footer class="ta-footer">${editable ? '<div class="ta-save-actions"><button type="submit" name="action" value="submit" class="ta-primary">حفظ وإرسال الحضور</button><button type="submit" name="action" value="draft">حفظ كمسودة</button></div><p>يمكن تعديل المسودة. بعد الإرسال يصبح الكشف للقراءة فقط.</p>' : ''}<details class="ta-note"><summary>إضافة ملاحظة ${editable ? '(اختياري)' : 'للإجراء'}</summary><label>ملاحظة الكشف<input name="note" maxlength="500"></label></details>${r.canApprove && r.status === 'submitted' ? '<button name="action" value="lock">اعتماد وقفل</button>' : ''}${r.canApprove && ['submitted','locked'].includes(r.status) ? '<button name="action" value="reopen">إعادة فتح للتصحيح</button>' : ''}</footer></form>` : '<div class="ta-empty"><h3>لا يوجد طلاب مسجلون في هذه الشعبة</h3><p>اختر الحصة أو التاريخ المطلوب لعرض الطلاب.</p></div>'}</section>`);
    attendanceSummary(s);
  }
  async function attendance(s) {
    if (s.role === "parent") {
      if (!s.child) return shell(s, box("متابعة الحضور", "<p>اختر ابنًا مرتبطًا بحسابك لعرض حضوره.</p>"));
      const url =
        "/api/attendance/history?" +
        query(s) +
        "&studentId=" +
        encodeURIComponent(s.child) +
        "&offset=" +
        s.offset +
        "&limit=20" +
        (s.from ? "&from=" + s.from : "") +
        (s.to ? "&to=" + s.to : "");
      const data = await AwnHttp.data(url);
      s.total = data.total;
      s.from = data.from;
      s.to = data.to;
      shell(
        s,
        box(
          "سجل الحضور",
          `<form data-wf-form="history">${field("from", "من", "date", s.from)}${field("to", "إلى", "date", s.to)}<button>عرض</button></form>${data.records.length ? `<div class="sql-overflow"><table><caption>الكشوف المرسلة والمعتمدة للابن المختار</caption><thead><tr><th>التاريخ</th><th>الشعبة</th><th>الحالة</th><th>السبب</th></tr></thead><tbody>${data.records.map((r) => `<tr><td>${esc(r.date)}</td><td>${esc(r.className)}</td><td>${text(r.status)}</td><td>${esc(r.reason || "—")}</td></tr>`).join("")}</tbody></table></div>` : "<p>لا توجد سجلات متاحة خلال الفترة المحددة.</p>"}${page(s, data.total, data.records.length)}`,
        ),
      );
      return;
    }
    s.mode = s.mode || "lesson";
    const calendar = await AwnHttp.data(
      "/api/timetable/calendar?" + query(s) + "&days=1&limit=200" + (s.date ? "&from=" + s.date : ""),
    );
    s.date = calendar.from;
    let lessons = calendar.records.map((r) => ({
      id: r.id,
      name: s.role === "teacher" ? r.className + " · " + r.startTime.slice(0, 5) : r.subjectName + " / " + r.className + " / " + r.startTime,
    }));
    if (s.role === "teacher") {
      const covers = await all(api(s, "covers"));
      for (const row of covers.filter((r) => r.date === s.date && r.status === "active"))
        if (!lessons.some((l) => l.id === row.lessonId))
          lessons.push({ id: row.lessonId, name: "تغطية: " + row.subjectName + " / " + row.className });
    }
    if (s.mode === "daily") {
      const classes = await AwnHttp.data("/api/attendance/classes?" + query(s) + "&date=" + s.date);
      lessons = classes.records;
    }
    if (!lessons.some((l) => l.id === s.lesson)) s.lesson = lessons[0]?.id || "";
    const modeField = `<label>نوع الكشف<select name="mode">${option("lesson", "حضور الحصة", s.mode)}${option("daily", "الحضور الصباحي للشعبة", s.mode)}</select></label>`;
    const filter = s.role === "teacher" ? `<form data-wf-form="attendance-filter" class="ta-filter"><label>${s.mode === 'daily' ? 'الشعبة' : 'الشعبة والحصة'}<select name="lesson">${lessons.map(r => option(r.id, r.name, s.lesson)).join('')}</select></label>${field('date', 'التاريخ', 'date', s.date)}<button type="submit">عرض الطلاب</button><details class="ta-options"><summary>خيارات الكشف</summary>${modeField}</details></form>` : `<form data-wf-form="attendance-filter">${modeField}${field("date", "تاريخ الحضور", "date", s.date)}<label>الحصة<select name="lesson">${lessons.map((r) => option(r.id, r.name, s.lesson)).join("")}</select></label><button>عرض الكشف</button></form>`;
    if (!s.lesson) {
      shell(s, s.role === 'teacher' ? `<section class="sql-card teacher-attendance"><h2>كشف حضور الطلاب</h2>${filter}<div class="ta-empty"><h3>لا توجد حصص لهذا اليوم</h3><p>اختر تاريخًا آخر لعرض حصصك وطلابك.</p></div></section>` : box("الحضور والغياب", filter + "<p>لا توجد حصص متاحة لهذا الحساب في اليوم المحدد.</p>"));
      return;
    }
    s.register = await AwnHttp.data(
      "/api/attendance/" +
        (s.mode === "daily" ? "classes" : "lessons") +
        "/" +
        s.lesson +
        "?" +
        query(s) +
        "&date=" +
        s.date,
    );
    const r = s.register,
      editable = r.canRecord && ["new", "draft"].includes(r.status);
    s.marks = r.records;
    if (s.role === "teacher") return teacherAttendance(s, r, editable, filter);
    shell(
      s,
      box(
        "الحضور والغياب",
        filter +
          `<p>${esc(r.subjectName)} / ${esc(r.className)} · ${text(r.status)}</p>${r.records.length ? `<form data-wf-form="attendance-save"><div class="sql-actions">${editable ? button("all-present", "تحديد الجميع حاضرًا") : ""}${button("visual-roster", "العرض البصري للطلاب")}</div><div class="sql-overflow"><table><caption>طلاب الشعبة وفق تسجيلهم في تاريخ الكشف</caption><thead><tr><th>الطالب</th><th>الحالة</th><th>السبب / العذر</th></tr></thead><tbody>${r.records.map((row, i) => `<tr><td>${esc(row.name)}<br><small>${esc(row.code)}</small></td><td><select name="status-${i}" aria-label="حالة ${esc(row.name)}" ${editable ? "" : "disabled"}><option value="">لم تسجل</option>${["present", "absent", "late", "excused", "left_early"].map((k) => option(k, labels[k], row.status)).join("")}</select></td><td><input name="reason-${i}" aria-label="سبب الحالة للطالب ${esc(row.name)}" maxlength="500" value="${esc(row.reason)}" ${editable ? "" : "disabled"}></td></tr>`).join("")}</tbody></table></div>${field("note", "ملاحظة الحفظ أو القرار")}${editable ? '<button name="action" value="draft">حفظ مسودة</button><button name="action" value="submit">إرسال الكشف</button>' : ""}${r.canApprove && r.status === "submitted" ? '<button name="action" value="lock">اعتماد وقفل</button>' : ""}${r.canApprove && ["submitted", "locked"].includes(r.status) ? '<button name="action" value="reopen">إعادة فتح للتصحيح</button>' : ""}</form>` : "<p>لا يوجد طلاب مسجلون لهذه الحصة في هذا التاريخ.</p>"}${button("refresh", "تحديث الكشف")}`,
      ),
    );
  }
  async function plans(s) {
    if (s.editing) {
      const detail = await AwnHttp.data(api(s, "plans", s.editing)),
        p = detail.plan;
      s.detail = detail;
      s.files = p.content.fileIds || [];
      const editable =
        ["teacher"].includes(s.role) && ["draft", "returned"].includes(p.status);
      let html = `<p>${esc(p.title)} · ${text(p.status)} · النسخة ${p.version}</p>${button("back", "العودة للقائمة")}`;
      if (p.planType === "term") html = `<div class="term-detail-heading"><div><span class="term-kicker">الخطة الفصلية</span><h2>${esc(p.title)}</h2><p><span class="term-status">${text(p.status)}</span><span>النسخة ${p.version}</span></p></div><div class="sql-actions"><button type="button" data-wf-action="back" class="term-back-button"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h16m-6-6 6 6-6 6"/></svg><span>العودة للخطط</span></button><button type="button" data-wf-action="print-term-plan" class="term-print-button"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8V3h12v5M6 17H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 14h12v7H6zM17 11h2"/></svg><span>طباعة النموذج الرسمي</span></button></div></div>`;
      if (editable) html += await planForm(s, p);
      else if (p.planType === "term" && p.content.termPreparation) html += await termPlanForm(s, p, true);
      else if (p.planType === "daily" && p.content.preparation) html += await preparationForm(s, p, true);
      else
        html += `<h3>الأهداف</h3><p class="wf-pre">${esc(p.content.objectives)}</p><h3>الأنشطة</h3><p class="wf-pre">${esc(p.content.activities)}</p><h3>التقييم</h3><p class="wf-pre">${esc(p.content.assessment)}</p><div data-wf-files>${files(s, false)}</div>`;
      if (p.planType === "term" && editable) html += `<details class="term-extra"><summary>خيارات إضافية</summary><form data-wf-form="plan-decision"><input type="hidden" name="note" value="أرشفة الخطة الفصلية"><p>تؤدي الأرشفة إلى إخراج الخطة من العمل الجاري.</p><button name="action" value="archive">أرشفة الخطة</button></form></details>`;
      else html += `<form data-wf-form="plan-decision">${area("note", "ملاحظات الإجراء", "", 3000)}${editable ? '<p>يتطلب اعتماد هذا النموذج موافقة المدير والمشرف التربوي معًا على النسخة نفسها.</p><button name="action" value="submit">إرسال إلى المدير والمشرف التربوي</button>' : ""}${["supervisor", "principal"].includes(s.role) && p.status === "submitted" ? `${detail.reviews.some(r => r.version === p.version && r.reviewerRole === s.role && r.decision === "approved") ? "<p>تم تسجيل موافقتك؛ بانتظار الطرف الآخر.</p>" : '<button name="action" value="approved">اعتماد الخطة</button>'}<button name="action" value="returned">إعادة للتعديل</button>` : ""}${["teacher"].includes(s.role) && ["draft", "returned", "approved"].includes(p.status) ? '<button name="action" value="archive">أرشفة</button>' : ""}</form>`;
      if (p.status === "approved" && ["teacher"].includes(s.role))
        html += `<form data-wf-form="progress">${field("completedUnits", "الوحدات المنجزة", "number", detail.progress?.completedUnits ?? 0)}${field("totalUnits", "إجمالي وحدات الخطة", "number", detail.progress?.totalUnits ?? 1)}${field("note", "ملاحظة تقدم التنفيذ", "text", detail.progress?.note || "")}<button>حفظ تقدم التنفيذ</button></form>`;
      else if (detail.progress)
        html += `<p>تقدم التنفيذ: ${detail.progress.completedUnits} / ${detail.progress.totalUnits} وحدة · ${esc(detail.progress.note)}</p>`;
      html += `${p.planType === "term" ? "<details class=\"term-audit\"><summary>سجل المراجعة والنسخ السابقة</summary>" : ""}<h3>سجل المراجعة</h3>${detail.reviews.length ? detail.reviews.map((r) => `<p>النسخة ${r.version} · ${text(r.decision)} · ${esc(r.comments)} · ${stamp(r.reviewedAt)}</p>`).join("") : "<p>لا توجد مراجعات بعد.</p>"}<details><summary>نسخ الخطة السابقة (${detail.versions.length})</summary>${detail.versions
        .map((v) => {
          const c = JSON.parse(v.content);
          return `<article><h4>النسخة ${v.version}</h4><p>${esc(c.objectives)}</p><p>${esc(c.activities)}</p><p>${esc(c.assessment)}</p></article>`;
        })
        .join("")}</details>`;
      if (p.planType === "term") html += "</details>";
      shell(s, box("تفاصيل الخطة", html));
      return;
    }
    const data = await AwnHttp.data(
      api(s, "plans") + "&offset=" + s.offset + "&limit=20" + (s.type ? "&type=" + s.type : ""),
    );
    s.total = data.total;
    s.rows = data.records;
    if (s.role === "teacher") {
      s.detail = null; s.files = [];
      shell(s, box(s.type === "term" ? "الخطة الفصلية" : "التحضير اليومي", (s.type === "term" ? await termPlanForm(s) : await preparationForm(s)) + `<details class="lp-history"><summary>الخطط المحفوظة (${data.total})</summary>${data.records.map(r => `<p>${button("plan-open", r.title + " · " + text(r.status), r.id)}</p>`).join("")}${page(s, data.total, data.records.length)}</details>`));
      return;
    }
    if (s.role === "principal") {
      const rows = [...data.records].sort((a,b) => Number(b.status === "submitted") - Number(a.status === "submitted"));
      shell(s, `<section class="pd-approval-list"><p>راجع الخطة اليومية أو الفصلية المرسلة، ثم سجّل اعتمادك من داخلها.</p>${rows.map(r => `<article class="pd-approval-row"><div><h2 class="pd-row-title">${esc(r.title)}</h2><p>${esc(r.teacherName)} · ${esc(r.subjectName)} · ${esc(r.className)} · ${r.planType === "term" ? "فصلية" : "يومية"}</p></div><span class="pd-status" data-status="${esc(r.status)}">${r.status === "submitted" ? "مرسلة للاعتماد" : text(r.status)}</span>${button("plan-open", r.status === "submitted" ? "مراجعة واعتماد" : "عرض الخطة", r.id)}</article>`).join("") || '<p class="pd-empty">لا توجد خطط متاحة.</p>'}${data.total > 20 ? page(s,data.total,data.records.length) : ""}</section>`);
      return;
    }
    shell(
      s,
      box(
        "الخطط الدراسية",
        `${data.canManage ? button("new-plan", "إضافة خطة") : ""}${data.records.length ? data.records.map((r) => `<article class="sql-card"><h3>${esc(r.title)}</h3><p>${esc(r.subjectName)} / ${esc(r.className)} · ${esc(r.teacherName)}</p><p>${text(r.status)} · النسخة ${r.version}</p>${button("plan-open", "عرض الخطة", r.id)}</article>`).join("") : "<p>لا توجد خطط متاحة ضمن نطاق حسابك.</p>"}${page(s, data.total, data.records.length)}`,
      ),
    );
  }
  async function termPlanForm(s, p = null, readonly = false) {
    const assignments = readonly ? [{id:p.assignmentId,name:p.subjectName + " / " + p.className}] : await all(api(s, "options/assignments"));
    return AwnTermPlan.markup(assignments, p, s.detail?.reviews || [], readonly, (await window.AwnSession?.ready)?.name || "");
  }
  async function preparationForm(s, p = null, readonly = false) {
    const assignments = readonly ? [{id:p.assignmentId,name:p.subjectName + " / " + p.className}] : await all(api(s, "options/assignments"));
    const c = p?.content || {}, d = c.preparation || {};
    const signatureIcon = (approved = false) => `<span class="lp-signature-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6z"/>${approved ? '<path d="m8 12 3 3 5-6"/>' : '<circle cx="12" cy="10" r="2"/><path d="M8 16a4 4 0 0 1 8 0"/>'}</svg></span>`;
    const approval = (role, label) => {
      const review = (s.detail?.reviews || []).filter(r => r.version === p?.version && r.reviewerRole === role).at(-1);
      const approved = review?.decision === "approved";
      const signature = approved ? `${review.reviewerName} · ${stamp(review.reviewedAt)}` : "";
      return `<span class="lp-approval ${approved ? "is-approved" : ""}" data-approval-signature="${esc(signature)}">${signatureIcon(approved)}<span class="lp-approval-copy"><strong>${label}</strong><span class="lp-approval-detail">${approved ? esc(review.reviewerName) : review?.decision === "returned" ? "أُعيدت للتعديل" : "بانتظار الاعتماد"}</span>${approved ? "<small>تم الاعتماد</small>" : ""}</span></span>`;
    };
    const stages = ["التهيئة والإدماج|Engagement", "الشرح والتفسير|Explanation", "التوسع ودعم التميز|Elaboration", "تأكيد التعلم (الغلق)|Closing"];
    const input = (name, label, value = "", type = "text", max = 200) => `<label>${label}<input name="${name}" type="${type}" maxlength="${max}" ${["title", "lessonDate"].includes(name) ? "required" : ""} ${type === "number" ? 'min="0" max="300"' : ""} value="${esc(value)}"></label>`;
    const textarea = (name, label, value = "", max = 2000) => `<label>${label}<textarea name="${name}" ${name === "objectives" ? "required" : ""} maxlength="${max}" rows="3">${esc(value)}</textarea></label>`;
    return `<form data-wf-form="plan-save" class="lesson-preparation"><div class="lp-toolbar"><span>${p ? text(p.status) + " · النسخة " + p.version : "خطة جديدة"}</span><button type="button" data-wf-action="print-plan">طباعة</button></div><fieldset ${readonly ? "disabled" : ""}><h2>خطة درس</h2><div class="lp-header lp-lesson-fields"><label>المبحث والشعبة<select name="assignmentId" required ${p ? "disabled" : ""}><option value="">اختر الشعبة</option>${assignments.map(r => option(r.id, r.name, p?.assignmentId)).join("")}</select></label>${input("unit", "عنوان الوحدة", d.unit)}${input("title", "موضوع الدرس", p?.title)}${input("lessonCount", "عدد الحصص", d.lessonCount || 1, "number")}${input("lessonDate", "تاريخ التنفيذ", c.lessonDate || "", "date")}</div><input type="hidden" name="planType" value="daily"><div class="lp-context">${textarea("priorLearning", "التعلم القبلي", d.priorLearning)}${textarea("objectives", "النتاجات التعليمية", c.objectives, 5000)}</div><div class="lp-header lp-execution-fields">${input("section", "الصف / الشعبة", d.section || p?.className)}${input("studentCount", "عدد الطلبة الكلي", d.studentCount ?? "", "number")}${input("periodOrder", "ترتيب الحصة / الحصص", d.periodOrder || "")}${input("teacherName", "اسم المعلم", d.teacherName || p?.teacherName)}</div><div class="lp-table-wrap"><table class="lp-stages"><thead><tr><th>مراحل الحصة</th><th>دور المعلم<br><small>Teacher Action</small></th><th>دور المتعلم<br><small>Learner Action</small></th><th>الزمن بالدقائق</th></tr></thead><tbody>${stages.map((label, i) => { const row = d.stages?.[i] || {}; return `<tr><th scope="row"><span>${i+1}. ${label.split("|")[0]}</span><small lang="en">${label.split("|")[1]}</small>${i === 1 ? '<small>مع مراعاة مستويات الطلبة (التعليم المتمايز)</small>' : ""}</th><td>${textarea("teacher-"+i, "دور المعلم — " + label.split("|")[0], row.teacher || (!c.preparation && i === 0 ? c.activities : ""))}</td><td>${textarea("learner-"+i, "دور المتعلم — " + label.split("|")[0], row.learner)}</td><td>${input("minutes-"+i, "الزمن", row.minutes ?? "", "number")}</td></tr>`; }).join("")}</tbody></table></div><input type="hidden" name="assessment" value="${esc(c.assessment || "التحقق من تحقق النتاجات في مرحلة تأكيد التعلم")}">${textarea("reflection", "التأمل الذاتي حول عمليتي التعلم والتعليم", d.reflection, 3000)}<div class="lp-signatures"><span class="lp-author">${signatureIcon()}<span class="lp-approval-copy"><strong>المعلم</strong><span>${esc(d.teacherName || p?.teacherName || "يُحدّد في بيانات الدرس")}</span><small>اسم المعلم وتوقيعه</small></span></span>${approval("supervisor", "المشرف التربوي")}${approval("principal", "مدير المدرسة")}</div></fieldset>${readonly ? "" : '<div class="lp-toolbar lp-save"><button type="submit">حفظ الخطة</button><span>احفظ الخطة، ثم أرسلها إلى المدير والمشرف التربوي للمراجعة.</span></div>'}</form>`;
  }
  async function planForm(s, p = null) {
    if ((p?.planType || s.type) === "term") return termPlanForm(s, p);
    if (s.role === "teacher" && (!p || p.planType === "daily") && s.type !== "term") return preparationForm(s, p);
    const assignments = await all(api(s, "options/assignments"));
    const c = p?.content || {};
    return `<form data-wf-form="plan-save"><fieldset ${p ? "disabled" : ""}><label>الإسناد<select name="assignmentId" required><option value="">اختر المادة والشعبة</option>${assignments.map((r) => option(r.id, r.name, p?.assignmentId)).join("")}</select></label><label>نوع الخطة<select name="planType">${option("daily", "يومية", p?.planType || s.type || "daily")}${option("term", "فصلية", p?.planType || s.type)}</select></label></fieldset>${field("title", "عنوان الخطة", "text", p?.title || "", true, 200)}${field("lessonDate", "تاريخ الخطة اليومية — يترك فارغًا للفصلية", "date", c.lessonDate || "", false)}${area("objectives", "الأهداف", c.objectives || "", 5000)}${area("activities", "الأنشطة", c.activities || "", 10000)}${area("assessment", "التقييم", c.assessment || "", 5000)}<label>المصادر<textarea name="resources" maxlength="3000">${esc(c.resources)}</textarea></label>${attachments(s)}${field("note", "سبب الحفظ")}<button>حفظ نسخة الخطة</button></form>`;
  }
  function dateLabel(value, options = { day: "numeric", month: "long", year: "numeric" }) {
    if (!value) return "—";
    const parsed = new Date(`${String(value).slice(0, 10)}T12:00:00Z`);
    return Number.isNaN(parsed.getTime()) ? esc(value) : new Intl.DateTimeFormat("ar-JO-u-nu-latn", { ...options, timeZone: "UTC" }).format(parsed);
  }
  const dayCount = (n) => (n === 1 ? "يوم واحد" : n === 2 ? "يومان" : `${n} ${n % 100 >= 3 && n % 100 <= 10 ? "أيام" : "يومًا"}`);
  function leavePeriod(r, today) {
    const sameYear = [r.startDate, r.endDate].every((d) => String(d).slice(0, 4) === String(today).slice(0, 4)),
      year = sameYear ? {} : { year: "numeric" };
    if (r.leaveType === "departure" || r.startDate === r.endDate)
      return `<strong>${dateLabel(r.startDate, { weekday: "long", day: "numeric", month: "long", ...year })}</strong><span>${r.leaveType === "departure" ? `من <bdi>${esc(String(r.startTime || "").slice(0, 5))}</bdi> إلى <bdi>${esc(String(r.endTime || "").slice(0, 5))}</bdi>` : dayCount(1)}</span>`;
    const days = Math.round((Date.parse(r.endDate) - Date.parse(r.startDate)) / 864e5) + 1,
      short = { day: "numeric", month: "long", ...year },
      sameMonth = String(r.startDate).slice(0, 7) === String(r.endDate).slice(0, 7);
    return `<strong>${dateLabel(r.startDate, sameMonth ? { day: "numeric" } : short)} – ${dateLabel(r.endDate, short)}</strong><span>${dayCount(days)}</span>`;
  }
  function leaveRow(s, r, today) {
    const name = esc(r.employeeName),
      waiting = r.status === "submitted",
      now = r.phase === "current" && r.startDate <= today,
      state = r.phase === "current" ? (now ? ["done", r.leaveType === "departure" ? "مغادرة اليوم" : "في إجازة اليوم"] : ["info", "قادمة"])
        : { approved: ["closed", "معتمدة"], rejected: ["warn", "مرفوضة"], cancelled: ["closed", "ملغاة"], withdrawn: ["closed", "سحبها الموظف"] }[r.status] || ["closed", text(r.status)],
      balance = waiting && r.balanceDays !== null && r.balanceDays !== undefined;
    const form = (body) => `<form data-wf-form="leave-decision" data-wf-id="${esc(r.id)}" novalidate>${body}</form>`;
    let action = "";
    if (waiting && r.isOwn) action = `<details class="lv-decision"><summary>سحب طلبي</summary>${form(`${field("note", "سبب السحب", "text", "", true, 1000)}<div class="lv-buttons"><button name="action" value="withdrawn">سحب الطلب</button></div>`)}</details>`;
    else if (waiting) action = `<details class="lv-decision"><summary aria-label="مراجعة طلب ${name}">مراجعة</summary>${form(`${field("note", "ملاحظة القرار — تظهر للموظف", "text", "", true, 1000)}${balance ? `<label>الأيام المحتسبة من رصيده<input name="daysUsed" type="number" min="0.01" step="0.01" data-balance="${esc(r.balanceDays)}" data-days="${Math.round((Date.parse(r.endDate) - Date.parse(r.startDate)) / 864e5) + 1}"><small>المتبقي من رصيده: ${esc(r.balanceDays)}. مطلوبة عند الاعتماد.</small></label>` : r.leaveType === "departure" ? "" : '<p class="sa-muted">لا رصيد مضبوطًا لهذا النوع والفترة، فلن تُخصم أيام عند الاعتماد.</p>'}<div class="lv-buttons"><button name="action" value="approved" class="sa-primary">اعتماد</button><button name="action" value="rejected">رفض</button></div>`)}</details>`;
    else if (r.status === "approved" && !r.isOwn) action = `<details class="lv-decision lv-cancel"><summary aria-label="إلغاء إجازة ${name}">إلغاء</summary>${form(`<p class="sa-muted">يُلغى الإذن وتُلغى معه حصص التغطية الفعالة، وتعود الأيام المحتسبة إلى الرصيد.</p>${field("note", "سبب الإلغاء", "text", "", true, 1000)}<div class="lv-buttons"><button name="action" value="cancelled" class="lv-danger">إلغاء الإجازة</button></div>`)}</details>`;
    return `<li class="sa-row lv-row"><div><h3>${name}</h3><p>${r.leaveType === "departure" ? "مغادرة" : `إجازة ${text(r.leaveType)}`}</p></div><div class="sa-row-due">${leavePeriod(r, today)}</div><div class="lv-reason">${waiting ? "" : `<span class="sa-state sa-state--${state[0]}">${state[1]}</span>`}<p>${esc(r.reason)}</p>${r.fileId ? `<a href="/api/files/${esc(r.fileId)}?${query(s)}" target="_blank" rel="noopener">عرض المرفق</a>` : ""}${r.decisionNote ? `<p class="lv-note"><b>${r.reviewerName ? esc(r.reviewerName) : "ملاحظة القرار"}:</b> ${esc(r.decisionNote)}</p>` : ""}</div>${action}</li>`;
  }
  function leaveFormValid(form, action) {
    const { note, daysUsed: days } = form.elements,
      problems = [];
    if (!note.value.trim()) problems.push([note, action === "cancelled" || action === "withdrawn" ? "اكتب السبب." : "اكتب ملاحظة القرار."]);
    if (days && action === "approved") {
      const value = Number(days.value),
        most = Math.min(Number(days.dataset.balance), Number(days.dataset.days));
      if (!days.value) problems.push([days, "أدخل الأيام المحتسبة من الرصيد."]);
      else if (!(value > 0) || days.validity.stepMismatch) problems.push([days, "أدخل عددًا أكبر من صفر، بمنزلتين عشريتين على الأكثر."]);
      else if (value > most) problems.push([days, most > 0 ? `الحد الأعلى ${most}، وفق مدة الطلب والرصيد المتبقي.` : "لا يوجد رصيد متبقٍ لاحتساب هذه الإجازة."]);
    }
    return showProblems(form, problems);
  }
  // Shows each problem under its own field, in Arabic, and moves to the first one.
  function showProblems(form, problems) {
    form.querySelectorAll(".lv-error").forEach((n) => n.remove());
    form.querySelectorAll("[aria-invalid]").forEach((n) => { n.removeAttribute("aria-invalid"); n.removeAttribute("aria-describedby"); });
    for (const [input, problem] of problems) {
      const id = `lv-${input.name}-${form.dataset.wfId}`;
      input.setAttribute("aria-invalid", "true");
      input.setAttribute("aria-describedby", id);
      input.closest("label").insertAdjacentHTML("afterend", `<p class="lv-error" id="${esc(id)}">${esc(problem)}</p>`);
    }
    problems[0]?.[0].focus();
    return !problems.length;
  }
  function leaveRegister(s, data) {
    const groups = [["waiting", "بانتظار قرارك"], ["principal", "بانتظار قرار المدير"], ["current", "الحالية والقادمة"], ["past", "السابقة"]]
      .map(([phase, title]) => [title, data.records.filter((r) => r.phase === phase)])
      .filter(([, rows]) => rows.length);
    shell(s, `<section class="sql-card sa-workspace lv-workspace">${groups.length ? groups.map(([title, rows]) => `<section class="sa-group"><h2>${title}</h2><ul class="sa-list">${rows.map((r) => leaveRow(s, r, data.today)).join("")}</ul></section>`).join("") : '<div class="sa-empty"><h2>لا توجد طلبات بعد</h2><p>تظهر هنا طلبات الإجازة والمغادرة فور إرسالها من الموظفين.</p></div>'}${data.total > 20 ? page(s, data.total, data.records.length) : ""}</section>`);
  }
  function principalLeaveReview(s, data) {
    const orderedRecords = [...data.records].sort((a, b) => Number(b.status === "submitted" && !b.isOwn) - Number(a.status === "submitted" && !a.isOwn));
    const cards = orderedRecords.map(r => {
      const submitted = r.status === "submitted";
      const canDecide = !r.isOwn && (submitted || r.status === "approved");
      const statusLabel = submitted ? "بانتظار قرار المدير" : text(r.status);
      const dateRange = r.leaveType === "departure"
        ? `${dateLabel(r.startDate)} · ${String(r.startTime || "").slice(0, 5)}–${String(r.endTime || "").slice(0, 5)}`
        : `${dateLabel(r.startDate)}${r.endDate && r.endDate !== r.startDate ? ` <span aria-hidden="true">←</span> ${dateLabel(r.endDate)}` : ""}`;
      return `<article class="pd-leave" aria-labelledby="pd-leave-${esc(r.id)}">
        <header class="pd-leave-head">
          <div class="pd-leave-person">
            <span class="pd-leave-icon material-symbols-outlined" aria-hidden="true">${r.leaveType === "departure" ? "schedule" : "event_available"}</span>
            <div class="pd-leave-person-copy"><p class="pd-leave-type">${r.leaveType === "departure" ? "طلب مغادرة" : `طلب إجازة · ${text(r.leaveType)}`}</p><h3 id="pd-leave-${esc(r.id)}"><bdi>${esc(r.employeeName)}</bdi></h3></div>
          </div>
          <span class="pd-status" data-status="${esc(r.status)}">${statusLabel}</span>
        </header>
        <dl class="pd-leave-facts">
          <div class="pd-leave-period"><dt>${r.leaveType === "departure" ? "موعد المغادرة" : "فترة الإجازة"}</dt><dd><bdi>${dateRange}</bdi></dd></div>
          ${r.submittedAt ? `<div><dt>تاريخ تقديم الطلب</dt><dd><bdi>${esc(stamp(r.submittedAt))}</bdi></dd></div>` : ""}
        </dl>
        <section class="pd-leave-reason" aria-label="سبب الطلب"><span class="pd-leave-reason-label">سبب الطلب</span><p>${esc(r.reason || "لم يُذكر سبب للطلب.")}</p></section>
        ${r.decisionNote ? `<div class="pd-leave-note"><strong>ملاحظة القرار السابق</strong><p>${esc(r.decisionNote)}</p>${r.reviewerName ? `<small>${esc(r.reviewerName)}${r.decidedAt ? ` · ${esc(stamp(r.decidedAt))}` : ""}</small>` : ""}</div>` : ""}
        <footer class="pd-leave-footer">
          ${r.fileId ? `<a class="pd-leave-attachment" href="/api/files/${esc(r.fileId)}?${query(s)}" target="_blank" rel="noopener"><span class="material-symbols-outlined" aria-hidden="true">attach_file</span>عرض المرفق</a>` : '<span class="pd-leave-no-attachment">لا يوجد مرفق</span>'}
          ${r.isOwn ? '<p class="pd-leave-self-note">لا يمكن اعتماد طلبك الشخصي من حسابك.</p>' : ""}
        </footer>
        ${canDecide ? `<details class="pd-leave-decision" ${submitted ? "" : ""}>
          <summary>${submitted ? "مراجعة الطلب واتخاذ القرار" : "إدارة الإجازة المعتمدة"}</summary>
          <form data-wf-form="leave-decision" data-wf-id="${esc(r.id)}" aria-label="قرار ${r.leaveType === "departure" ? "المغادرة" : "الإجازة"} لـ ${esc(r.employeeName)}">
            <div class="pd-leave-decision-fields">${field("note", submitted ? "ملاحظة القرار — تظهر للموظف" : "سبب الإلغاء", "text", "", true, 1000)}
            ${submitted ? field("daysUsed", "أيام الرصيد المحتسبة · عند الحاجة", "number", "", false) : ""}</div>
            ${submitted ? '<div class="pd-decision-actions"><button type="submit" name="action" value="approved" class="pd-primary"><span class="material-symbols-outlined" aria-hidden="true">check_circle</span>موافقة</button><button type="submit" name="action" value="rejected" class="pd-danger"><span class="material-symbols-outlined" aria-hidden="true">cancel</span>رفض الطلب</button></div>' : '<div class="pd-decision-actions"><button type="submit" name="action" value="cancelled" class="pd-danger">إلغاء الإجازة وتغطياتها الفعالة</button></div>'}
          </form></details>` : r.isOwn ? "" : ""}
      </article>`;
    }).join("");
    const pendingOnPage = orderedRecords.filter(r => r.status === "submitted" && !r.isOwn).length;
    shell(s, `<section class="pd-leave-list" aria-labelledby="pd-leave-heading">
      <header class="pd-list-header"><div><span class="pd-list-eyebrow">قرارات شؤون الموظفين</span><h2 id="pd-leave-heading">طلبات الإجازة والمغادرة</h2><p>راجع سبب الطلب ومدته، ثم سجّل قرار الموافقة أو الرفض.</p></div><div class="pd-leave-summary"><strong>${pendingOnPage}</strong><span>بانتظار القرار ضمن الطلبات المعروضة</span><small>${data.total} طلبًا في السجل</small></div></header>
      ${cards || '<div class="pd-empty"><span class="material-symbols-outlined" aria-hidden="true">event_busy</span><h3>لا توجد طلبات مسجلة</h3><p>ستظهر هنا طلبات الإجازة والمغادرة التي يرسلها الموظفون.</p></div>'}
      ${data.total > 20 ? page(s, data.total, data.records.length) : ""}
    </section>`);
  }
  async function leaves(s) {
    const data = await AwnHttp.data(api(s, "leaves") + "&offset=" + s.offset + "&limit=20");
    s.rows = data.records;
    s.total = data.total;
    if (s.role === "principal" && !s.ownOnly) {
      principalLeaveReview(s, data);
      return;
    }
    if (s.role === "admin" && !s.ownOnly) {
      leaveRegister(s, data);
      return;
    }
    if(s.role==='teacher'){
      shell(s,AwnTeacherLeave.template(s,data,files(s)));
      AwnTeacherLeave.sync(s.host.querySelector('[data-wf-form="leave-create"]'));
      return;
    }
    shell(
      s,
      box(
        "الإجازات والمغادرات",
        `${s.ownOnly ? `<form data-wf-form="leave-create"><label>نوع الطلب<select name="leaveType">${["annual", "sick", "personal", "unpaid", "departure"].map((k) => option(k, labels[k], "personal")).join("")}</select></label>${field("startDate", "من تاريخ", "date")}${field("endDate", "إلى تاريخ", "date")}${field("startTime", "بداية المغادرة فقط", "time", "", false)}${field("endTime", "نهاية المغادرة فقط", "time", "", false)}${area("reason", "سبب الطلب", "", 2000)}${attachments(s)}<button>${s.role === "principal" && s.ownOnly ? "إرسال إلى إدارة النظام" : "إرسال الطلب"}</button>${s.role === "principal" && s.ownOnly ? "<p>تراجع طلبك إدارة النظام للموافقة أو الرفض.</p>" : ""}</form>` : ""}${data.records.length ? data.records.map((r) => `<article class="sql-card"><h3>${esc(r.employeeName)} · ${text(r.leaveType)}</h3><p>${esc(r.startDate)} — ${esc(r.endDate)} ${r.startTime ? esc(r.startTime) + "–" + esc(r.endTime) : ""}</p><p>${text(r.status)} · ${esc(r.reason)}</p>${r.fileId ? `<a href="/api/files/${esc(r.fileId)}?${query(s)}" target="_blank" rel="noopener">تحميل المرفق</a>` : ""}${r.status === "submitted" ? `<form data-wf-form="leave-decision" data-wf-id="${r.id}">${field("note", "سبب القرار")}<button name="action" value="withdrawn">سحب الطلب</button></form>` : ""}</article>`).join("") : "<p>لا توجد طلبات متاحة.</p>"}${page(s, data.total, data.records.length)}`,
      ),
    );
  }
  async function covers(s) {
    const data = await AwnHttp.data(api(s, "covers") + "&offset=" + s.offset + "&limit=20");
    s.total = data.total;
    if (s.coverHistory) {
      shell(s, box("سجل تكليفات الإشغال", data.records.length ? `
        <div class="ps-history-list">${data.records.map(r => `
          <article class="ps-history-row">
            <div><h3>${esc(r.subjectName)} · ${esc(r.className)}</h3>
              <p>المعلم البديل · ${esc(r.substituteName)} <span aria-hidden="true">·</span> <bdi>${esc(r.date)}</bdi></p></div>
            <span class="${r.status === "active" ? "ps-covered" : "ps-history-status"}">${r.status === "active" ? "تم الإسناد" : text(r.status)}</span>
            ${r.status === "active" ? `<details><summary>إلغاء التكليف</summary>
              <form data-wf-form="cover-cancel" data-wf-id="${esc(r.id)}">${field("note", "سبب الإلغاء")}<button>تأكيد الإلغاء</button></form></details>` : ""}
          </article>`).join("")}</div>${data.total > 20 ? page(s, data.total, data.records.length) : ""}`
        : '<p class="ps-empty">لا توجد تكليفات إشغال مسجلة بعد.</p>'));
      return;
    }
    let form = "";
    if (s.role !== "teacher") {
      const leaves = (await all(api(s, "leaves"))).filter((r) => r.status === "approved");
      const cal = await AwnHttp.data(
        "/api/timetable/calendar?" + query(s) + "&days=1&limit=200" + (s.date ? "&from=" + s.date : ""),
      );
      s.date = cal.from;
      form = `<form data-wf-form="cover-date">${field("date", "يوم التغطية", "date", s.date)}<button>عرض حصص اليوم</button></form><form data-wf-form="cover-create"><label>الإجازة المعتمدة<select name="leaveId" required><option value="">اختر الإجازة</option>${leaves.map((r) => option(r.id, r.employeeName + " / " + r.startDate + " — " + r.endDate, "")).join("")}</select></label><label>الحصة<select name="lessonId" required><option value="">اختر الحصة</option>${cal.records.map((r) => option(r.id, r.subjectName + " / " + r.className + " / " + r.teacherName + " / " + r.startTime, "")).join("")}</select></label>${button("candidates", "فحص المعلمين المتاحين والتعارضات")}<div data-wf-candidates></div>${field("note", "سبب التكليف")}<button>حفظ تكليف التغطية</button></form>`;
    }
    shell(
      s,
      box(
        "حصص التغطية",
        form +
          (data.records.length
            ? data.records
                .map(
                  (r) =>
                    `<article class="sql-card"><h3>${esc(r.subjectName)} / ${esc(r.className)}</h3><p>${esc(r.date)} · البديل: ${esc(r.substituteName)} · ${text(r.status)}</p>${s.role !== "teacher" && r.status === "active" ? `<form data-wf-form="cover-cancel" data-wf-id="${r.id}">${field("note", "سبب الإلغاء")}<button>إلغاء التكليف</button></form>` : ""}</article>`,
                )
                .join("")
            : "<p>لا توجد تكليفات تغطية.</p>") +
          page(s, data.total, data.records.length),
      ),
    );
  }
  async function visits(s) {
    if (s.editing) {
      const detail = await AwnHttp.data(api(s, "visits", s.editing));
      s.detail = detail;
      const v = detail.visit,
        editable = s.role !== "teacher" && ["scheduled", "in_progress"].includes(v.status);
      shell(
        s,
        box(
          "الزيارة الإشرافية",
          `${button("back", "العودة للقائمة")}<p>${stamp(v.scheduledAt)} · ${text(v.status)}</p><form data-wf-form="visit-decision"><div class="sql-overflow"><table><caption>بنود التقييم</caption><thead><tr><th>البند</th><th>العلامة</th><th>الدليل / الملاحظة</th></tr></thead><tbody>${detail.ratings.map((r, i) => `<tr><td>${esc(r.description)} / ${r.maximumScore}</td><td><input name="score-${i}" type="number" min="0" max="${r.maximumScore}" step="0.0001" value="${esc(r.score)}" aria-label="علامة ${esc(r.description)}" ${editable ? "" : "disabled"}></td><td><input name="comment-${i}" maxlength="2000" value="${esc(r.comment)}" aria-label="ملاحظة ${esc(r.description)}" ${editable ? "" : "disabled"}></td></tr>`).join("")}</tbody></table></div>${editable || (s.role !== "teacher" && v.status === "completed") ? area("recommendations", "التوصيات أو سبب الإجراء", v.recommendations || "", 3000) : `<div class="sql-card"><h3>التوصيات</h3><p>${esc(v.recommendations || "لا توجد توصيات مسجلة.")}</p></div>`}${editable ? '<button name="action" value="save">حفظ التقييم</button><button name="action" value="complete">إكمال وقفل الزيارة</button><button name="action" value="cancel">إلغاء الزيارة</button>' : ""}${s.role !== "teacher" && v.status === "completed" ? '<button name="action" value="correct">إنشاء سجل تصحيح مستقل</button>' : ""}</form>`,
        ),
      );
      return;
    }
    const data = await AwnHttp.data(api(s, "visits") + "&offset=" + s.offset + "&limit=20");
    s.total = data.total;
    let forms = "";
    if (s.role !== "teacher") {
      const [rubrics, employees] = await Promise.all([
        AwnHttp.data(api(s, "rubrics")),
        all(api(s, "options/employees")),
      ]);
      forms = `<details><summary>إنشاء نسخة معيار تقييم</summary><form data-wf-form="rubric-create">${field("code", "رمز المعيار", "text", "", true, 50)}${field("title", "عنوان المعيار", "text", "", true, 200)}<div data-wf-criteria>${criterion(0)}</div>${button("add-criterion", "إضافة بند")}${field("note", "سبب إنشاء النسخة")}<button>حفظ واعتماد نسخة المعيار</button></form></details><form data-wf-form="visit-create"><label>المعيار المعتمد<select name="rubricId" required><option value="">اختر المعيار</option>${rubrics.records
        .filter((r) => r.status === "approved")
        .map((r) => option(r.id, r.title + " / النسخة " + r.version, ""))
        .join(
          "",
        )}</select></label><label>المعلم<select name="employeeId" required><option value="">اختر المعلم</option>${employees.map((r) => option(r.id, r.name, "")).join("")}</select></label>${field("scheduledAt", "موعد الزيارة بتوقيت جهازك", "datetime-local")}${field("durationMinutes", "مدة الزيارة بالدقائق", "number", 45)}${field("note", "سبب الجدولة")}<button>جدولة الزيارة</button></form>`;
    }
    shell(
      s,
      box(
        "الزيارات والتقييمات",
        forms +
          (data.records.length
            ? data.records
                .map(
                  (r) =>
                    `<article class="sql-card"><h3>${esc(r.teacherName)}</h3><p>${esc(r.rubricTitle)} / النسخة ${r.rubricVersion} · ${stamp(r.scheduledAt)} · ${text(r.status)}</p>${button("visit-open", "عرض الزيارة", r.id)}</article>`,
                )
                .join("")
            : "<p>لا توجد زيارات متاحة لهذا الحساب.</p>") +
          page(s, data.total, data.records.length),
      ),
    );
  }
  async function staff(s) {
    const data = await AwnHttp.data(
      "/api/attendance/staff?" +
        query(s) +
        "&offset=" +
        s.offset +
        "&limit=20" +
        (s.date ? "&date=" + s.date : ""),
    );
    s.date = data.date;
    s.total = data.total;
    s.rows = data.records;
    const row = data.records.find((r) => r.employeeId === s.staffId);
    shell(
      s,
      box(
        "دوام الموظفين",
        `<form data-wf-form="staff-date">${field("date", "يوم العمل", "date", s.date)}<button>عرض</button></form>${row ? `<form data-wf-form="staff-save"><h3>${esc(row.name)}</h3><label>حالة الدوام<select name="status">${["present", "absent", "late", "excused", "on_leave"].map((k) => option(k, labels[k], row.status || "present")).join("")}</select></label>${field("clockIn", "الدخول — اختياري بتوقيت جهازك", "datetime-local", "", false)}${field("clockOut", "الخروج — اختياري بتوقيت جهازك", "datetime-local", "", false)}${field("note", "سبب التسجيل أو التعديل")}<button>حفظ دوام الموظف</button></form><p>الأوقات الحالية: ${stamp(row.clockIn) || "غير مسجل"} — ${stamp(row.clockOut) || "غير مسجل"}. ترك الحقلين فارغين يحفظ الأوقات الحالية.</p>` : ""}<div class="sql-overflow"><table><caption>سجلات الدوام اليدوية والإجازات المعتمدة</caption><thead><tr><th>الموظف</th><th>الحالة المسجلة</th><th>الإجازة</th><th>الإجراء</th></tr></thead><tbody>${data.records.map((r) => `<tr><td>${esc(r.name)} / ${esc(r.code)}</td><td>${text(r.status || "new")}</td><td>${r.onLeave ? "إجازة يوم كامل معتمدة" : "—"}</td><td>${button("staff-open", "تسجيل / تعديل", r.employeeId)}</td></tr>`).join("")}</tbody></table></div>${page(s, data.total, data.records.length)}`,
      ),
    );
  }
  const LEAVE_TYPES = ["annual", "sick", "personal", "unpaid"];
  function periodLabel(r) {
    const sameYear = String(r.periodStart).slice(0, 4) === String(r.periodEnd).slice(0, 4);
    return `${dateLabel(r.periodStart, { day: "numeric", month: "long", ...(sameYear ? {} : { year: "numeric" }) })} – ${dateLabel(r.periodEnd)}`;
  }
  async function loadBalances(s) {
    const load = (offset, limit) => AwnHttp.data(`${api(s, "leave-balances")}&current=${!s.balancePast}&offset=${offset}&limit=${limit}`),
      data = s.balancePast ? await load(s.offset, 20) : await load(0, 200);
    if (!data.canManage) return null;
    while (!s.balancePast && data.records.length < data.total) {
      const next = await load(data.records.length, 200);
      if (!next.records.length) break;
      data.records.push(...next.records);
    }
    data.employees = s.balancePast ? [] : await all(api(s, "options/employees"));
    return data;
  }
  function balanceEditor(s, person, records, usual, today) {
    const r = records.find((x) => x.id === s.balanceId),
      name = esc(person.name),
      cell = (html) => `<div>${html}</div>`,
      days = (hint) => cell(`<label>عدد الأيام<input name="entitledDays" type="number" inputmode="decimal" min="0" max="99999" step="0.01" value="${esc(r?.entitledDays ?? "")}" data-used="${esc(r?.usedDays ?? 0)}"><small>${hint}</small></label>`),
      note = cell(field("note", r ? "سبب التعديل" : "سبب ضبط الرصيد", "text", "", true, 500));
    let fields;
    if (r) fields = `<p class="sa-muted">${periodLabel(r)} · استُهلك ${esc(r.usedDays)}. لا يتغير نوع الإجازة ولا الفترة بعد الحفظ. الحقلان مطلوبان.</p><div class="lb-fields">${days("حسب سياسة المدرسة، ولا يقل عن المستهلك.")}${note}</div>`;
    else {
      const covered = records.filter((x) => x.periodStart <= usual.periodEnd && x.periodEnd >= usual.periodStart).map((x) => x.leaveType),
        type = LEAVE_TYPES.find((k) => !covered.includes(k)) || "annual";
      fields = `<p class="sa-muted">جميع الحقول مطلوبة.</p><div class="lb-fields lb-fields--new">${cell(`<label>نوع الإجازة<select name="leaveType">${LEAVE_TYPES.map((k) => option(k, labels[k], type)).join("")}</select></label>`)}${cell(field("periodStart", "من تاريخ", "date", usual.periodStart))}${cell(field("periodEnd", "إلى تاريخ", "date", usual.periodEnd))}${days("حسب سياسة المدرسة.")}${note}</div>`;
    }
    return `<div class="lv-decision lb-editor"><form data-wf-form="balance-save" data-wf-id="${esc(r?.id || person.id)}" novalidate><h4>${r ? `تعديل رصيد ${name} · ${text(r.leaveType)}` : `رصيد جديد لـ ${name}`}</h4>${fields}<div class="lv-buttons"><button class="sa-primary">حفظ الرصيد</button>${button("balance-close", "إلغاء")}</div></form></div>`;
  }
  function balanceRegister(s, data) {
    const today = data.today,
      people = new Map(data.employees.map((e) => [e.id, { id: e.id, name: e.name, records: [] }]));
    for (const r of data.records) {
      if (!people.has(r.employeeId)) people.set(r.employeeId, { id: r.employeeId, name: r.employeeName, records: [] });
      people.get(r.employeeId).records.push(r);
    }
    const covers = (r) => r.periodStart <= today && r.periodEnd >= today,
      periods = new Map();
    for (const r of data.records.filter(covers)) {
      const key = r.periodStart + r.periodEnd;
      periods.set(key, { periodStart: r.periodStart, periodEnd: r.periodEnd, n: (periods.get(key)?.n || 0) + 1 });
    }
    // Most of the school shares one period: say it once, and offer it for a new balance.
    const usual = [...periods.values()].sort((a, b) => b.n - a.n)[0] || { periodStart: today.slice(0, 4) + "-01-01", periodEnd: today.slice(0, 4) + "-12-31" },
      isUsual = (r) => r.periodStart === usual.periodStart && r.periodEnd === usual.periodEnd;
    s.balance = data.records.find((r) => r.id === s.balanceId) || null;
    s.balancePerson = people.get(s.balance?.employeeId || s.balanceFor) || null;
    const chipPeriod = (r) => {
      const year = r.periodStart.slice(0, 4);
      return r.periodStart === year + "-01-01" && r.periodEnd === year + "-12-31" ? `سنة ${year}` : periodLabel(r);
    };
    const chip = (r) => `<li><button type="button" class="lb-balance" data-wf-action="balance-open" data-wf-id="${esc(r.id)}" aria-expanded="${r.id === s.balanceId}" aria-label="تعديل رصيد ${esc(r.employeeName)}، ${text(r.leaveType)}: المتبقي ${esc(r.remainingDays)} من ${esc(r.entitledDays)}${!s.balancePast && isUsual(r) ? "" : `، ${chipPeriod(r)}`}"><span>${text(r.leaveType)}</span><strong class="${Number(r.remainingDays) > 0 ? "" : "lb-empty"}">المتبقي ${esc(r.remainingDays)}</strong><span>من ${esc(r.entitledDays)}</span>${!s.balancePast && isUsual(r) ? "" : `<small>${chipPeriod(r)}</small>`}</button></li>`;
    const row = (p) => `<li class="sa-row lb-row" data-lb-name="${esc(p.name)}"><h3>${esc(p.name)}</h3><ul class="lb-balances">${p.records.sort((a, b) => a.periodStart.localeCompare(b.periodStart) || LEAVE_TYPES.indexOf(a.leaveType) - LEAVE_TYPES.indexOf(b.leaveType)).map(chip).join("")}</ul>${s.balancePast ? "" : `<button type="button" class="lb-add${p.records.some(covers) ? "" : " lb-add--first"}" data-wf-action="balance-add" data-wf-id="${esc(p.id)}" aria-expanded="${p.id === s.balanceFor}" aria-label="إضافة رصيد لـ ${esc(p.name)}">إضافة رصيد</button>`}${p === s.balancePerson ? balanceEditor(s, p, p.records, usual, today) : ""}</li>`;
    const group = (title, note, rows) => rows.length ? `<section class="sa-group" data-lb-group><h2>${title}</h2>${note ? `<p class="sa-muted">${note}</p>` : ""}<ul class="sa-list">${rows.map(row).join("")}</ul></section>` : "";
    const list = [...people.values()],
      missing = list.filter((p) => !p.records.some(covers)),
      ready = list.filter((p) => p.records.some(covers));
    const body = s.balancePast
      ? group("الفترات السابقة", "", list) || '<div class="sa-empty"><h2>لا توجد فترات سابقة</h2><p>تنتقل الأرصدة إلى هنا بعد انتهاء فترتها.</p></div>'
      : group(`بلا رصيد لليوم (${missing.length})`, "لا يُفترض رصيد تلقائي. أضف رصيدًا قبل اعتماد إجازات تُخصم منه.", missing) + group(`الأرصدة الحالية (${ready.length})`, `${periodLabel(usual)}، ما لم تُذكر فترة أخرى. الأرقام بالأيام، واضغط الرصيد لتعديله.`, ready) || '<div class="sa-empty"><h2>لا يوجد موظفون على رأس عملهم</h2><p>أضف الموظفين أولًا، ثم اضبط أرصدتهم هنا.</p></div>';
    shell(s, `<section class="sql-card sa-workspace lv-workspace lb-workspace"><h2 class="wf-sr">أرصدة الإجازات</h2><div class="lb-bar">${s.balancePast ? "" : `<label>ابحث باسم الموظف<input type="search" data-lb-search value="${esc(s.balanceSearch || "")}" autocomplete="off"><small role="status" data-lb-count></small></label>`}${s.balancePast ? button("balance-current", "الأرصدة الحالية") : `<div class="lv-buttons">${people.size ? button("balance-renew", "تجهيز أرصدة السنة الجديدة") : ""}${button("balance-past", "الفترات السابقة")}</div>`}</div>${body}<p class="sa-empty" data-lb-none hidden>لا يوجد موظف بهذا الاسم. جرّب جزءًا أقصر من الاسم.</p>${s.balancePast && data.total > 20 ? page(s, data.total, data.records.length) : ""}</section>`);
    filterBalances(s.host);
  }
  // What next year's balances would be, for approval before anything is saved.
  function balanceRenewal(s, plan) {
    const groups = plan.groups.map((g, i) => {
      const people = new Map(),
        kinds = new Map();
      for (const r of g.records) {
        people.set(r.employeeId, [...(people.get(r.employeeId) || []), r]);
        const key = r.leaveType + "|" + r.entitledDays;
        kinds.set(key, { ...r, n: (kinds.get(key)?.n || 0) + 1 });
      }
      const rows = [...kinds.values()].sort((a, b) => LEAVE_TYPES.indexOf(a.leaveType) - LEAVE_TYPES.indexOf(b.leaveType) || b.n - a.n);
      return `<section class="sa-group"><h2>أرصدة ${periodLabel(g)}</h2><p class="sa-muted">الموظفون: ${people.size} · الأرصدة الجديدة: ${g.records.length}</p><table class="lb-plan"><thead><tr><th scope="col">نوع الإجازة</th><th scope="col">الأيام لكل موظف</th><th scope="col">عدد الموظفين</th></tr></thead><tbody>${rows.map((r) => `<tr><th scope="row">${text(r.leaveType)}</th><td>${esc(r.entitledDays)}</td><td>${r.n}</td></tr>`).join("")}</tbody></table><details class="lb-names"><summary>عرض الأسماء (${people.size})</summary><ul>${[...people.values()].map((list) => `<li><b>${esc(list[0].employeeName)}</b> ${list.map((r) => `${text(r.leaveType)} ${esc(r.entitledDays)}`).join("، ")}</li>`).join("")}</ul></details><form data-wf-form="balance-renew" data-wf-id="${i}"><button class="sa-primary">اعتماد وإضافة الأرصدة (${g.records.length})</button></form></section>`;
    });
    const why = { none: "ليس لهم رصيد سابق", period: "فترة رصيدهم ليست سنة كاملة", old: "آخر رصيد لهم قديم" },
      skipped = Object.entries(why).map(([reason, title]) => {
        const list = plan.skipped.filter((r) => r.reason === reason);
        return list.length ? `<details class="lb-names"><summary>${title} (${list.length})</summary><ul>${list.map((r) => `<li><b>${esc(r.employeeName)}</b> ${r.leaveType ? text(r.leaveType) : ""}</li>`).join("")}</ul></details>` : "";
      }).join("");
    shell(s, `<section class="sql-card sa-workspace lv-workspace lb-workspace"><div class="lb-bar"><h2 tabindex="-1" data-lb-plan>تجهيز أرصدة السنة الجديدة</h2>${button("balance-close", "العودة دون حفظ")}</div>${groups.length ? `<p class="lb-rules">يحصل كل موظف على عدد أيام رصيده الأخير نفسه في السنة التالية له. لا تُرحّل الأيام المتبقية، ولا يتغير أي رصيد موجود. بعد الإضافة يمكنك تعديل عدد الأيام لكل رصيد، ولا يمكن حذفه.</p>${groups.join("")}` : `<div class="sa-empty"><h2>لا توجد أرصدة لتجهيزها</h2><p>${plan.ready ? "أرصدة السنة الجديدة موجودة مسبقًا." : "يحتاج التجهيز إلى رصيد سابق لسنة كاملة."}</p></div>`}${skipped ? `<section class="sa-group"><h2>لن يُضاف لهم رصيد</h2><p class="sa-muted">أضف أرصدتهم من صفوفهم في القائمة.</p>${skipped}</section>` : ""}</section>`);
  }
  function filterBalances(host) {
    // Spelling of alef, yaa and taa marbuta should not hide a name.
    const plain = (v) => v.trim().toLowerCase().replace(/[\u064B-\u0652]/g, "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه"),
      wanted = plain(host.querySelector("[data-lb-search]")?.value || ""),
      rows = [...host.querySelectorAll("[data-lb-name]")];
    // An open form stays, so nothing being typed disappears.
    rows.forEach((n) => (n.hidden = !plain(n.dataset.lbName).includes(wanted) && !n.querySelector("form")));
    host.querySelectorAll("[data-lb-group]").forEach((g) => (g.hidden = !g.querySelector("[data-lb-name]:not([hidden])")));
    const shown = rows.filter((n) => !n.hidden).length,
      count = host.querySelector("[data-lb-count]");
    if (count) count.textContent = wanted ? `النتائج: ${shown} من ${rows.length}` : "";
    host.querySelector("[data-lb-none]").hidden = !rows.length || rows.some((n) => !n.hidden);
  }
  function balanceFormValid(s, form) {
    const { note, entitledDays: days, periodStart: from, periodEnd: to, leaveType: type } = form.elements,
      used = Number(days.dataset.used),
      problems = [];
    if (from && !from.value) problems.push([from, "حدد بداية الفترة."]);
    if (to && !to.value) problems.push([to, "حدد نهاية الفترة."]);
    else if (to && from.value && to.value < from.value) problems.push([to, "النهاية قبل البداية."]);
    else if (to && from.value && s.balancePerson.records.some((r) => r.leaveType === type.value && r.periodStart <= to.value && r.periodEnd >= from.value)) problems.push([type, "لديه رصيد من هذا النوع في الفترة نفسها. عدّله بدل إضافة آخر."]);
    if (!days.value) problems.push([days, "أدخل عدد الأيام."]);
    else if (days.validity.stepMismatch || Number(days.value) < 0 || Number(days.value) > 99999) problems.push([days, "أدخل عددًا من 0 إلى 99999، بمنزلتين عشريتين على الأكثر."]);
    else if (Number(days.value) < used) problems.push([days, `استُهلك ${used}، فلا يقل الرصيد عنه.`]);
    if (!note.value.trim()) problems.push([note, "اكتب السبب."]);
    return showProblems(form, problems);
  }
  async function balances(s) {
    if (!s.ownOnly && ["admin", "principal"].includes(s.role)) {
      if (s.balancePlan) {
        balanceRenewal(s, s.balancePlan);
        return;
      }
      s.balanceData = s.balanceData || (await loadBalances(s));
      if (s.balanceData) {
        s.total = s.balancePast ? s.balanceData.total : 0;
        balanceRegister(s, s.balanceData);
        return;
      }
    }
    const data = await AwnHttp.data(api(s, "leave-balances") + "&offset=" + s.offset + "&limit=20");
    s.rows = data.records;
    s.total = data.total;
    shell(
      s,
      box(
        "أرصدة الإجازات",
        `<p>${esc(data.policy)}</p>${data.records.length ? `<div class="wf-table-wrap"><table class="wf-table"><caption>أرصدة الإجازات المضبوطة</caption><thead><tr><th scope="col">الموظف</th><th scope="col">نوع الإجازة</th><th scope="col">الفترة</th><th scope="col">الرصيد</th><th scope="col">المستهلك</th><th scope="col">المتبقي</th></tr></thead><tbody>${data.records.map((r) => `<tr><th scope="row">${esc(r.employeeName)}</th><td>${text(r.leaveType)}</td><td><bdi>${esc(r.periodStart)}</bdi> — <bdi>${esc(r.periodEnd)}</bdi></td><td>${esc(r.entitledDays)}</td><td>${esc(r.usedDays)}</td><td><strong>${esc(r.remainingDays)}</strong></td></tr>`).join("")}</tbody></table></div>` : "<p>لم تُضبط أرصدة إجازات ضمن هذا النطاق بعد؛ لا يُفترض رصيد تلقائي.</p>"}${data.total > 20 ? page(s, data.total, data.records.length) : ""}`,
      ),
    );
  }
  async function scopes(s) {
    const data = await AwnHttp.data(api(s, "supervision-scopes"));
    s.rows = data.records;
    const records = data.records.map((record) => `
      <article class="scope-record">
        <header>
          <h3>${esc(record.supervisor)}</h3>
          <span class="scope-status ${record.status === "active" ? "scope-status-active" : ""}">${text(record.status)}</span>
        </header>
        <dl>
          <div><dt>المعلم</dt><dd>${esc(record.employeeName?.trim() || "جميع معلمي المادة")}</dd></div>
          <div><dt>المادة</dt><dd>${esc(record.subjectName || "جميع مواد المعلم")}</dd></div>
          <div><dt>ساري من</dt><dd><bdi>${esc(record.validFrom)}</bdi></dd></div>
          <div><dt>ساري حتى</dt><dd><bdi>${esc(record.validTo || "دون تاريخ انتهاء")}</bdi></dd></div>
        </dl>
        ${record.status === "active" ? `
          <details class="scope-revoke">
            <summary>سحب النطاق</summary>
            <p>يفقد المشرف فورًا الوصول الذي يمنحه هذا النطاق إلى الخطط والزيارات ومرفقاتها.</p>
            <form data-wf-form="scope-revoke" data-wf-id="${esc(record.id)}">
              ${field("note", "سبب سحب النطاق")}
              <button type="submit">تأكيد سحب النطاق</button>
            </form>
          </details>` : ""}
      </article>`).join("");

    shell(s, `
      <div class="scope-workspace">
        <section class="sql-card scope-panel">
          <header class="scope-panel-heading"><h2>إسناد نطاق الإشراف</h2></header>
          <form data-wf-form="scope-create" class="scope-create">
            <fieldset>
              <legend>المشرف والنطاق</legend>
              <p id="scope-selection-help">اختر معلمًا أو مادة على الأقل. عند اختيارهما معًا، يقتصر الإشراف على المادة لدى ذلك المعلم.</p>
              <div class="scope-fields scope-targets">
                <label>المشرف<select name="supervisorId" required>
                  <option value="">اختر المشرف</option>
                  ${data.supervisors.map((r) => option(r.id, r.name, "")).join("")}
                </select></label>
                <label>المعلم<select name="employeeId" aria-describedby="scope-selection-help">
                  <option value="">جميع معلمي المادة المختارة</option>
                  ${data.employees.map((r) => option(r.id, r.name, "")).join("")}
                </select></label>
                <label>المادة<select name="subjectId" aria-describedby="scope-selection-help">
                  <option value="">جميع مواد المعلم المختار</option>
                  ${data.subjects.map((r) => option(r.id, r.name, "")).join("")}
                </select></label>
              </div>
            </fieldset>
            <fieldset>
              <legend>مدة الإسناد وسببه</legend>
              <div class="scope-fields scope-duration">
                ${field("validFrom", "ساري من", "date", data.today)}
                ${field("validTo", "ساري حتى (اختياري)", "date", "", false)}
                ${field("note", "سبب إسناد النطاق")}
              </div>
            </fieldset>
            <footer><button type="submit" class="scope-save">حفظ نطاق الإشراف</button></footer>
          </form>
        </section>
        <section class="sql-card scope-panel" aria-labelledby="scope-records-title">
          <header class="scope-panel-heading">
            <h2 id="scope-records-title">النطاقات المسندة</h2>
            <span class="scope-count">${new Intl.NumberFormat("ar-JO-u-nu-latn").format(data.records.length)}</span>
          </header>
          ${records ? `<div class="scope-records">${records}</div>` : '<p class="scope-empty">لا توجد نطاقات إشراف مسندة بعد.</p>'}
        </section>
      </div>`);
  }
  async function access(s) {
    const data = await AwnHttp.data(
      "/api/admin/access/users?" +
        query(s) +
        "&offset=" +
        s.offset +
        "&limit=20" +
        (s.accessQuery ? "&search=" + encodeURIComponent(s.accessQuery) : ""),
    );
    s.rows = data.records;
    s.total = data.total;
    const user = data.records.find((r) => r.id === s.userId) || s.accessUser;
    let detail = "";
    if (user) {
      s.accessUser = user;
      const grants = await AwnHttp.data("/api/admin/access/" + user.id + "?" + query(s));
      detail = `<h3>${esc(user.name)} / ${esc(user.username)}</h3><form data-wf-form="access-basics">${field("name", "اسم العرض", "text", user.name, true, 100)}${field("username", "اسم الدخول", "text", user.username, true, 50)}${field("note", "سبب تعديل بيانات الحساب")}<button>حفظ بيانات الحساب دون تغيير الأدوار</button></form><form data-wf-form="access-grant"><label>الدور الإضافي في المدرسة المختارة<select name="role">${Object.entries(
        AwnRoles.definitions,
      )
        .filter(([key]) => !["admin"].includes(key))
        .map(([key, r]) => option(key, r.label, "teacher"))
        .join(
          "",
        )}</select></label>${field("note", "سبب إسناد الدور")}<button>إسناد دور إضافي</button></form>${grants.records.length ? grants.records.map((r) => `<article class="sql-card"><p>${esc(AwnRoles.definitions[r.role]?.label || r.role)} · ${text(r.status)} · ${stamp(r.validFrom)}</p>${r.status === "active" ? `<form data-wf-form="access-revoke" data-wf-id="${r.id}">${field("note", "سبب سحب الدور")}<button>سحب هذا الإسناد</button></form>` : ""}</article>`).join("") : "<p>لا توجد إسنادات لهذا الحساب في المدرسة المختارة.</p>"}`;
    }
    shell(
      s,
      box(
        "إسنادات الحسابات والأدوار",
        `<p>تُدار الأدوار الإضافية بشكل مستقل. يختار المستخدم دوره ومدرسته من رأس الصفحة إذا كان له أكثر من إسناد فعال.</p><form data-wf-form="access-search">${field("search", "بحث عن الحساب", "text", s.accessQuery || "", false, 100)}<button>بحث</button></form>${detail}<div class="sql-grid">${data.records.map((r) => `<article class="sql-card"><h3>${esc(r.name)}</h3><p>${esc(r.username)} · ${esc(r.status)}</p>${button("access-open", "إدارة إسنادات الحساب", r.id)}</article>`).join("")}</div>${page(s, data.total, data.records.length)}`,
      ),
    );
  }

  async function history(s) {
    const data = await AwnHttp.data(
      "/api/attendance/history?" +
        query(s) +
        "&offset=" +
        s.offset +
        "&limit=20" +
        (s.from ? "&from=" + s.from : "") +
        (s.to ? "&to=" + s.to : ""),
    );
    s.total = data.total;
    s.from = data.from;
    s.to = data.to;
    shell(
      s,
      box(
        "سجل متابعة الحضور",
        `<form data-wf-form="history">${field("from", "من", "date", s.from)}${field("to", "إلى", "date", s.to)}<button>عرض الفترة</button></form>${data.records.length ? `<div class="sql-overflow"><table><caption>سجل الكشوف ضمن المدرسة المختارة</caption><thead><tr><th>الطالب</th><th>التاريخ</th><th>الشعبة</th><th>نوع الكشف</th><th>الحالة</th><th>حالة الكشف</th><th>السبب</th></tr></thead><tbody>${data.records.map((r) => `<tr><td>${esc(r.name)} / ${esc(r.code)}</td><td>${esc(r.date)}</td><td>${esc(r.className)}</td><td>${r.sessionType === "student_day" ? "صباحي" : "حصة"}</td><td>${text(r.status)}</td><td>${text(r.sessionStatus)}</td><td>${esc(r.reason || "—")}</td></tr>`).join("")}</tbody></table></div>` : "<p>لا توجد سجلات ضمن الفترة المحددة.</p>"}${page(s, data.total, data.records.length)}`,
      ),
    );
  }

  function criterion(i) {
    return `<fieldset data-wf-criterion><legend>بند ${i + 1}</legend>${field("criterion-code-" + i, "رمز البند", "text", "", true, 50)}${field("criterion-description-" + i, "وصف البند", "text", "", true, 1000)}${field("criterion-max-" + i, "العلامة القصوى", "number", 5)}</fieldset>`;
  }
  async function render(s) {
    s.host.setAttribute("aria-busy", "true");
    try {
      if (s.kind === "attendance") await attendance(s);
      if (s.kind === "staff") await staff(s);
      if (s.kind === "balances") await balances(s);
      if (s.kind === "scopes") await scopes(s);
      if (s.kind === "access") await access(s);
      if (s.kind === "history") await history(s);
      if (s.kind === "plans") await plans(s);
      if (s.kind === "leaves") await leaves(s);
      if (s.kind === "covers") await covers(s);
      if (s.kind === "visits") await visits(s);
    } catch (error) {
      shell(
        s,
        box(
          "تعذر تحميل القسم",
          `<p role="alert">${esc(error.message)}</p>${button("refresh", "إعادة المحاولة")}`,
        ),
      );
    } finally {
      s.host.removeAttribute("aria-busy");
    }
  }
  async function mount(host, kind, context) {
    let s = states.get(host);
    if (
      !s ||
      s.kind !== kind ||
      s.school !== context.school ||
      s.child !== context.child ||
      s.ownOnly !== Boolean(context.ownOnly)
    ) {
      s = {
        host,
        kind,
        school: context.school,
        role: context.role,
        ownOnly: Boolean(context.ownOnly),
        child: context.child,
        type: context.type,
        coverHistory: context.coverHistory,
        onCoverCancelled: context.onCoverCancelled,
        offset: 0,
        total: 0,
        files: [],
        dirty: false,
        busy: false,
        editing: null,
      };
      states.set(host, s);
      active.add(s);
    }
    s.dirty = false;
    s.balanceData = s.balancePlan = null;
    await render(s);
  }
  function discard(s) {
    return !s.dirty || confirm("توجد قيم غير محفوظة. هل تريد تركها؟");
  }
  document.addEventListener("change",e=>{
    const form=e.target.closest('.tl-form');
    if(!form)return;
    const host=form.closest('[data-wf-host]'),s=host&&states.get(host);
    if(s&&!s.busy){s.dirty=true;if(e.target.matches('[name="requestMode"],[name="startDate"]'))AwnTeacherLeave.sync(form);}
  });
  document.addEventListener("input", (e) => {
    if (e.target.matches("[data-lb-search]")) {
      const host = e.target.closest("[data-wf-host]"), s = states.get(host);
      if (s) s.balanceSearch = e.target.value;
      filterBalances(host);
      return;
    }
    const host = e.target.closest("[data-wf-host]"),
      s = host && states.get(host);
    if (
      s &&
      e.target.closest("form") &&
      !e.target.closest(
        "[data-wf-form=attendance-filter],[data-wf-form=history],[data-wf-form=cover-date],[data-wf-form=staff-date]",
      )
    )
      {
        s.dirty = true;
        if (e.target.matches('input[type="radio"][name^="status-"]')) e.target.closest('[data-ta-student]')?.querySelectorAll('[data-ta-legacy],.ta-previous').forEach(n => n.remove());
        attendanceSummary(s);
      }
  });
  document.addEventListener(
    "click",
    (e) => {
      if (!e.target.closest("[data-path],[data-view],[data-sql-go],[data-sql-refresh]")) return;
      for (const s of active) {
        if (s.host.isConnected && !s.host.closest("[hidden]") && (s.busy || !discard(s))) {
          e.preventDefault();
          e.stopImmediatePropagation();
          return;
        }
        s.dirty = false;
      }
    },
    true,
  );
  window.addEventListener("beforeunload", (e) => {
    if ([...active].some((s) => s.host.isConnected && s.dirty)) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
  document.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-wf-action]"),
      host = b?.closest("[data-wf-host]"),
      s = host && states.get(host);
    if (!s || s.busy) return;
    const action = b.dataset.wfAction;
    if (action === "visual-roster") {
      host.querySelector("table")?.classList.toggle("wf-visual-roster");
      return;
    }
    if (action === "all-present") {
      host.querySelectorAll('select[name^="status-"]').forEach((n) => (n.value = "present"));
      host.querySelectorAll('[data-ta-legacy],.ta-previous').forEach(n => n.remove());
      host.querySelectorAll('input[type="radio"][name^="status-"]').forEach(n => { if (!n.disabled) n.checked = n.value === 'present'; });
      s.dirty = true;
      attendanceSummary(s);
      return;
    }
    if (action === "remove-file") {
      s.files = s.files.filter((id) => id !== b.dataset.wfId);
      s.dirty = true;
      host.querySelector("[data-wf-files]").innerHTML = files(s);
      return;
    }
    if (action === "add-criterion") {
      const root = host.querySelector("[data-wf-criteria]");
      if (root.children.length < 100) root.insertAdjacentHTML("beforeend", criterion(root.children.length));
      return;
    }
    if (!["upload", "candidates", "print-plan", "print-term-plan"].includes(action) && !discard(s)) return;
    s.busy = true;
    b.disabled = true;
    try {
      if (action === "upload") await upload(s, host.querySelector("[data-wf-file]"));
      else if (action === "candidates") {
        const form = host.querySelector('[data-wf-form="cover-create"]'),
          f = new FormData(form);
        if (!f.get("leaveId") || !f.get("lessonId")) throw Error("اختر الإجازة والحصة أولًا.");
        const data = await AwnHttp.data(
          api(s, "covers/candidates") +
            "&leaveId=" +
            encodeURIComponent(f.get("leaveId")) +
            "&lessonId=" +
            encodeURIComponent(f.get("lessonId")) +
            "&date=" +
            s.date,
        );
        host.querySelector("[data-wf-candidates]").innerHTML =
          `<label>المعلم البديل<select name="substituteId" required><option value="">اختر البديل المتاح</option>${data.records.map((r) => `<option value="${esc(r.id)}" ${r.onLeave || r.hasLesson || r.hasCover ? "disabled" : ""}>${esc(r.name)} · ${r.onLeave ? "إجازة متعارضة" : r.hasLesson ? "حصة متعارضة" : r.hasCover ? "تغطية متعارضة" : "متاح"}</option>`).join("")}</select></label>`;
      } else if (action === "print-plan" || action === "print-term-plan") {
        const source = host.querySelector(".lesson-preparation");
        const value = name => source.elements.namedItem(name)?.value || "";
        const printed = name => esc(value(name));
        const assignment = source.elements.namedItem("assignmentId");
        const subject = assignment?.value ? assignment.selectedOptions[0].textContent.split("/")[0].trim() : "";
        const date = value("lessonDate"), day = date ? new Intl.DateTimeFormat("ar-JO-u-nu-latn", {weekday:"long", timeZone:"UTC"}).format(new Date(date + "T12:00:00Z")) : "";
        const stages = [["التهيئة والإدماج","Engagement"],["الشرح والتفسير","Explanation"],["التوسع ودعم التميز","Elaboration"],["تأكيد التعلم (الغلق)","Closing"]];
        const execution = [["الصف/الشعبة", value("section") || (assignment?.value ? assignment.selectedOptions[0].textContent.split("/")[1]?.trim() : "")], ["عدد الطلبة الكلي",value("studentCount")], ["ترتيب الحصة/الحصص",value("periodOrder")], ["اليوم والتاريخ",[day,date].filter(Boolean).join(" · ")]];
        const approvals = [...source.querySelectorAll(".lp-approval")];
        const approvedSignature = index => approvals[index]?.classList.contains("is-approved") ? esc(approvals[index].dataset.approvalSignature || "") : "………………………………";
        const paper = source.classList.contains("term-preparation") ? AwnTermPlan.print(source) : `<article class="lp-official" dir="rtl"><header><h2>خطة درس</h2><span class="lp-page-number">صفحة (   )</span></header><div class="lp-official-heading"><div><b>المبحث:</b> ${esc(subject)}</div><div><b>عنوان الوحدة:</b> ${printed("unit")}</div><div><b>موضوع الدرس:</b> ${printed("title")}</div><div><b>عدد الحصص:</b> ${printed("lessonCount")}</div><div><b>التعلم القبلي:</b> ${printed("priorLearning")}</div></div><div class="lp-official-context"><section class="lp-outcomes"><b><u>النتاجات التعليمية:</u></b><div>${printed("objectives") || "ـ\nـ\nـ"}</div></section><table class="lp-execution-matrix"><tbody>${execution.map(([label,text]) => `<tr><th>${esc(label)}</th>${[0,1,2,3,4,5,6].map((_,i)=>`<td>${i === 0 ? esc(text) : ""}</td>`).join("")}</tr>`).join("")}</tbody></table></div><table class="lp-official-stages"><colgroup><col style="width:18%"><col style="width:33%"><col style="width:43%"><col style="width:6%"></colgroup><thead><tr><th>مراحل الحصة</th><th>دور المعلم Teacher Action *</th><th>دور المتعلم Learner Action *</th><th>الزمن<br>بالدقائق</th></tr></thead><tbody>${stages.map(([ar,en],i)=>`<tr><th scope="row"><span class="lp-stage-number">${i+1}</span>${ar}<br><span lang="en">${en}</span>${i === 1 ? "<small>مع مراعاة مستويات الطلبة (التعليم المتمايز)</small>" : ""}</th><td>${printed("teacher-"+i)}</td><td>${printed("learner-"+i)}</td><td>${printed("minutes-"+i)}</td></tr>`).join("")}</tbody></table><footer class="lp-official-footer"><section><b>التأمل الذاتي حول عمليتي التعلم والتعليم <span lang="en">Self-Reflection on Learning And Teaching</span></b><div class="lp-reflection-box">${printed("reflection") || "……………………………………………………………………………………\n……………………………………………………………………………………\n……………………………………………………………………………………"}</div></section><div class="lp-official-signatures"><p>اسم المعلم وتوقيعه: ${printed("teacherName") || "………………………………"}</p><p>توقيع المشرف التربوي: ${approvedSignature(0)}</p><p>توقيع مدير المدرسة: ${approvedSignature(1)}</p></div></footer></article>`;
        document.querySelector(".lp-print-sheet")?.remove();
        const preview = document.createElement("section");
        preview.className = "lp-print-sheet lp-print";
        preview.setAttribute("role", "dialog"); preview.setAttribute("aria-modal", "true"); preview.setAttribute("aria-label", "معاينة الطباعة");
        preview.innerHTML = `<div class="lp-print-actions"><button type="button" data-print-now>طباعة أو حفظ PDF</button><button type="button" data-print-close>إغلاق المعاينة</button><span>ورق A4 أفقي · النصوص الطويلة تمتد إلى صفحات إضافية</span></div>${paper}`;
        document.body.append(preview); document.body.classList.add("lp-printing");
        const close = () => { preview.remove(); document.body.classList.remove("lp-printing"); b.focus(); };
        preview.querySelector("[data-print-close]").addEventListener("click", close);
        preview.querySelector("[data-print-now]").addEventListener("click", () => window.print());
        preview.addEventListener("keydown", e => {if(e.key === "Escape") close(); if(e.key === "Tab") { const buttons = [...preview.querySelectorAll("button")]; if(e.shiftKey && document.activeElement === buttons[0]) {e.preventDefault();buttons.at(-1).focus();} else if(!e.shiftKey && document.activeElement === buttons.at(-1)) {e.preventDefault();buttons[0].focus();} }});
        preview.querySelector("button").focus();
      } else if (action === "new-plan") {
        s.files = [];
        s.detail = null;
        s.editing = null;
        s.dirty = false;
        shell(s, box("خطة جديدة", button("back", "العودة للقائمة") + (await planForm(s))));
      } else {
        if (action === "access-open") {
          s.userId = b.dataset.wfId;
          s.accessUser = s.rows.find((r) => r.id === s.userId);
        }
        const id = b.dataset.wfId;
        if (action.startsWith("balance-")) {
          const opener = s.balanceId ? ["balance-open", s.balanceId] : ["balance-add", s.balanceFor];
          const wasPlan = Boolean(s.balancePlan);
          s.balancePlan = action === "balance-renew" ? await AwnHttp.data(api(s, "leave-balances", "renewal")) : null;
          s.balanceId = action === "balance-open" ? id : "";
          s.balanceFor = action === "balance-add" ? id : "";
          if (action === "balance-past" || action === "balance-current") {
            s.balancePast = action === "balance-past";
            s.balanceData = null;
            s.offset = 0;
          }
          s.dirty = false;
          await render(s);
          const back = action === "balance-close" && [...host.querySelectorAll(`[data-wf-action="${opener[0]}"]`)].find((n) => n.dataset.wfId === opener[1]);
          (back || host.querySelector(s.balancePlan ? "[data-lb-plan]" : wasPlan ? '[data-wf-action="balance-renew"]' : '[data-wf-form="balance-save"] :is(select,input)') || host.querySelector(".lb-bar button"))?.focus();
          return;
        }
        if (action === "staff-open") s.staffId = b.dataset.wfId;
        if (action === "plan-open" || action === "visit-open") s.editing = b.dataset.wfId;
        if (action === "back") {
          s.editing = null;
          s.files = [];
        }
        if (action === "prev" || action === "next") s.balanceData = null;
        if (action === "prev") s.offset = Math.max(0, s.offset - 20);
        if (action === "next") s.offset += 20;
        s.dirty = false;
        await render(s);
      }
    } catch (error) {
      message(s, error.message, true);
    } finally {
      s.busy = false;
      b.disabled = false;
    }
  });
  document.addEventListener("submit", async (e) => {
    const form = e.target.closest("[data-wf-form]"),
      host = form?.closest("[data-wf-host]"),
      s = host && states.get(host);
    if (!s) return;
    e.preventDefault();
    const inRegister = Boolean(form.closest(".lv-workspace"));
    if (s.busy || !(form.dataset.wfForm === "balance-renew" || (form.dataset.wfForm === "balance-save" ? balanceFormValid(s, form) : inRegister ? leaveFormValid(form, e.submitter?.value) : form.reportValidity()))) return;
    const f = Object.fromEntries(new FormData(form)),
      kind = form.dataset.wfForm,
      action = e.submitter?.value;
    const controls = [...(s.kind === 'attendance' && s.role === 'teacher' ? host.querySelectorAll('button,input,select,textarea') : form.elements)].map((n) => [n, n.disabled]);
    if (kind === 'attendance-save' && s.role === 'teacher' && action === 'submit' && s.marks.some((_, i) => !f['status-' + i])) {
      message(s, 'حدّد حالة كل طالب، أو استخدم «حضور للجميع» ثم عدّل حالات الغياب والتأخير.', true);
      const missing = s.marks.findIndex((_, i) => !f['status-' + i]);
      const group = host.querySelectorAll('.ta-choices')[missing];
      if (group) { group.tabIndex = -1; group.focus(); }
      return;
    }
    if (inRegister && action !== "approved") delete f.daysUsed;
    const decided = kind === "leave-decision" && s.rows.find((r) => r.id === form.dataset.wfId),
      question = decided && { approved: "اعتماد طلب", rejected: "رفض طلب", cancelled: "إلغاء إجازة", withdrawn: "سحب طلب" }[action];
    if (
      [
        "attendance-save",
        "plan-decision",
        "leave-decision",
        "cover-cancel",
        "visit-decision",
        "scope-revoke",
        "access-revoke",
      ].includes(kind) && !(kind === 'attendance-save' && s.role === 'teacher' && action === 'draft') &&
      !(kind === "cover-cancel" && s.coverHistory) &&
      !confirm(question && decided.employeeName ? `${question} ${decided.employeeName}؟` : "تأكيد تنفيذ الإجراء وحفظه؟")
    )
      return;
    if (kind === "plan-save" && action === "submit-review" && !confirm("سيتم حفظ أحدث تعديلاتك وإرسال الخطة إلى المدير والمشرف التربوي للاعتماد. هل تريد الإرسال؟")) return;
    message(s, "جارٍ تنفيذ الإجراء…");
    const label = inRegister && e.submitter.textContent;
    if (inRegister) e.submitter.textContent = "جارٍ الحفظ…";
    s.busy = true;
    for (const [n] of controls) n.disabled = true;
    try {
      if (kind === "attendance-filter") {
        if (!discard(s)) { form.elements.mode.value = s.mode; form.elements.date.value = s.date; form.elements.lesson.value = s.lesson; return; }
        s.mode = f.mode || "lesson";
        s.date = f.date;
        s.lesson = f.lesson;
        s.dirty = false;
        await render(s);
        return;
      }
      if (kind === "access-search") {
        if (!discard(s)) return;
        s.accessQuery = f.search;
        s.offset = 0;
        s.userId = "";
        s.accessUser = null;
        s.dirty = false;
        await render(s);
        return;
      }
      if (kind === "staff-date") {
        if (!discard(s)) return;
        s.date = f.date;
        s.staffId = "";
        s.dirty = false;
        await render(s);
        return;
      }
      if (kind === "history") {
        s.from = f.from;
        s.to = f.to;
        s.offset = 0;
        s.dirty = false;
        await render(s);
        return;
      }
      if (kind === "cover-date") {
        if (!discard(s)) return;
        s.date = f.date;
        s.dirty = false;
        await render(s);
        return;
      }
      let endpoint = "",
        method = "POST",
        body;
      if (kind === "attendance-save") {
        endpoint =
          "/api/attendance/" +
          (s.mode === "daily" ? "classes" : "lessons") +
          "/" +
          s.lesson +
          (action === "lock" || action === "reopen" ? "/decision" : "") +
          "?" +
          query(s) +
          "&date=" +
          s.date;
        body = { revision: s.register.revision, action, note: f.note };
        if (s.role === 'teacher' && !body.note?.trim()) body.note = (action === 'draft' ? 'حفظ مسودة حضور — ' : 'تسجيل حضور الطلاب — ') + s.register.className;
        if (action === "draft" || action === "submit") {
          method = "PUT";
          body.records = s.marks.map((r, i) => ({
            enrollmentId: r.enrollmentId,
            status: f["status-" + i] || null,
            reason: f["reason-" + i] || null,
          }));
        }
      }
      if (kind === "access-basics") {
        endpoint = "/api/admin/access/" + s.userId + "/basics?" + query(s);
        method = "PUT";
        body = { name: f.name, username: f.username, revision: s.accessUser.revision, note: f.note };
      }
      if (kind === "access-grant") {
        endpoint = "/api/admin/access?" + query(s);
        body = { userId: s.userId, role: f.role, note: f.note };
      }
      if (kind === "access-revoke") {
        endpoint = "/api/admin/access/" + form.dataset.wfId + "/revoke?" + query(s);
        body = { note: f.note };
      }
      if (kind === "balance-renew") {
        const { periodStart, periodEnd, revision } = s.balancePlan.groups[Number(form.dataset.wfId)];
        endpoint = api(s, "leave-balances", "renewal");
        body = { periodStart, periodEnd, revision };
      }
      if (kind === "balance-save") {
        const r = s.balance;
        endpoint = api(s, "leave-balances", r?.id);
        method = r ? "PUT" : "POST";
        body = {
          employeeId: s.balancePerson.id,
          leaveType: r?.leaveType || f.leaveType,
          periodStart: r?.periodStart || f.periodStart,
          periodEnd: r?.periodEnd || f.periodEnd,
          entitledDays: Number(f.entitledDays),
          revision: r?.revision || null,
          note: f.note,
        };
      }
      if (kind === "scope-create") {
        if (!f.employeeId && !f.subjectId) throw Error("اختر معلمًا أو مادة على الأقل.");
        endpoint = api(s, "supervision-scopes");
        body = {
          supervisorId: f.supervisorId,
          employeeId: f.employeeId || null,
          subjectId: f.subjectId || null,
          validFrom: f.validFrom,
          validTo: f.validTo || null,
          note: f.note,
        };
      }
      if (kind === "scope-revoke") {
        endpoint = "/api/workflows/supervision-scopes/" + form.dataset.wfId + "/revoke?" + query(s);
        body = {
          revision: s.rows.find((r) => r.id === form.dataset.wfId).revision,
          note: f.note,
          ...(kind === "leave-decision" ? { daysUsed: f.daysUsed ? Number(f.daysUsed) : null } : {}),
        };
      }
      if (kind === "staff-save") {
        const row = s.rows.find((r) => r.employeeId === s.staffId);
        endpoint = "/api/attendance/staff/" + s.staffId + "?" + query(s) + "&date=" + s.date;
        method = "PUT";
        body = {
          status: f.status,
          revision: row.revision || null,
          clockIn: f.clockIn
            ? new Date(f.clockIn).toISOString()
            : row.clockIn
              ? new Date(row.clockIn + "Z").toISOString()
              : null,
          clockOut: f.clockOut
            ? new Date(f.clockOut).toISOString()
            : row.clockOut
              ? new Date(row.clockOut + "Z").toISOString()
              : null,
          note: f.note,
        };
      }
      if (kind === "plan-save") {
        const p = s.detail?.plan;
        endpoint = api(s, "plans", p?.id || s.editing);
        method = p || s.editing ? "PUT" : "POST";
        body = {
          assignmentId: p?.assignmentId || f.assignmentId,
          planType: p?.planType || f.planType,
          title: f.title,
          content: {
            objectives: f.objectives,
            activities: f.activities || [0,1,2,3].map(i => f["teacher-"+i] || "").filter(Boolean).join("\n") || "تفاصيل مراحل الحصة في نموذج التحضير",
            assessment: f.assessment,
            resources: f.resources || p?.content.resources || null,
            lessonDate: f.lessonDate || null,
            fileIds: s.files,
            ...(form.matches(".lesson-preparation:not(.term-preparation)") ? { preparation: { unit: f.unit || "", periodOrder: f.periodOrder || "", priorLearning: f.priorLearning || "", lessonCount: Number(f.lessonCount || 1), section: f.section || "", studentCount: Number(f.studentCount || 0), teacherName: f.teacherName || "", reflection: f.reflection || "", stages: [0,1,2,3].map(i => ({teacher: f["teacher-"+i] || "", learner: f["learner-"+i] || "", minutes: Number(f["minutes-"+i] || 0)})) } } : (p?.content.preparation ? {preparation:p.content.preparation} : {})),
          },
          revision: p?.revision || null,
          note: f.note || (form.classList.contains("term-preparation") ? "حفظ نموذج الخطة الفصلية" : "حفظ نموذج التحضير اليومي"),
        };
      }
      if (kind === "plan-save" && form.classList.contains("term-preparation")) {
        body.content = {...AwnTermPlan.content(form, f), fileIds:s.files};
      }
      if (kind === "plan-decision") {
        endpoint = "/api/workflows/plans/" + s.editing + "/decision?" + query(s);
        body = { action, revision: s.detail.plan.revision, note: f.note };
      }
      if (kind === "progress") {
        endpoint = "/api/workflows/plans/" + s.editing + "/progress?" + query(s);
        method = "PUT";
        body = {
          completedUnits: Number(f.completedUnits),
          totalUnits: Number(f.totalUnits),
          revision: s.detail.progress?.revision || null,
          note: f.note,
        };
      }
      if (kind === "leave-create") {
        if(s.role==='teacher'){
          const file=host.querySelector('[data-wf-file]');
          if(file?.files?.length)await upload(s,file);
        }
        endpoint = api(s, "leaves");
        body = {
          leaveType: f.leaveType,
          startDate: f.startDate,
          endDate: f.endDate,
          startTime: f.startTime || null,
          endTime: f.endTime || null,
          reason: f.reason,
          fileId: s.files[0] || null,
        };
      }
      if (kind === "leave-decision") {
        endpoint = "/api/workflows/leaves/" + form.dataset.wfId + "/decision?" + query(s);
        body = {
          action,
          revision: s.rows.find((r) => r.id === form.dataset.wfId).revision,
          note: f.note,
          ...(kind === "leave-decision" ? { daysUsed: f.daysUsed ? Number(f.daysUsed) : null } : {}),
        };
      }
      if (kind === "cover-create") {
        if (!f.substituteId) throw Error("افحص المعلمين واختر البديل المتاح أولًا.");
        endpoint = api(s, "covers");
        body = {
          leaveId: f.leaveId,
          lessonId: f.lessonId,
          substituteId: f.substituteId,
          date: s.date,
          note: f.note,
        };
      }
      if (kind === "cover-cancel") {
        endpoint = "/api/workflows/covers/" + form.dataset.wfId + "/cancel?" + query(s);
        body = { note: f.note };
      }
      if (kind === "rubric-create") {
        endpoint = api(s, "rubrics");
        body = {
          code: f.code,
          title: f.title,
          note: f.note,
          criteria: [...form.querySelectorAll("[data-wf-criterion]")].map((_, i) => ({
            code: f["criterion-code-" + i],
            description: f["criterion-description-" + i],
            maximumScore: Number(f["criterion-max-" + i]),
          })),
        };
      }
      if (kind === "visit-create") {
        endpoint = api(s, "visits");
        body = {
          rubricId: f.rubricId,
          employeeId: f.employeeId,
          scheduledAt: new Date(f.scheduledAt).toISOString(),
          durationMinutes: Number(f.durationMinutes) || 45,
          note: f.note,
        };
      }
      if (kind === "visit-decision") {
        endpoint = "/api/workflows/visits/" + s.editing + "/decision?" + query(s);
        body = {
          action,
          revision: s.detail.visit.revision,
          recommendations: f.recommendations,
          ratings:
            action === "cancel" || action === "correct"
              ? []
              : s.detail.ratings.flatMap((r, i) =>
                  f["score-" + i] === ""
                    ? []
                    : [
                        {
                          criterionId: r.id,
                          score: Number(f["score-" + i]),
                          comment: f["comment-" + i] || null,
                        },
                      ],
                ),
        };
      }
      if (!endpoint) throw Error("الإجراء غير معروف.");
      const data = await AwnHttp.data(endpoint, { method, body: JSON.stringify(body), ...(kind === "balance-renew" ? { timeoutMs: 60000 } : {}) });
      s.dirty = false;
      if (kind === "access-basics") {
        s.accessQuery = f.username;
        s.accessUser = null;
      }
      if (kind === "plan-save") {
        s.editing = data.id;
        if (action === "submit-review") {
          const pending = [];
          try {
            await render(s);
            const reviewerNote = host.querySelector('.term-preparation [name="submitNote"]');
            if (reviewerNote) reviewerNote.value = f.submitNote || "";
            for (const control of host.querySelectorAll("button,input,select,textarea")) { pending.push([control, control.disabled]); control.disabled = true; }
            await AwnHttp.data("/api/workflows/plans/" + data.id + "/decision?" + query(s), {method:"POST",body:JSON.stringify({action:"submit",revision:s.detail.plan.revision,note:f.submitNote?.trim() || "إرسال الخطة الفصلية إلى المدير والمشرف للاعتماد"})});
          } catch (error) {
            message(s, "تم حفظ الخطة كمسودة، لكن تعذر إرسالها للاعتماد. " + error.message, true);
            return;
          } finally { for (const [control, disabled] of pending) if (control.isConnected) control.disabled = disabled; }
          await render(s);
          message(s, "تم حفظ أحدث التعديلات وإرسال الخطة إلى المدير والمشرف التربوي للاعتماد.");
          return;
        }
      }
      if (kind === "visit-decision" && action === "correct") s.editing = data.id;
      if (kind === "leave-create") s.files = [];
      const saved = kind === "balance-save" ? `تم حفظ رصيد ${s.balancePerson.name}.` : kind === "balance-renew" ? `تمت إضافة الأرصدة الجديدة (${data.count}). تجدها في صفوف الموظفين.` : "";
      s.balancePlan = null;
      if (saved) s.balanceId = s.balanceFor = "";
      if (saved) s.balanceData = null;
      await render(s);
      message(s, saved || (kind==='leave-create'?(s.role==='principal'?'تم إرسال طلبك إلى إدارة النظام للموافقة أو الرفض.':'تم إرسال طلبك للمدير. يمكنك متابعة القرار في سجل طلباتك.'):inRegister?`${{ approved: "تم اعتماد طلب", rejected: "تم رفض طلب", cancelled: "تم إلغاء إجازة", withdrawn: "تم سحب طلب" }[action]} ${decided.employeeName}.`:"تم حفظ الإجراء وتحديث البيانات."));
      if ((saved || kind === "leave-decision") && ["principal", "admin"].includes(s.role) && !s.ownOnly) {
        s.host.querySelector("[data-wf-message]")?.focus();
      }
      if (kind === "cover-cancel") s.onCoverCancelled?.();
    } catch (error) {
      if (kind === "balance-save" || kind === "balance-renew") s.balanceData = null;
      message(
        s,
        error.message + (error.status === 409 && kind !== "balance-renew" ? " احتُفظ بالقيم المدخلة؛ حدّث السجل لمراجعة أحدث نسخة." : ""),
        true,
      );
    } finally {
      s.busy = false;
      if (inRegister) e.submitter.textContent = label;
      for (const [n, disabled] of controls) n.disabled = disabled;
    }
  });
  async function renderAdmin() {
    const root = document.querySelector("[data-workflow-admin]");
    if (!root) return;
    try {
      if (!root.querySelector("[data-workflow-school]")) {
        const data = await AwnHttp.data("/api/academic/schools");
        root.innerHTML = `<div class="sql-card"><label>المدرسة<select data-workflow-school><option value="">اختر مدرسة</option>${data.schools.map((r) => option(r.id, r.name, "")).join("")}</select></label><label>القسم<select data-workflow-kind>${Object.entries(
          { access: "إسنادات الحسابات والأدوار" },
        )
          .map(([id, label]) => option(id, label, "access"))
          .join("")}</select></label></div><div data-wf-host></div>`;
        const select = root.querySelector("[data-workflow-school]");
        if (data.schools.length) select.value = data.schools[0].id;
        root.addEventListener("change", async (e) => {
          if (!e.target.matches("[data-workflow-school],[data-workflow-kind]")) return;
          const host = root.querySelector("[data-wf-host]"),
            state = states.get(host);
          if (state && (state.busy || !discard(state))) {
            e.target.value = e.target.hasAttribute("data-workflow-school") ? state.school : state.kind;
            return;
          }
          await renderAdmin();
        });
      }
      const school = root.querySelector("[data-workflow-school]").value;
      if (!school) {
        root.querySelector("[data-wf-host]").innerHTML = "<p>اختر مدرسة متاحة لبدء العمل.</p>";
        return;
      }
      await mount(root.querySelector("[data-wf-host]"), root.querySelector("[data-workflow-kind]").value, {
        school,
        role: "admin",
      });
    } catch (error) {
      root.innerHTML = `<p role="alert">${esc(error.message)}</p><button type="button" data-workflow-retry>إعادة المحاولة</button>`;
      root.querySelector("[data-workflow-retry]").addEventListener("click", renderAdmin);
    }
  }
  function mountAdmin() {
    return;
  }
  function _legacyMountAdmin() {
    if (
      !window.AWN_CONFIG?.apiBaseUrl ||
      window.AWN_CONFIG?.demoMode ||
      document.querySelector('[data-view="workflows"]')
    )
      return;
    const anchor = document.querySelector('[data-view="users"]');
    if (!anchor) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "admin-nav__item";
    button.dataset.view = "workflows";
    button.textContent = "إسنادات الأدوار للمدارس";
    anchor.after(button);
    const panel = document.createElement("section");
    panel.className = "admin-card sql-role-dashboard";
    panel.dataset.panel = "workflows";
    panel.hidden = true;
    panel.innerHTML = "<div data-workflow-admin></div>";
    document.querySelector("#admin-main").append(panel);
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = "assets/css/sql-role-dashboard.css?v=operations-20261101";
    document.head.append(css);
  }
  window.AwnSchoolWorkflows = Object.freeze({
    mount,
    refreshCoverHistory(host) {
      const state = states.get(host);
      if (state?.coverHistory && !state.busy && !state.dirty && !host.hasAttribute("aria-busy")) return render(state);
    },
    mountAdmin,
    renderAdmin,
    commitLeave() { for(const state of active)state.dirty=false; },
    canLeave() {
      return [...active].every((s) => !s.host.isConnected || (!s.busy && discard(s)));
    },
  });
})();
