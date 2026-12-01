import "./term-plan.js";
import "./session-contexts.js?v=departments-20261124";
import "./school-workflows.js?v=operations-20261101";
import "./timetable.js?v=timetable-20261101";
import "./schedule-view.js?v=timetable-20261101";
import "./school-links.js?v=links-20261101";
import "./enrollments.js?v=enrollments-20261101";
import "./people-management.js?v=people-20261101";
import "../services/admin-service.js?v=users-paging-20261130";
import "./school-administration.js?v=academic-20261101";
import "./openemis-exchange.js";

await AwnSession.ready;
if (
  !AwnSession.requireRole("admin")
)
  throw new Error("ADMIN_ROLE_REQUIRED");
const session = AwnSession.current();
const connectedMode = Boolean(window.AWN_CONFIG?.apiBaseUrl) && !window.AWN_CONFIG?.demoMode;

const dialog = document.querySelector("[data-user-dialog]");
const form = document.querySelector("[data-user-form]");
const errors = document.querySelector("[data-admin-error]");
const status = document.querySelector("[data-admin-status]");
const adminService = window.AdminService;
const roleLabels = adminService.roleLabels;
const actionLabels = {
  "password.set": "تغيير كلمة المرور",
  create: "إنشاء حساب",
  update: "تعديل بيانات",
  activate: "تفعيل حساب",
  deactivate: "إيقاف حساب",
};
for (const [key, title] of Object.entries({
  years: "سنة دراسية",
  terms: "فصل دراسي",
  stages: "مرحلة",
  grades: "صف",
  classes: "شعبة",
  subjects: "مبحث",
}))
  for (const [action, label] of [
    ["create", "إنشاء"],
    ["update", "تعديل"],
    ["archive", "أرشفة"],
  ])
    actionLabels["academic." + key + "." + action] = label + " " + title;
for (const [key, title] of Object.entries({
  students: "ملف طالب",
  employees: "ملف موظف",
  guardians: "ملف ولي أمر",
}))
  for (const [action, label] of [
    ["create", "إنشاء"],
    ["update", "تعديل"],
    ["archive", "أرشفة"],
  ])
    actionLabels["people." + key + "." + action] = label + " " + title;
Object.assign(actionLabels, {
  "enrollments.create": "تسجيل طالب",
  "enrollments.update": "تعديل تسجيل",
  "enrollments.withdrawn": "انسحاب طالب",
  "enrollments.completed": "إكمال تسجيل",
  "enrollments.cancelled": "إلغاء تسجيل",
  "enrollments.transfer.out": "نقل من شعبة",
  "enrollments.transfer.in": "نقل إلى شعبة",
});
Object.assign(actionLabels, {
  "links.guardians.create": "ربط ولي أمر",
  "links.guardians.update": "تعديل صلاحيات المتابعة",
  "links.guardians.revoked": "سحب رابط ولي أمر",
  "links.guardians.expired": "إنهاء رابط ولي أمر",
  "links.teaching.create": "إسناد معلم",
  "links.teaching.update": "تعديل حالة إسناد",
});
for (const [key, title] of Object.entries({ periods: "وقت حصة", rooms: "قاعة", lessons: "حصة دراسية" }))
  for (const [action, label] of [
    ["create", "إنشاء"],
    ["update", "تعديل"],
  ])
    actionLabels["timetable." + key + "." + action] = label + " " + title;
Object.assign(actionLabels, {
  "attendance.draft": "حفظ مسودة الحضور",
  "attendance.submit": "إرسال كشف الحضور",
  "attendance.lock": "قفل كشف الحضور",
  "attendance.reopen": "إعادة فتح كشف الحضور",
  "attendance.staff.save": "تسجيل دوام موظف",
  "files.upload": "رفع مرفق خاص",
  "files.delete": "حذف مرفق غير مرتبط",
  "plans.create": "إنشاء خطة",
  "plans.version": "حفظ نسخة خطة",
  "plans.submit": "إرسال خطة للمراجعة",
  "plans.approved": "اعتماد خطة",
  "plans.returned": "إعادة خطة للتعديل",
  "plans.archive": "أرشفة خطة",
  "plans.progress": "تحديث تقدم المنهج",
  "leave.create": "طلب إجازة",
  "leave.approved": "اعتماد إجازة",
  "leave.rejected": "رفض إجازة",
  "leave.cancelled": "إلغاء إجازة",
  "leave.withdrawn": "سحب طلب إجازة",
  "leave.balance.create": "ضبط رصيد إجازة",
  "leave.balance.update": "تعديل رصيد إجازة",
  "cover.create": "تكليف حصة تغطية",
  "cover.cancel": "إلغاء حصة تغطية",
  "supervision.rubric.create": "إنشاء نسخة معيار تقييم",
  "supervision.visit.create": "جدولة زيارة إشرافية",
  "supervision.visit.save": "حفظ تقييم زيارة",
  "supervision.visit.complete": "إكمال وقفل زيارة",
  "supervision.visit.cancel": "إلغاء زيارة",
  "supervision.visit.correct": "إنشاء سجل تصحيح زيارة",
  "supervision.scope.create": "إسناد نطاق إشراف",
  "supervision.scope.revoke": "سحب نطاق إشراف",
  "access.grant": "إسناد دور إضافي",
  "access.revoke": "سحب إسناد دور",
  "access.basics": "تعديل بيانات حساب متعدد الأدوار",
});
let users = [];
// Server meta for the account list: the real total in scope and whether the response was capped.
let usersMeta = null;
// The users table shows one page of the filtered list; filters and search still cover every loaded account.
const USERS_PAGE_SIZE = 50;
let usersPage = 1;
let query = "";
let roleFilter = "all";
let statusFilter = "all";
let organizationFilter = "all";
let auditQuery = "";
let auditActionFilter = "all";
// Loaded audit pages; filters and search work on what is loaded, "load more" adds the next page.
let auditCache = null;
const auditModules = {
  users: "الحسابات", people: "الملفات الشخصية", academic: "الإعداد الأكاديمي", timetable: "الجدول", links: "الروابط المدرسية",
  workload: "الأنصبة", enrollments: "التسجيل", homeroom: "الصف", school: "المدرسة", supervision: "الإشراف",
  transport: "النقل", grading: "العلامات", exam: "الاختبارات", questions: "بنك الأسئلة", core: "المنصة", integrations: "التكامل",
  health: "العيادة", circular: "التعاميم", behavior: "السلوك", incident: "الحوادث", access: "الصلاحيات", visitor: "الزوار",
  salary: "الرواتب", payroll: "الرواتب", contract: "العقود", employee: "شؤون الموظفين", plans: "الخطط", leave: "الإجازات",
  files: "الملفات", cover: "حصص الإشغال", assignment: "الواجبات", appointment: "المواعيد", admissions: "القبول",
  resource: "المصادر", notifications: "الإشعارات", message: "المراسلات", conversation: "المراسلات", finance: "المالية",
  attendance: "الحضور",
};
const auditVerbs = {
  create: "إنشاء", created: "إنشاء", update: "تعديل", updated: "تعديل", archive: "أرشفة", archived: "أرشفة",
  delete: "حذف", deleted: "حذف", submitted: "تقديم", approved: "اعتماد", rejected: "رفض", paid: "صرف",
  calculated: "احتساب", cancelled: "إلغاء", published: "نشر", recorded: "تسجيل", assigned: "إسناد",
  reversed: "عكس قيد", decided: "قرار", boarded: "صعود", alighted: "نزول", issued: "إصدار", sent: "إرسال",
  scheduled: "جدولة", completed: "إكمال", reopened: "إعادة فتح", locked: "قفل", imported: "استيراد", exported: "تصدير",
};
function auditActionLabel(action) {
  if (actionLabels[action]) return actionLabels[action];
  const parts = String(action || "").split(".");
  const module = auditModules[parts[0]];
  if (!module) return "نشاط إداري";
  const verb = auditVerbs[parts[parts.length - 1]];
  return module + " · " + (verb || parts.slice(1).join(" "));
}
async function loadAuditEvents(reset = false) {
  if (!reset && auditCache) return auditCache;
  const res = await adminService.listAuditEvents();
  if (res?.success === false) throw new Error(res.message || "تعذر تحميل سجل التدقيق");
  auditCache = { items: res?.data || (Array.isArray(res) ? res : []), nextCursor: res?.nextCursor || null };
  return auditCache;
}
let editingUserId = null;
let userDialogBusy = false;
let userDialogOpening = false;
function requestUserDialogClose() {
  if (userDialogBusy) return false;
  if (window.AwnUnsavedDrafts && !AwnUnsavedDrafts.confirmLeave(form)) return false;
  dialog.close();
  return true;
}
let accountOptions = null;

function escapeHtml(value) {
  return AwnUtils.escapeHtml(value);
}
function showError(message) {
  errors.textContent = message;
  errors.hidden = false;
}
function clearError() {
  errors.textContent = "";
  errors.hidden = true;
}
// Short names of the admin departments (migration 070) for the accounts table.
const departmentLabels = { all: "كل الأقسام", it: "IT", admissions: "القبول والتسجيل", finance: "المالية", hr: "HR", services: "الخدمات", platform: "المنصة" };
function roleName(role, departments) {
  const label = roleLabels[role] || "غير معروف";
  return role === "admin" && departments?.length ? label + " · " + departments.map((d) => departmentLabels[d] || d).join("، ") : label;
}
function isMissingOrganization(value) {
  const organization = String(value || "").trim();
  return !organization || organization.toLocaleLowerCase("ar") === "غير محدد";
}
function userCell(user) {
  const initial = escapeHtml((user.name || user.username || "؟").trim().charAt(0));
  return (
    '<span class="admin-user-cell__avatar" aria-hidden="true">' +
    initial +
    "</span><span><strong>" +
    escapeHtml(user.name) +
    "</strong><small>" +
    escapeHtml(user.id) +
    "</small></span>"
  );
}
function filteredUsers() {
  const search = query.trim().toLocaleLowerCase("ar");
  return users.filter((user) => {
    const searchable = [user.name, user.username, user.organization].join(" ").toLocaleLowerCase("ar");
    const stateMatches =
      statusFilter === "all" ||
      (statusFilter === "inactive" ? user.isActive === false : user.isActive !== false);
    const organizationMatches =
      organizationFilter === "all" ||
      (organizationFilter === "__missing__"
        ? isMissingOrganization(user.organization)
        : user.organization === organizationFilter);
    return (
      (roleFilter === "all" || user.role === roleFilter) &&
      stateMatches &&
      organizationMatches &&
      (!search || searchable.includes(search))
    );
  });
}
function renderOrganizationOptions() {
  const select = document.querySelector("[data-organization-filter]");
  const organizations = Array.from(
    new Set(
      users
        .map((user) => String(user.organization || "").trim())
        .filter((value) => value && value !== "غير محدد"),
    ),
  ).sort((a, b) => a.localeCompare(b, "ar"));
  select.innerHTML =
    '<option value="all">كل الجهات</option><option value="__missing__">بلا جهة مسجلة</option>' +
    organizations
      .map(
        (organization) =>
          '<option value="' + escapeHtml(organization) + '">' + escapeHtml(organization) + "</option>",
      )
      .join("");
  if (
    organizationFilter !== "all" &&
    organizationFilter !== "__missing__" &&
    !organizations.includes(organizationFilter)
  )
    organizationFilter = "all";
  select.value = organizationFilter;
}
function renderSummary() {
  const active = users.filter((user) => user.isActive !== false).length;
  const inactive = users.length - active;
  const educators = users.filter((user) => ["teacher", "principal", "supervisor"].includes(user.role)).length;
  const organizations = new Set(
    users
      .map((user) => String(user.organization || "").trim())
      .filter((value) => value && value !== "غير محدد"),
  ).size;
  const missing = users.filter(
    (user) =>
      isMissingOrganization(user.organization) &&
      (!connectedMode || user.role !== "admin"),
  ).length;
  document.querySelector('[data-stat="total"]').textContent = users.length;
  document.querySelector('[data-stat="active"]').textContent = active;
  document.querySelector('[data-stat="inactive"]').textContent = inactive;
  document.querySelector('[data-stat="educators"]').textContent = educators;
  document.querySelector('[data-stat="organizations"]').textContent = organizations;
  document.querySelector("[data-quality-missing]").textContent = missing;
  document.querySelector("[data-quality-message]").textContent = missing
    ? "حسابات بلا جهة مسجلة"
    : connectedMode
      ? "نطاقات الحسابات متوافقة مع أدوارها"
      : "كل الحسابات مرتبطة بجهة";
  document.querySelector("[data-quality-state]").textContent = missing ? "تحتاج مراجعة" : "مكتملة";
  const total = Math.max(users.length, 1);
  document.querySelector("[data-role-summary]").innerHTML = Object.entries(roleLabels)
    .map(([role, label]) => {
      const count = users.filter((user) => user.role === role).length;
      return (
        '<div class="admin-role-row"><span class="admin-role-row__label">' +
        escapeHtml(label) +
        '</span><progress class="admin-role-row__progress" max="100" value="' +
        Math.round((count / total) * 100) +
        '" aria-label="' +
        escapeHtml(label) +
        ": " +
        count +
        '"></progress><strong class="admin-role-row__count">' +
        count +
        "</strong></div>"
      );
    })
    .join("");
  document.querySelector("[data-recent-users]").innerHTML =
    users
      .slice(0, 5)
      .map(
        (user) =>
          '<tr><td><span class="admin-user-cell">' +
          userCell(user) +
          '</span></td><td dir="ltr">' +
          escapeHtml(user.username) +
          "</td><td>" +
          escapeHtml(roleName(user.role, user.departments)) +
          '</td><td><span class="admin-badge ' +
          (user.isActive === false ? "admin-badge--inactive" : "admin-badge--active") +
          '">' +
          (user.isActive === false ? "موقوف" : "نشط") +
          "</span></td></tr>",
      )
      .join("") || '<tr><td colspan="4">لا توجد حسابات.</td></tr>';
}
function renderUsersPager(matched, pages) {
  const pager = document.querySelector("[data-users-pager]");
  pager.hidden = pages <= 1;
  pager.querySelector('[data-users-page="prev"]').disabled = usersPage <= 1;
  pager.querySelector('[data-users-page="next"]').disabled = usersPage >= pages;
  pager.querySelector("[data-users-page-label]").textContent = "صفحة " + usersPage + " من " + pages;
  const truncated = document.querySelector("[data-users-truncated]");
  truncated.hidden = !usersMeta?.truncated;
  if (usersMeta?.truncated)
    truncated.textContent =
      "يُعرض أول " + users.length + " حساب من أصل " + usersMeta.total + ". البحث والفلاتر تعمل على المعروض فقط.";
}
function renderUsers() {
  renderOrganizationOptions();
  const matched = filteredUsers();
  const pages = Math.max(1, Math.ceil(matched.length / USERS_PAGE_SIZE));
  usersPage = Math.min(Math.max(usersPage, 1), pages);
  const start = (usersPage - 1) * USERS_PAGE_SIZE;
  const items = matched.slice(start, start + USERS_PAGE_SIZE);
  const total = usersMeta?.total ?? users.length;
  document.querySelector("[data-user-count]").textContent = matched.length
    ? (start + 1) + "–" + (start + items.length) + " من " + matched.length +
      (matched.length < total ? " (المجموع " + total + ")" : "")
    : "0 من " + total;
  renderUsersPager(matched.length, pages);
  document.querySelector("[data-users-empty]").hidden = matched.length > 0;
  document.querySelector("[data-users-body]").innerHTML = items
    .map((user) => {
      const active = user.isActive !== false;
      return (
        '<tr><td><span class="admin-user-cell">' +
        userCell(user) +
        '</span></td><td dir="ltr">' +
        escapeHtml(user.username) +
        "</td><td>" +
        escapeHtml(roleName(user.role, user.departments)) +
        "</td><td>" +
        escapeHtml(user.organization || "غير محدد") +
        '</td><td><span class="admin-badge ' +
        (active ? "admin-badge--active" : "admin-badge--inactive") +
        '">' +
        (active ? "نشط" : "موقوف") +
        '</span></td><td><div class="admin-user-actions"><button class="admin-table-action" type="button" data-user-action="edit" data-user-id="' +
        escapeHtml(user.id) +
        '">تعديل</button><button class="admin-table-action" type="button" data-user-action="toggle" data-user-id="' +
        escapeHtml(user.id) +
        '" aria-label="' +
        (active ? "إيقاف" : "تفعيل") +
        " حساب " +
        escapeHtml(user.name) +
        '">' +
        (active ? "إيقاف" : "تفعيل") +
        "</button>" +
        (connectedMode
          ? '<button class="admin-table-action" type="button" data-user-action="reset" data-user-id="' +
            escapeHtml(user.id) +
            '" aria-label="إعادة تعيين كلمة مرور ' +
            escapeHtml(user.name) +
            '">كلمة المرور</button>'
          : "") +
        "</div></td></tr>"
      );
    })
    .join("");
  if (connectedMode)
    document.querySelectorAll("[data-user-action]").forEach((button) => {
      const user = users.find((entry) => String(entry.id) === button.dataset.userId);
      button.disabled =
        !user?.canEdit ||
        (["toggle", "reset"].includes(button.dataset.userAction) && String(user.id) === String(session.id));
    });
}
// The temporary password is shown once; it is never stored by the browser or the server in plain text.
function showTemporaryPassword(username, password) {
  if (!password) return;
  const box = document.createElement("dialog");
  box.className = "admin-dialog admin-credential-dialog";
  box.setAttribute("aria-labelledby", "admin-credential-title");
  box.innerHTML =
    '<div class="admin-dialog__body" style="display:grid;gap:14px;padding:24px;max-width:440px">' +
    '<h2 id="admin-credential-title" style="margin:0">كلمة المرور المؤقتة</h2>' +
    "<p style=\"margin:0;line-height:1.7\">سلّمها لصاحب الحساب بشكل آمن. تظهر هذه المرة فقط، وسيُطلب منه تغييرها عند أول دخول.</p>" +
    '<dl style="margin:0;display:grid;grid-template-columns:auto 1fr;gap:8px 14px"><dt>اسم الدخول</dt><dd style="margin:0" dir="ltr"><code>' +
    escapeHtml(username) +
    '</code></dd><dt>كلمة المرور</dt><dd style="margin:0" dir="ltr"><code data-temp-password style="font-size:1.15rem;letter-spacing:.06em">' +
    escapeHtml(password) +
    "</code></dd></dl>" +
    '<div class="admin-dialog__actions"><button class="admin-secondary-button" type="button" data-copy-temp>نسخ كلمة المرور</button><button class="admin-primary-button" type="button" data-close-temp>تم التسليم</button></div></div>';
  document.body.append(box);
  box.addEventListener("close", () => box.remove());
  box.querySelector("[data-close-temp]").addEventListener("click", () => box.close());
  box.querySelector("[data-copy-temp]").addEventListener("click", async (event) => {
    try {
      await navigator.clipboard.writeText(password);
      event.currentTarget.textContent = "نُسخت";
    } catch {
      event.currentTarget.textContent = "انسخها يدويًا";
    }
  });
  box.showModal();
}
function dateText(value) {
  return AwnUtils.formatDate(value, { dateStyle: "short", timeStyle: "short" });
}
async function filteredAuditEvents() {
  const rawList = (await loadAuditEvents()).items;
  return rawList.filter((item) => {
    const search = auditQuery.trim().toLocaleLowerCase("ar");
    const text = [item.actor, item.targetName, item.targetUsername, item.detail, auditActionLabel(item.action)]
      .join(" ")
      .toLocaleLowerCase("ar");
    return (
      (auditActionFilter === "all" || item.action === auditActionFilter) && (!search || text.includes(search))
    );
  });
}
function auditRow(item, includeActor) {
  const cells = [
    "<td>" + escapeHtml(dateText(item.createdAt)) + "</td>",
    includeActor ? "<td>" + escapeHtml(item.actor || "—") + "</td>" : "",
    '<td><span class="admin-event-label">' +
      escapeHtml(auditActionLabel(item.action)) +
      "</span></td>",
    "<td><strong>" +
      escapeHtml(item.targetName || "—") +
      '</strong><small class="admin-table-subtext" dir="ltr">' +
      escapeHtml(item.targetUsername || "") +
      "</small></td>",
  ];
  if (includeActor) cells.push("<td>" + escapeHtml(item.detail || "—") + "</td>");
  return "<tr>" + cells.join("") + "</tr>";
}
async function renderRecentAudit() {
  const demoMode = window.AWN_CONFIG?.demoMode === true && !window.AWN_CONFIG?.apiBaseUrl;
  let items = [];
  if (demoMode || connectedMode) items = (await loadAuditEvents(true)).items.slice(0, 5);
  document.querySelector("[data-recent-activity-note]").textContent = demoMode
    ? "تغييرات محلية تجريبية في هذا المتصفح."
    : "إجراءات موثقة في سجل الخادم.";
  document.querySelector("[data-recent-activity]").innerHTML =
    items.map((item) => auditRow(item, false)).join("") ||
    '<tr><td colspan="3">' + "لا توجد نشاطات مسجلة بعد." + "</td></tr>";
}
async function renderAudit() {
  const demoMode = window.AWN_CONFIG?.demoMode === true && !window.AWN_CONFIG?.apiBaseUrl;
  document.querySelector("[data-audit-boundary]").hidden = !demoMode;
  document.querySelector("[data-audit-unavailable]").hidden = demoMode || connectedMode;
  document.querySelector("[data-audit-controls]").hidden = !(demoMode || connectedMode);
  document.querySelector("[data-audit-table-wrap]").hidden = !(demoMode || connectedMode);
  if (!demoMode && !connectedMode) {
    document.querySelector("[data-audit-empty]").hidden = true;
    document.querySelector("[data-audit-count]").textContent = "";
    return;
  }
  const items = await filteredAuditEvents();
  document.querySelector("[data-audit-count]").textContent = items.length + " نشاط" + (auditCache?.nextCursor ? " (المحمّل حتى الآن)" : "");
  document.querySelector("[data-audit-empty]").hidden = items.length > 0;
  document.querySelector("[data-audit-body]").innerHTML = items.map((item) => auditRow(item, true)).join("");
  document.querySelector("[data-audit-more]").hidden = !auditCache?.nextCursor;
}
async function loadMoreAudit(button) {
  const cursor = auditCache?.nextCursor;
  if (!cursor) return;
  button.disabled = true;
  try {
    const res = await adminService.listAuditEvents(cursor);
    if (res?.success === false) throw new Error(res.message || "تعذر تحميل المزيد");
    if (auditCache?.nextCursor !== cursor) return;
    auditCache = { items: [...auditCache.items, ...(res.data || [])], nextCursor: res.nextCursor || null };
    await renderAudit();
  } catch (error) {
    showError(error.message);
  } finally {
    button.disabled = false;
  }
}
// Department cards and links only for the departments this admin works in (migration 070).
// The server refuses the other departments' data; this keeps the page from offering them.
function applyDepartments() {
  for (const card of document.querySelectorAll(".admin-dept-card")) {
    const department = [...card.classList].find((name) => name.startsWith("admin-dept-card--"))?.slice("admin-dept-card--".length);
    if (department) card.style.display = AwnRoles.inDepartment(department) ? "" : "none";
  }
  for (const link of document.querySelectorAll('a[href*="admin-operations.html"]')) {
    const department = new URL(link.href, location.href).searchParams.get("dept");
    const shown = department ? AwnRoles.inDepartment(department) : AwnRoles.worksOutsideIt();
    link.style.display = shown ? "" : "none";
  }
  // An IT-only admin reads about IT, not about departments it cannot open.
  const held = AwnSession.current()?.departments;
  if (Array.isArray(held) && held.length && held.every((department) => department === "it")) {
    const tag = document.querySelector(".admin-banner__tag");
    if (tag) tag.textContent = "قسم تقنية المعلومات (IT)";
    const intro = document.querySelector(".admin-banner__content > p");
    if (intro) intro.textContent = "من هنا تدير حسابات المنظومة وأقسام كل موظف، وتراجع سجل التدقيق. أعمال الأقسام الأخرى لا تظهر في لوحتك.";
    const departments = document.querySelector(".admin-departments-section");
    if (departments) departments.hidden = true;
  }
}
function setView(view) {
  if (view.startsWith("dept-") && !AwnRoles.inDepartment(view.slice("dept-".length))) view = "overview";
  if (view === "school-services") {
    if (!AwnRoles.worksOutsideIt()) return;
    if (window.AwnUnsavedDrafts && !window.AwnUnsavedDrafts.confirmLeave(document)) return;
    location.assign("/admin-operations.html");
    return;
  }
  if (connectedMode && ["data-exchange", "grade-reopening", "grading-policies"].includes(view)) {
    status.textContent = "هذه الخدمة لم تُفعّل للحسابات الحقيقية بعد. يمكنك حاليًا مراجعة الحسابات وملخصها.";
    closeSidebar();
    return;
  }
  const titles = {
    workflows: ["إسنادات الأدوار للمدارس", "إسناد الأدوار وسحبها؛ أعمال الأقسام ضمن مساحات عملها."],
    timetable: ["الجداول الدراسية", "أوقات الحصص والقاعات والحصص المنشورة ومنع التعارضات."],
    "school-links": ["روابط الأسرة وإسناد المعلمين", "صلاحيات متابعة الأبناء وإسنادات التدريس الفعلية."],
    enrollments: ["تسجيل الطلاب بالشعب", "تسجيل الطلاب ونقلهم وإغلاق التسجيل مع حفظ التاريخ."],
    people: ["ملفات الأشخاص", "ملفات الطلاب والمعلمين والموظفين وأولياء الأمور المرتبطة بالمدرسة."],
    overview: ["نظرة عامة (IT)", "إدارة حسابات المنظومة وصلاحيات الأقسام."],
    users: ["قسم تقنية المعلومات (IT) — إدارة الحسابات", "إنشاء وتعديل وتفعيل حسابات المنظومة للأدوار الستة."],
    "dept-admissions": ["قسم القبول والتسجيل", "قبول الطلبة الجدد وملفات الطلاب وأولياء أمورهم، وتهيئة السنة الدراسية والشعب وتسكين الطلاب وسياسات العلامات."],
    "dept-finance": ["قسم المالية والرواتب", "مدخولات المدرسة المالية وأقساط الطلاب والرسوم ومسيرات رواتب الموظفين."],
    "dept-hr": ["قسم الموارد البشرية (HR)", "ملفات الموظفين وعقود العمل والبدلات وإجازات الإدارة."],

    "school-management": [
      "إدارة المدارس والتشغيل",
      "الهيكل الأكاديمي والإسنادات والخدمات التشغيلية وإدارة المؤسسات.",
    ],
    "data-exchange": ["استيراد وتصدير OpenEMIS", "رفع ملفات CSV ومعاينة الأعمدة والأخطاء وتنزيل النتائج."],
    activity: ["سجل النشاط", "مراجعة تغييرات الإدارة وتصديرها."],
    system: ["حالة الربط", "إعدادات تشغيل الواجهة والخدمات المرتبطة."],
    "grade-reopening": ["طلبات فتح قفل النتائج", "مراجعة الطلبات وتسجيل مبررات السماح بالتعديل أو رفضه."],
    "grading-policies": ["أنظمة التقييم", "مخططات رقمية ووصفية حسب الصف والمبحث والبرنامج."],
  };
  if (!titles[view]) return;
  status.textContent = "";
  document.querySelectorAll("[data-panel]").forEach((panel) => {
    panel.hidden = panel.dataset.panel !== view;
  });
  document.querySelectorAll(".admin-nav__item[data-view]").forEach((button) => {
    const active = button.dataset.view === view;
    button.classList.toggle("is-active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  // The overview opens on its welcome band, as every department home does; the heading stays for screen readers.
  document.querySelector(".admin-main")?.classList.toggle("admin-main--home", view === "overview");
  document.querySelector("[data-page-title]").textContent = titles[view][0];
  document.querySelector("[data-page-description]").textContent = titles[view][1];
  if (view === "workflows") window.AwnSchoolWorkflows?.renderAdmin();
  if (view === "timetable") window.AwnTimetable?.render();
  if (view === "school-links") window.AwnSchoolLinks?.render();
  if (view === "enrollments") window.AwnEnrollments?.render();
  if (view === "people") window.AwnPeople?.render();
  if (view === "activity") loadAuditEvents(true).then(renderAudit).catch((error) => showError(error.message));
  if (view === "school-management") window.AwnSchoolAdmin?.render();
  if (view === "data-exchange") window.AwnOpenEMIS?.render();
  AwnUI.enhance();
  closeSidebar();
}
function closeSidebar() {
  if (window.AwnSidebar) return window.AwnSidebar.close();
  document.querySelector("#admin-sidebar").classList.remove("is-open");
  document.querySelector("[data-sidebar-toggle]").setAttribute("aria-expanded", "false");
  document.querySelector("[data-sidebar-toggle]").setAttribute("aria-label", "فتح القائمة");
  document.querySelector("[data-sidebar-close]").hidden = true;
}
function openSidebar() {
  if (window.AwnSidebar) return window.AwnSidebar.open();
  document.querySelector("#admin-sidebar").classList.add("is-open");
  document.querySelector("[data-sidebar-toggle]").setAttribute("aria-expanded", "true");
  document.querySelector("[data-sidebar-toggle]").setAttribute("aria-label", "إغلاق القائمة");
  document.querySelector("[data-sidebar-close]").hidden = false;
}
// Password help (migration 073): requests filed from the sign-in page. IT confirms the person, then issues a
// temporary password with the existing reset, which also closes the request. Shown only when there are requests.
let helpRequests = [];
async function renderPasswordHelp() {
  if (!connectedMode) return;
  let box = document.querySelector("[data-password-help-requests]");
  try {
    helpRequests = (await AwnHttp.data("/api/admin/users/password-help"))?.records || [];
  } catch {
    helpRequests = [];
  }
  if (!helpRequests.length) {
    if (box) box.hidden = true;
    return;
  }
  if (!box) {
    box = document.createElement("section");
    box.className = "admin-card admin-help";
    box.dataset.passwordHelpRequests = "";
    box.setAttribute("aria-labelledby", "admin-help-title");
    document.querySelector(".admin-banner")?.after(box);
    box.addEventListener("click", onPasswordHelpClick);
  }
  box.hidden = false;
  box.innerHTML =
    '<header class="admin-help__head"><span class="admin-help__icon material-symbols-outlined" aria-hidden="true">lock_reset</span><div>' +
    '<h2 id="admin-help-title">طلبات استعادة كلمة المرور <span class="admin-help__count">' + helpRequests.length + "</span></h2>" +
    "<p>الطلب يعني فقط أن أحدًا كتب اسم المستخدم. تأكد من هوية صاحبه، بالهاتف المسجل أو حضوريًا، قبل أن تسلّمه كلمة المرور المؤقتة.</p></div></header>" +
    '<ul class="admin-help__list">' +
    helpRequests
      .map(
        (r) =>
          '<li class="admin-help__row"><div class="admin-help__who"><strong>' + escapeHtml(r.name) + '</strong><span dir="ltr">' + escapeHtml(r.username) +
          "</span><small>" + escapeHtml(roleName(r.role)) + " · طُلب " + escapeHtml(AwnUtils.dateTime(r.requestedAt)) + "</small></div>" +
          '<div class="admin-help__actions">' +
          (r.canReset
            ? '<button type="button" class="awn-btn awn-btn--primary" data-help-reset="' + escapeHtml(r.userId) + '">إصدار كلمة مؤقتة</button>'
            : '<span class="admin-help__note">يُعاد تعيينها من المدير العام</span>') +
          '<button type="button" class="awn-btn awn-btn--secondary" data-help-dismiss="' + escapeHtml(r.id) + '">تجاهل</button></div></li>',
      )
      .join("") +
    "</ul>";
}
async function onPasswordHelpClick(event) {
  const reset = event.target.closest("[data-help-reset]");
  const dismiss = event.target.closest("[data-help-dismiss]");
  if (!reset && !dismiss) return;
  const request = helpRequests.find((r) => String(reset ? r.userId : r.id) === (reset ? reset.dataset.helpReset : dismiss.dataset.helpDismiss));
  if (!request) return;
  const button = reset || dismiss;
  if (reset && !window.confirm("هل تأكدت من هوية " + request.name + "؟ ستصدر كلمة مرور مؤقتة جديدة، وتنتهي جلساته المفتوحة، ويُطلب منه تغييرها عند الدخول.")) return;
  if (dismiss && !window.confirm("تجاهل طلب " + request.name + " دون إصدار كلمة مرور؟")) return;
  button.disabled = true;
  try {
    if (reset) {
      const result = AwnUtils.unwrap(await adminService.resetPassword(request.userId));
      showTemporaryPassword(request.username, result?.temporaryPassword);
      status.textContent = "أُصدرت كلمة مرور مؤقتة وأُغلق الطلب.";
    } else {
      await AwnHttp.data("/api/admin/users/password-help/" + encodeURIComponent(request.id) + "/dismiss", { method: "POST" });
      status.textContent = "تم تجاهل الطلب.";
    }
  } catch (error) {
    showError(error.message || "تعذر تنفيذ الطلب.");
  } finally {
    button.disabled = false;
    await renderPasswordHelp();
  }
}
async function refreshUsers() {
  clearError();
  try {
    const res = await adminService.listUsers();
    if (res?.success === false) throw new Error(res.message || "تعذر تحميل الحسابات");
    users = res?.success ? res.data : Array.isArray(res) ? res : [];
    usersMeta = res?.meta || null;
    renderSummary();
    renderUsers();
    await renderPasswordHelp();
    await renderRecentAudit();
    await renderAudit();
  } catch (error) {
    showError("تعذر تحميل المستخدمين. تحقق من إعداد خدمة الإدارة ثم أعد المحاولة.");
    console.error("Admin users load failed", error);
  }
}
function downloadCsv(filename, rows) {
  return AwnUtils.downloadCsv(filename, rows);
}
function exportUsers() {
  const rows = [["الاسم", "اسم الدخول", "الدور", "الجهة", "الحالة"]];
  filteredUsers().forEach((user) =>
    rows.push([
      user.name,
      user.username,
      roleName(user.role),
      user.organization || "غير محدد",
      user.isActive === false ? "موقوف" : "نشط",
    ]),
  );
  downloadCsv("awn-users.csv", rows);
}
async function exportAudit() {
  const rows = [
    [
      "التاريخ والوقت",
      "منفذ الإجراء",
      "الإجراء",
      connectedMode ? "السجل" : "الحساب",
      connectedMode ? "الرمز أو اسم الدخول" : "اسم الدخول",
      "التفاصيل",
    ],
  ];
  (await filteredAuditEvents()).forEach((item) =>
    rows.push([
      dateText(item.createdAt),
      item.actor,
      auditActionLabel(item.action),
      item.targetName,
      item.targetUsername,
      item.detail,
    ]),
  );
  downloadCsv("awn-admin-activity.csv", rows);
}
async function openUserDialog(user) {
  if (userDialogBusy || userDialogOpening) return;
  if (dialog.open && !requestUserDialogClose()) return;
  userDialogOpening = true;
  try {
  editingUserId = user ? user.id : null;
  form.reset();
  document.querySelector("[data-form-error]").hidden = true;
  document.querySelector("[data-dialog-title]").textContent = user ? "تعديل بيانات الحساب" : "إضافة مستخدم";
  document.querySelector("[data-save-user]").textContent = user ? "حفظ التعديلات" : "حفظ المستخدم";
  document.querySelector("[data-dialog-notice]").textContent =
    window.AWN_CONFIG?.demoMode === true
      ? "تُحفظ التغييرات محليًا لهذا العرض. لا تُنشأ كلمة مرور أو حساب دخول حقيقي."
      : "سيُرسل التعديل إلى خدمة الإدارة. يجب أن يتحقق الخادم من الصلاحيات ويسجل العملية.";
  if (user) {
    form.elements.namedItem("name").value = user.name || "";
    form.elements.namedItem("username").value = user.username || "";
    form.elements.namedItem("role").value = user.role || "";
    form.elements.namedItem("organization").value = user.organization || "";
  }
  if (connectedMode) {
    try {
      accountOptions ??= await AwnHttp.data("/api/admin/users/options");
      if (!accountOptions.canManage) {
        status.textContent = "إدارة الحسابات متاحة حاليًا لمدير المنظومة فقط.";
        return;
      }
      if (user?.departments?.includes("all") && !accountOptions.canGrantAll) {
        showError("حساب المدير العام يُدار من مدير عام فقط.");
        return;
      }
      // An admin account works only in the departments ticked here; "all" stands alone.
      const departmentBox = form.querySelector("[data-departments]");
      const departmentOptions = form.querySelector("[data-department-options]");
      departmentOptions.innerHTML = (accountOptions.departments || [])
        .map(
          (entry) =>
            '<label><input type="checkbox" name="departments" value="' + escapeHtml(entry.value) + '"' +
            (user?.departments?.includes(entry.value) ? " checked" : "") + "> " + escapeHtml(entry.label) + "</label>",
        )
        .join("");
      // IT, the platform and "all" work across the system; the other departments belong to one school,
      // so one account never mixes the two kinds and the scope follows the departments ticked.
      const systemDepartments = ["all", "it", "platform"];
      const isSystem = (department) => systemDepartments.includes(department);
      departmentOptions.onchange = (event) => {
        if (event.target.name !== "departments") return;
        if (event.target.checked)
          for (const box of departmentOptions.querySelectorAll('[name="departments"]'))
            if (box !== event.target && (event.target.value === "all" || box.value === "all" || isSystem(box.value) !== isSystem(event.target.value)))
              box.checked = false;
        syncRoleScope();
      };
      const scope = form.elements.namedItem("scope");
      scope.innerHTML = accountOptions.scopes
        .map(
          (entry) =>
            '<option value="' + escapeHtml(entry.value) + '">' + escapeHtml(entry.label) + "</option>",
        )
        .join("");
      scope.value = user?.scope || "global";
      const syncOrganization = () => {
        form.elements.namedItem("organization").value = scope.selectedOptions[0]?.textContent || "";
      };
      const syncRoleScope = () => {
        const role = form.elements.namedItem("role").value;
        departmentBox.hidden = role !== "admin";
        const ticked = [...departmentOptions.querySelectorAll('[name="departments"]:checked')].map((box) => box.value);
        const allowed = (value) =>
          role === "admin"
            ? ticked.some(isSystem) ? value === "global"
              : ticked.length ? value.startsWith("school:")
              : value === "global" || value.startsWith("school:")
            : role ? value.startsWith("school:") : false;
        for (const option of scope.options) option.disabled = !allowed(option.value);
        if (!scope.selectedOptions.length || scope.selectedOptions[0].disabled)
          scope.value = [...scope.options].find((o) => !o.disabled)?.value || "";
        syncOrganization();
      };
      form.elements.namedItem("role").onchange = syncRoleScope;
      syncRoleScope();
      scope.onchange = syncOrganization;
      syncOrganization();
      form.elements.namedItem("revision").value = user?.revision || "";
      form.elements.namedItem("grantId").value = user?.grantId || "";
      document.querySelector("[data-dialog-notice]").textContent = user
        ? "سيُحفظ التعديل في قاعدة البيانات مع سجل تدقيق."
        : "سيُنشأ حساب حقيقي بكلمة المرور الأولية المعتمدة. الأدوار المدرسية تتطلب اختيار مدرسة مسجلة.";
    } catch (error) {
      showError(error.message || "تعذر تحميل نطاقات الحسابات.");
      return;
    }
  }
  dialog.showModal();
  form.elements.namedItem("name").focus();
  } finally {
    userDialogOpening = false;
  }
}
function initializeConfiguration() {
  const config = window.AWN_CONFIG || { apiBaseUrl: "", demoMode: false };
  const demoMode = config.demoMode === true && !config.apiBaseUrl;
  const apiConfigured = Boolean(config.apiBaseUrl);
  // An account without a display name greets by its job, not by its username.
  const displayName = session.name && session.name !== session.username ? session.name : "مسؤول تقنية المعلومات";
  document.querySelectorAll("[data-admin-name]").forEach((element) => {
    element.textContent = displayName;
  });
  const todayText = AwnUtils.formatDate(new Date().toISOString(), { dateStyle: "full" });
  document.querySelector("[data-current-date]").textContent = todayText;
  const bannerContent = document.querySelector(".admin-banner__content");
  if (bannerContent && !bannerContent.parentElement.querySelector(".admin-banner__date")) {
    const chip = document.createElement("span");
    chip.className = "ph-date admin-banner__date";
    chip.innerHTML = '<span class="material-symbols-outlined" aria-hidden="true">calendar_today</span><span></span>';
    chip.lastElementChild.textContent = todayText;
    bannerContent.after(chip);
  }
  document.querySelector("[data-mode-label]").textContent = demoMode
    ? "وضع تجريبي"
    : apiConfigured
      ? "وضع الربط"
      : "تهيئة مطلوبة";
  document.querySelector("[data-api-state]").textContent = apiConfigured
    ? "عنوان API مضبوط"
    : demoMode
      ? "تجريبي"
      : "غير مضبوط";
  document.querySelector("[data-api-heading]").textContent = apiConfigured
    ? "عنوان خدمة API مضبوط"
    : demoMode
      ? "الواجهة تعمل في وضع تجريبي"
      : "خدمة API غير مهيأة";
  document.querySelector("[data-api-description]").textContent = apiConfigured
    ? "تم ضبط العنوان؛ لم يُجرَ فحص اتصال بالخادم."
    : demoMode
      ? "البيانات محلية وغير معتمدة كسجلات رسمية."
      : "لا يمكن تحميل بيانات الإدارة حتى ضبط عنوان API.";
  document.querySelector("[data-system-mode]").textContent = demoMode
    ? "تجريبي — تخزين محلي"
    : apiConfigured
      ? "ربط — الوظائف غير الموصولة معطّلة"
      : "الإنتاج — الخادم غير مهيأ";
  document.querySelector("[data-system-api]").textContent = config.apiBaseUrl || "غير مضبوط";
  document.querySelector("[data-system-users]").textContent = apiConfigured
    ? "API: /api/admin/users"
    : demoMode
      ? "سجلات عرض تجريبية"
      : "غير متاح — يلزم ربط API";
  document.querySelector("[data-system-audit]").textContent = demoMode
    ? "محلي تجريبي — غير رسمي"
    : apiConfigured
      ? "غير مربوط — يلزم حفظه والتحقق منه على الخادم"
      : "غير متاح";
}
document.addEventListener("click", async (event) => {
  const target = event.target;
  const viewButton = target.closest("[data-view]");
  if (viewButton) return setView(viewButton.dataset.view);
  if (target.closest("[data-go-users]")) return setView("users");
  if (target.closest("[data-filter-missing-org]")) {
    organizationFilter = "__missing__";
    document.querySelector("[data-organization-filter]").value = organizationFilter;
    setView("users");
    renderUsers();
    return;
  }
  if (target.closest("[data-sidebar-toggle]"))
    return document.querySelector("#admin-sidebar").classList.contains("is-open")
      ? closeSidebar()
      : openSidebar();
  if (target.closest("[data-sidebar-close]")) return closeSidebar();
  if (target.closest("[data-admin-logout]")) return;
  if (target.closest("[data-dialog-close]")) return requestUserDialogClose();
  if (target.closest("[data-quick-add-user]")) {
    setView("users");
    return openUserDialog(null);
  }
  if (target.closest("[data-add-user]")) return openUserDialog(null);
  if (target.closest("[data-export-users]")) return exportUsers();
  if (target.closest("[data-export-audit]")) return exportAudit();
  const action = target.closest("[data-user-action]");

  if (!action) return;
  const user = users.find((item) => String(item.id) === action.dataset.userId);
  if (!user) return;
  if (action.dataset.userAction === "edit") return openUserDialog(user);
  if (action.dataset.userAction === "reset") {
    if (!window.confirm("ستصدر كلمة مرور مؤقتة جديدة لحساب " + user.name + "، وتنتهي جلساته المفتوحة، ويُطلب منه تغييرها عند الدخول. هل تريد المتابعة؟")) return;
    action.disabled = true;
    try {
      const result = AwnUtils.unwrap(await adminService.resetPassword(user.id));
      showTemporaryPassword(user.username, result?.temporaryPassword);
      status.textContent = "أُصدرت كلمة مرور مؤقتة للحساب.";
    } catch (error) {
      showError(error.message || "تعذر إعادة تعيين كلمة المرور.");
    } finally {
      action.disabled = false;
    }
    return;
  }
  if (action.dataset.userAction === "toggle") {
    const nextIsActive = user.isActive === false;
    if (!nextIsActive && user.username === session.username) {
      showError("لا يمكن إيقاف الحساب المستخدم حاليًا.");
      return;
    }
    if (!nextIsActive && !window.confirm("سيُوقف هذا الحساب ولن يستطيع الوصول. هل تريد المتابعة؟")) return;
    action.disabled = true;
    try {
      AwnUtils.unwrap(await adminService.setUserStatus(user.id, nextIsActive, user.revision));
      status.textContent = nextIsActive ? "تم تفعيل الحساب." : "تم إيقاف الحساب.";
      await refreshUsers();
    } catch (error) {
      showError("تعذر تحديث الحساب. لم يتم تأكيد التغيير من الخدمة.");
      console.error("Admin status update failed", error);
    } finally {
      action.disabled = false;
    }
  }
});

document.querySelector("[data-user-search]").addEventListener("input", (event) => {
  query = event.target.value;
  usersPage = 1;
  renderUsers();
});
document.querySelector("[data-role-filter]").addEventListener("change", (event) => {
  roleFilter = event.target.value;
  usersPage = 1;
  renderUsers();
});
document.querySelector("[data-status-filter]").addEventListener("change", (event) => {
  statusFilter = event.target.value;
  usersPage = 1;
  renderUsers();
});
document.querySelector("[data-organization-filter]").addEventListener("change", (event) => {
  organizationFilter = event.target.value;
  usersPage = 1;
  renderUsers();
});
document.querySelector("[data-users-pager]").addEventListener("click", (event) => {
  const step = event.target.closest("[data-users-page]")?.dataset.usersPage;
  if (!step) return;
  usersPage += step === "next" ? 1 : -1;
  renderUsers();
  document.querySelector(".admin-toolbar--users").scrollIntoView({ block: "start" });
});
document.querySelector("[data-audit-search]").addEventListener("input", (event) => {
  auditQuery = event.target.value;
  renderAudit();
});
document.querySelector("[data-audit-more]").addEventListener("click", (event) => loadMoreAudit(event.currentTarget));
document.querySelector("[data-audit-action-filter]").addEventListener("change", (event) => {
  auditActionFilter = event.target.value;
  renderAudit();
});
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (userDialogBusy || !form.reportValidity()) return;
  const formError = document.querySelector("[data-form-error]");
  formError.hidden = true;
  const formData = new FormData(form);
  const values = Object.fromEntries(formData.entries());
  if (connectedMode && values.role === "admin") {
    values.departments = formData.getAll("departments");
    if (!values.departments.length) {
      formError.textContent = "اختر قسمًا واحدًا على الأقل لحساب الآدمن.";
      formError.hidden = false;
      return;
    }
  } else delete values.departments;
  const save = document.querySelector("[data-save-user]");
  const controls = [...form.querySelectorAll("input, select, textarea, button, fieldset")].map(control => [control, control.disabled]);
  userDialogBusy = true;
  dialog.setAttribute("aria-busy", "true");
  controls.forEach(([control]) => { control.disabled = true; });
  try {
    if (editingUserId) {
      AwnUtils.unwrap(await adminService.updateUser(editingUserId, values));
      status.textContent = "تم حفظ تعديلات الحساب.";
    } else {
      const created = AwnUtils.unwrap(await adminService.createUser(values));
      if (created?.temporaryPassword) showTemporaryPassword(values.username, created.temporaryPassword);
      status.textContent =
        window.AWN_CONFIG?.demoMode === true
          ? "أضيف سجل المستخدم إلى بيانات العرض."
          : "أُرسل طلب إنشاء المستخدم إلى خدمة الإدارة.";
    }
    window.AwnUnsavedDrafts?.markClean(form);
    dialog.close();
    await refreshUsers();
  } catch (error) {
    formError.textContent =
      error.message === "ADMIN_USERNAME_EXISTS"
        ? "اسم الدخول مستخدم بالفعل."
        : error.message === "ADMIN_USER_VALIDATION_FAILED"
          ? "تحقق من الاسم واسم الدخول والدور والجهة."
          : connectedMode
            ? error.message || "تعذر حفظ الحساب."
            : "تعذر حفظ الحساب. تحقق من خدمة الإدارة.";
    formError.hidden = false;
  } finally {
    controls.forEach(([control, wasDisabled]) => { control.disabled = wasDisabled; });
    userDialogBusy = false;
    dialog.removeAttribute("aria-busy");
  }
});
dialog.addEventListener("click", (event) => {
  if (event.target === dialog) requestUserDialogClose();
});
dialog.addEventListener("cancel", (event) => {
  event.preventDefault();
  requestUserDialogClose();
});

dialog.addEventListener("close", () => {
  editingUserId = null;
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && document.querySelector("#admin-sidebar").classList.contains("is-open"))
    closeSidebar();
});
initializeConfiguration();
applyDepartments();
await refreshUsers();

if (connectedMode) {
  try {
    accountOptions = await AwnHttp.data("/api/admin/users/options");
  } catch {
    accountOptions = { canManage: false, scopes: [] };
  }
  document.querySelector("[data-add-user]").disabled = !accountOptions.canManage;
  if (!errors.textContent) {
    document.querySelector("[data-api-state]").textContent = "متصل";
    document.querySelector("[data-api-heading]").textContent = "الحسابات محمّلة من قاعدة البيانات";
    document.querySelector("[data-api-description]").textContent =
      "الدخول وقراءة الحسابات مرتبطان بالخادم. بقية الخدمات تُفعّل بالتتابع.";
  }
  document.querySelector("[data-system-mode]").textContent = "ربط حقيقي — إدارة الحسابات";
}

if (AWN_CONFIG.demoMode) window.AwnPeople?.mount();

if (AWN_CONFIG.demoMode) window.AwnEnrollments?.mount();

if (AWN_CONFIG.demoMode) window.AwnSchoolLinks?.mount();

if (AWN_CONFIG.demoMode) window.AwnTimetable?.mount();

// إسنادات الأدوار تُدار مباشرة من نافذة إدارة الحسابات (قسم IT)

if (!AWN_CONFIG.demoMode) {
  for (const id of ["school-management", "data-exchange", "grade-reopening", "grading-policies"]) {
    document.querySelectorAll(`[data-view="${id}"],[data-panel="${id}"]`).forEach((n) => (n.hidden = true));
  }
}

if (!AWN_CONFIG.demoMode) {
  const options = Object.entries(AwnRoles.definitions);
  for (const select of document.querySelectorAll('[name="role"],[data-role-filter]')) {
    for (const [key, role] of options) {
      
      if (![...select.options].some((o) => o.value === key)) select.add(new Option(role.label, key));
    }
  }
  const banner = document.querySelector('[data-panel="overview"]');
  document
    .querySelectorAll("[data-admin-role-label]")
    .forEach((n) => (n.textContent = AwnRoles.definitions[AwnSession.current().role].label));
  const initialAdminView = new URLSearchParams(location.search).get("view");
  if (initialAdminView) setView(initialAdminView);
  else document.querySelector(".admin-main")?.classList.add("admin-main--home");
}
