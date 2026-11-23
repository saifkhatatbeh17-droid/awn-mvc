const assert = require("node:assert/strict");
const { createRunner } = require("./qa-db-runner.cjs");

console.log("=== Verifying Phase 21: Platform Tenancy & Multi-School Licensing Workflow ===");

const { runSql } = createRunner();

// 1. Verify schema migration 035 recorded
const maxVerOut = runSql("SET QUOTED_IDENTIFIER ON; SELECT Version FROM core.SchemaMigration;");
assert.ok(maxVerOut.includes("35"), "Migration 035 must be recorded in core.SchemaMigration");
console.log("✔ Migration 035 successfully recorded in core.SchemaMigration");

// 2. Verify permissions seeded
const permsOut = runSql("SET QUOTED_IDENTIFIER ON; SELECT Code FROM security.Permission WHERE Code IN ('platform.manage', 'tenancy.read', 'tenancy.manage');");
assert.ok(permsOut.includes("platform.manage"), "platform.manage permission missing");
assert.ok(permsOut.includes("tenancy.read"), "tenancy.read permission missing");
assert.ok(permsOut.includes("tenancy.manage"), "tenancy.manage permission missing");
console.log("✔ Security permissions (platform.manage, tenancy.read, tenancy.manage) verified");

// 3. Verify RolePermission mappings
const rolePermsOut = runSql(`
  SET QUOTED_IDENTIFIER ON;
  SELECT r.Code as RoleCode, p.Code as PermCode 
  FROM security.RolePermission rp 
  JOIN security.Role r ON r.RoleId = rp.RoleId 
  JOIN security.Permission p ON p.PermissionId = rp.PermissionId 
  WHERE p.Code IN ('platform.manage', 'tenancy.read', 'tenancy.manage');
`);
assert.ok(rolePermsOut.includes("platform_owner"), "platform_owner role mapping missing");
assert.ok(rolePermsOut.includes("organization_owner"), "organization_owner role mapping missing");
// Six-role model (migration 054): the retained admin role carries the retired platform roles' permissions.
const adminHoldsTenancy = rolePermsOut
  .split(/\r?\n/)
  .some((line) => {
    const [role, permission] = line.trim().split(/\s+/);
    return role === "admin" && permission === "tenancy.read";
  });
assert.ok(adminHoldsTenancy, "admin must hold tenancy.read under the six-role model");
console.log("✔ Role-permission matrix verified for platform_owner, organization_owner and admin");

// 4. Test Trigger: core.TR_Organization_Workflow (Invalid CountryCode 53500 or CHECK constraint 547)
const testInvalidCountrySql = `
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT OFF;

BEGIN TRANSACTION;
DECLARE @err int = 0;
BEGIN TRY
    INSERT core.Organization (OrganizationId, Code, Name, CountryCode, Status, CreatedAtUtc)
    VALUES (NEWID(), 'ORG-BAD-CC', N'مؤسسة غير صالحة', 'j1', 'active', SYSUTCDATETIME());
END TRY
BEGIN CATCH
    SET @err = ERROR_NUMBER();
END CATCH

ROLLBACK TRANSACTION;

IF @err NOT IN (547, 53500)
    THROW 50000, 'Expected rejection of invalid CountryCode with error 547 or 53500', 1;
`;
runSql(testInvalidCountrySql);
console.log("✔ Invalid country code format rejection verified");

// 5. Test Trigger: core.TR_School_Workflow (Empty TimeZoneId 53503)
const testEmptyTimeZoneSql = `
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT OFF;

BEGIN TRANSACTION;
DECLARE @org uniqueidentifier = (SELECT TOP 1 OrganizationId FROM core.Organization WHERE Status='active');

DECLARE @err int = 0;
BEGIN TRY
    INSERT core.School (SchoolId, OrganizationId, Code, Name, TimeZoneId, DefaultCulture, Status, CreatedAtUtc)
    VALUES (NEWID(), @org, 'SCH-NO-TZ', N'مدرسة بدون توقيت', '   ', 'ar-JO', 'active', SYSUTCDATETIME());
END TRY
BEGIN CATCH
    SET @err = ERROR_NUMBER();
END CATCH

ROLLBACK TRANSACTION;

IF @err <> 53503
    THROW 50000, 'Expected TR_School_Workflow to reject empty TimeZoneId with error 53503', 1;
`;
runSql(testEmptyTimeZoneSql);
console.log("✔ Mandatory TimeZoneId validation (TR_School_Workflow error 53503) verified");

// 6. Test Active License Capacity Trigger: core.TR_School_LicenseCapacity (Error 52305)
const testLicenseCapacityExceededSql = `
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT OFF;

BEGIN TRANSACTION;
-- 1. Create dedicated organization
DECLARE @org uniqueidentifier = NEWID();
INSERT core.Organization (OrganizationId, Code, Name, CountryCode, Status, CreatedAtUtc)
VALUES (@org, 'ORG-CAP-TEST', N'مؤسسة فحص الطاقة', 'JO', 'active', SYSUTCDATETIME());

-- 2. Create restricted plan (Max 1 school allowed)
DECLARE @plan uniqueidentifier = NEWID();
INSERT core.LicensePlan (LicensePlanId, Code, Name, MaximumSchools, MaximumStudents)
VALUES (@plan, 'PLAN-1-SCH', N'خطة مدرسة واحدة فقط', 1, 100);

-- 3. Assign active license
DECLARE @lic uniqueidentifier = NEWID();
INSERT core.OrganizationLicense (OrganizationLicenseId, OrganizationId, LicensePlanId, ValidFrom, ValidTo, Status)
VALUES (@lic, @org, @plan, '2026-01-01', '2027-12-31', 'active');

-- 4. Insert 1st school -> MUST SUCCEED
DECLARE @sch1 uniqueidentifier = NEWID();
INSERT core.School (SchoolId, OrganizationId, Code, Name, TimeZoneId, DefaultCulture, Status, CreatedAtUtc)
VALUES (@sch1, @org, 'SCH-CAP-01', N'المدرسة الأولى', 'Asia/Amman', 'ar-JO', 'active', SYSUTCDATETIME());

-- 5. Attempt to insert 2nd school -> MUST FAIL with 52305 (Active license capacity exceeded)
DECLARE @err int = 0;
BEGIN TRY
    DECLARE @sch2 uniqueidentifier = NEWID();
    INSERT core.School (SchoolId, OrganizationId, Code, Name, TimeZoneId, DefaultCulture, Status, CreatedAtUtc)
    VALUES (@sch2, @org, 'SCH-CAP-02', N'المدرسة الثانية المتجاوزة', 'Asia/Amman', 'ar-JO', 'active', SYSUTCDATETIME());
END TRY
BEGIN CATCH
    SET @err = ERROR_NUMBER();
END CATCH

ROLLBACK TRANSACTION;

IF @err <> 52305
    THROW 50000, 'Expected TR_School_LicenseCapacity to block exceeding school limit with error 52305', 1;
`;
runSql(testLicenseCapacityExceededSql);
console.log("✔ Active license school capacity enforcement (TR_School_LicenseCapacity error 52305) verified");

// 7. Test End-to-End Positive Tenancy Lifecycle (Organization -> Plan -> License -> Multi-School Provisioning)
const testPositiveTenancyLifecycleSql = `
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT OFF;

BEGIN TRANSACTION;
-- 1. Create Organization
DECLARE @org uniqueidentifier = NEWID();
INSERT core.Organization (OrganizationId, Code, Name, CountryCode, Status, CreatedAtUtc)
VALUES (@org, 'RAWAFED-EDU', N'مجموعة روافد التعليمية', 'JO', 'active', SYSUTCDATETIME());

-- 2. Create Plan with 3 Schools capacity
DECLARE @plan uniqueidentifier = NEWID();
INSERT core.LicensePlan (LicensePlanId, Code, Name, MaximumSchools, MaximumStudents)
VALUES (@plan, 'PLAN-CAMPUS-3', N'خطة مجمعات 3 مدارس', 3, 3000);

-- 3. Assign License
DECLARE @lic uniqueidentifier = NEWID();
INSERT core.OrganizationLicense (OrganizationLicenseId, OrganizationId, LicensePlanId, ValidFrom, ValidTo, Status)
VALUES (@lic, @org, @plan, '2026-09-01', '2027-08-31', 'active');

-- 4. Provision Branch 1
DECLARE @s1 uniqueidentifier = NEWID();
INSERT core.School (SchoolId, OrganizationId, Code, Name, TimeZoneId, DefaultCulture, Status, CreatedAtUtc)
VALUES (@s1, @org, 'RAWAFED-AMMAN', N'روافد - فرع عمان', 'Asia/Amman', 'ar-JO', 'active', SYSUTCDATETIME());

-- 5. Provision Branch 2
DECLARE @s2 uniqueidentifier = NEWID();
INSERT core.School (SchoolId, OrganizationId, Code, Name, TimeZoneId, DefaultCulture, Status, CreatedAtUtc)
VALUES (@s2, @org, 'RAWAFED-IRBID', N'روافد - فرع إربد', 'Asia/Amman', 'ar-JO', 'active', SYSUTCDATETIME());

-- Verify records exist
IF (SELECT COUNT(*) FROM core.School WHERE OrganizationId = @org) <> 2
    THROW 50000, 'Expected 2 schools provisioned for organization', 1;

IF (SELECT Status FROM core.OrganizationLicense WHERE OrganizationLicenseId = @lic) <> 'active'
    THROW 50000, 'Expected active organization license', 1;

ROLLBACK TRANSACTION;
`;
runSql(testPositiveTenancyLifecycleSql);
console.log("✔ Complete positive multi-tenancy & licensing lifecycle (Organization -> Plan -> License -> Multi-Branch Provisioning) verified");

console.log("\nALL PHASE 21 PLATFORM TENANCY & MULTI-SCHOOL LICENSING VERIFICATION CHECKS PASSED SUCCESSFULLY!");
