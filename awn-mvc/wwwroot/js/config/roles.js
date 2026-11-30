/* Role, route and permission definitions are shared by every entry point. */
(() => {
  const common = [
    { id: 'view-feedback', label: 'الملاحظات والشكاوى', icon: 'feedback', group: 'الدعم والمعلومات' },
    { id: 'view-about', label: 'عن المدرسة', icon: 'info' },
  ];
  const item = (id, label, icon, extra = {}) => ({ id, label, icon, ...extra });
  const definitions = {
    admin: { label: 'مسؤول النظام', permissions: ['users:read', 'users:write', 'audit:read'], navigation: [item('overview','نظرة عامة (IT)','dashboard',{group:'قسم تقنية المعلومات (IT)',department:'it'}),item('users','إدارة حسابات المنظومة','groups',{department:'it'}),item('dept-admissions','قسم القبول والتسجيل','how_to_reg',{group:'أقسام إدارة المدرسة',department:'admissions'}),item('dept-finance','قسم المالية والرواتب','payments',{department:'finance'}),item('dept-hr','قسم الموارد البشرية (HR)','badge',{department:'hr'})] },
    principal: { label: 'مدير المدرسة', permissions: ['attendance:read','school:read','teachers:read','leaves:decide','feedback:manage','about:write'], navigation: [item('view-dashboard','نظرة عامة','dashboard'),item('view-teachers','الكادر التعليمي','badge',{group:'الإدارة المدرسية'}),item('view-approvals','الاعتمادات','fact_check',{badgeId:'leaveRequestBadge'}),item('view-grade-approvals','اعتماد ونشر العلامات','verified'),item('view-school-attendance','دوام الطلبة والموظفين','groups'),item('view-cover-classes','حصص التغطية','event_repeat'),item('view-incidents','الوقائع والمتابعة','assignment_late'),item('view-circulars','التعاميم المدرسية','campaign'),item('view-reports','التقارير الشاملة','analytics'),...common] },
    supervisor: { label: 'المشرف التربوي', permissions: ['schools:read','visits:write','evaluations:write','feedback:manage'], navigation: [item('view-dashboard','نظرة عامة','dashboard'),item('view-schools','المدارس التابعة','school',{group:'الإشراف التربوي'}),item('view-visits','الزيارات الميدانية','directions_car'),item('view-evaluations','تقييم المعلمين','grading'),item('view-grade-approvals','تدقيق العلامات','fact_check'),item('view-plans','متابعة الخطط الدراسية','menu_book'),item('view-circulars','التعاميم المدرسية','campaign'),item('view-reports','تقارير الإشراف التربوي','analytics'),...common] },
    teacher: { label: 'المعلم', permissions: ['attendance:read','assignments:read','assignments:create','attendance:write','behavior:write','plans:write','grades:write','leaves:create'], navigation: [item('view-dashboard','الرئيسية','dashboard'),item('view-lesson-plans','الخطط الفصلية','calendar_month',{group:'التخطيط الأكاديمي'}),item('view-daily-plans','الخطط اليومية','edit_calendar'),item('view-attendance','الحضور والغياب','how_to_reg',{group:'متابعة التعلّم'}),item('view-grades','سجل العلامات','grade'),item('view-assignments','الواجبات والتصحيح','assignment'),item('view-schedule','الجدول الدراسي','calendar_view_week'),item('view-students','سجل الطلاب','school'),item('view-teacher-profile','ملفي الوظيفي','workspace_premium'),item('view-supervision','المتابعة الإشرافية','fact_check'),item('view-circulars','التعاميم المدرسية','campaign'),item('view-leave-requests','طلب إجازة / مغادرة','event_available'),...common.map(entry => entry.id === 'view-feedback' ? {...entry, label: 'مركز التواصل', icon: 'forum'} : entry)] },
    student: { label: 'الطالب', permissions: ['assignments:read','assignments:complete','results:read'], navigation: [item('view-dashboard','ملخص الأداء','dashboard'),item('view-schedule','الجدول الدراسي','calendar_month',{group:'مساحتي الدراسية'}),item('view-assignments','الواجبات والمهام','assignment'),item('view-grades','العلامات والنتائج','grade'),item('view-resources','المكتبة الرقمية','local_library'),item('view-circulars','التعاميم المدرسية','campaign'),...common] },
    parent: { label: 'ولي الأمر', permissions: ['children:read','attendance:read','results:read','notifications:read'], navigation: [item('view-dashboard','نظرة عامة','dashboard'),item('view-children','الأبناء المسجلين','groups',{group:'متابعة الأبناء'}),item('view-fees','الرسوم والأقساط','payments'),item('view-transport','النقل المدرسي','directions_bus'),item('view-appointments','مواعيد المعلمين','event_available'),item('view-attendance','الغياب والسلوك','how_to_reg'),item('view-grades','الشهادات والعلامات','grade'),item('view-communication','التواصل مع المدرسة','forum'),item('view-calendar','التقويم المدرسي','event_note'),item('view-circulars','التعاميم المدرسية','campaign'),...common] },
  };
  const operations = Object.freeze([]);
  for (const [key, role] of Object.entries(definitions)) {
    role.page = `${key}-dashboard.html`;
    role.permissions = Object.freeze([...role.permissions, 'feedback:create']);
    role.navigation = Object.freeze(role.navigation.map((entry) => Object.freeze({ ...entry })));
    Object.freeze(role);
  }
  const roles = Object.freeze(definitions);
  const pageRole = () => Object.keys(roles).find((role) => roles[role].page === location.pathname.split('/').pop()) || null;
  function can(permission, role = window.AwnSession?.current()?.role) { return Boolean(roles[role]?.permissions.includes(permission)); }
  // Admin departments (migration 070). The server enforces them; pages only show where an admin belongs.
  // Without a department list (demo mode, other roles) everything stays as the role defines it.
  function inDepartment(department, user = window.AwnSession?.current()) {
    const held = user?.role === 'admin' && Array.isArray(user.departments) ? user.departments : null;
    return !department || !held || held.includes('all') || held.includes(department);
  }
  function worksOutsideIt(user = window.AwnSession?.current()) {
    const held = user?.role === 'admin' && Array.isArray(user.departments) ? user.departments : null;
    return !held || held.some((department) => department !== 'it');
  }
  // The title an account goes by: an admin in one department is that department, not "مسؤول النظام".
  const departmentTitles = Object.freeze({ it: 'قسم تقنية المعلومات (IT)', admissions: 'قسم القبول والتسجيل', finance: 'قسم المالية والرواتب', hr: 'قسم الموارد البشرية (HR)', services: 'قسم الخدمات المدرسية', platform: 'إدارة المنصة والتراخيص' });
  function roleLabelFor(user, role = user?.role) {
    const held = role === 'admin' && Array.isArray(user?.departments) ? user.departments : [];
    return held.length === 1 && departmentTitles[held[0]] ? departmentTitles[held[0]] : roles[role]?.label || '';
  }
  // The page an account opens after sign-in: an admin without IT goes to the school departments page.
  function dashboardFor(user) {
    if (!user || !roles[user.role]) return 'index.html';
    return user.role === 'admin' && !inDepartment('it', user) ? 'admin-operations.html' : roles[user.role].page;
  }
  // The role's navigation without the items of other departments; a group heading moves to the first item kept.
  function navigationFor(role, user = window.AwnSession?.current()) {
    const items = roles[role]?.navigation || [];
    const kept = [];
    let group = null, shown = null;
    for (const entry of items) {
      if (entry.group) group = entry.group;
      if (!inDepartment(entry.department, user)) continue;
      const { group: _own, ...rest } = entry;
      kept.push(group && group !== shown ? { ...rest, group } : rest);
      shown = group;
    }
    return kept;
  }
  function requirePermission(permission) { if (!can(permission)) throw new Error('FORBIDDEN'); }
  window.AwnRoles = Object.freeze({ definitions: roles, operations, pageRole, can, requirePermission, inDepartment, worksOutsideIt, dashboardFor, navigationFor, roleLabelFor, departmentTitles, dashboards: Object.freeze(Object.fromEntries(Object.entries(roles).map(([key, role]) => [key, role.page]))) });
})();
