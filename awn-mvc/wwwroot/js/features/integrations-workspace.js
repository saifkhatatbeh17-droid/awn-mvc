// Integrations, OpenEMIS & Background Delivery - Awn ERP
(function () {
  "use strict";

  const esc = (v) =>
    String(v ?? "").replace(
      /[&<>"']/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
    );

  function badge(status) {
    const map = {
      completed: ["مكتمل بنجاح", "it-badge-success"],
      completed_with_errors: ["مكتمل مع أخطاء صفوف", "it-badge-warning"],
      ready: ["جاهز للاعتماد", "it-badge-warning"],
      processing: ["قيد المعالجة", "it-badge-warning"],
      pending: ["قيد الانتظار", "it-badge-neutral"],
      failed: ["فشل التصدير/المعالجة", "it-badge-danger"],
      cancelled: ["ملغى", "it-badge-neutral"]
    };
    const [label, cls] = map[status] || [status, "it-badge-neutral"];
    return `<span class="it-badge ${cls}">${esc(label)}</span>`;
  }

  async function mountIntegrations(host, ctx) {
    const school = ctx.school;
    let activeTab = "openemis"; // openemis, imports, notifications
    let exportJobs = [];
    let importJobs = [];
    let notifications = [];
    let entities = [];
    const canImport = (code) => entities.some(e => e.code === (code.includes("student") ? "students" : "employees") && e.canImport);
    const entityOptions = (imports = false) => entities.filter(e => !imports || e.canImport).map(e => `<option value="${esc(e.code)}">${esc(e.label)}</option>`).join("");
    const studentsVisible = () => entities.some(e => e.code === "students");
    const employeesVisible = () => entities.some(e => e.code === "employees");

    function renderShell() {
      host.innerHTML = `
        <div class="it-workspace">
          <header class="it-card">
            <h2 class="it-title">
              <span class="material-symbols-outlined" aria-hidden="true">sync_alt</span>
              استيراد وتصدير بيانات القسم
            </h2>
            <p class="it-subtitle">
              معاينة واستيراد ملفات CSV وJSON، وتصدير السجلات المتاحة لصلاحيات قسمك.
            </p>
          </header>

          <nav class="it-tabs" aria-label="أقسام استيراد وتصدير البيانات">
            <button type="button" class="it-tab-btn ${activeTab === 'openemis' ? 'active' : ''}" data-it-tab="openemis" aria-pressed="${activeTab === 'openemis' ? 'true' : 'false'}">
              <span class="material-symbols-outlined" aria-hidden="true">cloud_upload</span>
              تصدير البيانات
            </button>
            <button type="button" class="it-tab-btn ${activeTab === 'imports' ? 'active' : ''}" data-it-tab="imports" aria-pressed="${activeTab === 'imports' ? 'true' : 'false'}">
              <span class="material-symbols-outlined" aria-hidden="true">cloud_download</span>
              حزم الاستيراد والتحقق من الأخطاء
            </button>
            <button type="button" class="it-tab-btn ${activeTab === 'notifications' ? 'active' : ''}" data-it-tab="notifications" aria-pressed="${activeTab === 'notifications' ? 'true' : 'false'}">
              <span class="material-symbols-outlined" aria-hidden="true">notifications_active</span>
              الإشعارات والتسليم الفوري
            </button>
          </nav>

          <div id="it-feedback" aria-live="polite"></div>
          <div id="it-tab-content"></div>
        </div>
      `;

      host.querySelectorAll("[data-it-tab]").forEach((btn) => {
        btn.addEventListener("click", () => {
          if (window.AwnUnsavedDrafts && !window.AwnUnsavedDrafts.confirmLeave(host)) return;
          activeTab = btn.dataset.itTab;
          host.querySelectorAll("[data-it-tab]").forEach((b) => {
            b.classList.toggle("active", b === btn);
            b.setAttribute("aria-pressed", String(b === btn));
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
      const el = host.querySelector("#it-feedback");
      if (!el) return;
      el.innerHTML = `<div class="it-status-banner ${isError ? 'error' : 'success'}">${esc(msg)}</div>`;
      setTimeout(() => { if (el) el.innerHTML = ""; }, 5000);
    }

    async function loadTab() {
      const container = host.querySelector("#it-tab-content");
      if (!container) return;
      container.innerHTML = `<div class="it-card"><p class="it-empty-state">جارٍ تحميل البيانات…</p></div>`;

      try {
        if (activeTab === "openemis") {
          await loadOpenEmisView(container);
        } else if (activeTab === "imports") {
          await loadImportsView(container);
        } else if (activeTab === "notifications") {
          await loadNotificationsView(container);
        }
      } catch (err) {
        container.innerHTML = `<div class="it-card"><p class="it-val-danger" role="alert">تعذر تحميل البيانات: ${esc(err.message)}</p></div>`;
      }
    }

    // =========================================================================
    // 1. OpenEMIS Exports View
    // =========================================================================
    async function loadOpenEmisView(container) {
      const res = await AwnHttp.data(`/api/integrations/${school}/exports`);
      exportJobs = res.records || [];

      container.innerHTML = `
        <div class="it-card">
          <h3>تصدير سجلات القسم</h3>
          <div class="it-integration-grid">
            ${studentsVisible() ? `<div class="it-integration-card">
              <h4>
                <span class="material-symbols-outlined" aria-hidden="true">person_outline</span> سجل الطلاب الموحد
              </h4>
              <p class="it-integration-desc">تصدير الأرقام المدرسية والأسماء والتواريخ وبيانات التواصل بصيغة JSON.</p>
              <button type="button" class="it-btn it-btn-primary it-btn-sm" data-it-quick-exp="openemis_students">
                تصدير ملف الطلاب
              </button>
            </div>` : ""}
            ${employeesVisible() ? `<div class="it-integration-card">
              <h4>
                <span class="material-symbols-outlined" aria-hidden="true">badge</span> سجل الكادر التعليمي
              </h4>
              <p class="it-integration-desc">تصدير أرقام الموظفين وأسمائهم وحالاتهم وتواريخ تعيينهم.</p>
              <button type="button" class="it-btn it-btn-primary it-btn-sm" data-it-quick-exp="openemis_staff">
                تصدير ملف الكادر
              </button>
            </div>` : ""}
            ${studentsVisible() ? `<div class="it-integration-card">
              <h4>
                <span class="material-symbols-outlined" aria-hidden="true">table_view</span> سجل الطلاب (CSV)
              </h4>
              <p class="it-integration-desc">تصدير الأرقام المدرسية والأسماء وتواريخ الميلاد وبيانات التواصل بصيغة CSV.</p>
              <button type="button" class="it-btn it-btn-primary it-btn-sm" data-it-quick-exp="students" data-it-quick-fmt="csv">
                تصدير جدول الطلاب (CSV)
              </button>
            </div>` : ""}
          </div>

          <div class="it-header-row">
            <h4>سجل مهام التصدير السابقة</h4>
            <button type="button" class="it-btn it-btn-secondary" id="it-custom-exp-btn">
              <span class="material-symbols-outlined" aria-hidden="true">download</span> تصدير مخصص
            </button>
          </div>

          ${exportJobs.length === 0 ? `
            <p class="it-empty-state">لا توجد مهام تصدير سابقة.</p>
          ` : `
            <div class="it-table-wrap">
              <table class="it-table">
                <caption class="sr-only">سجل مهام تصدير البيانات السابقة</caption>
                <thead>
                  <tr>
                    <th scope="col">نوع البيانات</th>
                    <th scope="col">صيغة الملف</th>
                    <th scope="col">طالب التصدير</th>
                    <th scope="col">وقت التصدير</th>
                    <th scope="col">الحالة</th>
                    <th scope="col">ملف الحزمة</th>
                  </tr>
                </thead>
                <tbody>
                  ${exportJobs.map((j) => `
                    <tr>
                      <td><strong>${esc(j.entityType)}</strong></td>
                      <td><code><span class="it-ltr-code">${esc(j.formatCode.toUpperCase())}</span></code></td>
                      <td>${esc(j.requestedByName)}</td>
                      <td><span class="it-ltr-code">${esc(new Date(j.createdAt).toLocaleString("ar-SA"))}</span></td>
                      <td>${badge(j.status)}</td>
                      <td>
                        ${j.fileObjectId ? `
                          <a class="it-btn it-btn-secondary it-btn-sm" href="/api/files/${encodeURIComponent(j.fileObjectId)}?schoolId=${encodeURIComponent(school)}">تنزيل الملف</a>
                        ` : '<span class="it-val-muted">—</span>'}
                      </td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
            </div>
          `}
        </div>

        <div id="it-exp-dialog"></div>
      `;

      container.querySelectorAll("[data-it-quick-exp]").forEach((b) => {
        b.addEventListener("click", () => triggerExport(b.dataset.itQuickExp, b.dataset.itQuickFmt || "json"));
      });

      const customBtn = container.querySelector("#it-custom-exp-btn");
      if (customBtn) {
        customBtn.addEventListener("click", openCustomExportDialog);
      }
    }

    async function triggerExport(entityType, formatCode) {
      try {
        await AwnHttp.post(`/api/integrations/${school}/exports`, { entityType, formatCode });
        showFeedback(`تم توليد وتجهيز حزمة ${entityType} بصيغة ${formatCode.toUpperCase()} بنجاح.`);
        loadTab();
      } catch (err) {
        showFeedback(err.message, true);
      }
    }

    function openCustomExportDialog() {
      const dialog = host.querySelector("#it-exp-dialog");
      if (!dialog) return;

      dialog.innerHTML = `
        <div class="it-card it-dialog-card">
          <h4>تصدير حزمة بيانات مخصصة</h4>
          <form id="it-custom-exp-form">
            <div class="it-form-grid">
              <div class="it-form-group">
                <label for="exp-ent">نوع البيانات المصدرة *</label>
                <select id="exp-ent" class="it-select" required>
                  ${entityOptions()}
                </select>
              </div>
              <div class="it-form-group">
                <label for="exp-fmt">صيغة الملف *</label>
                <select id="exp-fmt" class="it-select" required>
                  <option value="json">JSON Structure</option>
                  <option value="csv">CSV (Comma Separated)</option>
                </select>
              </div>
            </div>
            <div class="it-actions">
              <button type="button" class="it-btn it-btn-secondary" id="it-cancel-exp-btn">إلغاء</button>
              <button type="submit" class="it-btn it-btn-primary" data-exp-submit>بدء التصدير والتوليد</button>
            </div>
          </form>
        </div>
      `;

      dialog.querySelector("#it-cancel-exp-btn").addEventListener("click", () => {
        dialog.innerHTML = "";
      });

      const expForm = dialog.querySelector("#it-custom-exp-form");
      expForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const submitBtn = expForm.querySelector("[data-exp-submit]");
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.setAttribute("aria-busy", "true");
        }
        await triggerExport(
          dialog.querySelector("#exp-ent").value,
          dialog.querySelector("#exp-fmt").value
        );
        dialog.innerHTML = "";
      });
    }

    // =========================================================================
    // 2. Data Imports View
    // =========================================================================
    async function loadImportsView(container) {
      const res = await AwnHttp.data(`/api/integrations/${school}/imports`);
      importJobs = res.records || [];

      container.innerHTML = `
        <div class="it-card">
          <div class="it-header-row">
            <h3>حزم استيراد البيانات وسجلات المعالجة</h3>
            ${entities.some(e => e.canImport) ? `<button type="button" class="it-btn it-btn-primary" id="it-new-import-btn">
              <span class="material-symbols-outlined" aria-hidden="true">upload_file</span> رفع ومعاينة حزمة استيراد
            </button>` : `<p class="it-subtitle">اطلاع فقط — إعداد الاستيراد واعتماده من القسم المختص.</p>`}
          </div>

          ${importJobs.length === 0 ? `
            <p class="it-empty-state">لا توجد حزم استيراد مسجلة حالياً.</p>
          ` : `
            <div class="it-table-wrap">
              <table class="it-table">
                <caption class="sr-only">سجل حزم استيراد البيانات وحالة المعالجة</caption>
                <thead>
                  <tr>
                    <th scope="col">النظام المصدر</th>
                    <th scope="col">نوع الكيان</th>
                    <th scope="col">اسم الملف</th>
                    <th scope="col">إجمالي الصفوف</th>
                    <th scope="col">المستورد بنجاح</th>
                    <th scope="col">المرفوض (أخطاء)</th>
                    <th scope="col">الحالة</th>
                    <th scope="col">الإجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  ${importJobs.map((j) => `
                    <tr>
                      <td><strong>${esc(j.sourceSystem)}</strong></td>
                      <td>${esc(j.entityType)}</td>
                      <td><code><span class="it-ltr-code">${esc(j.fileName)}</span></code></td>
                      <td><span class="it-ltr-code">${esc(j.totalRows)}</span></td>
                      <td><strong class="it-val-success"><span class="it-ltr-code">${esc(j.importedRows)}</span></strong></td>
                      <td><strong class="${j.rejectedRows > 0 ? 'it-val-danger' : 'it-val-muted'}"><span class="it-ltr-code">${esc(j.rejectedRows)}</span></strong></td>
                      <td>${badge(j.status)}</td>
                      <td>
                        <div class="it-row-actions">
                          ${j.status === "ready" && canImport(j.entityType) ? `
                            <button type="button" class="it-btn it-btn-primary it-btn-sm" data-it-commit-import="${esc(j.id)}">
                              اعتماد الاستيراد
                            </button>
                          ` : ""}
                          ${j.rejectedRows > 0 ? `
                            <button type="button" class="it-btn it-btn-secondary it-btn-sm" data-it-view-err="${esc(j.id)}">
                              عرض الأخطاء
                            </button>
                          ` : (j.status !== "ready" ? '<span class="it-val-muted">خالٍ من الأخطاء</span>' : '')}
                        </div>
                      </td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
            </div>
          `}
        </div>

        <div id="it-imp-dialog"></div>
        <div id="it-err-drawer"></div>
      `;

      const newImpBtn = container.querySelector("#it-new-import-btn");
      if (newImpBtn) {
        newImpBtn.addEventListener("click", openNewImportDialog);
      }

      container.querySelectorAll("[data-it-commit-import]").forEach((b) => {
        b.addEventListener("click", async () => {
          const job = importJobs.find((x) => String(x.id) === String(b.dataset.itCommitImport));
          if (!job) return;
          b.disabled = true;
          b.setAttribute("aria-busy", "true");
          await commitImportJob(job.id, job.revision);
        });
      });

      container.querySelectorAll("[data-it-view-err]").forEach((b) => {
        b.addEventListener("click", () => openImportErrorsDrawer(b.dataset.itViewErr));
      });
    }

    async function commitImportJob(jobId, revision) {
      try {
        const res = await AwnHttp.post(`/api/integrations/${school}/imports/${jobId}/commit`, { revision });
        showFeedback(`تم اعتماد حزمة الاستيراد بنجاح (تم استيراد ${res.importedRows} سجل، ورفض ${res.rejectedRows} سجل).`);
        loadTab();
      } catch (err) {
        showFeedback(err.message, true);
      }
    }

    function openNewImportDialog() {
      const dialog = host.querySelector("#it-imp-dialog");
      if (!dialog) return;

      dialog.innerHTML = `
        <div class="it-card it-dialog-card">
          <h4>رفع ومعاينة حزمة استيراد بيانات</h4>
          <form id="it-new-imp-form">
            <div class="it-form-grid">
              <div class="it-form-group">
                <label for="imp-src">النظام المصدر *</label>
                <select id="imp-src" class="it-select" required>
                  <option value="csv">ملف جدولي قياسي (CSV / JSON)</option>
                  <option value="openemis">ملف من OpenEMIS بعد مطابقة الأعمدة المطلوبة</option>
                  <option value="hr_system">نظام الموارد البشرية (HR)</option>
                </select>
              </div>
              <div class="it-form-group">
                <label for="imp-ent">نوع البيانات المستوردة *</label>
                <select id="imp-ent" class="it-select" required>
                  ${entityOptions(true)}
                </select>
              </div>
              <div class="it-form-group">
                <label for="imp-file-name">اسم الملف *</label>
                <input type="text" id="imp-file-name" dir="ltr" class="it-input" value="${entities.find(e => e.canImport)?.code === 'employees' ? 'employees_batch.csv' : 'students_batch.csv'}" maxlength="255" required />
              </div>
              <div class="it-form-group">
                <label for="imp-file-input">اختيار ملف محلي (.csv أو .json)</label>
                <input type="file" id="imp-file-input" class="it-input" accept=".csv,.json,text/csv,application/json" />
              </div>
            </div>
            <div class="it-form-group">
              <label for="imp-content">محتوى البيانات (CSV أو JSON) *</label>
              <textarea id="imp-content" dir="ltr" class="it-textarea" rows="5" placeholder="${entities.find(e => e.canImport)?.code === 'employees' ? 'employeeNumber,givenName,familyName,hireDate,status&#10;EMP-9001,أحمد,العمري,2026-01-01,active' : 'studentNumber,givenName,familyName,dateOfBirth,email&#10;ST-9001,أحمد,العمري,2012-05-14,ahmad@example.edu'}" required></textarea>
            </div>
            <div class="it-actions">
              <button type="button" class="it-btn it-btn-secondary" id="it-cancel-imp-btn">إلغاء</button>
              <button type="submit" class="it-btn it-btn-primary" data-imp-submit>فحص ومعاينة الصفوف</button>
            </div>
          </form>
          <div id="it-imp-preview-result" class="it-preview-container"></div>
        </div>
      `;

      const fileInput = dialog.querySelector("#imp-file-input");
      const fileNameInput = dialog.querySelector("#imp-file-name");
      const contentArea = dialog.querySelector("#imp-content");
      const form = dialog.querySelector("#it-new-imp-form");

      if (fileInput) {
        fileInput.addEventListener("change", () => {
          const file = fileInput.files && fileInput.files[0];
          if (!file) return;
          if (file.size > 2 * 1024 * 1024 || !/\.(csv|json)$/i.test(file.name)) {
            showFeedback("اختر ملف CSV أو JSON بحجم لا يتجاوز 2 ميجابايت.", true);
            fileInput.value = "";
            return;
          }
          fileNameInput.value = file.name;
          const reader = new FileReader();
          reader.onload = () => {
            contentArea.value = String(reader.result || "");
          };
          reader.readAsText(file);
        });
      }

      dialog.querySelector("#it-cancel-imp-btn").addEventListener("click", () => {
        dialog.innerHTML = "";
      });

      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const submitBtn = form.querySelector("[data-imp-submit]");
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.setAttribute("aria-busy", "true");
        }
        const previewBox = dialog.querySelector("#it-imp-preview-result");
        previewBox.innerHTML = `<p role="status" class="it-empty-state">جارٍ فحص الصفوف والتحقق من القيود…</p>`;

        try {
          const preview = await AwnHttp.post(`/api/integrations/${school}/imports/preview`, {
            sourceSystem: dialog.querySelector("#imp-src").value,
            entityType: dialog.querySelector("#imp-ent").value,
            fileName: fileNameInput.value.trim(),
            content: contentArea.value
          });
          if (window.AwnUnsavedDrafts) window.AwnUnsavedDrafts.markClean(form);

          const errs = preview.errors || [];
          previewBox.innerHTML = `
            <div class="it-preview-box">
              <div class="it-preview-header">
                <div>
                  <strong>نتيجة المعاينة والتحقق:</strong>
                  إجمالي الصفوف: <strong><span class="it-ltr-code">${esc(preview.totalRows)}</span></strong> |
                  صالح للاعتماد: <strong class="it-val-success"><span class="it-ltr-code">${esc(preview.validRowsCount)}</span></strong> |
                  مرفوض: <strong class="it-val-danger"><span class="it-ltr-code">${esc(preview.rejectedRows)}</span></strong>
                </div>
                ${preview.status === "ready" ? `
                  <button type="button" class="it-btn it-btn-primary" id="it-confirm-commit-btn">
                    اعتماد وتنفيذ الاستيراد الآن (${esc(preview.validRowsCount)} سجل)
                  </button>
                ` : `<span class="it-badge it-badge-danger">لا توجد صفوف صالحة للاعتماد</span>`}
              </div>
              ${errs.length > 0 ? `
                <div class="it-table-wrap">
                  <table class="it-table">
                    <caption class="sr-only">قائمة أخطاء وملاحظات فحص المعاينة</caption>
                    <thead>
                      <tr>
                        <th scope="col">الصف</th>
                        <th scope="col">الحقل</th>
                        <th scope="col">الرمز</th>
                        <th scope="col">السبب</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${errs.map((er) => `
                        <tr>
                          <td><span class="it-ltr-code">${esc(er.rowNumber)}</span></td>
                          <td><code><span class="it-ltr-code">${esc(er.fieldName)}</span></code></td>
                          <td><span class="it-badge it-badge-danger">${esc(er.errorCode)}</span></td>
                          <td>${esc(er.safeMessage)}</td>
                        </tr>
                      `).join("")}
                    </tbody>
                  </table>
                </div>
              ` : ""}
            </div>
          `;

          const commitBtn = previewBox.querySelector("#it-confirm-commit-btn");
          if (commitBtn) {
            commitBtn.addEventListener("click", async () => {
              commitBtn.disabled = true;
              commitBtn.setAttribute("aria-busy", "true");
              await commitImportJob(preview.id, preview.revision);
            });
          }
        } catch (err) {
          previewBox.innerHTML = `<p class="it-val-danger" role="alert">${esc(err.message)}</p>`;
        } finally {
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.removeAttribute("aria-busy");
          }
        }
      });
    }

    async function openImportErrorsDrawer(jobId) {
      const drawer = host.querySelector("#it-err-drawer");
      if (!drawer) return;
      drawer.innerHTML = `<div class="it-card"><p class="it-empty-state">جارٍ تحميل أخطاء الصفوف…</p></div>`;

      try {
        const res = await AwnHttp.data(`/api/integrations/${school}/imports/${jobId}/errors`);
        const errors = res.errors || [];

        drawer.innerHTML = `
          <div class="it-card it-error-card">
            <div class="it-header-row">
              <h4 class="it-error-title">أخطاء الصفوف في حزمة الاستيراد (${errors.length} أخطاء)</h4>
              <button type="button" class="it-btn it-btn-secondary it-btn-sm" id="it-close-err-btn">إغلاق</button>
            </div>

            ${errors.length === 0 ? `
              <p class="it-subtitle">لا توجد تفاصيل أخطاء مخزنة.</p>
            ` : `
              <div class="it-table-wrap">
                <table class="it-table">
                  <caption class="sr-only">قائمة تفاصيل أخطاء صفوف حزمة الاستيراد</caption>
                  <thead>
                    <tr>
                      <th scope="col">رقم الصف</th>
                      <th scope="col">الحقل المتأثر</th>
                      <th scope="col">رمز الخطأ</th>
                      <th scope="col">رسالة الخطأ التوضيحية</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${errors.map((e) => `
                      <tr>
                        <td><strong>الصف <span class="it-ltr-code">${esc(e.rowNumber)}</span></strong></td>
                        <td><code><span class="it-ltr-code">${esc(e.fieldName || "—")}</span></code></td>
                        <td><span class="it-badge it-badge-danger">${esc(e.errorCode)}</span></td>
                        <td>${esc(e.safeMessage)}</td>
                      </tr>
                    `).join("")}
                  </tbody>
                </table>
              </div>
            `}
          </div>
        `;

        drawer.querySelector("#it-close-err-btn").addEventListener("click", () => {
          drawer.innerHTML = "";
        });
      } catch (err) {
        drawer.innerHTML = `<div class="it-card"><p class="it-val-danger" role="alert">تعذر جلب الأخطاء: ${esc(err.message)}</p></div>`;
      }
    }

    // =========================================================================
    // 3. Notifications & Delivery View
    // =========================================================================
    async function loadNotificationsView(container) {
      const res = await AwnHttp.data(`/api/integrations/${school}/notifications`);
      notifications = res.records || [];

      container.innerHTML = `
        <div class="it-card">
          <h3>سجل الإشعارات والتنبيهات المباشرة</h3>

          ${notifications.length === 0 ? `
            <p class="it-empty-state">لا توجد إشعارات مسجلة لحسابك حالياً.</p>
          ` : `
            <div class="it-table-wrap">
              <table class="it-table">
                <caption class="sr-only">سجل الإشعارات والتنبيهات المباشرة</caption>
                <thead>
                  <tr>
                    <th scope="col">عنوان الإشعار</th>
                    <th scope="col">نص الإشعار</th>
                    <th scope="col">وقت الإرسال</th>
                    <th scope="col">الحالة</th>
                    <th scope="col">الإجراء</th>
                  </tr>
                </thead>
                <tbody>
                  ${notifications.map((n) => `
                    <tr>
                      <td><strong>${esc(n.title)}</strong></td>
                      <td>${esc(n.body)}</td>
                      <td><span class="it-ltr-code">${esc(new Date(n.createdAt).toLocaleString("ar-SA"))}</span></td>
                      <td>
                        ${n.readAt ? `
                          <span class="it-badge it-badge-neutral">مقروء (<span class="it-ltr-code">${esc(new Date(n.readAt).toLocaleTimeString("ar-SA", { hour: "2-digit", minute: "2-digit" }))}</span>)</span>
                        ` : `
                          <span class="it-badge it-badge-warning">جديد غير مقروء</span>
                        `}
                      </td>
                      <td>
                        ${!n.readAt ? `
                          <button type="button" class="it-btn it-btn-secondary it-btn-sm" data-it-read="${esc(n.id)}">
                            تحديد كمقروء
                          </button>
                        ` : "—"}
                      </td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
            </div>
          `}
        </div>
      `;

      container.querySelectorAll("[data-it-read]").forEach((b) => {
        b.addEventListener("click", async () => {
          b.disabled = true;
          b.setAttribute("aria-busy", "true");
          try {
            await AwnHttp.post(`/api/integrations/${school}/notifications/${b.dataset.itRead}/read`, {});
            loadTab();
          } catch (err) {
            showFeedback(err.message, true);
            b.disabled = false;
            b.removeAttribute("aria-busy");
          }
        });
      });
    }

    host.innerHTML = '<div class="it-card"><p role="status" class="it-empty-state">جارٍ تحميل صلاحيات البيانات…</p></div>';
    try {
      const capabilities = await AwnHttp.data(`/api/integrations/${school}/capabilities`);
      entities = capabilities.entities || [];
      renderShell();
    } catch (err) {
      host.innerHTML = `<div class="it-card"><p class="it-val-danger" role="alert">${esc(err.message)}</p><button type="button" class="it-btn it-btn-secondary" data-it-retry>إعادة المحاولة</button></div>`;
      host.querySelector("[data-it-retry]").addEventListener("click", () => mountIntegrations(host, ctx));
    }
  }

  window.AwnIntegrations = {
    mountIntegrations
  };
})();
