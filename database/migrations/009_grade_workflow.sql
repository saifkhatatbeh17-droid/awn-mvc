SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET XACT_ABORT ON;
GO
BEGIN TRANSACTION;
IF COL_LENGTH('assessment.GradePublication','SealedAtUtc') IS NULL
 ALTER TABLE assessment.GradePublication ADD SealedAtUtc datetime2(3) NULL;
IF DATABASE_PRINCIPAL_ID(N'awn_backend') IS NULL CREATE ROLE awn_backend AUTHORIZATION dbo;
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_Certificate_Token') CREATE UNIQUE INDEX UX_Certificate_Token ON assessment.Certificate(VerificationTokenHash);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_Receipt_Token') CREATE UNIQUE INDEX UX_Receipt_Token ON finance.Receipt(VerificationTokenHash);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_ReopenRequest_Pending') CREATE UNIQUE INDEX UX_ReopenRequest_Pending ON assessment.ReopenRequest(SchoolId,GradebookId) WHERE Status='submitted';
COMMIT;
GO
CREATE OR ALTER FUNCTION security.HasSchoolPermission(@UserId uniqueidentifier,@SchoolId uniqueidentifier,@PermissionCode varchar(120))
RETURNS bit AS
BEGIN
 DECLARE @now datetime2(3)=SYSUTCDATETIME(),@allowed bit=0;
 IF NOT EXISTS(SELECT 1 FROM security.UserAccount WHERE UserId=@UserId AND Status='active' AND (LockedUntilUtc IS NULL OR LockedUntilUtc<=@now)) RETURN 0;
 IF EXISTS(SELECT 1 FROM security.UserRole ur JOIN core.School s ON s.SchoolId=@SchoolId JOIN security.Permission p ON p.Code=@PermissionCode LEFT JOIN security.RolePermission rp ON rp.RoleId=ur.RoleId AND rp.PermissionId=p.PermissionId LEFT JOIN security.RolePermissionScope ps ON ps.UserRoleId=ur.UserRoleId AND ps.PermissionId=p.PermissionId AND ps.ValidFrom<=@now AND (ps.ValidTo IS NULL OR ps.ValidTo>@now) WHERE ur.UserId=@UserId AND ur.Status='active' AND ur.ValidFrom<=@now AND (ur.ValidTo IS NULL OR ur.ValidTo>@now) AND ((ur.SchoolId=@SchoolId) OR (ur.SchoolId IS NULL AND ur.OrganizationId=s.OrganizationId)) AND (rp.PermissionId IS NOT NULL OR ps.Effect='allow')) SET @allowed=1;
 IF EXISTS(SELECT 1 FROM security.UserRole ur JOIN core.School s ON s.SchoolId=@SchoolId JOIN security.RolePermissionScope ps ON ps.UserRoleId=ur.UserRoleId JOIN security.Permission p ON p.PermissionId=ps.PermissionId AND p.Code=@PermissionCode WHERE ur.UserId=@UserId AND ur.Status='active' AND ur.ValidFrom<=@now AND (ur.ValidTo IS NULL OR ur.ValidTo>@now) AND (ur.SchoolId=@SchoolId OR (ur.SchoolId IS NULL AND ur.OrganizationId=s.OrganizationId)) AND ps.Effect='deny' AND ps.ValidFrom<=@now AND (ps.ValidTo IS NULL OR ps.ValidTo>@now)) RETURN 0;
 RETURN @allowed;
END;
GO
CREATE OR ALTER TRIGGER assessment.TR_Publication_Seal ON assessment.GradePublication AFTER UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM deleted d LEFT JOIN inserted i ON i.GradePublicationId=d.GradePublicationId WHERE i.GradePublicationId IS NULL OR i.SchoolId<>d.SchoolId OR i.GradebookId<>d.GradebookId OR i.VersionNo<>d.VersionNo OR i.PublishedByUserId<>d.PublishedByUserId OR i.PublishedAtUtc<>d.PublishedAtUtc OR (d.SealedAtUtc IS NOT NULL AND (i.SealedAtUtc IS NULL OR i.SealedAtUtc<>d.SealedAtUtc OR i.SnapshotHash<>d.SnapshotHash))) THROW 51600,'Publication identity and sealed content cannot be changed.',1;
END;
GO
CREATE OR ALTER TRIGGER assessment.TR_PublishedGrade_Seal ON assessment.PublishedGrade AFTER INSERT AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM inserted i JOIN assessment.GradePublication p WITH(UPDLOCK,HOLDLOCK) ON p.GradePublicationId=i.GradePublicationId WHERE p.SealedAtUtc IS NOT NULL) THROW 51601,'Cannot append to a sealed publication.',1;
END;
GO
CREATE OR ALTER PROCEDURE assessment.TransitionGradebook
 @SchoolId uniqueidentifier,@GradebookId uniqueidentifier,@ActorUserId uniqueidentifier,@ExpectedRevision int,@ToStatus varchar(20),@Note nvarchar(2000)=NULL
AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;
 DECLARE @from varchar(20),@revision int,@permission varchar(120);
 BEGIN TRY
  BEGIN TRANSACTION;
  SELECT @from=Status,@revision=Revision FROM assessment.Gradebook WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@SchoolId AND GradebookId=@GradebookId;
  IF @from IS NULL OR @revision<>@ExpectedRevision THROW 51602,'Gradebook not found or stale revision.',1;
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
  IF @status IS NULL OR @status<>'approved' OR @revision<>@ExpectedRevision THROW 51606,'Approved gradebook with current revision required.',1;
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
CREATE OR ALTER PROCEDURE assessment.RequestGradebookReopen @SchoolId uniqueidentifier,@GradebookId uniqueidentifier,@ActorUserId uniqueidentifier,@Reason nvarchar(2000)
AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;
 BEGIN TRY
  BEGIN TRANSACTION;
  IF NULLIF(LTRIM(RTRIM(@Reason)),N'') IS NULL THROW 51610,'A reason is required.',1;
  IF security.HasSchoolPermission(@ActorUserId,@SchoolId,'grades.enter')=0 AND security.HasSchoolPermission(@ActorUserId,@SchoolId,'grades.reopen')=0 THROW 51603,'Permission denied.',1;
  IF NOT EXISTS(SELECT 1 FROM assessment.Gradebook WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@SchoolId AND GradebookId=@GradebookId AND Status='locked') THROW 51611,'Only a locked gradebook may be reopened.',1;
  INSERT assessment.ReopenRequest(SchoolId,GradebookId,RequestedByUserId,Reason) VALUES(@SchoolId,@GradebookId,@ActorUserId,@Reason);
  COMMIT;
 END TRY BEGIN CATCH IF @@TRANCOUNT>0 ROLLBACK; THROW; END CATCH;
END;
GO
CREATE OR ALTER PROCEDURE assessment.DecideGradebookReopen @SchoolId uniqueidentifier,@ReopenRequestId uniqueidentifier,@ActorUserId uniqueidentifier,@Approve bit,@Note nvarchar(2000)
AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;
 DECLARE @book uniqueidentifier,@requester uniqueidentifier,@revision int;
 BEGIN TRY
  BEGIN TRANSACTION;
  IF @Approve IS NULL OR NULLIF(LTRIM(RTRIM(@Note)),N'') IS NULL THROW 51610,'Decision and note required.',1;
  IF security.HasSchoolPermission(@ActorUserId,@SchoolId,'grades.reopen')=0 THROW 51603,'Permission denied.',1;
  SELECT @book=GradebookId,@requester=RequestedByUserId FROM assessment.ReopenRequest WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@SchoolId AND ReopenRequestId=@ReopenRequestId AND Status='submitted';
  IF @book IS NULL OR @requester=@ActorUserId THROW 51612,'Pending request and independent approver required.',1;
  SELECT @revision=Revision FROM assessment.Gradebook WITH(UPDLOCK,HOLDLOCK) WHERE GradebookId=@book AND Status='locked';
  IF @revision IS NULL THROW 51611,'Gradebook must remain locked.',1;
  UPDATE assessment.ReopenRequest SET Status=CASE WHEN @Approve=1 THEN 'approved' ELSE 'rejected' END,DecidedByUserId=@ActorUserId,DecidedAtUtc=SYSUTCDATETIME(),DecisionNote=LEFT(@Note,2000) WHERE ReopenRequestId=@ReopenRequestId;
  IF @Approve=1 BEGIN
   UPDATE assessment.Gradebook SET Status='returned',LockedAtUtc=NULL,Revision=Revision+1 WHERE GradebookId=@book;
   INSERT assessment.GradebookWorkflowEvent(SchoolId,GradebookId,ActorUserId,FromStatus,ToStatus,Note,Revision) VALUES(@SchoolId,@book,@ActorUserId,'locked','returned',@Note,@revision+1);
  END;
  COMMIT;
 END TRY BEGIN CATCH IF @@TRANCOUNT>0 ROLLBACK; THROW; END CATCH;
END;
GO
-- This role is for a trusted backend service, never browser/end-user SQL connections.
-- Identity binding, student/teacher assignment authorization and tenant-filtered reads are backend contracts.
DENY INSERT,UPDATE,DELETE ON assessment.GradePublication TO awn_backend;
DENY INSERT,UPDATE,DELETE ON assessment.PublishedGrade TO awn_backend;
DENY INSERT,UPDATE,DELETE ON assessment.GradebookWorkflowEvent TO awn_backend;
DENY INSERT,UPDATE,DELETE ON assessment.ReopenRequest TO awn_backend;
DENY INSERT,UPDATE,DELETE ON assessment.Gradebook TO awn_backend;
DENY UPDATE,DELETE ON audit.AuditEvent TO awn_backend;
GRANT EXECUTE ON assessment.TransitionGradebook TO awn_backend;
GRANT EXECUTE ON assessment.PublishGradebook TO awn_backend;
GRANT EXECUTE ON assessment.RequestGradebookReopen TO awn_backend;
GRANT EXECUTE ON assessment.DecideGradebookReopen TO awn_backend;
GO
