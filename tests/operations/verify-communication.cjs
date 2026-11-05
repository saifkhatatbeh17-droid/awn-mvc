const assert = require("node:assert/strict");
const { createRunner } = require("./qa-db-runner.cjs");

console.log("=== Verifying Phase 15: Communications, Circulars & Appointments Workflow ===");

const { runSql } = createRunner();

// 1. Verify schema migration 030 recorded
const maxVerOut = runSql("SET QUOTED_IDENTIFIER ON; SELECT Version FROM core.SchemaMigration;");
assert.ok(maxVerOut.includes("30"), "Migration 030 must be recorded in core.SchemaMigration");
console.log("✔ Migration 030 successfully recorded in core.SchemaMigration");

// 2. Verify permissions seeded
const permsOut = runSql("SET QUOTED_IDENTIFIER ON; SELECT Code FROM security.Permission WHERE Code LIKE 'circulars.%' OR Code LIKE 'appointments.%';");
assert.ok(permsOut.includes("circulars.read"), "circulars.read permission missing");
assert.ok(permsOut.includes("circulars.manage"), "circulars.manage permission missing");
assert.ok(permsOut.includes("appointments.request"), "appointments.request permission missing");
assert.ok(permsOut.includes("appointments.manage"), "appointments.manage permission missing");
console.log("✔ Security permissions (circulars.read, circulars.manage, appointments.request, appointments.manage) verified");

// 3. Verify RolePermission mappings
const rolePermsOut = runSql(`
  SET QUOTED_IDENTIFIER ON;
  SELECT r.Code as RoleCode, p.Code as PermCode 
  FROM security.RolePermission rp 
  JOIN security.Role r ON r.RoleId = rp.RoleId 
  JOIN security.Permission p ON p.PermissionId = rp.PermissionId 
  WHERE p.Code IN ('circulars.read', 'circulars.manage', 'appointments.request', 'appointments.manage');
`);
assert.ok(rolePermsOut.includes("admin"), "admin role mapping missing");
assert.ok(rolePermsOut.includes("principal"), "principal role mapping missing");
assert.ok(rolePermsOut.includes("teacher"), "teacher role mapping missing");
assert.ok(rolePermsOut.includes("parent"), "parent role mapping missing");
assert.ok(rolePermsOut.includes("student"), "student role mapping missing");
console.log("✔ Role-permission matrix verified for admin, principal, teacher, parent, and student");

// 4. Test Circular Immutability Trigger (TR_Circular_ImmutablePublished)
const testCircularImmutabilitySql = `
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT OFF;

BEGIN TRANSACTION;
DECLARE @s uniqueidentifier = (SELECT TOP 1 SchoolId FROM core.School WHERE Status='active');
DECLARE @u uniqueidentifier = (SELECT TOP 1 UserId FROM security.UserAccount);
DECLARE @circ uniqueidentifier = NEWID();

-- 1. Insert draft circular
INSERT learning.Circular (CircularId, SchoolId, Title, Body, VersionNo, Status, CreatedByUserId, CreatedAtUtc)
VALUES (@circ, @s, N'مسودة تعميم داخلي', N'محتوى المسودة قابل للتعديل', 1, 'draft', @u, SYSUTCDATETIME());

-- Update draft should succeed
UPDATE learning.Circular SET Title = N'مسودة معدلة' WHERE CircularId = @circ;

-- Transition to published
UPDATE learning.Circular SET Status = 'published', PublishedAtUtc = SYSUTCDATETIME() WHERE CircularId = @circ;

-- Acknowledge circular
INSERT learning.CircularAcknowledgement (SchoolId, CircularId, UserId, AcknowledgedAtUtc)
VALUES (@s, @circ, @u, SYSUTCDATETIME());

-- Verify acknowledgement exists
IF NOT EXISTS (SELECT 1 FROM learning.CircularAcknowledgement WHERE CircularId = @circ AND UserId = @u)
    THROW 50000, 'Circular acknowledgement record missing', 1;

ROLLBACK TRANSACTION;
`;
runSql(testCircularImmutabilitySql);

// Negative test: updating published circular must throw 53001
const testCircularBlockSql = `
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT OFF;

BEGIN TRANSACTION;
DECLARE @s uniqueidentifier = (SELECT TOP 1 SchoolId FROM core.School WHERE Status='active');
DECLARE @u uniqueidentifier = (SELECT TOP 1 UserId FROM security.UserAccount);
DECLARE @circ uniqueidentifier = NEWID();

INSERT learning.Circular (CircularId, SchoolId, Title, Body, VersionNo, Status, CreatedByUserId, CreatedAtUtc, PublishedAtUtc)
VALUES (@circ, @s, N'تعميم منشور', N'محتوى ثابت', 1, 'published', @u, SYSUTCDATETIME(), SYSUTCDATETIME());

DECLARE @blocked bit = 0;
BEGIN TRY
    UPDATE learning.Circular SET Body = N'محاولة تعديل غير مصرحة بعد النشر' WHERE CircularId = @circ;
END TRY
BEGIN CATCH
    IF ERROR_NUMBER() = 53001
        SET @blocked = 1;
END CATCH;

IF XACT_STATE() <> 0
    ROLLBACK TRANSACTION;

IF @blocked <> 1
    THROW 50000, 'Expected TR_Circular_ImmutablePublished to block update of published circular', 1;
`;
runSql(testCircularBlockSql);
console.log("✔ Circular lifecycle and TR_Circular_ImmutablePublished invariant verified");

// 5. Test OfficeHourSlot Overlap Invariant (TR_OfficeHourSlot_CoverageIntegrity)
const testSlotOverlapSql = `
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT OFF;

BEGIN TRANSACTION;
DECLARE @s uniqueidentifier = (SELECT TOP 1 SchoolId FROM core.School WHERE Status='active');
DECLARE @emp uniqueidentifier = (SELECT TOP 1 EmployeeId FROM people.EmployeeProfile WHERE SchoolId = @s AND EmploymentStatus='active');

IF @emp IS NULL
BEGIN
    DECLARE @person uniqueidentifier = NEWID();
    INSERT people.Person (PersonId, GivenName, FamilyName) VALUES (@person, N'معلم', N'تجريبي');
    SET @emp = NEWID();
    INSERT people.EmployeeProfile (EmployeeId, SchoolId, PersonId, EmployeeNumber, HireDate, EmploymentStatus)
    VALUES (@emp, @s, @person, 'QA-EMP-COMM-01', '2025-09-01', 'active');
END

DECLARE @slot1 uniqueidentifier = NEWID();
DECLARE @slot2 uniqueidentifier = NEWID();

-- Insert slot 1: 10:00 to 11:00 UTC (Status must be 'open', 'closed', or 'cancelled')
INSERT operations.OfficeHourSlot (OfficeHourSlotId, SchoolId, EmployeeId, StartsAtUtc, EndsAtUtc, Status)
VALUES (@slot1, @s, @emp, '2026-11-10 10:00:00', '2026-11-10 11:00:00', 'open');

-- Attempt overlapping slot 2: 10:30 to 11:30 UTC -> MUST fail with 52003
DECLARE @overlapBlocked bit = 0;
BEGIN TRY
    INSERT operations.OfficeHourSlot (OfficeHourSlotId, SchoolId, EmployeeId, StartsAtUtc, EndsAtUtc, Status)
    VALUES (@slot2, @s, @emp, '2026-11-10 10:30:00', '2026-11-10 11:30:00', 'open');
END TRY
BEGIN CATCH
    IF ERROR_NUMBER() = 52003
        SET @overlapBlocked = 1;
END CATCH;

IF XACT_STATE() <> 0
    ROLLBACK TRANSACTION;

IF @overlapBlocked <> 1
    THROW 50000, 'Expected TR_OfficeHourSlot_CoverageIntegrity to block overlapping slot', 1;
`;
runSql(testSlotOverlapSql);
console.log("✔ Office hour slot overlap invariant TR_OfficeHourSlot_CoverageIntegrity verified");

// 6. Test Appointment Guardian Invariant (TR_Appointment_CoverageIntegrity)
// Part A: Negative check - attempt booking without active guardian link
const testAppointmentNegativeSql = `
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT OFF;

BEGIN TRANSACTION;
DECLARE @s uniqueidentifier = (SELECT TOP 1 SchoolId FROM core.School WHERE Status='active');
DECLARE @emp uniqueidentifier = (SELECT TOP 1 EmployeeId FROM people.EmployeeProfile WHERE SchoolId = @s AND EmploymentStatus='active');

IF @emp IS NULL
BEGIN
    DECLARE @pEmp uniqueidentifier = NEWID();
    INSERT people.Person (PersonId, GivenName, FamilyName) VALUES (@pEmp, N'معلم', N'تجريبي');
    SET @emp = NEWID();
    INSERT people.EmployeeProfile (EmployeeId, SchoolId, PersonId, EmployeeNumber, HireDate, EmploymentStatus)
    VALUES (@emp, @s, @pEmp, 'QA-EMP-COMM-02', '2025-09-01', 'active');
END

DECLARE @slot uniqueidentifier = NEWID();
INSERT operations.OfficeHourSlot (OfficeHourSlotId, SchoolId, EmployeeId, StartsAtUtc, EndsAtUtc, Status)
VALUES (@slot, @s, @emp, '2026-11-11 09:00:00', '2026-11-11 10:00:00', 'open');

DECLARE @pSt uniqueidentifier = NEWID();
INSERT people.Person (PersonId, GivenName, FamilyName) VALUES (@pSt, N'طالب', N'تجريبي');
DECLARE @st uniqueidentifier = NEWID();
INSERT people.StudentProfile (StudentId, SchoolId, PersonId, StudentNumber, Status)
VALUES (@st, @s, @pSt, 'QA-ST-COMM-01', 'active');

DECLARE @pGrd uniqueidentifier = NEWID();
INSERT people.Person (PersonId, GivenName, FamilyName) VALUES (@pGrd, N'ولي', N'أمر');
DECLARE @grd uniqueidentifier = NEWID();
INSERT people.GuardianProfile (GuardianId, PersonId)
VALUES (@grd, @pGrd);

-- Attempt booking appointment without active guardian link -> MUST fail with 52004
DECLARE @apptBlocked bit = 0;
DECLARE @appt uniqueidentifier = NEWID();
BEGIN TRY
    INSERT operations.Appointment (AppointmentId, SchoolId, OfficeHourSlotId, GuardianId, StudentId, Reason, Status, CreatedAtUtc)
    VALUES (@appt, @s, @slot, @grd, @st, N'استفسار عن المستوى الدراسي', 'booked', SYSUTCDATETIME());
END TRY
BEGIN CATCH
    IF ERROR_NUMBER() = 52004
        SET @apptBlocked = 1;
END CATCH;

IF XACT_STATE() <> 0
    ROLLBACK TRANSACTION;

IF @apptBlocked <> 1
    THROW 50000, 'Expected TR_Appointment_CoverageIntegrity to block appointment without guardian link', 1;
`;
runSql(testAppointmentNegativeSql);

// Part B: Positive check - booking with active guardian link succeeds
const testAppointmentPositiveSql = `
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT OFF;

BEGIN TRANSACTION;
DECLARE @s uniqueidentifier = (SELECT TOP 1 SchoolId FROM core.School WHERE Status='active');
DECLARE @emp uniqueidentifier = (SELECT TOP 1 EmployeeId FROM people.EmployeeProfile WHERE SchoolId = @s AND EmploymentStatus='active');

IF @emp IS NULL
BEGIN
    DECLARE @pEmp uniqueidentifier = NEWID();
    INSERT people.Person (PersonId, GivenName, FamilyName) VALUES (@pEmp, N'معلم', N'تجريبي');
    SET @emp = NEWID();
    INSERT people.EmployeeProfile (EmployeeId, SchoolId, PersonId, EmployeeNumber, HireDate, EmploymentStatus)
    VALUES (@emp, @s, @pEmp, 'QA-EMP-COMM-03', '2025-09-01', 'active');
END

DECLARE @slot uniqueidentifier = NEWID();
INSERT operations.OfficeHourSlot (OfficeHourSlotId, SchoolId, EmployeeId, StartsAtUtc, EndsAtUtc, Status)
VALUES (@slot, @s, @emp, '2026-11-12 09:00:00', '2026-11-12 10:00:00', 'open');

DECLARE @pSt uniqueidentifier = NEWID();
INSERT people.Person (PersonId, GivenName, FamilyName) VALUES (@pSt, N'طالب', N'تجريبي');
DECLARE @st uniqueidentifier = NEWID();
INSERT people.StudentProfile (StudentId, SchoolId, PersonId, StudentNumber, Status)
VALUES (@st, @s, @pSt, 'QA-ST-COMM-02', 'active');

DECLARE @pGrd uniqueidentifier = NEWID();
INSERT people.Person (PersonId, GivenName, FamilyName) VALUES (@pGrd, N'ولي', N'أمر');
DECLARE @grd uniqueidentifier = NEWID();
INSERT people.GuardianProfile (GuardianId, PersonId)
VALUES (@grd, @pGrd);

-- Link student to guardian with status 'active' and ValidFrom date
DECLARE @sg uniqueidentifier = NEWID();
INSERT people.StudentGuardian (StudentGuardianId, SchoolId, StudentId, GuardianId, RelationshipCode, IsPrimaryContact, Status, ValidFrom)
VALUES (@sg, @s, @st, @grd, 'father', 1, 'active', '2025-09-01');

-- Booking should now succeed!
DECLARE @appt uniqueidentifier = NEWID();
INSERT operations.Appointment (AppointmentId, SchoolId, OfficeHourSlotId, GuardianId, StudentId, Reason, Status, CreatedAtUtc)
VALUES (@appt, @s, @slot, @grd, @st, N'استفسار عن المستوى الدراسي بعد إثبات القرابة', 'booked', SYSUTCDATETIME());

-- Verify update to completed
UPDATE operations.Appointment SET Status = 'completed' WHERE AppointmentId = @appt;

ROLLBACK TRANSACTION;
`;
runSql(testAppointmentPositiveSql);
console.log("✔ Appointment guardian invariant TR_Appointment_CoverageIntegrity verified");

console.log("\n=======================================================");
console.log("🎉 ALL PHASE 15 COMMUNICATION VERIFICATIONS PASSED 100%");
console.log("=======================================================");
