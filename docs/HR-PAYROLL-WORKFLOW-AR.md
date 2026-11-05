# توثيق مسار العمل: الموارد البشرية والرواتب والعقود (Phase 17)

## 1. نظرة عامة
تغطي المرحلة 17 دورة الموارد البشرية والرواتب (HR & Payroll) المتكاملة، بدءاً من توثيق عقود الكادر التعليمي والإداري، وإدارة دليل بنود واستحقاقات واستقطاعات الرواتب، وتعيين المخصصات المالية للموظفين، وصولاً إلى إعداد مسيرات الرواتب الشهرية واحتسابها آلياً وتطبيق مبدأ الرقابة الثنائية وفصل المُعِد عن المُعتمد (Maker-Checker) مع تجميد السجلات المحاسبية بعد الاعتماد والصرف، وإتاحة كشوفات الرواتب الذاتية للموظفين.

---

## 2. النماذج وقواعد البيانات (Schema & Database Entities)

### أ. جدول عقود العمل (`hr.EmploymentContract`)
- `EmploymentContractId` (PK, uniqueidentifier)
- `SchoolId`, `EmployeeId` (FKs)
- `ContractNumber` (nvarchar(80), Unique per School)
- `ContractType` (varchar: `full_time`, `part_time`, `fixed_term`)
- `StartDate`, `EndDate` (date, مع قيد `StartDate <= EndDate OR EndDate IS NULL`)
- `Status` (varchar: `draft`, `active`, `expired`, `terminated`, `archived`)
- `DocumentFileObjectId` (FK إلى `core.FileObject`, nullable)

### ب. جدول مكونات ودليل بنود الرواتب (`hr.SalaryComponent`)
- `SalaryComponentId` (PK, uniqueidentifier)
- `SchoolId` (FK)
- `Code` (nvarchar(50), Unique per School)
- `Name` (nvarchar(160))
- `ComponentType` (varchar: `earning` للاستحقاقات والبدلات، `deduction` للاستقطاعات والخصومات)
- تم زراعة 6 بنود قياسية لجميع المدارس: الراتب الأساسي (`basic`)، بدل سكن (`housing`)، بدل مواصلات (`transport`)، اقتطاع الضمان (`social_security`)، اقتطاع التأمين الصحي (`health_insurance`)، اقتطاع ضريبة الدخل (`income_tax`).

### ج. جدول تعيين البنود للموظف (`hr.EmployeeSalaryComponent`)
- `EmployeeSalaryComponentId` (PK, uniqueidentifier)
- `SchoolId`, `EmployeeId`, `SalaryComponentId` (FKs)
- `EffectiveFrom`, `EffectiveTo` (date)
- `Amount` (decimal(19,4), مع قيد `Amount >= 0`)
- `CurrencyCode` (char(3), e.g. `'JOD'`)

### د. جدول دورة ومسير الرواتب (`hr.PayrollRun`)
- `PayrollRunId` (PK, uniqueidentifier)
- `SchoolId` (FK)
- `PeriodStart`, `PeriodEnd` (date, مع قيد `PeriodStart <= PeriodEnd`)
- `RunNo` (smallint, `> 0`)
- `CurrencyCode` (char(3))
- `Status` (varchar: `draft`, `calculated`, `submitted`, `approved`, `paid`, `cancelled`)
- `ApprovedByUserId`, `ApprovedAtUtc` (FK & datetime2)
- قيد الحماية المحاسبية `TR_PayrollRun_Frozen`: يمنع تغيير هوية المسير أو فترته المحاسبية بعد اعتماده أو صرفه.

### هـ. جدول بنود مسير الرواتب (`hr.PayrollRunLine`)
- `PayrollRunLineId` (PK, uniqueidentifier)
- `SchoolId`, `PayrollRunId`, `EmployeeId` (FKs)
- `GrossAmount`, `DeductionAmount`, `NetAmount` (decimal(19,4), مع قيد `NetAmount = GrossAmount - DeductionAmount`)
- `CurrencyCode` (char(3), متطابق تماماً مع عملة المسير وفق محفز `TR_PayrollRunLine_CoverageIntegrity`)
- `BreakdownJson` (nvarchar(max), نص تفصيلي بالاستحقاقات والاستقطاعات مع قيد `ISJSON = 1`)
- قيد التجميد `TR_PayrollLine_Frozen`: يمنع منعاً باتاً إضافة أو تعديل أو حذف أي بند في مسير معتمد أو مصروف.

---

## 3. الصلاحيات وإجراءات الأمان المخزنة (Stored Procedures & RBAC)

| الصلاحية | الوصف | الأدوار الممنوحة |
| :--- | :--- | :--- |
| `contracts.read` | استعراض عقود العمل وبنود الرواتب والبدلات | hr_officer, payroll_officer, principal, admin, school_admin |
| `contracts.manage` | توثيق وتعديل وتجديد عقود العمل وتعيين بنود الراتب | hr_officer, principal, admin |
| `payroll.read` | استعراض دورات ومسيرات الرواتب وتفاصيل البنود | payroll_officer, hr_officer, principal, admin, school_admin |
| `payroll.manage` | إنشاء واحتساب وتقديم واعتماد وصرف دورات الرواتب | payroll_officer, principal, admin |
| `employee.self.read` | استعراض وطباعة كشوفات الراتب الذاتية المعتمدة | كافة الموظفين والمعلمين |

### الإجراءات المخزنة الآمنة الممنوحة لدور `awn_backend` (الترحيل 031)
1. `hr.CreatePayrollRun`: ينشئ مسودة المسير الجديد ويسجل حدث تدقيق `payroll.run.created`.
2. `hr.SubmitPayrollRun`: يتحقق من وجود بنود محتسبة ويقدم المسير للاعتماد مع تسجيل حدث تدقيق.
3. `hr.ApprovePayroll`: يتحقق من مبدأ فصل المُعد عن المعتمد وصلاحية الاعتماد ويجمد المسير رسمياً.
4. `hr.MarkPayrollPaid`: يؤكد صرف الرواتب للموظفين ويوثق هوية وتاريخ الصرف.
5. `hr.CancelPayrollRun`: يلغي مسيرات الرواتب غير المعتمدة عند الحاجة.

---

## 4. واجهات البرمجة الخلفية (API Endpoints)
المسار الأساسي: `/api/payroll/{school:guid}` (محمي بـ `[Authorize]` و `[AutoValidateAntiforgeryToken]`).

1. `GET /contracts`: استعراض عقود العمل مع الفلاتر والبحث.
2. `GET /contracts/{id}`: تفاصيل عقد عمل محدد.
3. `POST /contracts`: إنشاء أو تعديل عقد عمل.
4. `GET /components`: استعراض دليل بنود الرواتب والاستقطاعات.
5. `POST /components`: إضافة أو تعديل بند في دليل الرواتب.
6. `GET /employees/{employeeId}/components`: البنود المالية المعينة لموظف.
7. `POST /employees/{employeeId}/components`: تعيين أو تحديث بند مالي لموظف.
8. `GET /runs`: قائمة مسيرات الرواتب والإحصائيات الإجمالية (Gross, Deduction, Net).
9. `GET /runs/{id}`: تفاصيل المسير شاملاً بنود الموظفين والتفصيل المالي (Breakdown).
10. `POST /runs`: إنشاء دورة مسير جديدة (Draft).
11. `POST /runs/{id}/calculate`: احتساب الرواتب آلياً لجميع الموظفين النشطين وفق بنودهم المعتمدة.
12. `POST /runs/{id}/decision`: اتخاذ إجراء على المسير (`submit`, `approve`, `pay`, `cancel`).
13. `GET /my-payslips`: الخدمة الذاتية للموظف لاستعراض وطباعة كشوفات راتبه المعتمدة.

---

## 5. واجهة المستخدم والتكامل (UI Integration)
- مساحة العمل: `awn-mvc/wwwroot/js/features/payroll-workspace.js` المعتمدة على `window.AwnPayroll`.
- الأنماط البصرية: `awn-mvc/wwwroot/assets/css/payroll-workspace.css`.
- الألواح المدمجة في بوابة التشغيل `Operations.cshtml`:
  - لوحة مسيرات الرواتب `data-panel="payroll"` مع لوحة تحكم متكاملة للإعداد والاحتساب والاعتماد والصرف.
  - لوحة العقود والبدلات `data-panel="contracts"` لإدارة عقود الكادر ودليل البنود.
  - لوحة كشوفات الراتب الذاتية `data-panel="own-payslips"` للموظفين مع دعم الطباعة الفورية.

---

## 6. نتائج التحقق والاختبارات الآلية (Verification Results)
تم فحص المنظومة بالكامل بواسطة `tests/operations/verify-payroll.cjs`:
- الترحيل 031 مسجل في `core.SchemaMigration`: **ناجح**.
- زراعة الصلاحيات ومصفوفة الأدوار: **ناجح**.
- زراعة البنود القياسية للرواتب والبدلات: **ناجح**.
- دورة حياة عقود العمل (`hr.EmploymentContract`): **ناجح**.
- منع تباين العملات بين المسير وبنوده (`TR_PayrollRunLine_CoverageIntegrity`): **ناجح**.
- دورة الرواتب الكاملة (إنشاء -> احتساب -> تقديم -> اعتماد -> صرف): **ناجح**.
- تجميد السجلات المحاسبية المعتمدة (`TR_PayrollLine_Frozen`): **ناجح**.
- بناء المشروع `dotnet build awn-mvc.slnx`: **0 Warnings, 0 Errors**.
