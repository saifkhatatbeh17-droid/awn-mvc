SET XACT_ABORT ON;
SET NOCOUNT ON;
GO
-- An admission application names the child's guardian: an existing guardian of the school (a sibling's
-- parent) or a new person recorded with the application. At enrolment that same person becomes the
-- guardian profile, the family link and, when requested, the parent account, so the family is never
-- entered twice.
IF COL_LENGTH('admissions.Application', 'GuardianPersonId') IS NULL
    ALTER TABLE admissions.Application ADD GuardianPersonId uniqueidentifier NULL
        CONSTRAINT FK_Application_GuardianPerson FOREIGN KEY REFERENCES people.Person(PersonId);
IF COL_LENGTH('admissions.Application', 'GuardianRelationship') IS NULL
    ALTER TABLE admissions.Application ADD GuardianRelationship varchar(20) NULL;
GO
IF NOT EXISTS(SELECT 1 FROM sys.check_constraints WHERE name = 'CK_Application_GuardianRelationship')
    ALTER TABLE admissions.Application ADD CONSTRAINT CK_Application_GuardianRelationship CHECK (
        (GuardianPersonId IS NULL AND GuardianRelationship IS NULL)
        OR (GuardianPersonId IS NOT NULL AND GuardianRelationship IN ('father','mother','guardian','grandparent','sibling','other')));
GO
