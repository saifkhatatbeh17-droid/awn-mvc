SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET NUMERIC_ROUNDABORT OFF;
GO
/* Awn database baseline. Apply to an explicitly selected empty SQL Server database. */
SET NOCOUNT ON;
SET XACT_ABORT ON;

IF SCHEMA_ID(N'core') IS NULL EXEC(N'CREATE SCHEMA core AUTHORIZATION dbo');
IF SCHEMA_ID(N'security') IS NULL EXEC(N'CREATE SCHEMA security AUTHORIZATION dbo');
IF SCHEMA_ID(N'audit') IS NULL EXEC(N'CREATE SCHEMA audit AUTHORIZATION dbo');
IF SCHEMA_ID(N'people') IS NULL EXEC(N'CREATE SCHEMA people AUTHORIZATION dbo');

BEGIN TRY
  BEGIN TRANSACTION;

  CREATE TABLE core.Organization (
    OrganizationId uniqueidentifier NOT NULL CONSTRAINT DF_Organization_Id DEFAULT NEWSEQUENTIALID(),
    Code nvarchar(40) NOT NULL,
    Name nvarchar(200) NOT NULL,
    CountryCode char(2) NOT NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_Organization_Status DEFAULT ('active'),
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_Organization_Created DEFAULT SYSUTCDATETIME(),
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_Organization PRIMARY KEY CLUSTERED (OrganizationId),
    CONSTRAINT UQ_Organization_Code UNIQUE (Code),
    CONSTRAINT CK_Organization_Status CHECK (Status IN ('active','suspended','closed')),
    CONSTRAINT CK_Organization_Country CHECK (CountryCode LIKE '[A-Z][A-Z]')
  );

  CREATE TABLE core.School (
    SchoolId uniqueidentifier NOT NULL CONSTRAINT DF_School_Id DEFAULT NEWSEQUENTIALID(),
    OrganizationId uniqueidentifier NOT NULL,
    Code nvarchar(40) NOT NULL,
    Name nvarchar(200) NOT NULL,
    TimeZoneId nvarchar(100) NOT NULL,
    DefaultCulture nvarchar(20) NOT NULL CONSTRAINT DF_School_Culture DEFAULT (N'ar-JO'),
    Status varchar(20) NOT NULL CONSTRAINT DF_School_Status DEFAULT ('active'),
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_School_Created DEFAULT SYSUTCDATETIME(),
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_School PRIMARY KEY CLUSTERED (SchoolId),
    CONSTRAINT UQ_School_OrgCode UNIQUE (OrganizationId, Code),
    CONSTRAINT UQ_School_OrgId UNIQUE (OrganizationId, SchoolId),
    CONSTRAINT FK_School_Organization FOREIGN KEY (OrganizationId) REFERENCES core.Organization(OrganizationId),
    CONSTRAINT CK_School_Status CHECK (Status IN ('active','suspended','closed'))
  );

  CREATE TABLE core.SchoolYear (
    SchoolYearId uniqueidentifier NOT NULL CONSTRAINT DF_SchoolYear_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    Code nvarchar(20) NOT NULL,
    Name nvarchar(100) NOT NULL,
    StartDate date NOT NULL,
    EndDate date NOT NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_SchoolYear_Status DEFAULT ('planned'),
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_SchoolYear_Created DEFAULT SYSUTCDATETIME(),
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_SchoolYear PRIMARY KEY CLUSTERED (SchoolYearId),
    CONSTRAINT UQ_SchoolYear_SchoolCode UNIQUE (SchoolId, Code),
    CONSTRAINT UQ_SchoolYear_SchoolId UNIQUE (SchoolId, SchoolYearId),
    CONSTRAINT FK_SchoolYear_School FOREIGN KEY (SchoolId) REFERENCES core.School(SchoolId),
    CONSTRAINT CK_SchoolYear_Dates CHECK (StartDate <= EndDate),
    CONSTRAINT CK_SchoolYear_Status CHECK (Status IN ('planned','active','closed','archived'))
  );

  CREATE TABLE core.AcademicTerm (
    TermId uniqueidentifier NOT NULL CONSTRAINT DF_AcademicTerm_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    SchoolYearId uniqueidentifier NOT NULL,
    Code nvarchar(30) NOT NULL,
    Name nvarchar(100) NOT NULL,
    SequenceNo smallint NOT NULL,
    StartDate date NOT NULL,
    EndDate date NOT NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_AcademicTerm_Status DEFAULT ('planned'),
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_AcademicTerm PRIMARY KEY CLUSTERED (TermId),
    CONSTRAINT UQ_AcademicTerm_Sequence UNIQUE (SchoolId, SchoolYearId, SequenceNo),
    CONSTRAINT UQ_AcademicTerm_Scope UNIQUE (SchoolId, SchoolYearId, TermId),
    CONSTRAINT FK_AcademicTerm_Year FOREIGN KEY (SchoolId, SchoolYearId) REFERENCES core.SchoolYear(SchoolId, SchoolYearId),
    CONSTRAINT CK_AcademicTerm_Sequence CHECK (SequenceNo > 0),
    CONSTRAINT CK_AcademicTerm_Dates CHECK (StartDate <= EndDate),
    CONSTRAINT CK_AcademicTerm_Status CHECK (Status IN ('planned','active','closed','archived'))
  );

  CREATE TABLE people.Person (
    PersonId uniqueidentifier NOT NULL CONSTRAINT DF_Person_Id DEFAULT NEWSEQUENTIALID(),
    GivenName nvarchar(100) NOT NULL,
    MiddleName nvarchar(100) NULL,
    FamilyName nvarchar(100) NOT NULL,
    PreferredName nvarchar(150) NULL,
    DateOfBirth date NULL,
    PrimaryEmail nvarchar(254) NULL,
    PrimaryPhone nvarchar(40) NULL,
    PreferredCulture nvarchar(20) NOT NULL CONSTRAINT DF_Person_Culture DEFAULT (N'ar'),
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_Person_Created DEFAULT SYSUTCDATETIME(),
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_Person PRIMARY KEY CLUSTERED (PersonId),
    CONSTRAINT CK_Person_Email CHECK (PrimaryEmail IS NULL OR PrimaryEmail NOT LIKE N'% %'),
    CONSTRAINT CK_Person_Dob CHECK (DateOfBirth IS NULL OR DateOfBirth <= CONVERT(date, SYSUTCDATETIME()))
  );

  CREATE TABLE security.UserAccount (
    UserId uniqueidentifier NOT NULL CONSTRAINT DF_UserAccount_Id DEFAULT NEWSEQUENTIALID(),
    PersonId uniqueidentifier NULL,
    Username nvarchar(120) NOT NULL,
    NormalizedUsername nvarchar(120) NOT NULL,
    CredentialHash nvarchar(500) NULL,
    CredentialScheme nvarchar(80) NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_UserAccount_Status DEFAULT ('pending'),
    FailedSignInCount int NOT NULL CONSTRAINT DF_UserAccount_Failed DEFAULT (0),
    LockedUntilUtc datetime2(3) NULL,
    LastSignInAtUtc datetime2(3) NULL,
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_UserAccount_Created DEFAULT SYSUTCDATETIME(),
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_UserAccount PRIMARY KEY CLUSTERED (UserId),
    CONSTRAINT UQ_UserAccount_NormalizedUsername UNIQUE (NormalizedUsername),
    CONSTRAINT FK_UserAccount_Person FOREIGN KEY (PersonId) REFERENCES people.Person(PersonId),
    CONSTRAINT CK_UserAccount_Status CHECK (Status IN ('pending','active','locked','disabled','closed')),
    CONSTRAINT CK_UserAccount_FailedCount CHECK (FailedSignInCount >= 0),
    CONSTRAINT CK_UserAccount_Credential CHECK ((CredentialHash IS NULL AND CredentialScheme IS NULL) OR (CredentialHash IS NOT NULL AND CredentialScheme IS NOT NULL))
  );

  CREATE TABLE security.Role (
    RoleId smallint IDENTITY(1,1) NOT NULL,
    Code varchar(60) NOT NULL,
    Name nvarchar(120) NOT NULL,
    IsSystemRole bit NOT NULL CONSTRAINT DF_Role_System DEFAULT (0),
    CONSTRAINT PK_Role PRIMARY KEY (RoleId),
    CONSTRAINT UQ_Role_Code UNIQUE (Code)
  );

  CREATE TABLE security.Permission (
    PermissionId int IDENTITY(1,1) NOT NULL,
    Code varchar(120) NOT NULL,
    Description nvarchar(300) NOT NULL,
    CONSTRAINT PK_Permission PRIMARY KEY (PermissionId),
    CONSTRAINT UQ_Permission_Code UNIQUE (Code)
  );

  CREATE TABLE security.RolePermission (
    RoleId smallint NOT NULL,
    PermissionId int NOT NULL,
    CONSTRAINT PK_RolePermission PRIMARY KEY (RoleId, PermissionId),
    CONSTRAINT FK_RolePermission_Role FOREIGN KEY (RoleId) REFERENCES security.Role(RoleId),
    CONSTRAINT FK_RolePermission_Permission FOREIGN KEY (PermissionId) REFERENCES security.Permission(PermissionId)
  );

  CREATE TABLE security.SchoolMembership (
    MembershipId uniqueidentifier NOT NULL CONSTRAINT DF_SchoolMembership_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    UserId uniqueidentifier NOT NULL,
    MemberType varchar(30) NOT NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_SchoolMembership_Status DEFAULT ('active'),
    ValidFrom date NOT NULL CONSTRAINT DF_SchoolMembership_From DEFAULT (CONVERT(date, SYSUTCDATETIME())),
    ValidTo date NULL,
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_SchoolMembership_Created DEFAULT SYSUTCDATETIME(),
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_SchoolMembership PRIMARY KEY CLUSTERED (MembershipId),
    CONSTRAINT UQ_SchoolMembership_Scope UNIQUE (SchoolId, MembershipId),
    CONSTRAINT UQ_SchoolMembership_User UNIQUE (SchoolId, UserId, MemberType, ValidFrom),
    CONSTRAINT FK_SchoolMembership_School FOREIGN KEY (SchoolId) REFERENCES core.School(SchoolId),
    CONSTRAINT FK_SchoolMembership_User FOREIGN KEY (UserId) REFERENCES security.UserAccount(UserId),
    CONSTRAINT CK_SchoolMembership_Dates CHECK (ValidTo IS NULL OR ValidFrom <= ValidTo),
    CONSTRAINT CK_SchoolMembership_Status CHECK (Status IN ('active','suspended','ended'))
  );

  CREATE TABLE security.UserRole (
    UserRoleId uniqueidentifier NOT NULL CONSTRAINT DF_UserRole_Id DEFAULT NEWSEQUENTIALID(),
    UserId uniqueidentifier NOT NULL,
    RoleId smallint NOT NULL,
    OrganizationId uniqueidentifier NULL,
    SchoolId uniqueidentifier NULL,
    ValidFrom datetime2(3) NOT NULL CONSTRAINT DF_UserRole_From DEFAULT SYSUTCDATETIME(),
    ValidTo datetime2(3) NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_UserRole_Status DEFAULT ('active'),
    GrantedByUserId uniqueidentifier NULL,
    CONSTRAINT PK_UserRole PRIMARY KEY CLUSTERED (UserRoleId),
    CONSTRAINT UQ_UserRole_Scope UNIQUE (UserId, RoleId, OrganizationId, SchoolId, ValidFrom),
    CONSTRAINT FK_UserRole_User FOREIGN KEY (UserId) REFERENCES security.UserAccount(UserId),
    CONSTRAINT FK_UserRole_Role FOREIGN KEY (RoleId) REFERENCES security.Role(RoleId),
    CONSTRAINT FK_UserRole_Organization FOREIGN KEY (OrganizationId) REFERENCES core.Organization(OrganizationId),
    CONSTRAINT FK_UserRole_School FOREIGN KEY (OrganizationId, SchoolId) REFERENCES core.School(OrganizationId, SchoolId),
    CONSTRAINT FK_UserRole_GrantedBy FOREIGN KEY (GrantedByUserId) REFERENCES security.UserAccount(UserId),
    CONSTRAINT CK_UserRole_Scope CHECK (OrganizationId IS NOT NULL OR SchoolId IS NULL),
    CONSTRAINT CK_UserRole_Dates CHECK (ValidTo IS NULL OR ValidFrom < ValidTo),
    CONSTRAINT CK_UserRole_Status CHECK (Status IN ('active','revoked','expired'))
  );

  CREATE TABLE security.RolePermissionScope (
    UserRoleId uniqueidentifier NOT NULL,
    PermissionId int NOT NULL,
    Effect varchar(8) NOT NULL,
    Reason nvarchar(500) NOT NULL,
    ValidFrom datetime2(3) NOT NULL,
    ValidTo datetime2(3) NULL,
    GrantedByUserId uniqueidentifier NOT NULL,
    CONSTRAINT PK_RolePermissionScope PRIMARY KEY (UserRoleId, PermissionId, ValidFrom),
    CONSTRAINT FK_RolePermissionScope_UserRole FOREIGN KEY (UserRoleId) REFERENCES security.UserRole(UserRoleId),
    CONSTRAINT FK_RolePermissionScope_Permission FOREIGN KEY (PermissionId) REFERENCES security.Permission(PermissionId),
    CONSTRAINT FK_RolePermissionScope_Grantor FOREIGN KEY (GrantedByUserId) REFERENCES security.UserAccount(UserId),
    CONSTRAINT CK_RolePermissionScope_Effect CHECK (Effect IN ('allow','deny')),
    CONSTRAINT CK_RolePermissionScope_Dates CHECK (ValidTo IS NULL OR ValidFrom < ValidTo)
  );

  CREATE TABLE audit.AuditEvent (
    AuditEventId bigint IDENTITY(1,1) NOT NULL,
    OrganizationId uniqueidentifier NULL,
    SchoolId uniqueidentifier NULL,
    ActorUserId uniqueidentifier NULL,
    ActionCode varchar(100) NOT NULL,
    EntityType varchar(120) NOT NULL,
    EntityId nvarchar(100) NULL,
    OccurredAtUtc datetime2(3) NOT NULL CONSTRAINT DF_AuditEvent_Occurred DEFAULT SYSUTCDATETIME(),
    CorrelationId uniqueidentifier NULL,
    Outcome varchar(20) NOT NULL,
    MetadataJson nvarchar(max) NULL,
    CONSTRAINT PK_AuditEvent PRIMARY KEY CLUSTERED (AuditEventId),
    CONSTRAINT FK_AuditEvent_Organization FOREIGN KEY (OrganizationId) REFERENCES core.Organization(OrganizationId),
    CONSTRAINT FK_AuditEvent_SchoolScope FOREIGN KEY (OrganizationId, SchoolId) REFERENCES core.School(OrganizationId, SchoolId),
    CONSTRAINT FK_AuditEvent_Actor FOREIGN KEY (ActorUserId) REFERENCES security.UserAccount(UserId),
    CONSTRAINT CK_AuditEvent_Outcome CHECK (Outcome IN ('success','failure','denied')),
    CONSTRAINT CK_AuditEvent_Json CHECK (MetadataJson IS NULL OR ISJSON(MetadataJson)=1)
  );

  CREATE INDEX IX_School_Organization_Status ON core.School(OrganizationId, Status);
  CREATE INDEX IX_SchoolYear_School_Dates ON core.SchoolYear(SchoolId, StartDate, EndDate);
  CREATE INDEX IX_UserRole_User_Status_Validity ON security.UserRole(UserId, Status, ValidFrom, ValidTo);
  CREATE INDEX IX_Membership_User_Status ON security.SchoolMembership(UserId, Status, SchoolId);
  CREATE INDEX IX_AuditEvent_School_Time ON audit.AuditEvent(SchoolId, OccurredAtUtc DESC) INCLUDE (ActorUserId, ActionCode, EntityType, Outcome);
  CREATE INDEX IX_AuditEvent_Actor_Time ON audit.AuditEvent(ActorUserId, OccurredAtUtc DESC) WHERE ActorUserId IS NOT NULL;

  COMMIT TRANSACTION;
END TRY
BEGIN CATCH
  IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
  THROW;
END CATCH;
GO

