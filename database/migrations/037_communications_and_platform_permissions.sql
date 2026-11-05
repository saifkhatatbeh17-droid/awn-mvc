SET XACT_ABORT ON;
SET NOCOUNT ON;

-- 1. Ensure communication & platform permissions exist
IF NOT EXISTS (SELECT 1 FROM security.Permission WHERE Code = 'communications.read')
    INSERT security.Permission (Code, Description)
    VALUES ('communications.read', N'قراءة المحادثات والتعاميم وحجوزات المواعيد والإشعارات');

IF NOT EXISTS (SELECT 1 FROM security.Permission WHERE Code = 'communications.manage')
    INSERT security.Permission (Code, Description)
    VALUES ('communications.manage', N'إدارة التعاميم ونشرها وجدولة المواعيد وإرسال الرسائل');

IF NOT EXISTS (SELECT 1 FROM security.Permission WHERE Code = 'circulars.read')
    INSERT security.Permission (Code, Description)
    VALUES ('circulars.read', N'استعراض التعاميم والإعلانات المدرسية وتأكيد الاطلاع عليها');

-- 2. Map communication permissions across school roles idempotently
INSERT security.RolePermission (RoleId, PermissionId)
SELECT r.RoleId, p.PermissionId
FROM security.Role r
CROSS JOIN security.Permission p
WHERE (
    (r.Code IN ('admin', 'principal', 'school_admin') AND p.Code IN ('communications.read', 'communications.manage', 'circulars.read')) OR
    (r.Code IN ('supervisor', 'teacher', 'parent', 'student', 'receptionist', 'hr_officer', 'transport_officer', 'counselor', 'clinic_staff', 'finance_officer', 'registrar', 'librarian') AND p.Code IN ('communications.read', 'circulars.read'))
)
AND NOT EXISTS (
    SELECT 1 FROM security.RolePermission rp
    WHERE rp.RoleId = r.RoleId AND rp.PermissionId = p.PermissionId
);

GO
