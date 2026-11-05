/* Role, route and permission definitions are shared by every entry point. */
(() => {
  const common = [
    { id: 'view-feedback', label: 'الملاحظات والشكاوى', icon: 'feedback', group: 'الدعم والمعلومات' },
    { id: 'view-about', label: 'عن المدرسة', icon: 'info' },
  ];
  const item = (id, label, icon, extra = {}) => ({ id, label, icon, ...extra });
  const definitions = {
    admin: { label: 'مسؤول النظام', permissions: ['users:read', 'users:write', 'audit:read'], navigation: [item('overview','نظرة عامة','dashboard'),item('users','إدارة المستخدمين','groups'),item('school-management','إدارة المدارس والتشغيل','domain',{group:'الإدارة والتشغيل'}),item('data-exchange','استيراد وتصدير OpenEMIS','sync_alt'),item('activity','سجل النشاط','history'),item('system','حالة الربط','settings'),item('grade-reopening','طلبات فتح قفل النتائج','lock_open'),item('grading-policies','أنظمة التقييم','tune')] },
    principal: { label: 'مدير المدرسة', permissions: ['attendance:read','school:read','teachers:read','leaves:decide','feedback:manage','about:write'], navigation: [item('view-dashboard','نظرة عامة','dashboard'),item('view-teachers','الكادر التعليمي','badge',{group:'الإدارة المدرسية'}),item('view-approvals','الاعتمادات','fact_check',{badgeId:'leaveRequestBadge'}),item('view-grade-approvals','اعتماد ونشر العلامات','verified'),item('view-school-attendance','دوام الطلبة والموظفين','groups'),item('view-cover-classes','حصص التغطية','event_repeat'),item('view-incidents','الوقائع والمتابعة','assignment_late'),item('view-circulars','التعاميم المدرسية','campaign'),item('view-reports','التقارير الشاملة','analytics'),...common] },
    supervisor: { label: 'المشرف التربوي', permissions: ['schools:read','visits:write','evaluations:write','feedback:manage'], navigation: [item('view-dashboard','نظرة عامة','dashboard'),item('view-schools','المدارس التابعة','school',{group:'الإشراف التربوي'}),item('view-visits','الزيارات الميدانية','directions_car'),item('view-evaluations','تقييم المعلمين','grading'),item('view-grade-approvals','تدقيق العلامات','fact_check'),item('view-plans','متابعة الخطط الدراسية','menu_book'),item('view-circulars','التعاميم المدرسية','campaign'),item('view-reports','تقارير الإشراف التربوي','analytics'),...common] },
    teacher: { label: 'المعلم', permissions: ['attendance:read','assignments:read','assignments:create','attendance:write','behavior:write','plans:write','grades:write','leaves:create'], navigation: [item('view-dashboard','الرئيسية','dashboard'),item('view-lesson-plans','الخطط الفصلية','calendar_month',{group:'التخطيط الأكاديمي'}),item('view-daily-plans','الخطط اليومية','edit_calendar'),item('view-attendance','الحضور والغياب','how_to_reg',{group:'متابعة التعلّم'}),item('view-grades','سجل العلامات','grade'),item('view-assignments','الواجبات والتصحيح','assignment'),item('view-schedule','الجدول الدراسي','calendar_view_week'),item('view-students','سجل الطلاب','school'),item('view-teacher-profile','ملفي الوظيفي','workspace_premium'),item('view-supervision','المتابعة الإشرافية','fact_check'),item('view-circulars','التعاميم المدرسية','campaign'),item('view-leave-requests','طلب إجازة / مغادرة','event_available'),...common.map(entry => entry.id === 'view-feedback' ? {...entry, label: 'مركز التواصل', icon: 'forum'} : entry)] },
    student: { label: 'الطالب', permissions: ['assignments:read','assignments:complete','results:read'], navigation: [item('view-dashboard','ملخص الأداء','dashboard'),item('view-schedule','الجدول الدراسي','calendar_month',{group:'مساحتي الدراسية'}),item('view-assignments','الواجبات والمهام','assignment'),item('view-grades','العلامات والنتائج','grade'),item('view-resources','المكتبة الرقمية','local_library'),item('view-circulars','التعاميم المدرسية','campaign'),...common] },
    parent: { label: 'ولي الأمر', permissions: ['children:read','attendance:read','results:read','notifications:read'], navigation: [item('view-dashboard','نظرة عامة','dashboard'),item('view-children','الأبناء المسجلين','groups',{group:'متابعة الأبناء'}),item('view-fees','الرسوم والأقساط','payments'),item('view-transport','النقل المدرسي','directions_bus'),item('view-appointments','مواعيد المعلمين','event_available'),item('view-attendance','الغياب والسلوك','how_to_reg'),item('view-grades','الشهادات والعلامات','grade'),item('view-communication','التواصل مع المدرسة','forum'),item('view-calendar','التقويم المدرسي','event_note'),item('view-circulars','التعاميم المدرسية','campaign'),...common] },
  };
  if(document.querySelector('meta[name="awn-demo-mode"]')?.content !== 'true') {
    const operational={platform_owner:'إدارة المنصة',organization_owner:'مالك المؤسسة التعليمية',school_admin:'مسؤول إعداد المدرسة',finance_officer:'المالية',hr_officer:'الموارد البشرية',payroll_officer:'الرواتب',admissions_officer:'القبول والتسجيل',receptionist:'الاستقبال',service_staff:'الخدمات العامة',clinic_staff:'العيادة',transport_officer:'النقل المدرسي'};
    for(const [key,label] of Object.entries(operational))definitions[key]={label,permissions:[],navigation:[]};
    definitions.admin.label='إدارة النظام التقنية';
    definitions.admin.navigation=definitions.admin.navigation.filter(item=>['overview','users','activity','system'].includes(item.id)).map(item=>item.id==='activity'?{...item,group:'الأمان والتدقيق'}:item);
  }
  const operations=Object.freeze(['school_admin','hr_officer','admissions_officer','finance_officer','payroll_officer','receptionist','service_staff','clinic_staff','transport_officer'].filter(role=>definitions[role]));
  for (const [key, role] of Object.entries(definitions)) {
    role.page = operations.includes(key) ? "operations-dashboard.html" : `${key}-dashboard.html`;
    role.permissions = Object.freeze([...role.permissions, 'feedback:create']);
    role.navigation = Object.freeze(role.navigation.map((entry) => Object.freeze({ ...entry })));
    Object.freeze(role);
  }
  const roles = Object.freeze(definitions);
  const pageRole = () => location.pathname.split('/').pop()==='operations-dashboard.html' ? 'operations' : Object.keys(roles).find((role) => roles[role].page === location.pathname.split('/').pop()) || null;
  function can(permission, role = window.AwnSession?.current()?.role) { return Boolean(roles[role]?.permissions.includes(permission)); }
  function requirePermission(permission) { if (!can(permission)) throw new Error('FORBIDDEN'); }
  window.AwnRoles = Object.freeze({ definitions: roles, operations, pageRole, can, requirePermission, dashboards: Object.freeze(Object.fromEntries(Object.entries(roles).map(([key, role]) => [key, role.page]))) });
})();
