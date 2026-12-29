import "./principal-teaching.js?v=workload-configuration";
import "./workload-configuration.js?v=1";
import "./principal-absences.js?v=absence-table";
import "./principal-schedule.js?v=principal-schedule-days-v2";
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
import "./family-transport.js?v=1";
import "./behavior-workspace.js?v=operations-20261102";
import "./principal-video-meetings.js?v=1";
import "./communication-workspace.js?v=video-meetings";
import "./payroll-workspace.js?v=operations-20261102";
import "./year-end-workspace.js";
import "./session-contexts.js?v=departments-20261124";
import "./term-plan.js";
import "./school-workflows.js?v=supervision-layout";
import "./teacher-week.js";
import "./teacher-home.js";
import "./student-week.js";
import "./schedule-view.js?v=student-week-20261229";

// SQL dashboards keep the original role shell and routes. Demo features never run here.
const user = await AwnSession.ready;
const main = document.querySelector("[data-sql-role]");
if (!main || !user || !AwnSession.requireRole(main.dataset.sqlRole))
  throw new Error("SQL_ROLE_DASHBOARD_REQUIRED");
const role = main.dataset.sqlRole,
  definition = AwnRoles.definitions[role],
  scheduleId = role === "parent" ? "view-calendar" : "view-schedule";
if (["principal", "supervisor", "parent", "student"].includes(role) && !document.querySelector('link[href*="/assets/css/principal-dashboard.css"]')) {
  const stylesheet = document.createElement("link");
  stylesheet.rel = "stylesheet";
  stylesheet.href = "/assets/css/principal-dashboard.css?v=video-meetings";
  document.head.append(stylesheet);
  await new Promise(resolve => {
    stylesheet.addEventListener("load", resolve, { once: true });
    stylesheet.addEventListener("error", resolve, { once: true });
  });
}
const esc = (value) => AwnUtils.escapeHtml(String(value ?? ""));
const statusLabel = (s) =>
  ({
    scheduled: "مجدولة",
    completed: "مكتملة",
    cancelled: "ملغاة",
    draft: "مسودة",
    submitted: "بانتظار المراجعة",
    approved: "معتمدة",
    returned: "أُعيدت للتعديل",
    published: "منشورة",
    closed: "مغلقة",
    open: "مفتوحة",
    active: "فعالة",
    pending: "قيد الانتظار",
    rejected: "مرفوضة",
    archived: "مؤرشفة",
    locked: "مقفلة",
    in_progress: "قيد التنفيذ",
    graded: "مصححة",
    announced: "معلنة",
  })[s] || s || "—";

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
if(role==="principal")descriptors.set("view-year-end",{id:"view-year-end",label:"اعتماد نهاية السنة",icon:"event_repeat"});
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
if (role === "principal" || role === "supervisor") {
  descriptors.set("view-my-profile", {id:"view-my-profile", label:"ملفي الوظيفي", icon:"badge"});
  descriptors.delete("view-my-balances");
}
if (role === "supervisor") {
  descriptors.delete("view-evaluations");
  descriptors.delete("view-about");
  descriptors.set("view-visits", { id: "view-visits", label: "الزيارات والتقييمات الإشرافية", icon: "fact_check" });
  descriptors.set("view-plans", { id: "view-plans", label: "مراجعة الخطط الدراسية", icon: "menu_book" });
  descriptors.set("view-grade-approvals", { id: "view-grade-approvals", label: "تدقيق سجلات العلامات", icon: "verified" });
  descriptors.set("view-feedback", { id: "view-feedback", label: "المراسلات والملاحظات", icon: "forum" });
}
if (role === "parent") {
  descriptors.delete("view-feedback");
  descriptors.delete("view-about");
  descriptors.set("view-children", { id: "view-children", label: "الأبناء المسجلون", icon: "family_restroom" });
  descriptors.set("view-calendar", { id: "view-calendar", label: "الجدول والتقويم المدرسي", icon: "calendar_month" });
  descriptors.set("view-attendance", { id: "view-attendance", label: "الحضور والغياب والسلوك", icon: "how_to_reg" });
  descriptors.set("view-grades", { id: "view-grades", label: "الشهادات والعلامات", icon: "grade" });
  descriptors.set("view-homework-notices", { id: "view-homework-notices", label: "إشعارات الواجبات", icon: "notifications_active" });
  descriptors.set("view-fees", { id: "view-fees", label: "الرسوم والأقساط", icon: "payments" });
  descriptors.set("view-appointments", { id: "view-appointments", label: "مواعيد المعلمين", icon: "event_available" });
  descriptors.set("view-communication", { id: "view-communication", label: "المراسلات مع المدرسة", icon: "forum" });
  descriptors.set("view-circulars", { id: "view-circulars", label: "التعاميم والفعاليات", icon: "campaign" });
}
if (role === "student") {
  descriptors.delete("view-about");
  descriptors.set("view-dashboard", { id: "view-dashboard", label: "الرئيسية", icon: "dashboard" });
  descriptors.set("view-schedule", { id: "view-schedule", label: "جدولي الدراسي", icon: "calendar_month" });
  descriptors.set("view-resources", { id: "view-resources", label: "المصادر والمكتبة الرقمية", icon: "library_books" });
  descriptors.set("view-assignments", { id: "view-assignments", label: "الواجبات والتسليم", icon: "assignment" });
  descriptors.set("view-assessment", { id: "view-assessment", label: "الاختبارات الإلكترونية", icon: "quiz" });
  descriptors.set("view-grades", { id: "view-grades", label: "علاماتي ونتائجي", icon: "grade" });
  descriptors.set("view-circulars", { id: "view-circulars", label: "التعاميم والفعاليات", icon: "campaign" });
  descriptors.set("view-feedback", { id: "view-feedback", label: "المراسلات مع المعلمين", icon: "forum" });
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
] : role === "supervisor" ? [
  { label: "ملفي الوظيفي", description: "بيانات عقدك وراتبك وإجازاتك الشخصية.", links: [
    ["view-my-profile", "العقد والراتب والرصيد", "badge"], ["view-my-leaves", "طلباتي الشخصية", "event_available"],
  ] },
] : [];
const workspaceByRoute = new Map(principalWorkspaces.flatMap(workspace => workspace.links.map(([id]) => [id, workspace])));
const principalDescriptions = {
  "view-dashboard": "ملخص المدرسة والقرارات التي تحتاج إلى متابعة.",
  "view-grade-approvals": "راجع كشوف العلامات بعد تدقيق المشرف وتابع النشر.",
  "view-year-end": "راجع قرارات ترفيع الطلاب ونهاية السنة كما أعدّها الآدمن، ثم اعتمدها أو أعدها للتعديل.",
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
const supervisorDescriptions = {
  "view-dashboard": "ملخص الزيارات الإشرافية والخطط الدراسية وكشوف العلامات ضمن نطاق إشرافك.",
  "view-visits": "جدولة الزيارات الصفية وتوثيق تقييمات المعلمين وملاحظات التحسين.",
  "view-plans": "مراجعة واعتماد الخطط اليومية والفصلية المرسلة من المعلمين.",
  "view-schools": "المدارس المسندة لنطاقك الإشرافي والاطلاع على جداولها.",
  "view-schedule": "استعراض الحصص المدرسية لتنسيق الزيارات الصفية.",
  "view-grade-approvals": "تدقيق سجلات العلامات المرفوعة من المعلمين قبل اعتماد المدير.",
  "view-assessment": "مراجعة وإثراء بنك الأسئلة والاختبارات الإلكترونية.",
  "view-reports": "مؤشرات وتقارير الأداء الإشرافي الشاملة.",
  "view-circulars": "متابعة التعاميم والفعاليات المدرسية.",
  "view-feedback": "المراسلات التربوية والملاحظات مع إدارة المدرسة والمعلمين.",
};
const parentDescriptions = {
  "view-dashboard": "ملخص متابعة الأبناء، الحضور والعلامات، الأقساط المدرسية والتواصل المباشر مع المدرسة.",
  "view-children": "الاطلاع على الأبناء المرتبطين بحسابك وصلاحيات المتابعة الفعالة لكل ابن أو ابنة.",
  "view-calendar": "استعراض الجدول الدراسي الأسبوعي والحصص اليومية للابن المختار.",
  "view-attendance": "متابعة سجل الحضور والغياب والتأخر وسجل السلوك والمواظبة للابن المختار.",
  "view-grades": "الاطلاع على الشهادات الفصلية وكشوف العلامات المعتمدة للابن المختار.",
  "view-homework-notices": "متابعة إشعارات الواجبات المنزلية والتنبيهات الأكاديمية المرسلة من المعلمين.",
  "view-fees": "استعراض المطالبات المالية والأقساط المدرسية والدفعات المسددة للابن المختار.",
  "view-appointments": "حجز ومتابعة مواعيد اللقاءات الفردية مع معلمي الأبناء.",
  "view-communication": "التراسل المباشر مع إدارة المدرسة والمعلمين بخصوص الأبناء.",
  "view-circulars": "الاطلاع على التعاميم والنشرات والفعاليات المدرسية وتأكيد استلامها.",
  "view-feedback": "التراسل المباشر مع إدارة المدرسة والمعلمين بخصوص الأبناء.",
  "view-transport": "حافلة الابن ونقاط صعوده ونزوله، ورحلات اليوم، وإشعار المدرسة بأنه لن يركب.",
  "view-about": "معلومات عن مساحة المدرسة وخدماتها.",
  "view-schedule": "استعراض الجدول الدراسي الأسبوعي والحصص اليومية للابن المختار.",
  "view-incidents": "متابعة السلوك والوقائع المسجلة.",
  "view-approvals": "طلبات وموافقات ولي الأمر.",
  "view-reports": "تقارير المتابعة الأكاديمية.",
  "view-visits": "زيارات المتابعة.",
  "view-plans": "الخطط الدراسية.",
  "view-resources": "المصادر التعليمية.",
  "view-assignments": "الواجبات المدرسية.",
  "view-assessment": "الاختبارات والتقييمات.",
  "view-schools": "المدارس المرتبطة.",
  "view-teachers": "الهيئة التدريسية.",
  "view-homeroom": "مربي الصف.",
  "view-finance": "المعاملات المالية.",
  "view-my-profile": "بيانات الحساب.",
  "view-my-leaves": "الطلبات الشخصية.",
  "view-my-balances": "الأرصدة.",
  "view-grade-approvals": "اعتماد العلامات.",
  "view-supervision-access": "نطاقات الإشراف.",
  "view-school-attendance": "حضور الطلبة.",
  "view-attendance-history": "سجل الحضور.",
  "view-cover-classes": "حصص الإشغال.",
};
const relationshipLabel = (code) =>
  ({
    father: "ولي أمر (الأب)",
    mother: "ولي أمر (الأم)",
    guardian: "ولي أمر معتمد",
    parent: "ولي أمر",
    brother: "الأخ",
    sister: "الأخت",
  })[String(code || "").toLowerCase()] || code || "ولي أمر";
const studentDescriptions = {
  "view-dashboard": "ملخص يومك الدراسي، الحصص المجدولة، الواجبات المطلوب تسليمها، الاختبارات، ونتائجك الأكاديمية.",
  "view-schedule": "استعراض جدول الحصص الأسبوعي والمواد الدراسية لشعبتك.",
  "view-resources": "تصفح المواد الإثرائية والملفات والمصادر التعليمية المرفوعة من معلميك.",
  "view-assignments": "متابعة الواجبات المنزلية المطلوبة ورفع إجاباتك وتسليماتك في الموعد المحدد.",
  "view-assessment": "تقديم الاختبارات الإلكترونية القصيرة ومراجعة محاولاتك ونتائجها.",
  "view-grades": "الاطلاع على علاماتك المعتمدة والمنشورة في جميع المباحث الدراسية.",
  "view-circulars": "متابعة التعاميم والإعلانات والأنشطة المدرسية وتأكيد الاطلاع عليها.",
  "view-feedback": "التواصل المباشر مع معلميك وإدارة المدرسة للاستفسارات الأكاديمية.",
  "view-about": "معلومات عن المدرسة.",
  "_": "",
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
  if (!((role === "principal" || role === "supervisor") && id === "view-grades") && !document.querySelector(`[data-app-sidebar] [data-path="${id}"]`)) {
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
  ["المعلمون والاعتمادات", ["view-teachers", "view-homeroom", "view-plans", "view-grade-approvals", "view-year-end", "view-approvals"]],
  ["الإشراف التربوي", ["view-visits", "view-supervision-access"]],
  ["التواصل وأولياء الأمور", ["view-communication", "view-appointments", "view-circulars"]],
  ["حسابي", ["view-my-profile"]],
] : role === "supervisor" ? [
  ["الرئيسية", ["view-dashboard"]],
  ["الإشراف الميداني والخطط", ["view-visits", "view-plans", "view-schools", "view-schedule"]],
  ["التدقيق والاختبارات", ["view-grade-approvals", "view-assessment", "view-reports"]],
  ["التواصل والتعاميم", ["view-circulars", "view-feedback"]],
  ["حسابي", ["view-my-profile"]],
] : role === "parent" ? [
  ["الرئيسية", ["view-dashboard"]],
  ["متابعة الأبناء دراسياً", ["view-children", "view-calendar", "view-attendance", "view-grades", "view-homework-notices"]],
  ["الخدمات والتواصل المدرسي", ["view-fees", "view-transport", "view-appointments", "view-communication", "view-circulars"]],
] : role === "student" ? [
  ["الرئيسية", ["view-dashboard"]],
  ["دراستي اليومية", ["view-schedule", "view-resources"]],
  ["الواجبات والاختبارات والنتائج", ["view-assignments", "view-assessment", "view-grades"]],
  ["التعاميم والتواصل", ["view-circulars", "view-feedback"]],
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
  if (["principal", "supervisor", "parent", "student"].includes(role)) {
    sidebarNavigation.querySelectorAll("[data-path]").forEach(link => {
      if (!descriptors.has(link.dataset.path)) link.remove();
    });
  }
  if (role === "principal") sidebarNavigation.querySelector('[data-path="view-reports"]')?.remove();
  if(role === "teacher") sidebarNavigation.querySelector('[data-path="view-leave-balances"]')?.remove();
  const links = new Map([...sidebarNavigation.querySelectorAll("[data-path]")].map(link => [link.dataset.path, link]));
  if (role === "principal") {
    links.delete("view-feedback");
  }
  if (["principal", "supervisor", "parent", "student"].includes(role)) {
    for (const { links: [[primary], [secondary, label]] } of principalWorkspaces) {
      links.delete(secondary);
      const link = links.get(primary);
      if (link) link.dataset.searchAliases = label + " " + descriptors.get(secondary).label;
    }
    if (links.get("view-my-profile")) links.get("view-my-profile").dataset.searchAliases += " رصيد إجازاتي";
    const messagesLink = links.get("view-communication");
    if (messagesLink) messagesLink.dataset.searchAliases = "الملاحظات والشكاوى التواصل مع أولياء الأمور";
  }
  const fragment = document.createDocumentFragment();
  const collapsible = ["teacher", "principal", "supervisor", "parent", "student"].includes(role);
  if (collapsible) sidebarNavigation.classList.add("awn-teacher-nav");
  if (["principal", "supervisor", "parent", "student"].includes(role)) sidebarNavigation.classList.add("awn-principal-nav");
  const groupIcons = role === "principal"
    ? ["home", "calendar_month", "school", "supervisor_account", "forum", "person"]
    : role === "supervisor"
      ? ["home", "fact_check", "verified", "forum", "person"]
      : role === "parent"
        ? ["home", "school", "forum"]
        : role === "student"
          ? ["home", "menu_book", "fact_check", "forum"]
          : ["home", "calendar_month", "menu_book", "fact_check", "forum", "badge", "help_outline"];
  for (const [index, [label, ids]] of navigationGroups.entries()) {
    const items = ids.map(id => links.get(id)).filter(Boolean);
    if (!items.length) continue;
    if (collapsible && label !== "الرئيسية") {
      const group = document.createElement("details"); group.className = "awn-teacher-group";
      if (["principal", "supervisor", "parent", "student"].includes(role)) group.setAttribute("name", "principal-navigation");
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
        `<article class="sql-card reh-child-card">
          <div class="reh-child-head">
            <span class="reh-child-avatar material-symbols-outlined" aria-hidden="true">person</span>
            <div>
              <h3>${esc(row.name)}</h3>
              <p class="sql-muted">${esc(row.code)} · ${esc(relationshipLabel(row.relationshipCode))}</p>
            </div>
          </div>
          <div class="reh-child-badges">${[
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
          )}</div>
          <div class="sql-actions">
            <button type="button" data-sql-child-calendar="${esc(row.id)}" ${row.canViewAttendance ? "" : "disabled"}>الجدول الدراسي</button>
            <button type="button" data-sql-child-go="view-attendance" data-sql-child-id="${esc(row.id)}" ${row.canViewAttendance ? "" : "disabled"}>الحضور والسلوك</button>
            <button type="button" data-sql-child-go="view-grades" data-sql-child-id="${esc(row.id)}" ${row.canViewGrades ? "" : "disabled"}>العلامات</button>
            <button type="button" data-sql-child-go="view-fees" data-sql-child-id="${esc(row.id)}" ${row.canViewFinance ? "" : "disabled"}>الرسوم والأقساط</button>
          </div>
        </article>`,
    )
    .join("");
}

async function renderSupervisorOverview() {
  const [visitsResult, plansResult, booksResult, schoolsResult] = await Promise.allSettled([
    AwnHttp.data(`/api/workflows/visits?schoolId=${encodeURIComponent(user.schoolId)}&limit=50`),
    AwnHttp.data(`/api/workflows/plans?schoolId=${encodeURIComponent(user.schoolId)}&limit=50`),
    AwnHttp.data(`/api/grading/${encodeURIComponent(user.schoolId)}/books`),
    AwnHttp.data("/api/academic/schools"),
  ]);
  const visits = visitsResult.status === "fulfilled" ? visitsResult.value?.records || [] : [];
  const totalVisits = visitsResult.status === "fulfilled" ? visitsResult.value?.total ?? visits.length : 0;
  const completedVisits = visits.filter((v) => v.status === "completed").length;
  const plans = plansResult.status === "fulfilled" ? plansResult.value?.records || [] : [];
  const submittedPlans = plans.filter((p) => p.status === "submitted").length;
  const approvedPlans = plans.filter((p) => p.status === "approved").length;
  const books = booksResult.status === "fulfilled" ? booksResult.value?.records || [] : [];
  const schools = schoolsResult.status === "fulfilled" ? schoolsResult.value?.schools || [] : [];

  return `<div class="role-exec-home">
    <section class="reh-hero" aria-label="بانر ترحيب المشرف التربوي">
      <div class="reh-hero__content">
        <span class="reh-hero__tag">بوابة الإشراف التربوي · جودة التعليم والتقييم</span>
        <h2>مرحبًا، ${esc(user.name)}</h2>
        <p>متابعة الزيارات الصفية وتقييمات المعلمين، مراجعة واعتماد الخطط الدراسية، وتدقيق سجلات العلامات وبنك الأسئلة ضمن نطاق إشرافك.</p>
        <div class="reh-hero__actions">
          <button type="button" class="reh-btn reh-btn--primary" data-sql-go="view-visits">
            <span class="material-symbols-outlined" aria-hidden="true">fact_check</span>
            <span>الزيارات والتقييمات الإشرافية</span>
          </button>
          <button type="button" class="reh-btn reh-btn--glass" data-sql-go="view-plans">
            <span class="material-symbols-outlined" aria-hidden="true">menu_book</span>
            <span>مراجعة الخطط الدراسية</span>
          </button>
        </div>
      </div>
      <div class="reh-hero__seal" aria-hidden="true">
        <span>عون</span>
        <small>الإشراف التربوي</small>
      </div>
    </section>

    <div class="reh-stats" aria-label="مؤشرات الإشراف التربوي">
      <article class="reh-stat">
        <span class="reh-stat__icon reh-stat__icon--teal material-symbols-outlined" aria-hidden="true">fact_check</span>
        <span class="reh-stat__label">الزيارات والتقييمات</span>
        <strong>${totalVisits}</strong>
        <small>${completedVisits} زيارة مكتملة التقييم</small>
      </article>
      <article class="reh-stat">
        <span class="reh-stat__icon reh-stat__icon--amber material-symbols-outlined" aria-hidden="true">pending_actions</span>
        <span class="reh-stat__label">خطط بانتظار المراجعة</span>
        <strong>${submittedPlans}</strong>
        <small>${approvedPlans} خطة معتمدة حتى الآن</small>
      </article>
      <article class="reh-stat">
        <span class="reh-stat__icon reh-stat__icon--blue material-symbols-outlined" aria-hidden="true">verified</span>
        <span class="reh-stat__label">دفاتر العلامات</span>
        <strong>${books.length}</strong>
        <small>سجل علامات متاح للتدقيق</small>
      </article>
      <article class="reh-stat">
        <span class="reh-stat__icon reh-stat__icon--purple material-symbols-outlined" aria-hidden="true">domain</span>
        <span class="reh-stat__label">المدارس التابعة</span>
        <strong>${schools.length}</strong>
        <small>نطاق مدرسي مفعل</small>
      </article>
    </div>

    <div class="reh-matrix" aria-label="أقسام عمل المشرف التربوي">
      <article class="reh-dept-card reh-dept-card--teal">
        <header class="reh-dept-card__head">
          <span class="reh-dept-icon material-symbols-outlined" aria-hidden="true">fact_check</span>
          <div>
            <span class="reh-dept-badge">المسار الأول · الميدان والتخطيط</span>
            <h3>الإشراف الميداني والخطط</h3>
          </div>
        </header>
        <p>جدولة الزيارات الصفية وتوثيق تقييمات المعلمين، ومراجعة الخطط اليومية والفصلية واعتمادها.</p>
        <div class="reh-service-list">
          <button type="button" class="reh-service-row" data-sql-go="view-visits">
            <span class="reh-service-row__icon material-symbols-outlined" aria-hidden="true">fact_check</span>
            <span class="reh-service-row__copy">
              <strong>الزيارات والتقييمات الإشرافية</strong>
              <small>جدولة الزيارات وتدوين التقييم والتوصيات</small>
            </span>
            <span class="reh-service-row__arrow material-symbols-outlined" aria-hidden="true">arrow_back</span>
          </button>
          <button type="button" class="reh-service-row" data-sql-go="view-plans">
            <span class="reh-service-row__icon material-symbols-outlined" aria-hidden="true">menu_book</span>
            <span class="reh-service-row__copy">
              <strong>مراجعة الخطط الدراسية</strong>
              <small>اعتماد خطط التحضير اليومية والفصلية للمعلمين</small>
            </span>
            <span class="reh-service-row__arrow material-symbols-outlined" aria-hidden="true">arrow_back</span>
          </button>
          <button type="button" class="reh-service-row" data-sql-go="view-schedule">
            <span class="reh-service-row__icon material-symbols-outlined" aria-hidden="true">calendar_month</span>
            <span class="reh-service-row__copy">
              <strong>الجدول الدراسي للمدرسة</strong>
              <small>استعراض أوقات الحصص لتنسيق الزيارات الصفية</small>
            </span>
            <span class="reh-service-row__arrow material-symbols-outlined" aria-hidden="true">arrow_back</span>
          </button>
        </div>
      </article>

      <article class="reh-dept-card reh-dept-card--blue">
        <header class="reh-dept-card__head">
          <span class="reh-dept-icon material-symbols-outlined" aria-hidden="true">verified</span>
          <div>
            <span class="reh-dept-badge">المسار الثاني · الجودة الأكاديمية</span>
            <h3>التدقيق والاختبارات والتقارير</h3>
          </div>
        </header>
        <p>تدقيق كشوف العلامات قبل اعتماد المدير، ومراجعة بنك الأسئلة والاختبارات، واستخراج التقارير.</p>
        <div class="reh-service-list">
          <button type="button" class="reh-service-row" data-sql-go="view-grade-approvals">
            <span class="reh-service-row__icon material-symbols-outlined" aria-hidden="true">verified</span>
            <span class="reh-service-row__copy">
              <strong>تدقيق سجلات العلامات</strong>
              <small>مراجعة وتدقيق رصد علامات الشعب والمباحث</small>
            </span>
            <span class="reh-service-row__arrow material-symbols-outlined" aria-hidden="true">arrow_back</span>
          </button>
          <button type="button" class="reh-service-row" data-sql-go="view-assessment">
            <span class="reh-service-row__icon material-symbols-outlined" aria-hidden="true">quiz</span>
            <span class="reh-service-row__copy">
              <strong>بنك الأسئلة والاختبارات</strong>
              <small>متابعة الأسئلة والاختبارات ومستويات المعرفة</small>
            </span>
            <span class="reh-service-row__arrow material-symbols-outlined" aria-hidden="true">arrow_back</span>
          </button>
          <button type="button" class="reh-service-row" data-sql-go="view-reports">
            <span class="reh-service-row__icon material-symbols-outlined" aria-hidden="true">analytics</span>
            <span class="reh-service-row__copy">
              <strong>تقارير الإشراف التربوي</strong>
              <small>ملخصات الإنجاز للزيارات والخطط المعتمدة</small>
            </span>
            <span class="reh-service-row__arrow material-symbols-outlined" aria-hidden="true">arrow_back</span>
          </button>
        </div>
      </article>

      <article class="reh-dept-card reh-dept-card--wine">
        <header class="reh-dept-card__head">
          <span class="reh-dept-icon material-symbols-outlined" aria-hidden="true">badge</span>
          <div>
            <span class="reh-dept-badge">المسار الثالث · التواصل وحسابي</span>
            <h3>التواصل والملف الوظيفي</h3>
          </div>
        </header>
        <p>الاطلاع على التعاميم المدرسية، المراسلات التربوية، ومتابعة ملفك الوظيفي وعقدك وإجازاتك.</p>
        <div class="reh-service-list">
          <button type="button" class="reh-service-row" data-sql-go="view-circulars">
            <span class="reh-service-row__icon material-symbols-outlined" aria-hidden="true">campaign</span>
            <span class="reh-service-row__copy">
              <strong>التعاميم المدرسية</strong>
              <small>التعاميم والنشرات الرسمية الصادرة في المدرسة</small>
            </span>
            <span class="reh-service-row__arrow material-symbols-outlined" aria-hidden="true">arrow_back</span>
          </button>
          <button type="button" class="reh-service-row" data-sql-go="view-feedback">
            <span class="reh-service-row__icon material-symbols-outlined" aria-hidden="true">forum</span>
            <span class="reh-service-row__copy">
              <strong>المراسلات والملاحظات</strong>
              <small>التواصل المباشر مع الإدارة والمعلمين</small>
            </span>
            <span class="reh-service-row__arrow material-symbols-outlined" aria-hidden="true">arrow_back</span>
          </button>
          <button type="button" class="reh-service-row" data-sql-go="view-my-profile">
            <span class="reh-service-row__icon material-symbols-outlined" aria-hidden="true">badge</span>
            <span class="reh-service-row__copy">
              <strong>ملفي الوظيفي وإجازاتي</strong>
              <small>بيانات العقد والراتب ورصيد وطلبات الإجازات</small>
            </span>
            <span class="reh-service-row__arrow material-symbols-outlined" aria-hidden="true">arrow_back</span>
          </button>
        </div>
      </article>
    </div>

    <div class="reh-recent-grid">
      <section class="sql-card">
        <h2>أحدث الزيارات الإشرافية</h2>
        ${
          visits.length
            ? visits
                .slice(0, 4)
                .map(
                  (v) =>
                    `<div class="reh-list-item">
                      <div>
                        <strong>${esc(v.teacherName || "معلم")}</strong>
                        <small>${esc(String(v.scheduledAt || "").slice(0, 10))} · ${esc(v.notes || v.recommendations || "زيارة إشرافية صفية")}</small>
                      </div>
                      <span class="reh-status-pill" data-status="${esc(v.status)}">${esc(statusLabel(v.status))}</span>
                    </div>`,
                )
                .join("")
            : '<p class="sql-muted">لا توجد زيارات إشرافية مسجلة حالياً.</p>'
        }
        <div class="sql-actions">${button("view-visits", "فتح سجل الزيارات والتقييمات ←")}</div>
      </section>

      <section class="sql-card">
        <h2>أحدث الخطط الدراسية للمعلمين</h2>
        ${
          plans.length
            ? plans
                .slice(0, 4)
                .map(
                  (p) =>
                    `<div class="reh-list-item">
                      <div>
                        <strong>${esc(p.title || "خطة دراسية")}</strong>
                        <small>${esc(p.teacherName || "")} · ${esc(p.subjectName || "")} ${p.className ? "/ " + esc(p.className) : ""}</small>
                      </div>
                      <span class="reh-status-pill" data-status="${esc(p.status)}">${esc(statusLabel(p.status))}</span>
                    </div>`,
                )
                .join("")
            : '<p class="sql-muted">لا توجد خطط دراسية مرفوعة حالياً.</p>'
        }
        <div class="sql-actions">${button("view-plans", "فتح مراجعة الخطط الدراسية ←")}</div>
      </section>
    </div>
  </div>`;
}

async function renderParentOverview() {
  await loadChildren();
  const [circularsResult, noticesResult] = await Promise.allSettled([
    AwnHttp.data(`/api/communication/${encodeURIComponent(user.schoolId)}/circulars?limit=10`),
    AwnHttp.data(`/api/integrations/${encodeURIComponent(user.schoolId)}/notifications?unreadOnly=true`),
  ]);
  const circulars = circularsResult.status === "fulfilled" ? circularsResult.value?.records || [] : [];
  const totalCirculars = circularsResult.status === "fulfilled" ? circularsResult.value?.total ?? circulars.length : 0;
  // Same rule as the homework page: a homework notification is titled "واجب جديد · <subject>".
  const notices = noticesResult.status === "fulfilled" ? (noticesResult.value?.records || []).filter((n) => String(n.title || "").startsWith("واجب جديد · ")) : [];
  const totalNotices = notices.length;
  const gradesEnabled = children.filter((c) => c.canViewGrades).length;
  const attendanceEnabled = children.filter((c) => c.canViewAttendance).length;

  return `<div class="role-exec-home">
    <section class="reh-hero" aria-label="بانر ترحيب ولي الأمر">
      <div class="reh-hero__content">
        <span class="reh-hero__tag">بوابة ولي الأمر · الشراكة الأسرية والمتابعة التربوية</span>
        <h2>مرحبًا، ${esc(user.name)}</h2>
        <p>متابعة متكاملة لأبنائك في المدرسة: الجدول الدراسي، الحضور والغياب والسلوك، الشهادات والعلامات، إشعارات الواجبات، والرسوم المدرسية والتواصل مع المعلمين.</p>
        <div class="reh-hero__actions">
          <button type="button" class="reh-btn reh-btn--primary" data-sql-go="view-children">
            <span class="material-symbols-outlined" aria-hidden="true">family_restroom</span>
            <span>الأبناء المسجلون (${children.length})</span>
          </button>
          <button type="button" class="reh-btn reh-btn--glass" data-sql-go="view-grades">
            <span class="material-symbols-outlined" aria-hidden="true">grade</span>
            <span>الشهادات والعلامات</span>
          </button>
        </div>
      </div>
      <div class="reh-hero__seal" aria-hidden="true">
        <span>عون</span>
        <small>بوابة ولي الأمر</small>
      </div>
    </section>

    <div class="reh-stats" aria-label="مؤشرات متابعة الأبناء">
      <article class="reh-stat">
        <span class="reh-stat__icon reh-stat__icon--teal material-symbols-outlined" aria-hidden="true">family_restroom</span>
        <span class="reh-stat__label">الأبناء المرتبطون</span>
        <strong>${children.length}</strong>
        <small>روابط أسرية مفعلة في المدرسة</small>
      </article>
      <article class="reh-stat">
        <span class="reh-stat__icon reh-stat__icon--blue material-symbols-outlined" aria-hidden="true">grade</span>
        <span class="reh-stat__label">متابعة العلامات</span>
        <strong>${gradesEnabled}</strong>
        <small>أبناء بصلاحية استعراض العلامات</small>
      </article>
      <article class="reh-stat">
        <span class="reh-stat__icon reh-stat__icon--amber material-symbols-outlined" aria-hidden="true">how_to_reg</span>
        <span class="reh-stat__label">متابعة الحضور والجدول</span>
        <strong>${attendanceEnabled}</strong>
        <small>أبناء بصلاحية متابعة الدوام</small>
      </article>
      <article class="reh-stat">
        <span class="reh-stat__icon reh-stat__icon--purple material-symbols-outlined" aria-hidden="true">notifications_active</span>
        <span class="reh-stat__label">التعاميم وإشعارات الواجبات</span>
        <strong>${totalCirculars + totalNotices}</strong>
        <small>${noticesResult.status === "fulfilled" ? `${totalNotices} إشعار واجب جديد` : "تعذر تحميل إشعارات الواجبات"} · ${totalCirculars} تعميم مدرسي</small>
      </article>
    </div>

    <section class="sql-card">
      <h2>أبنائي في المدرسة — الوصول السريع</h2>
      ${
        children.length
          ? `<div class="sql-grid">${childCards(children.slice(0, 6))}</div>`
          : "<p>لا توجد روابط أبناء فعالة لحسابك حتى الآن. ستظهر هنا فور اعتماد الربط من قسم القبول والتسجيل.</p>"
      }
    </section>

    <div class="reh-matrix" aria-label="أقسام بوابة ولي الأمر">
      <article class="reh-dept-card reh-dept-card--teal">
        <header class="reh-dept-card__head">
          <span class="reh-dept-icon material-symbols-outlined" aria-hidden="true">school</span>
          <div>
            <span class="reh-dept-badge">المسار الأول · المتابعة الأكاديمية</span>
            <h3>متابعة الأبناء دراسياً</h3>
          </div>
        </header>
        <p>استعراض الجدول الأسبوعي، متابعة الحضور والغياب والسلوك، والاطلاع على كشوف العلامات والشهادات.</p>
        <div class="reh-service-list">
          <button type="button" class="reh-service-row" data-sql-go="view-calendar">
            <span class="reh-service-row__icon material-symbols-outlined" aria-hidden="true">calendar_month</span>
            <span class="reh-service-row__copy">
              <strong>الجدول والتقويم المدرسي</strong>
              <small>الحصص الأسبوعية والمواد الدراسية للابن المختار</small>
            </span>
            <span class="reh-service-row__arrow material-symbols-outlined" aria-hidden="true">arrow_back</span>
          </button>
          <button type="button" class="reh-service-row" data-sql-go="view-grades">
            <span class="reh-service-row__icon material-symbols-outlined" aria-hidden="true">grade</span>
            <span class="reh-service-row__copy">
              <strong>الشهادات والعلامات</strong>
              <small>نتائج التقييمات والاختبارات المعتمدة والمنشورة</small>
            </span>
            <span class="reh-service-row__arrow material-symbols-outlined" aria-hidden="true">arrow_back</span>
          </button>
          <button type="button" class="reh-service-row" data-sql-go="view-attendance">
            <span class="reh-service-row__icon material-symbols-outlined" aria-hidden="true">how_to_reg</span>
            <span class="reh-service-row__copy">
              <strong>الحضور والغياب والسلوك</strong>
              <small>سجل المواظبة اليومية والوقائع السلوكية الإيجابية والعلاجية</small>
            </span>
            <span class="reh-service-row__arrow material-symbols-outlined" aria-hidden="true">arrow_back</span>
          </button>
        </div>
      </article>

      <article class="reh-dept-card reh-dept-card--blue">
        <header class="reh-dept-card__head">
          <span class="reh-dept-icon material-symbols-outlined" aria-hidden="true">payments</span>
          <div>
            <span class="reh-dept-badge">المسار الثاني · الواجبات والمالية</span>
            <h3>إشعارات الواجبات والأقساط</h3>
          </div>
        </header>
        <p>متابعة إشعارات الواجبات المنزلية المرسلة من المعلمين، وكشف الحساب المالي والأقساط المدرسية.</p>
        <div class="reh-service-list">
          <button type="button" class="reh-service-row" data-sql-go="view-homework-notices">
            <span class="reh-service-row__icon material-symbols-outlined" aria-hidden="true">notifications_active</span>
            <span class="reh-service-row__copy">
              <strong>إشعارات الواجبات</strong>
              <small>التنبيهات الأكاديمية ومتابعة تسليم الواجبات</small>
            </span>
            <span class="reh-service-row__arrow material-symbols-outlined" aria-hidden="true">arrow_back</span>
          </button>
          <button type="button" class="reh-service-row" data-sql-go="view-fees">
            <span class="reh-service-row__icon material-symbols-outlined" aria-hidden="true">payments</span>
            <span class="reh-service-row__copy">
              <strong>الرسوم والأقساط</strong>
              <small>المطالبات المالية والدفعات المسددة والرصيد المتبقي</small>
            </span>
            <span class="reh-service-row__arrow material-symbols-outlined" aria-hidden="true">arrow_back</span>
          </button>
          <button type="button" class="reh-service-row" data-sql-go="view-children">
            <span class="reh-service-row__icon material-symbols-outlined" aria-hidden="true">family_restroom</span>
            <span class="reh-service-row__copy">
              <strong>الأبناء المسجلون وصلاحيات الربط</strong>
              <small>استعراض بطاقات الأبناء وصلاحيات المتابعة الفعالة</small>
            </span>
            <span class="reh-service-row__arrow material-symbols-outlined" aria-hidden="true">arrow_back</span>
          </button>
        </div>
      </article>

      <article class="reh-dept-card reh-dept-card--wine">
        <header class="reh-dept-card__head">
          <span class="reh-dept-icon material-symbols-outlined" aria-hidden="true">forum</span>
          <div>
            <span class="reh-dept-badge">المسار الثالث · التواصل المدرسي</span>
            <h3>المواعيد والمراسلات والتعاميم</h3>
          </div>
        </header>
        <p>حجز مواعيد المعلمين، المراسلة المباشرة مع المدرسة، والاطلاع على التعاميم والفعاليات الرسمية.</p>
        <div class="reh-service-list">
          <button type="button" class="reh-service-row" data-sql-go="view-appointments">
            <span class="reh-service-row__icon material-symbols-outlined" aria-hidden="true">event_available</span>
            <span class="reh-service-row__copy">
              <strong>مواعيد المعلمين</strong>
              <small>حجز ومتابعة الساعات المكتبية ولقاءات أولياء الأمور</small>
            </span>
            <span class="reh-service-row__arrow material-symbols-outlined" aria-hidden="true">arrow_back</span>
          </button>
          <button type="button" class="reh-service-row" data-sql-go="view-communication">
            <span class="reh-service-row__icon material-symbols-outlined" aria-hidden="true">forum</span>
            <span class="reh-service-row__copy">
              <strong>المراسلات مع المدرسة</strong>
              <small>محادثات مباشرة مع المعلمين والإدارة المدرسية</small>
            </span>
            <span class="reh-service-row__arrow material-symbols-outlined" aria-hidden="true">arrow_back</span>
          </button>
          <button type="button" class="reh-service-row" data-sql-go="view-circulars">
            <span class="reh-service-row__icon material-symbols-outlined" aria-hidden="true">campaign</span>
            <span class="reh-service-row__copy">
              <strong>التعاميم والفعاليات</strong>
              <small>النشرات المدرسية الرسمية وتأكيد القراءة</small>
            </span>
            <span class="reh-service-row__arrow material-symbols-outlined" aria-hidden="true">arrow_back</span>
          </button>
        </div>
      </article>
    </div>
  </div>`;
}

async function renderStudentOverview() {
  const [calendarResult, assignmentsResult, examsResult, circularsResult] = await Promise.allSettled([
    AwnHttp.data("/api/timetable/calendar?days=7&limit=50"),
    AwnHttp.data(`/api/learning/${encodeURIComponent(user.schoolId)}/assignments?limit=20`),
    AwnHttp.data(`/api/assessment/${encodeURIComponent(user.schoolId)}/exams?limit=20`),
    AwnHttp.data(`/api/communication/${encodeURIComponent(user.schoolId)}/circulars?limit=10`),
  ]);
  const totalSessions = calendarResult.status === "fulfilled" ? calendarResult.value?.total ?? (calendarResult.value?.records || []).length : 0;
  const assignments = assignmentsResult.status === "fulfilled" ? assignmentsResult.value?.records || [] : [];
  const totalAssignments = assignmentsResult.status === "fulfilled" ? assignmentsResult.value?.total ?? assignments.length : 0;
  const exams = examsResult.status === "fulfilled" ? examsResult.value?.records || [] : [];
  const totalExams = examsResult.status === "fulfilled" ? examsResult.value?.total ?? exams.length : 0;
  const circulars = circularsResult.status === "fulfilled" ? circularsResult.value?.records || [] : [];
  const totalCirculars = circularsResult.status === "fulfilled" ? circularsResult.value?.total ?? circulars.length : 0;

  return `<div class="role-exec-home">
    <section class="reh-hero" aria-label="بانر ترحيب الطالب">
      <div class="reh-hero__content">
        <span class="reh-hero__tag">بوابة الطالب · مساحتك التعليمية الرقمية</span>
        <h2>مرحبًا، ${esc(user.name)}</h2>
        <p>تابع جدول حصصك الأسبوعي، سلّم واجباتك المنزلية في موعدها، قدّم اختباراتك الإلكترونية، واطّلع على علاماتك ومصادرك التعليمية في مكان واحد.</p>
        <div class="reh-hero__actions">
          <button type="button" class="reh-btn reh-btn--primary" data-sql-go="view-assignments">
            <span class="material-symbols-outlined" aria-hidden="true">assignment</span>
            <span>الواجبات والتسليم (${totalAssignments})</span>
          </button>
          <button type="button" class="reh-btn reh-btn--glass" data-sql-go="view-schedule">
            <span class="material-symbols-outlined" aria-hidden="true">calendar_month</span>
            <span>جدولي الدراسي</span>
          </button>
        </div>
      </div>
      <div class="reh-hero__seal" aria-hidden="true">
        <span>عون</span>
        <small>بوابة الطالب</small>
      </div>
    </section>

    <div class="reh-stats" aria-label="مؤشرات الطالب الأكاديمية">
      <article class="reh-stat">
        <span class="reh-stat__icon reh-stat__icon--teal material-symbols-outlined" aria-hidden="true">calendar_month</span>
        <span class="reh-stat__label">الحصص الأسبوعية</span>
        <strong>${totalSessions}</strong>
        <small>حصة مجدولة خلال 7 أيام</small>
      </article>
      <article class="reh-stat">
        <span class="reh-stat__icon reh-stat__icon--amber material-symbols-outlined" aria-hidden="true">assignment</span>
        <span class="reh-stat__label">الواجبات الدراسية</span>
        <strong>${totalAssignments}</strong>
        <small>واجب منشور لشعبتك</small>
      </article>
      <article class="reh-stat">
        <span class="reh-stat__icon reh-stat__icon--blue material-symbols-outlined" aria-hidden="true">quiz</span>
        <span class="reh-stat__label">الاختبارات الإلكترونية</span>
        <strong>${totalExams}</strong>
        <small>اختبار متاح للتقديم أو المراجعة</small>
      </article>
      <article class="reh-stat">
        <span class="reh-stat__icon reh-stat__icon--purple material-symbols-outlined" aria-hidden="true">campaign</span>
        <span class="reh-stat__label">التعاميم والأنشطة</span>
        <strong>${totalCirculars}</strong>
        <small>إعلان وتعميم مدرسي</small>
      </article>
    </div>

    <div class="reh-matrix" aria-label="أقسام بوابة الطالب">
      <article class="reh-dept-card reh-dept-card--teal">
        <header class="reh-dept-card__head">
          <span class="reh-dept-icon material-symbols-outlined" aria-hidden="true">menu_book</span>
          <div>
            <span class="reh-dept-badge">المسار الأول · اليوم الدراسي</span>
            <h3>دراستي اليومية والمصادر</h3>
          </div>
        </header>
        <p>تعرّف على حصصك اليومية والأسبوعية، وتصفح المواد الإثرائية والملفات التعليمية المرفوعة من معلميك.</p>
        <div class="reh-service-list">
          <button type="button" class="reh-service-row" data-sql-go="view-schedule">
            <span class="reh-service-row__icon material-symbols-outlined" aria-hidden="true">calendar_month</span>
            <span class="reh-service-row__copy">
              <strong>جدولي الدراسي</strong>
              <small>أوقات الحصص والمباحث الدراسية الأسبوعية</small>
            </span>
            <span class="reh-service-row__arrow material-symbols-outlined" aria-hidden="true">arrow_back</span>
          </button>
          <button type="button" class="reh-service-row" data-sql-go="view-resources">
            <span class="reh-service-row__icon material-symbols-outlined" aria-hidden="true">library_books</span>
            <span class="reh-service-row__copy">
              <strong>المصادر والمكتبة الرقمية</strong>
              <small>الملخصات وأوراق العمل والمواد المساندة</small>
            </span>
            <span class="reh-service-row__arrow material-symbols-outlined" aria-hidden="true">arrow_back</span>
          </button>
        </div>
      </article>

      <article class="reh-dept-card reh-dept-card--blue">
        <header class="reh-dept-card__head">
          <span class="reh-dept-icon material-symbols-outlined" aria-hidden="true">fact_check</span>
          <div>
            <span class="reh-dept-badge">المسار الثاني · التقييم والأداء</span>
            <h3>الواجبات والاختبارات والنتائج</h3>
          </div>
        </header>
        <p>سلّم واجباتك المنزلية، قدّم اختباراتك الإلكترونية، وتابع علاماتك المعتمدة في جميع المباحث.</p>
        <div class="reh-service-list">
          <button type="button" class="reh-service-row" data-sql-go="view-assignments">
            <span class="reh-service-row__icon material-symbols-outlined" aria-hidden="true">assignment</span>
            <span class="reh-service-row__copy">
              <strong>الواجبات والتسليم</strong>
              <small>استعراض الواجبات المطلوبة ورفع إجاباتك</small>
            </span>
            <span class="reh-service-row__arrow material-symbols-outlined" aria-hidden="true">arrow_back</span>
          </button>
          <button type="button" class="reh-service-row" data-sql-go="view-assessment">
            <span class="reh-service-row__icon material-symbols-outlined" aria-hidden="true">quiz</span>
            <span class="reh-service-row__copy">
              <strong>الاختبارات الإلكترونية</strong>
              <small>تقديم الاختبارات القصيرة ومراجعة المحاولات</small>
            </span>
            <span class="reh-service-row__arrow material-symbols-outlined" aria-hidden="true">arrow_back</span>
          </button>
          <button type="button" class="reh-service-row" data-sql-go="view-grades">
            <span class="reh-service-row__icon material-symbols-outlined" aria-hidden="true">grade</span>
            <span class="reh-service-row__copy">
              <strong>علاماتي ونتائجي</strong>
              <small>كشف العلامات المعتمدة والمنشورة لكل مادة</small>
            </span>
            <span class="reh-service-row__arrow material-symbols-outlined" aria-hidden="true">arrow_back</span>
          </button>
        </div>
      </article>

      <article class="reh-dept-card reh-dept-card--wine">
        <header class="reh-dept-card__head">
          <span class="reh-dept-icon material-symbols-outlined" aria-hidden="true">forum</span>
          <div>
            <span class="reh-dept-badge">المسار الثالث · مجتمع المدرسة</span>
            <h3>التعاميم والتواصل الأكاديمي</h3>
          </div>
        </header>
        <p>تابع آخر التعاميم والفعاليات المدرسية، وتواصل مع معلميك للاستفسارات الأكاديمية.</p>
        <div class="reh-service-list">
          <button type="button" class="reh-service-row" data-sql-go="view-circulars">
            <span class="reh-service-row__icon material-symbols-outlined" aria-hidden="true">campaign</span>
            <span class="reh-service-row__copy">
              <strong>التعاميم والفعاليات</strong>
              <small>الإعلانات والنشرات المدرسية الموجهة للطلبة</small>
            </span>
            <span class="reh-service-row__arrow material-symbols-outlined" aria-hidden="true">arrow_back</span>
          </button>
          <button type="button" class="reh-service-row" data-sql-go="view-feedback">
            <span class="reh-service-row__icon material-symbols-outlined" aria-hidden="true">forum</span>
            <span class="reh-service-row__copy">
              <strong>المراسلات مع المعلمين</strong>
              <small>إرسال الاستفسارات والملاحظات الأكاديمية</small>
            </span>
            <span class="reh-service-row__arrow material-symbols-outlined" aria-hidden="true">arrow_back</span>
          </button>
        </div>
      </article>
    </div>

    <div class="reh-recent-grid">
      <section class="sql-card">
        <h2>أحدث الواجبات الدراسية</h2>
        ${
          assignments.length
            ? assignments
                .slice(0, 4)
                .map(
                  (a) =>
                    `<div class="reh-list-item">
                      <div>
                        <strong>${esc(a.title || "واجب دراسي")}</strong>
                        <small>موعد التسليم: ${esc(String(a.dueAt || "").slice(0, 10) || "مفتوح")} · الدرجة العظمى: ${esc(a.maxScore ?? 10)}</small>
                      </div>
                      <span class="reh-status-pill" data-status="${esc(a.status || "published")}">${esc(statusLabel(a.status || "published"))}</span>
                    </div>`,
                )
                .join("")
            : '<p class="sql-muted">لا توجد واجبات مطلوبة حالياً.</p>'
        }
        <div class="sql-actions">${button("view-assignments", "فتح الواجبات والتسليم ←")}</div>
      </section>

      <section class="sql-card">
        <h2>أحدث الاختبارات الإلكترونية</h2>
        ${
          exams.length
            ? exams
                .slice(0, 4)
                .map(
                  (e) =>
                    `<div class="reh-list-item">
                      <div>
                        <strong>${esc(e.title || "اختبار إلكتروني")}</strong>
                        <small>المدة: ${esc(e.durationMinutes ?? 30)} دقيقة · الدرجة: ${esc(e.totalMarks ?? 20)}</small>
                      </div>
                      <span class="reh-status-pill" data-status="${esc(e.status || "published")}">${esc(statusLabel(e.status || "published"))}</span>
                    </div>`,
                )
                .join("")
            : '<p class="sql-muted">لا توجد اختبارات إلكترونية منشورة حالياً.</p>'
        }
        <div class="sql-actions">${button("view-assessment", "فتح الاختبارات الإلكترونية ←")}</div>
      </section>
    </div>
  </div>`;
}

async function overview() {
  if (role === "principal") return AwnPrincipalHome.overview(user);
  if (role === "supervisor") return renderSupervisorOverview();
  if (role === "parent") return renderParentOverview();
  if (role === "student") return renderStudentOverview();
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
                `<article class="sql-card"><h3>${esc(v.teacherName || "معلم")}</h3><p>${esc(String(v.scheduledAt || "").slice(0, 10))} · الحالة: <strong>${esc(statusLabel(v.status))}</strong></p><p class="sql-muted">${esc(v.notes || v.recommendations || "بدون ملاحظات إضافية")}</p></article>`,
            )
            .join("")}</div>${button("view-visits", "إدارة الزيارات والتقييمات الإشرافية")}`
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
                `<article class="sql-card"><h3>${esc(p.title || "خطة دراسية")}</h3><p>${esc(p.teacherName || "")} · الحالة: <strong>${esc(statusLabel(p.status))}</strong></p></article>`,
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
  if(role==="parent"&&id==="view-transport")return '<div data-ft-host></div>';
  if (id === "view-circulars") return '<div data-circulars-host></div>';
  if (id === "view-appointments") return '<div data-appointments-host></div>';
  if ((role === "teacher" && id === "view-students") || (role === "principal" && id === "view-homeroom")) return '<div data-homeroom-host></div>';
  if (id === "view-incidents")
    return `<div data-behavior-host data-initial-tab="${id === "view-incidents" ? "incidents" : "ledger"}"></div>`;
  if (id === "view-teachers" && role === "principal") return '<div data-principal-teaching></div>';
  if (id === "view-year-end" && role === "principal") return '<div data-year-end-host></div>';
  if (id === "view-reports") {
    if (role === "supervisor") return renderSupervisorReports();
  }
  if (id === "view-communication" || id === "view-feedback")
    return `<div data-messages-host></div>`;
  if(role==="teacher"&&id==="view-supervision")return '<div data-tc-supervision></div>';
  if (id === "view-teacher-profile" || ((role === "principal" || role === "supervisor") && id === "view-my-profile")) return '<div data-ep-host></div>';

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
  if (["principal", "supervisor", "parent", "student"].includes(role) && id === "view-about") { id = "view-dashboard"; updateHash = true; }
  if (role === "parent" && id === "view-feedback") { id = "view-communication"; updateHash = true; }
  if (role === "supervisor" && id === "view-evaluations") { id = "view-visits"; updateHash = true; }
  if (role === "principal" && id === "view-finance") { id = "view-dashboard"; updateHash = true; }
  if (role === "principal" && id === "view-incidents") { id = "view-communication"; updateHash = true; }
  if (role === "principal" && id === "view-staff-attendance") id = "view-dashboard";
  if (role === "principal" && id === "view-reports") {
    id = "view-dashboard";
    updateHash = true;
  }
  if ((role === "principal" || role === "supervisor") && id === "view-my-balances") {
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
  const workspace = (role === "principal" || role === "supervisor") ? workspaceByRoute.get(id) : null;
  const movedWithinWorkspace = movedToPage && workspace && workspaceByRoute.get(view) === workspace;
  view = id;
  const token = ++generation;
  for (const element of main.querySelectorAll("[data-sql-panel]")) element.hidden = element.id !== id;
  for (const link of document.querySelectorAll("[data-app-sidebar] [data-path]")) {
    const active = link.dataset.path === (workspace?.links[0][0] || id) || ((role === "principal" || role === "supervisor") && id === "view-grades" && link.dataset.path === "view-grade-approvals");
    link.classList.toggle("is-active", active);
    if (active) { link.setAttribute("aria-current", "page"); const group = link.closest(".awn-teacher-group"); if (group) group.open = true; }
    else link.removeAttribute("aria-current");
  }
  if (role === "principal" || role === "supervisor") workspaceNavigation.hidden = !workspace;
  if (workspace) {
    workspaceNavigation.setAttribute("aria-label", "أقسام " + workspace.label);
    workspaceNavigation.innerHTML = workspace.links.map(([route, label, icon]) =>
      `<a href="#${route}" data-sql-go="${route}" ${route === id ? 'aria-current="page"' : ""}><span class="material-symbols-outlined" aria-hidden="true">${icon}</span>${label}</a>`).join("");
  }
  main.querySelector("[data-sql-page-title]").textContent = workspace?.label || descriptors.get(id).label;
  main.querySelector("[data-sql-page-description]").textContent =
    workspace?.description ||
    (role === "principal" ? principalDescriptions[id] : role === "supervisor" ? supervisorDescriptions[id] : role === "parent" ? parentDescriptions[id] : role === "student" ? studentDescriptions[id] : null) ||
    definition.label + " · خدمات المدرسة المرتبطة بحسابك";
  if (["principal", "supervisor", "parent", "student"].includes(role)) {
    const primary = workspace?.links[0][0] || ((role === "principal" || role === "supervisor") && id === "view-grades" ? "view-grade-approvals" : id);
    const group = navigationGroups.find(([, routes]) => routes.includes(primary));
    const eyebrow = main.querySelector(".sql-eyebrow");
    const defaultEyebrow = role === "supervisor" ? "الإشراف التربوي" : role === "parent" ? "بوابة ولي الأمر" : role === "student" ? "بوابة الطالب" : "إدارة المدرسة";
    if (eyebrow) eyebrow.textContent = primary === "view-dashboard" ? defaultEyebrow : group?.[0] || defaultEyebrow;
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
    const transportHost=target.querySelector("[data-ft-host]");
    if(transportHost)await AwnFamilyTransport.mount(transportHost,{school:user.schoolId,student:selectedChild});
    const summaryHost=target.querySelector("[data-tc-summary]");
    if(summaryHost)await AwnTeacherCommunication.mountSummary(summaryHost,{school:user.schoolId});
    const supervisionHost=target.querySelector("[data-tc-supervision]");
    if(supervisionHost)await AwnTeacherCommunication.mountSupervision(supervisionHost,{school:user.schoolId});
    const circularsHost=target.querySelector("[data-circulars-host]");
    if(circularsHost)await AwnCommunication.mountCirculars(circularsHost,{school:user.schoolId,role});
    const appointmentsHost=target.querySelector("[data-appointments-host]");
    if(appointmentsHost)await AwnCommunication.mountAppointments(appointmentsHost,{school:user.schoolId,role,student:role==="parent"?selectedChild:null});
    const messagesHost=target.querySelector("[data-messages-host]");
    if(messagesHost)await AwnCommunication.mountMessages(messagesHost,{school:user.schoolId});
    const homeroomHost=target.querySelector("[data-homeroom-host]");
    if(homeroomHost)await AwnHomeroom.mount(homeroomHost,{role});
    const behaviorHost=target.querySelector("[data-behavior-host]");
    if(behaviorHost)await AwnBehavior.mount(behaviorHost,{school:user.schoolId,role,initialTab:behaviorHost.dataset.initialTab||"ledger",student:role==="parent"?selectedChild:null});
    const employmentHost=target.querySelector("[data-ep-host]");
    if(employmentHost)await AwnEmploymentProfile.mount(employmentHost,{school:user.schoolId,name:user.name,leaveRoute:(role==="principal"||role==="supervisor")?"view-my-leaves":"view-leave-requests"});
    const payslipsHost=target.querySelector("[data-payslips-host]");
    if(payslipsHost)await AwnPayroll.mountMyPayslips(payslipsHost,{school:user.schoolId});
    if(target.querySelector("[data-principal-teaching]"))await AwnPrincipalTeaching.mount(target.querySelector("[data-principal-teaching]"),{school:user.schoolId});
    const yearEndHost=target.querySelector("[data-year-end-host]");
    if(yearEndHost)await AwnYearEnd.mount(yearEndHost,{school:user.schoolId,role});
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
  if (buttonNode.dataset.sqlChildGo) {
    await navigate(buttonNode.dataset.sqlChildGo, true, buttonNode.dataset.sqlChildId || selectedChild);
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
