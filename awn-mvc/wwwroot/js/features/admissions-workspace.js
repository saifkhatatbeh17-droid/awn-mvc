/* Admissions & Visitor Log Workspace - Awn MVC */
(() => {
  const esc = (v) => AwnUtils.escapeHtml(String(v ?? ""));
  const dateStr = (v) => AwnUtils.formatDate(v, { year: "numeric", month: "short", day: "numeric" });
  const dateTimeStr = (v) => AwnUtils.dateTime(v, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

  const appStatusLabels = {
    draft: "مسودة",
    submitted: "مقدم جديد",
    under_review: "قيد الدراسة والمقابلة",
    waitlisted: "قائمة الانتظار",
    accepted: "مقبول مبدئياً",
    rejected: "مرفوض",
    withdrawn: "مسحوب",
    enrolled: "مسجل نهائياً"
  };

  function showFeedback(host, msg, kind = "info") {
    if (window.AwnUI && typeof window.AwnUI.notify === "function") {
      window.AwnUI.notify(host, msg, kind);
    }
  }

  // Re-renders after "load more" without losing what the user has open:
  // the details panel is moved across as it is, and open forms keep their visibility and typed values.
  function rerenderKeeping(host, render, detailsSelector, formSelectors) {
    const details = detailsSelector ? host.querySelector(detailsSelector) : null;
    const saved = formSelectors.map((selector) => {
      const section = host.querySelector(selector);
      return section && {
        selector,
        open: !section.classList.contains("is-hidden"),
        values: [...section.querySelectorAll("input,select,textarea")].map((f) => [f.id || f.name, f.type === "checkbox" ? f.checked : f.value]),
      };
    }).filter(Boolean);
    render();
    if (details) host.querySelector(detailsSelector)?.replaceWith(details);
    for (const { selector, open, values } of saved) {
      const section = host.querySelector(selector);
      if (!section) continue;
      section.classList.toggle("is-hidden", !open);
      for (const [key, value] of values) {
        const field = key && (section.querySelector("#" + CSS.escape(key)) || section.querySelector(`[name="${CSS.escape(key)}"]`));
        if (field) field.type === "checkbox" ? (field.checked = value) : (field.value = value);
      }
    }
  }

  // =========================================================================
  // 1. Mount Admissions (طلبات القبول والتسجيل)
  // =========================================================================
  async function mountAdmissions(host, { school, role }) {
    if (!host) return;
    const base = `/api/admissions/${school}`;
    host.innerHTML = `
      <div class="adm-workspace">
        <div class="adm-card">
          <p role="status" class="adm-msg" data-kind="loading">جارٍ تحميل طلبات القبول والتسجيل…</p>
        </div>
      </div>
    `;

    let options = { schoolYears: [], gradeLevels: [], employees: [], guardians: [], classes: [] };
    const relationshipLabels = { father: "الأب", mother: "الأم", guardian: "وصي قانوني", grandparent: "الجد / الجدة", sibling: "أخ / أخت بالغ", other: "صلة أخرى" };
    let applications = [];
    let applicationsCursor = null;
    let activeFilter = "";
    const applicationsUrl = () => `${base}/applications?limit=50${activeFilter ? `&status=${encodeURIComponent(activeFilter)}` : ""}`;

    async function loadData() {
      try {
        const [optRes, appsRes] = await Promise.all([
          AwnHttp.data(`${base}/options`),
          AwnHttp.data(applicationsUrl())
        ]);
        options = optRes;
        applications = appsRes.records || [];
        applicationsCursor = appsRes.nextCursor || null;
      } catch (err) {
        host.innerHTML = `
          <div class="adm-workspace">
            <div class="adm-card">
              <p class="adm-msg" data-kind="error" role="alert">تعذر تحميل بيانات القبول: ${esc(err.message)}</p>
            </div>
          </div>
        `;
        return;
      }
      renderShell();
    }

    function renderShell() {
      const canManage = role === "admin";

      host.innerHTML = `
        <div class="adm-workspace">
          <div class="adm-card">
            <div class="adm-header-row">
              <div class="adm-title-col">
                <h2 class="adm-title">إدارة القبول والتسجيل للطلبة الجدد</h2>
                <p class="adm-subtitle">استقبال طلبات الالتحاق، ودراسة ملفات الطلاب، وإصدار قرارات القبول والمقابلات وتوثيق الأسباب.</p>
              </div>
              <div class="adm-actions-row">
                <label for="adm-filter-status" class="sr-only">تصفية طلبات القبول بحسب الحالة</label>
                <select id="adm-filter-status" class="adm-select" data-filter-status>
                  <option value="" ${activeFilter === "" ? "selected" : ""}>جميع الحالات</option>
                  <option value="submitted" ${activeFilter === "submitted" ? "selected" : ""}>الطلبات المقدمة حديثاً</option>
                  <option value="under_review" ${activeFilter === "under_review" ? "selected" : ""}>قيد الدراسة والمقابلة</option>
                  <option value="waitlisted" ${activeFilter === "waitlisted" ? "selected" : ""}>قائمة الانتظار</option>
                  <option value="accepted" ${activeFilter === "accepted" ? "selected" : ""}>المقبولون مبدئياً</option>
                  <option value="rejected" ${activeFilter === "rejected" ? "selected" : ""}>المرفوضون</option>
                  <option value="enrolled" ${activeFilter === "enrolled" ? "selected" : ""}>المسجلون نهائياً</option>
                </select>
                ${canManage ? `<button type="button" class="awn-btn awn-btn--primary" data-action-toggle-create>+ تقديم طلب قبول جديد</button>` : ""}
              </div>
            </div>
          </div>

          ${canManage ? `
            <div class="adm-card adm-create-section is-hidden" data-create-section>
              <h3>تقديم طلب تسجيل وقبول لطالب جديد</h3>
              <form class="adm-form" data-form-create-app>
                <div class="adm-form-grid">
                  <div class="adm-field">
                    <label for="app-number-input">رقم الطلب الرسمي <span aria-hidden="true">*</span></label>
                    <input id="app-number-input" type="text" name="applicationNumber" required placeholder="مثال: APP-2026-001" class="adm-control">
                  </div>
                  <div class="adm-field">
                    <label for="app-year-select">العام الدراسي المطلوب <span aria-hidden="true">*</span></label>
                    <select id="app-year-select" name="schoolYearId" required class="adm-control">
                      ${options.schoolYears.map(y => `<option value="${esc(y.id)}">${esc(y.name)}</option>`).join("")}
                    </select>
                  </div>
                  <div class="adm-field">
                    <label for="app-grade-select">المرحلة / الصف المرغوب <span aria-hidden="true">*</span></label>
                    <select id="app-grade-select" name="desiredGradeLevelId" required class="adm-control">
                      ${options.gradeLevels.map(g => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join("")}
                    </select>
                  </div>
                  <div class="adm-field">
                    <label for="app-status-select">حالة الطلب الأولية</label>
                    <select id="app-status-select" name="initialStatus" class="adm-control">
                      <option value="submitted">مقدم ومكتمل البيانات</option>
                      <option value="draft">مسودة</option>
                    </select>
                  </div>
                </div>

                <div class="adm-section-divider">
                  <h4 class="adm-section-title">بيانات الطالب المتقدم</h4>
                  <div class="adm-form-grid">
                    <div class="adm-field">
                      <label for="app-given-name">الاسم الأول للطالب <span aria-hidden="true">*</span></label>
                      <input id="app-given-name" type="text" name="givenName" required placeholder="مثال: يوسف" class="adm-control">
                    </div>
                    <div class="adm-field">
                      <label for="app-middle-name">اسم الأب / الجد</label>
                      <input id="app-middle-name" type="text" name="middleName" placeholder="مثال: أحمد" class="adm-control">
                    </div>
                    <div class="adm-field">
                      <label for="app-family-name">اسم العائلة <span aria-hidden="true">*</span></label>
                      <input id="app-family-name" type="text" name="familyName" required placeholder="مثال: الخطيب" class="adm-control">
                    </div>
                    <div class="adm-field">
                      <label for="app-dob">تاريخ الميلاد</label>
                      <input id="app-dob" type="date" name="dateOfBirth" class="adm-control">
                    </div>
                  </div>
                </div>

                <div class="adm-section-divider" data-guardian-section>
                  <h4 class="adm-section-title">ولي أمر الطالب</h4>
                  <p class="adm-subtitle">يُربط ولي الأمر بالطالب عند تسجيله، ويمكن فتح حساب دخول له من الخطوة نفسها.</p>
                  <div class="adm-form-grid">
                    <div class="adm-field">
                      <label for="app-guardian-mode">ولي الأمر</label>
                      <select id="app-guardian-mode" name="guardianMode" class="adm-control" data-guardian-mode>
                        <option value="new">ولي أمر جديد على المدرسة</option>
                        ${(options.guardians || []).length ? '<option value="existing">ولي أمر مسجّل (لأخ أو أخت في المدرسة)</option>' : ""}
                      </select>
                    </div>
                    <div class="adm-field">
                      <label for="app-guardian-relationship">صلته بالطالب <span aria-hidden="true">*</span></label>
                      <select id="app-guardian-relationship" name="guardianRelationship" required class="adm-control">
                        ${Object.entries(relationshipLabels).map(([code, label]) => `<option value="${code}">${label}</option>`).join("")}
                      </select>
                    </div>
                    <div class="adm-field" data-guardian-existing hidden>
                      <label for="app-guardian-existing">ولي الأمر المسجّل <span aria-hidden="true">*</span></label>
                      <select id="app-guardian-existing" name="existingGuardianId" class="adm-control">
                        <option value="">اختر ولي الأمر</option>
                        ${(options.guardians || []).map(g => `<option value="${esc(g.id)}">${esc(g.name)}${g.phone ? " · " + esc(g.phone) : ""}</option>`).join("")}
                      </select>
                    </div>
                    <div class="adm-field" data-guardian-new>
                      <label for="app-guardian-given">الاسم الأول لولي الأمر <span aria-hidden="true">*</span></label>
                      <input id="app-guardian-given" type="text" name="guardianGivenName" required class="adm-control">
                    </div>
                    <div class="adm-field" data-guardian-new>
                      <label for="app-guardian-family">اسم عائلة ولي الأمر <span aria-hidden="true">*</span></label>
                      <input id="app-guardian-family" type="text" name="guardianFamilyName" required class="adm-control">
                    </div>
                    <div class="adm-field" data-guardian-new>
                      <label for="app-phone">هاتف ولي الأمر <span aria-hidden="true">*</span></label>
                      <input id="app-phone" type="tel" name="primaryPhone" required placeholder="079XXXXXXX" class="adm-control" dir="ltr">
                    </div>
                    <div class="adm-field" data-guardian-new>
                      <label for="app-email">بريد ولي الأمر</label>
                      <input id="app-email" type="email" name="primaryEmail" placeholder="guardian@example.com" class="adm-control" dir="ltr">
                    </div>
                  </div>
                </div>

                <div class="adm-btn-group">
                  <button type="submit" class="awn-btn awn-btn--primary" data-submit-btn>حفظ وإرسال الطلب</button>
                  <button type="button" class="awn-btn awn-btn--secondary" data-action-cancel-create>إلغاء</button>
                </div>
                <p data-create-status role="status" class="adm-msg"></p>
              </form>
            </div>
          ` : ""}

          <div class="adm-card">
            <h3>طلبات القبول المسجلة</h3>
            ${applications.length === 0 ? `
              <p class="adm-subtitle">لا توجد طلبات قبول مطابقة للتصفية المحددة.</p>
            ` : `
              <div class="adm-table-wrap">
                <table class="adm-table">
                  <caption class="sr-only">قائمة طلبات القبول والتسجيل المسجلة</caption>
                  <thead>
                    <tr>
                      <th scope="col">رقم الطلب</th>
                      <th scope="col">اسم الطالب المتقدم</th>
                      <th scope="col">العام الدراسي</th>
                      <th scope="col">الصف المرغوب</th>
                      <th scope="col">تاريخ التقديم</th>
                      <th scope="col">الحالة الحالية</th>
                      <th scope="col">الإجراءات</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${applications.map(app => `
                      <tr>
                        <td><strong><span class="adm-ltr-code">${esc(app.applicationNumber)}</span></strong></td>
                        <td>${esc(app.applicantName)}</td>
                        <td>${esc(app.schoolYearName)}</td>
                        <td>${esc(app.gradeLevelName)}</td>
                        <td><span class="adm-ltr-code">${dateTimeStr(app.submittedAt)}</span></td>
                        <td><span class="status-pill status-${esc(app.status)}">${esc(appStatusLabels[app.status] || app.status)}</span></td>
                        <td>
                          <button type="button" class="adm-action-btn" data-action-view="${esc(app.id)}">عرض الملف والقرارات</button>
                        </td>
                      </tr>
                    `).join("")}
                  </tbody>
                </table>
              </div>
            `}
            ${applicationsCursor ? '<button type="button" class="awn-btn awn-btn--secondary adm-load-more" data-more-applications>عرض المزيد من الطلبات</button>' : ""}
          </div>

          <div data-app-details-host></div>
        </div>
      `;

      // Event Listeners
      const guardianMode = host.querySelector("[data-guardian-mode]");
      const syncGuardianMode = () => {
        const existing = guardianMode?.value === "existing";
        host.querySelectorAll("[data-guardian-new]").forEach((el) => { el.hidden = existing; el.querySelectorAll("input").forEach((i) => { i.required = !existing && i.name !== "primaryEmail"; }); });
        host.querySelectorAll("[data-guardian-existing]").forEach((el) => { el.hidden = !existing; el.querySelector("select").required = existing; });
      };
      guardianMode?.addEventListener("change", syncGuardianMode);
      syncGuardianMode();
      host.querySelector("[data-more-applications]")?.addEventListener("click", async (event) => {
        const button = event.currentTarget, cursor = applicationsCursor, filter = activeFilter;
        button.disabled = true;
        try {
          const next = await AwnHttp.data(`${applicationsUrl()}&cursor=${encodeURIComponent(cursor)}`);
          if (cursor !== applicationsCursor || filter !== activeFilter) return;
          applications = [...applications, ...(next.records || [])];
          applicationsCursor = next.nextCursor || null;
          rerenderKeeping(host, renderShell, "[data-app-details-host]", ["[data-create-section]"]);
        } catch (err) {
          button.disabled = false;
          showFeedback(host, "تعذر تحميل المزيد: " + err.message, "error");
        }
      });
      const filterSel = host.querySelector("[data-filter-status]");
      if (filterSel) {
        filterSel.addEventListener("change", () => {
          activeFilter = filterSel.value;
          loadData();
        });
      }

      if (canManage) {
        const toggleBtn = host.querySelector("[data-action-toggle-create]");
        const createSec = host.querySelector("[data-create-section]");
        const cancelBtn = host.querySelector("[data-action-cancel-create]");
        const form = host.querySelector("[data-form-create-app]");

        if (toggleBtn && createSec) {
          toggleBtn.addEventListener("click", () => {
            createSec.classList.toggle("is-hidden");
          });
        }
        if (cancelBtn && createSec) {
          cancelBtn.addEventListener("click", () => {
            createSec.classList.add("is-hidden");
          });
        }
        if (form) {
          form.addEventListener("submit", async (e) => {
            e.preventDefault();
            const statusMsg = form.querySelector("[data-create-status]");
            const submitBtn = form.querySelector("[data-submit-btn]");
            if (submitBtn) {
              submitBtn.disabled = true;
              submitBtn.setAttribute("aria-busy", "true");
            }
            statusMsg.textContent = "جارٍ حفظ الطلب…";
            statusMsg.dataset.kind = "loading";

            const fd = new FormData(form);
            const payload = {
              applicationNumber: fd.get("applicationNumber").trim(),
              schoolYearId: fd.get("schoolYearId"),
              desiredGradeLevelId: fd.get("desiredGradeLevelId"),
              initialStatus: fd.get("initialStatus"),
              existingPersonId: null,
              newApplicant: {
                givenName: fd.get("givenName").trim(),
                middleName: fd.get("middleName")?.trim() || null,
                familyName: fd.get("familyName").trim(),
                dateOfBirth: fd.get("dateOfBirth") || null,
                primaryPhone: null,
                primaryEmail: null
              },
              guardian: fd.get("guardianMode") === "existing"
                ? { existingGuardianId: fd.get("existingGuardianId"), newGuardian: null, relationship: fd.get("guardianRelationship") }
                : {
                    existingGuardianId: null,
                    relationship: fd.get("guardianRelationship"),
                    newGuardian: {
                      givenName: fd.get("guardianGivenName").trim(),
                      middleName: null,
                      familyName: fd.get("guardianFamilyName").trim(),
                      dateOfBirth: null,
                      primaryPhone: fd.get("primaryPhone")?.trim() || null,
                      primaryEmail: fd.get("primaryEmail")?.trim() || null
                    }
                  }
            };

            try {
              await AwnHttp.data(`${base}/applications`, {
                method: "POST",
                body: JSON.stringify(payload)
              });
              if (window.AwnUnsavedDrafts) window.AwnUnsavedDrafts.markClean(form);
              statusMsg.textContent = "تم تسجيل طلب القبول بنجاح!";
              statusMsg.dataset.kind = "success";
              showFeedback(host, statusMsg.textContent, "success");
              setTimeout(() => loadData(), 700);
            } catch (err) {
              statusMsg.textContent = "فشل تسجيل الطلب: " + err.message;
              statusMsg.dataset.kind = "error";
            } finally {
              if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.removeAttribute("aria-busy");
              }
            }
          });
        }
      }

      host.querySelectorAll("[data-action-view]").forEach(btn => {
        btn.addEventListener("click", async () => {
          const id = btn.dataset.actionView;
          await loadAppDetails(id);
        });
      });
    }

    async function loadAppDetails(id) {
      const detailsHost = host.querySelector("[data-app-details-host]");
      if (!detailsHost) return;
      detailsHost.innerHTML = `
        <div class="adm-card adm-details-card">
          <p role="status" class="adm-msg" data-kind="loading">جارٍ تحميل تفاصيل الطلب…</p>
        </div>
      `;

      try {
        const d = await AwnHttp.data(`${base}/applications/${id}`);
        const app = d.application;
        const decisions = d.decisions || [];
        const canManage = role === "admin";
        const canDecide = canManage && !["enrolled", "withdrawn"].includes(app.status);
        // Accepted applicants are enrolled from here: same child record, no second data entry.
        const canEnroll = canManage && app.status === "accepted";
        const classes = (options.classes || []).filter((c) => c.yearId === app.schoolYearId);
        const sortedClasses = [...classes.filter((c) => c.gradeId === app.desiredGradeLevelId), ...classes.filter((c) => c.gradeId !== app.desiredGradeLevelId)];
        const today = new Date().toISOString().slice(0, 10);

        detailsHost.innerHTML = `
          <div class="adm-card adm-details-card">
            <div class="adm-header-row">
              <div>
                <h3 class="adm-title">ملف طلب القبول #<span class="adm-ltr-code">${esc(app.applicationNumber)}</span> — الطالب: ${esc(app.applicantName)}</h3>
                <p class="adm-subtitle">العام الدراسي: ${esc(app.schoolYearName)} | الصف المطلوب: ${esc(app.gradeLevelName)} | الحالة: <span class="status-pill status-${esc(app.status)}">${esc(appStatusLabels[app.status] || app.status)}</span></p>
              </div>
              <button type="button" class="awn-btn awn-btn--secondary" data-action-close-details>إغلاق</button>
            </div>

            <div class="adm-info-grid">
              <div><span class="adm-info-label">رقم هاتف التواصل:</span><div><strong><span class="adm-ltr-code">${esc(app.phone || "—")}</span></strong></div></div>
              <div><span class="adm-info-label">البريد الإلكتروني:</span><div><strong>${esc(app.email || "—")}</strong></div></div>
              <div><span class="adm-info-label">تاريخ الميلاد:</span><div><strong><span class="adm-ltr-code">${dateStr(app.dateOfBirth)}</span></strong></div></div>
              <div><span class="adm-info-label">تاريخ التقديم:</span><div><strong><span class="adm-ltr-code">${dateTimeStr(app.submittedAt)}</span></strong></div></div>
              <div><span class="adm-info-label">ولي الأمر:</span><div><strong>${app.hasGuardian ? esc(app.guardianName) + " (" + esc(relationshipLabels[app.guardianRelationship] || app.guardianRelationship) + ")" : "غير مسجّل في الطلب"}</strong></div></div>
              <div><span class="adm-info-label">هاتف ولي الأمر:</span><div><strong><span class="adm-ltr-code">${esc(app.guardianPhone || "—")}</span></strong>${app.hasGuardian ? (app.guardianHasAccount ? " · له حساب دخول" : " · بلا حساب دخول") : ""}</div></div>
            </div>

            ${canDecide ? `
              <div class="adm-decision-box">
                <h4>تسجيل قرار لجنة القبول</h4>
                <form class="adm-form" data-form-decision>
                  <div class="adm-decision-form-grid">
                    <div class="adm-field">
                      <label for="decision-select">القرار <span aria-hidden="true">*</span></label>
                      <select id="decision-select" name="decision" required class="adm-control">
                        <option value="under_review">قيد الدراسة والمقابلة (Under Review)</option>
                        <option value="accepted">قبول مبدئي للطالب (Accepted)</option>
                        <option value="waitlisted">إدراج في قائمة الانتظار (Waitlisted)</option>
                        <option value="rejected">رفض الطلب (Rejected)</option>
                        <option value="withdrawn">سحب الطلب بطلب ولي الأمر (Withdrawn)</option>
                      </select>
                    </div>
                    <div class="adm-field">
                      <label for="decision-reason-input">السبب والملاحظات (إلزامي في حال الرفض أو الانتظار)</label>
                      <input id="decision-reason-input" type="text" name="reason" placeholder="أسباب القرار، نتائج المقابلة، ملاحظات اللجنة…" class="adm-control">
                    </div>
                  </div>
                  <div class="adm-btn-group">
                    <button type="submit" class="awn-btn awn-btn--primary" data-decision-submit>تثبيت القرار</button>
                  </div>
                  <p data-decision-status role="status" class="adm-msg"></p>
                </form>
              </div>
            ` : ""}

            ${canEnroll ? `
              <div class="adm-decision-box" data-enroll-box>
                <h4>تسجيل الطالب في المدرسة</h4>
                <p class="adm-subtitle">يُنشأ ملف الطالب من بيانات هذا الطلب نفسها، ويُسكَّن في الشعبة المختارة، ويصبح الطلب «مسجل نهائياً».</p>
                <form class="adm-form" data-form-enroll>
                  <div class="adm-decision-form-grid">
                    <div class="adm-field">
                      <label for="enroll-number">رقم الطالب في المدرسة <span aria-hidden="true">*</span></label>
                      <input id="enroll-number" name="studentNumber" required maxlength="50" class="adm-control" dir="ltr" placeholder="S-1003">
                    </div>
                    <div class="adm-field">
                      <label for="enroll-class">الشعبة <span aria-hidden="true">*</span></label>
                      <select id="enroll-class" name="classId" required class="adm-control">
                        <option value="">اختر الشعبة</option>
                        ${sortedClasses.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}${c.gradeId === app.desiredGradeLevelId ? "" : " (صف آخر)"} · ${esc(c.enrolled)}${c.capacity ? " / " + esc(c.capacity) : ""} طالب</option>`).join("")}
                      </select>
                    </div>
                    <div class="adm-field">
                      <label for="enroll-start">تاريخ بدء الدراسة <span aria-hidden="true">*</span></label>
                      <input id="enroll-start" type="date" name="startDate" required value="${today}" class="adm-control">
                    </div>
                  </div>
                  ${app.hasGuardian ? `<p class="adm-subtitle">سيُربط ${esc(app.guardianName)} بالطالب ولياً للأمر.</p>${app.guardianHasAccount ? "" : `
                    <div class="adm-decision-form-grid">
                      <div class="adm-field">
                        <label for="enroll-guardian-username">اسم دخول ولي الأمر</label>
                        <input id="enroll-guardian-username" name="guardianUsername" maxlength="50" class="adm-control" dir="ltr" placeholder="parent.username">
                        <small>اتركه فارغاً لربط ولي الأمر دون حساب الآن.</small>
                      </div>
                    </div>`}` : '<p class="adm-subtitle">لا يوجد ولي أمر في هذا الطلب؛ اربطه بعد التسجيل من «ربط الطلاب بأولياء الأمور».</p>'}
                  ${classes.length ? "" : '<p class="adm-msg" data-kind="error">لا توجد شعب نشطة في السنة الدراسية المطلوبة. أنشئ شعبة من تهيئة السنة الدراسية أولاً.</p>'}
                  <div class="adm-btn-group">
                    <button type="submit" class="awn-btn awn-btn--primary" data-enroll-submit ${classes.length ? "" : "disabled"}>تسجيل الطالب وتسكينه</button>
                  </div>
                  <p data-enroll-status role="status" class="adm-msg"></p>
                </form>
              </div>
            ` : ""}

            <h4>سجل القرارات والإجراءات التاريخية</h4>
            ${decisions.length === 0 ? `
              <p class="adm-subtitle">لم يتم تسجيل أي قرار رسمي على هذا الطلب بعد.</p>
            ` : `
              <div class="decision-timeline">
                ${decisions.map(dec => `
                  <div class="decision-item">
                    <div class="decision-item-header">
                      <span>القرار: <strong class="status-pill status-${esc(dec.decision)}">${esc(appStatusLabels[dec.decision] || dec.decision)}</strong></span>
                      <span>بواسطة: <strong>${esc(dec.decidedByName)}</strong> بتاريخ <span class="adm-ltr-code">${dateTimeStr(dec.occurredAt)}</span></span>
                    </div>
                    ${dec.reason ? `<div class="decision-reason-box">${esc(dec.reason)}</div>` : ""}
                  </div>
                `).join("")}
              </div>
            `}
          </div>
        `;

        detailsHost.querySelector("[data-action-close-details]").addEventListener("click", () => {
          detailsHost.innerHTML = "";
        });

        const enrollForm = detailsHost.querySelector("[data-form-enroll]");
        if (enrollForm) {
          enrollForm.addEventListener("submit", async (e) => {
            e.preventDefault();
            const statusMsg = enrollForm.querySelector("[data-enroll-status]");
            const submitBtn = enrollForm.querySelector("[data-enroll-submit]");
            submitBtn.disabled = true;
            submitBtn.setAttribute("aria-busy", "true");
            statusMsg.textContent = "جارٍ تسجيل الطالب…";
            statusMsg.dataset.kind = "loading";
            const fd = new FormData(enrollForm);
            try {
              const result = await AwnHttp.data(`${base}/applications/${id}/enroll`, {
                method: "POST",
                body: JSON.stringify({ studentNumber: fd.get("studentNumber")?.trim() || null, classId: fd.get("classId"), startDate: fd.get("startDate"), guardianUsername: fd.get("guardianUsername")?.trim() || null })
              });
              if (window.AwnUnsavedDrafts) window.AwnUnsavedDrafts.markClean(enrollForm);
              statusMsg.textContent = result?.createdProfile === false
                ? "سُجّل الطالب على ملفه الموجود في المدرسة وسُكّن في الشعبة."
                : "أُنشئ ملف الطالب وسُكّن في الشعبة. الطلب الآن «مسجل نهائياً».";
              statusMsg.dataset.kind = "success";
              showFeedback(host, statusMsg.textContent, "success");
              const issued = result?.guardian?.temporaryPassword;
              if (issued) {
                // The temporary password is shown once, here, and must be changed at first sign-in.
                enrollForm.closest("[data-enroll-box]").innerHTML = `<h4>تم تسجيل الطالب وفتح حساب ولي الأمر</h4>
                  <p class="adm-subtitle">سلّم بيانات الدخول لولي الأمر بشكل آمن. تظهر كلمة المرور هذه المرة فقط، ويُطلب منه تغييرها عند أول دخول.</p>
                  <p>اسم الدخول: <strong class="adm-ltr-code">${esc(result.guardian.username)}</strong></p>
                  <p>كلمة المرور المؤقتة: <strong class="adm-ltr-code" data-guardian-temp>${esc(issued)}</strong></p>
                  <button type="button" class="awn-btn awn-btn--secondary" data-enroll-done>تم، تحديث الملف</button>`;
                detailsHost.querySelector("[data-enroll-done]").addEventListener("click", async () => { await loadData(); await loadAppDetails(id); });
              } else {
                setTimeout(async () => { await loadData(); await loadAppDetails(id); }, 900);
              }
            } catch (err) {
              statusMsg.textContent = "تعذر تسجيل الطالب: " + err.message;
              statusMsg.dataset.kind = "error";
              submitBtn.disabled = false;
              submitBtn.removeAttribute("aria-busy");
            }
          });
        }

        const decForm = detailsHost.querySelector("[data-form-decision]");
        if (decForm) {
          decForm.addEventListener("submit", async (e) => {
            e.preventDefault();
            const statusMsg = decForm.querySelector("[data-decision-status]");
            const submitBtn = decForm.querySelector("[data-decision-submit]");
            if (submitBtn) {
              submitBtn.disabled = true;
              submitBtn.setAttribute("aria-busy", "true");
            }
            statusMsg.textContent = "جارٍ حفظ القرار…";
            statusMsg.dataset.kind = "loading";

            const fd = new FormData(decForm);
            const payload = {
              decision: fd.get("decision"),
              reason: fd.get("reason")?.trim() || null
            };

            try {
              await AwnHttp.data(`${base}/applications/${id}/decision`, {
                method: "POST",
                body: JSON.stringify(payload)
              });
              if (window.AwnUnsavedDrafts) window.AwnUnsavedDrafts.markClean(decForm);
              statusMsg.textContent = "تم تثبيت القرار بنجاح!";
              statusMsg.dataset.kind = "success";
              showFeedback(host, statusMsg.textContent, "success");
              setTimeout(async () => {
                await loadData();
                await loadAppDetails(id);
              }, 700);
            } catch (err) {
              statusMsg.textContent = "فشل تثبيت القرار: " + err.message;
              statusMsg.dataset.kind = "error";
            } finally {
              if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.removeAttribute("aria-busy");
              }
            }
          });
        }

        detailsHost.scrollIntoView({ behavior: (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) ? "auto" : "smooth" });
      } catch (err) {
        detailsHost.innerHTML = `
          <div class="adm-card adm-details-card">
            <p class="adm-msg" data-kind="error" role="alert">تعذر عرض تفاصيل الطلب: ${esc(err.message)}</p>
          </div>
        `;
      }
    }

    await loadData();
  }

  // =========================================================================
  // 2. Mount Visitor Log (سجل زوار المدرسة والاستقبال)
  // =========================================================================
  async function mountVisitors(host, { school, role }) {
    if (!host) return;
    const base = `/api/admissions/${school}`;
    host.innerHTML = `
      <div class="adm-workspace">
        <div class="adm-card">
          <p role="status" class="adm-msg" data-kind="loading">جارٍ تحميل سجل الزوار…</p>
        </div>
      </div>
    `;

    let options = { employees: [] };
    let visitors = [];
    let visitorsCursor = null;

    async function loadData() {
      try {
        const [optRes, visRes] = await Promise.all([
          AwnHttp.data(`${base}/options`),
          AwnHttp.data(`${base}/visitors?limit=50`)
        ]);
        options = optRes;
        visitors = visRes.records || [];
        visitorsCursor = visRes.nextCursor || null;
      } catch (err) {
        host.innerHTML = `
          <div class="adm-workspace">
            <div class="adm-card">
              <p class="adm-msg" data-kind="error" role="alert">تعذر تحميل سجل الزوار: ${esc(err.message)}</p>
            </div>
          </div>
        `;
        return;
      }
      render();
    }

    function render() {
      const canManage = role === "admin";

      host.innerHTML = `
        <div class="adm-workspace">
          <div class="adm-card">
            <div class="adm-header-row">
              <div class="adm-title-col">
                <h2 class="adm-title">سجل زوار المدرسة والاستقبال</h2>
                <p class="adm-subtitle">توثيق حركات دخول وخروج الزوار وأولياء الأمور والمندوبين وربطهم بالموظف المضيف.</p>
              </div>
              <div>
                ${canManage ? `<button type="button" class="awn-btn awn-btn--primary" data-action-toggle-vis>+ تسجيل دخول زائر جديد</button>` : ""}
              </div>
            </div>
          </div>

          ${canManage ? `
            <div class="adm-card adm-create-section is-hidden" data-create-vis-card>
              <h3>تسجيل حركة دخول زائر جديد</h3>
              <form class="adm-form" data-form-log-visitor>
                <div class="adm-form-grid">
                  <div class="adm-field">
                    <label for="vis-name-input">اسم الزائر الكامل <span aria-hidden="true">*</span></label>
                    <input id="vis-name-input" type="text" name="visitorName" required placeholder="الاسم الثلاثي أو الرباعي للزائر" class="adm-control">
                  </div>
                  <div class="adm-field">
                    <label for="vis-host-select">الموظف المضيف (المراد مقابلته) <span aria-hidden="true">*</span></label>
                    <select id="vis-host-select" name="hostEmployeeId" required class="adm-control">
                      <option value="">اختر الموظف / المعلم المضيف…</option>
                      ${options.employees.map(e => `<option value="${esc(e.id)}">${esc(e.name)} (${esc(e.code)})</option>`).join("")}
                    </select>
                  </div>
                </div>
                <div class="adm-field">
                  <label for="vis-purpose-input">سبب الزيارة <span aria-hidden="true">*</span></label>
                  <input id="vis-purpose-input" type="text" name="purpose" required placeholder="مثال: مراجعة بخصوص تسجيل طالب، مقابلة معلم الرياضيات، إلخ…" class="adm-control">
                </div>
                <div class="adm-btn-group">
                  <button type="submit" class="awn-btn awn-btn--primary" data-vis-submit>توثيق الدخول الآن</button>
                  <button type="button" class="awn-btn awn-btn--secondary" data-action-cancel-vis>إلغاء</button>
                </div>
                <p data-vis-status role="status" class="adm-msg"></p>
              </form>
            </div>
          ` : ""}

          <div class="adm-card">
            <h3>سجل حركة الزوار اليوم</h3>
            ${visitors.length === 0 ? `
              <p class="adm-subtitle">لا توجد حركات زيارة مسجلة حالياً.</p>
            ` : `
              <div class="adm-table-wrap">
                <table class="adm-table">
                  <caption class="sr-only">سجل حركات دخول وخروج زوار المدرسة اليوم</caption>
                  <thead>
                    <tr>
                      <th scope="col">اسم الزائر</th>
                      <th scope="col">سبب الزيارة</th>
                      <th scope="col">الموظف المضيف</th>
                      <th scope="col">وقت الوصول</th>
                      <th scope="col">وقت المغادرة</th>
                      <th scope="col">المسؤول عن التسجيل</th>
                      <th scope="col">الإجراء</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${visitors.map(v => `
                      <tr>
                        <td><strong>${esc(v.visitorName)}</strong></td>
                        <td>${esc(v.purpose)}</td>
                        <td>${esc(v.hostEmployeeName)}</td>
                        <td><span class="adm-ltr-code">${dateTimeStr(v.arrivedAt)}</span></td>
                        <td>${v.departedAt ? `<span class="adm-ltr-code">${dateTimeStr(v.departedAt)}</span>` : `<span class="status-pill status-active">متواجد حالياً في المدرسة</span>`}</td>
                        <td>${esc(v.recordedByName)}</td>
                        <td>
                          ${canManage && !v.departedAt ? `
                            <button type="button" class="adm-action-btn adm-depart-btn" data-action-depart="${esc(v.id)}">تسجيل المغادرة الآن</button>
                          ` : v.departedAt ? `<span class="adm-departed-tag">✓ غادر</span>` : ""}
                        </td>
                      </tr>
                    `).join("")}
                  </tbody>
                </table>
              </div>
            `}
            ${visitorsCursor ? '<button type="button" class="awn-btn awn-btn--secondary adm-load-more" data-more-visitors>عرض المزيد من الزيارات</button>' : ""}
          </div>
        </div>
      `;

      host.querySelector("[data-more-visitors]")?.addEventListener("click", async (event) => {
        const button = event.currentTarget, cursor = visitorsCursor;
        button.disabled = true;
        try {
          const next = await AwnHttp.data(`${base}/visitors?limit=50&cursor=${encodeURIComponent(cursor)}`);
          if (cursor !== visitorsCursor) return;
          visitors = [...visitors, ...(next.records || [])];
          visitorsCursor = next.nextCursor || null;
          rerenderKeeping(host, render, null, ["[data-create-vis-card]"]);
        } catch (err) {
          button.disabled = false;
          showFeedback(host, "تعذر تحميل المزيد: " + err.message, "error");
        }
      });

      if (canManage) {
        const toggleBtn = host.querySelector("[data-action-toggle-vis]");
        const visCard = host.querySelector("[data-create-vis-card]");
        const cancelBtn = host.querySelector("[data-action-cancel-vis]");
        const form = host.querySelector("[data-form-log-visitor]");

        if (toggleBtn && visCard) {
          toggleBtn.addEventListener("click", () => {
            visCard.classList.toggle("is-hidden");
          });
        }
        if (cancelBtn && visCard) {
          cancelBtn.addEventListener("click", () => {
            visCard.classList.add("is-hidden");
          });
        }
        if (form) {
          form.addEventListener("submit", async (e) => {
            e.preventDefault();
            const statusEl = form.querySelector("[data-vis-status]");
            const submitBtn = form.querySelector("[data-vis-submit]");
            if (submitBtn) {
              submitBtn.disabled = true;
              submitBtn.setAttribute("aria-busy", "true");
            }
            statusEl.textContent = "جارٍ تسجيل الزيارة…";
            statusEl.dataset.kind = "loading";

            const fd = new FormData(form);
            const payload = {
              visitorName: fd.get("visitorName").trim(),
              purpose: fd.get("purpose").trim(),
              hostEmployeeId: fd.get("hostEmployeeId")
            };

            try {
              await AwnHttp.data(`${base}/visitors`, {
                method: "POST",
                body: JSON.stringify(payload)
              });
              if (window.AwnUnsavedDrafts) window.AwnUnsavedDrafts.markClean(form);
              statusEl.textContent = "تم تسجيل دخول الزائر بنجاح!";
              statusEl.dataset.kind = "success";
              showFeedback(host, statusEl.textContent, "success");
              setTimeout(() => loadData(), 700);
            } catch (err) {
              statusEl.textContent = "فشل تسجيل الزيارة: " + err.message;
              statusEl.dataset.kind = "error";
            } finally {
              if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.removeAttribute("aria-busy");
              }
            }
          });
        }

        host.querySelectorAll("[data-action-depart]").forEach(btn => {
          btn.addEventListener("click", async () => {
            const id = btn.dataset.actionDepart;
            btn.disabled = true;
            btn.setAttribute("aria-busy", "true");
            const origText = btn.textContent;
            btn.textContent = "جارٍ التوثيق…";
            try {
              await AwnHttp.data(`${base}/visitors/${id}/departure`, {
                method: "POST",
                body: JSON.stringify({})
              });
              showFeedback(host, "تم توثيق مغادرة الزائر بنجاح.", "success");
              loadData();
            } catch (err) {
              showFeedback(host, "فشل توثيق المغادرة: " + err.message, "error");
              btn.disabled = false;
              btn.removeAttribute("aria-busy");
              btn.textContent = origText;
            }
          });
        });
      }
    }

    await loadData();
  }

  window.AwnAdmissions = Object.freeze({
    mountAdmissions,
    mountVisitors
  });
})();
