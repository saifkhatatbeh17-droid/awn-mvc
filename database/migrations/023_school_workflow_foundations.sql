SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;
INSERT security.Permission(Code,Description)
SELECT v.Code,v.Description FROM(VALUES
 ('files.upload',N'رفع المرفقات الخاصة'),('attendance.approve',N'قفل وإعادة فتح كشوف الحضور'),
 ('plans.read',N'قراءة الخطط الدراسية'),('plans.manage',N'تحرير الخطط الدراسية'),('plans.review',N'مراجعة الخطط الدراسية'),
 ('supervision.read',N'قراءة الزيارات الإشرافية'),('supervision.manage',N'إدارة الزيارات ومعاييرها'),('supervision.assign',N'إسناد نطاق المشرف التربوي'),('leave.balances.manage',N'إدارة أرصدة الإجازات'),('cover.manage',N'إدارة حصص التغطية')
)v(Code,Description) WHERE NOT EXISTS(SELECT 1 FROM security.Permission p WHERE p.Code=v.Code);
INSERT security.RolePermission(RoleId,PermissionId)
SELECT r.RoleId,p.PermissionId FROM(VALUES
 ('admin','files.upload'),('admin','attendance.read'),('admin','attendance.record'),('admin','attendance.approve'),('admin','leave.decide'),('admin','leave.balances.manage'),('admin','cover.manage'),('admin','plans.read'),('admin','plans.manage'),('admin','plans.review'),('admin','supervision.read'),('admin','supervision.manage'),('admin','supervision.assign'),('principal','supervision.assign'),('hr_officer','leave.balances.manage'),
 ('principal','files.upload'),('principal','attendance.approve'),('principal','cover.manage'),('principal','plans.read'),('principal','plans.review'),('principal','supervision.read'),('principal','supervision.manage'),
 ('supervisor','files.upload'),('supervisor','plans.read'),('supervisor','plans.review'),('supervisor','supervision.read'),('supervisor','supervision.manage'),
 ('teacher','files.upload'),('teacher','plans.read'),('teacher','plans.manage'),('teacher','supervision.read'),('student','files.upload'),('parent','files.upload')
)v(RoleCode,PermissionCode) JOIN security.Role r ON r.Code=v.RoleCode JOIN security.Permission p ON p.Code=v.PermissionCode
WHERE NOT EXISTS(SELECT 1 FROM security.RolePermission rp WHERE rp.RoleId=r.RoleId AND rp.PermissionId=p.PermissionId);
ALTER TABLE attendance.AttendanceSession ADD TimetableLessonId uniqueidentifier NULL;
ALTER TABLE attendance.AttendanceSession ADD CONSTRAINT FK_AttendanceSession_Lesson FOREIGN KEY(SchoolId,TimetableLessonId) REFERENCES academic.TimetableLesson(SchoolId,TimetableLessonId);
ALTER TABLE attendance.LeaveRequest ADD StartTimeLocal time(0) NULL,EndTimeLocal time(0) NULL;
GO
ALTER TABLE attendance.LeaveRequest ADD CONSTRAINT CK_LeaveRequest_LocalTimes CHECK((StartTimeLocal IS NULL AND EndTimeLocal IS NULL) OR(StartTimeLocal IS NOT NULL AND EndTimeLocal IS NOT NULL AND StartDate=EndDate AND StartTimeLocal<EndTimeLocal));
ALTER TABLE learning.SupervisoryVisit ADD RowVersion rowversion NOT NULL;
ALTER TABLE learning.SupervisoryVisit ADD DurationMinutes int NOT NULL CONSTRAINT DF_Visit_Duration DEFAULT (45);
GO
ALTER TABLE learning.SupervisoryVisit ADD CONSTRAINT CK_Visit_Duration CHECK(DurationMinutes BETWEEN 1 AND 240);
CREATE TABLE learning.PlanProgress(
 SchoolId uniqueidentifier NOT NULL,PlanId uniqueidentifier NOT NULL,
 CompletedUnits int NOT NULL,TotalUnits int NOT NULL,Note nvarchar(1000) NOT NULL,
 RecordedByUserId uniqueidentifier NOT NULL,RecordedAtUtc datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),RowVersion rowversion NOT NULL,
 CONSTRAINT PK_PlanProgress PRIMARY KEY(SchoolId,PlanId),
 CONSTRAINT FK_PlanProgress_Plan FOREIGN KEY(SchoolId,PlanId) REFERENCES learning.[Plan](SchoolId,PlanId),
 CONSTRAINT FK_PlanProgress_Actor FOREIGN KEY(RecordedByUserId) REFERENCES security.UserAccount(UserId),
 CONSTRAINT CK_PlanProgress_Units CHECK(CompletedUnits>=0 AND TotalUnits>0 AND CompletedUnits<=TotalUnits));
CREATE TABLE academic.SupervisionScope(
 SupervisionScopeId uniqueidentifier NOT NULL CONSTRAINT DF_SupervisionScope_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,SupervisorUserId uniqueidentifier NOT NULL,EmployeeId uniqueidentifier NULL,SubjectId uniqueidentifier NULL,
 ValidFrom date NOT NULL,ValidTo date NULL,Status varchar(20) NOT NULL DEFAULT 'active',CreatedByUserId uniqueidentifier NOT NULL,RowVersion rowversion NOT NULL,
 CONSTRAINT PK_SupervisionScope PRIMARY KEY(SupervisionScopeId),
 CONSTRAINT FK_SupervisionScope_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 CONSTRAINT FK_SupervisionScope_User FOREIGN KEY(SupervisorUserId) REFERENCES security.UserAccount(UserId),
 CONSTRAINT FK_SupervisionScope_Employee FOREIGN KEY(SchoolId,EmployeeId) REFERENCES people.EmployeeProfile(SchoolId,EmployeeId),
 CONSTRAINT FK_SupervisionScope_Subject FOREIGN KEY(SchoolId,SubjectId) REFERENCES academic.Subject(SchoolId,SubjectId),
 CONSTRAINT FK_SupervisionScope_Actor FOREIGN KEY(CreatedByUserId) REFERENCES security.UserAccount(UserId),
 CONSTRAINT CK_SupervisionScope_Values CHECK((EmployeeId IS NOT NULL OR SubjectId IS NOT NULL) AND(ValidTo IS NULL OR ValidTo>=ValidFrom) AND Status IN('active','revoked')));
CREATE INDEX IX_SupervisionScope_User ON academic.SupervisionScope(SchoolId,SupervisorUserId,Status,ValidFrom) INCLUDE(EmployeeId,SubjectId,ValidTo);
COMMIT;
GO
CREATE OR ALTER FUNCTION security.CanSupervise(@user uniqueidentifier,@school uniqueidentifier,@employee uniqueidentifier,@subject uniqueidentifier,@today date) RETURNS bit AS
BEGIN
 RETURN CASE WHEN EXISTS(SELECT 1 FROM academic.SupervisionScope s WHERE s.SchoolId=@school AND s.SupervisorUserId=@user AND s.Status='active' AND s.ValidFrom<=@today AND(s.ValidTo IS NULL OR s.ValidTo>=@today)
 AND(s.EmployeeId IS NULL OR s.EmployeeId=@employee) AND(s.SubjectId IS NULL OR s.SubjectId=@subject OR(@subject IS NULL AND EXISTS(SELECT 1 FROM academic.TeachingAssignment a WHERE a.SchoolId=@school AND a.EmployeeId=@employee AND a.SubjectId=s.SubjectId)))) THEN 1 ELSE 0 END;
END;
GO
CREATE OR ALTER TRIGGER learning.TR_PlanVersion_Immutable ON learning.PlanVersion AFTER UPDATE,DELETE AS
BEGIN SET NOCOUNT ON;IF EXISTS(SELECT 1 FROM deleted) THROW 52560,'Plan versions are immutable; append a new version.',1;END;
GO
CREATE OR ALTER TRIGGER learning.TR_PlanReview_Immutable ON learning.PlanReview AFTER UPDATE,DELETE AS
BEGIN SET NOCOUNT ON;IF EXISTS(SELECT 1 FROM deleted) THROW 52561,'Plan reviews are immutable.',1;END;
GO
CREATE OR ALTER TRIGGER attendance.TR_StudentAttendance_Frozen ON attendance.StudentAttendance AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM(SELECT AttendanceSessionId FROM inserted UNION SELECT AttendanceSessionId FROM deleted) x JOIN attendance.AttendanceSession s WITH(UPDLOCK,HOLDLOCK) ON s.AttendanceSessionId=x.AttendanceSessionId WHERE s.Status IN('submitted','locked')) THROW 52566,'Submitted attendance must be reopened before changing marks.',1;
END;
GO
-- Preserve the existing coverage guards, adding the time window of a departure.
DECLARE @id int,@definition nvarchar(max),@updated nvarchar(max),@changed int=0;
DECLARE guards CURSOR LOCAL FAST_FORWARD FOR
 SELECT tr.object_id FROM sys.triggers tr JOIN sys.objects o ON o.object_id=tr.object_id JOIN sys.schemas s ON s.schema_id=o.schema_id
 WHERE s.name IN('attendance','academic') AND OBJECT_DEFINITION(tr.object_id) LIKE '%CoverAssignment%'
 AND OBJECT_DEFINITION(tr.object_id) LIKE '%LeaveRequest%';
OPEN guards;FETCH NEXT FROM guards INTO @id;
WHILE @@FETCH_STATUS=0
BEGIN
 SET @definition=OBJECT_DEFINITION(@id);SET @updated=@definition;
 SET @updated=REPLACE(@updated,N'OR x.CoverDate>r.EndDate OR',N'OR x.CoverDate>r.EndDate OR (r.StartTimeLocal IS NOT NULL AND NOT EXISTS(SELECT 1 FROM academic.TimetableLesson tl JOIN academic.PeriodDefinition qp ON qp.PeriodId=tl.PeriodId WHERE tl.TimetableLessonId=x.TimetableLessonId AND r.StartTimeLocal<qp.EndTime AND qp.StartTime<r.EndTimeLocal)) OR');
 SET @updated=REPLACE(@updated,N'x.CoverDate BETWEEN r.StartDate AND r.EndDate',N'x.CoverDate BETWEEN r.StartDate AND r.EndDate AND(r.StartTimeLocal IS NULL OR EXISTS(SELECT 1 FROM academic.TimetableLesson tl JOIN academic.PeriodDefinition qp ON qp.PeriodId=tl.PeriodId WHERE tl.TimetableLessonId=x.TimetableLessonId AND r.StartTimeLocal<qp.EndTime AND qp.StartTime<r.EndTimeLocal))');
 IF @updated<>@definition
 BEGIN
  SET @updated=STUFF(@updated,1,CHARINDEX(N'TRIGGER',@updated)-1,N'ALTER ');EXEC sys.sp_executesql @updated;SET @changed+=1;
 END;
 FETCH NEXT FROM guards INTO @id;
END;
CLOSE guards;DEALLOCATE guards;
IF @changed<3 THROW 52563,'Expected coverage guards were not found; migration rolled back by runner.',1;
GO
DECLARE @correction nvarchar(max)=OBJECT_DEFINITION(OBJECT_ID(N'learning.CreateVisitCorrection'));
IF @correction NOT LIKE N'%ScheduledAtUtc,Status,Recommendations,SupersedesVisitId)%' THROW 52565,'Visit correction command differs from the reviewed baseline.',1;
SET @correction=REPLACE(@correction,N'ScheduledAtUtc,Status,Recommendations,SupersedesVisitId)',N'ScheduledAtUtc,Status,Recommendations,SupersedesVisitId,DurationMinutes)');
SET @correction=REPLACE(@correction,N'@Reason,SupervisoryVisitId FROM',N'@Reason,SupervisoryVisitId,DurationMinutes FROM');
SET @correction=STUFF(@correction,1,CHARINDEX(N'PROCEDURE',@correction)-1,N'ALTER ');EXEC sys.sp_executesql @correction;
