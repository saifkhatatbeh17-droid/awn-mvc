const assert = require("node:assert/strict");
const { createRunner } = require("./qa-db-runner.cjs");

console.log("=== Verifying Phase 17: HR & Payroll Workflow ===");

const { runSql } = createRunner();

// 1. Verify schema migration 031 recorded
const maxVerOut = runSql("SET QUOTED_IDENTIFIER ON; SELECT Version FROM core.SchemaMigration;");
assert.ok(maxVerOut.includes("31"), "Migration 031 must be recorded in core.SchemaMigration");
console.log("✔ Migration 031 successfully recorded in core.SchemaMigration");

// 2. Verify permissions seeded
const permsOut = runSql("SET QUOTED_IDENTIFIER ON; SELECT Code FROM security.Permission WHERE Code IN ('contracts.read', 'contracts.manage', 'payroll.read', 'payroll.manage');");
assert.ok(permsOut.includes("contracts.read"), "contracts.read permission missing");
assert.ok(permsOut.includes("contracts.manage"), "contracts.manage permission missing");
assert.ok(permsOut.includes("payroll.read"), "payroll.read permission missing");
assert.ok(permsOut.includes("payroll.manage"), "payroll.manage permission missing");
console.log("✔ Security permissions (contracts.read, contracts.manage, payroll.read, payroll.manage) verified");

// 3. Verify RolePermission mappings
const rolePermsOut = runSql(`
  SET QUOTED_IDENTIFIER ON;
  SELECT r.Code as RoleCode, p.Code as PermCode 
  FROM security.RolePermission rp 
  JOIN security.Role r ON r.RoleId = rp.RoleId 
  JOIN security.Permission p ON p.PermissionId = rp.PermissionId 
  WHERE p.Code IN ('contracts.read', 'contracts.manage', 'payroll.read', 'payroll.manage');
`);
assert.ok(rolePermsOut.includes("payroll_officer"), "payroll_officer role mapping missing");
assert.ok(rolePermsOut.includes("hr_officer"), "hr_officer role mapping missing");
assert.ok(rolePermsOut.includes("admin"), "admin role mapping missing");
console.log("✔ Role-permission matrix verified for payroll_officer, hr_officer, and admin");

// 4. Verify standard salary components seeded
const compOut = runSql("SET QUOTED_IDENTIFIER ON; SELECT Code FROM hr.SalaryComponent WHERE Code IN ('basic', 'housing', 'transport', 'social_security', 'health_insurance', 'income_tax');");
assert.ok(compOut.includes("basic"), "basic salary component missing");
assert.ok(compOut.includes("housing"), "housing salary component missing");
assert.ok(compOut.includes("transport"), "transport salary component missing");
assert.ok(compOut.includes("social_security"), "social_security salary component missing");
assert.ok(compOut.includes("health_insurance"), "health_insurance salary component missing");
assert.ok(compOut.includes("income_tax"), "income_tax salary component missing");
console.log("✔ Standard salary components verified (basic, housing, transport, social_security, health_insurance, income_tax)");

// 5. Test Employment Contract Lifecycle
const testContractSql = `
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
    INSERT people.Person (PersonId, GivenName, FamilyName) VALUES (@person, N'موظف', N'رواتب');
    SET @emp = NEWID();
    INSERT people.EmployeeProfile (EmployeeId, SchoolId, PersonId, EmployeeNumber, HireDate, EmploymentStatus)
    VALUES (@emp, @s, @person, 'QA-EMP-PAY-01', '2025-09-01', 'active');
END

DECLARE @cnt uniqueidentifier = NEWID();
INSERT hr.EmploymentContract (EmploymentContractId, SchoolId, EmployeeId, ContractNumber, ContractType, StartDate, EndDate, Status)
VALUES (@cnt, @s, @emp, 'CNT-QA-2026-001', 'full_time', '2026-01-01', '2026-12-31', 'draft');

-- Update status to active
UPDATE hr.EmploymentContract SET Status = 'active' WHERE EmploymentContractId = @cnt;

-- Verify existence
IF NOT EXISTS (SELECT 1 FROM hr.EmploymentContract WHERE EmploymentContractId = @cnt AND Status = 'active')
    THROW 50000, 'Employment contract record missing', 1;

ROLLBACK TRANSACTION;
`;
runSql(testContractSql);
console.log("✔ Employment contract creation and lifecycle verified");

// 6. Test Payroll Invariant: Currency Code Mismatch (TR_PayrollRunLine_CoverageIntegrity)
const testCurrencyMismatchSql = `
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
    INSERT people.Person (PersonId, GivenName, FamilyName) VALUES (@person, N'موظف', N'رواتب');
    SET @emp = NEWID();
    INSERT people.EmployeeProfile (EmployeeId, SchoolId, PersonId, EmployeeNumber, HireDate, EmploymentStatus)
    VALUES (@emp, @s, @person, 'QA-EMP-PAY-02', '2025-09-01', 'active');
END

DECLARE @run uniqueidentifier = NEWID();
INSERT hr.PayrollRun (PayrollRunId, SchoolId, PeriodStart, PeriodEnd, RunNo, CurrencyCode, Status, CreatedAtUtc)
VALUES (@run, @s, '2026-11-01', '2026-11-30', 1, 'JOD', 'draft', SYSUTCDATETIME());

-- Attempt insert line with mismatched currency code ('USD') -> MUST fail with 52205
DECLARE @mismatchBlocked bit = 0;
DECLARE @line uniqueidentifier = NEWID();
BEGIN TRY
    INSERT hr.PayrollRunLine (PayrollRunLineId, SchoolId, PayrollRunId, EmployeeId, GrossAmount, DeductionAmount, NetAmount, CurrencyCode, BreakdownJson)
    VALUES (@line, @s, @run, @emp, 500.0, 50.0, 450.0, 'USD', N'[]');
END TRY
BEGIN CATCH
    IF ERROR_NUMBER() = 52205
        SET @mismatchBlocked = 1;
END CATCH;

IF XACT_STATE() <> 0
    ROLLBACK TRANSACTION;

IF @mismatchBlocked <> 1
    THROW 50000, 'Expected TR_PayrollRunLine_CoverageIntegrity to block currency mismatch', 1;
`;
runSql(testCurrencyMismatchSql);
console.log("✔ Currency mismatch invariant TR_PayrollRunLine_CoverageIntegrity verified");

// 7. Test Full Payroll Lifecycle: Create -> Calculate -> Submit -> Approve -> Freeze -> Pay
const testFullPayrollLifecycleSql = `
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT OFF;

BEGIN TRANSACTION;
DECLARE @s uniqueidentifier = (SELECT TOP 1 SchoolId FROM core.School WHERE Status='active');
-- Maker and approver are two different administrators (054 retired payroll_officer, 060 separates the duties).
DECLARE @u uniqueidentifier = (SELECT TOP 1 UserId FROM security.UserAccount WHERE security.HasSchoolPermission(UserId, @s, 'payroll.manage') = 1 ORDER BY UserId);
DECLARE @approver uniqueidentifier = NEWID();
INSERT security.UserAccount (UserId, Username, NormalizedUsername, Status) VALUES (@approver, N'qa.payroll.approver', N'QA.PAYROLL.APPROVER', 'active');
INSERT security.UserRole (UserId, RoleId, OrganizationId, SchoolId) SELECT @approver, RoleId, OrganizationId, SchoolId FROM security.UserRole WHERE UserId = @u AND Status = 'active';
-- The approver works in the same admin departments as the maker (070).
INSERT security.UserRoleDepartment (UserRoleId, DepartmentCode) SELECT nur.UserRoleId, d.DepartmentCode FROM security.UserRole nur CROSS JOIN (SELECT DISTINCT d.DepartmentCode FROM security.UserRoleDepartment d JOIN security.UserRole ur ON ur.UserRoleId = d.UserRoleId WHERE ur.UserId = @u AND ur.Status = 'active') d WHERE nur.UserId = @approver;
INSERT security.SchoolMembership (SchoolId, UserId, MemberType, ValidFrom) SELECT SchoolId, @approver, MemberType, ValidFrom FROM security.SchoolMembership WHERE UserId = @u AND Status = 'active';

DECLARE @emp uniqueidentifier = (SELECT TOP 1 EmployeeId FROM people.EmployeeProfile WHERE SchoolId = @s AND EmploymentStatus='active');
IF @emp IS NULL
BEGIN
    DECLARE @person uniqueidentifier = NEWID();
    INSERT people.Person (PersonId, GivenName, FamilyName) VALUES (@person, N'موظف', N'رواتب');
    SET @emp = NEWID();
    INSERT people.EmployeeProfile (EmployeeId, SchoolId, PersonId, EmployeeNumber, HireDate, EmploymentStatus)
    VALUES (@emp, @s, @person, 'QA-EMP-PAY-03', '2025-09-01', 'active');
END

-- 1. Create Run via hr.CreatePayrollRun
DECLARE @run uniqueidentifier = NEWID();
EXEC hr.CreatePayrollRun @SchoolId = @s, @PeriodStart = '2026-10-01', @PeriodEnd = '2026-10-31', @RunNo = 1, @CurrencyCode = 'JOD', @ActorUserId = @u, @PayrollRunId = @run OUTPUT;

-- 2. Insert valid line (Gross: 1000, Deduction: 100, Net: 900)
DECLARE @line uniqueidentifier = NEWID();
INSERT hr.PayrollRunLine (PayrollRunLineId, SchoolId, PayrollRunId, EmployeeId, GrossAmount, DeductionAmount, NetAmount, CurrencyCode, BreakdownJson)
VALUES (@line, @s, @run, @emp, 1000.0, 100.0, 900.0, 'JOD', N'[{"name":"الراتب الأساسي","amount":1000,"type":"earning"},{"name":"الضمان","amount":100,"type":"deduction"}]');

-- 3. Submit Run via hr.SubmitPayrollRun
EXEC hr.SubmitPayrollRun @SchoolId = @s, @PayrollRunId = @run, @ActorUserId = @u;

-- Verify status is submitted
IF NOT EXISTS (SELECT 1 FROM hr.PayrollRun WHERE PayrollRunId = @run AND Status = 'submitted')
    THROW 50000, 'PayrollRun should be submitted', 1;

-- 4. Approve Run via hr.ApprovePayroll
EXEC hr.ApprovePayroll @SchoolId = @s, @PayrollRunId = @run, @ActorUserId = @approver;

-- Verify status is approved
IF NOT EXISTS (SELECT 1 FROM hr.PayrollRun WHERE PayrollRunId = @run AND Status = 'approved' AND ApprovedByUserId = @approver)
    THROW 50000, 'PayrollRun should be approved', 1;

-- 5. Mark Payroll Paid via hr.MarkPayrollPaid
EXEC hr.MarkPayrollPaid @SchoolId = @s, @PayrollRunId = @run, @ActorUserId = @u;

-- Verify status is paid
IF NOT EXISTS (SELECT 1 FROM hr.PayrollRun WHERE PayrollRunId = @run AND Status = 'paid')
    THROW 50000, 'PayrollRun should be paid', 1;

ROLLBACK TRANSACTION;
`;
runSql(testFullPayrollLifecycleSql);
console.log("✔ Complete payroll lifecycle (Create -> Line Insert -> Submit -> Approve -> Pay) verified");

// 8. Test Freeze Invariants on Approved Run (TR_PayrollLine_Frozen & TR_PayrollRun_Frozen)
const testPayrollFreezeSql = `
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT OFF;

BEGIN TRANSACTION;
DECLARE @s uniqueidentifier = (SELECT TOP 1 SchoolId FROM core.School WHERE Status='active');
-- Maker and approver are two different administrators (054 retired payroll_officer, 060 separates the duties).
DECLARE @u uniqueidentifier = (SELECT TOP 1 UserId FROM security.UserAccount WHERE security.HasSchoolPermission(UserId, @s, 'payroll.manage') = 1 ORDER BY UserId);
DECLARE @approver uniqueidentifier = NEWID();
INSERT security.UserAccount (UserId, Username, NormalizedUsername, Status) VALUES (@approver, N'qa.payroll.approver', N'QA.PAYROLL.APPROVER', 'active');
INSERT security.UserRole (UserId, RoleId, OrganizationId, SchoolId) SELECT @approver, RoleId, OrganizationId, SchoolId FROM security.UserRole WHERE UserId = @u AND Status = 'active';
-- The approver works in the same admin departments as the maker (070).
INSERT security.UserRoleDepartment (UserRoleId, DepartmentCode) SELECT nur.UserRoleId, d.DepartmentCode FROM security.UserRole nur CROSS JOIN (SELECT DISTINCT d.DepartmentCode FROM security.UserRoleDepartment d JOIN security.UserRole ur ON ur.UserRoleId = d.UserRoleId WHERE ur.UserId = @u AND ur.Status = 'active') d WHERE nur.UserId = @approver;
INSERT security.SchoolMembership (SchoolId, UserId, MemberType, ValidFrom) SELECT SchoolId, @approver, MemberType, ValidFrom FROM security.SchoolMembership WHERE UserId = @u AND Status = 'active';

DECLARE @emp uniqueidentifier = (SELECT TOP 1 EmployeeId FROM people.EmployeeProfile WHERE SchoolId = @s AND EmploymentStatus='active');
IF @emp IS NULL
BEGIN
    DECLARE @person uniqueidentifier = NEWID();
    INSERT people.Person (PersonId, GivenName, FamilyName) VALUES (@person, N'موظف', N'رواتب');
    SET @emp = NEWID();
    INSERT people.EmployeeProfile (EmployeeId, SchoolId, PersonId, EmployeeNumber, HireDate, EmploymentStatus)
    VALUES (@emp, @s, @person, 'QA-EMP-PAY-04', '2025-09-01', 'active');
END

DECLARE @run uniqueidentifier = NEWID();
EXEC hr.CreatePayrollRun @SchoolId = @s, @PeriodStart = '2026-09-01', @PeriodEnd = '2026-09-30', @RunNo = 1, @CurrencyCode = 'JOD', @ActorUserId = @u, @PayrollRunId = @run OUTPUT;

DECLARE @line uniqueidentifier = NEWID();
INSERT hr.PayrollRunLine (PayrollRunLineId, SchoolId, PayrollRunId, EmployeeId, GrossAmount, DeductionAmount, NetAmount, CurrencyCode, BreakdownJson)
VALUES (@line, @s, @run, @emp, 800.0, 80.0, 720.0, 'JOD', N'[]');

EXEC hr.SubmitPayrollRun @SchoolId = @s, @PayrollRunId = @run, @ActorUserId = @u;
EXEC hr.ApprovePayroll @SchoolId = @s, @PayrollRunId = @run, @ActorUserId = @approver;

-- Attempt to update line in approved run -> MUST fail with 52300
DECLARE @lineFreezeBlocked bit = 0;
BEGIN TRY
    UPDATE hr.PayrollRunLine SET GrossAmount = 900.0, NetAmount = 820.0 WHERE PayrollRunLineId = @line;
END TRY
BEGIN CATCH
    IF ERROR_NUMBER() = 52300
        SET @lineFreezeBlocked = 1;
END CATCH;

IF XACT_STATE() <> 0
    ROLLBACK TRANSACTION;

IF @lineFreezeBlocked <> 1
    THROW 50000, 'Expected TR_PayrollLine_Frozen to block update of lines in approved run', 1;
`;
runSql(testPayrollFreezeSql);
console.log("✔ Accounting freeze invariant TR_PayrollLine_Frozen verified");

// 9. The maker cannot approve (060). The procedure rolls back, so this needs its own transaction.
runSql(testPayrollFreezeSql.replace(/EXEC hr\.ApprovePayroll[\s\S]*$/, `DECLARE @selfBlocked bit = 0;
BEGIN TRY
    EXEC hr.ApprovePayroll @SchoolId = @s, @PayrollRunId = @run, @ActorUserId = @u;
END TRY
BEGIN CATCH
    IF ERROR_NUMBER() = 53110
        SET @selfBlocked = 1;
END CATCH;
IF XACT_STATE() <> 0
    ROLLBACK TRANSACTION;
IF @selfBlocked <> 1
    THROW 50000, 'Expected the maker to be refused as approver', 1;
`));
console.log("✔ Maker cannot approve their own payroll run");

console.log("\n=================================================");
console.log("🎉 ALL PHASE 17 HR & PAYROLL VERIFICATIONS PASSED");
console.log("=================================================");
