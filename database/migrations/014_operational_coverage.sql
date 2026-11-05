SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;
CREATE TABLE operations.BehaviorCategory(
 BehaviorCategoryId uniqueidentifier NOT NULL CONSTRAINT DF_BehaviorCategory_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,
 Code nvarchar(50) NOT NULL,
 Name nvarchar(160) NOT NULL,
 DefaultPoints smallint NOT NULL,
 CONSTRAINT PK_BehaviorCategory PRIMARY KEY(BehaviorCategoryId),
 CONSTRAINT UQ_BehaviorCategory_Scope UNIQUE(SchoolId,BehaviorCategoryId),
 CONSTRAINT FK_BehaviorCategory_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 UNIQUE(SchoolId,Code)
);
CREATE TABLE operations.BehaviorEntry(
 BehaviorEntryId uniqueidentifier NOT NULL CONSTRAINT DF_BehaviorEntry_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,
 StudentId uniqueidentifier NOT NULL,
 BehaviorCategoryId uniqueidentifier NOT NULL,
 Points smallint NOT NULL,
 Note nvarchar(2000) NOT NULL,
 RecordedByUserId uniqueidentifier NOT NULL,
 OccurredAtUtc datetime2(3) NOT NULL,
 ReversesBehaviorEntryId uniqueidentifier NULL,
 CONSTRAINT PK_BehaviorEntry PRIMARY KEY(BehaviorEntryId),
 CONSTRAINT UQ_BehaviorEntry_Scope UNIQUE(SchoolId,BehaviorEntryId),
 CONSTRAINT FK_BehaviorEntry_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 CONSTRAINT FK_BehaviorEntry_Student FOREIGN KEY(SchoolId,StudentId) REFERENCES people.StudentProfile(SchoolId,StudentId),
 CONSTRAINT FK_BehaviorEntry_Category FOREIGN KEY(SchoolId,BehaviorCategoryId) REFERENCES operations.BehaviorCategory(SchoolId,BehaviorCategoryId),
 CONSTRAINT FK_BehaviorEntry_Author FOREIGN KEY(RecordedByUserId) REFERENCES security.UserAccount(UserId),
 CHECK(Points<>0)
);
ALTER TABLE operations.BehaviorEntry ADD CONSTRAINT FK_BehaviorEntry_Reversal FOREIGN KEY(SchoolId,ReversesBehaviorEntryId) REFERENCES operations.BehaviorEntry(SchoolId,BehaviorEntryId);
CREATE UNIQUE INDEX UX_BehaviorEntry_Reversal ON operations.BehaviorEntry(SchoolId,ReversesBehaviorEntryId) WHERE ReversesBehaviorEntryId IS NOT NULL;
CREATE TABLE attendance.LeaveEntitlement(
 LeaveEntitlementId uniqueidentifier NOT NULL CONSTRAINT DF_LeaveEntitlement_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,
 EmployeeId uniqueidentifier NOT NULL,
 LeaveTypeCode varchar(40) NOT NULL,
 PeriodStart date NOT NULL,
 PeriodEnd date NOT NULL,
 EntitledDays decimal(7,2) NOT NULL,
 CONSTRAINT PK_LeaveEntitlement PRIMARY KEY(LeaveEntitlementId),
 CONSTRAINT UQ_LeaveEntitlement_Scope UNIQUE(SchoolId,LeaveEntitlementId),
 CONSTRAINT FK_LeaveEntitlement_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 CONSTRAINT FK_LeaveEntitlement_Employee FOREIGN KEY(SchoolId,EmployeeId) REFERENCES people.EmployeeProfile(SchoolId,EmployeeId),
 UNIQUE(SchoolId,EmployeeId,LeaveTypeCode,PeriodStart),
 CHECK(PeriodStart<=PeriodEnd AND EntitledDays>=0)
);
CREATE TABLE attendance.LeaveUsage(
 LeaveUsageId uniqueidentifier NOT NULL CONSTRAINT DF_LeaveUsage_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,
 LeaveEntitlementId uniqueidentifier NOT NULL,
 LeaveRequestId uniqueidentifier NOT NULL,
 DaysUsed decimal(7,2) NOT NULL,
 CONSTRAINT PK_LeaveUsage PRIMARY KEY(LeaveUsageId),
 CONSTRAINT UQ_LeaveUsage_Scope UNIQUE(SchoolId,LeaveUsageId),
 CONSTRAINT FK_LeaveUsage_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 CONSTRAINT FK_LeaveUsage_Entitlement FOREIGN KEY(SchoolId,LeaveEntitlementId) REFERENCES attendance.LeaveEntitlement(SchoolId,LeaveEntitlementId),
 CONSTRAINT FK_LeaveUsage_Request FOREIGN KEY(SchoolId,LeaveRequestId) REFERENCES attendance.LeaveRequest(SchoolId,LeaveRequestId),
 UNIQUE(SchoolId,LeaveRequestId),
 CHECK(DaysUsed>0)
);
CREATE TABLE transport.RunChaperone(
 RunChaperoneId uniqueidentifier NOT NULL CONSTRAINT DF_RunChaperone_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,
 RouteRunId uniqueidentifier NOT NULL,
 EmployeeId uniqueidentifier NOT NULL,
 CONSTRAINT PK_RunChaperone PRIMARY KEY(RunChaperoneId),
 CONSTRAINT UQ_RunChaperone_Scope UNIQUE(SchoolId,RunChaperoneId),
 CONSTRAINT FK_RunChaperone_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 CONSTRAINT FK_RunChaperone_Run FOREIGN KEY(SchoolId,RouteRunId) REFERENCES transport.RouteRun(SchoolId,RouteRunId),
 CONSTRAINT FK_RunChaperone_Employee FOREIGN KEY(SchoolId,EmployeeId) REFERENCES people.EmployeeProfile(SchoolId,EmployeeId),
 UNIQUE(SchoolId,RouteRunId,EmployeeId)
);
CREATE TABLE transport.StudentRide(
 StudentRideId uniqueidentifier NOT NULL CONSTRAINT DF_StudentRide_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,
 RouteRunId uniqueidentifier NOT NULL,
 TransportEnrollmentId uniqueidentifier NOT NULL,
 BoardedAtUtc datetime2(3) NULL,
 AlightedAtUtc datetime2(3) NULL,
 RecordedByUserId uniqueidentifier NOT NULL,
 CONSTRAINT PK_StudentRide PRIMARY KEY(StudentRideId),
 CONSTRAINT UQ_StudentRide_Scope UNIQUE(SchoolId,StudentRideId),
 CONSTRAINT FK_StudentRide_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 CONSTRAINT FK_StudentRide_Run FOREIGN KEY(SchoolId,RouteRunId) REFERENCES transport.RouteRun(SchoolId,RouteRunId),
 CONSTRAINT FK_StudentRide_Enrollment FOREIGN KEY(SchoolId,TransportEnrollmentId) REFERENCES transport.TransportEnrollment(SchoolId,TransportEnrollmentId),
 CONSTRAINT FK_StudentRide_Recorder FOREIGN KEY(RecordedByUserId) REFERENCES security.UserAccount(UserId),
 UNIQUE(SchoolId,RouteRunId,TransportEnrollmentId),
 CHECK(AlightedAtUtc IS NULL OR (BoardedAtUtc IS NOT NULL AND AlightedAtUtc>=BoardedAtUtc))
);
CREATE TABLE transport.VehicleMaintenance(
 VehicleMaintenanceId uniqueidentifier NOT NULL CONSTRAINT DF_VehicleMaintenance_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,
 VehicleId uniqueidentifier NOT NULL,
 ServiceDate date NOT NULL,
 Description nvarchar(2000) NOT NULL,
 Cost decimal(19,4) NOT NULL,
 CurrencyCode char(3) NOT NULL,
 OdometerKm int NULL,
 CONSTRAINT PK_VehicleMaintenance PRIMARY KEY(VehicleMaintenanceId),
 CONSTRAINT UQ_VehicleMaintenance_Scope UNIQUE(SchoolId,VehicleMaintenanceId),
 CONSTRAINT FK_VehicleMaintenance_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 CONSTRAINT FK_VehicleMaintenance_Vehicle FOREIGN KEY(SchoolId,VehicleId) REFERENCES transport.Vehicle(SchoolId,VehicleId),
 CHECK(Cost>=0 AND (OdometerKm IS NULL OR OdometerKm>=0) AND CurrencyCode LIKE '[A-Z][A-Z][A-Z]')
);
CREATE TABLE transport.VehicleDocument(
 VehicleDocumentId uniqueidentifier NOT NULL CONSTRAINT DF_VehicleDocument_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,
 VehicleId uniqueidentifier NOT NULL,
 DocumentType varchar(50) NOT NULL,
 FileObjectId uniqueidentifier NOT NULL,
 ExpiresOn date NOT NULL,
 CONSTRAINT PK_VehicleDocument PRIMARY KEY(VehicleDocumentId),
 CONSTRAINT UQ_VehicleDocument_Scope UNIQUE(SchoolId,VehicleDocumentId),
 CONSTRAINT FK_VehicleDocument_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 CONSTRAINT FK_VehicleDocument_Vehicle FOREIGN KEY(SchoolId,VehicleId) REFERENCES transport.Vehicle(SchoolId,VehicleId),
 CONSTRAINT FK_VehicleDocument_File FOREIGN KEY(SchoolId,FileObjectId) REFERENCES core.FileObject(SchoolId,FileObjectId)
);
CREATE TABLE operations.VisitorLog(
 VisitorLogId uniqueidentifier NOT NULL CONSTRAINT DF_VisitorLog_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,
 VisitorName nvarchar(200) NOT NULL,
 Purpose nvarchar(1000) NOT NULL,
 HostEmployeeId uniqueidentifier NOT NULL,
 ArrivedAtUtc datetime2(3) NOT NULL,
 DepartedAtUtc datetime2(3) NULL,
 RecordedByUserId uniqueidentifier NOT NULL,
 CONSTRAINT PK_VisitorLog PRIMARY KEY(VisitorLogId),
 CONSTRAINT UQ_VisitorLog_Scope UNIQUE(SchoolId,VisitorLogId),
 CONSTRAINT FK_VisitorLog_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 CONSTRAINT FK_VisitorLog_Host FOREIGN KEY(SchoolId,HostEmployeeId) REFERENCES people.EmployeeProfile(SchoolId,EmployeeId),
 CONSTRAINT FK_VisitorLog_Recorder FOREIGN KEY(RecordedByUserId) REFERENCES security.UserAccount(UserId),
 CHECK(DepartedAtUtc IS NULL OR DepartedAtUtc>=ArrivedAtUtc)
);
CREATE TABLE health.StudentMedicalProfile(
 StudentMedicalProfileId uniqueidentifier NOT NULL CONSTRAINT DF_StudentMedicalProfile_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,
 StudentId uniqueidentifier NOT NULL,
 Allergies nvarchar(2000) NULL,
 ChronicConditions nvarchar(2000) NULL,
 EmergencyPlan nvarchar(3000) NULL,
 EmergencyContact nvarchar(300) NOT NULL,
 UpdatedByUserId uniqueidentifier NOT NULL,
 UpdatedAtUtc datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
 CONSTRAINT PK_StudentMedicalProfile PRIMARY KEY(StudentMedicalProfileId),
 CONSTRAINT UQ_StudentMedicalProfile_Scope UNIQUE(SchoolId,StudentMedicalProfileId),
 CONSTRAINT FK_StudentMedicalProfile_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 CONSTRAINT FK_StudentMedicalProfile_Student FOREIGN KEY(SchoolId,StudentId) REFERENCES people.StudentProfile(SchoolId,StudentId),
 CONSTRAINT FK_StudentMedicalProfile_Updater FOREIGN KEY(UpdatedByUserId) REFERENCES security.UserAccount(UserId),
 UNIQUE(SchoolId,StudentId)
);
CREATE TABLE hr.SalaryComponent(
 SalaryComponentId uniqueidentifier NOT NULL CONSTRAINT DF_SalaryComponent_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,
 Code nvarchar(50) NOT NULL,
 Name nvarchar(160) NOT NULL,
 ComponentType varchar(20) NOT NULL,
 CONSTRAINT PK_SalaryComponent PRIMARY KEY(SalaryComponentId),
 CONSTRAINT UQ_SalaryComponent_Scope UNIQUE(SchoolId,SalaryComponentId),
 CONSTRAINT FK_SalaryComponent_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 UNIQUE(SchoolId,Code),
 CHECK(ComponentType IN ('earning','deduction'))
);
CREATE TABLE hr.EmployeeSalaryComponent(
 EmployeeSalaryComponentId uniqueidentifier NOT NULL CONSTRAINT DF_EmployeeSalaryComponent_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,
 EmployeeId uniqueidentifier NOT NULL,
 SalaryComponentId uniqueidentifier NOT NULL,
 EffectiveFrom date NOT NULL,
 EffectiveTo date NULL,
 Amount decimal(19,4) NOT NULL,
 CurrencyCode char(3) NOT NULL,
 CONSTRAINT PK_EmployeeSalaryComponent PRIMARY KEY(EmployeeSalaryComponentId),
 CONSTRAINT UQ_EmployeeSalaryComponent_Scope UNIQUE(SchoolId,EmployeeSalaryComponentId),
 CONSTRAINT FK_EmployeeSalaryComponent_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 CONSTRAINT FK_EmployeeSalaryComponent_Employee FOREIGN KEY(SchoolId,EmployeeId) REFERENCES people.EmployeeProfile(SchoolId,EmployeeId),
 CONSTRAINT FK_EmployeeSalaryComponent_Component FOREIGN KEY(SchoolId,SalaryComponentId) REFERENCES hr.SalaryComponent(SchoolId,SalaryComponentId),
 CHECK(Amount>=0 AND (EffectiveTo IS NULL OR EffectiveTo>=EffectiveFrom) AND CurrencyCode LIKE '[A-Z][A-Z][A-Z]')
);
CREATE TABLE academic.CurriculumProgram(
 CurriculumProgramId uniqueidentifier NOT NULL CONSTRAINT DF_CurriculumProgram_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,
 Code nvarchar(50) NOT NULL,
 Name nvarchar(160) NOT NULL,
 CONSTRAINT PK_CurriculumProgram PRIMARY KEY(CurriculumProgramId),
 CONSTRAINT UQ_CurriculumProgram_Scope UNIQUE(SchoolId,CurriculumProgramId),
 CONSTRAINT FK_CurriculumProgram_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 UNIQUE(SchoolId,Code)
);
CREATE TABLE academic.ProgramGrade(
 ProgramGradeId uniqueidentifier NOT NULL CONSTRAINT DF_ProgramGrade_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,
 CurriculumProgramId uniqueidentifier NOT NULL,
 GradeLevelId uniqueidentifier NOT NULL,
 CONSTRAINT PK_ProgramGrade PRIMARY KEY(ProgramGradeId),
 CONSTRAINT UQ_ProgramGrade_Scope UNIQUE(SchoolId,ProgramGradeId),
 CONSTRAINT FK_ProgramGrade_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 CONSTRAINT FK_ProgramGrade_Program FOREIGN KEY(SchoolId,CurriculumProgramId) REFERENCES academic.CurriculumProgram(SchoolId,CurriculumProgramId),
 CONSTRAINT FK_ProgramGrade_Grade FOREIGN KEY(SchoolId,GradeLevelId) REFERENCES academic.GradeLevel(SchoolId,GradeLevelId),
 UNIQUE(SchoolId,CurriculumProgramId,GradeLevelId)
);
CREATE TABLE operations.ExportJob(
 ExportJobId uniqueidentifier NOT NULL CONSTRAINT DF_ExportJob_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,
 EntityType varchar(80) NOT NULL,
 FormatCode varchar(30) NOT NULL,
 FileObjectId uniqueidentifier NULL,
 RequestedByUserId uniqueidentifier NOT NULL,
 CreatedAtUtc datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
 Status varchar(20) NOT NULL DEFAULT 'queued',
 CONSTRAINT PK_ExportJob PRIMARY KEY(ExportJobId),
 CONSTRAINT UQ_ExportJob_Scope UNIQUE(SchoolId,ExportJobId),
 CONSTRAINT FK_ExportJob_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 CONSTRAINT FK_ExportJob_File FOREIGN KEY(SchoolId,FileObjectId) REFERENCES core.FileObject(SchoolId,FileObjectId),
 CONSTRAINT FK_ExportJob_Requester FOREIGN KEY(RequestedByUserId) REFERENCES security.UserAccount(UserId),
 CHECK(Status IN ('queued','processing','completed','failed','cancelled'))
);
COMMIT;
GO
