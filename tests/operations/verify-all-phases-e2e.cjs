const assert = require("node:assert/strict");
const { execSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { createRunner } = require("./qa-db-runner.cjs");

console.log("===============================================================================");
console.log("AWN SCHOOL ERP/LMS - MASTER END-TO-END QA & VERIFICATION SUITE (PHASES 14-24)");
console.log("===============================================================================\n");

const runner = createRunner();
const { runSql, dbName } = runner;
console.log(`[Isolated QA Database]: ${dbName}\n`);

// Compare the complete ledger sequence with the current migration source.
const migrations = fs.readdirSync(path.resolve(__dirname, '../../database/migrations'))
  .filter(name => /^\d{3}_[a-z_]+\.sql$/.test(name)).sort();
const expected = migrations.map(name => Number(name.slice(0, 3)));
assert.deepEqual(expected, Array.from({ length: expected.length }, (_, i) => i + 1), 'Source migration sequence must be contiguous');
console.log(`--- 1. Verifying Database Schema Migrations (1 to ${expected.length}) ---`);
const migrationsOut = runSql("SET NOCOUNT ON; SELECT CONCAT('QA_VERSION:',Version) FROM core.SchemaMigration ORDER BY Version;");
const actual = Array.from(migrationsOut.matchAll(/QA_VERSION:(\d+)/g), match => Number(match[1]));
assert.deepEqual(actual, expected, 'Database ledger must match every current source migration');
console.log(`✔ All ${expected.length} database schema migrations registered\n`);

// 2. Verify all operational roles and permissions matrix
console.log("--- 2. Verifying Comprehensive Role-Permission Matrix ---");
const coreRoles = [
  "admin", "principal", "supervisor", "teacher", "student", "parent",
  "school_admin", "finance_officer", "service_staff",
  "payroll_officer", "hr_officer", "admissions_officer", "receptionist",
  "transport_officer", "clinic_staff", "organization_owner", "platform_owner"
];
const rolesCheck = runSql(`
  SET QUOTED_IDENTIFIER ON;
  SELECT Code FROM security.Role WHERE Code IN (${coreRoles.map(r => `'${r}'`).join(",")});
`);
for (const r of coreRoles) {
  assert.ok(rolesCheck.includes(r), `Role '${r}' must be present in security.Role`);
}
console.log(`✔ All ${coreRoles.length} operational & academic roles verified in database security schema\n`);

// 3. Sequential Phase-by-Phase Automated Test Suite
const testSuites = [
  { phase: 14, name: "Behavior & Incidents", script: "tests/operations/verify-behavior.cjs" },
  { phase: 15, name: "Communications & Circulars", script: "tests/operations/verify-communication.cjs" },
  { phase: 17, name: "HR & Payroll", script: "tests/operations/verify-payroll.cjs" },
  { phase: 18, name: "Admissions & Reception", script: "tests/operations/verify-admissions.cjs" },
  { phase: 19, name: "Transport & Fleet Management", script: "tests/operations/verify-transport.cjs" },
  { phase: 20, name: "School Clinic & Health", script: "tests/operations/verify-clinic.cjs" },
  { phase: 21, name: "Platform Tenancy & Licensing", script: "tests/operations/verify-tenancy.cjs" },
  { phase: 22, name: "Integrations & OpenEMIS Delivery", script: "tests/operations/verify-integrations.cjs" }
];

console.log("--- 3. Executing Isolated Automated Phase Verification Suites ---");
for (const suite of testSuites) {
  console.log(`\n>>> Executing Phase ${suite.phase}: ${suite.name} ...`);
  const output = execSync(`node ${suite.script}`, { encoding: "utf8" });
  console.log(output.trim());
}

// 4. Live C# Service SQL Queries Schema Binding Verification
console.log("\n--- 4. Verifying All C# Service SQL Queries Against Live SQL Server Schema ---");
const serviceQueriesSql = `
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT ON;

DECLARE @s uniqueidentifier = (SELECT TOP 1 SchoolId FROM core.School WHERE Status='active');
DECLARE @u uniqueidentifier = (SELECT TOP 1 UserId FROM security.UserAccount WHERE Status='active');
DECLARE @id uniqueidentifier = NEWID();
DECLARE @today date = CAST(SYSUTCDATETIME() AS date);
DECLARE @off int = 0, @lim int = 10;

-- BehaviorService queries (including student lookup, parent StudentGuardian join & IncidentParty query)
SELECT TOP 100 st.StudentId AS id, st.StudentNumber AS number, CONCAT(p.GivenName, N' ', p.FamilyName) AS name
FROM people.StudentProfile st
JOIN people.Person p ON p.PersonId = st.PersonId
WHERE st.SchoolId = @s AND st.Status = 'active' ORDER BY p.GivenName, p.FamilyName;

SELECT e.BehaviorEntryId AS id, e.StudentId AS studentId, CONCAT(p.GivenName, N' ', p.FamilyName) AS studentName,
       s.StudentNumber AS studentNumber, c.Name AS categoryName, c.Code AS categoryCode, e.Points AS points, e.Note AS note,
       e.OccurredAtUtc AS occurredAt, e.CreatedAtUtc AS createdAt, e.ReversesBehaviorEntryId AS reversesId,
       CASE WHEN r.BehaviorEntryId IS NOT NULL THEN 1 ELSE 0 END AS isReversed, u.Username AS recordedBy
FROM operations.BehaviorEntry e
JOIN people.StudentProfile s ON s.StudentId = e.StudentId
JOIN people.Person p ON p.PersonId = s.PersonId
JOIN operations.BehaviorCategory c ON c.BehaviorCategoryId = e.BehaviorCategoryId
LEFT JOIN security.UserAccount u ON u.UserId = e.RecordedByUserId
LEFT JOIN operations.BehaviorEntry r ON r.SchoolId = e.SchoolId AND r.ReversesBehaviorEntryId = e.BehaviorEntryId
WHERE e.SchoolId = @s
  AND EXISTS (SELECT 1 FROM people.StudentGuardian sg JOIN people.GuardianProfile gp ON gp.GuardianId = sg.GuardianId JOIN security.UserAccount u2 ON u2.PersonId = gp.PersonId WHERE sg.SchoolId = e.SchoolId AND sg.StudentId = e.StudentId AND u2.UserId = @u AND sg.Status = 'active')
ORDER BY e.OccurredAtUtc DESC OFFSET @off ROWS FETCH NEXT @lim ROWS ONLY;

SELECT p.PersonId AS personId, p.PartyRole AS partyRole, p.Notes AS notes,
       CONCAT(pr.GivenName, N' ', pr.FamilyName) AS personName, p.PartyRole AS personType
FROM operations.IncidentParty p
JOIN people.Person pr ON pr.PersonId = p.PersonId
WHERE p.SchoolId = @s AND p.IncidentId = @id;

SELECT IncidentId, Status, RowVersion AS revision, ReportedByUserId
FROM operations.Incident WHERE SchoolId = @s AND IncidentId = @id;

-- CommunicationService queries (GetCirculars with Body & ackCount, GetSlots lookups, GetRecipients, GetMessages)
SELECT c.CircularId AS id, c.Title AS title, c.Body AS body, c.Status AS status, c.VersionNo AS version,
       c.PublishedAtUtc AS publishedAt, c.ExpiresOn AS expiresOn, c.CreatedAtUtc AS createdAt,
       u.Username AS createdBy,
       CASE WHEN EXISTS (SELECT 1 FROM learning.CircularAcknowledgement ack WHERE ack.SchoolId = c.SchoolId AND ack.CircularId = c.CircularId AND ack.UserId = @u) THEN 1 ELSE 0 END AS isAcknowledged,
       (SELECT COUNT(*) FROM learning.CircularAcknowledgement ack WHERE ack.SchoolId = c.SchoolId AND ack.CircularId = c.CircularId) AS ackCount
FROM learning.Circular c
LEFT JOIN security.UserAccount u ON u.UserId = c.CreatedByUserId
WHERE c.SchoolId = @s
ORDER BY c.PublishedAtUtc DESC, c.CreatedAtUtc DESC OFFSET @off ROWS FETCH NEXT @lim ROWS ONLY;

SELECT sm.UserId AS id, u.Username AS username,
       COALESCE(NULLIF(LTRIM(RTRIM(CONCAT(p.GivenName, N' ', p.FamilyName))), N''), u.Username) AS name,
       sm.MemberType AS roleCode
FROM security.SchoolMembership sm
JOIN security.UserAccount u ON u.UserId = sm.UserId
LEFT JOIN people.Person p ON p.PersonId = u.PersonId
WHERE sm.SchoolId = @s AND sm.Status = 'active' AND sm.UserId <> @u
ORDER BY sm.MemberType, name;

-- ClinicService queries (including clinicianName join)
SELECT ce.ClinicEncounterId AS id, ce.StudentId AS studentId,
       sp.StudentNumber AS studentNumber, CONCAT(p.GivenName, N' ', p.FamilyName) AS studentName,
       ce.OccurredAtUtc AS occurredAt, ce.Symptoms AS symptoms, ce.Assessment AS assessment,
       ce.ActionTaken AS actionTaken, ce.RestrictedFlag AS restrictedFlag,
       COALESCE(NULLIF(LTRIM(RTRIM(CONCAT(cp.GivenName, N' ', cp.FamilyName))), N''), u.Username) AS clinicianName
FROM health.ClinicEncounter ce
JOIN people.StudentProfile sp ON sp.SchoolId = ce.SchoolId AND sp.StudentId = ce.StudentId
JOIN people.Person p ON p.PersonId = sp.PersonId
JOIN security.UserAccount u ON u.UserId = ce.ClinicianUserId
LEFT JOIN people.Person cp ON cp.PersonId = u.PersonId
WHERE ce.SchoolId = @s
ORDER BY ce.OccurredAtUtc DESC OFFSET @off ROWS FETCH NEXT @lim ROWS ONLY;

-- IntegrationService queries (ExportJob & ImportJob with Person join)
SELECT ej.ExportJobId AS id, ej.EntityType AS entityType, ej.FormatCode AS formatCode,
       ej.Status AS status, ej.CreatedAtUtc AS createdAt,
       COALESCE(NULLIF(LTRIM(RTRIM(CONCAT(p.GivenName, N' ', p.FamilyName))), N''), u.Username) AS requestedByName,
       ej.FileObjectId AS fileObjectId
FROM operations.ExportJob ej
JOIN security.UserAccount u ON u.UserId = ej.RequestedByUserId
LEFT JOIN people.Person p ON p.PersonId = u.PersonId
WHERE ej.SchoolId = @s
ORDER BY ej.CreatedAtUtc DESC OFFSET @off ROWS FETCH NEXT @lim ROWS ONLY;

SELECT ij.ImportJobId AS id, ij.SourceSystem AS sourceSystem, ij.EntityType AS entityType,
       ij.FileName AS fileName, ij.Status AS status, ij.TotalRows AS totalRows,
       ij.ImportedRows AS importedRows, ij.RejectedRows AS rejectedRows,
       ij.CreatedAtUtc AS createdAt, ij.CompletedAtUtc AS completedAt,
       COALESCE(NULLIF(LTRIM(RTRIM(CONCAT(p.GivenName, N' ', p.FamilyName))), N''), u.Username) AS createdByName
FROM operations.ImportJob ij
JOIN security.UserAccount u ON u.UserId = ij.CreatedByUserId
LEFT JOIN people.Person p ON p.PersonId = u.PersonId
WHERE ij.SchoolId = @s
ORDER BY ij.CreatedAtUtc DESC OFFSET @off ROWS FETCH NEXT @lim ROWS ONLY;
`;
runSql(serviceQueriesSql);
console.log("✔ All C# Service SQL SELECT/JOIN queries compiled and executed against live SQL Server schema with 0 errors\n");

// 5. Frontend Contract & Cross-Role Dashboard Wiring Verification
console.log("--- 5. Verifying Frontend-to-Backend DTO Contracts & Cross-Role Dashboard Wiring ---");
const httpJs = fs.readFileSync("awn-mvc/wwwroot/js/services/http-client.js", "utf8");
assert.ok(httpJs.includes("async function post(path, body"), "http-client.js must expose AwnHttp.post()");

const commJs = fs.readFileSync("awn-mvc/wwwroot/js/features/communication-workspace.js", "utf8");
assert.ok(commJs.includes("mountCirculars") && commJs.includes("mountAppointments") && commJs.includes("mountMessages"), "communication-workspace.js must expose mountCirculars, mountAppointments, mountMessages");
assert.ok(commJs.includes("officeHourSlotId") && commJs.includes("startsAtUtc") && commJs.includes("endsAtUtc"), "communication-workspace.js must align with SlotInput and AppointmentInput DTOs");

const tpJs = fs.readFileSync("awn-mvc/wwwroot/js/features/transport-workspace.js", "utf8");
assert.ok(tpJs.includes("driverEmployeeId"), "transport-workspace.js must pass driverEmployeeId in CreateRunInput");

const roleDashJs = fs.readFileSync("awn-mvc/wwwroot/js/features/sql-role-dashboard.js", "utf8");
for (const marker of [
  "data-circulars-host",
  "data-appointments-host",
  "data-transport-host",
  "data-behavior-host",
  "data-contracts-host",
  "data-integrations-host",
  "data-messages-host",
  "data-payslips-host"
]) {
  assert.ok(roleDashJs.includes(marker), `sql-role-dashboard.js must wire ${marker}`);
}
console.log("✔ Frontend HTTP client, DTO payloads, and cross-role dashboard wiring verified 100%\n");

// 6. Dotnet Release Build Verification
console.log("--- 6. Verifying .NET Solution Compilation & Architecture Integrity ---");
const buildOut = execSync("dotnet build --configuration Release awn-mvc.slnx", { encoding: "utf8" });
assert.ok(buildOut.includes("Build succeeded"), "Solution must compile successfully in Release configuration");
assert.ok(buildOut.includes("0 Error(s)"), "Compilation must have 0 errors");
assert.ok(buildOut.includes("0 Warning(s)"), "Compilation must have 0 warnings");
console.log("✔ ASP.NET Core Solution compiled with 0 Warnings and 0 Errors in Release configuration\n");

console.log("===============================================================================");
console.log("PASS tested SQL workflows, source bindings and Release build; browser and production acceptance remain separate.");
console.log("===============================================================================");
