(() => {
  const states = new Set(),
    esc = (v) => AwnUtils.escapeHtml(String(v ?? "")),
    labels = {
      single_choice: "اختيار مفرد",
      multiple_choice: "اختيار متعدد",
      text: "إجابة نصية",
      numeric: "إجابة رقمية",
      draft: "مسودة",
      submitted: "مرسل للمراجعة / مسلم",
      approved: "معتمد",
      returned: "معاد للتعديل",
      published: "منشور",
      closed: "مغلق",
      archived: "مؤرشف",
      in_progress: "قيد الإجابة",
      graded: "مصَحح ومعتمد",
      void: "ملغى",
    };
  const txt = (v) => esc(labels[v] || v),
    btn = (attrs, label, disabled = false) =>
      `<button type="button" ${attrs} ${disabled ? "disabled" : ""}>${label}</button>`,
    field = (name, label, type = "text", attrs = "") =>
      `<label>${label}<input name="${name}" type="${type}" ${attrs}></label>`,
    opts = (rows) => rows.map((r) => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join("");
  const examIcon=name=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${({book:'M5 3h14v18H5zM8 7h8M8 11h8M8 15h5',calendar:'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2',clock:'M12 8v4l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0'})[name]}"/></svg>`;
  const date = (v) => AwnUtils.dateTime(v),
    inputDate = (v) => {
      const d = v ? new Date(v) : new Date();
      return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    };
  const form = (kind, body, attrs = "") =>
    `<form data-as-form="${kind}" ${attrs}><fieldset>${body}<div class="sql-actions"><button type="submit">${kind === "grading" ? "اعتماد التصحيح" : "حفظ"}</button>${btn("data-as-cancel", "العودة")}</div></fieldset></form>`;
  const live = () => {
    for (const s of states)
      if (!s.host.isConnected) {
        clearInterval(s.timer);
        states.delete(s);
      }
    return [...states];
  };
  const discard = (s) => !s.dirty || window.confirm("توجد تعديلات أو إجابات غير محفوظة. هل تريد تركها؟");
  const message = (s, m, error = false) => {
    const n = s.host.querySelector("[data-as-message]");
    if (n) {
      n.textContent = m;
      n.setAttribute("role", error ? "alert" : "status");
    }
  };
  const api = (s, path, options) => AwnHttp.data(s.base + path, options);
  async function busy(s, fn) {
    if (s.busy) return;
    s.busy = true;
    s.host.setAttribute("aria-busy", "true");
    try {
      return await fn();
    } catch (e) {
      const loading = s.role === "student" && s.host.querySelector("[data-as-loading]");
      if (loading) loading.outerHTML = btn("data-as-refresh", "إعادة المحاولة");
      message(s, e.message, true);
    } finally {
      s.busy = false;
      s.host.removeAttribute("aria-busy");
    }
  }
  function shell(s, html, bar = "") {
    clearInterval(s.timer);
    s.timer = null;
    if (s.role === "student") {
      const status = '<p data-as-message role="status" aria-live="polite"></p>';
      s.host.innerHTML = `<section class="sql-card lw-workspace sa-workspace as-student">${bar ? `<div class="as-exam-bar">${bar}${status}</div>` : status}<div data-as-content>${html}</div></section>`;
      s.dirty = false;
      return;
    }
    s.host.innerHTML = `<div class="sql-page-heading"><h2>بنك الأسئلة والاختبارات</h2>${btn("data-as-refresh", "تحديث البيانات")}</div><nav class="sql-actions awn-tabs" aria-label="أقسام التقييم">${s.role !== "student" ? btn(`data-as-view="bank" aria-pressed="${s.view === 'bank'}"`, "بنك الأسئلة") : ""}${btn(`data-as-view="exams" aria-pressed="${s.view !== 'bank'}"`, "الاختبارات")}</nav><p data-as-message role="status"></p><div data-as-content>${html}</div>`;
    s.dirty = false;
  }
  function pager(offset, limit, count, total) {
    return `<div class="sql-pagination">${btn('data-as-page="-1"', "السابق", offset === 0)}<span>${count ? offset + 1 : 0}–${offset + count} من ${total}</span>${btn('data-as-page="1"', "التالي", offset + count >= total)}</div>`;
  }
  // The student's own pages: what can be taken now, one exam's rules, then the paper itself.
  const when = (v) =>
    AwnUtils.dateTime(v, { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" }).replace(/ (?=\d+:)| (?=[صم]$)/g, "\u00a0");
  const minutes = (n) => new Intl.NumberFormat("ar-u-nu-latn", { style: "unit", unit: "minute", unitDisplay: "long" }).format(n);
  function away(v, now) {
    const ms = Date.parse(v) - Date.parse(now),
      relative = new Intl.RelativeTimeFormat("ar-u-nu-latn");
    if (ms < 36e5) return relative.format(Math.max(1, Math.ceil(ms / 6e4)), "minute");
    return ms < 864e5 ? relative.format(Math.floor(ms / 36e5), "hour") : relative.format(Math.floor(ms / 864e5), "day");
  }
  const badge = ([tone, text]) => `<span class="sa-state sa-state--${tone}">${esc(text)}</span>`;
  function examState(e) {
    if (e.phase === "active") return ["warn", "محاولة جارية"];
    if (e.phase === "open") return ["todo", e.attemptCount ? "بقيت لك محاولة" : "متاح الآن"];
    if (e.phase === "upcoming") return ["info", "لم يبدأ بعد"];
    if (e.score != null) return ["done", `العلامة: ${e.score} / ${e.maximumScore}`];
    if (e.attemptStatus === "in_progress") return ["closed", "انتهى وقت محاولتك"];
    return e.attemptStatus ? ["info", "قدّمته، بانتظار النتيجة"] : ["closed", "لم تقدّمه"];
  }
  const examTiming = (e, now) => (e.phase === "upcoming" ? `يبدأ ${away(e.opensAt, now)}` : ["active", "open"].includes(e.phase) ? `يُغلق ${away(e.closesAt, now)}` : "");
  function studentExams(s, d) {
    if (!d.records.length)
      return '<div class="sa-empty"><h2>لا توجد اختبارات حتى الآن</h2><p>يظهر الاختبار هنا عندما ينشره معلمك لشعبتك.</p></div>';
    const row = (e) => {
      const now = ["active", "open"].includes(e.phase),
        timing = examTiming(e, d.serverNow);
      return `<li class="sa-row"><div><h3>${esc(e.title)}</h3><p>${esc(e.subjectName)} · ${esc(minutes(e.durationMinutes))}</p></div><div class="sa-row-due"><strong>${esc(when(now ? e.closesAt : e.opensAt))}</strong>${timing ? `<span>${esc(timing)}</span>` : ""}</div><div>${badge(examState(e))}</div>${btn(`data-as-exam="${esc(e.id)}" ${e.phase === "active" ? `data-as-attempt="${esc(e.activeAttemptId)}"` : ""} class="${now ? "sa-primary" : ""}" aria-label="${now ? "فتح" : "عرض"}: ${esc(e.title)}"`, e.phase === "active" ? "تابع الحل" : now ? "افتح الاختبار" : "عرض")}</li>`;
    };
    const group = (title, phases) => {
      const rows = d.records.filter((e) => phases.includes(e.phase));
      return rows.length ? `<section class="sa-group"><h2>${title}</h2><ul class="sa-list">${rows.map(row).join("")}</ul></section>` : "";
    };
    return group("متاح الآن", ["active", "open"]) + group("القادمة", ["upcoming"]) + group("السابقة", ["done"]) + (d.total > d.records.length ? pager(d.offset, d.limit, d.records.length, d.total) : "");
  }
  function studentExam(s) {
    const { exam: e, attempts, serverNow } = s.detail,
      timing = examTiming(e, serverNow),
      can = ["active", "open"].includes(e.phase);
    const attemptState = (a) =>
      a.status === "in_progress" ? (a.id === e.activeAttemptId ? ["warn", "جارية"] : ["closed", "انتهى وقتها"]) : a.status === "void" ? ["closed", "ملغاة"] : a.status === "graded" && e.resultsReleasedAt ? ["done", "أُعلنت النتيجة"] : ["info", "بانتظار النتيجة"];
    return `<div class="sa-detail">${btn('data-as-cancel class="sa-back"', "كل الاختبارات")}
      <header class="sa-head"><div><h2>${esc(e.title)}</h2><p>${esc(e.subjectName)}</p></div>${badge(examState(e))}</header>
      <dl class="sa-facts"><div><dt>يبدأ</dt><dd>${esc(when(e.opensAt))}${e.phase === "upcoming" ? `<small>${esc(timing)}</small>` : ""}</dd></div><div><dt>يُغلق</dt><dd>${esc(when(e.closesAt))}${can ? `<small>${esc(timing)}</small>` : ""}</dd></div><div><dt>المدة</dt><dd>${esc(minutes(e.durationMinutes))}</dd></div><div><dt>المحاولات</dt><dd>استخدمت ${esc(e.attemptCount)} من ${esc(e.maximumAttempts)}</dd></div></dl>
      ${can ? `<section class="as-start"><h3>${e.phase === "active" ? "محاولتك ما زالت جارية" : "قبل أن تبدأ"}</h3><ul><li>يبدأ الوقت عند الضغط على «ابدأ الاختبار»، ولا يتوقف إذا أغلقت الصفحة.</li><li>ينتهي الاختبار عند موعد الإغلاق حتى لو بقي من مدتك وقت.</li><li>تُحفظ إجاباتك تلقائيًا، ويُسلَّم آخر حفظ عند انتهاء الوقت.</li></ul>${btn('data-as-start class="sa-primary"', e.phase === "active" ? "تابع الحل" : "ابدأ الاختبار")}</section>` : ""}
      ${attempts.length ? `<section><h3>محاولاتك</h3><ul class="sa-list">${attempts.map((a) => `<li class="as-own-attempt"><div><strong>المحاولة ${esc(a.attemptNo)}</strong><p class="sa-muted">بدأت ${esc(when(a.startedAt))}</p></div>${badge(attemptState(a))}${btn(`data-as-attempt="${esc(a.id)}" aria-label="فتح المحاولة ${esc(a.attemptNo)}"`, a.id === e.activeAttemptId ? "تابع الحل" : "عرض")}</li>`).join("")}</ul></section>` : ""}</div>`;
  }
  const unanswered = (s, f) =>
    answerPayload(s, f).flatMap(({ answer: a }, i) => (a === null || a.length === 0 || (typeof a === "string" && !a.trim()) ? [i + 1] : []));
  function progress(s) {
    const f = s.host.querySelector('[data-as-form="answers"]'),
      n = s.host.querySelector("[data-as-progress]");
    if (f && n) n.textContent = `أجبت عن ${s.detail.questions.length - unanswered(s, f).length} من ${s.detail.questions.length}`;
  }
  // A new page replaces the clicked button, so put keyboard and screen-reader users at its heading.
  function toTop(s) {
    const heading = s.host.querySelector("[data-as-content] h2");
    if (s.role !== "student" || !heading) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    s.host.scrollIntoView?.({ block: "start" });
  }
  function studentAttempt(s, canAnswer) {
    const d = s.detail,
      a = d.attempt,
      shown = (q, codes) => codes.map((code) => q.options.find((o) => o.code === code)?.text || code).join("، ");
    const input = (q, i) => {
      const v = q.answer;
      if (q.type.includes("choice"))
        return `${q.type === "multiple_choice" ? '<p class="sa-muted">اختر كل ما ينطبق.</p>' : ""}${q.options.map((o) => `<label class="as-option"><input type="${q.type === "single_choice" ? "radio" : "checkbox"}" name="answer-${esc(q.questionId)}" value="${esc(o.code)}" ${Array.isArray(v) && v.includes(o.code) ? "checked" : ""}><span>${esc(o.text)}</span></label>`).join("")}`;
      return q.type === "numeric"
        ? `<input class="as-number" aria-label="الإجابة الرقمية للسؤال ${i + 1}" type="number" step="any" min="-1000000000" max="1000000000" placeholder="اكتب الرقم" data-as-answer value="${esc(v ?? "")}">`
        : `<textarea aria-label="الإجابة النصية للسؤال ${i + 1}" data-as-answer maxlength="10000" rows="4" placeholder="اكتب إجابتك هنا.">${esc(v ?? "")}</textarea>`;
    };
    const review = (q) => {
      const v = q.answer,
        text = Array.isArray(v) ? shown(q, v) : (v ?? "");
      return `<p class="lw-prose">${text === "" ? '<span class="sa-muted">لم تجب عن هذا السؤال.</span>' : `<strong>إجابتك:</strong> ${esc(text)}`}</p>${d.resultsVisible ? `<p class="lw-prose"><strong>${q.type === "text" ? "إرشاد التصحيح" : "الإجابة الصحيحة"}:</strong> ${esc(q.type.includes("choice") ? shown(q, q.answerKey.correctCodes) : q.type === "numeric" ? q.answerKey.numericValue : q.answerKey.markingNotes || "حسب تصحيح المعلم")}</p>${q.feedback ? `<p class="lw-prose"><strong>ملاحظة المعلم:</strong> ${esc(q.feedback)}</p>` : ""}` : ""}`;
    };
    const mark = (q) =>
      d.resultsVisible ? badge([q.score >= q.maximumScore ? "done" : q.score > 0 ? "warn" : "closed", `الدرجة: ${q.score ?? 0} / ${q.maximumScore}`]) : `<span class="sa-muted">العلامة ${esc(q.maximumScore)}</span>`;
    const questions = d.questions
      .map((q, i) => `<section class="as-question" role="group" aria-label="السؤال ${i + 1}: ${esc(q.prompt)}" data-as-response="${esc(q.questionId)}" data-type="${esc(q.type)}"><header><h3>السؤال ${i + 1}</h3>${mark(q)}</header><p class="as-prompt">${esc(q.prompt)}</p>${canAnswer ? input(q, i) : review(q)}</section>`)
      .join("");
    if (canAnswer) {
      shell(
        s,
        `<div class="sa-detail"><h2 class="as-paper-title">${esc(a.title)}</h2><form data-as-form="answers" data-revision="${esc(a.revision)}"><fieldset>${questions}<div class="sql-actions">${btn('data-as-submit-attempt class="sa-primary"', "تسليم الاختبار")}<button type="submit">حفظ الآن</button>${btn("data-as-cancel", "الخروج مؤقتًا")}</div><p class="sa-muted">تُحفظ إجاباتك تلقائيًا كل 15 ثانية عند الاتصال. الخروج لا يوقف الوقت.</p></fieldset></form></div>`,
        '<span data-as-progress></span><strong data-as-countdown role="timer" aria-label="الوقت المتبقي"></strong><span class="sa-hidden" role="status" data-as-warning></span>',
      );
      progress(s);
      return;
    }
    const total = (key) => Number(d.questions.reduce((sum, q) => sum + Number(q[key] || 0), 0).toFixed(4));
    shell(
      s,
      `<div class="sa-detail">${btn('data-as-cancel class="sa-back"', "العودة للاختبار")}<header class="sa-head"><div><h2>${esc(a.title)}</h2><p>بدأت ${esc(when(a.startedAt))}</p></div>${badge(d.resultsVisible ? ["done", `العلامة: ${total("score")} / ${total("maximumScore")}`] : a.status === "void" ? ["closed", "محاولة ملغاة"] : ["info", "بانتظار النتيجة"])}</header>${d.resultsVisible || a.status === "void" ? "" : '<div class="sa-note"><p>سُلّمت إجاباتك. تظهر الدرجة والإجابات الصحيحة بعد أن يعلن المعلم النتائج.</p></div>'}<div>${questions}</div></div>`,
    );
  }
  async function render(s) {
    if (s.attempt) {
      s.detail = await api(s, "/attempts/" + s.attempt);
      if (
        s.role === "student" &&
        s.detail.attempt.status === "in_progress" &&
        Date.parse(s.detail.attempt.deadline) <= Date.parse(s.detail.serverNow)
      ) {
        await api(s, "/attempts/" + s.attempt + "/answers", {
          method: "PUT",
          body: JSON.stringify({ revision: s.detail.attempt.revision, submit: true, answers: [] }),
        });
        s.detail = await api(s, "/attempts/" + s.attempt);
      }
      renderAttempt(s);
      return;
    }
    if (s.exam) {
      s.detail = await api(s, "/exams/" + s.exam);
      renderExam(s);
      return;
    }
    if (s.view === "bank") {
      const d = await api(s, `/questions?limit=50&offset=${s.offset}&search=${encodeURIComponent(s.search)}`);
      shell(
        s,
        `<section class="as-question-bank"><header class="as-list-heading"><div><span>التخطيط والتقييم</span><h3>بنك أسئلتي</h3><p>نظّم أسئلتك وراجع نسخها، ثم اختر منها عند إعداد الاختبارات.</p></div>${s.role==='teacher'?btn('data-as-new-question class="as-create-exam"','<span aria-hidden="true">＋</span> إضافة سؤال'):''}</header><form data-as-search class="as-bank-search"><label>ابحث في بنك الأسئلة<div class="as-search-input">${examIcon('book')}<input name="search" type="search" maxlength="100" placeholder="اكتب اسم المادة أو جزءًا من السؤال…" value="${esc(s.search)}"></div></label><button type="submit">بحث الأسئلة</button><span>${esc(d.total)} سؤال</span></form><p class="as-list-note">تُحفظ كل نسخة مستقلة، وتبقى الاختبارات المنشورة مرتبطة بالنسخة التي اعتمدتها.</p><div class="as-bank-grid">${d.records.map(q=>`<article class="as-bank-card"><header><span class="as-bank-subject">${examIcon('book')}${esc(q.subjectName)}</span><span class="as-bank-version">النسخة ${esc(q.version)}</span></header><p class="as-bank-prompt">${esc(q.prompt)}</p><div class="as-bank-tags"><span class="as-question-type as-question-type-${esc(q.type)}">${txt(q.type)}</span><span>مستوى بلوم ${esc(q.bloomLevel)}</span></div><footer>${btn(`data-as-question="${esc(q.id)}" class="as-open-exam"`,s.role==='teacher'?'عرض السؤال وإصداراته <span aria-hidden="true">←</span>':'عرض السؤال <span aria-hidden="true">←</span>')}</footer></article>`).join('')||'<div class="as-list-empty">لا توجد أسئلة مطابقة. جرّب عبارة أخرى أو أضف سؤالًا جديدًا.</div>'}</div>${pager(s.offset,50,d.records.length,d.total)}</section>`,
      );
    } else {
      const d = await api(s, `/exams?limit=50&offset=${s.offset}`);
      if (s.role === "student") {
        shell(s, studentExams(s, d));
        return;
      }
      shell(
        s,
        `<section class="as-exam-list"><header class="as-list-heading"><div><span>التقييم والاختبارات</span><h3>اختباراتي</h3><p>تابع إعداد الاختبار ومراجعته ونشره في مكان واحد.</p></div>${s.role==='teacher'?btn('data-as-new-exam class="as-create-exam"','<span aria-hidden="true">＋</span> إعداد اختبار'):''}</header><p class="as-list-note">إعداد المعلم ← مراجعة المشرف ← نشر الاختبار. تُعلن النتائج بعد إغلاق الاختبار واعتماد التصحيح.</p><div class="as-list-count">${esc(d.total)} اختبار</div><div class="as-exam-cards">${d.records.map(e=>`<article class="as-exam-card"><div class="as-card-top"><span class="as-exam-symbol" aria-hidden="true">${examIcon('book')}</span><span class="as-status as-status-${esc(e.status)}">${txt(e.status)}</span></div><h4>${esc(e.title)}</h4><p class="as-card-course">${esc(e.subjectName)} <span>·</span> ${esc(e.className)}</p><div class="as-review-state"><span>مراجعة المشرف</span><strong>${txt(e.reviewStatus)}</strong></div><dl class="as-card-dates"><div><dt>${examIcon('calendar')} بداية الاختبار</dt><dd>${esc(date(e.opensAt))}</dd></div><div><dt>إغلاق الاختبار</dt><dd>${esc(date(e.closesAt))}</dd></div></dl><div class="as-card-metrics"><span>${examIcon('clock')} ${e.durationMinutes} دقيقة</span><span>${e.maximumAttempts} محاولة</span></div><footer>${btn(`data-as-exam="${esc(e.id)}" class="as-open-exam"`,'فتح الاختبار <span aria-hidden="true">←</span>')}</footer></article>`).join('')||'<div class="as-list-empty">لا توجد اختبارات متاحة حاليًا.</div>'}</div>${pager(s.offset,50,d.records.length,d.total)}</section>`,
      );
    }
  }
  async function questionForm(s, id) {
    const subjects = s.role === "teacher" ? (await api(s, "/subjects")).records : [],
      d = id ? await api(s, "/questions/" + id) : null,
      q = d?.question,
      key = q?.answerKey;
    s.questionSource = q;
    const readonly = s.role !== "teacher";
    if (readonly) {
      shell(
        s,
        `<section class="sql-card"><h3>السؤال · النسخة ${q.version}</h3><p class="as-prompt">${esc(q.prompt)}</p>${d.options.map((o) => `<p>${esc(o.code)} · ${esc(o.text)}</p>`).join("")}<p>نوع السؤال: ${txt(q.type)}</p><p>الإجابة المرجعية: ${esc(key.correctCodes?.join("، ") || (key.numericValue ?? key.markingNotes) || "تصحيح يدوي")}</p></section>`,
      );
      return;
    }
    shell(
      s,
      `<section class="sql-card"><h3>${q ? "إصدار نسخة جديدة من السؤال" : "إضافة سؤال"}</h3>${
        subjects.length
          ? form(
              "question",
              `<label>المادة<select name="subjectId" required>${opts(subjects)}</select></label><label>نص السؤال<textarea name="prompt" required maxlength="10000"></textarea></label><label>نوع السؤال<select name="type">${Object.entries(
                labels,
              )
                .slice(0, 4)
                .map(([v, t]) => `<option value="${v}">${t}</option>`)
                .join(
                  "",
                )}</select></label><label>مستوى بلوم<select name="bloomLevel">${[1, 2, 3, 4, 5, 6].map((n) => `<option>${n}</option>`).join("")}</select></label><div data-as-choice><label>الخيارات (كل خيار في سطر؛ من 2 إلى 20)<textarea name="optionsText" maxlength="40000" rows="5"></textarea></label>${field("correctChoices", "أرقام الخيارات الصحيحة؛ مثال: 1 أو 1،3", "text", 'maxlength="100"')}</div><div data-as-numeric hidden>${field("numericValue", "الإجابة الرقمية", "number", 'step="any" min="-1000000000" max="1000000000"')}${field("tolerance", "هامش السماح (صفر للتطابق التام)", "number", 'step="any" min="0" max="1000000000" value="0"')}</div><label>إرشادات التصحيح النصي<textarea name="markingNotes" maxlength="2000"></textarea></label>`,
            )
          : "<p>يجب إسناد مادة لك في سنة وفصل متاحين أولًا.</p>"
      }</section>`,
    );
    const f = s.host.querySelector('[data-as-form="question"]');
    if (!f) return;
    f.dataset.id = crypto.randomUUID();
    if (q) {
      f.elements.subjectId.value = q.subjectId;
      f.elements.subjectId.disabled = true;
      f.elements.prompt.value = q.prompt;
      f.elements.type.value = q.type;
      f.elements.bloomLevel.value = q.bloomLevel;
      f.elements.optionsText.value = d.options.map((o) => o.text).join("\n");
      f.elements.correctChoices.value = (key.correctCodes || [])
        .map((code) => d.options.findIndex((o) => o.code === code) + 1)
        .join(",");
      f.elements.numericValue.value = key.numericValue ?? "";
      f.elements.tolerance.value = key.tolerance ?? 0;
      f.elements.markingNotes.value = key.markingNotes || "";
    }
    questionType(f);
  }
  function questionType(f) {
    const choice = f.elements.type.value.includes("choice"),
      numeric = f.elements.type.value === "numeric";
    f.querySelector("[data-as-choice]").hidden = !choice;
    f.querySelector("[data-as-numeric]").hidden = !numeric;
    f.elements.optionsText.required = choice;
    f.elements.correctChoices.required = choice;
    f.elements.numericValue.required = numeric;
    f.elements.tolerance.required = numeric;
  }
  async function examForm(s, existing = null) {
    s.assignments = (await api(s, "/assignments")).records;
    s.questionOffset = 0;
    s.questionSearch = "";
    s.editExam = existing;
    shell(
      s,
      `<section class="sql-card as-exam-editor"><header class="as-editor-heading"><div><span>إعداد الاختبار</span><h3>${existing?'تعديل مسودة الاختبار':'اختبار جديد'}</h3><p>حدد بيانات الاختبار ووقته، ثم اختر الأسئلة وراجعها قبل إرسالها للمشرف.</p></div><span class="as-draft-badge">مسودة · غير متاح للطلاب</span></header>${s.assignments.length?`<form data-as-form="exam"><fieldset><section class="as-editor-section"><header><span>01</span><div><h4>بيانات الاختبار</h4><p>المادة والشعبة التي سيظهر لها الاختبار بعد الاعتماد والنشر.</p></div></header><div class="as-editor-grid"><label>المادة والشعبة والفصل<select name="assignmentId" required>${opts(s.assignments)}</select></label><label>نوع الاختبار<select name="examKind" required><option value="quiz">اختبار قصير</option><option value="month1">الشهر الأول</option><option value="month2">الشهر الثاني</option><option value="final_exam">الامتحان النهائي</option></select></label>${field('title','عنوان الاختبار','text','required maxlength="200" placeholder="مثال: امتحان الشهر الأول — المعادلات"')}</div></section><section class="as-editor-section"><header><span>02</span><div><h4>الموعد والمدة</h4><p>راجع التاريخ والوقت بدقة. الأوقات هنا حسب توقيت جهازك.</p></div></header><div class="as-editor-grid">${field('opensAt','يوم ووقت بدء الاختبار','datetime-local','required')}${field('closesAt','يوم ووقت إغلاق الاختبار','datetime-local','required')}${field('durationMinutes','مدة إجابة الطالب بالدقائق','number','required min="1" max="1440" value="30"')}${field('maximumAttempts','عدد المحاولات المسموح بها','number','required min="1" max="20" value="1"')}</div><p class="as-timing-help">تنتهي المحاولة عند اكتمال مدتها أو وصول وقت الإغلاق، أيهما أسبق.</p></section><section class="as-editor-section"><header><span>03</span><div><h4>أسئلة الاختبار وعلاماتها</h4><p>يمكن الجمع بين الأسئلة الاختيارية والإنشائية من بنك أسئلتك.</p></div></header><div class="as-question-workspace"><section class="as-chosen-panel"><h4>الأسئلة المختارة</h4><p class="as-selected-hint">أضف الأسئلة من القائمة المجاورة وحدد علامة كل سؤال.</p><div data-as-selected></div></section><section class="as-bank-panel"><h4>اختيار الأسئلة من البنك</h4><div class="as-picker-search"><label>ابحث في أسئلة المادة<input type="search" data-as-picker-search maxlength="100" placeholder="اكتب جزءًا من السؤال…"></label>${btn('data-as-picker-load','بحث')}</div><div data-as-picker></div></section></div></section><footer class="as-editor-footer"><div><strong>احفظ الاختبار للمراجعة</strong><p>بعد الحفظ يمكنك مراجعته وإرساله للمشرف. لا يظهر للطلاب قبل الاعتماد والنشر.</p></div><div class="sql-actions"><button type="submit" class="as-primary-save">حفظ مسودة الاختبار</button>${btn('data-as-cancel','إلغاء والعودة')}</div></footer></fieldset></form>`:'<p>لا توجد إسنادات تدريس فعالة متاحة.</p>'}</section>`,
    );
    const f = s.host.querySelector('[data-as-form="exam"]');
    if (!f) return;
    f.dataset.id = existing?.exam.id || crypto.randomUUID();
    f.elements.opensAt.value = inputDate(existing?.exam.opensAt || new Date(Date.now() + 3600000));
    f.elements.closesAt.value = inputDate(existing?.exam.closesAt || new Date(Date.now() + 7200000));
    if (existing) {
      for (const k of ["assignmentId", "title", "durationMinutes", "maximumAttempts", "examKind"])
        f.elements[k].value = existing.exam[k];
      for (const q of existing.questions) addExamQuestion(s, q.questionId, q.prompt, q.maximumScore);
    }
    await picker(s);
  }
  function addExamQuestion(s, id, prompt, score = 1) {
    const host = s.host.querySelector("[data-as-selected]");
    if (host.children.length >= 200 || [...host.children].some((e) => e.dataset.question === id)) return;
    host.insertAdjacentHTML(
      "beforeend",
      `<div class="as-exam-line" data-question="${esc(id)}"><p>${esc(prompt)}</p><label>العلامة<input name="maximumScore" type="number" min="0.0001" max="10000" step="0.0001" required value="${esc(score)}"></label>${btn("data-as-remove-question", "إزالة السؤال")}</div>`,
    );
  }
  async function picker(s) {
    const f = s.host.querySelector('[data-as-form="exam"]');
    if (!f) return;
    const assignment = s.assignments.find((a) => a.id === f.elements.assignmentId.value);
    const data = await api(
      s,
      `/questions?limit=50&offset=${s.questionOffset}&subjectId=${assignment.subjectId}&search=${encodeURIComponent(s.questionSearch)}`,
    );
    s.pickQuestions = data.records;
    f.querySelector("[data-as-picker]").innerHTML =
      data.records
        .map(
          (q) =>
            `<article class="as-picker-item"><p>${esc(q.prompt)} · نسخة ${q.version}</p>${btn(`data-as-add-question="${esc(q.id)}"`, "إضافة")}</article>`,
        )
        .join("") +
      `<div class="sql-pagination">${btn('data-as-picker-page="-1"', "السابق", s.questionOffset === 0)}<span>${s.questionOffset + data.records.length} من ${data.total}</span>${btn('data-as-picker-page="1"', "التالي", s.questionOffset + data.records.length >= data.total)}</div>`;
  }
  function renderExam(s) {
    if (s.role === "student") {
      shell(s, studentExam(s));
      return;
    }
    const d = s.detail,
      e = d.exam,
      teacher = s.role === "teacher",
      reviewer = s.role === "supervisor";
    let actions = [];
    if (teacher) {
      if (e.status === "draft" && ["draft", "returned"].includes(e.reviewStatus)) {
        actions = [
          ["edit", "تحرير المسودة"],
          ["submit", "إرسال للمشرف"],
        ];
      }
      if (e.status === "draft" && e.reviewStatus === "approved") actions = [["publish", "نشر الاختبار"]];
      if (e.status === "published") actions = [["close", "إغلاق وتسليم المحاولات الجارية"]];
      if (e.status === "closed" && !e.resultsReleasedAt)
        actions = [["release", "إعلان النتائج والإجابات الصحيحة"]];
    }
    if (reviewer && e.status === "draft" && e.reviewStatus === "submitted")
      actions = [
        ["approve", "اعتماد للمعلّم"],
        ["return", "إعادة للتعديل"],
      ];
    shell(
      s,
      `<section class="sql-card"><h3>${esc(e.title)}</h3><p>${esc(e.subjectName)} · ${esc(e.className)}</p><p>${txt(e.status)} · ${txt(e.reviewStatus)}</p><p>${esc(date(e.opensAt))} — ${esc(date(e.closesAt))}</p><p>${e.durationMinutes} دقيقة · ${e.maximumAttempts} محاولة</p><div class="sql-actions">${actions.map(([action, title]) => btn(`data-as-action="${action}"`, title)).join("")}</div><div data-as-decision></div></section>${d.questions ? `<section class="sql-card"><h3>أسئلة الاختبار</h3>${d.questions.map((q) => `<article><p class="as-prompt">${esc(q.prompt)}</p><p>${q.maximumScore} علامة · نسخة ${q.version}</p>${btn(`data-as-question="${esc(q.questionId)}"`, "السؤال والإجابة المرجعية")}</article>`).join("")}</section>` : ""}<section class="sql-card"><h3>المحاولات</h3>${d.attempts?.map((a) => `<article class="as-attempt-row"><div><strong>${esc(a.studentName)} · ${a.attemptNo}</strong><p>${txt(a.status)}</p></div>${s.role !== "supervisor" ? btn(`data-as-attempt="${esc(a.id)}"`, "فتح المحاولة") : ""}</article>`).join("") || "<p>لا توجد محاولات بعد.</p>"}</section>${d.reviews ? `<section class="sql-card"><h3>سجل مراجعة المشرف</h3>${d.reviews.map((r) => `<p>الدورة ${r.cycle} · ${txt(r.decision)} · ${esc(r.comments)}</p>`).join("") || "<p>لم تسجل مراجعة بعد.</p>"}</section>` : ""}`,
    );
  }
  function renderAttempt(s) {
    const d = s.detail,
      a = d.attempt,
      teacher = s.role === "teacher",
      canAnswer =
        !teacher &&
        a.status === "in_progress" &&
        a.examStatus === "published" &&
        Date.parse(a.deadline) > Date.parse(d.serverNow);
    s.serverDelta = Date.parse(d.serverNow) - Date.now();
    if (s.role === "student") {
      studentAttempt(s, canAnswer);
      if (canAnswer) startClock(s, a);
      return;
    }
    const questions = d.questions
      .map((q, i) => {
        const value = q.answer,
          answer = `<p>الإجابة: ${esc(Array.isArray(value) ? value.map((code) => q.options.find((o) => o.code === code)?.text || code).join("، ") : (value ?? "لم تسجل إجابة"))}</p>`;
        const grade =
          teacher && ["submitted", "graded"].includes(a.status) && !a.released
            ? `<label>الدرجة من ${q.maximumScore}<input type="number" name="score-${q.responseId}" min="0" max="${q.maximumScore}" step="0.0001" required value="${esc(q.score ?? "")}"></label><label>التغذية الراجعة<textarea name="feedback-${q.responseId}" maxlength="2000">${esc(q.feedback || "")}</textarea></label>`
            : d.resultsVisible
              ? `<p>الدرجة: ${q.score} / ${q.maximumScore}</p><p>${esc(q.feedback || "")}</p>`
              : "";
        const reference = d.resultsVisible
          ? `<p class="as-reference">الإجابة المرجعية: ${esc(q.type.includes("choice") ? q.answerKey.correctCodes.map((code) => q.options.find((o) => o.code === code)?.text || code).join("، ") : q.type === "numeric" ? q.answerKey.numericValue : q.answerKey.markingNotes || "وفق التصحيح المعتمد")}</p>`
          : "";
        return `<section class="sql-card" role="group" aria-label="السؤال ${i + 1}: ${esc(q.prompt)}" data-as-response="${esc(q.questionId)}" data-type="${q.type}"><h4>السؤال ${i + 1} · ${q.maximumScore} علامة</h4><p class="as-prompt">${esc(q.prompt)}</p>${answer}${grade}${reference}</section>`;
      })
      .join("");
    const canGrade = teacher && ["submitted", "graded"].includes(a.status) && !a.released;
    shell(
      s,
      `<p>${txt(a.status)} · نهاية الوقت: ${esc(date(a.deadline))}</p>${canGrade ? form("grading", questions + `<label>ملاحظة اعتماد التصحيح<textarea name="note" required maxlength="3000"></textarea></label>`, `data-revision="${esc(a.revision)}"`) : questions}`,
    );
  }
  function startClock(s, a) {
    const clock = s.host.querySelector("[data-as-countdown]"),
      warning = s.host.querySelector("[data-as-warning]");
    const tick = () => {
      const remaining = Date.parse(a.deadline) - (Date.now() + s.serverDelta),
        left = Math.max(0, Math.ceil(remaining / 1000));
      clock.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
      clock.classList.toggle("is-low", left <= 300);
      const alert = left > 300 ? "" : left > 60 ? "بقي أقل من 5 دقائق." : left ? "بقي أقل من دقيقة." : "انتهى الوقت؛ جارٍ تسليم آخر حفظ مؤكد.";
      if (warning.textContent !== alert) warning.textContent = alert;
      if (remaining <= 0 && !s.busy && Date.now() - (s.lastAttempt || 0) > 5000) sendAnswers(s, true);
      else if (s.dirty && !s.busy && Date.now() - (s.lastSave || 0) > 15000) sendAnswers(s, false);
    };
    s.timer = setInterval(tick, 1000);
    tick();
  }
  function answerPayload(s, f) {
    return s.detail.questions.map((q) => {
      const node = f.querySelector(`[data-as-response="${q.questionId}"]`);
      let answer;
      if (q.type.includes("choice")) answer = [...node.querySelectorAll("input:checked")].map((i) => i.value);
      else {
        const v = node.querySelector("[data-as-answer]").value;
        answer = v === "" ? null : q.type === "numeric" ? Number(v) : v;
      }
      return { examQuestionId: q.questionId, answer };
    });
  }
  async function sendAnswers(s, submit) {
    const f = s.host.querySelector('[data-as-form="answers"]');
    if (!f || s.busy || !f.reportValidity()) return;
    s.lastSave = Date.now();
    s.lastAttempt = Date.now();
    const generation = s.changes;
    await busy(s, async () => {
      const result = await api(s, "/attempts/" + s.attempt + "/answers", {
        method: "PUT",
        body: JSON.stringify({ revision: f.dataset.revision, submit, answers: answerPayload(s, f) }),
      });
      const detail = await api(s, "/attempts/" + s.attempt);
      s.lastSave = Date.now();
      if (submit || result.expired || detail.attempt.status !== "in_progress") {
        s.detail = detail;
        renderAttempt(s);
        message(
          s,
          result.expired
            ? "انتهى الوقت؛ سُلّم آخر حفظ مؤكد على الخادم."
            : "تم تسليم المحاولة.",
        );
        toTop(s);
      } else {
        f.dataset.revision = detail.attempt.revision;
        if (generation === s.changes) s.dirty = false;
        message(s, "تم حفظ الإجابات على الخادم.");
      }
    });
  }
  async function mount(host, { school, role } = {}) {
    for (const old of live())
      if (old.host === host) {
        clearInterval(old.timer);
        states.delete(old);
      }
    const s = {
      host,
      school,
      role,
      base: "/api/assessment/" + encodeURIComponent(school),
      view: role === "student" ? "exams" : "bank",
      offset: 0,
      search: "",
      exam: null,
      attempt: null,
      busy: false,
      dirty: false,
      changes: 0,
    };
    states.add(s);
    shell(s, '<p data-as-loading role="status">جارٍ تحميل الاختبارات…</p>');
    host.oninput = (e) => {
      if (e.target.closest("[data-as-form]")) {
        s.dirty = true;
        s.changes++;
        progress(s);
      }
    };
    host.onchange = async (e) => {
      if (e.target.closest("[data-as-form]")) {
        s.dirty = true;
        s.changes++;
      }
      if (e.target.name === "type") questionType(e.target.form);
      if (e.target.name === "assignmentId") {
        s.questionOffset = 0;
        await busy(s, () => picker(s));
      }
    };
    host.onclick = async (e) => {
      const b = e.target.closest("button");
      if (!b || b.type === "submit" || s.busy) return;
      if (b.dataset.asAddQuestion) {
        const q = s.pickQuestions.find((q) => q.id === b.dataset.asAddQuestion);
        addExamQuestion(s, q.id, q.prompt);
        s.dirty = true;
        return;
      }
      if (b.hasAttribute("data-as-remove-question")) {
        b.closest("[data-question]").remove();
        s.dirty = true;
        return;
      }
      if (b.hasAttribute("data-as-picker-load") || b.dataset.asPickerPage) {
        s.questionSearch = host.querySelector("[data-as-picker-search]").value.trim();
        s.questionOffset = b.dataset.asPickerPage
          ? Math.max(0, s.questionOffset + Number(b.dataset.asPickerPage) * 50)
          : 0;
        await busy(s, () => picker(s));
        return;
      }
      if (b.hasAttribute("data-as-submit-attempt")) {
        const missing = unanswered(s, host.querySelector('[data-as-form="answers"]'));
        if (window.confirm(`${missing.length ? `لم تجب عن: السؤال ${missing.join("، ")}.\n` : ""}تسليم الاختبار نهائيًا؟ لن تستطيع تعديل إجاباتك بعدها.`))
          await sendAnswers(s, true);
        return;
      }
      if (!discard(s)) return;
      await busy(s, async () => {
        if (b.hasAttribute("data-as-new-question") || b.dataset.asQuestion) {
          await questionForm(s, b.dataset.asQuestion);
          return;
        }
        if (b.hasAttribute("data-as-new-exam")) {
          await examForm(s);
          return;
        }
        if (b.dataset.asAction) {
          if (b.dataset.asAction === "edit") {
            await examForm(s, s.detail);
            return;
          }
          host.querySelector("[data-as-decision]").innerHTML = form(
            "decision",
            `<p>${esc(b.textContent)}</p><label>ملاحظة الإجراء<textarea name="note" required maxlength="3000"></textarea></label>`,
            `data-action="${b.dataset.asAction}"`,
          );
          return;
        }
        if (b.hasAttribute("data-as-start")) {
          const id = (
            await api(s, "/exams/" + s.exam + "/attempts", {
              method: "POST",
              body: JSON.stringify({ id: crypto.randomUUID() }),
            })
          ).id;
          s.attempt = id;
          await render(s);
          return;
        }
        if (b.dataset.asView) {
          s.view = b.dataset.asView;
          s.exam = null;
          s.attempt = null;
          s.offset = 0;
        }
        if (b.dataset.asExam) {
          s.exam = b.dataset.asExam;
          s.attempt = null;
        }
        if (b.dataset.asAttempt) s.attempt = b.dataset.asAttempt;
        if (b.hasAttribute("data-as-cancel")) {
          if (s.attempt) s.attempt = null;
          else s.exam = null;
        }
        if (b.dataset.asPage) s.offset = Math.max(0, s.offset + Number(b.dataset.asPage) * 50);
        await render(s);
      });
      if (!b.isConnected) toTop(s);
    };
    host.onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      if (s.busy || !f.reportValidity()) return;
      if (f.hasAttribute("data-as-search")) {
        if (!discard(s)) return;
        s.search = new FormData(f).get("search").trim();
        s.offset = 0;
        await busy(s, () => render(s));
        return;
      }
      const kind = f.dataset.asForm;
      if (!kind) return;
      if (kind === "answers") {
        await sendAnswers(s, false);
        return;
      }
      const v = Object.fromEntries(new FormData(f));
      await busy(s, async () => {
        const controls = f.querySelector("fieldset");
        controls.disabled = true;
        try {
          if (kind === "question") {
            const choice = v.type.includes("choice"),
              numeric = v.type === "numeric",
              options = choice
                ? v.optionsText
                    .split(/\r?\n/)
                    .map((t) => t.trim())
                    .filter(Boolean)
                    .map((text, i) => ({ code: String(i + 1), text }))
                : [];
            const normalized = (v.correctChoices || "").replace(/[٠-٩]/g, (c) =>
              String("٠١٢٣٤٥٦٧٨٩".indexOf(c)),
            );
            await api(s, "/questions", {
              method: "POST",
              body: JSON.stringify({
                id: f.dataset.id,
                subjectId: s.questionSource?.subjectId || v.subjectId,
                sourceId: s.questionSource?.id || null,
                revision: s.questionSource?.revision || null,
                prompt: v.prompt,
                type: v.type,
                bloomLevel: Number(v.bloomLevel),
                options,
                correctCodes: choice ? normalized.split(/[,،\s]+/).filter(Boolean) : [],
                numericValue: numeric ? Number(v.numericValue) : null,
                tolerance: numeric ? Number(v.tolerance) : null,
                markingNotes: v.markingNotes || null,
              }),
            });
            s.exam = null;
            s.attempt = null;
            s.view = "bank";
          }
          if (kind === "exam") {
            const id = f.dataset.id,
              questions = [...f.querySelectorAll("[data-question]")].map((row) => ({
                questionId: row.dataset.question,
                maximumScore: Number(row.querySelector("input").value),
              }));
            await api(s, "/exams" + (s.editExam ? "/" + id : ""), {
              method: s.editExam ? "PUT" : "POST",
              body: JSON.stringify({
                id,
                assignmentId: v.assignmentId,
                title: v.title,
                opensAt: new Date(v.opensAt).toISOString(),
                closesAt: new Date(v.closesAt).toISOString(),
                examKind: v.examKind,
                durationMinutes: Number(v.durationMinutes),
                maximumAttempts: Number(v.maximumAttempts),
                questions,
                revision: s.editExam?.exam.revision || null,
              }),
            });
            s.exam = id;
            s.attempt = null;
          }
          if (kind === "decision") {
            if (!window.confirm("تأكيد " + f.dataset.action + "؟")) return;
            await api(s, "/exams/" + s.exam + "/decision", {
              method: "POST",
              body: JSON.stringify({
                action: f.dataset.action,
                revision: s.detail.exam.revision,
                note: v.note,
              }),
            });
          }
          if (kind === "grading") {
            await api(s, "/attempts/" + s.attempt + "/grade", {
              method: "POST",
              body: JSON.stringify({
                revision: f.dataset.revision,
                note: v.note,
                scores: s.detail.questions.map((q) => ({
                  examResponseId: q.responseId,
                  score: Number(v["score-" + q.responseId]),
                  feedback: v["feedback-" + q.responseId] || null,
                })),
              }),
            });
          }
          s.dirty = false;
          await render(s);
          message(s, "تم حفظ الإجراء وتحديث البيانات من الخادم.");
        } finally {
          controls.disabled = false;
        }
      });
    };
    await busy(s, () => render(s));
  }
  document.addEventListener(
    "click",
    (e) => {
      if (!e.target.closest("[data-path],[data-view],[data-sql-go],[data-sql-refresh],[data-sql-retry]"))
        return;
      const visible = live().filter((s) => !s.host.closest("[hidden]"));
      if (visible.some((s) => s.busy || !discard(s))) {
        e.preventDefault();
        e.stopImmediatePropagation();
      } else visible.forEach((s) => (s.dirty = false));
    },
    true,
  );
  window.addEventListener("beforeunload", (e) => {
    if (live().some((s) => s.dirty || s.busy)) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
  window.AwnAssessment = Object.freeze({
    mount,
    canLeave: () => live().every((s) => !s.busy && discard(s)),
    commitLeave: () =>
      live().forEach((s) => {
        s.dirty = false;
        clearInterval(s.timer);
      }),
  });
})();
