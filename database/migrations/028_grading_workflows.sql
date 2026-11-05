SET NOCOUNT ON;
SET XACT_ABORT ON;
ALTER TABLE assessment.GradingPolicy ADD Title nvarchar(200) NULL,TotalMaximum decimal(9,4) NULL,ReviewStatus varchar(20) NOT NULL CONSTRAINT DF_GradingPolicy_Review DEFAULT 'draft';
ALTER TABLE assessment.Certificate ADD EncryptedToken nvarchar(2000) NULL;
GO
UPDATE assessment.GradingPolicy SET Title=Code,TotalMaximum=CASE WHEN AssessmentMode='descriptive' THEN NULL ELSE 100 END,ReviewStatus=CASE WHEN Status='draft' THEN 'draft' ELSE 'approved' END;
ALTER TABLE assessment.GradingPolicy ALTER COLUMN Title nvarchar(200) NOT NULL;
ALTER TABLE assessment.GradingPolicy ADD CONSTRAINT CK_GradingPolicy_Review CHECK(ReviewStatus IN('draft','submitted','approved','returned')),CONSTRAINT CK_GradingPolicy_Total CHECK((AssessmentMode='descriptive' AND TotalMaximum IS NULL) OR(AssessmentMode<>'descriptive' AND TotalMaximum IS NOT NULL AND TotalMaximum>0));
CREATE TABLE assessment.GradingLevel(
 SchoolId uniqueidentifier NOT NULL,GradingPolicyId uniqueidentifier NOT NULL,Name nvarchar(100) NOT NULL,SortOrder smallint NOT NULL,
 CONSTRAINT PK_GradingLevel PRIMARY KEY(SchoolId,GradingPolicyId,Name),CONSTRAINT FK_GradingLevel_Policy FOREIGN KEY(SchoolId,GradingPolicyId) REFERENCES assessment.GradingPolicy(SchoolId,GradingPolicyId),CONSTRAINT CK_GradingLevel_Order CHECK(SortOrder>=0)
);
CREATE TABLE assessment.PolicyReview(
 PolicyReviewId uniqueidentifier NOT NULL CONSTRAINT DF_PolicyReview_Id DEFAULT NEWSEQUENTIALID(),SchoolId uniqueidentifier NOT NULL,GradingPolicyId uniqueidentifier NOT NULL,Decision varchar(20) NOT NULL,Note nvarchar(2000) NOT NULL,ActorUserId uniqueidentifier NOT NULL,CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_PolicyReview_At DEFAULT SYSUTCDATETIME(),
 CONSTRAINT PK_PolicyReview PRIMARY KEY(PolicyReviewId),CONSTRAINT FK_PolicyReview_Policy FOREIGN KEY(SchoolId,GradingPolicyId) REFERENCES assessment.GradingPolicy(SchoolId,GradingPolicyId),CONSTRAINT FK_PolicyReview_Actor FOREIGN KEY(ActorUserId) REFERENCES security.UserAccount(UserId),CONSTRAINT CK_PolicyReview_Decision CHECK(Decision IN('submitted','approved','returned','retired') AND LEN(LTRIM(RTRIM(Note)))>0)
);
CREATE TABLE assessment.GradebookEnrollment(
 SchoolId uniqueidentifier NOT NULL,GradebookId uniqueidentifier NOT NULL,EnrollmentId uniqueidentifier NOT NULL,StudentName nvarchar(300) NOT NULL,StudentCode nvarchar(80) NOT NULL,
 CONSTRAINT PK_GradebookEnrollment PRIMARY KEY(SchoolId,GradebookId,EnrollmentId),CONSTRAINT FK_GradebookEnrollment_Book FOREIGN KEY(SchoolId,GradebookId) REFERENCES assessment.Gradebook(SchoolId,GradebookId),CONSTRAINT FK_GradebookEnrollment_Enrollment FOREIGN KEY(SchoolId,EnrollmentId) REFERENCES people.StudentEnrollment(SchoolId,EnrollmentId)
);
INSERT assessment.GradebookEnrollment(SchoolId,GradebookId,EnrollmentId,StudentName,StudentCode) SELECT DISTINCT g.SchoolId,g.GradebookId,g.EnrollmentId,CONCAT(p.GivenName,N' ',p.FamilyName),s.StudentNumber FROM assessment.GradeItem g JOIN people.StudentEnrollment e ON e.EnrollmentId=g.EnrollmentId JOIN people.StudentProfile s ON s.StudentId=e.StudentId JOIN people.Person p ON p.PersonId=s.PersonId;
ALTER TABLE assessment.GradeItem ADD CONSTRAINT FK_GradeItem_Roster FOREIGN KEY(SchoolId,GradebookId,EnrollmentId) REFERENCES assessment.GradebookEnrollment(SchoolId,GradebookId,EnrollmentId);
CREATE TABLE assessment.GradeItemRevision(
 GradeItemRevisionId uniqueidentifier NOT NULL CONSTRAINT DF_GradeItemRevision_Id DEFAULT NEWSEQUENTIALID(),SchoolId uniqueidentifier NOT NULL,GradebookId uniqueidentifier NOT NULL,EnrollmentId uniqueidentifier NOT NULL,GradingComponentId uniqueidentifier NOT NULL,Score decimal(9,4) NULL,DescriptiveLevel nvarchar(100) NULL,Feedback nvarchar(2000) NULL,ActionCode varchar(10) NOT NULL,ActorUserId uniqueidentifier NOT NULL,CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_GradeItemRevision_At DEFAULT SYSUTCDATETIME(),
 CONSTRAINT PK_GradeItemRevision PRIMARY KEY(GradeItemRevisionId),CONSTRAINT FK_GradeItemRevision_Book FOREIGN KEY(SchoolId,GradebookId) REFERENCES assessment.Gradebook(SchoolId,GradebookId),CONSTRAINT FK_GradeItemRevision_Enrollment FOREIGN KEY(SchoolId,EnrollmentId) REFERENCES people.StudentEnrollment(SchoolId,EnrollmentId),CONSTRAINT FK_GradeItemRevision_Component FOREIGN KEY(SchoolId,GradingComponentId) REFERENCES assessment.GradingComponent(SchoolId,GradingComponentId),CONSTRAINT FK_GradeItemRevision_Actor FOREIGN KEY(ActorUserId) REFERENCES security.UserAccount(UserId),CONSTRAINT CK_GradeItemRevision_Action CHECK(ActionCode IN('saved','cleared'))
);
CREATE INDEX IX_GradeItemRevision_Book ON assessment.GradeItemRevision(SchoolId,GradebookId,CreatedAtUtc);
INSERT security.Permission(Code,Description) SELECT v.Code,v.Name FROM(VALUES('grading.policies.prepare',N'إعداد سياسات العلامات'),('grading.policies.approve',N'اعتماد سياسات العلامات'),('grades.read.published',N'قراءة العلامات المنشورة للطالب والأبناء'),('certificates.issue',N'إصدار الشهادات ونتائج التحقق'))v(Code,Name)WHERE NOT EXISTS(SELECT 1 FROM security.Permission p WHERE p.Code=v.Code);
INSERT security.RolePermission(RoleId,PermissionId)SELECT r.RoleId,p.PermissionId FROM(VALUES('school_admin','grading.policies.prepare'),('principal','grading.policies.approve'),('principal','certificates.issue'),('student','grades.read.published'),('parent','grades.read.published'))v(RoleCode,PermissionCode)JOIN security.Role r ON r.Code=v.RoleCode JOIN security.Permission p ON p.Code=v.PermissionCode WHERE NOT EXISTS(SELECT 1 FROM security.RolePermission x WHERE x.RoleId=r.RoleId AND x.PermissionId=p.PermissionId);
GRANT SELECT,INSERT ON assessment.PolicyReview TO awn_backend;
GRANT SELECT,INSERT,UPDATE,DELETE ON assessment.GradingLevel TO awn_backend;
GRANT SELECT ON assessment.GradebookEnrollment TO awn_backend;
GRANT SELECT,INSERT ON assessment.GradeItemRevision TO awn_backend;
DENY UPDATE,DELETE ON assessment.PolicyReview TO awn_backend;
DENY UPDATE,DELETE ON assessment.GradeItemRevision TO awn_backend;
GO

EXEC(N'CREATE OR ALTER TRIGGER assessment.TR_Policy_ApprovedFrozen ON assessment.GradingPolicy AFTER UPDATE,DELETE AS BEGIN SET NOCOUNT ON;
IF EXISTS(SELECT 1 FROM deleted d LEFT JOIN inserted i ON i.GradingPolicyId=d.GradingPolicyId WHERE d.Status<>''draft'' AND(i.GradingPolicyId IS NULL OR NOT(d.Status=i.Status OR(d.Status=''approved'' AND i.Status=''retired'')) OR EXISTS(SELECT d.SchoolId,d.SchoolYearId,d.TermId,d.StageId,d.GradeLevelId,d.SubjectId,d.Code,d.VersionNo,d.AssessmentMode,d.RoundingRule,d.TotalMaximum,d.Title,d.EffectiveFrom,d.EffectiveTo,d.CreatedByUserId EXCEPT SELECT i.SchoolId,i.SchoolYearId,i.TermId,i.StageId,i.GradeLevelId,i.SubjectId,i.Code,i.VersionNo,i.AssessmentMode,i.RoundingRule,i.TotalMaximum,i.Title,i.EffectiveFrom,i.EffectiveTo,i.CreatedByUserId))) THROW 52801,''Approved policy content is immutable.'',1;
IF EXISTS(SELECT 1 FROM inserted p WHERE p.Status=''approved'' AND(p.ReviewStatus<>''approved'' OR NOT EXISTS(SELECT 1 FROM assessment.GradingComponent c WHERE c.GradingPolicyId=p.GradingPolicyId) OR(p.AssessmentMode IN(''descriptive'',''hybrid'') AND(SELECT COUNT(*) FROM assessment.GradingLevel l WHERE l.GradingPolicyId=p.GradingPolicyId)<2) OR(p.AssessmentMode IN(''weighted'',''hybrid'') AND COALESCE((SELECT SUM(WeightPercent) FROM assessment.GradingComponent c WHERE c.GradingPolicyId=p.GradingPolicyId AND c.MaximumScore IS NOT NULL),-1)<>100))) THROW 52802,''Approved policy needs valid components and levels.'',1;
END;');
GO

EXEC(N'CREATE OR ALTER TRIGGER assessment.TR_GradingComponent_Frozen ON assessment.GradingComponent AFTER INSERT,UPDATE,DELETE AS BEGIN SET NOCOUNT ON;IF EXISTS(SELECT 1 FROM(SELECT SchoolId,GradingPolicyId FROM inserted UNION SELECT SchoolId,GradingPolicyId FROM deleted)x JOIN assessment.GradingPolicy p ON p.SchoolId=x.SchoolId AND p.GradingPolicyId=x.GradingPolicyId WHERE p.Status<>''draft'') THROW 52803,''Approved policy components and levels are immutable.'',1;END;');
GO

EXEC(N'CREATE OR ALTER TRIGGER assessment.TR_GradingLevel_Frozen ON assessment.GradingLevel AFTER INSERT,UPDATE,DELETE AS BEGIN SET NOCOUNT ON;IF EXISTS(SELECT 1 FROM(SELECT SchoolId,GradingPolicyId FROM inserted UNION SELECT SchoolId,GradingPolicyId FROM deleted)x JOIN assessment.GradingPolicy p ON p.SchoolId=x.SchoolId AND p.GradingPolicyId=x.GradingPolicyId WHERE p.Status<>''draft'') THROW 52803,''Approved policy components and levels are immutable.'',1;END;');
GO

EXEC(N'CREATE OR ALTER TRIGGER assessment.TR_PolicyReview_AppendOnly ON assessment.PolicyReview AFTER UPDATE,DELETE AS BEGIN SET NOCOUNT ON;IF EXISTS(SELECT 1 FROM deleted) THROW 52804,''Grading history is append only.'',1;END;');
GO

EXEC(N'CREATE OR ALTER TRIGGER assessment.TR_GradeItemRevision_AppendOnly ON assessment.GradeItemRevision AFTER UPDATE,DELETE AS BEGIN SET NOCOUNT ON;IF EXISTS(SELECT 1 FROM deleted) THROW 52804,''Grading history is append only.'',1;END;');
GO

EXEC(N'CREATE OR ALTER TRIGGER assessment.TR_GradeItem_Workflow ON assessment.GradeItem AFTER INSERT,UPDATE,DELETE AS BEGIN SET NOCOUNT ON;
IF EXISTS(SELECT 1 FROM(SELECT SchoolId,GradebookId FROM inserted UNION SELECT SchoolId,GradebookId FROM deleted)x JOIN assessment.Gradebook b ON b.SchoolId=x.SchoolId AND b.GradebookId=x.GradebookId WHERE b.Status NOT IN(''draft'',''returned'')) THROW 52805,''Gradebook is not editable.'',1;
IF EXISTS(SELECT 1 FROM inserted i JOIN assessment.GradingComponent c ON c.GradingComponentId=i.GradingComponentId WHERE(c.MaximumScore IS NOT NULL AND(i.Score IS NULL OR i.Score>c.MaximumScore OR i.DescriptiveLevel IS NOT NULL)) OR(c.MaximumScore IS NULL AND(i.Score IS NOT NULL OR NOT EXISTS(SELECT 1 FROM assessment.GradingLevel l WHERE l.SchoolId=i.SchoolId AND l.GradingPolicyId=c.GradingPolicyId AND l.Name=i.DescriptiveLevel)))) THROW 52806,''Grade value does not match the policy component.'',1;
INSERT assessment.GradeItemRevision(SchoolId,GradebookId,EnrollmentId,GradingComponentId,Score,DescriptiveLevel,Feedback,ActionCode,ActorUserId)
SELECT SchoolId,GradebookId,EnrollmentId,GradingComponentId,Score,DescriptiveLevel,Feedback,''saved'',UpdatedByUserId FROM inserted;
INSERT assessment.GradeItemRevision(SchoolId,GradebookId,EnrollmentId,GradingComponentId,Score,DescriptiveLevel,Feedback,ActionCode,ActorUserId)
SELECT d.SchoolId,d.GradebookId,d.EnrollmentId,d.GradingComponentId,d.Score,d.DescriptiveLevel,d.Feedback,''cleared'',COALESCE(TRY_CONVERT(uniqueidentifier,SESSION_CONTEXT(N''Awn.GradingActor'')),d.UpdatedByUserId) FROM deleted d WHERE NOT EXISTS(SELECT 1 FROM inserted i WHERE i.GradeItemId=d.GradeItemId);
END;');
GO

EXEC(N'CREATE OR ALTER TRIGGER assessment.TR_GradebookEnrollment_Frozen ON assessment.GradebookEnrollment AFTER INSERT,UPDATE,DELETE AS BEGIN SET NOCOUNT ON;
IF EXISTS(SELECT 1 FROM deleted) THROW 52807,''Captured roster rows are immutable.'',1;
IF EXISTS(SELECT 1 FROM inserted i JOIN assessment.Gradebook b ON b.SchoolId=i.SchoolId AND b.GradebookId=i.GradebookId JOIN academic.TeachingAssignment ta ON ta.TeachingAssignmentId=b.TeachingAssignmentId JOIN people.StudentEnrollment e ON e.EnrollmentId=i.EnrollmentId WHERE b.Status NOT IN(''draft'',''returned'') OR e.ClassSectionId<>ta.ClassSectionId OR e.SchoolYearId<>ta.SchoolYearId) THROW 52807,''Roster must match the editable gradebook class and year.'',1;
END;');
GO

EXEC(N'CREATE OR ALTER PROCEDURE assessment.CreateGradebook @SchoolId uniqueidentifier,@GradebookId uniqueidentifier,@TeachingAssignmentId uniqueidentifier,@GradingPolicyId uniqueidentifier,@ActorUserId uniqueidentifier AS BEGIN SET NOCOUNT ON;SET XACT_ABORT ON;
IF security.HasSchoolPermission(@ActorUserId,@SchoolId,''grades.enter'')=0 THROW 51603,''Permission denied.'',1;
IF NOT EXISTS(SELECT 1 FROM assessment.GradingPolicy WHERE SchoolId=@SchoolId AND GradingPolicyId=@GradingPolicyId AND Status=''approved'') THROW 51605,''An approved policy is required.'',1;
INSERT assessment.Gradebook(GradebookId,SchoolId,TeachingAssignmentId,GradingPolicyId,CreatedByUserId)VALUES(@GradebookId,@SchoolId,@TeachingAssignmentId,@GradingPolicyId,@ActorUserId);
END;');
GO

EXEC(N'CREATE OR ALTER PROCEDURE assessment.SyncGradebookRoster @SchoolId uniqueidentifier,@GradebookId uniqueidentifier,@ActorUserId uniqueidentifier AS BEGIN SET NOCOUNT ON;SET XACT_ABORT ON;
IF security.HasSchoolPermission(@ActorUserId,@SchoolId,''grades.enter'')=0 THROW 51603,''Permission denied.'',1;
IF NOT EXISTS(SELECT 1 FROM assessment.Gradebook WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@SchoolId AND GradebookId=@GradebookId AND Status IN(''draft'',''returned'')) THROW 52805,''Gradebook is not editable.'',1;
INSERT assessment.GradebookEnrollment(SchoolId,GradebookId,EnrollmentId,StudentName,StudentCode)
SELECT @SchoolId,@GradebookId,e.EnrollmentId,CONCAT(p.GivenName,N'' '',p.FamilyName),s.StudentNumber FROM assessment.Gradebook b JOIN academic.TeachingAssignment ta ON ta.TeachingAssignmentId=b.TeachingAssignmentId JOIN core.AcademicTerm term ON term.TermId=ta.TermId JOIN people.StudentEnrollment e ON e.SchoolId=ta.SchoolId AND e.ClassSectionId=ta.ClassSectionId AND e.SchoolYearId=ta.SchoolYearId JOIN people.StudentProfile s ON s.StudentId=e.StudentId JOIN people.Person p ON p.PersonId=s.PersonId WHERE b.SchoolId=@SchoolId AND b.GradebookId=@GradebookId AND e.Status<>''cancelled'' AND e.StartDate<=term.EndDate AND COALESCE(e.EndDate,''99991231'')>=term.StartDate AND NOT EXISTS(SELECT 1 FROM assessment.GradebookEnrollment x JOIN people.StudentEnrollment xe ON xe.EnrollmentId=x.EnrollmentId WHERE x.SchoolId=@SchoolId AND x.GradebookId=@GradebookId AND xe.StudentId=e.StudentId)
AND NOT EXISTS(SELECT 1 FROM people.StudentEnrollment e2 WHERE e2.SchoolId=e.SchoolId AND e2.ClassSectionId=e.ClassSectionId AND e2.SchoolYearId=e.SchoolYearId AND e2.StudentId=e.StudentId AND e2.Status<>''cancelled'' AND e2.StartDate<=term.EndDate AND COALESCE(e2.EndDate,''99991231'')>=term.StartDate AND(e2.StartDate>e.StartDate OR(e2.StartDate=e.StartDate AND e2.EnrollmentId>e.EnrollmentId)));
END;');
GO

EXEC(N'CREATE OR ALTER PROCEDURE assessment.TouchGradebook @SchoolId uniqueidentifier,@GradebookId uniqueidentifier,@ActorUserId uniqueidentifier,@ExpectedRevision int AS BEGIN SET NOCOUNT ON;SET XACT_ABORT ON;
IF security.HasSchoolPermission(@ActorUserId,@SchoolId,''grades.enter'')=0 THROW 51603,''Permission denied.'',1;
IF @ExpectedRevision IS NULL OR NOT EXISTS(SELECT 1 FROM assessment.Gradebook WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@SchoolId AND GradebookId=@GradebookId AND Revision=@ExpectedRevision AND Status IN(''draft'',''returned'')) THROW 51602,''Gradebook not found or stale revision.'',1;
UPDATE assessment.Gradebook SET Revision=Revision+1 WHERE SchoolId=@SchoolId AND GradebookId=@GradebookId;
END;');
GO

EXEC(N'CREATE OR ALTER PROCEDURE assessment.PublishGradebook @SchoolId uniqueidentifier,@GradebookId uniqueidentifier,@ActorUserId uniqueidentifier,@ExpectedRevision int AS BEGIN SET NOCOUNT ON;SET XACT_ABORT ON;
DECLARE @status varchar(20),@revision int,@policy uniqueidentifier,@mode varchar(20),@round varchar(20),@maximum decimal(9,4),@version int,@pub uniqueidentifier=NEWID(),@payload nvarchar(max);
BEGIN TRY BEGIN TRANSACTION;
SELECT @status=b.Status,@revision=b.Revision,@policy=b.GradingPolicyId,@mode=p.AssessmentMode,@round=p.RoundingRule,@maximum=p.TotalMaximum FROM assessment.Gradebook b WITH(UPDLOCK,HOLDLOCK) JOIN assessment.GradingPolicy p ON p.GradingPolicyId=b.GradingPolicyId WHERE b.SchoolId=@SchoolId AND b.GradebookId=@GradebookId AND p.Status IN(''approved'',''retired'');
IF @ExpectedRevision IS NULL OR @ExpectedRevision<=0 OR @status IS NULL OR @status<>''approved'' OR @ExpectedRevision<>@revision THROW 51606,''Approved gradebook with current revision required.'',1;
IF security.HasSchoolPermission(@ActorUserId,@SchoolId,''grades.publish'')=0 THROW 51603,''Permission denied.'',1;
IF NOT EXISTS(SELECT 1 FROM assessment.GradebookEnrollment WHERE SchoolId=@SchoolId AND GradebookId=@GradebookId) THROW 51609,''No captured students.'',1;
IF NOT EXISTS(SELECT 1 FROM assessment.GradingComponent WHERE GradingPolicyId=@policy) THROW 51607,''Policy has no components.'',1;
IF EXISTS(SELECT 1 FROM assessment.GradebookEnrollment e WITH(UPDLOCK,HOLDLOCK) CROSS JOIN assessment.GradingComponent c LEFT JOIN assessment.GradeItem g ON g.SchoolId=e.SchoolId AND g.GradebookId=e.GradebookId AND g.EnrollmentId=e.EnrollmentId AND g.GradingComponentId=c.GradingComponentId WHERE e.SchoolId=@SchoolId AND e.GradebookId=@GradebookId AND c.GradingPolicyId=@policy AND(c.IsRequired=1 OR c.MaximumScore IS NOT NULL) AND(g.GradeItemId IS NULL OR(c.MaximumScore IS NOT NULL AND g.Score IS NULL) OR(c.MaximumScore IS NULL AND g.DescriptiveLevel IS NULL))) THROW 51608,''Required results are missing; missing numeric scores are never zero.'',1;
IF @mode IN(''weighted'',''hybrid'') AND(SELECT SUM(WeightPercent) FROM assessment.GradingComponent WHERE GradingPolicyId=@policy AND MaximumScore IS NOT NULL)<>100 THROW 51613,''Numeric weights must total 100.'',1;
DECLARE @results table(EnrollmentId uniqueidentifier PRIMARY KEY,Score decimal(9,4),MaximumScore decimal(9,4),DescriptiveResult nvarchar(500),DetailsJson nvarchar(max));
INSERT @results SELECT e.EnrollmentId,CASE WHEN @mode=''descriptive'' THEN NULL ELSE SUM(g.Score/NULLIF(c.MaximumScore,0)*c.WeightPercent/100*@maximum) END,@maximum,CASE WHEN @mode IN(''descriptive'',''hybrid'') THEN N''التقييم حسب المهارات المرفقة'' ELSE NULL END,
(SELECT e.StudentName AS studentName,e.StudentCode AS studentCode,(SELECT c2.Code AS code,c2.Name AS name,c2.MaximumScore AS maximumScore,c2.WeightPercent AS weight,g2.Score AS score,g2.DescriptiveLevel AS level,g2.Feedback AS feedback FROM assessment.GradingComponent c2 LEFT JOIN assessment.GradeItem g2 ON g2.SchoolId=e.SchoolId AND g2.GradebookId=e.GradebookId AND g2.EnrollmentId=e.EnrollmentId AND g2.GradingComponentId=c2.GradingComponentId WHERE c2.GradingPolicyId=@policy ORDER BY c2.SortOrder,c2.Code FOR JSON PATH,INCLUDE_NULL_VALUES) AS components FOR JSON PATH,WITHOUT_ARRAY_WRAPPER)
FROM assessment.GradebookEnrollment e CROSS JOIN assessment.GradingComponent c LEFT JOIN assessment.GradeItem g ON g.SchoolId=e.SchoolId AND g.GradebookId=e.GradebookId AND g.EnrollmentId=e.EnrollmentId AND g.GradingComponentId=c.GradingComponentId WHERE e.SchoolId=@SchoolId AND e.GradebookId=@GradebookId AND c.GradingPolicyId=@policy GROUP BY e.SchoolId,e.GradebookId,e.EnrollmentId,e.StudentName,e.StudentCode;
UPDATE @results SET Score=CASE @round WHEN ''nearest'' THEN ROUND(Score,0) WHEN ''floor'' THEN FLOOR(Score) WHEN ''ceiling'' THEN CEILING(Score) ELSE Score END;
SELECT @payload=(SELECT EnrollmentId,Score,MaximumScore,DescriptiveResult,DetailsJson FROM @results ORDER BY EnrollmentId FOR JSON PATH,INCLUDE_NULL_VALUES);
SELECT @version=COALESCE(MAX(VersionNo),0)+1 FROM assessment.GradePublication WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@SchoolId AND GradebookId=@GradebookId;
INSERT assessment.GradePublication(GradePublicationId,SchoolId,GradebookId,VersionNo,SnapshotHash,PublishedByUserId)VALUES(@pub,@SchoolId,@GradebookId,@version,HASHBYTES(''SHA2_256'',@payload),@ActorUserId);
INSERT assessment.PublishedGrade(SchoolId,GradePublicationId,EnrollmentId,Score,MaximumScore,DescriptiveResult,DetailsJson)SELECT @SchoolId,@pub,EnrollmentId,Score,MaximumScore,DescriptiveResult,DetailsJson FROM @results;
UPDATE assessment.GradePublication SET SealedAtUtc=SYSUTCDATETIME() WHERE GradePublicationId=@pub;
UPDATE assessment.Gradebook SET Status=''locked'',LockedAtUtc=SYSUTCDATETIME(),Revision=Revision+1 WHERE GradebookId=@GradebookId;
INSERT assessment.GradebookWorkflowEvent(SchoolId,GradebookId,ActorUserId,FromStatus,ToStatus,Revision)VALUES(@SchoolId,@GradebookId,@ActorUserId,''approved'',''locked'',@revision+1);
COMMIT;SELECT @pub AS id,@version AS version;
END TRY BEGIN CATCH IF @@TRANCOUNT>0 ROLLBACK;THROW;END CATCH;END;');
GO

EXEC(N'CREATE OR ALTER PROCEDURE assessment.TransitionGradebook
 @SchoolId uniqueidentifier,@GradebookId uniqueidentifier,@ActorUserId uniqueidentifier,@ExpectedRevision int,@ToStatus varchar(20),@Note nvarchar(2000)=NULL
AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;
 DECLARE @from varchar(20),@revision int,@permission varchar(120);
 BEGIN TRY
  BEGIN TRANSACTION;
  SELECT @from=Status,@revision=Revision FROM assessment.Gradebook WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@SchoolId AND GradebookId=@GradebookId;
  IF @ExpectedRevision IS NULL OR @ExpectedRevision<=0 OR @from IS NULL OR @revision<>@ExpectedRevision THROW 51602,''Gradebook not found or stale revision.'',1;
  SET @permission=CASE WHEN @ToStatus=''submitted'' THEN ''grades.enter'' WHEN @ToStatus IN (''reviewed'',''returned'') THEN ''grades.review'' WHEN @ToStatus=''approved'' THEN ''grades.publish'' END;
  IF @permission IS NULL OR security.HasSchoolPermission(@ActorUserId,@SchoolId,@permission)=0 THROW 51603,''Permission denied.'',1;
  IF NOT ((@from IN (''draft'',''returned'') AND @ToStatus=''submitted'') OR (@from=''submitted'' AND @ToStatus IN (''reviewed'',''returned'')) OR (@from=''reviewed'' AND @ToStatus IN (''approved'',''returned''))) THROW 51604,''Invalid gradebook transition.'',1;
  IF NOT EXISTS(SELECT 1 FROM assessment.Gradebook b JOIN assessment.GradingPolicy p ON p.GradingPolicyId=b.GradingPolicyId WHERE b.GradebookId=@GradebookId AND p.Status IN(''approved'',''retired'')) THROW 51605,''An approved policy is required.'',1;
  UPDATE assessment.Gradebook SET Status=@ToStatus,Revision=Revision+1 WHERE GradebookId=@GradebookId;
  INSERT assessment.GradebookWorkflowEvent(SchoolId,GradebookId,ActorUserId,FromStatus,ToStatus,Note,Revision) VALUES(@SchoolId,@GradebookId,@ActorUserId,@from,@ToStatus,@Note,@revision+1);
  COMMIT;
 END TRY BEGIN CATCH IF @@TRANCOUNT>0 ROLLBACK; THROW; END CATCH;
END;');
GO

GRANT EXECUTE ON assessment.CreateGradebook TO awn_backend;
GRANT EXECUTE ON assessment.SyncGradebookRoster TO awn_backend;
GRANT EXECUTE ON assessment.TouchGradebook TO awn_backend;
