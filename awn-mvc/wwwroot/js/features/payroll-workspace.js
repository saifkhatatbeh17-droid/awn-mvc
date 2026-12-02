/* HR & Payroll Workspace - Awn MVC */
(() => {
  const esc = (v) => AwnUtils.escapeHtml(String(v ?? ""));
  const numFmt = (v) => Number(v ?? 0).toLocaleString("ar-JO-u-nu-latn", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const dateStr = (v) => AwnUtils.formatDate(v, { year: "numeric", month: "short", day: "numeric" });

  const runStatusLabels = {
    draft: "مسودة",
    calculated: "محتسب آلياً",
    submitted: "مقدم للاعتماد",
    approved: "معتمد رسمياً",
    paid: "مصروف ومحوّل",
    cancelled: "ملغى"
  };

  const contractStatusLabels = {
    draft: "مسودة",
    active: "سارٍ ونشط",
    expired: "منتهٍ",
    terminated: "مفسوخ",
    archived: "مؤرشف"
  };

  const contractTypeLabels = {
    full_time: "دوام كامل",
    part_time: "دوام جزئي",
    fixed_term: "عقد محدد المدة",
    temporary: "مؤقت"
  };

  // Helper to show nonblocking notifications
  function showFeedback(host, msg, kind = "info") {
    if (window.AwnUI && typeof window.AwnUI.notify === "function") {
      window.AwnUI.notify(host, msg, kind);
    }
  }

  // Employees a payroll run leaves out because no salary item is in force for the period.
  function excludedNotice(excluded) {
    if (!excluded || !excluded.length) return "";
    return `<div class="payroll-msg" data-kind="warning" role="status" data-payroll-excluded>
      <strong>${excluded.length} موظف نشط خارج هذا المسير لعدم وجود بنود راتب سارية طوال الفترة:</strong>
      <ul>${excluded.map((e) => `<li>${esc(e.employeeName)}${e.employeeNumber ? ` (<span class="payroll-ltr-num">${esc(e.employeeNumber)}</span>)` : ""} — ${e.hasContract ? "له عقد سارٍ دون بنود راتب" : "بلا عقد سارٍ ولا بنود راتب"}</li>`).join("")}</ul>
      أضف العقد وبنود الراتب من «عقود الموظفين والبدلات» ثم أعد الاحتساب.
    </div>`;
  }

  // Helper to safely ask for confirmation via dialog
  async function confirmModal(title, body, confirmLabel = "تأكيد", danger = false) {
    if (window.AwnUI && typeof window.AwnUI.confirm === "function") {
      return await window.AwnUI.confirm({ title, body, confirmLabel, danger });
    }
    return true;
  }

  // =========================================================================
  // 1. Mount Payroll Runs (مسيرات الرواتب)
  // =========================================================================
  async function mountPayroll(host, { school, role }) {
    if (!host) return;
    const base = `/api/payroll/${school}`;
    host.innerHTML = `
      <div class="payroll-workspace">
        <div class="payroll-card">
          <p role="status" class="payroll-msg" data-kind="loading">جارٍ تحميل مسيرات الرواتب…</p>
        </div>
      </div>
    `;

    let runs = [];
    let activeFilter = "";

    async function loadData() {
      try {
        let url = `${base}/runs?limit=50`;
        if (activeFilter) url += `&status=${encodeURIComponent(activeFilter)}`;
        const res = await AwnHttp.data(url);
        runs = res.records || [];
      } catch (err) {
        host.innerHTML = `
          <div class="payroll-workspace">
            <div class="payroll-card">
              <p class="payroll-msg" data-kind="error" role="alert">تعذر تحميل مسيرات الرواتب: ${esc(err.message)}</p>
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
        <div class="payroll-workspace">
          <div class="payroll-card">
            <div class="payroll-header-row">
              <div class="payroll-title-col">
                <h2 class="payroll-title">مسيرات وكشوف الرواتب الشهرية</h2>
                <p class="payroll-subtitle">احتساب الرواتب والبدلات والاستقطاعات مع تطبيق مبدأ فصل المُعِد عن المُعتمد (Maker-Checker).</p>
              </div>
              <div class="payroll-actions-row">
                <label for="payroll-filter-status" class="sr-only">تصفية مسيرات الرواتب بحسب الحالة</label>
                <select id="payroll-filter-status" class="payroll-select" data-filter-status>
                  <option value="" ${activeFilter === "" ? "selected" : ""}>جميع الحالات</option>
                  <option value="draft" ${activeFilter === "draft" ? "selected" : ""}>المسودات</option>
                  <option value="calculated" ${activeFilter === "calculated" ? "selected" : ""}>المحتسبة</option>
                  <option value="submitted" ${activeFilter === "submitted" ? "selected" : ""}>قيد الاعتماد</option>
                  <option value="approved" ${activeFilter === "approved" ? "selected" : ""}>المعتمدة</option>
                  <option value="paid" ${activeFilter === "paid" ? "selected" : ""}>المصروفة</option>
                </select>
                ${canManage ? `<button type="button" class="awn-btn awn-btn--primary" data-action-toggle-create>+ إنشاء دورة رواتب جديدة</button>` : ""}
              </div>
            </div>
          </div>

          ${canManage ? `
            <div class="payroll-card payroll-create-section is-hidden" data-create-section>
              <h2 class="pr-heading">بدء دورة مسير رواتب جديدة</h2>
              <form class="payroll-form" data-form-create-run>
                <div class="payroll-form-grid">
                  <div class="payroll-field">
                    <label for="run-period-start">بداية الفترة المحاسبية <span aria-hidden="true">*</span></label>
                    <input id="run-period-start" type="date" name="periodStart" required class="payroll-control">
                  </div>
                  <div class="payroll-field">
                    <label for="run-period-end">نهاية الفترة المحاسبية <span aria-hidden="true">*</span></label>
                    <input id="run-period-end" type="date" name="periodEnd" required class="payroll-control">
                  </div>
                  <div class="payroll-field">
                    <label for="run-number">رقم الدورة / المسير <span aria-hidden="true">*</span></label>
                    <input id="run-number" type="number" name="runNo" value="1" min="1" max="120" required class="payroll-control">
                  </div>
                  <div class="payroll-field">
                    <label for="run-currency">العملة <span aria-hidden="true">*</span></label>
                    <input id="run-currency" type="text" name="currencyCode" value="JOD" maxlength="3" required class="payroll-control payroll-input-uppercase">
                  </div>
                </div>
                <div class="payroll-btn-group">
                  <button type="submit" class="awn-btn awn-btn--primary" data-submit-btn>إنشاء المسير كمسودة</button>
                  <button type="button" class="awn-btn awn-btn--secondary" data-action-cancel-create>إلغاء</button>
                </div>
                <p data-create-status role="status" class="payroll-msg"></p>
              </form>
            </div>
          ` : ""}

          <div class="payroll-card">
            <h2 class="pr-heading">قائمة مسيرات الرواتب</h2>
            ${runs.length === 0 ? `
              <p class="payroll-subtitle">لا توجد مسيرات رواتب مسجلة مطابقة للمعايير.</p>
            ` : `
              <div class="payroll-table-wrap">
                <table class="payroll-table">
                  <caption class="sr-only">قائمة مسيرات الرواتب الشهرية</caption>
                  <thead>
                    <tr>
                      <th scope="col">الفترة</th>
                      <th scope="col">الدورة</th>
                      <th scope="col">الحالة</th>
                      <th scope="col">عدد الموظفين</th>
                      <th scope="col">إجمالي الاستحقاق</th>
                      <th scope="col">إجمالي الاستقطاع</th>
                      <th scope="col">صافي الرواتب</th>
                      <th scope="col">الاعتماد</th>
                      <th scope="col">الإجراءات</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${runs.map(r => `
                      <tr>
                        <td><strong>${dateStr(r.periodStart)} — ${dateStr(r.periodEnd)}</strong></td>
                        <td><span class="payroll-ltr-num">#${r.runNo}</span></td>
                        <td><span class="status-pill status-${esc(r.status)}">${esc(runStatusLabels[r.status] || r.status)}</span></td>
                        <td><span class="payroll-ltr-num">${r.employeeCount}</span> موظف</td>
                        <td class="payroll-cell-earning"><span class="payroll-ltr-num">${numFmt(r.totalGross)}</span> ${esc(r.currencyCode)}</td>
                        <td class="payroll-cell-deduction"><span class="payroll-ltr-num">${numFmt(r.totalDeduction)}</span> ${esc(r.currencyCode)}</td>
                        <td class="payroll-cell-net"><span class="payroll-ltr-num">${numFmt(r.totalNet)}</span> ${esc(r.currencyCode)}</td>
                        <td>${r.approvedByName?.trim() ? `${esc(r.approvedByName)} (${dateStr(r.approvedAt)})` : "—"}</td>
                        <td>
                          <div class="payroll-row-actions">
                            <button type="button" class="payroll-action-btn" data-action-view="${esc(r.id)}">التفاصيل والبنود</button>
                            ${canManage && (r.status === "draft" || r.status === "calculated") ? `
                              <button type="button" class="payroll-action-btn payroll-action-btn--primary" data-action-calc="${esc(r.id)}">احتساب آلي</button>
                            ` : ""}
                            ${canManage && r.status === "calculated" && r.employeeCount > 0 ? `
                              <button type="button" class="payroll-action-btn payroll-action-btn--submit" data-action-submit="${esc(r.id)}">تقديم للاعتماد</button>
                            ` : ""}
                            ${canManage && r.canApprove ? `
                              <button type="button" class="payroll-action-btn payroll-action-btn--approve" data-action-approve="${esc(r.id)}">اعتماد رسمي</button>
                            ` : ""}
                            ${canManage && r.status === "submitted" && !r.canApprove ? `
                              <span class="status-pill">بانتظار اعتماد مسؤول آخر</span>
                            ` : ""}
                            ${canManage && r.status === "approved" ? `
                              <button type="button" class="payroll-action-btn payroll-action-btn--pay" data-action-pay="${esc(r.id)}">صرف الرواتب</button>
                            ` : ""}
                            ${canManage && (r.status === "draft" || r.status === "calculated" || r.status === "submitted") ? `
                              <button type="button" class="payroll-action-btn payroll-action-btn--cancel" data-action-cancel="${esc(r.id)}">إلغاء</button>
                            ` : ""}
                          </div>
                        </td>
                      </tr>
                    `).join("")}
                  </tbody>
                </table>
              </div>
            `}
          </div>

          <div data-run-details-host></div>
        </div>
      `;

      // Event Listeners
      const filterSel = host.querySelector("[data-filter-status]");
      if (filterSel) {
        let previousFilter = activeFilter;
        filterSel.addEventListener("change", () => {
          if (window.AwnUnsavedDrafts && !window.AwnUnsavedDrafts.confirmLeave(host)) {
            filterSel.value = previousFilter;
            return;
          }
          previousFilter = filterSel.value;
          activeFilter = filterSel.value;
          loadData();
        });
      }

      if (canManage) {
        const toggleBtn = host.querySelector("[data-action-toggle-create]");
        const createSec = host.querySelector("[data-create-section]");
        const cancelBtn = host.querySelector("[data-action-cancel-create]");
        const form = host.querySelector("[data-form-create-run]");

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
            statusMsg.textContent = "جارٍ إنشاء دورة الرواتب…";
            statusMsg.dataset.kind = "loading";

            const fd = new FormData(form);
            const payload = {
              periodStart: fd.get("periodStart"),
              periodEnd: fd.get("periodEnd"),
              runNo: parseInt(fd.get("runNo"), 10),
              currencyCode: fd.get("currencyCode").trim().toUpperCase()
            };

            try {
              await AwnHttp.data(`${base}/runs`, {
                method: "POST",
                body: JSON.stringify(payload)
              });
              if (window.AwnUnsavedDrafts) window.AwnUnsavedDrafts.markClean(form);
              statusMsg.textContent = "تم إنشاء دورة الرواتب بنجاح!";
              statusMsg.dataset.kind = "success";
              showFeedback(host, statusMsg.textContent, "success");
              setTimeout(() => loadData(), 700);
            } catch (err) {
              statusMsg.textContent = "فشل إنشاء الدورة: " + err.message;
              statusMsg.dataset.kind = "error";
            } finally {
              if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.removeAttribute("aria-busy");
              }
            }
          });
        }

        host.querySelectorAll("[data-action-calc]").forEach(btn => {
          btn.addEventListener("click", async () => {
            const id = btn.dataset.actionCalc;
            btn.disabled = true;
            btn.setAttribute("aria-busy", "true");
            const originalText = btn.textContent;
            btn.textContent = "جارٍ الاحتساب…";
            try {
              const res = await AwnHttp.data(`${base}/runs/${id}/calculate`, { method: "POST" });
              const left = (res.excluded || []).length;
              showFeedback(host, left ? `احتُسبت رواتب ${res.linesCount} موظف، وبقي ${left} موظف خارج المسير. راجع التفاصيل.` : `تم احتساب الرواتب بنجاح لـ ${res.linesCount} موظف.`, left ? "warning" : "success");
              await loadData();
              if (left) await loadRunDetails(id);
            } catch (err) {
              showFeedback(host, "فشل احتساب الرواتب: " + err.message, "error");
              btn.disabled = false;
              btn.removeAttribute("aria-busy");
              btn.textContent = originalText;
            }
          });
        });

        host.querySelectorAll("[data-action-submit]").forEach(btn => {
          btn.addEventListener("click", async () => {
            const id = btn.dataset.actionSubmit;
            let left = 0;
            try { left = ((await AwnHttp.data(`${base}/runs/${id}`)).excluded || []).length; } catch { left = 0; }
            const confirmed = await confirmModal(
              "تقديم المسير للاعتماد",
              (left ? `تنبيه: ${left} موظف نشط خارج هذا المسير لعدم وجود بنود راتب سارية. ` : "") + "هل أنت متأكد من تقديم هذا المسير؟ يعتمده مسؤول نظام آخر لم يشارك في إعداده.",
              "تقديم للاعتماد"
            );
            if (!confirmed) return;
            btn.disabled = true;
            btn.setAttribute("aria-busy", "true");
            try {
              await AwnHttp.data(`${base}/runs/${id}/decision`, {
                method: "POST",
                body: JSON.stringify({ action: "submit" })
              });
              showFeedback(host, "تم تقديم المسير للاعتماد بنجاح.", "success");
              loadData();
            } catch (err) {
              showFeedback(host, "تعذر تقديم المسير: " + err.message, "error");
              btn.disabled = false;
              btn.removeAttribute("aria-busy");
            }
          });
        });

        host.querySelectorAll("[data-action-approve]").forEach(btn => {
          btn.addEventListener("click", async () => {
            const id = btn.dataset.actionApprove;
            const confirmed = await confirmModal(
              "الاعتماد الرسمي للمسير",
              "هل تؤكد اعتماد هذا المسير رسمياً؟ سيتم تجميد البنود محاسبياً ولا يمكن التعديل بعدها.",
              "اعتماد رسمي"
            );
            if (!confirmed) return;
            btn.disabled = true;
            btn.setAttribute("aria-busy", "true");
            try {
              await AwnHttp.data(`${base}/runs/${id}/decision`, {
                method: "POST",
                body: JSON.stringify({ action: "approve" })
              });
              showFeedback(host, "تم اعتماد المسير رسمياً وتجميد البنود محاسبياً.", "success");
              loadData();
            } catch (err) {
              showFeedback(host, "تعذر اعتماد المسير: " + err.message, "error");
              btn.disabled = false;
              btn.removeAttribute("aria-busy");
            }
          });
        });

        host.querySelectorAll("[data-action-pay]").forEach(btn => {
          btn.addEventListener("click", async () => {
            const id = btn.dataset.actionPay;
            const confirmed = await confirmModal(
              "صرف الرواتب وتحويل المستحقات",
              "هل تؤكد صرف الرواتب وتحويل المستحقات للموظفين؟",
              "صرف الرواتب"
            );
            if (!confirmed) return;
            btn.disabled = true;
            btn.setAttribute("aria-busy", "true");
            try {
              await AwnHttp.data(`${base}/runs/${id}/decision`, {
                method: "POST",
                body: JSON.stringify({ action: "pay" })
              });
              showFeedback(host, "تم تحويل وصرف الرواتب بنجاح.", "success");
              loadData();
            } catch (err) {
              showFeedback(host, "تعذر إتمام الصرف: " + err.message, "error");
              btn.disabled = false;
              btn.removeAttribute("aria-busy");
            }
          });
        });

        host.querySelectorAll("[data-action-cancel]").forEach(btn => {
          btn.addEventListener("click", async () => {
            const id = btn.dataset.actionCancel;
            const confirmed = await confirmModal(
              "إلغاء دورة الرواتب",
              "هل أنت متأكد من رغبتك بإلغاء دورة الرواتب هذه؟",
              "إلغاء الدورة",
              true
            );
            if (!confirmed) return;
            btn.disabled = true;
            btn.setAttribute("aria-busy", "true");
            try {
              await AwnHttp.data(`${base}/runs/${id}/decision`, {
                method: "POST",
                body: JSON.stringify({ action: "cancel" })
              });
              showFeedback(host, "تم إلغاء دورة الرواتب.", "info");
              loadData();
            } catch (err) {
              showFeedback(host, "تعذر إلغاء المسير: " + err.message, "error");
              btn.disabled = false;
              btn.removeAttribute("aria-busy");
            }
          });
        });
      }

      host.querySelectorAll("[data-action-view]").forEach(btn => {
        btn.addEventListener("click", async () => {
          const id = btn.dataset.actionView;
          await loadRunDetails(id);
        });
      });
    }

    async function loadRunDetails(id) {
      const detailsHost = host.querySelector("[data-run-details-host]");
      if (!detailsHost) return;
      detailsHost.innerHTML = `
        <div class="payroll-card payroll-details-card">
          <p role="status" class="payroll-msg" data-kind="loading">جارٍ تحميل بنود المسير…</p>
        </div>
      `;
      try {
        const d = await AwnHttp.data(`${base}/runs/${id}`);
        const run = d.run;
        const lines = d.lines || [];

        detailsHost.innerHTML = `
          <div class="payroll-card payroll-details-card">
            <div class="payroll-header-row">
              <div>
                <h2 class="pr-heading payroll-title">تفاصيل مسير الرواتب #${run.runNo} (${dateStr(run.periodStart)} — ${dateStr(run.periodEnd)})</h2>
                <p class="payroll-subtitle">الحالة: <span class="status-pill status-${esc(run.status)}">${esc(runStatusLabels[run.status] || run.status)}</span> | العملة: <span class="payroll-ltr-num">${esc(run.currencyCode)}</span></p>
              </div>
              <button type="button" class="awn-btn awn-btn--secondary" data-action-close-details>إغلاق التفاصيل</button>
            </div>

            ${excludedNotice(d.excluded)}
            ${lines.length === 0 ? `
              <p class="payroll-subtitle">لا توجد بنود محتسبة في هذا المسير بعد. اضغط على "احتساب آلي" لاحتساب رواتب الموظفين.</p>
            ` : `
              <div class="payroll-table-wrap">
                <table class="payroll-table">
                  <caption class="sr-only">تفاصيل بنود مسير الرواتب</caption>
                  <thead>
                    <tr>
                      <th scope="col">الرقم الوظيفي</th>
                      <th scope="col">الموظف</th>
                      <th scope="col">إجمالي الاستحقاق</th>
                      <th scope="col">إجمالي الاستقطاع</th>
                      <th scope="col">صافي الراتب</th>
                      <th scope="col">تفاصيل البنود (Breakdown)</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${lines.map(l => {
                      let bkd = [];
                      try { bkd = JSON.parse(l.breakdownJson); } catch (e) {}
                      return `
                        <tr>
                          <td><span class="payroll-ltr-num">${esc(l.employeeNumber)}</span></td>
                          <td><strong>${esc(l.employeeName)}</strong></td>
                          <td class="payroll-cell-earning"><span class="payroll-ltr-num">${numFmt(l.grossAmount)}</span> ${esc(l.currencyCode)}</td>
                          <td class="payroll-cell-deduction"><span class="payroll-ltr-num">${numFmt(l.deductionAmount)}</span> ${esc(l.currencyCode)}</td>
                          <td class="payroll-cell-net"><span class="payroll-ltr-num">${numFmt(l.netAmount)}</span> ${esc(l.currencyCode)}</td>
                          <td>
                            ${bkd.map(b => `
                              <span class="payroll-breakdown-tag ${b.type === 'earning' ? 'payroll-breakdown-earning' : 'payroll-breakdown-deduction'}">
                                ${esc(b.name)}: ${b.type === 'earning' ? '+' : '-'}<span class="payroll-ltr-num">${numFmt(b.amount)}</span>
                              </span>
                            `).join("")}
                          </td>
                        </tr>
                      `;
                    }).join("")}
                  </tbody>
                </table>
              </div>
            `}
          </div>
        `;

        detailsHost.querySelector("[data-action-close-details]").addEventListener("click", () => {
          detailsHost.innerHTML = "";
        });

        detailsHost.scrollIntoView({ behavior: (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) ? "auto" : "smooth" });
      } catch (err) {
        detailsHost.innerHTML = `
          <div class="payroll-card payroll-details-card">
            <p class="payroll-msg" data-kind="error" role="alert">تعذر عرض التفاصيل: ${esc(err.message)}</p>
          </div>
        `;
      }
    }

    await loadData();
  }

  // =========================================================================
  // 2. Mount Contracts & Salary Structure (عقود الكادر وبنود الراتب)
  // =========================================================================
  async function mountContracts(host, { school, role }) {
    if (!host) return;
    const base = `/api/payroll/${school}`;
    host.innerHTML = `
      <div class="payroll-workspace">
        <div class="payroll-card">
          <p role="status" class="payroll-msg" data-kind="loading">جارٍ تحميل عقود الموظفين وبنود الرواتب…</p>
        </div>
      </div>
    `;

    let activeTab = "contracts"; // "contracts" | "salaries" | "components" | "create_contract"
    let contracts = [];
    let components = [];
    let employees = [];
    let schoolToday = "";
    let editingContract = null;
    let salaryEmployee = null;

    async function loadData() {
      try {
        const [cRes, compRes, empRes] = await Promise.all([
          AwnHttp.data(`${base}/contracts?limit=50`),
          AwnHttp.data(`${base}/components`),
          AwnHttp.data(`${base}/employees`)
        ]);
        contracts = cRes.records || [];
        components = compRes.records || [];
        employees = empRes.records || [];
        schoolToday = String(empRes.today || "").slice(0, 10);
      } catch (err) {
        host.innerHTML = `
          <div class="payroll-workspace">
            <div class="payroll-card">
              <p class="payroll-msg" data-kind="error" role="alert">تعذر تحميل بيانات العقود: ${esc(err.message)}</p>
            </div>
          </div>
        `;
        return;
      }
      renderShell();
    }

    // Each active employee, whether they have a contract and salary items today, and their items.
    function renderSalaries(container, canManage) {
      const firstOfMonth = schoolToday ? schoolToday.slice(0, 8) + "01" : "";
      container.innerHTML = `
        <div class="payroll-card">
          <h2 class="pr-heading">رواتب الموظفين وبنودها</h2>
          <p class="payroll-subtitle">يدخل الموظف مسير الرواتب إذا كانت له بنود راتب سارية طوال فترة المسير.</p>
          ${employees.length === 0 ? `<p class="payroll-subtitle">لا يوجد موظفون نشطون في المدرسة.</p>` : `
          <div class="payroll-table-wrap">
            <table class="payroll-table">
              <caption class="sr-only">الموظفون النشطون وبنود رواتبهم</caption>
              <thead><tr><th scope="col">الموظف</th><th scope="col">الرقم الوظيفي</th><th scope="col">العقد</th><th scope="col">البنود السارية اليوم</th><th scope="col">الإجراءات</th></tr></thead>
              <tbody>
                ${employees.map((emp) => `
                  <tr>
                    <td><strong>${esc(emp.name)}</strong></td>
                    <td><span class="payroll-ltr-num">${esc(emp.employeeNumber || "—")}</span></td>
                    <td>${emp.hasContract ? '<span class="status-pill status-active">سارٍ</span>' : '<span class="status-pill status-cancelled">بلا عقد سارٍ</span>'}</td>
                    <td>${emp.currentItems ? `<span class="payroll-ltr-num">${emp.currentItems}</span> بند` : '<span class="status-pill status-cancelled">لا بنود — خارج المسير</span>'}</td>
                    <td><button type="button" class="payroll-action-btn" data-salary-employee="${esc(emp.id)}">بنود الراتب</button></td>
                  </tr>`).join("")}
              </tbody>
            </table>
          </div>`}
          <div data-salary-host></div>
        </div>`;

      const salaryHost = container.querySelector("[data-salary-host]");
      async function openEmployee(id) {
        salaryEmployee = employees.find((emp) => String(emp.id) === String(id)) || null;
        if (!salaryEmployee) return;
        salaryHost.innerHTML = '<p role="status" class="payroll-msg" data-kind="loading">جارٍ تحميل بنود الراتب…</p>';
        let items = [];
        try { items = (await AwnHttp.data(`${base}/employees/${id}/components`)).records || []; }
        catch (err) { salaryHost.innerHTML = `<p class="payroll-msg" data-kind="error" role="alert">تعذر تحميل البنود: ${esc(err.message)}</p>`; return; }
        salaryHost.innerHTML = `
          <section class="payroll-details-card" aria-labelledby="salary-items-title">
            <h4 id="salary-items-title">بنود راتب ${esc(salaryEmployee.name)}</h4>
            ${items.length ? `
              <div class="payroll-table-wrap"><table class="payroll-table">
                <caption class="sr-only">بنود راتب الموظف</caption>
                <thead><tr><th scope="col">البند</th><th scope="col">النوع</th><th scope="col">المبلغ</th><th scope="col">يسري من</th><th scope="col">حتى</th></tr></thead>
                <tbody>${items.map((it) => `<tr><td>${esc(it.name)}</td><td>${it.componentType === "earning" ? "استحقاق" : "استقطاع"}</td><td><span class="payroll-ltr-num">${numFmt(it.amount)}</span> ${esc(it.currencyCode)}</td><td>${dateStr(it.effectiveFrom)}</td><td>${it.effectiveTo ? dateStr(it.effectiveTo) : "مفتوح"}</td></tr>`).join("")}</tbody>
              </table></div>` : '<p class="payroll-subtitle">لا توجد بنود راتب لهذا الموظف بعد.</p>'}
            ${canManage ? `
              <form class="payroll-form" data-form-salary-item>
                <div class="payroll-form-grid">
                  <div class="payroll-field">
                    <label for="salary-component">البند <span aria-hidden="true">*</span></label>
                    <select id="salary-component" name="salaryComponentId" required class="payroll-control">
                      <option value="">اختر البند</option>
                      ${components.map((comp) => `<option value="${esc(comp.id)}">${esc(comp.name)} (${comp.componentType === "earning" ? "استحقاق" : "استقطاع"})</option>`).join("")}
                    </select>
                  </div>
                  <div class="payroll-field">
                    <label for="salary-amount">المبلغ الشهري <span aria-hidden="true">*</span></label>
                    <input id="salary-amount" type="number" name="amount" min="0" step="0.001" required class="payroll-control" dir="ltr">
                  </div>
                  <div class="payroll-field">
                    <label for="salary-currency">العملة <span aria-hidden="true">*</span></label>
                    <input id="salary-currency" name="currencyCode" value="${esc(items[0]?.currencyCode || "JOD")}" required maxlength="3" minlength="3" class="payroll-control" dir="ltr">
                  </div>
                  <div class="payroll-field">
                    <label for="salary-from">يسري من <span aria-hidden="true">*</span></label>
                    <input id="salary-from" type="date" name="effectiveFrom" value="${esc(firstOfMonth)}" required class="payroll-control">
                  </div>
                  <div class="payroll-field">
                    <label for="salary-to">حتى (اختياري)</label>
                    <input id="salary-to" type="date" name="effectiveTo" class="payroll-control">
                  </div>
                </div>
                <div class="payroll-btn-group"><button type="submit" class="awn-btn awn-btn--primary" data-submit-btn>إضافة البند</button></div>
                <p data-salary-status role="status" class="payroll-msg"></p>
              </form>` : ""}
          </section>`;
        const form = salaryHost.querySelector("[data-form-salary-item]");
        form?.addEventListener("submit", async (event) => {
          event.preventDefault();
          const status = form.querySelector("[data-salary-status]"), button = form.querySelector("[data-submit-btn]");
          const fd = new FormData(form);
          button.disabled = true;
          status.textContent = "جارٍ حفظ البند…"; status.dataset.kind = "loading";
          try {
            await AwnHttp.data(`${base}/employees/${id}/components`, { method: "POST", body: JSON.stringify({
              id: null, employeeId: id, salaryComponentId: fd.get("salaryComponentId"), amount: Number(fd.get("amount")),
              currencyCode: String(fd.get("currencyCode") || "").trim().toUpperCase(), effectiveFrom: fd.get("effectiveFrom"), effectiveTo: fd.get("effectiveTo") || null
            }) });
            if (window.AwnUnsavedDrafts) window.AwnUnsavedDrafts.markClean(form);
            employees = (await AwnHttp.data(`${base}/employees`)).records || employees;
            showFeedback(host, "حُفظ بند الراتب.", "success");
            renderSalaries(container, canManage);
            await openEmployeeIn(container, id);
          } catch (err) {
            status.textContent = "تعذر حفظ البند: " + err.message; status.dataset.kind = "error";
            button.disabled = false;
          }
        });
        salaryHost.scrollIntoView({ block: "nearest" });
      }
      container.querySelectorAll("[data-salary-employee]").forEach((btn) => btn.addEventListener("click", () => openEmployee(btn.dataset.salaryEmployee)));
      container.openEmployee = openEmployee;
    }
    // Re-open an employee's items after the tab re-renders.
    function openEmployeeIn(container, id) { return container.openEmployee?.(id); }

    function renderShell() {
      const canManage = role === "admin";

      host.innerHTML = `
        <div class="payroll-workspace">
          <nav class="payroll-tabs" aria-label="أقسام عقود العمل وبنود الرواتب">
            <button type="button" class="payroll-tab-btn ${activeTab === "contracts" ? "active" : ""}" data-tab="contracts" aria-pressed="${activeTab === "contracts" ? "true" : "false"}">سجل عقود العمل</button>
            <button type="button" class="payroll-tab-btn ${activeTab === "salaries" ? "active" : ""}" data-tab="salaries" aria-pressed="${activeTab === "salaries" ? "true" : "false"}">رواتب الموظفين وبنودها</button>
            <button type="button" class="payroll-tab-btn ${activeTab === "components" ? "active" : ""}" data-tab="components" aria-pressed="${activeTab === "components" ? "true" : "false"}">دليل بنود الرواتب والبدلات</button>
            ${canManage ? `<button type="button" class="payroll-tab-btn ${activeTab === "create_contract" ? "active" : ""}" data-tab="create_contract" aria-pressed="${activeTab === "create_contract" ? "true" : "false"}">+ توثيق عقد جديد</button>` : ""}
          </nav>
          <div data-tab-content></div>
        </div>
      `;

      host.querySelectorAll("[data-tab]").forEach(btn => {
        btn.addEventListener("click", () => {
          if (window.AwnUnsavedDrafts && !window.AwnUnsavedDrafts.confirmLeave(host)) return;
          if (btn.dataset.tab === "create_contract" && activeTab !== "create_contract") {
            editingContract = null;
          }
          activeTab = btn.dataset.tab;
          renderShell();
          renderContent();
        });
      });

      renderContent();
    }

    function renderContent() {
      const container = host.querySelector("[data-tab-content]");
      if (!container) return;
      const canManage = role === "admin";

      if (activeTab === "contracts") {
        container.innerHTML = `
          <div class="payroll-card">
            <h2 class="pr-heading">عقود الكادر الإداري والتعليمي</h2>
            ${contracts.length === 0 ? `
              <p class="payroll-subtitle">لا توجد عقود مسجلة حالياً في المدرسة.</p>
            ` : `
              <div class="payroll-table-wrap">
                <table class="payroll-table">
                  <caption class="sr-only">قائمة عقود الكادر الإداري والتعليمي</caption>
                  <thead>
                    <tr>
                      <th scope="col">رقم العقد</th>
                      <th scope="col">الموظف</th>
                      <th scope="col">الرقم الوظيفي</th>
                      <th scope="col">نوع العقد</th>
                      <th scope="col">تاريخ البداية</th>
                      <th scope="col">تاريخ النهاية</th>
                      <th scope="col">الحالة</th>
                      ${canManage ? `<th scope="col">الإجراءات</th>` : ""}
                    </tr>
                  </thead>
                  <tbody>
                    ${contracts.map(c => `
                      <tr>
                        <td><strong><span class="payroll-ltr-num">${esc(c.contractNumber)}</span></strong></td>
                        <td>${esc(c.employeeName)}</td>
                        <td><span class="payroll-ltr-num">${esc(c.employeeNumber)}</span></td>
                        <td>${esc(contractTypeLabels[c.contractType] || c.contractType)}</td>
                        <td>${dateStr(c.startDate)}</td>
                        <td>${dateStr(c.endDate)}</td>
                        <td><span class="status-pill status-${esc(c.status)}">${esc(contractStatusLabels[c.status] || c.status)}</span></td>
                        ${canManage ? `
                          <td>
                            <button type="button" class="payroll-action-btn" data-action-edit-contract="${esc(c.id)}">تعديل</button>
                          </td>
                        ` : ""}
                      </tr>
                    `).join("")}
                  </tbody>
                </table>
              </div>
            `}
          </div>
        `;

        if (canManage) {
          container.querySelectorAll("[data-action-edit-contract]").forEach(btn => {
            btn.addEventListener("click", () => {
              const target = contracts.find(x => String(x.id) === String(btn.dataset.actionEditContract));
              if (!target) return;
              editingContract = target;
              activeTab = "create_contract";
              renderShell();
            });
          });
        }
      } else if (activeTab === "salaries") {
        renderSalaries(container, canManage);
      } else if (activeTab === "components") {
        container.innerHTML = `
          <div class="payroll-card">
            <div class="payroll-header-row">
              <h2 class="pr-heading payroll-title">دليل بنود الرواتب والبدلات والاستقطاعات المعتمدة</h2>
            </div>
            <div class="payroll-table-wrap">
              <table class="payroll-table">
                <caption class="sr-only">دليل بنود الرواتب والبدلات والاستقطاعات المعتمدة</caption>
                <thead>
                  <tr>
                    <th scope="col">رمز البند</th>
                    <th scope="col">اسم البند</th>
                    <th scope="col">النوع</th>
                  </tr>
                </thead>
                <tbody>
                  ${components.map(comp => `
                    <tr>
                      <td><code><span class="payroll-ltr-num">${esc(comp.code)}</span></code></td>
                      <td><strong>${esc(comp.name)}</strong></td>
                      <td>
                        <span class="status-pill ${comp.componentType === 'earning' ? 'status-active' : 'status-cancelled'}">
                          ${comp.componentType === 'earning' ? 'استحقاق (إضافة)' : 'استقطاع (خصم)'}
                        </span>
                      </td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
            </div>
          </div>
        `;
      } else if (activeTab === "create_contract") {
        const ec = editingContract;
        const startVal = ec && ec.startDate ? String(ec.startDate).slice(0, 10) : "";
        const endVal = ec && ec.endDate ? String(ec.endDate).slice(0, 10) : "";
        container.innerHTML = `
          <div class="payroll-card">
            <h2 class="pr-heading">${ec ? `تعديل عقد العمل: ${esc(ec.contractNumber)}` : "توثيق عقد عمل جديد لموظف"}</h2>
            <form class="payroll-form" data-form-contract>
              <input type="hidden" name="id" value="${esc(ec?.id || "")}">
              <input type="hidden" name="revision" value="${esc(ec?.revision || "")}">
              <div class="payroll-form-grid">
                <div class="payroll-field">
                  <label for="contract-employee-id">الموظف <span aria-hidden="true">*</span></label>
                  <select id="contract-employee-id" name="employeeId" required class="payroll-control">
                    <option value="">اختر الموظف</option>
                    ${employees.map((emp) => `<option value="${esc(emp.id)}" ${String(ec?.employeeId || "") === String(emp.id) ? "selected" : ""}>${esc(emp.name)}${emp.employeeNumber ? " · " + esc(emp.employeeNumber) : ""}${emp.hasContract ? "" : " — بلا عقد سارٍ"}</option>`).join("")}
                    ${ec && !employees.some((emp) => String(emp.id) === String(ec.employeeId)) ? `<option value="${esc(ec.employeeId)}" selected>${esc(ec.employeeName)}</option>` : ""}
                  </select>
                </div>
                <div class="payroll-field">
                  <label for="contract-number">رقم العقد الرسمي <span aria-hidden="true">*</span></label>
                  <input id="contract-number" type="text" name="contractNumber" value="${esc(ec?.contractNumber || "")}" required placeholder="مثال: CNT-2026-001" class="payroll-control">
                </div>
                <div class="payroll-field">
                  <label for="contract-type">نوع العقد <span aria-hidden="true">*</span></label>
                  <select id="contract-type" name="contractType" required class="payroll-control">
                    <option value="full_time" ${ec?.contractType === "full_time" ? "selected" : ""}>دوام كامل (Full-Time)</option>
                    <option value="part_time" ${ec?.contractType === "part_time" ? "selected" : ""}>دوام جزئي (Part-Time)</option>
                    <option value="fixed_term" ${ec?.contractType === "fixed_term" ? "selected" : ""}>محدد المدة (Fixed-Term)</option>
                    <option value="temporary" ${ec?.contractType === "temporary" ? "selected" : ""}>مؤقت (Temporary)</option>
                  </select>
                </div>
                <div class="payroll-field">
                  <label for="contract-status">الحالة <span aria-hidden="true">*</span></label>
                  <select id="contract-status" name="status" required class="payroll-control">
                    <option value="active" ${ec?.status === "active" ? "selected" : ""}>سارٍ ونشط</option>
                    <option value="draft" ${ec?.status === "draft" ? "selected" : ""}>مسودة</option>
                    <option value="expired" ${ec?.status === "expired" ? "selected" : ""}>منتهٍ</option>
                    <option value="terminated" ${ec?.status === "terminated" ? "selected" : ""}>مفسوخ</option>
                    <option value="archived" ${ec?.status === "archived" ? "selected" : ""}>مؤرشف</option>
                  </select>
                </div>
                <div class="payroll-field">
                  <label for="contract-start-date">تاريخ بداية العقد <span aria-hidden="true">*</span></label>
                  <input id="contract-start-date" type="date" name="startDate" value="${esc(startVal)}" required class="payroll-control">
                </div>
                <div class="payroll-field">
                  <label for="contract-end-date">تاريخ نهاية العقد (اختياري)</label>
                  <input id="contract-end-date" type="date" name="endDate" value="${esc(endVal)}" class="payroll-control">
                </div>
              </div>
              <div class="payroll-btn-group">
                <button type="submit" class="awn-btn awn-btn--primary" data-submit-btn>${ec ? "حفظ تعديلات العقد" : "حفظ وتوثيق العقد"}</button>
                <button type="reset" class="awn-btn awn-btn--secondary">إعادة تعيين</button>
              </div>
              <p data-contract-status role="status" class="payroll-msg"></p>
            </form>
          </div>
        `;

        const form = container.querySelector("[data-form-contract]");
        if (form) {
          form.addEventListener("submit", async (e) => {
            e.preventDefault();
            const statusEl = form.querySelector("[data-contract-status]");
            const submitBtn = form.querySelector("[data-submit-btn]");
            if (submitBtn) {
              submitBtn.disabled = true;
              submitBtn.setAttribute("aria-busy", "true");
            }
            statusEl.textContent = "جارٍ حفظ العقد…";
            statusEl.dataset.kind = "loading";

            const fd = new FormData(form);
            const idVal = (fd.get("id") || "").trim();
            const revVal = (fd.get("revision") || "").trim();
            const payload = {
              id: idVal || null,
              revision: idVal ? revVal : null,
              employeeId: fd.get("employeeId"),
              contractNumber: fd.get("contractNumber").trim(),
              contractType: fd.get("contractType"),
              status: fd.get("status"),
              startDate: fd.get("startDate"),
              endDate: fd.get("endDate") || null,
              documentFileObjectId: ec?.documentFileId || null
            };

            try {
              await AwnHttp.data(`${base}/contracts`, {
                method: "POST",
                body: JSON.stringify(payload)
              });
              if (window.AwnUnsavedDrafts) window.AwnUnsavedDrafts.markClean(form);
              editingContract = null;
              statusEl.textContent = "تم توثيق العقد بنجاح!";
              statusEl.dataset.kind = "success";
              showFeedback(host, statusEl.textContent, "success");
              setTimeout(async () => {
                await loadData();
                activeTab = "contracts";
                renderShell();
              }, 800);
            } catch (err) {
              statusEl.textContent = "فشل حفظ العقد: " + err.message;
              statusEl.dataset.kind = "error";
            } finally {
              if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.removeAttribute("aria-busy");
              }
            }
          });
        }
      }
    }

    await loadData();
  }

  // =========================================================================
  // 3. Mount Employee Self-Service Payslips (كشوفات الراتب الذاتية)
  // =========================================================================
  async function mountMyPayslips(host, { school }) {
    if (!host) return;
    const base = `/api/payroll/${school}`;
    host.innerHTML = `
      <div class="payroll-workspace">
        <div class="payroll-card">
          <p role="status" class="payroll-msg" data-kind="loading">جارٍ تحميل كشوفات راتبك الشخصية…</p>
        </div>
      </div>
    `;

    try {
      const res = await AwnHttp.data(`${base}/my-payslips`);
      const records = res.records || [];

      if (records.length === 0) {
        host.innerHTML = `
          <div class="payroll-workspace">
            <div class="payroll-card">
              <h2 class="pr-heading">كشوفات الراتب الشخصية</h2>
              <p class="payroll-subtitle">لا توجد كشوفات رواتب معتمدة أو مصروفة لحسابك حالياً في هذه المدرسة.</p>
            </div>
          </div>
        `;
        return;
      }

      host.innerHTML = `
        <div class="payroll-workspace">
          <div class="payroll-card">
            <h2>كشوفات الراتب المعتمدة</h2>
            <p class="payroll-subtitle">استعراض وطباعة تفاصيل المستحقات الشهرية والاستقطاعات وصافي الراتب المحول.</p>
          </div>

          ${records.map(p => {
            let bkd = [];
            try { bkd = JSON.parse(p.breakdownJson); } catch (e) {}
            const earnings = bkd.filter(b => b.type === "earning");
            const deductions = bkd.filter(b => b.type === "deduction");

            return `
              <div class="payslip-box">
                <div class="payslip-header">
                  <div>
                    <h2 class="pr-heading payroll-title">كشف راتب عن الفترة: ${dateStr(p.periodStart)} — ${dateStr(p.periodEnd)}</h2>
                    <p class="payroll-subtitle">دورة رقم: <span class="payroll-ltr-num">#${p.runNo}</span> | الحالة: <span class="status-pill status-${esc(p.runStatus)}">${esc(runStatusLabels[p.runStatus] || p.runStatus)}</span></p>
                  </div>
                  <div class="payslip-net-box">
                    <span class="payslip-net-label">صافي الراتب المستحق</span>
                    <div class="payslip-net-value"><span class="payroll-ltr-num">${numFmt(p.netAmount)}</span> ${esc(p.currencyCode)}</div>
                  </div>
                </div>

                <div class="payslip-sections">
                  <div class="payslip-col">
                    <h4>الاستحقاقات والبدلات (+)</h4>
                    ${earnings.length === 0 ? `<p class="payroll-subtitle">لا توجد بنود إضافية.</p>` : `
                      <table class="payslip-table">
                        <caption class="sr-only">تفاصيل الاستحقاقات والبدلات</caption>
                        <tbody>
                          ${earnings.map(e => `
                            <tr>
                              <td>${esc(e.name)}</td>
                              <td class="payroll-cell-earning">+<span class="payroll-ltr-num">${numFmt(e.amount)}</span> ${esc(p.currencyCode)}</td>
                            </tr>
                          `).join("")}
                          <tr class="payslip-total-row">
                            <td>إجمالي الاستحقاق</td>
                            <td class="payroll-cell-earning"><span class="payroll-ltr-num">${numFmt(p.grossAmount)}</span> ${esc(p.currencyCode)}</td>
                          </tr>
                        </tbody>
                      </table>
                    `}
                  </div>

                  <div class="payslip-col">
                    <h4>الاستقطاعات والخصومات (-)</h4>
                    ${deductions.length === 0 ? `<p class="payroll-subtitle">لا توجد استقطاعات مسجلة.</p>` : `
                      <table class="payslip-table">
                        <caption class="sr-only">تفاصيل الاستقطاعات والخصومات</caption>
                        <tbody>
                          ${deductions.map(d => `
                            <tr>
                              <td>${esc(d.name)}</td>
                              <td class="payroll-cell-deduction">-<span class="payroll-ltr-num">${numFmt(d.amount)}</span> ${esc(p.currencyCode)}</td>
                            </tr>
                          `).join("")}
                          <tr class="payslip-total-row">
                            <td>إجمالي الاستقطاع</td>
                            <td class="payroll-cell-deduction"><span class="payroll-ltr-num">${numFmt(p.deductionAmount)}</span> ${esc(p.currencyCode)}</td>
                          </tr>
                        </tbody>
                      </table>
                    `}
                  </div>
                </div>

                <div class="payslip-actions">
                  <button type="button" class="awn-btn awn-btn--secondary" onclick="window.print()">طباعة الكشف</button>
                </div>
              </div>
            `;
          }).join("")}
        </div>
      `;
    } catch (err) {
      const isUnlinked = err.status === 409 || String(err.message || "").includes("ربط حسابك بملف موظف");
      host.innerHTML = `
        <div class="payroll-workspace">
          <div class="payroll-card">
            ${isUnlinked ? `
              <div class="awn-empty">
                <h2 class="pr-heading">كشوفات الراتب الذاتية</h2>
                <p class="payroll-subtitle">${esc(err.message || "حسابك غير مرتبط بملف موظف فعال في المدرسة بعد.")}</p>
                <p class="awn-hint">تواصل مع إدارة المدرسة أو الموارد البشرية لربط حسابك بسجل وظيفي فعال.</p>
              </div>
            ` : `
              <p class="payroll-msg" data-kind="error" role="alert">تعذر تحميل كشوفات الراتب: ${esc(err.message)}</p>
            `}
          </div>
        </div>
      `;
    }
  }

  window.AwnPayroll = Object.freeze({
    mountPayroll,
    mountContracts,
    mountMyPayslips
  });
})();
