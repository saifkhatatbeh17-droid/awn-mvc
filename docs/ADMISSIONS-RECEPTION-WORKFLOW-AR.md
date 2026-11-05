# توثيق مسار العمل: القبول والتسجيل والاستقبال والزوار (Phase 18)

## 1. نظرة عامة
تغطي المرحلة 18 مسار قبول وتسجيل الطلبة الجدد في المدرسة، بدءاً من استلام ودراسة طلبات الالتحاق، ومتابعة قرارات لجان القبول والمقابلات مع توثيق الأسباب، وصولاً إلى تنظيم مكتب الاستقبال وإدارة حركة وسجل الزوار الرسميين وربطهم بالموظفين المضيفين.

---

## 2. النماذج وقواعد البيانات (Schema & Database Entities)

### أ. جدول طلبات القبول (`admissions.Application`)
- `ApplicationId` (PK, uniqueidentifier)
- `SchoolId` (FK, core.School)
- `ApplicationNumber` (nvarchar(80), Unique per School)
- `ApplicantPersonId` (FK إلى `people.Person`)
- `SchoolYearId` (FK إلى `core.SchoolYear`)
- `DesiredGradeLevelId` (FK إلى `academic.GradeLevel`)
- `Status` (varchar: `draft`, `submitted`, `under_review`, `waitlisted`, `accepted`, `rejected`, `withdrawn`, `enrolled`)
- `SubmittedAtUtc` (datetime2)
- `RowVersion` (timestamp)

### ب. جدول قرارات لجنة القبول (`admissions.ApplicationDecision`)
- `ApplicationDecisionId` (PK, uniqueidentifier)
- `SchoolId`, `ApplicationId` (FKs)
- `ActorUserId` (FK إلى `security.UserAccount`)
- `Decision` (varchar: `under_review`, `waitlisted`, `accepted`, `rejected`, `withdrawn`)
- `Reason` (nvarchar(1000))
- `OccurredAtUtc` (datetime2)
- المحفز الذكي `admissions.TR_ApplicationDecision_Workflow`:
  - يحدث تلقائياً حالة الطلب في `admissions.Application` لتطابق القرار المسجل.
  - يمنع اتخاذ أي قرار على طلبات مسجلة نهائياً (`enrolled`) أو مسحوبة (`withdrawn`).
  - يلزم توثيق أسباب واضحة ومسببة عند اتخاذ قرار بالرفض أو الإدراج في قائمة الانتظار.

### ج. جدول سجل الزوار والاستقبال (`operations.VisitorLog`)
- `VisitorLogId` (PK, uniqueidentifier)
- `SchoolId` (FK)
- `VisitorName` (nvarchar(200))
- `Purpose` (nvarchar(1000))
- `HostEmployeeId` (FK إلى `people.EmployeeProfile`)
- `ArrivedAtUtc` (datetime2)
- `DepartedAtUtc` (datetime2, nullable)
- `RecordedByUserId` (FK إلى `security.UserAccount`)
- قيد التحقق والمحفز `operations.TR_VisitorLog_Integrity`:
  - يضمن أن الموظف المضيف نشط ومسجل في نفس المدرسة.
  - يضمن منطقية التوقيت بحيث لا يمكن أن يسبق وقت المغادرة وقت الوصول (`DepartedAtUtc >= ArrivedAtUtc`).

---

## 3. محددات الأمان ومصفوفة الصلاحيات (Security & RBAC)

| الصلاحية | الوصف | الأدوار الممنوحة |
| :--- | :--- | :--- |
| `admissions.read` | استعراض طلبات القبول والمتقدمين وقرارات اللجان | admissions_officer, receptionist, principal, admin, school_admin |
| `admissions.manage` | تقديم الطلبات ودراستها واعتماد قرارات القبول والرفض | admissions_officer, principal, admin |
| `visitors.read` | استعراض سجل حركة الزوار والاستقبال | receptionist, admissions_officer, principal, admin, school_admin |
| `visitors.manage` | تسجيل دخول الزوار وتحديد المضيف وتوثيق المغادرة | receptionist, principal, admin |

---

## 4. واجهات البرمجة الخلفية (API Endpoints)
المسار الأساسي: `/api/admissions/{school:guid}` (محمي بـ `[Authorize]` و `[AutoValidateAntiforgeryToken]`).

1. `GET /options`: استعراض الأعوام الدراسية والصفوف والموظفين المتاحين للاستضافة.
2. `GET /applications`: استعراض طلبات القبول مع فلاتر الحالة والصف والعام الدراسي.
3. `GET /applications/{id}`: تفاصيل طلب القبول وسجل قرارات اللجنة التاريخي.
4. `POST /applications`: إنشاء طلب قبول جديد مع دعم إدخال بيانات طالب جديد أو ربط شخص مسجل.
5. `POST /applications/{id}/decision`: تسجيل قرار رسمي من اللجنة أو المدير مع توثيق السبب.
6. `GET /visitors`: استعراض سجل الزوار والبحث حسب التاريخ أو المضيف.
7. `POST /visitors`: تسجيل حركة دخول زائر جديد وربطه بالموظف المضيف.
8. `POST /visitors/{id}/departure`: توثيق حركة مغادرة الزائر فور خروجه من المدرسة.

---

## 5. واجهة المستخدم والتكامل (UI Integration)
- مساحة العمل: `awn-mvc/wwwroot/js/features/admissions-workspace.js` المعتمدة على `window.AwnAdmissions`.
- الأنماط البصرية: `awn-mvc/wwwroot/assets/css/admissions-workspace.css`.
- الألواح المدمجة في بوابة التشغيل `Operations.cshtml`:
  - لوحة القبول والتسجيل `data-panel="admissions"` لمسؤول القبول والإدارة.
  - لوحة سجل الزوار `data-panel="visitors"` لموظف الاستقبال والإدارة لتوثيق حركة الدخول والخروج بنقرة واحدة.

---

## 6. نتائج التحقق والاختبارات الآلية (Verification Results)
تم فحص المنظومة بالكامل بواسطة `tests/operations/verify-admissions.cjs`:
- الترحيل 032 مسجل في `core.SchemaMigration`: **ناجح**.
- زراعة الصلاحيات ومصفوفة الأدوار: **ناجح**.
- المزامنة التلقائية لقرار القبول عبر المحفز (`admissions.TR_ApplicationDecision_Workflow`): **ناجح**.
- إلزامية تسبيب قرارات الرفض وقائمة الانتظار: **ناجح**.
- سلامة سجل الزوار وحظر المغادرة السابقة للوصول: **ناجح**.
- بناء المشروع `dotnet build awn-mvc.slnx`: **0 Warnings, 0 Errors**.
