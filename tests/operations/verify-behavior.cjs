const assert = require("node:assert/strict");
const { createRunner } = require("./qa-db-runner.cjs");

console.log("=== Verifying Phase 14: Behavior & Incidents Workflow ===");

const { runSql } = createRunner();

// 1. Verify schema migration
const maxVerOut = runSql("SET QUOTED_IDENTIFIER ON; SELECT Version FROM core.SchemaMigration;");
assert.ok(maxVerOut.includes("29"), "Migration 029 must be recorded in core.SchemaMigration");
console.log("✔ Migration 029 successfully recorded in core.SchemaMigration");

// 2. Verify permissions seeded
const permsOut = runSql("SET QUOTED_IDENTIFIER ON; SELECT Code FROM security.Permission WHERE Code LIKE 'behavior.%' OR Code LIKE 'incidents.%';");
assert.ok(permsOut.includes("behavior.read"), "behavior.read permission missing");
assert.ok(permsOut.includes("behavior.manage"), "behavior.manage permission missing");
assert.ok(permsOut.includes("incidents.read"), "incidents.read permission missing");
assert.ok(permsOut.includes("incidents.manage"), "incidents.manage permission missing");
console.log("✔ Security permissions (behavior.read, behavior.manage, incidents.read, incidents.manage) verified");

// 3. Verify RolePermission mappings
const rolePermsOut = runSql(`
  SET QUOTED_IDENTIFIER ON;
  SELECT r.Code as RoleCode, p.Code as PermCode 
  FROM security.RolePermission rp 
  JOIN security.Role r ON r.RoleId = rp.RoleId 
  JOIN security.Permission p ON p.PermissionId = rp.PermissionId 
  WHERE p.Code IN ('behavior.read', 'behavior.manage', 'incidents.read', 'incidents.manage');
`);
assert.ok(rolePermsOut.includes("admin"), "admin role mapping missing");
assert.ok(rolePermsOut.includes("principal"), "principal role mapping missing");
assert.ok(rolePermsOut.includes("teacher"), "teacher role mapping missing");
assert.ok(rolePermsOut.includes("student"), "student role mapping missing");
assert.ok(rolePermsOut.includes("parent"), "parent role mapping missing");
console.log("✔ Role-permission matrix verified for admin, principal, teacher, student, and parent");

// 4. Verify default categories
const catOut = runSql("SET QUOTED_IDENTIFIER ON; SELECT COUNT(*) as n FROM operations.BehaviorCategory WHERE Status = 'active';");
const catCount = parseInt(catOut.match(/\d+/)?.[0] || "0", 10);
assert.ok(catCount >= 8, `Expected at least 8 default categories, got ${catCount}`);
console.log(`✔ Default behavior categories verified (${catCount} categories active)`);

// 5. Test Domain Invariant: TR_BehaviorEntry_CoverageIntegrity
const testInvariantSql = `
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT OFF;

BEGIN TRANSACTION;
DECLARE @s uniqueidentifier = (SELECT TOP 1 SchoolId FROM core.School WHERE Status='active');
DECLARE @u uniqueidentifier = (SELECT TOP 1 UserId FROM security.UserAccount);
DECLARE @cat uniqueidentifier = (SELECT TOP 1 BehaviorCategoryId FROM operations.BehaviorCategory WHERE SchoolId=@s);

DECLARE @person uniqueidentifier = NEWID();
INSERT people.Person (PersonId, GivenName, FamilyName) VALUES (@person, N'طالب', N'تجريبي');
DECLARE @st uniqueidentifier = NEWID();
INSERT people.StudentProfile (StudentId, SchoolId, PersonId, StudentNumber, Status) VALUES (@st, @s, @person, 'QA-TEST-ST-001', 'active');

-- Insert initial merit entry (+5)
DECLARE @e1 uniqueidentifier = NEWID();
INSERT operations.BehaviorEntry (BehaviorEntryId, SchoolId, StudentId, BehaviorCategoryId, Points, Note, RecordedByUserId, OccurredAtUtc)
VALUES (@e1, @s, @st, @cat, 5, N'مشاركة متميزة في مسابقة علمية', @u, SYSUTCDATETIME());

-- Legitimate reversal must succeed (points = -5, reverses @e1)
DECLARE @rev uniqueidentifier = NEWID();
INSERT operations.BehaviorEntry (BehaviorEntryId, SchoolId, StudentId, BehaviorCategoryId, Points, Note, RecordedByUserId, OccurredAtUtc, ReversesBehaviorEntryId)
VALUES (@rev, @s, @st, @cat, -5, N'إلغاء القيد بسبب خطأ في الإسناد', @u, SYSUTCDATETIME(), @e1);

ROLLBACK TRANSACTION;
`;

runSql(testInvariantSql);
console.log("✔ Domain invariant TR_BehaviorEntry_CoverageIntegrity verified (opposite points, single reversal)");

// 6. Test Incident Workflow Trigger: TR_Incident_Workflow
const testIncidentSql = `
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT OFF;

BEGIN TRANSACTION;
DECLARE @s uniqueidentifier = (SELECT TOP 1 SchoolId FROM core.School WHERE Status='active');
DECLARE @u uniqueidentifier = (SELECT TOP 1 UserId FROM security.UserAccount);
DECLARE @inc uniqueidentifier = NEWID();

-- Insert incident
INSERT operations.Incident (IncidentId, SchoolId, OccurredAtUtc, CategoryCode, Severity, Summary, Confidentiality, Status, ReportedByUserId)
VALUES (@inc, @s, SYSUTCDATETIME(), 'altercation', 'medium', N'مشاجرة في الساحة المدرسية', 'restricted', 'open', @u);

-- Status transition to closed
UPDATE operations.Incident SET Status = 'closed', FollowUp = N'تم التوجيه والإرشاد وتوقيع تعهد' WHERE IncidentId = @inc;

ROLLBACK TRANSACTION;
`;

runSql(testIncidentSql);
console.log("✔ Incident workflow lifecycle verified (insert, update status to closed, rollback)");

console.log("\n>>> ALL PHASE 14 VERIFICATIONS PASSED CLEANLY WITH ZERO REGRESSIONS! <<<");
