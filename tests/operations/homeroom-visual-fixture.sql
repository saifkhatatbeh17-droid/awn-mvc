SET XACT_ABORT ON;
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET ANSI_WARNINGS ON;
SET ANSI_PADDING ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET ARITHABORT ON;
SET NUMERIC_ROUNDABORT OFF;
IF DB_NAME()<>'Awn_AcademicQA_20261104_225407_125dc8' THROW 52581,'This fixture is restricted to the named disposable visual QA database.',1;
BEGIN TRANSACTION;
DECLARE @s uniqueidentifier='84e4dbdd-6d3c-4e4c-aac6-2b113d955f66',@cl uniqueidentifier='85467df6-1b8f-42b5-9628-55baaff4215a',@ta uniqueidentifier='f0400000-0000-4000-8000-000000000001',@policy uniqueidentifier='f0400000-0000-4000-8000-000000000002',@book uniqueidentifier='f0400000-0000-4000-8000-000000000003',@lesson uniqueidentifier='f0400000-0000-4000-8000-000000000004',@session uniqueidentifier='f0400000-0000-4000-8000-000000000005',@pub uniqueidentifier='f0400000-0000-4000-8000-000000000006';
DECLARE @teacher uniqueidentifier=(SELECT u.UserId FROM security.UserAccount u JOIN people.EmployeeProfile e ON e.PersonId=u.PersonId WHERE e.EmployeeId='f2324c47-4580-4828-b251-45e90fd73435'),@principal uniqueidentifier=(SELECT UserId FROM security.UserAccount WHERE UserName='principal'),@period uniqueidentifier=(SELECT PeriodId FROM academic.PeriodDefinition WHERE SchoolId=@s AND SequenceNo=5),@en uniqueidentifier=(SELECT EnrollmentId FROM people.StudentEnrollment WHERE StudentId='57e26e2b-fbbc-4b0f-8394-e76493bde98f' AND ClassSectionId=@cl);
IF NOT EXISTS(SELECT 1 FROM academic.TeachingAssignment WHERE TeachingAssignmentId=@ta)
BEGIN
 INSERT academic.TeachingAssignment(TeachingAssignmentId,SchoolId,SchoolYearId,TermId,EmployeeId,SubjectId,ClassSectionId)
 SELECT @ta,SchoolId,SchoolYearId,TermId,'f2324c47-4580-4828-b251-45e90fd73435','8c419aa1-0d1f-46c6-a7fe-0fea302fdd50',@cl FROM academic.TeachingAssignment WHERE TeachingAssignmentId='41d954b0-ed20-4c00-91a4-23cbc6d3d23d';
 INSERT academic.TimetableLesson(TimetableLessonId,SchoolId,SchoolYearId,TermId,TeachingAssignmentId,DayOfWeek,PeriodId,EffectiveFrom,EffectiveTo)
 SELECT @lesson,@s,SchoolYearId,TermId,@ta,2,@period,'2026-10-27','2026-10-27' FROM academic.TeachingAssignment WHERE TeachingAssignmentId=@ta;
 INSERT attendance.AttendanceSession(AttendanceSessionId,SchoolId,SessionDate,SessionType,ClassSectionId,PeriodId,TakenByUserId,Status,SubmittedAtUtc,TimetableLessonId) VALUES(@session,@s,'2026-10-27','student_class',@cl,@period,@teacher,'draft',NULL,@lesson);
 INSERT attendance.StudentAttendance(AttendanceSessionId,SchoolId,EnrollmentId,StatusCode,Reason,Source,RecordedByUserId) VALUES(@session,@s,@en,'late',N'اختبار متابعة مادة أخرى','manual',@teacher);
 UPDATE attendance.AttendanceSession SET Status='submitted',SubmittedAtUtc=SYSUTCDATETIME() WHERE AttendanceSessionId=@session;
 INSERT assessment.GradingPolicy(GradingPolicyId,SchoolId,SchoolYearId,TermId,StageId,GradeLevelId,SubjectId,Code,VersionNo,AssessmentMode,RoundingRule,Status,EffectiveFrom,EffectiveTo,CreatedByUserId,Title,TotalMaximum,ReviewStatus)
 SELECT TOP 1 @policy,p.SchoolId,p.SchoolYearId,p.TermId,p.StageId,cl.GradeLevelId,'8c419aa1-0d1f-46c6-a7fe-0fea302fdd50','HOMEROOM-QA-040',1,'weighted','none','draft',p.EffectiveFrom,p.EffectiveTo,@principal,N'تقييم العربية التجريبي',100,'draft' FROM assessment.GradingPolicy p JOIN academic.ClassSection cl ON cl.ClassSectionId=@cl WHERE p.SchoolId=@s AND p.AssessmentMode='weighted';
 INSERT assessment.GradingComponent(SchoolId,GradingPolicyId,Code,Name,MaximumScore,WeightPercent,SortOrder,IsRequired) VALUES(@s,@policy,'TOTAL',N'التقييم الكلي',100,100,1,1);
 UPDATE assessment.GradingPolicy SET Status='approved',ReviewStatus='approved' WHERE GradingPolicyId=@policy;
 INSERT assessment.Gradebook(GradebookId,SchoolId,TeachingAssignmentId,GradingPolicyId,CreatedByUserId) VALUES(@book,@s,@ta,@policy,@teacher);
 INSERT assessment.GradePublication(GradePublicationId,SchoolId,GradebookId,VersionNo,SnapshotHash,PublishedByUserId) VALUES(@pub,@s,@book,1,HASHBYTES('SHA2_256','homeroom-040'),@principal);
 INSERT assessment.PublishedGrade(SchoolId,GradePublicationId,EnrollmentId,Score,MaximumScore,DetailsJson) VALUES(@s,@pub,@en,92,100,N'{"components":[{"name":"التقييم الكلي","score":92,"maximumScore":100}]}');
 UPDATE assessment.GradePublication SET SealedAtUtc=SYSUTCDATETIME() WHERE GradePublicationId=@pub;
END;
COMMIT;


