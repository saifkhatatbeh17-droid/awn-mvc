SET XACT_ABORT ON;
SET NOCOUNT ON;
GO
-- Saving one lesson re-checked every pair of lessons in the school, twice: TR_TimetableLesson_CoverageIntegrity
-- (018) and TR_TimetableLesson_FinalIntegrity (020) carry the same body. In a full school (1000 lessons) the
-- last lessons took several seconds each. The rules are unchanged; they now compare only the changed rows with
-- the rest of their day, which is enough because every earlier write was already checked.
CREATE INDEX IX_TimetableLesson_TermDay ON academic.TimetableLesson(SchoolId,TermId,DayOfWeek)
    INCLUDE(SchoolYearId,TeachingAssignmentId,PeriodId,RoomId,EffectiveFrom,EffectiveTo,Status);
CREATE INDEX IX_TimetableLesson_Assignment ON academic.TimetableLesson(TeachingAssignmentId)
    INCLUDE(SchoolId,SchoolYearId,TermId,DayOfWeek,PeriodId,RoomId,EffectiveFrom,EffectiveTo,Status);
CREATE INDEX IX_CoverAssignment_Lesson ON attendance.CoverAssignment(TimetableLessonId)
    INCLUDE(SchoolId,LeaveRequestId,SubstituteEmployeeId,CoverDate,Status);
CREATE INDEX IX_CoverAssignment_Substitute ON attendance.CoverAssignment(SchoolId,SubstituteEmployeeId,CoverDate)
    INCLUDE(TimetableLessonId,Status);
GO
DROP TRIGGER academic.TR_TimetableLesson_CoverageIntegrity;
GO
CREATE OR ALTER TRIGGER academic.TR_TimetableLesson_FinalIntegrity ON academic.TimetableLesson AFTER INSERT,UPDATE,DELETE AS
BEGIN
SET NOCOUNT ON;
DECLARE @changed table(TimetableLessonId uniqueidentifier PRIMARY KEY);
INSERT @changed SELECT TimetableLessonId FROM inserted UNION SELECT TimetableLessonId FROM deleted;
-- A clash always involves a written lesson; the pair is symmetric, so the written side is enough.
IF EXISTS(SELECT 1 FROM inserted i JOIN academic.TimetableLesson x WITH(UPDLOCK,HOLDLOCK) ON x.TimetableLessonId=i.TimetableLessonId
  JOIN academic.TimetableLesson y WITH(UPDLOCK,HOLDLOCK) ON y.SchoolId=x.SchoolId AND y.TermId=x.TermId AND y.DayOfWeek=x.DayOfWeek AND y.SchoolYearId=x.SchoolYearId AND y.TimetableLessonId<>x.TimetableLessonId
  JOIN academic.TeachingAssignment a WITH(UPDLOCK,HOLDLOCK) ON a.TeachingAssignmentId=x.TeachingAssignmentId JOIN academic.TeachingAssignment b WITH(UPDLOCK,HOLDLOCK) ON b.TeachingAssignmentId=y.TeachingAssignmentId
  JOIN academic.PeriodDefinition p WITH(UPDLOCK,HOLDLOCK) ON p.PeriodId=x.PeriodId JOIN academic.PeriodDefinition q WITH(UPDLOCK,HOLDLOCK) ON q.PeriodId=y.PeriodId
  WHERE x.Status='active' AND y.Status='active' AND x.EffectiveFrom<=COALESCE(y.EffectiveTo,CONVERT(date,'99991231')) AND y.EffectiveFrom<=COALESCE(x.EffectiveTo,CONVERT(date,'99991231'))
    AND p.StartTime<q.EndTime AND q.StartTime<p.EndTime AND (a.EmployeeId=b.EmployeeId OR a.ClassSectionId=b.ClassSectionId OR (x.RoomId IS NOT NULL AND x.RoomId=y.RoomId)))
  THROW 52200,'TimetableConflict invariant violated.',1;
IF EXISTS(SELECT 1 FROM attendance.CoverAssignment x WITH(UPDLOCK,HOLDLOCK) JOIN attendance.LeaveRequest r WITH(UPDLOCK,HOLDLOCK) ON r.LeaveRequestId=x.LeaveRequestId
  JOIN academic.TimetableLesson t WITH(UPDLOCK,HOLDLOCK) ON t.TimetableLessonId=x.TimetableLessonId JOIN academic.TeachingAssignment a WITH(UPDLOCK,HOLDLOCK) ON a.TeachingAssignmentId=t.TeachingAssignmentId
  WHERE x.TimetableLessonId IN(SELECT TimetableLessonId FROM @changed) AND x.Status='active' AND (r.Status<>'approved' OR r.EmployeeId<>a.EmployeeId OR x.SubstituteEmployeeId=a.EmployeeId OR x.CoverDate<r.StartDate OR x.CoverDate>r.EndDate
    OR (r.StartTimeLocal IS NOT NULL AND NOT EXISTS(SELECT 1 FROM academic.TimetableLesson tl JOIN academic.PeriodDefinition qp ON qp.PeriodId=tl.PeriodId WHERE tl.TimetableLessonId=x.TimetableLessonId AND r.StartTimeLocal<qp.EndTime AND qp.StartTime<r.EndTimeLocal))
    OR x.CoverDate<t.EffectiveFrom OR x.CoverDate>COALESCE(t.EffectiveTo,CONVERT(date,'99991231')) OR ((DATEDIFF(day,CONVERT(date,'19000101'),x.CoverDate)%7+7)%7+1)<>t.DayOfWeek))
  THROW 52201,'CoverScope invariant violated.',1;
-- A substitute is busy when one of their own lessons overlaps the covered one: either side may be the written lesson.
IF EXISTS(SELECT 1 FROM attendance.CoverAssignment x WITH(UPDLOCK,HOLDLOCK) JOIN academic.TimetableLesson t WITH(UPDLOCK,HOLDLOCK) ON t.TimetableLessonId=x.TimetableLessonId JOIN academic.PeriodDefinition p WITH(UPDLOCK,HOLDLOCK) ON p.PeriodId=t.PeriodId
  JOIN academic.TimetableLesson y WITH(UPDLOCK,HOLDLOCK) ON y.SchoolId=x.SchoolId AND y.DayOfWeek=t.DayOfWeek JOIN academic.TeachingAssignment a WITH(UPDLOCK,HOLDLOCK) ON a.TeachingAssignmentId=y.TeachingAssignmentId JOIN academic.PeriodDefinition q WITH(UPDLOCK,HOLDLOCK) ON q.PeriodId=y.PeriodId
  WHERE x.TimetableLessonId IN(SELECT TimetableLessonId FROM @changed) AND x.Status='active' AND y.Status='active' AND a.EmployeeId=x.SubstituteEmployeeId AND x.CoverDate BETWEEN y.EffectiveFrom AND COALESCE(y.EffectiveTo,CONVERT(date,'99991231')) AND p.StartTime<q.EndTime AND q.StartTime<p.EndTime)
  THROW 52202,'CoverBusy invariant violated.',1;
IF EXISTS(SELECT 1 FROM inserted i JOIN academic.TimetableLesson y WITH(UPDLOCK,HOLDLOCK) ON y.TimetableLessonId=i.TimetableLessonId JOIN academic.TeachingAssignment a WITH(UPDLOCK,HOLDLOCK) ON a.TeachingAssignmentId=y.TeachingAssignmentId JOIN academic.PeriodDefinition q WITH(UPDLOCK,HOLDLOCK) ON q.PeriodId=y.PeriodId
  JOIN attendance.CoverAssignment x WITH(UPDLOCK,HOLDLOCK) ON x.SchoolId=y.SchoolId AND x.SubstituteEmployeeId=a.EmployeeId JOIN academic.TimetableLesson t WITH(UPDLOCK,HOLDLOCK) ON t.TimetableLessonId=x.TimetableLessonId AND t.DayOfWeek=y.DayOfWeek JOIN academic.PeriodDefinition p WITH(UPDLOCK,HOLDLOCK) ON p.PeriodId=t.PeriodId
  WHERE x.Status='active' AND y.Status='active' AND x.CoverDate BETWEEN y.EffectiveFrom AND COALESCE(y.EffectiveTo,CONVERT(date,'99991231')) AND p.StartTime<q.EndTime AND q.StartTime<p.EndTime)
  THROW 52202,'CoverBusy invariant violated.',1;
-- Two covers of one substitute on one date clash when their lessons overlap; the pair is symmetric.
IF EXISTS(SELECT 1 FROM attendance.CoverAssignment x WITH(UPDLOCK,HOLDLOCK) JOIN attendance.CoverAssignment y WITH(UPDLOCK,HOLDLOCK) ON y.SchoolId=x.SchoolId AND y.SubstituteEmployeeId=x.SubstituteEmployeeId AND y.CoverDate=x.CoverDate AND y.CoverAssignmentId<>x.CoverAssignmentId
  JOIN academic.TimetableLesson a WITH(UPDLOCK,HOLDLOCK) ON a.TimetableLessonId=x.TimetableLessonId JOIN academic.TimetableLesson b WITH(UPDLOCK,HOLDLOCK) ON b.TimetableLessonId=y.TimetableLessonId
  JOIN academic.PeriodDefinition p WITH(UPDLOCK,HOLDLOCK) ON p.PeriodId=a.PeriodId JOIN academic.PeriodDefinition q WITH(UPDLOCK,HOLDLOCK) ON q.PeriodId=b.PeriodId
  WHERE x.TimetableLessonId IN(SELECT TimetableLessonId FROM @changed) AND x.Status='active' AND y.Status='active' AND p.StartTime<q.EndTime AND q.StartTime<p.EndTime)
  THROW 52204,'CoverDuplicate invariant violated.',1;
END;
GO
-- The same timetable rules on assignment writes, limited to the lessons of the written assignments.
CREATE OR ALTER TRIGGER academic.TR_TeachingAssignment_FinalIntegrity ON academic.TeachingAssignment AFTER INSERT,UPDATE,DELETE AS
BEGIN
SET NOCOUNT ON;
DECLARE @changed table(TeachingAssignmentId uniqueidentifier PRIMARY KEY);
INSERT @changed SELECT TeachingAssignmentId FROM inserted UNION SELECT TeachingAssignmentId FROM deleted;
IF EXISTS(SELECT 1 FROM academic.TimetableLesson x WITH(UPDLOCK,HOLDLOCK)
  JOIN academic.TimetableLesson y WITH(UPDLOCK,HOLDLOCK) ON y.SchoolId=x.SchoolId AND y.TermId=x.TermId AND y.DayOfWeek=x.DayOfWeek AND y.SchoolYearId=x.SchoolYearId AND y.TimetableLessonId<>x.TimetableLessonId
  JOIN academic.TeachingAssignment a WITH(UPDLOCK,HOLDLOCK) ON a.TeachingAssignmentId=x.TeachingAssignmentId JOIN academic.TeachingAssignment b WITH(UPDLOCK,HOLDLOCK) ON b.TeachingAssignmentId=y.TeachingAssignmentId
  JOIN academic.PeriodDefinition p WITH(UPDLOCK,HOLDLOCK) ON p.PeriodId=x.PeriodId JOIN academic.PeriodDefinition q WITH(UPDLOCK,HOLDLOCK) ON q.PeriodId=y.PeriodId
  WHERE x.TeachingAssignmentId IN(SELECT TeachingAssignmentId FROM @changed) AND x.Status='active' AND y.Status='active' AND x.EffectiveFrom<=COALESCE(y.EffectiveTo,CONVERT(date,'99991231')) AND y.EffectiveFrom<=COALESCE(x.EffectiveTo,CONVERT(date,'99991231'))
    AND p.StartTime<q.EndTime AND q.StartTime<p.EndTime AND (a.EmployeeId=b.EmployeeId OR a.ClassSectionId=b.ClassSectionId OR (x.RoomId IS NOT NULL AND x.RoomId=y.RoomId)))
  THROW 52200,'TimetableConflict invariant violated.',1;
IF EXISTS(SELECT 1 FROM attendance.CoverAssignment x WITH(UPDLOCK,HOLDLOCK) JOIN attendance.LeaveRequest r WITH(UPDLOCK,HOLDLOCK) ON r.LeaveRequestId=x.LeaveRequestId
  JOIN academic.TimetableLesson t WITH(UPDLOCK,HOLDLOCK) ON t.TimetableLessonId=x.TimetableLessonId JOIN academic.TeachingAssignment a WITH(UPDLOCK,HOLDLOCK) ON a.TeachingAssignmentId=t.TeachingAssignmentId
  WHERE t.TeachingAssignmentId IN(SELECT TeachingAssignmentId FROM @changed) AND x.Status='active' AND (r.Status<>'approved' OR r.EmployeeId<>a.EmployeeId OR x.SubstituteEmployeeId=a.EmployeeId OR x.CoverDate<r.StartDate OR x.CoverDate>r.EndDate
    OR (r.StartTimeLocal IS NOT NULL AND NOT EXISTS(SELECT 1 FROM academic.TimetableLesson tl JOIN academic.PeriodDefinition qp ON qp.PeriodId=tl.PeriodId WHERE tl.TimetableLessonId=x.TimetableLessonId AND r.StartTimeLocal<qp.EndTime AND qp.StartTime<r.EndTimeLocal))
    OR x.CoverDate<t.EffectiveFrom OR x.CoverDate>COALESCE(t.EffectiveTo,CONVERT(date,'99991231')) OR ((DATEDIFF(day,CONVERT(date,'19000101'),x.CoverDate)%7+7)%7+1)<>t.DayOfWeek))
  THROW 52201,'CoverScope invariant violated.',1;
IF EXISTS(SELECT 1 FROM attendance.CoverAssignment x WITH(UPDLOCK,HOLDLOCK) JOIN academic.TimetableLesson t WITH(UPDLOCK,HOLDLOCK) ON t.TimetableLessonId=x.TimetableLessonId JOIN academic.PeriodDefinition p WITH(UPDLOCK,HOLDLOCK) ON p.PeriodId=t.PeriodId
  JOIN academic.TimetableLesson y WITH(UPDLOCK,HOLDLOCK) ON y.SchoolId=x.SchoolId AND y.DayOfWeek=t.DayOfWeek JOIN academic.TeachingAssignment a WITH(UPDLOCK,HOLDLOCK) ON a.TeachingAssignmentId=y.TeachingAssignmentId JOIN academic.PeriodDefinition q WITH(UPDLOCK,HOLDLOCK) ON q.PeriodId=y.PeriodId
  WHERE y.TeachingAssignmentId IN(SELECT TeachingAssignmentId FROM @changed) AND x.Status='active' AND y.Status='active' AND a.EmployeeId=x.SubstituteEmployeeId AND x.CoverDate BETWEEN y.EffectiveFrom AND COALESCE(y.EffectiveTo,CONVERT(date,'99991231')) AND p.StartTime<q.EndTime AND q.StartTime<p.EndTime)
  THROW 52202,'CoverBusy invariant violated.',1;
END;
GO
