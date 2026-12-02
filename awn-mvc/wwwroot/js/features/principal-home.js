(() => {
  const esc = value => AwnUtils.escapeHtml(String(value ?? ""));
  const icons = {
    groups: '<circle cx="9" cy="7" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M16 4a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5v2"/>',
    badge: '<rect x="3" y="5" width="18" height="15" rx="3"/><circle cx="9" cy="11" r="2"/><path d="M6 16h6m3-6h3m-3 4h3"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-13 5h3m3 0h3"/>',
    check: '<rect x="4" y="3" width="16" height="18" rx="3"/><path d="m8 12 3 3 5-6"/>',
    notice: '<path d="m3 10 16-6v15L3 14zm4 5 2 6h4l-2-5m10-8v7"/>',
    arrow: '<path d="M20 12H4m6-6-6 6 6 6"/>'
  };
  const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
  const fmt = new Intl.NumberFormat("ar-JO-u-nu-latn");
  const number = value => Number.isFinite(value) ? fmt.format(value) : "—";
  const link = (route, label, className) => `<a href="#${route}" data-sql-go="${route}" class="${className}">${label}${icon("arrow")}</a>`;

  async function countRecords(path, matches) {
    const url = new URL(path, location.origin);
    url.searchParams.set("limit", "100");
    let offset = 0;
    let count = 0;
    do {
      url.searchParams.set("offset", String(offset));
      const {records, total} = await AwnHttp.data(url.pathname + url.search);
      count += records.filter(matches).length;
      offset += records.length;
      if (offset >= total || !records.length) return count;
    } while (true);
  }

  function decisionCard(route, title, detail, symbol, result) {
    const available = result.status === "fulfilled";
    return `<a class="ph-action ph-decision" href="#${route}" data-sql-go="${route}">
      <span class="ph-icon">${icon(symbol)}</span>
      <span><strong>${title}</strong><small>${available ? detail : "تعذّر تحميل العدد · افتح القسم للتحقق"}</small></span>
      <span class="ph-decision-count${available && result.value > 0 ? " ph-has-work" : ""}">${available ? number(result.value) : "—"}</span>
      ${icon("arrow")}
    </a>`;
  }

  function attendanceCard(title, symbol, data, route, label) {
    const progress = data?.total > 0
      ? `<progress value="${data.recorded}" max="${data.total}" aria-label="${title} المسجل"></progress>`
      : "";
    return `<article class="ph-attendance-card">
      <header><span class="ph-icon">${icon(symbol)}</span><h3>${title}</h3></header>
      ${data ? `<dl>
        <div><dt>تم التسجيل</dt><dd>${number(data.recorded)} <small>من ${number(data.total)}</small></dd></div>
        <div><dt>بانتظار التسجيل</dt><dd class="ph-pending-count">${number(data.unrecorded)}</dd></div>
        <div><dt>الغياب المسجّل</dt><dd>${number(data.states?.absent)}</dd></div>
      </dl>${progress}` : '<p class="ph-muted">تعذّر تحميل بيانات التسجيل. حدّث الصفحة للمحاولة مرة أخرى.</p>'}
      ${link(route, label, "ph-card-link")}
    </article>`;
  }

  async function overview(user) {
    const school = encodeURIComponent(user.schoolId);
    const [attendance, covers, leaves, plans, grades] = await Promise.allSettled([
      AwnHttp.data("/api/attendance/summary"),
      countRecords(`/api/timetable/calendar?days=7&schoolId=${school}`, row => row.absenceStatus && !row.isCover),
      countRecords(`/api/workflows/leaves?schoolId=${school}`, row => row.status === "submitted" && row.isOwn === false),
      countRecords(`/api/workflows/plans?schoolId=${school}`, row => row.status === "submitted"),
      countRecords(`/api/grading/${school}/books`, row => row.status === "reviewed")
    ]);
    const summary = attendance.status === "fulfilled" ? attendance.value : null;
    const date = summary?.date ? new Intl.DateTimeFormat("ar-JO-u-nu-latn", {
      weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC"
    }).format(new Date(summary.date + "T00:00:00Z")) : "";
    const actions = [
      ["view-communication", "المراسلات وأولياء الأمور", "فتح المحادثات والإشعارات", "groups"],
      ["view-circulars", "التعاميم والفعاليات", "نشر المستجدات والاجتماعات المدرسية", "notice"],
      ["view-schedule", "الجدول الدراسي", "عرض حصص المدرسة وإسنادات المعلمين", "calendar"],
      ["view-my-profile", "ملفي الوظيفي", "العقد والراتب ورصيد الإجازات الشخصي", "badge"]
    ];
    return `<div class="principal-home">
      <header class="ph-hero">
        <div><p class="ph-eyebrow">${esc(user.school || "إدارة المدرسة")}</p>
          <h2>أهلًا، <bdi>${esc(user.name)}</bdi></h2>
          <p>تابع حضور المدرسة وراجع الطلبات والكشوف المرسلة.</p>
        </div>
        ${date ? `<span class="ph-date">${icon("calendar")}${esc(date)}</span>` : ""}
      </header>
      <section aria-labelledby="ph-decisions-title">
        <header class="ph-section-header"><div><h2 id="ph-decisions-title">المراجعة والقرارات</h2><p>افتح القسم لمراجعة السجلات واتخاذ الإجراء المناسب.</p></div></header>
        <div class="ph-actions">
          ${decisionCard("view-cover-classes", "حصص تحتاج بديلًا", "خلال الأيام السبعة المعروضة في جدول المدرسة", "calendar", covers)}
          ${decisionCard("view-approvals", "طلبات الإجازة والمغادرة", "طلبات الموظفين بانتظار القرار", "badge", leaves)}
          ${decisionCard("view-plans", "الخطط المرسلة", "تشمل الخطط التي تنتظر اعتماد الطرف الآخر", "check", plans)}
          ${decisionCard("view-grade-approvals", "اعتماد العلامات", "كشوف راجعها المشرف وتنتظر اعتماد المدير", "check", grades)}
        </div>
      </section>
      <section aria-labelledby="ph-attendance-title">
        <header class="ph-section-header"><div><h2 id="ph-attendance-title">متابعة اليوم الدراسي</h2><p>ملخص حضور الطلبة</p></div>
        </header>
        <div class="ph-attendance-grid">
          ${attendanceCard("الحضور الصباحي للطلبة", "groups", summary?.students, "view-school-attendance", "فتح كشف غياب الطلبة")}
        </div>
        ${summary ? '<p class="ph-muted ph-basis">يعتمد الملخص على آخر كشف صباحي مرسل للطلبة. «بانتظار التسجيل» تعني أن الحالة لم تُرصد بعد.</p>' : ""}
      </section>
      <section aria-labelledby="ph-actions-title">
        <header class="ph-section-header"><div><h2 id="ph-actions-title">وصول سريع</h2><p>المهام الإدارية الأكثر استخدامًا</p></div></header>
        <div class="ph-actions">${actions.map(([route, title, description, symbol]) => `
          <a class="ph-action" href="#${route}" data-sql-go="${route}">
            <span class="ph-icon">${icon(symbol)}</span>
            <span><strong>${title}</strong><small>${description}</small></span>
            ${icon("arrow")}
          </a>`).join("")}</div>
      </section>
    </div>`;
  }

  window.AwnPrincipalHome = Object.freeze({ overview });
})();
