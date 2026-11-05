SET XACT_ABORT ON;
SET NOCOUNT ON;

-- 1. Register Permissions
IF NOT EXISTS (SELECT 1 FROM security.Permission WHERE Code = 'contracts.read')
    INSERT security.Permission (Code, Description)
    VALUES ('contracts.read', N'استعراض عقود العمل وبنود الرواتب للكادر التعليمي والإداري');

IF NOT EXISTS (SELECT 1 FROM security.Permission WHERE Code = 'contracts.manage')
    INSERT security.Permission (Code, Description)
    VALUES ('contracts.manage', N'إدارة وتوثيق وتعديل عقود العمل وبنود استحقاق واستقطاع الرواتب');

-- 2. Map Permissions in security.RolePermission
INSERT security.RolePermission (RoleId, PermissionId)
SELECT r.RoleId, p.PermissionId
FROM security.Role r
CROSS JOIN security.Permission p
WHERE (
    (r.Code = 'payroll_officer' AND p.Code IN ('payroll.read', 'payroll.manage', 'contracts.read')) OR
    (r.Code = 'hr_officer' AND p.Code IN ('contracts.read', 'contracts.manage', 'payroll.read')) OR
    (r.Code = 'principal' AND p.Code IN ('contracts.read', 'contracts.manage', 'payroll.read', 'payroll.manage')) OR
    (r.Code = 'admin' AND p.Code IN ('contracts.read', 'contracts.manage', 'payroll.read', 'payroll.manage')) OR
    (r.Code = 'school_admin' AND p.Code IN ('contracts.read', 'payroll.read'))
)
AND NOT EXISTS (
    SELECT 1 FROM security.RolePermission rp
    WHERE rp.RoleId = r.RoleId AND rp.PermissionId = p.PermissionId
);

GO

-- 3. Stored Procedures for Controlled Payroll Workflow
CREATE OR ALTER PROCEDURE hr.CreatePayrollRun
    @SchoolId uniqueidentifier,
    @PeriodStart date,
    @PeriodEnd date,
    @RunNo smallint,
    @CurrencyCode char(3),
    @ActorUserId uniqueidentifier,
    @PayrollRunId uniqueidentifier OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    BEGIN TRY
        BEGIN TRANSACTION;

        IF security.HasSchoolPermission(@ActorUserId, @SchoolId, 'payroll.manage') = 0
            THROW 52406, 'Payroll permission required.', 1;

        IF @PeriodStart > @PeriodEnd
            THROW 53100, 'Invalid period dates: PeriodStart cannot exceed PeriodEnd.', 1;

        IF @PayrollRunId IS NULL
            SET @PayrollRunId = NEWID();

        INSERT hr.PayrollRun (PayrollRunId, SchoolId, PeriodStart, PeriodEnd, RunNo, CurrencyCode, Status, CreatedAtUtc)
        VALUES (@PayrollRunId, @SchoolId, @PeriodStart, @PeriodEnd, @RunNo, UPPER(@CurrencyCode), 'draft', SYSUTCDATETIME());

        INSERT audit.AuditEvent(OrganizationId, SchoolId, ActorUserId, ActionCode, EntityType, EntityId, Outcome)
        SELECT OrganizationId, @SchoolId, @ActorUserId, 'payroll.run.created', 'hr.PayrollRun', CONVERT(nvarchar(36), @PayrollRunId), 'success'
        FROM core.School WHERE SchoolId = @SchoolId;

        COMMIT;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK;
        THROW;
    END CATCH;
END;

GO

CREATE OR ALTER PROCEDURE hr.SubmitPayrollRun
    @SchoolId uniqueidentifier,
    @PayrollRunId uniqueidentifier,
    @ActorUserId uniqueidentifier
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    BEGIN TRY
        BEGIN TRANSACTION;

        IF security.HasSchoolPermission(@ActorUserId, @SchoolId, 'payroll.manage') = 0
            THROW 52406, 'Payroll permission required.', 1;

        IF NOT EXISTS (
            SELECT 1 FROM hr.PayrollRun WITH (UPDLOCK, HOLDLOCK)
            WHERE SchoolId = @SchoolId AND PayrollRunId = @PayrollRunId AND Status IN ('draft', 'calculated')
        )
            THROW 53101, 'Payroll run must be in draft or calculated status to submit.', 1;

        IF NOT EXISTS (
            SELECT 1 FROM hr.PayrollRunLine WITH (UPDLOCK, HOLDLOCK)
            WHERE SchoolId = @SchoolId AND PayrollRunId = @PayrollRunId
        )
            THROW 52408, 'Payroll has no lines.', 1;

        UPDATE hr.PayrollRun
        SET Status = 'submitted'
        WHERE SchoolId = @SchoolId AND PayrollRunId = @PayrollRunId;

        INSERT audit.AuditEvent(OrganizationId, SchoolId, ActorUserId, ActionCode, EntityType, EntityId, Outcome)
        SELECT OrganizationId, @SchoolId, @ActorUserId, 'payroll.run.submitted', 'hr.PayrollRun', CONVERT(nvarchar(36), @PayrollRunId), 'success'
        FROM core.School WHERE SchoolId = @SchoolId;

        COMMIT;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK;
        THROW;
    END CATCH;
END;

GO

CREATE OR ALTER PROCEDURE hr.CancelPayrollRun
    @SchoolId uniqueidentifier,
    @PayrollRunId uniqueidentifier,
    @ActorUserId uniqueidentifier
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    BEGIN TRY
        BEGIN TRANSACTION;

        IF security.HasSchoolPermission(@ActorUserId, @SchoolId, 'payroll.manage') = 0
            THROW 52406, 'Payroll permission required.', 1;

        IF NOT EXISTS (
            SELECT 1 FROM hr.PayrollRun WITH (UPDLOCK, HOLDLOCK)
            WHERE SchoolId = @SchoolId AND PayrollRunId = @PayrollRunId AND Status IN ('draft', 'calculated', 'submitted')
        )
            THROW 53102, 'Cannot cancel an approved or paid payroll run.', 1;

        UPDATE hr.PayrollRun
        SET Status = 'cancelled'
        WHERE SchoolId = @SchoolId AND PayrollRunId = @PayrollRunId;

        INSERT audit.AuditEvent(OrganizationId, SchoolId, ActorUserId, ActionCode, EntityType, EntityId, Outcome)
        SELECT OrganizationId, @SchoolId, @ActorUserId, 'payroll.run.cancelled', 'hr.PayrollRun', CONVERT(nvarchar(36), @PayrollRunId), 'success'
        FROM core.School WHERE SchoolId = @SchoolId;

        COMMIT;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK;
        THROW;
    END CATCH;
END;

GO

-- 4. Seed Standard Salary Components for Existing Schools
INSERT hr.SalaryComponent (SalaryComponentId, SchoolId, Code, Name, ComponentType)
SELECT NEWID(), s.SchoolId, c.Code, c.Name, c.ComponentType
FROM core.School s
CROSS JOIN (
    VALUES
        ('basic', N'الراتب الأساسي', 'earning'),
        ('housing', N'علاوة بدل سكن', 'earning'),
        ('transport', N'علاوة بدل مواصلات وانتقال', 'earning'),
        ('social_security', N'اقتطاع الضمان الاجتماعي', 'deduction'),
        ('health_insurance', N'اقتطاع التأمين الصحي', 'deduction'),
        ('income_tax', N'اقتطاع ضريبة الدخل', 'deduction')
) AS c(Code, Name, ComponentType)
WHERE NOT EXISTS (
    SELECT 1 FROM hr.SalaryComponent sc
    WHERE sc.SchoolId = s.SchoolId AND sc.Code = c.Code
);

GO

-- 5. Role Grants for awn_backend
GRANT SELECT, INSERT, UPDATE, DELETE ON hr.EmploymentContract TO awn_backend;
GRANT SELECT, INSERT, UPDATE, DELETE ON hr.SalaryComponent TO awn_backend;
GRANT SELECT, INSERT, UPDATE, DELETE ON hr.EmployeeSalaryComponent TO awn_backend;
GRANT SELECT, INSERT, UPDATE, DELETE ON hr.PayrollRunLine TO awn_backend;
GRANT SELECT ON hr.PayrollRun TO awn_backend;
GRANT EXECUTE ON hr.CreatePayrollRun TO awn_backend;
GRANT EXECUTE ON hr.SubmitPayrollRun TO awn_backend;
GRANT EXECUTE ON hr.CancelPayrollRun TO awn_backend;

GO
