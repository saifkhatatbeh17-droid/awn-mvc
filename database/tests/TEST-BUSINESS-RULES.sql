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
IF DB_NAME() NOT IN (N'Awn_InstallValidation_20261030',N'Awn_BusinessRulesValidation_20261030',N'Awn_RestoreValidation_20261030',N'Awn_DeliveryRestore_20261030') THROW 51010, 'Wrong validation database.', 1;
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
';
DECLARE @Results table(TestName nvarchar(160),Result varchar(10),ErrorNumber int NULL,Detail nvarchar(2048));
DECLARE @Cases table(Id int IDENTITY,TestName nvarchar(160),Statement nvarchar(max),ExpectedError int NULL,ExpectedText nvarchar(128) NULL);
INSERT @Cases VALUES(N'Valid linked fixture',N'SELECT 1 AS FixtureReady',NULL,NULL);
INSERT @Cases VALUES(N'Missing parent school',N'INSERT people.StudentProfile(SchoolId,PersonId,StudentNumber) VALUES(NEWID(),@gp,N''QA-MISSING'')',547,N'FK_Student_School');
INSERT @Cases VALUES(N'School year cannot belong to another school',N'INSERT core.AcademicTerm(SchoolId,SchoolYearId,Code,Name,SequenceNo,StartDate,EndDate) VALUES(@s,@y2,N''BAD'',N''Bad'',2,''20260901'',''20270101'')',547,N'FK_AcademicTerm_Year');
INSERT @Cases VALUES(N'Class cannot use stage from another school',N'INSERT academic.GradeLevel(SchoolId,StageId,Code,Name,SortOrder) VALUES(@s2,@stage,N''BAD'',N''Bad'',1)',547,N'FK_GradeLevel_Stage');
INSERT @Cases VALUES(N'Enrollment cannot use foreign school year',N'INSERT people.StudentEnrollment(SchoolId,StudentId,SchoolYearId,ClassSectionId,StartDate) VALUES(@s,@student,@y2,@c,''20260901'')',547,N'FK_Enrollment_Year');
INSERT @Cases VALUES(N'Year reversed dates',N'UPDATE core.SchoolYear SET EndDate=''20250101'' WHERE SchoolYearId=@y',547,N'CK_SchoolYear_Dates');
INSERT @Cases VALUES(N'Enrollment reversed dates',N'UPDATE people.StudentEnrollment SET EndDate=''20250101'' WHERE EnrollmentId=@en',547,N'CK_Enrollment_Dates');
INSERT @Cases VALUES(N'Invalid student status',N'UPDATE people.StudentProfile SET Status=''invalid'' WHERE StudentId=@student',547,N'CK_Student_Status');
INSERT @Cases VALUES(N'Duplicate student number',N'INSERT people.StudentProfile(SchoolId,PersonId,StudentNumber) VALUES(@s,@gp,N''QA-001'')',2627,N'UQ_Student_SchoolNumber');
INSERT @Cases VALUES(N'Duplicate year code',N'INSERT core.SchoolYear(SchoolId,Code,Name,StartDate,EndDate) VALUES(@s,N''QA-2026'',N''Duplicate'',''20260901'',''20270630'')',2627,N'UQ_SchoolYear_SchoolCode');
INSERT @Cases VALUES(N'Delete referenced student',N'DELETE people.StudentProfile WHERE StudentId=@student',547,N'REFERENCE constraint');
INSERT @Cases VALUES(N'Zero class capacity',N'UPDATE academic.ClassSection SET Capacity=0 WHERE ClassSectionId=@c',547,N'CK_ClassSection_Capacity');
INSERT @Cases VALUES(N'Negative charge',N'UPDATE finance.Charge SET Amount=-1 WHERE ChargeId=@charge',547,N'CK_Charge_Amount');
INSERT @Cases VALUES(N'Zero installment amount',N'UPDATE finance.Installment SET Amount=0 WHERE ChargeId=@charge',547,N'CK_Installment_Amount');
INSERT @Cases VALUES(N'Duplicate installment sequence',N'INSERT finance.Installment(SchoolId,ChargeId,SequenceNo,DueDate,Amount) VALUES(@s,@charge,1,''20261001'',10)',2627,N'UQ_Installment_Sequence');
INSERT @Cases VALUES(N'Component weight above 100',N'UPDATE assessment.GradingComponent SET WeightPercent=101 WHERE GradingComponentId=@component',547,N'CK_GradingComponent_Weight');
INSERT @Cases VALUES(N'Zero component max score',N'UPDATE assessment.GradingComponent SET MaximumScore=0 WHERE GradingComponentId=@component',547,N'CK_GradingComponent_Max');
INSERT @Cases VALUES(N'Credentials must include scheme and hash',N'UPDATE security.UserAccount SET CredentialHash=N''not-a-real-hash'' WHERE UserId=@u',547,N'CK_UserAccount_Credential');
INSERT @Cases VALUES(N'Duplicate normalized username',N'INSERT security.UserAccount(Username,NormalizedUsername) VALUES(N''other'',N''QA-ROLLBACK'')',2627,N'UQ_UserAccount_NormalizedUsername');
INSERT @Cases VALUES(N'Term outside school year rejected',N'UPDATE core.AcademicTerm SET StartDate=''20250901'',EndDate=''20260131'' WHERE TermId=@t',51111,NULL);
INSERT @Cases VALUES(N'Duplicate active enrollment rejected',N'INSERT people.StudentEnrollment(SchoolId,StudentId,SchoolYearId,ClassSectionId,StartDate) VALUES(@s,@student,@y,@c,''20260901'')',2601,N'UX_Enrollment_OneActiveStudentYear');
INSERT @Cases VALUES(N'Charge/account currency mismatch rejected',N'UPDATE finance.Charge SET CurrencyCode=''USD'' WHERE ChargeId=@charge',547,N'FK_Charge_AccountCurrency');
INSERT @Cases VALUES(N'Draft weights may be incomplete',N'INSERT assessment.GradingComponent(SchoolId,GradingPolicyId,Code,Name,MaximumScore,WeightPercent,SortOrder) VALUES(@s,@policy,N''QA-C2'',N''Extra'',100,50,2)',NULL,NULL);
INSERT @Cases VALUES(N'Year cannot exclude existing term',N'UPDATE core.SchoolYear SET StartDate=''20261001'' WHERE SchoolYearId=@y',51112,NULL);
INSERT @Cases VALUES(N'Account currency cannot invalidate charge',N'UPDATE finance.StudentFeeAccount SET CurrencyCode=''USD'' WHERE StudentFeeAccountId=@a',547,N'FK_Charge_AccountCurrency');
INSERT @Cases VALUES(N'Transfer preserves history',N'UPDATE people.StudentEnrollment SET Status=''transferred'',EndDate=''20260930'' WHERE EnrollmentId=@en; INSERT people.StudentEnrollment(SchoolId,StudentId,SchoolYearId,ClassSectionId,StartDate) VALUES(@s,@student,@y,@c,''20261001'')',NULL,NULL);
INSERT @Cases VALUES(N'Approve valid weighted policy',N'UPDATE assessment.GradingPolicy SET Status=''approved'' WHERE GradingPolicyId=@policy',NULL,NULL);
INSERT @Cases VALUES(N'Reject approval at total 50',N'UPDATE assessment.GradingComponent SET WeightPercent=50 WHERE GradingComponentId=@component; UPDATE assessment.GradingPolicy SET Status=''approved'' WHERE GradingPolicyId=@policy',51113,NULL);
INSERT @Cases VALUES(N'Reject approval without components',N'DELETE assessment.GradingComponent WHERE GradingPolicyId=@policy; UPDATE assessment.GradingPolicy SET Status=''approved'' WHERE GradingPolicyId=@policy',51113,NULL);
INSERT @Cases VALUES(N'Reject approval with null weight',N'UPDATE assessment.GradingComponent SET WeightPercent=NULL WHERE GradingComponentId=@component; UPDATE assessment.GradingPolicy SET Status=''approved'' WHERE GradingPolicyId=@policy',51113,NULL);
INSERT @Cases VALUES(N'Reject approved component update',N'UPDATE assessment.GradingPolicy SET Status=''approved'' WHERE GradingPolicyId=@policy; UPDATE assessment.GradingComponent SET WeightPercent=90 WHERE GradingComponentId=@component',51114,NULL);
INSERT @Cases VALUES(N'Reject approved component delete',N'UPDATE assessment.GradingPolicy SET Status=''approved'' WHERE GradingPolicyId=@policy; DELETE assessment.GradingComponent WHERE GradingComponentId=@component',51114,NULL);
INSERT @Cases VALUES(N'Reject approved component insert',N'UPDATE assessment.GradingPolicy SET Status=''approved'' WHERE GradingPolicyId=@policy; INSERT assessment.GradingComponent(SchoolId,GradingPolicyId,Code,Name,MaximumScore,WeightPercent,SortOrder) VALUES(@s,@policy,N''QA-EXTRA'',N''Extra'',100,1,2)',51114,NULL);
INSERT @Cases VALUES(N'Allow multirow approved reweight preserving 100',N'INSERT assessment.GradingComponent(SchoolId,GradingPolicyId,Code,Name,MaximumScore,WeightPercent,SortOrder) VALUES(@s,@policy,N''QA-EXTRA'',N''Extra'',100,0,2); UPDATE assessment.GradingPolicy SET Status=''approved'' WHERE GradingPolicyId=@policy; UPDATE assessment.GradingComponent SET WeightPercent=CASE WHEN GradingComponentId=@component THEN 60 ELSE 40 END WHERE GradingPolicyId=@policy',NULL,NULL);
INSERT @Cases VALUES(N'Descriptive policy needs no numeric weights',N'DELETE assessment.GradingComponent WHERE GradingPolicyId=@policy; UPDATE assessment.GradingPolicy SET AssessmentMode=''descriptive'',Status=''approved'' WHERE GradingPolicyId=@policy',NULL,NULL);
INSERT @Cases VALUES(N'Mode change validates weighted requirements',N'DELETE assessment.GradingComponent WHERE GradingPolicyId=@policy; UPDATE assessment.GradingPolicy SET AssessmentMode=''descriptive'',Status=''approved'' WHERE GradingPolicyId=@policy; UPDATE assessment.GradingPolicy SET AssessmentMode=''weighted'' WHERE GradingPolicyId=@policy',51113,NULL);
DECLARE @n int=1,@last int=(SELECT MAX(Id) FROM @Cases),@name nvarchar(160),@statement nvarchar(max),@batch nvarchar(max),@expected int,@text nvarchar(128),@err int,@detail nvarchar(2048);
WHILE @n<=@last
BEGIN
 SELECT @name=TestName,@statement=Statement,@expected=ExpectedError,@text=ExpectedText FROM @Cases WHERE Id=@n;
 SET @batch=@Fixture+CHAR(10)+@statement+N'; IF @@TRANCOUNT>0 ROLLBACK TRANSACTION;';
 BEGIN TRY
  EXEC sys.sp_executesql @batch;
  IF @@TRANCOUNT>0 ROLLBACK TRANSACTION;
  INSERT @Results VALUES(@name,CASE WHEN @expected IS NULL THEN 'PASS' ELSE 'FAIL' END,NULL,N'Operation accepted');
 END TRY
 BEGIN CATCH
  SELECT @err=ERROR_NUMBER(),@detail=ERROR_MESSAGE();
  IF @@TRANCOUNT>0 ROLLBACK TRANSACTION;
  INSERT @Results VALUES(@name,CASE WHEN @expected=@err AND (@text IS NULL OR CHARINDEX(@text,@detail)>0) THEN 'PASS' ELSE 'FAIL' END,@err,@detail);
 END CATCH;
 SET @n+=1;
END;
SELECT TestName,Result,ErrorNumber,Detail FROM @Results;
SELECT Result,COUNT(*) AS TestCount FROM @Results GROUP BY Result;
SELECT COUNT(*) AS RemainingFixtureOrganizations FROM core.Organization WHERE Code=N'QA-ROLLBACK';
IF EXISTS(SELECT 1 FROM @Results WHERE Result='FAIL') THROW 51020,'One or more business rule tests failed.',1;
IF EXISTS(SELECT 1 FROM core.Organization WHERE Code=N'QA-ROLLBACK') THROW 51021,'Fixture rollback failed.',1;





