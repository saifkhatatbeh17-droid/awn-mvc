SET XACT_ABORT ON;
SET NOCOUNT ON;

CREATE TABLE finance.CommandResult(
 SchoolId uniqueidentifier NOT NULL,
 RequestId uniqueidentifier NOT NULL,
 ActorUserId uniqueidentifier NOT NULL,
 Operation varchar(40) NOT NULL,
 PayloadHash binary(32) NOT NULL,
 ResultId uniqueidentifier NOT NULL,
 CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_FinanceCommand_Created DEFAULT SYSUTCDATETIME(),
 CONSTRAINT PK_FinanceCommand PRIMARY KEY(SchoolId,RequestId),
 CONSTRAINT FK_FinanceCommand_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 CONSTRAINT FK_FinanceCommand_Actor FOREIGN KEY(ActorUserId) REFERENCES security.UserAccount(UserId)
);
CREATE TABLE finance.ApprovalRequest(
 ApprovalRequestId uniqueidentifier NOT NULL CONSTRAINT DF_FinanceApproval_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,
 ChargeId uniqueidentifier NOT NULL,
 PaymentId uniqueidentifier NULL,
 RequestType varchar(24) NOT NULL,
 Amount decimal(19,4) NOT NULL,
 Reason nvarchar(1000) NOT NULL,
 RequestedByUserId uniqueidentifier NOT NULL,
 CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_FinanceApproval_Created DEFAULT SYSUTCDATETIME(),
 Status varchar(20) NOT NULL CONSTRAINT DF_FinanceApproval_Status DEFAULT 'pending',
 DecidedByUserId uniqueidentifier NULL,
 DecidedAtUtc datetime2(3) NULL,
 DecisionNote nvarchar(1000) NULL,
 RowVersion rowversion NOT NULL,
 CONSTRAINT PK_FinanceApproval PRIMARY KEY(ApprovalRequestId),
 CONSTRAINT UQ_FinanceApproval_Scope UNIQUE(SchoolId,ApprovalRequestId),
 CONSTRAINT FK_FinanceApproval_Charge FOREIGN KEY(SchoolId,ChargeId) REFERENCES finance.Charge(SchoolId,ChargeId),
 CONSTRAINT FK_FinanceApproval_Payment FOREIGN KEY(SchoolId,PaymentId) REFERENCES finance.Payment(SchoolId,PaymentId),
 CONSTRAINT FK_FinanceApproval_Maker FOREIGN KEY(RequestedByUserId) REFERENCES security.UserAccount(UserId),
 CONSTRAINT FK_FinanceApproval_Checker FOREIGN KEY(DecidedByUserId) REFERENCES security.UserAccount(UserId),
 CONSTRAINT CK_FinanceApproval_Type CHECK((RequestType IN('discount','cancel_charge') AND PaymentId IS NULL) OR(RequestType='refund' AND PaymentId IS NOT NULL)),
 CONSTRAINT CK_FinanceApproval_Amount CHECK(Amount>0),
 CONSTRAINT CK_FinanceApproval_Reason CHECK(LEN(LTRIM(RTRIM(Reason)))>0),
 CONSTRAINT CK_FinanceApproval_Decision CHECK(
  (Status='pending' AND DecidedByUserId IS NULL AND DecidedAtUtc IS NULL AND DecisionNote IS NULL)
  OR(Status IN('approved','rejected') AND DecidedByUserId IS NOT NULL AND DecidedAtUtc IS NOT NULL AND DecisionNote IS NOT NULL AND LEN(LTRIM(RTRIM(DecisionNote)))>0 AND RequestedByUserId<>DecidedByUserId))
);
CREATE INDEX IX_FinanceApproval_Status ON finance.ApprovalRequest(SchoolId,Status,CreatedAtUtc) INCLUDE(ChargeId,RequestType,Amount);
INSERT security.Permission(Code,Description) SELECT 'finance.approve',N'اعتماد الخصومات والإرجاع وإلغاء الرسوم بفصل المعد عن المعتمد' WHERE NOT EXISTS(SELECT 1 FROM security.Permission WHERE Code='finance.approve');
INSERT security.RolePermission(RoleId,PermissionId)
SELECT r.RoleId,p.PermissionId FROM security.Role r CROSS JOIN security.Permission p
WHERE r.Code='principal' AND p.Code IN('finance.approve','finance.read') AND NOT EXISTS(SELECT 1 FROM security.RolePermission x WHERE x.RoleId=r.RoleId AND x.PermissionId=p.PermissionId);

GO

EXEC(N'CREATE OR ALTER TRIGGER finance.TR_ApprovalRequest_History ON finance.ApprovalRequest AFTER UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM deleted d LEFT JOIN inserted i ON i.ApprovalRequestId=d.ApprovalRequestId WHERE i.ApprovalRequestId IS NULL OR d.Status<>''pending'' OR i.Status NOT IN(''approved'',''rejected'') OR i.SchoolId<>d.SchoolId OR i.ChargeId<>d.ChargeId OR ISNULL(CONVERT(varchar(36),i.PaymentId),'''')<>ISNULL(CONVERT(varchar(36),d.PaymentId),'''') OR i.RequestType<>d.RequestType OR i.Amount<>d.Amount OR i.Reason<>d.Reason OR i.RequestedByUserId<>d.RequestedByUserId OR i.CreatedAtUtc<>d.CreatedAtUtc)
 THROW 52101,''Finance approval history is immutable.'',1;
END;');

GO

EXEC(N'-- This module owns the privileged append; the runtime cannot directly insert reversals.
CREATE OR ALTER PROCEDURE finance.PostApprovedRefund @SchoolId uniqueidentifier,@RequestId uniqueidentifier,@ActorUserId uniqueidentifier
AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;
 DECLARE @payment uniqueidentifier,@amount decimal(19,4),@reason nvarchar(1000),@original decimal(19,4),@reversed decimal(19,4);
 IF @@TRANCOUNT=0 THROW 52102,''Refund requires the approval transaction.'',1;
 IF security.HasSchoolPermission(@ActorUserId,@SchoolId,''finance.approve'')=0 THROW 52103,''Independent finance approval permission required.'',1;
 SELECT @payment=PaymentId,@amount=Amount,@reason=Reason FROM finance.ApprovalRequest WITH(UPDLOCK,HOLDLOCK)
 WHERE SchoolId=@SchoolId AND ApprovalRequestId=@RequestId AND RequestType=''refund'' AND Status=''approved'' AND DecidedByUserId=@ActorUserId AND RequestedByUserId<>@ActorUserId;
 IF @payment IS NULL THROW 52104,''Approved refund request required.'',1;
 IF EXISTS(SELECT 1 FROM finance.PaymentReversal WHERE PaymentReversalId=@RequestId) RETURN;
 SELECT @original=Amount FROM finance.Payment WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@SchoolId AND PaymentId=@payment;
 SELECT @reversed=COALESCE(SUM(Amount),0) FROM finance.PaymentReversal WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@SchoolId AND PaymentId=@payment;
 IF @original IS NULL OR @reversed+@amount>@original THROW 52105,''Refund exceeds remaining paid amount.'',1;
 INSERT finance.PaymentReversal(PaymentReversalId,SchoolId,PaymentId,Amount,Reason,ExternalReference,ApprovedByUserId)
 VALUES(@RequestId,@SchoolId,@payment,@amount,@reason,CONCAT(N''APPROVAL-'',CONVERT(nvarchar(36),@RequestId)),@ActorUserId);
 UPDATE finance.Payment SET Status=CASE WHEN @reversed+@amount=@original THEN ''refunded'' ELSE ''partially_refunded'' END WHERE SchoolId=@SchoolId AND PaymentId=@payment;
END;');

GO

GRANT SELECT,INSERT ON finance.CommandResult TO awn_backend;
DENY UPDATE,DELETE ON finance.CommandResult TO awn_backend;
GRANT SELECT,INSERT,UPDATE ON finance.ApprovalRequest TO awn_backend;
DENY DELETE ON finance.ApprovalRequest TO awn_backend;
GRANT EXECUTE ON finance.PostApprovedRefund TO awn_backend;
-- The application's financial policy now requires independent principal approval.
DENY EXECUTE ON finance.ReversePayment TO awn_backend;
