import "./principal-teaching.js?v=workload-configuration";
import "./workload-configuration.js?v=1";
import "./principal-absences.js";
import "./principal-schedule.js?v=principal-schedule-compact";
import "./principal-home.js?v=principal-decisions";
import "./teacher-communication.js";
import "./teacher-leave.js";
import "./teacher-employment-profile.js?v=principal-decisions";
import "./teacher-grade-sheet.js";
import "./homework-notices.js";
import "./homeroom-marks.js";
import "./homeroom-workspace.js";
import "./grading-workspace.js";
import "./learning-workspace.js";
import "./assessment-workspace.js";
import "./finance-workspace.js?v=principal-finance-review";
import "./behavior-workspace.js?v=operations-20261102";
import "./communication-workspace.js?v=principal-messages";
import "./payroll-workspace.js?v=operations-20261102";
import "./transport-workspace.js?v=operations-20261102";
import "./session-contexts.js?v=operations-20261101";
import "./term-plan.js";
import "./school-workflows.js?v=principal-leave-review";
import "./teacher-week.js";
import "./teacher-home.js";
import "./schedule-view.js?v=teacher-week-20261104";

// SQL dashboards keep the original role shell and routes. Demo features never run here.
const user = await AwnSession.ready;
const main = document.querySelector("[data-sql-role]");
if (!main || !user || !AwnSession.requireRole(main.dataset.sqlRole))
  throw new Error("SQL_ROLE_DASHBOARD_REQUIRED");
const role = main.dataset.sqlRole,
  definition = AwnRoles.definitions[role],
  scheduleId = role === "parent" ? "view-calendar" : "view-schedule";
if (role === "principal" && !document.querySelector('link[href*="/assets/css/principal-dashboard.css"]')) {
  const stylesheet = document.createElement("link");
  stylesheet.rel = "stylesheet";
  stylesheet.href = "/assets/css/principal-dashboard.css?v=principal-composers";
  document.head.append(stylesheet);
  await new Promise(resolve => {
    stylesheet.addEventListener("load", resolve, { once: true });
    stylesheet.addEventListener("error", resolve, { once: true });
  });
}
const esc = (value) => AwnUtils.escapeHtml(String(value ?? ""));
const descriptors = new Map(definition.navigation.map((item) => [item.id, item]));
if (role === "principal") {
  descriptors.delete("view-reports");
  descriptors.delete("view-incidents");
  descriptors.delete("view-about");
  descriptors.set("view-teachers",{...descriptors.get("view-teachers"),label:"المعلمون والأنصبة"});
  for (const [id, label] of [["view-school-attendance", "حضور الطلبة"], ["view-approvals", "طلبات إجازة الموظفين"], ["view-circulars", "التعاميم والفعاليات"]]) {
    descriptors.set(id, { ...descriptors.get(id), label });
  }
  descriptors.set("view-communication", {id:"view-communication", label:"المراسلات وأولياء الأمور", icon:"forum"});
}
if(role==="parent")descriptors.set("view-homework-notices",{id:"view-homework-notices",label:"إشعارات الواجبات",icon:"notifications_active"});
if(role==="principal")descriptors.set("view-homeroom",{id:"view-homeroom",label:"إسناد مربي الصف",icon:"school"});
if(["teacher","supervisor","student"].includes(role))descriptors.set("view-assessment",{id:"view-assessment",label:role==="student"?"الاختبارات": "بنك الأسئلة والاختبارات",icon:"quiz"});
if(["teacher","student"].includes(role)){descriptors.set("view-assignments",{id:"view-assignments",label:role==="teacher"?"الواجبات والتصحيح":"الواجبات والتسليم",icon:"assignment"});if(role==="student")descriptors.set("view-resources",{id:"view-resources",label:"المصادر التعليمية",icon:"library_books"});}
if(["principal","teacher","supervisor","student","parent"].includes(role))descriptors.set("view-grades",{id:"view-grades",label:role==="principal"?"اعتماد العلامات ونشرها":role==="supervisor"?"تدقيق سجلات العلامات":"العلامات والنتائج",icon:"grade"});
if(role==="principal")descriptors.delete("view-finance");
if (!descriptors.has(scheduleId))
  descriptors.set(scheduleId, { id: scheduleId, label: "الجدول الدراسي", icon: "calendar_month" });

if (role === "principal")
  descriptors.set("view-attendance-history", {
    id: "view-attendance-history",
    label: "سجل متابعة الحضور",
    icon: "history",
  });
if (role === "principal")
  descriptors.set("view-supervision-access", {
    id: "view-supervision-access",
    label: "نطاقات الإشراف",
    icon: "manage_accounts",
  });
if (role === "teacher") descriptors.delete("view-leave-balances");
if (role === "principal") descriptors.delete("view-staff-attendance");
if (role === "principal")
  descriptors.set("view-plans", { id: "view-plans", label: "الخطط الدراسية", icon: "menu_book" });
if (role === "principal")
  descriptors.set("view-visits", { id: "view-visits", label: "الزيارات والتقييمات", icon: "fact_check" });
if(["principal","supervisor"].includes(role)){
 descriptors.set("view-my-leaves",{id:"view-my-leaves",label:"طلباتي الشخصية",icon:"event_available"});
 descriptors.set("view-my-balances",{id:"view-my-balances",label:"رصيد إجازاتي",icon:"event_available"});
}
if (role === "principal") {
  descriptors.set("view-my-profile", {id:"view-my-profile", label:"ملفي الوظيفي", icon:"badge"});
  descriptors.delete("view-my-balances");
}
if(["principal","teacher"].includes(role) && !descriptors.has("view-appointments")){
 descriptors.set("view-appointments",{id:"view-appointments",label:"الساعات المكتبية والمواعيد",icon:"event_available"});
}
if(role==="teacher"){
  for(const [id,label] of [["view-circulars","التعاميم والفعاليات"],["view-appointments","لقاءات أولياء الأمور"],["view-supervision","تقييمي الإشرافي"]])if(descriptors.has(id))descriptors.set(id,{...descriptors.get(id),label});
}
let view = "",
  generation = 0,
  children = [],
  selectedChild = "",
  childOffset = 0;
const panel = (id) => document.getElementById(id);
const principalWorkspaces = role === "principal" ? [
  { label: "الجدول الدراسي", description: "جدول الحصص المدرسية وإسناد المعلمين البدلاء.", links: [
    ["view-schedule", "جدول المدرسة", "calendar_month"], ["view-cover-classes", "حصص الإشغال", "event_repeat"],
  ] },
  { label: "حضور الطلبة", description: "تابع غياب الطلبة حسب الصف والشعبة وراجع الكشوف السابقة.", links: [
    ["view-school-attendance", "كشف الغياب", "groups"], ["view-attendance-history", "سجل الحضور", "history"],
  ] },
  { label: "ملفي الوظيفي", description: "بيانات عقدك وراتبك وإجازاتك الشخصية.", links: [
    ["view-my-profile", "العقد والراتب والرصيد", "badge"], ["view-my-leaves", "طلباتي الشخصية", "event_available"],
  ] },
] : [];
const workspaceByRoute = new Map(principalWorkspaces.flatMap(workspace => workspace.links.map(([id]) => [id, workspace])));
const principalDescriptions = {
  "view-dashboard": "ملخص المدرسة والقرارات التي تحتاج إلى متابعة.",
  "view-grade-approvals": "راجع كشوف العلامات بعد تدقيق المشرف وتابع النشر.",
  "view-grades": "راجع كشوف العلامات بعد تدقيق المشرف وتابع النشر.",
  "view-homeroom": "راجع تكليف مربي الصف لكل شعبة.",
  "view-incidents": "راجع الوقائع المدرسية وتابع الإجراءات المسجلة.",
  "view-plans": "راجع الخطط اليومية والفصلية المرسلة من المعلمين.",
  "view-visits": "اطّلع على الزيارات والتقييمات وملاحظات التحسين.",
  "view-supervision-access": "راجع نطاق الإشراف المسند لكل مشرف.",
  "view-teachers": "تابع تخصص المعلم، وحدد الشعب ونصابه الأسبوعي لكل شعبة.",
  "view-staff-attendance": "راجع دوام الموظفين وحالاتهم المسجلة حسب التاريخ.",
  "view-approvals": "راجع طلبات الموظفين واتخذ القرار من داخل الطلب.",
  "view-communication": "تابع المحادثات المدرسية والمراسلات مع أولياء الأمور.",
  "view-circulars": "انشر التعاميم والفعاليات وتابع تأكيدات الاستلام.",
  "view-appointments": "اطّلع على المواعيد ولقاءات أولياء الأمور مع المعلمين.",
  "view-finance": "راجع المعاملات المالية المعروضة للاعتماد.",
  "view-about": "معلومات عن مساحة المدرسة وخدماتها.",
};
const workspaceNavigation = document.createElement("nav");
if (principalWorkspaces.length) {
  workspaceNavigation.className = "principal-workspace-nav";
  workspaceNavigation.hidden = true;
  main.querySelector("[data-sql-panels]").before(workspaceNavigation);
}
const card = (title, content, extra = "") =>
  `<section class="sql-card ${extra}"><h2>${esc(title)}</h2>${content}</section>`;
const button = (id, label) => `<button type="button" data-sql-go="${esc(id)}">${esc(label)}</button>`;
const kpi = (title, value) =>
  `<article class="sql-card"><span>${esc(title)}</span><strong>${esc(value)}</strong></article>`;
const pending = (
  title,
  description = "هذا القسم متاح في الواجهة، وخدمته التفصيلية قيد الربط بقاعدة البيانات.",
) =>
  card(
    title,
    `<p>${esc(description)}</p><p class="sql-muted">لن تُعرض بيانات تجريبية أو تُحفظ عمليات من هذا القسم قبل اكتمال خدمته.</p>`,
    "sql-pending",
  );

for (const [id, item] of descriptors) {
  if (!panel(id)) {
    const element = document.createElement("section");
    element.id = id;
    element.dataset.sqlPanel = "";
    element.hidden = true;
    main.querySelector("[data-sql-panels]").append(element);
  }
  const existingNav=document.querySelector(`[data-app-sidebar] [data-path="${id}"] .awn-nav-label`);
  if(existingNav)existingNav.textContent=item.label;
  panel(id).classList.add(role + "-view");
  panel(id).tabIndex = -1;
  panel(id).setAttribute("aria-label", item.label);
  if (!(role === "principal" && id === "view-grades") && !document.querySelector(`[data-app-sidebar] [data-path="${id}"]`)) {
    const link = document.createElement("a");
    link.href = "#" + id;
    link.dataset.path = id;
    link.innerHTML = `<span class="material-symbols-outlined" aria-hidden="true">${esc(item.icon)}</span><span class="awn-nav-label">${esc(item.label)}</span>`;
    document.querySelector("[data-app-sidebar] nav").append(link);
  }
}
document.querySelector("[data-sql-boot]").remove();
document.querySelectorAll("[data-app-sidebar] .awn-nav-badge").forEach((badge) => badge.remove());

// Keep existing routes and handlers; group the complete live navigation by task.
const navigationGroups = role === "teacher" ? [
  ["الرئيسية", ["view-dashboard"]],
  ["يومي الدراسي", ["view-schedule", "view-attendance", "view-students"]],
  ["التخطيط والتدريس", ["view-daily-plans", "view-lesson-plans"]],
  ["الواجبات والتقييم", ["view-assignments", "view-assessment", "view-grades"]],
  ["التواصل والمتابعة", ["view-circulars", "view-appointments", "view-supervision"]],
  ["ملفي وخدماتي", ["view-teacher-profile", "view-leave-requests"]],
  ["المساعدة والمعلومات", ["view-feedback", "view-about"]],
] : role === "principal" ? [
  ["الرئيسية", ["view-dashboard"]],
  ["اليوم الدراسي", ["view-schedule", "view-school-attendance"]],
  ["المعلمون والاعتمادات", ["view-teachers", "view-homeroom", "view-plans", "view-grade-approvals", "view-approvals"]],
  ["الإشراف التربوي", ["view-visits", "view-supervision-access"]],
  ["التواصل وأولياء الأمور", ["view-communication", "view-appointments", "view-circulars"]],
  ["حسابي", ["view-my-profile"]],
] : [
  ["الرئيسية", ["view-dashboard"]],
  [role === "parent" ? "متابعة الأبناء" : "اليوم الدراسي", ["view-children", "view-homework-notices", "view-schedule", "view-calendar", "view-attendance", "view-school-attendance", "view-staff-attendance", "view-attendance-history", "view-homeroom", "view-cover-classes", "view-cover-assignments"]],
  ["التعليم والتقييم", ["view-teachers", "view-term-plans", "view-daily-plans", "view-plans", "view-assignments", "view-resources", "view-assessment", "view-grade-approvals", "view-grades", "view-visits"]],
  ["الإدارة والمتابعة", ["view-approvals", "view-finance", "view-fees", "view-transport", "view-incidents", "view-supervision-access", "view-reports"]],
  ["التواصل والمواعيد", ["view-circulars", "view-communication", "view-appointments"]],
  ["خدماتي", ["view-my-leaves", "view-my-balances", "view-leave-requests", "view-leave-balances"]],
  ["معلومات المدرسة", ["view-about"]],
];
const sidebarNavigation = document.querySelector("[data-app-sidebar] nav");
if (sidebarNavigation) {
  if (role === "principal") {
    sidebarNavigation.querySelectorAll("[data-path]").forEach(link => {
      if (!descriptors.has(link.dataset.path)) link.remove();
    });
  }
  if (role === "principal") sidebarNavigation.querySelector('[data-path="view-reports"]')?.remove();
  if(role === "teacher") sidebarNavigation.querySelector('[data-path="view-leave-balances"]')?.remove();
  const links = new Map([...sidebarNavigation.querySelectorAll("[data-path]")].map(link => [link.dataset.path, link]));
  if (role === "principal") {
    links.delete("view-feedback");
    for (const { links: [[primary], [secondary, label]] } of principalWorkspaces) {
      links.delete(secondary);
      const link = links.get(primary);
      if (link) link.dataset.searchAliases = label + " " + descriptors.get(secondary).label;
    }
    links.get("view-my-profile").dataset.searchAliases += " رصيد إجازاتي";
    const messagesLink = links.get("view-communication");
    if (messagesLink) messagesLink.dataset.searchAliases = "الملاحظات والشكاوى التواصل مع أولياء الأمور";
  }
  const fragment = document.createDocumentFragment();
  const collapsible = role === "teacher" || role === "principal";
  if (collapsible) sidebarNavigation.classList.add("awn-teacher-nav");
  if (role === "principal") sidebarNavigation.classList.add("awn-principal-nav");
  const groupIcons = role === "principal"
    ? ["home", "calendar_month", "school", "supervisor_account", "forum", "person"]
    : ["home", "calendar_month", "menu_book", "fact_check", "forum", "badge", "help_outline"];
  for (const [index, [label, ids]] of navigationGroups.entries()) {
    const items = ids.map(id => links.get(id)).filter(Boolean);
    if (!items.length) continue;
    if (collapsible && label !== "الرئيسية") {
      const group = document.createElement("details"); group.className = "awn-teacher-group";
      if (role === "principal") group.setAttribute("name", "principal-navigation");
      group.open = false;
      const summary = document.createElement("summary");
      const icon = document.createElement("span"); icon.className = "material-symbols-outlined"; icon.setAttribute("aria-hidden", "true"); icon.textContent = groupIcons[index];
      const title = document.createElement("span"); title.textContent = label;
      const arrow = document.createElement("span"); arrow.className = "awn-group-chevron material-symbols-outlined"; arrow.setAttribute("aria-hidden", "true"); arrow.textContent = "expand_more";
      summary.append(icon, title, arrow); group.append(summary);
      const list = document.createElement("div"); list.className = "awn-teacher-group__links";
      for (const item of items) { list.append(item); links.delete(item.dataset.path); }
      group.append(list); fragment.append(group); continue;
    }
    if (label !== "الرئيسية") {
      const heading = document.createElement("h2"); heading.className = "awn-nav-group"; heading.textContent = label; fragment.append(heading);
    }
    for (const item of items) { fragment.append(item); links.delete(item.dataset.path); }
  }
  if (links.size) {
    const heading = document.createElement("h2"); heading.className = "awn-nav-group"; heading.textContent = "خدمات المدرسة"; fragment.append(heading);
    for (const item of links.values()) fragment.append(item);
  }
  sidebarNavigation.replaceChildren(fragment);
}

async function loadChildren() {
  const all = [];
  let position = 0;
  do {
    const page = await AwnHttp.data(`/api/family/children?offset=${position}&limit=200`);
    all.push(...page.records);
    position += page.records.length;
    if (!page.records.length || position >= page.total) break;
  } while (true);
  children = all;
  if (!children.some((row) => row.id === selectedChild)) selectedChild = children[0]?.id || "";
  const select = main.querySelector("[data-sql-child]");
  if (select) {
    select.disabled = !children.length;
    select.innerHTML = children.length
      ? children
          .map(
            (row) =>
              `<option value="${esc(row.id)}" ${row.id === selectedChild ? "selected" : ""}>${esc(row.name)} · ${esc(row.code)}</option>`,
          )
          .join("")
      : '<option value="">لا يوجد أبناء مرتبطون حاليًا</option>';
    main.querySelector("[data-sql-child-status]").textContent = children.length
      ? "تتغير المتابعة مع الابن المختار، وفق الصلاحيات الفعالة."
      : "لا توجد روابط فعالة؛ تُسجل من إدارة روابط الأسرة.";
  }
  return all;
}
function childCards(records) {
  return records
    .map(
      (row) =>
        `<article class="sql-card"><h3>${esc(row.name)}</h3><p class="sql-muted">${esc(row.code)} · ${esc(row.relationshipCode)}</p><div>${[
          ["canViewAttendance", "الحضور والجدول"],
          ["canViewGrades", "العلامات"],
          ["canViewFinance", "الرسوم"],
        ]
          .map(
            ([key, title]) =>
              `<span class="sql-badge ${row[key] ? "" : "sql-badge--denied"}">${title}: ${row[key] ? "مسموح" : "غير مسموح"}</span>`,
          )
          .join(
            "",
          )}</div><div class="sql-actions"><button type="button" data-sql-child-calendar="${esc(row.id)}" ${row.canViewAttendance ? "" : "disabled"}>جدول الابن / الابنة</button></div></article>`,
    )
    .join("");
}
async function overview() {
  if (role === "principal") return AwnPrincipalHome.overview(user);
  if (role === "teacher") {
    const [week, calendar] = await Promise.allSettled([
      AwnHttp.data("/api/timetable/teacher-week"),
      AwnHttp.data("/api/timetable/calendar?days=1&limit=200"),
    ]);
    return AwnTeacherHome.markup({name:user.name,week:week.status === "fulfilled" ? week.value : null,calendar:calendar.status === "fulfilled" ? calendar.value : null});
  }
  const welcome = card(
    `أهلًا، ${user.name}`,
    `<p>${esc(definition.label)} · حساب ${esc(user.username)}</p><p>كل ما تحتاجه ليومك المدرسي، في مساحة واحدة. اختر مهمة للبدء وتابع مستجداتك.</p>`,
    "sql-welcome",
  );
  let content = "",
    counts = "";
  if (role === "parent") {
    await loadChildren();
    counts =
      kpi("الأبناء المرتبطون", children.length) +
      kpi("متابعة العلامات", children.filter((c) => c.canViewGrades).length) +
      kpi("متابعة الحضور والجدول", children.filter((c) => c.canViewAttendance).length);
    content = card(
      "متابعة الأبناء",
      children.length
        ? `<div class="sql-grid">${childCards(children.slice(0, 6))}</div>${button("view-children", "عرض جميع الأبناء")}`
        : "<p>لا توجد روابط أبناء فعالة لحسابك حتى الآن. ستظهر هنا بعد اعتماد الربط من الإدارة.</p>",
    );
  } else {
    const calendar = await AwnHttp.data("/api/timetable/calendar?days=7&limit=1");
    counts = kpi("الحصص في الأيام السبعة المعروضة", calendar.total);
    if (role === "supervisor") {
      const schools = (await AwnHttp.data("/api/academic/schools")).schools;
      counts += kpi("المدارس المتاحة لحسابك", schools.length);
    }
    content = card(
      "الجدول الدراسي",
      `<p>اعرض الحصص حسب التاريخ ضمن مدرستك وصلاحياتك${role === "student" ? " وفترات تسجيلك بالشعب" : ""}.</p>${button(scheduleId, "عرض الجدول الدراسي")}`,
    );
  }
  return (
    welcome +
    `<div class="sql-kpis">${counts}</div>` +
    content +
    card(
      "خدمات المدرسة",
      `<div class="sql-actions">${definition.navigation
        .filter((n) => !["view-dashboard", "view-about", "view-feedback"].includes(n.id))
        .map((n) => button(n.id, n.label))
        .join(
          "",
        )}</div><p class="sql-muted">اختر الخدمة المطلوبة من هنا أو من القائمة الجانبية.</p>`,
    )
  );
}

async function renderSupervisorReports() {
  const [visitsResult, plansResult] = await Promise.allSettled([
    AwnHttp.data(`/api/workflows/visits?schoolId=${encodeURIComponent(user.schoolId)}&limit=50`),
    AwnHttp.data(`/api/workflows/plans?schoolId=${encodeURIComponent(user.schoolId)}&limit=50`),
  ]);
  const visitsRes = visitsResult.status === "fulfilled" ? visitsResult.value : null;
  const plansRes = plansResult.status === "fulfilled" ? plansResult.value : null;
  const visitsFailed = visitsResult.status === "rejected";
  const plansFailed = plansResult.status === "rejected";
  const visits = visitsRes?.records || [];
  const plans = plansRes?.records || [];
  const completedVisits = visits.filter((v) => v.status === "completed").length;
  const approvedPlans = plans.filter((p) => p.status === "approved").length;
  const submittedPlans = plans.filter((p) => p.status === "submitted").length;

  return (
    `<div class="sql-kpis">
      ${kpi("إجمالي الزيارات الإشرافية", visitsFailed ? "—" : visitsRes?.total ?? visits.length)}
      ${kpi("زيارات مكتملة ضمن آخر 50 سجلًا", visitsFailed ? "—" : completedVisits)}
      ${kpi("خطط معتمدة ضمن آخر 50 سجلًا", plansFailed ? "—" : approvedPlans)}
      ${kpi("خطط للمراجعة ضمن آخر 50 سجلًا", plansFailed ? "—" : submittedPlans)}
    </div>` +
    card(
      "ملخص الزيارات الإشرافية الأخيرة",
      visitsFailed
        ? '<p role="alert" class="awn-banner awn-banner--error">تعذر تحميل الزيارات. أعد المحاولة من زر تحديث البيانات.</p>'
        : visits.length
        ? `<div class="sql-grid">${visits
            .slice(0, 6)
            .map(
              (v) =>
                `<article class="sql-card"><h3>${esc(v.teacherName || "معلم")}</h3><p>${esc(String(v.scheduledAt || "").slice(0, 10))} · الحالة: <strong>${esc(v.status)}</strong></p><p class="sql-muted">${esc(v.notes || v.recommendations || "بدون ملاحظات إضافية")}</p></article>`,
            )
            .join("")}</div>${button("view-visits", "إدارة الزيارات الإشرافية")}`
        : "<p>لا توجد زيارات إشرافية مسجلة في هذه المدرسة حتى الآن.</p>",
    ) +
    card(
      "ملخص الخطط الدراسية للمعلمين",
      plansFailed
        ? '<p role="alert" class="awn-banner awn-banner--error">تعذر تحميل الخطط. أعد المحاولة من زر تحديث البيانات.</p>'
        : plans.length
        ? `<div class="sql-grid">${plans
            .slice(0, 6)
            .map(
              (p) =>
                `<article class="sql-card"><h3>${esc(p.title || "خطة دراسية")}</h3><p>${esc(p.teacherName || "")} · الحالة: <strong>${esc(p.status)}</strong></p></article>`,
            )
            .join("")}</div>${button("view-plans", "مراجعة الخطط الدراسية")}`
        : "<p>لا توجد خطط دراسية مرفوعة للمراجعة حالياً.</p>",
    )
  );
}

async function renderContent(id) {
  if (role === "principal" && id === "view-school-attendance") return '<div data-principal-absences></div>';
  if (role === "principal" && id === "view-cover-classes") return '<div data-principal-coverage></div><div class="principal-schedule ps-coverage-history" data-principal-cover-history data-wf-host></div>';
  if(role==="parent"&&id==="view-homework-notices")return '<div data-homework-notices></div>';
  if(id==="view-grades"&&role==="teacher")return '<div data-gs-host></div>';
  if((id==="view-grades"||id==="view-grade-approvals")&&role!=="parent")return '<div data-gr-host></div>';
  if((["teacher","student"].includes(role)&&id==="view-assignments")||(role==="student"&&id==="view-resources"))return `<div data-lw-host data-lw-kind="${id==="view-resources"?"resources":"assignments"}"></div>`;
  if(id==="view-assessment")return '<div data-as-host></div>';
  if(id==="view-my-leaves"||id==="view-my-balances")return `<div data-wf-host data-wf-kind="${id==="view-my-leaves"?"leaves":"balances"}" data-wf-own="true"></div>`;
  if (id === "view-dashboard") return overview();
  if (role === "parent") {
    await loadChildren();
    if (id === "view-children") {
      const records = children.slice(childOffset, childOffset + 12);
      return card(
        "الأبناء المسجلون",
        children.length
          ? `<div class="sql-grid">${childCards(records)}</div><div class="sql-pagination"><button type="button" data-sql-children-prev ${childOffset === 0 ? "disabled" : ""}>السابق</button><span>${records.length ? childOffset + 1 : 0}–${childOffset + records.length} من ${children.length}</span><button type="button" data-sql-children-next ${childOffset + records.length >= children.length ? "disabled" : ""}>التالي</button></div>`
          : "<p>لا توجد روابط فعالة متاحة لحسابك حاليًا.</p>",
      );
    }
    const current = children.find((row) => row.id === selectedChild),
      permission = {
        "view-fees": "canViewFinance",
        "view-grades": "canViewGrades",
        "view-attendance": "canViewAttendance",
      }[id];
    if (permission && !current)
      return card(descriptors.get(id).label, "<p>يلزم ربط ابن / ابنة بحسابك قبل عرض هذا القسم.</p>");
    if (permission && !current[permission])
      return card(
        descriptors.get(id).label,
        `<p>لا توجد صلاحية فعالة لهذا النوع من المتابعة للابن / الابنة ${esc(current.name)}.</p><p class="sql-muted">يمكن لمسؤول المدرسة مراجعة صلاحيات الرابط.</p>`,
        "sql-pending",
      );
  }
  if(role==="parent"&&id==="view-grades")return '<div data-gr-host></div>';
  if((role==="parent"&&id==="view-fees")||(role==="principal"&&id==="view-finance"))return '<div data-fin-host></div>';
  if (id === "view-circulars") return '<div data-circulars-host></div>';
  if (id === "view-appointments") return '<div data-appointments-host></div>';
  if (id === "view-transport") return '<div data-transport-host></div>';
  if ((role === "teacher" && id === "view-students") || (role === "principal" && id === "view-homeroom")) return '<div data-homeroom-host></div>';
  if (id === "view-incidents")
    return `<div data-behavior-host data-initial-tab="${id === "view-incidents" ? "incidents" : "ledger"}"></div>`;
  if (id === "view-teachers" && role === "principal") return '<div data-principal-teaching></div>';
  if (id === "view-reports") {
    if (role === "supervisor") return renderSupervisorReports();
  }
  if (id === "view-communication" || id === "view-feedback")
    return `<div data-messages-host data-msg-mode="${id === "view-feedback" ? "feedback" : "communication"}"></div>`;
  if(role==="teacher"&&id==="view-supervision")return '<div data-tc-supervision></div>';
  if (id === "view-teacher-profile" || (role === "principal" && id === "view-my-profile")) return '<div data-ep-host></div>';

  const operation =
    role === "teacher"
      ? {
          "view-attendance": "attendance",
          "view-leave-requests": "leaves",
          "view-lesson-plans": "plans",
          "view-daily-plans": "plans",
          "view-supervision": "visits",
          "view-leave-balances": "balances",
        }[id]
      : role === "principal"
        ? {
            "view-attendance-history": "history",
            "view-staff-attendance": "staff",
            "view-supervision-access": "scopes",
            "view-approvals": "leaves",
            "view-plans": "plans",
            "view-visits": "visits",
          }[id]
        : role === "supervisor"
          ? { "view-plans": "plans", "view-visits": "visits", "view-evaluations": "visits" }[id]
          : role === "parent" && id === "view-attendance"
            ? "attendance"
            : null;
  if (operation)
    return `<div data-wf-host data-wf-kind="${operation}" data-wf-type="${id === "view-lesson-plans" ? "term" : id === "view-daily-plans" ? "daily" : ""}"></div>${role === "parent" && id === "view-attendance" ? '<div data-behavior-host data-initial-tab="ledger" style="margin-top:1.25rem;"></div>' : ""}`;
  if (id === "view-schools" && role === "supervisor") {
    const data = await AwnHttp.data("/api/academic/schools");
    return card(
      "المدارس التابعة",
      data.schools.length
        ? `<div class="sql-grid">${data.schools.map((s) => `<article class="sql-card"><h3>${esc(s.name)}</h3><p>${esc(s.organization)}</p>${String(s.id).toLowerCase() === String(user.schoolId).toLowerCase() ? button(scheduleId, "عرض جدول المدرسة الحالية") : '<p class="sql-muted">عرض الجدول يتطلب اختيار سياق هذه المدرسة من الحساب.</p>'}</article>`).join("")}</div>`
        : "<p>لا توجد مدارس متاحة ضمن نطاق حسابك.</p>",
    );
  }
  if (id === "view-about")
    return card(
      "عن المدرسة",
      `<p>تظهر بيانات المدرسة المرتبطة بحسابك في رأس المساحة.</p><p>عون تجمع الإدارة والتعلم والمتابعة بحسب صلاحيات كل دور.</p><a class="sql-link" href="about.html">عن عون</a>`,
    );
  return pending(descriptors.get(id).label);
}
async function navigate(id, updateHash = true, nextChild = selectedChild) {
  if (role === "principal" && id === "view-about") { id = "view-dashboard"; updateHash = true; }
  if (role === "principal" && id === "view-finance") { id = "view-dashboard"; updateHash = true; }
  if (role === "principal" && id === "view-incidents") { id = "view-communication"; updateHash = true; }
  if (role === "principal" && id === "view-staff-attendance") id = "view-dashboard";
  if (role === "principal" && id === "view-reports") {
    id = "view-dashboard";
    updateHash = true;
  }
  if (role === "principal" && id === "view-my-balances") {
    id = "view-my-profile";
    updateHash = true;
  }
  if (role === "principal" && id === "view-feedback") {
    id = "view-communication";
    updateHash = true;
  }
  if (role === "teacher" && id === "view-leave-balances") { id = "view-leave-requests"; updateHash = true; }
  if (role === "teacher" && id === "view-resources") { id = "view-dashboard"; updateHash = true; }
  if (role === "teacher" && ["view-cover-assignments", "view-teaching"].includes(id)) { id = scheduleId; updateHash = true; }
  const guards = [window.AwnTeacherCommunication, window.AwnGradeSheet, window.AwnGrading, window.AwnLearning, window.AwnAssessment,
    window.AwnWorkloadConfiguration, window.AwnPrincipalTeaching, window.AwnSchoolWorkflows, window.AwnFinance, window.AwnUnsavedDrafts].filter(Boolean);
  if (view && guards.some(guard => typeof guard.canLeave === "function" && !guard.canLeave())) {
    if (location.hash !== "#" + view) history.replaceState(null, "", "#" + view);
    const select = main.querySelector("[data-sql-child]");
    if (select) select.value = selectedChild;
    return false;
  }
  if (view) guards.forEach(guard => guard.commitLeave?.());
  selectedChild = nextChild;
  const childSelect = main.querySelector("[data-sql-child]");
  if (childSelect) childSelect.value = selectedChild;
  if (!descriptors.has(id)) id = "view-dashboard";
  const movedToPage = Boolean(view && view !== id);
  const workspace = role === "principal" ? workspaceByRoute.get(id) : null;
  const movedWithinWorkspace = movedToPage && workspace && workspaceByRoute.get(view) === workspace;
  view = id;
  const token = ++generation;
  for (const element of main.querySelectorAll("[data-sql-panel]")) element.hidden = element.id !== id;
  for (const link of document.querySelectorAll("[data-app-sidebar] [data-path]")) {
    const active = link.dataset.path === (workspace?.links[0][0] || id) || (role === "principal" && id === "view-grades" && link.dataset.path === "view-grade-approvals");
    link.classList.toggle("is-active", active);
    if (active) { link.setAttribute("aria-current", "page"); const group = link.closest(".awn-teacher-group"); if (group) group.open = true; }
    else link.removeAttribute("aria-current");
  }
  if (role === "principal") workspaceNavigation.hidden = !workspace;
  if (workspace) {
    workspaceNavigation.setAttribute("aria-label", "أقسام " + workspace.label);
    workspaceNavigation.innerHTML = workspace.links.map(([route, label, icon]) =>
      `<a href="#${route}" data-sql-go="${route}" ${route === id ? 'aria-current="page"' : ""}><span class="material-symbols-outlined" aria-hidden="true">${icon}</span>${label}</a>`).join("");
  }
  main.querySelector("[data-sql-page-title]").textContent = workspace?.label || descriptors.get(id).label;
  main.querySelector("[data-sql-page-description]").textContent =
    workspace?.description || (role === "principal" ? principalDescriptions[id] : null) || definition.label + " · خدمات المدرسة المرتبطة بحسابك";
  if (role === "principal") {
    const primary = workspace?.links[0][0] || (id === "view-grades" ? "view-grade-approvals" : id);
    const group = navigationGroups.find(([, routes]) => routes.includes(primary));
    const eyebrow = main.querySelector(".sql-eyebrow");
    if (eyebrow) eyebrow.textContent = primary === "view-dashboard" ? "إدارة المدرسة" : group?.[0] || "إدارة المدرسة";
  }
  if (updateHash && location.hash !== "#" + id) {
    if (updateHash === "push") history.pushState(null, "", "#" + id);
    else history.replaceState(null, "", "#" + id);
  }
  window.AwnSidebar?.close({ restoreFocus: false });
  if (movedWithinWorkspace) {
    workspaceNavigation.querySelector('[aria-current="page"]').focus({preventScroll:true});
  } else if (movedToPage) {
    const heading = main.querySelector("[data-sql-page-title]");
    heading.tabIndex = -1; heading.focus({ preventScroll: true }); heading.scrollIntoView?.({ block: "start", behavior: "auto" });
  }
  if (id === scheduleId) {
    if (role === "principal" && movedToPage) await window.AwnScheduleView.refresh();
    if (role === "parent") {
      try {
        await loadChildren();
        if (token === generation) await window.AwnScheduleView.selectChild(selectedChild);
      } catch (error) {
        const node = main.querySelector("[data-sql-child-status]");
        node.textContent = error.message;
      }
    }
    return true;
  }
  const target = panel(id);
  target.setAttribute("aria-busy", "true");
  target.innerHTML = card("جارٍ التحميل", '<p role="status">جارٍ تحميل بيانات القسم…</p>');
  try {
    const html = await renderContent(id);
    if (token !== generation) return;
    target.innerHTML = html;
    AwnUI.enhance(target);
    const sheetHost=target.querySelector("[data-gs-host]");
    if(sheetHost)await AwnGradeSheet.mount(sheetHost,{school:user.schoolId});
    const gradingHost=target.querySelector("[data-gr-host]");
    if(gradingHost)await AwnGrading.mount(gradingHost,{school:user.schoolId,role,student:role==="parent"?selectedChild:null});
    const homeworkNotices=target.querySelector("[data-homework-notices]");
    if(homeworkNotices)await AwnHomeworkNotices.mount(homeworkNotices,{school:user.schoolId});
    const learningHost=target.querySelector("[data-lw-host]");
    if(learningHost)await AwnLearning.mount(learningHost,{school:user.schoolId,role,kind:learningHost.dataset.lwKind});
    const assessmentHost=target.querySelector("[data-as-host]");
    if(assessmentHost)await AwnAssessment.mount(assessmentHost,{school:user.schoolId,role});
    const financeHost=target.querySelector("[data-fin-host]");
    if(financeHost)await AwnFinance.mount(financeHost,{school:user.schoolId,student:role==="parent"?selectedChild:null,parent:role==="parent",approvals:role==="principal"});
    const summaryHost=target.querySelector("[data-tc-summary]");
    if(summaryHost)await AwnTeacherCommunication.mountSummary(summaryHost,{school:user.schoolId});
    const supervisionHost=target.querySelector("[data-tc-supervision]");
    if(supervisionHost)await AwnTeacherCommunication.mountSupervision(supervisionHost,{school:user.schoolId});
    const circularsHost=target.querySelector("[data-circulars-host]");
    if(circularsHost)await AwnCommunication.mountCirculars(circularsHost,{school:user.schoolId,role});
    const appointmentsHost=target.querySelector("[data-appointments-host]");
    if(appointmentsHost)await AwnCommunication.mountAppointments(appointmentsHost,{school:user.schoolId,role,student:role==="parent"?selectedChild:null});
    const messagesHost=target.querySelector("[data-messages-host]");
    if(messagesHost)await AwnCommunication.mountMessages(messagesHost,{school:user.schoolId,role,mode:messagesHost.dataset.msgMode});
    const homeroomHost=target.querySelector("[data-homeroom-host]");
    if(homeroomHost)await AwnHomeroom.mount(homeroomHost,{role});
    const behaviorHost=target.querySelector("[data-behavior-host]");
    if(behaviorHost)await AwnBehavior.mount(behaviorHost,{school:user.schoolId,role,initialTab:behaviorHost.dataset.initialTab||"ledger",student:role==="parent"?selectedChild:null});
    const transportHost=target.querySelector("[data-transport-host]");
    if(transportHost)await AwnTransport.mountTransport(transportHost,{school:user.schoolId,role});
    const employmentHost=target.querySelector("[data-ep-host]");
    if(employmentHost)await AwnEmploymentProfile.mount(employmentHost,{school:user.schoolId,name:user.name,leaveRoute:role==="principal"?"view-my-leaves":"view-leave-requests"});
    const payslipsHost=target.querySelector("[data-payslips-host]");
    if(payslipsHost)await AwnPayroll.mountMyPayslips(payslipsHost,{school:user.schoolId});
    if(target.querySelector("[data-principal-teaching]"))await AwnPrincipalTeaching.mount(target.querySelector("[data-principal-teaching]"),{school:user.schoolId});
    const contractsHost=target.querySelector("[data-contracts-host]");
    if(contractsHost)await AwnPayroll.mountContracts(contractsHost,{school:user.schoolId,role});
    const absences = target.querySelector("[data-principal-absences]");
    if (absences) await AwnPrincipalAbsences.mount(absences);
    const coverage = target.querySelector("[data-principal-coverage]");
    if (coverage) {
      const history = target.querySelector("[data-principal-cover-history]");
      await Promise.all([
        AwnPrincipalSchedule.renderCoverage(coverage, user.schoolId, () => AwnSchoolWorkflows.refreshCoverHistory(history)),
        AwnSchoolWorkflows.mount(history, "covers", {
          role, school: user.schoolId, coverHistory: true,
          onCoverCancelled: () => AwnPrincipalSchedule.render(coverage),
        }),
      ]);
      return true;
    }
    const workflow = target.querySelector("[data-wf-host]");
    if (workflow)
      await AwnSchoolWorkflows.mount(workflow, workflow.dataset.wfKind, {
        role,
        school: user.schoolId,
        child: selectedChild,
        type: workflow.dataset.wfType || null,
        ownOnly: workflow.dataset.wfOwn === "true",
      });
  } catch (error) {
    if (token !== generation) return;
    target.innerHTML = card(
      "تعذر تحميل بيانات القسم",
      `<p role="alert">${esc(error.message || "تعذر الاتصال بالخدمة.")}</p><button type="button" data-sql-retry>إعادة المحاولة</button>`,
      "sql-error",
    );
  } finally {
    if (token === generation) target.removeAttribute("aria-busy");
  }
  return true;
}
document.addEventListener("click", async (event) => {
  const navigation = event.target.closest("[data-path],[data-sql-go]");
  if (navigation) {
    const id = navigation.dataset.path || navigation.dataset.sqlGo;
    if (descriptors.has(id)) {
      event.preventDefault();
      await navigate(id, workspaceNavigation.contains(navigation) ? "push" : true);
      return;
    }
  }
  const buttonNode = event.target.closest("button");
  if (!buttonNode || !main.contains(buttonNode)) return;
  if (buttonNode.hasAttribute("data-sql-refresh") || buttonNode.hasAttribute("data-sql-retry")) {
    if (view === scheduleId) await window.AwnScheduleView.refresh();
    else await navigate(view, false);
  }
  if (buttonNode.dataset.sqlChildCalendar) {
    await navigate(scheduleId, true, buttonNode.dataset.sqlChildCalendar);
  }
  if (
    buttonNode.hasAttribute("data-sql-children-prev") ||
    buttonNode.hasAttribute("data-sql-children-next")
  ) {
    childOffset = Math.max(0, childOffset + (buttonNode.hasAttribute("data-sql-children-prev") ? -12 : 12));
    await navigate("view-children", false);
  }
});
main.querySelector("[data-sql-child]")?.addEventListener("change", async (event) => {
  await navigate(view, false, event.target.value);
});
window.addEventListener("hashchange", () => navigate(location.hash.slice(1), false));
document.documentElement.dataset.sqlDashboard = "ready";
await navigate(location.hash.slice(1) || "view-dashboard", false);
