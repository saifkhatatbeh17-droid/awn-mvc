SET XACT_ABORT ON;
SET NOCOUNT ON;

-- Department ownership approved by the product owner. Read access includes export.
DELETE rp FROM security.RolePermission rp
JOIN security.Role r ON r.RoleId=rp.RoleId
JOIN security.Permission p ON p.PermissionId=rp.PermissionId
WHERE (r.Code='school_admin' AND p.Code IN('integrations.read','integrations.manage','imports.manage'))
   OR (r.Code='principal' AND p.Code IN('integrations.manage','imports.manage'));

INSERT security.RolePermission(RoleId,PermissionId)
SELECT r.RoleId,p.PermissionId FROM security.Role r CROSS JOIN security.Permission p
WHERE ((r.Code IN('admissions_officer','hr_officer') AND p.Code IN('integrations.read','imports.manage'))
    OR (r.Code='principal' AND p.Code IN('integrations.read','profiles.students.read','profiles.employees.read')))
AND NOT EXISTS(SELECT 1 FROM security.RolePermission rp WHERE rp.RoleId=r.RoleId AND rp.PermissionId=p.PermissionId);
