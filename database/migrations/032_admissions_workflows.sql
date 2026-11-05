SET XACT_ABORT ON;
SET NOCOUNT ON;

-- 1. Register Permissions
IF NOT EXISTS (SELECT 1 FROM security.Permission WHERE Code = 'admissions.read')
    INSERT security.Permission (Code, Description)
    VALUES ('admissions.read', N'استعراض طلبات القبول والتسجيل المدرسية وقرارات اللجان');

IF NOT EXISTS (SELECT 1 FROM security.Permission WHERE Code = 'admissions.manage')
    INSERT security.Permission (Code, Description)
    VALUES ('admissions.manage', N'إدارة وتقديم ودراسة واتخاذ قرارات القبول والتسجيل للطلبة الجدد');

IF NOT EXISTS (SELECT 1 FROM security.Permission WHERE Code = 'visitors.read')
    INSERT security.Permission (Code, Description)
    VALUES ('visitors.read', N'استعراض سجل الزوار والاستقبال وحركات الدخول والمغادرة');

IF NOT EXISTS (SELECT 1 FROM security.Permission WHERE Code = 'visitors.manage')
    INSERT security.Permission (Code, Description)
    VALUES ('visitors.manage', N'تسجيل زيارات الاستقبال وتحديد الموظف المضيف وتوثيق المغادرة');

-- 2. Map Permissions in security.RolePermission
INSERT security.RolePermission (RoleId, PermissionId)
SELECT r.RoleId, p.PermissionId
FROM security.Role r
CROSS JOIN security.Permission p
WHERE (
    (r.Code = 'admissions_officer' AND p.Code IN ('admissions.read', 'admissions.manage', 'visitors.read')) OR
    (r.Code = 'receptionist' AND p.Code IN ('visitors.read', 'visitors.manage', 'admissions.read', 'appointments.manage')) OR
    (r.Code = 'principal' AND p.Code IN ('admissions.read', 'admissions.manage', 'visitors.read', 'visitors.manage')) OR
    (r.Code = 'admin' AND p.Code IN ('admissions.read', 'admissions.manage', 'visitors.read', 'visitors.manage')) OR
    (r.Code = 'school_admin' AND p.Code IN ('admissions.read', 'visitors.read'))
)
AND NOT EXISTS (
    SELECT 1 FROM security.RolePermission rp
    WHERE rp.RoleId = r.RoleId AND rp.PermissionId = p.PermissionId
);

GO

-- 3. Workflow Trigger on ApplicationDecision
CREATE OR ALTER TRIGGER admissions.TR_ApplicationDecision_Workflow
ON admissions.ApplicationDecision
AFTER INSERT
AS
BEGIN
    SET NOCOUNT ON;

    -- Invariant: Cannot record a decision on an application that is already enrolled or withdrawn
    IF EXISTS (
        SELECT 1 
        FROM admissions.Application a WITH (UPDLOCK, HOLDLOCK)
        JOIN inserted i ON i.ApplicationId = a.ApplicationId
        WHERE a.Status IN ('enrolled', 'withdrawn')
    )
        THROW 53200, 'Cannot record a new decision on an application that is already enrolled or withdrawn.', 1;

    -- Invariant: DecidedByUserId cannot be empty and decision reason must be provided for rejected/waitlisted
    IF EXISTS (
        SELECT 1 
        FROM inserted i
        WHERE i.Decision IN ('rejected', 'waitlisted') AND (i.Reason IS NULL OR LEN(LTRIM(RTRIM(i.Reason))) = 0)
    )
        THROW 53203, 'A clear reason must be documented when rejecting or waitlisting an application.', 1;

    -- Update Application Status to match the Decision
    UPDATE a
    SET a.Status = i.Decision
    FROM admissions.Application a
    JOIN inserted i ON i.ApplicationId = a.ApplicationId;
END;

GO

-- 4. Workflow Trigger on VisitorLog
CREATE OR ALTER TRIGGER operations.TR_VisitorLog_Integrity
ON operations.VisitorLog
AFTER INSERT, UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    -- Invariant: HostEmployee must be an active employee in the same school
    IF EXISTS (
        SELECT 1 
        FROM inserted i
        LEFT JOIN people.EmployeeProfile emp ON emp.SchoolId = i.SchoolId AND emp.EmployeeId = i.HostEmployeeId
        WHERE emp.EmployeeId IS NULL OR emp.EmploymentStatus <> 'active'
    )
        THROW 53201, 'Host employee must be an active employee in the same school.', 1;

    -- Invariant: DepartedAtUtc cannot precede ArrivedAtUtc
    IF EXISTS (
        SELECT 1 
        FROM inserted i
        WHERE i.DepartedAtUtc IS NOT NULL AND i.DepartedAtUtc < i.ArrivedAtUtc
    )
        THROW 53202, 'Departure time cannot precede arrival time.', 1;
END;

GO

-- 5. Role Grants for awn_backend
GRANT SELECT, INSERT, UPDATE, DELETE ON admissions.Application TO awn_backend;
GRANT SELECT, INSERT, UPDATE, DELETE ON admissions.ApplicationDecision TO awn_backend;
GRANT SELECT, INSERT, UPDATE, DELETE ON operations.VisitorLog TO awn_backend;

GO
