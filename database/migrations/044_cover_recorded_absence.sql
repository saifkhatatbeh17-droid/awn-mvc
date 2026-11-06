SET XACT_ABORT ON;
BEGIN TRANSACTION;
ALTER TABLE attendance.CoverAssignment ALTER COLUMN LeaveRequestId uniqueidentifier NULL;
GO
CREATE OR ALTER TRIGGER attendance.TR_CoverAssignment_RecordedAbsence
ON attendance.CoverAssignment AFTER INSERT, UPDATE AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (
        SELECT 1 FROM inserted ca
        JOIN academic.TimetableLesson l ON l.SchoolId=ca.SchoolId AND l.TimetableLessonId=ca.TimetableLessonId
        JOIN academic.TeachingAssignment a ON a.SchoolId=l.SchoolId AND a.TeachingAssignmentId=l.TeachingAssignmentId
        JOIN core.AcademicTerm term ON term.TermId=l.TermId
        WHERE ca.Status='active' AND ca.LeaveRequestId IS NULL
          AND (a.EmployeeId=ca.SubstituteEmployeeId OR l.Status<>'active' OR a.Status<>'active'
               OR ca.CoverDate NOT BETWEEN l.EffectiveFrom AND COALESCE(l.EffectiveTo,term.EndDate)
               OR ca.CoverDate NOT BETWEEN term.StartDate AND term.EndDate
               OR ((DATEDIFF(day,CONVERT(date,'19000101'),ca.CoverDate)%7+7)%7+1)<>l.DayOfWeek
               OR NOT EXISTS (SELECT 1 FROM attendance.EmployeeAttendance ea WITH(UPDLOCK,HOLDLOCK)
                   WHERE ea.SchoolId=ca.SchoolId AND ea.EmployeeId=a.EmployeeId AND ea.WorkDate=ca.CoverDate
                     AND ea.ShiftCode=N'default' AND ea.StatusCode='absent'))
    ) THROW 52201,'Coverage requires a recorded absence for the original teacher.',1;
END;
GO
COMMIT;
GO
