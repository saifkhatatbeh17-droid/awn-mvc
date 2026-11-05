SET XACT_ABORT ON;
SET NOCOUNT ON;

-- 1. Register Permissions
IF NOT EXISTS (SELECT 1 FROM security.Permission WHERE Code = 'transport.read')
    INSERT security.Permission (Code, Description)
    VALUES ('transport.read', N'استعراض مسارات وحافلات النقل المدرسي ومواعيد الرحلات وحالة الركوب');

IF NOT EXISTS (SELECT 1 FROM security.Permission WHERE Code = 'transport.manage')
    INSERT security.Permission (Code, Description)
    VALUES ('transport.manage', N'إدارة أسطول الحافلات والمسارات والمحطات وجدولة الرحلات وتسجيل ركوب ونزول الطلبة');

-- 2. Map Permissions in security.RolePermission
INSERT security.RolePermission (RoleId, PermissionId)
SELECT r.RoleId, p.PermissionId
FROM security.Role r
CROSS JOIN security.Permission p
WHERE (
    (r.Code = 'transport_officer' AND p.Code IN ('transport.read', 'transport.manage')) OR
    (r.Code = 'principal' AND p.Code IN ('transport.read', 'transport.manage')) OR
    (r.Code = 'admin' AND p.Code IN ('transport.read', 'transport.manage')) OR
    (r.Code = 'school_admin' AND p.Code IN ('transport.read')) OR
    (r.Code = 'parent' AND p.Code IN ('transport.read')) OR
    (r.Code = 'teacher' AND p.Code IN ('transport.read'))
)
AND NOT EXISTS (
    SELECT 1 FROM security.RolePermission rp
    WHERE rp.RoleId = r.RoleId AND rp.PermissionId = p.PermissionId
);

GO

-- 3. Workflow Trigger on RouteRun
CREATE OR ALTER TRIGGER transport.TR_RouteRun_Workflow
ON transport.RouteRun
AFTER INSERT, UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    -- Invariant: If vehicle assigned, vehicle must be active and belong to same school
    IF EXISTS (
        SELECT 1 
        FROM inserted i
        JOIN transport.Vehicle v ON v.SchoolId = i.SchoolId AND v.VehicleId = i.VehicleId
        WHERE v.Status = 'retired'
    )
        THROW 53300, 'Cannot assign a retired vehicle to a route run.', 1;

    -- Invariant: If driver assigned, driver must be an active employee in same school
    IF EXISTS (
        SELECT 1 
        FROM inserted i
        LEFT JOIN people.EmployeeProfile emp ON emp.SchoolId = i.SchoolId AND emp.EmployeeId = i.DriverEmployeeId
        WHERE i.DriverEmployeeId IS NOT NULL AND (emp.EmployeeId IS NULL OR emp.EmploymentStatus <> 'active')
    )
        THROW 53301, 'Assigned driver must be an active employee in the same school.', 1;

    -- Invariant: Completed run must have StartedAtUtc and CompletedAtUtc
    IF EXISTS (
        SELECT 1 
        FROM inserted i
        WHERE i.Status = 'completed' AND (i.StartedAtUtc IS NULL OR i.CompletedAtUtc IS NULL)
    )
        THROW 53302, 'Completed route run must have recorded start and completion timestamps.', 1;
END;

GO

-- 4. Role Grants for awn_backend
GRANT SELECT, INSERT, UPDATE, DELETE ON transport.Vehicle TO awn_backend;
GRANT SELECT, INSERT, UPDATE, DELETE ON transport.Route TO awn_backend;
GRANT SELECT, INSERT, UPDATE, DELETE ON transport.RouteStop TO awn_backend;
GRANT SELECT, INSERT, UPDATE, DELETE ON transport.RouteRun TO awn_backend;
GRANT SELECT, INSERT, UPDATE, DELETE ON transport.StudentRide TO awn_backend;
GRANT SELECT, INSERT, UPDATE, DELETE ON transport.TransportEnrollment TO awn_backend;
GRANT SELECT, INSERT, UPDATE, DELETE ON transport.RideNotice TO awn_backend;
GRANT SELECT, INSERT, UPDATE, DELETE ON transport.RunChaperone TO awn_backend;
GRANT SELECT, INSERT, UPDATE, DELETE ON transport.VehicleMaintenance TO awn_backend;
GRANT SELECT, INSERT, UPDATE, DELETE ON transport.VehicleDocument TO awn_backend;

GO
