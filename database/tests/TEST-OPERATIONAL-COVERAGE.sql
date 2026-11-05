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
SET @Fixture+=N'
UPDATE security.UserAccount SET Status=''active'' WHERE UserId=@u;
INSERT security.UserRole(UserId,RoleId,OrganizationId,SchoolId,ValidFrom) SELECT @u,RoleId,@o,@s,''20200101'' FROM security.Role WHERE Code IN (''teacher'',''principal'',''finance_officer'');
DECLARE @approver uniqueidentifier=NEWID();
INSERT security.UserAccount(UserId,Username,NormalizedUsername,Status) VALUES(@approver,N''qa-approver'',N''QA-APPROVER'',''active'');
INSERT security.UserRole(UserId,RoleId,OrganizationId,SchoolId,ValidFrom) SELECT @approver,RoleId,@o,@s,''20200101'' FROM security.Role WHERE Code=''principal'';
';
DECLARE @Cases table(Id int IDENTITY,Name nvarchar(160),Statement nvarchar(max),ExpectedError int NULL);
DECLARE @Results table(Name nvarchar(160),Result varchar(10),ErrorNumber int NULL,Detail nvarchar(2048));
INSERT @Cases VALUES(N'valid visitor',N'INSERT operations.VisitorLog(SchoolId,VisitorName,Purpose,HostEmployeeId,ArrivedAtUtc,RecordedByUserId) VALUES(@s,N''Visitor'',N''Meeting'',@emp,''20261001'',@u)',NULL);
INSERT @Cases VALUES(N'invalid visitor departure',N'INSERT operations.VisitorLog(SchoolId,VisitorName,Purpose,HostEmployeeId,ArrivedAtUtc,DepartedAtUtc,RecordedByUserId) VALUES(@s,N''Visitor'',N''Meeting'',@emp,''20261002'',''20261001'',@u)',547);
INSERT @Cases VALUES(N'medical profile cross school',N'INSERT health.StudentMedicalProfile(SchoolId,StudentId,EmergencyContact,UpdatedByUserId) VALUES(@s2,@student,N''Contact'',@u)',547);
INSERT @Cases VALUES(N'valid school resource',N'INSERT learning.Resource(SchoolId,Title,ResourceType,Visibility,CreatedByUserId) VALUES(@s,N''Book'',''book'',''school'',@u)',NULL);
INSERT @Cases VALUES(N'targetless class resource',N'INSERT learning.Resource(SchoolId,Title,ResourceType,Visibility,CreatedByUserId) VALUES(@s,N''Book'',''book'',''class'',@u)',547);
INSERT @Cases VALUES(N'valid targeted resource',N'INSERT learning.Resource(SchoolId,Title,ResourceType,Visibility,TargetClassSectionId,CreatedByUserId) VALUES(@s,N''Book'',''book'',''class'',@c,@u)',NULL);
INSERT @Cases VALUES(N'negative entitlement rejected',N'INSERT attendance.LeaveEntitlement(SchoolId,EmployeeId,LeaveTypeCode,PeriodStart,PeriodEnd,EntitledDays) VALUES(@s,@emp,''annual'',''20260101'',''20261231'',-1)',547);
INSERT @Cases VALUES(N'negative maintenance rejected',N'DECLARE @v uniqueidentifier=NEWID(); INSERT transport.Vehicle(VehicleId,SchoolId,RegistrationNo,Capacity) VALUES(@v,@s,N''QA'',20); INSERT transport.VehicleMaintenance(SchoolId,VehicleId,ServiceDate,Description,Cost,CurrencyCode) VALUES(@s,@v,''20261001'',N''Service'',-1,''JOD'')',547);
DECLARE @i int=1,@n int=(SELECT COUNT(*) FROM @Cases),@name nvarchar(160),@stmt nvarchar(max),@expected int,@batch nvarchar(max),@error int,@message nvarchar(2048);
WHILE @i<=@n BEGIN
 SELECT @name=Name,@stmt=Statement,@expected=ExpectedError FROM @Cases WHERE Id=@i;
 SET @batch=@Fixture+CHAR(10)+@stmt+N'; IF @@TRANCOUNT>0 ROLLBACK;';
 BEGIN TRY
  EXEC sys.sp_executesql @batch;
  IF @@TRANCOUNT>0 ROLLBACK;
  INSERT @Results VALUES(@name,CASE WHEN @expected IS NULL THEN 'PASS' ELSE 'FAIL' END,NULL,N'Accepted');
 END TRY BEGIN CATCH
  SELECT @error=ERROR_NUMBER(),@message=ERROR_MESSAGE();
  IF @@TRANCOUNT>0 ROLLBACK;
  INSERT @Results VALUES(@name,CASE WHEN @expected=@error THEN 'PASS' ELSE 'FAIL' END,@error,@message);
 END CATCH;
 SET @i+=1;
END;
SELECT Name,Result,ErrorNumber,LEFT(Detail,180) Detail FROM @Results;
IF EXISTS(SELECT 1 FROM @Results WHERE Result='FAIL') THROW 51999,'Extended regression failed.',1;
IF EXISTS(SELECT 1 FROM core.Organization WHERE Code='QA-ROLLBACK') THROW 51998,'Fixture leaked.',1;
SELECT COUNT(*) Passed FROM @Results;
