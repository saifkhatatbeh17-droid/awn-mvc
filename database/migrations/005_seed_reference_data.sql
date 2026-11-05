SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET NUMERIC_ROUNDABORT OFF;
GO
SET NOCOUNT ON;
SET XACT_ABORT ON;
BEGIN TRY
  BEGIN TRANSACTION;
  IF OBJECT_ID(N'security.Role', N'U') IS NULL OR OBJECT_ID(N'security.Permission', N'U') IS NULL
    THROW 51000, 'Apply core identity migration before reference data.', 1;

  INSERT INTO security.Role (Code, Name, IsSystemRole)
  SELECT seed.Code, seed.Name, 1
  FROM (VALUES
    ('platform_owner', N'مالك المنصة'),
    ('admin', N'مسؤول النظام'),
    ('principal', N'مدير المدرسة'),
    ('supervisor', N'المشرف التربوي'),
    ('teacher', N'المعلم'),
    ('student', N'الطالب'),
    ('parent', N'ولي الأمر'),
    ('finance_officer', N'مسؤول المالية'),
    ('hr_officer', N'مسؤول الموارد البشرية'),
    ('clinic_staff', N'الطاقم الصحي'),
    ('admissions_officer', N'مسؤول القبول'),
    ('transport_officer', N'مسؤول النقل')
  ) AS seed(Code, Name)
  WHERE NOT EXISTS (SELECT 1 FROM security.Role existing WHERE existing.Code=seed.Code);

  INSERT INTO security.Permission (Code, Description)
  SELECT seed.Code, seed.Description
  FROM (VALUES
    ('school.read', N'عرض بيانات المدرسة'),
    ('school.manage', N'إدارة إعدادات المدرسة'),
    ('users.read', N'عرض حسابات المستخدمين'),
    ('users.manage', N'إنشاء وتعديل الحسابات'),
    ('security.roles.manage', N'إسناد الأدوار والصلاحيات'),
    ('students.read', N'عرض سجلات الطلبة'),
    ('students.manage', N'إدارة ملفات الطلبة وتسجيلهم'),
    ('guardians.manage', N'إدارة روابط أولياء الأمور والتفويض'),
    ('attendance.read', N'عرض الحضور'),
    ('attendance.record', N'تسجيل الحضور'),
    ('leave.request', N'إنشاء طلب إجازة'),
    ('leave.decide', N'اتخاذ قرار في طلب الإجازة'),
    ('assignments.read', N'عرض الواجبات'),
    ('assignments.submit', N'تسليم الواجبات'),
    ('assignments.manage', N'إدارة الواجبات والتصحيح'),
    ('grades.read', N'عرض النتائج المنشورة'),
    ('grades.enter', N'إدخال العلامات'),
    ('grades.review', N'تدقيق العلامات'),
    ('grades.publish', N'اعتماد ونشر العلامات'),
    ('grades.reopen', N'طلب أو اعتماد إعادة فتح العلامات'),
    ('finance.read', N'عرض الحسابات المالية'),
    ('finance.manage', N'إدارة الرسوم والدفعات'),
    ('payroll.read', N'عرض الرواتب'),
    ('payroll.manage', N'إدارة الرواتب'),
    ('transport.manage', N'إدارة النقل والأسطول'),
    ('clinic.read', N'عرض السجلات الطبية المقيدة'),
    ('clinic.manage', N'إدارة السجلات الطبية المقيدة'),
    ('communications.manage', N'إدارة التعاميم والمراسلات'),
    ('communications.read', N'عرض التعاميم الموجهة'),
    ('audit.read', N'عرض سجل التدقيق'),
    ('imports.manage', N'إدارة استيراد وتصدير البيانات')
  ) AS seed(Code, Description)
  WHERE NOT EXISTS (SELECT 1 FROM security.Permission existing WHERE existing.Code=seed.Code);

  INSERT INTO security.RolePermission (RoleId, PermissionId)
  SELECT role.RoleId, permission.PermissionId
  FROM (VALUES
    ('platform_owner','school.read'),('platform_owner','users.read'),('platform_owner','audit.read'),
    ('admin','users.read'),('admin','users.manage'),('admin','security.roles.manage'),('admin','school.read'),('admin','school.manage'),('admin','audit.read'),('admin','imports.manage'),
    ('principal','school.read'),('principal','students.read'),('principal','students.manage'),('principal','guardians.manage'),('principal','attendance.read'),('principal','leave.decide'),('principal','grades.review'),('principal','grades.publish'),('principal','grades.reopen'),('principal','communications.manage'),('principal','audit.read'),
    ('supervisor','school.read'),('supervisor','students.read'),('supervisor','grades.review'),('supervisor','communications.manage'),
    ('teacher','students.read'),('teacher','attendance.read'),('teacher','attendance.record'),('teacher','leave.request'),('teacher','assignments.manage'),('teacher','grades.enter'),('teacher','communications.manage'),
    ('student','assignments.read'),('student','assignments.submit'),('student','grades.read'),
    ('parent','attendance.read'),('parent','grades.read'),('parent','finance.read'),('parent','communications.read'),
    ('finance_officer','finance.read'),('finance_officer','finance.manage'),
    ('hr_officer','payroll.read'),('hr_officer','payroll.manage'),
    ('clinic_staff','clinic.read'),('clinic_staff','clinic.manage'),
    ('admissions_officer','students.read'),('admissions_officer','students.manage'),
    ('transport_officer','students.read'),('transport_officer','transport.manage')
  ) AS seed(RoleCode, PermissionCode)
  INNER JOIN security.Role role ON role.Code=seed.RoleCode
  INNER JOIN security.Permission permission ON permission.Code=seed.PermissionCode
  WHERE NOT EXISTS (SELECT 1 FROM security.RolePermission existing WHERE existing.RoleId=role.RoleId AND existing.PermissionId=permission.PermissionId);

  COMMIT TRANSACTION;
END TRY
BEGIN CATCH
  IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
  THROW;
END CATCH;
GO

