# التصميم المفاهيمي وERD وقاموس البيانات — عون

**الإصدار:** 0.3 قاموس as-built لأسماء الجداول والأعمدة؛ تدقيق القيود والفهارس ما زال جاريًا  
**المنصة:** Microsoft SQL Server  
**المرجع:** `DATABASE-SCOPE-AR.md` ووحدات المصدر الحالية تحت `awn/js/services` و`awn/js/features`.  
**الحالة:** أسماء الجداول والأعمدة الـDDL الفعلية مدرجة لكل الجداول الـ81. ملف الترحيل هو المرجع النهائي للأنواع والمفاتيح والقيود والفهارس؛ وصف القيد في خانة الملاحظات يظل قرارًا/تفسيرًا ويحتاج تدقيقًا مقابل DDL. القاعدة مطبقة محليًا بالفعل.

## 1. قرارات التصميم الأولية

- نمط متعدد المؤسسات؛ المؤسسة قد تضم عدة مدارس/فروع.
- `uniqueidentifier` كمفتاح داخلي لمعظم الكيانات التشغيلية. مفاتيح الربط الخارجية تحفظ كنص محدود مع المصدر والنطاق.
- الجداول المرجعية القابلة لإعادة الاستخدام قد تكون على مستوى المنصة، أما السجلات التشغيلية فتحمل `SchoolId` مباشرة أو تصل إليه بعلاقة مركبة آمنة.
- الشخص كيان مستقل عن الحساب؛ قد يكون للشخص ملف طالب أو موظف أو ولي أمر، وقد يرتبط الشخص بحساب دخول واحد.
- العلاقة بين ولي الأمر والطالب متعدد إلى متعدد؛ موافقة الوصول ووسائل الاتصال خصائص للعلاقة نفسها.
- المحتوى الكبير (مرفق، كتاب، مستند) يحفظ في مخزن ملفات؛ قاعدة البيانات تحفظ metadata ومفتاح التخزين وبصمة SHA-256 ونوع المحتوى والحجم.
- سجلات الدرجات والمالية والتدقيق تحفظ تاريخيًا؛ التصحيح يتم بإصدار/عكس أو أرشفة موثقة، لا بحذف صامت.
- المعرفات الرسمية اختيارية ومشفرة/مقيدة الوصول عند اللزوم؛ لا نفترض استخدام الرقم الوطني كمفتاح.
- كل مبلغ يخزن بوحدة عشرية دقيقة مع رمز العملة؛ لا تدخل الأرقام التجريبية بالواجهة كقواعد رسمية.
- أوقات السجلات التقنية `datetime2` بتوقيت UTC؛ مواعيد المدرسة `date`/`time` وفق المنطقة الزمنية المسجلة للمدرسة.

## 2. مخطط ERD المفاهيمي الأولي — مرجع تاريخي

الرسم أدناه تصور سابق، ويضم كيانات غير منفذة؛ لا يُستخدم لإثبات الجداول والعلاقات الحالية. الرسم الفعلي النهائي مستخرج من كتالوج SQL في `releases/database/2026-10-30/AWN-ERD.html` و`releases/database/2026-10-30/AWN-ERD.mmd`، ويغطي 81 جدولًا و165 FK بعد الترحيل 006.

```mermaid
erDiagram
    PLATFORM ||--o{ ORGANIZATION : owns
    ORGANIZATION ||--o{ SCHOOL : operates
    ORGANIZATION ||--o{ ORGANIZATION_SUBSCRIPTION : licenses
    SCHOOL ||--o{ SCHOOL_YEAR : defines
    SCHOOL_YEAR ||--o{ TERM : contains
    SCHOOL ||--o{ SCHOOL_MEMBERSHIP : has
    PERSON ||--o| USER_ACCOUNT : authenticates
    USER_ACCOUNT ||--o{ SCHOOL_MEMBERSHIP : joins
    ROLE ||--o{ USER_ROLE : assigned
    USER_ACCOUNT ||--o{ USER_ROLE : receives
    USER_ROLE ||--o{ USER_PERMISSION_SCOPE : scoped_by
    SCHOOL ||--o{ SCHOOL_STAGE : configures
    SCHOOL_STAGE ||--o{ GRADE_LEVEL : contains
    SCHOOL ||--o{ SUBJECT : offers
    SCHOOL_YEAR ||--o{ CLASS_SECTION : schedules
    GRADE_LEVEL ||--o{ CLASS_SECTION : groups
    PERSON ||--o| STUDENT_PROFILE : studies
    PERSON ||--o| EMPLOYEE_PROFILE : works
    SCHOOL ||--o{ STUDENT_ENROLLMENT : enrolls
    STUDENT_PROFILE ||--o{ STUDENT_ENROLLMENT : has
    CLASS_SECTION ||--o{ STUDENT_ENROLLMENT : places
    STUDENT_PROFILE ||--o{ STUDENT_GUARDIAN : linked
    PERSON ||--o{ STUDENT_GUARDIAN : guards
    SCHOOL ||--o{ TEACHING_ASSIGNMENT : assigns
    EMPLOYEE_PROFILE ||--o{ TEACHING_ASSIGNMENT : teaches
    SUBJECT ||--o{ TEACHING_ASSIGNMENT : covers
    CLASS_SECTION ||--o{ TEACHING_ASSIGNMENT : for
    TEACHING_ASSIGNMENT ||--o{ TIMETABLE_LESSON : schedules
    STUDENT_ENROLLMENT ||--o{ ATTENDANCE_RECORD : attends
    TIMETABLE_LESSON ||--o{ ATTENDANCE_SESSION : records
    ATTENDANCE_SESSION ||--o{ ATTENDANCE_RECORD : contains
    EMPLOYEE_PROFILE ||--o{ LEAVE_REQUEST : requests
    LEAVE_REQUEST ||--o{ LEAVE_DECISION : receives
    LEAVE_REQUEST ||--o{ COVER_ASSIGNMENT : causes
    TEACHING_ASSIGNMENT ||--o{ COVER_ASSIGNMENT : replaces
    EMPLOYEE_PROFILE ||--o{ COVER_ASSIGNMENT : substitutes
    TEACHING_ASSIGNMENT ||--o{ ASSIGNMENT : creates
    ASSIGNMENT ||--o{ ASSIGNMENT_TARGET : targets
    CLASS_SECTION ||--o{ ASSIGNMENT_TARGET : receives
    ASSIGNMENT ||--o{ SUBMISSION : collects
    STUDENT_ENROLLMENT ||--o{ SUBMISSION : submits
    SUBMISSION ||--o{ SUBMISSION_REVISION : versions
    SCHOOL ||--o{ GRADING_POLICY : configures
    GRADING_POLICY ||--|{ GRADING_COMPONENT : defines
    TEACHING_ASSIGNMENT ||--o{ GRADEBOOK : owns
    GRADING_POLICY ||--o{ GRADEBOOK : governs
    GRADEBOOK ||--|{ GRADE_ITEM : contains
    GRADEBOOK ||--o{ GRADEBOOK_WORKFLOW_EVENT : transitions
    GRADEBOOK ||--o{ GRADE_PUBLICATION : publishes
    GRADE_PUBLICATION ||--|{ PUBLISHED_GRADE : snapshots
    STUDENT_ENROLLMENT ||--o{ PUBLISHED_GRADE : receives
    SCHOOL ||--o{ CIRCULAR : issues
    CIRCULAR ||--o{ CIRCULAR_AUDIENCE : addresses
    CIRCULAR ||--o{ CIRCULAR_ACKNOWLEDGEMENT : acknowledged
    STUDENT_PROFILE ||--o{ STUDENT_FEE_ACCOUNT : billed
    STUDENT_FEE_ACCOUNT ||--o{ INSTALLMENT : schedules
    INSTALLMENT ||--o{ PAYMENT_ATTEMPT : attempts
    PAYMENT_ATTEMPT ||--o| PAYMENT : settles
    PAYMENT ||--o| RECEIPT : evidenced
    SCHOOL ||--o{ TRANSPORT_ROUTE : operates
    TRANSPORT_ROUTE ||--o{ ROUTE_STOP : includes
    STUDENT_ENROLLMENT ||--o{ TRANSPORT_ENROLLMENT : uses
    TRANSPORT_ROUTE ||--o{ TRANSPORT_ENROLLMENT : serves
    SCHOOL ||--o{ EMPLOYEE_PROFILE : employs
    EMPLOYEE_PROFILE ||--o{ PAYROLL_RUN_LINE : paid
    PAYROLL_RUN ||--|{ PAYROLL_RUN_LINE : contains
    SCHOOL ||--o{ ADMISSION_APPLICATION : receives
    SCHOOL ||--o{ CLINIC_ENCOUNTER : records
    STUDENT_PROFILE ||--o{ CLINIC_ENCOUNTER : treated
    SCHOOL ||--o{ LEARNING_RESOURCE : publishes
    SCHOOL ||--o{ MESSAGE_THREAD : owns
    MESSAGE_THREAD ||--|{ THREAD_PARTICIPANT : includes
    MESSAGE_THREAD ||--o{ MESSAGE : contains
    SCHOOL ||--o{ AUDIT_EVENT : audits
    USER_ACCOUNT ||--o{ AUDIT_EVENT : acts
    SCHOOL ||--o{ IMPORT_JOB : imports
    IMPORT_JOB ||--o{ IMPORT_ROW_ERROR : reports
```

ERD implementation notes:

- `PLATFORM` may be an implicit deployment scope rather than a table; if the product owner account needs operations and metrics, model its account/organization scope explicitly.
- `TEACHING_ASSIGNMENT` carries year/term and teacher/subject/class. Timetable slots refer to it. Substitute assignments must preserve the original assignment and approved leave reference.
- A school can have multiple open/closed years historically, but activation overlap rules are business rules validated transactionally.
- The student/guardian link should reference `PersonId` (or a separately named GuardianProfile); guardian login is attached through `UserAccount`, not duplicated per child.
- Financial, clinical, messaging, and identity domains may be placed in separate schemas and granted distinct database roles.

## 3. قائمة مخططات SQL المقترحة

| المخطط | المسؤولية |
|---|---|
| `core` | المنصة، المؤسسة، المدرسة، الإعدادات، الهوية العامة |
| `security` | الحسابات، بيانات الاعتماد/الربط، الأدوار، الصلاحيات، العضويات |
| `academic` | السنة، الفصل، البرامج والمراحل والصفوف والشعب والمواد والتسجيل والجدول |
| `people` | الأشخاص، ملفات الطلاب والموظفين، الأسرة والعلاقات |
| `attendance` | الحضور والإجازات والتغطية |
| `learning` | الخطط، الواجبات، المرفقات، التسليمات، الموارد، التعاميم والتواصل |
| `assessment` | سياسات التقييم، المكونات، دفاتر العلامات، سير الاعتماد، النشر والشهادات |
| `finance` | الرسوم، الأقساط، الدفعات، التسويات، الإيصالات، الرواتب |
| `transport` | الأسطول، السائقون، المسارات، الرحلات، اشتراكات وتنبيهات النقل |
| `admissions` | طلبات القبول والانتظار والتسجيل |
| `health` | العيادة والحساسية والحوادث الصحية، وصول مقيد جدًا |
| `operations` | استقبال، زيارات الإشراف، الحوادث، ملفات الاستيراد |
| `audit` | أحداث التدقيق والامتثال، كتابة فقط من التطبيق ومقروءة حسب الصلاحية |

قد تتغير أسماء المخططات عند تفصيل ERD؛ المهم تثبيت حدود الملكية والصلاحيات.

## 4. قاموس البيانات الأولي

الرموز: `PK` مفتاح أساسي، `FK` مفتاح أجنبي، `UQ` فريد، `NN` مطلوب، `IX` فهرس مرشح. كل جدول تشغيلي مدرسي يتضمن `SchoolId` حيث يلزم وحقول إنشاء/تعديل قياسية (`CreatedAtUtc`, `CreatedByUserId`, `UpdatedAtUtc`, `UpdatedByUserId`, `RowVersion`). لا تكرر الحقول القياسية في العمود الوصفي لكل صف أدناه.

### 4.1 النواة والهوية

| الجدول | أهم الأعمدة/المفاتيح | قواعد وقيود رئيسية |
|---|---|---|
| `core.Organization` | `OrganizationId`, `Code`, `Name`, `CountryCode`, `Status`, `CreatedAtUtc`, `RowVersion` | كود ثابت؛ حالة محددة من مرجع؛ أرشفة عند وجود مدارس. |
| `core.School` | `SchoolId`, `OrganizationId`, `Code`, `Name`, `TimeZoneId`, `DefaultCulture`, `Status`, `CreatedAtUtc`, `RowVersion` | `UQ(OrganizationId,Code)`؛ المنطقة الزمنية إلزامية؛ علاقات الأبناء scoped. |
| `core.SchoolSetting` — مقترح غير منفذ | `SchoolId FK`, `SettingKey`, `ValueJson`, `EffectiveFrom/To` | غير موجود في ترحيلات DDL الحالية؛ لا يُعد جزءًا من المخطط المنفذ. |
| `core.SchoolYear` | `SchoolYearId`, `SchoolId`, `Code`, `Name`, `StartDate`, `EndDate`, `Status`, `CreatedAtUtc`, `RowVersion` | `UQ(SchoolId,Code)`؛ `StartDate <= EndDate`؛ فحص عدم تداخل السنوات/الفعاليات عند الاعتماد. |
| `core.AcademicTerm` | `TermId`, `SchoolId`, `SchoolYearId`, `Code`, `Name`, `SequenceNo`, `StartDate`, `EndDate`, `Status`, `RowVersion` | `UQ(SchoolId,SchoolYearId,SequenceNo)`؛ المدة داخل السنة؛ عدم تداخل الفترات قرار عمل. |
| `people.Person` | `PersonId`, `GivenName`, `MiddleName`, `FamilyName`, `PreferredName`, `DateOfBirth`, `PrimaryEmail`, `PrimaryPhone`, `PreferredCulture`, `CreatedAtUtc`, `RowVersion` | تخزين الحد الأدنى؛ البريد/الهاتف ليسا مفتاحًا عالميًا؛ بيانات حساسة مفصولة/مشفرة حسب السياسة. |
| `security.UserAccount` | `UserId`, `PersonId`, `Username`, `NormalizedUsername`, `CredentialHash`, `CredentialScheme`, `Status`, `FailedSignInCount`, `LockedUntilUtc`, `LastSignInAtUtc`, `CreatedAtUtc`, `RowVersion` | `UQ(Username)` بعد تطبيع موثق؛ لا عمود لكلمة مرور صريحة؛ قفل/تعطيل وحالة موثقة. |
| `security.Role` | `RoleId`, `Code`, `Name`, `IsSystemRole` | قاموس مرجعي؛ لا يسمح بتكرار كود الدور. |
| `security.Permission` | `PermissionId`, `Code`, `Description` | أذونات دقيقة مستقرة برمجيًا. |
| `security.RolePermission` | `RoleId`, `PermissionId` | `PK(RoleId,PermissionId)`. |
| `security.UserRole` | `UserRoleId`, `UserId`, `RoleId`, `OrganizationId`, `SchoolId`, `ValidFrom`, `ValidTo`, `Status`, `GrantedByUserId` | قيد نطاق: دور منصة أو مؤسسة أو مدرسة؛ منع نطاق متناقض؛ التداخل المسموح يحدد بالسياسة. |
| `security.RolePermissionScope` | `UserRoleId`, `PermissionId`, `Effect`, `Reason`, `ValidFrom`, `ValidTo`, `GrantedByUserId` | **منفذ**؛ المفتاح `(UserRoleId,PermissionId,ValidFrom)`، والتأثير `allow/deny` مع السبب والمانح. |
| `security.UserPermissionOverride` — مقترح غير منفذ | `UserRoleId`, `PermissionId`, `Effect`, `ValidFrom/To` | لا يوجد بهذا الاسم؛ الجدول المنفذ المقابل هو `security.RolePermissionScope` وبحقول وقيود مختلفة. |
| `security.SchoolMembership` | `MembershipId`, `SchoolId`, `UserId`, `MemberType`, `Status`, `ValidFrom`, `ValidTo`, `CreatedAtUtc`, `RowVersion` | **منفذ بهذا المخطط**؛ `UQ(SchoolId,UserId,MemberType,ValidFrom)`، وليس في مخطط `people`. |
| `audit.AuditEvent` | `AuditEventId`, `OrganizationId`, `SchoolId`, `ActorUserId`, `ActionCode`, `EntityType`, `EntityId`, `OccurredAtUtc`, `CorrelationId`, `Outcome`, `MetadataJson` | append-only؛ فهارس حسب المدرسة والوقت والفاعل؛ إزالة الأسرار من metadata؛ صلاحية قراءة منفصلة. |

### 4.2 البنية والتسجيل

| الجدول | أهم الأعمدة/المفاتيح | قواعد وقيود رئيسية |
|---|---|---|
| `academic.Stage` | `StageId`, `SchoolId`, `Code`, `Name`, `SortOrder`, `Status`, `RowVersion` | `UQ(SchoolId,Code)`. |
| `academic.GradeLevel` | `GradeLevelId`, `SchoolId`, `StageId`, `Code`, `Name`, `SortOrder`, `Status`, `RowVersion` | `UQ(SchoolId,Code)`؛ المرحلة من المدرسة نفسها. |
| `academic.ClassSection` | `ClassSectionId`, `SchoolId`, `SchoolYearId`, `GradeLevelId`, `Code`, `Name`, `Capacity`, `Status`, `RowVersion` | `UQ(SchoolId,SchoolYearId,Code)`؛ السعة موجبة إن وجدت. |
| `academic.Subject` | `SubjectId`, `SchoolId`, `StageId`, `Code`, `Name`, `Status`, `RowVersion` | `UQ(SchoolId,Code)`؛ علاقة المرحلة اختيارية حسب سياسة المدرسة. |
| `people.StudentProfile` | `StudentId`, `SchoolId`, `PersonId`, `StudentNumber`, `Status`, `CreatedAtUtc`, `RowVersion` | رقم الطالب الداخلي فريد ضمن المدرسة؛ المعرفات الخارجية بجدول ربط منفصل. |
| `people.StudentExternalIdentifier` | `SchoolId`, `SourceSystem`, `ExternalId`, `StudentId`, `CreatedAtUtc` | `PK(SchoolId,SourceSystem,ExternalId)`؛ ربط idempotent للاستيراد. |
| `people.StudentEnrollment` | `EnrollmentId`, `SchoolId`, `StudentId`, `SchoolYearId`, `ClassSectionId`, `StartDate`, `EndDate`, `Status`, `CreatedAtUtc`, `RowVersion` | قيد مركب يضمن أن الصف والشعبة والسنة والمدرسة متسقة؛ منع إسنادين نشطين متداخلين للطالب في المدرسة. |
| `people.EmployeeProfile` | `EmployeeId`, `SchoolId`, `PersonId`, `EmployeeNumber`, `EmploymentStatus`, `HireDate`, `TerminationDate`, `CreatedAtUtc`, `RowVersion` | رقم موظف فريد ضمن المدرسة؛ الملف الوظيفي محدود الوصول. |
| `people.GuardianProfile` | `GuardianId`, `PersonId`, `CreatedAtUtc` | لا يكرر بيانات الشخص. |
| `people.StudentGuardian` | `StudentGuardianId`, `SchoolId`, `StudentId`, `GuardianId`, `RelationshipCode`, `IsPrimaryContact`, `CanViewAttendance`, `CanViewGrades`, `CanViewFinance`, `ValidFrom`, `ValidTo`, `Status` | `PK(SchoolId,StudentId,GuardianId,ValidFrom)` أو مفتاح بديل مع unique filtered active policy؛ التفويض لكل وظيفة وليس checkbox عام. |
| `academic.TeachingAssignment` | `TeachingAssignmentId`, `SchoolId`, `SchoolYearId`, `TermId`, `EmployeeId`, `SubjectId`, `ClassSectionId`, `Status`, `CreatedAtUtc`, `RowVersion` | قيود مركبة تثبت المدرسة والسنة؛ فهرس `SchoolId,EmployeeId,SchoolYearId,TermId`. |
| `academic.Room` | `RoomId`, `SchoolId`, `BuildingId`, `Code`, `Name`, `Capacity`, `Status` | `UQ(SchoolId,Code)`؛ طاقة موجبة. |
| `academic.Building` | `BuildingId`, `SchoolId`, `Code`, `Name`, `Status` | **منفذ**؛ `UQ(SchoolId,Code)` ومفتاح نطاق `(SchoolId,BuildingId)`. |
| `academic.PeriodDefinition` | `PeriodId`, `SchoolId`, `Code`, `Name`, `SequenceNo`, `StartTime`, `EndTime`, `Status` | `UQ(SchoolId,Code)` و`StartTime < EndTime`. |
| `academic.TimetableLesson` | `TimetableLessonId`, `SchoolId`, `SchoolYearId`, `TermId`, `TeachingAssignmentId`, `DayOfWeek`, `PeriodId`, `RoomId`, `EffectiveFrom`, `EffectiveTo`, `Status` | منع تعارض معلم/شعبة/غرفة للفترة نفسها باستخدام تحقق transactional أو تمثيل زمني مناسب. |

### 4.3 الحضور والخطط والواجبات والعلامات

| الجدول | أهم الأعمدة/المفاتيح | قواعد وقيود رئيسية |
|---|---|---|
| `attendance.AttendanceSession` | `AttendanceSessionId`, `SchoolId`, `SessionDate`, `SessionType`, `ClassSectionId`, `PeriodId`, `TakenByUserId`, `Status`, `SubmittedAtUtc`, `CreatedAtUtc`, `RowVersion` | `UQ(SchoolId,Date,PeriodId,ClassSectionId,SessionType)` مع معالجة `NULL` صريحة؛ لا يوجد سجل بلا نطاق. |
| `attendance.StudentAttendance` | `AttendanceSessionId`, `SchoolId`, `EnrollmentId`, `StatusCode`, `Reason`, `Source`, `RecordedAtUtc`, `RecordedByUserId` | `PK(SessionId,EnrollmentId)`؛ قاموس حالات؛ يحتفظ بتصحيح لاحق في audit/history. |
| `attendance.EmployeeAttendance` | `EmployeeAttendanceId`, `SchoolId`, `EmployeeId`, `WorkDate`, `ShiftCode`, `StatusCode`, `ClockInAtUtc`, `ClockOutAtUtc`, `Source`, `RecordedByUserId`, `RowVersion` | قيد يومي/وردية حسب تعريف الدوام؛ ساعات العمل تحتاج سياسة HR. |
| `attendance.LeaveRequest` | `LeaveRequestId`, `SchoolId`, `EmployeeId`, `LeaveTypeCode`, `StartDate`, `EndDate`, `Reason`, `AttachmentFileObjectId`, `Status`, `SubmittedAtUtc`, `RowVersion` | `StartDate <= EndDate`؛ حالات انتقال محددة؛ لا يسمح للمستخدم بإقرار طلبه إن كانت السياسة تمنع ذلك. |
| `attendance.LeaveDecision` | `LeaveDecisionId`, `SchoolId`, `LeaveRequestId`, `ActorUserId`, `Decision`, `Note`, `OccurredAtUtc` | سجل قرارات append-only. |
| `attendance.CoverAssignment` | `CoverAssignmentId`, `SchoolId`, `LeaveRequestId`, `TimetableLessonId`, `SubstituteEmployeeId`, `CoverDate`, `Status`, `Reason`, `AssignedByUserId`, `CreatedAtUtc` | منع تغطيتين نشطتين للحصة؛ التحقق من الغياب وتعارض البديل داخل transaction. |
| `learning.Plan` | `PlanId`, `SchoolId`, `TeachingAssignmentId`, `PlanType`, `Title`, `Status`, `CurrentVersionNo`, `CreatedAtUtc`, `RowVersion` | JSON فقط لحقول نموذج متغيرة؛ الحقول اللازمة للبحث/التقارير عمودية؛ الإصدارات محفوظة منفصلة. |
| `learning.PlanVersion` | `PlanVersionId`, `SchoolId`, `PlanId`, `VersionNo`, `PayloadJson`, `ContentHash`, `CreatedByUserId`, `CreatedAtUtc` | `UQ(PlanId,VersionNo)`؛ نسخة المراجعة غير قابلة للاستبدال. |
| `learning.PlanReview` | `PlanReviewId`, `SchoolId`, `PlanVersionId`, `ReviewerUserId`, `Decision`, `Comments`, `ReviewedAtUtc` | يمكن تعدد جولات المراجعة؛ كل قرار حدث تاريخي. |
| `learning.Assignment` | `AssignmentId`, `SchoolId`, `TeachingAssignmentId`, `Title`, `Instructions`, `DueAtLocal`, `MaximumScore`, `Status`, `CreatedByUserId`, `CreatedAtUtc`, `RowVersion` | `MaxScore > 0`؛ النطاق عبر teaching assignment أو targets واضحة. |
| `learning.AssignmentTarget` — مقترح غير منفذ | `AssignmentId FK`, `EnrollmentId/ClassSectionId FK`, `TargetType` | لا يوجد في DDL الحالي؛ الواجب المنفذ مرتبط بـ `TeachingAssignmentId`، فلا تفترض استهدافًا مرنًا منفصلًا. |
| `learning.AssignmentFile` | `AssignmentId`, `SchoolId`, `FileObjectId`, `SortOrder` | **منفذ**؛ المفتاح `(AssignmentId,FileObjectId)` وروابط الملفات مقيدة بنطاق المدرسة. |
| `learning.Submission` | `SubmissionId`, `SchoolId`, `AssignmentId`, `EnrollmentId`, `CurrentRevisionNo`, `Status`, `CreatedAtUtc`, `RowVersion` | `UQ(AssignmentId,EnrollmentId)` إن كانت محاولة واحدة، وإلا نموذج submissions متعددة يحتاج اعتمادًا. |
| `learning.SubmissionRevision` | `SubmissionRevisionId`, `SchoolId`, `SubmissionId`, `RevisionNo`, `TextAnswer`, `AttachmentFileObjectId`, `SubmittedAtUtc`, `Score`, `Feedback`, `ReviewedByUserId`, `ReviewedAtUtc`, `CreatedAtUtc` | `UQ(SubmissionId,RevisionNo)`؛ الدرجة بين صفر والحد الأعلى؛ الإعادة نسخة جديدة. |
| `assessment.GradingPolicy` | `GradingPolicyId`, `SchoolId`, `SchoolYearId`, `TermId`, `StageId`, `GradeLevelId`, `SubjectId`, `Code`, `VersionNo`, `AssessmentMode`, `RoundingRule`, `Status`, `EffectiveFrom`, `EffectiveTo`, `CreatedByUserId`, `CreatedAtUtc`, `RowVersion` | نسخة معتمدة؛ منع أكثر من سياسة فعالة متعارضة لنطاق واحد؛ حفظ snapshot وقت إنشاء الدفتر. |
| `assessment.GradingComponent` | `GradingComponentId`, `SchoolId`, `GradingPolicyId`, `Code`, `Name`, `MaximumScore`, `WeightPercent`, `SortOrder`, `IsRequired` | `UQ(PolicyId,Code)`؛ مجموع الأوزان = 100 يتحقق قبل الاعتماد لا CHECK تجميعي فقط. |
| `assessment.Gradebook` | `GradebookId`, `SchoolId`, `TeachingAssignmentId`, `GradingPolicyId`, `Status`, `Revision`, `LockedAtUtc`, `CreatedByUserId`, `CreatedAtUtc`, `RowVersion` | قيد فريد للنطاق؛ `RowVersion` لتعارض تحديثات متزامنة. |
| `assessment.GradeItem` | `GradeItemId`, `SchoolId`, `GradebookId`, `GradingComponentId`, `EnrollmentId`, `Score`, `DescriptiveLevel`, `Feedback`, `UpdatedByUserId`, `UpdatedAtUtc`, `RowVersion` | `UQ(GradebookId,ComponentId,EnrollmentId)`؛ score ضمن maximum؛ نمط وصفي/رقمي متوافق مع policy. |
| `assessment.GradebookWorkflowEvent` | `WorkflowEventId`, `SchoolId`, `GradebookId`, `ActorUserId`, `FromStatus`, `ToStatus`, `Note`, `Revision`, `OccurredAtUtc` | append-only؛ انتقالات مسموحة من خدمة domain داخل transaction. |
| `assessment.GradePublication` | `GradePublicationId`, `SchoolId`, `GradebookId`, `VersionNo`, `SnapshotHash`, `PublishedByUserId`, `PublishedAtUtc`, `RevokedAtUtc`, `RevocationReason` | `UQ(GradebookId,VersionNo)`؛ snapshot غير قابل للتحديث. |
| `assessment.PublishedGrade` | `SchoolId`, `GradePublicationId`, `EnrollmentId`, `Score`, `MaximumScore`, `DescriptiveResult`, `DetailsJson` | `PK(PublicationId,EnrollmentId)`؛ السحب/الإعادة إصدار جديد وحدث إبطال. |
| `assessment.ReopenRequest` | `ReopenRequestId`, `SchoolId`, `GradebookId`, `RequestedByUserId`, `Reason`, `Status`, `DecidedByUserId`, `DecisionNote`, `RequestedAtUtc`, `DecidedAtUtc` | طلب فتح محدد السبب، القرار لا يمحو لقطة النشر السابقة. |
| `assessment.Certificate` | `CertificateId`, `SchoolId`, `GradePublicationId`, `EnrollmentId`, `Serial`, `VerificationTokenHash`, `IssuedAtUtc`, `RevokedAtUtc`, `RevocationReason` | `UQ(Serial)`؛ token عشوائي طويل، يخزن hash، ويمكن إبطال المستند. |

### 4.4 التواصل والأسرة والمالية والنقل والإدارات

| الجدول | أهم الأعمدة/المفاتيح | قواعد وقيود رئيسية |
|---|---|---|
| `learning.Circular` | `CircularId`, `SchoolId`, `Title`, `Body`, `VersionNo`, `Status`, `CreatedByUserId`, `PublishedAtUtc`, `ExpiresOn`, `CreatedAtUtc`, `RowVersion` | نشر لا يعدل محتوى النسخة المنشورة؛ تعديل جوهري ينشئ إصدارًا. |
| `learning.CircularAudience` | `CircularAudienceId`, `SchoolId`, `CircularId`, `AudienceType`, `GradeLevelId`, `ClassSectionId` | target type محدد؛ لا جمهور شامل غير مصرح به. |
| `learning.CircularAcknowledgement` | `SchoolId`, `CircularId`, `UserId`, `AcknowledgedAtUtc` | `PK(CircularId,UserId)`؛ القراءة ضمن audience المفوض. |
| `learning.MessageThread` — مقترح غير منفذ | `ThreadId PK`, `SchoolId`, `Subject`, `CreatedAtUtc`, `Status` | لا يوجد في DDL الحالي. |
| `learning.ThreadParticipant` — مقترح غير منفذ | `ThreadId`, `UserId`, `ParticipantRole`, `JoinedAtUtc`, `LeftAtUtc` | لا يوجد في DDL الحالي. |
| `learning.Message` — مقترح غير منفذ | `MessageId PK`, `ThreadId`, `SenderUserId`, `Body`, `SentAtUtc`, `EditedAtUtc` | لا يوجد في DDL الحالي. |
| `core.FileObject` | `FileObjectId`, `SchoolId`, `StorageKey`, `OriginalName`, `ContentType`, `SizeBytes`, `Sha256`, `Classification`, `UploadedByUserId`, `CreatedAtUtc`, `Status` | الملف نفسه خارج SQL؛ تحقق نوع/حجم ومكافحة برمجيات ضارة في الخدمة؛ لا مسارات عامة. |
| `finance.StudentFeeAccount` | `StudentFeeAccountId`, `SchoolId`, `StudentId`, `SchoolYearId`, `CurrencyCode`, `Status`, `CreatedAtUtc`, `RowVersion` | **منفذ بهذا المخطط**؛ `UQ(SchoolId,StudentId,SchoolYearId)`، وروابط الطالب والسنة ضمن المدرسة. |
| `finance.FeeItem` | `FeeItemId`, `SchoolId`, `Code`, `Name`, `Description`, `Status` | كتالوج بنود مؤرخ؛ يحدد القانون الضريبي خارج التخمين. |
| `finance.Charge` | `ChargeId`, `SchoolId`, `StudentFeeAccountId`, `FeeItemId`, `Amount`, `CurrencyCode`, `DueDate`, `Description`, `Status`, `CreatedByUserId`, `CreatedAtUtc`, `RowVersion` | `Amount >= 0`; دقة decimal ثابتة؛ قيد العملة؛ الخصم سطر مستقل وسبب. |
| `finance.ChargeAdjustment` | `ChargeAdjustmentId`, `SchoolId`, `ChargeId`, `AdjustmentType`, `Amount`, `Reason`, `ApprovedByUserId`, `CreatedAtUtc` | **منفذ**؛ نوع التعديل مقيد، والمبلغ موجب. |
| `finance.Installment` | `InstallmentId`, `SchoolId`, `ChargeId`, `SequenceNo`, `DueDate`, `Amount`, `Status` | `UQ(ChargeId,SequenceNo)`؛ مجموع أقساط الشحنة يساويها عند اعتماد الجدول. |
| `finance.PaymentAttempt` | `PaymentAttemptId`, `SchoolId`, `InstallmentId`, `ProviderCode`, `IdempotencyKey`, `Amount`, `CurrencyCode`, `Status`, `ProviderReference`, `CreatedAtUtc`, `CompletedAtUtc`, `RowVersion` | `UQ(Provider,IdempotencyKey)`؛ لا تخزن PAN/CVV؛ سجل callback والتحقق من التوقيع في backend. |
| `finance.Payment` | `PaymentId`, `SchoolId`, `PaymentAttemptId`, `Amount`, `CurrencyCode`, `ProviderReference`, `SettledAtUtc`, `Status` | التسوية غير قابلة للتكرار؛ الاسترداد/الإلغاء حركة مستقلة عكسية. |
| `finance.PaymentReversal` | `PaymentReversalId`, `SchoolId`, `PaymentId`, `Amount`, `Reason`, `ExternalReference`, `ApprovedByUserId`, `ReversedAtUtc` | **منفذ**؛ حركة عكس مستقلة مرتبطة بالدفعة وبموافِق. |
| `finance.Receipt` | `ReceiptId`, `SchoolId`, `PaymentId`, `Serial`, `VerificationTokenHash`, `IssuedAtUtc`, `VoidedAtUtc`, `VoidReason` | ترقيم فريد ضمن المؤسسة؛ QR مرجع تحقق لا يحمل بيانات شخصية. |
| `transport.Vehicle` | `VehicleId`, `SchoolId`, `RegistrationNo`, `Capacity`, `Status` | `UQ(SchoolId,RegistrationNo)`؛ سعة موجبة. |
| `transport.Route` | `RouteId`, `SchoolId`, `Code`, `Name`, `Status` | `UQ(SchoolId,Code)`. |
| `transport.RouteStop` | `RouteStopId`, `SchoolId`, `RouteId`, `SequenceNo`, `Name`, `Latitude`, `Longitude`, `PlannedArrival` | ترتيب فريد؛ تخزين الإحداثيات بحسب سياسة موافقة واحتفاظ. |
| `transport.RouteRun` | `RouteRunId`, `SchoolId`, `RouteId`, `VehicleId`, `DriverEmployeeId`, `RunDate`, `Direction`, `Status`, `StartedAtUtc`, `CompletedAtUtc` | تحقق السعة والمناوبة وحالة السائق والمركبة. |
| `transport.TransportEnrollment` | `TransportEnrollmentId`, `SchoolId`, `StudentEnrollmentId`, `RouteId`, `PickupRouteStopId`, `DropoffRouteStopId`, `ValidFrom`, `ValidTo`, `Status` | يجب أن تكون المحطات تابعة للمسار والطالب مسجلًا في المدرسة. |
| `transport.RideNotice` | `RideNoticeId`, `SchoolId`, `TransportEnrollmentId`, `NoticeDate`, `Direction`, `Reason`, `Status`, `CreatedByUserId`, `CreatedAtUtc`, `CancelledAtUtc` | حالة واحدة فعالة بحسب الطفل/التاريخ/الاتجاه؛ لا تعديل بعد إقفال الرحلة. |
| `hr.EmploymentContract` | `EmploymentContractId`, `SchoolId`, `EmployeeId`, `ContractNumber`, `ContractType`, `StartDate`, `EndDate`, `Status`, `DocumentFileObjectId`, `RowVersion` | وصول HR مقيد؛ تاريخ السريان متسق؛ المرفق مرجعي. |
| `hr.PayrollRun` | `PayrollRunId`, `SchoolId`, `PeriodStart`, `PeriodEnd`, `RunNo`, `CurrencyCode`, `Status`, `ApprovedByUserId`, `ApprovedAtUtc`, `CreatedAtUtc`, `RowVersion` | فترة فريدة لكل إصدار رواتب؛ بعد الاعتماد لا تعديل صامت. |
| `hr.PayrollRunLine` | `PayrollRunLineId`, `SchoolId`, `PayrollRunId`, `EmployeeId`, `GrossAmount`, `DeductionAmount`, `NetAmount`, `CurrencyCode`, `BreakdownJson` | `Net=Gross-Deductions` يتحقق داخل المعاملة/قيد؛ لا كشف رواتب خارج النطاق المصرح. |
| `admissions.Application` | `ApplicationId`, `SchoolId`, `ApplicationNumber`, `ApplicantPersonId`, `SchoolYearId`, `DesiredGradeLevelId`, `Status`, `SubmittedAtUtc`, `RowVersion` | رقم طلب فريد؛ حالات الانتقال وسجل قرار منفصل. |
| `admissions.ApplicationDecision` | `ApplicationDecisionId`, `SchoolId`, `ApplicationId`, `ActorUserId`, `Decision`, `Reason`, `OccurredAtUtc` | append-only؛ عند القبول ينشأ تسجيل طالب بمرجع الطلب في transaction. |
| `health.ClinicEncounter` | `ClinicEncounterId`, `SchoolId`, `StudentId`, `ClinicianUserId`, `OccurredAtUtc`, `Symptoms`, `Assessment`, `ActionTaken`, `RestrictedFlag`, `CreatedAtUtc` | صلاحيات منفصلة وتشفير/تدقيق وصول؛ لا يقرأه كل إداري أو ولي أمر تلقائيًا. |
| `operations.Incident` | `IncidentId`, `SchoolId`, `OccurredAtUtc`, `CategoryCode`, `Severity`, `Summary`, `FollowUp`, `Confidentiality`, `Status`, `ReportedByUserId`, `CreatedAtUtc`, `RowVersion` | سجل الأطراف وعلاقاتهم في `IncidentParty`؛ حقل موجز محدود وحماية أعلى. |
| `operations.IncidentParty` | `IncidentId`, `SchoolId`, `PersonId`, `PartyRole`, `Notes` | **منفذ**؛ المفتاح `(SchoolId,IncidentId,PersonId,PartyRole)`، وقيم الدور مقيدة. |
| `learning.Resource` | `ResourceId`, `SchoolId`, `SubjectId`, `Title`, `Description`, `ResourceType`, `Visibility`, `Status`, `CreatedByUserId`, `PublishedAtUtc`, `CreatedAtUtc` | visibility target منفصل؛ المرفقات في `FileObject`. |
| `learning.ResourceFile` | `SchoolId`, `ResourceId`, `FileObjectId`, `SortOrder` | **منفذ**؛ مفتاح مركب وروابط الموارد والملفات مقيدة بالمدرسة. |
| `operations.ImportJob` | `ImportJobId`, `SchoolId`, `SourceSystem`, `EntityType`, `FileName`, `FileHash`, `Status`, `TotalRows`, `ImportedRows`, `RejectedRows`, `CreatedByUserId`, `CreatedAtUtc`, `CompletedAtUtc`, `RowVersion` | `UQ(SchoolId,SourceSystem,FileHash,EntityType)` حسب سياسة إعادة المعالجة. |
| `operations.ImportRowError` | `ImportRowErrorId`, `SchoolId`, `ImportJobId`, `RowNumber`, `FieldName`, `ErrorCode`, `SafeMessage`, `RawValueHash` | لا تحفظ بيانات شخصية خام في رسائل الخطأ؛ فهرس على الوظيفة والصف. |

### 4.5 نتيجة المطابقة مع DDL

قارنت أسماء الجداول والأعمدة في القاموس مع تعريفات `CREATE TABLE` في ملفات الترحيل الخمسة. النتيجة الحالية: **81/81 جدولًا و100% من أسماء الأعمدة المدرجة في القاموس مطابقة لتعريفات SQL**. عُدّل عمود «الأعمدة» ليعرض أسماء الأعمدة الفعلية كما هي في DDL؛ ويمكن الرجوع إلى ملفات `database/migrations/` لمعرفة النوع والمفتاح والقيد الدقيق.

أُعد جرد تفصيلي للمفاتيح الأساسية والخارجية والقيود والفهارس في `DATABASE-DDL-IMPLEMENTATION-INVENTORY-AR.md`، ومقارنة ساكنة أولية لنطاق المدرسة. يبقى تدقيق مخطط ERD المرئي وتفسير قواعد العمل مقابل كل قيد، ثم التحقق من حزمة التثبيت الكاملة على قاعدة تحقق فارغة.
## 5. العلاقات المركبة المطلوبة لعزل المدرسة

FK عادي إلى `ClassSectionId` لا يمنع وحده ربط طالب من مدرسة بشعبة مدرسة أخرى. لذا يجب إضافة مفاتيح فريدة مركبة للمراجع (`UNIQUE(SchoolId,EntityId)`) ثم ربط الأبناء بـ `(SchoolId,EntityId)`، أو استخدام نموذج tenant/schema مناسب. أمثلة:

- `(SchoolId,SchoolYearId)` في السنة.
- `(SchoolId,ClassSectionId)` في الشعبة.
- `(SchoolId,StudentId)` في الطالب/التسجيل.
- `(SchoolId,EmployeeId)` و`(SchoolId,SubjectId)` في إسناد التدريس.
- يمر `SchoolId` عبر الجداول التشغيلية حتى يضمن FK المركب عدم الخلط، حتى لو أدى ذلك إلى أعمدة FK مكررة.

هذه القيود مكملة لصلاحيات API وRLS إن استعملت؛ لا تحل محل التفويض في الخادم.

## 6. سياسات الأنواع والقيود ومراجعتها مقابل DDL الحالي

- مفاتيح: `uniqueidentifier` مع `NEWSEQUENTIALID()` أو GUID يصدره التطبيق؛ يقرر بعد مقارنة نموذج الوصول/الفهرسة.
- أسماء عربية: `nvarchar(n)`، لا `varchar`؛ نصوص الشرح الطويلة `nvarchar(max)` بعد حد مناسب في الخدمة.
- مبالغ: `decimal(19,4)` مبدئيًا مع `char(3)` للعملة؛ يجب اعتماد scale المالي. علامات التقييم `decimal(9,4)` أو integer حسب النظام.
- الوقت: `date`, `time(0/2)`, `datetime2(3)`؛ حفظ UTC موثق، لا `GETDATE()` ضمن منطق UTC.
- الحالة: مرجع/كود مقيد أو `CHECK` للقائمة الصغيرة المستقرة؛ لا أرقام حالة سحرية.
- التفاؤل بالتزامن: `rowversion` على جداول التحرير الحساسة.
- الفهارس: تبدأ بمفاتيح FK والاستعلامات المثبتة؛ لا إضافة فهرس لكل عمود. تضمين الأعمدة بعد مراجعة الاستعلام والخطة.
- FKs: `NO ACTION` افتراضيًا للبيانات التاريخية؛ أرشفة مفسرة بدل hard delete.
- قيود التداخل والفترات ومجموع الأوزان لا تحل غالبًا بـ`CHECK` صف واحد؛ تنفذ بخدمة نطاق/إجراء transaction وقفل مناسب مع اختبار منافسة.

## 7. قرارات لازم تُحسم قبل اعتماد التصميم النهائي

1. إصدار SQL Server وبيئة التشغيل (محلي/مدرسة/سحابة) وCollation المناسب للعربية والبحث.
2. هل تسليم 5 نوفمبر يتطلب كامل المجالات في ملف تنفيذي، أم ERD + DDL كامل مع تنفيذ مرحلي؟
3. أنواع المدارس/المراحل والصفوف الفعلية، التقويم، وسياسة رقم الطالب/الموظف.
4. سياسة العلامات والأوزان والتقريب لكل مرحلة/مبحث/فصل؛ لا تملأ بيانات افتراضية من الواجهة.
5. عملة المدرسة ودقة المبالغ، دورة خصم الأشقاء والمنح، وسياسة الإلغاء/الاسترداد.
6. صلاحيات ولي الأمر القانونية، وسياسة حفظ السجلات وتصديرها بعد انتقال الطالب.
7. تضمين أو استبعاد العيادة والرواتب والمدفوعات الإلكترونية من نطاق المشروع النهائي؛ تبقى معزولة حتى ورود توجيه.
8. منطقة الزمن الرسمية لكل مدرسة وسياسة عطلات الأسبوع.

## 8. بوابات مراجعة التصميم

- **Gate A — المطابقة:** كل وظيفة قابلة للحفظ في الواجهات لها جدول/مصدر بيانات أو قرار استبعاد موثق.
- **Gate B — العزل:** مراجعة FKs المركبة وتجارب تمنع خلط مدارس/طلاب/أولياء أمور.
- **Gate C — التاريخية:** اختبار نشر العلامات والقفل وإعادة الفتح والدفعات/الاستردادات والتدقيق دون فقد تاريخ.
- **Gate D — السلامة:** تشغيل DDL من قاعدة فارغة، فحص قيود وفهارس وخطط الاستعلام الرئيسية، واختبارات تزامن للتعارضات.
- **Gate E — حماية البيانات:** مراجعة حقول الصحة والمال والهوية والمرفقات، الأدوار، التشفير، الاحتفاظ، والتصدير.

## 9. الخطوة التالية

مطابقة هذا ERD والقاموس مع ملفات الترحيل المنفذة واحدًا واحدًا، وتسجيل عناصر النطاق غير الممثلة، ثم تجربة `INSTALL-AWN.sql` على قاعدة تحقق فارغة. ملفات الترحيل الحالية هي المصدر المنفذ: `001_core_identity.sql` إلى `005_seed_reference_data.sql`. لا تُعد تسمية أو تقسيم الترحيلات في هذه الوثيقة ما لم تتغير ملفات SQL نفسها.




## تحديث قواعد العمل — الترحيل 006

لم تتغير أسماء الأعمدة أو الجداول. أضيف ربط عملة الرسم بعملة حساب الرسوم عبر FK مركب، وفهرس فريد مفلتر يمنع أكثر من تسجيل active للطالب والمدرسة والسنة، وأربعة مشغلات للتحقق من حدود الفصل والسنة ومجموع أوزان سياسات weighted المعتمدة. يمكن الاحتفاظ بالتسجيلات المنتهية والانتقالات. المسودات تسمح ببناء الأوزان تدريجيًا؛ الاعتماد يتطلب مجموع 100. راجع ملحق DATABASE-DDL-IMPLEMENTATION-INVENTORY-AR.md للتعريفات المسماة.
