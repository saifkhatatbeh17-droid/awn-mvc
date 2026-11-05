SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;
CREATE TABLE core.LicensePlan(
 LicensePlanId uniqueidentifier NOT NULL CONSTRAINT DF_LicensePlan_Id DEFAULT NEWSEQUENTIALID(),
 Code nvarchar(50) NOT NULL,Name nvarchar(160) NOT NULL,
 MaximumSchools int NOT NULL,MaximumStudents int NOT NULL,
 CONSTRAINT PK_LicensePlan PRIMARY KEY(LicensePlanId),CONSTRAINT UQ_LicensePlan_Code UNIQUE(Code),
 CONSTRAINT CK_LicensePlan_Limits CHECK(MaximumSchools>0 AND MaximumStudents>0));
CREATE TABLE core.OrganizationLicense(
 OrganizationLicenseId uniqueidentifier NOT NULL CONSTRAINT DF_OrganizationLicense_Id DEFAULT NEWSEQUENTIALID(),
 OrganizationId uniqueidentifier NOT NULL,LicensePlanId uniqueidentifier NOT NULL,
 ValidFrom date NOT NULL,ValidTo date NOT NULL,Status varchar(20) NOT NULL,
 CONSTRAINT PK_OrganizationLicense PRIMARY KEY(OrganizationLicenseId),
 CONSTRAINT FK_OrganizationLicense_Organization FOREIGN KEY(OrganizationId) REFERENCES core.Organization(OrganizationId),
 CONSTRAINT FK_OrganizationLicense_Plan FOREIGN KEY(LicensePlanId) REFERENCES core.LicensePlan(LicensePlanId),
 CONSTRAINT CK_OrganizationLicense_Dates CHECK(ValidFrom<=ValidTo),CONSTRAINT CK_OrganizationLicense_Status CHECK(Status IN ('draft','active','suspended','expired','cancelled')));
CREATE UNIQUE INDEX UX_OrganizationLicense_Active ON core.OrganizationLicense(OrganizationId) WHERE Status='active';
ALTER TABLE learning.Resource ADD TargetStageId uniqueidentifier NULL,TargetGradeLevelId uniqueidentifier NULL,TargetClassSectionId uniqueidentifier NULL,TargetTeachingAssignmentId uniqueidentifier NULL;
ALTER TABLE learning.Resource ADD
 CONSTRAINT FK_Resource_TargetStage FOREIGN KEY(SchoolId,TargetStageId) REFERENCES academic.Stage(SchoolId,StageId),
 CONSTRAINT FK_Resource_TargetGrade FOREIGN KEY(SchoolId,TargetGradeLevelId) REFERENCES academic.GradeLevel(SchoolId,GradeLevelId),
 CONSTRAINT FK_Resource_TargetClass FOREIGN KEY(SchoolId,TargetClassSectionId) REFERENCES academic.ClassSection(SchoolId,ClassSectionId),
 CONSTRAINT FK_Resource_TargetAssignment FOREIGN KEY(SchoolId,TargetTeachingAssignmentId) REFERENCES academic.TeachingAssignment(SchoolId,TeachingAssignmentId),
 CONSTRAINT CK_Resource_Target CHECK(
 (Visibility='school' AND TargetStageId IS NULL AND TargetGradeLevelId IS NULL AND TargetClassSectionId IS NULL AND TargetTeachingAssignmentId IS NULL) OR
 (Visibility='stage' AND TargetStageId IS NOT NULL AND TargetGradeLevelId IS NULL AND TargetClassSectionId IS NULL AND TargetTeachingAssignmentId IS NULL) OR
 (Visibility='grade' AND TargetStageId IS NULL AND TargetGradeLevelId IS NOT NULL AND TargetClassSectionId IS NULL AND TargetTeachingAssignmentId IS NULL) OR
 (Visibility='class' AND TargetStageId IS NULL AND TargetGradeLevelId IS NULL AND TargetClassSectionId IS NOT NULL AND TargetTeachingAssignmentId IS NULL) OR
 (Visibility='assignment' AND TargetStageId IS NULL AND TargetGradeLevelId IS NULL AND TargetClassSectionId IS NULL AND TargetTeachingAssignmentId IS NOT NULL));
ALTER TABLE learning.CircularAudience ADD RoleId smallint NULL;
ALTER TABLE learning.CircularAudience ADD CONSTRAINT FK_CircularAudience_Role FOREIGN KEY(RoleId) REFERENCES security.Role(RoleId),CONSTRAINT CK_CircularAudience_Role CHECK((AudienceType='role' AND RoleId IS NOT NULL) OR (AudienceType<>'role' AND RoleId IS NULL));
CREATE TABLE learning.SubmissionRevisionFile(
 SchoolId uniqueidentifier NOT NULL,SubmissionRevisionId uniqueidentifier NOT NULL,FileObjectId uniqueidentifier NOT NULL,
 CONSTRAINT PK_SubmissionRevisionFile PRIMARY KEY(SchoolId,SubmissionRevisionId,FileObjectId),
 CONSTRAINT FK_SubmissionRevisionFile_File FOREIGN KEY(SchoolId,FileObjectId) REFERENCES core.FileObject(SchoolId,FileObjectId));
ALTER TABLE learning.SubmissionRevision ADD CONSTRAINT UQ_SubmissionRevision_Scope UNIQUE(SchoolId,SubmissionRevisionId);
ALTER TABLE learning.SubmissionRevisionFile ADD CONSTRAINT FK_SubmissionRevisionFile_Revision FOREIGN KEY(SchoolId,SubmissionRevisionId) REFERENCES learning.SubmissionRevision(SchoolId,SubmissionRevisionId);
COMMIT;
GO
