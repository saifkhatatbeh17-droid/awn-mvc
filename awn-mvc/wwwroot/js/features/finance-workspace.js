/* Live school finance. Every mutation is authorized and balanced by SQL/C#. */
(() => {
  const states = new Set(),
    esc = (v) => AwnUtils.escapeHtml(String(v ?? ""));
  const label = {
    pending: "بانتظار اعتماد المالية",
    approved: "معتمد",
    rejected: "مرفوض",
    discount: "خصم",
    refund: "إرجاع دفعة",
    cancel_charge: "إلغاء رسم",
    open: "مفتوح",
    partially_paid: "مسدد جزئيًا",
    paid: "مسدد",
    due: "مستحق",
    cancelled: "ملغى",
    waived: "معفى",
    active: "فعال",
    closed: "مغلق",
    suspended: "موقوف",
  };
  const text = (v) => esc(label[v] || v),
    money = (n, c) =>
      `<bdi dir="ltr" class="fin-ltr-num">${esc(new Intl.NumberFormat("ar-JO-u-nu-latn", { style: "currency", currency: c }).format(Number(n)))}</bdi>`;
  const button = (attr, title, disabled = false, cls = "awn-btn awn-btn--secondary") =>
    `<button type="button" class="${cls}" ${attr} ${disabled ? "disabled" : ""}>${title}</button>`;
  const options = (rows, name = "name") =>
    rows
      .map((r) => `<option value="${esc(r.id)}">${esc(r[name])}${r.code ? " · " + esc(r.code) : ""}</option>`)
      .join("");
  const field = (title, name, type = "text", extra = "") =>
    `<label>${title}<input name="${name}" type="${type}" ${extra}></label>`;
  const amountField = (currency, max) =>
    field(
      `المبلغ (${esc(currency)})`,
      "amount",
      "number",
      `required min="${currency === "JOD" ? "0.001" : "0.01"}" step="${currency === "JOD" ? "0.001" : "0.01"}" max="${max || 1000000000}" inputmode="decimal"`,
    );
  const form = (kind, content, attrs = "") =>
    `<form data-fin-form="${kind}" ${attrs}><fieldset>${content}<div class="sql-actions"><button type="submit" class="awn-btn awn-btn--primary">${kind === "decision" ? "حفظ القرار" : kind === "payment" ? "تسجيل الاستلام وإصدار إيصال" : "حفظ"}</button>${button("data-fin-cancel", "إلغاء", false, "awn-btn awn-btn--secondary")}</div></fieldset></form>`;
  function message(s, value, error = false) {
    const node = s.host.querySelector("[data-fin-message]");
    if (node) {
      node.textContent = value;
      node.setAttribute("role", error ? "alert" : "status");
    }
    if (window.AwnUI && typeof window.AwnUI.notify === "function" && value) {
      window.AwnUI.notify(s.host, value, error ? "error" : "success");
    }
  }
  function discard(s) {
    if (!s.dirty) return true;
    const ok = typeof window.confirm === "function"
      ? window.confirm("توجد تعديلات مالية غير محفوظة. هل تريد تركها والمتابعة؟")
      : true;
    if (ok) s.dirty = false;
    return ok;
  }
  function live() {
    for (const s of states) if (!s.host.isConnected) states.delete(s);
    return [...states];
  }
  function canLeave() {
    return live().every((s) => !s.busy && discard(s));
  }
  function commitLeave() {
    for (const s of live()) s.dirty = false;
  }
  function table(headers, rows, caption) {
    return `<div class="sql-overflow awn-table-wrap"><table class="awn-table"><caption>${caption}</caption><thead><tr>${headers.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${rows.join("") || `<tr><td colspan="${headers.length}"><div class="awn-empty">لا توجد سجلات.</div></td></tr>`}</tbody></table></div>`;
  }
  const page = (type, offset, count, total) =>
    `<div class="sql-pagination fin-no-print">${button(`data-fin-page="${type}" data-delta="-1"`, "السابق", offset === 0)}<span>${count ? offset + 1 : 0}–${offset + count}${total !== undefined ? " من " + total : ""}</span>${button(`data-fin-page="${type}" data-delta="1"`, "التالي", total !== undefined ? offset + count >= total : count < 50)}</div>`;
  function planRows(s, lines) {
    return lines
      .map(
        (line, i) =>
          `<div class="fin-plan-row"><span>قسط ${i + 1}</span><label>الاستحقاق<input name="dueDate" type="date" required value="${esc(line.dueDate)}"></label><label>المبلغ<input name="lineAmount" type="number" min="${s.currency === "JOD" ? "0.001" : "0.01"}" step="${s.currency === "JOD" ? "0.001" : "0.01"}" required max="1000000000" value="${esc(line.amount)}"></label>${button("data-fin-remove-line", "حذف القسط", lines.length === 1)}</div>`,
      )
      .join("");
  }
  function accountsHtml(s, data) {
    const create = s.catalog?.canManage
      ? `<details class="sql-card fin-no-print"><summary>فتح حساب مالي لطالب</summary><form data-fin-search="students"><label>ابحث عن الطالب بالاسم أو الرقم<input name="search" type="search" maxlength="100" value="${esc(s.studentSearch)}"></label><button type="submit">بحث الطلاب</button></form>${page("students", s.studentOffset, s.catalog.students.length, s.catalog.students[0]?.total || 0)}${s.catalog.students.length && s.catalog.years.some((y) => ["active", "planned"].includes(y.status)) ? form("account", `<label>الطالب<select name="studentId" required>${s.catalog.students.map((r) => { const held = String(r.accountYearIds || "").toLowerCase().split(",").filter(Boolean); const names = s.catalog.years.filter((y) => held.includes(String(y.id).toLowerCase())).map((y) => y.name); return `<option value="${esc(r.id)}">${esc(r.name)}${r.code ? " · " + esc(r.code) : ""}${names.length ? " — له حساب في " + esc(names.join("، ")) : ""}</option>`; }).join("")}</select></label><label>السنة الدراسية<select name="yearId" required>${options(s.catalog.years.filter((y) => ["active", "planned"].includes(y.status)))}</select></label><label>العملة<select name="currency"><option value="JOD">دينار أردني · JOD</option><option value="USD">دولار أمريكي · USD</option><option value="EUR">يورو · EUR</option></select></label><p class="sql-muted">حساب واحد لكل طالب وسنة؛ لا تتغير عملته بعد فتحه.</p>`) : "<p>أضف طالبًا فعالًا وسنة مخططة أو فعالة أولًا من قسم القبول وإعداد المدرسة.</p>"}</details>`
      : "";
    return `${create}<section class="sql-card"><h3>الحسابات المالية للطلاب</h3>${!s.parent ? `<form data-fin-search="accounts" class="fin-no-print"><label>الاسم أو الرقم المدرسي<input name="search" type="search" maxlength="100" value="${esc(s.search)}"></label><button type="submit">بحث الحسابات</button></form>` : ""}${table(
      ["الطالب", "السنة", "العملة", "الحالة", "الكشف"],
      data.records.map(
        (r) =>
          `<tr><td>${esc(r.studentName)}<small>${esc(r.studentNumber)}</small></td><td>${esc(r.yearName)}</td><td><bdi>${esc(r.currency)}</bdi></td><td>${text(r.status)}</td><td>${button(`data-fin-account="${esc(r.id)}"`, "فتح الكشف")}</td></tr>`,
      ),
      "حسابات الرسوم والأقساط",
    )}${page("accounts", s.offset, data.records.length, data.total)}</section>`;
  }
  function statementHtml(s, d) {
    const c = d.account.currency;
    s.currency = c;
    const ch = (id) => d.charges.find((x) => x.id === id),
      install = (id) => d.installments.find((x) => x.id === id);
    return `<div data-fin-statement><div class="sql-page-heading"><div><h3 tabindex="-1">${esc(d.account.studentName)}</h3><p>${esc(d.account.studentNumber)} · ${esc(d.account.yearName)} · ${text(d.account.status)}</p></div><div class="sql-actions fin-no-print">${button("data-fin-back", s.approvals && s.view === "requests" ? "العودة إلى الطلبات" : "الحسابات")}${button("data-fin-print", "طباعة الكشف")}${button("data-fin-export", "تصدير CSV")}${d.canManage ? button("data-fin-new-charge", "إضافة رسم") : ""}</div></div><div class="sql-kpis">${[
      ["صافي الرسوم", "net"],
      ["الخصومات المعتمدة", "discount"],
      ["صافي المسدد", "paid"],
      ["المتبقي", "balance"],
      ["المتأخر", "overdue"],
    ]
      .map(
        ([t, key]) =>
          `<article class="sql-card"><span>${t}</span><strong>${money(d.totals[key], c)}</strong></article>`,
      )
      .join(
        "",
      )}</div><div data-fin-editor class="fin-no-print"></div><section class="sql-card"><h3>تفاصيل الرسوم</h3>${table(
      [
        "البند",
        "الأصل",
        "الخصومات / التسويات",
        "الصافي",
        "المسدد",
        "المتبقي",
        "الحالة",
        ...(d.canManage ? ["إجراءات"] : []),
      ],
      d.charges.map(
        (r) =>
          `<tr><td>${esc(r.feeName)}<small>${esc(r.description || "")}</small></td><td>${money(r.gross, c)}</td><td>${money(-r.adjustment, c)}</td><td>${money(r.net, c)}</td><td>${money(r.paid, c)}</td><td>${money(r.balance, c)}</td><td>${text(r.storedStatus)}</td>${d.canManage ? `<td class="fin-no-print"><div class="sql-actions">${!["cancelled", "reversed", "waived"].includes(r.storedStatus) ? button(`data-fin-plan="${esc(r.id)}"`, "جدولة الأقساط") + button(`data-fin-request="discount" data-charge="${esc(r.id)}"`, "طلب خصم", r.balance <= 0) + button(`data-fin-request="cancel_charge" data-charge="${esc(r.id)}"`, "طلب إلغاء", r.paid !== 0 || r.net <= 0) : "—"}</div></td>` : ""}</tr>`,
      ),
      "سجل الرسوم",
    )}
    </section><section class="sql-card"><h3>الأقساط والاستحقاقات</h3>${table(
      [
        "البند / القسط",
        "الاستحقاق",
        "المبلغ",
        "المسدد",
        "المتبقي",
        "الحالة",
        ...(d.canManage ? ["الاستلام"] : []),
      ],
      d.installments.map(
        (r) =>
          `<tr><td>${esc(ch(r.chargeId)?.feeName)} · ${esc(r.sequence)}</td><td><time>${esc(r.dueDate)}</time>${r.balance > 0 && r.dueDate < d.today ? '<span class="fin-status">متأخر</span>' : ""}</td><td>${money(r.amount, c)}</td><td>${money(r.paid, c)}</td><td>${money(r.balance, c)}</td><td>${text(r.storedStatus)}</td>${d.canManage ? `<td class="fin-no-print">${r.balance > 0 && r.storedStatus !== "cancelled" ? button(`data-fin-pay="${esc(r.id)}"`, "تسجيل استلام") : "—"}</td>` : ""}</tr>`,
      ),
      "خطة الأقساط",
    )}
    </section><section class="sql-card"><h3>الدفعات والإيصالات</h3>${table(
      ["التاريخ", "المبلغ الأصلي", "المرتجع", "الوسيلة", "الإيصال", ...(d.canManage ? ["طلب إرجاع"] : [])],
      d.payments.map(
        (r) =>
          `<tr><td>${esc(AwnUtils.dateTime(r.settledAt))}</td><td>${money(r.amount, c)}</td><td>${money(r.refunded, c)}</td><td>${r.method === "manual_cash" ? "نقدي" : "تحويل بنكي مسجل"}</td><td>${r.receiptId ? `<a class="sql-link" target="_blank" rel="noopener" href="/finance/receipts/${esc(s.school)}/${esc(r.receiptId)}">${esc(r.serial)}</a>` : "—"}</td>${d.canManage ? `<td class="fin-no-print">${button(`data-fin-request="refund" data-payment="${esc(r.id)}" data-charge="${esc(install(r.installmentId)?.chargeId)}"`, "طلب إرجاع", r.refunded >= r.amount)}</td>` : ""}</tr>`,
      ),
      "دفعات الحساب وإيصالاتها",
    )}
    </section>${
      d.adjustments.length
        ? `<section class="sql-card"><h3>الخصومات والتسويات المعتمدة</h3>${table(
            ["البند", "النوع", "المبلغ", "السبب"],
            d.adjustments.map(
              (r) =>
                `<tr><td>${esc(ch(r.chargeId)?.feeName)}</td><td>${text(r.type)}</td><td>${money(r.amount, c)}</td><td>${esc(r.reason)}</td></tr>`,
            ),
            "سجل التسويات",
          )}</section>`
        : ""
    }${
      d.refunds.length
        ? `<section class="sql-card"><h3>سجل الإرجاع المعتمد</h3>${table(
            ["التاريخ", "المبلغ", "السبب"],
            d.refunds.map(
              (r) =>
                `<tr><td>${esc(AwnUtils.dateTime(r.createdAt))}</td><td>${money(r.amount, c)}</td><td>${esc(r.reason)}</td></tr>`,
            ),
            "سجل الإرجاع",
          )}</section>`
        : ""
    }</div>`;
  }
  function requestsHtml(s, d) {
    if (s.approvals) return principalRequestsHtml(s, d);
    return `<h3>طلبات الخصومات والإرجاع وإلغاء الرسوم</h3><p class="sql-service-note">يراجع الطلب موظف مالية مخوّل غير مقدّم الطلب. لا يؤثر الطلب المعلّق على الرصيد.</p>${d.records.map((r) => `<article class="sql-card"><div class="sql-page-heading"><h4>${text(r.type)} · ${esc(r.studentName)}</h4><span class="fin-status">${text(r.status)}</span></div><p>${money(r.amount, r.currency)} · أعدّه ${esc(r.requester)}</p><p>${esc(r.reason)}</p>${r.decisionNote ? `<p>ملاحظة القرار: ${esc(r.decisionNote)}</p>` : ""}<div class="sql-actions">${button(`data-fin-account="${esc(r.accountId)}"`, "كشف الطالب")}</div>${d.canApprove && r.status === "pending" && r.isOwnRequest === false ? form("decision", `<label>القرار<select name="decision" required><option value="">اختر القرار</option><option value="approved">اعتماد وتنفيذ</option><option value="rejected">رفض</option></select></label><label>ملاحظة القرار<textarea name="note" required maxlength="1000"></textarea></label>`, `data-id="${esc(r.id)}" data-revision="${esc(r.revision)}"`) : ""}</article>`).join("") || "<p>لا توجد طلبات مسجلة.</p>"}${page("requests", s.requestOffset, d.records.length, d.records[0]?.total)}`;
  }
  function principalRequestsHtml(s, d) {
    const records = d.records;
    const total = records[0]?.total;
    const cards = records.map(r => {
      const canDecide = d.canApprove && r.status === "pending" && r.isOwnRequest === false;
      const date = r.createdAt ? new Date(r.createdAt) : null;
      return `<article class="fin-review-card">
        <header class="fin-review-header">
          <div><p class="fin-review-type">${text(r.type)}</p><h3><bdi>${esc(r.studentName)}</bdi></h3>
            ${r.studentNumber ? `<p class="fin-review-number">الرقم المدرسي <bdi>${esc(r.studentNumber)}</bdi></p>` : ""}</div>
          <div class="fin-review-value"><span class="fin-review-status" data-status="${esc(r.status)}">${text(r.status)}</span>
            <div><span>مبلغ الطلب</span><strong>${money(r.amount, r.currency)}</strong></div></div>
        </header>
        <dl class="fin-review-meta"><div><dt>مقدّم الطلب</dt><dd><bdi>${esc(r.requester || "قسم المالية")}</bdi></dd></div>
          ${date && !Number.isNaN(date.valueOf()) ? `<div><dt>تاريخ الطلب</dt><dd><time datetime="${date.toISOString()}">${esc(AwnUtils.formatDate(date))}</time></dd></div>` : ""}</dl>
        <div class="fin-review-reason"><strong>سبب الطلب</strong><p>${esc(r.reason)}</p></div>
        ${r.decisionNote ? `<div class="fin-review-note"><strong>ملاحظة القرار</strong><p>${esc(r.decisionNote)}</p></div>` : ""}
        <div class="fin-review-links">${button(`data-fin-account="${esc(r.accountId)}"`, "عرض كشف الطالب")}</div>
        ${canDecide ? `<details class="fin-review-decision"><summary>مراجعة واتخاذ قرار</summary>
          ${form("decision", '<label>القرار<select name="decision" required><option value="">اختر القرار</option><option value="approved">اعتماد وتنفيذ</option><option value="rejected">رفض</option></select></label><label>ملاحظة القرار<textarea name="note" required maxlength="1000"></textarea></label>', `data-id="${esc(r.id)}" data-revision="${esc(r.revision)}"`)}</details>` : ""}
      </article>`;
    }).join("");
    return `<section class="fin-review-list" aria-labelledby="fin-review-title">
      <header class="fin-review-intro"><div><h2 id="fin-review-title" tabindex="-1">طلبات الاعتماد</h2>
      <p>راجع طلبات الخصم والإرجاع وإلغاء الرسوم. يتحدّث رصيد الطالب عند اعتماد الطلب وتنفيذه.</p></div>
      ${total !== undefined ? `<span class="fin-review-total">${new Intl.NumberFormat("ar-JO-u-nu-latn").format(total)} طلب في السجل</span>` : ""}</header>
      ${cards || '<p class="fin-review-empty">لا توجد طلبات مالية مسجلة في هذه الصفحة.</p>'}
      ${s.requestOffset || total > records.length ? page("requests", s.requestOffset, records.length, total) : ""}
    </section>`;
  }
  // Sibling discount: the school sets the rule; the system suggests; finance approves each request independently.
  function siblingHtml(s, d) {
    const p = d.policy || { isEnabled: false, discountPercent: 10, startsFromChild: 2, siblingOrder: "birth_date" };
    const items = d.feeItems || [];
    const order = (v, t) => `<option value="${v}" ${p.siblingOrder === v ? "selected" : ""}>${t}</option>`;
    const child = [2, 3, 4, 5]
      .map((n) => `<option value="${n}" ${Number(p.startsFromChild) === n ? "selected" : ""}>${["", "", "الثاني", "الثالث", "الرابع", "الخامس"][n]}</option>`)
      .join("");
    const policyForm = `<section class="sql-card"><h3>سياسة خصم الإخوة في هذه المدرسة</h3>
<p>تحدد المدرسة النسبة والبنود وترتيب الإخوة. لا يُطبق أي خصم تلقائيًا: كل خصم مقترح يصبح طلب اعتماد مالي مستقل.</p>
<form data-fin-form="sibling-policy" data-revision="${esc(d.policy?.revision || "")}"><fieldset>
<label class="fin-check"><input type="checkbox" name="isEnabled" ${p.isEnabled ? "checked" : ""}> تفعيل خصم الإخوة</label>
${field("نسبة الخصم %", "discountPercent", "number", `required min="0.01" max="100" step="0.01" value="${esc(p.discountPercent)}" inputmode="decimal"`)}
<label>يبدأ الخصم من الابن<select name="startsFromChild">${child}</select></label>
<label>ترتيب الإخوة حسب<select name="siblingOrder">${order("birth_date", "تاريخ الميلاد (الأكبر أولًا)")}${order("registration", "أسبقية التسجيل في المدرسة")}</select></label>
<fieldset class="fin-sibling-items"><legend>البنود المالية التي يشملها الخصم</legend>${
      items.length
        ? items.map((i) => `<label class="fin-check"><input type="checkbox" name="feeItemIds" value="${esc(i.id)}" ${i.covered ? "checked" : ""}> ${esc(i.name)} <small dir="ltr">${esc(i.code)}</small></label>`).join("")
        : "<p>لا توجد بنود رسوم فعالة. عرّفها أولًا من تبويب بنود الرسوم.</p>"
    }</fieldset>
<div class="sql-actions"><button type="submit" class="awn-btn awn-btn--primary">حفظ السياسة</button></div></fieldset></form>
${d.policy ? `<p><small>آخر تحديث: <bdi>${esc(AwnUtils.dateTime(d.policy.updatedAt))}</bdi></small></p>` : ""}</section>`;
    const years = (d.years || []).map((y) => `<option value="${esc(y.id)}" ${y.id === d.yearId ? "selected" : ""}>${esc(y.name)}</option>`).join("");
    const rows = (d.suggestions || []).map(
      (r) => `<tr><td><input type="checkbox" name="chargeIds" value="${esc(r.chargeId)}" checked aria-label="اختيار ${esc(r.studentName)} · ${esc(r.feeName)}"></td><td>${esc(r.studentName)}<br><small dir="ltr">${esc(r.studentNumber)}</small></td><td>${esc(r.childOrder)} من ${esc(r.familySize)}${r.dateOfBirth ? "" : ' <small class="fin-warning">تاريخ الميلاد غير مسجل</small>'}</td><td>${esc(r.feeName)}</td><td>${money(r.gross, r.currency)}</td><td>${money(r.balance, r.currency)}</td><td>${money(r.suggestedAmount, r.currency)}${r.capped ? '<br><small>محدود بالرصيد المتبقي</small>' : ""}</td></tr>`,
    );
    const suggestions = `<section class="sql-card"><h3>الخصومات المقترحة</h3>
<label>السنة الدراسية<select data-fin-sibling-year>${years}</select></label>
${!d.policy?.isEnabled
      ? "<p>فعّل السياسة واحفظها لعرض الخصومات المقترحة.</p>"
      : rows.length
        ? `<form data-fin-form="sibling-requests"><fieldset>${table(["", "الطالب", "ترتيبه بين إخوته", "البند", "أصل الرسم", "المتبقي", "الخصم المقترح"], rows, "رسوم مفتوحة مؤهلة لخصم الإخوة ولا يوجد لها طلب قائم")}
<div class="sql-actions"><button type="submit" class="awn-btn awn-btn--primary">إرسال المحدد لطلبات الاعتماد</button></div></fieldset></form>`
        : "<p>لا توجد رسوم مؤهلة حاليًا. يشترط أن يكون الإخوة مربوطين بولي الأمر نفسه، ولهم حسابات مالية في السنة المختارة، ورسوم مفتوحة على البنود المشمولة.</p>"
    }</section>`;
    return policyForm + suggestions;
  }
  async function render(s) {
    let content;
    if (!s.parent && (!s.approvals || s.view !== "requests" || s.account))
      s.catalog = await AwnHttp.data(
        s.base + `/catalog?limit=50&offset=${s.studentOffset}&search=${encodeURIComponent(s.studentSearch)}`,
      );
    if (s.account) {
      s.statement = await AwnHttp.data(s.base + "/accounts/" + s.account);
      content = statementHtml(s, s.statement);
    } else if (s.view === "requests") {
      const d = await AwnHttp.data(s.base + `/approvals?limit=50&offset=${s.requestOffset}`);
      content = requestsHtml(s, d);
    } else if (s.view === "siblings") {
      s.siblings = await AwnHttp.data(
        s.base + "/sibling-discounts" + (s.siblingYear ? "?yearId=" + encodeURIComponent(s.siblingYear) : ""),
      );
      s.siblingYear = s.siblings.yearId || "";
      content = siblingHtml(s, s.siblings);
    } else if (s.view === "items") {
      content = `<section class="sql-card"><h3>بنود الرسوم</h3>${s.catalog.canManage ? form("item", field("رمز البند", "code", "text", 'required maxlength="40"') + field("اسم البند", "name", "text", 'required maxlength="160"') + field("الوصف", "description", "text", 'maxlength="500"')) : ""}${table(
        ["الرمز", "البند", "الحالة"],
        s.catalog.items.map(
          (r) => `<tr><td>${esc(r.code)}</td><td>${esc(r.name)}</td><td>${text(r.status)}</td></tr>`,
        ),
        "بنود الرسوم المعرفّة",
      )}</section>`;
    } else {
      const d = await AwnHttp.data(
        s.base +
          `/accounts?limit=50&offset=${s.offset}&search=${encodeURIComponent(s.search)}${s.student ? "&studentId=" + encodeURIComponent(s.student) : ""}`,
      );
      content = accountsHtml(s, d);
    }
    s.host.innerHTML = `${s.approvals ? "" : `<div class="sql-page-heading fin-no-print"><h2>${s.parent ? "الرسوم والأقساط" : "المالية والرسوم والأقساط"}</h2>${button("data-fin-refresh", "تحديث البيانات")}</div>`}${
      !s.parent
        ? `<nav class="sql-actions fin-no-print ${s.approvals ? "fin-review-nav" : ""}" aria-label="أقسام المالية">${(s.approvals ? [
            ["requests", "طلبات الاعتماد"],
            ["accounts", "حسابات الطلاب"],
            ["items", "بنود الرسوم"],
          ] : [
            ["accounts", "حسابات الطلاب"],
            ["items", "بنود الرسوم"],
            ["siblings", "خصم الإخوة"],
            ["requests", "طلبات الاعتماد"],
          ])
            .map(([key, title]) =>
              button(
                `data-fin-view="${key}" aria-current="${s.view === key && !s.account ? "page" : "false"}"`,
                title,
              ),
            )
            .join("")}</nav>`
        : ""
    }<p data-fin-message role="status" tabindex="-1"></p><div data-fin-content>${content}</div>`;
    s.dirty = false;
  }
  function editor(s, kind, data) {
    const d = s.statement,
      c = d.account.currency;
    let html = "";
    if (kind === "charge" || kind === "schedule") {
      const lines =
        kind === "schedule"
          ? d.installments.filter((x) => x.chargeId === data.id && x.storedStatus !== "cancelled")
          : [{ dueDate: d.today, amount: "" }];
      html = form(
        kind,
        `${kind === "charge" ? `<label>بند الرسوم<select name="feeItemId" required>${options(s.catalog.items.filter((r) => r.status === "active"))}</select></label>${amountField(c)}${field("وصف الرسم", "description", "text", 'maxlength="500"')}` : `<p>صافي الرسم الحالي: ${money(data.net, c)}. يُسمح باستبدال الجدول قبل وجود أي سجل دفع فقط.</p>`}<p>أدخل الأقساط بحيث يساوي مجموعها ${kind === "charge" ? "قيمة الرسم" : "صافي الرسم"}.</p><div data-fin-plan-lines>${planRows(s, lines)}</div>${button("data-fin-add-line", "إضافة قسط")}`,
        kind === "schedule" ? `data-id="${esc(data.id)}" data-revision="${esc(data.revision)}"` : "",
      );
    } else if (kind === "payment")
      html = form(
        kind,
        `<p>القسط ${esc(data.sequence)} · المتبقي ${money(data.balance, c)}</p>${amountField(c, data.balance)}<label>وسيلة الاستلام<select name="method"><option value="cash">نقدي</option><option value="bank_transfer">تحويل بنكي تم استلامه</option></select></label>${field("مرجع الاستلام: رقم سند القبض أو مرجع التحويل (مطلوب للتحويل)", "reference", "text", 'maxlength="180"')}<p class="sql-muted">يسجّل هذا النموذج مبلغًا استلمته المدرسة فعليًا. لا ينفذ دفعًا أو تحويلًا بنكيًا عبر الموقع.</p>`,
        `data-id="${esc(data.id)}"`,
      );
    else
      html = form(
        "approval",
        `<p>${text(data.type)} · ${esc(data.charge.feeName)} · يحتاج اعتماد مسؤول نظام آخر مخوّل.</p>${amountField(c, data.max)}<label>سبب الطلب<textarea name="reason" required maxlength="1000"></textarea></label>`,
        `data-id="${esc(data.charge.id)}" data-type="${data.type}" ${data.payment ? `data-payment="${esc(data.payment.id)}"` : ""}`,
      );
    const node = s.host.querySelector("[data-fin-editor]");
    node.innerHTML = `<section class="sql-card"><h3>${text({ charge: "إضافة رسم وخطة أقساط", schedule: "استبدال خطة الأقساط", payment: "تسجيل استلام", approval: "طلب اعتماد مالي" }[kind] || "طلب اعتماد مالي")}</h3>${html}</section>`;
    if (kind === "approval" && data.type === "cancel_charge") {
      const input = node.querySelector("[name=amount]");
      input.value = data.max;
      input.readOnly = true;
    }
    node.querySelector("input,select,textarea")?.focus();
  }
  async function act(s, fn) {
    if (s.busy) return;
    s.busy = true;
    s.host.setAttribute("aria-busy", "true");
    try {
      await fn();
    } catch (e) {
      s.error = e.message;
      message(s, e.message, true);
    } finally {
      s.busy = false;
      s.host.removeAttribute("aria-busy");
    }
  }
  function exportStatement(s) {
    const d = s.statement,
      c = d.account.currency;
    const csv = [
      ["الطالب", d.account.studentName, "السنة", d.account.yearName],
      ["البند", "الأصل", "الصافي", "المسدد", "المتبقي", "العملة"],
      ...d.charges.map((r) => [r.feeName, r.gross, r.net, r.paid, r.balance, c]),
    ]
      .map((row) =>
        row
          .map(
            (v) =>
              '"' +
              String(v ?? "")
                .replace(/^[\s=+@\-]/, "'$&")
                .replaceAll('"', '""') +
              '"',
          )
          .join(","),
      )
      .join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" })),
      a = document.createElement("a");
    a.href = url;
    a.download = "Awn-statement.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function mount(host, { school, student = null, parent = false, approvals = false } = {}) {
    for (const old of live()) if (old.host === host) states.delete(old);
    const s = {
      host,
      school,
      student,
      parent,
      approvals,
      view: approvals ? "requests" : "accounts",
      base: "/api/finance/" + encodeURIComponent(school),
      offset: 0,
      studentOffset: 0,
      requestOffset: 0,
      studentSearch: "",
      search: "",
      dirty: false,
      busy: false,
      account: null,
    };
    states.add(s);
    host.classList.toggle("principal-finance", approvals);
    host.oninput = (e) => {
      if (e.target.closest("[data-fin-form]")) s.dirty = true;
    };
    host.onchange = (e) => {
      if (e.target.matches("[data-fin-sibling-year]")) {
        if (s.busy || !discard(s)) return;
        s.siblingYear = e.target.value;
        act(s, () => render(s));
        return;
      }
      if (e.target.closest("[data-fin-form]")) s.dirty = true;
    };
    host.onclick = async (e) => {
      const b = e.target.closest("button");
      if (!b || b.type === "submit") return;
      if (b.hasAttribute("data-fin-add-line")) {
        const list = b.closest("form").querySelector("[data-fin-plan-lines]");
        if (list.children.length >= 120) return;
        list.insertAdjacentHTML(
          "beforeend",
          planRows(s, [{ dueDate: s.statement.today, amount: "" }]).replace("disabled", ""),
        );
        [...list.children].forEach((r, i) => {
          r.firstElementChild.textContent = "قسط " + (i + 1);
          r.querySelector("button").disabled = list.children.length === 1;
        });
        s.dirty = true;
        return;
      }
      if (b.hasAttribute("data-fin-remove-line")) {
        const row = b.closest(".fin-plan-row"),
          list = row.parentElement;
        if (list.children.length > 1) {
          row.remove();
          [...list.children].forEach((r, i) => {
            r.firstElementChild.textContent = "قسط " + (i + 1);
            r.querySelector("button").disabled = list.children.length === 1;
          });
          s.dirty = true;
        }
        return;
      }
      if (b.hasAttribute("data-fin-print")) {
        window.print();
        return;
      }
      if (b.hasAttribute("data-fin-export")) {
        exportStatement(s);
        return;
      }
      if (s.busy || !discard(s)) return;
      if (b.dataset.finPay) {
        editor(
          s,
          "payment",
          s.statement.installments.find((r) => r.id === b.dataset.finPay),
        );
        s.dirty = false;
        return;
      }
      if (b.hasAttribute("data-fin-new-charge")) {
        if (!s.catalog.items.some((r) => r.status === "active")) {
          message(s, "عرّف بند رسوم فعالًا أولًا من تبويب بنود الرسوم.", true);
          return;
        }
        editor(s, "charge");
        s.dirty = false;
        return;
      }
      if (b.dataset.finPlan) {
        editor(
          s,
          "schedule",
          s.statement.charges.find((r) => r.id === b.dataset.finPlan),
        );
        s.dirty = false;
        return;
      }
      if (b.dataset.finRequest) {
        const charge = s.statement.charges.find((r) => r.id === b.dataset.charge),
          payment = s.statement.payments.find((r) => r.id === b.dataset.payment);
        editor(s, "approval", {
          type: b.dataset.finRequest,
          charge,
          payment,
          max: payment
            ? payment.amount - payment.refunded
            : b.dataset.finRequest === "cancel_charge"
              ? charge.net
              : charge.balance,
        });
        s.dirty = false;
        return;
      }
      await act(s, async () => {
        if (b.dataset.finView) {
          s.view = b.dataset.finView;
          s.account = null;
        }
        if (b.dataset.finAccount) s.account = b.dataset.finAccount;
        if (b.hasAttribute("data-fin-back")) s.account = null;
        if (b.dataset.finPage) {
          const key = { accounts: "offset", students: "studentOffset", requests: "requestOffset" }[
            b.dataset.finPage
          ];
          s[key] = Math.max(0, s[key] + Number(b.dataset.delta) * 50);
        }
        await render(s);
        if (s.approvals) {
          if (b.dataset.finAccount) host.querySelector("[data-fin-statement] h3")?.focus();
          else if (b.dataset.finView) host.querySelector('[data-fin-view][aria-current="page"]')?.focus({preventScroll:true});
          else host.querySelector("#fin-review-title")?.focus();
        }
      });
    };
    host.onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      if (s.busy || !f.reportValidity()) return;
      if (f.dataset.finSearch) {
        if (!discard(s)) return;
        await act(s, async () => {
          const value = new FormData(f).get("search").trim();
          if (f.dataset.finSearch === "students") {
            s.studentSearch = value;
            s.studentOffset = 0;
          } else {
            s.search = value;
            s.offset = 0;
          }
          await render(s);
        });
        return;
      }
      if (!f.dataset.finForm) return;
      if (f.dataset.finForm === "sibling-policy" || f.dataset.finForm === "sibling-requests") {
        const fd = new FormData(f);
        const policy = f.dataset.finForm === "sibling-policy";
        const chargeIds = fd.getAll("chargeIds");
        if (!policy && chargeIds.length === 0) {
          message(s, "اختر رسمًا واحدًا على الأقل.", true);
          return;
        }
        if (!policy && window.AwnUI && typeof window.AwnUI.confirm === "function") {
          const ok = await window.AwnUI.confirm({
            title: "إرسال خصومات الإخوة للاعتماد",
            body: `سيُنشأ ${chargeIds.length} طلب خصم بانتظار اعتماد مسؤول آخر مخوّل. لن يتغير أي رصيد قبل الاعتماد.`,
            confirmLabel: "إرسال للاعتماد",
            danger: false,
          });
          if (!ok) return;
        }
        await act(s, async () => {
          const controls = f.querySelector("fieldset");
          controls.disabled = true;
          try {
            if (policy) {
              await AwnHttp.data(s.base + "/sibling-discounts/policy", {
                method: "PUT",
                body: JSON.stringify({
                  isEnabled: fd.get("isEnabled") === "on",
                  discountPercent: Number(fd.get("discountPercent")),
                  startsFromChild: Number(fd.get("startsFromChild")),
                  siblingOrder: fd.get("siblingOrder"),
                  feeItemIds: fd.getAll("feeItemIds"),
                  revision: f.dataset.revision || null,
                }),
              });
              s.dirty = false;
              await render(s);
              message(s, "حُفظت سياسة خصم الإخوة.");
            } else {
              const result = await AwnHttp.data(s.base + "/sibling-discounts/requests", {
                method: "POST",
                body: JSON.stringify({ yearId: s.siblingYear, chargeIds }),
              });
              s.dirty = false;
              await render(s);
              const skipped = result.skipped || [];
              message(
                s,
                `أُرسل ${result.created.length} طلب خصم للاعتماد.` +
                  (skipped.length ? ` لم يُرسل ${skipped.length}: ${skipped[0].reason}` : ""),
                skipped.length > 0 && result.created.length === 0,
              );
            }
          } finally {
            controls.disabled = false;
          }
        });
        return;
      }
      const kind = f.dataset.finForm,
        values = Object.fromEntries(new FormData(f));
      let path, body;
      if (kind === "item") {
        path = "/items";
        body = values;
      }
      if (kind === "account") {
        path = "/accounts";
        body = values;
      }
      if (kind === "charge" || kind === "schedule") {
        const installments = [...f.querySelectorAll(".fin-plan-row")].map((row) => ({
          dueDate: row.querySelector("[name=dueDate]").value,
          amount: Number(row.querySelector("[name=lineAmount]").value),
        }));
        path =
          kind === "charge"
            ? "/accounts/" + s.account + "/charges"
            : "/charges/" + f.dataset.id + "/schedule";
        body =
          kind === "charge"
            ? {
                feeItemId: values.feeItemId,
                amount: Number(values.amount),
                description: values.description || null,
                installments,
              }
            : { revision: f.dataset.revision, installments };
      }
      if (kind === "payment") {
        path = "/installments/" + f.dataset.id + "/payments";
        body = { amount: Number(values.amount), method: values.method, reference: values.reference || null };
        let ok = true;
        if (window.AwnUI && typeof window.AwnUI.confirm === "function") {
          ok = await window.AwnUI.confirm({
            title: "تأكيد تسجيل استلام دفعة",
            body: "هل تؤكد استلام هذا المبلغ فعليًا وإصدار إيصال قبض مالي رسمي؟",
            confirmLabel: "تسجيل الاستلام وإصدار إيصال",
            danger: false,
          });
        }
        if (!ok) return;
      }
      if (kind === "approval") {
        path = "/charges/" + f.dataset.id + "/approvals";
        body = {
          type: f.dataset.type,
          paymentId: f.dataset.payment || null,
          amount: Number(values.amount),
          reason: values.reason,
        };
      }
      if (kind === "decision") {
        path = "/approvals/" + f.dataset.id + "/decision";
        body = { revision: f.dataset.revision, decision: values.decision, note: values.note };
        const isApproved = values.decision === "approved";
        let ok = true;
        if (window.AwnUI && typeof window.AwnUI.confirm === "function") {
          ok = await window.AwnUI.confirm({
            title: isApproved ? "تأكيد اعتماد الطلب المالي" : "تأكيد رفض الطلب المالي",
            body: isApproved
              ? "اعتماد وتنفيذ الحركة المالية على حساب الطالب؟"
              : "رفض الطلب المالي مع حفظ الملاحظة؟",
            confirmLabel: isApproved ? "اعتماد وتنفيذ" : "رفض الطلب",
            danger: !isApproved,
          });
        }
        if (!ok) return;
      }
      f.dataset.requestId ||= crypto.randomUUID();
      body.requestId = f.dataset.requestId;
      await act(s, async () => {
        const controls = f.querySelector("fieldset");
        controls.disabled = true;
        try {
          const result = await AwnHttp.data(s.base + path, { method: "POST", body: JSON.stringify(body) });
          s.dirty = false;
          if (kind === "account") s.account = result.id;
          await render(s);
          message(
            s,
            kind === "approval"
              ? "تم حفظ الطلب بانتظار اعتماد مسؤول نظام آخر مخوّل؛ لم يتغير الرصيد."
              : "تم حفظ العملية وتحديث الكشف من قاعدة البيانات.",
          );
          if (s.approvals && kind === "decision") host.querySelector("[data-fin-message]")?.focus();
        } finally {
          controls.disabled = false;
        }
      });
    };
    host.innerHTML = '<p role="status">جارٍ تحميل البيانات المالية…</p>';
    await act(s, async () => render(s));
    if (!host.querySelector("[data-fin-content]"))
      host.innerHTML = `<p data-fin-message role="alert">${esc(s.error || "تعذر تحميل البيانات المالية.")}</p>${button("data-fin-refresh", "إعادة المحاولة")}`;
  }
  document.addEventListener(
    "click",
    (e) => {
      if (!e.target.closest("[data-view],[data-path],[data-sql-go],[data-sql-refresh],[data-sql-retry]"))
        return;
      const active = live().filter((s) => !s.host.closest("[hidden]"));
      if (active.some((s) => s.busy || !discard(s))) {
        e.preventDefault();
        e.stopImmediatePropagation();
      } else active.forEach((s) => (s.dirty = false));
    },
    true,
  );
  window.addEventListener("beforeunload", (e) => {
    if (live().some((s) => s.dirty || s.busy)) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
  window.AwnFinance = Object.freeze({ mount, canLeave, commitLeave });
})();
