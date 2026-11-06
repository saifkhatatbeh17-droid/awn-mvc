SET XACT_ABORT ON;
BEGIN TRANSACTION;
ALTER TABLE attendance.LeaveRequest ADD ReviewRoleCode varchar(30) NOT NULL
 CONSTRAINT DF_LeaveRequest_ReviewRole DEFAULT('principal')
 CONSTRAINT CK_LeaveRequest_ReviewRole CHECK(ReviewRoleCode IN('principal','hr_officer'));
-- Existing requests linked to a principal account are reviewed by HR as well.
EXEC(N'UPDATE l SET ReviewRoleCode=''hr_officer''
FROM attendance.LeaveRequest l JOIN people.EmployeeProfile e ON e.EmployeeId=l.EmployeeId AND e.SchoolId=l.SchoolId
WHERE EXISTS(SELECT 1 FROM security.UserAccount u JOIN security.UserRole ur ON ur.UserId=u.UserId JOIN security.Role r ON r.RoleId=ur.RoleId WHERE u.PersonId=e.PersonId AND ur.SchoolId=l.SchoolId AND r.Code=''principal'');');
COMMIT;
