-- Admin departments (migration 070): an admin grant works only in its departments.
-- Every fixture write is rolled back, so it may run on any migrated database:
--   sqlcmd -S localhost -d Awn -E -C -b -f 65001 -i database/tests/TEST-ADMIN-DEPARTMENTS.sql
SET NOCOUNT ON;
SET XACT_ABORT ON;
IF @@TRANCOUNT <> 0 THROW 52790, 'Use a session without an open transaction.', 1;
IF OBJECT_ID(N'security.UserRoleDepartment') IS NULL THROW 52791, 'Migration 070 is not applied.', 1;

-- The map stays honest: every admin permission belongs to a department or is named here as 'all' only,
-- and no department lists a permission the admin role lacks.
DECLARE @allOnly TABLE(Code varchar(120) PRIMARY KEY);
INSERT @allOnly VALUES('appointments.manage'),('appointments.request'),('behavior.manage'),('behavior.read'),
 ('circulars.manage'),('communications.manage'),('incidents.manage'),('incidents.read');
IF EXISTS(SELECT 1 FROM security.RolePermission rp JOIN security.Role r ON r.RoleId=rp.RoleId AND r.Code='admin'
  JOIN security.Permission p ON p.PermissionId=rp.PermissionId
  WHERE NOT EXISTS(SELECT 1 FROM security.DepartmentPermission dp WHERE dp.PermissionId=rp.PermissionId)
    AND NOT EXISTS(SELECT 1 FROM @allOnly a WHERE a.Code=p.Code))
 THROW 52792, 'An admin permission has no department; map it in a migration or name it as all-only here.', 1;
IF EXISTS(SELECT 1 FROM security.DepartmentPermission dp WHERE NOT EXISTS(SELECT 1 FROM security.RolePermission rp JOIN security.Role r ON r.RoleId=rp.RoleId AND r.Code='admin' WHERE rp.PermissionId=dp.PermissionId))
 THROW 52793, 'A department lists a permission the admin role does not hold.', 1;
IF EXISTS(SELECT 1 FROM security.UserRole ur JOIN security.Role r ON r.RoleId=ur.RoleId AND r.Code='admin'
  WHERE ur.Status='active' AND NOT EXISTS(SELECT 1 FROM security.UserRoleDepartment d WHERE d.UserRoleId=ur.UserRoleId))
 THROW 52794, 'An active admin grant has no department and can do nothing.', 1;

BEGIN TRANSACTION;
DECLARE @school uniqueidentifier=(SELECT TOP(1) SchoolId FROM core.School WHERE Status='active' ORDER BY SchoolId);
IF @school IS NULL THROW 52795, 'The test needs one active school.', 1;
DECLARE @u uniqueidentifier=NEWID(),@g uniqueidentifier=NEWID(),@t uniqueidentifier=NEWID(),@tg uniqueidentifier=NEWID();
INSERT security.UserAccount(UserId,Username,NormalizedUsername,Status) VALUES
 (@u,N'qa.dept.isolation',N'QA.DEPT.ISOLATION','active'),(@t,N'qa.dept.teacher',N'QA.DEPT.TEACHER','active');
INSERT security.UserRole(UserRoleId,UserId,RoleId,ValidFrom) SELECT @g,@u,RoleId,DATEADD(day,-1,SYSUTCDATETIME()) FROM security.Role WHERE Code='admin';

DECLARE @results TABLE(Step nvarchar(120),Expected bit,Actual bit);
-- No department: nothing at all.
INSERT @results SELECT N'no department: hr', 0, security.HasSchoolPermission(@u,@school,'profiles.employees.manage');
INSERT @results SELECT N'no department: shared', 0, security.HasSchoolPermission(@u,@school,'workspace.read');

-- HR only.
INSERT security.UserRoleDepartment(UserRoleId,DepartmentCode) VALUES(@g,'hr');
INSERT @results SELECT N'hr: own permission', 1, security.HasSchoolPermission(@u,@school,'profiles.employees.manage');
INSERT @results SELECT N'hr: shared permission', 1, security.HasSchoolPermission(@u,@school,'workspace.read');
INSERT @results SELECT N'hr: finance', 0, security.HasSchoolPermission(@u,@school,'finance.manage');
INSERT @results SELECT N'hr: accounts (IT)', 0, security.HasSchoolPermission(@u,@school,'users.manage');
INSERT @results SELECT N'hr: admissions', 0, security.HasSchoolPermission(@u,@school,'admissions.manage');
INSERT @results SELECT N'hr: all-only behaviour', 0, security.HasSchoolPermission(@u,@school,'behavior.read');

-- A per-grant allow is still an explicit exception, and a deny still wins.
INSERT security.RolePermissionScope(UserRoleId,PermissionId,Effect,Reason,ValidFrom,GrantedByUserId)
SELECT @g,PermissionId,'allow',N'test',DATEADD(minute,-1,SYSUTCDATETIME()),@u FROM security.Permission WHERE Code='finance.read';
INSERT security.RolePermissionScope(UserRoleId,PermissionId,Effect,Reason,ValidFrom,GrantedByUserId)
SELECT @g,PermissionId,'deny',N'test',DATEADD(minute,-1,SYSUTCDATETIME()),@u FROM security.Permission WHERE Code='leave.decide';
INSERT @results SELECT N'hr + allow finance.read', 1, security.HasSchoolPermission(@u,@school,'finance.read');
INSERT @results SELECT N'hr + deny leave.decide', 0, security.HasSchoolPermission(@u,@school,'leave.decide');

-- Two departments.
INSERT security.UserRoleDepartment(UserRoleId,DepartmentCode) VALUES(@g,'finance');
INSERT @results SELECT N'hr+finance: finance', 1, security.HasSchoolPermission(@u,@school,'finance.manage');
INSERT @results SELECT N'hr+finance: accounts (IT)', 0, security.HasSchoolPermission(@u,@school,'users.manage');

-- 'all' is the unrestricted admin, still under its deny rows.
INSERT security.UserRoleDepartment(UserRoleId,DepartmentCode) VALUES(@g,'all');
INSERT @results SELECT N'all: accounts (IT)', 1, security.HasSchoolPermission(@u,@school,'users.manage');
INSERT @results SELECT N'all: behaviour', 1, security.HasSchoolPermission(@u,@school,'behavior.read');
INSERT @results SELECT N'all: deny still wins', 0, security.HasSchoolPermission(@u,@school,'leave.decide');

-- Other roles are unchanged: a teacher needs no department.
INSERT security.UserRole(UserRoleId,UserId,RoleId,OrganizationId,SchoolId,ValidFrom)
SELECT @tg,@t,r.RoleId,s.OrganizationId,s.SchoolId,DATEADD(day,-1,SYSUTCDATETIME()) FROM security.Role r CROSS JOIN core.School s WHERE r.Code='teacher' AND s.SchoolId=@school;
INSERT @results SELECT N'teacher: own permission', 1, security.HasSchoolPermission(@t,@school,'grades.enter');
INSERT @results SELECT N'teacher: admin permission', 0, security.HasSchoolPermission(@t,@school,'finance.manage');

DECLARE @failed int=(SELECT COUNT(*) FROM @results WHERE Expected<>Actual);
SELECT CASE WHEN Expected=Actual THEN 'PASS' ELSE 'FAIL' END AS Result,Step,Expected,Actual FROM @results;
ROLLBACK TRANSACTION;
IF @failed>0 THROW 52796, 'Admin department isolation failed; see the FAIL rows.', 1;
PRINT 'PASS admin department isolation';
