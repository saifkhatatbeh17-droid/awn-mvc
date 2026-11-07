SET XACT_ABORT ON;

-- Financial operations belong to the administrator in the six-role model.
-- Retain the existing request history and preparer/reviewer identities.
DELETE rp FROM security.RolePermission rp
JOIN security.Role r ON r.RoleId=rp.RoleId
JOIN security.Permission p ON p.PermissionId=rp.PermissionId
WHERE p.Code IN('finance.read','finance.manage','finance.approve')
  AND r.Code<>'admin' AND NOT(r.Code='parent' AND p.Code='finance.read');

INSERT security.RolePermission(RoleId,PermissionId)
SELECT r.RoleId,p.PermissionId FROM security.Role r CROSS JOIN security.Permission p
WHERE r.Code='admin' AND p.Code IN('finance.read','finance.manage','finance.approve')
  AND NOT EXISTS(SELECT 1 FROM security.RolePermission rp WHERE rp.RoleId=r.RoleId AND rp.PermissionId=p.PermissionId);

GO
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
          AND (EXISTS(SELECT 1 FROM security.RolePermission rp WHERE rp.RoleId=ur.RoleId AND rp.PermissionId=p.PermissionId)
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
