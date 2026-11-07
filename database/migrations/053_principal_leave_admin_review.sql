SET XACT_ABORT ON;
BEGIN TRANSACTION;
ALTER TABLE attendance.LeaveRequest DROP CONSTRAINT CK_LeaveRequest_ReviewRole;
UPDATE attendance.LeaveRequest SET ReviewRoleCode='admin' WHERE ReviewRoleCode='hr_officer';
ALTER TABLE attendance.LeaveRequest WITH CHECK ADD CONSTRAINT CK_LeaveRequest_ReviewRole
 CHECK(ReviewRoleCode IN('principal','admin'));
COMMIT;
