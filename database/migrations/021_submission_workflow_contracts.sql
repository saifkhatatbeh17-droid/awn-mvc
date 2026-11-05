SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET XACT_ABORT ON;
GO
BEGIN TRANSACTION;
ALTER TABLE learning.SupervisoryVisit ADD SupersedesVisitId uniqueidentifier NULL;
GO
ALTER TABLE learning.SupervisoryVisit ADD CONSTRAINT FK_Visit_Supersedes FOREIGN KEY(SchoolId,SupersedesVisitId) REFERENCES learning.SupervisoryVisit(SchoolId,SupervisoryVisitId);
CREATE UNIQUE INDEX UX_Visit_Supersedes ON learning.SupervisoryVisit(SchoolId,SupersedesVisitId) WHERE SupersedesVisitId IS NOT NULL;
COMMIT;
GO
CREATE OR ALTER TRIGGER assessment.TR_ExamQuestion_History ON assessment.ExamQuestion AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM (SELECT ExamId FROM inserted UNION SELECT ExamId FROM deleted) x JOIN assessment.Exam e WITH(UPDLOCK,HOLDLOCK) ON e.ExamId=x.ExamId WHERE e.Status<>'draft') THROW 52400,'Released exam structure is immutable; create a new exam.',1;
END;
GO
CREATE OR ALTER TRIGGER assessment.TR_Exam_History ON assessment.Exam AFTER UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM deleted d LEFT JOIN inserted i ON i.ExamId=d.ExamId WHERE d.Status<>'draft' AND (i.ExamId IS NULL OR i.Status='draft' OR i.TeachingAssignmentId<>d.TeachingAssignmentId OR i.Title<>d.Title OR i.OpensAtUtc<>d.OpensAtUtc OR i.ClosesAtUtc<>d.ClosesAtUtc OR i.DurationMinutes<>d.DurationMinutes OR i.MaximumAttempts<>d.MaximumAttempts OR i.SchoolId<>d.SchoolId)) THROW 52401,'Released exam identity and configuration are immutable.',1;
END;
GO
CREATE OR ALTER TRIGGER learning.TR_CompletedVisit_History ON learning.SupervisoryVisit AFTER UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM deleted WHERE Status='completed') THROW 52402,'Completed visits are historical; use CreateVisitCorrection.',1;
END;
GO
CREATE OR ALTER PROCEDURE learning.CreateVisitCorrection @SchoolId uniqueidentifier,@VisitId uniqueidentifier,@ActorUserId uniqueidentifier,@Reason nvarchar(2000)
AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;
 DECLARE @new uniqueidentifier=NEWID();
 BEGIN TRY
  BEGIN TRANSACTION;
  IF security.HasSchoolPermission(@ActorUserId,@SchoolId,'grades.review')=0 THROW 52403,'Supervisor permission required.',1;
  IF NULLIF(LTRIM(RTRIM(@Reason)),N'') IS NULL THROW 52404,'Correction reason required.',1;
  INSERT learning.SupervisoryVisit(SupervisoryVisitId,SchoolId,RubricId,EmployeeId,SupervisorUserId,ScheduledAtUtc,Status,Recommendations,SupersedesVisitId)
  SELECT @new,SchoolId,RubricId,EmployeeId,@ActorUserId,SYSUTCDATETIME(),'scheduled',@Reason,SupervisoryVisitId FROM learning.SupervisoryVisit WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@SchoolId AND SupervisoryVisitId=@VisitId AND Status='completed';
  IF @@ROWCOUNT<>1 THROW 52405,'Completed visit not found.',1;
  INSERT audit.AuditEvent(OrganizationId,SchoolId,ActorUserId,ActionCode,EntityType,EntityId,Outcome) SELECT OrganizationId,@SchoolId,@ActorUserId,'visit.correction.created','learning.SupervisoryVisit',CONVERT(nvarchar(36),@new),'success' FROM core.School WHERE SchoolId=@SchoolId;
  COMMIT; SELECT @new SupervisoryVisitId;
 END TRY BEGIN CATCH IF @@TRANCOUNT>0 ROLLBACK; THROW; END CATCH;
END;
GO
CREATE OR ALTER PROCEDURE hr.ApprovePayroll @SchoolId uniqueidentifier,@PayrollRunId uniqueidentifier,@ActorUserId uniqueidentifier
AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;
 BEGIN TRY
 BEGIN TRANSACTION;
 IF security.HasSchoolPermission(@ActorUserId,@SchoolId,'payroll.manage')=0 THROW 52406,'Payroll permission required.',1;
 IF NOT EXISTS(SELECT 1 FROM hr.PayrollRun WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@SchoolId AND PayrollRunId=@PayrollRunId AND Status='submitted') THROW 52407,'Submitted payroll required.',1;
 IF NOT EXISTS(SELECT 1 FROM hr.PayrollRunLine WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@SchoolId AND PayrollRunId=@PayrollRunId) THROW 52408,'Payroll has no lines.',1;
 UPDATE hr.PayrollRun SET Status='approved',ApprovedByUserId=@ActorUserId,ApprovedAtUtc=SYSUTCDATETIME() WHERE PayrollRunId=@PayrollRunId;
 INSERT audit.AuditEvent(OrganizationId,SchoolId,ActorUserId,ActionCode,EntityType,EntityId,Outcome) SELECT OrganizationId,@SchoolId,@ActorUserId,'payroll.approved','hr.PayrollRun',CONVERT(nvarchar(36),@PayrollRunId),'success' FROM core.School WHERE SchoolId=@SchoolId;
 COMMIT;
 END TRY BEGIN CATCH IF @@TRANCOUNT>0 ROLLBACK; THROW; END CATCH;
END;
GO
CREATE OR ALTER PROCEDURE hr.MarkPayrollPaid @SchoolId uniqueidentifier,@PayrollRunId uniqueidentifier,@ActorUserId uniqueidentifier
AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;
 BEGIN TRY
 BEGIN TRANSACTION;
 IF security.HasSchoolPermission(@ActorUserId,@SchoolId,'payroll.manage')=0 THROW 52406,'Payroll permission required.',1;
 UPDATE hr.PayrollRun WITH(UPDLOCK,HOLDLOCK) SET Status='paid' WHERE SchoolId=@SchoolId AND PayrollRunId=@PayrollRunId AND Status='approved' AND ApprovedByUserId IS NOT NULL AND ApprovedAtUtc IS NOT NULL;
 IF @@ROWCOUNT<>1 THROW 52409,'Approved payroll with approval identity required.',1;
 INSERT audit.AuditEvent(OrganizationId,SchoolId,ActorUserId,ActionCode,EntityType,EntityId,Outcome) SELECT OrganizationId,@SchoolId,@ActorUserId,'payroll.paid','hr.PayrollRun',CONVERT(nvarchar(36),@PayrollRunId),'success' FROM core.School WHERE SchoolId=@SchoolId;
 COMMIT;
 END TRY BEGIN CATCH IF @@TRANCOUNT>0 ROLLBACK; THROW; END CATCH;
END;
GO
CREATE OR ALTER PROCEDURE core.AssertOrganizationLicense @OrganizationId uniqueidentifier
AS
BEGIN
 SET NOCOUNT ON;
 -- No configured license means evaluation mode. Configured organizations fail closed.
 IF EXISTS(SELECT 1 FROM core.OrganizationLicense WHERE OrganizationId=@OrganizationId)
 AND NOT EXISTS(SELECT 1 FROM core.OrganizationLicense WHERE OrganizationId=@OrganizationId AND Status='active' AND CONVERT(date,SYSUTCDATETIME()) BETWEEN ValidFrom AND ValidTo)
 THROW 52410,'Organization license is expired, suspended or inactive.',1;
END;
GO
DENY INSERT,UPDATE,DELETE ON hr.PayrollRun TO awn_backend;
DENY INSERT,UPDATE,DELETE ON learning.SupervisoryVisit TO awn_backend;
GRANT EXECUTE ON hr.ApprovePayroll TO awn_backend;
GRANT EXECUTE ON hr.MarkPayrollPaid TO awn_backend;
GRANT EXECUTE ON learning.CreateVisitCorrection TO awn_backend;
GRANT EXECUTE ON core.AssertOrganizationLicense TO awn_backend;
GO
