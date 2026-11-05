const assert = require("node:assert/strict");
const { createRunner } = require("./qa-db-runner.cjs");

console.log("=== Verifying Phase 18: Admissions & Reception Workflow ===");

const { runSql } = createRunner();

// 1. Verify schema migration 032 recorded
const maxVerOut = runSql("SET QUOTED_IDENTIFIER ON; SELECT Version FROM core.SchemaMigration;");
assert.ok(maxVerOut.includes("32"), "Migration 032 must be recorded in core.SchemaMigration");
console.log("✔ Migration 032 successfully recorded in core.SchemaMigration");

// 2. Verify permissions seeded
const permsOut = runSql("SET QUOTED_IDENTIFIER ON; SELECT Code FROM security.Permission WHERE Code IN ('admissions.read', 'admissions.manage', 'visitors.read', 'visitors.manage');");
assert.ok(permsOut.includes("admissions.read"), "admissions.read permission missing");
assert.ok(permsOut.includes("admissions.manage"), "admissions.manage permission missing");
assert.ok(permsOut.includes("visitors.read"), "visitors.read permission missing");
assert.ok(permsOut.includes("visitors.manage"), "visitors.manage permission missing");
console.log("✔ Security permissions (admissions.read, admissions.manage, visitors.read, visitors.manage) verified");

// 3. Verify RolePermission mappings
const rolePermsOut = runSql(`
  SET QUOTED_IDENTIFIER ON;
  SELECT r.Code as RoleCode, p.Code as PermCode 
  FROM security.RolePermission rp 
  JOIN security.Role r ON r.RoleId = rp.RoleId 
  JOIN security.Permission p ON p.PermissionId = rp.PermissionId 
  WHERE p.Code IN ('admissions.read', 'admissions.manage', 'visitors.read', 'visitors.manage');
`);
assert.ok(rolePermsOut.includes("admissions_officer"), "admissions_officer role mapping missing");
assert.ok(rolePermsOut.includes("receptionist"), "receptionist role mapping missing");
assert.ok(rolePermsOut.includes("principal"), "principal role mapping missing");
assert.ok(rolePermsOut.includes("admin"), "admin role mapping missing");
console.log("✔ Role-permission matrix verified for admissions_officer, receptionist, principal, and admin");

// 4. Test Application Decision Trigger & Lifecycle (admissions.TR_ApplicationDecision_Workflow)
const testAppDecisionWorkflowSql = `
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT OFF;

BEGIN TRANSACTION;
DECLARE @s uniqueidentifier = (SELECT TOP 1 SchoolId FROM core.School WHERE Status='active');
DECLARE @u uniqueidentifier = (SELECT TOP 1 UserId FROM security.UserAccount);
DECLARE @yr uniqueidentifier = (SELECT TOP 1 SchoolYearId FROM core.SchoolYear WHERE SchoolId = @s);

IF @yr IS NULL
BEGIN
    SET @yr = NEWID();
    INSERT core.SchoolYear (SchoolYearId, SchoolId, Code, Name, StartDate, EndDate, Status, CreatedAtUtc)
    VALUES (@yr, @s, '2026-2027', N'العام الدراسي 2026-2027', '2026-09-01', '2027-06-30', 'active', SYSUTCDATETIME());
END

DECLARE @grd uniqueidentifier = (SELECT TOP 1 GradeLevelId FROM academic.GradeLevel WHERE SchoolId = @s);
IF @grd IS NULL
BEGIN
    DECLARE @stg uniqueidentifier = NEWID();
    INSERT academic.Stage (StageId, SchoolId, Code, Name, SortOrder, Status)
    VALUES (@stg, @s, 'primary', N'المرحلة الأساسية', 1, 'active');

    SET @grd = NEWID();
    INSERT academic.GradeLevel (GradeLevelId, SchoolId, StageId, Code, Name, SortOrder, Status)
    VALUES (@grd, @s, @stg, 'G1', N'الصف الأول الابتدائي', 1, 'active');
END

DECLARE @p uniqueidentifier = NEWID();
INSERT people.Person (PersonId, GivenName, FamilyName) VALUES (@p, N'يوسف', N'المهدي');

DECLARE @app uniqueidentifier = NEWID();
INSERT admissions.Application (ApplicationId, SchoolId, ApplicationNumber, ApplicantPersonId, SchoolYearId, DesiredGradeLevelId, Status, SubmittedAtUtc)
VALUES (@app, @s, 'APP-QA-2026-001', @p, @yr, @grd, 'submitted', SYSUTCDATETIME());

-- Insert decision: under_review -> Application status must automatically become under_review
DECLARE @dec1 uniqueidentifier = NEWID();
INSERT admissions.ApplicationDecision (ApplicationDecisionId, SchoolId, ApplicationId, ActorUserId, Decision, Reason, OccurredAtUtc)
VALUES (@dec1, @s, @app, @u, 'under_review', N'تم تحديد موعد مقابلة شخصية واختبار تحديد مستوى', SYSUTCDATETIME());

IF (SELECT Status FROM admissions.Application WHERE ApplicationId = @app) <> 'under_review'
    THROW 50000, 'Expected Application.Status to be updated to under_review', 1;

-- Insert decision: accepted -> Application status must become accepted
DECLARE @dec2 uniqueidentifier = NEWID();
INSERT admissions.ApplicationDecision (ApplicationDecisionId, SchoolId, ApplicationId, ActorUserId, Decision, Reason, OccurredAtUtc)
VALUES (@dec2, @s, @app, @u, 'accepted', N'اجتاز الطالب المقابلة بنجاح واستوفى كافة الشروط', SYSUTCDATETIME());

IF (SELECT Status FROM admissions.Application WHERE ApplicationId = @app) <> 'accepted'
    THROW 50000, 'Expected Application.Status to be updated to accepted', 1;

ROLLBACK TRANSACTION;
`;
runSql(testAppDecisionWorkflowSql);
console.log("✔ Application decision automatic status sync (admissions.TR_ApplicationDecision_Workflow) verified");

// 5. Test Application Decision Invariant: Mandatory Reason on Rejection/Waitlist
const testDecisionMandatoryReasonSql = `
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT OFF;

BEGIN TRANSACTION;
DECLARE @s uniqueidentifier = (SELECT TOP 1 SchoolId FROM core.School WHERE Status='active');
DECLARE @u uniqueidentifier = (SELECT TOP 1 UserId FROM security.UserAccount);
DECLARE @yr uniqueidentifier = (SELECT TOP 1 SchoolYearId FROM core.SchoolYear WHERE SchoolId = @s);

IF @yr IS NULL
BEGIN
    SET @yr = NEWID();
    INSERT core.SchoolYear (SchoolYearId, SchoolId, Code, Name, StartDate, EndDate, Status, CreatedAtUtc)
    VALUES (@yr, @s, '2026-2027', N'العام الدراسي 2026-2027', '2026-09-01', '2027-06-30', 'active', SYSUTCDATETIME());
END

DECLARE @grd uniqueidentifier = (SELECT TOP 1 GradeLevelId FROM academic.GradeLevel WHERE SchoolId = @s);
IF @grd IS NULL
BEGIN
    DECLARE @stg uniqueidentifier = NEWID();
    INSERT academic.Stage (StageId, SchoolId, Code, Name, SortOrder, Status)
    VALUES (@stg, @s, 'primary', N'المرحلة الأساسية', 1, 'active');

    SET @grd = NEWID();
    INSERT academic.GradeLevel (GradeLevelId, SchoolId, StageId, Code, Name, SortOrder, Status)
    VALUES (@grd, @s, @stg, 'G1', N'الصف الأول الابتدائي', 1, 'active');
END

DECLARE @p uniqueidentifier = NEWID();
INSERT people.Person (PersonId, GivenName, FamilyName) VALUES (@p, N'طالب', N'تجريبي');

DECLARE @app uniqueidentifier = NEWID();
INSERT admissions.Application (ApplicationId, SchoolId, ApplicationNumber, ApplicantPersonId, SchoolYearId, DesiredGradeLevelId, Status, SubmittedAtUtc)
VALUES (@app, @s, 'APP-QA-2026-002', @p, @yr, @grd, 'submitted', SYSUTCDATETIME());

-- Attempting rejection without reason -> MUST fail with 53203
DECLARE @reasonBlocked bit = 0;
DECLARE @dec uniqueidentifier = NEWID();
BEGIN TRY
    INSERT admissions.ApplicationDecision (ApplicationDecisionId, SchoolId, ApplicationId, ActorUserId, Decision, Reason, OccurredAtUtc)
    VALUES (@dec, @s, @app, @u, 'rejected', N'', SYSUTCDATETIME());
END TRY
BEGIN CATCH
    IF ERROR_NUMBER() = 53203
        SET @reasonBlocked = 1;
END CATCH;

IF XACT_STATE() <> 0
    ROLLBACK TRANSACTION;

IF @reasonBlocked <> 1
    THROW 50000, 'Expected TR_ApplicationDecision_Workflow to require reason for rejection', 1;
`;
runSql(testDecisionMandatoryReasonSql);
console.log("✔ Mandatory decision rationale invariant verified");

// 6. Test Visitor Log Integrity (operations.TR_VisitorLog_Integrity)
const testVisitorLogSql = `
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT OFF;

BEGIN TRANSACTION;
DECLARE @s uniqueidentifier = (SELECT TOP 1 SchoolId FROM core.School WHERE Status='active');
DECLARE @u uniqueidentifier = (SELECT TOP 1 UserId FROM security.UserAccount);
DECLARE @emp uniqueidentifier = (SELECT TOP 1 EmployeeId FROM people.EmployeeProfile WHERE SchoolId = @s AND EmploymentStatus='active');

IF @emp IS NULL
BEGIN
    DECLARE @person uniqueidentifier = NEWID();
    INSERT people.Person (PersonId, GivenName, FamilyName) VALUES (@person, N'موظف', N'استقبال');
    SET @emp = NEWID();
    INSERT people.EmployeeProfile (EmployeeId, SchoolId, PersonId, EmployeeNumber, HireDate, EmploymentStatus)
    VALUES (@emp, @s, @person, 'QA-EMP-REC-01', '2025-09-01', 'active');
END

-- Valid visitor log entry
DECLARE @vis uniqueidentifier = NEWID();
INSERT operations.VisitorLog (VisitorLogId, SchoolId, VisitorName, Purpose, HostEmployeeId, ArrivedAtUtc, RecordedByUserId)
VALUES (@vis, @s, N'سامر الأحمد', N'استفسار عن تسجيل طالب', @emp, '2026-11-15 08:30:00', @u);

-- Departure update
UPDATE operations.VisitorLog
SET DepartedAtUtc = '2026-11-15 09:15:00'
WHERE VisitorLogId = @vis;

-- Invariant check: departure earlier than arrival must fail with 53202
DECLARE @departureBlocked bit = 0;
BEGIN TRY
    UPDATE operations.VisitorLog
    SET DepartedAtUtc = '2026-11-15 08:00:00'
    WHERE VisitorLogId = @vis;
END TRY
BEGIN CATCH
    IF ERROR_NUMBER() IN (547, 53202)
        SET @departureBlocked = 1;
END CATCH;

IF XACT_STATE() <> 0
    ROLLBACK TRANSACTION;

IF @departureBlocked <> 1
    THROW 50000, 'Expected TR_VisitorLog_Integrity to block departure preceding arrival', 1;
`;
runSql(testVisitorLogSql);
console.log("✔ Visitor log arrival, departure, and chronology invariant verified");

console.log("\n=======================================================");
console.log("🎉 ALL PHASE 18 ADMISSIONS & RECEPTION VERIFICATIONS PASSED");
console.log("=======================================================");
