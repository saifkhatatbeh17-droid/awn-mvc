-- Run only on the isolated validation database. All fixture writes are rolled back.
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET NUMERIC_ROUNDABORT OFF;
SET NOCOUNT ON;
SET XACT_ABORT OFF;
IF DB_NAME() NOT IN (N'Awn_InstallValidation_20261030',N'Awn_BusinessRulesValidation_20261030',N'Awn_RestoreValidation_20261030',N'Awn_DeliveryRestore_20261030',N'Awn_Fresh_20261031',N'Awn_FinalRestore_20261031',N'Awn_SQLAcceptance_20261031',N'Awn_SQLRestored_20261031',N'Awn_AcceptanceV20_20261031',N'Awn_RestoredV20_20261031') THROW 51010, 'Wrong validation database.', 1;
IF @@TRANCOUNT <> 0 THROW 51011, 'Use a session without an open transaction.', 1;

-- Each case gets a fresh fixture transaction; trigger errors may abort the entire transaction.
DECLARE @Fixture nvarchar(max)=N'DECLARE @o uniqueidentifier=NEWID(),@s uniqueidentifier=NEWID(),@s2 uniqueidentifier=NEWID(),
 @y uniqueidentifier=NEWID(),@y2 uniqueidentifier=NEWID(),@t uniqueidentifier=NEWID(),
 @stage uniqueidentifier=NEWID(),@g uniqueidentifier=NEWID(),@c uniqueidentifier=NEWID(),
 @p uniqueidentifier=NEWID(),@student uniqueidentifier=NEWID(),@en uniqueidentifier=NEWID(),
 @gp uniqueidentifier=NEWID(),@guardian uniqueidentifier=NEWID(),@u uniqueidentifier=NEWID(),
 @a uniqueidentifier=NEWID(),@fee uniqueidentifier=NEWID(),@charge uniqueidentifier=NEWID(),
 @policy uniqueidentifier=NEWID(),@component uniqueidentifier=NEWID();

BEGIN TRANSACTION;
 INSERT core.Organization(OrganizationId,Code,Name,CountryCode) VALUES(@o,N''QA-ROLLBACK'',N''QA Organization'',''JO'');
 INSERT core.School(SchoolId,OrganizationId,Code,Name,TimeZoneId) VALUES(@s,@o,N''QA-A'',N''QA School A'',N''Asia/Amman''),(@s2,@o,N''QA-B'',N''QA School B'',N''Asia/Amman'');
 INSERT core.SchoolYear(SchoolYearId,SchoolId,Code,Name,StartDate,EndDate) VALUES(@y,@s,N''QA-2026'',N''QA Year'',''20260901'',''20270630''),(@y2,@s2,N''QA-2026'',N''QA Year'',''20260901'',''20270630'');
 INSERT core.AcademicTerm(TermId,SchoolId,SchoolYearId,Code,Name,SequenceNo,StartDate,EndDate) VALUES(@t,@s,@y,N''QA-T1'',N''QA Term'',1,''20260901'',''20270131'');
 INSERT academic.Stage(StageId,SchoolId,Code,Name,SortOrder) VALUES(@stage,@s,N''QA-S'',N''QA Stage'',1);
 INSERT academic.GradeLevel(GradeLevelId,SchoolId,StageId,Code,Name,SortOrder) VALUES(@g,@s,@stage,N''QA-G'',N''QA Grade'',1);
 INSERT academic.ClassSection(ClassSectionId,SchoolId,SchoolYearId,GradeLevelId,Code,Name,Capacity) VALUES(@c,@s,@y,@g,N''QA-C'',N''QA Class'',25);
 INSERT people.Person(PersonId,GivenName,FamilyName) VALUES(@p,N''QA Student'',N''Test''),(@gp,N''QA Guardian'',N''Test'');
 INSERT people.StudentProfile(StudentId,SchoolId,PersonId,StudentNumber) VALUES(@student,@s,@p,N''QA-001'');
 INSERT people.StudentEnrollment(EnrollmentId,SchoolId,StudentId,SchoolYearId,ClassSectionId,StartDate) VALUES(@en,@s,@student,@y,@c,''20260901'');
 INSERT people.GuardianProfile(GuardianId,PersonId) VALUES(@guardian,@gp);
 INSERT people.StudentGuardian(SchoolId,StudentId,GuardianId,RelationshipCode,ValidFrom) VALUES(@s,@student,@guardian,N''parent'',''20260901'');
 INSERT security.UserAccount(UserId,Username,NormalizedUsername) VALUES(@u,N''qa-rollback'',N''QA-ROLLBACK'');
 INSERT finance.StudentFeeAccount(StudentFeeAccountId,SchoolId,StudentId,SchoolYearId,CurrencyCode) VALUES(@a,@s,@student,@y,''JOD'');
 INSERT finance.FeeItem(FeeItemId,SchoolId,Code,Name) VALUES(@fee,@s,N''QA-TUITION'',N''QA Tuition'');
 INSERT finance.Charge(ChargeId,SchoolId,StudentFeeAccountId,FeeItemId,Amount,CurrencyCode,DueDate,CreatedByUserId) VALUES(@charge,@s,@a,@fee,100,''JOD'',''20261001'',@u);
 INSERT finance.Installment(SchoolId,ChargeId,SequenceNo,DueDate,Amount) VALUES(@s,@charge,1,''20261001'',100);
 INSERT assessment.GradingPolicy(GradingPolicyId,SchoolId,SchoolYearId,TermId,StageId,Code,VersionNo,AssessmentMode,RoundingRule,EffectiveFrom,CreatedByUserId) VALUES(@policy,@s,@y,@t,@stage,N''QA-POLICY'',1,''weighted'',''none'',''20260901'',@u);
 INSERT assessment.GradingComponent(GradingComponentId,SchoolId,GradingPolicyId,Code,Name,MaximumScore,WeightPercent,SortOrder) VALUES(@component,@s,@policy,N''QA-C1'',N''QA Component'',100,100,1);
 IF (SELECT COUNT(*) FROM people.StudentEnrollment e JOIN people.StudentProfile st ON st.StudentId=e.StudentId AND st.SchoolId=e.SchoolId JOIN academic.ClassSection cs ON cs.ClassSectionId=e.ClassSectionId AND cs.SchoolYearId=e.SchoolYearId AND cs.SchoolId=e.SchoolId JOIN people.StudentGuardian sg ON sg.StudentId=st.StudentId AND sg.SchoolId=st.SchoolId WHERE e.EnrollmentId=@en) <> 1 THROW 51012,''Fixture join failed.'',1;

DECLARE @emp uniqueidentifier=NEWID(),@sub uniqueidentifier=NEWID(),@ta uniqueidentifier=NEWID(),@book uniqueidentifier=NEWID(),@item uniqueidentifier=NEWID(),@otherClass uniqueidentifier=NEWID(),@p2 uniqueidentifier=NEWID(),@student2 uniqueidentifier=NEWID(),@en2 uniqueidentifier=NEWID(),@policy2 uniqueidentifier=NEWID(),@component2 uniqueidentifier=NEWID(),@assignment uniqueidentifier=NEWID(),@submission uniqueidentifier=NEWID(),@session uniqueidentifier=NEWID(),@attempt uniqueidentifier=NEWID(),@payment uniqueidentifier=NEWID(),@publication uniqueidentifier=NEWID();
INSERT people.EmployeeProfile(EmployeeId,SchoolId,PersonId,EmployeeNumber) VALUES(@emp,@s,@gp,N''QA-EMP'');
INSERT academic.Subject(SubjectId,SchoolId,StageId,Code,Name) VALUES(@sub,@s,@stage,N''QA-MATH'',N''QA Math'');
INSERT academic.TeachingAssignment(TeachingAssignmentId,SchoolId,SchoolYearId,TermId,EmployeeId,SubjectId,ClassSectionId) VALUES(@ta,@s,@y,@t,@emp,@sub,@c);
INSERT academic.ClassSection(ClassSectionId,SchoolId,SchoolYearId,GradeLevelId,Code,Name) VALUES(@otherClass,@s,@y,@g,N''QA-OTHER'',N''QA Other'');
INSERT people.Person(PersonId,GivenName,FamilyName) VALUES(@p2,N''QA Second'',N''Test'');
INSERT people.StudentProfile(StudentId,SchoolId,PersonId,StudentNumber) VALUES(@student2,@s,@p2,N''QA-002'');
INSERT people.StudentEnrollment(EnrollmentId,SchoolId,StudentId,SchoolYearId,ClassSectionId,StartDate) VALUES(@en2,@s,@student2,@y,@otherClass,''20260901'');
INSERT assessment.GradingPolicy(GradingPolicyId,SchoolId,SchoolYearId,TermId,StageId,Code,VersionNo,AssessmentMode,RoundingRule,EffectiveFrom,CreatedByUserId) VALUES(@policy2,@s,@y,@t,@stage,N''QA-POLICY-2'',1,''weighted'',''none'',''20260901'',@u);
INSERT assessment.GradingComponent(GradingComponentId,SchoolId,GradingPolicyId,Code,Name,MaximumScore,WeightPercent,SortOrder) VALUES(@component2,@s,@policy2,N''QA-C2'',N''QA Second'',100,100,1);
INSERT assessment.Gradebook(GradebookId,SchoolId,TeachingAssignmentId,GradingPolicyId,CreatedByUserId) VALUES(@book,@s,@ta,@policy,@u);
INSERT assessment.GradeItem(GradeItemId,SchoolId,GradebookId,GradingComponentId,EnrollmentId,Score,UpdatedByUserId) VALUES(@item,@s,@book,@component,@en,50,@u);
INSERT learning.Assignment(AssignmentId,SchoolId,TeachingAssignmentId,Title,DueAtLocal,MaximumScore,CreatedByUserId) VALUES(@assignment,@s,@ta,N''QA Homework'',''20261030'',100,@u);
INSERT learning.Submission(SubmissionId,SchoolId,AssignmentId,EnrollmentId) VALUES(@submission,@s,@assignment,@en);
INSERT attendance.AttendanceSession(AttendanceSessionId,SchoolId,SessionDate,SessionType,ClassSectionId,TakenByUserId) VALUES(@session,@s,''20261001'',''student_class'',@c,@u);
INSERT finance.PaymentAttempt(PaymentAttemptId,SchoolId,InstallmentId,ProviderCode,IdempotencyKey,Amount,CurrencyCode,Status,CompletedAtUtc) SELECT @attempt,@s,InstallmentId,''QA'',''QA-KEY'',100,''JOD'',''settled'',SYSUTCDATETIME() FROM finance.Installment WHERE ChargeId=@charge;
INSERT finance.Payment(PaymentId,SchoolId,PaymentAttemptId,Amount,CurrencyCode,SettledAtUtc) VALUES(@payment,@s,@attempt,100,''JOD'',SYSUTCDATETIME());
';
DECLARE @Cases table(Id int IDENTITY,Name nvarchar(160),Statement nvarchar(max),AcceptExpected bit NOT NULL,ExpectedError int NULL);
DECLARE @Results table(Name nvarchar(160),Result varchar(25),ErrorNumber int NULL,Detail nvarchar(2048));
INSERT @Cases VALUES(N'CONTROL valid linked fixture',N'SELECT 1',1,NULL);
INSERT @Cases VALUES(N'Q01 Room with nonexistent school',N'INSERT academic.Room(SchoolId,Code,Name) VALUES(NEWID(),N''QA-ORPHAN'',N''Orphan'')',0,NULL);
INSERT @Cases VALUES(N'Q02 Audit event nonexistent school with null organization',N'INSERT audit.AuditEvent(SchoolId,ActionCode,EntityType,Outcome) VALUES(NEWID(),''qa'',''qa'',''success'')',0,NULL);
INSERT @Cases VALUES(N'Q03 Grade exceeds component maximum',N'UPDATE assessment.GradeItem SET Score=120 WHERE GradeItemId=@item',0,NULL);
INSERT @Cases VALUES(N'Q04 Grade component belongs to another policy',N'UPDATE assessment.GradeItem SET GradingComponentId=@component2 WHERE GradeItemId=@item',0,NULL);
INSERT @Cases VALUES(N'Q05 Grade enrollment belongs to another class',N'UPDATE assessment.GradeItem SET EnrollmentId=@en2 WHERE GradeItemId=@item',0,NULL);
INSERT @Cases VALUES(N'Q06 Homework submission from another class',N'UPDATE learning.Submission SET EnrollmentId=@en2 WHERE SubmissionId=@submission',0,NULL);
INSERT @Cases VALUES(N'Q07 Homework score exceeds assignment maximum',N'INSERT learning.SubmissionRevision(SchoolId,SubmissionId,RevisionNo,Score) VALUES(@s,@submission,1,120)',0,NULL);
INSERT @Cases VALUES(N'Q08 Attendance recorded for another class',N'INSERT attendance.StudentAttendance(AttendanceSessionId,SchoolId,EnrollmentId,StatusCode,RecordedByUserId) VALUES(@session,@s,@en2,''present'',@u)',0,NULL);
INSERT @Cases VALUES(N'Q09 Timetable with nonexistent year and term',N'DECLARE @period uniqueidentifier=NEWID(); INSERT academic.PeriodDefinition(PeriodId,SchoolId,Code,Name,SequenceNo,StartTime,EndTime) VALUES(@period,@s,N''QA-P'',N''QA'',1,''08:00'',''09:00''); INSERT academic.TimetableLesson(SchoolId,SchoolYearId,TermId,TeachingAssignmentId,DayOfWeek,PeriodId,EffectiveFrom) VALUES(@s,NEWID(),NEWID(),@ta,1,@period,''20260901'')',0,NULL);
INSERT @Cases VALUES(N'Q10 Published grade changed without reopen',N'UPDATE assessment.Gradebook SET Status=''approved'' WHERE GradebookId=@book; INSERT assessment.GradePublication(GradePublicationId,SchoolId,GradebookId,VersionNo,SnapshotHash,PublishedByUserId) VALUES(@publication,@s,@book,1,HASHBYTES(''SHA2_256'',''QA''),@u); INSERT assessment.PublishedGrade(SchoolId,GradePublicationId,EnrollmentId,Score,MaximumScore,DetailsJson) VALUES(@s,@publication,@en,50,100,N''{}''); UPDATE assessment.Gradebook SET Status=''locked'',LockedAtUtc=SYSUTCDATETIME() WHERE GradebookId=@book; UPDATE assessment.PublishedGrade SET Score=80 WHERE GradePublicationId=@publication',0,NULL);
INSERT @Cases VALUES(N'Q11 Locked grade item changed without reopen',N'UPDATE assessment.Gradebook SET Status=''approved'' WHERE GradebookId=@book; INSERT assessment.GradePublication(GradePublicationId,SchoolId,GradebookId,VersionNo,SnapshotHash,PublishedByUserId) VALUES(@publication,@s,@book,1,HASHBYTES(''SHA2_256'',''QA''),@u); INSERT assessment.PublishedGrade(SchoolId,GradePublicationId,EnrollmentId,Score,MaximumScore,DetailsJson) VALUES(@s,@publication,@en,50,100,N''{}''); UPDATE assessment.Gradebook SET Status=''locked'',LockedAtUtc=SYSUTCDATETIME() WHERE GradebookId=@book; UPDATE assessment.GradeItem SET Score=80 WHERE GradeItemId=@item',0,NULL);
INSERT @Cases VALUES(N'Q12 Numeric published grade with null maximum',N'UPDATE assessment.Gradebook SET Status=''approved'' WHERE GradebookId=@book; INSERT assessment.GradePublication(GradePublicationId,SchoolId,GradebookId,VersionNo,SnapshotHash,PublishedByUserId) VALUES(@publication,@s,@book,1,HASHBYTES(''SHA2_256'',''QA''),@u); INSERT assessment.PublishedGrade(SchoolId,GradePublicationId,EnrollmentId,Score,MaximumScore,DetailsJson) VALUES(@s,@publication,@en,50,NULL,N''{}'')',0,NULL);
INSERT @Cases VALUES(N'Q13 Payment currency differs from attempt',N'UPDATE finance.Payment SET CurrencyCode=''USD'' WHERE PaymentId=@payment',0,NULL);
INSERT @Cases VALUES(N'Q14 Payment amount differs from attempt',N'UPDATE finance.Payment SET Amount=120 WHERE PaymentId=@payment',0,NULL);
INSERT @Cases VALUES(N'Q15 Attempt currency differs from charge',N'UPDATE finance.PaymentAttempt SET CurrencyCode=''USD'' WHERE PaymentAttemptId=@attempt',0,NULL);
INSERT @Cases VALUES(N'Q16 Reversal exceeds original payment',N'INSERT finance.PaymentReversal(SchoolId,PaymentId,Amount,Reason,ApprovedByUserId) VALUES(@s,@payment,150,N''QA'',@u)',0,NULL);
INSERT @Cases VALUES(N'Q17 Installments total exceeds charge',N'INSERT finance.Installment(SchoolId,ChargeId,SequenceNo,DueDate,Amount) VALUES(@s,@charge,2,''20261101'',100)',0,NULL);
INSERT @Cases VALUES(N'Q18 Enrollment outside school year',N'UPDATE people.StudentEnrollment SET StartDate=''20250101'' WHERE EnrollmentId=@en',0,NULL);
INSERT @Cases VALUES(N'Q19 Duplicate attendance session',N'INSERT attendance.AttendanceSession(SchoolId,SessionDate,SessionType,ClassSectionId,TakenByUserId) VALUES(@s,''20261001'',''student_class'',@c,@u)',0,NULL);
INSERT @Cases VALUES(N'CONTROL invalid term dates rejected',N'UPDATE core.AcademicTerm SET StartDate=''20250101'' WHERE TermId=@t',0,51111);
UPDATE @Cases SET ExpectedError=547 WHERE Name LIKE N'Q01 %';
UPDATE @Cases SET ExpectedError=547 WHERE Name LIKE N'Q02 %';
UPDATE @Cases SET ExpectedError=51500 WHERE Name LIKE N'Q03 %';
UPDATE @Cases SET ExpectedError=51501 WHERE Name LIKE N'Q04 %';
UPDATE @Cases SET ExpectedError=51502 WHERE Name LIKE N'Q05 %';
UPDATE @Cases SET ExpectedError=51504 WHERE Name LIKE N'Q06 %';
UPDATE @Cases SET ExpectedError=51505 WHERE Name LIKE N'Q07 %';
UPDATE @Cases SET ExpectedError=51506 WHERE Name LIKE N'Q08 %';
UPDATE @Cases SET ExpectedError=547 WHERE Name LIKE N'Q09 %';
UPDATE @Cases SET ExpectedError=51520 WHERE Name LIKE N'Q10 %';
UPDATE @Cases SET ExpectedError=51521 WHERE Name LIKE N'Q11 %';
UPDATE @Cases SET ExpectedError=547 WHERE Name LIKE N'Q12 %';
UPDATE @Cases SET ExpectedError=51509 WHERE Name LIKE N'Q13 %';
UPDATE @Cases SET ExpectedError=51509 WHERE Name LIKE N'Q14 %';
UPDATE @Cases SET ExpectedError=51508 WHERE Name LIKE N'Q15 %';
UPDATE @Cases SET ExpectedError=51510 WHERE Name LIKE N'Q16 %';
UPDATE @Cases SET ExpectedError=51511 WHERE Name LIKE N'Q17 %';
UPDATE @Cases SET ExpectedError=51507 WHERE Name LIKE N'Q18 %';
UPDATE @Cases SET ExpectedError=2601 WHERE Name LIKE N'Q19 %';
DECLARE @n int=1,@last int=(SELECT MAX(Id) FROM @Cases),@name nvarchar(160),@stmt nvarchar(max),@accept bit,@expected int,@batch nvarchar(max),@err int,@msg nvarchar(2048);
WHILE @n<=@last BEGIN
 SELECT @name=Name,@stmt=Statement,@accept=AcceptExpected,@expected=ExpectedError FROM @Cases WHERE Id=@n;
 SET @batch=@Fixture+CHAR(10)+@stmt+N'; IF @@TRANCOUNT>0 ROLLBACK TRANSACTION;';
 BEGIN TRY
  EXEC sys.sp_executesql @batch;
  IF @@TRANCOUNT>0 ROLLBACK TRANSACTION;
  INSERT @Results VALUES(@name,CASE WHEN @accept=1 THEN 'CONTROL_PASS' ELSE 'GAP_CONFIRMED' END,NULL,N'Operation accepted by current schema');
 END TRY BEGIN CATCH
  SELECT @err=ERROR_NUMBER(),@msg=ERROR_MESSAGE();
  IF @@TRANCOUNT>0 ROLLBACK TRANSACTION;
  INSERT @Results VALUES(@name,CASE WHEN @accept=1 THEN 'HARNESS_ERROR' WHEN @expected=@err THEN CASE WHEN @name LIKE N'CONTROL%' THEN 'CONTROL_PASS' ELSE 'RULE_REJECTED' END WHEN @expected IS NULL AND @err IN (547,2601,2627,51111,51112,51113,51114,51500,51501,51502,51503,51504,51505,51506,51507,51508,51509,51510,51511,51512,51520,51521) THEN 'RULE_REJECTED' ELSE 'HARNESS_ERROR' END,@err,@msg);
 END CATCH;
 SET @n+=1;
END;
SELECT * FROM @Results;
SELECT Result,COUNT(*) AS CaseCount FROM @Results GROUP BY Result;
SELECT COUNT(*) AS RemainingFixtures FROM core.Organization WHERE Code=N'QA-ROLLBACK';
IF EXISTS(SELECT 1 FROM @Results WHERE Result='HARNESS_ERROR') THROW 51300,'Audit harness failed; inspect results.',1;
IF EXISTS(SELECT 1 FROM core.Organization WHERE Code=N'QA-ROLLBACK') THROW 51301,'Fixture rollback failed.',1;

IF EXISTS(SELECT 1 FROM @Results WHERE Result='GAP_CONFIRMED') THROW 51590,'Domain regression failed.',1;
