SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO
-- Reject NULL/invalid optimistic concurrency inputs; preserve all existing permission/state guards.
CREATE OR ALTER PROCEDURE assessment.TransitionGradebook
 @SchoolId uniqueidentifier,@GradebookId uniqueidentifier,@ActorUserId uniqueidentifier,@ExpectedRevision int,@ToStatus varchar(20),@Note nvarchar(2000)=NULL
AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;
 DECLARE @from varchar(20),@revision int,@permission varchar(120);
 BEGIN TRY
  BEGIN TRANSACTION;
  SELECT @from=Status,@revision=Revision FROM assessment.Gradebook WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@SchoolId AND GradebookId=@GradebookId;
  IF @ExpectedRevision IS NULL OR @ExpectedRevision<=0 OR @from IS NULL OR @revision<>@ExpectedRevision THROW 51602,'Gradebook not found or stale revision.',1;
  SET @permission=CASE WHEN @ToStatus='submitted' THEN 'grades.enter' WHEN @ToStatus IN ('reviewed','returned') THEN 'grades.review' WHEN @ToStatus='approved' THEN 'grades.publish' END;
  IF @permission IS NULL OR security.HasSchoolPermission(@ActorUserId,@SchoolId,@permission)=0 THROW 51603,'Permission denied.',1;
  IF NOT ((@from IN ('draft','returned') AND @ToStatus='submitted') OR (@from='submitted' AND @ToStatus IN ('reviewed','returned')) OR (@from='reviewed' AND @ToStatus IN ('approved','returned'))) THROW 51604,'Invalid gradebook transition.',1;
  IF NOT EXISTS(SELECT 1 FROM assessment.Gradebook b JOIN assessment.GradingPolicy p ON p.GradingPolicyId=b.GradingPolicyId WHERE b.GradebookId=@GradebookId AND p.Status='approved') THROW 51605,'An approved policy is required.',1;
  UPDATE assessment.Gradebook SET Status=@ToStatus,Revision=Revision+1 WHERE GradebookId=@GradebookId;
  INSERT assessment.GradebookWorkflowEvent(SchoolId,GradebookId,ActorUserId,FromStatus,ToStatus,Note,Revision) VALUES(@SchoolId,@GradebookId,@ActorUserId,@from,@ToStatus,@Note,@revision+1);
  COMMIT;
 END TRY BEGIN CATCH IF @@TRANCOUNT>0 ROLLBACK; THROW; END CATCH;
END;
GO
CREATE OR ALTER PROCEDURE assessment.PublishGradebook
 @SchoolId uniqueidentifier,@GradebookId uniqueidentifier,@ActorUserId uniqueidentifier,@ExpectedRevision int
AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;
 DECLARE @status varchar(20),@revision int,@policy uniqueidentifier,@class uniqueidentifier,@mode varchar(20),@round varchar(20),@version int,@pub uniqueidentifier=NEWID(),@payload nvarchar(max);
 BEGIN TRY
  BEGIN TRANSACTION;
  SELECT @status=b.Status,@revision=b.Revision,@policy=b.GradingPolicyId,@class=a.ClassSectionId,@mode=p.AssessmentMode,@round=p.RoundingRule FROM assessment.Gradebook b WITH(UPDLOCK,HOLDLOCK) JOIN academic.TeachingAssignment a WITH(UPDLOCK,HOLDLOCK) ON a.TeachingAssignmentId=b.TeachingAssignmentId JOIN assessment.GradingPolicy p WITH(UPDLOCK,HOLDLOCK) ON p.GradingPolicyId=b.GradingPolicyId WHERE b.SchoolId=@SchoolId AND b.GradebookId=@GradebookId AND p.Status='approved';
  IF @ExpectedRevision IS NULL OR @ExpectedRevision<=0 OR @status IS NULL OR @status<>'approved' OR @revision<>@ExpectedRevision THROW 51606,'Approved gradebook with current revision required.',1;
  IF security.HasSchoolPermission(@ActorUserId,@SchoolId,'grades.publish')=0 THROW 51603,'Permission denied.',1;
  -- Numeric totals are calculated by SQL; missing required results cannot silently become zero.
  IF NOT EXISTS(SELECT 1 FROM assessment.GradingComponent WHERE GradingPolicyId=@policy) THROW 51607,'Policy has no components.',1;
  IF EXISTS(SELECT 1 FROM people.StudentEnrollment e WITH(UPDLOCK,HOLDLOCK) CROSS JOIN assessment.GradingComponent c WITH(UPDLOCK,HOLDLOCK) LEFT JOIN assessment.GradeItem g WITH(UPDLOCK,HOLDLOCK) ON g.EnrollmentId=e.EnrollmentId AND g.GradingComponentId=c.GradingComponentId AND g.GradebookId=@GradebookId WHERE e.SchoolId=@SchoolId AND e.ClassSectionId=@class AND e.Status='active' AND c.GradingPolicyId=@policy AND c.IsRequired=1 AND (g.GradeItemId IS NULL OR (@mode IN ('weighted','hybrid') AND c.MaximumScore IS NOT NULL AND g.Score IS NULL) OR (@mode='descriptive' AND g.DescriptiveLevel IS NULL))) THROW 51608,'Required student results are missing.',1;
  IF @mode IN ('weighted','hybrid') AND EXISTS(SELECT 1 FROM assessment.GradingComponent WHERE GradingPolicyId=@policy GROUP BY GradingPolicyId HAVING SUM(CASE WHEN MaximumScore IS NOT NULL THEN COALESCE(WeightPercent,0) ELSE 0 END)<>100 OR SUM(CASE WHEN MaximumScore IS NOT NULL AND WeightPercent IS NULL THEN 1 ELSE 0 END)>0) THROW 51613,'Numeric components must have weights totaling 100.',1;
  DECLARE @results table(EnrollmentId uniqueidentifier PRIMARY KEY,Score decimal(9,4),MaximumScore decimal(9,4),DescriptiveResult nvarchar(500),DetailsJson nvarchar(max));
  INSERT @results
  SELECT e.EnrollmentId,CASE WHEN @mode='descriptive' THEN NULL ELSE SUM(COALESCE(g.Score/NULLIF(c.MaximumScore,0)*c.WeightPercent,0)) END,CASE WHEN @mode='descriptive' THEN NULL ELSE 100 END,
   CASE WHEN @mode IN ('descriptive','hybrid') THEN N'See component results' ELSE NULL END,
   (SELECT c2.Code,c2.Name,c2.MaximumScore,c2.WeightPercent,g2.Score,g2.DescriptiveLevel,g2.Feedback FROM assessment.GradingComponent c2 LEFT JOIN assessment.GradeItem g2 ON g2.GradingComponentId=c2.GradingComponentId AND g2.EnrollmentId=e.EnrollmentId AND g2.GradebookId=@GradebookId WHERE c2.GradingPolicyId=@policy ORDER BY c2.SortOrder,c2.Code FOR JSON PATH)
  FROM people.StudentEnrollment e WITH(UPDLOCK,HOLDLOCK) CROSS JOIN assessment.GradingComponent c WITH(UPDLOCK,HOLDLOCK) LEFT JOIN assessment.GradeItem g WITH(UPDLOCK,HOLDLOCK) ON g.EnrollmentId=e.EnrollmentId AND g.GradingComponentId=c.GradingComponentId AND g.GradebookId=@GradebookId
  WHERE e.SchoolId=@SchoolId AND e.ClassSectionId=@class AND e.Status='active' AND c.GradingPolicyId=@policy GROUP BY e.EnrollmentId;
  IF NOT EXISTS(SELECT 1 FROM @results) THROW 51609,'No active student results to publish.',1;
  UPDATE @results SET Score=CASE @round WHEN 'nearest' THEN ROUND(Score,0) WHEN 'floor' THEN FLOOR(Score) WHEN 'ceiling' THEN CEILING(Score) ELSE Score END;
  SELECT @payload=(SELECT EnrollmentId,Score,MaximumScore,DescriptiveResult,DetailsJson FROM @results ORDER BY EnrollmentId FOR JSON PATH,INCLUDE_NULL_VALUES);
  SELECT @version=COALESCE(MAX(VersionNo),0)+1 FROM assessment.GradePublication WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@SchoolId AND GradebookId=@GradebookId;
  INSERT assessment.GradePublication(GradePublicationId,SchoolId,GradebookId,VersionNo,SnapshotHash,PublishedByUserId) VALUES(@pub,@SchoolId,@GradebookId,@version,HASHBYTES('SHA2_256',@payload),@ActorUserId);
  INSERT assessment.PublishedGrade(SchoolId,GradePublicationId,EnrollmentId,Score,MaximumScore,DescriptiveResult,DetailsJson) SELECT @SchoolId,@pub,EnrollmentId,Score,MaximumScore,DescriptiveResult,DetailsJson FROM @results;
  UPDATE assessment.GradePublication SET SealedAtUtc=SYSUTCDATETIME() WHERE GradePublicationId=@pub;
  UPDATE assessment.Gradebook SET Status='locked',LockedAtUtc=SYSUTCDATETIME(),Revision=Revision+1 WHERE GradebookId=@GradebookId;
  INSERT assessment.GradebookWorkflowEvent(SchoolId,GradebookId,ActorUserId,FromStatus,ToStatus,Revision) VALUES(@SchoolId,@GradebookId,@ActorUserId,'approved','locked',@revision+1);
  COMMIT;
  SELECT @pub AS GradePublicationId,@version AS VersionNo;
 END TRY BEGIN CATCH IF @@TRANCOUNT>0 ROLLBACK; THROW; END CATCH;
END;
GO
