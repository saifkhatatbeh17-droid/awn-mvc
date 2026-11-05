SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET XACT_ABORT ON;
GO
CREATE OR ALTER PROCEDURE finance.SettlePaymentAttempt @SchoolId uniqueidentifier,@PaymentAttemptId uniqueidentifier,@ActorUserId uniqueidentifier,@ProviderReference nvarchar(200)
AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;
 DECLARE @amount decimal(19,4),@currency char(3),@status varchar(20),@payment uniqueidentifier,@installment uniqueidentifier;
 BEGIN TRY
  BEGIN TRANSACTION;
  IF security.HasSchoolPermission(@ActorUserId,@SchoolId,'finance.manage')=0 THROW 51700,'Finance permission required.',1;
  SELECT @installment=InstallmentId FROM finance.PaymentAttempt WHERE SchoolId=@SchoolId AND PaymentAttemptId=@PaymentAttemptId;
  IF @installment IS NULL THROW 51701,'Payment attempt not found.',1;
  -- Serialize all settlements for one installment before changing any payment rows.
  SELECT @amount=Amount FROM finance.Installment WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@SchoolId AND InstallmentId=@installment AND Status<>'cancelled';
  IF @amount IS NULL THROW 51702,'Active installment required.',1;
  SELECT @amount=Amount,@currency=CurrencyCode,@status=Status FROM finance.PaymentAttempt WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@SchoolId AND PaymentAttemptId=@PaymentAttemptId;
  SELECT @payment=PaymentId FROM finance.Payment WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@SchoolId AND PaymentAttemptId=@PaymentAttemptId;
  IF @payment IS NOT NULL BEGIN
   IF NOT EXISTS(SELECT 1 FROM finance.Payment WHERE PaymentId=@payment AND ProviderReference=@ProviderReference) THROW 51703,'Idempotency conflict: provider reference differs.',1;
   COMMIT; SELECT @payment AS PaymentId; RETURN;
  END;
  IF NULLIF(LTRIM(RTRIM(@ProviderReference)),N'') IS NULL OR @status NOT IN ('created','pending','authorized','settled') THROW 51704,'Invalid settlement state or provider reference.',1;
  UPDATE finance.PaymentAttempt SET Status='settled',CompletedAtUtc=SYSUTCDATETIME(),ProviderReference=@ProviderReference WHERE PaymentAttemptId=@PaymentAttemptId;
  SET @payment=NEWID();
  INSERT finance.Payment(PaymentId,SchoolId,PaymentAttemptId,Amount,CurrencyCode,ProviderReference,SettledAtUtc) VALUES(@payment,@SchoolId,@PaymentAttemptId,@amount,@currency,@ProviderReference,SYSUTCDATETIME());
  INSERT audit.AuditEvent(OrganizationId,SchoolId,ActorUserId,ActionCode,EntityType,EntityId,Outcome) SELECT OrganizationId,@SchoolId,@ActorUserId,'payment.settled','finance.Payment',CONVERT(nvarchar(36),@payment),'success' FROM core.School WHERE SchoolId=@SchoolId;
  COMMIT; SELECT @payment AS PaymentId;
 END TRY BEGIN CATCH IF @@TRANCOUNT>0 ROLLBACK; THROW; END CATCH;
END;
GO
CREATE OR ALTER PROCEDURE finance.ReversePayment @SchoolId uniqueidentifier,@PaymentId uniqueidentifier,@ActorUserId uniqueidentifier,@Amount decimal(19,4),@Reason nvarchar(1000),@ExternalReference nvarchar(200)
AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;
 DECLARE @original decimal(19,4),@reversed decimal(19,4),@id uniqueidentifier,@installment uniqueidentifier;
 BEGIN TRY
  BEGIN TRANSACTION;
  IF security.HasSchoolPermission(@ActorUserId,@SchoolId,'finance.manage')=0 THROW 51700,'Finance permission required.',1;
  IF @Amount IS NULL OR @Amount<=0 OR NULLIF(LTRIM(RTRIM(@Reason)),N'') IS NULL OR NULLIF(LTRIM(RTRIM(@ExternalReference)),N'') IS NULL THROW 51705,'Positive amount, reason and idempotency reference required.',1;
  SELECT @installment=a.InstallmentId FROM finance.Payment p JOIN finance.PaymentAttempt a ON a.PaymentAttemptId=p.PaymentAttemptId WHERE p.SchoolId=@SchoolId AND p.PaymentId=@PaymentId;
  SELECT @original=Amount FROM finance.Installment WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@SchoolId AND InstallmentId=@installment;
  SET @original=NULL;
  SELECT @original=Amount FROM finance.Payment WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@SchoolId AND PaymentId=@PaymentId;
  IF @original IS NULL THROW 51706,'Payment not found.',1;
  SELECT @id=PaymentReversalId FROM finance.PaymentReversal WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@SchoolId AND PaymentId=@PaymentId AND ExternalReference=@ExternalReference;
  IF @id IS NOT NULL BEGIN
   IF NOT EXISTS(SELECT 1 FROM finance.PaymentReversal WHERE PaymentReversalId=@id AND Amount=@Amount AND Reason=@Reason) THROW 51703,'Idempotency conflict: reversal payload differs.',1;
   COMMIT; SELECT @id AS PaymentReversalId; RETURN;
  END;
  SELECT @reversed=COALESCE(SUM(Amount),0) FROM finance.PaymentReversal WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@SchoolId AND PaymentId=@PaymentId;
  IF @reversed+@Amount>@original THROW 51707,'Refund exceeds the remaining settled amount.',1;
  SET @id=NEWID();
  INSERT finance.PaymentReversal(PaymentReversalId,SchoolId,PaymentId,Amount,Reason,ExternalReference,ApprovedByUserId) VALUES(@id,@SchoolId,@PaymentId,@Amount,@Reason,@ExternalReference,@ActorUserId);
  UPDATE finance.Payment SET Status=CASE WHEN @reversed+@Amount=@original THEN 'refunded' ELSE 'partially_refunded' END WHERE PaymentId=@PaymentId;
  INSERT audit.AuditEvent(OrganizationId,SchoolId,ActorUserId,ActionCode,EntityType,EntityId,Outcome) SELECT OrganizationId,@SchoolId,@ActorUserId,'payment.reversed','finance.PaymentReversal',CONVERT(nvarchar(36),@id),'success' FROM core.School WHERE SchoolId=@SchoolId;
  COMMIT; SELECT @id AS PaymentReversalId;
 END TRY BEGIN CATCH IF @@TRANCOUNT>0 ROLLBACK; THROW; END CATCH;
END;
GO
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_PaymentReversal_Reference') CREATE UNIQUE INDEX UX_PaymentReversal_Reference ON finance.PaymentReversal(SchoolId,PaymentId,ExternalReference) WHERE ExternalReference IS NOT NULL;
DENY INSERT,UPDATE,DELETE ON finance.Payment TO awn_backend;
DENY INSERT,UPDATE,DELETE ON finance.PaymentReversal TO awn_backend;
GRANT EXECUTE ON finance.SettlePaymentAttempt TO awn_backend;
GRANT EXECUTE ON finance.ReversePayment TO awn_backend;
GO
