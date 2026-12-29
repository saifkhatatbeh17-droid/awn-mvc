(() => {
  const states = new Set(),
    esc = (v) => AwnUtils.escapeHtml(String(v ?? ""));
  const labels = {
    draft: "مسودة",
    submitted: "مرسل للمراجعة",
    returned: "معاد للتعديل",
    reviewed: "راجعه المشرف",
    approved: "معتمد",
    locked: "منشور ومقفل",
    retired: "موقوف للسجلات الجديدة",
    weighted: "رقمي موزون",
    descriptive: "وصفي",
    hybrid: "رقمي ووصفي",
    none: "دون تقريب",
    nearest: "أقرب عدد صحيح",
    floor: "تقريب للأسفل",
    ceiling: "تقريب للأعلى",
    active: "فعال",
    withdrawn: "منسحب",
    completed: "منتهٍ",
  };
  const txt = (v) => esc(labels[v] || v),
    date = (v) => AwnUtils.dateTime(v);
  const btn = (a, l, more = "") => `<button type="button" data-gr-action="${a}" ${more}>${l}</button>`;
  const input = (n, l, type = "text", attrs = "") =>
    `<label>${l}<input name="${n}" type="${type}" ${attrs}></label>`;
  const select = (n, l, rows, value = "", empty = "اختر…") =>
    `<label>${l}<select name="${n}" required>${empty !== null ? `<option value="">${empty}</option>` : ""}${rows.map((x) => `<option value="${esc(x.id)}" ${x.id === value ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>`;
  const live = () => {
    for (const s of states) if (!s.host.isConnected) states.delete(s);
    return [...states];
  };
  const discard = (s) => !s.dirty || window.confirm("توجد بيانات علامات أو سياسة غير محفوظة. هل تريد تركها؟");
  const api = (s, p, o) => AwnHttp.data(s.base + p, o),
    post = (s, p, body, method = "POST") => api(s, p, { method, body: JSON.stringify(body) });
  const note = (s, m, error = false) => {
    const n = s.host.querySelector("[data-gr-message]");
    if (n) {
      n.textContent = m;
      n.setAttribute("role", error ? "alert" : "status");
    }
  };
  async function busy(s, fn) {
    if (s.busy) return;
    s.busy = true;
    s.host.setAttribute("aria-busy", "true");
    try {
      const work = fn();
      s.host.querySelectorAll("fieldset").forEach((f) => (f.disabled = true));
      return await work;
    } catch (e) {
      const loading = s.host.querySelector("[data-gr-loading]");
      if (loading && s.role === "student") loading.outerHTML = btn("list", "إعادة المحاولة");
      else loading?.remove();
      note(s, e.message || "تعذر إتمام العملية. احتفظ بالقيم وحدّث البيانات قبل المحاولة.", true);
    } finally {
      s.busy = false;
      s.host.removeAttribute("aria-busy");
      s.host.querySelectorAll("fieldset").forEach((f) => (f.disabled = false));
    }
  }
  function shell(s, body) {
    if (s.role === "student") {
      s.host.innerHTML = `<section class="sql-card lw-workspace gr-workspace sa-workspace"><p data-gr-message role="status" aria-live="polite"></p><div data-gr-body>${body}</div></section>`;
      return;
    }
    const tabs =
      s.role === "principal"
        ? ["books", "policies", "results"]
        : s.role === "admin"
          ? ["policies"]
          : s.role === "teacher"
            ? ["books", "results"]
            : ["student", "parent"].includes(s.role)
              ? ["results"]
              : ["books"];
    s.host.innerHTML = `<section class="sql-card lw-workspace gr-workspace"><nav class="sql-actions awn-tabs" aria-label="أقسام العلامات">${tabs.map((t) => btn("tab", t === "books" ? "سجلات العلامات" : t === "policies" ? "سياسات التوزيع" : "النتائج المنشورة", `data-kind="${t}" aria-pressed="${s.kind === t}"`)).join("")}${btn("list", "تحديث")}${s.kind === "policies" && s.role === "admin" ? btn("new-policy", "إعداد سياسة") : ""}${s.kind === "books" && s.role === "teacher" ? btn("new-book", "فتح سجل علامات") : ""}</nav><p data-gr-message role="status" aria-live="polite"></p><div data-gr-body>${body}</div></section>`;
  }
  function page(s, d) {
    return `<div class="sql-actions">${btn("prev", "السابق", s.offset === 0 ? "disabled" : "")}<span>${d.records.length ? s.offset + 1 : 0}–${s.offset + d.records.length} من ${esc(d.total)}</span>${btn("next", "التالي", s.offset + d.records.length >= d.total ? "disabled" : "")}</div>`;
  }
  const parsed = (r) => {
    try {
      return JSON.parse(r.details);
    } catch {
      return {};
    }
  };
  // The student's own page: published marks by term, then one subject's breakdown.
  const outOf = (score, maximum) => `<bdi dir="ltr">${esc(score)} / ${esc(maximum)}</bdi>`;
  const day = (v) => AwnUtils.dateTime(v, { day: "numeric", month: "long", year: "numeric" });
  const mark = (r) => (r.score === null ? esc(r.descriptiveResult || "تقييم وصفي") : outOf(r.score, r.maximumScore));
  function studentResults(s, d) {
    if (!d.records.length)
      return `<div class="sa-empty"><h2>لم تُنشر علاماتك بعد</h2><p>تظهر علامة كل مادة هنا بعد أن تعتمدها المدرسة وتنشرها. أما علامات الواجبات فتجدها داخل كل واجب.</p><button type="button" data-sql-go="view-assignments">فتح الواجبات</button></div>`;
    const terms = new Map();
    for (const r of d.records) {
      const term = `${r.termName} · ${r.yearName}`;
      terms.set(term, [...(terms.get(term) || []), r]);
    }
    return `${[...terms].map(([term, rows]) => `<section class="sa-group"><h2>${esc(term)}</h2><ul class="sa-list">${rows.map((r) => `<li class="sa-row gr-result"><div><h3>${esc(r.subjectName)}</h3><p>نُشرت ${day(r.publishedAt)}</p></div><strong class="gr-score">${mark(r)}</strong>${btn("result", "التفاصيل", `data-id="${esc(r.id)}" data-enrollment="${esc(r.enrollmentId)}" aria-label="تفاصيل علامة ${esc(r.subjectName)}"`)}</li>`).join("")}</ul></section>`).join("")}${d.total > d.records.length ? page(s, d) : ""}`;
  }
  function studentResult(s) {
    const r = s.result.item,
      components = parsed(r).components || [];
    return `<div class="sa-detail">${btn("cancel", "كل العلامات", 'class="sa-back"')}
      <header class="sa-head"><div><h2>${esc(r.subjectName)}</h2><p>${esc(r.termName)} · ${esc(r.yearName)} · ${esc(r.className)}</p></div><strong class="gr-score">${mark(r)}</strong></header>
      ${r.superseded ? '<p class="sa-note sa-note--warn">هذه نتيجة قديمة، ونُشرت بعدها نتيجة أحدث.</p>' : ""}
      <section><h3>تفصيل العلامة</h3>${components.length ? `<ul class="sa-list">${components.map((c) => `<li class="gr-part"><div><strong>${esc(c.name)}</strong>${c.weight == null ? "" : ` <small>وزنه ${esc(c.weight)}%</small>`}${c.feedback ? `<p class="lw-prose">${esc(c.feedback)}</p>` : ""}</div><span>${c.score != null ? outOf(c.score, c.maximumScore ?? "—") : esc(c.level ?? "—")}</span></li>`).join("")}</ul>` : '<p class="sa-muted">لا يوجد تفصيل لهذه العلامة.</p>'}<p class="sa-muted">نُشرت ${day(r.publishedAt)}</p></section>
      ${s.result.certificates.length ? `<section><h3>كشف النتائج الرسمي</h3><ul class="sa-list">${s.result.certificates.map((c) => `<li class="gr-part"><a href="/certificates/${esc(s.school)}/${esc(c.id)}" target="_blank" rel="noopener">فتح الكشف للطباعة أو الحفظ PDF</a>${c.revokedAt ? "<span>ملغى</span>" : ""}</li>`).join("")}</ul></section>` : ""}</div>`;
  }
  async function list(s, kind = s.kind, offset = s.offset) {
    const d = await api(
      s,
      `${kind}?offset=${offset}&limit=20${kind === "results" && s.student ? "&studentId=" + encodeURIComponent(s.student) : ""}`,
    );
    let notifications='';
    if(kind==='books'&&['teacher','supervisor','principal'].includes(s.role)){
      try{const inbox=await AwnHttp.data(`/api/integrations/${s.school}/notifications?unreadOnly=true`);const items=(inbox.records||[]).filter(x=>/مربي الصف|كشف العلامات/.test(x.title)).slice(0,5);if(items.length)notifications=`<details class="gr-review-notifications" open><summary>إشعارات اعتماد العلامات (${items.length})</summary>${items.map(x=>`<article><strong>${esc(x.title)}</strong><time>${date(x.createdAt)}</time><p>${esc(x.body)}</p></article>`).join('')}</details>`;}catch{notifications='<p class="sql-muted">تعذر تحديث إشعارات الاعتماد؛ يمكنك متابعة حالة الكشوف أدناه.</p>';}
    }
    s.kind = kind;
    s.offset = offset;
    s.dirty = false;
    s.detail = null;
    s.preview = null;
    if (s.role === "student") {
      shell(s, studentResults(s, d));
      return;
    }
    if (s.role === "principal" && kind === "books") {
      const rows = [...d.records].sort((a,b) => Number(b.status === "reviewed") - Number(a.status === "reviewed"));
      shell(s, `${notifications}<div class="pd-approval-list"><p>افتح كشف العلامات لمراجعته، ثم اعتمده من داخل الكشف بعد اكتمال تدقيق المشرف.</p>${rows.map(r => `<article class="pd-approval-row"><div><h2>${esc(r.subjectName)} · ${esc(r.className)}</h2><p>${esc(r.termName || r.policyTitle || "")}</p></div><span class="pd-status" data-status="${r.status === "reviewed" ? "submitted" : esc(r.status)}">${r.status === "reviewed" ? "بانتظار اعتمادك" : txt(r.status)}</span>${btn("book", r.status === "reviewed" ? "مراجعة واعتماد" : "عرض الكشف", `data-id="${esc(r.id)}"`)}</article>`).join("") || '<p class="pd-empty">لا توجد كشوف علامات متاحة.</p>'}${d.total > 20 ? page(s,d) : ""}</div>`);
      return;
    }
    shell(
      s,
      `${notifications}<p>${s.kind === "policies" ? "توزيعات المدرسة المعتمدة ومراحل إعدادها" : s.kind === "books" ? "إدخال معلم المادة ← تدقيق واعتماد مربي الصف ← اعتماد المشرف المسند ← اعتماد المدير ← النشر والقفل" : "تظهر هنا النسخة الحالية من النتائج المنشورة المسموح لك بمتابعتها."}</p>${d.records.length ? `<div class="sql-grid">${d.records.map((r) => (s.kind === "policies" ? `<article class="sql-card"><h2>${esc(r.title)}</h2><p>${esc(r.code)} · نسخة ${esc(r.version)} · ${txt(r.mode)}</p><p>${txt(r.status)} · ${txt(r.reviewStatus)}</p>${btn("policy", "فتح السياسة", `data-id="${esc(r.id)}"`)}</article>` : s.kind === "books" ? `<article class="sql-card"><h2>${esc(r.subjectName)} · ${esc(r.className)}</h2><p>${esc(r.policyTitle)} · نسخة سياسة ${esc(r.policyVersion)}</p><p>${txt(r.status)}</p>${btn("book", "فتح السجل", `data-id="${esc(r.id)}"`)}</article>` : `<article class="sql-card"><h2>${esc(r.subjectName)}</h2><p>${esc(parsed(r).studentName || "")} · ${esc(r.className)}</p><p>${esc(r.yearName)} · ${esc(r.termName)}</p><p>${r.score === null ? "تقييم وصفي حسب المهارات" : `<bdi dir="ltr">${esc(r.score)} / ${esc(r.maximumScore)}</bdi>`} · نسخة ${esc(r.version)}</p>${btn("result", "تفاصيل النتيجة والشهادة", `data-id="${esc(r.id)}" data-enrollment="${esc(r.enrollmentId)}"`)}</article>`)).join("")}</div>` : "<p>لا توجد سجلات متاحة حاليًا. إعداد السياسة والتسجيلات والإسنادات واعتمادها يسبق فتح سجل العلامات.</p>"}${page(s, d)}`,
    );
  }
  async function policy(s, id) {
    const detail = await api(s, "policies/" + id);
    s.dirty = false;
    s.detail = detail;
    const d = s.detail,
      r = d.item;
    const editable =
      s.role === "admin" && r.status === "draft" && ["draft", "returned"].includes(r.reviewStatus);
    shell(
      s,
      `<h2>${esc(r.title)}</h2><p>${esc(r.code)} · النسخة ${esc(r.version)} · ${txt(r.mode)} · ${txt(r.status)} / ${txt(r.reviewStatus)}</p><p>الفترة: ${esc(r.effectiveFrom)} — ${esc(r.effectiveTo)}</p><p>العلامة النهائية: ${r.totalMaximum === null ? "تقييم وصفي" : esc(r.totalMaximum)} · التقريب: ${txt(r.rounding)}</p>${componentTable(d.components)}${d.levels.length ? `<p>المستويات الوصفية: ${d.levels.map((x) => esc(x.name)).join("، ")}</p>` : ""}<div class="sql-actions">${editable ? btn("edit-policy", "تعديل المسودة") + btn("policy-submit", "إرسال للمدير") : ""}${s.role === "principal" && r.reviewStatus === "submitted" ? btn("policy-approve", "اعتماد السياسة") + btn("policy-return", "إعادة للمُعدّ") : ""}${s.role === "principal" && r.status === "approved" ? btn("policy-retire", "إيقاف الاستخدام للسجلات الجديدة") : ""}</div><details><summary>سجل الإجراءات</summary>${d.history.map((h) => `<p>${txt(h.decision)} · ${date(h.at)} · ${esc(h.note)}</p>`).join("") || "<p>لا توجد إجراءات اعتماد بعد.</p>"}</details>`,
    );
  }
  function componentTable(rows) {
    return `<div class="sql-overflow"><table><caption>مكونات السياسة</caption><thead><tr><th>المكون / المهارة</th><th>الحد الأعلى</th><th>الوزن %</th><th>التصنيف في كشف مربي الصف</th><th>مطلوب</th></tr></thead><tbody>${rows.map((c) => `<tr><td>${esc(c.name)}</td><td>${c.maximumScore === null ? "وصفي" : esc(c.maximumScore)}</td><td>${esc(c.weight ?? "—")}</td><td>${esc(({month1:"الشهر الأول",month2:"الشهر الثاني",participation:"المشاركة",final_exam:"امتحان نهاية الفصل"})[c.registrySlot]||"غير مصنف")}</td><td>${c.required ? "نعم" : "لا"}</td></tr>`).join("")}</tbody></table></div>`;
  }
  function row(c = {}, i = 0) {
    return `<section class="sql-card gr-component" data-gr-component><h3>مكون ${i + 1}</h3><div class="gr-row">${input("component-code", "الرمز", "text", `required maxlength="50" value="${esc(c.code || "")}"`)}${input("component-name", "اسم المكون / المهارة", "text", `required maxlength="160" value="${esc(c.name || "")}"`)}<label>نوع المكون<select name="component-kind"><option value="numeric" ${c.maximumScore !== null ? "selected" : ""}>رقمي</option><option value="skill" ${c.maximumScore === null ? "selected" : ""}>مهارة وصفية</option></select></label><label>تصنيفه في كشف مربي الصف<select name="component-slot"><option value="">مكون آخر / غير مصنف</option>${Object.entries({month1:'امتحان الشهر الأول',month2:'امتحان الشهر الثاني',participation:'المشاركة',final_exam:'امتحان نهاية الفصل'}).map(([v,l])=>`<option value="${v}" ${c.registrySlot===v?'selected':''}>${l}</option>`).join('')}</select></label>${input("component-max", "الحد الأعلى", "number", `min="0.0001" max="10000" step="0.0001" value="${esc(c.maximumScore ?? "")}"`)}${input("component-weight", "الوزن %", "number", `min="0.0001" max="100" step="0.0001" value="${esc(c.weight ?? "")}"`)}<label><input type="checkbox" name="component-required" ${c.required !== false ? "checked" : ""}>مطلوب</label></div>${btn("remove-component", "إزالة المكون")}</section>`;
  }
  function readComponents(s) {
    return [...s.host.querySelectorAll("[data-gr-component]")].map((n) => {
      const get = (k) => n.querySelector(`[name="component-${k}"]`),
        numeric = get("kind").value === "numeric";
      return {
        code: get("code").value.trim(),
        name: get("name").value.trim(),
        maximumScore: numeric && get("max").value !== "" ? Number(get("max").value) : null,
        weight: numeric && get("weight").value !== "" ? Number(get("weight").value) : null,
        required: numeric || get("required").checked,
        registrySlot: numeric ? (get("slot").value || null) : null,
      };
    });
  }
  function syncPolicyForm(s, changed) {
    const f = s.host.querySelector('[data-gr-form="policy"]');
    if (!f) return;
    const o = s.options;
    const fill = (n, rows, placeholder) => {
      const el = f.elements[n],
        v = el.value;
      el.innerHTML =
        `<option value="">${placeholder}</option>` +
        rows.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join("");
      if (rows.some((x) => x.id === v)) el.value = v;
    };
    if (changed === "yearId")
      fill(
        "termId",
        o.terms.filter((x) => x.yearId === f.elements.yearId.value),
        "اختر الفصل",
      );
    if (changed === "stageId") {
      fill(
        "gradeId",
        o.grades.filter((x) => x.stageId === f.elements.stageId.value),
        "كل صفوف المرحلة",
      );
      fill(
        "subjectId",
        o.subjects.filter((x) => !x.stageId || x.stageId === f.elements.stageId.value),
        "كل مباحث النطاق",
      );
    }
    const mode = f.elements.mode.value;
    f.elements.totalMaximum.disabled = mode === "descriptive";
    f.elements.totalMaximum.required = mode !== "descriptive";
    s.host.querySelector("[data-gr-levels]").hidden = mode === "weighted";
    for (const n of s.host.querySelectorAll("[data-gr-component]")) {
      const k = n.querySelector('[name="component-kind"]');
      if (mode === "descriptive") k.value = "skill";
      if (mode === "weighted") k.value = "numeric";
      k.disabled = mode !== "hybrid";
      const numeric = k.value === "numeric";
      for (const name of ["max", "weight"]) {
        const el = n.querySelector(`[name="component-${name}"]`);
        el.disabled = !numeric;
        el.required = numeric;
      }
      n.querySelector('[name="component-required"]').disabled = numeric;
    }
  }
  async function policyEditor(s, existing = false) {
    s.options = await api(s, "options");
    const o = s.options,
      r = existing ? s.detail.item : null;
    if (!o.years.length || !o.terms.length || !o.stages.length) {
      shell(s, "<p>أضف السنة والفصل والمرحلة الدراسية أولًا من إعداد الهيكل الأكاديمي.</p>");
      return;
    }
    s.editing = existing;
    s.id = r?.id || crypto.randomUUID();
    const parts = existing ? s.detail.components : [{}];
    shell(
      s,
      `<h2>${existing ? "تعديل مسودة سياسة" : "إعداد سياسة توزيع جديدة"}</h2><p>أدخل توزيع مدرستك المعتمد. لا تفرض المنظومة توزيعًا رسميًا أو نسبًا افتراضية. تغطي السياسة الفصل المختار، ويمكن تخصيصها لمرحلة أو صف أو مبحث.</p><form data-gr-form="policy" data-id="${s.id}"><fieldset>${select("yearId", "السنة الدراسية", o.years, r?.yearId)}${select(
        "termId",
        "الفصل الدراسي",
        o.terms.filter((x) => x.yearId === r?.yearId),
        r?.termId,
      )}${select("stageId", "المرحلة", o.stages, r?.stageId)}${select(
        "gradeId",
        "الصف — اختياري",
        o.grades.filter((x) => x.stageId === r?.stageId),
        r?.gradeId,
        "كل صفوف المرحلة",
      )}${select(
        "subjectId",
        "المبحث — اختياري",
        o.subjects.filter((x) => !x.stageId || x.stageId === r?.stageId),
        r?.subjectId,
        "كل مباحث النطاق",
      )}${input("code", "رمز السياسة", "text", `required pattern="[A-Za-z0-9_]+(-[A-Za-z0-9_]+)*" maxlength="50" value="${esc(r?.code || "")}" ${existing ? "readonly" : ""}`)}${input("title", "اسم السياسة", "text", `required maxlength="200" value="${esc(r?.title || "")}"`)}${select(
        "mode",
        "نوع التقييم",
        ["weighted", "descriptive", "hybrid"].map((id) => ({ id, name: labels[id] })),
        r?.mode || "weighted",
        null,
      )}${select(
        "rounding",
        "التقريب",
        ["none", "nearest", "floor", "ceiling"].map((id) => ({ id, name: labels[id] })),
        r?.rounding || "none",
        null,
      )}${input("totalMaximum", "العلامة النهائية", "number", `min="0.0001" max="10000" step="0.0001" value="${esc(r?.totalMaximum ?? "")}"`)}<label data-gr-levels>المستويات الوصفية — مستوى في كل سطر<textarea name="levels" maxlength="1300">${
        existing
          ? s.detail.levels
              .map((x) => x.name)
              .map(esc)
              .join("\n")
          : ""
      }</textarea></label><div data-gr-components>${parts.map(row).join("")}</div><div class="sql-actions">${btn("add-component", "إضافة مكون / مهارة")}<button type="submit">حفظ المسودة</button>${btn("cancel", "العودة")}</div></fieldset></form>`,
    );
    s.host.querySelector('[name="gradeId"]').required = false;
    s.host.querySelector('[name="subjectId"]').required = false;
    syncPolicyForm(s);
  }
  async function bookEditor(s) {
    s.options = await api(s, "options");
    const o = s.options;
    if (!o.assignments.length) {
      shell(s, "<p>يلزم إسناد تدريس فعال لحساب المعلم.</p>");
      return;
    }
    s.id = crypto.randomUUID();
    shell(
      s,
      `<h2>فتح سجل علامات</h2><p>ترتبط كل نسخة سجل بإسناد وسياسة معتمدة ثابتة. تُلتقط قائمة الطلاب من التسجيلات التي تتقاطع مع الفصل، ويحفظ السجل تاريخها.</p><form data-gr-form="book" data-id="${s.id}"><fieldset>${select("teachingAssignmentId", "المادة والشعبة والفصل", o.assignments)}${select("policyId", "سياسة التوزيع المعتمدة", [])}<div class="sql-actions"><button>فتح السجل</button>${btn("cancel", "العودة")}</div></fieldset></form>`,
    );
  }
  async function book(s, id) {
    const detail = await api(s, "books/" + id);
    s.dirty = false;
    s.preview = null;
    s.detail = detail;
    const d = s.detail,
      r = d.item,
      editable = s.role === "teacher" && ["draft", "returned"].includes(r.status),
      actions = [];
    if (editable) actions.push(["sync", "إضافة التسجيلات الجديدة للقائمة"], ["submit", "إرسال السجل لمربي الصف"]);
    if (
      s.role === "teacher" &&
      r.status === "locked" &&
      !d.reopenRequests.some((x) => x.status === "submitted")
    )
      actions.push(["request-reopen", "طلب إعادة فتح السجل"]);
    if (s.role === "supervisor" && r.status === "submitted")
      actions.push(...(d.homeroomApproval?[["review", "اعتماد المشرف بعد مربي الصف"]]:[]), ["return", "إعادة للمعلم"]);
    if (s.role === "principal" && r.status === "reviewed")
      actions.push(...(d.homeroomApproval?[["approve", "اعتماد المدير النهائي"]]:[]), ["return", "إعادة للمعلم"]);
    if (s.role === "principal" && r.status === "approved")
      actions.push(...(d.homeroomApproval?[["publish", "نشر النتائج وقفل السجل"]]:[]),["return", "إعادة الكشف للتصحيح قبل النشر"]);
    if (
      s.role === "principal" &&
      r.status === "locked" &&
      d.reopenRequests.some((x) => x.status === "submitted")
    )
      actions.push(["approve-reopen", "الموافقة على إعادة الفتح"], ["reject-reopen", "رفض إعادة الفتح"]);
    shell(
      s,
      `<h2>${esc(r.subjectName)} · ${esc(r.className)}</h2><p>${esc(r.policyTitle)} · نسخة سياسة ${esc(r.policyVersion)} · ${txt(r.policyStatus)} · ${txt(r.status)}</p><p>العلامة النهائية: ${r.totalMaximum === null ? "وصفي" : esc(r.totalMaximum)} · نسخة السجل ${esc(r.revision)}</p><div class="sql-actions">${actions.map(([a, l]) => btn("book-" + a, l)).join("")}${editable && d.components.some((c) => c.maximumScore !== null) ? btn("import-form", "استيراد من واجب أو اختبار معلن") : ""}</div>${componentTable(d.components)}<p class="gr-homeroom-status">${d.homeroomApproval?`✓ اعتماد مربي الصف: ${esc(d.homeroomApproval.name)} · ${date(d.homeroomApproval.at)}`:r.status==='submitted'?'بانتظار تدقيق واعتماد مربي الصف من سجل الطلاب؛ لا يستطيع المشرف اعتماد الكشف قبله.':'مسار الاعتماد: مربي الصف ← المشرف التربوي ← مدير المدرسة.'}</p><h3>طلاب السجل</h3>${d.roster.length ? `<div class="sql-overflow"><table><caption>قائمة الطلاب المثبتة في السجل؛ لا تُحذف تلقائيًا عند النقل</caption><thead><tr><th>الطالب</th><th>التسجيل</th><th>العلامات المدخلة</th><th>التفاصيل</th></tr></thead><tbody>${d.roster.map((x) => `<tr><td>${esc(x.name)}<br>${esc(x.code)}</td><td>${txt(x.enrollmentStatus)}</td><td><bdi dir="ltr">${d.grades.filter((g) => g.enrollmentId === x.id).length} / ${d.components.length}</bdi></td><td>${btn("student", editable ? "إدخال / تعديل العلامات" : "عرض العلامات", `data-enrollment="${esc(x.id)}"`)}${d.publications.length ? btn("result", "النتيجة المنشورة", `data-id="${esc(d.publications[0].id)}" data-enrollment="${esc(x.id)}"`) : ""}</td></tr>`).join("")}</tbody></table></div>` : "<p>لا توجد تسجيلات تتقاطع مع الفصل. أضف التسجيلات أولًا، ثم حدّث قائمة السجل.</p>"}<details><summary>المراجعة وطلبات إعادة الفتح</summary>${d.history.map((x) => `<p>${txt(x.fromStatus)} ← ${txt(x.status)} · ${date(x.at)} · ${esc(x.note || "")}</p>`).join("")}${d.reopenRequests.map((x) => `<p>إعادة فتح: ${txt(x.status)} · ${esc(x.reason)} · ${esc(x.note || "")}</p>`).join("") || "<p>لا توجد طلبات إعادة فتح.</p>"}</details><details><summary>أحدث 100 تعديل على العلامات</summary>${d.changes.map((x) => `<p>${esc(x.studentName)} · ${esc(x.componentName)} · ${x.action === "cleared" ? "مسح القيمة" : esc(x.score ?? x.level ?? "—")} · ${date(x.at)} · ${esc(x.feedback || "")}</p>`).join("") || "<p>لا توجد تعديلات بعد.</p>"}</details>`,
    );
  }
  function studentEditor(s, en) {
    const d = s.detail,
      r = d.item,
      student = d.roster.find((x) => x.id === en);
    if (!student) throw Error("الطالب غير موجود ضمن قائمة السجل.");
    s.enrollment = en;
    const editable = s.role === "teacher" && ["draft", "returned"].includes(r.status);
    shell(
      s,
      `<h2>${esc(student.name)} · ${esc(student.code)}</h2><p>${esc(r.subjectName)} · ${txt(r.status)}. الفراغ يعني عدم إدخال علامة، والصفر علامة فعلية.</p><form data-gr-form="marks"><fieldset>${d.components
        .map((c) => {
          const v = d.grades.find((x) => x.enrollmentId === en && x.componentId === c.id);
          return `<section class="sql-card gr-mark" data-gr-mark="${esc(c.id)}"><h3>${esc(c.name)}${c.required ? " · مطلوب" : ""}</h3>${
            c.maximumScore !== null
              ? input(
                  "score",
                  "العلامة من " + esc(c.maximumScore),
                  "number",
                  `min="0" max="${esc(c.maximumScore)}" step="0.0001" value="${esc(v?.score ?? "")}" ${editable ? "" : "disabled"}`,
                )
              : select(
                  "level",
                  "المستوى الوصفي",
                  d.levels.map((x) => ({ id: x.name, name: x.name })),
                  v?.level || "",
                  "لم يُقيّم بعد",
                )
          }<label>ملاحظة التصحيح<textarea name="feedback" maxlength="2000" ${editable ? "" : "disabled"}>${esc(v?.feedback || "")}</textarea></label></section>`;
        })
        .join(
          "",
        )}<div class="sql-actions">${editable ? '<button type="submit">حفظ علامات الطالب</button>' : ""}${btn("cancel", "العودة للسجل")}</div></fieldset></form>`,
    );
    for (const el of s.host.querySelectorAll('[name="level"]')) {
      el.required = false;
      el.disabled = !editable;
    }
  }
  function decision(s, action, policyAction = false) {
    s.action = action;
    s.policyAction = policyAction;
    const names = {
      submit: policyAction ? "إرسال السياسة للمدير" : "إرسال السجل لمربي الصف",
      approve: "اعتماد",
      return: "إعادة للتعديل",
      retire: "إيقاف السياسة للسجلات الجديدة",
      review: "اعتماد مراجعة المشرف",
      publish: "نشر النتائج وقفلها",
      "request-reopen": "طلب إعادة الفتح",
      "approve-reopen": "اعتماد إعادة الفتح",
      "reject-reopen": "رفض إعادة الفتح",
      sync: "إضافة التسجيلات الجديدة",
    };
    shell(
      s,
      `<h2>${esc(names[action] || action)}</h2><p>${action === "publish" ? "ستظهر النتائج المنشورة للطالب وولي الأمر المصرّح له، وتتوقف التعديلات حتى الموافقة على إعادة الفتح." : action === "retire" ? "تبقى السياسة محفوظة للسجلات التاريخية، وتتوقف عن الظهور لفتح سجلات جديدة." : "يُحفظ الإجراء وسببه في سجل التدقيق."}</p><form data-gr-form="decision"><fieldset><label>سبب الإجراء<textarea name="note" required maxlength="2000"></textarea></label><div class="sql-actions"><button type="submit">تأكيد الإجراء</button>${btn("cancel", "العودة")}</div></fieldset></form>`,
    );
  }
  async function importForm(s) {
    s.sources = (await api(s, `books/${s.detail.item.id}/sources`)).records;
    s.preview = null;
    const components = s.detail.components.filter((c) => c.maximumScore !== null);
    shell(
      s,
      `<h2>استيراد علامات معلنة</h2><p>تُحوّل العلامة نسبيًا إلى الحد الأعلى للمكون المختار. للاختبار تُستخدم أحدث محاولة مصححة بعد إعلان نتائج الاختبار. تُترك النتائج غير المعلنة والطلاب بلا نتيجة دون علامة.</p><form data-gr-form="import"><fieldset>${select(
        "componentId",
        "المكون الرقمي",
        components.map((c) => ({ id: c.id, name: c.name })),
      )}${select(
        "sourceId",
        "المصدر المعلن",
        s.sources.map((x) => ({
          id: x.type + "|" + x.id,
          name: (x.type === "exam" ? "اختبار: " : "واجب: ") + x.title,
        })),
      )}<label><input type="checkbox" name="replaceExisting">استبدال العلامات المدخلة للمكون المختار</label><div class="sql-actions"><button>معاينة قبل الاستيراد</button>${btn("cancel", "العودة")}</div></fieldset></form><div data-gr-preview></div>`,
    );
  }
  async function result(s, id, en) {
    const detail = await api(s, `results/${id}/${en}`);
    s.dirty = false;
    s.result = detail;
    const r = s.result.item,
      d = parsed(r);
    if (s.role === "student") {
      shell(s, studentResult(s));
      return;
    }
    shell(
      s,
      `<h2>${esc(r.subjectName)} · ${esc(d.studentName || "")}</h2><p>${esc(r.schoolName)} · ${esc(r.className)} · ${esc(r.yearName)} · ${esc(r.termName)}</p><p>نسخة النتيجة ${esc(r.version)} · ${date(r.publishedAt)} ${r.superseded ? "· نسخة تاريخية؛ توجد نتيجة أحدث" : ""}</p><p>${r.score === null ? "تقييم وصفي" : `النتيجة: <bdi dir="ltr">${esc(r.score)} / ${esc(r.maximumScore)}</bdi>`}</p><div class="sql-overflow"><table><caption>تفصيل النتيجة المنشورة</caption><thead><tr><th>المكون / المهارة</th><th>النتيجة</th><th>الحد الأعلى</th><th>الوزن %</th><th>الملاحظة</th></tr></thead><tbody>${(d.components || []).map((c) => `<tr><td>${esc(c.name)}</td><td>${esc(c.score ?? c.level ?? "—")}</td><td>${esc(c.maximumScore ?? "—")}</td><td>${esc(c.weight ?? "—")}</td><td>${esc(c.feedback || "")}</td></tr>`).join("")}</tbody></table></div><h3>كشف النتائج الموثّق</h3><p>يُصدر المدير كشفًا لهذا المبحث والنسخة المنشورة، مع رمز تحقق لا يعرض البيانات الشخصية للعموم.</p><div class="sql-actions">${s.role === "principal" && !r.superseded ? btn("issue", "إصدار / فتح كشف النتائج") : ""}${s.result.certificates.map((c) => `<a href="/certificates/${esc(s.school)}/${esc(c.id)}" target="_blank" rel="noopener">${esc(c.serial)}${c.revokedAt ? " · ملغى" : ""} · طباعة / PDF</a>`).join("")}${btn("cancel", "العودة")}</div>`,
    );
  }
  async function action(s, b) {
    const a = b.dataset.grAction;
    if (
      [
        "tab",
        "list",
        "new-policy",
        "new-book",
        "policy",
        "book",
        "student",
        "result",
        "edit-policy",
        "cancel",
        "import-form",
        "prev",
        "next",
      ].includes(a) &&
      !discard(s)
    )
      return;
    if (a === "tab") {
      await list(s, b.dataset.kind, 0);
    } else if (a === "list") {
      await list(s, s.kind, 0);
    } else if (a === "prev" || a === "next") {
      await list(s, s.kind, s.offset + (a === "next" ? 20 : -20));
    } else if (a === "new-policy") await policyEditor(s);
    else if (a === "edit-policy") await policyEditor(s, true);
    else if (a === "policy") await policy(s, b.dataset.id);
    else if (a === "new-book") await bookEditor(s);
    else if (a === "book") await book(s, b.dataset.id);
    else if (a === "student") studentEditor(s, b.dataset.enrollment);
    else if (a === "result") await result(s, b.dataset.id, b.dataset.enrollment);
    else if (a === "cancel") {
      s.dirty = false;
      if (s.detail?.item && s.kind === "books") await book(s, s.detail.item.id);
      else if (s.detail?.item && s.kind === "policies") await policy(s, s.detail.item.id);
      else await list(s);
    } else if (a.startsWith("policy-")) decision(s, a.slice(7), true);
    else if (a.startsWith("book-")) decision(s, a.slice(5));
    else if (a === "add-component") {
      const rows = readComponents(s);
      if (rows.length >= 20) throw Error("الحد الأقصى 20 مكونًا.");
      rows.push({});
      s.host.querySelector("[data-gr-components]").innerHTML = rows.map(row).join("");
      s.dirty = true;
      syncPolicyForm(s);
    } else if (a === "remove-component") {
      b.closest("[data-gr-component]").remove();
      s.dirty = true;
    } else if (a === "import-form") await importForm(s);
    else if (a === "apply-import") {
      if (!s.preview) throw Error("أعد معاينة الاختيارات أولًا.");
      if (!window.confirm("تثبيت استيراد العلامات المعروضة؟")) return;
      const data = await post(s, `books/${s.detail.item.id}/import`, s.preview);
      s.dirty = false;
      await book(s, s.detail.item.id);
      note(s, `استُوردت ${data.imported} علامة.`);
    } else if (a === "issue") {
      if (!window.confirm("إصدار كشف نتائج موثّق للنتيجة المنشورة؟")) return;
      await post(s, `results/${s.result.item.id}/${s.result.item.enrollmentId}/certificates`, {});
      await result(s, s.result.item.id, s.result.item.enrollmentId);
      note(s, "الكشف جاهز للطباعة مع رمز التحقق.");
    }
  }
  async function save(s, f) {
    const v = new FormData(f),
      kind = f.dataset.grForm;
    if (kind === "policy") {
      const mode = v.get("mode");
      const body = {
        id: s.id,
        yearId: v.get("yearId"),
        termId: v.get("termId"),
        stageId: v.get("stageId"),
        gradeId: v.get("gradeId") || null,
        subjectId: v.get("subjectId") || null,
        code: v.get("code"),
        title: v.get("title"),
        mode,
        rounding: v.get("rounding"),
        totalMaximum:
          mode === "descriptive" ? null : v.get("totalMaximum") === "" ? null : Number(v.get("totalMaximum")),
        levels:
          mode === "weighted"
            ? []
            : String(v.get("levels") || "")
                .split("\n")
                .map((x) => x.trim())
                .filter(Boolean),
        components: readComponents(s),
        revision: s.editing ? s.detail.item.revision : null,
      };
      await post(s, "policies" + (s.editing ? "/" + s.id : ""), body, s.editing ? "PUT" : "POST");
      s.dirty = false;
      await policy(s, s.id);
      note(s, "حُفظت مسودة السياسة. أرسلها للمدير للاعتماد.");
    } else if (kind === "book") {
      await post(s, "books", {
        id: s.id,
        teachingAssignmentId: v.get("teachingAssignmentId"),
        policyId: v.get("policyId"),
      });
      s.dirty = false;
      await book(s, s.id);
      note(s, "فُتح السجل والتُقطت قائمة الطلاب.");
    } else if (kind === "marks") {
      const cells = [...f.querySelectorAll("[data-gr-mark]")].map((n) => {
        const score = n.querySelector('[name="score"]'),
          level = n.querySelector('[name="level"]');
        return {
          enrollmentId: s.enrollment,
          componentId: n.dataset.grMark,
          score: score && score.value !== "" ? Number(score.value) : null,
          level: level?.value || null,
          feedback: n.querySelector('[name="feedback"]').value.trim() || null,
        };
      });
      await post(s, `books/${s.detail.item.id}/marks`, { revision: s.detail.item.revision, cells }, "PUT");
      s.dirty = false;
      await book(s, s.detail.item.id);
      note(s, "حُفظت العلامات مع تاريخ التعديل.");
    } else if (kind === "decision") {
      if (s.action === "publish" && !window.confirm("إعلان النتائج للطلاب والأهل وقفل السجل الآن؟")) return;
      const route = s.policyAction ? "policies" : "books";
      await post(s, `${route}/${s.detail.item.id}/decision`, {
        action: s.action,
        revision: s.detail.item.revision,
        note: v.get("note"),
      });
      s.dirty = false;
      if (!s.policyAction && s.role === "supervisor" && s.action === "return") await list(s);
      else if (s.policyAction) await policy(s, s.detail.item.id);
      else await book(s, s.detail.item.id);
      note(s, "تم حفظ الإجراء وتحديث الحالة.");
    } else if (kind === "import") {
      const [type, sourceId] = String(v.get("sourceId")).split("|");
      const body = {
        revision: s.detail.item.revision,
        componentId: v.get("componentId"),
        type,
        sourceId,
        replaceExisting: v.has("replaceExisting"),
      };
      const d = await post(s, `books/${s.detail.item.id}/import-preview`, body);
      s.preview = body;
      s.host.querySelector("[data-gr-preview]").innerHTML =
        `<h3>معاينة الاستيراد · ${d.available} علامة قابلة للاستيراد</h3><div class="sql-overflow"><table><thead><tr><th>الطالب</th><th>علامة المصدر</th><th>العلامة الحالية</th><th>العلامة المحوّلة</th><th>الإجراء</th></tr></thead><tbody>${d.records.map((r) => `<tr><td>${esc(r.name)}</td><td>${esc(r.sourceScore ?? "لم تعلن نتيجة")}</td><td>${esc(r.existingScore ?? "—")}</td><td>${esc(r.score ?? "—")}</td><td>${r.willImport ? "استيراد" : "إبقاء دون تعديل"}</td></tr>`).join("")}</tbody></table></div>${btn("apply-import", "تأكيد الاستيراد", d.available ? "" : "disabled")}`;
      s.dirty = true;
    }
  }
  async function mount(host, options) {
    for (const s of states) if (s.host === host) states.delete(s);
    const s = {
      ...options,
      host,
      base: `/api/grading/${options.school}/`,
      kind:
        options.role === "admin"
          ? "policies"
          : ["student", "parent"].includes(options.role)
            ? "results"
            : "books",
      offset: 0,
      busy: false,
      dirty: false,
    };
    states.add(s);
    host.onclick = (e) => {
      const b = e.target.closest("[data-gr-action]");
      if (b) {
        e.preventDefault();
        Promise.resolve(busy(s, () => action(s, b))).then(() => {
          if (!b.isConnected && !host.closest("[hidden]") && ["tab", "list", "prev", "next", "new-policy", "edit-policy", "policy", "new-book", "book", "student", "result", "cancel", "import-form"].includes(b.dataset.grAction)) {
            const destination = host.querySelector("[data-gr-body] input:not([type=hidden]):not(:disabled),[data-gr-body] select:not(:disabled),[data-gr-body] textarea:not(:disabled)") || host.querySelector("[data-gr-body] h2,[data-gr-body] h3");
            if (destination) { if (!destination.matches("input,select,textarea")) destination.tabIndex = -1; destination.focus({preventScroll:true}); destination.scrollIntoView?.({block:"center",behavior:"auto"}); }
          }
        });
      }
    };
    host.onsubmit = (e) => {
      const f = e.target.closest("[data-gr-form]");
      if (f) {
        e.preventDefault();
        busy(s, () => save(s, f));
      }
    };
    host.oninput = (e) => {
      if (e.target.closest("form")) s.dirty = true;
      if (e.target.closest('[data-gr-form="import"]')) {
        s.preview = null;
        const n = host.querySelector("[data-gr-preview]");
        if (n) n.textContent = "تغيرت الاختيارات؛ أعد المعاينة.";
      }
    };
    host.onchange = (e) => {
      s.dirty = true;
      syncPolicyForm(s, e.target.name);
      if (e.target.name === "teachingAssignmentId" && s.options?.policies) {
        const el = host.querySelector('[name="policyId"]');
        el.innerHTML =
          '<option value="">اختر السياسة المعتمدة…</option>' +
          s.options.policies
            .filter((x) => x.assignmentId === e.target.value)
            .map((x) => `<option value="${esc(x.id)}">${esc(x.title)} · نسخة ${esc(x.version)}</option>`)
            .join("");
      }
    };
    shell(s, '<p data-gr-loading role="status">جارٍ تحميل العلامات…</p>');
    await busy(s, () => list(s));
  }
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
  window.AwnGrading = {
    mount,
    canLeave: () => live().every((s) => !s.busy && discard(s)),
    commitLeave: () => live().forEach((s) => (s.dirty = false)),
  };
})();
