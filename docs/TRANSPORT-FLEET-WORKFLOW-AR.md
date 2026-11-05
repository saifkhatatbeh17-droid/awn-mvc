# توثيق مسار العمل للنقل المدرسي وإدارة الأسطول (Phase 19)

## 1. الأهداف ونطاق العمل
تم إنجاز وتفعيل مسار العمل المتكامل للنقل المدرسي والأسطول المدرسي وفق أعلى معايير الجودة والأمان البرمجي، وتضمّن النطاق:
- إدارة أسطول الحافلات والمركبات المدرسية وحالاتها التشغيلية (`active`، `maintenance`، `retired`، `inactive`).
- تخطيط المسارات المدرسية (`Route`) وتحديد المحطات (`RouteStop`) وجدول أوقات المرور.
- جدولة الرحلات اليومية (`RouteRun`) للصباح والمساء، وإسناد المركبات والسائقين النشطين.
- تسجيل صعود ونزول الطلبة (`StudentRide`) إلكترونياً وتوثيق التوقيت الدقيق للحفاظ على سلامة الطلبة.
- الربط الكامل مع اشتراكات النقل المعتمدة للطلبة (`TransportEnrollment`).

---

## 2. ترقية قاعدة البيانات (Migration 033)
- **ملف الترحيل**: `database/migrations/033_transport_workflows.sql`.
- **الصلاحيات والأدوار المحدثة**:
  - `transport.read`: استعراض مسارات وحافلات النقل المدرسي ومواعيد الرحلات وسجلات الركوب (مخصصة لأدوار: `transport_officer`, `principal`, `admin`, `school_admin`, `parent`, `teacher`).
  - `transport.manage`: إدارة أسطول الحافلات والمسارات والمحطات وجدولة الرحلات وتسجيل ركوب ونزول الطلبة (مخصصة لأدوار: `transport_officer`, `principal`, `admin`).
- **قواعد النزاهة والمحددات (Triggers & Constraints)**:
  - `transport.TR_RouteRun_Workflow`:
    - يمنع إسناد مركبة منسقة أو ملغاة (`retired`) للرحلة (رمي الخطأ `53300`).
    - يمنع إسناد سائق غير نشط أو غير مسجل في المدرسة للرحلة (رمي الخطأ `53301`).
    - يفرض توثيق وقت البدء والانتهاء عند إتمام الرحلة (`completed`) (رمي الخطأ `53302`).
  - `transport.TR_StudentRide_CoverageIntegrity`:
    - يمنع تسجيل ركوب لأي طالب غير مسجل في مسار الرحلة أو خارج فترة الاشتراك السارية (رمي الخطأ `52102`).
  - محددات الجداول (`CHECK Constraints`): منع السعة السالبة، تقييد الحالات، التحقق من تسلسل المحطات والاتجاهات (`morning`, `afternoon`).

---

## 3. الواجهة البرمجية والخدمات الخلفية (Backend API & Services)
- **الخدمة الخلفية**: `awn-mvc/Transport/TransportService.cs`.
- **المتحكم البرمجي**: `awn-mvc/Controllers/TransportController.cs`.
- **نطاق العزل والأمان**:
  - اعتماد `SchoolOperation.Scope()` لعزل المدارس والمؤسسات وضمان صلاحية `transport.read` و `transport.manage`.
  - تنفيذ العمليات الحساسة ضمن معاملات تسلسلية `Serializable` لمنع التعارضات والتسجيل المزدوج.
  - تسجيل كافة الأحداث في سجل التدقيق الأمني الموحد `audit.AuditEvent`.
- **أهم المسارات (Endpoints)**:
  - `GET /api/transport/{school}/options`: جلب الحافلات والمسارات والسائقين النشطين كخيارات جاهزة للنماذج.
  - `GET /api/transport/{school}/vehicles`: استعراض الأسطول مع الفلترة حسب الحالة.
  - `POST /api/transport/{school}/vehicles`: إضافة وتحديث حافلات الأسطول.
  - `GET /api/transport/{school}/routes`: استعراض المسارات وعدد المحطات والطلبة المشتركين.
  - `GET /api/transport/{school}/routes/{id}`: استعراض تفاصيل المسار ومحطاته.
  - `POST /api/transport/{school}/routes`: إنشاء وتعديل مسار.
  - `POST /api/transport/{school}/routes/{id}/stops`: حفظ محطات المسار وتسلسلها.
  - `GET /api/transport/{school}/runs`: استعراض رحلات اليوم والفلترة حسب المسار والاتجاه والتاريخ.
  - `POST /api/transport/{school}/runs`: جدولة رحلة جديدة وتوليد ركابها تلقائياً من الاشتراكات النشطة.
  - `POST /api/transport/{school}/runs/{id}/status`: تحديث حالة الرحلة (`in_progress`, `completed`, `cancelled`).
  - `GET /api/transport/{school}/runs/{id}/rides`: استعراض سجل الطلبة للرحلة.
  - `POST /api/transport/{school}/runs/{id}/rides/board`: توثيق صعود الطالب في الحافلة.
  - `POST /api/transport/{school}/runs/{id}/rides/alight`: توثيق نزول الطالب في محطته.

---

## 4. واجهة المستخدم وتجربة التشغيل (Frontend UI)
- **أنماط CSS**: `awn-mvc/wwwroot/assets/css/transport-workspace.css` متوافقة مع نظام عون للتصميم.
- **تطبيق العميل**: `awn-mvc/wwwroot/js/features/transport-workspace.js`.
- **الربط الموحد**: مدمج بالكامل في بوابة الإدارة والتشغيل `awn-mvc/Views/Dashboard/Operations.cshtml` و `operations-workspace.js`.

---

## 5. نتائج الفحص الآلي (Automated QA Verification)
تم إجراء الفحص الشامل بواسطة `tests/operations/verify-transport.cjs` ونجح بنسبة 100%:
- ✔ التحقق من تسجيل ترحيل قاعدة البيانات (Migration 033).
- ✔ التحقق من صلاحيات الأمان ومصفوفة الأدوار (`transport_officer`, `principal`, `admin`).
- ✔ التحقق من منع المركبات المنسقة (Trigger 53300).
- ✔ التحقق من منع السائقين غير النشطين (Trigger 53301).
- ✔ التحقق من إلزامية توثيق التواقيت عند إتمام الرحلة (Trigger 53302).
- ✔ التحقق من منع ركوب الطلبة غير المشتركين في المسار (Trigger 52102).
- ✔ التحقق من دورة التشغيل الإيجابية الكاملة (مركبة -> مسار -> محطات -> اشتراك -> جدولة رحلة -> ركوب -> نزول -> إتمام رحلة).
- ✔ بناء المشروع البرمجي كاملاً بنجاح مع 0 تحذيرات و 0 أخطاء.
