(() => {
  const states = new Set(),
    esc = (v) => AwnUtils.escapeHtml(String(v ?? ""));
  const labels = {
    draft: "مسودة",
    published: "منشور",
    closed: "مغلق",
    archived: "مؤرشف",
    submitted: "مسلّم",
    late: "متأخر",
    returned: "معاد للتعديل",
    graded: "مصحح",
    book: "كتاب",
    document: "مستند",
    video: "فيديو",
    link: "رابط",
    worksheet: "ورقة عمل",
    other: "أخرى",
  };
  const txt = (v) => esc(labels[v] || v),
    date = (v) => (v ? new Date(v).toLocaleString("ar-JO") : "—");
  const button = (action, label, extra = "") =>
    `<button type="button" data-lw-action="${action}" ${extra}>${label}</button>`;
  const field = (name, label, type = "text", attrs = "") =>
    `<label>${label}<input name="${name}" type="${type}" ${attrs}></label>`;
  const live = () => {
    for (const s of states) if (!s.host.isConnected) states.delete(s);
    return [...states];
  };
  const discard = (s) => !s.dirty || window.confirm("توجد تعديلات غير محفوظة. هل تريد تركها؟");
  const api = (s, p, o) => AwnHttp.data(s.base + p, o);
  const post = (s, p, b, method = "POST") => api(s, p, { method, body: JSON.stringify(b) });
  function note(s, m, error = false) {
    const n = s.host.querySelector("[data-lw-message]");
    if (n) {
      n.textContent = m;
      n.setAttribute("role", error ? "alert" : "status");
    }
  }
  async function busy(s, fn) {
    if (s.busy) return;
    s.busy = true;
    s.host.setAttribute("aria-busy", "true");
    try {
      const work = fn();
      s.host.querySelectorAll("fieldset").forEach((f) => (f.disabled = true));
      return await work;
    } catch (e) {
      note(s, e.message || "تعذر إتمام العملية. احتفظ بقيمك وحاول بعد تحديث البيانات.", true);
    } finally {
      s.busy = false;
      s.host.removeAttribute("aria-busy");
      s.host.querySelectorAll("fieldset").forEach((f) => (f.disabled = false));
    }
  }
  function shell(s, body) {
    s.host.innerHTML = `<section class="sql-card lw-workspace"><div class="sql-actions lw-primary-actions">${button("list", '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10a8 8 0 1 0 0 5M20 3v7h-7"/></svg><span>تحديث القائمة</span>')}${s.role === "teacher" ? button("new", '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><span>' + (s.kind === "resources" ? "إضافة مصدر" : "إضافة واجب") + '</span>') : ""}</div><p data-lw-message role="status" aria-live="polite"></p><div data-lw-body>${body}</div></section>`;
  }
  function files(s, rows, removable = false) {
    return rows.length
      ? `<ul class="lw-files">${rows.map((f) => `<li><a href="/api/files/${esc(f.id)}?schoolId=${esc(s.school)}" download>${esc(f.name)}</a>${removable ? button("remove-file", "إزالة", `data-id="${esc(f.id)}" aria-label="إزالة الملف ${esc(f.name)}"`) : ""}</li>`).join("")}</ul>`
      : '<p class="sql-muted">لا توجد مرفقات.</p>';
  }
  const attachments = (s) =>
    `<div class="lw-upload"><label>صورة أو ملف (حتى 10 ملفات؛ 10 ميغابايت لكل ملف)<input type="file" data-lw-file multiple accept="image/png,image/jpeg,application/pdf,text/plain,.docx"></label>${button("upload", "رفع الملفات المختارة")}<p class="sql-muted">PNG، JPEG، PDF، TXT، DOCX. اضغط رفع الملفات، ثم احفظ النموذج.</p><div data-lw-files>${files(s, s.files, true)}</div></div>`;
  async function list(s) {
    s.dirty = false;
    s.detail = null;
    s.sub = null;
    const d = await api(s, `${s.kind}?offset=${s.offset}&limit=20`);
    shell(
      s,
      `<p>${s.kind === "resources" ? "المصادر المنشورة للشعب المسندة" : "الواجبات والتسليم والتصحيح"} · ${esc(d.total)} سجل</p>${d.records.length ? `<div class="sql-grid">${d.records.map((r) => `<article class="sql-card"><h2>${esc(r.title)}</h2><p>${esc(r.subjectName)} · ${esc(r.className)}</p><p>${txt(r.status)}${s.kind === "assignments" ? ` · التسليم: ${date(r.dueAt)} · ${r.allowLate ? "يسمح بالتأخير" : "لا يسمح بالتأخير"}` : ""}</p>${button("open", "فتح", `data-id="${esc(r.id)}"`)}</article>`).join("")}</div>` : "<p>لا توجد سجلات متاحة لحسابك حاليًا.</p>"}<div class="sql-actions">${button("prev", "السابق", s.offset === 0 ? "disabled" : "")}<span>${d.records.length ? s.offset + 1 : 0}–${s.offset + d.records.length} من ${esc(d.total)}</span>${button("next", "التالي", s.offset + d.records.length >= d.total ? "disabled" : "")}</div>`,
    );
  }
  async function open(s, id) {
    s.dirty = false;
    s.sub = null;
    s.detail = await api(s, `${s.kind}/${id}`);
    const d = s.detail,
      r = d.item;
    shell(
      s,
      `<h2>${esc(r.title)}</h2><p>${esc(r.subjectName)} · ${esc(r.className)} · ${txt(r.status)}</p><p class="lw-prose">${esc(r.instructions || r.description || "")}</p>${s.kind === "assignments" ? `<p>آخر موعد: ${date(r.dueAt)} · العلامة القصوى: ${esc(r.maximumScore)} · ${r.allowLate ? "يسمح بالتسليم المتأخر مع وسمه" : "التسليم المتأخر غير مسموح"}</p>` : `<p>${txt(r.type)}</p>${r.url ? `<p><a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">فتح رابط المصدر</a></p>` : ""}`}${files(s, d.files)}<div class="sql-actions">${s.role === "teacher" && r.status === "draft" ? button("edit", "تعديل المسودة") + button("publish", "نشر") : ""}${s.role === "teacher" && r.status === "published" ? button(s.kind === "resources" ? "archive" : "close", s.kind === "resources" ? "أرشفة المصدر" : "إغلاق التسليم") : ""}${s.role === "teacher" && s.kind === "assignments" && r.status === "closed" ? button("archive", "أرشفة") : ""}${s.role === "student" && s.kind === "assignments" ? button("own-submission", "تسليمي وسجل التصحيح") : ""}</div>${s.role === "teacher" && s.kind === "assignments" ? `<h3>تسليمات الطلاب</h3>${d.submissions.length ? d.submissions.map((x) => `<article class="sql-card"><h3>${esc(x.studentName)}</h3><p>${txt(x.status)} · النسخة ${esc(x.currentRevisionNo)}</p>${button("submission", "عرض التسليم", `data-id="${esc(x.id)}"`)}</article>`).join("") : "<p>لم يحفظ الطلاب تسليمات لهذا الواجب بعد.</p>"}` : ""}`,
    );
  }
  async function editor(s, existing = false) {
    const r = existing ? s.detail.item : null;
    s.editing = !!r;
    s.id = r?.id || crypto.randomUUID();
    s.files = existing ? [...s.detail.files] : [];
    const choices = await AwnHttp.data(`/api/assessment/${s.school}/assignments`);
    if (!choices.records.length) {
      shell(s, "<p>يلزم إسناد مادة وشعبة فعالة لحساب المعلم أولًا.</p>");
      return;
    }
    let due = r?.dueAt ? new Date(r.dueAt) : new Date(Date.now() + 86400000);
    due = new Date(due.getTime() - due.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    shell(
      s,
      `<h2>${existing ? "تعديل مسودة" : s.kind === "resources" ? "مصدر جديد" : "واجب جديد"}</h2><form data-lw-form="item"><fieldset><label>المادة والشعبة<select name="teachingAssignmentId" required>${choices.records.map((x) => `<option value="${esc(x.id)}" ${x.id === r?.teachingAssignmentId ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>${field("title", "العنوان", "text", `required maxlength="200" value="${esc(r?.title || "")}"`)}${s.kind === "assignments" ? `${field("dueAt", "آخر موعد للتسليم", "datetime-local", `required value="${due}"`)}${field("maximumScore", "العلامة القصوى", "number", `required min="0.0001" max="10000" step="0.0001" value="${esc(r?.maximumScore ?? 100)}"`)}<label><input name="allowLate" type="checkbox" ${r?.allowLate !== false ? "checked" : ""}>السماح بالتسليم بعد الموعد مع وسم «متأخر»</label><label>تعليمات الواجب<textarea name="instructions" maxlength="10000">${esc(r?.instructions || "")}</textarea></label>` : `<label>نوع المصدر<select name="type">${["document", "worksheet", "book", "video", "link", "other"].map((t) => `<option value="${t}" ${t === r?.type ? "selected" : ""}>${txt(t)}</option>`).join("")}</select></label><label>الوصف<textarea name="description" maxlength="2000">${esc(r?.description || "")}</textarea></label>${field("url", "رابط المصدر (اختياري)", "url", `maxlength="2048" value="${esc(r?.url || "")}"`)}<p class="sql-muted">يُنشر المصدر لطلاب المادة والشعبة المختارتين.</p>`}${attachments(s)}<div class="sql-actions"><button type="submit">حفظ المسودة</button>${button("cancel", "العودة")}</div></fieldset></form>`,
    );
  }
  async function submission(s, id = null) {
    s.dirty = false;
    s.sub = await api(
      s,
      `assignments/${s.detail.item.id}/submission${id ? "?submissionId=" + encodeURIComponent(id) : ""}`,
    );
    const d = s.sub,
      r = d.item,
      current = d.revisions[0];
    s.files = current ? [...current.files] : [];
    const editable =
      s.role === "student" &&
      r.status === "published" &&
      (!d.submission || ["draft", "returned"].includes(d.submission.status));
    shell(
      s,
      `<h2>${esc(r.title)} · ${esc(d.submission?.studentName || "تسليمي")}</h2><p>${txt(d.submission?.status || "draft")} · الموعد ${date(r.dueAt)}</p>${editable ? `<form data-lw-form="submission"><fieldset><label>الإجابة<textarea name="text" maxlength="10000">${esc(current?.text || "")}</textarea></label>${attachments(s)}<div class="sql-actions"><button type="submit" name="intent" value="save">حفظ مسودة</button><button type="submit" name="intent" value="submit">تسليم نهائي</button>${button("cancel", "العودة")}</div><p class="sql-muted">بعد التسليم يتوقف التعديل حتى يعيده المعلم. تظهر العلامة وملاحظة التصحيح بعد إعلان المعلم النتيجة.</p></fieldset></form>` : button("cancel", "العودة للواجب")}
      ${s.role === "teacher" && d.submission && ["submitted", "late"].includes(d.submission.status) ? `<form data-lw-form="review"><fieldset><h3>تصحيح النسخة الحالية</h3>${field("score", "العلامة", "number", `min="0" max="${esc(r.maximumScore)}" step="0.0001"`)}<label>ملاحظة التصحيح / سبب الإعادة<textarea name="feedback" maxlength="3000"></textarea></label><div class="sql-actions"><button name="intent" value="grade">حفظ التصحيح</button><button name="intent" value="return">إعادة للتعديل</button></div><p class="sql-muted">العلامة والملاحظة محجوبتان حتى إعلان النتيجة. سبب الإعادة يظهر للطالب فورًا ليستطيع التعديل.</p></fieldset></form>` : ""}
      ${s.role === "teacher" && d.submission?.status === "graded" && !current?.releasedAt ? button("release", "إعلان النتيجة للطالب") : ""}
      <h3>سجل النسخ والتصحيح</h3><p class="sql-muted">أحدث 200 نسخة؛ النسخ السابقة محفوظة ولا تُستبدل.</p>${d.revisions.length ? d.revisions.map((v) => `<article class="sql-card"><h3>نسخة ${esc(v.number)} · ${v.submittedAt ? (v.late ? "مسلّمة متأخرة" : "مسلّمة") : "مسودة"}</h3><p>${date(v.submittedAt || v.savedAt)}</p><p class="lw-prose">${esc(v.text || "")}</p>${files(s, v.files)}${v.decision ? `<p>${txt(v.decision)} · ${v.releasedAt ? "النتيجة معلنة" : v.decision === "returned" ? "تحتاج تعديلًا" : "بانتظار إعلان المعلم"}</p>${v.score !== null ? `<p>العلامة: ${esc(v.score)} / ${esc(r.maximumScore)}</p>` : ""}${v.feedback ? `<p class="lw-prose">${esc(v.feedback)}</p>` : ""}` : ""}</article>`).join("") : "<p>لم تحفظ إجابة بعد.</p>"}`,
    );
  }
  async function upload(s) {
    const input = s.host.querySelector("[data-lw-file]");
    if (!input.files.length) throw Error("اختر صورة أو ملفًا أولًا.");
    if (s.files.length + input.files.length > 10) throw Error("الحد الأقصى عشرة ملفات.");
    for (const file of Array.from(input.files)) {
      if (!file.size || file.size > 10 * 1024 * 1024)
        throw Error("حجم الملف يجب أن يكون بين بايت واحد و10 ميغابايت.");
      const body = new FormData();
      body.append("file", file);
      const data = await AwnHttp.data(`/api/files?schoolId=${s.school}`, { method: "POST", body });
      s.files.push({ id: data.id, name: data.name || file.name });
      s.dirty = true;
      s.host.querySelector("[data-lw-files]").innerHTML = files(s, s.files, true);
    }
    input.value = "";
    note(s, "رُفعت الملفات. احفظ النموذج لربطها بالسجل.");
  }
  async function action(s, b) {
    const a = b.dataset.lwAction;
    if (
      ["list", "new", "open", "prev", "next", "edit", "cancel", "own-submission", "submission"].includes(a) &&
      !discard(s)
    )
      return;
    if (a === "list") {
      s.offset = 0;
      await list(s);
    } else if (a === "prev" || a === "next") {
      s.offset += a === "next" ? 20 : -20;
      await list(s);
    } else if (a === "new") await editor(s);
    else if (a === "edit") await editor(s, true);
    else if (a === "open") await open(s, b.dataset.id);
    else if (a === "cancel") {
      s.dirty = false;
      if (s.detail) await open(s, s.detail.item.id);
      else await list(s);
    } else if (a === "upload") await upload(s);
    else if (a === "remove-file") {
      s.files = s.files.filter((f) => f.id !== b.dataset.id);
      s.dirty = true;
      s.host.querySelector("[data-lw-files]").innerHTML = files(s, s.files, true);
    } else if (a === "own-submission" || a === "submission") await submission(s, b.dataset.id || null);
    else if (["publish", "close", "archive"].includes(a)) {
      if (
        !window.confirm(
          a === "publish"
            ? "نشر المحتوى وقفل تعديله؟"
            : a === "close"
              ? "إغلاق حفظ وتسليم إجابات الطلاب لهذا الواجب؟"
              : "أرشفة المحتوى؟",
        )
      )
        return;
      await post(s, `${s.kind}/${s.detail.item.id}/decision`, {
        action: a,
        revision: s.detail.item.revision,
      });
      await open(s, s.detail.item.id);
      note(s, "تم تحديث الحالة.");
    } else if (a === "release") {
      if (!window.confirm("إعلان العلامة وملاحظة التصحيح للطالب؟")) return;
      await post(s, `assignments/${s.detail.item.id}/submissions/${s.sub.submission.id}/review`, {
        action: "release",
        revision: s.sub.submission.revision,
        score: null,
        feedback: null,
      });
      await submission(s, s.sub.submission.id);
      note(s, "أُعلنت النتيجة.");
    }
  }
  async function save(s, form, intent) {
    const f = new FormData(form);
    if (form.dataset.lwForm === "item") {
      const body = {
        id: s.id,
        teachingAssignmentId: f.get("teachingAssignmentId"),
        title: f.get("title"),
        fileIds: s.files.map((x) => x.id),
        revision: s.editing ? s.detail.item.revision : null,
      };
      if (s.kind === "assignments")
        Object.assign(body, {
          instructions: f.get("instructions") || null,
          dueAt: new Date(f.get("dueAt")).toISOString(),
          maximumScore: Number(f.get("maximumScore")),
          allowLate: f.has("allowLate"),
        });
      else
        Object.assign(body, {
          description: f.get("description") || null,
          type: f.get("type"),
          url: f.get("url") || null,
        });
      await post(s, s.kind + (s.editing ? "/" + s.id : ""), body, s.editing ? "PUT" : "POST");
      s.dirty = false;
      await open(s, s.id);
      note(s, "حُفظت المسودة. انشرها عندما تصبح جاهزة.");
    } else if (form.dataset.lwForm === "submission") {
      if (intent === "submit" && !window.confirm("تثبيت التسليم وإرساله للمعلم؟")) return;
      await post(
        s,
        `assignments/${s.detail.item.id}/submission`,
        {
          revision: s.sub.submission?.revision || null,
          text: f.get("text") || null,
          fileIds: s.files.map((x) => x.id),
          submit: intent === "submit",
        },
        "PUT",
      );
      s.dirty = false;
      await submission(s);
      note(s, intent === "submit" ? "تم التسليم." : "حُفظت المسودة.");
    } else {
      if (
        !window.confirm(
          intent === "return"
            ? "إعادة النسخة للطالب مع إظهار سبب الإعادة؟"
            : "حفظ التصحيح دون إعلان النتيجة؟",
        )
      )
        return;
      await post(s, `assignments/${s.detail.item.id}/submissions/${s.sub.submission.id}/review`, {
        revision: s.sub.submission.revision,
        action: intent,
        score: intent === "grade" && f.get("score") !== "" ? Number(f.get("score")) : null,
        feedback: f.get("feedback") || null,
      });
      s.dirty = false;
      await submission(s, s.sub.submission.id);
      note(s, intent === "return" ? "أعيد الواجب للتعديل." : "حُفظ التصحيح؛ أعلن النتيجة عندما تصبح جاهزة.");
    }
  }
  window.AwnLearning = {
    async mount(host, options) {
      const s = {
        ...options,
        host,
        base: `/api/learning/${options.school}/`,
        kind: options.kind || "assignments",
        offset: 0,
        dirty: false,
        busy: false,
        files: [],
      };
      states.add(s);
      host.addEventListener("input", (e) => {
        if (e.target.closest("form")) s.dirty = true;
      });
      host.addEventListener("change", (e) => {
        if (e.target.closest("form")) s.dirty = true;
      });
      host.addEventListener("click", (e) => {
        const b = e.target.closest("[data-lw-action]");
        if (b) {
          e.preventDefault();
          busy(s, () => action(s, b));
        }
      });
      host.addEventListener("submit", (e) => {
        const f = e.target.closest("[data-lw-form]");
        if (f) {
          e.preventDefault();
          const intent = e.submitter?.value || "save";
          busy(s, () => save(s, f, intent));
        }
      });
      await busy(s, () => list(s));
    },
    canLeave: () => live().every((s) => !s.busy && discard(s)),
    commitLeave: () => {
      for (const s of live()) s.dirty = false;
    },
  };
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
})();
