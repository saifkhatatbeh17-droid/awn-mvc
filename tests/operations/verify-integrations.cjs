const assert = require("node:assert/strict");
const { createRunner } = require("./qa-db-runner.cjs");

console.log("=== Verifying Phase 22: Integrations, OpenEMIS & Background Delivery Workflow ===");

const { runSql } = createRunner();

// 1. Verify schema migration 036 recorded
const maxVerOut = runSql("SET QUOTED_IDENTIFIER ON; SELECT Version FROM core.SchemaMigration;");
assert.ok(maxVerOut.includes("36"), "Migration 036 must be recorded in core.SchemaMigration");
console.log("✔ Migration 036 successfully recorded in core.SchemaMigration");

// 2. Verify permissions seeded
const permsOut = runSql("SET QUOTED_IDENTIFIER ON; SELECT Code FROM security.Permission WHERE Code IN ('integrations.read', 'integrations.manage', 'imports.manage', 'notifications.manage');");
assert.ok(permsOut.includes("integrations.read"), "integrations.read permission missing");
assert.ok(permsOut.includes("integrations.manage"), "integrations.manage permission missing");
assert.ok(permsOut.includes("imports.manage"), "imports.manage permission missing");
assert.ok(permsOut.includes("notifications.manage"), "notifications.manage permission missing");
console.log("✔ Security permissions (integrations.read, integrations.manage, imports.manage, notifications.manage) verified");

// 3. Verify RolePermission mappings
const rolePermsOut = runSql(`
  SET QUOTED_IDENTIFIER ON;
  SELECT r.Code as RoleCode, p.Code as PermCode 
  FROM security.RolePermission rp 
  JOIN security.Role r ON r.RoleId = rp.RoleId 
  JOIN security.Permission p ON p.PermissionId = rp.PermissionId 
  WHERE p.Code IN ('integrations.read', 'integrations.manage', 'imports.manage', 'notifications.manage');
`);
assert.ok(rolePermsOut.includes("admin"), "admin role mapping missing");
assert.ok(rolePermsOut.includes("principal"), "principal role mapping missing");
assert.ok(rolePermsOut.includes("school_admin"), "school_admin role mapping missing");
assert.ok(rolePermsOut.includes("platform_owner"), "platform_owner role mapping missing");
console.log("✔ Role-permission matrix verified for admin, principal, school_admin, platform_owner");

// 4. Test Trigger: operations.TR_ExportJob_Workflow (Empty EntityType 53600)
const testEmptyEntityTypeSql = `
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT OFF;

BEGIN TRANSACTION;
DECLARE @school uniqueidentifier = (SELECT TOP 1 SchoolId FROM core.School WHERE Status='active');
DECLARE @user uniqueidentifier = (SELECT TOP 1 UserId FROM security.UserAccount WHERE Status='active');

DECLARE @err int = 0;
BEGIN TRY
    INSERT operations.ExportJob (ExportJobId, SchoolId, EntityType, FormatCode, RequestedByUserId, CreatedAtUtc, Status)
    VALUES (NEWID(), @school, '   ', 'csv', @user, SYSUTCDATETIME(), 'queued');
END TRY
BEGIN CATCH
    SET @err = ERROR_NUMBER();
END CATCH

ROLLBACK TRANSACTION;

IF @err <> 53600
    THROW 50000, 'Expected error 53600 when inserting export job with empty EntityType', 1;
`;
runSql(testEmptyEntityTypeSql);
console.log("✔ Empty export job EntityType rejection verified (Error 53600)");

// 5. Test Trigger: operations.TR_ExportJob_Workflow (Empty FormatCode 53601)
const testEmptyFormatCodeSql = `
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT OFF;

BEGIN TRANSACTION;
DECLARE @school uniqueidentifier = (SELECT TOP 1 SchoolId FROM core.School WHERE Status='active');
DECLARE @user uniqueidentifier = (SELECT TOP 1 UserId FROM security.UserAccount WHERE Status='active');

DECLARE @err int = 0;
BEGIN TRY
    INSERT operations.ExportJob (ExportJobId, SchoolId, EntityType, FormatCode, RequestedByUserId, CreatedAtUtc, Status)
    VALUES (NEWID(), @school, 'openemis.students', '   ', @user, SYSUTCDATETIME(), 'queued');
END TRY
BEGIN CATCH
    SET @err = ERROR_NUMBER();
END CATCH

ROLLBACK TRANSACTION;

IF @err <> 53601
    THROW 50000, 'Expected error 53601 when inserting export job with empty FormatCode', 1;
`;
runSql(testEmptyFormatCodeSql);
console.log("✔ Empty export job FormatCode rejection verified (Error 53601)");

// 6. Test Trigger: operations.TR_ImportJob_Workflow & CK_ImportJob_Counts (Counts invariant 547 or 53602)
const testImportCountsSql = `
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT OFF;

BEGIN TRANSACTION;
DECLARE @school uniqueidentifier = (SELECT TOP 1 SchoolId FROM core.School WHERE Status='active');
DECLARE @user uniqueidentifier = (SELECT TOP 1 UserId FROM security.UserAccount WHERE Status='active');

DECLARE @err int = 0;
BEGIN TRY
    INSERT operations.ImportJob (ImportJobId, SchoolId, SourceSystem, EntityType, FileName, FileHash, Status, TotalRows, ImportedRows, RejectedRows, CreatedByUserId, CreatedAtUtc)
    VALUES (NEWID(), @school, N'openemis', N'students', N'students_sample.csv', 0x1234, 'processing', 10, 8, 5, @user, SYSUTCDATETIME());
END TRY
BEGIN CATCH
    SET @err = ERROR_NUMBER();
END CATCH

ROLLBACK TRANSACTION;

IF @err NOT IN (547, 53602)
    THROW 50000, 'Expected error 547 or 53602 when ImportedRows + RejectedRows > TotalRows', 1;
`;
runSql(testImportCountsSql);
console.log("✔ Import counts integrity invariant rejection verified (Error 547 / 53602)");

// 7. Full Positive Lifecycle Verification
const testLifecycleSql = `
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT ON;

BEGIN TRANSACTION;

DECLARE @school uniqueidentifier = (SELECT TOP 1 SchoolId FROM core.School WHERE Status='active');
DECLARE @user uniqueidentifier = (SELECT TOP 1 UserId FROM security.UserAccount WHERE Status='active');

-- Step A: Create ExportJob in queued state
DECLARE @exportId uniqueidentifier = NEWID();
INSERT operations.ExportJob (ExportJobId, SchoolId, EntityType, FormatCode, RequestedByUserId, CreatedAtUtc, Status)
VALUES (@exportId, @school, 'openemis.students', 'csv', @user, SYSUTCDATETIME(), 'queued');

-- Step B: Store generated FileObject & Complete ExportJob
DECLARE @fileId uniqueidentifier = NEWID();
INSERT core.FileObject (FileObjectId, SchoolId, StorageKey, OriginalName, ContentType, SizeBytes, Sha256, Classification, UploadedByUserId, CreatedAtUtc, Status)
VALUES (@fileId, @school, N'exports/openemis_students_test.csv', N'openemis_students.csv', 'text/csv', 2048, 0xABCDEF, 'internal', @user, SYSUTCDATETIME(), 'active');

UPDATE operations.ExportJob
SET FileObjectId = @fileId, Status = 'completed'
WHERE ExportJobId = @exportId;

-- Step C: Record ImportJob with partial errors
DECLARE @importId uniqueidentifier = NEWID();
INSERT operations.ImportJob (ImportJobId, SchoolId, SourceSystem, EntityType, FileName, FileHash, Status, TotalRows, ImportedRows, RejectedRows, CreatedByUserId, CreatedAtUtc, CompletedAtUtc)
VALUES (@importId, @school, N'openemis', N'students', N'incoming_batch.csv', 0x5566, 'completed', 10, 9, 1, @user, SYSUTCDATETIME(), SYSUTCDATETIME());

INSERT operations.ImportRowError (SchoolId, ImportJobId, RowNumber, FieldName, ErrorCode, SafeMessage)
VALUES (@school, @importId, 4, N'NationalId', 'INVALID_NATIONAL_ID', N'الرقم الوطني غير مطابق للشروط');

-- Step D: Send and Mark in-app Notification
DECLARE @notifId uniqueidentifier = NEWID();
INSERT learning.Notification (NotificationId, SchoolId, RecipientUserId, Title, Body, CreatedAtUtc)
VALUES (@notifId, @school, @user, N'اكتمال تصدير ملفات OpenEMIS', N'تم تجهيز ملف الطلبة بنجاح وهو متاح للتنزيل الآن.', SYSUTCDATETIME());

UPDATE learning.Notification
SET ReadAtUtc = SYSUTCDATETIME()
WHERE NotificationId = @notifId;

-- Assertions inside transaction
IF NOT EXISTS (SELECT 1 FROM operations.ExportJob WHERE ExportJobId = @exportId AND Status = 'completed' AND FileObjectId = @fileId)
    THROW 50001, 'ExportJob lifecycle failed to complete with FileObject attachment', 1;

IF NOT EXISTS (SELECT 1 FROM operations.ImportRowError WHERE ImportJobId = @importId AND RowNumber = 4)
    THROW 50002, 'ImportRowError was not properly recorded', 1;

IF NOT EXISTS (SELECT 1 FROM learning.Notification WHERE NotificationId = @notifId AND ReadAtUtc IS NOT NULL)
    THROW 50003, 'Notification read state was not properly updated', 1;

ROLLBACK TRANSACTION;
`;
runSql(testLifecycleSql);
console.log("✔ Positive end-to-end lifecycle verified (ExportJob -> FileObject -> ImportJob & RowError -> Notification Delivery)");

console.log("\n=======================================================");
console.log("ALL PHASE 22 INTEGRATIONS & DELIVERY TESTS PASSED 100%");
console.log("=======================================================");
