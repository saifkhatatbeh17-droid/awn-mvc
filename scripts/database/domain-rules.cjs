const fs=require('fs');
const rules=[];
const add=(name,tables,from,condition)=>rules.push({name,tables,query:`SELECT 1 FROM ${from} WHERE (${condition})`});
const lock='WITH (UPDLOCK,HOLDLOCK)';
add('GradeScore',['assessment.GradeItem','assessment.GradingComponent'],`assessment.GradeItem x ${lock} JOIN assessment.GradingComponent c ${lock} ON c.GradingComponentId=x.GradingComponentId AND c.SchoolId=x.SchoolId`,`x.Score IS NOT NULL AND (c.MaximumScore IS NULL OR x.Score>c.MaximumScore)`);
add('GradePolicy',['assessment.GradeItem','assessment.GradingComponent','assessment.Gradebook'],`assessment.GradeItem x ${lock} JOIN assessment.GradingComponent c ${lock} ON c.GradingComponentId=x.GradingComponentId JOIN assessment.Gradebook b ${lock} ON b.GradebookId=x.GradebookId`,`c.GradingPolicyId<>b.GradingPolicyId`);
add('GradeEnrollment',['assessment.GradeItem','assessment.Gradebook','academic.TeachingAssignment','people.StudentEnrollment'],`assessment.GradeItem x ${lock} JOIN assessment.Gradebook b ${lock} ON b.GradebookId=x.GradebookId JOIN academic.TeachingAssignment a ${lock} ON a.TeachingAssignmentId=b.TeachingAssignmentId JOIN people.StudentEnrollment e ${lock} ON e.EnrollmentId=x.EnrollmentId`,`a.ClassSectionId<>e.ClassSectionId OR a.SchoolYearId<>e.SchoolYearId`);
add('BookPolicyScope',['assessment.Gradebook','assessment.GradingPolicy','academic.TeachingAssignment','academic.ClassSection','academic.GradeLevel'],`assessment.Gradebook x ${lock} JOIN assessment.GradingPolicy p ${lock} ON p.GradingPolicyId=x.GradingPolicyId JOIN academic.TeachingAssignment a ${lock} ON a.TeachingAssignmentId=x.TeachingAssignmentId JOIN academic.ClassSection c ${lock} ON c.ClassSectionId=a.ClassSectionId JOIN academic.GradeLevel g ${lock} ON g.GradeLevelId=c.GradeLevelId`,`p.SchoolYearId<>a.SchoolYearId OR p.TermId<>a.TermId OR p.StageId<>g.StageId OR (p.GradeLevelId IS NOT NULL AND p.GradeLevelId<>c.GradeLevelId) OR (p.SubjectId IS NOT NULL AND p.SubjectId<>a.SubjectId)`);
add('SubmissionEnrollment',['learning.Submission','learning.Assignment','academic.TeachingAssignment','people.StudentEnrollment'],`learning.Submission x ${lock} JOIN learning.Assignment w ${lock} ON w.AssignmentId=x.AssignmentId JOIN academic.TeachingAssignment a ${lock} ON a.TeachingAssignmentId=w.TeachingAssignmentId JOIN people.StudentEnrollment e ${lock} ON e.EnrollmentId=x.EnrollmentId`,`a.ClassSectionId<>e.ClassSectionId OR a.SchoolYearId<>e.SchoolYearId`);
add('SubmissionScore',['learning.SubmissionRevision','learning.Submission','learning.Assignment'],`learning.SubmissionRevision x ${lock} JOIN learning.Submission s ${lock} ON s.SubmissionId=x.SubmissionId JOIN learning.Assignment a ${lock} ON a.AssignmentId=s.AssignmentId`,`x.Score>a.MaximumScore`);
add('AttendanceEnrollment',['attendance.StudentAttendance','attendance.AttendanceSession','people.StudentEnrollment'],`attendance.StudentAttendance x ${lock} JOIN attendance.AttendanceSession s ${lock} ON s.AttendanceSessionId=x.AttendanceSessionId JOIN people.StudentEnrollment e ${lock} ON e.EnrollmentId=x.EnrollmentId`,`s.SessionType='employee_shift' OR (s.ClassSectionId IS NOT NULL AND s.ClassSectionId<>e.ClassSectionId) OR s.SessionDate<e.StartDate OR s.SessionDate>COALESCE(e.EndDate,CONVERT(date,'99991231'))`);
add('EnrollmentDates',['people.StudentEnrollment','core.SchoolYear'],`people.StudentEnrollment x ${lock} JOIN core.SchoolYear y ${lock} ON y.SchoolYearId=x.SchoolYearId`,`x.StartDate<y.StartDate OR x.StartDate>y.EndDate OR (x.EndDate IS NOT NULL AND x.EndDate>y.EndDate)`);
add('AttemptCurrency',['finance.PaymentAttempt','finance.Installment','finance.Charge'],`finance.PaymentAttempt x ${lock} JOIN finance.Installment i ${lock} ON i.InstallmentId=x.InstallmentId JOIN finance.Charge c ${lock} ON c.ChargeId=i.ChargeId`,`x.CurrencyCode<>c.CurrencyCode`);
add('PaymentSettlement',['finance.Payment','finance.PaymentAttempt'],`finance.Payment x ${lock} JOIN finance.PaymentAttempt a ${lock} ON a.PaymentAttemptId=x.PaymentAttemptId`,`x.CurrencyCode<>a.CurrencyCode OR x.Amount<>a.Amount OR a.Status NOT IN ('settled','refunded')`);
add('ReversalTotal',['finance.PaymentReversal','finance.Payment'],`finance.Payment x ${lock} CROSS APPLY(SELECT SUM(r.Amount) total FROM finance.PaymentReversal r ${lock} WHERE r.SchoolId=x.SchoolId AND r.PaymentId=x.PaymentId) r`,`r.total>x.Amount`);
add('InstallmentBudget',['finance.Installment','finance.Charge','finance.ChargeAdjustment'],`finance.Charge x ${lock} OUTER APPLY(SELECT SUM(CASE WHEN a.AdjustmentType='debit_correction' THEN a.Amount ELSE -a.Amount END) total FROM finance.ChargeAdjustment a ${lock} WHERE a.SchoolId=x.SchoolId AND a.ChargeId=x.ChargeId) a OUTER APPLY(SELECT SUM(i.Amount) total FROM finance.Installment i ${lock} WHERE i.SchoolId=x.SchoolId AND i.ChargeId=x.ChargeId AND i.Status<>'cancelled') i`,`x.Amount+COALESCE(a.total,0)<0 OR COALESCE(i.total,0)>x.Amount+COALESCE(a.total,0)`);
add('InstallmentSettlement',['finance.Payment','finance.PaymentAttempt','finance.PaymentReversal','finance.Installment'],`finance.Installment x ${lock} OUTER APPLY(SELECT SUM(p.Amount-COALESCE(r.total,0)) total FROM finance.PaymentAttempt a ${lock} JOIN finance.Payment p ${lock} ON p.PaymentAttemptId=a.PaymentAttemptId OUTER APPLY(SELECT SUM(r.Amount) total FROM finance.PaymentReversal r ${lock} WHERE r.SchoolId=p.SchoolId AND r.PaymentId=p.PaymentId) r WHERE a.SchoolId=x.SchoolId AND a.InstallmentId=x.InstallmentId) p`,`COALESCE(p.total,0)>x.Amount OR (x.Status='cancelled' AND COALESCE(p.total,0)>0)`);
let sql=`-- Generated from scripts/database/domain-rules.cjs. Rules protect child and parent writes.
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
`;
for(const [i,r] of rules.entries()) sql+=` IF EXISTS(${r.query}) THROW ${51500+i}, '${r.name}: existing data violates the invariant.',1;\n`;
sql+=` IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('attendance.AttendanceSession') AND name='UX_AttendanceSession_Identity')
 CREATE UNIQUE INDEX UX_AttendanceSession_Identity ON attendance.AttendanceSession(SchoolId,SessionType,SessionDate,ClassSectionId,PeriodId) WHERE Status<>'cancelled';
`;
const tables=[...new Set(rules.flatMap(r=>r.tables))].sort();
for(const t of tables){let body=`CREATE OR ALTER TRIGGER ${t.split('.')[0]}.TR_${t.split('.')[1]}_DomainIntegrity ON ${t} AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 DECLARE @Schools table(SchoolId uniqueidentifier PRIMARY KEY);
 INSERT @Schools SELECT SchoolId FROM inserted UNION SELECT SchoolId FROM deleted;
`;
for(const [i,r] of rules.entries())if(r.tables.includes(t))body+=` IF EXISTS(${r.query} AND x.SchoolId IN (SELECT SchoolId FROM @Schools)) THROW ${51500+i}, '${r.name}: operation violates the invariant.',1;\n`;
body+='END;';sql+=` EXEC(N'${body.replaceAll("'","''")}');\n`;}
for(const [table,events] of [['assessment.PublishedGrade','UPDATE,DELETE'],['finance.PaymentReversal','UPDATE,DELETE'],['assessment.GradebookWorkflowEvent','UPDATE,DELETE'],['audit.AuditEvent','UPDATE,DELETE']]){
const body=`CREATE OR ALTER TRIGGER ${table.split('.')[0]}.TR_${table.split('.')[1]}_Immutable ON ${table} AFTER ${events} AS BEGIN SET NOCOUNT ON; IF EXISTS(SELECT 1 FROM deleted) THROW 51520,'Historical rows are immutable; append a correction through the documented workflow.',1; END;`;
sql+=` EXEC(N'${body.replaceAll("'","''")}');\n`;}
const guard=`CREATE OR ALTER TRIGGER assessment.TR_GradeItem_WriteState ON assessment.GradeItem AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM assessment.Gradebook b WITH(UPDLOCK,HOLDLOCK) JOIN (SELECT SchoolId,GradebookId FROM inserted UNION SELECT SchoolId,GradebookId FROM deleted) a ON a.SchoolId=b.SchoolId AND a.GradebookId=b.GradebookId WHERE b.Status NOT IN ('draft','returned')) THROW 51521,'Grade items are writable only in draft or returned gradebooks.',1;
END;`;
sql+=` EXEC(N'${guard.replaceAll("'","''")}');\n COMMIT;\nEND TRY\nBEGIN CATCH\n IF @@TRANCOUNT>0 ROLLBACK;\n THROW;\nEND CATCH;\nGO\n`;
fs.writeFileSync('database/migrations/008_domain_integrity.sql',sql);
console.log('Generated',rules.length,'rules protecting',tables.length,'tables.');
