SET XACT_ABORT ON;
SET NOCOUNT ON;
IF COL_LENGTH('people.EmployeeProfile','Specialization') IS NULL
  ALTER TABLE people.EmployeeProfile ADD Specialization nvarchar(160) NULL;
IF COL_LENGTH('academic.TeachingAssignment','WeeklyPeriods') IS NULL
  ALTER TABLE academic.TeachingAssignment ADD WeeklyPeriods int NULL
    CONSTRAINT CK_TeachingAssignment_WeeklyPeriods CHECK(WeeklyPeriods BETWEEN 1 AND 50);
INSERT security.RolePermission(RoleId,PermissionId)
SELECT r.RoleId,p.PermissionId FROM security.Role r CROSS JOIN security.Permission p
WHERE r.Code='principal' AND p.Code='teaching.manage'
AND NOT EXISTS(SELECT 1 FROM security.RolePermission x WHERE x.RoleId=r.RoleId AND x.PermissionId=p.PermissionId);
