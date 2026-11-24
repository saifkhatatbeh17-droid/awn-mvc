SET XACT_ABORT ON;
SET NOCOUNT ON;
GO
-- Daily writes, part one: attendance. Saving one register re-checked every attendance mark of the school, under locks held to the end of the
-- transaction (migration 008). A school of 32 sections writes about 5,000 marks a day; after three months
-- (340,000 marks) one register took three seconds, and teachers saving at the same time waited for each other.
-- The rule is unchanged (a mark belongs to an enrolment of the register's section, inside the enrolment's
-- dates); it is now checked for the marks and registers the write touched.
CREATE OR ALTER TRIGGER attendance.TR_StudentAttendance_DomainIntegrity ON attendance.StudentAttendance AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM inserted i
   JOIN attendance.StudentAttendance x WITH (UPDLOCK,HOLDLOCK) ON x.AttendanceSessionId=i.AttendanceSessionId AND x.EnrollmentId=i.EnrollmentId
   JOIN attendance.AttendanceSession s WITH (UPDLOCK,HOLDLOCK) ON s.AttendanceSessionId=x.AttendanceSessionId
   JOIN people.StudentEnrollment e WITH (UPDLOCK,HOLDLOCK) ON e.EnrollmentId=x.EnrollmentId
   WHERE s.SessionType='employee_shift' OR (s.ClassSectionId IS NOT NULL AND s.ClassSectionId<>e.ClassSectionId) OR s.SessionDate<e.StartDate OR s.SessionDate>COALESCE(e.EndDate,CONVERT(date,'99991231')))
  THROW 51506, 'AttendanceEnrollment: operation violates the invariant.',1;
END;
GO
CREATE OR ALTER TRIGGER attendance.TR_AttendanceSession_DomainIntegrity ON attendance.AttendanceSession AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM inserted i
   JOIN attendance.StudentAttendance x WITH (UPDLOCK,HOLDLOCK) ON x.AttendanceSessionId=i.AttendanceSessionId
   JOIN attendance.AttendanceSession s WITH (UPDLOCK,HOLDLOCK) ON s.AttendanceSessionId=x.AttendanceSessionId
   JOIN people.StudentEnrollment e WITH (UPDLOCK,HOLDLOCK) ON e.EnrollmentId=x.EnrollmentId
   WHERE s.SessionType='employee_shift' OR (s.ClassSectionId IS NOT NULL AND s.ClassSectionId<>e.ClassSectionId) OR s.SessionDate<e.StartDate OR s.SessionDate>COALESCE(e.EndDate,CONVERT(date,'99991231')))
  THROW 51506, 'AttendanceEnrollment: operation violates the invariant.',1;
END;
GO
-- An enrolment write (a new student, a transfer, an admission) re-checked every grade, submission and attendance
-- mark of the school. The rules are unchanged; they are now checked for the enrolments the write touched.
CREATE INDEX IX_Submission_Enrollment ON learning.Submission(SchoolId,EnrollmentId) INCLUDE(AssignmentId);
GO
CREATE OR ALTER TRIGGER people.TR_StudentEnrollment_DomainIntegrity ON people.StudentEnrollment AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 DECLARE @enrollments table(SchoolId uniqueidentifier NOT NULL, EnrollmentId uniqueidentifier NOT NULL, PRIMARY KEY(SchoolId,EnrollmentId));
 INSERT @enrollments SELECT SchoolId,EnrollmentId FROM inserted;
 IF EXISTS(SELECT 1 FROM @enrollments k JOIN assessment.GradeItem x WITH (UPDLOCK,HOLDLOCK) ON x.SchoolId=k.SchoolId AND x.EnrollmentId=k.EnrollmentId
   JOIN assessment.Gradebook b WITH (UPDLOCK,HOLDLOCK) ON b.GradebookId=x.GradebookId JOIN academic.TeachingAssignment a WITH (UPDLOCK,HOLDLOCK) ON a.TeachingAssignmentId=b.TeachingAssignmentId
   JOIN people.StudentEnrollment e WITH (UPDLOCK,HOLDLOCK) ON e.EnrollmentId=x.EnrollmentId
   WHERE a.ClassSectionId<>e.ClassSectionId OR a.SchoolYearId<>e.SchoolYearId) THROW 51502, 'GradeEnrollment: operation violates the invariant.',1;
 IF EXISTS(SELECT 1 FROM @enrollments k JOIN learning.Submission x WITH (UPDLOCK,HOLDLOCK) ON x.SchoolId=k.SchoolId AND x.EnrollmentId=k.EnrollmentId
   JOIN learning.Assignment w WITH (UPDLOCK,HOLDLOCK) ON w.AssignmentId=x.AssignmentId JOIN academic.TeachingAssignment a WITH (UPDLOCK,HOLDLOCK) ON a.TeachingAssignmentId=w.TeachingAssignmentId
   JOIN people.StudentEnrollment e WITH (UPDLOCK,HOLDLOCK) ON e.EnrollmentId=x.EnrollmentId
   WHERE a.ClassSectionId<>e.ClassSectionId OR a.SchoolYearId<>e.SchoolYearId) THROW 51504, 'SubmissionEnrollment: operation violates the invariant.',1;
 IF EXISTS(SELECT 1 FROM @enrollments k JOIN attendance.StudentAttendance x WITH (UPDLOCK,HOLDLOCK) ON x.SchoolId=k.SchoolId AND x.EnrollmentId=k.EnrollmentId
   JOIN attendance.AttendanceSession s WITH (UPDLOCK,HOLDLOCK) ON s.AttendanceSessionId=x.AttendanceSessionId JOIN people.StudentEnrollment e WITH (UPDLOCK,HOLDLOCK) ON e.EnrollmentId=x.EnrollmentId
   WHERE s.SessionType='employee_shift' OR (s.ClassSectionId IS NOT NULL AND s.ClassSectionId<>e.ClassSectionId) OR s.SessionDate<e.StartDate OR s.SessionDate>COALESCE(e.EndDate,CONVERT(date,'99991231'))) THROW 51506, 'AttendanceEnrollment: operation violates the invariant.',1;
 IF EXISTS(SELECT 1 FROM @enrollments k JOIN people.StudentEnrollment x WITH (UPDLOCK,HOLDLOCK) ON x.EnrollmentId=k.EnrollmentId JOIN core.SchoolYear y WITH (UPDLOCK,HOLDLOCK) ON y.SchoolYearId=x.SchoolYearId
   WHERE x.StartDate<y.StartDate OR x.StartDate>y.EndDate OR (x.EndDate IS NOT NULL AND x.EndDate>y.EndDate)) THROW 51507, 'EnrollmentDates: operation violates the invariant.',1;
END;
GO
-- The other rows written every school day: grade cells, homework submissions and their marks, quiz attempts and
-- bus rides. Each trigger re-checked every row of its table in the school; now the rows the write touched.
CREATE OR ALTER TRIGGER assessment.TR_GradeItem_DomainIntegrity ON assessment.GradeItem AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM inserted i JOIN assessment.GradeItem x WITH (UPDLOCK,HOLDLOCK) ON x.GradeItemId=i.GradeItemId JOIN assessment.GradingComponent c WITH (UPDLOCK,HOLDLOCK) ON c.GradingComponentId=x.GradingComponentId AND c.SchoolId=x.SchoolId
   WHERE x.Score IS NOT NULL AND (c.MaximumScore IS NULL OR x.Score>c.MaximumScore)) THROW 51500, 'GradeScore: operation violates the invariant.',1;
 IF EXISTS(SELECT 1 FROM inserted i JOIN assessment.GradeItem x WITH (UPDLOCK,HOLDLOCK) ON x.GradeItemId=i.GradeItemId JOIN assessment.GradingComponent c WITH (UPDLOCK,HOLDLOCK) ON c.GradingComponentId=x.GradingComponentId
   JOIN assessment.Gradebook b WITH (UPDLOCK,HOLDLOCK) ON b.GradebookId=x.GradebookId WHERE c.GradingPolicyId<>b.GradingPolicyId) THROW 51501, 'GradePolicy: operation violates the invariant.',1;
 IF EXISTS(SELECT 1 FROM inserted i JOIN assessment.GradeItem x WITH (UPDLOCK,HOLDLOCK) ON x.GradeItemId=i.GradeItemId JOIN assessment.Gradebook b WITH (UPDLOCK,HOLDLOCK) ON b.GradebookId=x.GradebookId
   JOIN academic.TeachingAssignment a WITH (UPDLOCK,HOLDLOCK) ON a.TeachingAssignmentId=b.TeachingAssignmentId JOIN people.StudentEnrollment e WITH (UPDLOCK,HOLDLOCK) ON e.EnrollmentId=x.EnrollmentId
   WHERE a.ClassSectionId<>e.ClassSectionId OR a.SchoolYearId<>e.SchoolYearId) THROW 51502, 'GradeEnrollment: operation violates the invariant.',1;
END;
GO
CREATE OR ALTER TRIGGER learning.TR_Submission_DomainIntegrity ON learning.Submission AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM inserted i JOIN learning.Submission x WITH (UPDLOCK,HOLDLOCK) ON x.SubmissionId=i.SubmissionId JOIN learning.Assignment w WITH (UPDLOCK,HOLDLOCK) ON w.AssignmentId=x.AssignmentId
   JOIN academic.TeachingAssignment a WITH (UPDLOCK,HOLDLOCK) ON a.TeachingAssignmentId=w.TeachingAssignmentId JOIN people.StudentEnrollment e WITH (UPDLOCK,HOLDLOCK) ON e.EnrollmentId=x.EnrollmentId
   WHERE a.ClassSectionId<>e.ClassSectionId OR a.SchoolYearId<>e.SchoolYearId) THROW 51504, 'SubmissionEnrollment: operation violates the invariant.',1;
 IF EXISTS(SELECT 1 FROM inserted i JOIN learning.SubmissionRevision x WITH (UPDLOCK,HOLDLOCK) ON x.SubmissionId=i.SubmissionId JOIN learning.Submission s WITH (UPDLOCK,HOLDLOCK) ON s.SubmissionId=x.SubmissionId
   JOIN learning.Assignment a WITH (UPDLOCK,HOLDLOCK) ON a.AssignmentId=s.AssignmentId WHERE x.Score>a.MaximumScore) THROW 51505, 'SubmissionScore: operation violates the invariant.',1;
END;
GO
CREATE OR ALTER TRIGGER learning.TR_SubmissionRevision_DomainIntegrity ON learning.SubmissionRevision AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM inserted i JOIN learning.SubmissionRevision x WITH (UPDLOCK,HOLDLOCK) ON x.SubmissionRevisionId=i.SubmissionRevisionId JOIN learning.Submission s WITH (UPDLOCK,HOLDLOCK) ON s.SubmissionId=x.SubmissionId
   JOIN learning.Assignment a WITH (UPDLOCK,HOLDLOCK) ON a.AssignmentId=s.AssignmentId WHERE x.Score>a.MaximumScore) THROW 51505, 'SubmissionScore: operation violates the invariant.',1;
END;
GO
CREATE OR ALTER TRIGGER assessment.TR_ExamAttempt_CoverageIntegrity ON assessment.ExamAttempt AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM inserted i JOIN assessment.ExamAttempt x WITH(UPDLOCK,HOLDLOCK) ON x.ExamAttemptId=i.ExamAttemptId JOIN assessment.Exam e WITH(UPDLOCK,HOLDLOCK) ON e.ExamId=x.ExamId
   JOIN academic.TeachingAssignment a WITH(UPDLOCK,HOLDLOCK) ON a.TeachingAssignmentId=e.TeachingAssignmentId JOIN people.StudentEnrollment n WITH(UPDLOCK,HOLDLOCK) ON n.EnrollmentId=x.EnrollmentId
   WHERE n.ClassSectionId<>a.ClassSectionId OR n.SchoolYearId<>a.SchoolYearId OR x.AttemptNo>e.MaximumAttempts OR x.StartedAtUtc<e.OpensAtUtc OR x.StartedAtUtc>=e.ClosesAtUtc)
  THROW 52002,'ExamEnrollment invariant violated.',1;
END;
GO
CREATE OR ALTER TRIGGER transport.TR_StudentRide_CoverageIntegrity ON transport.StudentRide AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM inserted i JOIN transport.StudentRide x WITH(UPDLOCK,HOLDLOCK) ON x.StudentRideId=i.StudentRideId JOIN transport.RouteRun r WITH(UPDLOCK,HOLDLOCK) ON r.RouteRunId=x.RouteRunId
   JOIN transport.TransportEnrollment e WITH(UPDLOCK,HOLDLOCK) ON e.TransportEnrollmentId=x.TransportEnrollmentId
   WHERE r.RouteId<>e.RouteId OR r.RunDate<e.ValidFrom OR (e.ValidTo IS NOT NULL AND r.RunDate>e.ValidTo)) THROW 52102,'RideRoute invariant violated.',1;
END;
GO
