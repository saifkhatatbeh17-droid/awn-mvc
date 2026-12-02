/* The guardian's school transport: the child's bus and stops, today's trips, and telling the school that the
   child will not ride on a day. Every rule (whose child, which days, a trip that already left) is the server's. */
(() => {
  const esc = (v) => AwnUtils.escapeHtml(String(v ?? ""));
  const directions = { morning: "رحلة الذهاب", afternoon: "رحلة العودة", both: "الذهاب والعودة" };
  const runStatus = { scheduled: "لم تنطلق بعد", in_progress: "في الطريق", completed: "انتهت", cancelled: "أُلغيت" };
  const clock = (v) => (v ? new Date(v).toLocaleTimeString("ar-JO-u-nu-latn", { hour: "2-digit", minute: "2-digit", timeZone: AwnUtils.schoolZone() }) : "");
  const isoDay = (v) => String(v || "").slice(0, 10);
  const dayName = (iso) =>
    new Date(iso + "T12:00:00Z").toLocaleDateString("ar-JO-u-nu-latn", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  // The school week in Jordan is Sunday to Thursday.
  const schoolDay = (iso) => ![5, 6].includes(new Date(iso + "T12:00:00Z").getUTCDay());
  const addDays = (iso, n) => {
    const d = new Date(iso + "T12:00:00Z");
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };

  function say(s, text, error = false) {
    const node = s.host.querySelector("[data-ft-message]");
    if (!node) return;
    node.textContent = text;
    node.dataset.error = String(error);
    node.setAttribute("role", error ? "alert" : "status");
  }

  function tripRow(direction, trip, notice) {
    const skipping = notice && (notice.direction === "both" || notice.direction === direction);
    let state, detail = "";
    if (!trip) state = '<span class="ft-chip">لم تُجدول بعد</span>';
    else {
      state = `<span class="ft-chip" data-state="${esc(trip.status)}">${esc(runStatus[trip.status] || trip.status)}</span>`;
      const parts = [];
      if (trip.vehicle) parts.push(`الحافلة <bdi dir="ltr">${esc(trip.vehicle)}</bdi>`);
      if (trip.driver && trip.driver.trim()) parts.push(`السائق ${esc(trip.driver)}`);
      if (trip.boardedAt) parts.push(`صعد <bdi dir="ltr">${esc(clock(trip.boardedAt))}</bdi>`);
      if (trip.alightedAt) parts.push(`نزل <bdi dir="ltr">${esc(clock(trip.alightedAt))}</bdi>`);
      detail = parts.join(" · ");
    }
    return `<li class="ft-trip"><div><strong>${directions[direction]}</strong>${detail ? `<p>${detail}</p>` : ""}${
      skipping ? '<p class="ft-skip">لن يركب حسب إشعارك.</p>' : ""
    }</div>${state}</li>`;
  }

  function render(s) {
    const d = s.data,
      today = isoDay(d.today);
    const sub = d.subscriptions.find((x) => x.studentId === s.student);
    if (!sub) {
      s.host.innerHTML = `<section class="sql-card ft-empty"><h2>النقل المدرسي</h2><p>لا يوجد اشتراك نقل فعال للابن المختار.</p><p class="sql-muted">للاشتراك في حافلة المدرسة تواصل مع إدارة المدرسة.</p></section>`;
      return;
    }
    const trips = d.trips.filter((x) => x.transportEnrollmentId === sub.id);
    const notices = d.notices.filter((x) => x.transportEnrollmentId === sub.id);
    const todayNotice = notices.find((x) => isoDay(x.noticeDate) === today);
    // Only days inside the subscription can carry a notice (the server refuses the others).
    const from = isoDay(sub.validFrom), until = sub.validTo ? isoDay(sub.validTo) : null;
    const started = from <= today;
    const days = [];
    for (let i = 0; i <= d.daysAhead; i++) {
      const iso = addDays(today, i);
      if (iso < from || (until && iso > until)) continue;
      if (schoolDay(iso) && !notices.some((x) => isoDay(x.noticeDate) === iso)) days.push(iso);
    }
    s.host.innerHTML = `
      <section class="sql-card ft-route">
        <div class="ft-route__head"><div><p class="sql-eyebrow">${esc(sub.studentName)}</p><h2>${esc(sub.routeName)}</h2></div><span class="ft-code" dir="ltr">${esc(sub.routeCode)}</span></div>
        <dl class="ft-stops">
          <div><dt>نقطة الصعود</dt><dd>${esc(sub.pickupStop || "—")}${sub.pickupTime ? ` <bdi dir="ltr">${esc(sub.pickupTime)}</bdi>` : ""}</dd></div>
          <div><dt>نقطة النزول</dt><dd>${esc(sub.dropoffStop || "—")}${sub.dropoffTime ? ` <bdi dir="ltr">${esc(sub.dropoffTime)}</bdi>` : ""}</dd></div>
        </dl>
      </section>
      <section class="sql-card">
        <h3>رحلات اليوم <span class="sql-muted">${esc(dayName(today))}</span></h3>
        ${
          started
            ? `<ul class="ft-trips">${tripRow("morning", trips.find((t) => t.direction === "morning"), todayNotice)}${tripRow("afternoon", trips.find((t) => t.direction === "afternoon"), todayNotice)}</ul>`
            : `<p class="sql-muted">يبدأ اشتراك النقل يوم ${esc(dayName(from))}.</p>`
        }${until ? `<p class="sql-muted ft-until">ينتهي الاشتراك يوم ${esc(dayName(until))}.</p>` : ""}
      </section>
      <section class="sql-card">
        <h3>لن يركب الحافلة</h3>
        <p class="sql-muted">أخبر المدرسة مسبقاً حتى لا تنتظره الحافلة. يصل الإشعار إلى قسم الخدمات ويظهر في قائمة الرحلة.</p>
        <p class="ft-message" data-ft-message aria-live="polite"></p>
        ${
          days.length
            ? `<form class="ft-form" data-ft-form novalidate>
          <label>اليوم<select name="noticeDate" required>${days.map((iso) => `<option value="${iso}">${iso === today ? "اليوم — " : ""}${esc(dayName(iso))}</option>`).join("")}</select></label>
          <fieldset class="ft-directions"><legend>الرحلة</legend>${["both", "morning", "afternoon"].map((k, i) => `<label><input type="radio" name="direction" value="${k}" ${i === 0 ? "checked" : ""}>${directions[k]}</label>`).join("")}</fieldset>
          <label>السبب (اختياري)<input name="reason" maxlength="300" autocomplete="off" placeholder="مثلاً: موعد طبي، سيُحضره ولي الأمر"></label>
          <div class="sql-actions"><button type="submit" class="awn-btn awn-btn--primary">إرسال الإشعار</button></div>
        </form>`
            : '<p class="sql-muted">أرسلت إشعاراً لكل الأيام الدراسية المتاحة.</p>'
        }
        ${
          notices.length
            ? `<h4 class="ft-subhead">إشعاراتك القادمة</h4><ul class="ft-notices">${notices
                .map(
                  (n) => `<li><div><strong>${esc(dayName(isoDay(n.noticeDate)))}</strong><p>${directions[n.direction] || esc(n.direction)}${n.reason ? " · " + esc(n.reason) : ""}</p></div><button type="button" class="awn-btn awn-btn--secondary" data-ft-cancel="${esc(n.id)}">إلغاء الإشعار</button></li>`,
                )
                .join("")}</ul>`
            : ""
        }
      </section>`;
  }

  async function load(s, message) {
    try {
      s.data = await AwnHttp.data(s.base + "/family");
      render(s);
      if (message) say(s, message);
    } catch (error) {
      s.host.innerHTML = `<section class="sql-card"><h2>النقل المدرسي</h2><p role="alert">${esc(error.message || "تعذر تحميل بيانات النقل.")}</p></section>`;
    }
  }

  async function mount(host, { school, student }) {
    const s = { host, school, student, base: "/api/transport/" + encodeURIComponent(school), busy: false };
    host.innerHTML = '<section class="sql-card"><p role="status">جارٍ تحميل بيانات النقل…</p></section>';
    host.addEventListener("submit", async (event) => {
      const form = event.target.closest("[data-ft-form]");
      if (!form) return;
      event.preventDefault();
      if (s.busy) return;
      const sub = s.data.subscriptions.find((x) => x.studentId === s.student);
      const data = new FormData(form);
      const button = form.querySelector('[type="submit"]');
      s.busy = true;
      AwnUI.setBusy(button, true);
      try {
        await AwnHttp.data(s.base + "/family/notices", {
          method: "POST",
          body: JSON.stringify({
            transportEnrollmentId: sub.id,
            noticeDate: data.get("noticeDate"),
            direction: data.get("direction"),
            reason: String(data.get("reason") || "").trim() || null,
          }),
        });
        await load(s, `وصل إشعارك: ${directions[data.get("direction")]} يوم ${dayName(data.get("noticeDate"))}.`);
      } catch (error) {
        say(s, error.message || "تعذر إرسال الإشعار.", true);
        AwnUI.setBusy(button, false);
      } finally {
        s.busy = false;
      }
    });
    host.addEventListener("click", async (event) => {
      const button = event.target.closest("[data-ft-cancel]");
      if (!button || s.busy) return;
      s.busy = true;
      AwnUI.setBusy(button, true);
      try {
        await AwnHttp.data(s.base + "/family/notices/" + encodeURIComponent(button.dataset.ftCancel) + "/cancel", { method: "POST", body: "{}" });
        await load(s, "أُلغي الإشعار، وسيُنتظر الابن في الحافلة كالمعتاد.");
      } catch (error) {
        say(s, error.message || "تعذر إلغاء الإشعار.", true);
        AwnUI.setBusy(button, false);
      } finally {
        s.busy = false;
      }
    });
    await load(s);
  }

  window.AwnFamilyTransport = Object.freeze({ mount });
})();
