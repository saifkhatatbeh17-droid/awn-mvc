import "./term-plan.js";
import "./grading-workspace.js";
import "./academic-setup.js";
import "./timetable.js?v=timetable-20261101";
import "./people-management.js";
import "./enrollments.js";
import "./school-links.js?v=dept-pages-1";
import "./school-workflows.js?v=hr-pages-1";
import "./session-contexts.js?v=departments-20261124";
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

const departmentDefinitions = [
  // Admissions and registration also runs the school set-up (migration 072).
  {
    key: "admissions",
    number: "القسم 2",
    title: "قسم القبول والتسجيل",
    icon: "how_to_reg",
    subtitle: "استقبال طلبات القبول وأولياء الأمور، وملفات الطلاب وروابط الأسرة، وتهيئة السنة الدراسية والصفوف والشعب وتسكين الطلاب وسياسات العلامات ونهاية السنة.",
    ids: ["admissions", "students", "guardians", "family", "academic", "timetable-setup", "enrollments", "grading-policies", "year-end"],
    sections: [
      { title: "القبول والتسجيل", ids: ["admissions", "students", "guardians", "family"] },
      { title: "تهيئة المدرسة", ids: ["academic", "timetable-setup", "enrollments", "grading-policies", "year-end"] },
    ],
  },
  {
    key: "finance",
    number: "القسم 3",
    title: "قسم المالية والرواتب",
    icon: "account_balance_wallet",
    subtitle: "إدارة مدخولات المدرسة المالية وأقساط الطلاب والرسوم والإيصالات، ومسيرات رواتب الموظفين.",
    ids: ["finance", "payroll"],
  },
  {
    key: "hr",
    number: "القسم 4",
    title: "قسم الموارد البشرية (HR)",
    icon: "badge",
    subtitle: "إدارة ملفات الموظفين والكادر، وإبرام عقود العمل والبدلات، ومراجعة الإجازات وأرصدتها.",
    ids: ["employees", "contracts", "leaves", "balances"],
  },
  {
    key: "services",
    number: "القسم 5",
    title: "قسم الخدمات المدرسية",
    icon: "directions_bus",
    subtitle: "النقل المدرسي والحافلات والمسارات ورحلات الصعود والنزول، والعيادة والملفات الصحية للطلاب.",
    ids: ["transport", "clinic"],
  },
  {
    key: "platform",
    number: "القسم 6",
    title: "إدارة المنصة والتراخيص",
    icon: "corporate_fare",
    subtitle: "المؤسسات والفروع وباقات الترخيص وحدودها وفترات سريانها.",
    ids: ["tenancy"],
  },
];

const serviceDetails = {
  academic: ["calendar_month", "تهيئة السنوات الدراسية والفصول والمراحل والصفوف والشعب وسعتها والمواد الدراسية"],
  "timetable-setup": ["schedule", "أوقات الحصص اليومية والقاعات التي يحتاجها توزيع الجدول وحضور الحصص"],
  enrollments: ["chair_alt", "تسكين الطلاب في الشعب الدراسية ونقلهم بينها ومتابعة أعداد الطلاب في كل شعبة"],
  "grading-policies": ["tune", "إعداد سياسات توزيع العلامات وأوزان التقييم للعام الدراسي وإرسالها للاعتماد"],
  "year-end": ["event_repeat", "أسس النجاح والترفيع، وقرارات نهاية السنة لكل طالب، وتسجيلهم في السنة التالية بعد اعتماد المدير"],
  admissions: ["assignment_ind", "طلبات القبول والتسجيل للطلبة الجدد ومراجعة الوثائق وقرارات القبول"],
  students: ["school", "السجلات والملفات الدراسية للطلاب المسجلين وأرقامهم المدرسية"],
  guardians: ["family_restroom", "ملفات أولياء الأمور وبيانات التواصل والمتابعة"],
  family: ["link", "ربط كل طالب بولي أمره وتحديد صلاحيات متابعة الحضور والعلامات والمالية"],
  finance: ["payments", "مدخولات المدرسة المالية، بنود الرسوم، أقساط الطلاب، سندات القبض، والخصومات والإعفاءات"],
  payroll: ["request_quote", "مسيرات رواتب الموظفين الشهرية واحتساب المستحقات والاستقطاعات واعتماد الصرف"],
  employees: ["co_present", "ملفات الموظفين والكادر وربطها بالحسابات الوظيفية في المنظومة"],
  contracts: ["description", "عقود عمل الموظفين وتحديد الراتب الأساسي والبدلات والعلاوات"],
  leaves: ["event_busy", "مراجعة طلبات الإجازات الإدارية واتخاذ قرار الاعتماد أو الرفض"],
  balances: ["event_available", "إعداد وتحديث أرصدة الإجازات السنوية والمرضية للكادر"],
  transport: ["directions_bus", "الحافلات والسائقون والمرافقون والمسارات واشتراكات الطلاب ورحلات الصعود والنزول"],
  clinic: ["medical_services", "الملفات الصحية المقيدة وزيارات العيادة وإشعار ولي الأمر"],
  tenancy: ["corporate_fare", "المؤسسات والفروع والمدارس وباقات الترخيص وحدودها"],
};

const serviceIcon = (id) => serviceDetails[id]?.[0] || "dashboard";
const deptForModule = (id) => departmentDefinitions.find((d) => d.ids.includes(id)) || null;

// The department home: what waits for action first, then today's other numbers, then the department's tools.
// Each number appears once: a waiting item is an action card, everything else is an indicator.
const numberText = (value) => Number(value || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
// Presentation only; an id the server adds later still shows with its own label.
const metricDetails = {
  "installments.overdue": ["event_busy", "أقساط تجاوزت تاريخ استحقاقها ولم تُسدَّد بالكامل.", "متابعة التحصيل"],
  "approvals.pending": ["approval", "خصومات وإعفاءات واستردادات تنتظر قرار الاعتماد.", "مراجعة الطلبات"],
  "payroll.submitted": ["request_quote", "أعدّها زميل؛ الاعتماد يحتاج شخصاً ثانياً قبل صرف الرواتب.", "مراجعة المسيرة"],
  "payroll.mine": ["hourglass_top"],
  "payments.today": ["payments"],
  "applications.waiting": ["assignment_ind", "طلبات جديدة أو قيد المراجعة تنتظر قبولاً أو رفضاً.", "مراجعة الطلبات"],
  "applications.accepted": ["how_to_reg", "طلاب قُبلوا ولم يُسكَّنوا في شعبة بعد.", "متابعة التسجيل"],
  "visitors.inside": ["person_pin_circle"],
  "students.enrolled": ["groups"],
  "sections.active": ["meeting_room"],
  "leaves.waiting": ["event_upcoming", "طلبات إجازة من الإداريين تنتظر قرارك.", "اتخاذ القرار"],
  "contracts.ending": ["history_edu", "عقود عمل فعّالة تنتهي خلال الثلاثين يوماً القادمة.", "مراجعة العقود"],
  "contracts.missing": ["person_alert", "موظفون على رأس عملهم ليس لهم عقد عمل فعّال مسجَّل.", "إضافة العقود"],
  "balances.missing": ["beach_access", "موظفون لم يُحدَّد لهم رصيد إجازات للسنة الحالية.", "تحديد الأرصدة"],
  "leaves.today": ["luggage"],
  "employees.active": ["badge"],
  "runs.today": ["route"],
  "transport.riders": ["directions_bus"],
  "vehicles.active": ["airport_shuttle"],
  "vehicles.maintenance": ["car_repair", "حافلات خارج الخدمة؛ تأكد من تغطية مساراتها قبل رحلة الغد.", "متابعة الأسطول"],
  "clinic.today": ["medical_services"],
  "clinic.week": ["monitor_heart"],
};
// A number leads somewhere only when this account has that page in its navigation.
const canOpen = (view) => Boolean(document.querySelector(`[data-ops-navigation] [data-view="${CSS.escape(view)}"]`));
function actionHtml(m) {
  const [icon = "pending_actions", hint = "", cta = "فتح"] = metricDetails[m.id] || [];
  const inner = `<span class="dept-action__icon material-symbols-outlined" aria-hidden="true">${esc(icon)}</span>
      <span class="dept-action__body">
        <span class="dept-action__count">${numberText(m.count)}</span>
        <span class="dept-action__label">${esc(m.label)}</span>
        ${hint ? `<span class="dept-action__hint">${esc(hint)}</span>` : ""}
      </span>`;
  return canOpen(m.view)
    ? `<li><button type="button" class="dept-action" data-ops-open="${esc(m.view)}">${inner}
        <span class="dept-action__cta">${esc(cta)}<span class="material-symbols-outlined" aria-hidden="true">arrow_back</span></span>
      </button></li>`
    : `<li><div class="dept-action">${inner}</div></li>`;
}
function statHtml(m) {
  const icon = (metricDetails[m.id] || [])[0] || "monitoring";
  const value = m.amount != null ? `${numberText(m.amount)} <small>د.أ</small>` : numberText(m.count);
  const note = m.amount != null ? `<span class="dept-stat__note">${numberText(m.count)} سند</span>` : "";
  const inner = `<span class="dept-stat__label"><span class="material-symbols-outlined" aria-hidden="true">${esc(icon)}</span>${esc(m.label)}</span>
      <span class="dept-stat__value${Number(m.count) === 0 && m.amount == null ? " is-zero" : ""}">${value}</span>${note}`;
  return canOpen(m.view)
    ? `<button type="button" class="dept-stat" data-ops-open="${esc(m.view)}">${inner}</button>`
    : `<div class="dept-stat">${inner}</div>`;
}
function todayHtml(metrics) {
  const waiting = metrics.filter((m) => m.todo && m.count > 0);
  const others = metrics.filter((m) => !waiting.includes(m));
  // A department with nothing that can ever wait (services) gets no "needs your action" block at all.
  const actions = !metrics.some((m) => m.todo)
    ? ""
    : `<section class="dept-actions" data-dept-todo aria-labelledby="dept-actions-title">
        <header class="dept-section-head"><h3 class="dept-section-title" id="dept-actions-title">يحتاج إجراءك${waiting.length ? `<span class="dept-section-title__count">${waiting.length}</span>` : ""}</h3><p>بنود تنتظر قرارك أو متابعتك.</p></header>
        ${
          waiting.length
            ? `<ul class="dept-actions__list">${waiting.map(actionHtml).join("")}</ul>`
            : `<p class="dept-actions__empty"><span class="material-symbols-outlined" aria-hidden="true">task_alt</span>لا يوجد ما ينتظر إجراءك الآن.</p>`
        }
      </section>`;
  const stats = others.length
    ? `<section class="dept-kpis" aria-labelledby="dept-kpis-title">
        <header class="dept-section-head"><h3 class="dept-section-title" id="dept-kpis-title">مؤشرات اليوم</h3><p>صورة سريعة عن القسم، اضغط أي رقم لفتح تفاصيله.</p></header>
        <div class="dept-stats" data-dept-stats style="--stat-cols:${others.length <= 4 ? others.length : others.length % 3 === 0 ? 3 : 4}">${others.map(statHtml).join("")}</div>
      </section>`
    : "";
  return actions + stats;
}
async function loadToday() {
  const hosts = [...document.querySelectorAll("[data-dept-today]")];
  if (!hosts.length || !data?.schoolId) return;
  let metrics = [];
  try {
    metrics = (await AwnHttp.data("/api/workspace/summary?schoolId=" + encodeURIComponent(data.schoolId)))?.metrics;
  } catch {
    metrics = null;
  }
  for (const host of hosts) {
    const mine = Array.isArray(metrics) ? metrics.filter((m) => m.department === host.dataset.deptToday) : [];
    // Numbers are a help, not a gate: without them the department's tools still work.
    if (!mine.length) {
      host.hidden = true;
      continue;
    }
    host.innerHTML = todayHtml(mine);
    badgeTools(mine);
    host.removeAttribute("aria-busy");
    const summary = host.closest(".dept-home")?.querySelector("[data-dept-summary]");
    if (summary) {
      const waiting = mine.filter((m) => m.todo && m.count > 0).length;
      summary.textContent = waiting
        ? `لديك ${waiting === 1 ? "بند واحد ينتظر" : waiting === 2 ? "بندان ينتظران" : `${waiting} بنود تنتظر`} إجراءك اليوم.`
        : mine.some((m) => m.todo)
          ? "لا يوجد ما ينتظر إجراءك اليوم. أدوات القسم جاهزة في الأسفل."
          : "مؤشرات القسم لليوم وأدواته في مكان واحد.";
    }
  }
}

// Short names for the sidebar; the page title keeps the full name.
const sidebarLabels = {
  finance: "الأقساط والمدخولات", payroll: "الرواتب ومسيرات الصرف",
  employees: "ملفات الموظفين", contracts: "العقود والبدلات", leaves: "إجازات الإدارة", balances: "أرصدة الإجازات",
  transport: "النقل والأسطول", clinic: "العيادة المدرسية",
  admissions: "طلبات القبول", students: "ملفات الطلاب", guardians: "ملفات أولياء الأمور", family: "روابط الأسرة",
  academic: "السنة والصفوف والشعب", "timetable-setup": "أوقات الحصص والقاعات", enrollments: "تسكين الطلاب",
  "grading-policies": "سياسات العلامات", "year-end": "نهاية السنة والترفيع",
};
// The sections inside a tool, shown under it in the sidebar so the whole department reads as one map.
// Each entry names the tab button the page itself uses; a section the page does not offer just opens the tool.
const toolSections = {
  finance: ["data-fin-view", [["accounts", "حسابات الطلاب", "person_search"], ["items", "بنود الرسوم", "receipt_long"], ["siblings", "خصم الإخوة", "family_restroom"], ["requests", "طلبات الاعتماد", "approval"]]],
  contracts: ["data-tab", [["contracts", "سجل عقود العمل", "description"], ["salaries", "رواتب الموظفين وبنودها", "payments"], ["components", "دليل البنود والبدلات", "list_alt"]]],
  transport: ["data-tp-tab", [["runs", "الرحلات اليومية", "schedule"], ["routes", "المسارات والمحطات", "alt_route"], ["enrollments", "اشتراكات الطلبة", "group"], ["vehicles", "أسطول الحافلات", "directions_bus"]]],
  clinic: ["data-cl-tab", [["encounters", "زيارات العيادة", "stethoscope"], ["profiles", "الملفات الصحية", "health_and_safety"]]],
};
const sectionsHtml = (id) => {
  const entry = toolSections[id];
  if (!entry) return "";
  return `<div class="ops-nav-sub" role="group" aria-label="أقسام ${esc(data?.modules.find((m) => m.id === id)?.label || "")}">${entry[1]
    .map(([key, label, icon]) => `<button type="button" class="ops-nav-subitem" data-ops-sub="${esc(id)}:${esc(key)}" aria-current="false"><span class="material-symbols-outlined" aria-hidden="true">${esc(icon)}</span><span class="awn-nav-label">${esc(label)}</span></button>`)
    .join("")}</div>`;
};
// Mark the sidebar section that matches the tab the open tool is showing.
function syncSections() {
  const entry = toolSections[activeModuleId];
  const panelEl = document.querySelector("#admin-main>[data-panel]:not([hidden])");
  let current = null;
  if (entry && panelEl) {
    const active = [...panelEl.querySelectorAll(`[${entry[0]}]`)].find((b) => b.getAttribute("aria-current") === "page" || b.getAttribute("aria-pressed") === "true" || b.classList.contains("active"));
    current = active ? activeModuleId + ":" + active.getAttribute(entry[0]) : null;
  }
  document.querySelectorAll("[data-ops-sub]").forEach((b) => {
    const on = b.dataset.opsSub === current;
    if ((b.getAttribute("aria-current") === "page") !== on) b.setAttribute("aria-current", on ? "page" : "false");
  });
}
// Waiting counts on the tools themselves, from the same numbers as the home.
function badgeTools(metrics) {
  const waiting = new Map();
  for (const m of metrics) if (m.todo && m.count > 0) waiting.set(m.view, (waiting.get(m.view) || 0) + m.count);
  for (const [view, count] of waiting) {
    const nav = document.querySelector(`[data-ops-navigation] [data-view="${CSS.escape(view)}"]`);
    if (!nav || nav.querySelector(".awn-nav-badge")) continue;
    const badge = document.createElement("span");
    badge.className = "awn-nav-badge";
    badge.textContent = count > 99 ? "99+" : String(count);
    badge.setAttribute("aria-label", count + " بانتظار إجراء");
    nav.append(badge);
  }
}

let data;
let groupedDepartments = [];
let activeDeptFilter = new URLSearchParams(location.search).get("dept") || "all";
let activeModuleId = "overview";
let singleDept = null;

function panel(key) {
  document.querySelectorAll("#admin-main>[data-panel]").forEach((p) => (p.hidden = p.dataset.panel !== key));
}

function renderSubnav() {
  const subnav = $("[data-ops-subnav]");
  if (!subnav) return;
  const activeDeptKey =
    activeModuleId !== "overview"
      ? deptForModule(activeModuleId)?.key
      : activeDeptFilter !== "all"
        ? activeDeptFilter
        : null;
  const dept = groupedDepartments.find((d) => d.key === activeDeptKey);
  // One department: the sidebar already lists every page, so a second row of the same links is noise.
  if (singleDept || !dept || !dept.modules.length) {
    subnav.hidden = true;
    subnav.innerHTML = "";
    return;
  }
  subnav.hidden = false;
  subnav.className = `ops-subnav ops-subnav--${dept.key}`;
  subnav.innerHTML = `
    <div class="ops-subnav__meta">
      ${singleDept ? "" : `<span class="ops-subnav__badge">${esc(dept.number)}</span>`}
      <strong>${esc(dept.title)}:</strong>
    </div>
    <div class="ops-subnav__pills" role="list">
      ${dept.modules
        .map(
          (m) =>
            `<button type="button" class="ops-subnav__pill ${activeModuleId === m.id ? "is-active" : ""}" data-ops-open="${esc(m.id)}">
              <span class="material-symbols-outlined" aria-hidden="true">${serviceIcon(m.id)}</span>
              <span>${esc(m.label)}</span>
            </button>`,
        )
        .join("")}
    </div>
    ${
      activeModuleId !== "overview"
        ? `<button type="button" class="ops-subnav__back" data-ops-back-overview="${esc(dept.key)}">
            <span class="material-symbols-outlined" aria-hidden="true">home</span>
            <span>الرئيسية</span>
          </button>`
        : ""
    }
  `;
}

function syncDeptTabs() {
  const effectiveDept =
    activeModuleId !== "overview" ? deptForModule(activeModuleId)?.key || activeDeptFilter : activeDeptFilter;
  document.querySelectorAll("[data-ops-dept-filter]").forEach((btn) => {
    const active = btn.dataset.opsDeptFilter === effectiveDept;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-pressed", active ? "true" : "false");
  });
}

function applyDeptFilter(deptKey) {
  activeDeptFilter = deptKey || "all";
  syncDeptTabs();
  document.querySelectorAll("[data-ops-overview-group]").forEach((sec) => {
    sec.hidden = activeDeptFilter !== "all" && sec.dataset.opsOverviewGroup !== activeDeptFilter;
  });
  renderSubnav();
}

async function show(id) {
  if (id !== "overview" && !data.modules.some((m) => m.id === id)) return;
  if (window.AwnGrading && !$('[data-panel="grading"]')?.hidden && id !== "grading-policies") {
    if (!AwnGrading.canLeave()) return;
    AwnGrading.commitLeave();
  }
  if (window.AwnUnsavedDrafts && !window.AwnUnsavedDrafts.confirmLeave(document)) return;
  activeModuleId = id;
  $("#admin-main").classList.toggle("ops-academic-active", id === "academic");
  $("#admin-main").classList.toggle("ops-records-active", ["employees","students","guardians","enrollments","family"].includes(id));
  // A department's home opens on its welcome band; the page heading stays for screen readers only.
  $("#admin-main").classList.toggle("ops-dept-home", Boolean(singleDept) && id === "overview");
  document
    .querySelectorAll("[data-ops-navigation] button")
    .forEach((b) => b.setAttribute("aria-current", b.dataset.view === id ? "page" : "false"));
  if (id === "overview") {
    panel("overview");
    const activeDept = groupedDepartments.find((d) => d.key === activeDeptFilter);
    $("[data-ops-title]").textContent = singleDept ? singleDept.title : activeDept ? activeDept.title : "أقسام إدارة المدرسة";
    syncDeptTabs();
    renderSubnav();
    return;
  }
  const currentModule = data.modules.find((m) => m.id === id);
  const currentDept = deptForModule(id);
  if (currentDept) activeDeptFilter = currentDept.key;
  if (currentModule) $("[data-ops-title]").textContent = currentModule.label;
  syncDeptTabs();
  renderSubnav();

  if (id === "grading-policies") {
    panel("grading");
    await AwnGrading.mount($("[data-gr-host]"), { school: data.schoolId, role: actor.role });
    return;
  }
  if (id === "year-end") {
    panel("year-end");
    await AwnYearEnd.mount($("[data-year-end-host]"), { school: data.schoolId, role: actor.role });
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
  if (id === "admissions") {
    panel("admissions");
    await AwnAdmissions.mountAdmissions($("[data-admissions-host]"), { school: data.schoolId, role: actor.role });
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
    await AwnTenancy.mountTenancy($("[data-tenancy-host]"), { school: data.schoolId, role: actor.role });
    return;
  }
  if (id === "finance") {
    panel("finance");
    await AwnFinance.mount($("[data-fin-host]"), { school: data.schoolId });
    return;
  }
  if (id === "timetable-setup") {
    panel("timetable-setup");
    await AwnTimetable.render({ schoolId: data.schoolId });
    return;
  }
  if (id === "academic") {
    panel("academic");
    await AwnAcademicSetup.render({ schoolId: data.schoolId });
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
    await AwnPeople.render({ schoolId: data.schoolId });
    return;
  }
  if (id === "enrollments") {
    panel("enrollments");
    await AwnEnrollments.render({ schoolId: data.schoolId });
    return;
  }
  if (id === "family") {
    panel("links");
    $("[data-links-workspace]").dataset.linksKind = "guardians";
    await AwnSchoolLinks.render({ schoolId: data.schoolId });
    return;
  }
  panel("workflow");
  await AwnSchoolWorkflows.mount($("[data-wf-host]"), id, {
    school: data.schoolId,
    role: actor.role,
    ownOnly: false,
  });
}

async function boot() {
  try {
    const params = new URLSearchParams(location.search);
    const selectedSchool = params.get("schoolId");
    data = await AwnHttp.data("/api/workspace" + (selectedSchool ? "?schoolId=" + encodeURIComponent(selectedSchool) : ""));
    if (!data.schoolId && data.schools.length) {
      data = await AwnHttp.data("/api/workspace?schoolId=" + encodeURIComponent(data.schools[0].id));
    }
    if (data.role !== actor.role) throw new Error("تغير سياق الحساب. أعد تحميل الصفحة لعرض القسم الحالي.");
    // An admin works in the school they chose: its time zone is the one screens show.
    const zone = data.schools.find((school) => school.id === data.schoolId)?.timeZoneId;
    if (zone) AwnUtils.setSchoolZone(zone);
    const label = AwnRoles.definitions[actor.role].label;
    $("[data-ops-title]").textContent = "أقسام إدارة المدرسة";
    $("[data-ops-active-role]").textContent = "الدور الحالي: " + label;
    $("[data-ops-description]").textContent =
      data.schools.find((school) => school.id === data.schoolId)?.name || "اختر المدرسة لعرض سجلاتها وخدماتها.";
    const schoolSelect = $("[data-ops-school]");
    schoolSelect.innerHTML = data.schools
      .map((s) => `<option value="${esc(s.id)}" ${s.id === data.schoolId ? "selected" : ""}>${esc(s.name)}</option>`)
      .join("");
    schoolSelect.disabled = !data.schools.length;

    const moduleById = new Map(data.modules.map((m) => [m.id, m]));
    groupedDepartments = departmentDefinitions
      .map((dept) => ({
        ...dept,
        modules: dept.ids.map((id) => moduleById.get(id)).filter(Boolean),
      }))
      .filter((dept) => dept.modules.length > 0);

    const navButton = (m) =>
      `<button type="button" class="admin-nav__item" data-view="${esc(m.id)}" data-search-aliases="${esc(m.label)}" aria-current="${m.id === "overview" ? "page" : "false"}"><span class="material-symbols-outlined" aria-hidden="true">${serviceIcon(m.id)}</span><span class="awn-nav-label">${esc((singleDept && sidebarLabels[m.id]) || m.label)}</span></button>${singleDept ? sectionsHtml(m.id) : ""}`;
    const navLink = (href, icon, text) =>
      `<a class="admin-nav__item ops-nav-link" href="${esc(href)}"><span class="material-symbols-outlined" aria-hidden="true">${esc(icon)}</span><span class="awn-nav-label">${esc(text)}</span></a>`;
    const navGroup = (name, contentHtml, key) =>
      contentHtml
        ? `<div class="ops-nav-group" role="group" aria-label="${esc(name)}" data-ops-group="${esc(key)}"><h2>${esc(name)}</h2>${contentHtml}</div>`
        : "";

    // IT links only for an admin who works in IT (migration 070); the server sends the others back here.
    const showIt = AwnRoles.inDepartment("it");
    document.querySelector(".ops-it-shortcut")?.toggleAttribute("hidden", !showIt);
    const itLinksHtml = !showIt ? "" :
      navLink("/admin-dashboard.html", "dashboard", "نظرة عامة (IT)") +
      navLink("/admin-dashboard.html?view=users", "manage_accounts", "إدارة حسابات المنظومة");

    // One department (and no IT): the page is that department's home, without the all-departments layer.
    singleDept = groupedDepartments.length === 1 && !showIt ? groupedDepartments[0] : null;
    $("[data-ops-navigation]").innerHTML =
      navButton({ id: "overview", label: singleDept ? "الرئيسية" : "جميع أقسام المدرسة" }) +
      navGroup("قسم تقنية المعلومات (IT)", itLinksHtml, "it") +
      groupedDepartments
        .map((d) =>
          // A department with sections (admissions and school set-up) gets one sidebar group per section, as on its home.
          d.sections
            ? d.sections
                .map((section) => navGroup(section.title, section.ids.map((id) => d.modules.find((m) => m.id === id)).filter(Boolean).map(navButton).join(""), d.key))
                .join("")
            : navGroup(d.title, d.modules.map(navButton).join(""), d.key),
        )
        .join("");

    const filterTabsHtml = singleDept ? `<div data-ops-subnav hidden></div>` : `<nav class="ops-dept-tabs" aria-label="التنقل بين الأقسام الإدارية">
      <button type="button" class="ops-dept-tab is-active" data-ops-dept-filter="all" aria-pressed="true">
        <span class="material-symbols-outlined" aria-hidden="true">apps</span>
        <span>جميع الأقسام</span>
      </button>
      ${showIt ? `<a class="ops-dept-tab ops-dept-tab--it" href="/admin-dashboard.html?view=users">
        <span class="material-symbols-outlined" aria-hidden="true">manage_accounts</span>
        <span>1. تقنية المعلومات (IT)</span>
      </a>` : ""}
      ${groupedDepartments
        .map(
          (d, idx) =>
            `<button type="button" class="ops-dept-tab ops-dept-tab--${esc(d.key)}" data-ops-dept-filter="${esc(d.key)}" aria-pressed="false">
              <span class="material-symbols-outlined" aria-hidden="true">${esc(d.icon)}</span>
              <span>${idx + (showIt ? 2 : 1)}. ${esc(d.title)}</span>
            </button>`,
        )
        .join("")}
    </nav>
    <div data-ops-subnav hidden></div>`;

    const contextBar = $("[data-ops-context-bar]");
    if (contextBar) {
      contextBar.innerHTML = filterTabsHtml;
    }

    const itOverviewHtml = !showIt ? "" : `<section class="ops-service-group ops-service-group--it" data-ops-overview-group="it">
      <header class="ops-group-header">
        <div class="ops-group-header__main">
          <span class="ops-group-icon material-symbols-outlined" aria-hidden="true">manage_accounts</span>
          <div>
            <span class="ops-group-badge">القسم 1 · تقنية المعلومات (IT)</span>
            <h2>إدارة حسابات المنظومة والصلاحيات</h2>
            <p>إنشاء الحسابات وتعديلها وتفعيلها أو إيقافها للأدوار الستة المعتمدة في المنظومة.</p>
          </div>
        </div>
        <a class="awn-btn awn-btn--primary ops-it-launch" href="/admin-dashboard.html?view=users">
          <span>فتح إدارة الحسابات (IT)</span>
          <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
        </a>
      </header>
    </section>`;

    // A tool is one button: icon, name and one line on what it is for.
    const toolHtml = (m) =>
      `<button type="button" class="dept-tool" data-ops-open="${esc(m.id)}">
        <span class="dept-tool__icon material-symbols-outlined" aria-hidden="true">${serviceIcon(m.id)}</span>
        <span class="dept-tool__text"><strong>${esc(m.label)}</strong><small>${esc(serviceDetails[m.id]?.[1] || "")}</small></span>
        <span class="dept-tool__go material-symbols-outlined" aria-hidden="true">arrow_back</span>
      </button>`;
    const toolsHtml = (d) =>
      (d.sections || [{ title: null, ids: d.ids }])
        .map((section) => {
          const modules = section.ids.map((id) => d.modules.find((m) => m.id === id)).filter(Boolean);
          return modules.length
            ? `<div class="dept-tools__group">${section.title ? `<h4 class="dept-tools__title">${esc(section.title)}</h4>` : ""}<div class="dept-tools__grid">${modules.map(toolHtml).join("")}</div></div>`
            : "";
        })
        .join("");
    const skeleton = `<span class="dept-skeleton" aria-hidden="true"></span>`.repeat(3);
    const overviewGroupsHtml = groupedDepartments
      .map(
        (d) =>
          `<section class="dept-home dept-home--${esc(d.key)}" data-ops-overview-group="${esc(d.key)}" aria-label="${esc(d.title)}">
            ${singleDept ? `<header class="ph-hero dept-hero">
              <div>
                <p class="ph-eyebrow"><span class="material-symbols-outlined" aria-hidden="true">${esc(d.icon)}</span>${esc(d.title)}</p>
                <h2>أهلًا، <bdi>${esc(AwnSession.current()?.name || "")}</bdi></h2>
                <p data-dept-summary>هذه مساحة عمل قسمك لليوم.</p>
              </div>
              <span class="ph-date" data-dept-date hidden><span class="material-symbols-outlined" aria-hidden="true">calendar_today</span><span></span></span>
            </header>` : `<header class="dept-home__head">
              <span class="dept-home__icon material-symbols-outlined" aria-hidden="true">${esc(d.icon)}</span>
              <div><h2>${esc(d.title)}</h2><p>${esc(d.subtitle)}</p></div>
            </header>`}
            <div class="dept-today" data-dept-today="${esc(d.key)}" aria-busy="true" aria-live="polite"><div class="dept-stats">${skeleton}</div></div>
            <div class="dept-tools"><header class="dept-section-head"><h3 class="dept-section-title">أدوات القسم</h3><p>كل أعمال القسم في مكان واحد.</p></header>${toolsHtml(d)}</div>
          </section>`,
      )
      .join("");

    $("[data-ops-overview]").innerHTML =
      `${contextBar ? "" : filterTabsHtml}${itOverviewHtml}${overviewGroupsHtml}${!data.schools.length ? '<p class="awn-empty">لا توجد مدارس نشطة متاحة لهذا الحساب.</p>' : ""}`;
    $("[data-ops-status]").textContent = "";

    // The heading speaks for the department and its school, not for a generic admin portal.
    const schoolName = data.schools.find((school) => school.id === data.schoolId)?.name || "";
    const todayText = new Intl.DateTimeFormat("ar-JO-u-nu-latn", { weekday: "long", day: "numeric", month: "long", ...(zone ? { timeZone: zone } : {}) }).format(new Date());
    if (singleDept) {
      $("[data-ops-title]").textContent = singleDept.title;
      $("[data-ops-description]").textContent = [schoolName, todayText].filter(Boolean).join(" · ");
      document.querySelector(".ops-top-bar__badges")?.setAttribute("hidden", "");
      // A department's home opens on a plain page heading, not a card around a title.
      document.querySelector(".ops-top-bar")?.classList.add("ops-top-bar--dept");
      $("#admin-main").classList.add("ops-dept-home");
      const dateChip = document.querySelector("[data-dept-date]");
      if (dateChip) {
        dateChip.lastElementChild.textContent = [todayText, schoolName].filter(Boolean).join(" · ");
        dateChip.hidden = false;
      }
    }
    // One school: its name is in the heading; a picker with a single choice is noise.
    if (data.schools.length <= 1) document.querySelector(".ops-school-picker")?.setAttribute("hidden", "");
    loadToday();

    if (activeDeptFilter && activeDeptFilter !== "all") {
      applyDeptFilter(activeDeptFilter);
    }
    const requestedView = params.get("view");
    if (requestedView && data.modules.some((m) => m.id === requestedView)) {
      await show(requestedView);
    }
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
  const blockers = [
    window.AwnGrading,
    window.AwnFinance,
    window.AwnAcademicSetup,
    window.AwnPeople,
    window.AwnEnrollments,
    window.AwnSchoolLinks,
  ];
  if (
    blockers.some((module) => module?.canLeave && !module.canLeave()) ||
    (window.AwnUnsavedDrafts && !window.AwnUnsavedDrafts.confirmLeave(document))
  ) {
    event.target.value = data.schoolId;
    return;
  }
  blockers.forEach((module) => module?.commitLeave?.());
  const destination = new URL(location.href);
  destination.searchParams.set("schoolId", event.target.value);
  location.assign(destination.pathname + destination.search);
});

document.addEventListener("click", async (e) => {
  const deptBtn = e.target.closest("[data-ops-dept-filter]");
  if (deptBtn) {
    e.preventDefault();
    applyDeptFilter(deptBtn.dataset.opsDeptFilter);
    if (activeModuleId !== "overview") {
      await show("overview");
    } else {
      const activeDept = groupedDepartments.find((d) => d.key === activeDeptFilter);
      $("[data-ops-title]").textContent = activeDept ? activeDept.title : "أقسام إدارة المدرسة";
    }
    return;
  }
  const backBtn = e.target.closest("[data-ops-back-overview]");
  if (backBtn) {
    e.preventDefault();
    applyDeptFilter(backBtn.dataset.opsBackOverview || "all");
    await show("overview");
    return;
  }
  const b = e.target.closest("[data-ops-navigation] [data-view]");
  if (b) {
    e.preventDefault();
    if (b.dataset.view === "overview") {
      applyDeptFilter("all");
    }
    await show(b.dataset.view);
    return;
  }
  const sub = e.target.closest("[data-ops-sub]");
  if (sub) {
    e.preventDefault();
    const [tool, key] = sub.dataset.opsSub.split(":");
    if (activeModuleId !== tool) await show(tool);
    if (activeModuleId !== tool) return; // a draft guard kept the user where they were
    const attr = toolSections[tool][0];
    for (let i = 0; i < 40; i++) {
      const tab = document.querySelector(`#admin-main>[data-panel]:not([hidden]) [${attr}="${CSS.escape(key)}"]`);
      if (tab) { if (tab.getAttribute("aria-current") !== "page" && tab.getAttribute("aria-pressed") !== "true" && !tab.classList.contains("active")) tab.click(); break; }
      await new Promise((resolve) => setTimeout(resolve, 75));
    }
    syncSections();
    if (window.matchMedia("(max-width: 1023px)").matches) window.AwnSidebar?.close();
    return;
  }
  const card = e.target.closest("[data-ops-open]");
  if (card) {
    const nav = document.querySelector(`[data-ops-navigation] [data-view="${card.dataset.opsOpen}"]`);
    if (nav) nav.click();
  }
});

// Some pages open with their own heading that repeats the page title word for word; show the title once.
// Icons are ignored when comparing, and a title row that holds only an icon and that heading goes with it.
const visibleText = (el) => {
  const copy = el.cloneNode(true);
  copy.querySelectorAll(".material-symbols-outlined").forEach((icon) => icon.remove());
  return copy.textContent.replace(/s+/g, " ").trim();
};
function hideRepeatedHeading() {
  const title = $("[data-ops-title]")?.textContent.trim();
  const active = document.querySelector("#admin-main>[data-panel]:not([hidden])");
  if (!title || !active || active.dataset.panel === "overview") return;
  const marked = [...active.querySelectorAll(".ops-repeated-heading")];
  const first = [...active.querySelectorAll("h1, h2")].find((h) => marked.some((m) => m.contains(h)) || h.getClientRects().length);
  const row = first && first.parentElement !== active && visibleText(first.parentElement) === visibleText(first) ? first.parentElement : first;
  marked.forEach((m) => m !== row && m.classList.remove("ops-repeated-heading"));
  if (row) row.classList.toggle("ops-repeated-heading", visibleText(first) === title);
}
new MutationObserver(() => { hideRepeatedHeading(); syncSections(); }).observe($("#admin-main"), { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-current", "aria-pressed", "class"] });

await boot();
