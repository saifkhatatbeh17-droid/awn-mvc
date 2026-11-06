SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET ARITHABORT ON;
SET NUMERIC_ROUNDABORT OFF;
SET XACT_ABORT ON;
SET NOCOUNT ON;

BEGIN TRANSACTION;
-- An explicit, revocable school-year responsibility, independent of subject teaching.
CREATE TABLE academic.HomeroomAssignment (
 HomeroomAssignmentId uniqueidentifier NOT NULL CONSTRAINT PK_HomeroomAssignment PRIMARY KEY DEFAULT NEWID(),
 SchoolId uniqueidentifier NOT NULL,
 SchoolYearId uniqueidentifier NOT NULL,
 ClassSectionId uniqueidentifier NOT NULL,
 EmployeeId uniqueidentifier NOT NULL,
 Status varchar(12) NOT NULL CONSTRAINT DF_Homeroom_Status DEFAULT 'active',
 AssignedByUserId uniqueidentifier NOT NULL REFERENCES security.UserAccount(UserId),
 AssignedAtUtc datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
 EndedAtUtc datetime2(3) NULL,
 RowVersion rowversion NOT NULL,
 CONSTRAINT CK_Homeroom_Status CHECK ((Status='active' AND EndedAtUtc IS NULL) OR (Status='ended' AND EndedAtUtc IS NOT NULL)),
 CONSTRAINT FK_Homeroom_Class FOREIGN KEY(SchoolId,ClassSectionId) REFERENCES academic.ClassSection(SchoolId,ClassSectionId),
 CONSTRAINT FK_Homeroom_Year FOREIGN KEY(SchoolId,SchoolYearId) REFERENCES core.SchoolYear(SchoolId,SchoolYearId),
 CONSTRAINT FK_Homeroom_Employee FOREIGN KEY(SchoolId,EmployeeId) REFERENCES people.EmployeeProfile(SchoolId,EmployeeId)
);
CREATE UNIQUE INDEX UX_Homeroom_ActiveClass ON academic.HomeroomAssignment(SchoolId,ClassSectionId) WHERE Status='active';
CREATE INDEX IX_Homeroom_Employee ON academic.HomeroomAssignment(SchoolId,EmployeeId,Status,SchoolYearId);
GO
CREATE TRIGGER academic.TR_Homeroom_Year ON academic.HomeroomAssignment AFTER INSERT,UPDATE AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM inserted h JOIN academic.ClassSection c ON c.SchoolId=h.SchoolId AND c.ClassSectionId=h.ClassSectionId WHERE h.SchoolYearId<>c.SchoolYearId)
  THROW 52580,'Homeroom section must belong to the assigned school year.',1;
END;

GO
INSERT security.Permission(Code,Description) VALUES('homeroom.read',N'متابعة طلاب شعبة تربية الصف في جميع المواد'),('homeroom.manage',N'إسناد وإنهاء تربية الصف');
INSERT security.RolePermission(RoleId,PermissionId)
SELECT r.RoleId,p.PermissionId FROM security.Role r CROSS JOIN security.Permission p
WHERE (r.Code IN('teacher','principal') AND p.Code='homeroom.read') OR(r.Code='principal' AND p.Code='homeroom.manage');
GRANT SELECT,INSERT,UPDATE ON academic.HomeroomAssignment TO awn_backend;
COMMIT;


