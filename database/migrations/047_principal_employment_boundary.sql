SET XACT_ABORT ON;
SET NOCOUNT ON;
-- Principal teaching allocation is independent of HR contracts and payroll processing.
-- employee.self.read continues to allow the principal to view their own employment.
DELETE rp FROM security.RolePermission rp
JOIN security.Role r ON r.RoleId=rp.RoleId
JOIN security.Permission p ON p.PermissionId=rp.PermissionId
WHERE r.Code='principal'
AND p.Code IN('contracts.read','contracts.manage','payroll.read','payroll.manage');
