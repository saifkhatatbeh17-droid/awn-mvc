SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET NUMERIC_ROUNDABORT OFF;
GO
SET NOCOUNT ON;
SET XACT_ABORT ON;
BEGIN TRY
  BEGIN TRANSACTION;
  IF SCHEMA_ID(N'finance') IS NULL EXEC(N'CREATE SCHEMA finance AUTHORIZATION dbo');
  IF SCHEMA_ID(N'transport') IS NULL EXEC(N'CREATE SCHEMA transport AUTHORIZATION dbo');
  IF SCHEMA_ID(N'hr') IS NULL EXEC(N'CREATE SCHEMA hr AUTHORIZATION dbo');
  IF SCHEMA_ID(N'admissions') IS NULL EXEC(N'CREATE SCHEMA admissions AUTHORIZATION dbo');
  IF SCHEMA_ID(N'health') IS NULL EXEC(N'CREATE SCHEMA health AUTHORIZATION dbo');
  IF SCHEMA_ID(N'operations') IS NULL EXEC(N'CREATE SCHEMA operations AUTHORIZATION dbo');

  CREATE TABLE finance.StudentFeeAccount (
    StudentFeeAccountId uniqueidentifier NOT NULL CONSTRAINT DF_FeeAccount_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    StudentId uniqueidentifier NOT NULL,
    SchoolYearId uniqueidentifier NOT NULL,
    CurrencyCode char(3) NOT NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_FeeAccount_Status DEFAULT ('active'),
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_FeeAccount_Created DEFAULT SYSUTCDATETIME(),
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_StudentFeeAccount PRIMARY KEY CLUSTERED (StudentFeeAccountId),
    CONSTRAINT UQ_FeeAccount_StudentYear UNIQUE (SchoolId, StudentId, SchoolYearId),
    CONSTRAINT UQ_FeeAccount_ScopeId UNIQUE (SchoolId, StudentFeeAccountId),
    CONSTRAINT FK_FeeAccount_Student FOREIGN KEY (SchoolId, StudentId) REFERENCES people.StudentProfile(SchoolId, StudentId),
    CONSTRAINT FK_FeeAccount_Year FOREIGN KEY (SchoolId, SchoolYearId) REFERENCES core.SchoolYear(SchoolId, SchoolYearId),
    CONSTRAINT CK_FeeAccount_Currency CHECK (CurrencyCode LIKE '[A-Z][A-Z][A-Z]'),
    CONSTRAINT CK_FeeAccount_Status CHECK (Status IN ('active','closed','suspended'))
  );

  CREATE TABLE finance.FeeItem (
    FeeItemId uniqueidentifier NOT NULL CONSTRAINT DF_FeeItem_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    Code nvarchar(40) NOT NULL,
    Name nvarchar(160) NOT NULL,
    Description nvarchar(500) NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_FeeItem_Status DEFAULT ('active'),
    CONSTRAINT PK_FeeItem PRIMARY KEY CLUSTERED (FeeItemId),
    CONSTRAINT UQ_FeeItem_ScopeCode UNIQUE (SchoolId, Code),
    CONSTRAINT UQ_FeeItem_ScopeId UNIQUE (SchoolId, FeeItemId),
    CONSTRAINT FK_FeeItem_School FOREIGN KEY (SchoolId) REFERENCES core.School(SchoolId),
    CONSTRAINT CK_FeeItem_Status CHECK (Status IN ('active','inactive','archived'))
  );

  CREATE TABLE finance.Charge (
    ChargeId uniqueidentifier NOT NULL CONSTRAINT DF_Charge_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    StudentFeeAccountId uniqueidentifier NOT NULL,
    FeeItemId uniqueidentifier NOT NULL,
    Amount decimal(19,4) NOT NULL,
    CurrencyCode char(3) NOT NULL,
    DueDate date NOT NULL,
    Description nvarchar(500) NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_Charge_Status DEFAULT ('open'),
    CreatedByUserId uniqueidentifier NOT NULL,
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_Charge_Created DEFAULT SYSUTCDATETIME(),
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_Charge PRIMARY KEY CLUSTERED (ChargeId),
    CONSTRAINT UQ_Charge_ScopeId UNIQUE (SchoolId, ChargeId),
    CONSTRAINT FK_Charge_Account FOREIGN KEY (SchoolId, StudentFeeAccountId) REFERENCES finance.StudentFeeAccount(SchoolId, StudentFeeAccountId),
    CONSTRAINT FK_Charge_FeeItem FOREIGN KEY (SchoolId, FeeItemId) REFERENCES finance.FeeItem(SchoolId, FeeItemId),
    CONSTRAINT FK_Charge_Creator FOREIGN KEY (CreatedByUserId) REFERENCES security.UserAccount(UserId),
    CONSTRAINT CK_Charge_Amount CHECK (Amount >= 0),
    CONSTRAINT CK_Charge_Currency CHECK (CurrencyCode LIKE '[A-Z][A-Z][A-Z]'),
    CONSTRAINT CK_Charge_Status CHECK (Status IN ('open','partially_paid','paid','waived','cancelled','reversed'))
  );

  CREATE TABLE finance.ChargeAdjustment (
    ChargeAdjustmentId uniqueidentifier NOT NULL CONSTRAINT DF_ChargeAdjustment_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    ChargeId uniqueidentifier NOT NULL,
    AdjustmentType varchar(20) NOT NULL,
    Amount decimal(19,4) NOT NULL,
    Reason nvarchar(1000) NOT NULL,
    ApprovedByUserId uniqueidentifier NOT NULL,
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_ChargeAdjustment_Created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_ChargeAdjustment PRIMARY KEY CLUSTERED (ChargeAdjustmentId),
    CONSTRAINT FK_ChargeAdjustment_Charge FOREIGN KEY (SchoolId, ChargeId) REFERENCES finance.Charge(SchoolId, ChargeId),
    CONSTRAINT FK_ChargeAdjustment_Approver FOREIGN KEY (ApprovedByUserId) REFERENCES security.UserAccount(UserId),
    CONSTRAINT CK_ChargeAdjustment_Type CHECK (AdjustmentType IN ('discount','scholarship','waiver','debit_correction','credit_correction')),
    CONSTRAINT CK_ChargeAdjustment_Amount CHECK (Amount > 0)
  );

  CREATE TABLE finance.Installment (
    InstallmentId uniqueidentifier NOT NULL CONSTRAINT DF_Installment_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    ChargeId uniqueidentifier NOT NULL,
    SequenceNo smallint NOT NULL,
    DueDate date NOT NULL,
    Amount decimal(19,4) NOT NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_Installment_Status DEFAULT ('due'),
    CONSTRAINT PK_Installment PRIMARY KEY CLUSTERED (InstallmentId),
    CONSTRAINT UQ_Installment_Sequence UNIQUE (SchoolId, ChargeId, SequenceNo),
    CONSTRAINT UQ_Installment_ScopeId UNIQUE (SchoolId, InstallmentId),
    CONSTRAINT FK_Installment_Charge FOREIGN KEY (SchoolId, ChargeId) REFERENCES finance.Charge(SchoolId, ChargeId),
    CONSTRAINT CK_Installment_Sequence CHECK (SequenceNo > 0),
    CONSTRAINT CK_Installment_Amount CHECK (Amount > 0),
    CONSTRAINT CK_Installment_Status CHECK (Status IN ('due','partially_paid','paid','cancelled'))
  );

  CREATE TABLE finance.PaymentAttempt (
    PaymentAttemptId uniqueidentifier NOT NULL CONSTRAINT DF_PaymentAttempt_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    InstallmentId uniqueidentifier NOT NULL,
    ProviderCode varchar(60) NOT NULL,
    IdempotencyKey nvarchar(150) NOT NULL,
    Amount decimal(19,4) NOT NULL,
    CurrencyCode char(3) NOT NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_PaymentAttempt_Status DEFAULT ('created'),
    ProviderReference nvarchar(200) NULL,
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_PaymentAttempt_Created DEFAULT SYSUTCDATETIME(),
    CompletedAtUtc datetime2(3) NULL,
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_PaymentAttempt PRIMARY KEY CLUSTERED (PaymentAttemptId),
    CONSTRAINT UQ_PaymentAttempt_Idempotency UNIQUE (SchoolId, ProviderCode, IdempotencyKey),
    CONSTRAINT UQ_PaymentAttempt_ScopeId UNIQUE (SchoolId, PaymentAttemptId),
    CONSTRAINT FK_PaymentAttempt_Installment FOREIGN KEY (SchoolId, InstallmentId) REFERENCES finance.Installment(SchoolId, InstallmentId),
    CONSTRAINT CK_PaymentAttempt_Amount CHECK (Amount > 0),
    CONSTRAINT CK_PaymentAttempt_Status CHECK (Status IN ('created','pending','authorized','settled','failed','cancelled','refunded'))
  );

  CREATE TABLE finance.Payment (
    PaymentId uniqueidentifier NOT NULL CONSTRAINT DF_Payment_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    PaymentAttemptId uniqueidentifier NOT NULL,
    Amount decimal(19,4) NOT NULL,
    CurrencyCode char(3) NOT NULL,
    ProviderReference nvarchar(200) NULL,
    SettledAtUtc datetime2(3) NOT NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_Payment_Status DEFAULT ('settled'),
    CONSTRAINT PK_Payment PRIMARY KEY CLUSTERED (PaymentId),
    CONSTRAINT UQ_Payment_Attempt UNIQUE (SchoolId, PaymentAttemptId),
    CONSTRAINT UQ_Payment_ScopeId UNIQUE (SchoolId, PaymentId),
    CONSTRAINT FK_Payment_Attempt FOREIGN KEY (SchoolId, PaymentAttemptId) REFERENCES finance.PaymentAttempt(SchoolId, PaymentAttemptId),
    CONSTRAINT CK_Payment_Amount CHECK (Amount > 0),
    CONSTRAINT CK_Payment_Status CHECK (Status IN ('settled','partially_refunded','refunded','reversed'))
  );

  CREATE TABLE finance.PaymentReversal (
    PaymentReversalId uniqueidentifier NOT NULL CONSTRAINT DF_PaymentReversal_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    PaymentId uniqueidentifier NOT NULL,
    Amount decimal(19,4) NOT NULL,
    Reason nvarchar(1000) NOT NULL,
    ExternalReference nvarchar(200) NULL,
    ApprovedByUserId uniqueidentifier NOT NULL,
    ReversedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_PaymentReversal_At DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_PaymentReversal PRIMARY KEY CLUSTERED (PaymentReversalId),
    CONSTRAINT FK_PaymentReversal_Payment FOREIGN KEY (SchoolId, PaymentId) REFERENCES finance.Payment(SchoolId, PaymentId),
    CONSTRAINT FK_PaymentReversal_Approver FOREIGN KEY (ApprovedByUserId) REFERENCES security.UserAccount(UserId),
    CONSTRAINT CK_PaymentReversal_Amount CHECK (Amount > 0)
  );

  CREATE TABLE finance.Receipt (
    ReceiptId uniqueidentifier NOT NULL CONSTRAINT DF_Receipt_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    PaymentId uniqueidentifier NOT NULL,
    Serial nvarchar(100) NOT NULL,
    VerificationTokenHash binary(32) NOT NULL,
    IssuedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_Receipt_Issued DEFAULT SYSUTCDATETIME(),
    VoidedAtUtc datetime2(3) NULL,
    VoidReason nvarchar(1000) NULL,
    CONSTRAINT PK_Receipt PRIMARY KEY CLUSTERED (ReceiptId),
    CONSTRAINT UQ_Receipt_Payment UNIQUE (SchoolId, PaymentId),
    CONSTRAINT UQ_Receipt_Serial UNIQUE (SchoolId, Serial),
    CONSTRAINT FK_Receipt_Payment FOREIGN KEY (SchoolId, PaymentId) REFERENCES finance.Payment(SchoolId, PaymentId),
    CONSTRAINT CK_Receipt_Void CHECK ((VoidedAtUtc IS NULL AND VoidReason IS NULL) OR (VoidedAtUtc IS NOT NULL AND VoidReason IS NOT NULL))
  );

  CREATE TABLE transport.Vehicle (
    VehicleId uniqueidentifier NOT NULL CONSTRAINT DF_Vehicle_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    RegistrationNo nvarchar(50) NOT NULL,
    Capacity smallint NOT NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_Vehicle_Status DEFAULT ('active'),
    CONSTRAINT PK_Vehicle PRIMARY KEY CLUSTERED (VehicleId),
    CONSTRAINT UQ_Vehicle_SchoolRegistration UNIQUE (SchoolId, RegistrationNo),
    CONSTRAINT UQ_Vehicle_ScopeId UNIQUE (SchoolId, VehicleId),
    CONSTRAINT FK_Vehicle_School FOREIGN KEY (SchoolId) REFERENCES core.School(SchoolId),
    CONSTRAINT CK_Vehicle_Capacity CHECK (Capacity > 0),
    CONSTRAINT CK_Vehicle_Status CHECK (Status IN ('active','maintenance','inactive','retired'))
  );

  CREATE TABLE transport.Route (
    RouteId uniqueidentifier NOT NULL CONSTRAINT DF_Route_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    Code nvarchar(40) NOT NULL,
    Name nvarchar(160) NOT NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_Route_Status DEFAULT ('active'),
    CONSTRAINT PK_Route PRIMARY KEY CLUSTERED (RouteId),
    CONSTRAINT UQ_Route_SchoolCode UNIQUE (SchoolId, Code),
    CONSTRAINT UQ_Route_ScopeId UNIQUE (SchoolId, RouteId),
    CONSTRAINT FK_Route_School FOREIGN KEY (SchoolId) REFERENCES core.School(SchoolId),
    CONSTRAINT CK_Route_Status CHECK (Status IN ('active','inactive','archived'))
  );

  CREATE TABLE transport.RouteStop (
    RouteStopId uniqueidentifier NOT NULL CONSTRAINT DF_RouteStop_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    RouteId uniqueidentifier NOT NULL,
    SequenceNo smallint NOT NULL,
    Name nvarchar(160) NOT NULL,
    Latitude decimal(9,6) NULL,
    Longitude decimal(9,6) NULL,
    PlannedArrival time(0) NULL,
    CONSTRAINT PK_RouteStop PRIMARY KEY CLUSTERED (RouteStopId),
    CONSTRAINT UQ_RouteStop_Sequence UNIQUE (SchoolId, RouteId, SequenceNo),
    CONSTRAINT UQ_RouteStop_ScopeId UNIQUE (SchoolId, RouteId, RouteStopId),
    CONSTRAINT FK_RouteStop_Route FOREIGN KEY (SchoolId, RouteId) REFERENCES transport.Route(SchoolId, RouteId),
    CONSTRAINT CK_RouteStop_Sequence CHECK (SequenceNo > 0),
    CONSTRAINT CK_RouteStop_Latitude CHECK (Latitude IS NULL OR Latitude BETWEEN -90 AND 90),
    CONSTRAINT CK_RouteStop_Longitude CHECK (Longitude IS NULL OR Longitude BETWEEN -180 AND 180)
  );

  CREATE TABLE transport.TransportEnrollment (
    TransportEnrollmentId uniqueidentifier NOT NULL CONSTRAINT DF_TransportEnrollment_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    StudentEnrollmentId uniqueidentifier NOT NULL,
    RouteId uniqueidentifier NOT NULL,
    PickupRouteStopId uniqueidentifier NOT NULL,
    DropoffRouteStopId uniqueidentifier NOT NULL,
    ValidFrom date NOT NULL,
    ValidTo date NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_TransportEnrollment_Status DEFAULT ('active'),
    CONSTRAINT PK_TransportEnrollment PRIMARY KEY CLUSTERED (TransportEnrollmentId),
    CONSTRAINT UQ_TransportEnrollment_ScopeId UNIQUE (SchoolId, TransportEnrollmentId),
    CONSTRAINT FK_TransportEnrollment_Student FOREIGN KEY (SchoolId, StudentEnrollmentId) REFERENCES people.StudentEnrollment(SchoolId, EnrollmentId),
    CONSTRAINT FK_TransportEnrollment_Route FOREIGN KEY (SchoolId, RouteId) REFERENCES transport.Route(SchoolId, RouteId),
    CONSTRAINT FK_TransportEnrollment_Pickup FOREIGN KEY (SchoolId, RouteId, PickupRouteStopId) REFERENCES transport.RouteStop(SchoolId, RouteId, RouteStopId),
    CONSTRAINT FK_TransportEnrollment_Dropoff FOREIGN KEY (SchoolId, RouteId, DropoffRouteStopId) REFERENCES transport.RouteStop(SchoolId, RouteId, RouteStopId),
    CONSTRAINT CK_TransportEnrollment_Dates CHECK (ValidTo IS NULL OR ValidFrom <= ValidTo),
    CONSTRAINT CK_TransportEnrollment_Status CHECK (Status IN ('active','paused','ended'))
  );

  CREATE TABLE transport.RouteRun (
    RouteRunId uniqueidentifier NOT NULL CONSTRAINT DF_RouteRun_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    RouteId uniqueidentifier NOT NULL,
    VehicleId uniqueidentifier NOT NULL,
    DriverEmployeeId uniqueidentifier NOT NULL,
    RunDate date NOT NULL,
    Direction varchar(20) NOT NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_RouteRun_Status DEFAULT ('scheduled'),
    StartedAtUtc datetime2(3) NULL,
    CompletedAtUtc datetime2(3) NULL,
    CONSTRAINT PK_RouteRun PRIMARY KEY CLUSTERED (RouteRunId),
    CONSTRAINT UQ_RouteRun_ScopeId UNIQUE (SchoolId, RouteRunId),
    CONSTRAINT FK_RouteRun_Route FOREIGN KEY (SchoolId, RouteId) REFERENCES transport.Route(SchoolId, RouteId),
    CONSTRAINT FK_RouteRun_Vehicle FOREIGN KEY (SchoolId, VehicleId) REFERENCES transport.Vehicle(SchoolId, VehicleId),
    CONSTRAINT FK_RouteRun_Driver FOREIGN KEY (SchoolId, DriverEmployeeId) REFERENCES people.EmployeeProfile(SchoolId, EmployeeId),
    CONSTRAINT CK_RouteRun_Direction CHECK (Direction IN ('morning','afternoon')),
    CONSTRAINT CK_RouteRun_Status CHECK (Status IN ('scheduled','in_progress','completed','cancelled')),
    CONSTRAINT CK_RouteRun_Times CHECK (CompletedAtUtc IS NULL OR StartedAtUtc IS NULL OR StartedAtUtc <= CompletedAtUtc)
  );

  CREATE TABLE transport.RideNotice (
    RideNoticeId uniqueidentifier NOT NULL CONSTRAINT DF_RideNotice_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    TransportEnrollmentId uniqueidentifier NOT NULL,
    NoticeDate date NOT NULL,
    Direction varchar(20) NOT NULL,
    Reason nvarchar(500) NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_RideNotice_Status DEFAULT ('active'),
    CreatedByUserId uniqueidentifier NOT NULL,
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_RideNotice_Created DEFAULT SYSUTCDATETIME(),
    CancelledAtUtc datetime2(3) NULL,
    CONSTRAINT PK_RideNotice PRIMARY KEY CLUSTERED (RideNoticeId),
    CONSTRAINT FK_RideNotice_Enrollment FOREIGN KEY (SchoolId, TransportEnrollmentId) REFERENCES transport.TransportEnrollment(SchoolId, TransportEnrollmentId),
    CONSTRAINT FK_RideNotice_User FOREIGN KEY (CreatedByUserId) REFERENCES security.UserAccount(UserId),
    CONSTRAINT CK_RideNotice_Direction CHECK (Direction IN ('morning','afternoon','both')),
    CONSTRAINT CK_RideNotice_Status CHECK (Status IN ('active','cancelled','processed'))
  );
  CREATE UNIQUE INDEX UX_RideNotice_ActiveDay ON transport.RideNotice(SchoolId, TransportEnrollmentId, NoticeDate) WHERE Status='active';

  CREATE TABLE hr.EmploymentContract (
    EmploymentContractId uniqueidentifier NOT NULL CONSTRAINT DF_EmploymentContract_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    EmployeeId uniqueidentifier NOT NULL,
    ContractNumber nvarchar(80) NOT NULL,
    ContractType varchar(30) NOT NULL,
    StartDate date NOT NULL,
    EndDate date NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_EmploymentContract_Status DEFAULT ('draft'),
    DocumentFileObjectId uniqueidentifier NULL,
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_EmploymentContract PRIMARY KEY CLUSTERED (EmploymentContractId),
    CONSTRAINT UQ_EmploymentContract_Number UNIQUE (SchoolId, ContractNumber),
    CONSTRAINT FK_EmploymentContract_Employee FOREIGN KEY (SchoolId, EmployeeId) REFERENCES people.EmployeeProfile(SchoolId, EmployeeId),
    CONSTRAINT FK_EmploymentContract_File FOREIGN KEY (SchoolId, DocumentFileObjectId) REFERENCES core.FileObject(SchoolId, FileObjectId),
    CONSTRAINT CK_EmploymentContract_Dates CHECK (EndDate IS NULL OR StartDate <= EndDate),
    CONSTRAINT CK_EmploymentContract_Status CHECK (Status IN ('draft','active','expired','terminated','archived'))
  );

  CREATE TABLE hr.PayrollRun (
    PayrollRunId uniqueidentifier NOT NULL CONSTRAINT DF_PayrollRun_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    PeriodStart date NOT NULL,
    PeriodEnd date NOT NULL,
    RunNo smallint NOT NULL CONSTRAINT DF_PayrollRun_No DEFAULT (1),
    CurrencyCode char(3) NOT NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_PayrollRun_Status DEFAULT ('draft'),
    ApprovedByUserId uniqueidentifier NULL,
    ApprovedAtUtc datetime2(3) NULL,
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_PayrollRun_Created DEFAULT SYSUTCDATETIME(),
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_PayrollRun PRIMARY KEY CLUSTERED (PayrollRunId),
    CONSTRAINT UQ_PayrollRun_Period UNIQUE (SchoolId, PeriodStart, PeriodEnd, RunNo),
    CONSTRAINT UQ_PayrollRun_ScopeId UNIQUE (SchoolId, PayrollRunId),
    CONSTRAINT FK_PayrollRun_School FOREIGN KEY (SchoolId) REFERENCES core.School(SchoolId),
    CONSTRAINT FK_PayrollRun_Approver FOREIGN KEY (ApprovedByUserId) REFERENCES security.UserAccount(UserId),
    CONSTRAINT CK_PayrollRun_Dates CHECK (PeriodStart <= PeriodEnd),
    CONSTRAINT CK_PayrollRun_RunNo CHECK (RunNo > 0),
    CONSTRAINT CK_PayrollRun_Status CHECK (Status IN ('draft','calculated','submitted','approved','paid','cancelled'))
  );

  CREATE TABLE hr.PayrollRunLine (
    PayrollRunLineId uniqueidentifier NOT NULL CONSTRAINT DF_PayrollLine_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    PayrollRunId uniqueidentifier NOT NULL,
    EmployeeId uniqueidentifier NOT NULL,
    GrossAmount decimal(19,4) NOT NULL,
    DeductionAmount decimal(19,4) NOT NULL,
    NetAmount decimal(19,4) NOT NULL,
    CurrencyCode char(3) NOT NULL,
    BreakdownJson nvarchar(max) NOT NULL,
    CONSTRAINT PK_PayrollRunLine PRIMARY KEY CLUSTERED (PayrollRunLineId),
    CONSTRAINT UQ_PayrollRunLine_Employee UNIQUE (SchoolId, PayrollRunId, EmployeeId),
    CONSTRAINT FK_PayrollLine_Run FOREIGN KEY (SchoolId, PayrollRunId) REFERENCES hr.PayrollRun(SchoolId, PayrollRunId),
    CONSTRAINT FK_PayrollLine_Employee FOREIGN KEY (SchoolId, EmployeeId) REFERENCES people.EmployeeProfile(SchoolId, EmployeeId),
    CONSTRAINT CK_PayrollLine_Amounts CHECK (GrossAmount >= 0 AND DeductionAmount >= 0 AND NetAmount = GrossAmount - DeductionAmount),
    CONSTRAINT CK_PayrollLine_Json CHECK (ISJSON(BreakdownJson)=1)
  );

  CREATE TABLE admissions.Application (
    ApplicationId uniqueidentifier NOT NULL CONSTRAINT DF_Application_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    ApplicationNumber nvarchar(80) NOT NULL,
    ApplicantPersonId uniqueidentifier NOT NULL,
    SchoolYearId uniqueidentifier NOT NULL,
    DesiredGradeLevelId uniqueidentifier NOT NULL,
    Status varchar(25) NOT NULL CONSTRAINT DF_Application_Status DEFAULT ('submitted'),
    SubmittedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_Application_Submitted DEFAULT SYSUTCDATETIME(),
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_Application PRIMARY KEY CLUSTERED (ApplicationId),
    CONSTRAINT UQ_Application_Number UNIQUE (SchoolId, ApplicationNumber),
    CONSTRAINT UQ_Application_ScopeId UNIQUE (SchoolId, ApplicationId),
    CONSTRAINT FK_Application_School FOREIGN KEY (SchoolId) REFERENCES core.School(SchoolId),
    CONSTRAINT FK_Application_Person FOREIGN KEY (ApplicantPersonId) REFERENCES people.Person(PersonId),
    CONSTRAINT FK_Application_Year FOREIGN KEY (SchoolId, SchoolYearId) REFERENCES core.SchoolYear(SchoolId, SchoolYearId),
    CONSTRAINT FK_Application_Grade FOREIGN KEY (SchoolId, DesiredGradeLevelId) REFERENCES academic.GradeLevel(SchoolId, GradeLevelId),
    CONSTRAINT CK_Application_Status CHECK (Status IN ('draft','submitted','under_review','waitlisted','accepted','rejected','withdrawn','enrolled'))
  );

  CREATE TABLE admissions.ApplicationDecision (
    ApplicationDecisionId uniqueidentifier NOT NULL CONSTRAINT DF_ApplicationDecision_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    ApplicationId uniqueidentifier NOT NULL,
    ActorUserId uniqueidentifier NOT NULL,
    Decision varchar(25) NOT NULL,
    Reason nvarchar(2000) NULL,
    OccurredAtUtc datetime2(3) NOT NULL CONSTRAINT DF_ApplicationDecision_At DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_ApplicationDecision PRIMARY KEY CLUSTERED (ApplicationDecisionId),
    CONSTRAINT FK_ApplicationDecision_Application FOREIGN KEY (SchoolId, ApplicationId) REFERENCES admissions.Application(SchoolId, ApplicationId),
    CONSTRAINT FK_ApplicationDecision_Actor FOREIGN KEY (ActorUserId) REFERENCES security.UserAccount(UserId),
    CONSTRAINT CK_ApplicationDecision_Decision CHECK (Decision IN ('under_review','waitlisted','accepted','rejected','withdrawn'))
  );

  CREATE TABLE health.ClinicEncounter (
    ClinicEncounterId uniqueidentifier NOT NULL CONSTRAINT DF_ClinicEncounter_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    StudentId uniqueidentifier NOT NULL,
    ClinicianUserId uniqueidentifier NOT NULL,
    OccurredAtUtc datetime2(3) NOT NULL,
    Symptoms nvarchar(2000) NULL,
    Assessment nvarchar(2000) NULL,
    ActionTaken nvarchar(2000) NULL,
    RestrictedFlag bit NOT NULL CONSTRAINT DF_ClinicEncounter_Restricted DEFAULT (1),
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_ClinicEncounter_Created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_ClinicEncounter PRIMARY KEY CLUSTERED (ClinicEncounterId),
    CONSTRAINT FK_ClinicEncounter_Student FOREIGN KEY (SchoolId, StudentId) REFERENCES people.StudentProfile(SchoolId, StudentId),
    CONSTRAINT FK_ClinicEncounter_Clinician FOREIGN KEY (ClinicianUserId) REFERENCES security.UserAccount(UserId)
  );

  CREATE TABLE operations.Incident (
    IncidentId uniqueidentifier NOT NULL CONSTRAINT DF_Incident_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    OccurredAtUtc datetime2(3) NOT NULL,
    CategoryCode varchar(50) NOT NULL,
    Severity varchar(20) NOT NULL,
    Summary nvarchar(2000) NOT NULL,
    FollowUp nvarchar(3000) NULL,
    Confidentiality varchar(20) NOT NULL CONSTRAINT DF_Incident_Confidentiality DEFAULT ('restricted'),
    Status varchar(20) NOT NULL CONSTRAINT DF_Incident_Status DEFAULT ('open'),
    ReportedByUserId uniqueidentifier NOT NULL,
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_Incident_Created DEFAULT SYSUTCDATETIME(),
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_Incident PRIMARY KEY CLUSTERED (IncidentId),
    CONSTRAINT UQ_Incident_ScopeId UNIQUE (SchoolId, IncidentId),
    CONSTRAINT FK_Incident_School FOREIGN KEY (SchoolId) REFERENCES core.School(SchoolId),
    CONSTRAINT FK_Incident_Reporter FOREIGN KEY (ReportedByUserId) REFERENCES security.UserAccount(UserId),
    CONSTRAINT CK_Incident_Severity CHECK (Severity IN ('low','medium','high','critical')),
    CONSTRAINT CK_Incident_Confidentiality CHECK (Confidentiality IN ('school','restricted','highly_restricted')),
    CONSTRAINT CK_Incident_Status CHECK (Status IN ('open','investigating','follow_up','resolved','closed'))
  );

  CREATE TABLE operations.IncidentParty (
    IncidentId uniqueidentifier NOT NULL,
    SchoolId uniqueidentifier NOT NULL,
    PersonId uniqueidentifier NOT NULL,
    PartyRole varchar(30) NOT NULL,
    Notes nvarchar(1000) NULL,
    CONSTRAINT PK_IncidentParty PRIMARY KEY (SchoolId, IncidentId, PersonId, PartyRole),
    CONSTRAINT FK_IncidentParty_Incident FOREIGN KEY (SchoolId, IncidentId) REFERENCES operations.Incident(SchoolId, IncidentId),
    CONSTRAINT FK_IncidentParty_Person FOREIGN KEY (PersonId) REFERENCES people.Person(PersonId),
    CONSTRAINT CK_IncidentParty_Role CHECK (PartyRole IN ('reported_by','student','employee','guardian','witness','other'))
  );

  CREATE TABLE operations.ImportJob (
    ImportJobId uniqueidentifier NOT NULL CONSTRAINT DF_ImportJob_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    SourceSystem nvarchar(60) NOT NULL,
    EntityType nvarchar(80) NOT NULL,
    FileName nvarchar(255) NOT NULL,
    FileHash binary(32) NOT NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_ImportJob_Status DEFAULT ('queued'),
    TotalRows int NOT NULL,
    ImportedRows int NOT NULL CONSTRAINT DF_ImportJob_Imported DEFAULT (0),
    RejectedRows int NOT NULL CONSTRAINT DF_ImportJob_Rejected DEFAULT (0),
    CreatedByUserId uniqueidentifier NOT NULL,
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_ImportJob_Created DEFAULT SYSUTCDATETIME(),
    CompletedAtUtc datetime2(3) NULL,
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_ImportJob PRIMARY KEY CLUSTERED (ImportJobId),
    CONSTRAINT UQ_ImportJob_Fingerprint UNIQUE (SchoolId, SourceSystem, EntityType, FileHash),
    CONSTRAINT UQ_ImportJob_ScopeId UNIQUE (SchoolId, ImportJobId),
    CONSTRAINT FK_ImportJob_School FOREIGN KEY (SchoolId) REFERENCES core.School(SchoolId),
    CONSTRAINT FK_ImportJob_Creator FOREIGN KEY (CreatedByUserId) REFERENCES security.UserAccount(UserId),
    CONSTRAINT CK_ImportJob_Status CHECK (Status IN ('queued','validating','ready','processing','completed','completed_with_errors','failed','cancelled')),
    CONSTRAINT CK_ImportJob_Counts CHECK (TotalRows >= 0 AND ImportedRows >= 0 AND RejectedRows >= 0 AND ImportedRows + RejectedRows <= TotalRows)
  );

  CREATE TABLE operations.ImportRowError (
    ImportRowErrorId bigint IDENTITY(1,1) NOT NULL,
    SchoolId uniqueidentifier NOT NULL,
    ImportJobId uniqueidentifier NOT NULL,
    RowNumber int NOT NULL,
    FieldName nvarchar(120) NULL,
    ErrorCode varchar(100) NOT NULL,
    SafeMessage nvarchar(1000) NOT NULL,
    RawValueHash binary(32) NULL,
    CONSTRAINT PK_ImportRowError PRIMARY KEY CLUSTERED (ImportRowErrorId),
    CONSTRAINT FK_ImportRowError_Job FOREIGN KEY (SchoolId, ImportJobId) REFERENCES operations.ImportJob(SchoolId, ImportJobId),
    CONSTRAINT CK_ImportRowError_Row CHECK (RowNumber > 0)
  );

  CREATE INDEX IX_Charge_AccountDue ON finance.Charge(SchoolId, StudentFeeAccountId, DueDate, Status) INCLUDE (FeeItemId, Amount, CurrencyCode);
  CREATE INDEX IX_Installment_DueStatus ON finance.Installment(SchoolId, DueDate, Status) INCLUDE (ChargeId, Amount);
  CREATE INDEX IX_PaymentAttempt_StatusCreated ON finance.PaymentAttempt(SchoolId, Status, CreatedAtUtc);
  CREATE INDEX IX_RouteRun_DateStatus ON transport.RouteRun(SchoolId, RunDate, Status, Direction);
  CREATE INDEX IX_PayrollRun_PeriodStatus ON hr.PayrollRun(SchoolId, PeriodStart, PeriodEnd, Status);
  CREATE INDEX IX_Application_StatusSubmitted ON admissions.Application(SchoolId, Status, SubmittedAtUtc DESC);
  CREATE INDEX IX_ClinicEncounter_StudentTime ON health.ClinicEncounter(SchoolId, StudentId, OccurredAtUtc DESC);
  CREATE INDEX IX_Incident_StatusTime ON operations.Incident(SchoolId, Status, OccurredAtUtc DESC);
  CREATE INDEX IX_ImportRowError_JobRow ON operations.ImportRowError(SchoolId, ImportJobId, RowNumber);

  COMMIT TRANSACTION;
END TRY
BEGIN CATCH
  IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
  THROW;
END CATCH;
GO

