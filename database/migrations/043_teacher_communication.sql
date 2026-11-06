SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;
ALTER TABLE learning.Circular ADD EventKind varchar(20) NOT NULL CONSTRAINT DF_Circular_EventKind DEFAULT 'notice',EventStartsAtUtc datetime2(3) NULL,EventEndsAtUtc datetime2(3) NULL,EventLocation nvarchar(250) NULL;
ALTER TABLE operations.Appointment ADD DecisionNote nvarchar(1000) NULL,Revision rowversion;
GO
ALTER TABLE learning.Circular ADD CONSTRAINT CK_Circular_Event CHECK(EventKind IN('notice','meeting','parent_meeting','initiative') AND ((EventKind='notice' AND EventStartsAtUtc IS NULL AND EventEndsAtUtc IS NULL AND EventLocation IS NULL) OR(EventKind<>'notice' AND EventStartsAtUtc IS NOT NULL AND EventEndsAtUtc IS NOT NULL AND EventLocation IS NOT NULL AND EventEndsAtUtc>EventStartsAtUtc AND LEN(LTRIM(RTRIM(EventLocation)))>0)));
DECLARE @checkName sysname=(SELECT name FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID('operations.Appointment') AND definition LIKE '%Status%');
IF @checkName IS NULL THROW 51800,'Appointment status constraint is missing.',1;
DECLARE @dropSql nvarchar(500)=N'ALTER TABLE operations.Appointment DROP CONSTRAINT '+QUOTENAME(@checkName);
EXEC sys.sp_executesql @dropSql;
ALTER TABLE operations.Appointment ADD CONSTRAINT CK_Appointment_Status CHECK(Status IN('requested','proposed','booked','completed','cancelled','no_show'));
CREATE TABLE learning.TeacherVisitReceipt(
 SchoolId uniqueidentifier NOT NULL,
 SupervisoryVisitId uniqueidentifier NOT NULL,
 UserId uniqueidentifier NOT NULL REFERENCES security.UserAccount(UserId),
 ViewedAtUtc datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
 CONSTRAINT PK_TeacherVisitReceipt PRIMARY KEY(SchoolId,SupervisoryVisitId,UserId),
 CONSTRAINT FK_TeacherVisitReceipt_Visit FOREIGN KEY(SchoolId,SupervisoryVisitId) REFERENCES learning.SupervisoryVisit(SchoolId,SupervisoryVisitId)
);
GRANT SELECT,INSERT ON learning.TeacherVisitReceipt TO awn_backend;
DENY UPDATE,DELETE ON learning.TeacherVisitReceipt TO awn_backend;
COMMIT;
GO
