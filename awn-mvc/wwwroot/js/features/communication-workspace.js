/* Communication, Circulars, Appointments & Messaging Workspace - Awn MVC */
(() => {
  const esc = (v) => AwnUtils.escapeHtml(String(v ?? ""));
  const dateStr = (v) => v ? new Date(v).toLocaleDateString("ar-JO", { year: "numeric", month: "short", day: "numeric" }) : "—";
  const dateTimeStr = (v) => v ? new Date(v).toLocaleDateString("ar-JO", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";

  const statusLabels = {
    draft: "مسودة",
    published: "منشور ومُعتمد",
    archived: "مؤرشف"
  };

  const slotStatusLabels = {
    open: "متاح للحجز",
    closed: "محجوز",
    cancelled: "ملغى"
  };

  const apptStatusLabels = {
    booked: "محجوز ومؤكد",
    completed: "مكتمل ومُنفّذ",
    cancelled: "ملغى",
    no_show: "لم يحضر"
  };

  const roleLabels = {
    principal: "مدير المدرسة",
    supervisor: "مشرف تربوي",
    teacher: "معلم",
    school_admin: "إدارة مدرسية",
    receptionist: "الاستقبال والتسجيل",
    hr_officer: "الموارد البشرية",
    transport_officer: "مسؤول النقل",
    clinic_nurse: "العيادة المدرسية",
    parent: "ولي أمر",
    student: "طالب",
    admin: "مدير النظام"
  };

  function defaultExpiryDate() {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return d.toISOString().slice(0, 10);
  }

  function defaultSlotDate() {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toISOString().slice(0, 10);
  }

  // Nonblocking notifications
  function showFeedback(host, msg, kind = "info") {
    if (window.AwnUI && typeof window.AwnUI.notify === "function") {
      window.AwnUI.notify(host, msg, kind);
    }
  }

  // Safe confirmation modal
  async function confirmModal(title, body, confirmLabel = "تأكيد", danger = false) {
    if (window.AwnUI && typeof window.AwnUI.confirm === "function") {
      return await window.AwnUI.confirm({ title, body, confirmLabel, danger });
    }
    return true;
  }

  // =========================================================================
  // 1. Mount Circulars (التعاميم المدرسية)
  // =========================================================================
  async function mountCirculars(host, { school, role }) {
    if(role==="teacher")return AwnTeacherCommunication.mountCirculars(host,{school});
    if (!host) return;
    const base = `/api/communication/${school}`;
    host.innerHTML = `
      <div class="comm-workspace">
        <div class="comm-card">
          <p role="status" class="comm-msg" data-kind="loading">جارٍ تحميل التعاميم المدرسية…</p>
        </div>
      </div>
    `;

    let circulars = [];
    let audienceRoles = null;
    let filterStatus = "";

    async function loadData() {
      try {
        let url = `${base}/circulars?limit=50`;
        if (filterStatus) url += `&status=${encodeURIComponent(filterStatus)}`;
        const res = await AwnHttp.data(url);
        circulars = res?.records || [];
        if (audienceRoles === null && ["admin", "school_admin", "principal", "vice_principal"].includes(role)) {
          audienceRoles = (await AwnHttp.data(`${base}/circulars/audience-options`))?.roles || [];
        }
      } catch (err) {
        host.innerHTML = `
          <div class="comm-workspace">
            <div class="comm-card">
              <p class="comm-msg" data-kind="error" role="alert">تعذر تحميل التعاميم: ${esc(err.message)}</p>
            </div>
          </div>
        `;
        return;
      }
      render();
    }

    function render() {
      const canManage = ["admin", "school_admin", "principal", "vice_principal"].includes(role);
      host.innerHTML = `
        <div class="comm-workspace">
          <div class="comm-card">
            <div class="comm-header-row">
              <div class="comm-title-col">
                <h2 class="comm-title">التعاميم المدرسية والإشعارات الرسمية</h2>
                <p class="comm-subtitle">متابعة التعاميم الصادرة عن إدارة المدرسة وتأكيد الاطلاع والاستلام الموثق.</p>
              </div>
              <div class="comm-actions-row">
                ${canManage ? `
                  <label for="circular-filter-status" class="sr-only">تصفية التعاميم بحسب الحالة</label>
                  <select id="circular-filter-status" class="comm-select" data-filter-status>
                    <option value="" ${filterStatus === "" ? "selected" : ""}>جميع الحالات</option>
                    <option value="published" ${filterStatus === "published" ? "selected" : ""}>المنشورة فقط</option>
                    <option value="draft" ${filterStatus === "draft" ? "selected" : ""}>المسودات</option>
                  </select>
                  <button type="button" class="awn-btn awn-btn--primary" data-action-toggle-create>+ إنشاء تعميم جديد</button>
                ` : ""}
              </div>
            </div>
          </div>

          ${canManage ? `
            <div class="comm-card comm-create-section is-hidden" data-create-section>
              <h3>صياغة تعميم مدرسي جديد</h3>
              <form class="comm-form" data-form-create-circular><div class="comm-form-grid"><label>نوع التعميم<select name="eventKind" class="comm-control"><option value="notice">تعميم عام</option><option value="parent_meeting">اجتماع أولياء الأمور</option><option value="meeting">اجتماع مدرسي</option><option value="initiative">مبادرة / فعالية</option></select></label><label>بداية الفعالية — بتوقيت جهازك<input type="datetime-local" name="eventStartsAt" class="comm-control"></label><label>نهاية الفعالية — بتوقيت جهازك<input type="datetime-local" name="eventEndsAt" class="comm-control"></label><label>المكان<input name="eventLocation" maxlength="250" class="comm-control"></label></div>
                <div class="comm-form-grid">
                  <div class="comm-field">
                    <label for="circular-title-input">عنوان التعميم <span aria-hidden="true">*</span></label>
                    <input id="circular-title-input" type="text" name="title" required maxlength="300" placeholder="مثال: تعليمات امتحانات نهاية الفصل…" class="comm-control">
                  </div>
                  <div class="comm-field">
                    <label for="circular-audience-select">الفئة المستهدفة <span aria-hidden="true">*</span></label>
                    <select id="circular-audience-select" name="audienceType" required class="comm-control">
                      <option value="all_school">عموم المدرسة (الجميع)</option>
                      <option value="role">حسب الدور الوظيفي</option>
                    </select>
                  </div>
                  <div class="comm-field is-hidden" data-circular-role-field hidden>
                    <label for="circular-role-input">الدور المستهدف <span aria-hidden="true">*</span></label>
                    <select id="circular-role-input" name="roleId" class="comm-control" disabled>
                      <option value="">اختر الدور</option>
                      ${(audienceRoles || []).map(entry => `<option value="${esc(entry.id)}">${esc(entry.name)}</option>`).join("")}
                    </select>
                  </div>
                  <div class="comm-field">
                    <label for="circular-expires-input">تاريخ انتهاء الصلاحية <span aria-hidden="true">*</span></label>
                    <input id="circular-expires-input" type="date" name="expiresOn" required value="${defaultExpiryDate()}" class="comm-control">
                  </div>
                </div>
                <div class="comm-field">
                  <label for="circular-body-input">نص التعميم <span aria-hidden="true">*</span></label>
                  <textarea id="circular-body-input" name="body" rows="4" required maxlength="10000" placeholder="اكتب تفاصيل وبنود التعميم هنا…" class="comm-control"></textarea>
                </div>
                <div class="comm-btn-group">
                  <button type="submit" class="awn-btn awn-btn--primary" data-submit-action="published" data-submit-btn>نشر التعميم مباشرة</button>
                  <button type="submit" class="awn-btn awn-btn--secondary" data-submit-action="draft">حفظ كمسودة</button>
                  <button type="button" class="awn-btn awn-btn--secondary" data-action-cancel-create>إلغاء</button>
                </div>
                <p data-create-status role="status" class="comm-msg"></p>
              </form>
            </div>
          ` : ""}

          <div class="circulars-feed">
            ${circulars.length === 0 ? `
              <div class="comm-card">
                <p class="comm-subtitle">لا توجد تعاميم مدرسية مطابقة للمعايير المحددة حالياً.</p>
              </div>
            ` : circulars.map(c => {
              const acked = Boolean(c.isAcknowledged);
              return `
                <article class="circular-item">
                  <div class="circular-header">
                    <h3 class="circular-title">${esc(c.title)}</h3>
                    <div class="circular-header-badges">
                      <span class="status-pill status-${esc(c.status)}">${esc(statusLabels[c.status] || c.status)}</span>
                      <span class="circular-version-badge">الإصدار <span class="comm-ltr-time">${esc(c.version || 1)}</span></span>
                    </div>
                  </div>
                  <div class="circular-meta">
                    <span>الناشر: <strong>${esc(c.createdBy || "الإدارة المدرسية")}</strong></span>
                    <span>تاريخ النشر: <strong><span class="comm-ltr-time">${dateTimeStr(c.publishedAt || c.createdAt)}</span></strong></span>
                    ${c.expiresOn ? `<span>ساري حتى: <strong><span class="comm-ltr-time">${dateStr(c.expiresOn)}</span></strong></span>` : ""}
                  </div>
                  <div class="circular-body">${esc(c.body || "")}</div>
                  <div class="circular-footer">
                    <div class="circular-ack-count">
                      <span>إجمالي المؤكدين للاستلام: <strong><span class="comm-ltr-time">${esc(c.ackCount ?? 0)}</span></strong></span>
                    </div>
                    <div class="circular-footer-actions">
                      ${acked ? `
                        <span class="ack-badge read">✓ تم تأكيد الاطلاع والاستلام</span>
                      ` : c.status === "published" ? `
                        <button type="button" class="awn-btn awn-btn--primary" data-action-ack="${esc(c.id)}">تأكيد قراءة واستلام التعميم</button>
                      ` : ""}
                      ${canManage && c.status === "draft" ? `
                        <button type="button" class="awn-btn awn-btn--primary" data-action-publish="${esc(c.id)}">اعتماد ونشر التعميم</button>
                      ` : ""}
                    </div>
                  </div>
                </article>
              `;
            }).join("")}
          </div>
        </div>
      `;

      const filterSel = host.querySelector("[data-filter-status]");
      if (filterSel) {
        filterSel.addEventListener("change", () => {
          if (window.AwnUnsavedDrafts && !window.AwnUnsavedDrafts.confirmLeave(host)) {
            filterSel.value = filterStatus;
            return;
          }
          filterStatus = filterSel.value;
          loadData();
        });
      }

      if (canManage) {
        const toggleBtn = host.querySelector("[data-action-toggle-create]");
        const createSec = host.querySelector("[data-create-section]");
        const cancelBtn = host.querySelector("[data-action-cancel-create]");
        const form = host.querySelector("[data-form-create-circular]");
        if(form){
          const kind=form.querySelector('[name="eventKind"]');
          const fields=['eventStartsAt','eventEndsAt','eventLocation'].map(name=>form.querySelector('[name="'+name+'"]'));
          const sync=()=>{const event=kind.value!=='notice';for(const field of fields){field.disabled=!event;field.required=event;}};
          kind.addEventListener('change',sync);sync();
          form.querySelector('[name="eventEndsAt"]').addEventListener('change',e=>{const expiry=form.querySelector('[name="expiresOn"]');if(e.target.value.slice(0,10)>expiry.value)expiry.value=e.target.value.slice(0,10);});
        }


        if (toggleBtn && createSec) {
          toggleBtn.addEventListener("click", () => {
            if (!createSec.classList.contains("is-hidden") && window.AwnUnsavedDrafts && !window.AwnUnsavedDrafts.confirmLeave(createSec)) return;
            createSec.classList.toggle("is-hidden");
          });
        }
        if (cancelBtn && createSec) {
          cancelBtn.addEventListener("click", () => {
            if (window.AwnUnsavedDrafts && !window.AwnUnsavedDrafts.confirmLeave(createSec)) return;
            createSec.classList.add("is-hidden");
          });
        }

        if (form) {
          const audienceSelect = form.elements.namedItem("audienceType");
          const targetRole = form.elements.namedItem("roleId");
          audienceSelect.addEventListener("change", () => {
            const selected = audienceSelect.value === "role";
            const field = form.querySelector("[data-circular-role-field]");
            field.hidden = !selected; field.classList.toggle("is-hidden", !selected);
            targetRole.disabled = !selected; targetRole.required = selected;
          });
          let chosenStatus = "published";
          let savedCircularId = null;

          if (cancelBtn) {
            cancelBtn.addEventListener("click", () => {
              savedCircularId = null;
            });
          }

          form.querySelectorAll("button[type=submit]").forEach(btn => {
            btn.addEventListener("click", () => {
              chosenStatus = btn.dataset.submitAction;
            });
          });

          form.addEventListener("submit", async (e) => {
            e.preventDefault();
            const statusMsg = form.querySelector("[data-create-status]");
            const submitBtns = form.querySelectorAll("[type=submit]");
            submitBtns.forEach(b => {
              b.disabled = true;
              b.setAttribute("aria-busy", "true");
            });

            const isPublishingExisting = savedCircularId && chosenStatus === "published";
            statusMsg.textContent = isPublishingExisting ? "جارٍ حفظ التعديلات ونشر التعميم…" : "جارٍ حفظ التعميم…";
            statusMsg.dataset.kind = "loading";

            const fd = new FormData(form);
            const payload = {
              id: savedCircularId || null,
              title: String(fd.get("title") || "").trim(),
              body: String(fd.get("body") || "").trim(),
              expiresOn: String(fd.get("expiresOn") || defaultExpiryDate()),
              eventKind: String(fd.get("eventKind")||"notice"),
              eventStartsAt: fd.get("eventKind")!=="notice"&&fd.get("eventStartsAt")?new Date(fd.get("eventStartsAt")).toISOString():null,
              eventEndsAt: fd.get("eventKind")!=="notice"&&fd.get("eventEndsAt")?new Date(fd.get("eventEndsAt")).toISOString():null,
              eventLocation: fd.get("eventKind")!=="notice"?String(fd.get("eventLocation")||""):null,
              audiences: [
                {
                  audienceType: String(fd.get("audienceType") || "all_school"),
                  gradeLevelId: null,
                  classSectionId: null,
                  roleId: fd.get("audienceType") === "role" ? Number(fd.get("roleId")) || null : null
                }
              ]
            };

            let saveSucceeded = false;
            try {
              // Always save/update the draft with current form values
              const saved = await AwnHttp.post(`${base}/circulars`, payload);
              if (saved?.id) {
                savedCircularId = saved.id;
              }
              saveSucceeded = true;

              if (chosenStatus === "published" && savedCircularId) {
                await AwnHttp.post(`${base}/circulars/${savedCircularId}/publish`, {});
              }

              if (window.AwnUnsavedDrafts) window.AwnUnsavedDrafts.markClean(form);
              statusMsg.textContent = chosenStatus === "published" ? "تم حفظ ونشر التعميم بنجاح!" : "تم حفظ التعميم كمسودة.";
              statusMsg.dataset.kind = "success";
              savedCircularId = null;
              setTimeout(() => loadData(), 600);
            } catch (err) {
              if (saveSucceeded && chosenStatus === "published") {
                statusMsg.textContent = "حُفظت المسودة وتعذر نشرها: " + err.message;
                statusMsg.dataset.kind = "warning";
              } else {
                statusMsg.textContent = "فشل حفظ التعميم: " + err.message;
                statusMsg.dataset.kind = "error";
              }
            } finally {
              submitBtns.forEach(b => {
                b.disabled = false;
                b.removeAttribute("aria-busy");
              });
            }
          });
        }

        host.querySelectorAll("[data-action-publish]").forEach(btn => {
          btn.addEventListener("click", async () => {
            const id = btn.dataset.actionPublish;
            const confirmed = await confirmModal(
              "نشر التعميم",
              "هل تؤكد اعتماد ونشر هذا التعميم وإتاحته لجميع المعنيين؟",
              "اعتماد ونشر"
            );
            if (!confirmed) return;
            btn.disabled = true;
            btn.setAttribute("aria-busy", "true");
            try {
              await AwnHttp.post(`${base}/circulars/${id}/publish`, {});
              showFeedback(host, "تم نشر التعميم بنجاح.", "success");
              loadData();
            } catch (err) {
              showFeedback(host, "تعذر نشر التعميم: " + err.message, "error");
              btn.disabled = false;
              btn.removeAttribute("aria-busy");
            }
          });
        });
      }

      host.querySelectorAll("[data-action-ack]").forEach(btn => {
        btn.addEventListener("click", async () => {
          const id = btn.dataset.actionAck;
          btn.disabled = true;
          btn.setAttribute("aria-busy", "true");
          btn.textContent = "جارٍ التأكيد…";
          try {
            await AwnHttp.post(`${base}/circulars/${id}/acknowledge`, {});
            showFeedback(host, "تم تأكيد قراءة واستلام التعميم بنجاح.", "success");
            loadData();
          } catch (err) {
            showFeedback(host, "فشل تأكيد الاستلام: " + err.message, "error");
            btn.disabled = false;
            btn.removeAttribute("aria-busy");
            btn.textContent = "تأكيد قراءة واستلام التعميم";
          }
        });
      });
    }

    await loadData();
  }

  // =========================================================================
  // 2. Mount Appointments & Office Hours (الساعات المكتبية والمواعيد)
  // =========================================================================
  async function mountAppointments(host, { school, role, student }) {
    if(["teacher","parent"].includes(role))return AwnTeacherCommunication.mountMeetings(host,{school,role,student});
    if (!host) return;
    const base = `/api/communication/${school}`;
    host.innerHTML = `
      <div class="comm-workspace">
        <div class="comm-card">
          <p role="status" class="comm-msg" data-kind="loading">جارٍ تحميل الساعات المكتبية والمواعيد…</p>
        </div>
      </div>
    `;

    let slots = [];
    let students = [];
    let employees = [];

    async function loadData() {
      try {
        const res = await AwnHttp.data(`${base}/slots`);
        slots = res?.records || [];
        students = res?.students || [];
        employees = res?.employees || [];
      } catch (err) {
        host.innerHTML = `
          <div class="comm-workspace">
            <div class="comm-card">
              <p class="comm-msg" data-kind="error" role="alert">تعذر تحميل بيانات المواعيد: ${esc(err.message)}</p>
            </div>
          </div>
        `;
        return;
      }
      render();
    }

    function render() {
      const isTeacherOrStaff = ["admin", "teacher", "school_admin", "principal", "vice_principal"].includes(role);
      const isPrincipalOrAdmin = ["admin", "school_admin", "principal"].includes(role);
      const isGuardian = ["parent", "guardian"].includes(role);

      host.innerHTML = `
        <div class="comm-workspace">
          <div class="comm-card">
            <div class="comm-header-row">
              <div class="comm-title-col">
                <h2 class="comm-title">الساعات المكتبية وحجز المواعيد</h2>
                <p class="comm-subtitle">إتاحة فترات الاستقبال لأولياء الأمور وتنظيم مقابلات المعلمين والإدارة بدون تعارضات زمنية.</p>
              </div>
              <div>
                ${isTeacherOrStaff ? `<button type="button" class="awn-btn awn-btn--primary" data-action-toggle-slot>+ إضافة فترة ساعات مكتبية</button>` : ""}
              </div>
            </div>
          </div>

          ${isTeacherOrStaff ? `
            <div class="comm-card comm-create-section is-hidden" data-slot-create-card>
              <h3>جدولة فترة ساعات مكتبية جديدة</h3>
              <form class="comm-form" data-form-create-slot>
                <div class="comm-form-grid">
                  ${isPrincipalOrAdmin && employees.length > 0 ? `
                    <div class="comm-field">
                      <label for="slot-employee-select">المعلم / الموظف</label>
                      <select id="slot-employee-select" name="employeeId" class="comm-control">
                        <option value="">(حسابي الشخصي إن وجد)</option>
                        ${employees.map(emp => `<option value="${esc(emp.id)}">${esc(emp.name)} (${esc(emp.number || "")})</option>`).join("")}
                      </select>
                    </div>
                  ` : ""}
                  <div class="comm-field">
                    <label for="slot-date-input">تاريخ الفترة <span aria-hidden="true">*</span></label>
                    <input id="slot-date-input" type="date" name="slotDate" required value="${defaultSlotDate()}" class="comm-control">
                  </div>
                  <div class="comm-field">
                    <label for="slot-start-input">وقت البداية <span aria-hidden="true">*</span></label>
                    <input id="slot-start-input" type="time" name="startTime" required value="10:00" class="comm-control">
                  </div>
                  <div class="comm-field">
                    <label for="slot-end-input">وقت النهاية <span aria-hidden="true">*</span></label>
                    <input id="slot-end-input" type="time" name="endTime" required value="10:30" class="comm-control">
                  </div>
                </div>
                <div class="comm-btn-group">
                  <button type="submit" class="awn-btn awn-btn--primary" data-submit-btn>حفظ وتفعيل الفترة</button>
                  <button type="button" class="awn-btn awn-btn--secondary" data-action-cancel-slot>إلغاء</button>
                </div>
                <p data-slot-status role="status" class="comm-msg"></p>
              </form>
            </div>
          ` : ""}

          <div class="comm-card">
            <h3>الفترات المكتبية والمواعيد المسجلة</h3>
            ${slots.length === 0 ? `
              <p class="comm-subtitle">لا توجد فترات ساعات مكتبية معلنة حالياً في هذه المدرسة.</p>
            ` : `
              <div class="slot-grid">
                ${slots.map(s => {
                  const isOpen = s.status === "open";
                  return `
                    <div class="slot-card ${isOpen ? "available" : "booked"}">
                      <div>
                        <div class="slot-header">
                          <span class="slot-time"><span class="comm-ltr-time">${dateTimeStr(s.startsAt)}</span></span>
                          <span class="status-pill status-${isOpen ? "active" : "inactive"}">${esc(slotStatusLabels[s.status] || s.status)}</span>
                        </div>
                        <p class="slot-meta">إلى: <span class="comm-ltr-time">${dateTimeStr(s.endsAt)}</span></p>
                        <p class="slot-teacher">المعلم/الموظف: ${esc(s.employeeName || "—")}</p>
                      </div>

                      ${s.appointmentId ? `
                        <div class="slot-appt-box">
                          <div class="slot-appt-row"><strong>حالة الموعد:</strong> ${esc(apptStatusLabels[s.appointmentStatus] || s.appointmentStatus)}</div>
                          ${s.studentName ? `<div class="slot-appt-row"><strong>الطالب:</strong> ${esc(s.studentName)}</div>` : ""}
                          ${s.guardianName ? `<div class="slot-appt-row"><strong>ولي الأمر:</strong> ${esc(s.guardianName)}</div>` : ""}
                          ${s.appointmentReason ? `<div class="slot-appt-row"><strong>السبب:</strong> ${esc(s.appointmentReason)}</div>` : ""}
                          <div class="slot-appt-actions">
                            ${isTeacherOrStaff && s.appointmentStatus === "booked" ? `
                              <button type="button" class="awn-btn awn-btn--primary awn-btn--sm" data-action-decide="${esc(s.appointmentId)}" data-decision="completed">إتمام اللقاء</button>
                              <button type="button" class="awn-btn awn-btn--secondary awn-btn--sm" data-action-decide="${esc(s.appointmentId)}" data-decision="cancelled">إلغاء الموعد</button>
                            ` : ""}
                            ${isGuardian && s.appointmentStatus === "booked" ? `
                              <button type="button" class="awn-btn awn-btn--secondary awn-btn--sm" data-action-decide="${esc(s.appointmentId)}" data-decision="cancelled">إلغاء حجزي</button>
                            ` : ""}
                          </div>
                        </div>
                      ` : ""}

                      ${isGuardian && isOpen ? `
                        <button type="button" class="awn-btn awn-btn--primary slot-book-btn" data-action-book-slot="${esc(s.id)}" data-slot-label="${esc(s.employeeName)} - ${esc(dateTimeStr(s.startsAt))}">حجز هذا الموعد</button>
                      ` : ""}
                    </div>
                  `;
                }).join("")}
              </div>
            `}
          </div>

          <div class="comm-card comm-create-section is-hidden" data-booking-card>
            <h3>تأكيد حجز موعد لقاء مدرسي</h3>
            <p data-booking-slot-summary class="booking-summary-text"></p>
            <form class="comm-form" data-form-book-appt>
              <input type="hidden" name="officeHourSlotId">
              <div class="comm-form-grid">
                <div class="comm-field">
                  <label for="book-student-select">الطالب (الابن / الابنة) <span aria-hidden="true">*</span></label>
                  ${students.length > 0 ? `
                    <select id="book-student-select" name="studentId" required class="comm-control">
                      ${students.map(st => `<option value="${esc(st.id)}" ${student && String(student) === String(st.id) ? "selected" : ""}>${esc(st.name)} (${esc(st.number || "")})</option>`).join("")}
                    </select>
                  ` : `
                    <input id="book-student-select" type="text" name="studentId" required value="${esc(student || "")}" placeholder="معرف الطالب UUID" class="comm-control">
                  `}
                </div>
              </div>
              <div class="comm-field">
                <label for="book-reason-input">سبب طلب الموعد / موضوع النقاش <span aria-hidden="true">*</span></label>
                <textarea id="book-reason-input" name="reason" rows="2" required maxlength="1000" placeholder="مثال: متابعة التحصيل الأكاديمي والسلوكي للطالب…" class="comm-control"></textarea>
              </div>
              <div class="comm-btn-group">
                <button type="submit" class="awn-btn awn-btn--primary" data-submit-btn>تأكيد إرسال طلب الحجز</button>
                <button type="button" class="awn-btn awn-btn--secondary" data-action-cancel-booking>إلغاء</button>
              </div>
              <p data-book-status role="status" class="comm-msg"></p>
            </form>
          </div>
        </div>
      `;

      if (isTeacherOrStaff) {
        const toggleBtn = host.querySelector("[data-action-toggle-slot]");
        const slotCard = host.querySelector("[data-slot-create-card]");
        const cancelBtn = host.querySelector("[data-action-cancel-slot]");
        const form = host.querySelector("[data-form-create-slot]");

        if (toggleBtn && slotCard) {
          toggleBtn.addEventListener("click", () => {
            slotCard.classList.toggle("is-hidden");
          });
        }
        if (cancelBtn && slotCard) {
          cancelBtn.addEventListener("click", () => {
            slotCard.classList.add("is-hidden");
          });
        }
        if (form) {
          form.addEventListener("submit", async (e) => {
            e.preventDefault();
            const statusEl = form.querySelector("[data-slot-status]");
            const submitBtn = form.querySelector("[data-submit-btn]");
            if (submitBtn) {
              submitBtn.disabled = true;
              submitBtn.setAttribute("aria-busy", "true");
            }
            statusEl.textContent = "جارٍ إنشاء الفترة…";
            statusEl.dataset.kind = "loading";

            const fd = new FormData(form);
            const datePart = String(fd.get("slotDate") || defaultSlotDate());
            const startPart = String(fd.get("startTime") || "10:00");
            const endPart = String(fd.get("endTime") || "10:30");
            const empIdRaw = String(fd.get("employeeId") || "").trim();

            const payload = {
              employeeId: empIdRaw ? empIdRaw : null,
              startsAtUtc: `${datePart}T${startPart}:00Z`,
              endsAtUtc: `${datePart}T${endPart}:00Z`
            };

            try {
              await AwnHttp.post(`${base}/slots`, payload);
              if (window.AwnUnsavedDrafts) window.AwnUnsavedDrafts.markClean(form);
              statusEl.textContent = "تمت إضافة فترة الساعات المكتبية بنجاح!";
              statusEl.dataset.kind = "success";
              setTimeout(() => loadData(), 600);
            } catch (err) {
              statusEl.textContent = "فشل إضافة الفترة: " + err.message;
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

      host.querySelectorAll("[data-action-decide]").forEach(btn => {
        btn.addEventListener("click", async () => {
          const aptId = btn.dataset.actionDecide;
          const decision = btn.dataset.decision;
          const isCancel = decision === "cancelled";
          const confirmed = await confirmModal(
            isCancel ? "إلغاء الموعد" : "إتمام اللقاء",
            isCancel ? "هل تؤكد رغبتك في إلغاء هذا الموعد؟" : "هل تؤكد إتمام اللقاء بنجاح؟",
            isCancel ? "إلغاء الموعد" : "إتمام اللقاء",
            isCancel
          );
          if (!confirmed) return;

          btn.disabled = true;
          btn.setAttribute("aria-busy", "true");
          try {
            await AwnHttp.post(`${base}/appointments/${aptId}/decision`, {
              revision: slots.find(slot=>slot.appointmentId===aptId)?.appointmentRevision,
              action: decision,
              note: decision === "completed" ? "تم إتمام الموعد" : "تم إلغاء الموعد"
            });
            showFeedback(host, isCancel ? "تم إلغاء الموعد بنجاح." : "تم توثيق إتمام اللقاء بنجاح.", "success");
            loadData();
          } catch (err) {
            showFeedback(host, "تعذر تحديث حالة الموعد: " + err.message, "error");
            btn.disabled = false;
            btn.removeAttribute("aria-busy");
          }
        });
      });

      if (isGuardian) {
        const bookingCard = host.querySelector("[data-booking-card]");
        const bookingSummary = host.querySelector("[data-booking-slot-summary]");
        const bookingForm = host.querySelector("[data-form-book-appt]");
        const cancelBooking = host.querySelector("[data-action-cancel-booking]");

        host.querySelectorAll("[data-action-book-slot]").forEach(btn => {
          btn.addEventListener("click", () => {
            const slotId = btn.dataset.actionBookSlot;
            const slotLabel = btn.dataset.slotLabel;
            if (bookingCard && bookingForm) {
              bookingCard.classList.remove("is-hidden");
              bookingForm.querySelector("[name=officeHourSlotId]").value = slotId;
              if (bookingSummary) bookingSummary.textContent = `الموعد المختار: ${slotLabel}`;
              bookingCard.scrollIntoView({ behavior: (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) ? "auto" : "smooth" });
            }
          });
        });

        if (cancelBooking && bookingCard) {
          cancelBooking.addEventListener("click", () => {
            bookingCard.classList.add("is-hidden");
          });
        }

        if (bookingForm) {
          bookingForm.addEventListener("submit", async (e) => {
            e.preventDefault();
            const statusEl = bookingForm.querySelector("[data-book-status]");
            const submitBtn = bookingForm.querySelector("[data-submit-btn]");
            if (submitBtn) {
              submitBtn.disabled = true;
              submitBtn.setAttribute("aria-busy", "true");
            }
            statusEl.textContent = "جارٍ إرسال طلب الحجز…";
            statusEl.dataset.kind = "loading";

            const fd = new FormData(bookingForm);
            const payload = {
              officeHourSlotId: String(fd.get("officeHourSlotId") || "").trim(),
              studentId: String(fd.get("studentId") || "").trim(),
              reason: String(fd.get("reason") || "").trim()
            };

            try {
              await AwnHttp.post(`${base}/appointments`, payload);
              if (window.AwnUnsavedDrafts) window.AwnUnsavedDrafts.markClean(bookingForm);
              statusEl.textContent = "تم تأكيد حجز الموعد بنجاح!";
              statusEl.dataset.kind = "success";
              setTimeout(() => {
                bookingCard.classList.add("is-hidden");
                loadData();
              }, 700);
            } catch (err) {
              statusEl.textContent = "فشل طلب الحجز: " + err.message;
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
  // 3. Mount Messages & Notifications (المحادثات الداخلية والإشعارات والملاحظات)
  // =========================================================================
  async function mountMessages(host, { school, role, mode }) {
    if (!host) return;
    const commBase = `/api/communication/${school}`;
    const notifBase = `/api/integrations/${school}`;
    host.innerHTML = `
      <div class="comm-workspace">
        <div class="comm-card">
          <p role="status" class="comm-msg" data-kind="loading">جارٍ تحميل مركز المراسلات والإشعارات…</p>
        </div>
      </div>
    `;

    let activeTab = "conversations";
    let conversations = [];
    let recipients = [];
    let notifications = [];
    let selectedConvId = null;
    let messages = [];

    async function loadAll() {
      try {
        const [convRes, recRes, notifRes] = await Promise.all([
          AwnHttp.data(`${commBase}/conversations`).catch(() => ({ records: [] })),
          AwnHttp.data(`${commBase}/recipients`).catch(() => ({ recipients: [] })),
          AwnHttp.data(`${notifBase}/notifications`).catch(() => ({ records: [] }))
        ]);
        conversations = convRes?.records || [];
        recipients = recRes?.recipients || [];
        notifications = notifRes?.records || [];
        if (!selectedConvId && conversations.length > 0) {
          selectedConvId = conversations[0].id;
        }
        if (selectedConvId) {
          const msgRes = await AwnHttp.data(`${commBase}/conversations/${selectedConvId}/messages?limit=50`).catch(() => ({ records: [] }));
          messages = msgRes?.records || [];
        } else {
          messages = [];
        }
      } catch (err) {
        host.innerHTML = `
          <div class="comm-workspace">
            <div class="comm-card">
              <p class="comm-msg" data-kind="error" role="alert">تعذر تحميل المراسلات: ${esc(err.message)}</p>
            </div>
          </div>
        `;
        return;
      }
      render();
    }

    function render() {
      const titleText = mode === "feedback" ? "الملاحظات والرسائل التربوية" : "مركز التواصل والمحادثات والإشعارات";
      const subtitleText = mode === "feedback"
        ? "إرسال ومتابعة الملاحظات التربوية والاستفسارات المباشرة مع الكادر التعليمي والإداري."
        : "التراسل الداخلي المباشر بين أطراف العملية التعليمية ومتابعة الإشعارات الفورية.";

      const unreadCount = notifications.filter(n => !n.readAt).length;

      host.innerHTML = `
        <div class="comm-workspace">
          <div class="comm-card">
            <div class="comm-header-row">
              <div class="comm-title-col">
                <h2 class="comm-title">${esc(titleText)}</h2>
                <p class="comm-subtitle">${esc(subtitleText)}</p>
              </div>
              <div class="comm-actions-row">
                <button type="button" class="awn-btn ${activeTab === "conversations" ? "awn-btn--primary" : "awn-btn--secondary"}" data-msg-tab="conversations" aria-pressed="${activeTab === "conversations" ? "true" : "false"}">
                  المحادثات (<span class="comm-ltr-time">${conversations.length}</span>)
                </button>
                <button type="button" class="awn-btn ${activeTab === "notifications" ? "awn-btn--primary" : "awn-btn--secondary"}" data-msg-tab="notifications" aria-pressed="${activeTab === "notifications" ? "true" : "false"}">
                  الإشعارات ${unreadCount > 0 ? `(<span class="comm-ltr-time">${unreadCount}</span> غير مقروء)` : `(<span class="comm-ltr-time">${notifications.length}</span>)`}
                </button>
                <button type="button" class="awn-btn awn-btn--primary" data-toggle-new-conv>+ رسالة / ملاحظة جديدة</button>
              </div>
            </div>
          </div>

          <div class="comm-card comm-create-section is-hidden" data-new-conv-card>
            <h3>بدء محادثة أو إرسال ملاحظة جديدة</h3>
            <form class="comm-form" data-form-new-conv>
              <div class="comm-form-grid">
                <div class="comm-field">
                  <label for="new-conv-recipient">المستلم <span aria-hidden="true">*</span></label>
                  <select id="new-conv-recipient" name="recipientUserId" required class="comm-control">
                    <option value="">— اختر المستلم من المدرسة —</option>
                    ${recipients.map(r => `<option value="${esc(r.id)}">${esc(r.name)} — ${esc(roleLabels[r.roleCode] || r.roleCode)}</option>`).join("")}
                  </select>
                </div>
                <div class="comm-field">
                  <label for="new-conv-subject">موضوع الرسالة / الملاحظة <span aria-hidden="true">*</span></label>
                  <input id="new-conv-subject" type="text" name="subject" required maxlength="250" placeholder="مثال: استفسار حول الخطة الأسبوعية أو متابعة الطالب…" class="comm-control">
                </div>
              </div>
              <div class="comm-field">
                <label for="new-conv-message">نص الرسالة <span aria-hidden="true">*</span></label>
                <textarea id="new-conv-message" name="initialMessage" rows="3" required maxlength="4000" placeholder="اكتب تفاصيل الرسالة أو الملاحظة هنا…" class="comm-control"></textarea>
              </div>
              <div class="comm-btn-group">
                <button type="submit" class="awn-btn awn-btn--primary" data-submit-btn>إرسال الرسالة</button>
                <button type="button" class="awn-btn awn-btn--secondary" data-cancel-new-conv>إلغاء</button>
              </div>
              <p data-new-conv-status role="status" class="comm-msg"></p>
            </form>
          </div>

          ${activeTab === "conversations" ? `
            <div class="comm-chat-layout">
              <div class="comm-card">
                <h3>قائمة المحادثات</h3>
                ${conversations.length === 0 ? `
                  <p class="comm-subtitle">لا توجد محادثات سابقة. اضغط على "+ رسالة / ملاحظة جديدة" للبدء.</p>
                ` : `
                  <div class="conv-list">
                    ${conversations.map(cv => {
                      const active = String(cv.id) === String(selectedConvId);
                      return `
                        <button type="button" class="conv-item ${active ? "is-active" : ""}" data-select-conv="${esc(cv.id)}">
                          <div class="conv-subject">${esc(cv.subject)}</div>
                          <div class="conv-preview">${esc(cv.lastMessage || "—")}</div>
                          <div class="conv-time"><span class="comm-ltr-time">${dateTimeStr(cv.lastMessageAt || cv.createdAt)}</span></div>
                        </button>
                      `;
                    }).join("")}
                  </div>
                `}
              </div>

              <div class="comm-card chat-box">
                ${!selectedConvId ? `
                  <p class="comm-subtitle">اختر محادثة من القائمة لعرض الرسائل والرد عليها.</p>
                ` : `
                  <h3>سجل الرسائل</h3>
                  <div class="chat-messages-container">
                    ${messages.length === 0 ? `<p class="comm-subtitle">لا توجد رسائل في هذه المحادثة بعد.</p>` : messages.map(m => `
                      <div class="chat-bubble ${m.isMine ? "chat-bubble--mine" : "chat-bubble--theirs"}">
                        <div class="chat-bubble-meta">
                          <strong>${esc(m.senderUsername || "مستخدم")}</strong> • <span class="comm-ltr-time">${dateTimeStr(m.sentAt)}</span>
                        </div>
                        <div class="chat-bubble-body">${esc(m.body)}</div>
                      </div>
                    `).join("")}
                  </div>
                  <form class="chat-reply-form" data-form-reply>
                    <input type="text" name="body" required maxlength="4000" placeholder="اكتب ردك هنا…" class="comm-control chat-reply-input">
                    <button type="submit" class="awn-btn awn-btn--primary" data-reply-btn>إرسال الرد</button>
                  </form>
                `}
              </div>
            </div>
          ` : `
            <div class="comm-card">
              <h3>الإشعارات والتنبيهات المباشرة</h3>
              ${notifications.length === 0 ? `
                <p class="comm-subtitle">لا توجد إشعارات مسجلة لحسابك حالياً.</p>
              ` : `
                <div class="notif-list">
                  ${notifications.map(n => `
                    <div class="notif-item ${n.readAt ? "" : "notif-item--unread"}">
                      <div>
                        <div class="notif-title">${esc(n.title)}</div>
                        <div class="notif-body">${esc(n.body)}</div>
                        <div class="notif-time"><span class="comm-ltr-time">${dateTimeStr(n.createdAt)}</span></div>
                      </div>
                      <div>
                        ${n.readAt ? `
                          <span class="ack-badge read">مقروء</span>
                        ` : `
                          <button type="button" class="awn-btn awn-btn--secondary awn-btn--sm" data-mark-notif="${esc(n.id)}">تحديد كمقروء</button>
                        `}
                      </div>
                    </div>
                  `).join("")}
                </div>
              `}
            </div>
          `}
        </div>
      `;

      host.querySelectorAll("[data-msg-tab]").forEach(btn => {
        btn.addEventListener("click", () => {
          activeTab = btn.dataset.msgTab;
          render();
        });
      });

      const toggleNewBtn = host.querySelector("[data-toggle-new-conv]");
      const newConvCard = host.querySelector("[data-new-conv-card]");
      const cancelNewBtn = host.querySelector("[data-cancel-new-conv]");
      const newConvForm = host.querySelector("[data-form-new-conv]");

      if (toggleNewBtn && newConvCard) {
        toggleNewBtn.addEventListener("click", () => {
          newConvCard.classList.toggle("is-hidden");
        });
      }
      if (cancelNewBtn && newConvCard) {
        cancelNewBtn.addEventListener("click", () => {
          newConvCard.classList.add("is-hidden");
        });
      }
      if (newConvForm) {
        newConvForm.addEventListener("submit", async (e) => {
          e.preventDefault();
          const st = newConvForm.querySelector("[data-new-conv-status]");
          const submitBtn = newConvForm.querySelector("[data-submit-btn]");
          if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.setAttribute("aria-busy", "true");
          }
          st.textContent = "جارٍ الإرسال…";
          st.dataset.kind = "loading";

          const fd = new FormData(newConvForm);
          const recId = String(fd.get("recipientUserId") || "").trim();
          const payload = {
            subject: String(fd.get("subject") || "").trim(),
            participantUserIds: [recId],
            initialMessage: String(fd.get("initialMessage") || "").trim()
          };
          try {
            const res = await AwnHttp.post(`${commBase}/conversations`, payload);
            if (window.AwnUnsavedDrafts) window.AwnUnsavedDrafts.markClean(newConvForm);
            selectedConvId = res?.id || selectedConvId;
            activeTab = "conversations";
            await loadAll();
          } catch (err) {
            st.textContent = "تعذر إرسال الرسالة: " + err.message;
            st.dataset.kind = "error";
          } finally {
            if (submitBtn) {
              submitBtn.disabled = false;
              submitBtn.removeAttribute("aria-busy");
            }
          }
        });
      }

      host.querySelectorAll("[data-select-conv]").forEach(btn => {
        btn.addEventListener("click", async () => {
          selectedConvId = btn.dataset.selectConv;
          const msgRes = await AwnHttp.data(`${commBase}/conversations/${selectedConvId}/messages?limit=50`).catch(() => ({ records: [] }));
          messages = msgRes?.records || [];
          render();
        });
      });

      const replyForm = host.querySelector("[data-form-reply]");
      if (replyForm && selectedConvId) {
        replyForm.addEventListener("submit", async (e) => {
          e.preventDefault();
          const replyBtn = replyForm.querySelector("[data-reply-btn]");
          if (replyBtn) {
            replyBtn.disabled = true;
            replyBtn.setAttribute("aria-busy", "true");
          }
          const fd = new FormData(replyForm);
          const body = String(fd.get("body") || "").trim();
          if (!body) return;
          try {
            await AwnHttp.post(`${commBase}/conversations/${selectedConvId}/messages`, {
              body,
              attachmentFileId: null
            });
            await loadAll();
          } catch (err) {
            showFeedback(host, "تعذر إرسال الرد: " + err.message, "error");
          } finally {
            if (replyBtn) {
              replyBtn.disabled = false;
              replyBtn.removeAttribute("aria-busy");
            }
          }
        });
      }

      host.querySelectorAll("[data-mark-notif]").forEach(btn => {
        btn.addEventListener("click", async () => {
          const id = btn.dataset.markNotif;
          btn.disabled = true;
          btn.setAttribute("aria-busy", "true");
          try {
            await AwnHttp.post(`${notifBase}/notifications/${id}/read`, {});
            await loadAll();
          } catch (err) {
            btn.disabled = false;
            btn.removeAttribute("aria-busy");
          }
        });
      });
    }

    await loadAll();
  }

  window.AwnCommunication = Object.freeze({
    mountCirculars,
    mountAppointments,
    mountMessages
  });
})();
