SET XACT_ABORT ON;
SET NOCOUNT ON;
GO
-- Year-end close and promotion. Each school keeps its own promotion rules; the defaults follow the Jordanian
-- ministry's pass, make-up and fail rules for 2026/2027 (pass mark 50% per subject, make-up for three failed
-- subjects or fewer, repeat for four or more, absence limit 10% of school days, at most 15% of a grade failing).
-- A run carries the decision for every student of the year: the admin prepares it, the principal approves it,
-- and the admin executes it in one transaction (enrolments in the next year, graduates, the year closed).
IF NOT EXISTS(SELECT 1 FROM security.Permission WHERE Code='yearend.prepare')
    INSERT security.Permission(Code,Description) VALUES('yearend.prepare',N'إعداد قرارات نهاية السنة والترفيع وتنفيذها بعد الاعتماد');
IF NOT EXISTS(SELECT 1 FROM security.Permission WHERE Code='yearend.approve')
    INSERT security.Permission(Code,Description) VALUES('yearend.approve',N'اعتماد قرارات نهاية السنة والترفيع أو إعادتها للتعديل');
INSERT security.RolePermission(RoleId,PermissionId)
SELECT r.RoleId,p.PermissionId FROM security.Role r JOIN security.Permission p
  ON (r.Code='admin' AND p.Code='yearend.prepare') OR (r.Code='principal' AND p.Code='yearend.approve')
WHERE NOT EXISTS(SELECT 1 FROM security.RolePermission rp WHERE rp.RoleId=r.RoleId AND rp.PermissionId=p.PermissionId);
GO
IF OBJECT_ID('academic.PromotionPolicy') IS NULL
CREATE TABLE academic.PromotionPolicy(
    SchoolId uniqueidentifier NOT NULL CONSTRAINT PK_PromotionPolicy PRIMARY KEY
        CONSTRAINT FK_PromotionPolicy_School FOREIGN KEY REFERENCES core.School(SchoolId),
    PassPercent decimal(5,2) NOT NULL CONSTRAINT DF_PromotionPolicy_Pass DEFAULT(50),
    MakeupMaxSubjects tinyint NOT NULL CONSTRAINT DF_PromotionPolicy_Makeup DEFAULT(3),
    AbsenceLimitPercent decimal(5,2) NOT NULL CONSTRAINT DF_PromotionPolicy_Absence DEFAULT(10),
    FailCapPercent decimal(5,2) NOT NULL CONSTRAINT DF_PromotionPolicy_Cap DEFAULT(15),
    UpdatedByUserId uniqueidentifier NULL,
    UpdatedAtUtc datetime2 NOT NULL CONSTRAINT DF_PromotionPolicy_Updated DEFAULT(SYSUTCDATETIME()),
    RowVersion rowversion,
    CONSTRAINT CK_PromotionPolicy_Values CHECK (PassPercent BETWEEN 1 AND 100 AND MakeupMaxSubjects BETWEEN 0 AND 20
        AND AbsenceLimitPercent BETWEEN 0 AND 100 AND FailCapPercent BETWEEN 0 AND 100));
GO
-- Per grade: promoted without a results check (grades 1-3 under the ministry rules), the final grade (graduation),
-- and which grade a promoted student moves to. Nothing is inferred from sort order alone.
IF OBJECT_ID('academic.PromotionGradeRule') IS NULL
CREATE TABLE academic.PromotionGradeRule(
    SchoolId uniqueidentifier NOT NULL,
    GradeLevelId uniqueidentifier NOT NULL CONSTRAINT FK_PromotionGradeRule_Grade FOREIGN KEY REFERENCES academic.GradeLevel(GradeLevelId),
    AutoPromote bit NOT NULL CONSTRAINT DF_PromotionGradeRule_Auto DEFAULT(0),
    IsFinal bit NOT NULL CONSTRAINT DF_PromotionGradeRule_Final DEFAULT(0),
    NextGradeLevelId uniqueidentifier NULL CONSTRAINT FK_PromotionGradeRule_Next FOREIGN KEY REFERENCES academic.GradeLevel(GradeLevelId),
    CONSTRAINT PK_PromotionGradeRule PRIMARY KEY(SchoolId,GradeLevelId),
    CONSTRAINT FK_PromotionGradeRule_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
    CONSTRAINT CK_PromotionGradeRule_Next CHECK ((IsFinal=1 AND NextGradeLevelId IS NULL) OR IsFinal=0),
    CONSTRAINT CK_PromotionGradeRule_NotSelf CHECK (NextGradeLevelId IS NULL OR NextGradeLevelId<>GradeLevelId));
GO
-- Subjects whose marks do not decide promotion (for example the additional subjects of private schools, Art. 19-d).
IF OBJECT_ID('academic.PromotionExcludedSubject') IS NULL
CREATE TABLE academic.PromotionExcludedSubject(
    SchoolId uniqueidentifier NOT NULL CONSTRAINT FK_PromotionExcluded_School FOREIGN KEY REFERENCES core.School(SchoolId),
    SubjectId uniqueidentifier NOT NULL CONSTRAINT FK_PromotionExcluded_Subject FOREIGN KEY REFERENCES academic.Subject(SubjectId),
    CONSTRAINT PK_PromotionExcludedSubject PRIMARY KEY(SchoolId,SubjectId));
GO
IF OBJECT_ID('academic.YearEndRun') IS NULL
CREATE TABLE academic.YearEndRun(
    YearEndRunId uniqueidentifier NOT NULL CONSTRAINT PK_YearEndRun PRIMARY KEY,
    SchoolId uniqueidentifier NOT NULL CONSTRAINT FK_YearEndRun_School FOREIGN KEY REFERENCES core.School(SchoolId),
    FromSchoolYearId uniqueidentifier NOT NULL CONSTRAINT FK_YearEndRun_From FOREIGN KEY REFERENCES core.SchoolYear(SchoolYearId),
    ToSchoolYearId uniqueidentifier NOT NULL CONSTRAINT FK_YearEndRun_To FOREIGN KEY REFERENCES core.SchoolYear(SchoolYearId),
    Status varchar(20) NOT NULL CONSTRAINT DF_YearEndRun_Status DEFAULT('draft'),
    PolicyJson nvarchar(max) NOT NULL,
    PreparedByUserId uniqueidentifier NOT NULL,
    PreparedAtUtc datetime2 NOT NULL CONSTRAINT DF_YearEndRun_Prepared DEFAULT(SYSUTCDATETIME()),
    SubmittedByUserId uniqueidentifier NULL,
    SubmittedAtUtc datetime2 NULL,
    DecidedByUserId uniqueidentifier NULL,
    DecidedAtUtc datetime2 NULL,
    DecisionNote nvarchar(1000) NULL,
    ExecutedByUserId uniqueidentifier NULL,
    ExecutedAtUtc datetime2 NULL,
    RowVersion rowversion,
    CONSTRAINT CK_YearEndRun_Status CHECK (Status IN ('draft','submitted','approved','executed','cancelled')),
    CONSTRAINT CK_YearEndRun_Years CHECK (FromSchoolYearId<>ToSchoolYearId),
    CONSTRAINT CK_YearEndRun_Executed CHECK ((Status='executed' AND ExecutedAtUtc IS NOT NULL) OR (Status<>'executed' AND ExecutedAtUtc IS NULL)));
GO
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_YearEndRun_OpenPerYear')
    CREATE UNIQUE INDEX UX_YearEndRun_OpenPerYear ON academic.YearEndRun(SchoolId,FromSchoolYearId) WHERE Status<>'cancelled';
GO
IF OBJECT_ID('academic.YearEndDecision') IS NULL
CREATE TABLE academic.YearEndDecision(
    YearEndRunId uniqueidentifier NOT NULL CONSTRAINT FK_YearEndDecision_Run FOREIGN KEY REFERENCES academic.YearEndRun(YearEndRunId),
    StudentId uniqueidentifier NOT NULL,
    SchoolId uniqueidentifier NOT NULL,
    EnrollmentId uniqueidentifier NOT NULL CONSTRAINT FK_YearEndDecision_Enrollment FOREIGN KEY REFERENCES people.StudentEnrollment(EnrollmentId),
    FromClassSectionId uniqueidentifier NOT NULL,
    FromGradeLevelId uniqueidentifier NOT NULL,
    Suggestion varchar(20) NOT NULL,
    Decision varchar(20) NULL,
    TargetClassSectionId uniqueidentifier NULL CONSTRAINT FK_YearEndDecision_Target FOREIGN KEY REFERENCES academic.ClassSection(ClassSectionId),
    Reason nvarchar(500) NULL,
    AveragePercent decimal(5,2) NULL,
    FailedSubjects int NULL,
    AbsencePercent decimal(5,2) NULL,
    DetailsJson nvarchar(max) NOT NULL,
    MakeupJson nvarchar(max) NULL,
    UpdatedByUserId uniqueidentifier NULL,
    UpdatedAtUtc datetime2 NULL,
    CONSTRAINT PK_YearEndDecision PRIMARY KEY(YearEndRunId,StudentId),
    CONSTRAINT FK_YearEndDecision_Student FOREIGN KEY(StudentId) REFERENCES people.StudentProfile(StudentId),
    CONSTRAINT CK_YearEndDecision_Suggestion CHECK (Suggestion IN ('promote','repeat','graduate','makeup','undecided')),
    CONSTRAINT CK_YearEndDecision_Decision CHECK (Decision IS NULL OR Decision IN ('promote','repeat','graduate','exceptional')),
    CONSTRAINT CK_YearEndDecision_Exceptional CHECK (Decision IS NULL OR Decision<>'exceptional' OR LEN(LTRIM(RTRIM(Reason)))>0));
GO
GRANT INSERT,SELECT,UPDATE ON academic.PromotionPolicy TO awn_backend;
GRANT DELETE,INSERT,SELECT,UPDATE ON academic.PromotionGradeRule TO awn_backend;
GRANT DELETE,INSERT,SELECT ON academic.PromotionExcludedSubject TO awn_backend;
GRANT INSERT,SELECT,UPDATE ON academic.YearEndRun TO awn_backend;
GRANT INSERT,SELECT,UPDATE ON academic.YearEndDecision TO awn_backend;
GO
