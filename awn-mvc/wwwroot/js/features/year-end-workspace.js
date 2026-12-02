/* End of year and promotion: the admin sets the school's promotion rules and prepares a decision for every student,
   the principal approves or returns it, and the admin executes it. Suggestions come from sealed results and
   attendance; missing data is shown as "needs a decision", never as a fail. */
(() => {
  const esc = (v) => AwnUtils.escapeHtml(String(v ?? ""));
  const labels = { promote: "ترفيع", repeat: "إعادة الصف", graduate: "تخرّج", makeup: "مكمل", undecided: "بحاجة لقرار", exceptional: "ترفيع استثنائي" };
  const statusLabels = { draft: "مسودة قيد الإعداد", submitted: "مقدّمة لاعتماد المدير", approved: "معتمدة، بانتظار التنفيذ", executed: "منفّذة" };
  const statusStyle = { draft: "draft", submitted: "submitted", approved: "approved", executed: "paid" };
  const pct = (v) => (v === null || v === undefined ? "—" : `${Number(v).toLocaleString("ar-JO-u-nu-latn", { maximumFractionDigits: 1 })}%`);

  async function mount(host, { school }) {
    if (!host) return;
    const base = `/api/year-end/${school}`;
    let settings = null, view = null;
    const notify = (message, kind) => window.AwnUI?.notify(host, message, kind);
    const send = (url, method, body) => AwnHttp.data(url, { method, body: JSON.stringify(body ?? {}) });

    async function load() {
      host.innerHTML = '<p role="status" class="payroll-msg" data-kind="loading">جارٍ تحميل نهاية السنة…</p>';
      try {
        settings = await AwnHttp.data(base + "/settings");
        view = await AwnHttp.data(base + "/run");
        render();
      } catch (err) {
        host.innerHTML = `<div class="payroll-card"><p class="payroll-msg" data-kind="error" role="alert">تعذر تحميل نهاية السنة: ${esc(err.message)}</p></div>`;
      }
    }

    const gradeName = (id) => settings.grades.find((g) => g.id === id)?.name || "—";
    const classOptions = (selected, gradeId) => view.targets
      .filter((c) => !gradeId || c.gradeId === gradeId)
      .map((c) => `<option value="${esc(c.id)}" ${c.id === selected ? "selected" : ""}>${esc(c.name)} · ${esc(c.gradeName)} (${c.enrolled}/${c.capacity ?? "∞"})</option>`).join("");

    function prepareHtml() {
      if (!settings.canPrepare) return '<div class="payroll-card"><p class="payroll-subtitle">لا توجد قرارات نهاية سنة مقدّمة للاعتماد حالياً.</p></div>';
      const open = settings.years.filter((y) => ["active", "planned"].includes(y.status));
      return `<div class="payroll-card">
        <h3>إعداد قرارات نهاية السنة</h3>
        <p class="payroll-subtitle">يقترح عون لكل طالب ترفيعاً أو إكمالاً أو إعادة أو تخرجاً من النتائج المنشورة ونسبة الغياب، وفق الإعدادات أدناه. تراجع القرارات وتعدلها، ثم تقدّمها لاعتماد المدير، ولا يُنقل أي طالب قبل الاعتماد والتنفيذ.</p>
        <form class="payroll-form" data-ye-create><div class="payroll-form-grid">
          <div class="payroll-field"><label for="ye-from">السنة المنتهية</label><select id="ye-from" name="fromYearId" required class="payroll-control">${open.filter((y) => y.status === "active").map((y) => `<option value="${esc(y.id)}">${esc(y.name)}</option>`).join("")}</select></div>
          <div class="payroll-field"><label for="ye-to">السنة التالية</label><select id="ye-to" name="toYearId" required class="payroll-control">${open.filter((y) => y.status === "planned").map((y) => `<option value="${esc(y.id)}">${esc(y.name)}</option>`).join("")}</select></div>
        </div>
        ${open.some((y) => y.status === "active") && open.some((y) => y.status === "planned") ? '<div class="payroll-btn-group"><button type="submit" class="awn-btn awn-btn--primary">إعداد القرارات المقترحة</button></div>' : '<p class="payroll-msg" data-kind="error">نهاية السنة تحتاج سنة دراسية نشطة، والسنة التالية بحالة «مخططة» مع شعبها، من تهيئة السنة الدراسية.</p>'}
        </form>
        ${(view.history || []).length ? `<p class="payroll-subtitle">نُفّذت سابقاً: ${view.history.map((h) => `${esc(h.fromYearName)} ← ${esc(h.toYearName)} (${esc(AwnUtils.formatDate(h.executedAt))})`).join("، ")}</p>` : ""}</div>`;
    }

    function rowHtml(d, editable) {
      const details = JSON.parse(d.details || "{}");
      const notes = (details.notes || []).map((n) => `<small class="ye-note">${esc(n)}</small>`).join("");
      const failedSubjects = (details.subjects || []).filter((s) => s.failed);
      const makeup = d.makeup ? JSON.parse(d.makeup) : {};
      const info = `<td><strong>${esc(d.name)}</strong> <span class="payroll-ltr-num">${esc(d.number)}</span>${notes}</td>
        <td>${pct(d.average)}</td><td>${d.failedSubjects ?? "—"}</td><td>${pct(d.absence)}</td>
        <td><span class="status-pill status-${d.suggestion === "undecided" ? "cancelled" : "active"}">${labels[d.suggestion]}</span></td>`;
      if (!editable)
        return `<tr>${info}<td>${d.decision ? labels[d.decision] : "—"}</td><td>${esc(d.targetClassName || (d.decision === "graduate" ? "—" : ""))}</td><td>${esc(d.reason || "")}</td></tr>`;
      const decisions = ["", ...(d.fromGradeId && settings.grades.find((g) => g.id === d.fromGradeId)?.isFinal ? ["graduate", "repeat"] : ["promote", "repeat"]), "exceptional"];
      return `<tr data-ye-row="${esc(d.studentId)}">${info}
        <td><select data-ye-decision aria-label="قرار ${esc(d.name)}" class="payroll-control">${decisions.map((k) => `<option value="${k}" ${k === (d.decision || "") ? "selected" : ""}>${k ? labels[k] : "حسب الأسس"}</option>`).join("")}</select>
          ${d.suggestion === "makeup" ? `<fieldset class="ye-makeup"><legend>نتائج الإكمال</legend>${failedSubjects.map((s) => `<label>${esc(s.name)} <select data-ye-makeup="${esc(s.id)}" class="payroll-control"><option value="">—</option><option value="pass" ${makeup[s.id] === "pass" ? "selected" : ""}>ناجح</option><option value="fail" ${makeup[s.id] === "fail" ? "selected" : ""}>راسب</option></select></label>`).join("")}</fieldset>` : ""}</td>
        <td><select data-ye-target aria-label="شعبة ${esc(d.name)} في السنة التالية" class="payroll-control"><option value="">—</option>${classOptions(d.targetClassId)}</select></td>
        <td><input data-ye-reason maxlength="500" value="${esc(d.reason || "")}" aria-label="سبب القرار" placeholder="مطلوب عند مخالفة الاقتراح" class="payroll-control"> <button type="button" class="payroll-action-btn" data-ye-save>حفظ</button></td></tr>`;
    }

    function runHtml() {
      const run = view.run, s = view.summary;
      const prepare = settings.canPrepare, approve = settings.canApprove && !run.isPreparer;
      const editable = prepare && run.status === "draft";
      const groups = [...new Map(view.decisions.map((d) => [d.fromClassId, d])).values()];
      const actions = [
        editable ? '<button type="button" class="awn-btn awn-btn--primary" data-ye-act="submit">تقديم لاعتماد المدير</button>' : "",
        prepare && run.status === "approved" ? '<button type="button" class="awn-btn awn-btn--primary" data-ye-act="execute">تنفيذ نهاية السنة</button>' : "",
        prepare && ["draft", "submitted", "approved"].includes(run.status) ? '<button type="button" class="awn-btn awn-btn--secondary" data-ye-act="cancel">إلغاء العملية</button>' : "",
      ].join("");
      return `<div class="payroll-card">
        <div class="payroll-header-row"><div><h3>نهاية السنة ${esc(run.fromYearName)} ← ${esc(run.toYearName)}</h3>
          <p class="payroll-subtitle">الحالة: <span class="status-pill status-${statusStyle[run.status] || "draft"}">${esc(statusLabels[run.status] || run.status)}</span></p></div>
          <div class="payroll-btn-group">${actions}</div></div>
        ${run.decisionNote ? `<p class="payroll-msg" data-kind="warning">ملاحظة المدير: ${esc(run.decisionNote)}</p>` : ""}
        ${view.warnings.length && run.status !== "executed" ? `<div class="payroll-msg" data-kind="warning"><strong>تنبيهات للاعتماد:</strong><ul>${view.warnings.map((w) => `<li>${esc(w)}</li>`).join("")}</ul></div>` : ""}
        <p class="payroll-subtitle">${s.total} طالب: ${s.promote} ترفيع · ${s.repeat} إعادة · ${s.graduate} تخرّج${s.pending ? ` · <strong>${s.pending} بحاجة لقرار</strong>` : ""}</p>
        ${run.status === "submitted" && approve ? `<form class="payroll-form" data-ye-review><div class="payroll-field"><label for="ye-note">ملاحظة (مطلوبة عند الإعادة)</label><textarea id="ye-note" name="note" maxlength="1000" rows="2" class="payroll-control"></textarea></div>
          <div class="payroll-btn-group"><button type="submit" name="action" value="approve" class="awn-btn awn-btn--primary">اعتماد القرارات</button><button type="submit" name="action" value="return" class="awn-btn awn-btn--secondary">إعادة للتعديل</button></div></form>` : ""}
        ${run.status === "submitted" && settings.canApprove && run.isPreparer ? '<p class="payroll-msg" data-kind="warning">أعددتَ هذه القرارات، فيعتمدها مدير آخر.</p>' : ""}
        ${run.status === "executed" ? '<p class="payroll-msg" data-kind="success">نُفّذت نهاية السنة: سُجّل الطلاب في السنة التالية، وأُغلقت السنة المنتهية.</p>' : ""}
      </div>
      ${groups.map((first) => {
        const rows = view.decisions.filter((d) => d.fromClassId === first.fromClassId);
        const next = settings.grades.find((g) => g.id === first.fromGradeId)?.nextGradeId;
        return `<details class="payroll-card" open><summary><strong>${esc(first.fromClassName)}</strong> · ${esc(first.fromGradeName)} · ${rows.length} طالب</summary>
          ${editable ? `<div class="payroll-form-grid" data-ye-bulk="${esc(first.fromClassId)}">
            ${next ? `<div class="payroll-field"><label>شعبة المرفّعين في ${esc(gradeName(next))}</label><select data-ye-bulk-target="promote" class="payroll-control"><option value="">—</option>${classOptions(null, next)}</select></div>` : ""}
            <div class="payroll-field"><label>شعبة المعيدين في ${esc(first.fromGradeName)}</label><select data-ye-bulk-target="repeat" class="payroll-control"><option value="">—</option>${classOptions(null, first.fromGradeId)}</select></div>
          </div>` : ""}
          <div class="payroll-table-wrap"><table class="payroll-table"><caption class="sr-only">قرارات طلاب ${esc(first.fromClassName)}</caption>
            <thead><tr><th scope="col">الطالب</th><th scope="col">المعدل</th><th scope="col">مواد الرسوب</th><th scope="col">الغياب</th><th scope="col">المقترح</th><th scope="col">القرار</th><th scope="col">شعبة السنة التالية</th><th scope="col">السبب</th></tr></thead>
            <tbody>${rows.map((d) => rowHtml(d, editable)).join("")}</tbody></table></div></details>`;
      }).join("")}`;
    }

    function settingsHtml() {
      const p = settings.policy;
      return `<details class="payroll-card" ${view.run ? "" : "open"}><summary><strong>أسس النجاح والترفيع في المدرسة</strong></summary>
        <p class="payroll-subtitle">القيم الافتراضية من أسس النجاح والإكمال والرسوب لوزارة التربية والتعليم 2026/2027، ويمكن ضبطها للمدرسة.</p>
        <form class="payroll-form" data-ye-settings>
          <div class="payroll-form-grid">
            <div class="payroll-field"><label for="ye-pass">علامة النجاح في المادة (%)</label><input id="ye-pass" name="passPercent" type="number" min="1" max="100" step="0.5" value="${p.passPercent}" required class="payroll-control"></div>
            <div class="payroll-field"><label for="ye-makeup">أقصى عدد مواد للإكمال</label><input id="ye-makeup" name="makeupMaxSubjects" type="number" min="0" max="20" value="${p.makeupMaxSubjects}" required class="payroll-control"></div>
            <div class="payroll-field"><label for="ye-absence">حد الغياب من أيام الدوام (%)</label><input id="ye-absence" name="absenceLimitPercent" type="number" min="0" max="100" step="0.5" value="${p.absenceLimitPercent}" required class="payroll-control"></div>
            <div class="payroll-field"><label for="ye-cap">تنبيه نسبة الراسبين في الصف (%)</label><input id="ye-cap" name="failCapPercent" type="number" min="0" max="100" step="0.5" value="${p.failCapPercent}" required class="payroll-control"></div>
          </div>
          <div class="payroll-table-wrap"><table class="payroll-table"><caption>الصفوف: الترفيع التلقائي (الأول حتى الثالث وفق الأسس)، والصف الأخير، والصف التالي</caption>
            <thead><tr><th scope="col">الصف</th><th scope="col">يُرفَّع تلقائياً</th><th scope="col">الصف الأخير (تخرّج)</th><th scope="col">يُرفَّع إلى</th></tr></thead>
            <tbody>${settings.grades.map((g) => `<tr data-ye-grade="${esc(g.id)}"><td>${esc(g.name)}</td>
              <td><input type="checkbox" data-ye-auto ${g.autoPromote ? "checked" : ""} aria-label="ترفيع تلقائي ${esc(g.name)}"></td>
              <td><input type="checkbox" data-ye-final ${g.isFinal ? "checked" : ""} aria-label="الصف الأخير ${esc(g.name)}"></td>
              <td><select data-ye-next class="payroll-control" aria-label="الصف التالي بعد ${esc(g.name)}"><option value="">—</option>${settings.grades.filter((x) => x.id !== g.id).map((x) => `<option value="${esc(x.id)}" ${x.id === g.nextGradeId ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></td></tr>`).join("")}</tbody></table></div>
          <fieldset class="ye-subjects"><legend>مواد لا تُحسب في النجاح والرسوب (مثل المواد الإضافية في المدارس الخاصة)</legend>
            ${settings.subjects.map((s) => `<label><input type="checkbox" data-ye-excluded value="${esc(s.id)}" ${s.excluded ? "checked" : ""}> ${esc(s.name)}</label>`).join("")}</fieldset>
          <div class="payroll-btn-group"><button type="submit" class="awn-btn awn-btn--primary">حفظ الأسس</button></div>
        </form></details>`;
    }

    function render() {
      host.innerHTML = `<div class="payroll-workspace ye-workspace">
        <div class="payroll-card"><h2 class="payroll-title">نهاية السنة والترفيع</h2>
        <p class="payroll-subtitle">يُعِدّ الآدمن القرارات، ويعتمدها المدير، ثم ينفذها الآدمن في خطوة واحدة: يُسجَّل الطلاب في السنة التالية، ويُعلَّم المتخرجون، وتُغلق السنة المنتهية.</p></div>
        ${view.run ? runHtml() : prepareHtml()}
        ${settings.canPrepare ? settingsHtml() : ""}
      </div>`;
    }

    async function act(work, success) {
      try { await work(); if (success) notify(success, "success"); await load(); }
      catch (err) {
        notify(err.message, "error");
        host.querySelectorAll("[data-ye-act]").forEach((b) => { b.disabled = false; b.removeAttribute("aria-busy"); });
        const busy = host.querySelector('[data-ye-act="execute"]'); if (busy) busy.textContent = "تنفيذ نهاية السنة";
      }
    }

    host.addEventListener("submit", async (e) => {
      const form = e.target;
      e.preventDefault();
      if (form.matches("[data-ye-create]")) {
        const fd = new FormData(form);
        await act(() => send(base + "/runs", "POST", { fromYearId: fd.get("fromYearId"), toYearId: fd.get("toYearId") }), "أُعدّت القرارات المقترحة لكل الطلاب. راجعها قبل التقديم.");
      } else if (form.matches("[data-ye-settings]")) {
        const fd = new FormData(form);
        const grades = [...form.querySelectorAll("[data-ye-grade]")].map((row) => ({
          gradeId: row.dataset.yeGrade, autoPromote: row.querySelector("[data-ye-auto]").checked,
          isFinal: row.querySelector("[data-ye-final]").checked, nextGradeId: row.querySelector("[data-ye-final]").checked ? null : row.querySelector("[data-ye-next]").value || null,
        }));
        await act(() => send(base + "/settings", "PUT", {
          passPercent: Number(fd.get("passPercent")), makeupMaxSubjects: Number(fd.get("makeupMaxSubjects")),
          absenceLimitPercent: Number(fd.get("absenceLimitPercent")), failCapPercent: Number(fd.get("failCapPercent")),
          grades, excludedSubjectIds: [...form.querySelectorAll("[data-ye-excluded]:checked")].map((i) => i.value),
        }), "حُفظت أسس النجاح والترفيع.");
      } else if (form.matches("[data-ye-review]")) {
        const action = e.submitter?.value || "approve";
        await act(() => send(`${base}/runs/${view.run.id}/review`, "POST", { action, note: new FormData(form).get("note") || null }),
          action === "approve" ? "اعتُمدت قرارات نهاية السنة؛ ينفذها الآدمن." : "أُعيدت القرارات للتعديل مع ملاحظتك.");
      }
    });

    host.addEventListener("change", async (e) => {
      const select = e.target.closest("[data-ye-bulk-target]");
      if (!select || !select.value) return;
      const fromClassId = select.closest("[data-ye-bulk]").dataset.yeBulk;
      await act(() => send(`${base}/runs/${view.run.id}/classes`, "PUT", { fromClassId, kind: select.dataset.yeBulkTarget, targetClassId: select.value }),
        select.dataset.yeBulkTarget === "promote" ? "نُقل مرفّعو الشعبة إلى الشعبة المختارة." : "نُقل معيدو الشعبة إلى الشعبة المختارة.");
    });

    host.addEventListener("click", async (e) => {
      const save = e.target.closest("[data-ye-save]");
      if (save) {
        const row = save.closest("[data-ye-row]");
        const makeupInputs = [...row.querySelectorAll("[data-ye-makeup]")];
        const makeup = makeupInputs.length && makeupInputs.every((i) => i.value) ? Object.fromEntries(makeupInputs.map((i) => [i.dataset.yeMakeup, i.value])) : null;
        await act(() => send(`${base}/runs/${view.run.id}/students/${row.dataset.yeRow}`, "PUT", {
          decision: row.querySelector("[data-ye-decision]").value || null,
          targetClassId: row.querySelector("[data-ye-target]").value || null,
          reason: row.querySelector("[data-ye-reason]").value.trim() || null,
          makeup,
        }), "حُفظ قرار الطالب.");
        return;
      }
      const button = e.target.closest("[data-ye-act]");
      if (!button) return;
      const kind = button.dataset.yeAct, id = view.run.id;
      if (kind === "execute") {
        const ok = await window.AwnUI?.confirm({ title: "تنفيذ نهاية السنة", body: "سيُسجَّل الطلاب في السنة التالية، ويُعلَّم المتخرجون، وتُغلق السنة المنتهية بشعبها وفصولها وإسناداتها. لا يمكن التراجع عن هذه الخطوة من الشاشة.", confirmLabel: "تنفيذ", danger: true });
        if (!ok) return;
        // Executing moves every student in one transaction and takes a moment: say so and lock the actions.
        host.querySelectorAll("[data-ye-act]").forEach((b) => { b.disabled = true; });
        button.textContent = "جارٍ التنفيذ…";
        button.setAttribute("aria-busy", "true");
        await act(() => send(`${base}/runs/${id}/execute`, "POST"), "نُفّذت نهاية السنة.");
      } else if (kind === "cancel") {
        const ok = await window.AwnUI?.confirm({ title: "إلغاء العملية", body: "تُلغى القرارات المعدّة لهذه السنة، ويمكن إعدادها من جديد.", confirmLabel: "إلغاء العملية", danger: true });
        if (!ok) return;
        await act(() => send(`${base}/runs/${id}/cancel`, "POST"), "أُلغيت العملية.");
      } else if (kind === "submit") {
        await act(() => send(`${base}/runs/${id}/submit`, "POST"), "قُدّمت القرارات لاعتماد المدير.");
      }
    });

    await load();
  }
  window.AwnYearEnd = Object.freeze({ mount });
})();
