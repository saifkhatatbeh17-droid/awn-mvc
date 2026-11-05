SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET NUMERIC_ROUNDABORT OFF;
GO
SET NOCOUNT ON;
SET XACT_ABORT ON;
-- Additive business invariants. Existing invalid records stop the migration.
IF DB_NAME() NOT IN (N'Awn',N'Awn_InstallValidation_20261030',N'Awn_BusinessRulesValidation_20261030')
 THROW 51100, 'Select an authorized Awn database before applying migration 006.', 1;
BEGIN TRY
 BEGIN TRANSACTION;
 IF EXISTS(SELECT 1 FROM core.AcademicTerm t JOIN core.SchoolYear y ON y.SchoolId=t.SchoolId AND y.SchoolYearId=t.SchoolYearId WHERE t.StartDate<y.StartDate OR t.EndDate>y.EndDate)
  THROW 51101, 'Existing terms fall outside their school year.',1;
 IF EXISTS(SELECT 1 FROM people.StudentEnrollment WHERE Status='active' GROUP BY SchoolId,StudentId,SchoolYearId HAVING COUNT(*)>1)
  THROW 51102, 'Existing duplicate active enrollments require review.',1;
 IF EXISTS(SELECT 1 FROM finance.Charge c JOIN finance.StudentFeeAccount a ON a.SchoolId=c.SchoolId AND a.StudentFeeAccountId=c.StudentFeeAccountId WHERE c.CurrencyCode<>a.CurrencyCode)
  THROW 51103, 'Existing charge/account currencies do not match.',1;
 IF EXISTS(SELECT 1 FROM assessment.GradingPolicy p OUTER APPLY (SELECT COUNT(*) AS N,COUNT(WeightPercent) AS W,SUM(WeightPercent) AS Total FROM assessment.GradingComponent c WHERE c.SchoolId=p.SchoolId AND c.GradingPolicyId=p.GradingPolicyId) w WHERE p.Status='approved' AND p.AssessmentMode='weighted' AND (w.N=0 OR w.N<>w.W OR w.Total<>100))
  THROW 51104, 'Existing approved weighted policies must total 100.',1;
 IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'people.StudentEnrollment') AND name=N'UX_Enrollment_OneActiveStudentYear')
  CREATE UNIQUE INDEX UX_Enrollment_OneActiveStudentYear ON people.StudentEnrollment(SchoolId,StudentId,SchoolYearId) WHERE Status='active';
 IF NOT EXISTS(SELECT 1 FROM sys.key_constraints WHERE parent_object_id=OBJECT_ID(N'finance.StudentFeeAccount') AND name=N'UQ_FeeAccount_ScopeCurrency')
  ALTER TABLE finance.StudentFeeAccount ADD CONSTRAINT UQ_FeeAccount_ScopeCurrency UNIQUE(SchoolId,StudentFeeAccountId,CurrencyCode);
 IF NOT EXISTS(SELECT 1 FROM sys.foreign_keys WHERE parent_object_id=OBJECT_ID(N'finance.Charge') AND name=N'FK_Charge_AccountCurrency')
  ALTER TABLE finance.Charge WITH CHECK ADD CONSTRAINT FK_Charge_AccountCurrency FOREIGN KEY(SchoolId,StudentFeeAccountId,CurrencyCode) REFERENCES finance.StudentFeeAccount(SchoolId,StudentFeeAccountId,CurrencyCode);
 EXEC(N'CREATE OR ALTER TRIGGER core.TR_AcademicTerm_YearBounds ON core.AcademicTerm AFTER INSERT, UPDATE AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM inserted t JOIN core.SchoolYear y WITH (UPDLOCK,HOLDLOCK) ON y.SchoolId=t.SchoolId AND y.SchoolYearId=t.SchoolYearId WHERE t.StartDate<y.StartDate OR t.EndDate>y.EndDate)
 THROW 51111, ''Academic term must be contained within its school year.'',1;
END;');
 EXEC(N'CREATE OR ALTER TRIGGER core.TR_SchoolYear_TermBounds ON core.SchoolYear AFTER UPDATE AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM inserted y JOIN core.AcademicTerm t WITH (UPDLOCK,HOLDLOCK) ON t.SchoolId=y.SchoolId AND t.SchoolYearId=y.SchoolYearId WHERE t.StartDate<y.StartDate OR t.EndDate>y.EndDate)
 THROW 51112, ''School year dates cannot exclude an existing term.'',1;
END;');
 EXEC(N'CREATE OR ALTER TRIGGER assessment.TR_GradingPolicy_ApprovedWeights ON assessment.GradingPolicy AFTER INSERT, UPDATE AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM inserted p OUTER APPLY (SELECT COUNT(*) AS N,COUNT(WeightPercent) AS W,SUM(WeightPercent) AS Total FROM assessment.GradingComponent c WITH (UPDLOCK,HOLDLOCK) WHERE c.SchoolId=p.SchoolId AND c.GradingPolicyId=p.GradingPolicyId) w WHERE p.Status=''approved'' AND p.AssessmentMode=''weighted'' AND (w.N=0 OR w.N<>w.W OR w.Total<>100))
 THROW 51113, ''Approved weighted policies require non-null component weights totaling exactly 100.'',1;
END;');
 EXEC(N'CREATE OR ALTER TRIGGER assessment.TR_GradingComponent_ApprovedWeights ON assessment.GradingComponent AFTER INSERT, UPDATE, DELETE AS
BEGIN
 SET NOCOUNT ON;
 -- Lock all affected parent policies, including both sides of a component move.
DECLARE @locked uniqueidentifier;
SELECT @locked=p.GradingPolicyId FROM assessment.GradingPolicy p WITH (UPDLOCK,HOLDLOCK)
JOIN (SELECT SchoolId,GradingPolicyId FROM inserted UNION SELECT SchoolId,GradingPolicyId FROM deleted) a ON a.SchoolId=p.SchoolId AND a.GradingPolicyId=p.GradingPolicyId;
IF EXISTS(SELECT 1 FROM assessment.GradingPolicy p JOIN (SELECT SchoolId,GradingPolicyId FROM inserted UNION SELECT SchoolId,GradingPolicyId FROM deleted) a ON a.SchoolId=p.SchoolId AND a.GradingPolicyId=p.GradingPolicyId
OUTER APPLY (SELECT COUNT(*) AS N,COUNT(WeightPercent) AS W,SUM(WeightPercent) AS Total FROM assessment.GradingComponent c WITH (UPDLOCK,HOLDLOCK) WHERE c.SchoolId=p.SchoolId AND c.GradingPolicyId=p.GradingPolicyId) w
WHERE p.Status=''approved'' AND p.AssessmentMode=''weighted'' AND (w.N=0 OR w.N<>w.W OR w.Total<>100))
 THROW 51114, ''Component changes cannot invalidate an approved weighted policy.'',1;
END;');
 COMMIT TRANSACTION;
END TRY
BEGIN CATCH
 IF @@TRANCOUNT>0 ROLLBACK TRANSACTION;
 THROW;
END CATCH;
GO
