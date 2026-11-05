# توثيق مسار العمل: التواصل المدرسي والتعاميم والمواعيد والساعات المكتبية (Phase 15)

## 1. نظرة عامة
تغطي المرحلة 15 منظومة التواصل والتعاميم المدرسية الرسمية وحجز المواعيد مع الكادر التعليمي والساعات المكتبية والمحادثات المباشرة، مع الالتزام الكامل بقواعد الأمان، والعزل المدرسي المتعدد، وحماية النزاهة والموثوقية القانونية للمستندات والقرارات.

---

## 2. النماذج وقواعد البيانات (Schema & Database Entities)

### أ. جدول التعاميم المدرسية (`learning.Circular`)
- `CircularId` (PK, uniqueidentifier)
- `SchoolId` (FK, core.School)
- `Title` (nvarchar(300))
- `Body` (nvarchar(max))
- `VersionNo` (int)
- `Status` (varchar: `draft`, `published`, `archived`)
- `CreatedByUserId` (FK, security.UserAccount)
- `PublishedAtUtc` (datetime2, nullable)
- `ExpiresOn` (date, nullable)
- `CreatedAtUtc` (datetime2)

### ب. جدول تأكيدات القراءة والاستلام (`learning.CircularAcknowledgement`)
- `SchoolId`, `CircularId`, `UserId` (Composite PK)
- `AcknowledgedAtUtc` (datetime2)
- يتيح التحقق الفوري مما إذا كان ولي الأمر أو الطالب أو المعلم قد استلم التعميم وقرأه، مع إحصاء إجمالي المؤكدين.

### ج. جدول الفترات والساعات المكتبية (`operations.OfficeHourSlot`)
- `OfficeHourSlotId` (PK, uniqueidentifier)
- `SchoolId`, `EmployeeId` (FKs)
- `StartsAtUtc`, `EndsAtUtc` (datetime2)
- `Status` (varchar: `open`, `closed`, `cancelled`)
- قيد التحقق `C_OfficeHourSlot`: `StartsAtUtc < EndsAtUtc` وحالة صالحة.
- قيد التغطية والنزاهة `operations.TR_OfficeHourSlot_CoverageIntegrity`: يمنع منعاً باتاً وجود فترات متداخلة زمنياً لنفس الموظف في نفس المدرسة (يرمي خطأ `52003`).

### د. جدول المواعيد والمقابلات (`operations.Appointment`)
- `AppointmentId` (PK, uniqueidentifier)
- `SchoolId`, `OfficeHourSlotId`, `GuardianId`, `StudentId` (FKs)
- `Reason` (nvarchar(1000))
- `Status` (varchar: `booked`, `completed`, `cancelled`, `no_show`)
- `CreatedAtUtc` (datetime2)
- قيد التغطية والنزاهة `operations.TR_Appointment_CoverageIntegrity`: يمنع أي حجز موعد إلا إذا كان لولي الأمر علاقة نشطة وموثقة مع الطالب في جدول `people.StudentGuardian` (يرمي خطأ `52004`).

---

## 3. محددات الأمان ومصفوفة الصلاحيات (Security & RBAC)

| الصلاحية | الوصف | الأدوار الممنوحة |
| :--- | :--- | :--- |
| `circulars.read` | قراءة التعاميم المنشورة غير المنتهية وتأكيد الاستلام | admin, principal, teacher, parent, student |
| `circulars.manage` | إنشاء وتعديل ونشر وأرشفة التعاميم المدرسية | admin, principal |
| `appointments.request` | استعراض الساعات المكتبية المتاحة وحجز مواعيد للطلاب | parent |
| `appointments.manage` | جدولة الساعات المكتبية وإدارة المواعيد وقبولها وإلغاؤها | admin, principal, teacher |

### المبدأ الصارم لمنع التعديل بعد النشر (Immutability Trigger)
- تم إنشاء المحفز `learning.TR_Circular_ImmutablePublished` في الترحيل `030`.
- عند تحول التعميم إلى حالة `published`، يُمنع منعاً باتاً تعديل العنوان `Title` أو النص `Body` لضمان الحجية القانونية والمصداقية، ويرمي المحفز خطأ `53001` وتلغى المعاملة فوراً.

---

## 4. واجهات البرمجة الخلفية (API Endpoints)
المسار الأساسي: `/api/communication/{school:guid}` (محمي بـ `[Authorize]` و `[AutoValidateAntiforgeryToken]`).

1. `GET /circulars`: قائمة التعاميم مع تصفية حسب الحالة ودور المستخدم.
2. `GET /circulars/{id}`: تفاصيل تعميم محدد وإحصائيات التأكيدات.
3. `POST /circulars`: حفظ تعميم جديد (مسودة أو نشر مباشر).
4. `POST /circulars/{id}/publish`: اعتماد ونشر تعميم مسودة.
5. `POST /circulars/{id}/acknowledge`: تسجيل تأكيد قراءة واستلام التعميم من المستخدم الحالي.
6. `GET /slots`: استعراض فترات الساعات المكتبية والمواعيد المرتبطة بها.
7. `POST /slots`: إنشاء فترة ساعات مكتبية جديدة لمعلم.
8. `POST /appointments`: حجز موعد لولي الأمر مع التحقق من الرابط الأسري مع الطالب.
9. `POST /appointments/{id}/decision`: اتخاذ قرار بشأن الموعد (`completed`, `cancelled`, `no_show`).
10. `GET /conversations`, `GET /conversations/{id}/messages`, `POST /conversations/{id}/messages`: إدارة المحادثات والرسائل الفورية.

---

## 5. واجهة المستخدم والتكامل (UI Integration)
- مساحة العمل: `awn-mvc/wwwroot/js/features/communication-workspace.js` المعتمدة على `window.AwnCommunication`.
- الأنماط البصرية: `awn-mvc/wwwroot/assets/css/communication-workspace.css`.
- الألواح المدمجة في بوابة التشغيل `Operations.cshtml`:
  - لوحة التعاميم `data-panel="circulars"` مع دعم الفلاتر، وإنشاء التعاميم، وتأكيد القراءة الفوري.
  - لوحة المواعيد `data-panel="appointments"` مع شبكة الفترات المتاحة وحجز المواعيد.

---

## 6. نتائج الاختبارات الآلية والتحقق (Verification Results)
تم فحص المنظومة بواسطة `tests/operations/verify-communication.cjs`:
- الترحيل 030 مسجل في `core.SchemaMigration`: **ناجح**.
- زراعة الصلاحيات ومصفوفة الأدوار: **ناجح**.
- ثبات التعاميم المنشورة ومنع تعديلها (`TR_Circular_ImmutablePublished`): **ناجح**.
- منع تداخل الساعات المكتبية للمعلم (`TR_OfficeHourSlot_CoverageIntegrity`): **ناجح**.
- إلزامية الرابط العائلي بين ولي الأمر والطالب لحجز الموعد (`TR_Appointment_CoverageIntegrity`): **ناجح**.
- بناء الحلول `dotnet build awn-mvc.slnx`: **0 Warnings, 0 Errors**.
