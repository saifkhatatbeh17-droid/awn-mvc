SET XACT_ABORT ON;
SET NOCOUNT ON;

INSERT security.Role(Code,Name,IsSystemRole)
SELECT v.Code,v.Name,1 FROM(VALUES
 ('school_admin',N'مسؤول إعداد المدرسة'),('organization_owner',N'مالك المؤسسة التعليمية'),
 ('payroll_officer',N'مسؤول الرواتب'),('receptionist',N'موظف الاستقبال'),('service_staff',N'موظف الخدمات'))v(Code,Name)
WHERE NOT EXISTS(SELECT 1 FROM security.Role r WHERE r.Code=v.Code);

INSERT security.Permission(Code,Description)
SELECT v.Code,v.Description FROM(VALUES
 ('academic.read',N'عرض الهيكل الأكاديمي'),('employee.self.read',N'عرض الملف والدوام الشخصي للموظف'),
 ('profiles.students.read',N'عرض ملفات الطلاب'),('profiles.students.manage',N'إدارة ملفات الطلاب'),
 ('profiles.guardians.read',N'عرض ملفات الأولياء'),('profiles.guardians.manage',N'إدارة ملفات الأولياء'),
 ('profiles.employees.read',N'عرض ملفات الموظفين'),('profiles.employees.manage',N'إدارة ملفات الموظفين'),
 ('enrollments.read',N'عرض التسجيلات'),('enrollments.manage',N'إدارة التسجيلات'),
 ('family.links.read',N'عرض روابط الأسرة'),('family.links.manage',N'إدارة روابط الأسرة'),
 ('teaching.read',N'عرض إسنادات التدريس'),('teaching.manage',N'إدارة إسنادات التدريس'),
 ('staff.attendance.manage',N'إدارة دوام الموظفين'),('workspace.read',N'عرض مساحة العمل المصرح بها')
)v(Code,Description) WHERE NOT EXISTS(SELECT 1 FROM security.Permission p WHERE p.Code=v.Code);

-- A technical account no longer acquires a school's business authority implicitly.
DELETE rp FROM security.RolePermission rp JOIN security.Role r ON r.RoleId=rp.RoleId
JOIN security.Permission p ON p.PermissionId=rp.PermissionId
WHERE r.Code IN('admin','platform_owner') AND p.Code NOT IN('users.read','users.manage','security.roles.manage','school.read','audit.read');

DECLARE @grants TABLE(RoleCode varchar(60),PermissionCode varchar(120));
INSERT @grants VALUES
 ('school_admin','school.read'),('school_admin','school.manage'),('school_admin','academic.read'),
 ('school_admin','teaching.read'),('school_admin','teaching.manage'),('school_admin','supervision.assign'),
 ('admissions_officer','school.read'),('admissions_officer','academic.read'),
 ('admissions_officer','profiles.students.read'),('admissions_officer','profiles.students.manage'),
 ('admissions_officer','profiles.guardians.read'),('admissions_officer','profiles.guardians.manage'),
 ('admissions_officer','enrollments.read'),('admissions_officer','enrollments.manage'),
 ('admissions_officer','family.links.read'),('admissions_officer','family.links.manage'),
 ('hr_officer','school.read'),('hr_officer','profiles.employees.read'),('hr_officer','profiles.employees.manage'),
 ('hr_officer','leave.decide'),('hr_officer','leave.balances.manage'),('hr_officer','staff.attendance.manage'),
 ('principal','academic.read'),('principal','teaching.read'),('principal','staff.attendance.manage'),
 ('payroll_officer','school.read'),('payroll_officer','payroll.read'),('payroll_officer','payroll.manage'),
 ('finance_officer','school.read'),('receptionist','school.read'),('service_staff','school.read'),
 ('clinic_staff','school.read'),('transport_officer','school.read'),
 ('organization_owner','school.read'),('platform_owner','workspace.read');

-- HR and payroll are separate functions. Existing HR accounts keep personnel/leave work.
DELETE rp FROM security.RolePermission rp JOIN security.Role r ON r.RoleId=rp.RoleId
JOIN security.Permission p ON p.PermissionId=rp.PermissionId
WHERE r.Code='hr_officer' AND p.Code IN('payroll.read','payroll.manage');

INSERT @grants SELECT Code,'workspace.read' FROM security.Role WHERE Code IN
 ('school_admin','organization_owner','finance_officer','hr_officer','payroll_officer','admissions_officer','receptionist','service_staff','clinic_staff','transport_officer');
INSERT @grants SELECT r.Code,p.Code FROM security.Role r CROSS JOIN(VALUES('leave.request'),('files.upload'),('employee.self.read'))p(Code)
WHERE r.Code IN('school_admin','principal','supervisor','teacher','finance_officer','hr_officer','payroll_officer','admissions_officer','receptionist','service_staff','clinic_staff','transport_officer');
INSERT security.RolePermission(RoleId,PermissionId)
SELECT r.RoleId,p.PermissionId FROM @grants g JOIN security.Role r ON r.Code=g.RoleCode
JOIN security.Permission p ON p.Code=g.PermissionCode
WHERE NOT EXISTS(SELECT 1 FROM security.RolePermission rp WHERE rp.RoleId=r.RoleId AND rp.PermissionId=p.PermissionId);
