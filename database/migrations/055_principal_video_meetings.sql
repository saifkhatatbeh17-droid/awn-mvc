SET XACT_ABORT ON;
BEGIN TRANSACTION;
CREATE TABLE operations.PrincipalVideoMeeting (
 MeetingId uniqueidentifier NOT NULL CONSTRAINT PK_PrincipalVideoMeeting PRIMARY KEY,
 SchoolId uniqueidentifier NOT NULL REFERENCES core.School(SchoolId),
 ParentUserId uniqueidentifier NOT NULL REFERENCES security.UserAccount(UserId),
 PrincipalUserId uniqueidentifier NOT NULL REFERENCES security.UserAccount(UserId),
 Subject nvarchar(200) NOT NULL,
 Reason nvarchar(1000) NOT NULL,
 Status varchar(20) NOT NULL CONSTRAINT DF_PrincipalVideoMeeting_Status DEFAULT 'requested',
 StartsAtUtc datetime2(3) NULL,
 EndsAtUtc datetime2(3) NULL,
 RoomToken varchar(64) NULL,
 DecisionNote nvarchar(1000) NULL,
 CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_PrincipalVideoMeeting_Created DEFAULT SYSUTCDATETIME(),
 Revision rowversion NOT NULL,
 CONSTRAINT CK_PrincipalVideoMeeting_State CHECK(Status IN('requested','approved','rejected','cancelled')),
 CONSTRAINT CK_PrincipalVideoMeeting_Parties CHECK(ParentUserId<>PrincipalUserId),
 CONSTRAINT CK_PrincipalVideoMeeting_Time CHECK((StartsAtUtc IS NULL AND EndsAtUtc IS NULL) OR(StartsAtUtc IS NOT NULL AND EndsAtUtc>StartsAtUtc)),
 CONSTRAINT CK_PrincipalVideoMeeting_Approved CHECK(Status<>'approved' OR(StartsAtUtc IS NOT NULL AND EndsAtUtc IS NOT NULL AND RoomToken IS NOT NULL))
);
CREATE INDEX IX_PrincipalVideoMeeting_Parties ON operations.PrincipalVideoMeeting(SchoolId,PrincipalUserId,ParentUserId,Status);
GRANT SELECT,INSERT,UPDATE ON operations.PrincipalVideoMeeting TO awn_backend;
COMMIT;
