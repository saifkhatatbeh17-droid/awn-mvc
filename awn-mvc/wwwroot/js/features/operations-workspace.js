import "./term-plan.js";
import "./grading-workspace.js";
import "./academic-setup.js";
import "./people-management.js";
import "./enrollments.js";
import "./school-links.js";
import "./timetable.js";
import "./school-workflows.js";
import "./session-contexts.js";
import "./finance-workspace.js";

await AwnSession.ready;
const actor = AwnSession.current();
if (!actor || !AwnSession.requireRole("admin")) throw new Error("WORKSPACE_ROLE_REQUIRED");
const $ = (s) => document.querySelector(s);
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
const serviceDetails = {
  finance: ["payments", "حسابات الطلاب والرسوم والأقساط والدفعات والاعتمادات"],
  behavior: ["emoji_events", "سجل ومتابعة السلوك ونقاط التحفيز والمخالفات"],
  incidents: ["warning", "سجل الحوادث والمخالفات المدرسية والتحقيقات والمتابعة"],
  circulars: ["campaign", "التعاميم المدرسية والإشعارات وتتبع القراءة والموافقة"],
  appointments: ["event", "حجز المواعيد مع المعلمين والساعات المكتبية والمقابلات"],
  admissions: ["how_to_reg", "طلبات القبول والتسجيل للطلبة الجدد وقرارات اللجان"],
  visitors: ["badge", "سجل زوار المدرسة والاستقبال وتوثيق الدخول والمغادرة"],
  transport: ["directions_bus", "إدارة أسطول الحافلات وتخطيط المسارات ومتابعة رحلات وركوب الطلبة"],
  clinic: ["medical_services", "الملفات الصحية للطلبة وخطة الطوارئ وزيارات العيادة"],
  tenancy: ["hub", "إدارة المنصة والمؤسسات والفروع ومتابعة التراخيص والطاقة الاستيعابية"],
  integrations: ["sync_alt", "معاينة واستيراد وتصدير ملفات الطلاب أو الموظفين حسب صلاحيات قسمك"],
  payroll: ["payments", "مسيرات الرواتب واحتساب المستحقات والاستقطاعات والاعتماد والصرف"],
  contracts: ["description", "عقود عمل الكادر وتعيين بنود الرواتب والبدلات"],
  "own-payslips": ["receipt_long", "استعراض وطباعة كشوفات راتبك الشهرية المعتمدة"],
  "grading-policies": ["grading", "إعداد سياسات توزيع العلامات وإرسالها للمدير للاعتماد"],
  academic: ["domain", "السنوات والفصول والمراحل والمواد والشعب"],
  employees: ["badge", "ملفات الكادر وربط الحسابات الوظيفية"],
  students: ["school", "الملفات الدراسية للطلاب المسجلين"],
  guardians: ["groups", "ملفات أولياء الأمور وبيانات المتابعة"],
  enrollments: ["how_to_reg", "تسجيل الطلاب ونقلهم بين الشعب"],
  family: ["family_restroom", "ربط الأبناء بأولياء أمورهم وصلاحيات المتابعة"],
  teaching: ["menu_book", "إسناد المعلمين للمواد والشعب"],
  timetable: ["calendar_month", "حصص المدرسة والتحقق من تعارضات الجدول"],
  scopes: ["manage_accounts", "إسناد المعلمين والمواد للمشرفين"],
  staff: ["event_available", "تسجيل ومراجعة حضور الموظفين"],
  leaves: ["fact_check", "مراجعة طلبات الإجازات واتخاذ القرار"],
  balances: ["tune", "إعداد أرصدة الإجازات ومراجعة حركاتها"],
  "own-leaves": ["event_note", "تقديم طلباتك ومتابعة القرارات"],
  "own-balances": ["event_available", "الاطلاع على رصيد إجازاتك المسجل"],
  profile: ["account_circle", "عرض بيانات ملفك الوظيفي المرتبط"],
  "own-attendance": ["schedule", "متابعة سجلات دوامك الشخصية"],
};
const serviceIcon = (id) => serviceDetails[id]?.[0] || "dashboard";
let data;
function panel(key) {
  document.querySelectorAll("#admin-main>[data-panel]").forEach((p) => (p.hidden = p.dataset.panel !== key));
}
function confirmNavigation(button) {
  const event = new MouseEvent("click", { bubbles: true, cancelable: true });
  button.dispatchEvent(event);
  return !event.defaultPrevented;
}
async function show(id) {
  if (id !== "overview" && !data.modules.some((m) => m.id === id)) return;
  if (window.AwnGrading && !$('[data-panel="grading"]')?.hidden && id !== "grading-policies") { if (!AwnGrading.canLeave()) return; AwnGrading.commitLeave(); }
  if (window.AwnUnsavedDrafts && !window.AwnUnsavedDrafts.confirmLeave(document)) return;
  document
    .querySelectorAll("[data-ops-navigation] button")
    .forEach((b) => b.setAttribute("aria-current", b.dataset.view === id ? "page" : "false"));
  if (id === "overview") {
    panel("overview");
    return;
  }
  if (id === "own-attendance") {
    panel("profile");
    $("[data-ops-profile]").textContent = "جارٍ تحميل دوامك…";
    try {
      const d = await AwnHttp.data("/api/workspace/attendance");
      $("[data-ops-profile]").innerHTML =
        `<section class="sql-card"><h2>دوامي</h2><p class="ops-ltr-code">${esc(d.from)} — ${esc(d.to)}</p>${d.records.length ? `<div class="sql-overflow awn-table-wrap"><table class="awn-table"><caption>سجلات دوامك الشخصية</caption><thead><tr><th>التاريخ</th><th>الحالة</th><th>الدخول</th><th>الخروج</th></tr></thead><tbody>${d.records.map((r) => `<tr><td><span class="ops-ltr-code">${esc(r.date)}</span></td><td>${esc(r.status)}</td><td><span class="ops-ltr-code">${esc(r.clockIn || "—")}</span></td><td><span class="ops-ltr-code">${esc(r.clockOut || "—")}</span></td></tr>`).join("")}</tbody></table></div>` : '<p class="awn-empty">لا توجد سجلات دوام مسجلة لك خلال هذه الفترة.</p>'}</section>`;
    } catch (e) {
      $("[data-ops-profile]").textContent = e.message;
    }
    return;
  }
  if (id === "profile") {
    panel("profile");
    $("[data-ops-profile]").textContent = "جارٍ تحميل ملفك…";
    try {
      const d = await AwnHttp.data("/api/workspace/profile");
      $("[data-ops-profile]").innerHTML = d.profile
        ? `<article class="sql-card"><h2>${esc(d.profile.name)}</h2><p>الرقم الوظيفي: ${esc(d.profile.code || "—")}</p><p>الحالة: ${esc(d.profile.status)}</p><p>تاريخ التعيين: ${esc(d.profile.hireDate || "—")}</p></article>`
        : "<p>حسابك غير مرتبط بملف موظف في المدرسة بعد. تواصل مع الموارد البشرية.</p>";
    } catch (e) {
      $("[data-ops-profile]").textContent = e.message;
    }
    return;
  }
  if(id==="grading-policies"){panel("grading");await AwnGrading.mount($("[data-gr-host]"),{school:data.schoolId,role:actor.role});return;}
  if (id === "behavior") {
    panel("behavior");
    const canIncidents = Boolean(data?.modules?.some((m) => m.id === "incidents"));
    await AwnBehavior.mount($("[data-behavior-host]"), {
      school: data.schoolId,
      role: actor.role,
      canIncidents
    });
    return;
  }
  if (id === "circulars") {
    panel("circulars");
    await AwnCommunication.mountCirculars($("[data-circulars-host]"), { school: data.schoolId, role: actor.role });
    return;
  }
  if (id === "payroll") {
    panel("payroll");
    await AwnPayroll.mountPayroll($("[data-payroll-host]"), { school: data.schoolId, role: actor.role });
    return;
  }
  if (id === "contracts") {
    panel("contracts");
    await AwnPayroll.mountContracts($("[data-contracts-host]"), { school: data.schoolId, role: actor.role });
    return;
  }
  if (id === "own-payslips") {
    panel("own-payslips");
    await AwnPayroll.mountMyPayslips($("[data-payslips-host]"), { school: data.schoolId });
    return;
  }
  if (id === "admissions") {
    panel("admissions");
    await AwnAdmissions.mountAdmissions($("[data-admissions-host]"), { school: data.schoolId, role: actor.role });
    return;
  }
  if (id === "visitors") {
    panel("visitors");
    await AwnAdmissions.mountVisitors($("[data-visitors-host]"), { school: data.schoolId, role: actor.role });
    return;
  }
  if (id === "transport") {
    panel("transport");
    await AwnTransport.mountTransport($("[data-transport-host]"), { school: data.schoolId, role: actor.role });
    return;
  }
  if (id === "clinic") {
    panel("clinic");
    await AwnClinic.mountClinic($("[data-clinic-host]"), { school: data.schoolId, role: actor.role });
    return;
  }
  if (id === "tenancy") {
    panel("tenancy");
    await AwnTenancy.mountTenancy($("[data-tenancy-host]"), { role: actor.role });
    return;
  }
  if (id === "integrations") {
    panel("integrations");
    await AwnIntegrations.mountIntegrations($("[data-integrations-host]"), { school: data.schoolId, role: actor.role });
    return;
  }
  if (id === "appointments") {
    panel("appointments");
    await AwnCommunication.mountAppointments($("[data-appointments-host]"), { school: data.schoolId, role: actor.role });
    return;
  }
  if (id === "incidents") {
    panel("incidents");
    await AwnBehavior.mount($("[data-incidents-host]"), {
      school: data.schoolId,
      role: actor.role,
      initialTab: "incidents",
      canIncidents: true
    });
    return;
  }
  if (id === "finance") {
    panel("finance");
    await AwnFinance.mount($("[data-fin-host]"), { school: data.schoolId });
    return;
  }
  if (id === "academic") {
    panel("academic");
    await AwnAcademicSetup.render({schoolId:data.schoolId});
    return;
  }
  if (["employees", "students", "guardians"].includes(id)) {
    panel("people");
    const host = $("[data-people-workspace]");
    host.dataset.peopleKinds = data.modules
      .filter((m) => ["employees", "students", "guardians"].includes(m.id))
      .map((m) => m.id)
      .join(",");
    host.dataset.peopleInitial = id;
    await AwnPeople.render({schoolId:data.schoolId});
    return;
  }
  if (id === "enrollments") {
    panel("enrollments");
    await AwnEnrollments.render({schoolId:data.schoolId});
    return;
  }
  if (["family", "teaching"].includes(id)) {
    panel("links");
    $("[data-links-workspace]").dataset.linksKind = id === "family" ? "guardians" : "teaching";
    await AwnSchoolLinks.render({schoolId:data.schoolId});
    return;
  }
  if (id === "timetable") {
    panel("timetable");
    await AwnTimetable.render({schoolId:data.schoolId});
    return;
  }
  panel("workflow");
  const self = id.startsWith("own-");
  await AwnSchoolWorkflows.mount($("[data-wf-host]"), self ? id.slice(4) : id, {
    school: data.schoolId,
    role: actor.role,
    ownOnly: self,
  });
}
async function boot() {
  try {
    const selectedSchool = new URLSearchParams(location.search).get("schoolId");
    data = await AwnHttp.data("/api/workspace" + (selectedSchool ? "?schoolId=" + encodeURIComponent(selectedSchool) : ""));
    if (!data.schoolId && data.schools.length) {
      data = await AwnHttp.data("/api/workspace?schoolId=" + encodeURIComponent(data.schools[0].id));
    }
    if (data.role !== actor.role) throw new Error("تغير سياق الحساب. أعد تحميل الصفحة لعرض القسم الحالي.");
    const label = AwnRoles.definitions[actor.role].label;
    $("[data-ops-title]").textContent = "إدارة خدمات المدرسة";
    $("[data-ops-active-role]").textContent = "الدور الحالي: " + label;
    $("[data-ops-description]").textContent =
      `${data.school || "اختر مدرسة لإدارة خدماتها"} — الإعداد الأكاديمي والتسجيل وشؤون الكادر والخدمات الإدارية.`;
    const schoolSelect = $("[data-ops-school]");
    schoolSelect.innerHTML = data.schools.map(s => `<option value="${esc(s.id)}" ${s.id === data.schoolId ? "selected" : ""}>${esc(s.name)}</option>`).join("");
    schoolSelect.disabled = !data.schools.length;
    const personal = (m) =>
      m.group ? m.group === "personal" : m.id.startsWith("own-") || m.id === "profile";
    const department = data.modules.filter((m) => !personal(m)),
      self = data.modules.filter(personal);
    const navButton = (m) =>
      `<button type="button" class="admin-nav__item" data-view="${esc(m.id)}" aria-current="${m.id === "overview" ? "page" : "false"}"><span class="material-symbols-outlined" aria-hidden="true">${serviceIcon(m.id)}</span><span class="awn-nav-label">${esc(m.label)}</span></button>`;
    const navGroup = (name, modules, key) =>
      modules.length
        ? `<div class="ops-nav-group" role="group" aria-label="${name}" data-ops-group="${key}"><h2>${name}</h2>${modules.map(navButton).join("")}</div>`
        : "";
    $("[data-ops-navigation]").innerHTML =
      navButton({ id: "overview", label: "نظرة عامة" }) +
      navGroup("خدمات المدرسة", department, "department") +
      navGroup("خدماتي الشخصية", self, "personal");
    const cards = (modules) =>
      modules
        .map(
          (m) =>
            `<article class="sql-card ops-service-card"><span class="ops-service-icon material-symbols-outlined" aria-hidden="true">${serviceIcon(m.id)}</span><h3>${esc(m.label)}</h3><p>${esc(serviceDetails[m.id]?.[1] || "خدمات متاحة حسب صلاحيات حسابك")}</p><button type="button" class="awn-btn awn-btn--secondary" data-ops-open="${esc(m.id)}" aria-label="فتح ${esc(m.label)}">فتح الخدمة <span aria-hidden="true">←</span></button></article>`,
        )
        .join("");
    const overviewGroup = (title, modules, key) =>
      modules.length
        ? `<section class="ops-service-group" data-ops-overview-group="${key}"><h2>${title}</h2><div class="sql-grid">${cards(modules)}</div></section>`
        : "";
    $("[data-ops-overview]").innerHTML =
      `${overviewGroup("خدمات المدرسة", department, "department")}${overviewGroup("خدماتي الشخصية", self, "personal")}${!data.schools.length ? '<p class="awn-empty">لا توجد مدارس نشطة متاحة لهذا الحساب.</p>' : ''}`;
    $("[data-ops-status]").textContent = "";
  } catch (e) {
    $("[data-ops-status]").textContent = e.message;
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "awn-btn awn-btn--primary";
    retry.textContent = "إعادة المحاولة";
    retry.onclick = () => {
      retry.remove();
      boot();
    };
    $("[data-ops-status]").after(retry);
  }
}
$("[data-ops-school]").addEventListener("change", (event) => {
  const blockers = [window.AwnGrading, window.AwnFinance, window.AwnAcademicSetup, window.AwnPeople,
    window.AwnEnrollments, window.AwnSchoolLinks, window.AwnTimetable];
  if (blockers.some(module => module?.canLeave && !module.canLeave()) ||
      (window.AwnUnsavedDrafts && !window.AwnUnsavedDrafts.confirmLeave(document))) {
    event.target.value = data.schoolId;
    return;
  }
  blockers.forEach(module => module?.commitLeave?.());
  location.assign("/admin-operations.html?schoolId=" + encodeURIComponent(event.target.value));
});
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-ops-navigation] [data-view]");
  if (b) {
    e.preventDefault();
    await show(b.dataset.view);
    return;
  }
  const card = e.target.closest("[data-ops-open]");
  if (card) {
    const nav = document.querySelector(`[data-ops-navigation] [data-view="${card.dataset.opsOpen}"]`);
    if (nav) nav.click();
  }
});
await boot();
