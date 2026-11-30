SET XACT_ABORT ON;
SET NOCOUNT ON;
-- Admin departments. Since 054 one admin role holds every administrative permission, so a finance clerk could
-- open HR, admissions and account management. An admin grant now carries the departments it works in, and an
-- admin role permission counts only when one of those departments lists it. 'all' is the unrestricted admin.
-- Fail closed: an admin grant with no department rows, or a permission no department lists, is denied.
-- Other roles are unchanged. A per-grant 'allow' in RolePermissionScope is still an explicit exception and a
-- 'deny' still wins.
CREATE TABLE security.Department(
 Code varchar(30) NOT NULL CONSTRAINT PK_Department PRIMARY KEY,
 Name nvarchar(120) NOT NULL,
 SortOrder tinyint NOT NULL,
 CONSTRAINT CK_Department_Code CHECK(Code NOT LIKE '%[^a-z]%' AND LEN(Code)>=2)
);
CREATE TABLE security.DepartmentPermission(
 DepartmentCode varchar(30) NOT NULL,
 PermissionId int NOT NULL,
 CONSTRAINT PK_DepartmentPermission PRIMARY KEY(DepartmentCode,PermissionId),
 CONSTRAINT FK_DepartmentPermission_Department FOREIGN KEY(DepartmentCode) REFERENCES security.Department(Code),
 CONSTRAINT FK_DepartmentPermission_Permission FOREIGN KEY(PermissionId) REFERENCES security.Permission(PermissionId),
 CONSTRAINT CK_DepartmentPermission_NotAll CHECK(DepartmentCode<>'all')
);
CREATE TABLE security.UserRoleDepartment(
 UserRoleId uniqueidentifier NOT NULL,
 DepartmentCode varchar(30) NOT NULL,
 GrantedByUserId uniqueidentifier NULL,
 GrantedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_UserRoleDepartment_GrantedAt DEFAULT SYSUTCDATETIME(),
 CONSTRAINT PK_UserRoleDepartment PRIMARY KEY(UserRoleId,DepartmentCode),
 CONSTRAINT FK_UserRoleDepartment_UserRole FOREIGN KEY(UserRoleId) REFERENCES security.UserRole(UserRoleId),
 CONSTRAINT FK_UserRoleDepartment_Department FOREIGN KEY(DepartmentCode) REFERENCES security.Department(Code),
 CONSTRAINT FK_UserRoleDepartment_Grantor FOREIGN KEY(GrantedByUserId) REFERENCES security.UserAccount(UserId)
);

INSERT security.Department(Code,Name,SortOrder) VALUES
 ('all',N'كل الأقسام (المدير العام)',0),
 ('it',N'قسم تقنية المعلومات (IT)',1),
 ('setup',N'قسم تهيئة المدرسة',2),
 ('admissions',N'قسم القبول والتسجيل',3),
 ('finance',N'قسم المالية والرواتب',4),
 ('hr',N'قسم الموارد البشرية (HR)',5),
 ('services',N'قسم الخدمات المدرسية',6),
 ('platform',N'إدارة المنصة والتراخيص',7);

-- Every department also gets the shared staff permissions (workspace, own profile, own leave, messages).
-- Behaviour, incidents, appointments and circular or communication management stay with 'all' until a grant
-- receives them as an explicit RolePermissionScope 'allow'.
DECLARE @map TABLE(DepartmentCode varchar(30) NOT NULL,Code varchar(120) NOT NULL,PRIMARY KEY(DepartmentCode,Code));
INSERT @map(DepartmentCode,Code) VALUES
 ('it','users.read'),('it','users.manage'),('it','security.roles.manage'),('it','audit.read'),
 ('it','integrations.read'),('it','integrations.manage'),('it','imports.manage'),('it','notifications.manage'),
 ('setup','school.manage'),('setup','enrollments.read'),('setup','enrollments.manage'),('setup','grading.policies.prepare'),
 ('setup','yearend.prepare'),('setup','teaching.read'),('setup','teaching.manage'),('setup','students.read'),('setup','supervision.assign'),
 ('admissions','admissions.read'),('admissions','admissions.manage'),('admissions','profiles.students.read'),('admissions','profiles.students.manage'),
 ('admissions','profiles.guardians.read'),('admissions','profiles.guardians.manage'),('admissions','family.links.read'),('admissions','family.links.manage'),
 ('admissions','students.read'),('admissions','students.manage'),('admissions','visitors.read'),('admissions','visitors.manage'),
 ('finance','finance.read'),('finance','finance.manage'),('finance','finance.approve'),('finance','payroll.read'),('finance','payroll.manage'),
 ('finance','contracts.read'),('finance','profiles.employees.read'),('finance','students.read'),
 ('hr','profiles.employees.read'),('hr','profiles.employees.manage'),('hr','contracts.read'),('hr','contracts.manage'),
 ('hr','leave.decide'),('hr','leave.balances.manage'),('hr','staff.attendance.manage'),
 ('services','transport.read'),('services','transport.manage'),('services','clinic.read'),('services','clinic.manage'),('services','students.read'),
 ('platform','tenancy.read'),('platform','tenancy.manage'),('platform','platform.manage');
INSERT @map(DepartmentCode,Code)
SELECT d.Code,s.Code FROM security.Department d
CROSS JOIN (VALUES('workspace.read'),('school.read'),('academic.read'),('employee.self.read'),('leave.request'),('files.upload'),
 ('communications.read'),('communications.send'),('circulars.read')) s(Code)
WHERE d.Code<>'all';
IF EXISTS(SELECT 1 FROM @map m WHERE NOT EXISTS(SELECT 1 FROM security.Permission p WHERE p.Code=m.Code))
 THROW 52700,'Department permission map names an unknown permission.',1;
INSERT security.DepartmentPermission(DepartmentCode,PermissionId)
SELECT m.DepartmentCode,p.PermissionId FROM @map m JOIN security.Permission p ON p.Code=m.Code;

-- Existing admins keep exactly what they had.
INSERT security.UserRoleDepartment(UserRoleId,DepartmentCode)
SELECT ur.UserRoleId,'all' FROM security.UserRole ur JOIN security.Role r ON r.RoleId=ur.RoleId WHERE r.Code='admin';

GRANT SELECT ON security.Department TO awn_backend;
GRANT SELECT ON security.DepartmentPermission TO awn_backend;
GRANT DELETE,INSERT,SELECT ON security.UserRoleDepartment TO awn_backend;
GO
CREATE OR ALTER FUNCTION security.HasSchoolPermission(@UserId uniqueidentifier,@SchoolId uniqueidentifier,@PermissionCode varchar(120))
RETURNS bit AS
BEGIN
 DECLARE @now datetime2(3)=SYSUTCDATETIME(),@allowed bit=0;
 IF NOT EXISTS(SELECT 1 FROM security.UserAccount WHERE UserId=@UserId AND Status='active' AND (LockedUntilUtc IS NULL OR LockedUntilUtc<=@now)) RETURN 0;
 IF EXISTS(SELECT 1 FROM security.UserRole ur JOIN security.Role role ON role.RoleId=ur.RoleId AND role.Code IN('admin','principal','supervisor','teacher','student','parent') JOIN core.School s ON s.SchoolId=@SchoolId JOIN security.Permission p ON p.Code=@PermissionCode LEFT JOIN security.RolePermission rp ON rp.RoleId=ur.RoleId AND rp.PermissionId=p.PermissionId LEFT JOIN security.RolePermissionScope ps ON ps.UserRoleId=ur.UserRoleId AND ps.PermissionId=p.PermissionId AND ps.ValidFrom<=@now AND (ps.ValidTo IS NULL OR ps.ValidTo>@now) WHERE ur.UserId=@UserId AND ur.Status='active' AND ur.ValidFrom<=@now AND (ur.ValidTo IS NULL OR ur.ValidTo>@now) AND ((ur.SchoolId=@SchoolId) OR (ur.SchoolId IS NULL AND ur.OrganizationId=s.OrganizationId) OR (role.Code='admin' AND ur.SchoolId IS NULL AND ur.OrganizationId IS NULL))
   AND ((rp.PermissionId IS NOT NULL AND (role.Code<>'admin' OR EXISTS(SELECT 1 FROM security.UserRoleDepartment d WHERE d.UserRoleId=ur.UserRoleId AND (d.DepartmentCode='all' OR EXISTS(SELECT 1 FROM security.DepartmentPermission dp WHERE dp.DepartmentCode=d.DepartmentCode AND dp.PermissionId=p.PermissionId))))) OR ps.Effect='allow')) SET @allowed=1;
 IF EXISTS(SELECT 1 FROM security.UserRole ur JOIN security.Role role ON role.RoleId=ur.RoleId AND role.Code IN('admin','principal','supervisor','teacher','student','parent') JOIN core.School s ON s.SchoolId=@SchoolId JOIN security.RolePermissionScope ps ON ps.UserRoleId=ur.UserRoleId JOIN security.Permission p ON p.PermissionId=ps.PermissionId AND p.Code=@PermissionCode WHERE ur.UserId=@UserId AND ur.Status='active' AND ur.ValidFrom<=@now AND (ur.ValidTo IS NULL OR ur.ValidTo>@now) AND (ur.SchoolId=@SchoolId OR (ur.SchoolId IS NULL AND ur.OrganizationId=s.OrganizationId) OR (role.Code='admin' AND ur.SchoolId IS NULL AND ur.OrganizationId IS NULL)) AND ps.Effect='deny' AND ps.ValidFrom<=@now AND (ps.ValidTo IS NULL OR ps.ValidTo>@now)) RETURN 0;
 RETURN @allowed;
END;
GO
-- The refund approval re-checks the approver inside SQL, so it applies the department rule too.
CREATE OR ALTER PROCEDURE finance.PostApprovedRefund
    @SchoolId uniqueidentifier,@RequestId uniqueidentifier,@ActorUserId uniqueidentifier,
    @ActorGrantId uniqueidentifier,@SchoolDate date
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    DECLARE @now datetime2(3)=SYSUTCDATETIME();
    DECLARE @payment uniqueidentifier,@amount decimal(19,4),@reason nvarchar(1000),@original decimal(19,4),@reversed decimal(19,4);

    IF @@TRANCOUNT=0 THROW 52102,'Refund requires the approval transaction.',1;

    IF NOT EXISTS(
        SELECT 1 FROM security.UserRole ur
        JOIN security.Role r ON r.RoleId=ur.RoleId AND r.Code='admin'
        JOIN security.UserAccount u ON u.UserId=ur.UserId
        JOIN security.Permission p ON p.Code='finance.approve'
        WHERE ur.UserId=@ActorUserId AND ur.Status='active'
          AND (ur.SchoolId=@SchoolId OR (ur.SchoolId IS NULL AND (ur.OrganizationId IS NULL OR ur.OrganizationId=(SELECT OrganizationId FROM core.School WHERE SchoolId=@SchoolId))))
          AND ur.UserRoleId=@ActorGrantId
          AND ur.ValidFrom<=@now AND (ur.ValidTo IS NULL OR ur.ValidTo>@now)
          AND u.Status='active' AND (u.LockedUntilUtc IS NULL OR u.LockedUntilUtc<=@now)
          AND (ur.SchoolId IS NULL OR EXISTS(SELECT 1 FROM security.SchoolMembership m WHERE m.UserId=ur.UserId AND m.SchoolId=ur.SchoolId
                AND m.MemberType=r.Code AND m.Status='active' AND m.ValidFrom<=@SchoolDate AND (m.ValidTo IS NULL OR m.ValidTo>=@SchoolDate)))
          AND ((EXISTS(SELECT 1 FROM security.RolePermission rp WHERE rp.RoleId=ur.RoleId AND rp.PermissionId=p.PermissionId)
                AND EXISTS(SELECT 1 FROM security.UserRoleDepartment d WHERE d.UserRoleId=ur.UserRoleId
                AND (d.DepartmentCode='all' OR EXISTS(SELECT 1 FROM security.DepartmentPermission dp WHERE dp.DepartmentCode=d.DepartmentCode AND dp.PermissionId=p.PermissionId))))
            OR EXISTS(SELECT 1 FROM security.RolePermissionScope ps WHERE ps.UserRoleId=ur.UserRoleId AND ps.PermissionId=p.PermissionId
                AND ps.Effect='allow' AND ps.ValidFrom<=@now AND (ps.ValidTo IS NULL OR ps.ValidTo>@now)))
          AND NOT EXISTS(SELECT 1 FROM security.RolePermissionScope ps WHERE ps.UserRoleId=ur.UserRoleId AND ps.PermissionId=p.PermissionId
                AND ps.Effect='deny' AND ps.ValidFrom<=@now AND (ps.ValidTo IS NULL OR ps.ValidTo>@now))
    ) THROW 52103,'Independent finance approval permission required.',1;

    SELECT @payment=r.PaymentId,@amount=r.Amount,@reason=r.Reason
    FROM finance.ApprovalRequest r WITH(UPDLOCK,HOLDLOCK)
    JOIN security.UserAccount maker ON maker.UserId=r.RequestedByUserId
    JOIN security.UserAccount reviewer ON reviewer.UserId=r.DecidedByUserId
    WHERE r.SchoolId=@SchoolId AND r.ApprovalRequestId=@RequestId AND r.RequestType='refund' AND r.Status='approved'
      AND r.DecidedByUserId=@ActorUserId AND r.RequestedByUserId<>@ActorUserId
      AND (maker.PersonId IS NULL OR reviewer.PersonId IS NULL OR maker.PersonId<>reviewer.PersonId);

    IF @payment IS NULL THROW 52104,'Approved refund request required.',1;
    IF EXISTS(SELECT 1 FROM finance.PaymentReversal WHERE PaymentReversalId=@RequestId) RETURN;
    SELECT @original=Amount FROM finance.Payment WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@SchoolId AND PaymentId=@payment;
    SELECT @reversed=COALESCE(SUM(Amount),0) FROM finance.PaymentReversal WITH(UPDLOCK,HOLDLOCK) WHERE SchoolId=@SchoolId AND PaymentId=@payment;
    IF @original IS NULL OR @reversed+@amount>@original THROW 52105,'Refund exceeds remaining paid amount.',1;
    INSERT finance.PaymentReversal(PaymentReversalId,SchoolId,PaymentId,Amount,Reason,ExternalReference,ApprovedByUserId)
    VALUES(@RequestId,@SchoolId,@payment,@amount,@reason,CONCAT(N'APPROVAL-',CONVERT(nvarchar(36),@RequestId)),@ActorUserId);
    UPDATE finance.Payment SET Status=CASE WHEN @reversed+@amount=@original THEN 'refunded' ELSE 'partially_refunded' END WHERE SchoolId=@SchoolId AND PaymentId=@payment;
END;
GO
