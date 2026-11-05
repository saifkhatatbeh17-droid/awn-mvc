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
  IF SCHEMA_ID(N'attendance') IS NULL EXEC(N'CREATE SCHEMA attendance AUTHORIZATION dbo');
  IF SCHEMA_ID(N'learning') IS NULL EXEC(N'CREATE SCHEMA learning AUTHORIZATION dbo');
  IF SCHEMA_ID(N'assessment') IS NULL EXEC(N'CREATE SCHEMA assessment AUTHORIZATION dbo');

  CREATE TABLE core.FileObject (
    FileObjectId uniqueidentifier NOT NULL CONSTRAINT DF_FileObject_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    StorageKey nvarchar(500) NOT NULL,
    OriginalName nvarchar(255) NOT NULL,
    ContentType varchar(150) NOT NULL,
    SizeBytes bigint NOT NULL,
    Sha256 binary(32) NOT NULL,
    Classification varchar(30) NOT NULL,
    UploadedByUserId uniqueidentifier NOT NULL,
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_FileObject_Created DEFAULT SYSUTCDATETIME(),
    Status varchar(20) NOT NULL CONSTRAINT DF_FileObject_Status DEFAULT ('active'),
    CONSTRAINT PK_FileObject PRIMARY KEY CLUSTERED (FileObjectId),
    CONSTRAINT UQ_FileObject_SchoolId UNIQUE (SchoolId, FileObjectId),
    CONSTRAINT UQ_FileObject_StorageKey UNIQUE (StorageKey),
    CONSTRAINT FK_FileObject_School FOREIGN KEY (SchoolId) REFERENCES core.School(SchoolId),
    CONSTRAINT FK_FileObject_Uploader FOREIGN KEY (UploadedByUserId) REFERENCES security.UserAccount(UserId),
    CONSTRAINT CK_FileObject_Size CHECK (SizeBytes > 0),
    CONSTRAINT CK_FileObject_Classification CHECK (Classification IN ('public','internal','personal','sensitive','clinical')),
    CONSTRAINT CK_FileObject_Status CHECK (Status IN ('active','quarantined','deleted'))
  );

  CREATE TABLE attendance.AttendanceSession (
    AttendanceSessionId uniqueidentifier NOT NULL CONSTRAINT DF_AttendanceSession_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    SessionDate date NOT NULL,
    SessionType varchar(20) NOT NULL,
    ClassSectionId uniqueidentifier NULL,
    PeriodId uniqueidentifier NULL,
    TakenByUserId uniqueidentifier NOT NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_AttendanceSession_Status DEFAULT ('draft'),
    SubmittedAtUtc datetime2(3) NULL,
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_AttendanceSession_Created DEFAULT SYSUTCDATETIME(),
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_AttendanceSession PRIMARY KEY CLUSTERED (AttendanceSessionId),
    CONSTRAINT UQ_AttendanceSession_ScopeId UNIQUE (SchoolId, AttendanceSessionId),
    CONSTRAINT FK_AttendanceSession_School FOREIGN KEY (SchoolId) REFERENCES core.School(SchoolId),
    CONSTRAINT FK_AttendanceSession_Class FOREIGN KEY (SchoolId, ClassSectionId) REFERENCES academic.ClassSection(SchoolId, ClassSectionId),
    CONSTRAINT FK_AttendanceSession_Period FOREIGN KEY (SchoolId, PeriodId) REFERENCES academic.PeriodDefinition(SchoolId, PeriodId),
    CONSTRAINT FK_AttendanceSession_Taker FOREIGN KEY (TakenByUserId) REFERENCES security.UserAccount(UserId),
    CONSTRAINT CK_AttendanceSession_Type CHECK (SessionType IN ('student_class','student_day','employee_shift')),
    CONSTRAINT CK_AttendanceSession_Status CHECK (Status IN ('draft','submitted','locked','cancelled')),
    CONSTRAINT CK_AttendanceSession_Scope CHECK ((SessionType='student_class' AND ClassSectionId IS NOT NULL) OR (SessionType<>'student_class'))
  );

  CREATE TABLE attendance.StudentAttendance (
    AttendanceSessionId uniqueidentifier NOT NULL,
    SchoolId uniqueidentifier NOT NULL,
    EnrollmentId uniqueidentifier NOT NULL,
    StatusCode varchar(20) NOT NULL,
    Reason nvarchar(500) NULL,
    Source varchar(20) NOT NULL CONSTRAINT DF_StudentAttendance_Source DEFAULT ('manual'),
    RecordedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_StudentAttendance_Recorded DEFAULT SYSUTCDATETIME(),
    RecordedByUserId uniqueidentifier NOT NULL,
    CONSTRAINT PK_StudentAttendance PRIMARY KEY (AttendanceSessionId, EnrollmentId),
    CONSTRAINT FK_StudentAttendance_Session FOREIGN KEY (SchoolId, AttendanceSessionId) REFERENCES attendance.AttendanceSession(SchoolId, AttendanceSessionId),
    CONSTRAINT FK_StudentAttendance_Enrollment FOREIGN KEY (SchoolId, EnrollmentId) REFERENCES people.StudentEnrollment(SchoolId, EnrollmentId),
    CONSTRAINT FK_StudentAttendance_Recorder FOREIGN KEY (RecordedByUserId) REFERENCES security.UserAccount(UserId),
    CONSTRAINT CK_StudentAttendance_Status CHECK (StatusCode IN ('present','absent','late','excused','left_early')),
    CONSTRAINT CK_StudentAttendance_Source CHECK (Source IN ('manual','import','device','api'))
  );

  CREATE TABLE attendance.EmployeeAttendance (
    EmployeeAttendanceId uniqueidentifier NOT NULL CONSTRAINT DF_EmployeeAttendance_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    EmployeeId uniqueidentifier NOT NULL,
    WorkDate date NOT NULL,
    ShiftCode nvarchar(40) NOT NULL CONSTRAINT DF_EmployeeAttendance_Shift DEFAULT (N'default'),
    StatusCode varchar(20) NOT NULL,
    ClockInAtUtc datetime2(3) NULL,
    ClockOutAtUtc datetime2(3) NULL,
    Source varchar(20) NOT NULL CONSTRAINT DF_EmployeeAttendance_Source DEFAULT ('manual'),
    RecordedByUserId uniqueidentifier NOT NULL,
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_EmployeeAttendance PRIMARY KEY CLUSTERED (EmployeeAttendanceId),
    CONSTRAINT UQ_EmployeeAttendance_Day UNIQUE (SchoolId, EmployeeId, WorkDate, ShiftCode),
    CONSTRAINT FK_EmployeeAttendance_Employee FOREIGN KEY (SchoolId, EmployeeId) REFERENCES people.EmployeeProfile(SchoolId, EmployeeId),
    CONSTRAINT FK_EmployeeAttendance_Recorder FOREIGN KEY (RecordedByUserId) REFERENCES security.UserAccount(UserId),
    CONSTRAINT CK_EmployeeAttendance_Status CHECK (StatusCode IN ('present','absent','late','excused','on_leave')),
    CONSTRAINT CK_EmployeeAttendance_Clock CHECK (ClockOutAtUtc IS NULL OR ClockInAtUtc IS NULL OR ClockInAtUtc <= ClockOutAtUtc)
  );

  CREATE TABLE attendance.LeaveRequest (
    LeaveRequestId uniqueidentifier NOT NULL CONSTRAINT DF_LeaveRequest_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    EmployeeId uniqueidentifier NOT NULL,
    LeaveTypeCode varchar(40) NOT NULL,
    StartDate date NOT NULL,
    EndDate date NOT NULL,
    Reason nvarchar(2000) NOT NULL,
    AttachmentFileObjectId uniqueidentifier NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_LeaveRequest_Status DEFAULT ('submitted'),
    SubmittedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_LeaveRequest_Submitted DEFAULT SYSUTCDATETIME(),
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_LeaveRequest PRIMARY KEY CLUSTERED (LeaveRequestId),
    CONSTRAINT UQ_LeaveRequest_ScopeId UNIQUE (SchoolId, LeaveRequestId),
    CONSTRAINT FK_LeaveRequest_Employee FOREIGN KEY (SchoolId, EmployeeId) REFERENCES people.EmployeeProfile(SchoolId, EmployeeId),
    CONSTRAINT FK_LeaveRequest_File FOREIGN KEY (SchoolId, AttachmentFileObjectId) REFERENCES core.FileObject(SchoolId, FileObjectId),
    CONSTRAINT CK_LeaveRequest_Dates CHECK (StartDate <= EndDate),
    CONSTRAINT CK_LeaveRequest_Status CHECK (Status IN ('submitted','approved','rejected','cancelled','withdrawn'))
  );

  CREATE TABLE attendance.LeaveDecision (
    LeaveDecisionId uniqueidentifier NOT NULL CONSTRAINT DF_LeaveDecision_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    LeaveRequestId uniqueidentifier NOT NULL,
    ActorUserId uniqueidentifier NOT NULL,
    Decision varchar(20) NOT NULL,
    Note nvarchar(1000) NULL,
    OccurredAtUtc datetime2(3) NOT NULL CONSTRAINT DF_LeaveDecision_At DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_LeaveDecision PRIMARY KEY CLUSTERED (LeaveDecisionId),
    CONSTRAINT FK_LeaveDecision_Request FOREIGN KEY (SchoolId, LeaveRequestId) REFERENCES attendance.LeaveRequest(SchoolId, LeaveRequestId),
    CONSTRAINT FK_LeaveDecision_Actor FOREIGN KEY (ActorUserId) REFERENCES security.UserAccount(UserId),
    CONSTRAINT CK_LeaveDecision_Decision CHECK (Decision IN ('approved','rejected','cancelled'))
  );

  CREATE TABLE attendance.CoverAssignment (
    CoverAssignmentId uniqueidentifier NOT NULL CONSTRAINT DF_Cover_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    LeaveRequestId uniqueidentifier NOT NULL,
    TimetableLessonId uniqueidentifier NOT NULL,
    SubstituteEmployeeId uniqueidentifier NOT NULL,
    CoverDate date NOT NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_Cover_Status DEFAULT ('active'),
    Reason nvarchar(1000) NULL,
    AssignedByUserId uniqueidentifier NOT NULL,
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_Cover_Created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_CoverAssignment PRIMARY KEY CLUSTERED (CoverAssignmentId),
    CONSTRAINT UQ_Cover_ScopeId UNIQUE (SchoolId, CoverAssignmentId),
    CONSTRAINT FK_Cover_Leave FOREIGN KEY (SchoolId, LeaveRequestId) REFERENCES attendance.LeaveRequest(SchoolId, LeaveRequestId),
    CONSTRAINT FK_Cover_Lesson FOREIGN KEY (SchoolId, TimetableLessonId) REFERENCES academic.TimetableLesson(SchoolId, TimetableLessonId),
    CONSTRAINT FK_Cover_Substitute FOREIGN KEY (SchoolId, SubstituteEmployeeId) REFERENCES people.EmployeeProfile(SchoolId, EmployeeId),
    CONSTRAINT FK_Cover_Assigner FOREIGN KEY (AssignedByUserId) REFERENCES security.UserAccount(UserId),
    CONSTRAINT CK_Cover_Status CHECK (Status IN ('active','cancelled','completed'))
  );
  CREATE UNIQUE INDEX UX_Cover_ActiveLessonDate ON attendance.CoverAssignment(SchoolId, TimetableLessonId, CoverDate) WHERE Status='active';

  CREATE TABLE learning.[Plan] (
    PlanId uniqueidentifier NOT NULL CONSTRAINT DF_Plan_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    TeachingAssignmentId uniqueidentifier NOT NULL,
    PlanType varchar(20) NOT NULL,
    Title nvarchar(200) NOT NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_Plan_Status DEFAULT ('draft'),
    CurrentVersionNo int NOT NULL CONSTRAINT DF_Plan_Version DEFAULT (1),
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_Plan_Created DEFAULT SYSUTCDATETIME(),
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_Plan PRIMARY KEY CLUSTERED (PlanId),
    CONSTRAINT UQ_Plan_ScopeId UNIQUE (SchoolId, PlanId),
    CONSTRAINT FK_Plan_Assignment FOREIGN KEY (SchoolId, TeachingAssignmentId) REFERENCES academic.TeachingAssignment(SchoolId, TeachingAssignmentId),
    CONSTRAINT CK_Plan_Type CHECK (PlanType IN ('daily','term')),
    CONSTRAINT CK_Plan_Status CHECK (Status IN ('draft','submitted','returned','approved','archived')),
    CONSTRAINT CK_Plan_Version CHECK (CurrentVersionNo > 0)
  );

  CREATE TABLE learning.PlanVersion (
    PlanVersionId uniqueidentifier NOT NULL CONSTRAINT DF_PlanVersion_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    PlanId uniqueidentifier NOT NULL,
    VersionNo int NOT NULL,
    PayloadJson nvarchar(max) NOT NULL,
    ContentHash binary(32) NOT NULL,
    CreatedByUserId uniqueidentifier NOT NULL,
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_PlanVersion_Created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_PlanVersion PRIMARY KEY CLUSTERED (PlanVersionId),
    CONSTRAINT UQ_PlanVersion_Number UNIQUE (SchoolId, PlanId, VersionNo),
    CONSTRAINT UQ_PlanVersion_ScopeId UNIQUE (SchoolId, PlanVersionId),
    CONSTRAINT FK_PlanVersion_Plan FOREIGN KEY (SchoolId, PlanId) REFERENCES learning.[Plan](SchoolId, PlanId),
    CONSTRAINT FK_PlanVersion_Author FOREIGN KEY (CreatedByUserId) REFERENCES security.UserAccount(UserId),
    CONSTRAINT CK_PlanVersion_Json CHECK (ISJSON(PayloadJson)=1),
    CONSTRAINT CK_PlanVersion_Number CHECK (VersionNo > 0)
  );

  CREATE TABLE learning.PlanReview (
    PlanReviewId uniqueidentifier NOT NULL CONSTRAINT DF_PlanReview_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    PlanVersionId uniqueidentifier NOT NULL,
    ReviewerUserId uniqueidentifier NOT NULL,
    Decision varchar(20) NOT NULL,
    Comments nvarchar(3000) NULL,
    ReviewedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_PlanReview_At DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_PlanReview PRIMARY KEY CLUSTERED (PlanReviewId),
    CONSTRAINT FK_PlanReview_Version FOREIGN KEY (SchoolId, PlanVersionId) REFERENCES learning.PlanVersion(SchoolId, PlanVersionId),
    CONSTRAINT FK_PlanReview_Reviewer FOREIGN KEY (ReviewerUserId) REFERENCES security.UserAccount(UserId),
    CONSTRAINT CK_PlanReview_Decision CHECK (Decision IN ('approved','returned'))
  );

  CREATE TABLE learning.Assignment (
    AssignmentId uniqueidentifier NOT NULL CONSTRAINT DF_Assignment_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    TeachingAssignmentId uniqueidentifier NOT NULL,
    Title nvarchar(200) NOT NULL,
    Instructions nvarchar(max) NULL,
    DueAtLocal datetime2(0) NOT NULL,
    MaximumScore decimal(9,4) NOT NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_Assignment_Status DEFAULT ('published'),
    CreatedByUserId uniqueidentifier NOT NULL,
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_Assignment_Created DEFAULT SYSUTCDATETIME(),
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_Assignment PRIMARY KEY CLUSTERED (AssignmentId),
    CONSTRAINT UQ_Assignment_ScopeId UNIQUE (SchoolId, AssignmentId),
    CONSTRAINT FK_Assignment_Teaching FOREIGN KEY (SchoolId, TeachingAssignmentId) REFERENCES academic.TeachingAssignment(SchoolId, TeachingAssignmentId),
    CONSTRAINT FK_Assignment_Creator FOREIGN KEY (CreatedByUserId) REFERENCES security.UserAccount(UserId),
    CONSTRAINT CK_Assignment_MaxScore CHECK (MaximumScore > 0),
    CONSTRAINT CK_Assignment_Status CHECK (Status IN ('draft','published','closed','archived'))
  );

  CREATE TABLE learning.AssignmentFile (
    AssignmentId uniqueidentifier NOT NULL,
    SchoolId uniqueidentifier NOT NULL,
    FileObjectId uniqueidentifier NOT NULL,
    SortOrder smallint NOT NULL CONSTRAINT DF_AssignmentFile_Order DEFAULT (1),
    CONSTRAINT PK_AssignmentFile PRIMARY KEY (AssignmentId, FileObjectId),
    CONSTRAINT FK_AssignmentFile_Assignment FOREIGN KEY (SchoolId, AssignmentId) REFERENCES learning.Assignment(SchoolId, AssignmentId),
    CONSTRAINT FK_AssignmentFile_File FOREIGN KEY (SchoolId, FileObjectId) REFERENCES core.FileObject(SchoolId, FileObjectId),
    CONSTRAINT CK_AssignmentFile_Order CHECK (SortOrder > 0)
  );

  CREATE TABLE learning.Submission (
    SubmissionId uniqueidentifier NOT NULL CONSTRAINT DF_Submission_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    AssignmentId uniqueidentifier NOT NULL,
    EnrollmentId uniqueidentifier NOT NULL,
    CurrentRevisionNo int NOT NULL CONSTRAINT DF_Submission_Revision DEFAULT (1),
    Status varchar(20) NOT NULL CONSTRAINT DF_Submission_Status DEFAULT ('draft'),
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_Submission_Created DEFAULT SYSUTCDATETIME(),
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_Submission PRIMARY KEY CLUSTERED (SubmissionId),
    CONSTRAINT UQ_Submission_AssignmentEnrollment UNIQUE (SchoolId, AssignmentId, EnrollmentId),
    CONSTRAINT UQ_Submission_ScopeId UNIQUE (SchoolId, SubmissionId),
    CONSTRAINT FK_Submission_Assignment FOREIGN KEY (SchoolId, AssignmentId) REFERENCES learning.Assignment(SchoolId, AssignmentId),
    CONSTRAINT FK_Submission_Enrollment FOREIGN KEY (SchoolId, EnrollmentId) REFERENCES people.StudentEnrollment(SchoolId, EnrollmentId),
    CONSTRAINT CK_Submission_Revision CHECK (CurrentRevisionNo > 0),
    CONSTRAINT CK_Submission_Status CHECK (Status IN ('draft','submitted','returned','graded','late','withdrawn'))
  );

  CREATE TABLE learning.SubmissionRevision (
    SubmissionRevisionId uniqueidentifier NOT NULL CONSTRAINT DF_SubmissionRevision_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    SubmissionId uniqueidentifier NOT NULL,
    RevisionNo int NOT NULL,
    TextAnswer nvarchar(max) NULL,
    AttachmentFileObjectId uniqueidentifier NULL,
    SubmittedAtUtc datetime2(3) NULL,
    Score decimal(9,4) NULL,
    Feedback nvarchar(3000) NULL,
    ReviewedByUserId uniqueidentifier NULL,
    ReviewedAtUtc datetime2(3) NULL,
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_SubmissionRevision_Created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_SubmissionRevision PRIMARY KEY CLUSTERED (SubmissionRevisionId),
    CONSTRAINT UQ_SubmissionRevision_Number UNIQUE (SchoolId, SubmissionId, RevisionNo),
    CONSTRAINT FK_SubmissionRevision_Submission FOREIGN KEY (SchoolId, SubmissionId) REFERENCES learning.Submission(SchoolId, SubmissionId),
    CONSTRAINT FK_SubmissionRevision_File FOREIGN KEY (SchoolId, AttachmentFileObjectId) REFERENCES core.FileObject(SchoolId, FileObjectId),
    CONSTRAINT FK_SubmissionRevision_Reviewer FOREIGN KEY (ReviewedByUserId) REFERENCES security.UserAccount(UserId),
    CONSTRAINT CK_SubmissionRevision_Number CHECK (RevisionNo > 0),
    CONSTRAINT CK_SubmissionRevision_Score CHECK (Score IS NULL OR Score >= 0)
  );

  CREATE TABLE assessment.GradingPolicy (
    GradingPolicyId uniqueidentifier NOT NULL CONSTRAINT DF_GradingPolicy_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    SchoolYearId uniqueidentifier NOT NULL,
    TermId uniqueidentifier NOT NULL,
    StageId uniqueidentifier NOT NULL,
    GradeLevelId uniqueidentifier NULL,
    SubjectId uniqueidentifier NULL,
    Code nvarchar(50) NOT NULL,
    VersionNo int NOT NULL,
    AssessmentMode varchar(20) NOT NULL,
    RoundingRule varchar(20) NOT NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_GradingPolicy_Status DEFAULT ('draft'),
    EffectiveFrom date NOT NULL,
    EffectiveTo date NULL,
    CreatedByUserId uniqueidentifier NOT NULL,
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_GradingPolicy_Created DEFAULT SYSUTCDATETIME(),
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_GradingPolicy PRIMARY KEY CLUSTERED (GradingPolicyId),
    CONSTRAINT UQ_GradingPolicy_ScopeId UNIQUE (SchoolId, GradingPolicyId),
    CONSTRAINT UQ_GradingPolicy_Version UNIQUE (SchoolId, Code, VersionNo),
    CONSTRAINT FK_GradingPolicy_Year FOREIGN KEY (SchoolId, SchoolYearId) REFERENCES core.SchoolYear(SchoolId, SchoolYearId),
    CONSTRAINT FK_GradingPolicy_Term FOREIGN KEY (SchoolId, SchoolYearId, TermId) REFERENCES core.AcademicTerm(SchoolId, SchoolYearId, TermId),
    CONSTRAINT FK_GradingPolicy_Stage FOREIGN KEY (SchoolId, StageId) REFERENCES academic.Stage(SchoolId, StageId),
    CONSTRAINT FK_GradingPolicy_Grade FOREIGN KEY (SchoolId, GradeLevelId) REFERENCES academic.GradeLevel(SchoolId, GradeLevelId),
    CONSTRAINT FK_GradingPolicy_Subject FOREIGN KEY (SchoolId, SubjectId) REFERENCES academic.Subject(SchoolId, SubjectId),
    CONSTRAINT FK_GradingPolicy_Author FOREIGN KEY (CreatedByUserId) REFERENCES security.UserAccount(UserId),
    CONSTRAINT CK_GradingPolicy_Version CHECK (VersionNo > 0),
    CONSTRAINT CK_GradingPolicy_Mode CHECK (AssessmentMode IN ('weighted','descriptive','hybrid')),
    CONSTRAINT CK_GradingPolicy_Rounding CHECK (RoundingRule IN ('none','nearest','floor','ceiling')),
    CONSTRAINT CK_GradingPolicy_Dates CHECK (EffectiveTo IS NULL OR EffectiveFrom <= EffectiveTo),
    CONSTRAINT CK_GradingPolicy_Status CHECK (Status IN ('draft','approved','retired'))
  );

  CREATE TABLE assessment.GradingComponent (
    GradingComponentId uniqueidentifier NOT NULL CONSTRAINT DF_GradingComponent_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    GradingPolicyId uniqueidentifier NOT NULL,
    Code nvarchar(50) NOT NULL,
    Name nvarchar(160) NOT NULL,
    MaximumScore decimal(9,4) NULL,
    WeightPercent decimal(7,4) NULL,
    SortOrder smallint NOT NULL,
    IsRequired bit NOT NULL CONSTRAINT DF_GradingComponent_Required DEFAULT (1),
    CONSTRAINT PK_GradingComponent PRIMARY KEY CLUSTERED (GradingComponentId),
    CONSTRAINT UQ_GradingComponent_PolicyCode UNIQUE (SchoolId, GradingPolicyId, Code),
    CONSTRAINT UQ_GradingComponent_ScopeId UNIQUE (SchoolId, GradingComponentId),
    CONSTRAINT FK_GradingComponent_Policy FOREIGN KEY (SchoolId, GradingPolicyId) REFERENCES assessment.GradingPolicy(SchoolId, GradingPolicyId),
    CONSTRAINT CK_GradingComponent_Max CHECK (MaximumScore IS NULL OR MaximumScore > 0),
    CONSTRAINT CK_GradingComponent_Weight CHECK (WeightPercent IS NULL OR (WeightPercent >= 0 AND WeightPercent <= 100)),
    CONSTRAINT CK_GradingComponent_Sort CHECK (SortOrder >= 0)
  );

  CREATE TABLE assessment.Gradebook (
    GradebookId uniqueidentifier NOT NULL CONSTRAINT DF_Gradebook_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    TeachingAssignmentId uniqueidentifier NOT NULL,
    GradingPolicyId uniqueidentifier NOT NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_Gradebook_Status DEFAULT ('draft'),
    Revision int NOT NULL CONSTRAINT DF_Gradebook_Revision DEFAULT (1),
    LockedAtUtc datetime2(3) NULL,
    CreatedByUserId uniqueidentifier NOT NULL,
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_Gradebook_Created DEFAULT SYSUTCDATETIME(),
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_Gradebook PRIMARY KEY CLUSTERED (GradebookId),
    CONSTRAINT UQ_Gradebook_ScopeId UNIQUE (SchoolId, GradebookId),
    CONSTRAINT UQ_Gradebook_AssignmentPolicy UNIQUE (SchoolId, TeachingAssignmentId, GradingPolicyId),
    CONSTRAINT FK_Gradebook_Teaching FOREIGN KEY (SchoolId, TeachingAssignmentId) REFERENCES academic.TeachingAssignment(SchoolId, TeachingAssignmentId),
    CONSTRAINT FK_Gradebook_Policy FOREIGN KEY (SchoolId, GradingPolicyId) REFERENCES assessment.GradingPolicy(SchoolId, GradingPolicyId),
    CONSTRAINT FK_Gradebook_Creator FOREIGN KEY (CreatedByUserId) REFERENCES security.UserAccount(UserId),
    CONSTRAINT CK_Gradebook_Status CHECK (Status IN ('draft','submitted','returned','reviewed','approved','published','locked','reopen_requested','archived')),
    CONSTRAINT CK_Gradebook_Revision CHECK (Revision > 0)
  );

  CREATE TABLE assessment.GradeItem (
    GradeItemId uniqueidentifier NOT NULL CONSTRAINT DF_GradeItem_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    GradebookId uniqueidentifier NOT NULL,
    GradingComponentId uniqueidentifier NOT NULL,
    EnrollmentId uniqueidentifier NOT NULL,
    Score decimal(9,4) NULL,
    DescriptiveLevel nvarchar(100) NULL,
    Feedback nvarchar(2000) NULL,
    UpdatedByUserId uniqueidentifier NOT NULL,
    UpdatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_GradeItem_Updated DEFAULT SYSUTCDATETIME(),
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_GradeItem PRIMARY KEY CLUSTERED (GradeItemId),
    CONSTRAINT UQ_GradeItem_StudentComponent UNIQUE (SchoolId, GradebookId, GradingComponentId, EnrollmentId),
    CONSTRAINT FK_GradeItem_Gradebook FOREIGN KEY (SchoolId, GradebookId) REFERENCES assessment.Gradebook(SchoolId, GradebookId),
    CONSTRAINT FK_GradeItem_Component FOREIGN KEY (SchoolId, GradingComponentId) REFERENCES assessment.GradingComponent(SchoolId, GradingComponentId),
    CONSTRAINT FK_GradeItem_Enrollment FOREIGN KEY (SchoolId, EnrollmentId) REFERENCES people.StudentEnrollment(SchoolId, EnrollmentId),
    CONSTRAINT FK_GradeItem_Updater FOREIGN KEY (UpdatedByUserId) REFERENCES security.UserAccount(UserId),
    CONSTRAINT CK_GradeItem_NonNegative CHECK (Score IS NULL OR Score >= 0),
    CONSTRAINT CK_GradeItem_Representation CHECK (Score IS NOT NULL OR DescriptiveLevel IS NOT NULL)
  );

  CREATE TABLE assessment.GradebookWorkflowEvent (
    WorkflowEventId bigint IDENTITY(1,1) NOT NULL,
    SchoolId uniqueidentifier NOT NULL,
    GradebookId uniqueidentifier NOT NULL,
    ActorUserId uniqueidentifier NOT NULL,
    FromStatus varchar(30) NULL,
    ToStatus varchar(30) NOT NULL,
    Note nvarchar(2000) NULL,
    Revision int NOT NULL,
    OccurredAtUtc datetime2(3) NOT NULL CONSTRAINT DF_GradebookEvent_At DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_GradebookWorkflowEvent PRIMARY KEY CLUSTERED (WorkflowEventId),
    CONSTRAINT FK_GradebookEvent_Gradebook FOREIGN KEY (SchoolId, GradebookId) REFERENCES assessment.Gradebook(SchoolId, GradebookId),
    CONSTRAINT FK_GradebookEvent_Actor FOREIGN KEY (ActorUserId) REFERENCES security.UserAccount(UserId),
    CONSTRAINT CK_GradebookEvent_Revision CHECK (Revision > 0)
  );

  CREATE TABLE assessment.GradePublication (
    GradePublicationId uniqueidentifier NOT NULL CONSTRAINT DF_GradePublication_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    GradebookId uniqueidentifier NOT NULL,
    VersionNo int NOT NULL,
    SnapshotHash binary(32) NOT NULL,
    PublishedByUserId uniqueidentifier NOT NULL,
    PublishedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_GradePublication_At DEFAULT SYSUTCDATETIME(),
    RevokedAtUtc datetime2(3) NULL,
    RevocationReason nvarchar(1000) NULL,
    CONSTRAINT PK_GradePublication PRIMARY KEY CLUSTERED (GradePublicationId),
    CONSTRAINT UQ_GradePublication_Version UNIQUE (SchoolId, GradebookId, VersionNo),
    CONSTRAINT UQ_GradePublication_ScopeId UNIQUE (SchoolId, GradePublicationId),
    CONSTRAINT FK_GradePublication_Gradebook FOREIGN KEY (SchoolId, GradebookId) REFERENCES assessment.Gradebook(SchoolId, GradebookId),
    CONSTRAINT FK_GradePublication_Publisher FOREIGN KEY (PublishedByUserId) REFERENCES security.UserAccount(UserId),
    CONSTRAINT CK_GradePublication_Version CHECK (VersionNo > 0),
    CONSTRAINT CK_GradePublication_Revocation CHECK ((RevokedAtUtc IS NULL AND RevocationReason IS NULL) OR (RevokedAtUtc IS NOT NULL AND RevocationReason IS NOT NULL))
  );

  CREATE TABLE assessment.PublishedGrade (
    SchoolId uniqueidentifier NOT NULL,
    GradePublicationId uniqueidentifier NOT NULL,
    EnrollmentId uniqueidentifier NOT NULL,
    Score decimal(9,4) NULL,
    MaximumScore decimal(9,4) NULL,
    DescriptiveResult nvarchar(500) NULL,
    DetailsJson nvarchar(max) NOT NULL,
    CONSTRAINT PK_PublishedGrade PRIMARY KEY (SchoolId, GradePublicationId, EnrollmentId),
    CONSTRAINT FK_PublishedGrade_Publication FOREIGN KEY (SchoolId, GradePublicationId) REFERENCES assessment.GradePublication(SchoolId, GradePublicationId),
    CONSTRAINT FK_PublishedGrade_Enrollment FOREIGN KEY (SchoolId, EnrollmentId) REFERENCES people.StudentEnrollment(SchoolId, EnrollmentId),
    CONSTRAINT CK_PublishedGrade_Score CHECK (Score IS NULL OR (Score >= 0 AND MaximumScore > 0 AND Score <= MaximumScore)),
    CONSTRAINT CK_PublishedGrade_Json CHECK (ISJSON(DetailsJson)=1)
  );

  CREATE TABLE assessment.ReopenRequest (
    ReopenRequestId uniqueidentifier NOT NULL CONSTRAINT DF_ReopenRequest_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    GradebookId uniqueidentifier NOT NULL,
    RequestedByUserId uniqueidentifier NOT NULL,
    Reason nvarchar(2000) NOT NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_ReopenRequest_Status DEFAULT ('submitted'),
    DecidedByUserId uniqueidentifier NULL,
    DecisionNote nvarchar(2000) NULL,
    RequestedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_ReopenRequest_At DEFAULT SYSUTCDATETIME(),
    DecidedAtUtc datetime2(3) NULL,
    CONSTRAINT PK_ReopenRequest PRIMARY KEY CLUSTERED (ReopenRequestId),
    CONSTRAINT FK_ReopenRequest_Gradebook FOREIGN KEY (SchoolId, GradebookId) REFERENCES assessment.Gradebook(SchoolId, GradebookId),
    CONSTRAINT FK_ReopenRequest_Requester FOREIGN KEY (RequestedByUserId) REFERENCES security.UserAccount(UserId),
    CONSTRAINT FK_ReopenRequest_Decider FOREIGN KEY (DecidedByUserId) REFERENCES security.UserAccount(UserId),
    CONSTRAINT CK_ReopenRequest_Status CHECK (Status IN ('submitted','approved','rejected','withdrawn'))
  );

  CREATE TABLE assessment.Certificate (
    CertificateId uniqueidentifier NOT NULL CONSTRAINT DF_Certificate_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    GradePublicationId uniqueidentifier NOT NULL,
    EnrollmentId uniqueidentifier NOT NULL,
    Serial nvarchar(100) NOT NULL,
    VerificationTokenHash binary(32) NOT NULL,
    IssuedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_Certificate_Issued DEFAULT SYSUTCDATETIME(),
    RevokedAtUtc datetime2(3) NULL,
    RevocationReason nvarchar(1000) NULL,
    CONSTRAINT PK_Certificate PRIMARY KEY CLUSTERED (CertificateId),
    CONSTRAINT UQ_Certificate_Serial UNIQUE (SchoolId, Serial),
    CONSTRAINT FK_Certificate_Grade FOREIGN KEY (SchoolId, GradePublicationId, EnrollmentId) REFERENCES assessment.PublishedGrade(SchoolId, GradePublicationId, EnrollmentId),
    CONSTRAINT CK_Certificate_Revocation CHECK ((RevokedAtUtc IS NULL AND RevocationReason IS NULL) OR (RevokedAtUtc IS NOT NULL AND RevocationReason IS NOT NULL))
  );

  CREATE TABLE learning.Circular (
    CircularId uniqueidentifier NOT NULL CONSTRAINT DF_Circular_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    Title nvarchar(200) NOT NULL,
    Body nvarchar(max) NOT NULL,
    VersionNo int NOT NULL CONSTRAINT DF_Circular_Version DEFAULT (1),
    Status varchar(20) NOT NULL CONSTRAINT DF_Circular_Status DEFAULT ('draft'),
    CreatedByUserId uniqueidentifier NOT NULL,
    PublishedAtUtc datetime2(3) NULL,
    ExpiresOn date NULL,
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_Circular_Created DEFAULT SYSUTCDATETIME(),
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_Circular PRIMARY KEY CLUSTERED (CircularId),
    CONSTRAINT UQ_Circular_ScopeId UNIQUE (SchoolId, CircularId),
    CONSTRAINT FK_Circular_School FOREIGN KEY (SchoolId) REFERENCES core.School(SchoolId),
    CONSTRAINT FK_Circular_Creator FOREIGN KEY (CreatedByUserId) REFERENCES security.UserAccount(UserId),
    CONSTRAINT CK_Circular_Version CHECK (VersionNo > 0),
    CONSTRAINT CK_Circular_Status CHECK (Status IN ('draft','published','archived','cancelled'))
  );

  CREATE TABLE learning.CircularAudience (
    CircularAudienceId uniqueidentifier NOT NULL CONSTRAINT DF_CircularAudience_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    CircularId uniqueidentifier NOT NULL,
    AudienceType varchar(20) NOT NULL,
    GradeLevelId uniqueidentifier NULL,
    ClassSectionId uniqueidentifier NULL,
    CONSTRAINT PK_CircularAudience PRIMARY KEY CLUSTERED (CircularAudienceId),
    CONSTRAINT FK_CircularAudience_Circular FOREIGN KEY (SchoolId, CircularId) REFERENCES learning.Circular(SchoolId, CircularId),
    CONSTRAINT FK_CircularAudience_Grade FOREIGN KEY (SchoolId, GradeLevelId) REFERENCES academic.GradeLevel(SchoolId, GradeLevelId),
    CONSTRAINT FK_CircularAudience_Class FOREIGN KEY (SchoolId, ClassSectionId) REFERENCES academic.ClassSection(SchoolId, ClassSectionId),
    CONSTRAINT CK_CircularAudience_Type CHECK ((AudienceType IN ('all_school','role') AND GradeLevelId IS NULL AND ClassSectionId IS NULL) OR (AudienceType='grade' AND GradeLevelId IS NOT NULL AND ClassSectionId IS NULL) OR (AudienceType='class' AND ClassSectionId IS NOT NULL AND GradeLevelId IS NULL))
  );

  CREATE TABLE learning.CircularAcknowledgement (
    SchoolId uniqueidentifier NOT NULL,
    CircularId uniqueidentifier NOT NULL,
    UserId uniqueidentifier NOT NULL,
    AcknowledgedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_CircularAck_At DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_CircularAcknowledgement PRIMARY KEY (SchoolId, CircularId, UserId),
    CONSTRAINT FK_CircularAck_Circular FOREIGN KEY (SchoolId, CircularId) REFERENCES learning.Circular(SchoolId, CircularId),
    CONSTRAINT FK_CircularAck_User FOREIGN KEY (UserId) REFERENCES security.UserAccount(UserId)
  );

  CREATE TABLE learning.Resource (
    ResourceId uniqueidentifier NOT NULL CONSTRAINT DF_Resource_Id DEFAULT NEWSEQUENTIALID(),
    SchoolId uniqueidentifier NOT NULL,
    SubjectId uniqueidentifier NULL,
    Title nvarchar(200) NOT NULL,
    Description nvarchar(2000) NULL,
    ResourceType varchar(30) NOT NULL,
    Visibility varchar(20) NOT NULL,
    Status varchar(20) NOT NULL CONSTRAINT DF_Resource_Status DEFAULT ('draft'),
    CreatedByUserId uniqueidentifier NOT NULL,
    PublishedAtUtc datetime2(3) NULL,
    CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_Resource_Created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_Resource PRIMARY KEY CLUSTERED (ResourceId),
    CONSTRAINT UQ_Resource_ScopeId UNIQUE (SchoolId, ResourceId),
    CONSTRAINT FK_Resource_School FOREIGN KEY (SchoolId) REFERENCES core.School(SchoolId),
    CONSTRAINT FK_Resource_Subject FOREIGN KEY (SchoolId, SubjectId) REFERENCES academic.Subject(SchoolId, SubjectId),
    CONSTRAINT FK_Resource_Creator FOREIGN KEY (CreatedByUserId) REFERENCES security.UserAccount(UserId),
    CONSTRAINT CK_Resource_Type CHECK (ResourceType IN ('book','document','video','link','worksheet','other')),
    CONSTRAINT CK_Resource_Visibility CHECK (Visibility IN ('school','stage','grade','class','assignment')),
    CONSTRAINT CK_Resource_Status CHECK (Status IN ('draft','published','archived'))
  );

  CREATE TABLE learning.ResourceFile (
    SchoolId uniqueidentifier NOT NULL,
    ResourceId uniqueidentifier NOT NULL,
    FileObjectId uniqueidentifier NOT NULL,
    SortOrder smallint NOT NULL CONSTRAINT DF_ResourceFile_Order DEFAULT (1),
    CONSTRAINT PK_ResourceFile PRIMARY KEY (SchoolId, ResourceId, FileObjectId),
    CONSTRAINT FK_ResourceFile_Resource FOREIGN KEY (SchoolId, ResourceId) REFERENCES learning.Resource(SchoolId, ResourceId),
    CONSTRAINT FK_ResourceFile_File FOREIGN KEY (SchoolId, FileObjectId) REFERENCES core.FileObject(SchoolId, FileObjectId),
    CONSTRAINT CK_ResourceFile_Order CHECK (SortOrder > 0)
  );

  CREATE INDEX IX_AttendanceSession_ClassDate ON attendance.AttendanceSession(SchoolId, ClassSectionId, SessionDate DESC, Status);
  CREATE INDEX IX_StudentAttendance_Enrollment ON attendance.StudentAttendance(SchoolId, EnrollmentId, AttendanceSessionId) INCLUDE (StatusCode);
  CREATE INDEX IX_LeaveRequest_EmployeeStatusDate ON attendance.LeaveRequest(SchoolId, EmployeeId, Status, StartDate, EndDate);
  CREATE INDEX IX_Assignment_TeachingDue ON learning.Assignment(SchoolId, TeachingAssignmentId, DueAtLocal, Status);
  CREATE INDEX IX_Submission_AssignmentStatus ON learning.Submission(SchoolId, AssignmentId, Status) INCLUDE (EnrollmentId, CurrentRevisionNo);
  CREATE INDEX IX_Gradebook_Status ON assessment.Gradebook(SchoolId, Status, CreatedAtUtc DESC);
  CREATE INDEX IX_GradeItem_Enrollment ON assessment.GradeItem(SchoolId, EnrollmentId, GradebookId);
  CREATE INDEX IX_Circular_Published ON learning.Circular(SchoolId, PublishedAtUtc DESC) WHERE Status='published';

  COMMIT TRANSACTION;
END TRY
BEGIN CATCH
  IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
  THROW;
END CATCH;
GO

