// Platform Tenancy & Licensing Workspace - Awn ERP
(function () {
  "use strict";

  const esc = (v) =>
    String(v ?? "").replace(
      /[&<>"']/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
    );

  function badge(status) {
    const map = {
      active: ["نشط ومفعل", "tn-badge-success"],
      suspended: ["معلق مؤقتاً", "tn-badge-warning"],
      closed: ["مغلق", "tn-badge-danger"],
      expired: ["منتهي الصلاحية", "tn-badge-danger"],
      cancelled: ["ملغى", "tn-badge-neutral"]
    };
    const [label, cls] = map[status] || [status, "tn-badge-neutral"];
    return `<span class="tn-badge ${cls}">${esc(label)}</span>`;
  }

  async function mountTenancy(host, ctx) {
    let activeTab = "overview"; // overview, orgs, schools, licenses
    let overviewData = null;
    let orgs = [];
    let schools = [];
    let licenses = [];
    let plans = [];

    function renderShell() {
      host.innerHTML = `
        <div class="tn-workspace">
          <header class="tn-card">
            <h2 class="tn-title">
              <span class="material-symbols-outlined" aria-hidden="true">hub</span>
              إدارة المنصة والمؤسسات والتراخيص
            </h2>
            <p class="tn-subtitle">
              التحكم المركزي في المنظومة التعليمية المتعددة المؤسسات (Multi-Tenancy)، ومتابعة الطاقة الاستيعابية والمدارس والتراخيص.
            </p>
          </header>

          <nav class="tn-tabs" aria-label="أقسام المنصة والمؤسسات والتراخيص">
            <button type="button" class="tn-tab-btn ${activeTab === 'overview' ? 'active' : ''}" data-tn-tab="overview" aria-pressed="${activeTab === 'overview' ? 'true' : 'false'}">
              <span class="material-symbols-outlined" aria-hidden="true">dashboard</span>
              المؤشرات واللوحة التنفيذية
            </button>
            <button type="button" class="tn-tab-btn ${activeTab === 'schools' ? 'active' : ''}" data-tn-tab="schools" aria-pressed="${activeTab === 'schools' ? 'true' : 'false'}">
              <span class="material-symbols-outlined" aria-hidden="true">school</span>
              المدارس والفروع
            </button>
            <button type="button" class="tn-tab-btn ${activeTab === 'orgs' ? 'active' : ''}" data-tn-tab="orgs" aria-pressed="${activeTab === 'orgs' ? 'true' : 'false'}">
              <span class="material-symbols-outlined" aria-hidden="true">domain</span>
              المؤسسات والشركات
            </button>
            <button type="button" class="tn-tab-btn ${activeTab === 'licenses' ? 'active' : ''}" data-tn-tab="licenses" aria-pressed="${activeTab === 'licenses' ? 'true' : 'false'}">
              <span class="material-symbols-outlined" aria-hidden="true">verified_user</span>
              التراخيص والخطط
            </button>
          </nav>

          <div id="tn-feedback" aria-live="polite"></div>
          <div id="tn-tab-content"></div>
        </div>
      `;

      host.querySelectorAll("[data-tn-tab]").forEach((btn) => {
        btn.addEventListener("click", () => {
          if (window.AwnUnsavedDrafts && !window.AwnUnsavedDrafts.confirmLeave(host)) return;
          activeTab = btn.dataset.tnTab;
          host.querySelectorAll("[data-tn-tab]").forEach((b) => {
            b.classList.toggle("active", b === btn);
            b.setAttribute("aria-pressed", b === btn ? "true" : "false");
          });
          loadTab();
        });
      });

      loadTab();
    }

    function showFeedback(msg, isError = false) {
      if (window.AwnUI && typeof window.AwnUI.notify === "function") {
        window.AwnUI.notify(host, msg, isError ? "error" : "success");
        return;
      }
      const el = host.querySelector("#tn-feedback");
      if (!el) return;
      el.innerHTML = `<div class="tn-status-banner ${isError ? 'error' : 'success'}">${esc(msg)}</div>`;
      setTimeout(() => { if (el) el.innerHTML = ""; }, 5000);
    }

    async function loadTab() {
      const container = host.querySelector("#tn-tab-content");
      if (!container) return;
      container.innerHTML = `<div class="tn-card"><p class="tn-empty-state">جارٍ تحميل البيانات…</p></div>`;

      try {
        if (activeTab === "overview") {
          await loadOverviewView(container);
        } else if (activeTab === "schools") {
          await loadSchoolsView(container);
        } else if (activeTab === "orgs") {
          await loadOrgsView(container);
        } else if (activeTab === "licenses") {
          await loadLicensesView(container);
        }
      } catch (err) {
        container.innerHTML = `<div class="tn-card"><p class="tn-val-danger" role="alert">تعذر تحميل البيانات: ${esc(err.message)}</p></div>`;
      }
    }

    // =========================================================================
    // 1. Overview & Metrics
    // =========================================================================
    async function loadOverviewView(container) {
      overviewData = await AwnHttp.data("/api/tenancy/overview");

      container.innerHTML = `
        <div class="tn-metrics-grid">
          <div class="tn-metric-card">
            <div class="tn-metric-icon"><span class="material-symbols-outlined" aria-hidden="true">domain</span></div>
            <div>
              <div class="tn-metric-val"><span class="tn-ltr-code">${esc(overviewData.totalOrgs)}</span></div>
              <div class="tn-metric-label">إجمالي المؤسسات</div>
            </div>
          </div>
          <div class="tn-metric-card">
            <div class="tn-metric-icon"><span class="material-symbols-outlined" aria-hidden="true">school</span></div>
            <div>
              <div class="tn-metric-val"><span class="tn-ltr-code">${esc(overviewData.totalSchools)}</span></div>
              <div class="tn-metric-label">المدارس والفروع</div>
            </div>
          </div>
          <div class="tn-metric-card">
            <div class="tn-metric-icon"><span class="material-symbols-outlined" aria-hidden="true">groups</span></div>
            <div>
              <div class="tn-metric-val"><span class="tn-ltr-code">${esc(overviewData.totalStudents)}</span></div>
              <div class="tn-metric-label">الطلاب المسجلين</div>
            </div>
          </div>
          <div class="tn-metric-card">
            <div class="tn-metric-icon"><span class="material-symbols-outlined" aria-hidden="true">verified</span></div>
            <div>
              <div class="tn-metric-val"><span class="tn-ltr-code">${esc(overviewData.activeLicenses)}</span></div>
              <div class="tn-metric-label">التراخيص النشطة</div>
            </div>
          </div>
        </div>

        <div class="tn-card">
          <h3>الوصول السريع والإجراءات التنفيذية</h3>
          <div class="tn-actions">
            <button type="button" class="tn-btn tn-btn-primary" id="tn-quick-school-btn">
              <span class="material-symbols-outlined" aria-hidden="true">add</span> إضافة مدرسة جديدة
            </button>
            ${overviewData.role === 'admin' ? `
              <button type="button" class="tn-btn tn-btn-secondary" id="tn-quick-org-btn">
                <span class="material-symbols-outlined" aria-hidden="true">domain_add</span> إضافة مؤسسة جديدة
              </button>
              <button type="button" class="tn-btn tn-btn-secondary" id="tn-quick-lic-btn">
                <span class="material-symbols-outlined" aria-hidden="true">card_membership</span> منح ترخيص جديد
              </button>
            ` : ''}
          </div>
        </div>
      `;

      container.querySelector("#tn-quick-school-btn").addEventListener("click", () => {
        activeTab = "schools";
        host.querySelectorAll("[data-tn-tab]").forEach((b) => {
          b.classList.toggle("active", b.dataset.tnTab === "schools");
          b.setAttribute("aria-pressed", b.dataset.tnTab === "schools" ? "true" : "false");
        });
        loadTab();
      });

      const qOrg = container.querySelector("#tn-quick-org-btn");
      if (qOrg) {
        qOrg.addEventListener("click", () => {
          activeTab = "orgs";
          host.querySelectorAll("[data-tn-tab]").forEach((b) => {
            b.classList.toggle("active", b.dataset.tnTab === "orgs");
            b.setAttribute("aria-pressed", b.dataset.tnTab === "orgs" ? "true" : "false");
          });
          loadTab();
        });
      }

      const qLic = container.querySelector("#tn-quick-lic-btn");
      if (qLic) {
        qLic.addEventListener("click", () => {
          activeTab = "licenses";
          host.querySelectorAll("[data-tn-tab]").forEach((b) => {
            b.classList.toggle("active", b.dataset.tnTab === "licenses");
            b.setAttribute("aria-pressed", b.dataset.tnTab === "licenses" ? "true" : "false");
          });
          loadTab();
        });
      }
    }

    // =========================================================================
    // 2. Schools View
    // =========================================================================
    async function loadSchoolsView(container) {
      const res = await AwnHttp.data("/api/tenancy/schools");
      schools = res.records || [];

      container.innerHTML = `
        <div class="tn-card">
          <div class="tn-header-row">
            <h3>المدارس والفروع التابعة</h3>
            <button type="button" class="tn-btn tn-btn-primary" id="tn-new-sch-btn">
              <span class="material-symbols-outlined" aria-hidden="true">add</span> إضافة مدرسة / فرع
            </button>
          </div>

          ${schools.length === 0 ? `
            <p class="tn-empty-state">لا توجد مدارس مسجلة حالياً.</p>
          ` : `
            <div class="tn-table-wrap">
              <table class="tn-table">
                <caption class="sr-only">قائمة المدارس والفروع التابعة</caption>
                <thead>
                  <tr>
                    <th scope="col">رمز المدرسة</th>
                    <th scope="col">اسم المدرسة</th>
                    <th scope="col">المؤسسة التابعة</th>
                    <th scope="col">المنطقة الزمنية</th>
                    <th scope="col">الطلاب</th>
                    <th scope="col">الكادر النشط</th>
                    <th scope="col">الحالة</th>
                  </tr>
                </thead>
                <tbody>
                  ${schools.map((s) => `
                    <tr>
                      <td><strong><span class="tn-ltr-code">${esc(s.code)}</span></strong></td>
                      <td>${esc(s.name)}</td>
                      <td>${esc(s.organizationName)}</td>
                      <td><code><span class="tn-ltr-code">${esc(s.timeZoneId)}</span></code></td>
                      <td><strong><span class="tn-ltr-code">${esc(s.studentsCount)}</span></strong> طالب</td>
                      <td><span class="tn-ltr-code">${esc(s.employeesCount)}</span> موظف</td>
                      <td>${badge(s.status)}</td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
            </div>
          `}
        </div>

        <div id="tn-sch-dialog"></div>
      `;

      const newSchBtn = container.querySelector("#tn-new-sch-btn");
      if (newSchBtn) {
        newSchBtn.addEventListener("click", openNewSchoolDialog);
      }
    }

    async function openNewSchoolDialog() {
      const dialog = host.querySelector("#tn-sch-dialog");
      if (!dialog) return;

      // Fetch organizations for selection
      const orgsRes = await AwnHttp.data("/api/tenancy/organizations?status=active");
      const activeOrgs = orgsRes.records || [];

      if (activeOrgs.length === 0) {
        showFeedback("لا توجد مؤسسة نشطة لإضافة مدرسة تابعة لها. يرجى إضافة مؤسسة أولاً.", true);
        return;
      }

      dialog.innerHTML = `
        <div class="tn-card tn-dialog-card">
          <h4>إضافة مدرسة أو فرع جديد</h4>
          <form id="tn-new-sch-form">
            <div class="tn-form-grid">
              <div class="tn-form-group">
                <label for="sch-org">المؤسسة التابعة *</label>
                <select id="sch-org" class="tn-select" required>
                  ${activeOrgs.map((o) => `<option value="${esc(o.id)}">${esc(o.name)} (${esc(o.code)})</option>`).join("")}
                </select>
              </div>
              <div class="tn-form-group">
                <label for="sch-code">رمز المدرسة *</label>
                <input type="text" id="sch-code" class="tn-input tn-input-uppercase" placeholder="مثال: SCH-AMMAN-01" required />
              </div>
              <div class="tn-form-group">
                <label for="sch-name">اسم المدرسة *</label>
                <input type="text" id="sch-name" class="tn-input" placeholder="مثال: مدرسة عون الدولية - فرع عمان" required />
              </div>
              <div class="tn-form-group">
                <label for="sch-tz">المنطقة الزمنية *</label>
                <select id="sch-tz" class="tn-select" required>
                  <option value="Asia/Amman">Asia/Amman (الأردن)</option>
                  <option value="Asia/Riyadh">Asia/Riyadh (السعودية)</option>
                  <option value="Asia/Dubai">Asia/Dubai (الإمارات)</option>
                  <option value="Africa/Cairo">Africa/Cairo (مصر)</option>
                </select>
              </div>
              <div class="tn-form-group">
                <label for="sch-cult">اللغة الافتراضية</label>
                <select id="sch-cult" class="tn-select">
                  <option value="ar-JO">العربية (الأردن)</option>
                  <option value="ar-SA">العربية (السعودية)</option>
                  <option value="ar-AE">العربية (الإمارات)</option>
                  <option value="en-US">English (US)</option>
                </select>
              </div>
              <div class="tn-form-group">
                <label for="sch-st">الحالة *</label>
                <select id="sch-st" class="tn-select" required>
                  <option value="active">نشط وجاهز للتشغيل</option>
                  <option value="suspended">معلق</option>
                </select>
              </div>
            </div>
            <div class="tn-actions">
              <button type="button" class="tn-btn tn-btn-secondary" id="tn-cancel-sch-btn">إلغاء</button>
              <button type="submit" class="tn-btn tn-btn-primary" data-sch-submit>حفظ المدرسة والتحقق من الترخيص</button>
            </div>
          </form>
        </div>
      `;

      dialog.querySelector("#tn-cancel-sch-btn").addEventListener("click", () => {
        dialog.innerHTML = "";
      });

      const schForm = dialog.querySelector("#tn-new-sch-form");
      schForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const submitBtn = schForm.querySelector("[data-sch-submit]");
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.setAttribute("aria-busy", "true");
        }

        const payload = {
          organizationId: dialog.querySelector("#sch-org").value,
          code: dialog.querySelector("#sch-code").value.trim(),
          name: dialog.querySelector("#sch-name").value.trim(),
          timeZoneId: dialog.querySelector("#sch-tz").value,
          defaultCulture: dialog.querySelector("#sch-cult").value,
          status: dialog.querySelector("#sch-st").value
        };

        try {
          const created = await AwnHttp.post("/api/tenancy/schools", payload);
          if (window.AwnUnsavedDrafts) window.AwnUnsavedDrafts.markClean(schForm);
          const licence = created?.licenseState ?? created?.data?.licenseState;
          if (licence === "inactive")
            window.AwnUI?.notify(host, "أُنشئت المدرسة، لكن ترخيص المؤسسة غير فعّال؛ لن يتمكن مستخدموها من الدخول حتى يُجدَّد الترخيص.", "warning");
          else
            showFeedback(licence === "active" ? "أُنشئت المدرسة ضمن ترخيص المؤسسة الفعّال." : "أُنشئت المدرسة. لا يوجد ترخيص مُعدّ للمؤسسة بعد، فهي تعمل في وضع التقييم.");
          dialog.innerHTML = "";
          loadTab();
        } catch (err) {
          showFeedback(err.message, true);
        } finally {
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.removeAttribute("aria-busy");
          }
        }
      });
    }

    // =========================================================================
    // 3. Organizations View
    // =========================================================================
    async function loadOrgsView(container) {
      const res = await AwnHttp.data("/api/tenancy/organizations");
      orgs = res.records || [];

      container.innerHTML = `
        <div class="tn-card">
          <div class="tn-header-row">
            <h3>المؤسسات والشركات التعليمية</h3>
            <button type="button" class="tn-btn tn-btn-primary" id="tn-new-org-btn">
              <span class="material-symbols-outlined" aria-hidden="true">add</span> إضافة مؤسسة تعليمية
            </button>
          </div>

          ${orgs.length === 0 ? `
            <p class="tn-empty-state">لا توجد مؤسسات مسجلة.</p>
          ` : `
            <div class="tn-table-wrap">
              <table class="tn-table">
                <caption class="sr-only">قائمة المؤسسات والشركات التعليمية</caption>
                <thead>
                  <tr>
                    <th scope="col">رمز المؤسسة</th>
                    <th scope="col">اسم المؤسسة</th>
                    <th scope="col">الدولة</th>
                    <th scope="col">المدارس</th>
                    <th scope="col">الطلاب</th>
                    <th scope="col">الخطة الحالية</th>
                    <th scope="col">صلاحية الترخيص</th>
                    <th scope="col">الحالة</th>
                  </tr>
                </thead>
                <tbody>
                  ${orgs.map((o) => `
                    <tr>
                      <td><strong><span class="tn-ltr-code">${esc(o.code)}</span></strong></td>
                      <td>${esc(o.name)}</td>
                      <td><code><span class="tn-ltr-code">${esc(o.countryCode)}</span></code></td>
                      <td><strong><span class="tn-ltr-code">${esc(o.schoolsCount)}</span></strong> مدارس</td>
                      <td><span class="tn-ltr-code">${esc(o.studentsCount)}</span> طالب</td>
                      <td>${esc(o.activePlanName || "بدون خطة نشطة")}</td>
                      <td><span class="tn-ltr-code">${esc(o.licenseExpiresOn || "—")}</span></td>
                      <td>${badge(o.status)}</td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
            </div>
          `}
        </div>

        <div id="tn-org-dialog"></div>
      `;

      const newOrgBtn = container.querySelector("#tn-new-org-btn");
      if (newOrgBtn) {
        newOrgBtn.addEventListener("click", openNewOrgDialog);
      }
    }

    function openNewOrgDialog() {
      const dialog = host.querySelector("#tn-org-dialog");
      if (!dialog) return;

      dialog.innerHTML = `
        <div class="tn-card tn-dialog-card">
          <h4>إضافة مؤسسة تعليمية جديدة</h4>
          <form id="tn-new-org-form">
            <div class="tn-form-grid">
              <div class="tn-form-group">
                <label for="org-code">رمز المؤسسة *</label>
                <input type="text" id="org-code" class="tn-input tn-input-uppercase" placeholder="مثال: ALMAAREF-GROUP" required />
              </div>
              <div class="tn-form-group">
                <label for="org-name">اسم المؤسسة التعليمية *</label>
                <input type="text" id="org-name" class="tn-input" placeholder="مثال: مجموعة المعارف للتربية والتعليم" required />
              </div>
              <div class="tn-form-group">
                <label for="org-cc">رمز الدولة (حرفان ISO) *</label>
                <input type="text" id="org-cc" class="tn-input tn-input-uppercase" maxlength="2" placeholder="JO, SA, AE..." required />
              </div>
              <div class="tn-form-group">
                <label for="org-st">الحالة *</label>
                <select id="org-st" class="tn-select" required>
                  <option value="active">نشط ومفعل</option>
                  <option value="suspended">معلق</option>
                </select>
              </div>
            </div>
            <div class="tn-actions">
              <button type="button" class="tn-btn tn-btn-secondary" id="tn-cancel-org-btn">إلغاء</button>
              <button type="submit" class="tn-btn tn-btn-primary" data-org-submit>حفظ المؤسسة</button>
            </div>
          </form>
        </div>
      `;

      dialog.querySelector("#tn-cancel-org-btn").addEventListener("click", () => {
        dialog.innerHTML = "";
      });

      const orgForm = dialog.querySelector("#tn-new-org-form");
      orgForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const submitBtn = orgForm.querySelector("[data-org-submit]");
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.setAttribute("aria-busy", "true");
        }

        const payload = {
          code: dialog.querySelector("#org-code").value.trim(),
          name: dialog.querySelector("#org-name").value.trim(),
          countryCode: dialog.querySelector("#org-cc").value.trim().toUpperCase(),
          status: dialog.querySelector("#org-st").value
        };

        try {
          await AwnHttp.post("/api/tenancy/organizations", payload);
          if (window.AwnUnsavedDrafts) window.AwnUnsavedDrafts.markClean(orgForm);
          showFeedback("تم إنشاء المؤسسة بنجاح.");
          dialog.innerHTML = "";
          loadTab();
        } catch (err) {
          showFeedback(err.message, true);
        } finally {
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.removeAttribute("aria-busy");
          }
        }
      });
    }

    // =========================================================================
    // 4. Licenses & Capacity View
    // =========================================================================
    async function loadLicensesView(container) {
      const [res, plansRes] = await Promise.all([AwnHttp.data("/api/tenancy/licenses"), AwnHttp.data("/api/tenancy/plans")]);
      licenses = res.records || [];
      const plans = plansRes.records || [];

      container.innerHTML = `
        <div class="tn-card">
          <div class="tn-header-row">
            <h3>تراخيص المؤسسات والطاقة الاستيعابية</h3>
            <button type="button" class="tn-btn tn-btn-primary" id="tn-new-lic-btn">
              <span class="material-symbols-outlined" aria-hidden="true">add</span> منح / تجديد ترخيص
            </button>
          </div>

          ${licenses.length === 0 ? `
            <p class="tn-empty-state">لا توجد تراخيص مسجلة.</p>
          ` : `
            <div class="tn-table-wrap">
              <table class="tn-table">
                <caption class="sr-only">قائمة تراخيص المؤسسات والطاقة الاستيعابية</caption>
                <thead>
                  <tr>
                    <th scope="col">المؤسسة</th>
                    <th scope="col">خطة الترخيص</th>
                    <th scope="col">استيعاب المدارس</th>
                    <th scope="col">استيعاب الطلاب</th>
                    <th scope="col">سريان الترخيص</th>
                    <th scope="col">الحالة</th>
                  </tr>
                </thead>
                <tbody>
                  ${licenses.map((l) => {
                    const schPercent = Math.min(100, Math.round((l.currentSchools / l.maxSchools) * 100));
                    const stdPercent = Math.min(100, Math.round((l.currentStudents / l.maxStudents) * 100));
                    return `
                      <tr>
                        <td><strong>${esc(l.organizationName)}</strong></td>
                        <td>${esc(l.planName)} (<code><span class="tn-ltr-code">${esc(l.planCode)}</span></code>)</td>
                        <td>
                          <span class="tn-ltr-code">${esc(l.currentSchools)} / ${esc(l.maxSchools)}</span> مدرسة (<span class="tn-ltr-code">${schPercent}%</span>)
                          <div class="tn-progress-bar">
                            <div class="tn-progress-fill ${schPercent >= 90 ? 'tn-progress-fill--danger' : ''}" data-percent="${schPercent}"></div>
                          </div>
                        </td>
                        <td>
                          <span class="tn-ltr-code">${esc(l.currentStudents)} / ${esc(l.maxStudents)}</span> طالب (<span class="tn-ltr-code">${stdPercent}%</span>)
                          <div class="tn-progress-bar">
                            <div class="tn-progress-fill ${stdPercent >= 90 ? 'tn-progress-fill--danger' : ''}" data-percent="${stdPercent}"></div>
                          </div>
                        </td>
                        <td><span class="tn-ltr-code">${esc(l.validFrom ? l.validFrom.slice(0, 10) : "")}</span> إلى <span class="tn-ltr-code">${esc(l.validTo ? l.validTo.slice(0, 10) : "")}</span></td>
                        <td>${badge(l.status)}</td>
                      </tr>
                    `;
                  }).join("")}
                </tbody>
              </table>
            </div>
          `}
        </div>

        <div id="tn-lic-dialog"></div>

        <div class="tn-card">
          <div class="tn-header-row">
            <h3>خطط الترخيص</h3>
          </div>
          <p class="tn-empty-state">التراخيص تُمنح من هذه الخطط. تعديل حدود خطة لا يقبل أقل مما تستخدمه مؤسسة مرخصة بها.</p>
          ${plans.length === 0 ? `<p class="tn-empty-state" data-tn-no-plans>لا توجد خطط بعد. أنشئ خطة قبل منح أي ترخيص.</p>` : `
            <div class="tn-table-wrap">
              <table class="tn-table">
                <caption class="sr-only">خطط الترخيص وحدودها</caption>
                <thead><tr><th scope="col">الخطة</th><th scope="col">الرمز</th><th scope="col">أقصى عدد مدارس</th><th scope="col">أقصى عدد طلاب</th><th scope="col"><span class="sr-only">تعديل</span></th></tr></thead>
                <tbody>
                  ${plans.map((p) => `<tr>
                    <td><strong>${esc(p.name)}</strong></td>
                    <td><code><span class="tn-ltr-code">${esc(p.code)}</span></code></td>
                    <td><span class="tn-ltr-code">${esc(p.maxSchools)}</span></td>
                    <td><span class="tn-ltr-code">${esc(p.maxStudents)}</span></td>
                    <td><button type="button" class="tn-btn tn-btn-secondary" data-tn-edit-plan="${esc(p.id)}">تعديل</button></td>
                  </tr>`).join("")}
                </tbody>
              </table>
            </div>`}
          <form class="tn-form-grid" data-tn-plan-form>
            <input type="hidden" name="id" />
            <div class="tn-form-group"><label for="plan-name">اسم الخطة *</label><input id="plan-name" name="name" class="tn-input" maxlength="160" required /></div>
            <div class="tn-form-group"><label for="plan-code">الرمز *</label><input id="plan-code" name="code" class="tn-input" dir="ltr" pattern="[a-z0-9_]+(-[a-z0-9_]+)*" minlength="2" maxlength="50" required placeholder="school-basic" /></div>
            <div class="tn-form-group"><label for="plan-schools">أقصى عدد مدارس *</label><input id="plan-schools" name="maxSchools" type="number" min="1" max="100000" class="tn-input" required /></div>
            <div class="tn-form-group"><label for="plan-students">أقصى عدد طلاب *</label><input id="plan-students" name="maxStudents" type="number" min="1" max="10000000" class="tn-input" required /></div>
            <div class="tn-actions">
              <button type="reset" class="tn-btn tn-btn-secondary" data-tn-plan-reset>خطة جديدة</button>
              <button type="submit" class="tn-btn tn-btn-primary" data-tn-plan-submit>حفظ الخطة</button>
            </div>
          </form>
        </div>
      `;

      const planForm = container.querySelector("[data-tn-plan-form]");
      container.querySelectorAll("[data-tn-edit-plan]").forEach((button) => button.addEventListener("click", () => {
        const plan = plans.find((p) => String(p.id) === button.dataset.tnEditPlan);
        if (!plan) return;
        planForm.elements.id.value = plan.id;
        planForm.elements.name.value = plan.name;
        planForm.elements.code.value = plan.code;
        planForm.elements.maxSchools.value = plan.maxSchools;
        planForm.elements.maxStudents.value = plan.maxStudents;
        planForm.elements.name.focus();
      }));
      planForm.addEventListener("reset", () => { planForm.elements.id.value = ""; });
      planForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const submit = planForm.querySelector("[data-tn-plan-submit]");
        submit.disabled = true;
        try {
          await AwnHttp.post("/api/tenancy/plans", {
            id: planForm.elements.id.value || null,
            code: planForm.elements.code.value.trim(),
            name: planForm.elements.name.value.trim(),
            maxSchools: Number(planForm.elements.maxSchools.value),
            maxStudents: Number(planForm.elements.maxStudents.value),
          });
          if (window.AwnUnsavedDrafts) window.AwnUnsavedDrafts.markClean(planForm);
          showFeedback("تم حفظ خطة الترخيص.");
          loadTab();
        } catch (err) {
          showFeedback(err.message, true);
        } finally {
          submit.disabled = false;
        }
      });

      container.querySelectorAll(".tn-progress-fill[data-percent]").forEach(el => {
        const p = Math.max(0, Math.min(100, Number(el.getAttribute("data-percent")) || 0));
        el.style.width = p + "%";
      });

      const newLicBtn = container.querySelector("#tn-new-lic-btn");
      if (newLicBtn) {
        newLicBtn.addEventListener("click", openNewLicenseDialog);
      }
    }

    async function openNewLicenseDialog() {
      const dialog = host.querySelector("#tn-lic-dialog");
      if (!dialog) return;

      const [orgsRes, plansRes] = await Promise.all([
        AwnHttp.data("/api/tenancy/organizations?status=active"),
        AwnHttp.data("/api/tenancy/plans")
      ]);

      const activeOrgs = orgsRes.records || [];
      const availablePlans = plansRes.records || [];
      if (availablePlans.length === 0) {
        dialog.innerHTML = `<div class="tn-card tn-dialog-card"><p class="tn-empty-state" role="alert">لا توجد خطط ترخيص. أنشئ خطة من قسم «خطط الترخيص» ثم امنح الترخيص.</p><div class="tn-actions"><button type="button" class="tn-btn tn-btn-secondary" id="tn-cancel-lic-btn">إغلاق</button></div></div>`;
        dialog.querySelector("#tn-cancel-lic-btn").addEventListener("click", () => { dialog.innerHTML = ""; });
        return;
      }

      const today = new Date().toISOString().slice(0, 10);
      const nextYear = new Date();
      nextYear.setFullYear(nextYear.getFullYear() + 1);
      const nextYearStr = nextYear.toISOString().slice(0, 10);

      dialog.innerHTML = `
        <div class="tn-card tn-dialog-card">
          <h4>منح أو تجديد ترخيص مؤسسة</h4>
          <form id="tn-new-lic-form">
            <div class="tn-form-grid">
              <div class="tn-form-group">
                <label for="lic-org">المؤسسة المستفيدة *</label>
                <select id="lic-org" class="tn-select" required>
                  ${activeOrgs.map((o) => `<option value="${esc(o.id)}">${esc(o.name)}</option>`).join("")}
                </select>
              </div>
              <div class="tn-form-group">
                <label for="lic-plan">خطة الترخيص *</label>
                <select id="lic-plan" class="tn-select" required>
                  ${availablePlans.map((p) => `<option value="${esc(p.id)}">${esc(p.name)} (أقصى: ${esc(p.maxSchools)} مدارس / ${esc(p.maxStudents)} طالب)</option>`).join("")}
                </select>
              </div>
              <div class="tn-form-group">
                <label for="lic-from">تاريخ بدء الترخيص *</label>
                <input type="date" id="lic-from" class="tn-input" value="${today}" required />
              </div>
              <div class="tn-form-group">
                <label for="lic-to">تاريخ انتهاء الترخيص *</label>
                <input type="date" id="lic-to" class="tn-input" value="${nextYearStr}" required />
              </div>
              <div class="tn-form-group">
                <label for="lic-st">الحالة *</label>
                <select id="lic-st" class="tn-select" required>
                  <option value="active">نشط وسارٍ</option>
                  <option value="suspended">معلق</option>
                </select>
              </div>
            </div>
            <div class="tn-actions">
              <button type="button" class="tn-btn tn-btn-secondary" id="tn-cancel-lic-btn">إلغاء</button>
              <button type="submit" class="tn-btn tn-btn-primary" data-lic-submit>تفعيل الترخيص للمؤسسة</button>
            </div>
          </form>
        </div>
      `;

      dialog.querySelector("#tn-cancel-lic-btn").addEventListener("click", () => {
        dialog.innerHTML = "";
      });

      const licForm = dialog.querySelector("#tn-new-lic-form");
      licForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const submitBtn = licForm.querySelector("[data-lic-submit]");
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.setAttribute("aria-busy", "true");
        }

        const payload = {
          organizationId: dialog.querySelector("#lic-org").value,
          licensePlanId: dialog.querySelector("#lic-plan").value,
          validFrom: dialog.querySelector("#lic-from").value,
          validTo: dialog.querySelector("#lic-to").value,
          status: dialog.querySelector("#lic-st").value
        };

        try {
          await AwnHttp.post("/api/tenancy/licenses", payload);
          if (window.AwnUnsavedDrafts) window.AwnUnsavedDrafts.markClean(licForm);
          showFeedback("تم منح الترخيص للمؤسسة بنجاح.");
          dialog.innerHTML = "";
          loadTab();
        } catch (err) {
          showFeedback(err.message, true);
        } finally {
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.removeAttribute("aria-busy");
          }
        }
      });
    }

    renderShell();
  }

  window.AwnTenancy = {
    mountTenancy
  };
})();
