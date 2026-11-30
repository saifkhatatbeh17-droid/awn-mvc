import "./term-plan.js";
import "./grading-workspace.js";
import "./academic-setup.js";
import "./timetable.js?v=timetable-20261101";
import "./people-management.js";
import "./enrollments.js";
import "./school-links.js";
import "./school-workflows.js";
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
  {
    key: "setup",
    number: "القسم 2",
    title: "قسم تهيئة المدرسة",
    icon: "domain",
    subtitle: "تهيئة السنة الدراسية والفصول والصفوف والشعب وسعتها، وتسكين الطلاب في الشعب، وإعداد سياسات العلامات.",
    ids: ["academic", "timetable-setup", "enrollments", "grading-policies", "year-end"],
  },
  {
    key: "admissions",
    number: "القسم 3",
    title: "قسم القبول والتسجيل",
    icon: "how_to_reg",
    subtitle: "استقبال طلبات القبول الجديدة، وإدارة ملفات الطلاب وأولياء أمورهم وروابط الأسرة.",
    ids: ["admissions", "students", "guardians", "family"],
  },
  {
    key: "finance",
    number: "القسم 4",
    title: "قسم المالية والرواتب",
    icon: "account_balance_wallet",
    subtitle: "إدارة مدخولات المدرسة المالية وأقساط الطلاب والرسوم والإيصالات، ومسيرات رواتب الموظفين.",
    ids: ["finance", "payroll"],
  },
  {
    key: "hr",
    number: "القسم 5",
    title: "قسم الموارد البشرية (HR)",
    icon: "badge",
    subtitle: "إدارة ملفات الموظفين والكادر، وإبرام عقود العمل والبدلات، ومراجعة الإجازات وأرصدتها.",
    ids: ["employees", "contracts", "leaves", "balances"],
  },
  {
    key: "services",
    number: "القسم 6",
    title: "قسم الخدمات المدرسية",
    icon: "directions_bus",
    subtitle: "النقل المدرسي والحافلات والمسارات ورحلات الصعود والنزول، والعيادة والملفات الصحية للطلاب.",
    ids: ["transport", "clinic"],
  },
  {
    key: "platform",
    number: "القسم 7",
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

let data;
let groupedDepartments = [];
let activeDeptFilter = new URLSearchParams(location.search).get("dept") || "all";
let activeModuleId = "overview";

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
  if (!dept || !dept.modules.length) {
    subnav.hidden = true;
    subnav.innerHTML = "";
    return;
  }
  subnav.hidden = false;
  subnav.className = `ops-subnav ops-subnav--${dept.key}`;
  subnav.innerHTML = `
    <div class="ops-subnav__meta">
      <span class="ops-subnav__badge">${esc(dept.number)}</span>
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
            <span class="material-symbols-outlined" aria-hidden="true">grid_view</span>
            <span>بطاقات القسم</span>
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
  document
    .querySelectorAll("[data-ops-navigation] button")
    .forEach((b) => b.setAttribute("aria-current", b.dataset.view === id ? "page" : "false"));
  if (id === "overview") {
    panel("overview");
    const activeDept = groupedDepartments.find((d) => d.key === activeDeptFilter);
    $("[data-ops-title]").textContent = activeDept ? activeDept.title : "أقسام إدارة المدرسة";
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
      `<button type="button" class="admin-nav__item" data-view="${esc(m.id)}" aria-current="${m.id === "overview" ? "page" : "false"}"><span class="material-symbols-outlined" aria-hidden="true">${serviceIcon(m.id)}</span><span class="awn-nav-label">${esc(m.label)}</span></button>`;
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

    $("[data-ops-navigation]").innerHTML =
      navButton({ id: "overview", label: "جميع أقسام المدرسة" }) +
      navGroup("قسم تقنية المعلومات (IT)", itLinksHtml, "it") +
      groupedDepartments.map((d) => navGroup(d.title, d.modules.map(navButton).join(""), d.key)).join("");

    const filterTabsHtml = `<nav class="ops-dept-tabs" aria-label="التنقل بين الأقسام الإدارية الخمسة">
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

    const cards = (modules, deptKey) =>
      modules
        .map(
          (m) =>
            `<article class="sql-card ops-service-card ops-service-card--${esc(deptKey)}">
              <div class="ops-service-card__top">
                <span class="ops-service-icon material-symbols-outlined" aria-hidden="true">${serviceIcon(m.id)}</span>
                <span class="ops-service-tag">خدمة مفعّلة</span>
              </div>
              <h3>${esc(m.label)}</h3>
              <p>${esc(serviceDetails[m.id]?.[1] || "خدمة ضمن صلاحيات القسم")}</p>
              <button type="button" class="awn-btn awn-btn--secondary ops-service-open-btn" data-ops-open="${esc(m.id)}" aria-label="فتح ${esc(m.label)}">
                <span>فتح الخدمة</span>
                <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
              </button>
            </article>`,
        )
        .join("");

    const overviewGroupsHtml = groupedDepartments
      .map(
        (d) =>
          `<section class="ops-service-group ops-service-group--${esc(d.key)}" data-ops-overview-group="${esc(d.key)}">
            <header class="ops-group-header">
              <div class="ops-group-header__main">
                <span class="ops-group-icon material-symbols-outlined" aria-hidden="true">${esc(d.icon)}</span>
                <div>
                  <span class="ops-group-badge">${esc(d.number)} · ${esc(d.modules.length)} خدمات</span>
                  <h2>${esc(d.title)}</h2>
                  <p>${esc(d.subtitle)}</p>
                </div>
              </div>
            </header>
            <div class="sql-grid ops-cards-grid">${cards(d.modules, d.key)}</div>
          </section>`,
      )
      .join("");

    $("[data-ops-overview]").innerHTML =
      `${contextBar ? "" : filterTabsHtml}${itOverviewHtml}${overviewGroupsHtml}${!data.schools.length ? '<p class="awn-empty">لا توجد مدارس نشطة متاحة لهذا الحساب.</p>' : ""}`;
    $("[data-ops-status]").textContent = "";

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
  const card = e.target.closest("[data-ops-open]");
  if (card) {
    const nav = document.querySelector(`[data-ops-navigation] [data-view="${card.dataset.opsOpen}"]`);
    if (nav) nav.click();
  }
});

await boot();
