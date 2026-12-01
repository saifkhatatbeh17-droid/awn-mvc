SET XACT_ABORT ON;
SET NOCOUNT ON;
-- Password help. A user who forgot their password asks from the sign-in page; the request reaches the school's
-- IT admins, who confirm the person and issue a temporary password through the existing reset (which forces a
-- change at the next sign-in). There is no e-mail or SMS recovery. A request changes nothing on the account,
-- proves only that someone typed the username, and is closed by the reset or dismissed by IT.
CREATE TABLE security.PasswordHelpRequest(
 PasswordHelpRequestId uniqueidentifier NOT NULL CONSTRAINT DF_PasswordHelpRequest_Id DEFAULT NEWSEQUENTIALID(),
 UserId uniqueidentifier NOT NULL,
 RequestedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_PasswordHelpRequest_RequestedAt DEFAULT SYSUTCDATETIME(),
 Status varchar(12) NOT NULL CONSTRAINT DF_PasswordHelpRequest_Status DEFAULT 'open',
 ClosedByUserId uniqueidentifier NULL,
 ClosedAtUtc datetime2(3) NULL,
 CONSTRAINT PK_PasswordHelpRequest PRIMARY KEY(PasswordHelpRequestId),
 CONSTRAINT FK_PasswordHelpRequest_User FOREIGN KEY(UserId) REFERENCES security.UserAccount(UserId),
 CONSTRAINT FK_PasswordHelpRequest_ClosedBy FOREIGN KEY(ClosedByUserId) REFERENCES security.UserAccount(UserId),
 CONSTRAINT CK_PasswordHelpRequest_Status CHECK(Status IN('open','resolved','dismissed')),
 CONSTRAINT CK_PasswordHelpRequest_Closed CHECK((Status='open' AND ClosedAtUtc IS NULL AND ClosedByUserId IS NULL) OR (Status<>'open' AND ClosedAtUtc IS NOT NULL))
);
-- One open request per account: asking again does not add rows.
CREATE UNIQUE INDEX UX_PasswordHelpRequest_OpenPerUser ON security.PasswordHelpRequest(UserId) WHERE Status='open';
CREATE INDEX IX_PasswordHelpRequest_Open ON security.PasswordHelpRequest(Status,RequestedAtUtc) INCLUDE(UserId);
GO
