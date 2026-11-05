# توثيق مسار العمل للتكاملات والربط والمهام الخلفية وتصدير OpenEMIS (Phase 22)

## 1. الأهداف ونطاق العمل
تم إنجاز وتفعيل مسار العمل المتكامل للربط الخارجي ونظام التكاملات، التصدير والاستيراد، والمهام الخلفية وتسليم الإشعارات وفق أرقى المعايير التقنية:
- **تكامل OpenEMIS**: حزم تصدير قياسية للبيانات تتوافق مع متطلبات وزارة التربية والتعليم ومنظومة OpenEMIS (سجلات الطلبة، الكادر والوظائف، الحضور والغياب، والدرجات الأكاديمية).
- **التصدير وحفظ الحزم**: توليد الحزم ومعالجتها وتخزينها ككائنات ملفات آمنة ومحمية بالتجزئة (`core.FileObject`) مع تتبع حالات المهام (`queued`, `processing`, `completed`, `failed`).
- **استيراد البيانات وتتبع أخطاء الصفوف**: تسجيل ومعالجة حزم الاستيراد مع متابعة تفصيلية للأخطاء على مستوى كل صف (`operations.ImportRowError`) وحفظ الحقول المخالفة دون تسريب بيانات حساسة.
- **محرك الإشعارات والتنبيهات المدرسية**: إنشاء وتوصيل الإشعارات الفورية والمباشرة في النظام (`learning.Notification`) مع تتبع قراءة واستلام الإشعارات (`ReadAtUtc`).

---

## 2. ترقية قاعدة البيانات (Migration 036)
- **ملف الترحيل**: `database/migrations/036_integrations_delivery_workflows.sql`.
- **الصلاحيات والأدوار المحدثة**:
  - `integrations.read`: استعراض سجلات التكامل والتصدير ومزامنة OpenEMIS والمهام الخلفية (مخصصة لأدوار `admin`, `principal`, `school_admin`, `platform_owner`).
  - `integrations.manage`: إدارة وتوليد عمليات التصدير والمزامنة والربط مع نظام OpenEMIS والمهام الخلفية.
  - `imports.manage`: إدارة ومتابعة حزم استيراد البيانات ومعالجة أخطاء الصفوف.
  - `notifications.manage`: إنشاء وإرسال الإشعارات والتنبيهات المدرسية وتتبع قراءتها.
- **محددات النزاهة والمشغلات (Triggers & Integrity Rules)**:
  - `operations.TR_ExportJob_Workflow`:
    - يفرض إلزامية نوع الكيان المُصدّر `EntityType` ومنع القيم الفارغة (رمي الخطأ `53600`).
    - يفرض إلزامية صيغة التصدير `FormatCode` (رمي الخطأ `53601`).
  - `operations.TR_ImportJob_Workflow` وقيود الجداول:
    - التحقق الصارم من تكامل أعداد الصفوف بحيث لا يتجاوز مجموع الصفوف المستوردة والمرفوضة إجمالي صفوف الملف (`547` أو `53602`).
  - منح الصلاحيات التشغيلية الكاملة على الجداول لدور `awn_backend`.

---

## 3. الواجهة البرمجية والخدمات الخلفية (Backend API & Services)
- **الخدمة الخلفية**: `awn-mvc/Integrations/IntegrationService.cs`.
- **المتحكم البرمجي**: `awn-mvc/Controllers/IntegrationController.cs`.
- **الأمان والعزل**:
  - تطبيق التحقق الصارم من العزل المدرسي `SchoolOperation.Scope` وحماية الصلاحيات المعيارية.
  - المعاملات التسلسلية `Serializable` لحفظ ملفات التصدير ومزامنة حالات المهام.
  - التوثيق الشامل في سجل التدقيق الموحد `audit.AuditEvent`.
- **أهم المسارات (Endpoints)**:
  - `GET /api/integrations/{school:guid}/exports`: استعراض مهام التصدير وسجل الحزم المنفذة.
  - `POST /api/integrations/{school:guid}/exports`: طلب تصدير حزمة جديدة (OpenEMIS أو صيغة قياسية) وتوليد وحفظ ملف التصدير.
  - `GET /api/integrations/{school:guid}/imports`: استعراض سجل مهام الاستيراد وحالات المعالجة.
  - `GET /api/integrations/{school:guid}/imports/{importId:guid}/errors`: جلب تفاصيل أخطاء الصفوف لملف استيراد معين.
  - `GET /api/integrations/{school:guid}/notifications`: استعراض الإشعارات المرسلة والمستلمة.
  - `POST /api/integrations/{school:guid}/notifications`: إرسال إشعار جديد لمستخدم أو فئة مستخدمين.
  - `POST /api/integrations/{school:guid}/notifications/{notificationId:guid}/read`: تأكيد استلام وقراءة الإشعار وتوثيق التوقيت.

---

## 4. واجهة المستخدم وتجربة التشغيل (Frontend UI)
- **أنماط CSS**: `awn-mvc/wwwroot/assets/css/integrations-workspace.css` متناسقة مع هوية عون وبوابات الإدارة الموحدة.
- **تطبيق العميل**: `awn-mvc/wwwroot/js/features/integrations-workspace.js` يوفر 3 تبويبات رئيسية:
  1. تبويب تصدير وحزم OpenEMIS مع تنزيل فوري للحزم.
  2. تبويب استيراد البيانات وسجلات الفحص وتتبع أخطاء الصفوف المرفوضة.
  3. تبويب الإشعارات والتنبيهات وإرسال التنبيهات المباشرة.
- **الربط الموحد**: مدمج بالكامل في بوابة الإدارة والتشغيل `awn-mvc/Views/Dashboard/Operations.cshtml` و `operations-workspace.js`.

---

## 5. نتائج الفحص الآلي (Automated QA Verification)
تم إجراء الفحص الشامل بواسطة `tests/operations/verify-integrations.cjs` ونجح بنسبة 100%:
- ✔ التحقق من تسجيل الترحيل (Migration 036 في `core.SchemaMigration`).
- ✔ التحقق من مصفوفة الصلاحيات والأدوار (`admin`, `principal`, `school_admin`, `platform_owner`).
- ✔ التحقق من رفض مهام التصدير بدون نوع كيان محدد (Trigger 53600).
- ✔ التحقق من رفض مهام التصدير بدون صيغة ملف محددة (Trigger 53601).
- ✔ التحقق من قاعدة تكامل أعداد الصفوف للاستيراد (Error 547 / Trigger 53602).
- ✔ التحقق من دورة حياة متكاملة إيجابية: إنشاء مهمة تصدير -> توليد وحفظ كائن الملف `core.FileObject` -> تسجيل مهمة استيراد مع أخطاء صفوف `ImportRowError` -> إرسال إشعار وتحديث حالة القراءة `Notification`.
- ✔ بناء المشروع البرمجي كاملاً بنجاح مع 0 تحذيرات و 0 أخطاء.
