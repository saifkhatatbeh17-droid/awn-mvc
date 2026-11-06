SET XACT_ABORT ON;SET NOCOUNT ON;SET QUOTED_IDENTIFIER ON;SET ANSI_NULLS ON;SET ANSI_PADDING ON;SET ANSI_WARNINGS ON;SET CONCAT_NULL_YIELDS_NULL ON;SET ARITHABORT ON;SET NUMERIC_ROUNDABORT OFF;
IF DB_NAME()<>'Awn_AcademicQA_20261104_225407_125dc8' THROW 52829,'Only the named disposable visual QA database is permitted.',1;
BEGIN TRANSACTION;
DECLARE @s uniqueidentifier='84e4dbdd-6d3c-4e4c-aac6-2b113d955f66',@cl uniqueidentifier='85467df6-1b8f-42b5-9628-55baaff4215a',@principal uniqueidentifier=(SELECT UserId FROM security.UserAccount WHERE UserName='principal');
DECLARE @fixtures table(AssignmentId uniqueidentifier,PolicyId uniqueidentifier,BookId uniqueidentifier,Code varchar(50),M1 decimal(9,4),M2 decimal(9,4),Participation decimal(9,4),FinalExam decimal(9,4));
INSERT @fixtures VALUES('41d954b0-ed20-4c00-91a4-23cbc6d3d23d','f0410000-0000-4000-8000-000000000001','f0410000-0000-4000-8000-000000000011','HOMEROOM-MATH-041',17,18,9,41),('f0400000-0000-4000-8000-000000000001','f0410000-0000-4000-8000-000000000002','f0410000-0000-4000-8000-000000000012','HOMEROOM-ARABIC-041',19,18,9,46);
DECLARE @ta uniqueidentifier,@policy uniqueidentifier,@book uniqueidentifier,@code varchar(50),@m1 decimal(9,4),@m2 decimal(9,4),@part decimal(9,4),@exam decimal(9,4),@actor uniqueidentifier;
DECLARE fixtures CURSOR LOCAL FAST_FORWARD FOR SELECT * FROM @fixtures;
OPEN fixtures;FETCH NEXT FROM fixtures INTO @ta,@policy,@book,@code,@m1,@m2,@part,@exam;
WHILE @@FETCH_STATUS=0
BEGIN
 IF NOT EXISTS(SELECT 1 FROM assessment.Gradebook WHERE GradebookId=@book)
 BEGIN
  SELECT @actor=u.UserId FROM academic.TeachingAssignment ta JOIN people.EmployeeProfile e ON e.EmployeeId=ta.EmployeeId JOIN security.UserAccount u ON u.PersonId=e.PersonId WHERE ta.TeachingAssignmentId=@ta;
  INSERT assessment.GradingPolicy(GradingPolicyId,SchoolId,SchoolYearId,TermId,StageId,GradeLevelId,SubjectId,Code,VersionNo,AssessmentMode,RoundingRule,Status,EffectiveFrom,EffectiveTo,CreatedByUserId,Title,TotalMaximum,ReviewStatus)
  SELECT @policy,@s,ta.SchoolYearId,ta.TermId,g.StageId,cl.GradeLevelId,ta.SubjectId,@code,1,'weighted','none','draft',term.StartDate,term.EndDate,@principal,N'شهر أول وثان ومشاركة ونهائي',100,'draft' FROM academic.TeachingAssignment ta JOIN academic.ClassSection cl ON cl.ClassSectionId=ta.ClassSectionId JOIN academic.GradeLevel g ON g.GradeLevelId=cl.GradeLevelId JOIN core.AcademicTerm term ON term.TermId=ta.TermId WHERE ta.TeachingAssignmentId=@ta;
  INSERT assessment.GradingComponent(SchoolId,GradingPolicyId,Code,Name,MaximumScore,WeightPercent,SortOrder,IsRequired,RegistrySlot) VALUES(@s,@policy,'M1',N'امتحان الشهر الأول',20,20,1,1,'month1'),(@s,@policy,'M2',N'امتحان الشهر الثاني',20,20,2,1,'month2'),(@s,@policy,'PART',N'المشاركة',10,10,3,1,'participation'),(@s,@policy,'FINAL',N'امتحان نهاية الفصل',50,50,4,1,'final_exam');
  UPDATE assessment.GradingPolicy SET Status='approved',ReviewStatus='approved' WHERE GradingPolicyId=@policy;
  INSERT assessment.Gradebook(GradebookId,SchoolId,TeachingAssignmentId,GradingPolicyId,CreatedByUserId) VALUES(@book,@s,@ta,@policy,@actor);
  EXEC assessment.SyncGradebookRoster @SchoolId=@s,@GradebookId=@book,@ActorUserId=@actor;
  EXEC sys.sp_set_session_context @key=N'Awn.GradingActor',@value=@actor;
  INSERT assessment.GradeItem(SchoolId,GradebookId,EnrollmentId,GradingComponentId,Score,UpdatedByUserId)
  SELECT @s,@book,ro.EnrollmentId,c.GradingComponentId,CASE c.RegistrySlot WHEN 'month1' THEN @m1 WHEN 'month2' THEN @m2 WHEN 'participation' THEN @part ELSE @exam END,@actor FROM assessment.GradebookEnrollment ro CROSS JOIN assessment.GradingComponent c WHERE ro.SchoolId=@s AND ro.GradebookId=@book AND c.GradingPolicyId=@policy;
  EXEC sys.sp_set_session_context @key=N'Awn.GradingActor',@value=NULL;
 END;
 FETCH NEXT FROM fixtures INTO @ta,@policy,@book,@code,@m1,@m2,@part,@exam;
END;
CLOSE fixtures;DEALLOCATE fixtures;
COMMIT;
