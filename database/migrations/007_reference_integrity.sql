SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET NUMERIC_ROUNDABORT OFF;
SET NOCOUNT ON;
SET XACT_ABORT ON;
IF DB_NAME() NOT IN (N'Awn',N'Awn_DeliveryRestore_20261030',N'Awn_ReleaseAuditUtf8_20261030',N'Awn_InstallValidation_20261030',N'Awn_BusinessRulesValidation_20261030')
 THROW 51400, 'Select an authorized Awn database before migration 007.',1;
BEGIN TRY
 BEGIN TRANSACTION;
 -- Remove only the three obsolete default grants identified by the audit.
 DELETE rp FROM security.RolePermission rp
 JOIN security.Role r ON r.RoleId=rp.RoleId
 JOIN security.Permission p ON p.PermissionId=rp.PermissionId
 WHERE (r.Code='student' AND p.Code IN ('assignments.manage','grades.enter'))
 OR (r.Code='parent' AND p.Code='communications.manage');
 IF NOT EXISTS(SELECT 1 FROM sys.foreign_keys WHERE name='FK_Room_School')
  ALTER TABLE academic.Room WITH CHECK ADD CONSTRAINT FK_Room_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId);
 -- Platform events may omit both IDs; school events must include their organization.
 IF NOT EXISTS(SELECT 1 FROM sys.check_constraints WHERE name='CK_AuditEvent_SchoolOrganization')
  ALTER TABLE audit.AuditEvent WITH CHECK ADD CONSTRAINT CK_AuditEvent_SchoolOrganization CHECK(SchoolId IS NULL OR OrganizationId IS NOT NULL);
 IF NOT EXISTS(SELECT 1 FROM sys.key_constraints WHERE name='UQ_TeachingAssignment_ScopeTerm')
  ALTER TABLE academic.TeachingAssignment ADD CONSTRAINT UQ_TeachingAssignment_ScopeTerm UNIQUE(SchoolId,SchoolYearId,TermId,TeachingAssignmentId);
 IF NOT EXISTS(SELECT 1 FROM sys.foreign_keys WHERE name='FK_TimetableLesson_AssignmentTerm')
  ALTER TABLE academic.TimetableLesson WITH CHECK ADD CONSTRAINT FK_TimetableLesson_AssignmentTerm FOREIGN KEY(SchoolId,SchoolYearId,TermId,TeachingAssignmentId) REFERENCES academic.TeachingAssignment(SchoolId,SchoolYearId,TermId,TeachingAssignmentId);
 IF NOT EXISTS(SELECT 1 FROM sys.check_constraints WHERE name='CK_PublishedGrade_NumericMaximum')
  ALTER TABLE assessment.PublishedGrade WITH CHECK ADD CONSTRAINT CK_PublishedGrade_NumericMaximum CHECK(Score IS NULL OR MaximumScore IS NOT NULL);
 COMMIT TRANSACTION;
END TRY
BEGIN CATCH
 IF @@TRANCOUNT>0 ROLLBACK TRANSACTION;
 THROW;
END CATCH;
GO
