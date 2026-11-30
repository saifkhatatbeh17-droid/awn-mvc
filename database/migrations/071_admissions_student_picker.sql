SET XACT_ABORT ON;
SET NOCOUNT ON;
-- The family links screen of the admissions department picks students through the enrolment options,
-- which read enrollments.read. Migration 070 left that permission to the setup department, so an
-- admissions-only admin could not link a student to a guardian.
INSERT security.DepartmentPermission(DepartmentCode,PermissionId)
SELECT 'admissions',p.PermissionId FROM security.Permission p
WHERE p.Code='enrollments.read'
  AND NOT EXISTS(SELECT 1 FROM security.DepartmentPermission dp WHERE dp.DepartmentCode='admissions' AND dp.PermissionId=p.PermissionId);
IF @@ROWCOUNT<>1 THROW 52710,'Expected to give enrollments.read to the admissions department.',1;
GO
