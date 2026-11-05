SET XACT_ABORT ON;
SET NOCOUNT ON;

-- 1. Ensure / Register Permissions
IF NOT EXISTS (SELECT 1 FROM security.Permission WHERE Code = 'clinic.read')
    INSERT security.Permission (Code, Description)
    VALUES ('clinic.read', N'استعراض السجلات الطبية والملفات الصحية للطلبة وزيارات العيادة');
ELSE
    UPDATE security.Permission
    SET Description = N'استعراض السجلات الطبية والملفات الصحية للطلبة وزيارات العيادة'
    WHERE Code = 'clinic.read';

IF NOT EXISTS (SELECT 1 FROM security.Permission WHERE Code = 'clinic.manage')
    INSERT security.Permission (Code, Description)
    VALUES ('clinic.manage', N'تسجيل زيارات العيادة وتحديث الملفات الطبية وخطة الطوارئ الصحية');
ELSE
    UPDATE security.Permission
    SET Description = N'تسجيل زيارات العيادة وتحديث الملفات الطبية وخطة الطوارئ الصحية'
    WHERE Code = 'clinic.manage';

-- 2. Map Permissions in security.RolePermission
INSERT security.RolePermission (RoleId, PermissionId)
SELECT r.RoleId, p.PermissionId
FROM security.Role r
CROSS JOIN security.Permission p
WHERE (
    (r.Code = 'clinic_staff' AND p.Code IN ('clinic.read', 'clinic.manage')) OR
    (r.Code = 'principal' AND p.Code IN ('clinic.read', 'clinic.manage')) OR
    (r.Code = 'admin' AND p.Code IN ('clinic.read', 'clinic.manage')) OR
    (r.Code = 'school_admin' AND p.Code IN ('clinic.read'))
)
AND NOT EXISTS (
    SELECT 1 FROM security.RolePermission rp
    WHERE rp.RoleId = r.RoleId AND rp.PermissionId = p.PermissionId
);

GO

-- 3. Trigger on ClinicEncounter
CREATE OR ALTER TRIGGER health.TR_ClinicEncounter_Workflow
ON health.ClinicEncounter
AFTER INSERT, UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    -- Invariant: Student must belong to the school
    IF EXISTS (
        SELECT 1 
        FROM inserted i
        LEFT JOIN people.StudentProfile sp ON sp.SchoolId = i.SchoolId AND sp.StudentId = i.StudentId
        WHERE sp.StudentId IS NULL
    )
        THROW 53400, 'Student does not belong to the school.', 1;

    -- Invariant: Encounter occurrence cannot be in the future (allowing small clock drift up to 15 mins)
    IF EXISTS (
        SELECT 1 
        FROM inserted i
        WHERE i.OccurredAtUtc > DATEADD(minute, 15, SYSUTCDATETIME())
    )
        THROW 53401, 'Clinic encounter occurrence cannot be in the future.', 1;

    -- Invariant: Must record at least symptoms, assessment, or action taken
    IF EXISTS (
        SELECT 1 
        FROM inserted i
        WHERE NULLIF(LTRIM(RTRIM(i.Symptoms)), '') IS NULL
          AND NULLIF(LTRIM(RTRIM(i.Assessment)), '') IS NULL
          AND NULLIF(LTRIM(RTRIM(i.ActionTaken)), '') IS NULL
    )
        THROW 53402, 'Encounter must record at least symptoms, assessment, or action taken.', 1;
END;

GO

-- 4. Trigger on StudentMedicalProfile
CREATE OR ALTER TRIGGER health.TR_StudentMedicalProfile_Workflow
ON health.StudentMedicalProfile
AFTER INSERT, UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    -- Invariant: Emergency contact is mandatory
    IF EXISTS (
        SELECT 1 
        FROM inserted i
        WHERE NULLIF(LTRIM(RTRIM(i.EmergencyContact)), '') IS NULL
    )
        THROW 53403, 'Emergency contact is mandatory for student medical profile.', 1;

    -- Invariant: Student must belong to specified school
    IF EXISTS (
        SELECT 1 
        FROM inserted i
        LEFT JOIN people.StudentProfile sp ON sp.SchoolId = i.SchoolId AND sp.StudentId = i.StudentId
        WHERE sp.StudentId IS NULL
    )
        THROW 53404, 'Student does not belong to the specified school.', 1;
END;

GO

-- 5. Role Grants for awn_backend
GRANT SELECT, INSERT, UPDATE, DELETE ON health.StudentMedicalProfile TO awn_backend;
GRANT SELECT, INSERT, UPDATE, DELETE ON health.ClinicEncounter TO awn_backend;

GO
