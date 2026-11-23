SET XACT_ABORT ON;
SET NOCOUNT ON;
GO
-- H5: every school starts with the behavior categories and salary components that 029 and 031 seeded
-- only for schools existing at that time. Idempotent: existing codes are kept as the school edited them.
CREATE OR ALTER PROCEDURE core.SeedSchoolReferenceData @SchoolId uniqueidentifier
AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;
 IF NOT EXISTS(SELECT 1 FROM core.School WHERE SchoolId=@SchoolId) THROW 52630,'School not found.',1;
 INSERT operations.BehaviorCategory(SchoolId,Code,Name,DefaultPoints,Status)
 SELECT @SchoolId,c.Code,c.Name,c.DefaultPoints,'active'
 FROM (VALUES
  ('merit_academic',N'تفوق ومشاركة أكاديمية متميزة',5),
  ('merit_initiative',N'مبادرة ومسؤولية تطوعية',3),
  ('merit_discipline',N'انضباط وسلوك قيادي متميز',4),
  ('merit_cooperation',N'تعاون ومساعدة الزملاء',3),
  ('demerit_tardiness',N'تأخر صباحي متكرر بدون عذر',-2),
  ('demerit_disruption',N'تشويش وإخلال بالنظام الصفي',-3),
  ('demerit_neglect',N'إهمال تسليم الواجبات والأنشطة',-2),
  ('demerit_inappropriate',N'سلوك غير لائق أو مخالف للآداب',-5)) c(Code,Name,DefaultPoints)
 WHERE NOT EXISTS(SELECT 1 FROM operations.BehaviorCategory e WHERE e.SchoolId=@SchoolId AND e.Code=c.Code);
 INSERT hr.SalaryComponent(SalaryComponentId,SchoolId,Code,Name,ComponentType)
 SELECT NEWID(),@SchoolId,c.Code,c.Name,c.ComponentType
 FROM (VALUES
  ('basic',N'الراتب الأساسي','earning'),
  ('housing',N'علاوة بدل سكن','earning'),
  ('transport',N'علاوة بدل مواصلات وانتقال','earning'),
  ('social_security',N'اقتطاع الضمان الاجتماعي','deduction'),
  ('health_insurance',N'اقتطاع التأمين الصحي','deduction'),
  ('income_tax',N'اقتطاع ضريبة الدخل','deduction')) c(Code,Name,ComponentType)
 WHERE NOT EXISTS(SELECT 1 FROM hr.SalaryComponent e WHERE e.SchoolId=@SchoolId AND e.Code=c.Code);
END;
GO
GRANT EXECUTE ON core.SeedSchoolReferenceData TO awn_backend;
GO
-- Schools created by the application after 029/031 have none of this data.
DECLARE @school uniqueidentifier;
DECLARE schools CURSOR LOCAL FAST_FORWARD FOR SELECT SchoolId FROM core.School ORDER BY SchoolId;
OPEN schools;
FETCH NEXT FROM schools INTO @school;
WHILE @@FETCH_STATUS=0
BEGIN
 EXEC core.SeedSchoolReferenceData @school;
 FETCH NEXT FROM schools INTO @school;
END;
CLOSE schools; DEALLOCATE schools;
GO
-- H7: role grants that no migration defines. 007 withdrew the guardian grant; the others were added to a
-- development database by hand. A clean install has none of them, so this changes nothing there.
DELETE rp FROM security.RolePermission rp
JOIN security.Role r ON r.RoleId=rp.RoleId
JOIN security.Permission p ON p.PermissionId=rp.PermissionId
WHERE (r.Code IN('parent','student','receptionist','transport_officer','hr_officer') AND p.Code='communications.manage')
 OR (r.Code='principal' AND p.Code IN('contracts.read','payroll.read','school.manage','workspace.read','grading.policies.prepare'));
GO
