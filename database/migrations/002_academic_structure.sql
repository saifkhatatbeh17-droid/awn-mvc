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
  IF SCHEMA_ID(N'academic') IS NULL EXEC(N'CREATE SCHEMA academic AUTHORIZATION dbo');
  IF SCHEMA_ID(N'people') IS NULL EXEC(N'CREATE SCHEMA people AUTHORIZATION dbo');

  CREATE TABLE academic.Stage (
    StageId uniqueidentifier NOT NULL CONSTRAINT DF_Stage_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    Code nvarchar(40) NOT NULL,
    Name nvarchar(120) NOT NULL,
    SortOrder smallint NOT NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_Stage_Status DEFAULT ('active'),
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_Stage PRIMARY KEY CLUSTERED (StageId),
    CONSTRAINT UQ_Stage_ScopeCode UNIQUE (SchoolId, Code),
    CONSTRAINT UQ_Stage_ScopeId UNIQUE (SchoolId, StageId),
    CONSTRAINT FK_Stage_School FOREIGN KEY (SchoolId) REFERENCES core.School(SchoolId),
    CONSTRAINT CK_Stage_Sort CHECK (SortOrder >= 0),
    CONSTRAINT CK_Stage_Status CHECK (Status IN ('active','inactive','archived'))
  );

  CREATE TABLE academic.GradeLevel (
    GradeLevelId uniqueidentifier NOT NULL CONSTRAINT DF_GradeLevel_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    StageId uniqueidentifier NOT NULL,
    Code nvarchar(40) NOT NULL,
    Name nvarchar(120) NOT NULL,
    SortOrder smallint NOT NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_GradeLevel_Status DEFAULT ('active'),
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_GradeLevel PRIMARY KEY CLUSTERED (GradeLevelId),
    CONSTRAINT UQ_GradeLevel_ScopeCode UNIQUE (SchoolId, Code),
    CONSTRAINT UQ_GradeLevel_ScopeId UNIQUE (SchoolId, GradeLevelId),
    CONSTRAINT FK_GradeLevel_Stage FOREIGN KEY (SchoolId, StageId) REFERENCES academic.Stage(SchoolId, StageId),
    CONSTRAINT FK_GradeLevel_School FOREIGN KEY (SchoolId) REFERENCES core.School(SchoolId),
    CONSTRAINT CK_GradeLevel_Sort CHECK (SortOrder >= 0),
    CONSTRAINT CK_GradeLevel_Status CHECK (Status IN ('active','inactive','archived'))
  );

  CREATE TABLE academic.ClassSection (
    ClassSectionId uniqueidentifier NOT NULL CONSTRAINT DF_ClassSection_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    SchoolYearId uniqueidentifier NOT NULL,
    GradeLevelId uniqueidentifier NOT NULL,
    Code nvarchar(40) NOT NULL,
    Name nvarchar(120) NOT NULL,
    Capacity smallint NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_ClassSection_Status DEFAULT ('active'),
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_ClassSection PRIMARY KEY CLUSTERED (ClassSectionId),
    CONSTRAINT UQ_ClassSection_ScopeCode UNIQUE (SchoolId, SchoolYearId, Code),
    CONSTRAINT UQ_ClassSection_ScopeId UNIQUE (SchoolId, SchoolYearId, ClassSectionId),
    CONSTRAINT UQ_ClassSection_SchoolId UNIQUE (SchoolId, ClassSectionId),
    CONSTRAINT FK_ClassSection_Year FOREIGN KEY (SchoolId, SchoolYearId) REFERENCES core.SchoolYear(SchoolId, SchoolYearId),
    CONSTRAINT FK_ClassSection_Grade FOREIGN KEY (SchoolId, GradeLevelId) REFERENCES academic.GradeLevel(SchoolId, GradeLevelId),
    CONSTRAINT CK_ClassSection_Capacity CHECK (Capacity IS NULL OR Capacity > 0),
    CONSTRAINT CK_ClassSection_Status CHECK (Status IN ('active','inactive','closed','archived'))
  );

  CREATE TABLE academic.Subject (
    SubjectId uniqueidentifier NOT NULL CONSTRAINT DF_Subject_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    StageId uniqueidentifier NULL,
    Code nvarchar(40) NOT NULL,
    Name nvarchar(160) NOT NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_Subject_Status DEFAULT ('active'),
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_Subject PRIMARY KEY CLUSTERED (SubjectId),
    CONSTRAINT UQ_Subject_ScopeCode UNIQUE (SchoolId, Code),
    CONSTRAINT UQ_Subject_ScopeId UNIQUE (SchoolId, SubjectId),
    CONSTRAINT FK_Subject_School FOREIGN KEY (SchoolId) REFERENCES core.School(SchoolId),
    CONSTRAINT FK_Subject_Stage FOREIGN KEY (SchoolId, StageId) REFERENCES academic.Stage(SchoolId, StageId),
    CONSTRAINT CK_Subject_Status CHECK (Status IN ('active','inactive','archived'))
  );

  CREATE TABLE academic.Building (
    BuildingId uniqueidentifier NOT NULL CONSTRAINT DF_Building_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    Code nvarchar(40) NOT NULL,
    Name nvarchar(120) NOT NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_Building_Status DEFAULT ('active'),
    CONSTRAINT PK_Building PRIMARY KEY CLUSTERED (BuildingId),
    CONSTRAINT UQ_Building_ScopeCode UNIQUE (SchoolId, Code),
    CONSTRAINT UQ_Building_ScopeId UNIQUE (SchoolId, BuildingId),
    CONSTRAINT FK_Building_School FOREIGN KEY (SchoolId) REFERENCES core.School(SchoolId),
    CONSTRAINT CK_Building_Status CHECK (Status IN ('active','inactive','archived'))
  );

  CREATE TABLE academic.Room (
    RoomId uniqueidentifier NOT NULL CONSTRAINT DF_Room_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    BuildingId uniqueidentifier NULL,
    Code nvarchar(40) NOT NULL,
    Name nvarchar(120) NOT NULL,
    Capacity smallint NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_Room_Status DEFAULT ('active'),
    CONSTRAINT PK_Room PRIMARY KEY CLUSTERED (RoomId),
    CONSTRAINT UQ_Room_ScopeCode UNIQUE (SchoolId, Code),
    CONSTRAINT UQ_Room_ScopeId UNIQUE (SchoolId, RoomId),
    CONSTRAINT FK_Room_Building FOREIGN KEY (SchoolId, BuildingId) REFERENCES academic.Building(SchoolId, BuildingId),
    CONSTRAINT CK_Room_Capacity CHECK (Capacity IS NULL OR Capacity > 0),
    CONSTRAINT CK_Room_Status CHECK (Status IN ('active','inactive','archived'))
  );

  CREATE TABLE academic.PeriodDefinition (
    PeriodId uniqueidentifier NOT NULL CONSTRAINT DF_Period_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    Code nvarchar(30) NOT NULL,
    Name nvarchar(80) NOT NULL,
    SequenceNo smallint NOT NULL,
    StartTime time(0) NOT NULL,
    EndTime time(0) NOT NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_Period_Status DEFAULT ('active'),
    CONSTRAINT PK_PeriodDefinition PRIMARY KEY CLUSTERED (PeriodId),
    CONSTRAINT UQ_Period_ScopeCode UNIQUE (SchoolId, Code),
    CONSTRAINT UQ_Period_ScopeId UNIQUE (SchoolId, PeriodId),
    CONSTRAINT FK_Period_School FOREIGN KEY (SchoolId) REFERENCES core.School(SchoolId),
    CONSTRAINT CK_Period_Time CHECK (StartTime < EndTime),
    CONSTRAINT CK_Period_Sequence CHECK (SequenceNo > 0)
  );

  CREATE TABLE people.StudentProfile (
    StudentId uniqueidentifier NOT NULL CONSTRAINT DF_Student_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    PersonId uniqueidentifier NOT NULL,
    StudentNumber nvarchar(50) NOT NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_Student_Status DEFAULT ('active'),
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_Student_Created DEFAULT SYSUTCDATETIME(),
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_StudentProfile PRIMARY KEY CLUSTERED (StudentId),
    CONSTRAINT UQ_Student_SchoolNumber UNIQUE (SchoolId, StudentNumber),
    CONSTRAINT UQ_Student_ScopeId UNIQUE (SchoolId, StudentId),
    CONSTRAINT UQ_Student_PersonSchool UNIQUE (SchoolId, PersonId),
    CONSTRAINT FK_Student_School FOREIGN KEY (SchoolId) REFERENCES core.School(SchoolId),
    CONSTRAINT FK_Student_Person FOREIGN KEY (PersonId) REFERENCES people.Person(PersonId),
    CONSTRAINT CK_Student_Status CHECK (Status IN ('active','inactive','withdrawn','graduated','archived'))
  );

  CREATE TABLE people.StudentExternalIdentifier (
    SchoolId uniqueidentifier NOT NULL,
    SourceSystem nvarchar(60) NOT NULL,
    ExternalId nvarchar(120) NOT NULL,
    StudentId uniqueidentifier NOT NULL,
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_StudentExternal_Created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_StudentExternalIdentifier PRIMARY KEY (SchoolId, SourceSystem, ExternalId),
    CONSTRAINT UQ_StudentExternal_StudentSource UNIQUE (SchoolId, StudentId, SourceSystem),
    CONSTRAINT FK_StudentExternal_Student FOREIGN KEY (SchoolId, StudentId) REFERENCES people.StudentProfile(SchoolId, StudentId)
  );

  CREATE TABLE people.EmployeeProfile (
    EmployeeId uniqueidentifier NOT NULL CONSTRAINT DF_Employee_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    PersonId uniqueidentifier NOT NULL,
    EmployeeNumber nvarchar(50) NOT NULL,
    EmploymentStatus varchar(20) NOT NULL CONSTRAINT DF_Employee_Status DEFAULT ('active'),
    HireDate date NULL,
    TerminationDate date NULL,
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_Employee_Created DEFAULT SYSUTCDATETIME(),
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_EmployeeProfile PRIMARY KEY CLUSTERED (EmployeeId),
    CONSTRAINT UQ_Employee_SchoolNumber UNIQUE (SchoolId, EmployeeNumber),
    CONSTRAINT UQ_Employee_ScopeId UNIQUE (SchoolId, EmployeeId),
    CONSTRAINT UQ_Employee_PersonSchool UNIQUE (SchoolId, PersonId),
    CONSTRAINT FK_Employee_School FOREIGN KEY (SchoolId) REFERENCES core.School(SchoolId),
    CONSTRAINT FK_Employee_Person FOREIGN KEY (PersonId) REFERENCES people.Person(PersonId),
    CONSTRAINT CK_Employee_Dates CHECK (TerminationDate IS NULL OR HireDate IS NULL OR HireDate <= TerminationDate),
    CONSTRAINT CK_Employee_Status CHECK (EmploymentStatus IN ('active','on_leave','terminated','archived'))
  );

  CREATE TABLE people.GuardianProfile (
    GuardianId uniqueidentifier NOT NULL CONSTRAINT DF_Guardian_Id DEFAULT NEWSEQUENTIALID(),
    PersonId uniqueidentifier NOT NULL,
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_Guardian_Created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_GuardianProfile PRIMARY KEY CLUSTERED (GuardianId),
    CONSTRAINT UQ_Guardian_Person UNIQUE (PersonId),
    CONSTRAINT FK_Guardian_Person FOREIGN KEY (PersonId) REFERENCES people.Person(PersonId)
  );

  CREATE TABLE people.StudentEnrollment (
    EnrollmentId uniqueidentifier NOT NULL CONSTRAINT DF_Enrollment_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    StudentId uniqueidentifier NOT NULL,
    SchoolYearId uniqueidentifier NOT NULL,
    ClassSectionId uniqueidentifier NOT NULL,
    StartDate date NOT NULL,
    EndDate date NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_Enrollment_Status DEFAULT ('active'),
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_Enrollment_Created DEFAULT SYSUTCDATETIME(),
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_StudentEnrollment PRIMARY KEY CLUSTERED (EnrollmentId),
    CONSTRAINT UQ_Enrollment_ScopeId UNIQUE (SchoolId, EnrollmentId),
    CONSTRAINT FK_Enrollment_Student FOREIGN KEY (SchoolId, StudentId) REFERENCES people.StudentProfile(SchoolId, StudentId),
    CONSTRAINT FK_Enrollment_Year FOREIGN KEY (SchoolId, SchoolYearId) REFERENCES core.SchoolYear(SchoolId, SchoolYearId),
    CONSTRAINT FK_Enrollment_Class FOREIGN KEY (SchoolId, SchoolYearId, ClassSectionId) REFERENCES academic.ClassSection(SchoolId, SchoolYearId, ClassSectionId),
    CONSTRAINT CK_Enrollment_Dates CHECK (EndDate IS NULL OR StartDate <= EndDate),
    CONSTRAINT CK_Enrollment_Status CHECK (Status IN ('active','transferred','withdrawn','completed','cancelled'))
  );

  CREATE TABLE people.StudentGuardian (
    StudentGuardianId uniqueidentifier NOT NULL CONSTRAINT DF_StudentGuardian_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    StudentId uniqueidentifier NOT NULL,
    GuardianId uniqueidentifier NOT NULL,
    RelationshipCode nvarchar(40) NOT NULL,
    IsPrimaryContact bit NOT NULL CONSTRAINT DF_StudentGuardian_Primary DEFAULT (0),
    CanViewAttendance bit NOT NULL CONSTRAINT DF_StudentGuardian_Attendance DEFAULT (1),
    CanViewGrades bit NOT NULL CONSTRAINT DF_StudentGuardian_Grades DEFAULT (1),
    CanViewFinance bit NOT NULL CONSTRAINT DF_StudentGuardian_Finance DEFAULT (0),
    ValidFrom date NOT NULL,
    ValidTo date NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_StudentGuardian_Status DEFAULT ('active'),
    CONSTRAINT PK_StudentGuardian PRIMARY KEY CLUSTERED (StudentGuardianId),
    CONSTRAINT UQ_StudentGuardian_ScopeId UNIQUE (SchoolId, StudentGuardianId),
    CONSTRAINT FK_StudentGuardian_Student FOREIGN KEY (SchoolId, StudentId) REFERENCES people.StudentProfile(SchoolId, StudentId),
    CONSTRAINT FK_StudentGuardian_Guardian FOREIGN KEY (GuardianId) REFERENCES people.GuardianProfile(GuardianId),
    CONSTRAINT CK_StudentGuardian_Dates CHECK (ValidTo IS NULL OR ValidFrom <= ValidTo),
    CONSTRAINT CK_StudentGuardian_Status CHECK (Status IN ('active','revoked','expired'))
  );

  CREATE TABLE academic.TeachingAssignment (
    TeachingAssignmentId uniqueidentifier NOT NULL CONSTRAINT DF_TeachingAssignment_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    SchoolYearId uniqueidentifier NOT NULL,
    TermId uniqueidentifier NOT NULL,
    EmployeeId uniqueidentifier NOT NULL,
    SubjectId uniqueidentifier NOT NULL,
    ClassSectionId uniqueidentifier NOT NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_TeachingAssignment_Status DEFAULT ('active'),
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_TeachingAssignment_Created DEFAULT SYSUTCDATETIME(),
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_TeachingAssignment PRIMARY KEY CLUSTERED (TeachingAssignmentId),
    CONSTRAINT UQ_TeachingAssignment_ScopeId UNIQUE (SchoolId, TeachingAssignmentId),
    CONSTRAINT UQ_TeachingAssignment_Logical UNIQUE (SchoolId, SchoolYearId, TermId, EmployeeId, SubjectId, ClassSectionId),
    CONSTRAINT FK_TeachingAssignment_Year FOREIGN KEY (SchoolId, SchoolYearId) REFERENCES core.SchoolYear(SchoolId, SchoolYearId),
    CONSTRAINT FK_TeachingAssignment_Term FOREIGN KEY (SchoolId, SchoolYearId, TermId) REFERENCES core.AcademicTerm(SchoolId, SchoolYearId, TermId),
    CONSTRAINT FK_TeachingAssignment_Employee FOREIGN KEY (SchoolId, EmployeeId) REFERENCES people.EmployeeProfile(SchoolId, EmployeeId),
    CONSTRAINT FK_TeachingAssignment_Subject FOREIGN KEY (SchoolId, SubjectId) REFERENCES academic.Subject(SchoolId, SubjectId),
    CONSTRAINT FK_TeachingAssignment_Class FOREIGN KEY (SchoolId, SchoolYearId, ClassSectionId) REFERENCES academic.ClassSection(SchoolId, SchoolYearId, ClassSectionId),
    CONSTRAINT CK_TeachingAssignment_Status CHECK (Status IN ('active','inactive','ended'))
  );

  CREATE TABLE academic.TimetableLesson (
    TimetableLessonId uniqueidentifier NOT NULL CONSTRAINT DF_TimetableLesson_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    SchoolYearId uniqueidentifier NOT NULL,
    TermId uniqueidentifier NOT NULL,
    TeachingAssignmentId uniqueidentifier NOT NULL,
    DayOfWeek tinyint NOT NULL,
    PeriodId uniqueidentifier NOT NULL,
    RoomId uniqueidentifier NULL,
    EffectiveFrom date NOT NULL,
    EffectiveTo date NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_TimetableLesson_Status DEFAULT ('active'),
    CONSTRAINT PK_TimetableLesson PRIMARY KEY CLUSTERED (TimetableLessonId),
    CONSTRAINT UQ_TimetableLesson_ScopeId UNIQUE (SchoolId, TimetableLessonId),
    CONSTRAINT FK_TimetableLesson_Assignment FOREIGN KEY (SchoolId, TeachingAssignmentId) REFERENCES academic.TeachingAssignment(SchoolId, TeachingAssignmentId),
    CONSTRAINT FK_TimetableLesson_Period FOREIGN KEY (SchoolId, PeriodId) REFERENCES academic.PeriodDefinition(SchoolId, PeriodId),
    CONSTRAINT FK_TimetableLesson_Room FOREIGN KEY (SchoolId, RoomId) REFERENCES academic.Room(SchoolId, RoomId),
    CONSTRAINT CK_TimetableLesson_Day CHECK (DayOfWeek BETWEEN 1 AND 7),
    CONSTRAINT CK_TimetableLesson_Dates CHECK (EffectiveTo IS NULL OR EffectiveFrom <= EffectiveTo),
    CONSTRAINT CK_TimetableLesson_Status CHECK (Status IN ('active','cancelled','archived'))
  );

  CREATE INDEX IX_ClassSection_YearGrade ON academic.ClassSection(SchoolId, SchoolYearId, GradeLevelId, Status);
  CREATE INDEX IX_Enrollment_StudentYear ON people.StudentEnrollment(SchoolId, StudentId, SchoolYearId, Status);
  CREATE INDEX IX_Enrollment_ClassStatus ON people.StudentEnrollment(SchoolId, ClassSectionId, Status) INCLUDE (StudentId, StartDate, EndDate);
  CREATE INDEX IX_TeachingAssignment_EmployeeTerm ON academic.TeachingAssignment(SchoolId, EmployeeId, SchoolYearId, TermId, Status);
  CREATE INDEX IX_TimetableLesson_AssignmentDay ON academic.TimetableLesson(SchoolId, TeachingAssignmentId, DayOfWeek, PeriodId, Status);
  CREATE INDEX IX_StudentGuardian_Guardian ON people.StudentGuardian(GuardianId, SchoolId, Status) INCLUDE (StudentId, CanViewGrades, CanViewAttendance, CanViewFinance);

  COMMIT TRANSACTION;
END TRY
BEGIN CATCH
  IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
  THROW;
END CATCH;
GO

