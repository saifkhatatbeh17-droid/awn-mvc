SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET ARITHABORT ON;
SET NUMERIC_ROUNDABORT OFF;
SET XACT_ABORT ON;
SET NOCOUNT ON;
BEGIN TRANSACTION;
ALTER TABLE assessment.GradingComponent ADD RegistrySlot varchar(20) NULL;
GO
ALTER TABLE assessment.GradingComponent ADD CONSTRAINT CK_GradingComponent_RegistrySlot CHECK(RegistrySlot IS NULL OR (MaximumScore IS NOT NULL AND RegistrySlot IN('month1','month2','participation','final_exam')));
CREATE UNIQUE INDEX UX_GradingComponent_RegistrySlot ON assessment.GradingComponent(SchoolId,GradingPolicyId,RegistrySlot) WHERE RegistrySlot IS NOT NULL;
CREATE TABLE assessment.HomeroomGradeReview(
 HomeroomGradeReviewId uniqueidentifier NOT NULL CONSTRAINT PK_HomeroomGradeReview PRIMARY KEY DEFAULT NEWID(),
 SchoolId uniqueidentifier NOT NULL,
 GradebookId uniqueidentifier NOT NULL,
 SubmissionRevision int NOT NULL CHECK(SubmissionRevision>0),
 HomeroomAssignmentId uniqueidentifier NOT NULL REFERENCES academic.HomeroomAssignment(HomeroomAssignmentId),
 ReviewedByUserId uniqueidentifier NOT NULL REFERENCES security.UserAccount(UserId),
 Note nvarchar(1000) NOT NULL,
 ReviewedAtUtc datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
 CONSTRAINT FK_HomeroomReview_Book FOREIGN KEY(SchoolId,GradebookId) REFERENCES assessment.Gradebook(SchoolId,GradebookId),
 CONSTRAINT UQ_HomeroomReview_Revision UNIQUE(SchoolId,GradebookId,SubmissionRevision,HomeroomAssignmentId)
);
GRANT SELECT,INSERT ON assessment.HomeroomGradeReview TO awn_backend;
DENY UPDATE,DELETE ON assessment.HomeroomGradeReview TO awn_backend;
GO
CREATE TRIGGER assessment.TR_HomeroomGradeReview_Immutable ON assessment.HomeroomGradeReview AFTER UPDATE,DELETE AS
BEGIN SET NOCOUNT ON; IF EXISTS(SELECT 1 FROM deleted) THROW 52820,'Homeroom grade approvals are immutable; resubmit the gradebook for a new review.',1; END;
GO
CREATE TRIGGER assessment.TR_HomeroomGradeReview_Scope ON assessment.HomeroomGradeReview AFTER INSERT AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM inserted r JOIN assessment.Gradebook b ON b.SchoolId=r.SchoolId AND b.GradebookId=r.GradebookId JOIN academic.TeachingAssignment ta ON ta.SchoolId=b.SchoolId AND ta.TeachingAssignmentId=b.TeachingAssignmentId JOIN academic.HomeroomAssignment h ON h.HomeroomAssignmentId=r.HomeroomAssignmentId JOIN people.EmployeeProfile e ON e.EmployeeId=h.EmployeeId JOIN security.UserAccount u ON u.UserId=r.ReviewedByUserId
 WHERE b.Status<>'submitted' OR b.Revision<>r.SubmissionRevision OR h.Status<>'active' OR h.SchoolId<>r.SchoolId OR h.ClassSectionId<>ta.ClassSectionId OR h.SchoolYearId<>ta.SchoolYearId OR e.PersonId<>u.PersonId OR e.EmploymentStatus NOT IN('active','on_leave') OR security.HasSchoolPermission(r.ReviewedByUserId,r.SchoolId,'homeroom.read')=0)
 THROW 52821,'Approval requires the current homeroom teacher and submitted gradebook revision.',1;
 IF EXISTS(SELECT 1 FROM inserted r JOIN assessment.Gradebook b ON b.SchoolId=r.SchoolId AND b.GradebookId=r.GradebookId
 WHERE (SELECT COUNT(*) FROM assessment.GradingComponent co WHERE co.SchoolId=b.SchoolId AND co.GradingPolicyId=b.GradingPolicyId AND co.RegistrySlot IN('month1','month2','participation'))<>3
 OR NOT EXISTS(SELECT 1 FROM assessment.GradebookEnrollment ro WHERE ro.SchoolId=b.SchoolId AND ro.GradebookId=b.GradebookId)
 OR EXISTS(SELECT 1 FROM assessment.GradebookEnrollment ro CROSS JOIN assessment.GradingComponent co LEFT JOIN assessment.GradeItem g ON g.SchoolId=ro.SchoolId AND g.GradebookId=ro.GradebookId AND g.EnrollmentId=ro.EnrollmentId AND g.GradingComponentId=co.GradingComponentId WHERE ro.SchoolId=b.SchoolId AND ro.GradebookId=b.GradebookId AND co.GradingPolicyId=b.GradingPolicyId AND(co.IsRequired=1 OR co.MaximumScore IS NOT NULL) AND(g.GradeItemId IS NULL OR(co.MaximumScore IS NOT NULL AND g.Score IS NULL) OR(co.MaximumScore IS NULL AND g.DescriptiveLevel IS NULL))))
 THROW 52825,'Homeroom review requires all numeric/required marks and the monthly/participation classifications.',1;
END;
GO
-- Enforce the new first gate even through legacy gradebook transition/publish endpoints.
CREATE TRIGGER assessment.TR_Gradebook_HomeroomGate ON assessment.Gradebook AFTER INSERT,UPDATE AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM inserted b LEFT JOIN deleted d ON d.GradebookId=b.GradebookId JOIN academic.TeachingAssignment ta ON ta.SchoolId=b.SchoolId AND ta.TeachingAssignmentId=b.TeachingAssignmentId
 WHERE b.Status IN('reviewed','approved','locked') AND (d.GradebookId IS NULL OR b.Status<>d.Status) AND NOT EXISTS(
  SELECT 1 FROM assessment.HomeroomGradeReview r JOIN academic.HomeroomAssignment h ON h.HomeroomAssignmentId=r.HomeroomAssignmentId JOIN people.EmployeeProfile e ON e.EmployeeId=h.EmployeeId JOIN security.UserAccount u ON u.UserId=r.ReviewedByUserId AND u.PersonId=e.PersonId
  WHERE r.SchoolId=b.SchoolId AND r.GradebookId=b.GradebookId AND r.SubmissionRevision=b.Revision-CASE b.Status WHEN 'reviewed' THEN 1 WHEN 'approved' THEN 2 ELSE 3 END
   AND h.SchoolId=b.SchoolId AND h.ClassSectionId=ta.ClassSectionId AND h.SchoolYearId=ta.SchoolYearId AND h.Status='active' AND e.EmploymentStatus IN('active','on_leave')))
 THROW 52822,'Current homeroom approval is required before supervisor, principal and publication stages.',1;
END;
GO
CREATE PROCEDURE assessment.ReturnHomeroomGradebook @SchoolId uniqueidentifier,@HomeroomAssignmentId uniqueidentifier,@GradebookId uniqueidentifier,@ActorUserId uniqueidentifier,@ExpectedRevision int,@Note nvarchar(1000) AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;
 IF security.HasSchoolPermission(@ActorUserId,@SchoolId,'homeroom.read')=0 THROW 52823,'Homeroom permission required.',1;
 IF NOT EXISTS(SELECT 1 FROM assessment.Gradebook b WITH(UPDLOCK,HOLDLOCK) JOIN academic.TeachingAssignment ta ON ta.SchoolId=b.SchoolId AND ta.TeachingAssignmentId=b.TeachingAssignmentId JOIN academic.HomeroomAssignment h ON h.SchoolId=ta.SchoolId AND h.ClassSectionId=ta.ClassSectionId AND h.SchoolYearId=ta.SchoolYearId JOIN people.EmployeeProfile e ON e.EmployeeId=h.EmployeeId JOIN security.UserAccount u ON u.PersonId=e.PersonId WHERE b.SchoolId=@SchoolId AND b.GradebookId=@GradebookId AND b.Status='submitted' AND b.Revision=@ExpectedRevision AND h.Status='active' AND h.HomeroomAssignmentId=@HomeroomAssignmentId AND u.UserId=@ActorUserId AND e.EmploymentStatus IN('active','on_leave'))
 THROW 52824,'Submitted gradebook with current homeroom ownership required.',1;
 UPDATE assessment.Gradebook SET Status='returned',Revision=Revision+1 WHERE SchoolId=@SchoolId AND GradebookId=@GradebookId;
 INSERT assessment.GradebookWorkflowEvent(SchoolId,GradebookId,ActorUserId,FromStatus,ToStatus,Note,Revision) VALUES(@SchoolId,@GradebookId,@ActorUserId,'submitted','returned',@Note,@ExpectedRevision+1);
END;
GO
GRANT EXECUTE ON assessment.ReturnHomeroomGradebook TO awn_backend;
GO
-- A director may return an unpublished approval for correction, including legacy pending approvals.
CREATE PROCEDURE assessment.ReturnApprovedGradebook @SchoolId uniqueidentifier,@GradebookId uniqueidentifier,@ActorUserId uniqueidentifier,@ExpectedRevision int,@Note nvarchar(2000) AS
BEGIN
 SET NOCOUNT ON;SET XACT_ABORT ON;
 IF security.HasSchoolPermission(@ActorUserId,@SchoolId,'grades.publish')=0 THROW 52823,'Director permission required.',1;
 IF NOT EXISTS(SELECT 1 FROM assessment.Gradebook WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@SchoolId AND GradebookId=@GradebookId AND Status='approved' AND Revision=@ExpectedRevision) THROW 52824,'Current unpublished approval required.',1;
 UPDATE assessment.Gradebook SET Status='returned',Revision=Revision+1 WHERE SchoolId=@SchoolId AND GradebookId=@GradebookId;
 INSERT assessment.GradebookWorkflowEvent(SchoolId,GradebookId,ActorUserId,FromStatus,ToStatus,Note,Revision) VALUES(@SchoolId,@GradebookId,@ActorUserId,'approved','returned',@Note,@ExpectedRevision+1);
END;
GO
GRANT EXECUTE ON assessment.ReturnApprovedGradebook TO awn_backend;
COMMIT;

