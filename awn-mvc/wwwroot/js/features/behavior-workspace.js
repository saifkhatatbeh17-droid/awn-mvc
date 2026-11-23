/* Behavior & Incidents Workspace - Awn MVC */
(() => {
  const esc = (v) => AwnUtils.escapeHtml(String(v ?? ""));
  const dateStr = (v) => v ? new Date(v).toLocaleDateString("ar-JO", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";

  const severityLabels = {
    low: "منخفضة",
    medium: "متوسطة",
    high: "مرتفعة",
    critical: "حرجة للغاية"
  };

  const statusLabels = {
    open: "مفتوح",
    investigating: "قيد التحقيق",
    follow_up: "تحت المتابعة",
    resolved: "معالج",
    closed: "مغلق"
  };

  const confidentialityLabels = {
    school: "مستوى المدرسة",
    restricted: "سري ومقيد",
    highly_restricted: "سري للغاية (الإدارة فقط)"
  };

  function showFeedback(host, msg, kind = "info") {
    if (window.AwnUI && typeof window.AwnUI.notify === "function") {
      window.AwnUI.notify(host, msg, kind);
    }
  }

  async function mount(host, { school, role, initialTab, student, canIncidents }) {
    if (!host) return;
    const base = `/api/behavior/${school}`;
    const canManageBehavior = Boolean(role && ["principal", "admin", "teacher"].includes(role));
    const canReadIncidents = (canIncidents !== undefined ? Boolean(canIncidents) : true) &&
      Boolean(role && ["principal", "supervisor"].includes(role));
    const canManageIncidents = canReadIncidents && Boolean(role && role === "principal");

    host.innerHTML = `
      <div class="behavior-workspace">
        <div class="behavior-card">
          <p role="status" class="behavior-msg" data-kind="loading">جارٍ تحميل بيانات السلوك والحوادث…</p>
        </div>
      </div>
    `;

    let options = { categories: [], classes: [], students: [], severities: [], confidentialityLevels: [], incidentStatuses: [] };
    try {
      options = await AwnHttp.data(`${base}/options`);
    } catch (e) {
      host.innerHTML = `
        <div class="behavior-workspace">
          <div class="behavior-card">
            <p class="behavior-msg" data-kind="error" role="alert">تعذر تحميل بيانات السلوك: ${esc(e.message)}</p>
          </div>
        </div>
      `;
      return;
    }

    let activeTab = initialTab || "ledger"; // "ledger" | "record" | "incidents" | "report"
    if (activeTab === "incidents" && !canReadIncidents) activeTab = "ledger";
    if (activeTab === "report" && !canManageIncidents) activeTab = "ledger";
    if (activeTab === "record" && !canManageBehavior) activeTab = "ledger";
    let entriesState = { records: [], total: 0, netPoints: null, classId: "", studentId: student || "" };
    let incidentsState = { records: [], total: 0, status: "", severity: "" };

    function renderShell() {
      host.innerHTML = `
        <div class="behavior-workspace">
          <nav class="behavior-tabs" aria-label="أقسام السلوك والحوادث">
            <button type="button" class="behavior-tab-btn ${activeTab === "ledger" ? "active" : ""}" data-tab="ledger" aria-pressed="${activeTab === "ledger" ? "true" : "false"}">سجل السلوك والتحفيز</button>
            ${canManageBehavior ? `<button type="button" class="behavior-tab-btn ${activeTab === "record" ? "active" : ""}" data-tab="record" aria-pressed="${activeTab === "record" ? "true" : "false"}">+ تسجيل ملاحظة / نقاط</button>` : ""}
            ${canReadIncidents ? `<button type="button" class="behavior-tab-btn ${activeTab === "incidents" ? "active" : ""}" data-tab="incidents" aria-pressed="${activeTab === "incidents" ? "true" : "false"}">الحوادث والمخالفات الحرجة</button>` : ""}
            ${canManageIncidents ? `<button type="button" class="behavior-tab-btn ${activeTab === "report" ? "active" : ""}" data-tab="report" aria-pressed="${activeTab === "report" ? "true" : "false"}">+ بلاغ عن واقعة</button>` : ""}
          </nav>
          <div data-tab-content></div>
        </div>
      `;

      host.querySelectorAll("[data-tab]").forEach(btn => {
        btn.addEventListener("click", () => {
          if (window.AwnUnsavedDrafts && !window.AwnUnsavedDrafts.confirmLeave(host)) return;
          activeTab = btn.dataset.tab;
          renderShell();
          loadTabContent();
        });
      });
    }

    async function loadTabContent() {
      const container = host.querySelector("[data-tab-content]");
      if (!container) return;

      if (activeTab === "ledger") {
        await loadLedger(container);
      } else if (activeTab === "record" && canManageBehavior) {
        renderRecordForm(container);
      } else if (activeTab === "incidents" && canReadIncidents) {
        await loadIncidents(container);
      } else if (activeTab === "report" && canManageIncidents) {
        renderReportForm(container);
      } else {
        activeTab = "ledger";
        await loadLedger(container);
      }
    }

    async function loadLedger(container) {
      const showFilters = Boolean(role && !["student", "parent"].includes(role));
      container.innerHTML = `
        <div class="behavior-card">
          ${showFilters ? `
            <div class="behavior-filters">
              <label for="filter-behavior-class">الشعبة الصفية
                <select id="filter-behavior-class" class="behavior-select" data-filter-class>
                  <option value="">جميع الشعب</option>
                  ${(options.classes || []).map(c => `<option value="${esc(c.id)}" ${entriesState.classId === c.id ? "selected" : ""}>${esc(c.name)}</option>`).join("")}
                </select>
              </label>
              <label for="filter-behavior-student">الطالب
                <select id="filter-behavior-student" class="behavior-select" data-filter-student>
                  <option value="">جميع الطلبة</option>
                  ${(options.students || []).map(st => `<option value="${esc(st.id)}" ${String(entriesState.studentId) === String(st.id) ? "selected" : ""}>${esc(st.name)} (${esc(st.number || "")})</option>`).join("")}
                </select>
              </label>
              <button type="button" class="awn-btn awn-btn--primary" data-action-filter>تطبيق التصفية</button>
            </div>
          ` : ""}
          <div data-ledger-body><p role="status" class="behavior-msg" data-kind="loading">جارٍ تحميل السجلات…</p></div>
        </div>
      `;

      const filterBtn = container.querySelector("[data-action-filter]");
      if (filterBtn) {
        const classSel = container.querySelector("[data-filter-class]");
        const studentSel = container.querySelector("[data-filter-student]");
        filterBtn.addEventListener("click", async () => {
          entriesState.classId = classSel ? classSel.value : "";
          entriesState.studentId = studentSel ? studentSel.value : "";
          await refreshLedgerTable(container.querySelector("[data-ledger-body]"));
        });
      }

      await refreshLedgerTable(container.querySelector("[data-ledger-body]"));
    }

    // cursor: append the next page to the rows already shown instead of reloading the first page.
    async function refreshLedgerTable(target, cursor = null) {
      try {
        let url = `${base}/entries?limit=50`;
        if (entriesState.classId) url += `&classId=${encodeURIComponent(entriesState.classId)}`;
        if (entriesState.studentId) url += `&studentId=${encodeURIComponent(entriesState.studentId)}`;
        if (cursor) url += `&cursor=${encodeURIComponent(cursor)}`;
        const res = await AwnHttp.data(url);
        entriesState.records = cursor ? [...entriesState.records, ...(res.records || [])] : (res.records || []);
        entriesState.nextCursor = res.nextCursor || null;
        if (!cursor) entriesState.total = res.total || 0;
        entriesState.netPoints = res.netPoints;

        let summaryHtml = "";
        if (entriesState.netPoints !== null && entriesState.netPoints !== undefined) {
          const ptClass = entriesState.netPoints > 0 ? "positive" : entriesState.netPoints < 0 ? "negative" : "neutral";
          summaryHtml = `
            <div class="behavior-summary-bar">
              <span>صافي نقاط السلوك للطالب المختار:</span>
              <span class="points-badge ${ptClass} behavior-summary-points"><span class="behavior-ltr-num">${entriesState.netPoints > 0 ? "+" : ""}${entriesState.netPoints}</span></span>
            </div>
          `;
        }

        if (entriesState.records.length === 0) {
          target.innerHTML = `${summaryHtml}<p class="behavior-subtitle">لا توجد قيود سلوكية مسجلة وفق التصفية الحالية.</p>`;
          return;
        }

        target.innerHTML = `
          ${summaryHtml}
          <div class="behavior-table-wrap">
            <table class="behavior-table">
              <caption class="sr-only">سجل قيود السلوك والتحفيز</caption>
              <thead>
                <tr>
                  <th scope="col">التاريخ</th>
                  <th scope="col">الطالب</th>
                  <th scope="col">التصنيف</th>
                  <th scope="col">النقاط</th>
                  <th scope="col">الملاحظة</th>
                  <th scope="col">المسجل</th>
                  ${canManageBehavior ? `<th scope="col">الإجراء</th>` : ""}
                </tr>
              </thead>
              <tbody>
                ${entriesState.records.map(r => {
                  const ptsClass = r.points > 0 ? "positive" : "negative";
                  const isReversal = !!r.reversesId;
                  const isReversed = !!r.isReversed;
                  return `
                    <tr class="${isReversed ? "is-reversed" : ""}">
                      <td><span class="behavior-ltr-num">${dateStr(r.occurredAt)}</span></td>
                      <td><strong>${esc(r.studentName)}</strong> <small>(<span class="behavior-ltr-num">${esc(r.studentNumber)}</span>)</small></td>
                      <td>${esc(r.categoryName)}</td>
                      <td>
                        <span class="points-badge ${ptsClass}">
                          <span class="behavior-ltr-num">${r.points > 0 ? "+" : ""}${r.points}</span>
                        </span>
                        ${isReversal ? `<span class="reversed-tag">قيد عكسي</span>` : ""}
                        ${isReversed ? `<span class="reversed-tag">تم إلغاؤه</span>` : ""}
                      </td>
                      <td>${esc(r.note)}</td>
                      <td><small>${esc(r.recordedBy || "—")}</small></td>
                      ${canManageBehavior ? `
                        <td>
                          ${!isReversal && !isReversed ? `<button type="button" class="awn-btn awn-btn--danger awn-btn--sm" data-reverse-id="${esc(r.id)}">إلغاء القيد</button>` : "—"}
                        </td>
                      ` : ""}
                    </tr>
                  `;
                }).join("")}
              </tbody>
            </table>
          </div>
          ${entriesState.nextCursor ? '<button type="button" class="awn-btn awn-btn--secondary behavior-load-more" data-more-entries>عرض المزيد من القيود</button>' : ""}
        `;

        target.querySelector("[data-more-entries]")?.addEventListener("click", (event) => {
          event.currentTarget.disabled = true;
          refreshLedgerTable(target, entriesState.nextCursor);
        });
        target.querySelectorAll("[data-reverse-id]").forEach(btn => {
          btn.addEventListener("click", async () => {
            const entryId = btn.dataset.reverseId;
            const reason = window.prompt("أدخل سبب إلغاء هذا القيد السلوكي:");
            if (!reason || !reason.trim()) return;

            try {
              btn.disabled = true;
              btn.setAttribute("aria-busy", "true");
              await AwnHttp.post(`${base}/entries/${entryId}/reverse`, { reason: reason.trim() });
              showFeedback(host, "تم إلغاء القيد السلوكي بنجاح.", "success");
              await refreshLedgerTable(target);
            } catch (err) {
              showFeedback(host, "تعذر إلغاء القيد: " + err.message, "error");
              btn.disabled = false;
              btn.removeAttribute("aria-busy");
            }
          });
        });
      } catch (err) {
        target.innerHTML = `<p class="behavior-msg" data-kind="error" role="alert">تعذر جلب السجلات: ${esc(err.message)}</p>`;
      }
    }

    function renderRecordForm(container) {
      const studentsList = options.students || [];
      container.innerHTML = `
        <div class="behavior-card">
          <h3>تسجيل نقطة أو ملاحظة سلوكية للطالب</h3>
          <p class="behavior-subtitle">يتم إسناد النقاط والملاحظات بصورة رسمية في السجل مع الاحتفاظ بختم التدقيق وهوية المسجل.</p>
          <form class="behavior-form" data-form-record>
            <div class="behavior-field">
              <label for="rec-student-select">الطالب <span aria-hidden="true">*</span></label>
              ${studentsList.length > 0 ? `
                <select id="rec-student-select" name="studentId" required class="behavior-control">
                  <option value="">اختر الطالب…</option>
                  ${studentsList.map(st => `<option value="${esc(st.id)}">${esc(st.name)} (${esc(st.number || "")})</option>`).join("")}
                </select>
              ` : `
                <input id="rec-student-select" type="text" name="studentId" required placeholder="أدخل معرّف الطالب UUID" class="behavior-control">
              `}
            </div>
            <div class="behavior-field">
              <label for="rec-cat-select">نوع وتصنيف السلوك <span aria-hidden="true">*</span></label>
              <select id="rec-cat-select" name="categoryId" required class="behavior-control">
                <option value="">اختر التصنيف…</option>
                ${(options.categories || []).map(c => `
                  <option value="${esc(c.id)}" data-pts="${c.defaultPoints}">
                    ${esc(c.name)} (${c.defaultPoints > 0 ? "+" : ""}${c.defaultPoints} نقطة)
                  </option>
                `).join("")}
              </select>
            </div>
            <div class="behavior-field">
              <label for="rec-points-input">النقاط المحتسبة <span aria-hidden="true">*</span></label>
              <input id="rec-points-input" type="number" name="points" required value="1" min="-100" max="100" class="behavior-control">
            </div>
            <div class="behavior-field">
              <label for="rec-occurred-input">تاريخ ووقت الواقعة</label>
              <input id="rec-occurred-input" type="datetime-local" name="occurredAt" class="behavior-control">
            </div>
            <div class="behavior-field">
              <label for="rec-note-input">ملاحظة وتفاصيل السلوك <span aria-hidden="true">*</span></label>
              <textarea id="rec-note-input" name="note" rows="3" required maxlength="2000" placeholder="اكتب تفاصيل الملاحظة أو سبب منح النقاط…" class="behavior-control"></textarea>
            </div>
            <div class="behavior-btn-group">
              <button type="submit" class="awn-btn awn-btn--primary" data-submit-btn>حفظ في السجل</button>
              <button type="reset" class="awn-btn awn-btn--secondary">إعادة تعيين</button>
            </div>
            <p data-record-status role="status" class="behavior-msg"></p>
          </form>
        </div>
      `;

      const form = container.querySelector("[data-form-record]");
      const catSelect = form.querySelector('[name="categoryId"]');
      const ptsInput = form.querySelector('[name="points"]');

      catSelect.addEventListener("change", () => {
        const opt = catSelect.selectedOptions[0];
        if (opt && opt.dataset.pts) {
          ptsInput.value = opt.dataset.pts;
        }
      });

      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const statusEl = form.querySelector("[data-record-status]");
        const submitBtn = form.querySelector("[data-submit-btn]");
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.setAttribute("aria-busy", "true");
        }
        statusEl.textContent = "جارٍ الحفظ…";
        statusEl.dataset.kind = "loading";

        const formData = new FormData(form);
        const payload = {
          studentId: String(formData.get("studentId") || "").trim(),
          categoryId: formData.get("categoryId"),
          points: parseInt(formData.get("points"), 10),
          note: String(formData.get("note") || "").trim(),
          occurredAt: formData.get("occurredAt") ? new Date(formData.get("occurredAt")).toISOString() : null
        };

        try {
          await AwnHttp.post(`${base}/entries`, payload);
          if (window.AwnUnsavedDrafts) window.AwnUnsavedDrafts.markClean(form);
          statusEl.textContent = "تم حفظ القيد السلوكي بنجاح!";
          statusEl.dataset.kind = "success";
          form.reset();
        } catch (err) {
          statusEl.textContent = "فشل الحفظ: " + err.message;
          statusEl.dataset.kind = "error";
        } finally {
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.removeAttribute("aria-busy");
          }
        }
      });
    }

    async function loadIncidents(container) {
      container.innerHTML = `
        <div class="behavior-card">
          <div class="behavior-filters">
            <label for="filter-incident-status">حالة الواقعة
              <select id="filter-incident-status" class="behavior-select" data-filter-incident-status>
                <option value="">جميع الحالات</option>
                ${(options.incidentStatuses || []).map(st => `<option value="${esc(st)}" ${incidentsState.status === st ? "selected" : ""}>${esc(statusLabels[st] || st)}</option>`).join("")}
              </select>
            </label>
            <label for="filter-incident-severity">مستوى الخطورة
              <select id="filter-incident-severity" class="behavior-select" data-filter-incident-severity>
                <option value="">جميع المستويات</option>
                ${(options.severities || []).map(sev => `<option value="${esc(sev)}" ${incidentsState.severity === sev ? "selected" : ""}>${esc(severityLabels[sev] || sev)}</option>`).join("")}
              </select>
            </label>
            <button type="button" class="awn-btn awn-btn--primary" data-action-incident-filter>تطبيق التصفية</button>
          </div>
          <div data-incidents-body><p role="status" class="behavior-msg" data-kind="loading">جارٍ تحميل الحوادث…</p></div>
        </div>
      `;

      const stSel = container.querySelector("[data-filter-incident-status]");
      const sevSel = container.querySelector("[data-filter-incident-severity]");
      container.querySelector("[data-action-incident-filter]").addEventListener("click", async () => {
        incidentsState.status = stSel.value;
        incidentsState.severity = sevSel.value;
        await refreshIncidentsTable(container.querySelector("[data-incidents-body]"));
      });

      await refreshIncidentsTable(container.querySelector("[data-incidents-body]"));
    }

    async function refreshIncidentsTable(target, cursor = null) {
      try {
        let url = `${base}/incidents?limit=50`;
        if (incidentsState.status) url += `&status=${encodeURIComponent(incidentsState.status)}`;
        if (incidentsState.severity) url += `&severity=${encodeURIComponent(incidentsState.severity)}`;

        if (cursor) url += `&cursor=${encodeURIComponent(cursor)}`;
        const res = await AwnHttp.data(url);
        incidentsState.records = cursor ? [...incidentsState.records, ...(res.records || [])] : (res.records || []);
        incidentsState.nextCursor = res.nextCursor || null;

        if (incidentsState.records.length === 0) {
          target.innerHTML = `<p class="behavior-subtitle">لا توجد حوادث مسجلة وفق التصفية المختارة.</p>`;
          return;
        }

        target.innerHTML = `
          <div class="behavior-table-wrap">
            <table class="behavior-table">
              <caption class="sr-only">قائمة الحوادث والمخالفات الحرجة</caption>
              <thead>
                <tr>
                  <th scope="col">تاريخ الواقعة</th>
                  <th scope="col">الرمز/التصنيف</th>
                  <th scope="col">الخطورة</th>
                  <th scope="col">السرية</th>
                  <th scope="col">الحالة</th>
                  <th scope="col">ملخص الواقعة</th>
                  <th scope="col">الأطراف</th>
                  <th scope="col">المبلّغ</th>
                </tr>
              </thead>
              <tbody>
                ${incidentsState.records.map(r => `
                  <tr>
                    <td><span class="behavior-ltr-num">${dateStr(r.occurredAt)}</span></td>
                    <td><code><span class="behavior-ltr-num">${esc(r.categoryCode)}</span></code></td>
                    <td><span class="severity-badge severity-${esc(r.severity)}">${esc(severityLabels[r.severity] || r.severity)}</span></td>
                    <td><small>${esc(confidentialityLabels[r.confidentiality] || r.confidentiality)}</small></td>
                    <td><span class="status-badge status-${esc(r.status)}">${esc(statusLabels[r.status] || r.status)}</span></td>
                    <td><strong>${esc(r.summary)}</strong>${r.followUp ? `<br><small class="behavior-subtitle">متابعة: ${esc(r.followUp)}</small>` : ""}</td>
                    <td><span class="behavior-ltr-num">${r.partyCount}</span> طرف</td>
                    <td><small>${esc(r.reportedBy || "—")}</small></td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
          ${incidentsState.nextCursor ? '<button type="button" class="awn-btn awn-btn--secondary behavior-load-more" data-more-incidents>عرض المزيد من الحوادث</button>' : ""}
        `;
        target.querySelector("[data-more-incidents]")?.addEventListener("click", (event) => {
          event.currentTarget.disabled = true;
          refreshIncidentsTable(target, incidentsState.nextCursor);
        });
      } catch (err) {
        target.innerHTML = `<p class="behavior-msg" data-kind="error" role="alert">تعذر جلب الحوادث: ${esc(err.message)}</p>`;
      }
    }

    function renderReportForm(container) {
      container.innerHTML = `
        <div class="behavior-card">
          <h3>تسجيل بلاغ عن واقعة / حادث مدرسي</h3>
          <p class="behavior-subtitle">يُستخدم هذا النموذج لتوثيق المشكلات السلوكية الكبرى، الحوادث، أو التحقيقات الطلابية الميدانية بدرجة سرية محددة.</p>
          <form class="behavior-form" data-form-incident>
            <div class="behavior-field">
              <label for="inc-occurred-input">تاريخ ووقت الواقعة <span aria-hidden="true">*</span></label>
              <input id="inc-occurred-input" type="datetime-local" name="occurredAt" required class="behavior-control">
            </div>
            <div class="behavior-field">
              <label for="inc-cat-input">رمز تصنيف الواقعة <span aria-hidden="true">*</span></label>
              <input id="inc-cat-input" type="text" name="categoryCode" required placeholder="مثال: altercation, vandalism, safety_hazard" class="behavior-control">
            </div>
            <div class="behavior-form-grid-2">
              <div class="behavior-field">
                <label for="inc-severity-select">درجة الخطورة <span aria-hidden="true">*</span></label>
                <select id="inc-severity-select" name="severity" required class="behavior-control">
                  ${(options.severities || []).map(sev => `<option value="${esc(sev)}">${esc(severityLabels[sev] || sev)}</option>`).join("")}
                </select>
              </div>
              <div class="behavior-field">
                <label for="inc-conf-select">مستوى السرية <span aria-hidden="true">*</span></label>
                <select id="inc-conf-select" name="confidentiality" required class="behavior-control">
                  ${(options.confidentialityLevels || []).map(c => `<option value="${esc(c)}">${esc(confidentialityLabels[c] || c)}</option>`).join("")}
                </select>
              </div>
            </div>
            <div class="behavior-field">
              <label for="inc-summary-input">ملخص الواقعة <span aria-hidden="true">*</span></label>
              <textarea id="inc-summary-input" name="summary" rows="3" required maxlength="2000" placeholder="صف ما حدث بدقة وموضوعية…" class="behavior-control"></textarea>
            </div>
            <div class="behavior-field">
              <label for="inc-followup-input">ملاحظات المتابعة الأولية (اختياري)</label>
              <textarea id="inc-followup-input" name="followUp" rows="2" maxlength="3000" placeholder="الإجراءات المتخذة فورياً أو التوصيات…" class="behavior-control"></textarea>
            </div>
            <div class="behavior-btn-group">
              <button type="submit" class="awn-btn awn-btn--primary" data-submit-btn>حفظ البلاغ</button>
              <button type="reset" class="awn-btn awn-btn--secondary">إعادة تعيين</button>
            </div>
            <p data-incident-status role="status" class="behavior-msg"></p>
          </form>
        </div>
      `;

      const form = container.querySelector("[data-form-incident]");
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const statusEl = form.querySelector("[data-incident-status]");
        const submitBtn = form.querySelector("[data-submit-btn]");
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.setAttribute("aria-busy", "true");
        }
        statusEl.textContent = "جارٍ حفظ البلاغ…";
        statusEl.dataset.kind = "loading";

        const formData = new FormData(form);
        const payload = {
          occurredAt: new Date(formData.get("occurredAt")).toISOString(),
          categoryCode: String(formData.get("categoryCode") || "").trim(),
          severity: formData.get("severity"),
          confidentiality: formData.get("confidentiality"),
          summary: String(formData.get("summary") || "").trim(),
          followUp: formData.get("followUp")?.trim() || null,
          parties: []
        };

        try {
          await AwnHttp.post(`${base}/incidents`, payload);
          if (window.AwnUnsavedDrafts) window.AwnUnsavedDrafts.markClean(form);
          statusEl.textContent = "تم تسجيل البلاغ بنجاح!";
          statusEl.dataset.kind = "success";
          form.reset();
        } catch (err) {
          statusEl.textContent = "فشل تسجيل البلاغ: " + err.message;
          statusEl.dataset.kind = "error";
        } finally {
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.removeAttribute("aria-busy");
          }
        }
      });
    }

    renderShell();
    await loadTabContent();
  }

  window.AwnBehavior = Object.freeze({ mount });
})();
