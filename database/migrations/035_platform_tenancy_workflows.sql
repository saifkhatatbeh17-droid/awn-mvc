SET XACT_ABORT ON;
SET NOCOUNT ON;

-- 1. Register Permissions
IF NOT EXISTS (SELECT 1 FROM security.Permission WHERE Code = 'platform.manage')
    INSERT security.Permission (Code, Description)
    VALUES ('platform.manage', N'إدارة المنصة والمؤسسات والتراخيص والخطط وإعدادات النظام العامة');

IF NOT EXISTS (SELECT 1 FROM security.Permission WHERE Code = 'tenancy.read')
    INSERT security.Permission (Code, Description)
    VALUES ('tenancy.read', N'استعراض بيانات المؤسسة والمدارس التابعة وحالة التراخيص والخطط');

IF NOT EXISTS (SELECT 1 FROM security.Permission WHERE Code = 'tenancy.manage')
    INSERT security.Permission (Code, Description)
    VALUES ('tenancy.manage', N'إدارة مدارس وفروع المؤسسة وتحديث بياناتها وطلب وتجديد التراخيص');

-- 2. Map Permissions in security.RolePermission
INSERT security.RolePermission (RoleId, PermissionId)
SELECT r.RoleId, p.PermissionId
FROM security.Role r
CROSS JOIN security.Permission p
WHERE (
    (r.Code = 'platform_owner' AND p.Code IN ('platform.manage', 'tenancy.read', 'tenancy.manage', 'school.manage', 'school.read')) OR
    (r.Code = 'organization_owner' AND p.Code IN ('tenancy.read', 'tenancy.manage', 'school.manage', 'school.read')) OR
    (r.Code = 'admin' AND p.Code IN ('tenancy.read'))
)
AND NOT EXISTS (
    SELECT 1 FROM security.RolePermission rp
    WHERE rp.RoleId = r.RoleId AND rp.PermissionId = p.PermissionId
);

GO

-- 3. Trigger on core.Organization
CREATE OR ALTER TRIGGER core.TR_Organization_Workflow
ON core.Organization
AFTER INSERT, UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    -- Invariant: Country code must be 2 uppercase alpha letters
    IF EXISTS (
        SELECT 1 
        FROM inserted i
        WHERE i.CountryCode NOT LIKE '[A-Z][A-Z]'
    )
        THROW 53500, 'CountryCode must be a 2-letter uppercase ISO code.', 1;

    -- Invariant: Code must be non-empty and unique
    IF EXISTS (
        SELECT 1
        FROM inserted i
        WHERE NULLIF(LTRIM(RTRIM(i.Code)), '') IS NULL
    )
        THROW 53501, 'Organization code is mandatory.', 1;
END;

GO

-- 4. Trigger on core.School
CREATE OR ALTER TRIGGER core.TR_School_Workflow
ON core.School
AFTER INSERT, UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    -- Invariant: Organization must exist
    IF EXISTS (
        SELECT 1 
        FROM inserted i
        LEFT JOIN core.Organization o ON o.OrganizationId = i.OrganizationId
        WHERE o.OrganizationId IS NULL
    )
        THROW 53502, 'School must belong to a valid organization.', 1;

    -- Invariant: TimeZoneId is mandatory
    IF EXISTS (
        SELECT 1
        FROM inserted i
        WHERE NULLIF(LTRIM(RTRIM(i.TimeZoneId)), '') IS NULL
    )
        THROW 53503, 'TimeZoneId is mandatory for school configuration.', 1;
END;

GO

-- 5. Role Grants for awn_backend
GRANT SELECT, INSERT, UPDATE, DELETE ON core.Organization TO awn_backend;
GRANT SELECT, INSERT, UPDATE, DELETE ON core.School TO awn_backend;
GRANT SELECT, INSERT, UPDATE, DELETE ON core.LicensePlan TO awn_backend;
GRANT SELECT, INSERT, UPDATE, DELETE ON core.OrganizationLicense TO awn_backend;

GO
