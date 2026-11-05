-- Generated from scripts/database/domain-rules.cjs. Rules protect child and parent writes.
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET NUMERIC_ROUNDABORT OFF;
SET XACT_ABORT ON;
SET NOCOUNT ON;
BEGIN TRY
 BEGIN TRANSACTION;
 IF EXISTS(SELECT 1 FROM assessment.GradeItem x WITH (UPDLOCK,HOLDLOCK) JOIN assessment.GradingComponent c WITH (UPDLOCK,HOLDLOCK) ON c.GradingComponentId=x.GradingComponentId AND c.SchoolId=x.SchoolId WHERE (x.Score IS NOT NULL AND (c.MaximumScore IS NULL OR x.Score>c.MaximumScore))) THROW 51500, 'GradeScore: existing data violates the invariant.',1;
 IF EXISTS(SELECT 1 FROM assessment.GradeItem x WITH (UPDLOCK,HOLDLOCK) JOIN assessment.GradingComponent c WITH (UPDLOCK,HOLDLOCK) ON c.GradingComponentId=x.GradingComponentId JOIN assessment.Gradebook b WITH (UPDLOCK,HOLDLOCK) ON b.GradebookId=x.GradebookId WHERE (c.GradingPolicyId<>b.GradingPolicyId)) THROW 51501, 'GradePolicy: existing data violates the invariant.',1;
 IF EXISTS(SELECT 1 FROM assessment.GradeItem x WITH (UPDLOCK,HOLDLOCK) JOIN assessment.Gradebook b WITH (UPDLOCK,HOLDLOCK) ON b.GradebookId=x.GradebookId JOIN academic.TeachingAssignment a WITH (UPDLOCK,HOLDLOCK) ON a.TeachingAssignmentId=b.TeachingAssignmentId JOIN people.StudentEnrollment e WITH (UPDLOCK,HOLDLOCK) ON e.EnrollmentId=x.EnrollmentId WHERE (a.ClassSectionId<>e.ClassSectionId OR a.SchoolYearId<>e.SchoolYearId)) THROW 51502, 'GradeEnrollment: existing data violates the invariant.',1;
 IF EXISTS(SELECT 1 FROM assessment.Gradebook x WITH (UPDLOCK,HOLDLOCK) JOIN assessment.GradingPolicy p WITH (UPDLOCK,HOLDLOCK) ON p.GradingPolicyId=x.GradingPolicyId JOIN academic.TeachingAssignment a WITH (UPDLOCK,HOLDLOCK) ON a.TeachingAssignmentId=x.TeachingAssignmentId JOIN academic.ClassSection c WITH (UPDLOCK,HOLDLOCK) ON c.ClassSectionId=a.ClassSectionId JOIN academic.GradeLevel g WITH (UPDLOCK,HOLDLOCK) ON g.GradeLevelId=c.GradeLevelId WHERE (p.SchoolYearId<>a.SchoolYearId OR p.TermId<>a.TermId OR p.StageId<>g.StageId OR (p.GradeLevelId IS NOT NULL AND p.GradeLevelId<>c.GradeLevelId) OR (p.SubjectId IS NOT NULL AND p.SubjectId<>a.SubjectId))) THROW 51503, 'BookPolicyScope: existing data violates the invariant.',1;
 IF EXISTS(SELECT 1 FROM learning.Submission x WITH (UPDLOCK,HOLDLOCK) JOIN learning.Assignment w WITH (UPDLOCK,HOLDLOCK) ON w.AssignmentId=x.AssignmentId JOIN academic.TeachingAssignment a WITH (UPDLOCK,HOLDLOCK) ON a.TeachingAssignmentId=w.TeachingAssignmentId JOIN people.StudentEnrollment e WITH (UPDLOCK,HOLDLOCK) ON e.EnrollmentId=x.EnrollmentId WHERE (a.ClassSectionId<>e.ClassSectionId OR a.SchoolYearId<>e.SchoolYearId)) THROW 51504, 'SubmissionEnrollment: existing data violates the invariant.',1;
 IF EXISTS(SELECT 1 FROM learning.SubmissionRevision x WITH (UPDLOCK,HOLDLOCK) JOIN learning.Submission s WITH (UPDLOCK,HOLDLOCK) ON s.SubmissionId=x.SubmissionId JOIN learning.Assignment a WITH (UPDLOCK,HOLDLOCK) ON a.AssignmentId=s.AssignmentId WHERE (x.Score>a.MaximumScore)) THROW 51505, 'SubmissionScore: existing data violates the invariant.',1;
 IF EXISTS(SELECT 1 FROM attendance.StudentAttendance x WITH (UPDLOCK,HOLDLOCK) JOIN attendance.AttendanceSession s WITH (UPDLOCK,HOLDLOCK) ON s.AttendanceSessionId=x.AttendanceSessionId JOIN people.StudentEnrollment e WITH (UPDLOCK,HOLDLOCK) ON e.EnrollmentId=x.EnrollmentId WHERE (s.SessionType='employee_shift' OR (s.ClassSectionId IS NOT NULL AND s.ClassSectionId<>e.ClassSectionId) OR s.SessionDate<e.StartDate OR s.SessionDate>COALESCE(e.EndDate,CONVERT(date,'99991231')))) THROW 51506, 'AttendanceEnrollment: existing data violates the invariant.',1;
 IF EXISTS(SELECT 1 FROM people.StudentEnrollment x WITH (UPDLOCK,HOLDLOCK) JOIN core.SchoolYear y WITH (UPDLOCK,HOLDLOCK) ON y.SchoolYearId=x.SchoolYearId WHERE (x.StartDate<y.StartDate OR x.StartDate>y.EndDate OR (x.EndDate IS NOT NULL AND x.EndDate>y.EndDate))) THROW 51507, 'EnrollmentDates: existing data violates the invariant.',1;
 IF EXISTS(SELECT 1 FROM finance.PaymentAttempt x WITH (UPDLOCK,HOLDLOCK) JOIN finance.Installment i WITH (UPDLOCK,HOLDLOCK) ON i.InstallmentId=x.InstallmentId JOIN finance.Charge c WITH (UPDLOCK,HOLDLOCK) ON c.ChargeId=i.ChargeId WHERE (x.CurrencyCode<>c.CurrencyCode)) THROW 51508, 'AttemptCurrency: existing data violates the invariant.',1;
 IF EXISTS(SELECT 1 FROM finance.Payment x WITH (UPDLOCK,HOLDLOCK) JOIN finance.PaymentAttempt a WITH (UPDLOCK,HOLDLOCK) ON a.PaymentAttemptId=x.PaymentAttemptId WHERE (x.CurrencyCode<>a.CurrencyCode OR x.Amount<>a.Amount OR a.Status NOT IN ('settled','refunded'))) THROW 51509, 'PaymentSettlement: existing data violates the invariant.',1;
 IF EXISTS(SELECT 1 FROM finance.Payment x WITH (UPDLOCK,HOLDLOCK) CROSS APPLY(SELECT SUM(r.Amount) total FROM finance.PaymentReversal r WITH (UPDLOCK,HOLDLOCK) WHERE r.SchoolId=x.SchoolId AND r.PaymentId=x.PaymentId) r WHERE (r.total>x.Amount)) THROW 51510, 'ReversalTotal: existing data violates the invariant.',1;
 IF EXISTS(SELECT 1 FROM finance.Charge x WITH (UPDLOCK,HOLDLOCK) OUTER APPLY(SELECT SUM(CASE WHEN a.AdjustmentType='debit_correction' THEN a.Amount ELSE -a.Amount END) total FROM finance.ChargeAdjustment a WITH (UPDLOCK,HOLDLOCK) WHERE a.SchoolId=x.SchoolId AND a.ChargeId=x.ChargeId) a OUTER APPLY(SELECT SUM(i.Amount) total FROM finance.Installment i WITH (UPDLOCK,HOLDLOCK) WHERE i.SchoolId=x.SchoolId AND i.ChargeId=x.ChargeId AND i.Status<>'cancelled') i WHERE (x.Amount+COALESCE(a.total,0)<0 OR COALESCE(i.total,0)>x.Amount+COALESCE(a.total,0))) THROW 51511, 'InstallmentBudget: existing data violates the invariant.',1;
 IF EXISTS(SELECT 1 FROM finance.Installment x WITH (UPDLOCK,HOLDLOCK) OUTER APPLY(SELECT SUM(p.Amount-COALESCE(r.total,0)) total FROM finance.PaymentAttempt a WITH (UPDLOCK,HOLDLOCK) JOIN finance.Payment p WITH (UPDLOCK,HOLDLOCK) ON p.PaymentAttemptId=a.PaymentAttemptId OUTER APPLY(SELECT SUM(r.Amount) total FROM finance.PaymentReversal r WITH (UPDLOCK,HOLDLOCK) WHERE r.SchoolId=p.SchoolId AND r.PaymentId=p.PaymentId) r WHERE a.SchoolId=x.SchoolId AND a.InstallmentId=x.InstallmentId) p WHERE (COALESCE(p.total,0)>x.Amount OR (x.Status='cancelled' AND COALESCE(p.total,0)>0))) THROW 51512, 'InstallmentSettlement: existing data violates the invariant.',1;
 IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('attendance.AttendanceSession') AND name='UX_AttendanceSession_Identity')
 CREATE UNIQUE INDEX UX_AttendanceSession_Identity ON attendance.AttendanceSession(SchoolId,SessionType,SessionDate,ClassSectionId,PeriodId) WHERE Status<>'cancelled';
 EXEC(N'CREATE OR ALTER TRIGGER academic.TR_ClassSection_DomainIntegrity ON academic.ClassSection AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 DECLARE @Schools table(SchoolId uniqueidentifier PRIMARY KEY);
 INSERT @Schools SELECT SchoolId FROM inserted UNION SELECT SchoolId FROM deleted;
 IF EXISTS(SELECT 1 FROM assessment.Gradebook x WITH (UPDLOCK,HOLDLOCK) JOIN assessment.GradingPolicy p WITH (UPDLOCK,HOLDLOCK) ON p.GradingPolicyId=x.GradingPolicyId JOIN academic.TeachingAssignment a WITH (UPDLOCK,HOLDLOCK) ON a.TeachingAssignmentId=x.TeachingAssignmentId JOIN academic.ClassSection c WITH (UPDLOCK,HOLDLOCK) ON c.ClassSectionId=a.ClassSectionId JOIN academic.GradeLevel g WITH (UPDLOCK,HOLDLOCK) ON g.GradeLevelId=c.GradeLevelId WHERE (p.SchoolYearId<>a.SchoolYearId OR p.TermId<>a.TermId OR p.StageId<>g.StageId OR (p.GradeLevelId IS NOT NULL AND p.GradeLevelId<>c.GradeLevelId) OR (p.SubjectId IS NOT NULL AND p.SubjectId<>a.SubjectId)) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51503, ''BookPolicyScope: operation violates the invariant.'',1;
END;');
 EXEC(N'CREATE OR ALTER TRIGGER academic.TR_GradeLevel_DomainIntegrity ON academic.GradeLevel AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 DECLARE @Schools table(SchoolId uniqueidentifier PRIMARY KEY);
 INSERT @Schools SELECT SchoolId FROM inserted UNION SELECT SchoolId FROM deleted;
 IF EXISTS(SELECT 1 FROM assessment.Gradebook x WITH (UPDLOCK,HOLDLOCK) JOIN assessment.GradingPolicy p WITH (UPDLOCK,HOLDLOCK) ON p.GradingPolicyId=x.GradingPolicyId JOIN academic.TeachingAssignment a WITH (UPDLOCK,HOLDLOCK) ON a.TeachingAssignmentId=x.TeachingAssignmentId JOIN academic.ClassSection c WITH (UPDLOCK,HOLDLOCK) ON c.ClassSectionId=a.ClassSectionId JOIN academic.GradeLevel g WITH (UPDLOCK,HOLDLOCK) ON g.GradeLevelId=c.GradeLevelId WHERE (p.SchoolYearId<>a.SchoolYearId OR p.TermId<>a.TermId OR p.StageId<>g.StageId OR (p.GradeLevelId IS NOT NULL AND p.GradeLevelId<>c.GradeLevelId) OR (p.SubjectId IS NOT NULL AND p.SubjectId<>a.SubjectId)) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51503, ''BookPolicyScope: operation violates the invariant.'',1;
END;');
 EXEC(N'CREATE OR ALTER TRIGGER academic.TR_TeachingAssignment_DomainIntegrity ON academic.TeachingAssignment AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 DECLARE @Schools table(SchoolId uniqueidentifier PRIMARY KEY);
 INSERT @Schools SELECT SchoolId FROM inserted UNION SELECT SchoolId FROM deleted;
 IF EXISTS(SELECT 1 FROM assessment.GradeItem x WITH (UPDLOCK,HOLDLOCK) JOIN assessment.Gradebook b WITH (UPDLOCK,HOLDLOCK) ON b.GradebookId=x.GradebookId JOIN academic.TeachingAssignment a WITH (UPDLOCK,HOLDLOCK) ON a.TeachingAssignmentId=b.TeachingAssignmentId JOIN people.StudentEnrollment e WITH (UPDLOCK,HOLDLOCK) ON e.EnrollmentId=x.EnrollmentId WHERE (a.ClassSectionId<>e.ClassSectionId OR a.SchoolYearId<>e.SchoolYearId) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51502, ''GradeEnrollment: operation violates the invariant.'',1;
 IF EXISTS(SELECT 1 FROM assessment.Gradebook x WITH (UPDLOCK,HOLDLOCK) JOIN assessment.GradingPolicy p WITH (UPDLOCK,HOLDLOCK) ON p.GradingPolicyId=x.GradingPolicyId JOIN academic.TeachingAssignment a WITH (UPDLOCK,HOLDLOCK) ON a.TeachingAssignmentId=x.TeachingAssignmentId JOIN academic.ClassSection c WITH (UPDLOCK,HOLDLOCK) ON c.ClassSectionId=a.ClassSectionId JOIN academic.GradeLevel g WITH (UPDLOCK,HOLDLOCK) ON g.GradeLevelId=c.GradeLevelId WHERE (p.SchoolYearId<>a.SchoolYearId OR p.TermId<>a.TermId OR p.StageId<>g.StageId OR (p.GradeLevelId IS NOT NULL AND p.GradeLevelId<>c.GradeLevelId) OR (p.SubjectId IS NOT NULL AND p.SubjectId<>a.SubjectId)) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51503, ''BookPolicyScope: operation violates the invariant.'',1;
 IF EXISTS(SELECT 1 FROM learning.Submission x WITH (UPDLOCK,HOLDLOCK) JOIN learning.Assignment w WITH (UPDLOCK,HOLDLOCK) ON w.AssignmentId=x.AssignmentId JOIN academic.TeachingAssignment a WITH (UPDLOCK,HOLDLOCK) ON a.TeachingAssignmentId=w.TeachingAssignmentId JOIN people.StudentEnrollment e WITH (UPDLOCK,HOLDLOCK) ON e.EnrollmentId=x.EnrollmentId WHERE (a.ClassSectionId<>e.ClassSectionId OR a.SchoolYearId<>e.SchoolYearId) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51504, ''SubmissionEnrollment: operation violates the invariant.'',1;
END;');
 EXEC(N'CREATE OR ALTER TRIGGER assessment.TR_GradeItem_DomainIntegrity ON assessment.GradeItem AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 DECLARE @Schools table(SchoolId uniqueidentifier PRIMARY KEY);
 INSERT @Schools SELECT SchoolId FROM inserted UNION SELECT SchoolId FROM deleted;
 IF EXISTS(SELECT 1 FROM assessment.GradeItem x WITH (UPDLOCK,HOLDLOCK) JOIN assessment.GradingComponent c WITH (UPDLOCK,HOLDLOCK) ON c.GradingComponentId=x.GradingComponentId AND c.SchoolId=x.SchoolId WHERE (x.Score IS NOT NULL AND (c.MaximumScore IS NULL OR x.Score>c.MaximumScore)) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51500, ''GradeScore: operation violates the invariant.'',1;
 IF EXISTS(SELECT 1 FROM assessment.GradeItem x WITH (UPDLOCK,HOLDLOCK) JOIN assessment.GradingComponent c WITH (UPDLOCK,HOLDLOCK) ON c.GradingComponentId=x.GradingComponentId JOIN assessment.Gradebook b WITH (UPDLOCK,HOLDLOCK) ON b.GradebookId=x.GradebookId WHERE (c.GradingPolicyId<>b.GradingPolicyId) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51501, ''GradePolicy: operation violates the invariant.'',1;
 IF EXISTS(SELECT 1 FROM assessment.GradeItem x WITH (UPDLOCK,HOLDLOCK) JOIN assessment.Gradebook b WITH (UPDLOCK,HOLDLOCK) ON b.GradebookId=x.GradebookId JOIN academic.TeachingAssignment a WITH (UPDLOCK,HOLDLOCK) ON a.TeachingAssignmentId=b.TeachingAssignmentId JOIN people.StudentEnrollment e WITH (UPDLOCK,HOLDLOCK) ON e.EnrollmentId=x.EnrollmentId WHERE (a.ClassSectionId<>e.ClassSectionId OR a.SchoolYearId<>e.SchoolYearId) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51502, ''GradeEnrollment: operation violates the invariant.'',1;
END;');
 EXEC(N'CREATE OR ALTER TRIGGER assessment.TR_Gradebook_DomainIntegrity ON assessment.Gradebook AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 DECLARE @Schools table(SchoolId uniqueidentifier PRIMARY KEY);
 INSERT @Schools SELECT SchoolId FROM inserted UNION SELECT SchoolId FROM deleted;
 IF EXISTS(SELECT 1 FROM assessment.GradeItem x WITH (UPDLOCK,HOLDLOCK) JOIN assessment.GradingComponent c WITH (UPDLOCK,HOLDLOCK) ON c.GradingComponentId=x.GradingComponentId JOIN assessment.Gradebook b WITH (UPDLOCK,HOLDLOCK) ON b.GradebookId=x.GradebookId WHERE (c.GradingPolicyId<>b.GradingPolicyId) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51501, ''GradePolicy: operation violates the invariant.'',1;
 IF EXISTS(SELECT 1 FROM assessment.GradeItem x WITH (UPDLOCK,HOLDLOCK) JOIN assessment.Gradebook b WITH (UPDLOCK,HOLDLOCK) ON b.GradebookId=x.GradebookId JOIN academic.TeachingAssignment a WITH (UPDLOCK,HOLDLOCK) ON a.TeachingAssignmentId=b.TeachingAssignmentId JOIN people.StudentEnrollment e WITH (UPDLOCK,HOLDLOCK) ON e.EnrollmentId=x.EnrollmentId WHERE (a.ClassSectionId<>e.ClassSectionId OR a.SchoolYearId<>e.SchoolYearId) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51502, ''GradeEnrollment: operation violates the invariant.'',1;
 IF EXISTS(SELECT 1 FROM assessment.Gradebook x WITH (UPDLOCK,HOLDLOCK) JOIN assessment.GradingPolicy p WITH (UPDLOCK,HOLDLOCK) ON p.GradingPolicyId=x.GradingPolicyId JOIN academic.TeachingAssignment a WITH (UPDLOCK,HOLDLOCK) ON a.TeachingAssignmentId=x.TeachingAssignmentId JOIN academic.ClassSection c WITH (UPDLOCK,HOLDLOCK) ON c.ClassSectionId=a.ClassSectionId JOIN academic.GradeLevel g WITH (UPDLOCK,HOLDLOCK) ON g.GradeLevelId=c.GradeLevelId WHERE (p.SchoolYearId<>a.SchoolYearId OR p.TermId<>a.TermId OR p.StageId<>g.StageId OR (p.GradeLevelId IS NOT NULL AND p.GradeLevelId<>c.GradeLevelId) OR (p.SubjectId IS NOT NULL AND p.SubjectId<>a.SubjectId)) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51503, ''BookPolicyScope: operation violates the invariant.'',1;
END;');
 EXEC(N'CREATE OR ALTER TRIGGER assessment.TR_GradingComponent_DomainIntegrity ON assessment.GradingComponent AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 DECLARE @Schools table(SchoolId uniqueidentifier PRIMARY KEY);
 INSERT @Schools SELECT SchoolId FROM inserted UNION SELECT SchoolId FROM deleted;
 IF EXISTS(SELECT 1 FROM assessment.GradeItem x WITH (UPDLOCK,HOLDLOCK) JOIN assessment.GradingComponent c WITH (UPDLOCK,HOLDLOCK) ON c.GradingComponentId=x.GradingComponentId AND c.SchoolId=x.SchoolId WHERE (x.Score IS NOT NULL AND (c.MaximumScore IS NULL OR x.Score>c.MaximumScore)) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51500, ''GradeScore: operation violates the invariant.'',1;
 IF EXISTS(SELECT 1 FROM assessment.GradeItem x WITH (UPDLOCK,HOLDLOCK) JOIN assessment.GradingComponent c WITH (UPDLOCK,HOLDLOCK) ON c.GradingComponentId=x.GradingComponentId JOIN assessment.Gradebook b WITH (UPDLOCK,HOLDLOCK) ON b.GradebookId=x.GradebookId WHERE (c.GradingPolicyId<>b.GradingPolicyId) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51501, ''GradePolicy: operation violates the invariant.'',1;
END;');
 EXEC(N'CREATE OR ALTER TRIGGER assessment.TR_GradingPolicy_DomainIntegrity ON assessment.GradingPolicy AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 DECLARE @Schools table(SchoolId uniqueidentifier PRIMARY KEY);
 INSERT @Schools SELECT SchoolId FROM inserted UNION SELECT SchoolId FROM deleted;
 IF EXISTS(SELECT 1 FROM assessment.Gradebook x WITH (UPDLOCK,HOLDLOCK) JOIN assessment.GradingPolicy p WITH (UPDLOCK,HOLDLOCK) ON p.GradingPolicyId=x.GradingPolicyId JOIN academic.TeachingAssignment a WITH (UPDLOCK,HOLDLOCK) ON a.TeachingAssignmentId=x.TeachingAssignmentId JOIN academic.ClassSection c WITH (UPDLOCK,HOLDLOCK) ON c.ClassSectionId=a.ClassSectionId JOIN academic.GradeLevel g WITH (UPDLOCK,HOLDLOCK) ON g.GradeLevelId=c.GradeLevelId WHERE (p.SchoolYearId<>a.SchoolYearId OR p.TermId<>a.TermId OR p.StageId<>g.StageId OR (p.GradeLevelId IS NOT NULL AND p.GradeLevelId<>c.GradeLevelId) OR (p.SubjectId IS NOT NULL AND p.SubjectId<>a.SubjectId)) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51503, ''BookPolicyScope: operation violates the invariant.'',1;
END;');
 EXEC(N'CREATE OR ALTER TRIGGER attendance.TR_AttendanceSession_DomainIntegrity ON attendance.AttendanceSession AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 DECLARE @Schools table(SchoolId uniqueidentifier PRIMARY KEY);
 INSERT @Schools SELECT SchoolId FROM inserted UNION SELECT SchoolId FROM deleted;
 IF EXISTS(SELECT 1 FROM attendance.StudentAttendance x WITH (UPDLOCK,HOLDLOCK) JOIN attendance.AttendanceSession s WITH (UPDLOCK,HOLDLOCK) ON s.AttendanceSessionId=x.AttendanceSessionId JOIN people.StudentEnrollment e WITH (UPDLOCK,HOLDLOCK) ON e.EnrollmentId=x.EnrollmentId WHERE (s.SessionType=''employee_shift'' OR (s.ClassSectionId IS NOT NULL AND s.ClassSectionId<>e.ClassSectionId) OR s.SessionDate<e.StartDate OR s.SessionDate>COALESCE(e.EndDate,CONVERT(date,''99991231''))) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51506, ''AttendanceEnrollment: operation violates the invariant.'',1;
END;');
 EXEC(N'CREATE OR ALTER TRIGGER attendance.TR_StudentAttendance_DomainIntegrity ON attendance.StudentAttendance AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 DECLARE @Schools table(SchoolId uniqueidentifier PRIMARY KEY);
 INSERT @Schools SELECT SchoolId FROM inserted UNION SELECT SchoolId FROM deleted;
 IF EXISTS(SELECT 1 FROM attendance.StudentAttendance x WITH (UPDLOCK,HOLDLOCK) JOIN attendance.AttendanceSession s WITH (UPDLOCK,HOLDLOCK) ON s.AttendanceSessionId=x.AttendanceSessionId JOIN people.StudentEnrollment e WITH (UPDLOCK,HOLDLOCK) ON e.EnrollmentId=x.EnrollmentId WHERE (s.SessionType=''employee_shift'' OR (s.ClassSectionId IS NOT NULL AND s.ClassSectionId<>e.ClassSectionId) OR s.SessionDate<e.StartDate OR s.SessionDate>COALESCE(e.EndDate,CONVERT(date,''99991231''))) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51506, ''AttendanceEnrollment: operation violates the invariant.'',1;
END;');
 EXEC(N'CREATE OR ALTER TRIGGER core.TR_SchoolYear_DomainIntegrity ON core.SchoolYear AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 DECLARE @Schools table(SchoolId uniqueidentifier PRIMARY KEY);
 INSERT @Schools SELECT SchoolId FROM inserted UNION SELECT SchoolId FROM deleted;
 IF EXISTS(SELECT 1 FROM people.StudentEnrollment x WITH (UPDLOCK,HOLDLOCK) JOIN core.SchoolYear y WITH (UPDLOCK,HOLDLOCK) ON y.SchoolYearId=x.SchoolYearId WHERE (x.StartDate<y.StartDate OR x.StartDate>y.EndDate OR (x.EndDate IS NOT NULL AND x.EndDate>y.EndDate)) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51507, ''EnrollmentDates: operation violates the invariant.'',1;
END;');
 EXEC(N'CREATE OR ALTER TRIGGER finance.TR_Charge_DomainIntegrity ON finance.Charge AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 DECLARE @Schools table(SchoolId uniqueidentifier PRIMARY KEY);
 INSERT @Schools SELECT SchoolId FROM inserted UNION SELECT SchoolId FROM deleted;
 IF EXISTS(SELECT 1 FROM finance.PaymentAttempt x WITH (UPDLOCK,HOLDLOCK) JOIN finance.Installment i WITH (UPDLOCK,HOLDLOCK) ON i.InstallmentId=x.InstallmentId JOIN finance.Charge c WITH (UPDLOCK,HOLDLOCK) ON c.ChargeId=i.ChargeId WHERE (x.CurrencyCode<>c.CurrencyCode) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51508, ''AttemptCurrency: operation violates the invariant.'',1;
 IF EXISTS(SELECT 1 FROM finance.Charge x WITH (UPDLOCK,HOLDLOCK) OUTER APPLY(SELECT SUM(CASE WHEN a.AdjustmentType=''debit_correction'' THEN a.Amount ELSE -a.Amount END) total FROM finance.ChargeAdjustment a WITH (UPDLOCK,HOLDLOCK) WHERE a.SchoolId=x.SchoolId AND a.ChargeId=x.ChargeId) a OUTER APPLY(SELECT SUM(i.Amount) total FROM finance.Installment i WITH (UPDLOCK,HOLDLOCK) WHERE i.SchoolId=x.SchoolId AND i.ChargeId=x.ChargeId AND i.Status<>''cancelled'') i WHERE (x.Amount+COALESCE(a.total,0)<0 OR COALESCE(i.total,0)>x.Amount+COALESCE(a.total,0)) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51511, ''InstallmentBudget: operation violates the invariant.'',1;
END;');
 EXEC(N'CREATE OR ALTER TRIGGER finance.TR_ChargeAdjustment_DomainIntegrity ON finance.ChargeAdjustment AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 DECLARE @Schools table(SchoolId uniqueidentifier PRIMARY KEY);
 INSERT @Schools SELECT SchoolId FROM inserted UNION SELECT SchoolId FROM deleted;
 IF EXISTS(SELECT 1 FROM finance.Charge x WITH (UPDLOCK,HOLDLOCK) OUTER APPLY(SELECT SUM(CASE WHEN a.AdjustmentType=''debit_correction'' THEN a.Amount ELSE -a.Amount END) total FROM finance.ChargeAdjustment a WITH (UPDLOCK,HOLDLOCK) WHERE a.SchoolId=x.SchoolId AND a.ChargeId=x.ChargeId) a OUTER APPLY(SELECT SUM(i.Amount) total FROM finance.Installment i WITH (UPDLOCK,HOLDLOCK) WHERE i.SchoolId=x.SchoolId AND i.ChargeId=x.ChargeId AND i.Status<>''cancelled'') i WHERE (x.Amount+COALESCE(a.total,0)<0 OR COALESCE(i.total,0)>x.Amount+COALESCE(a.total,0)) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51511, ''InstallmentBudget: operation violates the invariant.'',1;
END;');
 EXEC(N'CREATE OR ALTER TRIGGER finance.TR_Installment_DomainIntegrity ON finance.Installment AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 DECLARE @Schools table(SchoolId uniqueidentifier PRIMARY KEY);
 INSERT @Schools SELECT SchoolId FROM inserted UNION SELECT SchoolId FROM deleted;
 IF EXISTS(SELECT 1 FROM finance.PaymentAttempt x WITH (UPDLOCK,HOLDLOCK) JOIN finance.Installment i WITH (UPDLOCK,HOLDLOCK) ON i.InstallmentId=x.InstallmentId JOIN finance.Charge c WITH (UPDLOCK,HOLDLOCK) ON c.ChargeId=i.ChargeId WHERE (x.CurrencyCode<>c.CurrencyCode) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51508, ''AttemptCurrency: operation violates the invariant.'',1;
 IF EXISTS(SELECT 1 FROM finance.Charge x WITH (UPDLOCK,HOLDLOCK) OUTER APPLY(SELECT SUM(CASE WHEN a.AdjustmentType=''debit_correction'' THEN a.Amount ELSE -a.Amount END) total FROM finance.ChargeAdjustment a WITH (UPDLOCK,HOLDLOCK) WHERE a.SchoolId=x.SchoolId AND a.ChargeId=x.ChargeId) a OUTER APPLY(SELECT SUM(i.Amount) total FROM finance.Installment i WITH (UPDLOCK,HOLDLOCK) WHERE i.SchoolId=x.SchoolId AND i.ChargeId=x.ChargeId AND i.Status<>''cancelled'') i WHERE (x.Amount+COALESCE(a.total,0)<0 OR COALESCE(i.total,0)>x.Amount+COALESCE(a.total,0)) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51511, ''InstallmentBudget: operation violates the invariant.'',1;
 IF EXISTS(SELECT 1 FROM finance.Installment x WITH (UPDLOCK,HOLDLOCK) OUTER APPLY(SELECT SUM(p.Amount-COALESCE(r.total,0)) total FROM finance.PaymentAttempt a WITH (UPDLOCK,HOLDLOCK) JOIN finance.Payment p WITH (UPDLOCK,HOLDLOCK) ON p.PaymentAttemptId=a.PaymentAttemptId OUTER APPLY(SELECT SUM(r.Amount) total FROM finance.PaymentReversal r WITH (UPDLOCK,HOLDLOCK) WHERE r.SchoolId=p.SchoolId AND r.PaymentId=p.PaymentId) r WHERE a.SchoolId=x.SchoolId AND a.InstallmentId=x.InstallmentId) p WHERE (COALESCE(p.total,0)>x.Amount OR (x.Status=''cancelled'' AND COALESCE(p.total,0)>0)) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51512, ''InstallmentSettlement: operation violates the invariant.'',1;
END;');
 EXEC(N'CREATE OR ALTER TRIGGER finance.TR_Payment_DomainIntegrity ON finance.Payment AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 DECLARE @Schools table(SchoolId uniqueidentifier PRIMARY KEY);
 INSERT @Schools SELECT SchoolId FROM inserted UNION SELECT SchoolId FROM deleted;
 IF EXISTS(SELECT 1 FROM finance.Payment x WITH (UPDLOCK,HOLDLOCK) JOIN finance.PaymentAttempt a WITH (UPDLOCK,HOLDLOCK) ON a.PaymentAttemptId=x.PaymentAttemptId WHERE (x.CurrencyCode<>a.CurrencyCode OR x.Amount<>a.Amount OR a.Status NOT IN (''settled'',''refunded'')) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51509, ''PaymentSettlement: operation violates the invariant.'',1;
 IF EXISTS(SELECT 1 FROM finance.Payment x WITH (UPDLOCK,HOLDLOCK) CROSS APPLY(SELECT SUM(r.Amount) total FROM finance.PaymentReversal r WITH (UPDLOCK,HOLDLOCK) WHERE r.SchoolId=x.SchoolId AND r.PaymentId=x.PaymentId) r WHERE (r.total>x.Amount) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51510, ''ReversalTotal: operation violates the invariant.'',1;
 IF EXISTS(SELECT 1 FROM finance.Installment x WITH (UPDLOCK,HOLDLOCK) OUTER APPLY(SELECT SUM(p.Amount-COALESCE(r.total,0)) total FROM finance.PaymentAttempt a WITH (UPDLOCK,HOLDLOCK) JOIN finance.Payment p WITH (UPDLOCK,HOLDLOCK) ON p.PaymentAttemptId=a.PaymentAttemptId OUTER APPLY(SELECT SUM(r.Amount) total FROM finance.PaymentReversal r WITH (UPDLOCK,HOLDLOCK) WHERE r.SchoolId=p.SchoolId AND r.PaymentId=p.PaymentId) r WHERE a.SchoolId=x.SchoolId AND a.InstallmentId=x.InstallmentId) p WHERE (COALESCE(p.total,0)>x.Amount OR (x.Status=''cancelled'' AND COALESCE(p.total,0)>0)) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51512, ''InstallmentSettlement: operation violates the invariant.'',1;
END;');
 EXEC(N'CREATE OR ALTER TRIGGER finance.TR_PaymentAttempt_DomainIntegrity ON finance.PaymentAttempt AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 DECLARE @Schools table(SchoolId uniqueidentifier PRIMARY KEY);
 INSERT @Schools SELECT SchoolId FROM inserted UNION SELECT SchoolId FROM deleted;
 IF EXISTS(SELECT 1 FROM finance.PaymentAttempt x WITH (UPDLOCK,HOLDLOCK) JOIN finance.Installment i WITH (UPDLOCK,HOLDLOCK) ON i.InstallmentId=x.InstallmentId JOIN finance.Charge c WITH (UPDLOCK,HOLDLOCK) ON c.ChargeId=i.ChargeId WHERE (x.CurrencyCode<>c.CurrencyCode) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51508, ''AttemptCurrency: operation violates the invariant.'',1;
 IF EXISTS(SELECT 1 FROM finance.Payment x WITH (UPDLOCK,HOLDLOCK) JOIN finance.PaymentAttempt a WITH (UPDLOCK,HOLDLOCK) ON a.PaymentAttemptId=x.PaymentAttemptId WHERE (x.CurrencyCode<>a.CurrencyCode OR x.Amount<>a.Amount OR a.Status NOT IN (''settled'',''refunded'')) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51509, ''PaymentSettlement: operation violates the invariant.'',1;
 IF EXISTS(SELECT 1 FROM finance.Installment x WITH (UPDLOCK,HOLDLOCK) OUTER APPLY(SELECT SUM(p.Amount-COALESCE(r.total,0)) total FROM finance.PaymentAttempt a WITH (UPDLOCK,HOLDLOCK) JOIN finance.Payment p WITH (UPDLOCK,HOLDLOCK) ON p.PaymentAttemptId=a.PaymentAttemptId OUTER APPLY(SELECT SUM(r.Amount) total FROM finance.PaymentReversal r WITH (UPDLOCK,HOLDLOCK) WHERE r.SchoolId=p.SchoolId AND r.PaymentId=p.PaymentId) r WHERE a.SchoolId=x.SchoolId AND a.InstallmentId=x.InstallmentId) p WHERE (COALESCE(p.total,0)>x.Amount OR (x.Status=''cancelled'' AND COALESCE(p.total,0)>0)) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51512, ''InstallmentSettlement: operation violates the invariant.'',1;
END;');
 EXEC(N'CREATE OR ALTER TRIGGER finance.TR_PaymentReversal_DomainIntegrity ON finance.PaymentReversal AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 DECLARE @Schools table(SchoolId uniqueidentifier PRIMARY KEY);
 INSERT @Schools SELECT SchoolId FROM inserted UNION SELECT SchoolId FROM deleted;
 IF EXISTS(SELECT 1 FROM finance.Payment x WITH (UPDLOCK,HOLDLOCK) CROSS APPLY(SELECT SUM(r.Amount) total FROM finance.PaymentReversal r WITH (UPDLOCK,HOLDLOCK) WHERE r.SchoolId=x.SchoolId AND r.PaymentId=x.PaymentId) r WHERE (r.total>x.Amount) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51510, ''ReversalTotal: operation violates the invariant.'',1;
 IF EXISTS(SELECT 1 FROM finance.Installment x WITH (UPDLOCK,HOLDLOCK) OUTER APPLY(SELECT SUM(p.Amount-COALESCE(r.total,0)) total FROM finance.PaymentAttempt a WITH (UPDLOCK,HOLDLOCK) JOIN finance.Payment p WITH (UPDLOCK,HOLDLOCK) ON p.PaymentAttemptId=a.PaymentAttemptId OUTER APPLY(SELECT SUM(r.Amount) total FROM finance.PaymentReversal r WITH (UPDLOCK,HOLDLOCK) WHERE r.SchoolId=p.SchoolId AND r.PaymentId=p.PaymentId) r WHERE a.SchoolId=x.SchoolId AND a.InstallmentId=x.InstallmentId) p WHERE (COALESCE(p.total,0)>x.Amount OR (x.Status=''cancelled'' AND COALESCE(p.total,0)>0)) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51512, ''InstallmentSettlement: operation violates the invariant.'',1;
END;');
 EXEC(N'CREATE OR ALTER TRIGGER learning.TR_Assignment_DomainIntegrity ON learning.Assignment AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 DECLARE @Schools table(SchoolId uniqueidentifier PRIMARY KEY);
 INSERT @Schools SELECT SchoolId FROM inserted UNION SELECT SchoolId FROM deleted;
 IF EXISTS(SELECT 1 FROM learning.Submission x WITH (UPDLOCK,HOLDLOCK) JOIN learning.Assignment w WITH (UPDLOCK,HOLDLOCK) ON w.AssignmentId=x.AssignmentId JOIN academic.TeachingAssignment a WITH (UPDLOCK,HOLDLOCK) ON a.TeachingAssignmentId=w.TeachingAssignmentId JOIN people.StudentEnrollment e WITH (UPDLOCK,HOLDLOCK) ON e.EnrollmentId=x.EnrollmentId WHERE (a.ClassSectionId<>e.ClassSectionId OR a.SchoolYearId<>e.SchoolYearId) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51504, ''SubmissionEnrollment: operation violates the invariant.'',1;
 IF EXISTS(SELECT 1 FROM learning.SubmissionRevision x WITH (UPDLOCK,HOLDLOCK) JOIN learning.Submission s WITH (UPDLOCK,HOLDLOCK) ON s.SubmissionId=x.SubmissionId JOIN learning.Assignment a WITH (UPDLOCK,HOLDLOCK) ON a.AssignmentId=s.AssignmentId WHERE (x.Score>a.MaximumScore) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51505, ''SubmissionScore: operation violates the invariant.'',1;
END;');
 EXEC(N'CREATE OR ALTER TRIGGER learning.TR_Submission_DomainIntegrity ON learning.Submission AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 DECLARE @Schools table(SchoolId uniqueidentifier PRIMARY KEY);
 INSERT @Schools SELECT SchoolId FROM inserted UNION SELECT SchoolId FROM deleted;
 IF EXISTS(SELECT 1 FROM learning.Submission x WITH (UPDLOCK,HOLDLOCK) JOIN learning.Assignment w WITH (UPDLOCK,HOLDLOCK) ON w.AssignmentId=x.AssignmentId JOIN academic.TeachingAssignment a WITH (UPDLOCK,HOLDLOCK) ON a.TeachingAssignmentId=w.TeachingAssignmentId JOIN people.StudentEnrollment e WITH (UPDLOCK,HOLDLOCK) ON e.EnrollmentId=x.EnrollmentId WHERE (a.ClassSectionId<>e.ClassSectionId OR a.SchoolYearId<>e.SchoolYearId) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51504, ''SubmissionEnrollment: operation violates the invariant.'',1;
 IF EXISTS(SELECT 1 FROM learning.SubmissionRevision x WITH (UPDLOCK,HOLDLOCK) JOIN learning.Submission s WITH (UPDLOCK,HOLDLOCK) ON s.SubmissionId=x.SubmissionId JOIN learning.Assignment a WITH (UPDLOCK,HOLDLOCK) ON a.AssignmentId=s.AssignmentId WHERE (x.Score>a.MaximumScore) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51505, ''SubmissionScore: operation violates the invariant.'',1;
END;');
 EXEC(N'CREATE OR ALTER TRIGGER learning.TR_SubmissionRevision_DomainIntegrity ON learning.SubmissionRevision AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 DECLARE @Schools table(SchoolId uniqueidentifier PRIMARY KEY);
 INSERT @Schools SELECT SchoolId FROM inserted UNION SELECT SchoolId FROM deleted;
 IF EXISTS(SELECT 1 FROM learning.SubmissionRevision x WITH (UPDLOCK,HOLDLOCK) JOIN learning.Submission s WITH (UPDLOCK,HOLDLOCK) ON s.SubmissionId=x.SubmissionId JOIN learning.Assignment a WITH (UPDLOCK,HOLDLOCK) ON a.AssignmentId=s.AssignmentId WHERE (x.Score>a.MaximumScore) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51505, ''SubmissionScore: operation violates the invariant.'',1;
END;');
 EXEC(N'CREATE OR ALTER TRIGGER people.TR_StudentEnrollment_DomainIntegrity ON people.StudentEnrollment AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 DECLARE @Schools table(SchoolId uniqueidentifier PRIMARY KEY);
 INSERT @Schools SELECT SchoolId FROM inserted UNION SELECT SchoolId FROM deleted;
 IF EXISTS(SELECT 1 FROM assessment.GradeItem x WITH (UPDLOCK,HOLDLOCK) JOIN assessment.Gradebook b WITH (UPDLOCK,HOLDLOCK) ON b.GradebookId=x.GradebookId JOIN academic.TeachingAssignment a WITH (UPDLOCK,HOLDLOCK) ON a.TeachingAssignmentId=b.TeachingAssignmentId JOIN people.StudentEnrollment e WITH (UPDLOCK,HOLDLOCK) ON e.EnrollmentId=x.EnrollmentId WHERE (a.ClassSectionId<>e.ClassSectionId OR a.SchoolYearId<>e.SchoolYearId) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51502, ''GradeEnrollment: operation violates the invariant.'',1;
 IF EXISTS(SELECT 1 FROM learning.Submission x WITH (UPDLOCK,HOLDLOCK) JOIN learning.Assignment w WITH (UPDLOCK,HOLDLOCK) ON w.AssignmentId=x.AssignmentId JOIN academic.TeachingAssignment a WITH (UPDLOCK,HOLDLOCK) ON a.TeachingAssignmentId=w.TeachingAssignmentId JOIN people.StudentEnrollment e WITH (UPDLOCK,HOLDLOCK) ON e.EnrollmentId=x.EnrollmentId WHERE (a.ClassSectionId<>e.ClassSectionId OR a.SchoolYearId<>e.SchoolYearId) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51504, ''SubmissionEnrollment: operation violates the invariant.'',1;
 IF EXISTS(SELECT 1 FROM attendance.StudentAttendance x WITH (UPDLOCK,HOLDLOCK) JOIN attendance.AttendanceSession s WITH (UPDLOCK,HOLDLOCK) ON s.AttendanceSessionId=x.AttendanceSessionId JOIN people.StudentEnrollment e WITH (UPDLOCK,HOLDLOCK) ON e.EnrollmentId=x.EnrollmentId WHERE (s.SessionType=''employee_shift'' OR (s.ClassSectionId IS NOT NULL AND s.ClassSectionId<>e.ClassSectionId) OR s.SessionDate<e.StartDate OR s.SessionDate>COALESCE(e.EndDate,CONVERT(date,''99991231''))) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51506, ''AttendanceEnrollment: operation violates the invariant.'',1;
 IF EXISTS(SELECT 1 FROM people.StudentEnrollment x WITH (UPDLOCK,HOLDLOCK) JOIN core.SchoolYear y WITH (UPDLOCK,HOLDLOCK) ON y.SchoolYearId=x.SchoolYearId WHERE (x.StartDate<y.StartDate OR x.StartDate>y.EndDate OR (x.EndDate IS NOT NULL AND x.EndDate>y.EndDate)) AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW 51507, ''EnrollmentDates: operation violates the invariant.'',1;
END;');
 EXEC(N'CREATE OR ALTER TRIGGER assessment.TR_PublishedGrade_Immutable ON assessment.PublishedGrade AFTER UPDATE,DELETE AS BEGIN SET NOCOUNT ON; IF EXISTS(SELECT 1 FROM deleted) THROW 51520,''Historical rows are immutable; append a correction through the documented workflow.'',1; END;');
 EXEC(N'CREATE OR ALTER TRIGGER finance.TR_PaymentReversal_Immutable ON finance.PaymentReversal AFTER UPDATE,DELETE AS BEGIN SET NOCOUNT ON; IF EXISTS(SELECT 1 FROM deleted) THROW 51520,''Historical rows are immutable; append a correction through the documented workflow.'',1; END;');
 EXEC(N'CREATE OR ALTER TRIGGER assessment.TR_GradebookWorkflowEvent_Immutable ON assessment.GradebookWorkflowEvent AFTER UPDATE,DELETE AS BEGIN SET NOCOUNT ON; IF EXISTS(SELECT 1 FROM deleted) THROW 51520,''Historical rows are immutable; append a correction through the documented workflow.'',1; END;');
 EXEC(N'CREATE OR ALTER TRIGGER audit.TR_AuditEvent_Immutable ON audit.AuditEvent AFTER UPDATE,DELETE AS BEGIN SET NOCOUNT ON; IF EXISTS(SELECT 1 FROM deleted) THROW 51520,''Historical rows are immutable; append a correction through the documented workflow.'',1; END;');
 EXEC(N'CREATE OR ALTER TRIGGER assessment.TR_GradeItem_WriteState ON assessment.GradeItem AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM assessment.Gradebook b WITH(UPDLOCK,HOLDLOCK) JOIN (SELECT SchoolId,GradebookId FROM inserted UNION SELECT SchoolId,GradebookId FROM deleted) a ON a.SchoolId=b.SchoolId AND a.GradebookId=b.GradebookId WHERE b.Status NOT IN (''draft'',''returned'')) THROW 51521,''Grade items are writable only in draft or returned gradebooks.'',1;
END;');
 COMMIT;
END TRY
BEGIN CATCH
 IF @@TRANCOUNT>0 ROLLBACK;
 THROW;
END CATCH;
GO
