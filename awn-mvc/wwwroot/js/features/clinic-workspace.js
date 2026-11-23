// Clinic & School Health Workspace - Awn School ERP
(function () {
  "use strict";

  const esc = (v) =>
    String(v ?? "").replace(
      /[&<>"']/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
    );

  async function mountClinic(host, ctx) {
    const school = ctx.school;
    let activeTab = "encounters"; // encounters, profiles
    let encounters = [];
    let encountersCursor = null;
    let profiles = [];
    let studentsOptions = [];

    function renderShell() {
      host.innerHTML = `
        <div class="cl-workspace">
          <header class="cl-card">
            <h2 class="cl-title">
              <span class="material-symbols-outlined" aria-hidden="true">medical_services</span>
              العيادة والصحة المدرسية
            </h2>
            <p class="cl-subtitle">
              إدارة السجلات الطبية للطلبة، وتوثيق الحالات الصحية الطارئة، ومتابعة زيارات العيادة المدرسية مع الحفاظ التام على الخصوصية الطبية.
            </p>
          </header>

          <nav class="cl-tabs" aria-label="أقسام العيادة والصحة المدرسية">
            <button type="button" class="cl-tab-btn ${activeTab === 'encounters' ? 'active' : ''}" data-cl-tab="encounters" aria-pressed="${activeTab === 'encounters' ? 'true' : 'false'}">
              <span class="material-symbols-outlined" aria-hidden="true">stethoscope</span>
              زيارات العيادة اليومية
            </button>
            <button type="button" class="cl-tab-btn ${activeTab === 'profiles' ? 'active' : ''}" data-cl-tab="profiles" aria-pressed="${activeTab === 'profiles' ? 'true' : 'false'}">
              <span class="material-symbols-outlined" aria-hidden="true">health_and_safety</span>
              الملفات الصحية وخطة الطوارئ
            </button>
          </nav>

          <div id="cl-feedback" aria-live="polite"></div>
          <div id="cl-tab-content"></div>
        </div>
      `;

      host.querySelectorAll("[data-cl-tab]").forEach((btn) => {
        btn.addEventListener("click", () => {
          if (window.AwnUnsavedDrafts && !window.AwnUnsavedDrafts.confirmLeave(host)) return;
          activeTab = btn.dataset.clTab;
          host.querySelectorAll("[data-cl-tab]").forEach((b) => {
            b.classList.toggle("active", b === btn);
            b.setAttribute("aria-pressed", b === btn ? "true" : "false");
          });
          loadTab();
        });
      });

      loadOptions().then(() => loadTab());
    }

    async function loadOptions() {
      try {
        const res = await AwnHttp.data(`/api/clinic/${school}/options`);
        studentsOptions = res.students || [];
      } catch (e) {
        console.warn("Failed to load clinic options", e);
      }
    }

    function showFeedback(msg, isError = false) {
      if (window.AwnUI && typeof window.AwnUI.notify === "function") {
        window.AwnUI.notify(host, msg, isError ? "error" : "success");
        return;
      }
      const el = host.querySelector("#cl-feedback");
      if (!el) return;
      el.innerHTML = `<div class="cl-status-banner ${isError ? 'error' : 'success'}">${esc(msg)}</div>`;
      setTimeout(() => { if (el) el.innerHTML = ""; }, 5000);
    }

    async function loadTab() {
      const container = host.querySelector("#cl-tab-content");
      if (!container) return;
      container.innerHTML = `<div class="cl-card"><p class="cl-empty-state">جارٍ تحميل البيانات…</p></div>`;

      try {
        if (activeTab === "encounters") {
          await loadEncountersView(container);
        } else if (activeTab === "profiles") {
          await loadProfilesView(container);
        }
      } catch (err) {
        container.innerHTML = `<div class="cl-card"><p class="cl-error-text" role="alert">تعذر تحميل البيانات: ${esc(err.message)}</p></div>`;
      }
    }

    // =========================================================================
    // 1. Encounters View (زيارات وسجلات العيادة اليومية)
    // =========================================================================
    // cursor: append the next page to the visits already shown.
    async function loadEncountersView(container, cursor = null) {
      const res = await AwnHttp.data(`/api/clinic/${school}/encounters?limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
      encounters = cursor ? [...encounters, ...(res.records || [])] : (res.records || []);
      encountersCursor = res.nextCursor || null;

      container.innerHTML = `
        <div class="cl-card">
          <div class="cl-header-row">
            <h3>سجل زيارات العيادة المدرسية</h3>
            <button type="button" class="cl-btn cl-btn-primary" id="cl-new-enc-btn">
              <span class="material-symbols-outlined" aria-hidden="true">add</span> تسجيل مراجعة طبية جديدة
            </button>
          </div>

          ${encounters.length === 0 ? `
            <p class="cl-empty-state">لا توجد زيارات مسجلة للعيادة حالياً.</p>
          ` : `
            <div class="cl-table-wrap">
              <table class="cl-table">
                <caption class="sr-only">سجل مراجعات وزيارات العيادة المدرسية اليومية</caption>
                <thead>
                  <tr>
                    <th scope="col">وقت الزيارة</th>
                    <th scope="col">الرقم الأكاديمي</th>
                    <th scope="col">اسم الطالب</th>
                    <th scope="col">الأعراض / الشكوى</th>
                    <th scope="col">التشخيص المبدئي</th>
                    <th scope="col">الإجراء الطبي المتخذ</th>
                    <th scope="col">المسؤول الطبي</th>
                    <th scope="col">الخصوصية</th>
                  </tr>
                </thead>
                <tbody>
                  ${encounters.map((e) => `
                    <tr>
                      <td><span class="cl-ltr-code">${esc(new Date(e.occurredAt).toLocaleString("ar-SA", { dateStyle: "short", timeStyle: "short" }))}</span></td>
                      <td><span class="cl-ltr-code">${esc(e.studentNumber || "—")}</span></td>
                      <td><strong>${esc(e.studentName)}</strong></td>
                      <td>${esc(e.symptoms || "—")}</td>
                      <td>${esc(e.assessment || "—")}</td>
                      <td>${esc(e.actionTaken || "—")}</td>
                      <td>${esc(e.clinicianName || "—")}</td>
                      <td>
                        ${e.restrictedFlag ? `
                          <span class="cl-badge cl-badge-danger">
                            <span class="material-symbols-outlined" aria-hidden="true">lock</span>
                            سري للغاية
                          </span>
                        ` : `
                          <span class="cl-badge cl-badge-neutral">اعتيادي</span>
                        `}
                      </td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
            </div>
          `}
          ${encountersCursor ? '<button type="button" class="cl-btn cl-btn-secondary" data-more-encounters>عرض المزيد من الزيارات</button>' : ""}
        </div>

        <div id="cl-enc-dialog"></div>
      `;

      container.querySelector("[data-more-encounters]")?.addEventListener("click", async (event) => {
        const button = event.currentTarget;
        button.disabled = true;
        const dialog = container.querySelector("#cl-enc-dialog"); // an open "new visit" form survives the re-render
        try {
          await loadEncountersView(container, encountersCursor);
          if (dialog) container.querySelector("#cl-enc-dialog")?.replaceWith(dialog);
        } catch { button.disabled = false; }
      });
      const newEncBtn = container.querySelector("#cl-new-enc-btn");
      if (newEncBtn) {
        newEncBtn.addEventListener("click", openNewEncounterDialog);
      }
    }

    function openNewEncounterDialog() {
      const dialog = host.querySelector("#cl-enc-dialog");
      if (!dialog) return;

      dialog.innerHTML = `
        <div class="cl-card cl-dialog-card">
          <h4>تسجيل زيارة عيادة جديدة</h4>
          <form id="cl-new-enc-form">
            <div class="cl-form-grid">
              <div class="cl-form-group">
                <label for="enc-std">الطالب المراجع *</label>
                <select id="enc-std" class="cl-select" required>
                  <option value="">-- اختر الطالب --</option>
                  ${studentsOptions.map((s) => `<option value="${esc(s.id)}">${esc(s.name)} (${esc(s.code || "—")})</option>`).join("")}
                </select>
              </div>
              <div class="cl-form-group">
                <label for="enc-time">وقت الزيارة *</label>
                <input type="datetime-local" id="enc-time" class="cl-input" required />
              </div>
              <div class="cl-form-group cl-form-group--full">
                <label for="enc-sym">الأعراض والشكوى الطبية</label>
                <textarea id="enc-sym" class="cl-textarea" rows="2" placeholder="وصف الأعراض التي يشكو منها الطالب..."></textarea>
              </div>
              <div class="cl-form-group cl-form-group--full">
                <label for="enc-asm">التشخيص المبدئي والملاحظات</label>
                <textarea id="enc-asm" class="cl-textarea" rows="2" placeholder="حرارة، فحص سريري، قياس ضغط..."></textarea>
              </div>
              <div class="cl-form-group cl-form-group--full">
                <label for="enc-act">الإجراء المتخذ والعلاج</label>
                <textarea id="enc-act" class="cl-textarea" rows="2" placeholder="إعطاء خافض حرارة، راحة في السرير، إشعار ولي الأمر، تحويل للمستشفى..."></textarea>
              </div>
              <div class="cl-form-group cl-form-group--row">
                <input type="checkbox" id="enc-rst" class="cl-checkbox" />
                <label for="enc-rst" class="cl-checkbox-label">
                  ملف طبي محمي بالسرية التامة (لا يظهر إلا للمسؤول الطبي للعيادة)
                </label>
              </div>
            </div>
            <div class="cl-actions">
              <button type="button" class="cl-btn cl-btn-secondary" id="cl-cancel-enc-btn">إلغاء</button>
              <button type="submit" class="cl-btn cl-btn-primary" data-enc-submit>حفظ وتوثيق الزيارة</button>
            </div>
          </form>
        </div>
      `;

      // Default current time in local timezone
      const now = new Date();
      now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
      dialog.querySelector("#enc-time").value = now.toISOString().slice(0, 16);

      dialog.querySelector("#cl-cancel-enc-btn").addEventListener("click", () => {
        dialog.innerHTML = "";
      });

      const encForm = dialog.querySelector("#cl-new-enc-form");
      encForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const symptoms = dialog.querySelector("#enc-sym").value.trim();
        const assessment = dialog.querySelector("#enc-asm").value.trim();
        const actionTaken = dialog.querySelector("#enc-act").value.trim();

        if (!symptoms && !assessment && !actionTaken) {
          showFeedback("يجب تعبئة الأعراض أو التشخيص أو الإجراء الطبي المتخذ على الأقل.", true);
          return;
        }

        const submitBtn = encForm.querySelector("[data-enc-submit]");
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.setAttribute("aria-busy", "true");
        }

        const payload = {
          studentId: dialog.querySelector("#enc-std").value,
          occurredAtUtc: new Date(dialog.querySelector("#enc-time").value).toISOString(),
          symptoms: symptoms || null,
          assessment: assessment || null,
          actionTaken: actionTaken || null,
          restrictedFlag: dialog.querySelector("#enc-rst").checked
        };

        try {
          await AwnHttp.post(`/api/clinic/${school}/encounters`, payload);
          if (window.AwnUnsavedDrafts) window.AwnUnsavedDrafts.markClean(encForm);
          showFeedback("تم تسجيل الزيارة الطبية بنجاح.");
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
    // 2. Medical Profiles View (الملفات الطبية وخطة الطوارئ)
    // =========================================================================
    async function loadProfilesView(container) {
      const res = await AwnHttp.data(`/api/clinic/${school}/profiles`);
      profiles = res.records || [];

      container.innerHTML = `
        <div class="cl-card">
          <div class="cl-header-row">
            <h3>الملفات الصحية وخطة الطوارئ للطلبة</h3>
            <button type="button" class="cl-btn cl-btn-primary" id="cl-new-prof-btn">
              <span class="material-symbols-outlined" aria-hidden="true">add</span> إضافة / تحديث ملف صحي
            </button>
          </div>

          ${profiles.length === 0 ? `
            <p class="cl-empty-state">لا توجد ملفات صحية مسجلة للطلبة حالياً.</p>
          ` : `
            <div class="cl-table-wrap">
              <table class="cl-table">
                <caption class="sr-only">الملفات الصحية وخطط الطوارئ للطلبة</caption>
                <thead>
                  <tr>
                    <th scope="col">الرقم الأكاديمي</th>
                    <th scope="col">اسم الطالب</th>
                    <th scope="col">الحساسية الموثقة</th>
                    <th scope="col">الأمراض المزمنة</th>
                    <th scope="col">خطة الطوارئ الصحية</th>
                    <th scope="col">هاتف واتصال الطوارئ</th>
                    <th scope="col">آخر تحديث</th>
                  </tr>
                </thead>
                <tbody>
                  ${profiles.map((p) => `
                    <tr>
                      <td><span class="cl-ltr-code">${esc(p.studentNumber || "—")}</span></td>
                      <td><strong>${esc(p.studentName)}</strong></td>
                      <td>${p.allergies ? `<span class="cl-badge cl-badge-warning">${esc(p.allergies)}</span>` : '<span class="cl-none-tag">غير موثّق</span>'}</td>
                      <td>${p.chronicConditions ? `<span class="cl-badge cl-badge-danger">${esc(p.chronicConditions)}</span>` : '<span class="cl-none-tag">غير موثّق</span>'}</td>
                      <td>${esc(p.emergencyPlan || "—")}</td>
                      <td><strong><span class="cl-ltr-code">${esc(p.emergencyContact)}</span></strong></td>
                      <td><span class="cl-ltr-code">${esc(new Date(p.updatedAt).toLocaleDateString("ar-SA"))}</span></td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
            </div>
          `}
        </div>

        <div id="cl-prof-dialog"></div>
      `;

      const newProfBtn = container.querySelector("#cl-new-prof-btn");
      if (newProfBtn) {
        newProfBtn.addEventListener("click", openNewProfileDialog);
      }
    }

    function openNewProfileDialog() {
      const dialog = host.querySelector("#cl-prof-dialog");
      if (!dialog) return;

      dialog.innerHTML = `
        <div class="cl-card cl-dialog-card">
          <h4>إضافة أو تحديث الملف الصحي للطالب</h4>
          <div id="cl-prof-feedback" aria-live="polite"></div>
          <form id="cl-new-prof-form">
            <div class="cl-form-grid">
              <div class="cl-form-group">
                <label for="prof-std">الطالب *</label>
                <select id="prof-std" class="cl-select" required>
                  <option value="">-- اختر الطالب --</option>
                  ${studentsOptions.map((s) => `<option value="${esc(s.id)}">${esc(s.name)} (${esc(s.code || "—")})</option>`).join("")}
                </select>
              </div>
              <div class="cl-form-group">
                <label for="prof-emg">جهة وهاتف الطوارئ *</label>
                <input type="text" id="prof-emg" class="cl-input" placeholder="مثال: الوالد - 0791234567" required disabled />
              </div>
              <div class="cl-form-group cl-form-group--full">
                <label for="prof-alg">الحساسية (أطعمة، أدوية، لسعات حشرات)</label>
                <textarea id="prof-alg" class="cl-textarea" rows="2" placeholder="مثال: حساسية حادة من البنسلين، حساسية الفول السوداني..." disabled></textarea>
              </div>
              <div class="cl-form-group cl-form-group--full">
                <label for="prof-chr">الأمراض المزمنة (ربو، سكري، قلب...)</label>
                <textarea id="prof-chr" class="cl-textarea" rows="2" placeholder="مثال: سكري النوع الأول مع مضخة إنسولين..." disabled></textarea>
              </div>
              <div class="cl-form-group cl-form-group--full">
                <label for="prof-plan">خطة التدخل في حالات الطوارئ</label>
                <textarea id="prof-plan" class="cl-textarea" rows="2" placeholder="الخطوات الطبية العاجلة التي يجب اتخاذها فور ظهور نوبة أو وعكة..." disabled></textarea>
              </div>
            </div>
            <div class="cl-actions">
              <button type="button" class="cl-btn cl-btn-secondary" id="cl-cancel-prof-btn">إلغاء</button>
              <button type="submit" class="cl-btn cl-btn-primary" data-prof-submit disabled>حفظ الملف الصحي</button>
            </div>
          </form>
        </div>
      `;

      let currentLoadGen = 0;
      let selectedStudentId = "";
      let isSaving = false;

      const profForm = dialog.querySelector("#cl-new-prof-form");
      const stdSelect = dialog.querySelector("#prof-std");
      const emgInput = dialog.querySelector("#prof-emg");
      const algInput = dialog.querySelector("#prof-alg");
      const chrInput = dialog.querySelector("#prof-chr");
      const planInput = dialog.querySelector("#prof-plan");
      const submitBtn = dialog.querySelector("[data-prof-submit]");
      const cancelBtn = dialog.querySelector("#cl-cancel-prof-btn");
      const profFeedback = dialog.querySelector("#cl-prof-feedback");

      const clearFields = () => {
        emgInput.value = "";
        algInput.value = "";
        chrInput.value = "";
        planInput.value = "";
      };

      const setFieldsDisabled = (disabled) => {
        emgInput.disabled = disabled;
        algInput.disabled = disabled;
        chrInput.disabled = disabled;
        planInput.disabled = disabled;
        submitBtn.disabled = disabled;
      };

      async function loadStudentProfile(stdId) {
        if (profFeedback) profFeedback.innerHTML = "";
        clearFields();

        if (!stdId) {
          setFieldsDisabled(true);
          return;
        }

        // Prevent edits and submit while loading
        setFieldsDisabled(true);
        profForm.setAttribute("aria-busy", "true");
        const thisGen = ++currentLoadGen;

        try {
          const res = await AwnHttp.data(`/api/clinic/${school}/profiles/${encodeURIComponent(stdId)}`);

          // Reject stale / out-of-order responses or if form disconnected or student changed
          if (thisGen !== currentLoadGen || !profForm.isConnected || stdSelect.value !== stdId) {
            return;
          }

          if (res && res.profile) {
            emgInput.value = res.profile.emergencyContact || "";
            algInput.value = res.profile.allergies || "";
            chrInput.value = res.profile.chronicConditions || "";
            planInput.value = res.profile.emergencyPlan || "";
          }

          // Enable for editing
          setFieldsDisabled(false);
          if (window.AwnUnsavedDrafts) window.AwnUnsavedDrafts.markClean(profForm);
        } catch (err) {
          if (thisGen !== currentLoadGen || !profForm.isConnected || stdSelect.value !== stdId) {
            return;
          }

          const isNotFound = err.status === 404 || /not found|غير موجود/i.test(err.message || "");
          if (isNotFound) {
            // New profile for this student
            setFieldsDisabled(false);
            if (window.AwnUnsavedDrafts) window.AwnUnsavedDrafts.markClean(profForm);
          } else {
            // Real error: show explicit error banner with retry button, keep fields disabled to prevent saving corrupted/stale state
            setFieldsDisabled(true);
            if (profFeedback) {
              profFeedback.innerHTML = `
                <div class="cl-status-banner error" role="alert">
                  <span>تعذر تحميل الملف الصحي للطالب: ${esc(err.message || "خطأ في الاتصال")}</span>
                  <button type="button" class="cl-btn cl-btn-secondary cl-btn-sm" id="cl-retry-prof-btn">إعادة المحاولة</button>
                </div>
              `;
              const retryBtn = profFeedback.querySelector("#cl-retry-prof-btn");
              if (retryBtn) {
                retryBtn.addEventListener("click", () => loadStudentProfile(stdId));
              }
            }
          }
        } finally {
          if (thisGen === currentLoadGen && profForm.isConnected) {
            profForm.removeAttribute("aria-busy");
          }
        }
      }

      stdSelect.addEventListener("change", async (e) => {
        if (isSaving) {
          e.preventDefault();
          stdSelect.value = selectedStudentId;
          return;
        }

        const newStdId = e.target.value;
        if (newStdId === selectedStudentId) return;

        // Check unsaved drafts
        if (selectedStudentId && window.AwnUnsavedDrafts && !window.AwnUnsavedDrafts.confirmLeave(profForm)) {
          // Revert selector to previous student
          stdSelect.value = selectedStudentId;
          return;
        }

        selectedStudentId = newStdId;
        await loadStudentProfile(newStdId);
      });

      cancelBtn.addEventListener("click", () => {
        if (isSaving) return;
        if (window.AwnUnsavedDrafts && !window.AwnUnsavedDrafts.confirmLeave(profForm)) {
          return;
        }
        currentLoadGen++;
        dialog.innerHTML = "";
        if (newProfBtn && typeof newProfBtn.focus === "function") newProfBtn.focus();
      });

      profForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (isSaving) return;

        const stdId = stdSelect.value;
        if (!stdId) {
          showFeedback("يرجى اختيار طالب أولاً.", true);
          return;
        }

        const emg = emgInput.value.trim();
        if (!emg) {
          showFeedback("يرجى إدخال جهة وهاتف الطوارئ.", true);
          emgInput.focus();
          return;
        }

        isSaving = true;
        // Freeze entire form: disable all inputs, selector, cancel and submit buttons
        stdSelect.disabled = true;
        setFieldsDisabled(true);
        cancelBtn.disabled = true;
        submitBtn.disabled = true;
        submitBtn.setAttribute("aria-busy", "true");
        profForm.setAttribute("aria-busy", "true");

        const payload = {
          studentId: stdId,
          emergencyContact: emg,
          allergies: algInput.value.trim() || null,
          chronicConditions: chrInput.value.trim() || null,
          emergencyPlan: planInput.value.trim() || null
        };

        try {
          await AwnHttp.post(`/api/clinic/${school}/profiles`, payload);
          if (window.AwnUnsavedDrafts) window.AwnUnsavedDrafts.markClean(profForm);
          showFeedback("تم حفظ وتحديث الملف الصحي للطالب بنجاح.");
          currentLoadGen++;
          dialog.innerHTML = "";
          loadTab();
          if (newProfBtn && typeof newProfBtn.focus === "function") newProfBtn.focus();
        } catch (err) {
          showFeedback(err.message, true);
          // Unfreeze on error so user can fix and retry
          isSaving = false;
          stdSelect.disabled = false;
          setFieldsDisabled(false);
          cancelBtn.disabled = false;
          submitBtn.disabled = false;
          submitBtn.removeAttribute("aria-busy");
          profForm.removeAttribute("aria-busy");
        }
      });
    }

    renderShell();
  }

  window.AwnClinic = {
    mountClinic
  };
})();
