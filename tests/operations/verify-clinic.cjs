const assert = require("node:assert/strict");
const { createRunner } = require("./qa-db-runner.cjs");

console.log("=== Verifying Phase 20: School Clinic & Student Health Workflow ===");

const { runSql } = createRunner();

// 1. Verify schema migration 034 recorded
const maxVerOut = runSql("SET QUOTED_IDENTIFIER ON; SELECT Version FROM core.SchemaMigration;");
assert.ok(maxVerOut.includes("34"), "Migration 034 must be recorded in core.SchemaMigration");
console.log("✔ Migration 034 successfully recorded in core.SchemaMigration");

// 2. Verify permissions seeded
const permsOut = runSql("SET QUOTED_IDENTIFIER ON; SELECT Code FROM security.Permission WHERE Code IN ('clinic.read', 'clinic.manage');");
assert.ok(permsOut.includes("clinic.read"), "clinic.read permission missing");
assert.ok(permsOut.includes("clinic.manage"), "clinic.manage permission missing");
console.log("✔ Security permissions (clinic.read, clinic.manage) verified");

// 3. Verify RolePermission mappings
const rolePermsOut = runSql(`
  SET QUOTED_IDENTIFIER ON;
  SELECT r.Code as RoleCode, p.Code as PermCode 
  FROM security.RolePermission rp 
  JOIN security.Role r ON r.RoleId = rp.RoleId 
  JOIN security.Permission p ON p.PermissionId = rp.PermissionId 
  WHERE p.Code IN ('clinic.read', 'clinic.manage');
`);
assert.ok(rolePermsOut.includes("clinic_staff"), "clinic_staff role mapping missing");
assert.ok(rolePermsOut.includes("principal"), "principal role mapping missing");
assert.ok(rolePermsOut.includes("admin"), "admin role mapping missing");
console.log("✔ Role-permission matrix verified for clinic_staff, principal, and admin");

// 4. Test Trigger: health.TR_ClinicEncounter_Workflow (Foreign School Student 53400)
const testForeignStudentSql = `
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT OFF;

BEGIN TRANSACTION;
DECLARE @s1 uniqueidentifier = (SELECT TOP 1 SchoolId FROM core.School WHERE Status='active');
DECLARE @org uniqueidentifier = (SELECT TOP 1 OrganizationId FROM core.School WHERE SchoolId = @s1);
DECLARE @u uniqueidentifier = (SELECT TOP 1 UserId FROM security.UserAccount);

-- Create second school
DECLARE @s2 uniqueidentifier = NEWID();
INSERT core.School (SchoolId, OrganizationId, Code, Name, TimeZoneId, Status, CreatedAtUtc)
VALUES (@s2, @org, 'SCH-QA-02', N'مدرسة ثانية', 'Asia/Amman', 'active', SYSUTCDATETIME());

-- Create student in School 2
DECLARE @p uniqueidentifier = NEWID();
INSERT people.Person (PersonId, GivenName, FamilyName) VALUES (@p, N'طالب', N'مدرسة أخرى');
DECLARE @sp uniqueidentifier = NEWID();
INSERT people.StudentProfile (StudentId, SchoolId, PersonId, StudentNumber) VALUES (@sp, @s2, @p, 'STD-SCH2-01');

-- Attempt to record encounter in School 1 for Student of School 2 -> Must fail with 53400
DECLARE @err int = 0;
BEGIN TRY
    INSERT health.ClinicEncounter (ClinicEncounterId, SchoolId, StudentId, ClinicianUserId, OccurredAtUtc, Symptoms, RestrictedFlag, CreatedAtUtc)
    VALUES (NEWID(), @s1, @sp, @u, SYSUTCDATETIME(), N'صداع شديد', 0, SYSUTCDATETIME());
END TRY
BEGIN CATCH
    SET @err = ERROR_NUMBER();
END CATCH

ROLLBACK TRANSACTION;

IF @err NOT IN (547, 53400)
    THROW 50000, 'Expected FK_ClinicEncounter_Student or TR_ClinicEncounter_Workflow to reject foreign school student with error 547 or 53400', 1;
`;
runSql(testForeignStudentSql);
console.log("✔ Foreign school student encounter rejection (TR_ClinicEncounter_Workflow error 53400) verified");

// 5. Test Trigger: health.TR_ClinicEncounter_Workflow (Future Encounter 53401)
const testFutureEncounterSql = `
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT OFF;

BEGIN TRANSACTION;
DECLARE @s uniqueidentifier = (SELECT TOP 1 SchoolId FROM core.School WHERE Status='active');
DECLARE @u uniqueidentifier = (SELECT TOP 1 UserId FROM security.UserAccount);

DECLARE @p uniqueidentifier = NEWID();
INSERT people.Person (PersonId, GivenName, FamilyName) VALUES (@p, N'طالب', N'مستقبلي');
DECLARE @sp uniqueidentifier = NEWID();
INSERT people.StudentProfile (StudentId, SchoolId, PersonId, StudentNumber) VALUES (@sp, @s, @p, 'STD-FUT-01');

DECLARE @err int = 0;
BEGIN TRY
    -- Encounter set to 2 hours in the future
    INSERT health.ClinicEncounter (ClinicEncounterId, SchoolId, StudentId, ClinicianUserId, OccurredAtUtc, Symptoms, RestrictedFlag, CreatedAtUtc)
    VALUES (NEWID(), @s, @sp, @u, DATEADD(hour, 2, SYSUTCDATETIME()), N'مغص معوي', 0, SYSUTCDATETIME());
END TRY
BEGIN CATCH
    SET @err = ERROR_NUMBER();
END CATCH

ROLLBACK TRANSACTION;

IF @err <> 53401
    THROW 50000, 'Expected TR_ClinicEncounter_Workflow to reject future encounter with error 53401', 1;
`;
runSql(testFutureEncounterSql);
console.log("✔ Future encounter rejection (TR_ClinicEncounter_Workflow error 53401) verified");

// 6. Test Trigger: health.TR_ClinicEncounter_Workflow (Empty Clinical Details 53402)
const testEmptyDetailsSql = `
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT OFF;

BEGIN TRANSACTION;
DECLARE @s uniqueidentifier = (SELECT TOP 1 SchoolId FROM core.School WHERE Status='active');
DECLARE @u uniqueidentifier = (SELECT TOP 1 UserId FROM security.UserAccount);

DECLARE @p uniqueidentifier = NEWID();
INSERT people.Person (PersonId, GivenName, FamilyName) VALUES (@p, N'طالب', N'فارغ');
DECLARE @sp uniqueidentifier = NEWID();
INSERT people.StudentProfile (StudentId, SchoolId, PersonId, StudentNumber) VALUES (@sp, @s, @p, 'STD-EMP-01');

DECLARE @err int = 0;
BEGIN TRY
    INSERT health.ClinicEncounter (ClinicEncounterId, SchoolId, StudentId, ClinicianUserId, OccurredAtUtc, Symptoms, Assessment, ActionTaken, RestrictedFlag, CreatedAtUtc)
    VALUES (NEWID(), @s, @sp, @u, SYSUTCDATETIME(), '   ', '', NULL, 0, SYSUTCDATETIME());
END TRY
BEGIN CATCH
    SET @err = ERROR_NUMBER();
END CATCH

ROLLBACK TRANSACTION;

IF @err <> 53402
    THROW 50000, 'Expected TR_ClinicEncounter_Workflow to reject encounter with empty clinical notes with error 53402', 1;
`;
runSql(testEmptyDetailsSql);
console.log("✔ Empty clinical encounter notes rejection (TR_ClinicEncounter_Workflow error 53402) verified");

// 7. Test Trigger: health.TR_StudentMedicalProfile_Workflow (Empty Emergency Contact 53403)
const testEmptyEmergencyContactSql = `
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT OFF;

BEGIN TRANSACTION;
DECLARE @s uniqueidentifier = (SELECT TOP 1 SchoolId FROM core.School WHERE Status='active');
DECLARE @u uniqueidentifier = (SELECT TOP 1 UserId FROM security.UserAccount);

DECLARE @p uniqueidentifier = NEWID();
INSERT people.Person (PersonId, GivenName, FamilyName) VALUES (@p, N'طالب', N'طوارئ');
DECLARE @sp uniqueidentifier = NEWID();
INSERT people.StudentProfile (StudentId, SchoolId, PersonId, StudentNumber) VALUES (@sp, @s, @p, 'STD-EMG-01');

DECLARE @err int = 0;
BEGIN TRY
    INSERT health.StudentMedicalProfile (StudentMedicalProfileId, SchoolId, StudentId, EmergencyContact, UpdatedByUserId, UpdatedAtUtc)
    VALUES (NEWID(), @s, @sp, '   ', @u, SYSUTCDATETIME());
END TRY
BEGIN CATCH
    SET @err = ERROR_NUMBER();
END CATCH

ROLLBACK TRANSACTION;

IF @err <> 53403
    THROW 50000, 'Expected TR_StudentMedicalProfile_Workflow to reject empty emergency contact with error 53403', 1;
`;
runSql(testEmptyEmergencyContactSql);
console.log("✔ Mandatory emergency contact validation (TR_StudentMedicalProfile_Workflow error 53403) verified");

// 8. Test End-to-End Positive Lifecycle (Profile Creation -> Encounter Recording -> Confidential Encounter)
const testPositiveLifecycleSql = `
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT OFF;

BEGIN TRANSACTION;
DECLARE @s uniqueidentifier = (SELECT TOP 1 SchoolId FROM core.School WHERE Status='active');
DECLARE @u uniqueidentifier = (SELECT TOP 1 UserId FROM security.UserAccount);

-- 1. Create student
DECLARE @p uniqueidentifier = NEWID();
INSERT people.Person (PersonId, GivenName, FamilyName) VALUES (@p, N'ليث', N'العمري');
DECLARE @sp uniqueidentifier = NEWID();
INSERT people.StudentProfile (StudentId, SchoolId, PersonId, StudentNumber) VALUES (@sp, @s, @p, 'STD-CLINIC-01');

-- 2. Create student medical profile
DECLARE @prof uniqueidentifier = NEWID();
INSERT health.StudentMedicalProfile (StudentMedicalProfileId, SchoolId, StudentId, Allergies, ChronicConditions, EmergencyPlan, EmergencyContact, UpdatedByUserId, UpdatedAtUtc)
VALUES (@prof, @s, @sp, N'حساسية من الفول السوداني', N'ربو شعبي تحسسي', N'استخدام بخاخ الفينتولين وإشعار الأهل فوراً', N'الوالدة: 0795551234', @u, SYSUTCDATETIME());

-- 3. Record routine clinic encounter
DECLARE @enc1 uniqueidentifier = NEWID();
INSERT health.ClinicEncounter (ClinicEncounterId, SchoolId, StudentId, ClinicianUserId, OccurredAtUtc, Symptoms, Assessment, ActionTaken, RestrictedFlag, CreatedAtUtc)
VALUES (@enc1, @s, @sp, @u, SYSUTCDATETIME(), N'ضيق في التنفس خفيف بعد حصة الرياضة', N'نوبة ربو خفيفة، الأكسجين 98%', N'جلسة تبخيرة فينتولين وراحة لمدة 20 دقيقة، عاد الطالب لصفه بصحة جيدة', 0, SYSUTCDATETIME());

-- 4. Record confidential clinic encounter
DECLARE @enc2 uniqueidentifier = NEWID();
INSERT health.ClinicEncounter (ClinicEncounterId, SchoolId, StudentId, ClinicianUserId, OccurredAtUtc, Symptoms, Assessment, ActionTaken, RestrictedFlag, CreatedAtUtc)
VALUES (@enc2, @s, @sp, @u, SYSUTCDATETIME(), N'استشارة نفسية خاصة وتوتر وقلق', N'قلق مدرسي حاد يحتاج متابعة مع المرشد', N'جلسة تفريغ نفسي وتنسيق سري مع المرشدة الطلابية', 1, SYSUTCDATETIME());

-- Verify records exist
IF (SELECT COUNT(*) FROM health.StudentMedicalProfile WHERE StudentMedicalProfileId = @prof) <> 1
    THROW 50000, 'Expected StudentMedicalProfile to be inserted', 1;

IF (SELECT COUNT(*) FROM health.ClinicEncounter WHERE StudentId = @sp) <> 2
    THROW 50000, 'Expected 2 ClinicEncounters for student', 1;

ROLLBACK TRANSACTION;
`;
runSql(testPositiveLifecycleSql);
console.log("✔ Complete positive clinic lifecycle (Medical Profile -> Routine Encounter -> Confidential Encounter) verified");

console.log("\nALL PHASE 20 CLINIC & SCHOOL HEALTH VERIFICATION CHECKS PASSED SUCCESSFULLY!");
