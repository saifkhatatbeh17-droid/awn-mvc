SET XACT_ABORT ON;
BEGIN TRANSACTION;
ALTER TABLE operations.PrincipalVideoMeeting ADD ZoomJoinUrl nvarchar(2000) NULL;
-- Existing public Jitsi rooms must never become Zoom meetings implicitly.
UPDATE operations.PrincipalVideoMeeting SET Status='cancelled',DecisionNote=N'تم الانتقال إلى Zoom؛ يرجى تقديم طلب جديد برابط Zoom.' WHERE Status='approved';
ALTER TABLE operations.PrincipalVideoMeeting DROP CONSTRAINT CK_PrincipalVideoMeeting_Approved;
EXEC(N'ALTER TABLE operations.PrincipalVideoMeeting ADD CONSTRAINT CK_PrincipalVideoMeeting_Approved CHECK(Status<>''approved'' OR(StartsAtUtc IS NOT NULL AND EndsAtUtc IS NOT NULL AND ZoomJoinUrl IS NOT NULL));');
ALTER TABLE operations.PrincipalVideoMeeting DROP COLUMN RoomToken;
COMMIT;
