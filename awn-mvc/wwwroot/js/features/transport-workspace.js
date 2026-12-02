// Transport & Fleet Workspace - Awn School ERP
(function () {
    "use strict";

    const esc = (v) =>
        String(v ?? "").replace(
            /[&<>"']/g,
            (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
        );

    const scrollAccessible = (el) => {
        if (!el || typeof el.scrollIntoView !== "function") return;
        const prefersReduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        el.scrollIntoView({ behavior: prefersReduced ? "auto" : "smooth", block: "nearest" });
    };

    function badge(status) {
        const map = {
            active: ["نشط", "tp-badge-success"],
            maintenance: ["صيانة", "tp-badge-warning"],
            retired: ["منسق / ملغى", "tp-badge-danger"],
            inactive: ["غير نشط", "tp-badge-neutral"],
            scheduled: ["مجدولة", "tp-badge-info"],
            in_progress: ["قيد التنفيذ", "tp-badge-warning"],
            completed: ["مكتملة", "tp-badge-success"],
            cancelled: ["ملغاة", "tp-badge-danger"],
            paused: ["معلق مؤقتاً", "tp-badge-warning"],
            ended: ["منتهي", "tp-badge-neutral"]
        };
        const [label, cls] = map[status] || [status, "tp-badge-neutral"];
        return `<span class="tp-badge ${cls}">${esc(label)}</span>`;
    }

    async function mountTransport(host, ctx) {
        if (!host) return;
        const school = ctx.school;
        const canManage = ["admin"].includes(ctx.role);
        let activeTab = "runs"; // runs, routes, enrollments, vehicles
        let runs = [];
        let routes = [];
        let vehicles = [];

        function renderShell() {
            host.innerHTML = `
                <div class="tp-workspace">
                    <header class="tp-card tp-header">
                        <div class="tp-header-title">
                            <span class="material-symbols-outlined" aria-hidden="true">directions_bus</span>
                            <h2>النقل المدرسي والأسطول</h2>
                        </div>
                        <p class="tp-header-desc">
                            إدارة أسطول الحافلات المدرسية، وتخطيط المسارات والمحطات، ومتابعة الرحلات اليومية وركوب ونزول الطلبة.
                        </p>
                    </header>

                    <nav class="tp-tabs" aria-label="أقسام النقل المدرسي">
                        <button type="button" class="tp-tab-btn ${activeTab === 'runs' ? 'active' : ''}" data-tp-tab="runs" aria-pressed="${activeTab === 'runs'}">
                            <span class="material-symbols-outlined tp-tab-icon" aria-hidden="true">schedule</span>
                            الرحلات والتشغيل اليومي
                        </button>
                        <button type="button" class="tp-tab-btn ${activeTab === 'routes' ? 'active' : ''}" data-tp-tab="routes" aria-pressed="${activeTab === 'routes'}">
                            <span class="material-symbols-outlined tp-tab-icon" aria-hidden="true">alt_route</span>
                            المسارات والمحطات
                        </button>
                        <button type="button" class="tp-tab-btn ${activeTab === 'enrollments' ? 'active' : ''}" data-tp-tab="enrollments" aria-pressed="${activeTab === 'enrollments'}">
                            <span class="material-symbols-outlined tp-tab-icon" aria-hidden="true">group</span>
                            اشتراكات الطلبة
                        </button>
                        ${ctx.role !== 'parent' ? `
                        <button type="button" class="tp-tab-btn ${activeTab === 'vehicles' ? 'active' : ''}" data-tp-tab="vehicles" aria-pressed="${activeTab === 'vehicles'}">
                            <span class="material-symbols-outlined tp-tab-icon" aria-hidden="true">directions_bus</span>
                            أسطول الحافلات
                        </button>
                        ` : ''}
                    </nav>

                    <div id="tp-feedback" aria-live="polite"></div>
                    <div id="tp-tab-content"></div>
                </div>
            `;

            host.querySelectorAll("[data-tp-tab]").forEach((btn) => {
                btn.addEventListener("click", () => {
                    if (window.AwnUnsavedDrafts && !window.AwnUnsavedDrafts.confirmLeave(host)) return;
                    activeTab = btn.dataset.tpTab;
                    host.querySelectorAll("[data-tp-tab]").forEach((b) => {
                        const isActive = b === btn;
                        b.classList.toggle("active", isActive);
                        b.setAttribute("aria-pressed", String(isActive));
                    });
                    loadTab();
                });
            });

            loadTab();
        }

        function showFeedback(msg, isError = false) {
            const el = host.querySelector("#tp-feedback");
            if (!el) return;
            const kind = isError ? "error" : "success";
            el.innerHTML = `<div class="tp-status-banner ${kind}" role="${isError ? 'alert' : 'status'}">${esc(msg)}</div>`;
            if (window.AwnUI?.notify) {
                window.AwnUI.notify(el, msg, kind);
            }
            setTimeout(() => { if (el) el.innerHTML = ""; }, 5000);
        }

        async function loadTab() {
            const container = host.querySelector("#tp-tab-content");
            if (!container) return;
            container.innerHTML = `
                <div class="tp-card tp-empty" role="status">
                    <p>جارٍ تحميل بيانات النقل المدرسي…</p>
                </div>
            `;

            try {
                if (activeTab === "runs") {
                    await loadRunsView(container);
                } else if (activeTab === "routes") {
                    await loadRoutesView(container);
                } else if (activeTab === "enrollments") {
                    await loadEnrollmentsView(container);
                } else if (activeTab === "vehicles") {
                    await loadVehiclesView(container);
                }
            } catch (err) {
                container.innerHTML = `
                    <div class="tp-card tp-empty" role="alert">
                        <p class="tp-badge-danger tp-error-pill">تعذر تحميل البيانات: ${esc(err.message)}</p>
                    </div>
                `;
            }
        }

        // =========================================================================
        // 1. Runs View (الرحلات اليومية وتتبع الركوب)
        // =========================================================================
        async function loadRunsView(container) {
            const [res, noticeRes] = await Promise.all([
                AwnHttp.data(`/api/transport/${school}/runs`),
                // Only the services department may read who will not ride; anyone else gets no card at all.
                AwnHttp.data(`/api/transport/${school}/notices?days=15`).catch(() => null),
            ]);
            runs = res.records || [];
            // Today's notices are the list the drivers need now; later days are kept below so trips can be planned ahead.
            const today = String(noticeRes?.date || "").slice(0, 10);
            const all = noticeRes?.records || [];
            const notices = all.filter((n) => String(n.noticeDate).slice(0, 10) === today);
            const upcoming = all.filter((n) => String(n.noticeDate).slice(0, 10) !== today);
            const dayLabel = (iso) => new Date(iso + "T12:00:00Z").toLocaleDateString("ar-JO-u-nu-latn", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
            const byDay = upcoming.reduce((groups, n) => { const d = String(n.noticeDate).slice(0, 10); (groups[d] = groups[d] || []).push(n); return groups; }, {});
            const noticeDirection = { morning: "الذهاب", afternoon: "العودة", both: "الذهاب والعودة" };

            container.innerHTML = `${noticeRes ? `
                <div class="tp-card tp-notices">
                    <div class="tp-header-actions">
                        <h3>لن يركبوا اليوم <span class="tp-badge tp-badge-neutral">${notices.length}</span></h3>
                    </div>
                    ${notices.length === 0 ? `
                        <p class="tp-muted">لا توجد إشعارات من أولياء الأمور لهذا اليوم.</p>
                    ` : `
                        <ul class="tp-notice-list">
                            ${notices.map((n) => `
                                <li>
                                    <div><strong>${esc(n.studentName)}</strong> <span class="tp-ltr-code">${esc(n.studentNumber || "")}</span>
                                    <p>${esc(n.routeName)}${n.pickupStop ? " · " + esc(n.pickupStop) : ""}${n.reason ? " · " + esc(n.reason) : ""}</p></div>
                                    <span class="tp-badge tp-badge-warning">${esc(noticeDirection[n.direction] || n.direction)}</span>
                                </li>
                            `).join("")}
                        </ul>
                    `}
                    ${upcoming.length ? `
                        <details class="tp-upcoming">
                            <summary>الإشعارات القادمة <span class="tp-badge tp-badge-neutral">${upcoming.length}</span></summary>
                            ${Object.entries(byDay).map(([d, rows]) => `
                                <h4 class="tp-upcoming-day">${esc(dayLabel(d))}</h4>
                                <ul class="tp-notice-list">
                                    ${rows.map((n) => `
                                        <li>
                                            <div><strong>${esc(n.studentName)}</strong> <span class="tp-ltr-code">${esc(n.studentNumber || "")}</span>
                                            <p>${esc(n.routeName)}${n.pickupStop ? " · " + esc(n.pickupStop) : ""}${n.reason ? " · " + esc(n.reason) : ""}</p></div>
                                            <span class="tp-badge tp-badge-warning">${esc(noticeDirection[n.direction] || n.direction)}</span>
                                        </li>
                                    `).join("")}
                                </ul>
                            `).join("")}
                        </details>
                    ` : ""}
                </div>` : ""}
                <div class="tp-card">
                    <div class="tp-header-actions">
                        <h3>رحلات اليوم والتشغيل</h3>
                        ${canManage ? `
                            <button type="button" class="tp-btn tp-btn-primary" id="tp-new-run-btn">
                                <span class="material-symbols-outlined" aria-hidden="true">add</span> جدولة رحلة جديدة
                            </button>
                        ` : ""}
                    </div>

                    ${runs.length === 0 ? `
                        <div class="tp-empty">
                            <p>لا توجد رحلات مجدولة حالياً.</p>
                        </div>
                    ` : `
                        <div class="tp-table-wrap">
                            <table class="tp-table">
                                <caption class="sr-only">جدول رحلات النقل المدرسي والتشغيل اليومي</caption>
                                <thead>
                                    <tr>
                                        <th scope="col">المسار</th>
                                        <th scope="col">التاريخ</th>
                                        <th scope="col">الاتجاه</th>
                                        <th scope="col">الحافلة</th>
                                        <th scope="col">السائق</th>
                                        <th scope="col">الحالة</th>
                                        <th scope="col">الطلبة</th>
                                        <th scope="col">الإجراءات</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    ${runs.map((r) => `
                                        <tr>
                                            <td><strong class="tp-ltr-code"><span class="tp-ltr-code">${esc(r.routeCode)}</span></strong> — ${esc(r.routeName)}</td>
                                            <td><span class="tp-ltr-code">${esc(r.runDate ? String(r.runDate).slice(0, 10) : "")}</span></td>
                                            <td>${r.direction === "morning" ? "صباحية (ذهاب)" : "مسائية (عودة)"}</td>
                                            <td><span class="tp-ltr-code">${esc(r.vehiclePlate || "—")}</span></td>
                                            <td>${esc(r.driverName || "—")}</td>
                                            <td>${badge(r.status)}</td>
                                            <td><strong>${esc(r.studentCount)}</strong> طالب</td>
                                            <td>
                                                <div class="tp-table-actions">
                                                    <button type="button" class="tp-btn tp-btn-secondary tp-btn-sm" data-tp-view-rides="${esc(r.id)}">
                                                        سجل الركاب
                                                    </button>
                                                    ${canManage && r.status === "scheduled" ? `
                                                        <button type="button" class="tp-btn tp-btn-primary tp-btn-sm" data-tp-start-run="${esc(r.id)}">
                                                            بدء
                                                        </button>
                                                    ` : ""}
                                                    ${canManage && r.status === "in_progress" ? `
                                                        <button type="button" class="tp-btn tp-btn-success tp-btn-sm" data-tp-complete-run="${esc(r.id)}">
                                                            إتمام
                                                        </button>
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

                <div id="tp-rides-drawer"></div>
                <div id="tp-run-dialog"></div>
            `;

            container.querySelectorAll("[data-tp-view-rides]").forEach((btn) => {
                btn.addEventListener("click", () => openRidesDrawer(btn.dataset.tpViewRides, btn));
            });

            if (canManage) {
                container.querySelectorAll("[data-tp-start-run]").forEach((btn) => {
                    btn.addEventListener("click", async () => {
                        if (window.AwnUI?.confirm) {
                            const confirmed = await window.AwnUI.confirm({
                                title: "بدء الرحلة المدرسية",
                                body: "هل تؤكد بدء انطلاق هذه الرحلة المدرسية الآن وتفعيل رصد الركوب؟",
                                confirmLabel: "بدء الانطلاق"
                            });
                            if (!confirmed) return;
                        }
                        await updateRunStatus(btn.dataset.tpStartRun, "in_progress");
                    });
                });

                container.querySelectorAll("[data-tp-complete-run]").forEach((btn) => {
                    btn.addEventListener("click", async () => {
                        if (window.AwnUI?.confirm) {
                            const confirmed = await window.AwnUI.confirm({
                                title: "إتمام الرحلة المدرسية",
                                body: "هل تؤكد وصول الرحلة ونزول جميع الطلبة واكتمال مسارها؟",
                                confirmLabel: "إتمام الرحلة"
                            });
                            if (!confirmed) return;
                        }
                        await updateRunStatus(btn.dataset.tpCompleteRun, "completed");
                    });
                });

                const newRunBtn = container.querySelector("#tp-new-run-btn");
                if (newRunBtn) {
                    newRunBtn.addEventListener("click", () => openNewRunDialog(newRunBtn));
                }
            }
        }

        async function updateRunStatus(runId, status) {
            try {
                await AwnHttp.post(`/api/transport/${school}/runs/${runId}/status`, { status });
                showFeedback("تم تحديث حالة الرحلة بنجاح.");
                loadTab();
            } catch (err) {
                showFeedback(err.message, true);
            }
        }

        async function openRidesDrawer(runId, openerBtn) {
            const drawer = host.querySelector("#tp-rides-drawer");
            if (!drawer) return;
            drawer.innerHTML = `
                <div class="tp-card tp-drawer-card tp-empty" role="status">
                    <p>جارٍ تحميل سجل الركاب…</p>
                </div>
            `;

            try {
                const res = await AwnHttp.data(`/api/transport/${school}/runs/${runId}/rides`);
                const rides = res.records || [];

                drawer.innerHTML = `
                    <div class="tp-card tp-drawer-card">
                        <div class="tp-header-actions">
                            <h4 class="tp-drawer-title">سجل ركوب ونزول الطلبة للرحلة (${rides.length} مسجلين)</h4>
                            <button type="button" class="tp-btn tp-btn-secondary tp-btn-sm" id="tp-close-rides-btn">إغلاق</button>
                        </div>

                        ${rides.length === 0 ? `
                            <div class="tp-empty">
                                <p>لا يوجد طلبة مسجلين في هذا المسار لهذه الرحلة.</p>
                            </div>
                        ` : `
                            <div class="tp-table-wrap">
                                <table class="tp-table">
                                    <caption class="sr-only">سجل صعود ونزول ركاب الرحلة المدرسية</caption>
                                    <thead>
                                        <tr>
                                            <th scope="col">الرقم الأكاديمي</th>
                                            <th scope="col">اسم الطالب</th>
                                            <th scope="col">محطة الصعود</th>
                                            <th scope="col">محطة النزول</th>
                                            <th scope="col">وقت الصعود</th>
                                            <th scope="col">وقت النزول</th>
                                            ${canManage ? `<th scope="col">إجراء التسجيل</th>` : ""}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        ${rides.map((r) => `
                                            <tr>
                                                <td><span class="tp-ltr-code">${esc(r.studentNumber || "—")}</span></td>
                                                <td><strong>${esc(r.studentName)}</strong>${r.rideNotice ? `<p class="tp-ride-notice">لن يركب — إشعار ولي الأمر${r.rideNoticeReason ? ": " + esc(r.rideNoticeReason) : ""}</p>` : ""}</td>
                                                <td>${esc(r.pickupStop || "—")}</td>
                                                <td>${esc(r.dropoffStop || "—")}</td>
                                                <td>
                                                    ${r.boardedAt
                                                        ? `<span class="tp-badge tp-badge-success">${esc(AwnUtils.dateTime(r.boardedAt, { hour: "2-digit", minute: "2-digit" }))}</span>`
                                                        : (r.rideNotice ? '<span class="tp-badge tp-badge-warning">لن يركب</span>' : '<span class="tp-badge tp-badge-neutral">لم يصعد بعد</span>')
                                                    }
                                                </td>
                                                <td>
                                                    ${r.alightedAt
                                                        ? `<span class="tp-badge tp-badge-neutral">${esc(AwnUtils.dateTime(r.alightedAt, { hour: "2-digit", minute: "2-digit" }))}</span>`
                                                        : (r.boardedAt
                                                            ? '<span class="tp-badge tp-badge-info">على متن الحافلة</span>'
                                                            : '—')
                                                    }
                                                </td>
                                                ${canManage ? `
                                                    <td>
                                                        <div class="tp-table-actions">
                                                            ${!r.boardedAt ? `
                                                                <button type="button" class="tp-btn tp-btn-primary tp-btn-sm" data-tp-board="${esc(r.transportEnrollmentId)}">
                                                                    صعود
                                                                </button>
                                                            ` : ""}
                                                            ${r.boardedAt && !r.alightedAt ? `
                                                                <button type="button" class="tp-btn tp-btn-secondary tp-btn-sm" data-tp-alight="${esc(r.transportEnrollmentId)}">
                                                                    نزول
                                                                </button>
                                                            ` : ""}
                                                            ${r.alightedAt ? `
                                                                <span class="tp-badge tp-badge-neutral">نزل</span>
                                                            ` : ""}
                                                        </div>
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

                const closeBtn = drawer.querySelector("#tp-close-rides-btn");
                if (closeBtn) {
                    closeBtn.focus();
                    closeBtn.addEventListener("click", () => {
                        drawer.innerHTML = "";
                        if (openerBtn && typeof openerBtn.focus === "function") openerBtn.focus();
                    });
                }

                if (canManage) {
                    drawer.querySelectorAll("[data-tp-board]").forEach((b) => {
                        b.addEventListener("click", async () => {
                            b.disabled = true;
                            b.setAttribute("aria-busy", "true");
                            try {
                                await AwnHttp.post(`/api/transport/${school}/runs/${runId}/rides/board`, {
                                    transportEnrollmentId: b.dataset.tpBoard
                                });
                                showFeedback("تم تسجيل صعود الطالب بنجاح.");
                                openRidesDrawer(runId, openerBtn);
                            } catch (e) {
                                showFeedback(e.message, true);
                                b.disabled = false;
                                b.removeAttribute("aria-busy");
                            }
                        });
                    });

                    drawer.querySelectorAll("[data-tp-alight]").forEach((b) => {
                        b.addEventListener("click", async () => {
                            b.disabled = true;
                            b.setAttribute("aria-busy", "true");
                            try {
                                await AwnHttp.post(`/api/transport/${school}/runs/${runId}/rides/alight`, {
                                    transportEnrollmentId: b.dataset.tpAlight
                                });
                                showFeedback("تم تسجيل نزول الطالب بنجاح.");
                                openRidesDrawer(runId, openerBtn);
                            } catch (e) {
                                showFeedback(e.message, true);
                                b.disabled = false;
                                b.removeAttribute("aria-busy");
                            }
                        });
                    });
                }
            } catch (err) {
                drawer.innerHTML = `
                    <div class="tp-card tp-drawer-card tp-empty" role="alert">
                        <p class="tp-badge-danger tp-error-pill">تعذر تحميل السجل: ${esc(err.message)}</p>
                    </div>
                `;
            }
        }

        async function openNewRunDialog(openerBtn) {
            const dialog = host.querySelector("#tp-run-dialog");
            if (!dialog) return;

            const opts = await AwnHttp.data(`/api/transport/${school}/options`);
            const activeRoutes = opts?.routes || [];
            const activeVehicles = opts?.vehicles || [];
            const activeDrivers = opts?.drivers || [];

            if (activeRoutes.length === 0) {
                showFeedback("لا توجد مسارات نشطة لجدولة رحلة. يرجى إنشاء مسار أولاً.", true);
                return;
            }
            if (activeVehicles.length === 0) {
                showFeedback("لا توجد حافلات نشطة في الأسطول. يرجى إضافة حافلة أولاً.", true);
                return;
            }
            if (activeDrivers.length === 0) {
                showFeedback("لا يوجد سائقون/موظفون نشطون لتعيينهم على الرحلة.", true);
                return;
            }

            const today = new Date().toISOString().slice(0, 10);

            dialog.innerHTML = `
                <div class="tp-card tp-card-highlight tp-card-dialog">
                    <h4 class="tp-dialog-title">جدولة رحلة جديدة</h4>
                    <form id="tp-new-run-form">
                        <div class="tp-form-grid">
                            <div class="tp-form-group">
                                <label for="run-route">المسار <span class="tp-required" aria-hidden="true">*</span><span class="sr-only">إلزامي</span></label>
                                <select id="run-route" class="tp-select" required>
                                    ${activeRoutes.map((r) => `<option value="${esc(r.id)}">${esc(r.code)} - ${esc(r.name)}</option>`).join("")}
                                </select>
                            </div>
                            <div class="tp-form-group">
                                <label for="run-date">تاريخ الرحلة <span class="tp-required" aria-hidden="true">*</span><span class="sr-only">إلزامي</span></label>
                                <input type="date" id="run-date" class="tp-input" value="${today}" required />
                            </div>
                            <div class="tp-form-group">
                                <label for="run-dir">الاتجاه <span class="tp-required" aria-hidden="true">*</span><span class="sr-only">إلزامي</span></label>
                                <select id="run-dir" class="tp-select" required>
                                    <option value="morning">صباحية (ذهاب إلى المدرسة)</option>
                                    <option value="afternoon">مسائية (عودة إلى المنزل)</option>
                                </select>
                            </div>
                            <div class="tp-form-group">
                                <label for="run-veh">الحافلة المخصصة <span class="tp-required" aria-hidden="true">*</span><span class="sr-only">إلزامي</span></label>
                                <select id="run-veh" class="tp-select" required>
                                    ${activeVehicles.map((v) => `<option value="${esc(v.id)}">${esc(v.registrationNo)} (سعة: ${esc(v.capacity)})</option>`).join("")}
                                </select>
                            </div>
                            <div class="tp-form-group">
                                <label for="run-driver">السائق المسؤول <span class="tp-required" aria-hidden="true">*</span><span class="sr-only">إلزامي</span></label>
                                <select id="run-driver" class="tp-select" required>
                                    ${activeDrivers.map((d) => `<option value="${esc(d.id)}">${esc(d.name)} (${esc(d.code || "")})</option>`).join("")}
                                </select>
                            </div>
                        </div>
                        <div class="tp-actions">
                            <button type="button" class="tp-btn tp-btn-secondary" id="tp-cancel-run-btn">إلغاء</button>
                            <button type="submit" class="tp-btn tp-btn-primary" id="tp-submit-run-btn">حفظ وتوليد الركاب</button>
                        </div>
                    </form>
                </div>
            `;

            const firstRunField = dialog.querySelector("select, input, textarea");
            if (firstRunField) {
                firstRunField.focus();
                scrollAccessible(firstRunField);
            }

            dialog.querySelector("#tp-cancel-run-btn").addEventListener("click", () => {
                dialog.innerHTML = "";
                if (openerBtn && typeof openerBtn.focus === "function") openerBtn.focus();
            });

            const runForm = dialog.querySelector("#tp-new-run-form");
            runForm.addEventListener("submit", async (e) => {
                e.preventDefault();
                const submitBtn = dialog.querySelector("#tp-submit-run-btn");
                submitBtn.disabled = true;
                submitBtn.setAttribute("aria-busy", "true");

                const payload = {
                    routeId: dialog.querySelector("#run-route").value,
                    runDate: dialog.querySelector("#run-date").value,
                    direction: dialog.querySelector("#run-dir").value,
                    vehicleId: dialog.querySelector("#run-veh").value,
                    driverEmployeeId: dialog.querySelector("#run-driver").value
                };

                try {
                    await AwnHttp.post(`/api/transport/${school}/runs`, payload);
                    if (window.AwnUnsavedDrafts) window.AwnUnsavedDrafts.markClean(runForm);
                    showFeedback("تم جدولة الرحلة وتوليد سجل الركاب بنجاح.");
                    dialog.innerHTML = "";
                    loadTab();
                } catch (err) {
                    showFeedback(err.message, true);
                    submitBtn.disabled = false;
                    submitBtn.removeAttribute("aria-busy");
                }
            });
        }

        // =========================================================================
        // 2. Routes View (المسارات والمحطات)
        // =========================================================================
        async function loadRoutesView(container) {
            const res = await AwnHttp.data(`/api/transport/${school}/routes`);
            routes = res.records || [];

            container.innerHTML = `
                <div class="tp-card">
                    <div class="tp-header-actions">
                        <h3>المسارات والمحطات المعتمدة</h3>
                        ${canManage ? `
                            <button type="button" class="tp-btn tp-btn-primary" id="tp-new-route-btn">
                                <span class="material-symbols-outlined" aria-hidden="true">add</span> إضافة مسار جديد
                            </button>
                        ` : ""}
                    </div>

                    ${routes.length === 0 ? `
                        <div class="tp-empty">
                            <p>لا توجد مسارات مسجلة حالياً.</p>
                        </div>
                    ` : `
                        <div class="tp-table-wrap">
                            <table class="tp-table">
                                <caption class="sr-only">جدول مسارات ومحطات حافلات المدرسة</caption>
                                <thead>
                                    <tr>
                                        <th scope="col">رمز المسار</th>
                                        <th scope="col">اسم المسار</th>
                                        <th scope="col">عدد المحطات</th>
                                        <th scope="col">الطلبة النشطون</th>
                                        <th scope="col">الحالة</th>
                                        <th scope="col">الإجراءات</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    ${routes.map((r) => `
                                        <tr>
                                            <td><strong><span class="tp-ltr-code">${esc(r.code)}</span></strong></td>
                                            <td>${esc(r.name)}</td>
                                            <td>${esc(r.stopsCount)} محطة</td>
                                            <td>${esc(r.activeStudentsCount)} طالب</td>
                                            <td>${badge(r.status)}</td>
                                            <td>
                                                <div class="tp-table-actions">
                                                    <button type="button" class="tp-btn tp-btn-secondary tp-btn-sm" data-tp-view-stops="${esc(r.id)}">
                                                        عرض المحطات
                                                    </button>
                                                    ${canManage ? `
                                                        <button type="button" class="tp-btn tp-btn-secondary tp-btn-sm" data-tp-edit-route="${esc(r.id)}">
                                                            تعديل
                                                        </button>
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

                <div id="tp-stops-drawer"></div>
                <div id="tp-route-dialog"></div>
            `;

            container.querySelectorAll("[data-tp-view-stops]").forEach((b) => {
                b.addEventListener("click", () => openStopsDrawer(b.dataset.tpViewStops, b));
            });

            if (canManage) {
                const newRouteBtn = container.querySelector("#tp-new-route-btn");
                if (newRouteBtn) {
                    newRouteBtn.addEventListener("click", () => openNewRouteDialog(null, newRouteBtn));
                }
                container.querySelectorAll("[data-tp-edit-route]").forEach((b) => {
                    b.addEventListener("click", () => {
                        const existing = routes.find((x) => String(x.id) === String(b.dataset.tpEditRoute));
                        if (existing) openNewRouteDialog(existing, b);
                    });
                });
            }
        }

        async function openStopsDrawer(routeId, openerBtn) {
            const drawer = host.querySelector("#tp-stops-drawer");
            if (!drawer) return;
            drawer.innerHTML = `
                <div class="tp-card tp-drawer-card tp-empty" role="status">
                    <p>جارٍ تحميل المحطات…</p>
                </div>
            `;

            try {
                const res = await AwnHttp.data(`/api/transport/${school}/routes/${routeId}`);
                const r = res.route;
                const stops = res.stops || [];

                drawer.innerHTML = `
                    <div class="tp-card tp-drawer-card">
                        <div class="tp-header-actions">
                            <h4 class="tp-drawer-title">محطات المسار: ${esc(r.code)} - ${esc(r.name)} (${stops.length} محطات)</h4>
                            <button type="button" class="tp-btn tp-btn-secondary tp-btn-sm" id="tp-close-stops-btn">إغلاق</button>
                        </div>

                        ${stops.length === 0 ? `
                            <div class="tp-empty">
                                <p>لا توجد محطات مسجلة لهذا المسار بعد.</p>
                            </div>
                        ` : `
                            <div class="tp-stops-list">
                                ${stops.map((s) => `
                                    <div class="tp-stop-item">
                                        <span class="tp-stop-seq">${esc(s.sequenceNo)}</span>
                                        <div class="tp-stop-name">
                                            <strong>${esc(s.name)}</strong>
                                        </div>
                                        <div class="tp-stop-arrival">
                                            ${s.plannedArrival ? `الموعد المخطط: <span class="tp-ltr-code">${esc(String(s.plannedArrival).slice(0, 5))}</span>` : ""}
                                        </div>
                                    </div>
                                `).join("")}
                            </div>
                        `}
                    </div>
                `;

                const closeStopsBtn = drawer.querySelector("#tp-close-stops-btn");
                if (closeStopsBtn) {
                    closeStopsBtn.focus();
                    closeStopsBtn.addEventListener("click", () => {
                        drawer.innerHTML = "";
                        if (openerBtn && typeof openerBtn.focus === "function") openerBtn.focus();
                    });
                }
            } catch (err) {
                drawer.innerHTML = `
                    <div class="tp-card tp-drawer-card tp-empty" role="alert">
                        <p class="tp-badge-danger tp-error-pill">تعذر تحميل المحطات: ${esc(err.message)}</p>
                    </div>
                `;
            }
        }

        function openNewRouteDialog(existingRoute, openerBtn) {
            const dialog = host.querySelector("#tp-route-dialog");
            if (!dialog) return;

            dialog.innerHTML = `
                <div class="tp-card tp-card-highlight tp-card-dialog">
                    <h4 class="tp-dialog-title">${existingRoute ? `تعديل المسار: ${esc(existingRoute.code)}` : "إضافة مسار جديد"}</h4>
                    <form id="tp-new-route-form">
                        <div class="tp-form-grid">
                            <div class="tp-form-group">
                                <label for="rt-code">رمز المسار <span class="tp-required" aria-hidden="true">*</span><span class="sr-only">إلزامي</span></label>
                                <input type="text" id="rt-code" class="tp-input" value="${esc(existingRoute?.code || "")}" placeholder="مثال: R-101" required />
                            </div>
                            <div class="tp-form-group">
                                <label for="rt-name">اسم المسار <span class="tp-required" aria-hidden="true">*</span><span class="sr-only">إلزامي</span></label>
                                <input type="text" id="rt-name" class="tp-input" value="${esc(existingRoute?.name || "")}" placeholder="مثال: مسار دابوق والخلدا" required />
                            </div>
                            <div class="tp-form-group">
                                <label for="rt-status">الحالة <span class="tp-required" aria-hidden="true">*</span><span class="sr-only">إلزامي</span></label>
                                <select id="rt-status" class="tp-select" required>
                                    <option value="active" ${existingRoute?.status === "active" ? "selected" : ""}>نشط</option>
                                    <option value="inactive" ${existingRoute?.status === "inactive" ? "selected" : ""}>غير نشط</option>
                                    <option value="archived" ${existingRoute?.status === "archived" ? "selected" : ""}>مؤرشف</option>
                                </select>
                            </div>
                        </div>
                        <div class="tp-actions">
                            <button type="button" class="tp-btn tp-btn-secondary" id="tp-cancel-route-btn">إلغاء</button>
                            <button type="submit" class="tp-btn tp-btn-primary" id="tp-submit-route-btn">${existingRoute ? "حفظ تعديلات المسار" : "حفظ المسار"}</button>
                        </div>
                    </form>
                </div>
            `;

            const firstRouteField = dialog.querySelector("input, select, textarea");
            if (firstRouteField) {
                firstRouteField.focus();
                scrollAccessible(firstRouteField);
            }

            dialog.querySelector("#tp-cancel-route-btn").addEventListener("click", () => {
                dialog.innerHTML = "";
                if (openerBtn && typeof openerBtn.focus === "function") openerBtn.focus();
            });

            const form = dialog.querySelector("#tp-new-route-form");
            form.addEventListener("submit", async (e) => {
                e.preventDefault();
                const submitBtn = dialog.querySelector("#tp-submit-route-btn");
                submitBtn.disabled = true;
                submitBtn.setAttribute("aria-busy", "true");

                const payload = {
                    id: existingRoute?.id || null,
                    revision: existingRoute ? (existingRoute.revision || null) : null,
                    code: dialog.querySelector("#rt-code").value.trim(),
                    name: dialog.querySelector("#rt-name").value.trim(),
                    status: dialog.querySelector("#rt-status").value
                };

                try {
                    await AwnHttp.post(`/api/transport/${school}/routes`, payload);
                    if (window.AwnUnsavedDrafts) window.AwnUnsavedDrafts.markClean(form);
                    showFeedback(existingRoute ? "تم تحديث المسار بنجاح." : "تم إنشاء المسار بنجاح.");
                    dialog.innerHTML = "";
                    loadTab();
                } catch (err) {
                    showFeedback(err.message, true);
                    submitBtn.disabled = false;
                    submitBtn.removeAttribute("aria-busy");
                }
            });
        }

        // =========================================================================
        // 3. Vehicles View (أسطول الحافلات)
        // =========================================================================
        async function loadVehiclesView(container) {
            const res = await AwnHttp.data(`/api/transport/${school}/vehicles`);
            vehicles = res.records || [];

            container.innerHTML = `
                <div class="tp-card">
                    <div class="tp-header-actions">
                        <h3>أسطول الحافلات والمركبات</h3>
                        ${canManage ? `
                            <button type="button" class="tp-btn tp-btn-primary" id="tp-new-veh-btn">
                                <span class="material-symbols-outlined" aria-hidden="true">add</span> إضافة حافلة جديدة
                            </button>
                        ` : ""}
                    </div>

                    ${vehicles.length === 0 ? `
                        <div class="tp-empty">
                            <p>لا توجد حافلات مسجلة في الأسطول.</p>
                        </div>
                    ` : `
                        <div class="tp-table-wrap">
                            <table class="tp-table">
                                <caption class="sr-only">جدول أسطول حافلات ومركبات المدرسة</caption>
                                <thead>
                                    <tr>
                                        <th scope="col">رقم تسجيل الحافلة / اللوحة</th>
                                        <th scope="col">السعة المقعدية</th>
                                        <th scope="col">الحالة</th>
                                        ${canManage ? `<th scope="col">الإجراءات</th>` : ""}
                                    </tr>
                                </thead>
                                <tbody>
                                    ${vehicles.map((v) => `
                                        <tr>
                                            <td><strong><span class="tp-ltr-code">${esc(v.registrationNo)}</span></strong></td>
                                            <td><span class="tp-ltr-code">${esc(v.capacity)}</span> راكب</td>
                                            <td>${badge(v.status)}</td>
                                            ${canManage ? `
                                                <td>
                                                    <div class="tp-table-actions">
                                                        <button type="button" class="tp-btn tp-btn-secondary tp-btn-sm" data-tp-edit-veh="${esc(v.id)}">
                                                            تعديل
                                                        </button>
                                                    </div>
                                                </td>
                                            ` : ""}
                                        </tr>
                                    `).join("")}
                                </tbody>
                            </table>
                        </div>
                    `}
                </div>

                <div id="tp-veh-dialog"></div>
            `;

            if (canManage) {
                const newVehBtn = container.querySelector("#tp-new-veh-btn");
                if (newVehBtn) {
                    newVehBtn.addEventListener("click", () => openNewVehicleDialog(null, newVehBtn));
                }
                container.querySelectorAll("[data-tp-edit-veh]").forEach((b) => {
                    b.addEventListener("click", () => {
                        const existing = vehicles.find((x) => String(x.id) === String(b.dataset.tpEditVeh));
                        if (existing) openNewVehicleDialog(existing, b);
                    });
                });
            }
        }

        function openNewVehicleDialog(existingVeh, openerBtn) {
            const dialog = host.querySelector("#tp-veh-dialog");
            if (!dialog) return;

            dialog.innerHTML = `
                <div class="tp-card tp-card-highlight tp-card-dialog">
                    <h4 class="tp-dialog-title">${existingVeh ? `تعديل الحافلة: ${esc(existingVeh.registrationNo)}` : "إضافة حافلة جديدة إلى الأسطول"}</h4>
                    <form id="tp-new-veh-form">
                        <div class="tp-form-grid">
                            <div class="tp-form-group">
                                <label for="vh-reg">رقم تسجيل الحافلة / اللوحة <span class="tp-required" aria-hidden="true">*</span><span class="sr-only">إلزامي</span></label>
                                <input type="text" id="vh-reg" class="tp-input" value="${esc(existingVeh?.registrationNo || "")}" placeholder="مثال: 12-34567" required />
                            </div>
                            <div class="tp-form-group">
                                <label for="vh-cap">السعة المقعدية <span class="tp-required" aria-hidden="true">*</span><span class="sr-only">إلزامي</span></label>
                                <input type="number" id="vh-cap" class="tp-input" min="1" max="150" value="${esc(existingVeh?.capacity ?? 30)}" required />
                            </div>
                            <div class="tp-form-group">
                                <label for="vh-status">الحالة <span class="tp-required" aria-hidden="true">*</span><span class="sr-only">إلزامي</span></label>
                                <select id="vh-status" class="tp-select" required>
                                    <option value="active" ${existingVeh?.status === "active" ? "selected" : ""}>نشط جاهز للتشغيل</option>
                                    <option value="maintenance" ${existingVeh?.status === "maintenance" ? "selected" : ""}>تحت الصيانة</option>
                                    <option value="inactive" ${existingVeh?.status === "inactive" ? "selected" : ""}>غير نشط</option>
                                    <option value="retired" ${existingVeh?.status === "retired" ? "selected" : ""}>منسق / ملغى</option>
                                </select>
                            </div>
                        </div>
                        <div class="tp-actions">
                            <button type="button" class="tp-btn tp-btn-secondary" id="tp-cancel-veh-btn">إلغاء</button>
                            <button type="submit" class="tp-btn tp-btn-primary" id="tp-submit-veh-btn">${existingVeh ? "حفظ تعديلات المركبة" : "حفظ وإضافة للمركبات"}</button>
                        </div>
                    </form>
                </div>
            `;

            const firstVehField = dialog.querySelector("input, select, textarea");
            if (firstVehField) {
                firstVehField.focus();
                scrollAccessible(firstVehField);
            }

            dialog.querySelector("#tp-cancel-veh-btn").addEventListener("click", () => {
                dialog.innerHTML = "";
                if (openerBtn && typeof openerBtn.focus === "function") openerBtn.focus();
            });

            const form = dialog.querySelector("#tp-new-veh-form");
            form.addEventListener("submit", async (e) => {
                e.preventDefault();
                const submitBtn = dialog.querySelector("#tp-submit-veh-btn");
                submitBtn.disabled = true;
                submitBtn.setAttribute("aria-busy", "true");

                const payload = {
                    id: existingVeh?.id || null,
                    revision: existingVeh ? (existingVeh.revision || null) : null,
                    registrationNo: dialog.querySelector("#vh-reg").value.trim(),
                    capacity: parseInt(dialog.querySelector("#vh-cap").value, 10),
                    status: dialog.querySelector("#vh-status").value
                };

                try {
                    await AwnHttp.post(`/api/transport/${school}/vehicles`, payload);
                    if (window.AwnUnsavedDrafts) window.AwnUnsavedDrafts.markClean(form);
                    showFeedback(existingVeh ? "تم تحديث المركبة بنجاح." : "تم تسجيل المركبة في الأسطول بنجاح.");
                    dialog.innerHTML = "";
                    loadTab();
                } catch (err) {
                    showFeedback(err.message, true);
                    submitBtn.disabled = false;
                    submitBtn.removeAttribute("aria-busy");
                }
            });
        }

        // =========================================================================
        // 4. Enrollments View (اشتراكات الطلبة في المسارات)
        // =========================================================================
        async function loadEnrollmentsView(container) {
            const res = await AwnHttp.data(`/api/transport/${school}/enrollments`);
            const enrollments = res.records || [];

            container.innerHTML = `
                <div class="tp-card">
                    <div class="tp-header-actions">
                        <h3>اشتراكات الطلبة في مسارات النقل المدرسي</h3>
                        ${canManage ? `
                            <button type="button" class="tp-btn tp-btn-primary" id="tp-new-enr-btn">
                                <span class="material-symbols-outlined" aria-hidden="true">add</span> تسجيل طالب في مسار
                            </button>
                        ` : ""}
                    </div>

                    ${enrollments.length === 0 ? `
                        <div class="tp-empty">
                            <p>لا توجد اشتراكات نقل مسجلة حالياً.</p>
                        </div>
                    ` : `
                        <div class="tp-table-wrap">
                            <table class="tp-table">
                                <caption class="sr-only">جدول اشتراكات الطلبة في مسارات النقل المدرسي</caption>
                                <thead>
                                    <tr>
                                        <th scope="col">الرقم الأكاديمي</th>
                                        <th scope="col">الطالب</th>
                                        <th scope="col">المسار</th>
                                        <th scope="col">محطة الصعود</th>
                                        <th scope="col">محطة النزول</th>
                                        <th scope="col">تاريخ البداية</th>
                                        <th scope="col">الحالة</th>
                                        ${canManage ? `<th scope="col">الإجراءات</th>` : ""}
                                    </tr>
                                </thead>
                                <tbody>
                                    ${enrollments.map((en) => `
                                        <tr>
                                            <td><span class="tp-ltr-code">${esc(en.studentNumber || "—")}</span></td>
                                            <td><strong>${esc(en.studentName)}</strong></td>
                                            <td><strong class="tp-ltr-code"><span class="tp-ltr-code">${esc(en.routeCode)}</span></strong> — ${esc(en.routeName)}</td>
                                            <td>${esc(en.pickupStopName || "—")}</td>
                                            <td>${esc(en.dropoffStopName || "—")}</td>
                                            <td><span class="tp-ltr-code">${esc(en.validFrom ? String(en.validFrom).slice(0, 10) : "")}</span></td>
                                            <td>${badge(en.status)}</td>
                                            ${canManage ? `
                                                <td>
                                                    <div class="tp-table-actions">
                                                        <button type="button" class="tp-btn tp-btn-secondary tp-btn-sm" data-tp-edit-enr="${esc(en.id)}">
                                                            تعديل
                                                        </button>
                                                    </div>
                                                </td>
                                            ` : ""}
                                        </tr>
                                    `).join("")}
                                </tbody>
                            </table>
                        </div>
                    `}
                </div>

                <div id="tp-enr-dialog"></div>
            `;

            if (canManage) {
                const btn = container.querySelector("#tp-new-enr-btn");
                if (btn) btn.addEventListener("click", () => openNewEnrollmentDialog(null, btn));
                container.querySelectorAll("[data-tp-edit-enr]").forEach((b) => {
                    b.addEventListener("click", () => {
                        const existing = enrollments.find((x) => String(x.id) === String(b.dataset.tpEditEnr));
                        if (existing) openNewEnrollmentDialog(existing, b);
                    });
                });
            }
        }

        async function openNewEnrollmentDialog(existingEnr, openerBtn) {
            const dialog = host.querySelector("#tp-enr-dialog");
            if (!dialog) return;

            const opts = await AwnHttp.data(`/api/transport/${school}/options`);
            const students = opts?.studentEnrollments || [];
            const activeRoutes = opts?.routes || [];
            const allStops = opts?.stops || [];

            if (students.length === 0 || activeRoutes.length === 0 || allStops.length === 0) {
                showFeedback("تأكد من وجود طلبة مقيدين ومسارات ومحطات مسجلة أولاً.", true);
                return;
            }

            const today = new Date().toISOString().slice(0, 10);
            const fromVal = existingEnr?.validFrom ? String(existingEnr.validFrom).slice(0, 10) : today;

            dialog.innerHTML = `
                <div class="tp-card tp-card-highlight tp-card-dialog">
                    <h4 class="tp-dialog-title">${existingEnr ? `تعديل اشتراك الطالب: ${esc(existingEnr.studentName)}` : "تسجيل طالب في مسار نقل مدرسي"}</h4>
                    <form id="tp-new-enr-form">
                        <div class="tp-form-grid">
                            <div class="tp-form-group">
                                <label for="enr-student">الطالب <span class="tp-required" aria-hidden="true">*</span><span class="sr-only">إلزامي</span></label>
                                <select id="enr-student" class="tp-select" required>
                                    ${students.map((s) => `<option value="${esc(s.id)}" ${String(s.id) === String(existingEnr?.studentEnrollmentId) ? "selected" : ""}>${esc(s.studentName)} (${esc(s.studentNumber || "")})</option>`).join("")}
                                </select>
                            </div>
                            <div class="tp-form-group">
                                <label for="enr-route">المسار <span class="tp-required" aria-hidden="true">*</span><span class="sr-only">إلزامي</span></label>
                                <select id="enr-route" class="tp-select" required>
                                    ${activeRoutes.map((r) => `<option value="${esc(r.id)}" ${String(r.id) === String(existingEnr?.routeId) ? "selected" : ""}>${esc(r.code)} - ${esc(r.name)}</option>`).join("")}
                                </select>
                            </div>
                            <div class="tp-form-group">
                                <label for="enr-pickup">محطة الصعود <span class="tp-required" aria-hidden="true">*</span><span class="sr-only">إلزامي</span></label>
                                <select id="enr-pickup" class="tp-select" required></select>
                            </div>
                            <div class="tp-form-group">
                                <label for="enr-dropoff">محطة النزول <span class="tp-required" aria-hidden="true">*</span><span class="sr-only">إلزامي</span></label>
                                <select id="enr-dropoff" class="tp-select" required></select>
                            </div>
                            <div class="tp-form-group">
                                <label for="enr-from">تاريخ بداية الاشتراك <span class="tp-required" aria-hidden="true">*</span><span class="sr-only">إلزامي</span></label>
                                <input type="date" id="enr-from" class="tp-input" value="${esc(fromVal)}" required />
                            </div>
                            <div class="tp-form-group">
                                <label for="enr-status">الحالة <span class="tp-required" aria-hidden="true">*</span><span class="sr-only">إلزامي</span></label>
                                <select id="enr-status" class="tp-select" required>
                                    <option value="active" ${existingEnr?.status === "active" ? "selected" : ""}>نشط</option>
                                    <option value="paused" ${existingEnr?.status === "paused" ? "selected" : ""}>معلق مؤقتاً</option>
                                    <option value="ended" ${existingEnr?.status === "ended" ? "selected" : ""}>منتهي</option>
                                </select>
                            </div>
                        </div>
                        <div class="tp-actions">
                            <button type="button" class="tp-btn tp-btn-secondary" id="tp-cancel-enr-btn">إلغاء</button>
                            <button type="submit" class="tp-btn tp-btn-primary" id="tp-submit-enr-btn">${existingEnr ? "حفظ تعديلات الاشتراك" : "حفظ الاشتراك"}</button>
                        </div>
                    </form>
                </div>
            `;

            const routeSel = dialog.querySelector("#enr-route");
            const pickupSel = dialog.querySelector("#enr-pickup");
            const dropoffSel = dialog.querySelector("#enr-dropoff");

            function syncStops() {
                const rid = routeSel.value;
                const rStops = allStops.filter((s) => String(s.routeId).toLowerCase() === String(rid).toLowerCase());
                const html = rStops.map((s) => `<option value="${esc(s.id)}">${esc(s.sequenceNo)} - ${esc(s.name)}</option>`).join("");
                pickupSel.innerHTML = html;
                dropoffSel.innerHTML = html;
                if (existingEnr && String(existingEnr.routeId).toLowerCase() === String(rid).toLowerCase()) {
                    if (existingEnr.pickupRouteStopId) pickupSel.value = existingEnr.pickupRouteStopId;
                    if (existingEnr.dropoffRouteStopId) dropoffSel.value = existingEnr.dropoffRouteStopId;
                }
            }
            routeSel.addEventListener("change", syncStops);
            syncStops();

            const firstEnrField = dialog.querySelector("select, input, textarea");
            if (firstEnrField) {
                firstEnrField.focus();
                scrollAccessible(firstEnrField);
            }

            dialog.querySelector("#tp-cancel-enr-btn").addEventListener("click", () => {
                dialog.innerHTML = "";
                if (openerBtn && typeof openerBtn.focus === "function") openerBtn.focus();
            });

            const form = dialog.querySelector("#tp-new-enr-form");
            form.addEventListener("submit", async (e) => {
                e.preventDefault();
                const submitBtn = dialog.querySelector("#tp-submit-enr-btn");
                submitBtn.disabled = true;
                submitBtn.setAttribute("aria-busy", "true");

                try {
                    await AwnHttp.post(`/api/transport/${school}/enrollments`, {
                        id: existingEnr?.id || null,
                        revision: existingEnr ? (existingEnr.revision || null) : null,
                        studentEnrollmentId: dialog.querySelector("#enr-student").value,
                        routeId: routeSel.value,
                        pickupRouteStopId: pickupSel.value,
                        dropoffRouteStopId: dropoffSel.value,
                        validFrom: dialog.querySelector("#enr-from").value,
                        status: dialog.querySelector("#enr-status").value
                    });
                    if (window.AwnUnsavedDrafts) window.AwnUnsavedDrafts.markClean(form);
                    showFeedback(existingEnr ? "تم تحديث اشتراك النقل المدرسي بنجاح." : "تم حفظ اشتراك النقل المدرسي بنجاح.");
                    dialog.innerHTML = "";
                    loadTab();
                } catch (err) {
                    showFeedback(err.message, true);
                    submitBtn.disabled = false;
                    submitBtn.removeAttribute("aria-busy");
                }
            });
        }

        renderShell();
    }

    window.AwnTransport = {
        mountTransport
    };
})();
