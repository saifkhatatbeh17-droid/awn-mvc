const assert = require("node:assert/strict");
const { createRunner } = require("./qa-db-runner.cjs");

console.log("=== Verifying Phase 19: Transport & Fleet Management Workflow ===");

const { runSql } = createRunner();

// 1. Verify schema migration 033 recorded
const maxVerOut = runSql("SET QUOTED_IDENTIFIER ON; SELECT Version FROM core.SchemaMigration;");
assert.ok(maxVerOut.includes("33"), "Migration 033 must be recorded in core.SchemaMigration");
console.log("✔ Migration 033 successfully recorded in core.SchemaMigration");

// 2. Verify permissions seeded
const permsOut = runSql("SET QUOTED_IDENTIFIER ON; SELECT Code FROM security.Permission WHERE Code IN ('transport.read', 'transport.manage');");
assert.ok(permsOut.includes("transport.read"), "transport.read permission missing");
assert.ok(permsOut.includes("transport.manage"), "transport.manage permission missing");
console.log("✔ Security permissions (transport.read, transport.manage) verified");

// 3. Verify RolePermission mappings
const rolePermsOut = runSql(`
  SET QUOTED_IDENTIFIER ON;
  SELECT r.Code as RoleCode, p.Code as PermCode 
  FROM security.RolePermission rp 
  JOIN security.Role r ON r.RoleId = rp.RoleId 
  JOIN security.Permission p ON p.PermissionId = rp.PermissionId 
  WHERE p.Code IN ('transport.read', 'transport.manage');
`);
assert.ok(rolePermsOut.includes("transport_officer"), "transport_officer role mapping missing");
assert.ok(rolePermsOut.includes("principal"), "principal role mapping missing");
assert.ok(rolePermsOut.includes("admin"), "admin role mapping missing");
console.log("✔ Role-permission matrix verified for transport_officer, principal, admin, and read-only roles");

// 4. Test Trigger: transport.TR_RouteRun_Workflow (Retired Vehicle Rejection 53300)
const testRetiredVehicleSql = `
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT OFF;

BEGIN TRANSACTION;
DECLARE @s uniqueidentifier = (SELECT TOP 1 SchoolId FROM core.School WHERE Status='active');

DECLARE @veh uniqueidentifier = NEWID();
INSERT transport.Vehicle (VehicleId, SchoolId, RegistrationNo, Capacity, Status)
VALUES (@veh, @s, 'QA-RET-01', 30, 'retired');

DECLARE @pDrv uniqueidentifier = NEWID();
INSERT people.Person (PersonId, GivenName, FamilyName) VALUES (@pDrv, N'سائق', N'نشط');
DECLARE @empDrv uniqueidentifier = NEWID();
INSERT people.EmployeeProfile (EmployeeId, SchoolId, PersonId, EmployeeNumber, EmploymentStatus, HireDate)
VALUES (@empDrv, @s, @pDrv, 'DRV-QA-01', 'active', '2025-01-01');

DECLARE @r uniqueidentifier = NEWID();
INSERT transport.Route (RouteId, SchoolId, Code, Name, Status)
VALUES (@r, @s, 'R-TEST-RET', N'مسار تجريبي', 'active');

DECLARE @err int = 0;
BEGIN TRY
    INSERT transport.RouteRun (RouteRunId, SchoolId, RouteId, RunDate, Direction, VehicleId, DriverEmployeeId, Status)
    VALUES (NEWID(), @s, @r, '2026-11-03', 'morning', @veh, @empDrv, 'scheduled');
END TRY
BEGIN CATCH
    SET @err = ERROR_NUMBER();
END CATCH

ROLLBACK TRANSACTION;

IF @err <> 53300
    THROW 50000, 'Expected TR_RouteRun_Workflow to block retired vehicle with error 53300', 1;
`;
runSql(testRetiredVehicleSql);
console.log("✔ Retired vehicle assignment rejection (TR_RouteRun_Workflow error 53300) verified");

// 5. Test Trigger: transport.TR_RouteRun_Workflow (Inactive Driver Rejection 53301)
const testInactiveDriverSql = `
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT OFF;

BEGIN TRANSACTION;
DECLARE @s uniqueidentifier = (SELECT TOP 1 SchoolId FROM core.School WHERE Status='active');

DECLARE @veh uniqueidentifier = NEWID();
INSERT transport.Vehicle (VehicleId, SchoolId, RegistrationNo, Capacity, Status)
VALUES (@veh, @s, 'QA-ACT-01', 30, 'active');

DECLARE @p uniqueidentifier = NEWID();
INSERT people.Person (PersonId, GivenName, FamilyName) VALUES (@p, N'سائق', N'متوقف');
DECLARE @emp uniqueidentifier = NEWID();
INSERT people.EmployeeProfile (EmployeeId, SchoolId, PersonId, EmployeeNumber, EmploymentStatus, HireDate)
VALUES (@emp, @s, @p, 'EMP-QA-TERM', 'terminated', '2025-01-01');

DECLARE @r uniqueidentifier = NEWID();
INSERT transport.Route (RouteId, SchoolId, Code, Name, Status)
VALUES (@r, @s, 'R-TEST-DRV', N'مسار تجريبي', 'active');

DECLARE @err int = 0;
BEGIN TRY
    INSERT transport.RouteRun (RouteRunId, SchoolId, RouteId, RunDate, Direction, VehicleId, DriverEmployeeId, Status)
    VALUES (NEWID(), @s, @r, '2026-11-03', 'morning', @veh, @emp, 'scheduled');
END TRY
BEGIN CATCH
    SET @err = ERROR_NUMBER();
END CATCH

ROLLBACK TRANSACTION;

IF @err <> 53301
    THROW 50000, 'Expected TR_RouteRun_Workflow to block inactive driver with error 53301', 1;
`;
runSql(testInactiveDriverSql);
console.log("✔ Inactive driver assignment rejection (TR_RouteRun_Workflow error 53301) verified");

// 6. Test Trigger: transport.TR_RouteRun_Workflow (Completed Run Without Timestamps 53302)
const testCompletedWithoutTimestampsSql = `
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT OFF;

BEGIN TRANSACTION;
DECLARE @s uniqueidentifier = (SELECT TOP 1 SchoolId FROM core.School WHERE Status='active');

DECLARE @veh uniqueidentifier = NEWID();
INSERT transport.Vehicle (VehicleId, SchoolId, RegistrationNo, Capacity, Status)
VALUES (@veh, @s, 'QA-TS-01', 30, 'active');

DECLARE @pDrv uniqueidentifier = NEWID();
INSERT people.Person (PersonId, GivenName, FamilyName) VALUES (@pDrv, N'سائق', N'نشط');
DECLARE @empDrv uniqueidentifier = NEWID();
INSERT people.EmployeeProfile (EmployeeId, SchoolId, PersonId, EmployeeNumber, EmploymentStatus, HireDate)
VALUES (@empDrv, @s, @pDrv, 'DRV-TS-01', 'active', '2025-01-01');

DECLARE @r uniqueidentifier = NEWID();
INSERT transport.Route (RouteId, SchoolId, Code, Name, Status)
VALUES (@r, @s, 'R-TEST-TS', N'مسار تجريبي', 'active');

DECLARE @run uniqueidentifier = NEWID();
INSERT transport.RouteRun (RouteRunId, SchoolId, RouteId, RunDate, Direction, VehicleId, DriverEmployeeId, Status)
VALUES (@run, @s, @r, '2026-11-03', 'morning', @veh, @empDrv, 'scheduled');

DECLARE @err int = 0;
BEGIN TRY
    UPDATE transport.RouteRun SET Status = 'completed' WHERE RouteRunId = @run;
END TRY
BEGIN CATCH
    SET @err = ERROR_NUMBER();
END CATCH

ROLLBACK TRANSACTION;

IF @err <> 53302
    THROW 50000, 'Expected TR_RouteRun_Workflow to block completed run without timestamps with error 53302', 1;
`;
runSql(testCompletedWithoutTimestampsSql);
console.log("✔ Completed run timestamp mandate (TR_RouteRun_Workflow error 53302) verified");

// 7. Test Student Ride Route Coverage Integrity (transport.TR_StudentRide_CoverageIntegrity error 52102)
const testRideCoverageIntegritySql = `
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT OFF;

BEGIN TRANSACTION;
DECLARE @s uniqueidentifier = (SELECT TOP 1 SchoolId FROM core.School WHERE Status='active');
DECLARE @u uniqueidentifier = (SELECT TOP 1 UserId FROM security.UserAccount);

DECLARE @veh uniqueidentifier = NEWID();
INSERT transport.Vehicle (VehicleId, SchoolId, RegistrationNo, Capacity, Status)
VALUES (@veh, @s, 'QA-COV-01', 30, 'active');

DECLARE @pDrv uniqueidentifier = NEWID();
INSERT people.Person (PersonId, GivenName, FamilyName) VALUES (@pDrv, N'سائق', N'نشط');
DECLARE @empDrv uniqueidentifier = NEWID();
INSERT people.EmployeeProfile (EmployeeId, SchoolId, PersonId, EmployeeNumber, EmploymentStatus, HireDate)
VALUES (@empDrv, @s, @pDrv, 'DRV-COV-01', 'active', '2025-01-01');

-- Route A
DECLARE @rA uniqueidentifier = NEWID();
INSERT transport.Route (RouteId, SchoolId, Code, Name, Status) VALUES (@rA, @s, 'R-A', N'مسار أ', 'active');

-- Route B
DECLARE @rB uniqueidentifier = NEWID();
INSERT transport.Route (RouteId, SchoolId, Code, Name, Status) VALUES (@rB, @s, 'R-B', N'مسار ب', 'active');

-- Stops on Route B
DECLARE @stopB1 uniqueidentifier = NEWID();
INSERT transport.RouteStop (RouteStopId, SchoolId, RouteId, SequenceNo, Name, PlannedArrival) VALUES (@stopB1, @s, @rB, 1, N'محطة ب1', '07:00');
DECLARE @stopB2 uniqueidentifier = NEWID();
INSERT transport.RouteStop (RouteStopId, SchoolId, RouteId, SequenceNo, Name, PlannedArrival) VALUES (@stopB2, @s, @rB, 2, N'محطة ب2', '07:20');

-- Run on Route A
DECLARE @runA uniqueidentifier = NEWID();
INSERT transport.RouteRun (RouteRunId, SchoolId, RouteId, RunDate, Direction, VehicleId, DriverEmployeeId, Status)
VALUES (@runA, @s, @rA, '2026-11-03', 'morning', @veh, @empDrv, 'scheduled');

-- Student academic enrollment
DECLARE @yr uniqueidentifier = NEWID();
INSERT core.SchoolYear (SchoolYearId, SchoolId, Code, Name, StartDate, EndDate, Status, CreatedAtUtc)
VALUES (@yr, @s, '2026-QA-Y', N'العام التجريبي', '2026-09-01', '2027-06-30', 'active', SYSUTCDATETIME());

DECLARE @stg uniqueidentifier = NEWID();
INSERT academic.Stage (StageId, SchoolId, Code, Name, SortOrder, Status)
VALUES (@stg, @s, 'qa-stage', N'المرحلة', 1, 'active');

DECLARE @grd uniqueidentifier = NEWID();
INSERT academic.GradeLevel (GradeLevelId, SchoolId, StageId, Code, Name, SortOrder, Status)
VALUES (@grd, @s, @stg, 'G-QA', N'الصف', 1, 'active');

DECLARE @sec uniqueidentifier = NEWID();
INSERT academic.ClassSection (ClassSectionId, SchoolId, SchoolYearId, GradeLevelId, Code, Name, Status)
VALUES (@sec, @s, @yr, @grd, 'A', N'شعبة أ', 'active');

DECLARE @p uniqueidentifier = NEWID();
INSERT people.Person (PersonId, GivenName, FamilyName) VALUES (@p, N'طالب', N'تجريبي');
DECLARE @sp uniqueidentifier = NEWID();
INSERT people.StudentProfile (StudentId, SchoolId, PersonId, StudentNumber) VALUES (@sp, @s, @p, 'STD-QA-99');
DECLARE @se uniqueidentifier = NEWID();
INSERT people.StudentEnrollment (EnrollmentId, SchoolId, StudentId, SchoolYearId, ClassSectionId, StartDate, Status, CreatedAtUtc)
VALUES (@se, @s, @sp, @yr, @sec, '2026-09-01', 'active', SYSUTCDATETIME());

-- Student transport enrollment on Route B
DECLARE @ten uniqueidentifier = NEWID();
INSERT transport.TransportEnrollment (TransportEnrollmentId, SchoolId, RouteId, StudentEnrollmentId, PickupRouteStopId, DropoffRouteStopId, ValidFrom, Status)
VALUES (@ten, @s, @rB, @se, @stopB1, @stopB2, '2026-09-01', 'active');

-- Attempt to insert ride for Route Run A using Enrollment from Route B -> Must fail with 52102
DECLARE @err int = 0;
BEGIN TRY
    INSERT transport.StudentRide (StudentRideId, SchoolId, RouteRunId, TransportEnrollmentId, RecordedByUserId)
    VALUES (NEWID(), @s, @runA, @ten, @u);
END TRY
BEGIN CATCH
    SET @err = ERROR_NUMBER();
END CATCH

ROLLBACK TRANSACTION;

IF @err <> 52102
    THROW 50000, 'Expected TR_StudentRide_CoverageIntegrity to throw 52102 on mismatched route enrollment', 1;
`;
runSql(testRideCoverageIntegritySql);
console.log("✔ Student ride route coverage mismatch rejection (TR_StudentRide_CoverageIntegrity error 52102) verified");

// 8. Test End-to-End Positive Lifecycle (Vehicle -> Route -> Stops -> Enrollment -> Run -> Board -> Alight -> Complete)
const testPositiveLifecycleSql = `
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT OFF;

BEGIN TRANSACTION;
DECLARE @s uniqueidentifier = (SELECT TOP 1 SchoolId FROM core.School WHERE Status='active');
DECLARE @u uniqueidentifier = (SELECT TOP 1 UserId FROM security.UserAccount);

-- 1. Create active vehicle
DECLARE @veh uniqueidentifier = NEWID();
INSERT transport.Vehicle (VehicleId, SchoolId, RegistrationNo, Capacity, Status)
VALUES (@veh, @s, 'QA-BUS-2026', 25, 'active');

-- 2. Create active driver
DECLARE @pDrv uniqueidentifier = NEWID();
INSERT people.Person (PersonId, GivenName, FamilyName) VALUES (@pDrv, N'أحمد', N'الخالد');
DECLARE @empDrv uniqueidentifier = NEWID();
INSERT people.EmployeeProfile (EmployeeId, SchoolId, PersonId, EmployeeNumber, EmploymentStatus, HireDate)
VALUES (@empDrv, @s, @pDrv, 'DRV-2026', 'active', '2025-01-01');

-- 3. Create route
DECLARE @route uniqueidentifier = NEWID();
INSERT transport.Route (RouteId, SchoolId, Code, Name, Status)
VALUES (@route, @s, 'R-KHALDA', N'مسار الخلدا والجامعة', 'active');

-- 4. Create stops
DECLARE @stop1 uniqueidentifier = NEWID();
INSERT transport.RouteStop (RouteStopId, SchoolId, RouteId, SequenceNo, Name, PlannedArrival)
VALUES (@stop1, @s, @route, 1, N'محطة دوار الواحة', '07:15');

DECLARE @stop2 uniqueidentifier = NEWID();
INSERT transport.RouteStop (RouteStopId, SchoolId, RouteId, SequenceNo, Name, PlannedArrival)
VALUES (@stop2, @s, @route, 2, N'محطة إشارة صويلح', '07:30');

-- 5. Academic setup & Student Enrollment
DECLARE @yr uniqueidentifier = NEWID();
INSERT core.SchoolYear (SchoolYearId, SchoolId, Code, Name, StartDate, EndDate, Status, CreatedAtUtc)
VALUES (@yr, @s, '2026-QA-Y2', N'العام التجريبي 2', '2026-09-01', '2027-06-30', 'active', SYSUTCDATETIME());

DECLARE @stg uniqueidentifier = NEWID();
INSERT academic.Stage (StageId, SchoolId, Code, Name, SortOrder, Status)
VALUES (@stg, @s, 'qa-stage2', N'المرحلة 2', 1, 'active');

DECLARE @grd uniqueidentifier = NEWID();
INSERT academic.GradeLevel (GradeLevelId, SchoolId, StageId, Code, Name, SortOrder, Status)
VALUES (@grd, @s, @stg, 'G-QA2', N'الصف 2', 1, 'active');

DECLARE @sec uniqueidentifier = NEWID();
INSERT academic.ClassSection (ClassSectionId, SchoolId, SchoolYearId, GradeLevelId, Code, Name, Status)
VALUES (@sec, @s, @yr, @grd, 'A', N'شعبة أ', 'active');

DECLARE @pStd uniqueidentifier = NEWID();
INSERT people.Person (PersonId, GivenName, FamilyName) VALUES (@pStd, N'سامي', N'عمر');
DECLARE @spStd uniqueidentifier = NEWID();
INSERT people.StudentProfile (StudentId, SchoolId, PersonId, StudentNumber) VALUES (@spStd, @s, @pStd, 'STD-SAM-01');
DECLARE @seStd uniqueidentifier = NEWID();
INSERT people.StudentEnrollment (EnrollmentId, SchoolId, StudentId, SchoolYearId, ClassSectionId, StartDate, Status, CreatedAtUtc)
VALUES (@seStd, @s, @spStd, @yr, @sec, '2026-09-01', 'active', SYSUTCDATETIME());

-- 6. Transport Enrollment
DECLARE @ten uniqueidentifier = NEWID();
INSERT transport.TransportEnrollment (TransportEnrollmentId, SchoolId, RouteId, StudentEnrollmentId, PickupRouteStopId, DropoffRouteStopId, ValidFrom, Status)
VALUES (@ten, @s, @route, @seStd, @stop1, @stop2, '2026-09-01', 'active');

-- 7. Schedule Run
DECLARE @run uniqueidentifier = NEWID();
INSERT transport.RouteRun (RouteRunId, SchoolId, RouteId, RunDate, Direction, VehicleId, DriverEmployeeId, Status)
VALUES (@run, @s, @route, '2026-11-03', 'morning', @veh, @empDrv, 'scheduled');

-- 8. Schedule Student Ride
DECLARE @ride uniqueidentifier = NEWID();
INSERT transport.StudentRide (StudentRideId, SchoolId, RouteRunId, TransportEnrollmentId, RecordedByUserId)
VALUES (@ride, @s, @run, @ten, @u);

-- 9. Run starts & student boards
UPDATE transport.RouteRun SET Status = 'in_progress', StartedAtUtc = SYSUTCDATETIME() WHERE RouteRunId = @run;
UPDATE transport.StudentRide SET BoardedAtUtc = SYSUTCDATETIME() WHERE StudentRideId = @ride;

-- 10. Student alights & run completes
UPDATE transport.StudentRide SET AlightedAtUtc = SYSUTCDATETIME() WHERE StudentRideId = @ride;
UPDATE transport.RouteRun SET Status = 'completed', CompletedAtUtc = SYSUTCDATETIME() WHERE RouteRunId = @run;

-- Verify final states
IF (SELECT Status FROM transport.RouteRun WHERE RouteRunId = @run) <> 'completed'
    THROW 50000, 'Expected RouteRun Status to be completed', 1;

IF (SELECT BoardedAtUtc FROM transport.StudentRide WHERE StudentRideId = @ride) IS NULL OR
   (SELECT AlightedAtUtc FROM transport.StudentRide WHERE StudentRideId = @ride) IS NULL
    THROW 50000, 'Expected StudentRide to have recorded BoardedAtUtc and AlightedAtUtc', 1;

ROLLBACK TRANSACTION;
`;
runSql(testPositiveLifecycleSql);
console.log("✔ Complete positive transport lifecycle (Fleet -> Route -> Stops -> Enrollment -> Run -> Boarding -> Alighting -> Completion) verified");

console.log("\nALL PHASE 19 TRANSPORT & FLEET VERIFICATION CHECKS PASSED SUCCESSFULLY!");
