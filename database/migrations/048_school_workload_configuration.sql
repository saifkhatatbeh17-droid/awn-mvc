SET XACT_ABORT ON;
BEGIN TRANSACTION;
CREATE UNIQUE INDEX UX_AcademicTerm_WorkloadScope ON core.AcademicTerm(SchoolId,TermId);
CREATE TABLE academic.SubjectWeeklyRequirement(
 SchoolId uniqueidentifier NOT NULL, TermId uniqueidentifier NOT NULL,
 GradeLevelId uniqueidentifier NOT NULL, SubjectId uniqueidentifier NOT NULL,
 WeeklyPeriods int NOT NULL CHECK(WeeklyPeriods BETWEEN 1 AND 50),
 RowVersion rowversion NOT NULL,
 PRIMARY KEY(SchoolId,TermId,GradeLevelId,SubjectId),
 FOREIGN KEY(SchoolId,TermId) REFERENCES core.AcademicTerm(SchoolId,TermId),
 FOREIGN KEY(SchoolId,GradeLevelId) REFERENCES academic.GradeLevel(SchoolId,GradeLevelId),
 FOREIGN KEY(SchoolId,SubjectId) REFERENCES academic.Subject(SchoolId,SubjectId)
);
CREATE TABLE academic.TeacherWeeklyCapacity(
 SchoolId uniqueidentifier NOT NULL, TermId uniqueidentifier NOT NULL, EmployeeId uniqueidentifier NOT NULL,
 SubjectId uniqueidentifier NOT NULL, BasePeriods int NOT NULL CHECK(BasePeriods BETWEEN 1 AND 50),
 ReductionPeriods int NOT NULL CHECK(ReductionPeriods>=0),
 ReductionReason nvarchar(500) NULL, RowVersion rowversion NOT NULL,
 CHECK(ReductionPeriods<=BasePeriods),
 CHECK(ReductionPeriods=0 OR (ReductionReason IS NOT NULL AND LEN(LTRIM(RTRIM(ReductionReason)))>0)),
 PRIMARY KEY(SchoolId,TermId,EmployeeId),
 FOREIGN KEY(SchoolId,TermId) REFERENCES core.AcademicTerm(SchoolId,TermId),
 FOREIGN KEY(SchoolId,EmployeeId) REFERENCES people.EmployeeProfile(SchoolId,EmployeeId),
 FOREIGN KEY(SchoolId,SubjectId) REFERENCES academic.Subject(SchoolId,SubjectId)
);
COMMIT;
