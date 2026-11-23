SET XACT_ABORT ON;
SET NOCOUNT ON;
GO
-- The teacher's sheet now follows whatever components the school approved. Homeroom review keeps its
-- guarantees (current homeroom teacher, submitted revision, roster present, every required and numeric
-- mark entered) but no longer demands the month1/month2/participation classification.
CREATE OR ALTER TRIGGER assessment.TR_HomeroomGradeReview_Scope
ON assessment.HomeroomGradeReview AFTER INSERT AS
BEGIN
    SET NOCOUNT ON;

    IF EXISTS (
        SELECT 1 FROM inserted r
        JOIN assessment.Gradebook b ON b.SchoolId=r.SchoolId AND b.GradebookId=r.GradebookId
        JOIN academic.TeachingAssignment ta ON ta.SchoolId=b.SchoolId AND ta.TeachingAssignmentId=b.TeachingAssignmentId
        JOIN academic.HomeroomAssignment h ON h.HomeroomAssignmentId=r.HomeroomAssignmentId
        JOIN people.EmployeeProfile e ON e.EmployeeId=h.EmployeeId
        JOIN security.UserAccount u ON u.UserId=r.ReviewedByUserId
        WHERE b.Status<>'submitted' OR b.Revision<>r.SubmissionRevision OR h.Status<>'active'
           OR h.SchoolId<>r.SchoolId OR h.ClassSectionId<>ta.ClassSectionId OR h.SchoolYearId<>ta.SchoolYearId
           OR e.PersonId<>u.PersonId OR e.EmploymentStatus NOT IN('active','on_leave')
           OR security.HasSchoolPermission(r.ReviewedByUserId,r.SchoolId,'homeroom.read')=0
    ) THROW 52821,'Approval requires the current homeroom teacher and submitted gradebook revision.',1;

    IF EXISTS (
        SELECT 1 FROM inserted r
        JOIN assessment.Gradebook b ON b.SchoolId=r.SchoolId AND b.GradebookId=r.GradebookId
        WHERE NOT EXISTS (
            SELECT 1 FROM assessment.GradebookEnrollment ro
            WHERE ro.SchoolId=b.SchoolId AND ro.GradebookId=b.GradebookId
        )
        OR EXISTS (
            SELECT 1 FROM assessment.GradebookEnrollment ro
            JOIN assessment.GradingComponent co ON co.SchoolId=b.SchoolId AND co.GradingPolicyId=b.GradingPolicyId
            LEFT JOIN assessment.GradeItem g ON g.SchoolId=ro.SchoolId AND g.GradebookId=ro.GradebookId
                AND g.EnrollmentId=ro.EnrollmentId AND g.GradingComponentId=co.GradingComponentId
            WHERE ro.SchoolId=b.SchoolId AND ro.GradebookId=b.GradebookId
              AND (co.IsRequired=1 OR co.MaximumScore IS NOT NULL)
              AND (g.GradeItemId IS NULL OR (co.MaximumScore IS NOT NULL AND g.Score IS NULL)
                   OR (co.MaximumScore IS NULL AND g.DescriptiveLevel IS NULL))
        )
    ) THROW 52825,'Homeroom review requires every required and numeric mark to be entered.',1;
END;
GO
