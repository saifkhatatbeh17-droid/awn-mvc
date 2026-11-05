SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET XACT_ABORT ON;
GO
CREATE OR ALTER TRIGGER hr.TR_PayrollLine_Frozen ON hr.PayrollRunLine AFTER INSERT,UPDATE,DELETE AS BEGIN SET NOCOUNT ON; IF EXISTS(SELECT 1 FROM hr.PayrollRun r WITH(UPDLOCK,HOLDLOCK) JOIN (SELECT PayrollRunId FROM inserted UNION SELECT PayrollRunId FROM deleted) x ON x.PayrollRunId=r.PayrollRunId WHERE r.Status IN ('approved','paid')) THROW 52300,'Approved payroll lines are frozen.',1; END;
GO
CREATE OR ALTER TRIGGER hr.TR_PayrollRun_Frozen ON hr.PayrollRun AFTER INSERT,UPDATE,DELETE AS BEGIN SET NOCOUNT ON; IF EXISTS(SELECT 1 FROM deleted d LEFT JOIN inserted i ON i.PayrollRunId=d.PayrollRunId WHERE d.Status IN ('approved','paid') AND (i.PayrollRunId IS NULL OR i.PeriodStart<>d.PeriodStart OR i.PeriodEnd<>d.PeriodEnd OR i.CurrencyCode<>d.CurrencyCode OR i.SchoolId<>d.SchoolId OR i.RunNo<>d.RunNo OR i.Status NOT IN ('approved','paid') OR d.Status='paid' AND i.Status<>'paid')) THROW 52301,'Approved payroll identity and accounting period are frozen.',1; END;
GO
CREATE OR ALTER TRIGGER assessment.TR_Question_Frozen ON assessment.Question AFTER INSERT,UPDATE,DELETE AS BEGIN SET NOCOUNT ON; IF EXISTS(SELECT 1 FROM deleted d JOIN assessment.ExamQuestion q WITH(UPDLOCK,HOLDLOCK) ON q.QuestionId=d.QuestionId JOIN assessment.Exam e WITH(UPDLOCK,HOLDLOCK) ON e.ExamId=q.ExamId WHERE e.Status<>'draft') THROW 52302,'Version a question instead of modifying a released question.',1; END;
GO
CREATE OR ALTER TRIGGER assessment.TR_QuestionOption_Frozen ON assessment.QuestionOption AFTER INSERT,UPDATE,DELETE AS BEGIN SET NOCOUNT ON; IF EXISTS(SELECT 1 FROM (SELECT QuestionId FROM inserted UNION SELECT QuestionId FROM deleted) x JOIN assessment.ExamQuestion q WITH(UPDLOCK,HOLDLOCK) ON q.QuestionId=x.QuestionId JOIN assessment.Exam e WITH(UPDLOCK,HOLDLOCK) ON e.ExamId=q.ExamId WHERE e.Status<>'draft') THROW 52302,'Released question options are frozen.',1; END;
GO
CREATE OR ALTER TRIGGER learning.TR_RubricCriterion_Frozen ON learning.RubricCriterion AFTER INSERT,UPDATE,DELETE AS BEGIN SET NOCOUNT ON; IF EXISTS(SELECT 1 FROM (SELECT RubricId FROM inserted UNION SELECT RubricId FROM deleted) x JOIN learning.Rubric r WITH(UPDLOCK,HOLDLOCK) ON r.RubricId=x.RubricId WHERE r.Status<>'draft') THROW 52303,'Version the rubric instead of changing approved criteria.',1; END;
GO
CREATE OR ALTER TRIGGER learning.TR_VisitRating_Frozen ON learning.VisitRating AFTER INSERT,UPDATE,DELETE AS BEGIN SET NOCOUNT ON; IF EXISTS(SELECT 1 FROM (SELECT SupervisoryVisitId FROM inserted UNION SELECT SupervisoryVisitId FROM deleted) x JOIN learning.SupervisoryVisit v WITH(UPDLOCK,HOLDLOCK) ON v.SupervisoryVisitId=x.SupervisoryVisitId WHERE v.Status='completed') THROW 52304,'Completed visit ratings are frozen.',1; END;
GO
CREATE OR ALTER TRIGGER core.TR_OrganizationLicense_LicenseCapacity ON core.OrganizationLicense AFTER INSERT,UPDATE,DELETE AS BEGIN SET NOCOUNT ON;
IF EXISTS(SELECT 1 FROM core.OrganizationLicense l WITH(UPDLOCK,HOLDLOCK) JOIN core.LicensePlan p WITH(UPDLOCK,HOLDLOCK) ON p.LicensePlanId=l.LicensePlanId OUTER APPLY(SELECT COUNT_BIG(*) n FROM core.School s WITH(UPDLOCK,HOLDLOCK) WHERE s.OrganizationId=l.OrganizationId) sc OUTER APPLY(SELECT COUNT_BIG(*) n FROM people.StudentProfile st WITH(UPDLOCK,HOLDLOCK) JOIN core.School s WITH(UPDLOCK,HOLDLOCK) ON s.SchoolId=st.SchoolId WHERE s.OrganizationId=l.OrganizationId) st WHERE l.Status='active' AND (sc.n>p.MaximumSchools OR st.n>p.MaximumStudents)) THROW 52305,'Active license capacity exceeded.',1;
END;
GO
CREATE OR ALTER TRIGGER core.TR_LicensePlan_LicenseCapacity ON core.LicensePlan AFTER INSERT,UPDATE,DELETE AS BEGIN SET NOCOUNT ON;
IF EXISTS(SELECT 1 FROM core.OrganizationLicense l WITH(UPDLOCK,HOLDLOCK) JOIN core.LicensePlan p WITH(UPDLOCK,HOLDLOCK) ON p.LicensePlanId=l.LicensePlanId OUTER APPLY(SELECT COUNT_BIG(*) n FROM core.School s WITH(UPDLOCK,HOLDLOCK) WHERE s.OrganizationId=l.OrganizationId) sc OUTER APPLY(SELECT COUNT_BIG(*) n FROM people.StudentProfile st WITH(UPDLOCK,HOLDLOCK) JOIN core.School s WITH(UPDLOCK,HOLDLOCK) ON s.SchoolId=st.SchoolId WHERE s.OrganizationId=l.OrganizationId) st WHERE l.Status='active' AND (sc.n>p.MaximumSchools OR st.n>p.MaximumStudents)) THROW 52305,'Active license capacity exceeded.',1;
END;
GO
CREATE OR ALTER TRIGGER core.TR_School_LicenseCapacity ON core.School AFTER INSERT,UPDATE,DELETE AS BEGIN SET NOCOUNT ON;
IF EXISTS(SELECT 1 FROM core.OrganizationLicense l WITH(UPDLOCK,HOLDLOCK) JOIN core.LicensePlan p WITH(UPDLOCK,HOLDLOCK) ON p.LicensePlanId=l.LicensePlanId OUTER APPLY(SELECT COUNT_BIG(*) n FROM core.School s WITH(UPDLOCK,HOLDLOCK) WHERE s.OrganizationId=l.OrganizationId) sc OUTER APPLY(SELECT COUNT_BIG(*) n FROM people.StudentProfile st WITH(UPDLOCK,HOLDLOCK) JOIN core.School s WITH(UPDLOCK,HOLDLOCK) ON s.SchoolId=st.SchoolId WHERE s.OrganizationId=l.OrganizationId) st WHERE l.Status='active' AND (sc.n>p.MaximumSchools OR st.n>p.MaximumStudents)) THROW 52305,'Active license capacity exceeded.',1;
END;
GO
CREATE OR ALTER TRIGGER people.TR_StudentProfile_LicenseCapacity ON people.StudentProfile AFTER INSERT,UPDATE,DELETE AS BEGIN SET NOCOUNT ON;
IF EXISTS(SELECT 1 FROM core.OrganizationLicense l WITH(UPDLOCK,HOLDLOCK) JOIN core.LicensePlan p WITH(UPDLOCK,HOLDLOCK) ON p.LicensePlanId=l.LicensePlanId OUTER APPLY(SELECT COUNT_BIG(*) n FROM core.School s WITH(UPDLOCK,HOLDLOCK) WHERE s.OrganizationId=l.OrganizationId) sc OUTER APPLY(SELECT COUNT_BIG(*) n FROM people.StudentProfile st WITH(UPDLOCK,HOLDLOCK) JOIN core.School s WITH(UPDLOCK,HOLDLOCK) ON s.SchoolId=st.SchoolId WHERE s.OrganizationId=l.OrganizationId) st WHERE l.Status='active' AND (sc.n>p.MaximumSchools OR st.n>p.MaximumStudents)) THROW 52305,'Active license capacity exceeded.',1;
END;
GO
