SET XACT_ABORT ON;

-- Carry existing operational permissions to the retained administrative role.
INSERT security.RolePermission(RoleId,PermissionId)
SELECT DISTINCT adminRole.RoleId,rp.PermissionId
FROM security.Role adminRole
CROSS JOIN security.Role sourceRole
JOIN security.RolePermission rp ON rp.RoleId=sourceRole.RoleId
JOIN security.Permission permission ON permission.PermissionId=rp.PermissionId
WHERE adminRole.Code='admin'
  AND sourceRole.Code IN('school_admin','hr_officer','payroll_officer','admissions_officer','finance_officer','receptionist','service_staff','clinic_staff','transport_officer','organization_owner','platform_owner')
  AND permission.Code NOT LIKE 'grades.%'
  AND permission.Code NOT IN('grading.policies.approve','plans.review','plans.approve')
  AND NOT EXISTS(SELECT 1 FROM security.RolePermission existing WHERE existing.RoleId=adminRole.RoleId AND existing.PermissionId=rp.PermissionId);

-- Preserve grants and identities for history, while ending retired access.
UPDATE ur SET Status='revoked'
FROM security.UserRole ur JOIN security.Role r ON r.RoleId=ur.RoleId
WHERE ur.Status='active' AND r.Code NOT IN('admin','principal','supervisor','teacher','student','parent');
GO
CREATE OR ALTER FUNCTION security.HasSchoolPermission(@UserId uniqueidentifier,@SchoolId uniqueidentifier,@PermissionCode varchar(120))
RETURNS bit AS
BEGIN
 DECLARE @now datetime2(3)=SYSUTCDATETIME(),@allowed bit=0;
 IF NOT EXISTS(SELECT 1 FROM security.UserAccount WHERE UserId=@UserId AND Status='active' AND (LockedUntilUtc IS NULL OR LockedUntilUtc<=@now)) RETURN 0;
 IF EXISTS(SELECT 1 FROM security.UserRole ur JOIN security.Role role ON role.RoleId=ur.RoleId AND role.Code IN('admin','principal','supervisor','teacher','student','parent') JOIN core.School s ON s.SchoolId=@SchoolId JOIN security.Permission p ON p.Code=@PermissionCode LEFT JOIN security.RolePermission rp ON rp.RoleId=ur.RoleId AND rp.PermissionId=p.PermissionId LEFT JOIN security.RolePermissionScope ps ON ps.UserRoleId=ur.UserRoleId AND ps.PermissionId=p.PermissionId AND ps.ValidFrom<=@now AND (ps.ValidTo IS NULL OR ps.ValidTo>@now) WHERE ur.UserId=@UserId AND ur.Status='active' AND ur.ValidFrom<=@now AND (ur.ValidTo IS NULL OR ur.ValidTo>@now) AND ((ur.SchoolId=@SchoolId) OR (ur.SchoolId IS NULL AND ur.OrganizationId=s.OrganizationId) OR (role.Code='admin' AND ur.SchoolId IS NULL AND ur.OrganizationId IS NULL)) AND (rp.PermissionId IS NOT NULL OR ps.Effect='allow')) SET @allowed=1;
 IF EXISTS(SELECT 1 FROM security.UserRole ur JOIN security.Role role ON role.RoleId=ur.RoleId AND role.Code IN('admin','principal','supervisor','teacher','student','parent') JOIN core.School s ON s.SchoolId=@SchoolId JOIN security.RolePermissionScope ps ON ps.UserRoleId=ur.UserRoleId JOIN security.Permission p ON p.PermissionId=ps.PermissionId AND p.Code=@PermissionCode WHERE ur.UserId=@UserId AND ur.Status='active' AND ur.ValidFrom<=@now AND (ur.ValidTo IS NULL OR ur.ValidTo>@now) AND (ur.SchoolId=@SchoolId OR (ur.SchoolId IS NULL AND ur.OrganizationId=s.OrganizationId) OR (role.Code='admin' AND ur.SchoolId IS NULL AND ur.OrganizationId IS NULL)) AND ps.Effect='deny' AND ps.ValidFrom<=@now AND (ps.ValidTo IS NULL OR ps.ValidTo>@now)) RETURN 0;
 RETURN @allowed;
END;
GO
