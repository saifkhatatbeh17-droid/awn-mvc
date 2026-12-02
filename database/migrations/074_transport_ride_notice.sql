SET XACT_ABORT ON;
SET NOCOUNT ON;
-- "Won't ride today": a guardian tells the school that a child will not take the bus on a day (morning,
-- afternoon or both). transport.RideNotice exists since migration 004 but had no API. Guardians read transport
-- through transport.read; writing a notice is its own permission so reading never implies writing, and it is
-- given to parents only. The services department sees notices through transport.read.
IF NOT EXISTS (SELECT 1 FROM security.Permission WHERE Code = 'transport.ride_notice')
    INSERT security.Permission (Code, Description)
    VALUES ('transport.ride_notice', N'إشعار المدرسة بأن الابن لن يركب الحافلة في يوم محدد');

INSERT security.RolePermission (RoleId, PermissionId)
SELECT r.RoleId, p.PermissionId
FROM security.Role r
JOIN security.Permission p ON p.Code = 'transport.ride_notice'
WHERE r.Code = 'parent'
AND NOT EXISTS (SELECT 1 FROM security.RolePermission rp WHERE rp.RoleId = r.RoleId AND rp.PermissionId = p.PermissionId);

-- The services department lists a day's notices for all routes.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_RideNotice_Day' AND object_id = OBJECT_ID('transport.RideNotice'))
    CREATE INDEX IX_RideNotice_Day ON transport.RideNotice(SchoolId, NoticeDate) INCLUDE(TransportEnrollmentId, Direction) WHERE Status = 'active';
GO
