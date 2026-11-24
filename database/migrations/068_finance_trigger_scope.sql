SET XACT_ABORT ON;
SET NOCOUNT ON;
GO
-- The fee triggers (migration 008) re-checked every charge, installment and payment of the school on each write,
-- and an installment's payments were found without an index. A school year of 762 students has about 3,800
-- installments: the cashier's 300th payment took ten seconds and each one took longer than the last.
-- The rules are unchanged; each is now checked for the rows the write touched, which is enough because every
-- earlier write was already checked.
CREATE INDEX IX_PaymentAttempt_Installment ON finance.PaymentAttempt(InstallmentId) INCLUDE(SchoolId,Amount,CurrencyCode,Status);
CREATE INDEX IX_Payment_Attempt ON finance.Payment(PaymentAttemptId) INCLUDE(SchoolId,Amount,CurrencyCode);
CREATE INDEX IX_PaymentReversal_Payment ON finance.PaymentReversal(PaymentId) INCLUDE(SchoolId,Amount);
CREATE INDEX IX_ChargeAdjustment_Charge ON finance.ChargeAdjustment(ChargeId) INCLUDE(SchoolId,AdjustmentType,Amount);
CREATE INDEX IX_Installment_Charge ON finance.Installment(ChargeId) INCLUDE(SchoolId,Amount,Status);
GO
CREATE OR ALTER TRIGGER finance.TR_Payment_DomainIntegrity ON finance.Payment AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 DECLARE @installments table(InstallmentId uniqueidentifier PRIMARY KEY);
 INSERT @installments SELECT a.InstallmentId FROM finance.PaymentAttempt a WHERE a.PaymentAttemptId IN(SELECT PaymentAttemptId FROM inserted UNION SELECT PaymentAttemptId FROM deleted) GROUP BY a.InstallmentId;
 IF EXISTS(SELECT 1 FROM inserted i JOIN finance.Payment x WITH (UPDLOCK,HOLDLOCK) ON x.PaymentId=i.PaymentId JOIN finance.PaymentAttempt a WITH (UPDLOCK,HOLDLOCK) ON a.PaymentAttemptId=x.PaymentAttemptId
   WHERE x.CurrencyCode<>a.CurrencyCode OR x.Amount<>a.Amount OR a.Status NOT IN ('settled','refunded')) THROW 51509, 'PaymentSettlement: operation violates the invariant.',1;
 IF EXISTS(SELECT 1 FROM inserted i JOIN finance.Payment x WITH (UPDLOCK,HOLDLOCK) ON x.PaymentId=i.PaymentId
   CROSS APPLY(SELECT SUM(r.Amount) total FROM finance.PaymentReversal r WITH (UPDLOCK,HOLDLOCK) WHERE r.SchoolId=x.SchoolId AND r.PaymentId=x.PaymentId) r WHERE r.total>x.Amount) THROW 51510, 'ReversalTotal: operation violates the invariant.',1;
 IF EXISTS(SELECT 1 FROM @installments c JOIN finance.Installment x WITH (UPDLOCK,HOLDLOCK) ON x.InstallmentId=c.InstallmentId
   OUTER APPLY(SELECT SUM(p.Amount-COALESCE(r.total,0)) total FROM finance.PaymentAttempt a WITH (UPDLOCK,HOLDLOCK) JOIN finance.Payment p WITH (UPDLOCK,HOLDLOCK) ON p.PaymentAttemptId=a.PaymentAttemptId
     OUTER APPLY(SELECT SUM(r.Amount) total FROM finance.PaymentReversal r WITH (UPDLOCK,HOLDLOCK) WHERE r.SchoolId=p.SchoolId AND r.PaymentId=p.PaymentId) r WHERE a.SchoolId=x.SchoolId AND a.InstallmentId=x.InstallmentId) p
   WHERE COALESCE(p.total,0)>x.Amount OR (x.Status='cancelled' AND COALESCE(p.total,0)>0)) THROW 51512, 'InstallmentSettlement: operation violates the invariant.',1;
END;
GO
CREATE OR ALTER TRIGGER finance.TR_PaymentAttempt_DomainIntegrity ON finance.PaymentAttempt AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 DECLARE @installments table(InstallmentId uniqueidentifier PRIMARY KEY);
 INSERT @installments SELECT InstallmentId FROM inserted UNION SELECT InstallmentId FROM deleted;
 IF EXISTS(SELECT 1 FROM inserted n JOIN finance.PaymentAttempt x WITH (UPDLOCK,HOLDLOCK) ON x.PaymentAttemptId=n.PaymentAttemptId JOIN finance.Installment i WITH (UPDLOCK,HOLDLOCK) ON i.InstallmentId=x.InstallmentId JOIN finance.Charge c WITH (UPDLOCK,HOLDLOCK) ON c.ChargeId=i.ChargeId
   WHERE x.CurrencyCode<>c.CurrencyCode) THROW 51508, 'AttemptCurrency: operation violates the invariant.',1;
 IF EXISTS(SELECT 1 FROM inserted n JOIN finance.Payment x WITH (UPDLOCK,HOLDLOCK) ON x.PaymentAttemptId=n.PaymentAttemptId JOIN finance.PaymentAttempt a WITH (UPDLOCK,HOLDLOCK) ON a.PaymentAttemptId=x.PaymentAttemptId
   WHERE x.CurrencyCode<>a.CurrencyCode OR x.Amount<>a.Amount OR a.Status NOT IN ('settled','refunded')) THROW 51509, 'PaymentSettlement: operation violates the invariant.',1;
 IF EXISTS(SELECT 1 FROM @installments c JOIN finance.Installment x WITH (UPDLOCK,HOLDLOCK) ON x.InstallmentId=c.InstallmentId
   OUTER APPLY(SELECT SUM(p.Amount-COALESCE(r.total,0)) total FROM finance.PaymentAttempt a WITH (UPDLOCK,HOLDLOCK) JOIN finance.Payment p WITH (UPDLOCK,HOLDLOCK) ON p.PaymentAttemptId=a.PaymentAttemptId
     OUTER APPLY(SELECT SUM(r.Amount) total FROM finance.PaymentReversal r WITH (UPDLOCK,HOLDLOCK) WHERE r.SchoolId=p.SchoolId AND r.PaymentId=p.PaymentId) r WHERE a.SchoolId=x.SchoolId AND a.InstallmentId=x.InstallmentId) p
   WHERE COALESCE(p.total,0)>x.Amount OR (x.Status='cancelled' AND COALESCE(p.total,0)>0)) THROW 51512, 'InstallmentSettlement: operation violates the invariant.',1;
END;
GO
CREATE OR ALTER TRIGGER finance.TR_Installment_DomainIntegrity ON finance.Installment AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 DECLARE @charges table(ChargeId uniqueidentifier PRIMARY KEY);
 INSERT @charges SELECT ChargeId FROM inserted UNION SELECT ChargeId FROM deleted;
 IF EXISTS(SELECT 1 FROM inserted n JOIN finance.PaymentAttempt x WITH (UPDLOCK,HOLDLOCK) ON x.InstallmentId=n.InstallmentId JOIN finance.Installment i WITH (UPDLOCK,HOLDLOCK) ON i.InstallmentId=x.InstallmentId JOIN finance.Charge c WITH (UPDLOCK,HOLDLOCK) ON c.ChargeId=i.ChargeId
   WHERE x.CurrencyCode<>c.CurrencyCode) THROW 51508, 'AttemptCurrency: operation violates the invariant.',1;
 IF EXISTS(SELECT 1 FROM @charges k JOIN finance.Charge x WITH (UPDLOCK,HOLDLOCK) ON x.ChargeId=k.ChargeId
   OUTER APPLY(SELECT SUM(CASE WHEN a.AdjustmentType='debit_correction' THEN a.Amount ELSE -a.Amount END) total FROM finance.ChargeAdjustment a WITH (UPDLOCK,HOLDLOCK) WHERE a.SchoolId=x.SchoolId AND a.ChargeId=x.ChargeId) a
   OUTER APPLY(SELECT SUM(i.Amount) total FROM finance.Installment i WITH (UPDLOCK,HOLDLOCK) WHERE i.SchoolId=x.SchoolId AND i.ChargeId=x.ChargeId AND i.Status<>'cancelled') i
   WHERE x.Amount+COALESCE(a.total,0)<0 OR COALESCE(i.total,0)>x.Amount+COALESCE(a.total,0)) THROW 51511, 'InstallmentBudget: operation violates the invariant.',1;
 IF EXISTS(SELECT 1 FROM inserted n JOIN finance.Installment x WITH (UPDLOCK,HOLDLOCK) ON x.InstallmentId=n.InstallmentId
   OUTER APPLY(SELECT SUM(p.Amount-COALESCE(r.total,0)) total FROM finance.PaymentAttempt a WITH (UPDLOCK,HOLDLOCK) JOIN finance.Payment p WITH (UPDLOCK,HOLDLOCK) ON p.PaymentAttemptId=a.PaymentAttemptId
     OUTER APPLY(SELECT SUM(r.Amount) total FROM finance.PaymentReversal r WITH (UPDLOCK,HOLDLOCK) WHERE r.SchoolId=p.SchoolId AND r.PaymentId=p.PaymentId) r WHERE a.SchoolId=x.SchoolId AND a.InstallmentId=x.InstallmentId) p
   WHERE COALESCE(p.total,0)>x.Amount OR (x.Status='cancelled' AND COALESCE(p.total,0)>0)) THROW 51512, 'InstallmentSettlement: operation violates the invariant.',1;
END;
GO
CREATE OR ALTER TRIGGER finance.TR_Charge_DomainIntegrity ON finance.Charge AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM inserted n JOIN finance.Installment i WITH (UPDLOCK,HOLDLOCK) ON i.ChargeId=n.ChargeId JOIN finance.PaymentAttempt x WITH (UPDLOCK,HOLDLOCK) ON x.InstallmentId=i.InstallmentId JOIN finance.Charge c WITH (UPDLOCK,HOLDLOCK) ON c.ChargeId=i.ChargeId
   WHERE x.CurrencyCode<>c.CurrencyCode) THROW 51508, 'AttemptCurrency: operation violates the invariant.',1;
 IF EXISTS(SELECT 1 FROM inserted n JOIN finance.Charge x WITH (UPDLOCK,HOLDLOCK) ON x.ChargeId=n.ChargeId
   OUTER APPLY(SELECT SUM(CASE WHEN a.AdjustmentType='debit_correction' THEN a.Amount ELSE -a.Amount END) total FROM finance.ChargeAdjustment a WITH (UPDLOCK,HOLDLOCK) WHERE a.SchoolId=x.SchoolId AND a.ChargeId=x.ChargeId) a
   OUTER APPLY(SELECT SUM(i.Amount) total FROM finance.Installment i WITH (UPDLOCK,HOLDLOCK) WHERE i.SchoolId=x.SchoolId AND i.ChargeId=x.ChargeId AND i.Status<>'cancelled') i
   WHERE x.Amount+COALESCE(a.total,0)<0 OR COALESCE(i.total,0)>x.Amount+COALESCE(a.total,0)) THROW 51511, 'InstallmentBudget: operation violates the invariant.',1;
END;
GO
CREATE OR ALTER TRIGGER finance.TR_ChargeAdjustment_DomainIntegrity ON finance.ChargeAdjustment AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM finance.Charge x WITH (UPDLOCK,HOLDLOCK)
   OUTER APPLY(SELECT SUM(CASE WHEN a.AdjustmentType='debit_correction' THEN a.Amount ELSE -a.Amount END) total FROM finance.ChargeAdjustment a WITH (UPDLOCK,HOLDLOCK) WHERE a.SchoolId=x.SchoolId AND a.ChargeId=x.ChargeId) a
   OUTER APPLY(SELECT SUM(i.Amount) total FROM finance.Installment i WITH (UPDLOCK,HOLDLOCK) WHERE i.SchoolId=x.SchoolId AND i.ChargeId=x.ChargeId AND i.Status<>'cancelled') i
   WHERE x.ChargeId IN(SELECT ChargeId FROM inserted UNION SELECT ChargeId FROM deleted) AND (x.Amount+COALESCE(a.total,0)<0 OR COALESCE(i.total,0)>x.Amount+COALESCE(a.total,0)))
  THROW 51511, 'InstallmentBudget: operation violates the invariant.',1;
END;
GO
CREATE OR ALTER TRIGGER finance.TR_PaymentReversal_DomainIntegrity ON finance.PaymentReversal AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 DECLARE @payments table(PaymentId uniqueidentifier PRIMARY KEY);
 INSERT @payments SELECT PaymentId FROM inserted UNION SELECT PaymentId FROM deleted;
 DECLARE @installments table(InstallmentId uniqueidentifier PRIMARY KEY);
 INSERT @installments SELECT a.InstallmentId FROM @payments k JOIN finance.Payment p ON p.PaymentId=k.PaymentId JOIN finance.PaymentAttempt a ON a.PaymentAttemptId=p.PaymentAttemptId GROUP BY a.InstallmentId;
 IF EXISTS(SELECT 1 FROM @payments k JOIN finance.Payment x WITH (UPDLOCK,HOLDLOCK) ON x.PaymentId=k.PaymentId
   CROSS APPLY(SELECT SUM(r.Amount) total FROM finance.PaymentReversal r WITH (UPDLOCK,HOLDLOCK) WHERE r.SchoolId=x.SchoolId AND r.PaymentId=x.PaymentId) r WHERE r.total>x.Amount) THROW 51510, 'ReversalTotal: operation violates the invariant.',1;
 IF EXISTS(SELECT 1 FROM @installments c JOIN finance.Installment x WITH (UPDLOCK,HOLDLOCK) ON x.InstallmentId=c.InstallmentId
   OUTER APPLY(SELECT SUM(p.Amount-COALESCE(r.total,0)) total FROM finance.PaymentAttempt a WITH (UPDLOCK,HOLDLOCK) JOIN finance.Payment p WITH (UPDLOCK,HOLDLOCK) ON p.PaymentAttemptId=a.PaymentAttemptId
     OUTER APPLY(SELECT SUM(r.Amount) total FROM finance.PaymentReversal r WITH (UPDLOCK,HOLDLOCK) WHERE r.SchoolId=p.SchoolId AND r.PaymentId=p.PaymentId) r WHERE a.SchoolId=x.SchoolId AND a.InstallmentId=x.InstallmentId) p
   WHERE COALESCE(p.total,0)>x.Amount OR (x.Status='cancelled' AND COALESCE(p.total,0)>0)) THROW 51512, 'InstallmentSettlement: operation violates the invariant.',1;
END;
GO
