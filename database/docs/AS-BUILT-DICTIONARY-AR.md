# قاموس البيانات الفعلي — إصدار 075

145 جدولًا، 1194 عمودًا، 333 علاقة FK. مستخرج من localhost/Awn بعد التحقق من النسخة المستعادة. SQL والترحيلات مرجع القيود والإجراءات؛ الأعداد لا تعني اكتمال ربط جميع الوحدات.

## academic.Building

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `BuildingId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `Code` | `nvarchar(40)` | لا | — |
| `Name` | `nvarchar(120)` | لا | — |
| `Status` | `varchar(20)` | لا | — |

- FK_Building_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## academic.ClassSection

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `ClassSectionId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `SchoolYearId` | `uniqueidentifier` | لا | — |
| `GradeLevelId` | `uniqueidentifier` | لا | — |
| `Code` | `nvarchar(40)` | لا | — |
| `Name` | `nvarchar(120)` | لا | — |
| `Capacity` | `smallint` | نعم | — |
| `Status` | `varchar(20)` | لا | — |
| `RowVersion` | `timestamp` | لا | — |

- FK_ClassSection_Grade → `academic.GradeLevel`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"GradeLevelId","parentColumn":"GradeLevelId","nullable":false}]
- FK_ClassSection_Year → `core.SchoolYear`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"SchoolYearId","parentColumn":"SchoolYearId","nullable":false}]

## academic.CurriculumProgram

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `CurriculumProgramId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `Code` | `nvarchar(50)` | لا | — |
| `Name` | `nvarchar(160)` | لا | — |

- FK_CurriculumProgram_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## academic.GradeLevel

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `GradeLevelId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `StageId` | `uniqueidentifier` | لا | — |
| `Code` | `nvarchar(40)` | لا | — |
| `Name` | `nvarchar(120)` | لا | — |
| `SortOrder` | `smallint` | لا | — |
| `Status` | `varchar(20)` | لا | — |
| `RowVersion` | `timestamp` | لا | — |

- FK_GradeLevel_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]
- FK_GradeLevel_Stage → `academic.Stage`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"StageId","parentColumn":"StageId","nullable":false}]

## academic.HomeroomAssignment

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `HomeroomAssignmentId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `SchoolYearId` | `uniqueidentifier` | لا | — |
| `ClassSectionId` | `uniqueidentifier` | لا | — |
| `EmployeeId` | `uniqueidentifier` | لا | — |
| `Status` | `varchar(12)` | لا | — |
| `AssignedByUserId` | `uniqueidentifier` | لا | — |
| `AssignedAtUtc` | `datetime2(3)` | لا | — |
| `EndedAtUtc` | `datetime2(3)` | نعم | — |
| `RowVersion` | `timestamp` | لا | — |

- FK__HomeroomA__Assig__330B79E8 → `security.UserAccount`: [{"childColumn":"AssignedByUserId","parentColumn":"UserId","nullable":false}]
- FK_Homeroom_Class → `academic.ClassSection`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"ClassSectionId","parentColumn":"ClassSectionId","nullable":false}]
- FK_Homeroom_Employee → `people.EmployeeProfile`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"EmployeeId","parentColumn":"EmployeeId","nullable":false}]
- FK_Homeroom_Year → `core.SchoolYear`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"SchoolYearId","parentColumn":"SchoolYearId","nullable":false}]

## academic.PeriodDefinition

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `PeriodId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `Code` | `nvarchar(30)` | لا | — |
| `Name` | `nvarchar(80)` | لا | — |
| `SequenceNo` | `smallint` | لا | — |
| `StartTime` | `time(0)` | لا | — |
| `EndTime` | `time(0)` | لا | — |
| `Status` | `varchar(20)` | لا | — |

- FK_Period_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## academic.ProgramGrade

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `ProgramGradeId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `CurriculumProgramId` | `uniqueidentifier` | لا | — |
| `GradeLevelId` | `uniqueidentifier` | لا | — |

- FK_ProgramGrade_Grade → `academic.GradeLevel`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"GradeLevelId","parentColumn":"GradeLevelId","nullable":false}]
- FK_ProgramGrade_Program → `academic.CurriculumProgram`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"CurriculumProgramId","parentColumn":"CurriculumProgramId","nullable":false}]
- FK_ProgramGrade_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## academic.PromotionExcludedSubject

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `SchoolId` | `uniqueidentifier` | لا | نعم |
| `SubjectId` | `uniqueidentifier` | لا | نعم |

- FK_PromotionExcluded_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]
- FK_PromotionExcluded_Subject → `academic.Subject`: [{"childColumn":"SubjectId","parentColumn":"SubjectId","nullable":false}]

## academic.PromotionGradeRule

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `SchoolId` | `uniqueidentifier` | لا | نعم |
| `GradeLevelId` | `uniqueidentifier` | لا | نعم |
| `AutoPromote` | `bit` | لا | — |
| `IsFinal` | `bit` | لا | — |
| `NextGradeLevelId` | `uniqueidentifier` | نعم | — |

- FK_PromotionGradeRule_Grade → `academic.GradeLevel`: [{"childColumn":"GradeLevelId","parentColumn":"GradeLevelId","nullable":false}]
- FK_PromotionGradeRule_Next → `academic.GradeLevel`: [{"childColumn":"NextGradeLevelId","parentColumn":"GradeLevelId","nullable":true}]
- FK_PromotionGradeRule_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## academic.PromotionPolicy

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `SchoolId` | `uniqueidentifier` | لا | نعم |
| `PassPercent` | `decimal(5,2)` | لا | — |
| `MakeupMaxSubjects` | `tinyint` | لا | — |
| `AbsenceLimitPercent` | `decimal(5,2)` | لا | — |
| `FailCapPercent` | `decimal(5,2)` | لا | — |
| `UpdatedByUserId` | `uniqueidentifier` | نعم | — |
| `UpdatedAtUtc` | `datetime2(7)` | لا | — |
| `RowVersion` | `timestamp` | لا | — |

- FK_PromotionPolicy_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## academic.Room

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `RoomId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `BuildingId` | `uniqueidentifier` | نعم | — |
| `Code` | `nvarchar(40)` | لا | — |
| `Name` | `nvarchar(120)` | لا | — |
| `Capacity` | `smallint` | نعم | — |
| `Status` | `varchar(20)` | لا | — |

- FK_Room_Building → `academic.Building`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"BuildingId","parentColumn":"BuildingId","nullable":true}]
- FK_Room_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## academic.Stage

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `StageId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `Code` | `nvarchar(40)` | لا | — |
| `Name` | `nvarchar(120)` | لا | — |
| `SortOrder` | `smallint` | لا | — |
| `Status` | `varchar(20)` | لا | — |
| `RowVersion` | `timestamp` | لا | — |

- FK_Stage_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## academic.Subject

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `SubjectId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `StageId` | `uniqueidentifier` | نعم | — |
| `Code` | `nvarchar(40)` | لا | — |
| `Name` | `nvarchar(160)` | لا | — |
| `Status` | `varchar(20)` | لا | — |
| `RowVersion` | `timestamp` | لا | — |

- FK_Subject_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]
- FK_Subject_Stage → `academic.Stage`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"StageId","parentColumn":"StageId","nullable":true}]

## academic.SubjectWeeklyRequirement

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `SchoolId` | `uniqueidentifier` | لا | نعم |
| `TermId` | `uniqueidentifier` | لا | نعم |
| `GradeLevelId` | `uniqueidentifier` | لا | نعم |
| `SubjectId` | `uniqueidentifier` | لا | نعم |
| `WeeklyPeriods` | `int` | لا | — |
| `RowVersion` | `timestamp` | لا | — |

- FK__SubjectWeeklyReq__5748DA5E → `core.AcademicTerm`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"TermId","parentColumn":"TermId","nullable":false}]
- FK__SubjectWeeklyReq__583CFE97 → `academic.GradeLevel`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"GradeLevelId","parentColumn":"GradeLevelId","nullable":false}]
- FK__SubjectWeeklyReq__593122D0 → `academic.Subject`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"SubjectId","parentColumn":"SubjectId","nullable":false}]

## academic.SupervisionScope

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `SupervisionScopeId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `SupervisorUserId` | `uniqueidentifier` | لا | — |
| `EmployeeId` | `uniqueidentifier` | نعم | — |
| `SubjectId` | `uniqueidentifier` | نعم | — |
| `ValidFrom` | `date` | لا | — |
| `ValidTo` | `date` | نعم | — |
| `Status` | `varchar(20)` | لا | — |
| `CreatedByUserId` | `uniqueidentifier` | لا | — |
| `RowVersion` | `timestamp` | لا | — |

- FK_SupervisionScope_Actor → `security.UserAccount`: [{"childColumn":"CreatedByUserId","parentColumn":"UserId","nullable":false}]
- FK_SupervisionScope_Employee → `people.EmployeeProfile`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"EmployeeId","parentColumn":"EmployeeId","nullable":true}]
- FK_SupervisionScope_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]
- FK_SupervisionScope_Subject → `academic.Subject`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"SubjectId","parentColumn":"SubjectId","nullable":true}]
- FK_SupervisionScope_User → `security.UserAccount`: [{"childColumn":"SupervisorUserId","parentColumn":"UserId","nullable":false}]

## academic.TeacherWeeklyCapacity

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `SchoolId` | `uniqueidentifier` | لا | نعم |
| `TermId` | `uniqueidentifier` | لا | نعم |
| `EmployeeId` | `uniqueidentifier` | لا | نعم |
| `SubjectId` | `uniqueidentifier` | لا | — |
| `BasePeriods` | `int` | لا | — |
| `ReductionPeriods` | `int` | لا | — |
| `ReductionReason` | `nvarchar(500)` | نعم | — |
| `RowVersion` | `timestamp` | لا | — |

- FK__TeacherWeeklyCap__5FDE205F → `core.AcademicTerm`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"TermId","parentColumn":"TermId","nullable":false}]
- FK__TeacherWeeklyCap__60D24498 → `people.EmployeeProfile`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"EmployeeId","parentColumn":"EmployeeId","nullable":false}]
- FK__TeacherWeeklyCap__61C668D1 → `academic.Subject`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"SubjectId","parentColumn":"SubjectId","nullable":false}]

## academic.TeachingAssignment

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `TeachingAssignmentId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `SchoolYearId` | `uniqueidentifier` | لا | — |
| `TermId` | `uniqueidentifier` | لا | — |
| `EmployeeId` | `uniqueidentifier` | لا | — |
| `SubjectId` | `uniqueidentifier` | لا | — |
| `ClassSectionId` | `uniqueidentifier` | لا | — |
| `Status` | `varchar(20)` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |
| `RowVersion` | `timestamp` | لا | — |
| `WeeklyPeriods` | `int` | نعم | — |

- FK_TeachingAssignment_Class → `academic.ClassSection`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"SchoolYearId","parentColumn":"SchoolYearId","nullable":false},{"childColumn":"ClassSectionId","parentColumn":"ClassSectionId","nullable":false}]
- FK_TeachingAssignment_Employee → `people.EmployeeProfile`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"EmployeeId","parentColumn":"EmployeeId","nullable":false}]
- FK_TeachingAssignment_Subject → `academic.Subject`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"SubjectId","parentColumn":"SubjectId","nullable":false}]
- FK_TeachingAssignment_Term → `core.AcademicTerm`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"SchoolYearId","parentColumn":"SchoolYearId","nullable":false},{"childColumn":"TermId","parentColumn":"TermId","nullable":false}]
- FK_TeachingAssignment_Year → `core.SchoolYear`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"SchoolYearId","parentColumn":"SchoolYearId","nullable":false}]

## academic.TimetableLesson

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `TimetableLessonId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `SchoolYearId` | `uniqueidentifier` | لا | — |
| `TermId` | `uniqueidentifier` | لا | — |
| `TeachingAssignmentId` | `uniqueidentifier` | لا | — |
| `DayOfWeek` | `tinyint` | لا | — |
| `PeriodId` | `uniqueidentifier` | لا | — |
| `RoomId` | `uniqueidentifier` | نعم | — |
| `EffectiveFrom` | `date` | لا | — |
| `EffectiveTo` | `date` | نعم | — |
| `Status` | `varchar(20)` | لا | — |

- FK_TimetableLesson_Assignment → `academic.TeachingAssignment`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"TeachingAssignmentId","parentColumn":"TeachingAssignmentId","nullable":false}]
- FK_TimetableLesson_AssignmentTerm → `academic.TeachingAssignment`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"SchoolYearId","parentColumn":"SchoolYearId","nullable":false},{"childColumn":"TermId","parentColumn":"TermId","nullable":false},{"childColumn":"TeachingAssignmentId","parentColumn":"TeachingAssignmentId","nullable":false}]
- FK_TimetableLesson_Period → `academic.PeriodDefinition`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"PeriodId","parentColumn":"PeriodId","nullable":false}]
- FK_TimetableLesson_Room → `academic.Room`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"RoomId","parentColumn":"RoomId","nullable":true}]

## academic.YearEndDecision

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `YearEndRunId` | `uniqueidentifier` | لا | نعم |
| `StudentId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `EnrollmentId` | `uniqueidentifier` | لا | — |
| `FromClassSectionId` | `uniqueidentifier` | لا | — |
| `FromGradeLevelId` | `uniqueidentifier` | لا | — |
| `Suggestion` | `varchar(20)` | لا | — |
| `Decision` | `varchar(20)` | نعم | — |
| `TargetClassSectionId` | `uniqueidentifier` | نعم | — |
| `Reason` | `nvarchar(500)` | نعم | — |
| `AveragePercent` | `decimal(5,2)` | نعم | — |
| `FailedSubjects` | `int` | نعم | — |
| `AbsencePercent` | `decimal(5,2)` | نعم | — |
| `DetailsJson` | `nvarchar(max)` | لا | — |
| `MakeupJson` | `nvarchar(max)` | نعم | — |
| `UpdatedByUserId` | `uniqueidentifier` | نعم | — |
| `UpdatedAtUtc` | `datetime2(7)` | نعم | — |

- FK_YearEndDecision_Enrollment → `people.StudentEnrollment`: [{"childColumn":"EnrollmentId","parentColumn":"EnrollmentId","nullable":false}]
- FK_YearEndDecision_Run → `academic.YearEndRun`: [{"childColumn":"YearEndRunId","parentColumn":"YearEndRunId","nullable":false}]
- FK_YearEndDecision_Student → `people.StudentProfile`: [{"childColumn":"StudentId","parentColumn":"StudentId","nullable":false}]
- FK_YearEndDecision_Target → `academic.ClassSection`: [{"childColumn":"TargetClassSectionId","parentColumn":"ClassSectionId","nullable":true}]

## academic.YearEndRun

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `YearEndRunId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `FromSchoolYearId` | `uniqueidentifier` | لا | — |
| `ToSchoolYearId` | `uniqueidentifier` | لا | — |
| `Status` | `varchar(20)` | لا | — |
| `PolicyJson` | `nvarchar(max)` | لا | — |
| `PreparedByUserId` | `uniqueidentifier` | لا | — |
| `PreparedAtUtc` | `datetime2(7)` | لا | — |
| `SubmittedByUserId` | `uniqueidentifier` | نعم | — |
| `SubmittedAtUtc` | `datetime2(7)` | نعم | — |
| `DecidedByUserId` | `uniqueidentifier` | نعم | — |
| `DecidedAtUtc` | `datetime2(7)` | نعم | — |
| `DecisionNote` | `nvarchar(1000)` | نعم | — |
| `ExecutedByUserId` | `uniqueidentifier` | نعم | — |
| `ExecutedAtUtc` | `datetime2(7)` | نعم | — |
| `RowVersion` | `timestamp` | لا | — |

- FK_YearEndRun_From → `core.SchoolYear`: [{"childColumn":"FromSchoolYearId","parentColumn":"SchoolYearId","nullable":false}]
- FK_YearEndRun_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]
- FK_YearEndRun_To → `core.SchoolYear`: [{"childColumn":"ToSchoolYearId","parentColumn":"SchoolYearId","nullable":false}]

## admissions.Application

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `ApplicationId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `ApplicationNumber` | `nvarchar(80)` | لا | — |
| `ApplicantPersonId` | `uniqueidentifier` | لا | — |
| `SchoolYearId` | `uniqueidentifier` | لا | — |
| `DesiredGradeLevelId` | `uniqueidentifier` | لا | — |
| `Status` | `varchar(25)` | لا | — |
| `SubmittedAtUtc` | `datetime2(3)` | لا | — |
| `RowVersion` | `timestamp` | لا | — |
| `GuardianPersonId` | `uniqueidentifier` | نعم | — |
| `GuardianRelationship` | `varchar(20)` | نعم | — |

- FK_Application_Grade → `academic.GradeLevel`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"DesiredGradeLevelId","parentColumn":"GradeLevelId","nullable":false}]
- FK_Application_GuardianPerson → `people.Person`: [{"childColumn":"GuardianPersonId","parentColumn":"PersonId","nullable":true}]
- FK_Application_Person → `people.Person`: [{"childColumn":"ApplicantPersonId","parentColumn":"PersonId","nullable":false}]
- FK_Application_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]
- FK_Application_Year → `core.SchoolYear`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"SchoolYearId","parentColumn":"SchoolYearId","nullable":false}]

## admissions.ApplicationDecision

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `ApplicationDecisionId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `ApplicationId` | `uniqueidentifier` | لا | — |
| `ActorUserId` | `uniqueidentifier` | لا | — |
| `Decision` | `varchar(25)` | لا | — |
| `Reason` | `nvarchar(2000)` | نعم | — |
| `OccurredAtUtc` | `datetime2(3)` | لا | — |

- FK_ApplicationDecision_Actor → `security.UserAccount`: [{"childColumn":"ActorUserId","parentColumn":"UserId","nullable":false}]
- FK_ApplicationDecision_Application → `admissions.Application`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"ApplicationId","parentColumn":"ApplicationId","nullable":false}]

## assessment.Certificate

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `CertificateId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `GradePublicationId` | `uniqueidentifier` | لا | — |
| `EnrollmentId` | `uniqueidentifier` | لا | — |
| `Serial` | `nvarchar(100)` | لا | — |
| `VerificationTokenHash` | `binary(32)` | لا | — |
| `IssuedAtUtc` | `datetime2(3)` | لا | — |
| `RevokedAtUtc` | `datetime2(3)` | نعم | — |
| `RevocationReason` | `nvarchar(1000)` | نعم | — |
| `EncryptedToken` | `nvarchar(2000)` | نعم | — |

- FK_Certificate_Grade → `assessment.PublishedGrade`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"GradePublicationId","parentColumn":"GradePublicationId","nullable":false},{"childColumn":"EnrollmentId","parentColumn":"EnrollmentId","nullable":false}]

## assessment.Exam

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `ExamId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `TeachingAssignmentId` | `uniqueidentifier` | لا | — |
| `Title` | `nvarchar(200)` | لا | — |
| `OpensAtUtc` | `datetime2(3)` | لا | — |
| `ClosesAtUtc` | `datetime2(3)` | لا | — |
| `DurationMinutes` | `smallint` | لا | — |
| `MaximumAttempts` | `smallint` | لا | — |
| `Status` | `varchar(20)` | لا | — |
| `ReviewStatus` | `varchar(20)` | لا | — |
| `ReviewCycle` | `int` | لا | — |
| `OpensOnSchoolDate` | `date` | نعم | — |
| `ResultsReleasedAtUtc` | `datetime2(3)` | نعم | — |
| `Revision` | `timestamp` | لا | — |
| `ExamKind` | `varchar(20)` | لا | — |

- FK_Exam_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]
- FK_Exam_Teaching → `academic.TeachingAssignment`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"TeachingAssignmentId","parentColumn":"TeachingAssignmentId","nullable":false}]

## assessment.ExamAttempt

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `ExamAttemptId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `ExamId` | `uniqueidentifier` | لا | — |
| `EnrollmentId` | `uniqueidentifier` | لا | — |
| `AttemptNo` | `smallint` | لا | — |
| `StartedAtUtc` | `datetime2(3)` | لا | — |
| `SubmittedAtUtc` | `datetime2(3)` | نعم | — |
| `Status` | `varchar(20)` | لا | — |
| `DeadlineAtUtc` | `datetime2(3)` | نعم | — |
| `GradedAtUtc` | `datetime2(3)` | نعم | — |
| `Revision` | `timestamp` | لا | — |

- FK_ExamAttempt_Enrollment → `people.StudentEnrollment`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"EnrollmentId","parentColumn":"EnrollmentId","nullable":false}]
- FK_ExamAttempt_Exam → `assessment.Exam`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"ExamId","parentColumn":"ExamId","nullable":false}]
- FK_ExamAttempt_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## assessment.ExamQuestion

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `ExamQuestionId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `ExamId` | `uniqueidentifier` | لا | — |
| `QuestionId` | `uniqueidentifier` | لا | — |
| `MaximumScore` | `decimal(9,4)` | لا | — |
| `SortOrder` | `smallint` | لا | — |

- FK_ExamQuestion_Exam → `assessment.Exam`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"ExamId","parentColumn":"ExamId","nullable":false}]
- FK_ExamQuestion_Question → `assessment.Question`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"QuestionId","parentColumn":"QuestionId","nullable":false}]
- FK_ExamQuestion_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## assessment.ExamResponse

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `ExamResponseId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `ExamAttemptId` | `uniqueidentifier` | لا | — |
| `ExamId` | `uniqueidentifier` | لا | — |
| `ExamQuestionId` | `uniqueidentifier` | لا | — |
| `AnswerJson` | `nvarchar(max)` | لا | — |
| `Score` | `decimal(9,4)` | نعم | — |
| `Feedback` | `nvarchar(2000)` | نعم | — |

- FK_ExamResponse_Attempt → `assessment.ExamAttempt`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"ExamAttemptId","parentColumn":"ExamAttemptId","nullable":false},{"childColumn":"ExamId","parentColumn":"ExamId","nullable":false}]
- FK_ExamResponse_Question → `assessment.ExamQuestion`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"ExamId","parentColumn":"ExamId","nullable":false},{"childColumn":"ExamQuestionId","parentColumn":"ExamQuestionId","nullable":false}]
- FK_ExamResponse_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## assessment.ExamResponseRevision

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `ExamResponseRevisionId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `ExamResponseId` | `uniqueidentifier` | لا | — |
| `Score` | `decimal(9,4)` | لا | — |
| `Feedback` | `nvarchar(2000)` | نعم | — |
| `GradedByUserId` | `uniqueidentifier` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |

- FK_ExamResponseRevision_Actor → `security.UserAccount`: [{"childColumn":"GradedByUserId","parentColumn":"UserId","nullable":false}]
- FK_ExamResponseRevision_Response → `assessment.ExamResponse`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"ExamResponseId","parentColumn":"ExamResponseId","nullable":false}]

## assessment.ExamReview

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `ExamReviewId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `ExamId` | `uniqueidentifier` | لا | — |
| `ReviewCycle` | `int` | لا | — |
| `Decision` | `varchar(20)` | لا | — |
| `Comments` | `nvarchar(3000)` | لا | — |
| `ReviewedByUserId` | `uniqueidentifier` | لا | — |
| `ReviewedAtUtc` | `datetime2(3)` | لا | — |

- FK_ExamReview_Actor → `security.UserAccount`: [{"childColumn":"ReviewedByUserId","parentColumn":"UserId","nullable":false}]
- FK_ExamReview_Exam → `assessment.Exam`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"ExamId","parentColumn":"ExamId","nullable":false}]

## assessment.Gradebook

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `GradebookId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `TeachingAssignmentId` | `uniqueidentifier` | لا | — |
| `GradingPolicyId` | `uniqueidentifier` | لا | — |
| `Status` | `varchar(20)` | لا | — |
| `Revision` | `int` | لا | — |
| `LockedAtUtc` | `datetime2(3)` | نعم | — |
| `CreatedByUserId` | `uniqueidentifier` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |
| `RowVersion` | `timestamp` | لا | — |

- FK_Gradebook_Creator → `security.UserAccount`: [{"childColumn":"CreatedByUserId","parentColumn":"UserId","nullable":false}]
- FK_Gradebook_Policy → `assessment.GradingPolicy`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"GradingPolicyId","parentColumn":"GradingPolicyId","nullable":false}]
- FK_Gradebook_Teaching → `academic.TeachingAssignment`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"TeachingAssignmentId","parentColumn":"TeachingAssignmentId","nullable":false}]

## assessment.GradebookEnrollment

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `SchoolId` | `uniqueidentifier` | لا | نعم |
| `GradebookId` | `uniqueidentifier` | لا | نعم |
| `EnrollmentId` | `uniqueidentifier` | لا | نعم |
| `StudentName` | `nvarchar(300)` | لا | — |
| `StudentCode` | `nvarchar(80)` | لا | — |

- FK_GradebookEnrollment_Book → `assessment.Gradebook`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"GradebookId","parentColumn":"GradebookId","nullable":false}]
- FK_GradebookEnrollment_Enrollment → `people.StudentEnrollment`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"EnrollmentId","parentColumn":"EnrollmentId","nullable":false}]

## assessment.GradebookWorkflowEvent

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `WorkflowEventId` | `bigint` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `GradebookId` | `uniqueidentifier` | لا | — |
| `ActorUserId` | `uniqueidentifier` | لا | — |
| `FromStatus` | `varchar(30)` | نعم | — |
| `ToStatus` | `varchar(30)` | لا | — |
| `Note` | `nvarchar(2000)` | نعم | — |
| `Revision` | `int` | لا | — |
| `OccurredAtUtc` | `datetime2(3)` | لا | — |

- FK_GradebookEvent_Actor → `security.UserAccount`: [{"childColumn":"ActorUserId","parentColumn":"UserId","nullable":false}]
- FK_GradebookEvent_Gradebook → `assessment.Gradebook`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"GradebookId","parentColumn":"GradebookId","nullable":false}]

## assessment.GradeItem

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `GradeItemId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `GradebookId` | `uniqueidentifier` | لا | — |
| `GradingComponentId` | `uniqueidentifier` | لا | — |
| `EnrollmentId` | `uniqueidentifier` | لا | — |
| `Score` | `decimal(9,4)` | نعم | — |
| `DescriptiveLevel` | `nvarchar(100)` | نعم | — |
| `Feedback` | `nvarchar(2000)` | نعم | — |
| `UpdatedByUserId` | `uniqueidentifier` | لا | — |
| `UpdatedAtUtc` | `datetime2(3)` | لا | — |
| `RowVersion` | `timestamp` | لا | — |
| `SourceExamId` | `uniqueidentifier` | نعم | — |

- FK_GradeItem_Component → `assessment.GradingComponent`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"GradingComponentId","parentColumn":"GradingComponentId","nullable":false}]
- FK_GradeItem_Enrollment → `people.StudentEnrollment`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"EnrollmentId","parentColumn":"EnrollmentId","nullable":false}]
- FK_GradeItem_Gradebook → `assessment.Gradebook`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"GradebookId","parentColumn":"GradebookId","nullable":false}]
- FK_GradeItem_Roster → `assessment.GradebookEnrollment`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"GradebookId","parentColumn":"GradebookId","nullable":false},{"childColumn":"EnrollmentId","parentColumn":"EnrollmentId","nullable":false}]
- FK_GradeItem_SourceExam → `assessment.Exam`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"SourceExamId","parentColumn":"ExamId","nullable":true}]
- FK_GradeItem_Updater → `security.UserAccount`: [{"childColumn":"UpdatedByUserId","parentColumn":"UserId","nullable":false}]

## assessment.GradeItemRevision

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `GradeItemRevisionId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `GradebookId` | `uniqueidentifier` | لا | — |
| `EnrollmentId` | `uniqueidentifier` | لا | — |
| `GradingComponentId` | `uniqueidentifier` | لا | — |
| `Score` | `decimal(9,4)` | نعم | — |
| `DescriptiveLevel` | `nvarchar(100)` | نعم | — |
| `Feedback` | `nvarchar(2000)` | نعم | — |
| `ActionCode` | `varchar(10)` | لا | — |
| `ActorUserId` | `uniqueidentifier` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |

- FK_GradeItemRevision_Actor → `security.UserAccount`: [{"childColumn":"ActorUserId","parentColumn":"UserId","nullable":false}]
- FK_GradeItemRevision_Book → `assessment.Gradebook`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"GradebookId","parentColumn":"GradebookId","nullable":false}]
- FK_GradeItemRevision_Component → `assessment.GradingComponent`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"GradingComponentId","parentColumn":"GradingComponentId","nullable":false}]
- FK_GradeItemRevision_Enrollment → `people.StudentEnrollment`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"EnrollmentId","parentColumn":"EnrollmentId","nullable":false}]

## assessment.GradePublication

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `GradePublicationId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `GradebookId` | `uniqueidentifier` | لا | — |
| `VersionNo` | `int` | لا | — |
| `SnapshotHash` | `binary(32)` | لا | — |
| `PublishedByUserId` | `uniqueidentifier` | لا | — |
| `PublishedAtUtc` | `datetime2(3)` | لا | — |
| `RevokedAtUtc` | `datetime2(3)` | نعم | — |
| `RevocationReason` | `nvarchar(1000)` | نعم | — |
| `SealedAtUtc` | `datetime2(3)` | نعم | — |

- FK_GradePublication_Gradebook → `assessment.Gradebook`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"GradebookId","parentColumn":"GradebookId","nullable":false}]
- FK_GradePublication_Publisher → `security.UserAccount`: [{"childColumn":"PublishedByUserId","parentColumn":"UserId","nullable":false}]

## assessment.GradingComponent

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `GradingComponentId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `GradingPolicyId` | `uniqueidentifier` | لا | — |
| `Code` | `nvarchar(50)` | لا | — |
| `Name` | `nvarchar(160)` | لا | — |
| `MaximumScore` | `decimal(9,4)` | نعم | — |
| `WeightPercent` | `decimal(7,4)` | نعم | — |
| `SortOrder` | `smallint` | لا | — |
| `IsRequired` | `bit` | لا | — |
| `RegistrySlot` | `varchar(20)` | نعم | — |

- FK_GradingComponent_Policy → `assessment.GradingPolicy`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"GradingPolicyId","parentColumn":"GradingPolicyId","nullable":false}]

## assessment.GradingLevel

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `SchoolId` | `uniqueidentifier` | لا | نعم |
| `GradingPolicyId` | `uniqueidentifier` | لا | نعم |
| `Name` | `nvarchar(100)` | لا | نعم |
| `SortOrder` | `smallint` | لا | — |

- FK_GradingLevel_Policy → `assessment.GradingPolicy`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"GradingPolicyId","parentColumn":"GradingPolicyId","nullable":false}]

## assessment.GradingPolicy

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `GradingPolicyId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `SchoolYearId` | `uniqueidentifier` | لا | — |
| `TermId` | `uniqueidentifier` | لا | — |
| `StageId` | `uniqueidentifier` | لا | — |
| `GradeLevelId` | `uniqueidentifier` | نعم | — |
| `SubjectId` | `uniqueidentifier` | نعم | — |
| `Code` | `nvarchar(50)` | لا | — |
| `VersionNo` | `int` | لا | — |
| `AssessmentMode` | `varchar(20)` | لا | — |
| `RoundingRule` | `varchar(20)` | لا | — |
| `Status` | `varchar(20)` | لا | — |
| `EffectiveFrom` | `date` | لا | — |
| `EffectiveTo` | `date` | نعم | — |
| `CreatedByUserId` | `uniqueidentifier` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |
| `RowVersion` | `timestamp` | لا | — |
| `Title` | `nvarchar(200)` | لا | — |
| `TotalMaximum` | `decimal(9,4)` | نعم | — |
| `ReviewStatus` | `varchar(20)` | لا | — |

- FK_GradingPolicy_Author → `security.UserAccount`: [{"childColumn":"CreatedByUserId","parentColumn":"UserId","nullable":false}]
- FK_GradingPolicy_Grade → `academic.GradeLevel`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"GradeLevelId","parentColumn":"GradeLevelId","nullable":true}]
- FK_GradingPolicy_Stage → `academic.Stage`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"StageId","parentColumn":"StageId","nullable":false}]
- FK_GradingPolicy_Subject → `academic.Subject`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"SubjectId","parentColumn":"SubjectId","nullable":true}]
- FK_GradingPolicy_Term → `core.AcademicTerm`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"SchoolYearId","parentColumn":"SchoolYearId","nullable":false},{"childColumn":"TermId","parentColumn":"TermId","nullable":false}]
- FK_GradingPolicy_Year → `core.SchoolYear`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"SchoolYearId","parentColumn":"SchoolYearId","nullable":false}]

## assessment.HomeroomGradeReview

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `HomeroomGradeReviewId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `GradebookId` | `uniqueidentifier` | لا | — |
| `SubmissionRevision` | `int` | لا | — |
| `HomeroomAssignmentId` | `uniqueidentifier` | لا | — |
| `ReviewedByUserId` | `uniqueidentifier` | لا | — |
| `Note` | `nvarchar(1000)` | لا | — |
| `ReviewedAtUtc` | `datetime2(3)` | لا | — |

- FK__HomeroomG__Homer__3F7150CD → `academic.HomeroomAssignment`: [{"childColumn":"HomeroomAssignmentId","parentColumn":"HomeroomAssignmentId","nullable":false}]
- FK__HomeroomG__Revie__40657506 → `security.UserAccount`: [{"childColumn":"ReviewedByUserId","parentColumn":"UserId","nullable":false}]
- FK_HomeroomReview_Book → `assessment.Gradebook`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"GradebookId","parentColumn":"GradebookId","nullable":false}]

## assessment.PolicyReview

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `PolicyReviewId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `GradingPolicyId` | `uniqueidentifier` | لا | — |
| `Decision` | `varchar(20)` | لا | — |
| `Note` | `nvarchar(2000)` | لا | — |
| `ActorUserId` | `uniqueidentifier` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |

- FK_PolicyReview_Actor → `security.UserAccount`: [{"childColumn":"ActorUserId","parentColumn":"UserId","nullable":false}]
- FK_PolicyReview_Policy → `assessment.GradingPolicy`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"GradingPolicyId","parentColumn":"GradingPolicyId","nullable":false}]

## assessment.PublishedGrade

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `SchoolId` | `uniqueidentifier` | لا | نعم |
| `GradePublicationId` | `uniqueidentifier` | لا | نعم |
| `EnrollmentId` | `uniqueidentifier` | لا | نعم |
| `Score` | `decimal(9,4)` | نعم | — |
| `MaximumScore` | `decimal(9,4)` | نعم | — |
| `DescriptiveResult` | `nvarchar(500)` | نعم | — |
| `DetailsJson` | `nvarchar(max)` | لا | — |

- FK_PublishedGrade_Enrollment → `people.StudentEnrollment`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"EnrollmentId","parentColumn":"EnrollmentId","nullable":false}]
- FK_PublishedGrade_Publication → `assessment.GradePublication`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"GradePublicationId","parentColumn":"GradePublicationId","nullable":false}]

## assessment.Question

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `QuestionId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `SubjectId` | `uniqueidentifier` | لا | — |
| `Code` | `nvarchar(80)` | لا | — |
| `VersionNo` | `int` | لا | — |
| `Prompt` | `nvarchar(max)` | لا | — |
| `QuestionType` | `varchar(20)` | لا | — |
| `BloomLevel` | `tinyint` | لا | — |
| `AnswerKeyJson` | `nvarchar(max)` | لا | — |
| `CreatedByUserId` | `uniqueidentifier` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |
| `Revision` | `timestamp` | لا | — |

- FK_Question_Author → `security.UserAccount`: [{"childColumn":"CreatedByUserId","parentColumn":"UserId","nullable":false}]
- FK_Question_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]
- FK_Question_Subject → `academic.Subject`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"SubjectId","parentColumn":"SubjectId","nullable":false}]

## assessment.QuestionOption

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `QuestionOptionId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `QuestionId` | `uniqueidentifier` | لا | — |
| `Code` | `nvarchar(30)` | لا | — |
| `OptionText` | `nvarchar(2000)` | لا | — |
| `SortOrder` | `smallint` | لا | — |

- FK_QuestionOption_Question → `assessment.Question`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"QuestionId","parentColumn":"QuestionId","nullable":false}]
- FK_QuestionOption_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## assessment.ReopenRequest

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `ReopenRequestId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `GradebookId` | `uniqueidentifier` | لا | — |
| `RequestedByUserId` | `uniqueidentifier` | لا | — |
| `Reason` | `nvarchar(2000)` | لا | — |
| `Status` | `varchar(20)` | لا | — |
| `DecidedByUserId` | `uniqueidentifier` | نعم | — |
| `DecisionNote` | `nvarchar(2000)` | نعم | — |
| `RequestedAtUtc` | `datetime2(3)` | لا | — |
| `DecidedAtUtc` | `datetime2(3)` | نعم | — |

- FK_ReopenRequest_Decider → `security.UserAccount`: [{"childColumn":"DecidedByUserId","parentColumn":"UserId","nullable":true}]
- FK_ReopenRequest_Gradebook → `assessment.Gradebook`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"GradebookId","parentColumn":"GradebookId","nullable":false}]
- FK_ReopenRequest_Requester → `security.UserAccount`: [{"childColumn":"RequestedByUserId","parentColumn":"UserId","nullable":false}]

## attendance.AttendanceSession

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `AttendanceSessionId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `SessionDate` | `date` | لا | — |
| `SessionType` | `varchar(20)` | لا | — |
| `ClassSectionId` | `uniqueidentifier` | نعم | — |
| `PeriodId` | `uniqueidentifier` | نعم | — |
| `TakenByUserId` | `uniqueidentifier` | لا | — |
| `Status` | `varchar(20)` | لا | — |
| `SubmittedAtUtc` | `datetime2(3)` | نعم | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |
| `RowVersion` | `timestamp` | لا | — |
| `TimetableLessonId` | `uniqueidentifier` | نعم | — |

- FK_AttendanceSession_Class → `academic.ClassSection`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"ClassSectionId","parentColumn":"ClassSectionId","nullable":true}]
- FK_AttendanceSession_Lesson → `academic.TimetableLesson`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"TimetableLessonId","parentColumn":"TimetableLessonId","nullable":true}]
- FK_AttendanceSession_Period → `academic.PeriodDefinition`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"PeriodId","parentColumn":"PeriodId","nullable":true}]
- FK_AttendanceSession_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]
- FK_AttendanceSession_Taker → `security.UserAccount`: [{"childColumn":"TakenByUserId","parentColumn":"UserId","nullable":false}]

## attendance.CoverAssignment

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `CoverAssignmentId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `LeaveRequestId` | `uniqueidentifier` | نعم | — |
| `TimetableLessonId` | `uniqueidentifier` | لا | — |
| `SubstituteEmployeeId` | `uniqueidentifier` | لا | — |
| `CoverDate` | `date` | لا | — |
| `Status` | `varchar(20)` | لا | — |
| `Reason` | `nvarchar(1000)` | نعم | — |
| `AssignedByUserId` | `uniqueidentifier` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |

- FK_Cover_Assigner → `security.UserAccount`: [{"childColumn":"AssignedByUserId","parentColumn":"UserId","nullable":false}]
- FK_Cover_Leave → `attendance.LeaveRequest`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"LeaveRequestId","parentColumn":"LeaveRequestId","nullable":true}]
- FK_Cover_Lesson → `academic.TimetableLesson`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"TimetableLessonId","parentColumn":"TimetableLessonId","nullable":false}]
- FK_Cover_Substitute → `people.EmployeeProfile`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"SubstituteEmployeeId","parentColumn":"EmployeeId","nullable":false}]

## attendance.EmployeeAttendance

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `EmployeeAttendanceId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `EmployeeId` | `uniqueidentifier` | لا | — |
| `WorkDate` | `date` | لا | — |
| `ShiftCode` | `nvarchar(40)` | لا | — |
| `StatusCode` | `varchar(20)` | لا | — |
| `ClockInAtUtc` | `datetime2(3)` | نعم | — |
| `ClockOutAtUtc` | `datetime2(3)` | نعم | — |
| `Source` | `varchar(20)` | لا | — |
| `RecordedByUserId` | `uniqueidentifier` | لا | — |
| `RowVersion` | `timestamp` | لا | — |

- FK_EmployeeAttendance_Employee → `people.EmployeeProfile`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"EmployeeId","parentColumn":"EmployeeId","nullable":false}]
- FK_EmployeeAttendance_Recorder → `security.UserAccount`: [{"childColumn":"RecordedByUserId","parentColumn":"UserId","nullable":false}]

## attendance.LeaveDecision

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `LeaveDecisionId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `LeaveRequestId` | `uniqueidentifier` | لا | — |
| `ActorUserId` | `uniqueidentifier` | لا | — |
| `Decision` | `varchar(20)` | لا | — |
| `Note` | `nvarchar(1000)` | نعم | — |
| `OccurredAtUtc` | `datetime2(3)` | لا | — |

- FK_LeaveDecision_Actor → `security.UserAccount`: [{"childColumn":"ActorUserId","parentColumn":"UserId","nullable":false}]
- FK_LeaveDecision_Request → `attendance.LeaveRequest`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"LeaveRequestId","parentColumn":"LeaveRequestId","nullable":false}]

## attendance.LeaveEntitlement

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `LeaveEntitlementId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `EmployeeId` | `uniqueidentifier` | لا | — |
| `LeaveTypeCode` | `varchar(40)` | لا | — |
| `PeriodStart` | `date` | لا | — |
| `PeriodEnd` | `date` | لا | — |
| `EntitledDays` | `decimal(7,2)` | لا | — |

- FK_LeaveEntitlement_Employee → `people.EmployeeProfile`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"EmployeeId","parentColumn":"EmployeeId","nullable":false}]
- FK_LeaveEntitlement_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## attendance.LeaveRequest

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `LeaveRequestId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `EmployeeId` | `uniqueidentifier` | لا | — |
| `LeaveTypeCode` | `varchar(40)` | لا | — |
| `StartDate` | `date` | لا | — |
| `EndDate` | `date` | لا | — |
| `Reason` | `nvarchar(2000)` | لا | — |
| `AttachmentFileObjectId` | `uniqueidentifier` | نعم | — |
| `Status` | `varchar(20)` | لا | — |
| `SubmittedAtUtc` | `datetime2(3)` | لا | — |
| `RowVersion` | `timestamp` | لا | — |
| `StartTimeLocal` | `time(0)` | نعم | — |
| `EndTimeLocal` | `time(0)` | نعم | — |
| `ReviewRoleCode` | `varchar(30)` | لا | — |

- FK_LeaveRequest_Employee → `people.EmployeeProfile`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"EmployeeId","parentColumn":"EmployeeId","nullable":false}]
- FK_LeaveRequest_File → `core.FileObject`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"AttachmentFileObjectId","parentColumn":"FileObjectId","nullable":true}]

## attendance.LeaveUsage

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `LeaveUsageId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `LeaveEntitlementId` | `uniqueidentifier` | لا | — |
| `LeaveRequestId` | `uniqueidentifier` | لا | — |
| `DaysUsed` | `decimal(7,2)` | لا | — |

- FK_LeaveUsage_Entitlement → `attendance.LeaveEntitlement`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"LeaveEntitlementId","parentColumn":"LeaveEntitlementId","nullable":false}]
- FK_LeaveUsage_Request → `attendance.LeaveRequest`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"LeaveRequestId","parentColumn":"LeaveRequestId","nullable":false}]
- FK_LeaveUsage_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## attendance.StudentAttendance

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `AttendanceSessionId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `EnrollmentId` | `uniqueidentifier` | لا | نعم |
| `StatusCode` | `varchar(20)` | لا | — |
| `Reason` | `nvarchar(500)` | نعم | — |
| `Source` | `varchar(20)` | لا | — |
| `RecordedAtUtc` | `datetime2(3)` | لا | — |
| `RecordedByUserId` | `uniqueidentifier` | لا | — |

- FK_StudentAttendance_Enrollment → `people.StudentEnrollment`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"EnrollmentId","parentColumn":"EnrollmentId","nullable":false}]
- FK_StudentAttendance_Recorder → `security.UserAccount`: [{"childColumn":"RecordedByUserId","parentColumn":"UserId","nullable":false}]
- FK_StudentAttendance_Session → `attendance.AttendanceSession`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"AttendanceSessionId","parentColumn":"AttendanceSessionId","nullable":false}]

## audit.AuditEvent

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `AuditEventId` | `bigint` | لا | نعم |
| `OrganizationId` | `uniqueidentifier` | نعم | — |
| `SchoolId` | `uniqueidentifier` | نعم | — |
| `ActorUserId` | `uniqueidentifier` | نعم | — |
| `ActionCode` | `varchar(100)` | لا | — |
| `EntityType` | `varchar(120)` | لا | — |
| `EntityId` | `nvarchar(100)` | نعم | — |
| `OccurredAtUtc` | `datetime2(3)` | لا | — |
| `CorrelationId` | `uniqueidentifier` | نعم | — |
| `Outcome` | `varchar(20)` | لا | — |
| `MetadataJson` | `nvarchar(max)` | نعم | — |

- FK_AuditEvent_Actor → `security.UserAccount`: [{"childColumn":"ActorUserId","parentColumn":"UserId","nullable":true}]
- FK_AuditEvent_Organization → `core.Organization`: [{"childColumn":"OrganizationId","parentColumn":"OrganizationId","nullable":true}]
- FK_AuditEvent_SchoolScope → `core.School`: [{"childColumn":"OrganizationId","parentColumn":"OrganizationId","nullable":true},{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":true}]

## core.AcademicTerm

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `TermId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `SchoolYearId` | `uniqueidentifier` | لا | — |
| `Code` | `nvarchar(30)` | لا | — |
| `Name` | `nvarchar(100)` | لا | — |
| `SequenceNo` | `smallint` | لا | — |
| `StartDate` | `date` | لا | — |
| `EndDate` | `date` | لا | — |
| `Status` | `varchar(20)` | لا | — |
| `RowVersion` | `timestamp` | لا | — |

- FK_AcademicTerm_Year → `core.SchoolYear`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"SchoolYearId","parentColumn":"SchoolYearId","nullable":false}]

## core.FileObject

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `FileObjectId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `StorageKey` | `nvarchar(500)` | لا | — |
| `OriginalName` | `nvarchar(255)` | لا | — |
| `ContentType` | `varchar(150)` | لا | — |
| `SizeBytes` | `bigint` | لا | — |
| `Sha256` | `binary(32)` | لا | — |
| `Classification` | `varchar(30)` | لا | — |
| `UploadedByUserId` | `uniqueidentifier` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |
| `Status` | `varchar(20)` | لا | — |

- FK_FileObject_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]
- FK_FileObject_Uploader → `security.UserAccount`: [{"childColumn":"UploadedByUserId","parentColumn":"UserId","nullable":false}]

## core.LicensePlan

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `LicensePlanId` | `uniqueidentifier` | لا | نعم |
| `Code` | `nvarchar(50)` | لا | — |
| `Name` | `nvarchar(160)` | لا | — |
| `MaximumSchools` | `int` | لا | — |
| `MaximumStudents` | `int` | لا | — |


## core.Organization

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `OrganizationId` | `uniqueidentifier` | لا | نعم |
| `Code` | `nvarchar(40)` | لا | — |
| `Name` | `nvarchar(200)` | لا | — |
| `CountryCode` | `char(2)` | لا | — |
| `Status` | `varchar(20)` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |
| `RowVersion` | `timestamp` | لا | — |


## core.OrganizationLicense

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `OrganizationLicenseId` | `uniqueidentifier` | لا | نعم |
| `OrganizationId` | `uniqueidentifier` | لا | — |
| `LicensePlanId` | `uniqueidentifier` | لا | — |
| `ValidFrom` | `date` | لا | — |
| `ValidTo` | `date` | لا | — |
| `Status` | `varchar(20)` | لا | — |

- FK_OrganizationLicense_Organization → `core.Organization`: [{"childColumn":"OrganizationId","parentColumn":"OrganizationId","nullable":false}]
- FK_OrganizationLicense_Plan → `core.LicensePlan`: [{"childColumn":"LicensePlanId","parentColumn":"LicensePlanId","nullable":false}]

## core.SchemaMigration

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `Version` | `int` | لا | نعم |
| `FileName` | `nvarchar(180)` | لا | — |
| `FileHash` | `binary(32)` | لا | — |
| `AppliedAtUtc` | `datetime2(3)` | لا | — |
| `ApplicationMode` | `varchar(12)` | لا | — |


## core.School

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `SchoolId` | `uniqueidentifier` | لا | نعم |
| `OrganizationId` | `uniqueidentifier` | لا | — |
| `Code` | `nvarchar(40)` | لا | — |
| `Name` | `nvarchar(200)` | لا | — |
| `TimeZoneId` | `nvarchar(100)` | لا | — |
| `DefaultCulture` | `nvarchar(20)` | لا | — |
| `Status` | `varchar(20)` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |
| `RowVersion` | `timestamp` | لا | — |

- FK_School_Organization → `core.Organization`: [{"childColumn":"OrganizationId","parentColumn":"OrganizationId","nullable":false}]

## core.SchoolYear

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `SchoolYearId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `Code` | `nvarchar(20)` | لا | — |
| `Name` | `nvarchar(100)` | لا | — |
| `StartDate` | `date` | لا | — |
| `EndDate` | `date` | لا | — |
| `Status` | `varchar(20)` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |
| `RowVersion` | `timestamp` | لا | — |

- FK_SchoolYear_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## dbo.sysdiagrams

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `name` | `sysname` | لا | — |
| `principal_id` | `int` | لا | — |
| `diagram_id` | `int` | لا | نعم |
| `version` | `int` | نعم | — |
| `definition` | `varbinary(max)` | نعم | — |


## finance.ApprovalRequest

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `ApprovalRequestId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `ChargeId` | `uniqueidentifier` | لا | — |
| `PaymentId` | `uniqueidentifier` | نعم | — |
| `RequestType` | `varchar(24)` | لا | — |
| `Amount` | `decimal(19,4)` | لا | — |
| `Reason` | `nvarchar(1000)` | لا | — |
| `RequestedByUserId` | `uniqueidentifier` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |
| `Status` | `varchar(20)` | لا | — |
| `DecidedByUserId` | `uniqueidentifier` | نعم | — |
| `DecidedAtUtc` | `datetime2(3)` | نعم | — |
| `DecisionNote` | `nvarchar(1000)` | نعم | — |
| `RowVersion` | `timestamp` | لا | — |

- FK_FinanceApproval_Charge → `finance.Charge`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"ChargeId","parentColumn":"ChargeId","nullable":false}]
- FK_FinanceApproval_Checker → `security.UserAccount`: [{"childColumn":"DecidedByUserId","parentColumn":"UserId","nullable":true}]
- FK_FinanceApproval_Maker → `security.UserAccount`: [{"childColumn":"RequestedByUserId","parentColumn":"UserId","nullable":false}]
- FK_FinanceApproval_Payment → `finance.Payment`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"PaymentId","parentColumn":"PaymentId","nullable":true}]

## finance.Charge

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `ChargeId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `StudentFeeAccountId` | `uniqueidentifier` | لا | — |
| `FeeItemId` | `uniqueidentifier` | لا | — |
| `Amount` | `decimal(19,4)` | لا | — |
| `CurrencyCode` | `char(3)` | لا | — |
| `DueDate` | `date` | لا | — |
| `Description` | `nvarchar(500)` | نعم | — |
| `Status` | `varchar(20)` | لا | — |
| `CreatedByUserId` | `uniqueidentifier` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |
| `RowVersion` | `timestamp` | لا | — |

- FK_Charge_Account → `finance.StudentFeeAccount`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"StudentFeeAccountId","parentColumn":"StudentFeeAccountId","nullable":false}]
- FK_Charge_AccountCurrency → `finance.StudentFeeAccount`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"StudentFeeAccountId","parentColumn":"StudentFeeAccountId","nullable":false},{"childColumn":"CurrencyCode","parentColumn":"CurrencyCode","nullable":false}]
- FK_Charge_Creator → `security.UserAccount`: [{"childColumn":"CreatedByUserId","parentColumn":"UserId","nullable":false}]
- FK_Charge_FeeItem → `finance.FeeItem`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"FeeItemId","parentColumn":"FeeItemId","nullable":false}]

## finance.ChargeAdjustment

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `ChargeAdjustmentId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `ChargeId` | `uniqueidentifier` | لا | — |
| `AdjustmentType` | `varchar(20)` | لا | — |
| `Amount` | `decimal(19,4)` | لا | — |
| `Reason` | `nvarchar(1000)` | لا | — |
| `ApprovedByUserId` | `uniqueidentifier` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |

- FK_ChargeAdjustment_Approver → `security.UserAccount`: [{"childColumn":"ApprovedByUserId","parentColumn":"UserId","nullable":false}]
- FK_ChargeAdjustment_Charge → `finance.Charge`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"ChargeId","parentColumn":"ChargeId","nullable":false}]

## finance.CommandResult

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `SchoolId` | `uniqueidentifier` | لا | نعم |
| `RequestId` | `uniqueidentifier` | لا | نعم |
| `ActorUserId` | `uniqueidentifier` | لا | — |
| `Operation` | `varchar(40)` | لا | — |
| `PayloadHash` | `binary(32)` | لا | — |
| `ResultId` | `uniqueidentifier` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |

- FK_FinanceCommand_Actor → `security.UserAccount`: [{"childColumn":"ActorUserId","parentColumn":"UserId","nullable":false}]
- FK_FinanceCommand_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## finance.FeeItem

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `FeeItemId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `Code` | `nvarchar(40)` | لا | — |
| `Name` | `nvarchar(160)` | لا | — |
| `Description` | `nvarchar(500)` | نعم | — |
| `Status` | `varchar(20)` | لا | — |

- FK_FeeItem_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## finance.Installment

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `InstallmentId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `ChargeId` | `uniqueidentifier` | لا | — |
| `SequenceNo` | `smallint` | لا | — |
| `DueDate` | `date` | لا | — |
| `Amount` | `decimal(19,4)` | لا | — |
| `Status` | `varchar(20)` | لا | — |

- FK_Installment_Charge → `finance.Charge`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"ChargeId","parentColumn":"ChargeId","nullable":false}]

## finance.Payment

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `PaymentId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `PaymentAttemptId` | `uniqueidentifier` | لا | — |
| `Amount` | `decimal(19,4)` | لا | — |
| `CurrencyCode` | `char(3)` | لا | — |
| `ProviderReference` | `nvarchar(200)` | نعم | — |
| `SettledAtUtc` | `datetime2(3)` | لا | — |
| `Status` | `varchar(20)` | لا | — |

- FK_Payment_Attempt → `finance.PaymentAttempt`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"PaymentAttemptId","parentColumn":"PaymentAttemptId","nullable":false}]

## finance.PaymentAttempt

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `PaymentAttemptId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `InstallmentId` | `uniqueidentifier` | لا | — |
| `ProviderCode` | `varchar(60)` | لا | — |
| `IdempotencyKey` | `nvarchar(150)` | لا | — |
| `Amount` | `decimal(19,4)` | لا | — |
| `CurrencyCode` | `char(3)` | لا | — |
| `Status` | `varchar(20)` | لا | — |
| `ProviderReference` | `nvarchar(200)` | نعم | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |
| `CompletedAtUtc` | `datetime2(3)` | نعم | — |
| `RowVersion` | `timestamp` | لا | — |

- FK_PaymentAttempt_Installment → `finance.Installment`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"InstallmentId","parentColumn":"InstallmentId","nullable":false}]

## finance.PaymentReversal

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `PaymentReversalId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `PaymentId` | `uniqueidentifier` | لا | — |
| `Amount` | `decimal(19,4)` | لا | — |
| `Reason` | `nvarchar(1000)` | لا | — |
| `ExternalReference` | `nvarchar(200)` | نعم | — |
| `ApprovedByUserId` | `uniqueidentifier` | لا | — |
| `ReversedAtUtc` | `datetime2(3)` | لا | — |

- FK_PaymentReversal_Approver → `security.UserAccount`: [{"childColumn":"ApprovedByUserId","parentColumn":"UserId","nullable":false}]
- FK_PaymentReversal_Payment → `finance.Payment`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"PaymentId","parentColumn":"PaymentId","nullable":false}]

## finance.Receipt

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `ReceiptId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `PaymentId` | `uniqueidentifier` | لا | — |
| `Serial` | `nvarchar(100)` | لا | — |
| `VerificationTokenHash` | `binary(32)` | لا | — |
| `IssuedAtUtc` | `datetime2(3)` | لا | — |
| `VoidedAtUtc` | `datetime2(3)` | نعم | — |
| `VoidReason` | `nvarchar(1000)` | نعم | — |
| `EncryptedToken` | `nvarchar(2000)` | نعم | — |

- FK_Receipt_Payment → `finance.Payment`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"PaymentId","parentColumn":"PaymentId","nullable":false}]

## finance.SiblingDiscountFeeItem

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `SchoolId` | `uniqueidentifier` | لا | نعم |
| `FeeItemId` | `uniqueidentifier` | لا | نعم |

- FK_SiblingDiscountFeeItem_Item → `finance.FeeItem`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"FeeItemId","parentColumn":"FeeItemId","nullable":false}]
- FK_SiblingDiscountFeeItem_Policy → `finance.SiblingDiscountPolicy`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## finance.SiblingDiscountPolicy

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `SchoolId` | `uniqueidentifier` | لا | نعم |
| `IsEnabled` | `bit` | لا | — |
| `DiscountPercent` | `decimal(5,2)` | لا | — |
| `StartsFromChild` | `tinyint` | لا | — |
| `SiblingOrder` | `varchar(20)` | لا | — |
| `UpdatedByUserId` | `uniqueidentifier` | لا | — |
| `UpdatedAtUtc` | `datetime2(3)` | لا | — |
| `RowVersion` | `timestamp` | لا | — |

- FK_SiblingDiscountPolicy_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]
- FK_SiblingDiscountPolicy_User → `security.UserAccount`: [{"childColumn":"UpdatedByUserId","parentColumn":"UserId","nullable":false}]

## finance.StudentFeeAccount

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `StudentFeeAccountId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `StudentId` | `uniqueidentifier` | لا | — |
| `SchoolYearId` | `uniqueidentifier` | لا | — |
| `CurrencyCode` | `char(3)` | لا | — |
| `Status` | `varchar(20)` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |
| `RowVersion` | `timestamp` | لا | — |

- FK_FeeAccount_Student → `people.StudentProfile`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"StudentId","parentColumn":"StudentId","nullable":false}]
- FK_FeeAccount_Year → `core.SchoolYear`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"SchoolYearId","parentColumn":"SchoolYearId","nullable":false}]

## health.ClinicEncounter

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `ClinicEncounterId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `StudentId` | `uniqueidentifier` | لا | — |
| `ClinicianUserId` | `uniqueidentifier` | لا | — |
| `OccurredAtUtc` | `datetime2(3)` | لا | — |
| `Symptoms` | `nvarchar(2000)` | نعم | — |
| `Assessment` | `nvarchar(2000)` | نعم | — |
| `ActionTaken` | `nvarchar(2000)` | نعم | — |
| `RestrictedFlag` | `bit` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |

- FK_ClinicEncounter_Clinician → `security.UserAccount`: [{"childColumn":"ClinicianUserId","parentColumn":"UserId","nullable":false}]
- FK_ClinicEncounter_Student → `people.StudentProfile`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"StudentId","parentColumn":"StudentId","nullable":false}]

## health.StudentMedicalProfile

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `StudentMedicalProfileId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `StudentId` | `uniqueidentifier` | لا | — |
| `Allergies` | `nvarchar(2000)` | نعم | — |
| `ChronicConditions` | `nvarchar(2000)` | نعم | — |
| `EmergencyPlan` | `nvarchar(3000)` | نعم | — |
| `EmergencyContact` | `nvarchar(300)` | لا | — |
| `UpdatedByUserId` | `uniqueidentifier` | لا | — |
| `UpdatedAtUtc` | `datetime2(3)` | لا | — |

- FK_StudentMedicalProfile_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]
- FK_StudentMedicalProfile_Student → `people.StudentProfile`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"StudentId","parentColumn":"StudentId","nullable":false}]
- FK_StudentMedicalProfile_Updater → `security.UserAccount`: [{"childColumn":"UpdatedByUserId","parentColumn":"UserId","nullable":false}]

## hr.EmployeeSalaryComponent

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `EmployeeSalaryComponentId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `EmployeeId` | `uniqueidentifier` | لا | — |
| `SalaryComponentId` | `uniqueidentifier` | لا | — |
| `EffectiveFrom` | `date` | لا | — |
| `EffectiveTo` | `date` | نعم | — |
| `Amount` | `decimal(19,4)` | لا | — |
| `CurrencyCode` | `char(3)` | لا | — |

- FK_EmployeeSalaryComponent_Component → `hr.SalaryComponent`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"SalaryComponentId","parentColumn":"SalaryComponentId","nullable":false}]
- FK_EmployeeSalaryComponent_Employee → `people.EmployeeProfile`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"EmployeeId","parentColumn":"EmployeeId","nullable":false}]
- FK_EmployeeSalaryComponent_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## hr.EmploymentContract

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `EmploymentContractId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `EmployeeId` | `uniqueidentifier` | لا | — |
| `ContractNumber` | `nvarchar(80)` | لا | — |
| `ContractType` | `varchar(30)` | لا | — |
| `StartDate` | `date` | لا | — |
| `EndDate` | `date` | نعم | — |
| `Status` | `varchar(20)` | لا | — |
| `DocumentFileObjectId` | `uniqueidentifier` | نعم | — |
| `RowVersion` | `timestamp` | لا | — |

- FK_EmploymentContract_Employee → `people.EmployeeProfile`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"EmployeeId","parentColumn":"EmployeeId","nullable":false}]
- FK_EmploymentContract_File → `core.FileObject`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"DocumentFileObjectId","parentColumn":"FileObjectId","nullable":true}]

## hr.PayrollRun

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `PayrollRunId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `PeriodStart` | `date` | لا | — |
| `PeriodEnd` | `date` | لا | — |
| `RunNo` | `smallint` | لا | — |
| `CurrencyCode` | `char(3)` | لا | — |
| `Status` | `varchar(20)` | لا | — |
| `ApprovedByUserId` | `uniqueidentifier` | نعم | — |
| `ApprovedAtUtc` | `datetime2(3)` | نعم | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |
| `RowVersion` | `timestamp` | لا | — |

- FK_PayrollRun_Approver → `security.UserAccount`: [{"childColumn":"ApprovedByUserId","parentColumn":"UserId","nullable":true}]
- FK_PayrollRun_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## hr.PayrollRunLine

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `PayrollRunLineId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `PayrollRunId` | `uniqueidentifier` | لا | — |
| `EmployeeId` | `uniqueidentifier` | لا | — |
| `GrossAmount` | `decimal(19,4)` | لا | — |
| `DeductionAmount` | `decimal(19,4)` | لا | — |
| `NetAmount` | `decimal(19,4)` | لا | — |
| `CurrencyCode` | `char(3)` | لا | — |
| `BreakdownJson` | `nvarchar(max)` | لا | — |

- FK_PayrollLine_Employee → `people.EmployeeProfile`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"EmployeeId","parentColumn":"EmployeeId","nullable":false}]
- FK_PayrollLine_Run → `hr.PayrollRun`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"PayrollRunId","parentColumn":"PayrollRunId","nullable":false}]

## hr.SalaryComponent

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `SalaryComponentId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `Code` | `nvarchar(50)` | لا | — |
| `Name` | `nvarchar(160)` | لا | — |
| `ComponentType` | `varchar(20)` | لا | — |

- FK_SalaryComponent_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## learning.Assignment

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `AssignmentId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `TeachingAssignmentId` | `uniqueidentifier` | لا | — |
| `Title` | `nvarchar(200)` | لا | — |
| `Instructions` | `nvarchar(max)` | نعم | — |
| `DueAtLocal` | `datetime2(0)` | لا | — |
| `MaximumScore` | `decimal(9,4)` | لا | — |
| `Status` | `varchar(20)` | لا | — |
| `CreatedByUserId` | `uniqueidentifier` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |
| `RowVersion` | `timestamp` | لا | — |
| `DueAtUtc` | `datetime2(3)` | لا | — |
| `PublishedOnSchoolDate` | `date` | نعم | — |
| `AllowLate` | `bit` | لا | — |

- FK_Assignment_Creator → `security.UserAccount`: [{"childColumn":"CreatedByUserId","parentColumn":"UserId","nullable":false}]
- FK_Assignment_Teaching → `academic.TeachingAssignment`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"TeachingAssignmentId","parentColumn":"TeachingAssignmentId","nullable":false}]

## learning.AssignmentFile

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `AssignmentId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `FileObjectId` | `uniqueidentifier` | لا | نعم |
| `SortOrder` | `smallint` | لا | — |

- FK_AssignmentFile_Assignment → `learning.Assignment`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"AssignmentId","parentColumn":"AssignmentId","nullable":false}]
- FK_AssignmentFile_File → `core.FileObject`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"FileObjectId","parentColumn":"FileObjectId","nullable":false}]

## learning.Circular

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `CircularId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `Title` | `nvarchar(200)` | لا | — |
| `Body` | `nvarchar(max)` | لا | — |
| `VersionNo` | `int` | لا | — |
| `Status` | `varchar(20)` | لا | — |
| `CreatedByUserId` | `uniqueidentifier` | لا | — |
| `PublishedAtUtc` | `datetime2(3)` | نعم | — |
| `ExpiresOn` | `date` | نعم | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |
| `RowVersion` | `timestamp` | لا | — |
| `EventKind` | `varchar(20)` | لا | — |
| `EventStartsAtUtc` | `datetime2(3)` | نعم | — |
| `EventEndsAtUtc` | `datetime2(3)` | نعم | — |
| `EventLocation` | `nvarchar(250)` | نعم | — |

- FK_Circular_Creator → `security.UserAccount`: [{"childColumn":"CreatedByUserId","parentColumn":"UserId","nullable":false}]
- FK_Circular_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## learning.CircularAcknowledgement

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `SchoolId` | `uniqueidentifier` | لا | نعم |
| `CircularId` | `uniqueidentifier` | لا | نعم |
| `UserId` | `uniqueidentifier` | لا | نعم |
| `AcknowledgedAtUtc` | `datetime2(3)` | لا | — |

- FK_CircularAck_Circular → `learning.Circular`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"CircularId","parentColumn":"CircularId","nullable":false}]
- FK_CircularAck_User → `security.UserAccount`: [{"childColumn":"UserId","parentColumn":"UserId","nullable":false}]

## learning.CircularAudience

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `CircularAudienceId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `CircularId` | `uniqueidentifier` | لا | — |
| `AudienceType` | `varchar(20)` | لا | — |
| `GradeLevelId` | `uniqueidentifier` | نعم | — |
| `ClassSectionId` | `uniqueidentifier` | نعم | — |
| `RoleId` | `smallint` | نعم | — |

- FK_CircularAudience_Circular → `learning.Circular`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"CircularId","parentColumn":"CircularId","nullable":false}]
- FK_CircularAudience_Class → `academic.ClassSection`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"ClassSectionId","parentColumn":"ClassSectionId","nullable":true}]
- FK_CircularAudience_Grade → `academic.GradeLevel`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"GradeLevelId","parentColumn":"GradeLevelId","nullable":true}]
- FK_CircularAudience_Role → `security.Role`: [{"childColumn":"RoleId","parentColumn":"RoleId","nullable":true}]

## learning.Conversation

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `ConversationId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `Subject` | `nvarchar(200)` | لا | — |
| `CreatedByUserId` | `uniqueidentifier` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |

- FK_Conversation_Author → `security.UserAccount`: [{"childColumn":"CreatedByUserId","parentColumn":"UserId","nullable":false}]
- FK_Conversation_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## learning.ConversationMember

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `ConversationMemberId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `ConversationId` | `uniqueidentifier` | لا | — |
| `UserId` | `uniqueidentifier` | لا | — |
| `JoinedAtUtc` | `datetime2(3)` | لا | — |
| `LeftAtUtc` | `datetime2(3)` | نعم | — |

- FK_ConversationMember_Conversation → `learning.Conversation`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"ConversationId","parentColumn":"ConversationId","nullable":false}]
- FK_ConversationMember_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]
- FK_ConversationMember_User → `security.UserAccount`: [{"childColumn":"UserId","parentColumn":"UserId","nullable":false}]

## learning.Message

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `MessageId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `ConversationId` | `uniqueidentifier` | لا | — |
| `SenderUserId` | `uniqueidentifier` | لا | — |
| `Body` | `nvarchar(max)` | لا | — |
| `SentAtUtc` | `datetime2(3)` | لا | — |
| `AttachmentFileObjectId` | `uniqueidentifier` | نعم | — |

- FK_Message_File → `core.FileObject`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"AttachmentFileObjectId","parentColumn":"FileObjectId","nullable":true}]
- FK_Message_Member → `learning.ConversationMember`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"ConversationId","parentColumn":"ConversationId","nullable":false},{"childColumn":"SenderUserId","parentColumn":"UserId","nullable":false}]
- FK_Message_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## learning.Notification

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `NotificationId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `RecipientUserId` | `uniqueidentifier` | لا | — |
| `Title` | `nvarchar(200)` | لا | — |
| `Body` | `nvarchar(2000)` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |
| `ReadAtUtc` | `datetime2(3)` | نعم | — |

- FK_Notification_Recipient → `security.UserAccount`: [{"childColumn":"RecipientUserId","parentColumn":"UserId","nullable":false}]
- FK_Notification_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## learning.Plan

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `PlanId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `TeachingAssignmentId` | `uniqueidentifier` | لا | — |
| `PlanType` | `varchar(20)` | لا | — |
| `Title` | `nvarchar(200)` | لا | — |
| `Status` | `varchar(20)` | لا | — |
| `CurrentVersionNo` | `int` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |
| `RowVersion` | `timestamp` | لا | — |

- FK_Plan_Assignment → `academic.TeachingAssignment`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"TeachingAssignmentId","parentColumn":"TeachingAssignmentId","nullable":false}]

## learning.PlanProgress

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `SchoolId` | `uniqueidentifier` | لا | نعم |
| `PlanId` | `uniqueidentifier` | لا | نعم |
| `CompletedUnits` | `int` | لا | — |
| `TotalUnits` | `int` | لا | — |
| `Note` | `nvarchar(1000)` | لا | — |
| `RecordedByUserId` | `uniqueidentifier` | لا | — |
| `RecordedAtUtc` | `datetime2(3)` | لا | — |
| `RowVersion` | `timestamp` | لا | — |

- FK_PlanProgress_Actor → `security.UserAccount`: [{"childColumn":"RecordedByUserId","parentColumn":"UserId","nullable":false}]
- FK_PlanProgress_Plan → `learning.Plan`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"PlanId","parentColumn":"PlanId","nullable":false}]

## learning.PlanReview

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `PlanReviewId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `PlanVersionId` | `uniqueidentifier` | لا | — |
| `ReviewerUserId` | `uniqueidentifier` | لا | — |
| `Decision` | `varchar(20)` | لا | — |
| `Comments` | `nvarchar(3000)` | نعم | — |
| `ReviewedAtUtc` | `datetime2(3)` | لا | — |

- FK_PlanReview_Reviewer → `security.UserAccount`: [{"childColumn":"ReviewerUserId","parentColumn":"UserId","nullable":false}]
- FK_PlanReview_Version → `learning.PlanVersion`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"PlanVersionId","parentColumn":"PlanVersionId","nullable":false}]

## learning.PlanVersion

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `PlanVersionId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `PlanId` | `uniqueidentifier` | لا | — |
| `VersionNo` | `int` | لا | — |
| `PayloadJson` | `nvarchar(max)` | لا | — |
| `ContentHash` | `binary(32)` | لا | — |
| `CreatedByUserId` | `uniqueidentifier` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |

- FK_PlanVersion_Author → `security.UserAccount`: [{"childColumn":"CreatedByUserId","parentColumn":"UserId","nullable":false}]
- FK_PlanVersion_Plan → `learning.Plan`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"PlanId","parentColumn":"PlanId","nullable":false}]

## learning.Resource

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `ResourceId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `SubjectId` | `uniqueidentifier` | نعم | — |
| `Title` | `nvarchar(200)` | لا | — |
| `Description` | `nvarchar(2000)` | نعم | — |
| `ResourceType` | `varchar(30)` | لا | — |
| `Visibility` | `varchar(20)` | لا | — |
| `Status` | `varchar(20)` | لا | — |
| `CreatedByUserId` | `uniqueidentifier` | لا | — |
| `PublishedAtUtc` | `datetime2(3)` | نعم | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |
| `TargetStageId` | `uniqueidentifier` | نعم | — |
| `TargetGradeLevelId` | `uniqueidentifier` | نعم | — |
| `TargetClassSectionId` | `uniqueidentifier` | نعم | — |
| `TargetTeachingAssignmentId` | `uniqueidentifier` | نعم | — |
| `ExternalUrl` | `nvarchar(2048)` | نعم | — |
| `Revision` | `timestamp` | لا | — |

- FK_Resource_Creator → `security.UserAccount`: [{"childColumn":"CreatedByUserId","parentColumn":"UserId","nullable":false}]
- FK_Resource_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]
- FK_Resource_Subject → `academic.Subject`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"SubjectId","parentColumn":"SubjectId","nullable":true}]
- FK_Resource_TargetAssignment → `academic.TeachingAssignment`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"TargetTeachingAssignmentId","parentColumn":"TeachingAssignmentId","nullable":true}]
- FK_Resource_TargetClass → `academic.ClassSection`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"TargetClassSectionId","parentColumn":"ClassSectionId","nullable":true}]
- FK_Resource_TargetGrade → `academic.GradeLevel`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"TargetGradeLevelId","parentColumn":"GradeLevelId","nullable":true}]
- FK_Resource_TargetStage → `academic.Stage`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"TargetStageId","parentColumn":"StageId","nullable":true}]

## learning.ResourceFile

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `SchoolId` | `uniqueidentifier` | لا | نعم |
| `ResourceId` | `uniqueidentifier` | لا | نعم |
| `FileObjectId` | `uniqueidentifier` | لا | نعم |
| `SortOrder` | `smallint` | لا | — |

- FK_ResourceFile_File → `core.FileObject`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"FileObjectId","parentColumn":"FileObjectId","nullable":false}]
- FK_ResourceFile_Resource → `learning.Resource`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"ResourceId","parentColumn":"ResourceId","nullable":false}]

## learning.Rubric

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `RubricId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `Code` | `nvarchar(50)` | لا | — |
| `VersionNo` | `int` | لا | — |
| `Title` | `nvarchar(200)` | لا | — |
| `Status` | `varchar(20)` | لا | — |

- FK_Rubric_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## learning.RubricCriterion

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `RubricCriterionId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `RubricId` | `uniqueidentifier` | لا | — |
| `Code` | `nvarchar(50)` | لا | — |
| `Description` | `nvarchar(1000)` | لا | — |
| `MaximumScore` | `decimal(9,4)` | لا | — |
| `SortOrder` | `smallint` | لا | — |

- FK_RubricCriterion_Rubric → `learning.Rubric`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"RubricId","parentColumn":"RubricId","nullable":false}]
- FK_RubricCriterion_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## learning.Submission

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `SubmissionId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `AssignmentId` | `uniqueidentifier` | لا | — |
| `EnrollmentId` | `uniqueidentifier` | لا | — |
| `CurrentRevisionNo` | `int` | لا | — |
| `Status` | `varchar(20)` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |
| `RowVersion` | `timestamp` | لا | — |

- FK_Submission_Assignment → `learning.Assignment`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"AssignmentId","parentColumn":"AssignmentId","nullable":false}]
- FK_Submission_Enrollment → `people.StudentEnrollment`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"EnrollmentId","parentColumn":"EnrollmentId","nullable":false}]

## learning.SubmissionReview

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `SubmissionReviewId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `SubmissionRevisionId` | `uniqueidentifier` | لا | — |
| `Decision` | `varchar(12)` | لا | — |
| `Score` | `decimal(9,4)` | نعم | — |
| `Feedback` | `nvarchar(3000)` | نعم | — |
| `ReviewedByUserId` | `uniqueidentifier` | لا | — |
| `ReviewedAtUtc` | `datetime2(3)` | لا | — |
| `ReleasedAtUtc` | `datetime2(3)` | نعم | — |

- FK_SubmissionReview_Actor → `security.UserAccount`: [{"childColumn":"ReviewedByUserId","parentColumn":"UserId","nullable":false}]
- FK_SubmissionReview_Revision → `learning.SubmissionRevision`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"SubmissionRevisionId","parentColumn":"SubmissionRevisionId","nullable":false}]

## learning.SubmissionRevision

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `SubmissionRevisionId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `SubmissionId` | `uniqueidentifier` | لا | — |
| `RevisionNo` | `int` | لا | — |
| `TextAnswer` | `nvarchar(max)` | نعم | — |
| `AttachmentFileObjectId` | `uniqueidentifier` | نعم | — |
| `SubmittedAtUtc` | `datetime2(3)` | نعم | — |
| `Score` | `decimal(9,4)` | نعم | — |
| `Feedback` | `nvarchar(3000)` | نعم | — |
| `ReviewedByUserId` | `uniqueidentifier` | نعم | — |
| `ReviewedAtUtc` | `datetime2(3)` | نعم | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |

- FK_SubmissionRevision_File → `core.FileObject`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"AttachmentFileObjectId","parentColumn":"FileObjectId","nullable":true}]
- FK_SubmissionRevision_Reviewer → `security.UserAccount`: [{"childColumn":"ReviewedByUserId","parentColumn":"UserId","nullable":true}]
- FK_SubmissionRevision_Submission → `learning.Submission`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"SubmissionId","parentColumn":"SubmissionId","nullable":false}]

## learning.SubmissionRevisionFile

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `SchoolId` | `uniqueidentifier` | لا | نعم |
| `SubmissionRevisionId` | `uniqueidentifier` | لا | نعم |
| `FileObjectId` | `uniqueidentifier` | لا | نعم |

- FK_SubmissionRevisionFile_File → `core.FileObject`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"FileObjectId","parentColumn":"FileObjectId","nullable":false}]
- FK_SubmissionRevisionFile_Revision → `learning.SubmissionRevision`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"SubmissionRevisionId","parentColumn":"SubmissionRevisionId","nullable":false}]

## learning.SupervisoryVisit

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `SupervisoryVisitId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `RubricId` | `uniqueidentifier` | لا | — |
| `EmployeeId` | `uniqueidentifier` | لا | — |
| `SupervisorUserId` | `uniqueidentifier` | لا | — |
| `ScheduledAtUtc` | `datetime2(3)` | لا | — |
| `CompletedAtUtc` | `datetime2(3)` | نعم | — |
| `Status` | `varchar(20)` | لا | — |
| `Recommendations` | `nvarchar(3000)` | نعم | — |
| `SupersedesVisitId` | `uniqueidentifier` | نعم | — |
| `RowVersion` | `timestamp` | لا | — |
| `DurationMinutes` | `int` | لا | — |

- FK_SupervisoryVisit_Employee → `people.EmployeeProfile`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"EmployeeId","parentColumn":"EmployeeId","nullable":false}]
- FK_SupervisoryVisit_Rubric → `learning.Rubric`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"RubricId","parentColumn":"RubricId","nullable":false}]
- FK_SupervisoryVisit_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]
- FK_SupervisoryVisit_Supervisor → `security.UserAccount`: [{"childColumn":"SupervisorUserId","parentColumn":"UserId","nullable":false}]
- FK_Visit_Supersedes → `learning.SupervisoryVisit`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"SupersedesVisitId","parentColumn":"SupervisoryVisitId","nullable":true}]

## learning.TeacherVisitReceipt

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `SchoolId` | `uniqueidentifier` | لا | نعم |
| `SupervisoryVisitId` | `uniqueidentifier` | لا | نعم |
| `UserId` | `uniqueidentifier` | لا | نعم |
| `ViewedAtUtc` | `datetime2(3)` | لا | — |

- FK__TeacherVi__UserI__4FA7B896 → `security.UserAccount`: [{"childColumn":"UserId","parentColumn":"UserId","nullable":false}]
- FK_TeacherVisitReceipt_Visit → `learning.SupervisoryVisit`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"SupervisoryVisitId","parentColumn":"SupervisoryVisitId","nullable":false}]

## learning.VisitRating

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `VisitRatingId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `SupervisoryVisitId` | `uniqueidentifier` | لا | — |
| `RubricId` | `uniqueidentifier` | لا | — |
| `RubricCriterionId` | `uniqueidentifier` | لا | — |
| `Score` | `decimal(9,4)` | لا | — |
| `Comment` | `nvarchar(2000)` | نعم | — |

- FK_VisitRating_Criterion → `learning.RubricCriterion`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"RubricId","parentColumn":"RubricId","nullable":false},{"childColumn":"RubricCriterionId","parentColumn":"RubricCriterionId","nullable":false}]
- FK_VisitRating_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]
- FK_VisitRating_Visit → `learning.SupervisoryVisit`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"SupervisoryVisitId","parentColumn":"SupervisoryVisitId","nullable":false},{"childColumn":"RubricId","parentColumn":"RubricId","nullable":false}]

## operations.Appointment

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `AppointmentId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `OfficeHourSlotId` | `uniqueidentifier` | لا | — |
| `GuardianId` | `uniqueidentifier` | لا | — |
| `StudentId` | `uniqueidentifier` | لا | — |
| `Reason` | `nvarchar(1000)` | لا | — |
| `Status` | `varchar(20)` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |
| `DecisionNote` | `nvarchar(1000)` | نعم | — |
| `Revision` | `timestamp` | لا | — |

- FK_Appointment_Guardian → `people.GuardianProfile`: [{"childColumn":"GuardianId","parentColumn":"GuardianId","nullable":false}]
- FK_Appointment_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]
- FK_Appointment_Slot → `operations.OfficeHourSlot`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"OfficeHourSlotId","parentColumn":"OfficeHourSlotId","nullable":false}]
- FK_Appointment_Student → `people.StudentProfile`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"StudentId","parentColumn":"StudentId","nullable":false}]

## operations.BehaviorCategory

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `BehaviorCategoryId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `Code` | `nvarchar(50)` | لا | — |
| `Name` | `nvarchar(160)` | لا | — |
| `DefaultPoints` | `smallint` | لا | — |
| `Status` | `varchar(20)` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |

- FK_BehaviorCategory_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## operations.BehaviorEntry

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `BehaviorEntryId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `StudentId` | `uniqueidentifier` | لا | — |
| `BehaviorCategoryId` | `uniqueidentifier` | لا | — |
| `Points` | `smallint` | لا | — |
| `Note` | `nvarchar(2000)` | لا | — |
| `RecordedByUserId` | `uniqueidentifier` | لا | — |
| `OccurredAtUtc` | `datetime2(3)` | لا | — |
| `ReversesBehaviorEntryId` | `uniqueidentifier` | نعم | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |

- FK_BehaviorEntry_Author → `security.UserAccount`: [{"childColumn":"RecordedByUserId","parentColumn":"UserId","nullable":false}]
- FK_BehaviorEntry_Category → `operations.BehaviorCategory`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"BehaviorCategoryId","parentColumn":"BehaviorCategoryId","nullable":false}]
- FK_BehaviorEntry_Reversal → `operations.BehaviorEntry`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"ReversesBehaviorEntryId","parentColumn":"BehaviorEntryId","nullable":true}]
- FK_BehaviorEntry_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]
- FK_BehaviorEntry_Student → `people.StudentProfile`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"StudentId","parentColumn":"StudentId","nullable":false}]

## operations.ExportJob

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `ExportJobId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `EntityType` | `varchar(80)` | لا | — |
| `FormatCode` | `varchar(30)` | لا | — |
| `FileObjectId` | `uniqueidentifier` | نعم | — |
| `RequestedByUserId` | `uniqueidentifier` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |
| `Status` | `varchar(20)` | لا | — |

- FK_ExportJob_File → `core.FileObject`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"FileObjectId","parentColumn":"FileObjectId","nullable":true}]
- FK_ExportJob_Requester → `security.UserAccount`: [{"childColumn":"RequestedByUserId","parentColumn":"UserId","nullable":false}]
- FK_ExportJob_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## operations.ImportJob

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `ImportJobId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `SourceSystem` | `nvarchar(60)` | لا | — |
| `EntityType` | `nvarchar(80)` | لا | — |
| `FileName` | `nvarchar(255)` | لا | — |
| `FileHash` | `binary(32)` | لا | — |
| `Status` | `varchar(32)` | لا | — |
| `TotalRows` | `int` | لا | — |
| `ImportedRows` | `int` | لا | — |
| `RejectedRows` | `int` | لا | — |
| `CreatedByUserId` | `uniqueidentifier` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |
| `CompletedAtUtc` | `datetime2(3)` | نعم | — |
| `RowVersion` | `timestamp` | لا | — |

- FK_ImportJob_Creator → `security.UserAccount`: [{"childColumn":"CreatedByUserId","parentColumn":"UserId","nullable":false}]
- FK_ImportJob_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## operations.ImportRowError

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `ImportRowErrorId` | `bigint` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `ImportJobId` | `uniqueidentifier` | لا | — |
| `RowNumber` | `int` | لا | — |
| `FieldName` | `nvarchar(120)` | نعم | — |
| `ErrorCode` | `varchar(100)` | لا | — |
| `SafeMessage` | `nvarchar(1000)` | لا | — |
| `RawValueHash` | `binary(32)` | نعم | — |

- FK_ImportRowError_Job → `operations.ImportJob`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"ImportJobId","parentColumn":"ImportJobId","nullable":false}]

## operations.Incident

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `IncidentId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `OccurredAtUtc` | `datetime2(3)` | لا | — |
| `CategoryCode` | `varchar(50)` | لا | — |
| `Severity` | `varchar(20)` | لا | — |
| `Summary` | `nvarchar(2000)` | لا | — |
| `FollowUp` | `nvarchar(3000)` | نعم | — |
| `Confidentiality` | `varchar(20)` | لا | — |
| `Status` | `varchar(20)` | لا | — |
| `ReportedByUserId` | `uniqueidentifier` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |
| `RowVersion` | `timestamp` | لا | — |

- FK_Incident_Reporter → `security.UserAccount`: [{"childColumn":"ReportedByUserId","parentColumn":"UserId","nullable":false}]
- FK_Incident_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## operations.IncidentParty

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `IncidentId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | نعم |
| `PersonId` | `uniqueidentifier` | لا | نعم |
| `PartyRole` | `varchar(30)` | لا | نعم |
| `Notes` | `nvarchar(1000)` | نعم | — |

- FK_IncidentParty_Incident → `operations.Incident`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"IncidentId","parentColumn":"IncidentId","nullable":false}]
- FK_IncidentParty_Person → `people.Person`: [{"childColumn":"PersonId","parentColumn":"PersonId","nullable":false}]

## operations.OfficeHourSlot

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `OfficeHourSlotId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `EmployeeId` | `uniqueidentifier` | لا | — |
| `StartsAtUtc` | `datetime2(3)` | لا | — |
| `EndsAtUtc` | `datetime2(3)` | لا | — |
| `Status` | `varchar(20)` | لا | — |

- FK_OfficeHourSlot_Employee → `people.EmployeeProfile`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"EmployeeId","parentColumn":"EmployeeId","nullable":false}]
- FK_OfficeHourSlot_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## operations.PrincipalVideoMeeting

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `MeetingId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `ParentUserId` | `uniqueidentifier` | لا | — |
| `PrincipalUserId` | `uniqueidentifier` | لا | — |
| `Subject` | `nvarchar(200)` | لا | — |
| `Reason` | `nvarchar(1000)` | لا | — |
| `Status` | `varchar(20)` | لا | — |
| `StartsAtUtc` | `datetime2(3)` | نعم | — |
| `EndsAtUtc` | `datetime2(3)` | نعم | — |
| `DecisionNote` | `nvarchar(1000)` | نعم | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |
| `Revision` | `timestamp` | لا | — |
| `ZoomJoinUrl` | `nvarchar(2000)` | نعم | — |

- FK__Principal__Paren__6C43F744 → `security.UserAccount`: [{"childColumn":"ParentUserId","parentColumn":"UserId","nullable":false}]
- FK__Principal__Princ__6D381B7D → `security.UserAccount`: [{"childColumn":"PrincipalUserId","parentColumn":"UserId","nullable":false}]
- FK__Principal__Schoo__6B4FD30B → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## operations.VisitorLog

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `VisitorLogId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `VisitorName` | `nvarchar(200)` | لا | — |
| `Purpose` | `nvarchar(1000)` | لا | — |
| `HostEmployeeId` | `uniqueidentifier` | لا | — |
| `ArrivedAtUtc` | `datetime2(3)` | لا | — |
| `DepartedAtUtc` | `datetime2(3)` | نعم | — |
| `RecordedByUserId` | `uniqueidentifier` | لا | — |

- FK_VisitorLog_Host → `people.EmployeeProfile`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"HostEmployeeId","parentColumn":"EmployeeId","nullable":false}]
- FK_VisitorLog_Recorder → `security.UserAccount`: [{"childColumn":"RecordedByUserId","parentColumn":"UserId","nullable":false}]
- FK_VisitorLog_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## people.EmployeeProfile

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `EmployeeId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `PersonId` | `uniqueidentifier` | لا | — |
| `EmployeeNumber` | `nvarchar(50)` | لا | — |
| `EmploymentStatus` | `varchar(20)` | لا | — |
| `HireDate` | `date` | نعم | — |
| `TerminationDate` | `date` | نعم | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |
| `RowVersion` | `timestamp` | لا | — |
| `Specialization` | `nvarchar(160)` | نعم | — |

- FK_Employee_Person → `people.Person`: [{"childColumn":"PersonId","parentColumn":"PersonId","nullable":false}]
- FK_Employee_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## people.GuardianProfile

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `GuardianId` | `uniqueidentifier` | لا | نعم |
| `PersonId` | `uniqueidentifier` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |

- FK_Guardian_Person → `people.Person`: [{"childColumn":"PersonId","parentColumn":"PersonId","nullable":false}]

## people.Person

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `PersonId` | `uniqueidentifier` | لا | نعم |
| `GivenName` | `nvarchar(100)` | لا | — |
| `MiddleName` | `nvarchar(100)` | نعم | — |
| `FamilyName` | `nvarchar(100)` | لا | — |
| `PreferredName` | `nvarchar(150)` | نعم | — |
| `DateOfBirth` | `date` | نعم | — |
| `PrimaryEmail` | `nvarchar(254)` | نعم | — |
| `PrimaryPhone` | `nvarchar(40)` | نعم | — |
| `PreferredCulture` | `nvarchar(20)` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |
| `RowVersion` | `timestamp` | لا | — |


## people.StudentEnrollment

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `EnrollmentId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `StudentId` | `uniqueidentifier` | لا | — |
| `SchoolYearId` | `uniqueidentifier` | لا | — |
| `ClassSectionId` | `uniqueidentifier` | لا | — |
| `StartDate` | `date` | لا | — |
| `EndDate` | `date` | نعم | — |
| `Status` | `varchar(20)` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |
| `RowVersion` | `timestamp` | لا | — |

- FK_Enrollment_Class → `academic.ClassSection`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"SchoolYearId","parentColumn":"SchoolYearId","nullable":false},{"childColumn":"ClassSectionId","parentColumn":"ClassSectionId","nullable":false}]
- FK_Enrollment_Student → `people.StudentProfile`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"StudentId","parentColumn":"StudentId","nullable":false}]
- FK_Enrollment_Year → `core.SchoolYear`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"SchoolYearId","parentColumn":"SchoolYearId","nullable":false}]

## people.StudentExternalIdentifier

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `SchoolId` | `uniqueidentifier` | لا | نعم |
| `SourceSystem` | `nvarchar(60)` | لا | نعم |
| `ExternalId` | `nvarchar(120)` | لا | نعم |
| `StudentId` | `uniqueidentifier` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |

- FK_StudentExternal_Student → `people.StudentProfile`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"StudentId","parentColumn":"StudentId","nullable":false}]

## people.StudentGuardian

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `StudentGuardianId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `StudentId` | `uniqueidentifier` | لا | — |
| `GuardianId` | `uniqueidentifier` | لا | — |
| `RelationshipCode` | `nvarchar(40)` | لا | — |
| `IsPrimaryContact` | `bit` | لا | — |
| `CanViewAttendance` | `bit` | لا | — |
| `CanViewGrades` | `bit` | لا | — |
| `CanViewFinance` | `bit` | لا | — |
| `ValidFrom` | `date` | لا | — |
| `ValidTo` | `date` | نعم | — |
| `Status` | `varchar(20)` | لا | — |

- FK_StudentGuardian_Guardian → `people.GuardianProfile`: [{"childColumn":"GuardianId","parentColumn":"GuardianId","nullable":false}]
- FK_StudentGuardian_Student → `people.StudentProfile`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"StudentId","parentColumn":"StudentId","nullable":false}]

## people.StudentProfile

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `StudentId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `PersonId` | `uniqueidentifier` | لا | — |
| `StudentNumber` | `nvarchar(50)` | لا | — |
| `Status` | `varchar(20)` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |
| `RowVersion` | `timestamp` | لا | — |

- FK_Student_Person → `people.Person`: [{"childColumn":"PersonId","parentColumn":"PersonId","nullable":false}]
- FK_Student_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## security.Department

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `Code` | `varchar(30)` | لا | نعم |
| `Name` | `nvarchar(120)` | لا | — |
| `SortOrder` | `tinyint` | لا | — |


## security.DepartmentPermission

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `DepartmentCode` | `varchar(30)` | لا | نعم |
| `PermissionId` | `int` | لا | نعم |

- FK_DepartmentPermission_Department → `security.Department`: [{"childColumn":"DepartmentCode","parentColumn":"Code","nullable":false}]
- FK_DepartmentPermission_Permission → `security.Permission`: [{"childColumn":"PermissionId","parentColumn":"PermissionId","nullable":false}]

## security.PasswordHelpRequest

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `PasswordHelpRequestId` | `uniqueidentifier` | لا | نعم |
| `UserId` | `uniqueidentifier` | لا | — |
| `RequestedAtUtc` | `datetime2(3)` | لا | — |
| `Status` | `varchar(12)` | لا | — |
| `ClosedByUserId` | `uniqueidentifier` | نعم | — |
| `ClosedAtUtc` | `datetime2(3)` | نعم | — |

- FK_PasswordHelpRequest_ClosedBy → `security.UserAccount`: [{"childColumn":"ClosedByUserId","parentColumn":"UserId","nullable":true}]
- FK_PasswordHelpRequest_User → `security.UserAccount`: [{"childColumn":"UserId","parentColumn":"UserId","nullable":false}]

## security.Permission

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `PermissionId` | `int` | لا | نعم |
| `Code` | `varchar(120)` | لا | — |
| `Description` | `nvarchar(300)` | لا | — |


## security.Role

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `RoleId` | `smallint` | لا | نعم |
| `Code` | `varchar(60)` | لا | — |
| `Name` | `nvarchar(120)` | لا | — |
| `IsSystemRole` | `bit` | لا | — |


## security.RolePermission

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `RoleId` | `smallint` | لا | نعم |
| `PermissionId` | `int` | لا | نعم |

- FK_RolePermission_Permission → `security.Permission`: [{"childColumn":"PermissionId","parentColumn":"PermissionId","nullable":false}]
- FK_RolePermission_Role → `security.Role`: [{"childColumn":"RoleId","parentColumn":"RoleId","nullable":false}]

## security.RolePermissionScope

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `UserRoleId` | `uniqueidentifier` | لا | نعم |
| `PermissionId` | `int` | لا | نعم |
| `Effect` | `varchar(8)` | لا | — |
| `Reason` | `nvarchar(500)` | لا | — |
| `ValidFrom` | `datetime2(3)` | لا | نعم |
| `ValidTo` | `datetime2(3)` | نعم | — |
| `GrantedByUserId` | `uniqueidentifier` | لا | — |

- FK_RolePermissionScope_Grantor → `security.UserAccount`: [{"childColumn":"GrantedByUserId","parentColumn":"UserId","nullable":false}]
- FK_RolePermissionScope_Permission → `security.Permission`: [{"childColumn":"PermissionId","parentColumn":"PermissionId","nullable":false}]
- FK_RolePermissionScope_UserRole → `security.UserRole`: [{"childColumn":"UserRoleId","parentColumn":"UserRoleId","nullable":false}]

## security.SchoolMembership

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `MembershipId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `UserId` | `uniqueidentifier` | لا | — |
| `MemberType` | `varchar(30)` | لا | — |
| `Status` | `varchar(20)` | لا | — |
| `ValidFrom` | `date` | لا | — |
| `ValidTo` | `date` | نعم | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |
| `RowVersion` | `timestamp` | لا | — |

- FK_SchoolMembership_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]
- FK_SchoolMembership_User → `security.UserAccount`: [{"childColumn":"UserId","parentColumn":"UserId","nullable":false}]

## security.UserAccount

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `UserId` | `uniqueidentifier` | لا | نعم |
| `PersonId` | `uniqueidentifier` | نعم | — |
| `Username` | `nvarchar(120)` | لا | — |
| `NormalizedUsername` | `nvarchar(120)` | لا | — |
| `CredentialHash` | `nvarchar(500)` | نعم | — |
| `CredentialScheme` | `nvarchar(80)` | نعم | — |
| `Status` | `varchar(20)` | لا | — |
| `FailedSignInCount` | `int` | لا | — |
| `LockedUntilUtc` | `datetime2(3)` | نعم | — |
| `LastSignInAtUtc` | `datetime2(3)` | نعم | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |
| `RowVersion` | `timestamp` | لا | — |
| `MustChangePassword` | `bit` | لا | — |
| `PasswordChangedAtUtc` | `datetime2(3)` | نعم | — |

- FK_UserAccount_Person → `people.Person`: [{"childColumn":"PersonId","parentColumn":"PersonId","nullable":true}]

## security.UserRole

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `UserRoleId` | `uniqueidentifier` | لا | نعم |
| `UserId` | `uniqueidentifier` | لا | — |
| `RoleId` | `smallint` | لا | — |
| `OrganizationId` | `uniqueidentifier` | نعم | — |
| `SchoolId` | `uniqueidentifier` | نعم | — |
| `ValidFrom` | `datetime2(3)` | لا | — |
| `ValidTo` | `datetime2(3)` | نعم | — |
| `Status` | `varchar(20)` | لا | — |
| `GrantedByUserId` | `uniqueidentifier` | نعم | — |

- FK_UserRole_GrantedBy → `security.UserAccount`: [{"childColumn":"GrantedByUserId","parentColumn":"UserId","nullable":true}]
- FK_UserRole_Organization → `core.Organization`: [{"childColumn":"OrganizationId","parentColumn":"OrganizationId","nullable":true}]
- FK_UserRole_Role → `security.Role`: [{"childColumn":"RoleId","parentColumn":"RoleId","nullable":false}]
- FK_UserRole_School → `core.School`: [{"childColumn":"OrganizationId","parentColumn":"OrganizationId","nullable":true},{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":true}]
- FK_UserRole_User → `security.UserAccount`: [{"childColumn":"UserId","parentColumn":"UserId","nullable":false}]

## security.UserRoleDepartment

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `UserRoleId` | `uniqueidentifier` | لا | نعم |
| `DepartmentCode` | `varchar(30)` | لا | نعم |
| `GrantedByUserId` | `uniqueidentifier` | نعم | — |
| `GrantedAtUtc` | `datetime2(3)` | لا | — |

- FK_UserRoleDepartment_Department → `security.Department`: [{"childColumn":"DepartmentCode","parentColumn":"Code","nullable":false}]
- FK_UserRoleDepartment_Grantor → `security.UserAccount`: [{"childColumn":"GrantedByUserId","parentColumn":"UserId","nullable":true}]
- FK_UserRoleDepartment_UserRole → `security.UserRole`: [{"childColumn":"UserRoleId","parentColumn":"UserRoleId","nullable":false}]

## transport.RideNotice

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `RideNoticeId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `TransportEnrollmentId` | `uniqueidentifier` | لا | — |
| `NoticeDate` | `date` | لا | — |
| `Direction` | `varchar(20)` | لا | — |
| `Reason` | `nvarchar(500)` | نعم | — |
| `Status` | `varchar(20)` | لا | — |
| `CreatedByUserId` | `uniqueidentifier` | لا | — |
| `CreatedAtUtc` | `datetime2(3)` | لا | — |
| `CancelledAtUtc` | `datetime2(3)` | نعم | — |

- FK_RideNotice_Enrollment → `transport.TransportEnrollment`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"TransportEnrollmentId","parentColumn":"TransportEnrollmentId","nullable":false}]
- FK_RideNotice_User → `security.UserAccount`: [{"childColumn":"CreatedByUserId","parentColumn":"UserId","nullable":false}]

## transport.Route

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `RouteId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `Code` | `nvarchar(40)` | لا | — |
| `Name` | `nvarchar(160)` | لا | — |
| `Status` | `varchar(20)` | لا | — |

- FK_Route_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## transport.RouteRun

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `RouteRunId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `RouteId` | `uniqueidentifier` | لا | — |
| `VehicleId` | `uniqueidentifier` | لا | — |
| `DriverEmployeeId` | `uniqueidentifier` | لا | — |
| `RunDate` | `date` | لا | — |
| `Direction` | `varchar(20)` | لا | — |
| `Status` | `varchar(20)` | لا | — |
| `StartedAtUtc` | `datetime2(3)` | نعم | — |
| `CompletedAtUtc` | `datetime2(3)` | نعم | — |

- FK_RouteRun_Driver → `people.EmployeeProfile`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"DriverEmployeeId","parentColumn":"EmployeeId","nullable":false}]
- FK_RouteRun_Route → `transport.Route`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"RouteId","parentColumn":"RouteId","nullable":false}]
- FK_RouteRun_Vehicle → `transport.Vehicle`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"VehicleId","parentColumn":"VehicleId","nullable":false}]

## transport.RouteStop

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `RouteStopId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `RouteId` | `uniqueidentifier` | لا | — |
| `SequenceNo` | `smallint` | لا | — |
| `Name` | `nvarchar(160)` | لا | — |
| `Latitude` | `decimal(9,6)` | نعم | — |
| `Longitude` | `decimal(9,6)` | نعم | — |
| `PlannedArrival` | `time(0)` | نعم | — |

- FK_RouteStop_Route → `transport.Route`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"RouteId","parentColumn":"RouteId","nullable":false}]

## transport.RunChaperone

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `RunChaperoneId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `RouteRunId` | `uniqueidentifier` | لا | — |
| `EmployeeId` | `uniqueidentifier` | لا | — |

- FK_RunChaperone_Employee → `people.EmployeeProfile`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"EmployeeId","parentColumn":"EmployeeId","nullable":false}]
- FK_RunChaperone_Run → `transport.RouteRun`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"RouteRunId","parentColumn":"RouteRunId","nullable":false}]
- FK_RunChaperone_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## transport.StudentRide

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `StudentRideId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `RouteRunId` | `uniqueidentifier` | لا | — |
| `TransportEnrollmentId` | `uniqueidentifier` | لا | — |
| `BoardedAtUtc` | `datetime2(3)` | نعم | — |
| `AlightedAtUtc` | `datetime2(3)` | نعم | — |
| `RecordedByUserId` | `uniqueidentifier` | لا | — |

- FK_StudentRide_Enrollment → `transport.TransportEnrollment`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"TransportEnrollmentId","parentColumn":"TransportEnrollmentId","nullable":false}]
- FK_StudentRide_Recorder → `security.UserAccount`: [{"childColumn":"RecordedByUserId","parentColumn":"UserId","nullable":false}]
- FK_StudentRide_Run → `transport.RouteRun`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"RouteRunId","parentColumn":"RouteRunId","nullable":false}]
- FK_StudentRide_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## transport.TransportEnrollment

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `TransportEnrollmentId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `StudentEnrollmentId` | `uniqueidentifier` | لا | — |
| `RouteId` | `uniqueidentifier` | لا | — |
| `PickupRouteStopId` | `uniqueidentifier` | لا | — |
| `DropoffRouteStopId` | `uniqueidentifier` | لا | — |
| `ValidFrom` | `date` | لا | — |
| `ValidTo` | `date` | نعم | — |
| `Status` | `varchar(20)` | لا | — |

- FK_TransportEnrollment_Dropoff → `transport.RouteStop`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"RouteId","parentColumn":"RouteId","nullable":false},{"childColumn":"DropoffRouteStopId","parentColumn":"RouteStopId","nullable":false}]
- FK_TransportEnrollment_Pickup → `transport.RouteStop`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"RouteId","parentColumn":"RouteId","nullable":false},{"childColumn":"PickupRouteStopId","parentColumn":"RouteStopId","nullable":false}]
- FK_TransportEnrollment_Route → `transport.Route`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"RouteId","parentColumn":"RouteId","nullable":false}]
- FK_TransportEnrollment_Student → `people.StudentEnrollment`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"StudentEnrollmentId","parentColumn":"EnrollmentId","nullable":false}]

## transport.Vehicle

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `VehicleId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `RegistrationNo` | `nvarchar(50)` | لا | — |
| `Capacity` | `smallint` | لا | — |
| `Status` | `varchar(20)` | لا | — |

- FK_Vehicle_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]

## transport.VehicleDocument

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `VehicleDocumentId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `VehicleId` | `uniqueidentifier` | لا | — |
| `DocumentType` | `varchar(50)` | لا | — |
| `FileObjectId` | `uniqueidentifier` | لا | — |
| `ExpiresOn` | `date` | لا | — |

- FK_VehicleDocument_File → `core.FileObject`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"FileObjectId","parentColumn":"FileObjectId","nullable":false}]
- FK_VehicleDocument_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]
- FK_VehicleDocument_Vehicle → `transport.Vehicle`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"VehicleId","parentColumn":"VehicleId","nullable":false}]

## transport.VehicleMaintenance

| العمود | النوع | NULL | PK |
|---|---|---|---|
| `VehicleMaintenanceId` | `uniqueidentifier` | لا | نعم |
| `SchoolId` | `uniqueidentifier` | لا | — |
| `VehicleId` | `uniqueidentifier` | لا | — |
| `ServiceDate` | `date` | لا | — |
| `Description` | `nvarchar(2000)` | لا | — |
| `Cost` | `decimal(19,4)` | لا | — |
| `CurrencyCode` | `char(3)` | لا | — |
| `OdometerKm` | `int` | نعم | — |

- FK_VehicleMaintenance_School → `core.School`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false}]
- FK_VehicleMaintenance_Vehicle → `transport.Vehicle`: [{"childColumn":"SchoolId","parentColumn":"SchoolId","nullable":false},{"childColumn":"VehicleId","parentColumn":"VehicleId","nullable":false}]

