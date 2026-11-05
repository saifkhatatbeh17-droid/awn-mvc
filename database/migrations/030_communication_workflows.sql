SET NOCOUNT ON;
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;

INSERT security.Permission (Code, Description)
SELECT v.Code, v.Name
FROM (
    VALUES
        ('circulars.read', N'عرض وتأكيد قراءة التعاميم المدرسية'),
        ('circulars.manage', N'إعداد ونشر وأرشفة التعاميم المدرسية'),
        ('appointments.request', N'حجز ومتابعة وإلغاء مواعيد لقاء الكادر'),
        ('appointments.manage', N'إدارة الساعات المكتبية ومواعيد اللقاء')
) AS v(Code, Name)
WHERE NOT EXISTS (SELECT 1 FROM security.Permission p WHERE p.Code = v.Code);

INSERT security.RolePermission (RoleId, PermissionId)
SELECT r.RoleId, p.PermissionId
FROM (
    VALUES
        ('admin', 'circulars.read'),
        ('admin', 'circulars.manage'),
        ('admin', 'appointments.request'),
        ('admin', 'appointments.manage'),
        ('principal', 'circulars.read'),
        ('principal', 'circulars.manage'),
        ('principal', 'appointments.request'),
        ('principal', 'appointments.manage'),
        ('school_admin', 'circulars.read'),
        ('school_admin', 'circulars.manage'),
        ('teacher', 'circulars.read'),
        ('teacher', 'appointments.manage'),
        ('supervisor', 'circulars.read'),
        ('parent', 'circulars.read'),
        ('parent', 'appointments.request'),
        ('student', 'circulars.read')
) AS v(RoleCode, PermissionCode)
JOIN security.Role r ON r.Code = v.RoleCode
JOIN security.Permission p ON p.Code = v.PermissionCode
WHERE NOT EXISTS (
    SELECT 1 FROM security.RolePermission x 
    WHERE x.RoleId = r.RoleId AND x.PermissionId = p.PermissionId
);

GRANT SELECT, INSERT, UPDATE, DELETE ON learning.Circular TO awn_backend;
GRANT SELECT, INSERT, UPDATE, DELETE ON learning.CircularAudience TO awn_backend;
GRANT SELECT, INSERT ON learning.CircularAcknowledgement TO awn_backend;
GRANT SELECT, INSERT, UPDATE ON learning.Conversation TO awn_backend;
GRANT SELECT, INSERT, UPDATE ON learning.ConversationMember TO awn_backend;
GRANT SELECT, INSERT ON learning.Message TO awn_backend;
GRANT SELECT, INSERT, UPDATE ON operations.OfficeHourSlot TO awn_backend;
GRANT SELECT, INSERT, UPDATE ON operations.Appointment TO awn_backend;

DENY UPDATE, DELETE ON learning.CircularAcknowledgement TO awn_backend;
DENY UPDATE, DELETE ON learning.Message TO awn_backend;
GO

EXEC(N'CREATE OR ALTER TRIGGER learning.TR_Circular_ImmutablePublished ON learning.Circular AFTER UPDATE, DELETE AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (
        SELECT 1 FROM deleted d 
        JOIN inserted i ON i.CircularId = d.CircularId
        WHERE d.Status = ''published'' AND i.Status = ''published''
        AND EXISTS (
            SELECT d.Title, d.Body, d.CreatedByUserId, d.PublishedAtUtc
            EXCEPT
            SELECT i.Title, i.Body, i.CreatedByUserId, i.PublishedAtUtc
        )
    )
    BEGIN
        THROW 53001, ''Published circular content is immutable. Create a new revision.'', 1;
    END;
END;');
GO
