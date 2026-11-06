SET XACT_ABORT ON;
SET NOCOUNT ON;

-- Student and employee data transfer belongs to the departments assigned in 039.
-- Principal oversight continues through the school's dedicated dashboards.
DELETE rp
FROM security.RolePermission rp
JOIN security.Role r ON r.RoleId = rp.RoleId
JOIN security.Permission p ON p.PermissionId = rp.PermissionId
WHERE r.Code = 'principal' AND p.Code = 'integrations.read';
