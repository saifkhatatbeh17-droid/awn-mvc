SET NOCOUNT ON;
SET XACT_ABORT ON;

IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('operations.BehaviorCategory') AND name = 'Status')
BEGIN
    ALTER TABLE operations.BehaviorCategory 
    ADD Status varchar(20) NOT NULL CONSTRAINT DF_BehaviorCategory_Status DEFAULT ('active') 
    CONSTRAINT CK_BehaviorCategory_Status CHECK (Status IN ('active', 'inactive'));
END;

IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('operations.BehaviorCategory') AND name = 'CreatedAtUtc')
BEGIN
    ALTER TABLE operations.BehaviorCategory 
    ADD CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_BehaviorCategory_Created DEFAULT SYSUTCDATETIME();
END;

IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('operations.BehaviorEntry') AND name = 'CreatedAtUtc')
BEGIN
    ALTER TABLE operations.BehaviorEntry 
    ADD CreatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_BehaviorEntry_Created DEFAULT SYSUTCDATETIME();
END;
GO

INSERT operations.BehaviorCategory (SchoolId, Code, Name, DefaultPoints, Status)
SELECT s.SchoolId, c.Code, c.Name, c.DefaultPoints, 'active'
FROM core.School s
CROSS JOIN (
    VALUES 
        ('merit_academic', N'تفوق ومشاركة أكاديمية متميزة', 5),
        ('merit_initiative', N'مبادرة ومسؤولية تطوعية', 3),
        ('merit_discipline', N'انضباط وسلوك قيادي متميز', 4),
        ('merit_cooperation', N'تعاون ومساعدة الزملاء', 3),
        ('demerit_tardiness', N'تأخر صباحي متكرر بدون عذر', -2),
        ('demerit_disruption', N'تشويش وإخلال بالنظام الصفي', -3),
        ('demerit_neglect', N'إهمال تسليم الواجبات والأنشطة', -2),
        ('demerit_inappropriate', N'سلوك غير لائق أو مخالف للآداب', -5)
) AS c(Code, Name, DefaultPoints)
WHERE NOT EXISTS (
    SELECT 1 FROM operations.BehaviorCategory existing 
    WHERE existing.SchoolId = s.SchoolId AND existing.Code = c.Code
);

INSERT security.Permission (Code, Description)
SELECT v.Code, v.Name
FROM (
    VALUES
        ('behavior.read', N'عرض سجلات وملاحظات السلوك'),
        ('behavior.manage', N'تسجيل وعكس نقاط وملاحظات السلوك'),
        ('incidents.read', N'عرض سجلات الحوادث والمخالفات الحرجة'),
        ('incidents.manage', N'تسجيل ومتابعة وإغلاق الحوادث المدرسية')
) AS v(Code, Name)
WHERE NOT EXISTS (SELECT 1 FROM security.Permission p WHERE p.Code = v.Code);

INSERT security.RolePermission (RoleId, PermissionId)
SELECT r.RoleId, p.PermissionId
FROM (
    VALUES
        ('admin', 'behavior.read'),
        ('admin', 'behavior.manage'),
        ('admin', 'incidents.read'),
        ('admin', 'incidents.manage'),
        ('principal', 'behavior.read'),
        ('principal', 'behavior.manage'),
        ('principal', 'incidents.read'),
        ('principal', 'incidents.manage'),
        ('school_admin', 'behavior.read'),
        ('school_admin', 'behavior.manage'),
        ('teacher', 'behavior.read'),
        ('teacher', 'behavior.manage'),
        ('supervisor', 'behavior.read'),
        ('supervisor', 'incidents.read'),
        ('student', 'behavior.read'),
        ('parent', 'behavior.read')
) AS v(RoleCode, PermissionCode)
JOIN security.Role r ON r.Code = v.RoleCode
JOIN security.Permission p ON p.Code = v.PermissionCode
WHERE NOT EXISTS (
    SELECT 1 FROM security.RolePermission x 
    WHERE x.RoleId = r.RoleId AND x.PermissionId = p.PermissionId
);

GRANT SELECT, INSERT, UPDATE ON operations.BehaviorCategory TO awn_backend;
GRANT SELECT, INSERT ON operations.BehaviorEntry TO awn_backend;
GRANT SELECT, INSERT, UPDATE ON operations.Incident TO awn_backend;
GRANT SELECT, INSERT, UPDATE, DELETE ON operations.IncidentParty TO awn_backend;

DENY UPDATE, DELETE ON operations.BehaviorEntry TO awn_backend;
GO

EXEC(N'CREATE OR ALTER TRIGGER operations.TR_Incident_Workflow ON operations.Incident AFTER UPDATE, DELETE AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (SELECT 1 FROM deleted) AND NOT EXISTS (SELECT 1 FROM inserted)
    BEGIN
        THROW 52901, ''Incidents cannot be deleted. Use status closed or follow-up.'', 1;
    END;

    IF EXISTS (
        SELECT 1 FROM deleted d 
        JOIN inserted i ON i.IncidentId = d.IncidentId
        WHERE d.Status = ''closed'' AND i.Status = ''closed''
        AND EXISTS (
            SELECT d.SchoolId, d.OccurredAtUtc, d.CategoryCode, d.Severity, d.Summary, d.Confidentiality, d.ReportedByUserId
            EXCEPT
            SELECT i.SchoolId, i.OccurredAtUtc, i.CategoryCode, i.Severity, i.Summary, i.Confidentiality, i.ReportedByUserId
        )
    )
    BEGIN
        THROW 52902, ''Closed incidents cannot have their summary or incident details modified.'', 1;
    END;
END;');
GO
