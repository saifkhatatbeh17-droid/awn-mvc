SET NOCOUNT ON;
SET XACT_ABORT ON;
ALTER TABLE assessment.Question ADD CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_Question_Created DEFAULT SYSUTCDATETIME(),Revision rowversion;
ALTER TABLE assessment.Exam ADD ReviewStatus varchar(20) NOT NULL CONSTRAINT DF_Exam_ReviewStatus DEFAULT 'draft',ReviewCycle int NOT NULL CONSTRAINT DF_Exam_ReviewCycle DEFAULT 0,OpensOnSchoolDate date NULL,ResultsReleasedAtUtc datetime2(3) NULL,Revision rowversion;
GO
ALTER TABLE assessment.Exam ADD CONSTRAINT CK_Exam_ReviewStatus CHECK(ReviewStatus IN('draft','submitted','approved','returned'));
ALTER TABLE assessment.Exam ADD CONSTRAINT CK_Exam_ReleaseClosed CHECK(ResultsReleasedAtUtc IS NULL OR Status IN('closed','archived'));
ALTER TABLE assessment.ExamAttempt ADD DeadlineAtUtc datetime2(3) NULL,GradedAtUtc datetime2(3) NULL,Revision rowversion;
CREATE TABLE assessment.ExamReview(
 ExamReviewId uniqueidentifier NOT NULL CONSTRAINT DF_ExamReview_Id DEFAULT NEWSEQUENTIALID(),SchoolId uniqueidentifier NOT NULL,ExamId uniqueidentifier NOT NULL,ReviewCycle int NOT NULL,Decision varchar(20) NOT NULL,Comments nvarchar(3000) NOT NULL,ReviewedByUserId uniqueidentifier NOT NULL,ReviewedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_ExamReview_Created DEFAULT SYSUTCDATETIME(),
 CONSTRAINT PK_ExamReview PRIMARY KEY(ExamReviewId),CONSTRAINT FK_ExamReview_Exam FOREIGN KEY(SchoolId,ExamId)REFERENCES assessment.Exam(SchoolId,ExamId),CONSTRAINT FK_ExamReview_Actor FOREIGN KEY(ReviewedByUserId)REFERENCES security.UserAccount(UserId),CONSTRAINT UQ_ExamReview_Cycle UNIQUE(SchoolId,ExamId,ReviewCycle),CONSTRAINT CK_ExamReview_Decision CHECK(Decision IN('approved','returned') AND ReviewCycle>0 AND LEN(LTRIM(RTRIM(Comments)))>0)
);
CREATE TABLE assessment.ExamResponseRevision(
 ExamResponseRevisionId uniqueidentifier NOT NULL CONSTRAINT DF_ExamResponseRevision_Id DEFAULT NEWSEQUENTIALID(),SchoolId uniqueidentifier NOT NULL,ExamResponseId uniqueidentifier NOT NULL,Score decimal(9,4) NOT NULL,Feedback nvarchar(2000) NULL,GradedByUserId uniqueidentifier NOT NULL,CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_ExamResponseRevision_Created DEFAULT SYSUTCDATETIME(),
 CONSTRAINT PK_ExamResponseRevision PRIMARY KEY(ExamResponseRevisionId),CONSTRAINT FK_ExamResponseRevision_Response FOREIGN KEY(SchoolId,ExamResponseId) REFERENCES assessment.ExamResponse(SchoolId,ExamResponseId),CONSTRAINT FK_ExamResponseRevision_Actor FOREIGN KEY(GradedByUserId) REFERENCES security.UserAccount(UserId),CONSTRAINT CK_ExamResponseRevision_Score CHECK(Score>=0)
);
INSERT security.Permission(Code,Description) SELECT v.Code,v.Name FROM(VALUES('questions.read',N'عرض أسئلة المعلم أو المعلمين المسندين'),('questions.manage',N'إنشاء إصدارات الأسئلة'),('exams.manage',N'إعداد الاختبارات ونشرها وتصحيحها وإعلانها'),('exams.review',N'مراجعة اختبار معلم ومادة مسندين'),('exams.take',N'أداء اختبار للشعبة المسجل بها الطالب'))v(Code,Name) WHERE NOT EXISTS(SELECT 1 FROM security.Permission p WHERE p.Code=v.Code);
INSERT security.RolePermission(RoleId,PermissionId) SELECT r.RoleId,p.PermissionId FROM(VALUES('teacher','questions.read'),('teacher','questions.manage'),('teacher','exams.manage'),('supervisor','questions.read'),('supervisor','exams.review'),('student','exams.take'))v(RoleCode,PermissionCode)JOIN security.Role r ON r.Code=v.RoleCode JOIN security.Permission p ON p.Code=v.PermissionCode WHERE NOT EXISTS(SELECT 1 FROM security.RolePermission x WHERE x.RoleId=r.RoleId AND x.PermissionId=p.PermissionId);
GO
EXEC(N'CREATE OR ALTER TRIGGER assessment.TR_ExamReview_Immutable ON assessment.ExamReview AFTER UPDATE,DELETE AS BEGIN SET NOCOUNT ON;IF EXISTS(SELECT 1 FROM deleted)THROW 52601,''Exam review history is immutable.'',1;END;');
EXEC(N'CREATE OR ALTER TRIGGER assessment.TR_ExamResponseRevision_Immutable ON assessment.ExamResponseRevision AFTER UPDATE,DELETE AS BEGIN SET NOCOUNT ON;IF EXISTS(SELECT 1 FROM deleted)THROW 52602,''Exam grading history is immutable.'',1;END;');
GRANT SELECT,INSERT ON assessment.ExamReview TO awn_backend;
GRANT SELECT,INSERT ON assessment.ExamResponseRevision TO awn_backend;
DENY UPDATE,DELETE ON assessment.ExamReview TO awn_backend;
DENY UPDATE,DELETE ON assessment.ExamResponseRevision TO awn_backend;

GO
EXEC(N'CREATE OR ALTER TRIGGER assessment.TR_ExamQuestion_WorkflowFrozen ON assessment.ExamQuestion AFTER INSERT,UPDATE,DELETE AS BEGIN SET NOCOUNT ON;IF EXISTS(SELECT 1 FROM (SELECT SchoolId,ExamId FROM inserted UNION SELECT SchoolId,ExamId FROM deleted)x JOIN assessment.Exam e ON e.SchoolId=x.SchoolId AND e.ExamId=x.ExamId WHERE e.Status<>''draft'' OR e.ReviewStatus IN(''submitted'',''approved''))THROW 52604,''Reviewed or released exam questions are frozen.'',1;END;');
EXEC(N'CREATE OR ALTER TRIGGER assessment.TR_Exam_ResponseHistoryBounds ON assessment.ExamResponseRevision AFTER INSERT AS BEGIN SET NOCOUNT ON;IF EXISTS(SELECT 1 FROM inserted i JOIN assessment.ExamResponse r ON r.SchoolId=i.SchoolId AND r.ExamResponseId=i.ExamResponseId JOIN assessment.ExamQuestion q ON q.SchoolId=r.SchoolId AND q.ExamQuestionId=r.ExamQuestionId WHERE i.Score>q.MaximumScore)THROW 52605,''Historical score exceeds question maximum.'',1;END;');
EXEC(N'CREATE OR ALTER TRIGGER assessment.TR_Exam_ReleasedIdentity ON assessment.Exam AFTER UPDATE,DELETE AS BEGIN SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM deleted d LEFT JOIN inserted i ON i.ExamId=d.ExamId WHERE i.ExamId IS NULL OR d.Status<>''draft'' AND(i.SchoolId<>d.SchoolId OR i.TeachingAssignmentId<>d.TeachingAssignmentId OR i.Title<>d.Title OR i.OpensAtUtc<>d.OpensAtUtc OR ISNULL(CONVERT(char(10),i.OpensOnSchoolDate,23),'''')<>ISNULL(CONVERT(char(10),d.OpensOnSchoolDate,23),'''') OR i.ClosesAtUtc<>d.ClosesAtUtc OR i.DurationMinutes<>d.DurationMinutes OR i.MaximumAttempts<>d.MaximumAttempts OR i.ReviewStatus<>d.ReviewStatus OR i.ReviewCycle<>d.ReviewCycle OR i.Status=''draft'' OR d.ResultsReleasedAtUtc IS NOT NULL AND(i.ResultsReleasedAtUtc IS NULL OR i.ResultsReleasedAtUtc<>d.ResultsReleasedAtUtc)))THROW 52606,''Published exam identity is immutable.'',1;
 IF EXISTS(SELECT 1 FROM inserted i JOIN assessment.ExamAttempt a ON a.SchoolId=i.SchoolId AND a.ExamId=i.ExamId WHERE i.ResultsReleasedAtUtc IS NOT NULL AND a.Status NOT IN(''graded'',''void''))THROW 52607,''Approve grading before releasing results.'',1;
END;');

GO
EXEC(N'CREATE OR ALTER TRIGGER assessment.TR_ExamResponse_WorkflowFrozen ON assessment.ExamResponse AFTER UPDATE,DELETE AS BEGIN SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM deleted d JOIN assessment.ExamAttempt a ON a.SchoolId=d.SchoolId AND a.ExamAttemptId=d.ExamAttemptId LEFT JOIN inserted i ON i.ExamResponseId=d.ExamResponseId WHERE a.Status<>''in_progress'' AND(i.ExamResponseId IS NULL OR i.AnswerJson<>d.AnswerJson OR i.ExamId<>d.ExamId OR i.ExamQuestionId<>d.ExamQuestionId OR i.ExamAttemptId<>d.ExamAttemptId))THROW 52608,''Submitted answers are immutable.'',1;
 IF EXISTS(SELECT 1 FROM deleted d JOIN assessment.Exam e ON e.SchoolId=d.SchoolId AND e.ExamId=d.ExamId LEFT JOIN inserted i ON i.ExamResponseId=d.ExamResponseId WHERE e.ResultsReleasedAtUtc IS NOT NULL AND(i.ExamResponseId IS NULL OR ISNULL(i.Score,-1)<>ISNULL(d.Score,-1) OR ISNULL(i.Feedback,N'''')<>ISNULL(d.Feedback,N'''')))THROW 52609,''Announced scores are frozen.'',1;
END;');
EXEC(N'CREATE OR ALTER TRIGGER assessment.TR_ExamAttempt_WorkflowFrozen ON assessment.ExamAttempt AFTER UPDATE,DELETE AS BEGIN SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM deleted d LEFT JOIN inserted i ON i.ExamAttemptId=d.ExamAttemptId JOIN assessment.Exam e ON e.SchoolId=d.SchoolId AND e.ExamId=d.ExamId WHERE i.ExamAttemptId IS NULL OR i.ExamId<>d.ExamId OR i.EnrollmentId<>d.EnrollmentId OR i.AttemptNo<>d.AttemptNo OR i.StartedAtUtc<>d.StartedAtUtc OR ISNULL(i.DeadlineAtUtc,''99991231'')<>ISNULL(d.DeadlineAtUtc,''99991231'') OR d.SubmittedAtUtc IS NOT NULL AND(i.SubmittedAtUtc IS NULL OR i.SubmittedAtUtc<>d.SubmittedAtUtc) OR d.Status<>''in_progress'' AND i.Status=''in_progress'' OR e.ResultsReleasedAtUtc IS NOT NULL AND i.Status<>d.Status)THROW 52610,''Attempt identity and submission cannot be reset.'',1;
END;');
