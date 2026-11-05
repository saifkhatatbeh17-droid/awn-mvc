SET XACT_ABORT ON;
SET NOCOUNT ON;

-- 1. Register Permissions
IF NOT EXISTS (SELECT 1 FROM security.Permission WHERE Code = 'integrations.read')
    INSERT security.Permission (Code, Description)
    VALUES ('integrations.read', N'استعراض سجلات التكامل والتصدير ومزامنة OpenEMIS والمهام الخلفية');

IF NOT EXISTS (SELECT 1 FROM security.Permission WHERE Code = 'integrations.manage')
    INSERT security.Permission (Code, Description)
    VALUES ('integrations.manage', N'إدارة عمليات المزامنة والتصدير والاستيراد والربط مع نظام OpenEMIS والمهام الخلفية');

IF NOT EXISTS (SELECT 1 FROM security.Permission WHERE Code = 'imports.manage')
    INSERT security.Permission (Code, Description)
    VALUES ('imports.manage', N'إدارة ومتابعة حزم استيراد البيانات ومعالجة أخطاء الصفوف');
ELSE
    UPDATE security.Permission
    SET Description = N'إدارة ومتابعة حزم استيراد البيانات ومعالجة أخطاء الصفوف'
    WHERE Code = 'imports.manage';

IF NOT EXISTS (SELECT 1 FROM security.Permission WHERE Code = 'notifications.manage')
    INSERT security.Permission (Code, Description)
    VALUES ('notifications.manage', N'إدارة وإرسال الإشعارات والتنبيهات المدرسية المباشرة');

-- 2. Map Permissions in security.RolePermission
INSERT security.RolePermission (RoleId, PermissionId)
SELECT r.RoleId, p.PermissionId
FROM security.Role r
CROSS JOIN security.Permission p
WHERE (
    (r.Code = 'admin' AND p.Code IN ('integrations.read', 'integrations.manage', 'imports.manage', 'notifications.manage')) OR
    (r.Code = 'principal' AND p.Code IN ('integrations.read', 'integrations.manage', 'imports.manage', 'notifications.manage')) OR
    (r.Code = 'school_admin' AND p.Code IN ('integrations.read', 'integrations.manage', 'imports.manage', 'notifications.manage')) OR
    (r.Code = 'platform_owner' AND p.Code IN ('integrations.read', 'integrations.manage', 'imports.manage', 'notifications.manage'))
)
AND NOT EXISTS (
    SELECT 1 FROM security.RolePermission rp
    WHERE rp.RoleId = r.RoleId AND rp.PermissionId = p.PermissionId
);

GO

-- 3. Workflow Trigger on operations.ExportJob
CREATE OR ALTER TRIGGER operations.TR_ExportJob_Workflow
ON operations.ExportJob
AFTER INSERT, UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    -- Invariant: EntityType must be non-empty
    IF EXISTS (
        SELECT 1 
        FROM inserted i
        WHERE NULLIF(LTRIM(RTRIM(i.EntityType)), '') IS NULL
    )
        THROW 53600, 'Export job EntityType is mandatory.', 1;

    -- Invariant: FormatCode must be non-empty
    IF EXISTS (
        SELECT 1 
        FROM inserted i
        WHERE NULLIF(LTRIM(RTRIM(i.FormatCode)), '') IS NULL
    )
        THROW 53601, 'Export job FormatCode is mandatory.', 1;
END;

GO

-- 4. Workflow Trigger on operations.ImportJob
CREATE OR ALTER TRIGGER operations.TR_ImportJob_Workflow
ON operations.ImportJob
AFTER INSERT, UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    -- Invariant: Total counts integrity
    IF EXISTS (
        SELECT 1 
        FROM inserted i
        WHERE i.ImportedRows + i.RejectedRows > i.TotalRows AND i.TotalRows > 0
    )
        THROW 53602, 'ImportedRows + RejectedRows cannot exceed TotalRows.', 1;
END;

GO

-- 5. Role Grants for awn_backend
GRANT SELECT, INSERT, UPDATE, DELETE ON operations.ExportJob TO awn_backend;
GRANT SELECT, INSERT, UPDATE, DELETE ON operations.ImportJob TO awn_backend;
GRANT SELECT, INSERT, UPDATE, DELETE ON operations.ImportRowError TO awn_backend;
GRANT SELECT, INSERT, UPDATE, DELETE ON learning.Notification TO awn_backend;

GO
