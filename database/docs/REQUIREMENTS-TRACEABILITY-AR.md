# مطابقة متطلبات تسليم SQL — إصدار 022

تاريخ الاعتماد: 31 أكتوبر 2026. الحالات أدناه تمثل نطاق SQL وعقد المرحلة التالية؛ لا تعني اكتمال API أو التكاملات. المرجع الوصف الأصلي وتعليمات المستخدم اللاحقة. لا تحسب نسبة إنجاز من عدد الصفوف أو الجداول.

| المعرف | المتطلب | تمثيل SQL المسلم | القاعدة وحدود المسؤولية |
|---|---|---|---|
| R01 | المؤسسات والفروع | Organization, School, SchoolMembership | نطاق المدرسة بالعلاقات؛ فلترة القراءة في API |
| R02 | البرامج والمراحل والصفوف | CurriculumProgram, ProgramGrade, Stage, GradeLevel, ClassSection | برامج مرنة |
| R03 | السنوات والفصول | SchoolYear, AcademicTerm | حدود الفصل والقيد |
| R04 | الحسابات والصلاحيات | UserAccount, Role, Permission, UserRole, RolePermissionScope | مصادقة وربط الهوية في API |
| R05 | الأسر والتفويض | StudentGuardian, GuardianProfile | إثبات هوية ولي الأمر في API |
| R06 | التسجيل والانتقال | StudentEnrollment | تسجيل نشط وحيد وسريان داخل السنة |
| R07 | الجدول والغرف | TimetableLesson, PeriodDefinition, Room | تعارض الوقت والمعلم والشعبة والغرفة |
| R08 | الحضور | AttendanceSession, StudentAttendance, EmployeeAttendance | عضوية الشعبة والتاريخ وفرادة الجلسة |
| R09 | الإجازات | LeaveRequest, LeaveDecision, LeaveEntitlement, LeaveUsage | الاستحقاق والاستهلاك؛ حساب أيام العمل في الخدمة |
| R10 | التغطية | CoverAssignment | غياب معتمد ومعلم أصلي وبديل متاح |
| R11 | الخطط | Plan, PlanVersion, PlanReview | اعتماد وإصدارات؛ التدفق في API |
| R12 | الإشراف | Rubric, RubricCriterion, SupervisoryVisit, VisitRating | تجميد وتصحيح بإصدار مرتبط |
| R13 | الواجبات | Assignment, Submission, SubmissionRevision, SubmissionRevisionFile | نطاق الطالب وحدود العلامة وتعدد المرفقات |
| R14 | الاختبارات وBloom | Question, QuestionOption, Exam, ExamQuestion, ExamAttempt, ExamResponse | تصنيف 1–6 وتاريخية المنشور؛ التنفيذ الإلكتروني في API |
| R15 | سياسة التقييم | GradingPolicy, GradingComponent | مرونة المراحل؛ لا توزيع رسمي مفترض |
| R16 | الدفتر | Gradebook, GradeItem, GradebookWorkflowEvent | سياسة وشعبة وحدود وصلاحية وانتقالات |
| R17 | النشر وإعادة الفتح | GradePublication, PublishedGrade, ReopenRequest | لقطات وإصدارات وموافقة مستقلة |
| R18 | الشهادات | Certificate | بصمة رمز فريدة؛ الإصدار والتحقق في API |
| R19 | الرسوم والخصومات | Charge, ChargeAdjustment, Installment | صافي وجدولة؛ حساب أهلية الإخوة في الخدمة |
| R20 | الدفع والاسترداد | PaymentAttempt, Payment, PaymentReversal, Receipt | أوامر ذرية وتكرار الطلب؛ لا بنك فعلي |
| R21 | حجب المالية عن الطالب | RolePermission | لا منحة مالية للطالب؛ اختبار HTTP في المرحلة القادمة |
| R22 | الرحلات | Route, TransportEnrollment, RouteRun, StudentRide, RunChaperone, RideNotice | المسار والتاريخ؛ GPS خارجي |
| R23 | الأسطول | VehicleMaintenance, VehicleDocument | صيانة ووثائق مرتبطة |
| R24 | المواعيد | OfficeHourSlot, Appointment | التعارض وفرادة الحجز وعلاقة ولي الأمر |
| R25 | التواصل | CircularAudience, Conversation, ConversationMember, Message, Notification | جمهور محدد؛ الإرسال الخارجي في الخدمة |
| R26 | السلوك | Incident, BehaviorCategory, BehaviorEntry | تصنيف ونقاط وعكس مرتبط |
| R27 | الموارد والرواتب | EmploymentContract, SalaryComponent, EmployeeSalaryComponent, PayrollRun | اعتماد وصرف إداري وتجميد |
| R28 | القبول والاستقبال | Application, ApplicationDecision, VisitorLog | تتبع القبول وزمن الزيارة |
| R29 | الصحة | ClinicEncounter, StudentMedicalProfile | تصنيف طبي؛ الوصول والاحتفاظ في الخدمة |
| R30 | المكتبة | Resource, ResourceFile | مراجع جمهور المدرسة/المرحلة/الصف/الشعبة/الإسناد |
| R31 | التراخيص | LicensePlan, OrganizationLicense | سعة وفحص زمني عند الطلب حسب العقد |
| R32 | الاستيراد والتصدير | ImportJob, ImportRowError, StudentExternalIdentifier, ExportJob | لا ادعاء امتثال رسمي لصيغة غير مقدمة |
| R33 | التدقيق | AuditEvent وأحداث المسارات | غير قابل للتعديل؛ أحداث الأوامر المثبتة |
| R34 | استعادة الحساب | UserAccount وCredentialScheme | رموز/مزود استعادة ضمن خدمة الهوية في المرحلة القادمة |
| R35 | التشغيل والنسخ | SchemaMigration, migrations 001–022 | تثبيت وترقية ذرية ونسخ واستعادة وبصمات |
| R36 | ربط الواجهة | عقد SQL-BACKEND-CONTRACT-AR.md | خارج تسليم SQL؛ مرحلة backend 9/12 |

الأدلة: 80 حالة على تثبيت نظيف واستعادة فعلية، اختبارات تزامن الترخيص والدفع والاسترداد والحجز، واختبارات فشل الترحيل وخط الأساس. هذه عينة قبول مدروسة وليست برهانًا على كل حالات النظام أو كل الأحمال. تقرير QA النهائي يحدد البيئة والنتائج.
