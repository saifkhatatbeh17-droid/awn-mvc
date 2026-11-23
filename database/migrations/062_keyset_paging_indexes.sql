SET XACT_ABORT ON;
SET NOCOUNT ON;
-- Cursor (keyset) paging reads each page by seeking on the list's exact sort order.
-- Every index leads with the list's equality filter and ends with the primary key as the tie-breaker,
-- so a page costs the same at row 50 and at row 500,000.
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('learning.Message') AND name='IX_Message_ConversationTime')
    CREATE INDEX IX_Message_ConversationTime ON learning.Message(SchoolId,ConversationId,SentAtUtc DESC,MessageId DESC);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('audit.AuditEvent') AND name='IX_AuditEvent_TimeId')
    CREATE INDEX IX_AuditEvent_TimeId ON audit.AuditEvent(OccurredAtUtc DESC,AuditEventId DESC) INCLUDE(EntityType,OrganizationId,SchoolId);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('operations.BehaviorEntry') AND name='IX_BehaviorEntry_SchoolTime')
    CREATE INDEX IX_BehaviorEntry_SchoolTime ON operations.BehaviorEntry(SchoolId,OccurredAtUtc DESC,CreatedAtUtc DESC,BehaviorEntryId DESC);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('operations.Incident') AND name='IX_Incident_SchoolTime')
    CREATE INDEX IX_Incident_SchoolTime ON operations.Incident(SchoolId,OccurredAtUtc DESC,CreatedAtUtc DESC,IncidentId DESC);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('operations.VisitorLog') AND name='IX_VisitorLog_SchoolArrival')
    CREATE INDEX IX_VisitorLog_SchoolArrival ON operations.VisitorLog(SchoolId,ArrivedAtUtc DESC,VisitorLogId DESC);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('health.ClinicEncounter') AND name='IX_ClinicEncounter_SchoolTime')
    CREATE INDEX IX_ClinicEncounter_SchoolTime ON health.ClinicEncounter(SchoolId,OccurredAtUtc DESC,ClinicEncounterId DESC);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('admissions.Application') AND name='IX_Application_SchoolSubmitted')
    CREATE INDEX IX_Application_SchoolSubmitted ON admissions.Application(SchoolId,SubmittedAtUtc DESC,ApplicationId DESC);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('operations.ExportJob') AND name='IX_ExportJob_SchoolCreated')
    CREATE INDEX IX_ExportJob_SchoolCreated ON operations.ExportJob(SchoolId,CreatedAtUtc DESC,ExportJobId DESC);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('operations.ImportJob') AND name='IX_ImportJob_SchoolCreated')
    CREATE INDEX IX_ImportJob_SchoolCreated ON operations.ImportJob(SchoolId,CreatedAtUtc DESC,ImportJobId DESC);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('attendance.AttendanceSession') AND name='IX_AttendanceSession_SchoolDate')
    CREATE INDEX IX_AttendanceSession_SchoolDate ON attendance.AttendanceSession(SchoolId,SessionDate DESC,AttendanceSessionId) INCLUDE(Status,SessionType,ClassSectionId,TimetableLessonId);
GO
