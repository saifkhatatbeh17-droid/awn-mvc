SET XACT_ABORT ON;
SET NOCOUNT ON;
-- Messaging has its own permission: communications.manage stays withdrawn from guardians (007).
-- Who may write to whom is decided for each participant by the application.
IF NOT EXISTS(SELECT 1 FROM security.Permission WHERE Code='communications.send')
    INSERT security.Permission(Code,Description) VALUES('communications.send',N'إرسال الرسائل إلى جهات الاتصال المسموحة داخل المدرسة');
INSERT security.RolePermission(RoleId,PermissionId)
SELECT r.RoleId,p.PermissionId FROM security.Role r CROSS JOIN security.Permission p
WHERE r.Code IN('admin','principal','supervisor','teacher','student','parent') AND p.Code='communications.send'
  AND NOT EXISTS(SELECT 1 FROM security.RolePermission rp WHERE rp.RoleId=r.RoleId AND rp.PermissionId=p.PermissionId);
GO
-- The makers of a payroll run come from the immutable audit trail; a second account of the same person is the same maker.
CREATE OR ALTER FUNCTION hr.IsPayrollPreparer(@SchoolId uniqueidentifier,@PayrollRunId uniqueidentifier,@UserId uniqueidentifier)
RETURNS bit AS
BEGIN
 IF EXISTS(
  SELECT 1 FROM audit.AuditEvent e
  JOIN security.UserAccount reviewer ON reviewer.UserId=@UserId
  LEFT JOIN security.UserAccount maker ON maker.UserId=e.ActorUserId
  WHERE e.SchoolId=@SchoolId AND e.EntityType='hr.PayrollRun' AND e.EntityId=CONVERT(nvarchar(36),@PayrollRunId)
    AND e.ActionCode IN('payroll.run.created','payroll.calculated','payroll.run.submitted')
    AND (e.ActorUserId=@UserId OR maker.PersonId=reviewer.PersonId)) RETURN 1;
 RETURN 0;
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
 IF hr.IsPayrollPreparer(@SchoolId,@PayrollRunId,@ActorUserId)=1 THROW 53110,'Payroll approval requires a person who did not prepare the run.',1;
 UPDATE hr.PayrollRun SET Status='approved',ApprovedByUserId=@ActorUserId,ApprovedAtUtc=SYSUTCDATETIME() WHERE SchoolId=@SchoolId AND PayrollRunId=@PayrollRunId;
 INSERT audit.AuditEvent(OrganizationId,SchoolId,ActorUserId,ActionCode,EntityType,EntityId,Outcome) SELECT OrganizationId,@SchoolId,@ActorUserId,'payroll.approved','hr.PayrollRun',CONVERT(nvarchar(36),@PayrollRunId),'success' FROM core.School WHERE SchoolId=@SchoolId;
 COMMIT;
 END TRY BEGIN CATCH IF @@TRANCOUNT>0 ROLLBACK; THROW; END CATCH;
END;
GO
-- Direct writes to these two tables stay denied to awn_backend (021). These are the missing owned commands;
-- each runs inside the transaction of the service, which also writes the audit event.
CREATE OR ALTER PROCEDURE hr.MarkPayrollCalculated @SchoolId uniqueidentifier,@PayrollRunId uniqueidentifier,@ActorUserId uniqueidentifier
AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;
 IF @@TRANCOUNT=0 THROW 53111,'Payroll calculation requires its transaction.',1;
 IF security.HasSchoolPermission(@ActorUserId,@SchoolId,'payroll.manage')=0 THROW 52406,'Payroll permission required.',1;
 UPDATE hr.PayrollRun SET Status='calculated' WHERE SchoolId=@SchoolId AND PayrollRunId=@PayrollRunId AND Status IN('draft','calculated');
 IF @@ROWCOUNT<>1 THROW 53112,'Only a draft or calculated payroll can be calculated.',1;
END;
GO
CREATE OR ALTER PROCEDURE learning.ScheduleVisit
 @SchoolId uniqueidentifier,@VisitId uniqueidentifier,@RubricId uniqueidentifier,@EmployeeId uniqueidentifier,
 @ActorUserId uniqueidentifier,@ScheduledAtUtc datetime2(3),@DurationMinutes int
AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;
 IF @@TRANCOUNT=0 THROW 52412,'A visit command requires its transaction.',1;
 IF security.HasSchoolPermission(@ActorUserId,@SchoolId,'supervision.manage')=0 THROW 52403,'Supervisor permission required.',1;
 INSERT learning.SupervisoryVisit(SupervisoryVisitId,SchoolId,RubricId,EmployeeId,SupervisorUserId,ScheduledAtUtc,DurationMinutes)
 VALUES(@VisitId,@SchoolId,@RubricId,@EmployeeId,@ActorUserId,@ScheduledAtUtc,@DurationMinutes);
END;
GO
CREATE OR ALTER PROCEDURE learning.ReviseCompletedVisit
 @SchoolId uniqueidentifier,@VisitId uniqueidentifier,@NewVisitId uniqueidentifier,@ActorUserId uniqueidentifier,@Reason nvarchar(3000)
AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;
 IF @@TRANCOUNT=0 THROW 52412,'A visit command requires its transaction.',1;
 IF security.HasSchoolPermission(@ActorUserId,@SchoolId,'supervision.manage')=0 THROW 52403,'Supervisor permission required.',1;
 INSERT learning.SupervisoryVisit(SupervisoryVisitId,SchoolId,RubricId,EmployeeId,SupervisorUserId,ScheduledAtUtc,Status,Recommendations,SupersedesVisitId,DurationMinutes)
 SELECT @NewVisitId,SchoolId,RubricId,EmployeeId,@ActorUserId,SYSUTCDATETIME(),'scheduled',@Reason,SupervisoryVisitId,DurationMinutes
 FROM learning.SupervisoryVisit WHERE SchoolId=@SchoolId AND SupervisoryVisitId=@VisitId AND Status='completed';
 IF @@ROWCOUNT<>1 THROW 52405,'Completed visit not found.',1;
END;
GO
CREATE OR ALTER PROCEDURE learning.SetVisitStatus
 @SchoolId uniqueidentifier,@VisitId uniqueidentifier,@ActorUserId uniqueidentifier,@Status varchar(20),@Recommendations nvarchar(3000)
AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;
 IF @@TRANCOUNT=0 THROW 52412,'A visit command requires its transaction.',1;
 IF security.HasSchoolPermission(@ActorUserId,@SchoolId,'supervision.manage')=0 THROW 52403,'Supervisor permission required.',1;
 IF @Status NOT IN('in_progress','completed','cancelled') THROW 52413,'Invalid visit status.',1;
 UPDATE learning.SupervisoryVisit
 SET Status=@Status,Recommendations=@Recommendations,CompletedAtUtc=CASE WHEN @Status='completed' THEN SYSUTCDATETIME() ELSE NULL END
 WHERE SchoolId=@SchoolId AND SupervisoryVisitId=@VisitId AND Status IN('scheduled','in_progress');
 IF @@ROWCOUNT<>1 THROW 52414,'Open visit not found.',1;
END;
GO
GRANT EXECUTE ON hr.IsPayrollPreparer TO awn_backend;
GRANT EXECUTE ON hr.MarkPayrollCalculated TO awn_backend;
GRANT EXECUTE ON learning.ScheduleVisit TO awn_backend;
GRANT EXECUTE ON learning.ReviseCompletedVisit TO awn_backend;
GRANT EXECUTE ON learning.SetVisitStatus TO awn_backend;
