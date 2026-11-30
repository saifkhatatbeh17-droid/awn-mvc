SET XACT_ABORT ON;
SET NOCOUNT ON;
-- The school runs its set-up (school year, terms, grades, sections, timetable times, placing students in
-- sections, grading policies and year end) from the admissions and registration department, which has
-- several people (reception, registrars). Migration 070 kept a separate set-up department; it is folded
-- into admissions here, and every admin grant that held it now holds admissions.
INSERT security.DepartmentPermission(DepartmentCode,PermissionId)
SELECT 'admissions',dp.PermissionId FROM security.DepartmentPermission dp
WHERE dp.DepartmentCode='setup'
  AND NOT EXISTS(SELECT 1 FROM security.DepartmentPermission a WHERE a.DepartmentCode='admissions' AND a.PermissionId=dp.PermissionId);

INSERT security.UserRoleDepartment(UserRoleId,DepartmentCode,GrantedByUserId,GrantedAtUtc)
SELECT d.UserRoleId,'admissions',d.GrantedByUserId,d.GrantedAtUtc FROM security.UserRoleDepartment d
WHERE d.DepartmentCode='setup'
  AND NOT EXISTS(SELECT 1 FROM security.UserRoleDepartment a WHERE a.UserRoleId=d.UserRoleId AND a.DepartmentCode IN('admissions','all'));
DELETE security.UserRoleDepartment WHERE DepartmentCode='setup';
DELETE security.DepartmentPermission WHERE DepartmentCode='setup';
DELETE security.Department WHERE Code='setup';
UPDATE security.Department SET Name=N'قسم القبول والتسجيل وتهيئة المدرسة' WHERE Code='admissions';

IF EXISTS(SELECT 1 FROM security.Permission p WHERE p.Code IN('school.manage','enrollments.manage','grading.policies.prepare','yearend.prepare','teaching.manage','supervision.assign')
          AND NOT EXISTS(SELECT 1 FROM security.DepartmentPermission dp WHERE dp.DepartmentCode='admissions' AND dp.PermissionId=p.PermissionId))
  THROW 52720,'The admissions department did not receive every set-up permission.',1;
GO
