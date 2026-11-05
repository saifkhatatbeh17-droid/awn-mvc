# جرد التنفيذ الفعلي للقيود والعلاقات — عون

هذا الملف يُستخرج من ملفات الترحيل الحالية، وهو جرد ساكن لأسماء القيود وحقولها. تمت مطابقة أعداد الجداول والأعمدة لكل مخطط، وأعداد المفاتيح والقيود والفهارس مع كتالوج `Awn` الحي عبر SSMS؛ نتائج الفحص في `database/README-AR.md`.

## الملخص

- الجداول: **81**؛ المفاتيح الأساسية: **81**؛ المفاتيح الخارجية: **164**.
- قيود UNIQUE: **96**؛ قيود CHECK: **144**؛ قيود DEFAULT المسماة: **188**؛ فهارس منشأة صراحةً: **31**.
- الأعداد لا تشمل فهارس SQL Server الضمنية التي تنشأ من `PRIMARY KEY` و`UNIQUE`، كما أن قيد CHECK ذي تعبير متعدد الأسطر يُحصى بالاسم فقط.
- لكل جدول مفتاح أساسي واحد ظاهر في DDL (**81/81**). فُحصت علاقات الجداول ذات `SchoolId`: لم يظهر FK مباشر بين جدولين مدرسيين يُسقط `SchoolId` من الطرفين. يوجد استثناء بنيوي واحد مقصود في القراءة: `security.RolePermissionScope` يرتبط بـ`security.UserRole` عبر `UserRoleId` ويأخذ النطاق من الدور المرتبط.
- هذا استنتاج ساكن من نص الترحيلات؛ لا يغني عن مراجعة قواعد التفويض في التطبيق أو اختبار بيانات متعددة المدارس.

## تفاصيل كل جدول

### `core.Organization`

المصدر: `001_core_identity.sql`

- **المفتاح الأساسي:** PK_Organization (OrganizationId)
- **المفاتيح الخارجية:** —
- **القيود الفريدة:** UQ_Organization_Code (Code)
- **قيود CHECK:** CK_Organization_Status, CK_Organization_Country
- **قيود DEFAULT المسماة:** DF_Organization_Id, DF_Organization_Status, DF_Organization_Created
- **الفهارس المنشأة صراحةً:** —

### `core.School`

المصدر: `001_core_identity.sql`

- **المفتاح الأساسي:** PK_School (SchoolId)
- **المفاتيح الخارجية:** FK_School_Organization: (OrganizationId) → core.Organization (OrganizationId)
- **القيود الفريدة:** UQ_School_OrgCode (OrganizationId, Code)<br>UQ_School_OrgId (OrganizationId, SchoolId)
- **قيود CHECK:** CK_School_Status
- **قيود DEFAULT المسماة:** DF_School_Id, DF_School_Culture, DF_School_Status, DF_School_Created
- **الفهارس المنشأة صراحةً:** INDEX IX_School_Organization_Status ON core.School(OrganizationId, Status)

### `core.SchoolYear`

المصدر: `001_core_identity.sql`

- **المفتاح الأساسي:** PK_SchoolYear (SchoolYearId)
- **المفاتيح الخارجية:** FK_SchoolYear_School: (SchoolId) → core.School (SchoolId)
- **القيود الفريدة:** UQ_SchoolYear_SchoolCode (SchoolId, Code)<br>UQ_SchoolYear_SchoolId (SchoolId, SchoolYearId)
- **قيود CHECK:** CK_SchoolYear_Dates, CK_SchoolYear_Status
- **قيود DEFAULT المسماة:** DF_SchoolYear_Id, DF_SchoolYear_Status, DF_SchoolYear_Created
- **الفهارس المنشأة صراحةً:** INDEX IX_SchoolYear_School_Dates ON core.SchoolYear(SchoolId, StartDate, EndDate)

### `core.AcademicTerm`

المصدر: `001_core_identity.sql`

- **المفتاح الأساسي:** PK_AcademicTerm (TermId)
- **المفاتيح الخارجية:** FK_AcademicTerm_Year: (SchoolId, SchoolYearId) → core.SchoolYear (SchoolId, SchoolYearId)
- **القيود الفريدة:** UQ_AcademicTerm_Sequence (SchoolId, SchoolYearId, SequenceNo)<br>UQ_AcademicTerm_Scope (SchoolId, SchoolYearId, TermId)
- **قيود CHECK:** CK_AcademicTerm_Sequence, CK_AcademicTerm_Dates, CK_AcademicTerm_Status
- **قيود DEFAULT المسماة:** DF_AcademicTerm_Id, DF_AcademicTerm_Status
- **الفهارس المنشأة صراحةً:** —

### `people.Person`

المصدر: `001_core_identity.sql`

- **المفتاح الأساسي:** PK_Person (PersonId)
- **المفاتيح الخارجية:** —
- **القيود الفريدة:** —
- **قيود CHECK:** CK_Person_Email, CK_Person_Dob
- **قيود DEFAULT المسماة:** DF_Person_Id, DF_Person_Culture, DF_Person_Created
- **الفهارس المنشأة صراحةً:** —

### `security.UserAccount`

المصدر: `001_core_identity.sql`

- **المفتاح الأساسي:** PK_UserAccount (UserId)
- **المفاتيح الخارجية:** FK_UserAccount_Person: (PersonId) → people.Person (PersonId)
- **القيود الفريدة:** UQ_UserAccount_NormalizedUsername (NormalizedUsername)
- **قيود CHECK:** CK_UserAccount_Status, CK_UserAccount_FailedCount, CK_UserAccount_Credential
- **قيود DEFAULT المسماة:** DF_UserAccount_Id, DF_UserAccount_Status, DF_UserAccount_Failed, DF_UserAccount_Created
- **الفهارس المنشأة صراحةً:** —

### `security.Role`

المصدر: `001_core_identity.sql`

- **المفتاح الأساسي:** PK_Role (RoleId)
- **المفاتيح الخارجية:** —
- **القيود الفريدة:** UQ_Role_Code (Code)
- **قيود CHECK:** —
- **قيود DEFAULT المسماة:** DF_Role_System
- **الفهارس المنشأة صراحةً:** —

### `security.Permission`

المصدر: `001_core_identity.sql`

- **المفتاح الأساسي:** PK_Permission (PermissionId)
- **المفاتيح الخارجية:** —
- **القيود الفريدة:** UQ_Permission_Code (Code)
- **قيود CHECK:** —
- **قيود DEFAULT المسماة:** —
- **الفهارس المنشأة صراحةً:** —

### `security.RolePermission`

المصدر: `001_core_identity.sql`

- **المفتاح الأساسي:** PK_RolePermission (RoleId, PermissionId)
- **المفاتيح الخارجية:** FK_RolePermission_Role: (RoleId) → security.Role (RoleId)<br>FK_RolePermission_Permission: (PermissionId) → security.Permission (PermissionId)
- **القيود الفريدة:** —
- **قيود CHECK:** —
- **قيود DEFAULT المسماة:** —
- **الفهارس المنشأة صراحةً:** —

### `security.SchoolMembership`

المصدر: `001_core_identity.sql`

- **المفتاح الأساسي:** PK_SchoolMembership (MembershipId)
- **المفاتيح الخارجية:** FK_SchoolMembership_School: (SchoolId) → core.School (SchoolId)<br>FK_SchoolMembership_User: (UserId) → security.UserAccount (UserId)
- **القيود الفريدة:** UQ_SchoolMembership_Scope (SchoolId, MembershipId)<br>UQ_SchoolMembership_User (SchoolId, UserId, MemberType, ValidFrom)
- **قيود CHECK:** CK_SchoolMembership_Dates, CK_SchoolMembership_Status
- **قيود DEFAULT المسماة:** DF_SchoolMembership_Id, DF_SchoolMembership_Status, DF_SchoolMembership_From, DF_SchoolMembership_Created
- **الفهارس المنشأة صراحةً:** INDEX IX_Membership_User_Status ON security.SchoolMembership(UserId, Status, SchoolId)

### `security.UserRole`

المصدر: `001_core_identity.sql`

- **المفتاح الأساسي:** PK_UserRole (UserRoleId)
- **المفاتيح الخارجية:** FK_UserRole_User: (UserId) → security.UserAccount (UserId)<br>FK_UserRole_Role: (RoleId) → security.Role (RoleId)<br>FK_UserRole_Organization: (OrganizationId) → core.Organization (OrganizationId)<br>FK_UserRole_School: (OrganizationId, SchoolId) → core.School (OrganizationId, SchoolId)<br>FK_UserRole_GrantedBy: (GrantedByUserId) → security.UserAccount (UserId)
- **القيود الفريدة:** UQ_UserRole_Scope (UserId, RoleId, OrganizationId, SchoolId, ValidFrom)
- **قيود CHECK:** CK_UserRole_Scope, CK_UserRole_Dates, CK_UserRole_Status
- **قيود DEFAULT المسماة:** DF_UserRole_Id, DF_UserRole_From, DF_UserRole_Status
- **الفهارس المنشأة صراحةً:** INDEX IX_UserRole_User_Status_Validity ON security.UserRole(UserId, Status, ValidFrom, ValidTo)

### `security.RolePermissionScope`

المصدر: `001_core_identity.sql`

- **المفتاح الأساسي:** PK_RolePermissionScope (UserRoleId, PermissionId, ValidFrom)
- **المفاتيح الخارجية:** FK_RolePermissionScope_UserRole: (UserRoleId) → security.UserRole (UserRoleId)<br>FK_RolePermissionScope_Permission: (PermissionId) → security.Permission (PermissionId)<br>FK_RolePermissionScope_Grantor: (GrantedByUserId) → security.UserAccount (UserId)
- **القيود الفريدة:** —
- **قيود CHECK:** CK_RolePermissionScope_Effect, CK_RolePermissionScope_Dates
- **قيود DEFAULT المسماة:** —
- **الفهارس المنشأة صراحةً:** —

### `audit.AuditEvent`

المصدر: `001_core_identity.sql`

- **المفتاح الأساسي:** PK_AuditEvent (AuditEventId)
- **المفاتيح الخارجية:** FK_AuditEvent_Organization: (OrganizationId) → core.Organization (OrganizationId)<br>FK_AuditEvent_SchoolScope: (OrganizationId, SchoolId) → core.School (OrganizationId, SchoolId)<br>FK_AuditEvent_Actor: (ActorUserId) → security.UserAccount (UserId)
- **القيود الفريدة:** —
- **قيود CHECK:** CK_AuditEvent_Outcome, CK_AuditEvent_Json
- **قيود DEFAULT المسماة:** DF_AuditEvent_Occurred
- **الفهارس المنشأة صراحةً:** INDEX IX_AuditEvent_School_Time ON audit.AuditEvent(SchoolId, OccurredAtUtc DESC) INCLUDE (ActorUserId, ActionCode, EntityType, Outcome)<br>INDEX IX_AuditEvent_Actor_Time ON audit.AuditEvent(ActorUserId, OccurredAtUtc DESC) WHERE ActorUserId IS NOT NULL

### `academic.Stage`

المصدر: `002_academic_structure.sql`

- **المفتاح الأساسي:** PK_Stage (StageId)
- **المفاتيح الخارجية:** FK_Stage_School: (SchoolId) → core.School (SchoolId)
- **القيود الفريدة:** UQ_Stage_ScopeCode (SchoolId, Code)<br>UQ_Stage_ScopeId (SchoolId, StageId)
- **قيود CHECK:** CK_Stage_Sort, CK_Stage_Status
- **قيود DEFAULT المسماة:** DF_Stage_Id, DF_Stage_Status
- **الفهارس المنشأة صراحةً:** —

### `academic.GradeLevel`

المصدر: `002_academic_structure.sql`

- **المفتاح الأساسي:** PK_GradeLevel (GradeLevelId)
- **المفاتيح الخارجية:** FK_GradeLevel_Stage: (SchoolId, StageId) → academic.Stage (SchoolId, StageId)<br>FK_GradeLevel_School: (SchoolId) → core.School (SchoolId)
- **القيود الفريدة:** UQ_GradeLevel_ScopeCode (SchoolId, Code)<br>UQ_GradeLevel_ScopeId (SchoolId, GradeLevelId)
- **قيود CHECK:** CK_GradeLevel_Sort, CK_GradeLevel_Status
- **قيود DEFAULT المسماة:** DF_GradeLevel_Id, DF_GradeLevel_Status
- **الفهارس المنشأة صراحةً:** —

### `academic.ClassSection`

المصدر: `002_academic_structure.sql`

- **المفتاح الأساسي:** PK_ClassSection (ClassSectionId)
- **المفاتيح الخارجية:** FK_ClassSection_Year: (SchoolId, SchoolYearId) → core.SchoolYear (SchoolId, SchoolYearId)<br>FK_ClassSection_Grade: (SchoolId, GradeLevelId) → academic.GradeLevel (SchoolId, GradeLevelId)
- **القيود الفريدة:** UQ_ClassSection_ScopeCode (SchoolId, SchoolYearId, Code)<br>UQ_ClassSection_ScopeId (SchoolId, SchoolYearId, ClassSectionId)<br>UQ_ClassSection_SchoolId (SchoolId, ClassSectionId)
- **قيود CHECK:** CK_ClassSection_Capacity, CK_ClassSection_Status
- **قيود DEFAULT المسماة:** DF_ClassSection_Id, DF_ClassSection_Status
- **الفهارس المنشأة صراحةً:** INDEX IX_ClassSection_YearGrade ON academic.ClassSection(SchoolId, SchoolYearId, GradeLevelId, Status)

### `academic.Subject`

المصدر: `002_academic_structure.sql`

- **المفتاح الأساسي:** PK_Subject (SubjectId)
- **المفاتيح الخارجية:** FK_Subject_School: (SchoolId) → core.School (SchoolId)<br>FK_Subject_Stage: (SchoolId, StageId) → academic.Stage (SchoolId, StageId)
- **القيود الفريدة:** UQ_Subject_ScopeCode (SchoolId, Code)<br>UQ_Subject_ScopeId (SchoolId, SubjectId)
- **قيود CHECK:** CK_Subject_Status
- **قيود DEFAULT المسماة:** DF_Subject_Id, DF_Subject_Status
- **الفهارس المنشأة صراحةً:** —

### `academic.Building`

المصدر: `002_academic_structure.sql`

- **المفتاح الأساسي:** PK_Building (BuildingId)
- **المفاتيح الخارجية:** FK_Building_School: (SchoolId) → core.School (SchoolId)
- **القيود الفريدة:** UQ_Building_ScopeCode (SchoolId, Code)<br>UQ_Building_ScopeId (SchoolId, BuildingId)
- **قيود CHECK:** CK_Building_Status
- **قيود DEFAULT المسماة:** DF_Building_Id, DF_Building_Status
- **الفهارس المنشأة صراحةً:** —

### `academic.Room`

المصدر: `002_academic_structure.sql`

- **المفتاح الأساسي:** PK_Room (RoomId)
- **المفاتيح الخارجية:** FK_Room_Building: (SchoolId, BuildingId) → academic.Building (SchoolId, BuildingId)
- **القيود الفريدة:** UQ_Room_ScopeCode (SchoolId, Code)<br>UQ_Room_ScopeId (SchoolId, RoomId)
- **قيود CHECK:** CK_Room_Capacity, CK_Room_Status
- **قيود DEFAULT المسماة:** DF_Room_Id, DF_Room_Status
- **الفهارس المنشأة صراحةً:** —

### `academic.PeriodDefinition`

المصدر: `002_academic_structure.sql`

- **المفتاح الأساسي:** PK_PeriodDefinition (PeriodId)
- **المفاتيح الخارجية:** FK_Period_School: (SchoolId) → core.School (SchoolId)
- **القيود الفريدة:** UQ_Period_ScopeCode (SchoolId, Code)<br>UQ_Period_ScopeId (SchoolId, PeriodId)
- **قيود CHECK:** CK_Period_Time, CK_Period_Sequence
- **قيود DEFAULT المسماة:** DF_Period_Id, DF_Period_Status
- **الفهارس المنشأة صراحةً:** —

### `people.StudentProfile`

المصدر: `002_academic_structure.sql`

- **المفتاح الأساسي:** PK_StudentProfile (StudentId)
- **المفاتيح الخارجية:** FK_Student_School: (SchoolId) → core.School (SchoolId)<br>FK_Student_Person: (PersonId) → people.Person (PersonId)
- **القيود الفريدة:** UQ_Student_SchoolNumber (SchoolId, StudentNumber)<br>UQ_Student_ScopeId (SchoolId, StudentId)<br>UQ_Student_PersonSchool (SchoolId, PersonId)
- **قيود CHECK:** CK_Student_Status
- **قيود DEFAULT المسماة:** DF_Student_Id, DF_Student_Status, DF_Student_Created
- **الفهارس المنشأة صراحةً:** —

### `people.StudentExternalIdentifier`

المصدر: `002_academic_structure.sql`

- **المفتاح الأساسي:** PK_StudentExternalIdentifier (SchoolId, SourceSystem, ExternalId)
- **المفاتيح الخارجية:** FK_StudentExternal_Student: (SchoolId, StudentId) → people.StudentProfile (SchoolId, StudentId)
- **القيود الفريدة:** UQ_StudentExternal_StudentSource (SchoolId, StudentId, SourceSystem)
- **قيود CHECK:** —
- **قيود DEFAULT المسماة:** DF_StudentExternal_Created
- **الفهارس المنشأة صراحةً:** —

### `people.EmployeeProfile`

المصدر: `002_academic_structure.sql`

- **المفتاح الأساسي:** PK_EmployeeProfile (EmployeeId)
- **المفاتيح الخارجية:** FK_Employee_School: (SchoolId) → core.School (SchoolId)<br>FK_Employee_Person: (PersonId) → people.Person (PersonId)
- **القيود الفريدة:** UQ_Employee_SchoolNumber (SchoolId, EmployeeNumber)<br>UQ_Employee_ScopeId (SchoolId, EmployeeId)<br>UQ_Employee_PersonSchool (SchoolId, PersonId)
- **قيود CHECK:** CK_Employee_Dates, CK_Employee_Status
- **قيود DEFAULT المسماة:** DF_Employee_Id, DF_Employee_Status, DF_Employee_Created
- **الفهارس المنشأة صراحةً:** —

### `people.GuardianProfile`

المصدر: `002_academic_structure.sql`

- **المفتاح الأساسي:** PK_GuardianProfile (GuardianId)
- **المفاتيح الخارجية:** FK_Guardian_Person: (PersonId) → people.Person (PersonId)
- **القيود الفريدة:** UQ_Guardian_Person (PersonId)
- **قيود CHECK:** —
- **قيود DEFAULT المسماة:** DF_Guardian_Id, DF_Guardian_Created
- **الفهارس المنشأة صراحةً:** —

### `people.StudentEnrollment`

المصدر: `002_academic_structure.sql`

- **المفتاح الأساسي:** PK_StudentEnrollment (EnrollmentId)
- **المفاتيح الخارجية:** FK_Enrollment_Student: (SchoolId, StudentId) → people.StudentProfile (SchoolId, StudentId)<br>FK_Enrollment_Year: (SchoolId, SchoolYearId) → core.SchoolYear (SchoolId, SchoolYearId)<br>FK_Enrollment_Class: (SchoolId, SchoolYearId, ClassSectionId) → academic.ClassSection (SchoolId, SchoolYearId, ClassSectionId)
- **القيود الفريدة:** UQ_Enrollment_ScopeId (SchoolId, EnrollmentId)
- **قيود CHECK:** CK_Enrollment_Dates, CK_Enrollment_Status
- **قيود DEFAULT المسماة:** DF_Enrollment_Id, DF_Enrollment_Status, DF_Enrollment_Created
- **الفهارس المنشأة صراحةً:** INDEX IX_Enrollment_StudentYear ON people.StudentEnrollment(SchoolId, StudentId, SchoolYearId, Status)<br>INDEX IX_Enrollment_ClassStatus ON people.StudentEnrollment(SchoolId, ClassSectionId, Status) INCLUDE (StudentId, StartDate, EndDate)

### `people.StudentGuardian`

المصدر: `002_academic_structure.sql`

- **المفتاح الأساسي:** PK_StudentGuardian (StudentGuardianId)
- **المفاتيح الخارجية:** FK_StudentGuardian_Student: (SchoolId, StudentId) → people.StudentProfile (SchoolId, StudentId)<br>FK_StudentGuardian_Guardian: (GuardianId) → people.GuardianProfile (GuardianId)
- **القيود الفريدة:** UQ_StudentGuardian_ScopeId (SchoolId, StudentGuardianId)
- **قيود CHECK:** CK_StudentGuardian_Dates, CK_StudentGuardian_Status
- **قيود DEFAULT المسماة:** DF_StudentGuardian_Id, DF_StudentGuardian_Primary, DF_StudentGuardian_Attendance, DF_StudentGuardian_Grades, DF_StudentGuardian_Finance, DF_StudentGuardian_Status
- **الفهارس المنشأة صراحةً:** INDEX IX_StudentGuardian_Guardian ON people.StudentGuardian(GuardianId, SchoolId, Status) INCLUDE (StudentId, CanViewGrades, CanViewAttendance, CanViewFinance)

### `academic.TeachingAssignment`

المصدر: `002_academic_structure.sql`

- **المفتاح الأساسي:** PK_TeachingAssignment (TeachingAssignmentId)
- **المفاتيح الخارجية:** FK_TeachingAssignment_Year: (SchoolId, SchoolYearId) → core.SchoolYear (SchoolId, SchoolYearId)<br>FK_TeachingAssignment_Term: (SchoolId, SchoolYearId, TermId) → core.AcademicTerm (SchoolId, SchoolYearId, TermId)<br>FK_TeachingAssignment_Employee: (SchoolId, EmployeeId) → people.EmployeeProfile (SchoolId, EmployeeId)<br>FK_TeachingAssignment_Subject: (SchoolId, SubjectId) → academic.Subject (SchoolId, SubjectId)<br>FK_TeachingAssignment_Class: (SchoolId, SchoolYearId, ClassSectionId) → academic.ClassSection (SchoolId, SchoolYearId, ClassSectionId)
- **القيود الفريدة:** UQ_TeachingAssignment_ScopeId (SchoolId, TeachingAssignmentId)<br>UQ_TeachingAssignment_Logical (SchoolId, SchoolYearId, TermId, EmployeeId, SubjectId, ClassSectionId)
- **قيود CHECK:** CK_TeachingAssignment_Status
- **قيود DEFAULT المسماة:** DF_TeachingAssignment_Id, DF_TeachingAssignment_Status, DF_TeachingAssignment_Created
- **الفهارس المنشأة صراحةً:** INDEX IX_TeachingAssignment_EmployeeTerm ON academic.TeachingAssignment(SchoolId, EmployeeId, SchoolYearId, TermId, Status)

### `academic.TimetableLesson`

المصدر: `002_academic_structure.sql`

- **المفتاح الأساسي:** PK_TimetableLesson (TimetableLessonId)
- **المفاتيح الخارجية:** FK_TimetableLesson_Assignment: (SchoolId, TeachingAssignmentId) → academic.TeachingAssignment (SchoolId, TeachingAssignmentId)<br>FK_TimetableLesson_Period: (SchoolId, PeriodId) → academic.PeriodDefinition (SchoolId, PeriodId)<br>FK_TimetableLesson_Room: (SchoolId, RoomId) → academic.Room (SchoolId, RoomId)
- **القيود الفريدة:** UQ_TimetableLesson_ScopeId (SchoolId, TimetableLessonId)
- **قيود CHECK:** CK_TimetableLesson_Day, CK_TimetableLesson_Dates, CK_TimetableLesson_Status
- **قيود DEFAULT المسماة:** DF_TimetableLesson_Id, DF_TimetableLesson_Status
- **الفهارس المنشأة صراحةً:** INDEX IX_TimetableLesson_AssignmentDay ON academic.TimetableLesson(SchoolId, TeachingAssignmentId, DayOfWeek, PeriodId, Status)

### `core.FileObject`

المصدر: `003_learning_assessment.sql`

- **المفتاح الأساسي:** PK_FileObject (FileObjectId)
- **المفاتيح الخارجية:** FK_FileObject_School: (SchoolId) → core.School (SchoolId)<br>FK_FileObject_Uploader: (UploadedByUserId) → security.UserAccount (UserId)
- **القيود الفريدة:** UQ_FileObject_SchoolId (SchoolId, FileObjectId)<br>UQ_FileObject_StorageKey (StorageKey)
- **قيود CHECK:** CK_FileObject_Size, CK_FileObject_Classification, CK_FileObject_Status
- **قيود DEFAULT المسماة:** DF_FileObject_Id, DF_FileObject_Created, DF_FileObject_Status
- **الفهارس المنشأة صراحةً:** —

### `attendance.AttendanceSession`

المصدر: `003_learning_assessment.sql`

- **المفتاح الأساسي:** PK_AttendanceSession (AttendanceSessionId)
- **المفاتيح الخارجية:** FK_AttendanceSession_School: (SchoolId) → core.School (SchoolId)<br>FK_AttendanceSession_Class: (SchoolId, ClassSectionId) → academic.ClassSection (SchoolId, ClassSectionId)<br>FK_AttendanceSession_Period: (SchoolId, PeriodId) → academic.PeriodDefinition (SchoolId, PeriodId)<br>FK_AttendanceSession_Taker: (TakenByUserId) → security.UserAccount (UserId)
- **القيود الفريدة:** UQ_AttendanceSession_ScopeId (SchoolId, AttendanceSessionId)
- **قيود CHECK:** CK_AttendanceSession_Type, CK_AttendanceSession_Status, CK_AttendanceSession_Scope
- **قيود DEFAULT المسماة:** DF_AttendanceSession_Id, DF_AttendanceSession_Status, DF_AttendanceSession_Created
- **الفهارس المنشأة صراحةً:** INDEX IX_AttendanceSession_ClassDate ON attendance.AttendanceSession(SchoolId, ClassSectionId, SessionDate DESC, Status)

### `attendance.StudentAttendance`

المصدر: `003_learning_assessment.sql`

- **المفتاح الأساسي:** PK_StudentAttendance (AttendanceSessionId, EnrollmentId)
- **المفاتيح الخارجية:** FK_StudentAttendance_Session: (SchoolId, AttendanceSessionId) → attendance.AttendanceSession (SchoolId, AttendanceSessionId)<br>FK_StudentAttendance_Enrollment: (SchoolId, EnrollmentId) → people.StudentEnrollment (SchoolId, EnrollmentId)<br>FK_StudentAttendance_Recorder: (RecordedByUserId) → security.UserAccount (UserId)
- **القيود الفريدة:** —
- **قيود CHECK:** CK_StudentAttendance_Status, CK_StudentAttendance_Source
- **قيود DEFAULT المسماة:** DF_StudentAttendance_Source, DF_StudentAttendance_Recorded
- **الفهارس المنشأة صراحةً:** INDEX IX_StudentAttendance_Enrollment ON attendance.StudentAttendance(SchoolId, EnrollmentId, AttendanceSessionId) INCLUDE (StatusCode)

### `attendance.EmployeeAttendance`

المصدر: `003_learning_assessment.sql`

- **المفتاح الأساسي:** PK_EmployeeAttendance (EmployeeAttendanceId)
- **المفاتيح الخارجية:** FK_EmployeeAttendance_Employee: (SchoolId, EmployeeId) → people.EmployeeProfile (SchoolId, EmployeeId)<br>FK_EmployeeAttendance_Recorder: (RecordedByUserId) → security.UserAccount (UserId)
- **القيود الفريدة:** UQ_EmployeeAttendance_Day (SchoolId, EmployeeId, WorkDate, ShiftCode)
- **قيود CHECK:** CK_EmployeeAttendance_Status, CK_EmployeeAttendance_Clock
- **قيود DEFAULT المسماة:** DF_EmployeeAttendance_Id, DF_EmployeeAttendance_Shift, DF_EmployeeAttendance_Source
- **الفهارس المنشأة صراحةً:** —

### `attendance.LeaveRequest`

المصدر: `003_learning_assessment.sql`

- **المفتاح الأساسي:** PK_LeaveRequest (LeaveRequestId)
- **المفاتيح الخارجية:** FK_LeaveRequest_Employee: (SchoolId, EmployeeId) → people.EmployeeProfile (SchoolId, EmployeeId)<br>FK_LeaveRequest_File: (SchoolId, AttachmentFileObjectId) → core.FileObject (SchoolId, FileObjectId)
- **القيود الفريدة:** UQ_LeaveRequest_ScopeId (SchoolId, LeaveRequestId)
- **قيود CHECK:** CK_LeaveRequest_Dates, CK_LeaveRequest_Status
- **قيود DEFAULT المسماة:** DF_LeaveRequest_Id, DF_LeaveRequest_Status, DF_LeaveRequest_Submitted
- **الفهارس المنشأة صراحةً:** INDEX IX_LeaveRequest_EmployeeStatusDate ON attendance.LeaveRequest(SchoolId, EmployeeId, Status, StartDate, EndDate)

### `attendance.LeaveDecision`

المصدر: `003_learning_assessment.sql`

- **المفتاح الأساسي:** PK_LeaveDecision (LeaveDecisionId)
- **المفاتيح الخارجية:** FK_LeaveDecision_Request: (SchoolId, LeaveRequestId) → attendance.LeaveRequest (SchoolId, LeaveRequestId)<br>FK_LeaveDecision_Actor: (ActorUserId) → security.UserAccount (UserId)
- **القيود الفريدة:** —
- **قيود CHECK:** CK_LeaveDecision_Decision
- **قيود DEFAULT المسماة:** DF_LeaveDecision_Id, DF_LeaveDecision_At
- **الفهارس المنشأة صراحةً:** —

### `attendance.CoverAssignment`

المصدر: `003_learning_assessment.sql`

- **المفتاح الأساسي:** PK_CoverAssignment (CoverAssignmentId)
- **المفاتيح الخارجية:** FK_Cover_Leave: (SchoolId, LeaveRequestId) → attendance.LeaveRequest (SchoolId, LeaveRequestId)<br>FK_Cover_Lesson: (SchoolId, TimetableLessonId) → academic.TimetableLesson (SchoolId, TimetableLessonId)<br>FK_Cover_Substitute: (SchoolId, SubstituteEmployeeId) → people.EmployeeProfile (SchoolId, EmployeeId)<br>FK_Cover_Assigner: (AssignedByUserId) → security.UserAccount (UserId)
- **القيود الفريدة:** UQ_Cover_ScopeId (SchoolId, CoverAssignmentId)
- **قيود CHECK:** CK_Cover_Status
- **قيود DEFAULT المسماة:** DF_Cover_Id, DF_Cover_Status, DF_Cover_Created
- **الفهارس المنشأة صراحةً:** UNIQUE INDEX UX_Cover_ActiveLessonDate ON attendance.CoverAssignment(SchoolId, TimetableLessonId, CoverDate) WHERE Status='active'

### `learning.Plan`

المصدر: `003_learning_assessment.sql`

- **المفتاح الأساسي:** PK_Plan (PlanId)
- **المفاتيح الخارجية:** FK_Plan_Assignment: (SchoolId, TeachingAssignmentId) → academic.TeachingAssignment (SchoolId, TeachingAssignmentId)
- **القيود الفريدة:** UQ_Plan_ScopeId (SchoolId, PlanId)
- **قيود CHECK:** CK_Plan_Type, CK_Plan_Status, CK_Plan_Version
- **قيود DEFAULT المسماة:** DF_Plan_Id, DF_Plan_Status, DF_Plan_Version, DF_Plan_Created
- **الفهارس المنشأة صراحةً:** —

### `learning.PlanVersion`

المصدر: `003_learning_assessment.sql`

- **المفتاح الأساسي:** PK_PlanVersion (PlanVersionId)
- **المفاتيح الخارجية:** FK_PlanVersion_Plan: (SchoolId, PlanId) → learning.[Plan] (SchoolId, PlanId)<br>FK_PlanVersion_Author: (CreatedByUserId) → security.UserAccount (UserId)
- **القيود الفريدة:** UQ_PlanVersion_Number (SchoolId, PlanId, VersionNo)<br>UQ_PlanVersion_ScopeId (SchoolId, PlanVersionId)
- **قيود CHECK:** CK_PlanVersion_Json, CK_PlanVersion_Number
- **قيود DEFAULT المسماة:** DF_PlanVersion_Id, DF_PlanVersion_Created
- **الفهارس المنشأة صراحةً:** —

### `learning.PlanReview`

المصدر: `003_learning_assessment.sql`

- **المفتاح الأساسي:** PK_PlanReview (PlanReviewId)
- **المفاتيح الخارجية:** FK_PlanReview_Version: (SchoolId, PlanVersionId) → learning.PlanVersion (SchoolId, PlanVersionId)<br>FK_PlanReview_Reviewer: (ReviewerUserId) → security.UserAccount (UserId)
- **القيود الفريدة:** —
- **قيود CHECK:** CK_PlanReview_Decision
- **قيود DEFAULT المسماة:** DF_PlanReview_Id, DF_PlanReview_At
- **الفهارس المنشأة صراحةً:** —

### `learning.Assignment`

المصدر: `003_learning_assessment.sql`

- **المفتاح الأساسي:** PK_Assignment (AssignmentId)
- **المفاتيح الخارجية:** FK_Assignment_Teaching: (SchoolId, TeachingAssignmentId) → academic.TeachingAssignment (SchoolId, TeachingAssignmentId)<br>FK_Assignment_Creator: (CreatedByUserId) → security.UserAccount (UserId)
- **القيود الفريدة:** UQ_Assignment_ScopeId (SchoolId, AssignmentId)
- **قيود CHECK:** CK_Assignment_MaxScore, CK_Assignment_Status
- **قيود DEFAULT المسماة:** DF_Assignment_Id, DF_Assignment_Status, DF_Assignment_Created
- **الفهارس المنشأة صراحةً:** INDEX IX_Assignment_TeachingDue ON learning.Assignment(SchoolId, TeachingAssignmentId, DueAtLocal, Status)

### `learning.AssignmentFile`

المصدر: `003_learning_assessment.sql`

- **المفتاح الأساسي:** PK_AssignmentFile (AssignmentId, FileObjectId)
- **المفاتيح الخارجية:** FK_AssignmentFile_Assignment: (SchoolId, AssignmentId) → learning.Assignment (SchoolId, AssignmentId)<br>FK_AssignmentFile_File: (SchoolId, FileObjectId) → core.FileObject (SchoolId, FileObjectId)
- **القيود الفريدة:** —
- **قيود CHECK:** CK_AssignmentFile_Order
- **قيود DEFAULT المسماة:** DF_AssignmentFile_Order
- **الفهارس المنشأة صراحةً:** —

### `learning.Submission`

المصدر: `003_learning_assessment.sql`

- **المفتاح الأساسي:** PK_Submission (SubmissionId)
- **المفاتيح الخارجية:** FK_Submission_Assignment: (SchoolId, AssignmentId) → learning.Assignment (SchoolId, AssignmentId)<br>FK_Submission_Enrollment: (SchoolId, EnrollmentId) → people.StudentEnrollment (SchoolId, EnrollmentId)
- **القيود الفريدة:** UQ_Submission_AssignmentEnrollment (SchoolId, AssignmentId, EnrollmentId)<br>UQ_Submission_ScopeId (SchoolId, SubmissionId)
- **قيود CHECK:** CK_Submission_Revision, CK_Submission_Status
- **قيود DEFAULT المسماة:** DF_Submission_Id, DF_Submission_Revision, DF_Submission_Status, DF_Submission_Created
- **الفهارس المنشأة صراحةً:** INDEX IX_Submission_AssignmentStatus ON learning.Submission(SchoolId, AssignmentId, Status) INCLUDE (EnrollmentId, CurrentRevisionNo)

### `learning.SubmissionRevision`

المصدر: `003_learning_assessment.sql`

- **المفتاح الأساسي:** PK_SubmissionRevision (SubmissionRevisionId)
- **المفاتيح الخارجية:** FK_SubmissionRevision_Submission: (SchoolId, SubmissionId) → learning.Submission (SchoolId, SubmissionId)<br>FK_SubmissionRevision_File: (SchoolId, AttachmentFileObjectId) → core.FileObject (SchoolId, FileObjectId)<br>FK_SubmissionRevision_Reviewer: (ReviewedByUserId) → security.UserAccount (UserId)
- **القيود الفريدة:** UQ_SubmissionRevision_Number (SchoolId, SubmissionId, RevisionNo)
- **قيود CHECK:** CK_SubmissionRevision_Number, CK_SubmissionRevision_Score
- **قيود DEFAULT المسماة:** DF_SubmissionRevision_Id, DF_SubmissionRevision_Created
- **الفهارس المنشأة صراحةً:** —

### `assessment.GradingPolicy`

المصدر: `003_learning_assessment.sql`

- **المفتاح الأساسي:** PK_GradingPolicy (GradingPolicyId)
- **المفاتيح الخارجية:** FK_GradingPolicy_Year: (SchoolId, SchoolYearId) → core.SchoolYear (SchoolId, SchoolYearId)<br>FK_GradingPolicy_Term: (SchoolId, SchoolYearId, TermId) → core.AcademicTerm (SchoolId, SchoolYearId, TermId)<br>FK_GradingPolicy_Stage: (SchoolId, StageId) → academic.Stage (SchoolId, StageId)<br>FK_GradingPolicy_Grade: (SchoolId, GradeLevelId) → academic.GradeLevel (SchoolId, GradeLevelId)<br>FK_GradingPolicy_Subject: (SchoolId, SubjectId) → academic.Subject (SchoolId, SubjectId)<br>FK_GradingPolicy_Author: (CreatedByUserId) → security.UserAccount (UserId)
- **القيود الفريدة:** UQ_GradingPolicy_ScopeId (SchoolId, GradingPolicyId)<br>UQ_GradingPolicy_Version (SchoolId, Code, VersionNo)
- **قيود CHECK:** CK_GradingPolicy_Version, CK_GradingPolicy_Mode, CK_GradingPolicy_Rounding, CK_GradingPolicy_Dates, CK_GradingPolicy_Status
- **قيود DEFAULT المسماة:** DF_GradingPolicy_Id, DF_GradingPolicy_Status, DF_GradingPolicy_Created
- **الفهارس المنشأة صراحةً:** —

### `assessment.GradingComponent`

المصدر: `003_learning_assessment.sql`

- **المفتاح الأساسي:** PK_GradingComponent (GradingComponentId)
- **المفاتيح الخارجية:** FK_GradingComponent_Policy: (SchoolId, GradingPolicyId) → assessment.GradingPolicy (SchoolId, GradingPolicyId)
- **القيود الفريدة:** UQ_GradingComponent_PolicyCode (SchoolId, GradingPolicyId, Code)<br>UQ_GradingComponent_ScopeId (SchoolId, GradingComponentId)
- **قيود CHECK:** CK_GradingComponent_Max, CK_GradingComponent_Weight, CK_GradingComponent_Sort
- **قيود DEFAULT المسماة:** DF_GradingComponent_Id, DF_GradingComponent_Required
- **الفهارس المنشأة صراحةً:** —

### `assessment.Gradebook`

المصدر: `003_learning_assessment.sql`

- **المفتاح الأساسي:** PK_Gradebook (GradebookId)
- **المفاتيح الخارجية:** FK_Gradebook_Teaching: (SchoolId, TeachingAssignmentId) → academic.TeachingAssignment (SchoolId, TeachingAssignmentId)<br>FK_Gradebook_Policy: (SchoolId, GradingPolicyId) → assessment.GradingPolicy (SchoolId, GradingPolicyId)<br>FK_Gradebook_Creator: (CreatedByUserId) → security.UserAccount (UserId)
- **القيود الفريدة:** UQ_Gradebook_ScopeId (SchoolId, GradebookId)<br>UQ_Gradebook_AssignmentPolicy (SchoolId, TeachingAssignmentId, GradingPolicyId)
- **قيود CHECK:** CK_Gradebook_Status, CK_Gradebook_Revision
- **قيود DEFAULT المسماة:** DF_Gradebook_Id, DF_Gradebook_Status, DF_Gradebook_Revision, DF_Gradebook_Created
- **الفهارس المنشأة صراحةً:** INDEX IX_Gradebook_Status ON assessment.Gradebook(SchoolId, Status, CreatedAtUtc DESC)

### `assessment.GradeItem`

المصدر: `003_learning_assessment.sql`

- **المفتاح الأساسي:** PK_GradeItem (GradeItemId)
- **المفاتيح الخارجية:** FK_GradeItem_Gradebook: (SchoolId, GradebookId) → assessment.Gradebook (SchoolId, GradebookId)<br>FK_GradeItem_Component: (SchoolId, GradingComponentId) → assessment.GradingComponent (SchoolId, GradingComponentId)<br>FK_GradeItem_Enrollment: (SchoolId, EnrollmentId) → people.StudentEnrollment (SchoolId, EnrollmentId)<br>FK_GradeItem_Updater: (UpdatedByUserId) → security.UserAccount (UserId)
- **القيود الفريدة:** UQ_GradeItem_StudentComponent (SchoolId, GradebookId, GradingComponentId, EnrollmentId)
- **قيود CHECK:** CK_GradeItem_NonNegative, CK_GradeItem_Representation
- **قيود DEFAULT المسماة:** DF_GradeItem_Id, DF_GradeItem_Updated
- **الفهارس المنشأة صراحةً:** INDEX IX_GradeItem_Enrollment ON assessment.GradeItem(SchoolId, EnrollmentId, GradebookId)

### `assessment.GradebookWorkflowEvent`

المصدر: `003_learning_assessment.sql`

- **المفتاح الأساسي:** PK_GradebookWorkflowEvent (WorkflowEventId)
- **المفاتيح الخارجية:** FK_GradebookEvent_Gradebook: (SchoolId, GradebookId) → assessment.Gradebook (SchoolId, GradebookId)<br>FK_GradebookEvent_Actor: (ActorUserId) → security.UserAccount (UserId)
- **القيود الفريدة:** —
- **قيود CHECK:** CK_GradebookEvent_Revision
- **قيود DEFAULT المسماة:** DF_GradebookEvent_At
- **الفهارس المنشأة صراحةً:** —

### `assessment.GradePublication`

المصدر: `003_learning_assessment.sql`

- **المفتاح الأساسي:** PK_GradePublication (GradePublicationId)
- **المفاتيح الخارجية:** FK_GradePublication_Gradebook: (SchoolId, GradebookId) → assessment.Gradebook (SchoolId, GradebookId)<br>FK_GradePublication_Publisher: (PublishedByUserId) → security.UserAccount (UserId)
- **القيود الفريدة:** UQ_GradePublication_Version (SchoolId, GradebookId, VersionNo)<br>UQ_GradePublication_ScopeId (SchoolId, GradePublicationId)
- **قيود CHECK:** CK_GradePublication_Version, CK_GradePublication_Revocation
- **قيود DEFAULT المسماة:** DF_GradePublication_Id, DF_GradePublication_At
- **الفهارس المنشأة صراحةً:** —

### `assessment.PublishedGrade`

المصدر: `003_learning_assessment.sql`

- **المفتاح الأساسي:** PK_PublishedGrade (SchoolId, GradePublicationId, EnrollmentId)
- **المفاتيح الخارجية:** FK_PublishedGrade_Publication: (SchoolId, GradePublicationId) → assessment.GradePublication (SchoolId, GradePublicationId)<br>FK_PublishedGrade_Enrollment: (SchoolId, EnrollmentId) → people.StudentEnrollment (SchoolId, EnrollmentId)
- **القيود الفريدة:** —
- **قيود CHECK:** CK_PublishedGrade_Score, CK_PublishedGrade_Json
- **قيود DEFAULT المسماة:** —
- **الفهارس المنشأة صراحةً:** —

### `assessment.ReopenRequest`

المصدر: `003_learning_assessment.sql`

- **المفتاح الأساسي:** PK_ReopenRequest (ReopenRequestId)
- **المفاتيح الخارجية:** FK_ReopenRequest_Gradebook: (SchoolId, GradebookId) → assessment.Gradebook (SchoolId, GradebookId)<br>FK_ReopenRequest_Requester: (RequestedByUserId) → security.UserAccount (UserId)<br>FK_ReopenRequest_Decider: (DecidedByUserId) → security.UserAccount (UserId)
- **القيود الفريدة:** —
- **قيود CHECK:** CK_ReopenRequest_Status
- **قيود DEFAULT المسماة:** DF_ReopenRequest_Id, DF_ReopenRequest_Status, DF_ReopenRequest_At
- **الفهارس المنشأة صراحةً:** —

### `assessment.Certificate`

المصدر: `003_learning_assessment.sql`

- **المفتاح الأساسي:** PK_Certificate (CertificateId)
- **المفاتيح الخارجية:** FK_Certificate_Grade: (SchoolId, GradePublicationId, EnrollmentId) → assessment.PublishedGrade (SchoolId, GradePublicationId, EnrollmentId)
- **القيود الفريدة:** UQ_Certificate_Serial (SchoolId, Serial)
- **قيود CHECK:** CK_Certificate_Revocation
- **قيود DEFAULT المسماة:** DF_Certificate_Id, DF_Certificate_Issued
- **الفهارس المنشأة صراحةً:** —

### `learning.Circular`

المصدر: `003_learning_assessment.sql`

- **المفتاح الأساسي:** PK_Circular (CircularId)
- **المفاتيح الخارجية:** FK_Circular_School: (SchoolId) → core.School (SchoolId)<br>FK_Circular_Creator: (CreatedByUserId) → security.UserAccount (UserId)
- **القيود الفريدة:** UQ_Circular_ScopeId (SchoolId, CircularId)
- **قيود CHECK:** CK_Circular_Version, CK_Circular_Status
- **قيود DEFAULT المسماة:** DF_Circular_Id, DF_Circular_Version, DF_Circular_Status, DF_Circular_Created
- **الفهارس المنشأة صراحةً:** INDEX IX_Circular_Published ON learning.Circular(SchoolId, PublishedAtUtc DESC) WHERE Status='published'

### `learning.CircularAudience`

المصدر: `003_learning_assessment.sql`

- **المفتاح الأساسي:** PK_CircularAudience (CircularAudienceId)
- **المفاتيح الخارجية:** FK_CircularAudience_Circular: (SchoolId, CircularId) → learning.Circular (SchoolId, CircularId)<br>FK_CircularAudience_Grade: (SchoolId, GradeLevelId) → academic.GradeLevel (SchoolId, GradeLevelId)<br>FK_CircularAudience_Class: (SchoolId, ClassSectionId) → academic.ClassSection (SchoolId, ClassSectionId)
- **القيود الفريدة:** —
- **قيود CHECK:** CK_CircularAudience_Type
- **قيود DEFAULT المسماة:** DF_CircularAudience_Id
- **الفهارس المنشأة صراحةً:** —

### `learning.CircularAcknowledgement`

المصدر: `003_learning_assessment.sql`

- **المفتاح الأساسي:** PK_CircularAcknowledgement (SchoolId, CircularId, UserId)
- **المفاتيح الخارجية:** FK_CircularAck_Circular: (SchoolId, CircularId) → learning.Circular (SchoolId, CircularId)<br>FK_CircularAck_User: (UserId) → security.UserAccount (UserId)
- **القيود الفريدة:** —
- **قيود CHECK:** —
- **قيود DEFAULT المسماة:** DF_CircularAck_At
- **الفهارس المنشأة صراحةً:** —

### `learning.Resource`

المصدر: `003_learning_assessment.sql`

- **المفتاح الأساسي:** PK_Resource (ResourceId)
- **المفاتيح الخارجية:** FK_Resource_School: (SchoolId) → core.School (SchoolId)<br>FK_Resource_Subject: (SchoolId, SubjectId) → academic.Subject (SchoolId, SubjectId)<br>FK_Resource_Creator: (CreatedByUserId) → security.UserAccount (UserId)
- **القيود الفريدة:** UQ_Resource_ScopeId (SchoolId, ResourceId)
- **قيود CHECK:** CK_Resource_Type, CK_Resource_Visibility, CK_Resource_Status
- **قيود DEFAULT المسماة:** DF_Resource_Id, DF_Resource_Status, DF_Resource_Created
- **الفهارس المنشأة صراحةً:** —

### `learning.ResourceFile`

المصدر: `003_learning_assessment.sql`

- **المفتاح الأساسي:** PK_ResourceFile (SchoolId, ResourceId, FileObjectId)
- **المفاتيح الخارجية:** FK_ResourceFile_Resource: (SchoolId, ResourceId) → learning.Resource (SchoolId, ResourceId)<br>FK_ResourceFile_File: (SchoolId, FileObjectId) → core.FileObject (SchoolId, FileObjectId)
- **القيود الفريدة:** —
- **قيود CHECK:** CK_ResourceFile_Order
- **قيود DEFAULT المسماة:** DF_ResourceFile_Order
- **الفهارس المنشأة صراحةً:** —

### `finance.StudentFeeAccount`

المصدر: `004_operations.sql`

- **المفتاح الأساسي:** PK_StudentFeeAccount (StudentFeeAccountId)
- **المفاتيح الخارجية:** FK_FeeAccount_Student: (SchoolId, StudentId) → people.StudentProfile (SchoolId, StudentId)<br>FK_FeeAccount_Year: (SchoolId, SchoolYearId) → core.SchoolYear (SchoolId, SchoolYearId)
- **القيود الفريدة:** UQ_FeeAccount_StudentYear (SchoolId, StudentId, SchoolYearId)<br>UQ_FeeAccount_ScopeId (SchoolId, StudentFeeAccountId)
- **قيود CHECK:** CK_FeeAccount_Currency, CK_FeeAccount_Status
- **قيود DEFAULT المسماة:** DF_FeeAccount_Id, DF_FeeAccount_Status, DF_FeeAccount_Created
- **الفهارس المنشأة صراحةً:** —

### `finance.FeeItem`

المصدر: `004_operations.sql`

- **المفتاح الأساسي:** PK_FeeItem (FeeItemId)
- **المفاتيح الخارجية:** FK_FeeItem_School: (SchoolId) → core.School (SchoolId)
- **القيود الفريدة:** UQ_FeeItem_ScopeCode (SchoolId, Code)<br>UQ_FeeItem_ScopeId (SchoolId, FeeItemId)
- **قيود CHECK:** CK_FeeItem_Status
- **قيود DEFAULT المسماة:** DF_FeeItem_Id, DF_FeeItem_Status
- **الفهارس المنشأة صراحةً:** —

### `finance.Charge`

المصدر: `004_operations.sql`

- **المفتاح الأساسي:** PK_Charge (ChargeId)
- **المفاتيح الخارجية:** FK_Charge_Account: (SchoolId, StudentFeeAccountId) → finance.StudentFeeAccount (SchoolId, StudentFeeAccountId)<br>FK_Charge_FeeItem: (SchoolId, FeeItemId) → finance.FeeItem (SchoolId, FeeItemId)<br>FK_Charge_Creator: (CreatedByUserId) → security.UserAccount (UserId)
- **القيود الفريدة:** UQ_Charge_ScopeId (SchoolId, ChargeId)
- **قيود CHECK:** CK_Charge_Amount, CK_Charge_Currency, CK_Charge_Status
- **قيود DEFAULT المسماة:** DF_Charge_Id, DF_Charge_Status, DF_Charge_Created
- **الفهارس المنشأة صراحةً:** INDEX IX_Charge_AccountDue ON finance.Charge(SchoolId, StudentFeeAccountId, DueDate, Status) INCLUDE (FeeItemId, Amount, CurrencyCode)

### `finance.ChargeAdjustment`

المصدر: `004_operations.sql`

- **المفتاح الأساسي:** PK_ChargeAdjustment (ChargeAdjustmentId)
- **المفاتيح الخارجية:** FK_ChargeAdjustment_Charge: (SchoolId, ChargeId) → finance.Charge (SchoolId, ChargeId)<br>FK_ChargeAdjustment_Approver: (ApprovedByUserId) → security.UserAccount (UserId)
- **القيود الفريدة:** —
- **قيود CHECK:** CK_ChargeAdjustment_Type, CK_ChargeAdjustment_Amount
- **قيود DEFAULT المسماة:** DF_ChargeAdjustment_Id, DF_ChargeAdjustment_Created
- **الفهارس المنشأة صراحةً:** —

### `finance.Installment`

المصدر: `004_operations.sql`

- **المفتاح الأساسي:** PK_Installment (InstallmentId)
- **المفاتيح الخارجية:** FK_Installment_Charge: (SchoolId, ChargeId) → finance.Charge (SchoolId, ChargeId)
- **القيود الفريدة:** UQ_Installment_Sequence (SchoolId, ChargeId, SequenceNo)<br>UQ_Installment_ScopeId (SchoolId, InstallmentId)
- **قيود CHECK:** CK_Installment_Sequence, CK_Installment_Amount, CK_Installment_Status
- **قيود DEFAULT المسماة:** DF_Installment_Id, DF_Installment_Status
- **الفهارس المنشأة صراحةً:** INDEX IX_Installment_DueStatus ON finance.Installment(SchoolId, DueDate, Status) INCLUDE (ChargeId, Amount)

### `finance.PaymentAttempt`

المصدر: `004_operations.sql`

- **المفتاح الأساسي:** PK_PaymentAttempt (PaymentAttemptId)
- **المفاتيح الخارجية:** FK_PaymentAttempt_Installment: (SchoolId, InstallmentId) → finance.Installment (SchoolId, InstallmentId)
- **القيود الفريدة:** UQ_PaymentAttempt_Idempotency (SchoolId, ProviderCode, IdempotencyKey)<br>UQ_PaymentAttempt_ScopeId (SchoolId, PaymentAttemptId)
- **قيود CHECK:** CK_PaymentAttempt_Amount, CK_PaymentAttempt_Status
- **قيود DEFAULT المسماة:** DF_PaymentAttempt_Id, DF_PaymentAttempt_Status, DF_PaymentAttempt_Created
- **الفهارس المنشأة صراحةً:** INDEX IX_PaymentAttempt_StatusCreated ON finance.PaymentAttempt(SchoolId, Status, CreatedAtUtc)

### `finance.Payment`

المصدر: `004_operations.sql`

- **المفتاح الأساسي:** PK_Payment (PaymentId)
- **المفاتيح الخارجية:** FK_Payment_Attempt: (SchoolId, PaymentAttemptId) → finance.PaymentAttempt (SchoolId, PaymentAttemptId)
- **القيود الفريدة:** UQ_Payment_Attempt (SchoolId, PaymentAttemptId)<br>UQ_Payment_ScopeId (SchoolId, PaymentId)
- **قيود CHECK:** CK_Payment_Amount, CK_Payment_Status
- **قيود DEFAULT المسماة:** DF_Payment_Id, DF_Payment_Status
- **الفهارس المنشأة صراحةً:** —

### `finance.PaymentReversal`

المصدر: `004_operations.sql`

- **المفتاح الأساسي:** PK_PaymentReversal (PaymentReversalId)
- **المفاتيح الخارجية:** FK_PaymentReversal_Payment: (SchoolId, PaymentId) → finance.Payment (SchoolId, PaymentId)<br>FK_PaymentReversal_Approver: (ApprovedByUserId) → security.UserAccount (UserId)
- **القيود الفريدة:** —
- **قيود CHECK:** CK_PaymentReversal_Amount
- **قيود DEFAULT المسماة:** DF_PaymentReversal_Id, DF_PaymentReversal_At
- **الفهارس المنشأة صراحةً:** —

### `finance.Receipt`

المصدر: `004_operations.sql`

- **المفتاح الأساسي:** PK_Receipt (ReceiptId)
- **المفاتيح الخارجية:** FK_Receipt_Payment: (SchoolId, PaymentId) → finance.Payment (SchoolId, PaymentId)
- **القيود الفريدة:** UQ_Receipt_Payment (SchoolId, PaymentId)<br>UQ_Receipt_Serial (SchoolId, Serial)
- **قيود CHECK:** CK_Receipt_Void
- **قيود DEFAULT المسماة:** DF_Receipt_Id, DF_Receipt_Issued
- **الفهارس المنشأة صراحةً:** —

### `transport.Vehicle`

المصدر: `004_operations.sql`

- **المفتاح الأساسي:** PK_Vehicle (VehicleId)
- **المفاتيح الخارجية:** FK_Vehicle_School: (SchoolId) → core.School (SchoolId)
- **القيود الفريدة:** UQ_Vehicle_SchoolRegistration (SchoolId, RegistrationNo)<br>UQ_Vehicle_ScopeId (SchoolId, VehicleId)
- **قيود CHECK:** CK_Vehicle_Capacity, CK_Vehicle_Status
- **قيود DEFAULT المسماة:** DF_Vehicle_Id, DF_Vehicle_Status
- **الفهارس المنشأة صراحةً:** —

### `transport.Route`

المصدر: `004_operations.sql`

- **المفتاح الأساسي:** PK_Route (RouteId)
- **المفاتيح الخارجية:** FK_Route_School: (SchoolId) → core.School (SchoolId)
- **القيود الفريدة:** UQ_Route_SchoolCode (SchoolId, Code)<br>UQ_Route_ScopeId (SchoolId, RouteId)
- **قيود CHECK:** CK_Route_Status
- **قيود DEFAULT المسماة:** DF_Route_Id, DF_Route_Status
- **الفهارس المنشأة صراحةً:** —

### `transport.RouteStop`

المصدر: `004_operations.sql`

- **المفتاح الأساسي:** PK_RouteStop (RouteStopId)
- **المفاتيح الخارجية:** FK_RouteStop_Route: (SchoolId, RouteId) → transport.Route (SchoolId, RouteId)
- **القيود الفريدة:** UQ_RouteStop_Sequence (SchoolId, RouteId, SequenceNo)<br>UQ_RouteStop_ScopeId (SchoolId, RouteId, RouteStopId)
- **قيود CHECK:** CK_RouteStop_Sequence, CK_RouteStop_Latitude, CK_RouteStop_Longitude
- **قيود DEFAULT المسماة:** DF_RouteStop_Id
- **الفهارس المنشأة صراحةً:** —

### `transport.TransportEnrollment`

المصدر: `004_operations.sql`

- **المفتاح الأساسي:** PK_TransportEnrollment (TransportEnrollmentId)
- **المفاتيح الخارجية:** FK_TransportEnrollment_Student: (SchoolId, StudentEnrollmentId) → people.StudentEnrollment (SchoolId, EnrollmentId)<br>FK_TransportEnrollment_Route: (SchoolId, RouteId) → transport.Route (SchoolId, RouteId)<br>FK_TransportEnrollment_Pickup: (SchoolId, RouteId, PickupRouteStopId) → transport.RouteStop (SchoolId, RouteId, RouteStopId)<br>FK_TransportEnrollment_Dropoff: (SchoolId, RouteId, DropoffRouteStopId) → transport.RouteStop (SchoolId, RouteId, RouteStopId)
- **القيود الفريدة:** UQ_TransportEnrollment_ScopeId (SchoolId, TransportEnrollmentId)
- **قيود CHECK:** CK_TransportEnrollment_Dates, CK_TransportEnrollment_Status
- **قيود DEFAULT المسماة:** DF_TransportEnrollment_Id, DF_TransportEnrollment_Status
- **الفهارس المنشأة صراحةً:** —

### `transport.RouteRun`

المصدر: `004_operations.sql`

- **المفتاح الأساسي:** PK_RouteRun (RouteRunId)
- **المفاتيح الخارجية:** FK_RouteRun_Route: (SchoolId, RouteId) → transport.Route (SchoolId, RouteId)<br>FK_RouteRun_Vehicle: (SchoolId, VehicleId) → transport.Vehicle (SchoolId, VehicleId)<br>FK_RouteRun_Driver: (SchoolId, DriverEmployeeId) → people.EmployeeProfile (SchoolId, EmployeeId)
- **القيود الفريدة:** UQ_RouteRun_ScopeId (SchoolId, RouteRunId)
- **قيود CHECK:** CK_RouteRun_Direction, CK_RouteRun_Status, CK_RouteRun_Times
- **قيود DEFAULT المسماة:** DF_RouteRun_Id, DF_RouteRun_Status
- **الفهارس المنشأة صراحةً:** INDEX IX_RouteRun_DateStatus ON transport.RouteRun(SchoolId, RunDate, Status, Direction)

### `transport.RideNotice`

المصدر: `004_operations.sql`

- **المفتاح الأساسي:** PK_RideNotice (RideNoticeId)
- **المفاتيح الخارجية:** FK_RideNotice_Enrollment: (SchoolId, TransportEnrollmentId) → transport.TransportEnrollment (SchoolId, TransportEnrollmentId)<br>FK_RideNotice_User: (CreatedByUserId) → security.UserAccount (UserId)
- **القيود الفريدة:** —
- **قيود CHECK:** CK_RideNotice_Direction, CK_RideNotice_Status
- **قيود DEFAULT المسماة:** DF_RideNotice_Id, DF_RideNotice_Status, DF_RideNotice_Created
- **الفهارس المنشأة صراحةً:** UNIQUE INDEX UX_RideNotice_ActiveDay ON transport.RideNotice(SchoolId, TransportEnrollmentId, NoticeDate) WHERE Status='active'

### `hr.EmploymentContract`

المصدر: `004_operations.sql`

- **المفتاح الأساسي:** PK_EmploymentContract (EmploymentContractId)
- **المفاتيح الخارجية:** FK_EmploymentContract_Employee: (SchoolId, EmployeeId) → people.EmployeeProfile (SchoolId, EmployeeId)<br>FK_EmploymentContract_File: (SchoolId, DocumentFileObjectId) → core.FileObject (SchoolId, FileObjectId)
- **القيود الفريدة:** UQ_EmploymentContract_Number (SchoolId, ContractNumber)
- **قيود CHECK:** CK_EmploymentContract_Dates, CK_EmploymentContract_Status
- **قيود DEFAULT المسماة:** DF_EmploymentContract_Id, DF_EmploymentContract_Status
- **الفهارس المنشأة صراحةً:** —

### `hr.PayrollRun`

المصدر: `004_operations.sql`

- **المفتاح الأساسي:** PK_PayrollRun (PayrollRunId)
- **المفاتيح الخارجية:** FK_PayrollRun_School: (SchoolId) → core.School (SchoolId)<br>FK_PayrollRun_Approver: (ApprovedByUserId) → security.UserAccount (UserId)
- **القيود الفريدة:** UQ_PayrollRun_Period (SchoolId, PeriodStart, PeriodEnd, RunNo)<br>UQ_PayrollRun_ScopeId (SchoolId, PayrollRunId)
- **قيود CHECK:** CK_PayrollRun_Dates, CK_PayrollRun_RunNo, CK_PayrollRun_Status
- **قيود DEFAULT المسماة:** DF_PayrollRun_Id, DF_PayrollRun_No, DF_PayrollRun_Status, DF_PayrollRun_Created
- **الفهارس المنشأة صراحةً:** INDEX IX_PayrollRun_PeriodStatus ON hr.PayrollRun(SchoolId, PeriodStart, PeriodEnd, Status)

### `hr.PayrollRunLine`

المصدر: `004_operations.sql`

- **المفتاح الأساسي:** PK_PayrollRunLine (PayrollRunLineId)
- **المفاتيح الخارجية:** FK_PayrollLine_Run: (SchoolId, PayrollRunId) → hr.PayrollRun (SchoolId, PayrollRunId)<br>FK_PayrollLine_Employee: (SchoolId, EmployeeId) → people.EmployeeProfile (SchoolId, EmployeeId)
- **القيود الفريدة:** UQ_PayrollRunLine_Employee (SchoolId, PayrollRunId, EmployeeId)
- **قيود CHECK:** CK_PayrollLine_Amounts, CK_PayrollLine_Json
- **قيود DEFAULT المسماة:** DF_PayrollLine_Id
- **الفهارس المنشأة صراحةً:** —

### `admissions.Application`

المصدر: `004_operations.sql`

- **المفتاح الأساسي:** PK_Application (ApplicationId)
- **المفاتيح الخارجية:** FK_Application_School: (SchoolId) → core.School (SchoolId)<br>FK_Application_Person: (ApplicantPersonId) → people.Person (PersonId)<br>FK_Application_Year: (SchoolId, SchoolYearId) → core.SchoolYear (SchoolId, SchoolYearId)<br>FK_Application_Grade: (SchoolId, DesiredGradeLevelId) → academic.GradeLevel (SchoolId, GradeLevelId)
- **القيود الفريدة:** UQ_Application_Number (SchoolId, ApplicationNumber)<br>UQ_Application_ScopeId (SchoolId, ApplicationId)
- **قيود CHECK:** CK_Application_Status
- **قيود DEFAULT المسماة:** DF_Application_Id, DF_Application_Status, DF_Application_Submitted
- **الفهارس المنشأة صراحةً:** INDEX IX_Application_StatusSubmitted ON admissions.Application(SchoolId, Status, SubmittedAtUtc DESC)

### `admissions.ApplicationDecision`

المصدر: `004_operations.sql`

- **المفتاح الأساسي:** PK_ApplicationDecision (ApplicationDecisionId)
- **المفاتيح الخارجية:** FK_ApplicationDecision_Application: (SchoolId, ApplicationId) → admissions.Application (SchoolId, ApplicationId)<br>FK_ApplicationDecision_Actor: (ActorUserId) → security.UserAccount (UserId)
- **القيود الفريدة:** —
- **قيود CHECK:** CK_ApplicationDecision_Decision
- **قيود DEFAULT المسماة:** DF_ApplicationDecision_Id, DF_ApplicationDecision_At
- **الفهارس المنشأة صراحةً:** —

### `health.ClinicEncounter`

المصدر: `004_operations.sql`

- **المفتاح الأساسي:** PK_ClinicEncounter (ClinicEncounterId)
- **المفاتيح الخارجية:** FK_ClinicEncounter_Student: (SchoolId, StudentId) → people.StudentProfile (SchoolId, StudentId)<br>FK_ClinicEncounter_Clinician: (ClinicianUserId) → security.UserAccount (UserId)
- **القيود الفريدة:** —
- **قيود CHECK:** —
- **قيود DEFAULT المسماة:** DF_ClinicEncounter_Id, DF_ClinicEncounter_Restricted, DF_ClinicEncounter_Created
- **الفهارس المنشأة صراحةً:** INDEX IX_ClinicEncounter_StudentTime ON health.ClinicEncounter(SchoolId, StudentId, OccurredAtUtc DESC)

### `operations.Incident`

المصدر: `004_operations.sql`

- **المفتاح الأساسي:** PK_Incident (IncidentId)
- **المفاتيح الخارجية:** FK_Incident_School: (SchoolId) → core.School (SchoolId)<br>FK_Incident_Reporter: (ReportedByUserId) → security.UserAccount (UserId)
- **القيود الفريدة:** UQ_Incident_ScopeId (SchoolId, IncidentId)
- **قيود CHECK:** CK_Incident_Severity, CK_Incident_Confidentiality, CK_Incident_Status
- **قيود DEFAULT المسماة:** DF_Incident_Id, DF_Incident_Confidentiality, DF_Incident_Status, DF_Incident_Created
- **الفهارس المنشأة صراحةً:** INDEX IX_Incident_StatusTime ON operations.Incident(SchoolId, Status, OccurredAtUtc DESC)

### `operations.IncidentParty`

المصدر: `004_operations.sql`

- **المفتاح الأساسي:** PK_IncidentParty (SchoolId, IncidentId, PersonId, PartyRole)
- **المفاتيح الخارجية:** FK_IncidentParty_Incident: (SchoolId, IncidentId) → operations.Incident (SchoolId, IncidentId)<br>FK_IncidentParty_Person: (PersonId) → people.Person (PersonId)
- **القيود الفريدة:** —
- **قيود CHECK:** CK_IncidentParty_Role
- **قيود DEFAULT المسماة:** —
- **الفهارس المنشأة صراحةً:** —

### `operations.ImportJob`

المصدر: `004_operations.sql`

- **المفتاح الأساسي:** PK_ImportJob (ImportJobId)
- **المفاتيح الخارجية:** FK_ImportJob_School: (SchoolId) → core.School (SchoolId)<br>FK_ImportJob_Creator: (CreatedByUserId) → security.UserAccount (UserId)
- **القيود الفريدة:** UQ_ImportJob_Fingerprint (SchoolId, SourceSystem, EntityType, FileHash)<br>UQ_ImportJob_ScopeId (SchoolId, ImportJobId)
- **قيود CHECK:** CK_ImportJob_Status, CK_ImportJob_Counts
- **قيود DEFAULT المسماة:** DF_ImportJob_Id, DF_ImportJob_Status, DF_ImportJob_Imported, DF_ImportJob_Rejected, DF_ImportJob_Created
- **الفهارس المنشأة صراحةً:** —

### `operations.ImportRowError`

المصدر: `004_operations.sql`

- **المفتاح الأساسي:** PK_ImportRowError (ImportRowErrorId)
- **المفاتيح الخارجية:** FK_ImportRowError_Job: (SchoolId, ImportJobId) → operations.ImportJob (SchoolId, ImportJobId)
- **القيود الفريدة:** —
- **قيود CHECK:** CK_ImportRowError_Row
- **قيود DEFAULT المسماة:** —
- **الفهارس المنشأة صراحةً:** INDEX IX_ImportRowError_JobRow ON operations.ImportRowError(SchoolId, ImportJobId, RowNumber)




## ملحق الترحيل 006 — قيود العمل المطبقة

هذا الملحق يحدّث الجرد السابق للترحيلات 001–005. لا توجد أعمدة أو جداول جديدة. الإجمالي الحالي: 81 PK، و165 FK، و97 UNIQUE، و144 CHECK، و188 DEFAULT مسمى، و32 فهرسًا صريحًا، و4 مشغلات مفعلة.

- people.StudentEnrollment: أضيف الفهرس الفريد المفلتر UX_Enrollment_OneActiveStudentYear على (SchoolId, StudentId, SchoolYearId) للحالة active فقط.
- finance.StudentFeeAccount: أضيف UQ_FeeAccount_ScopeCurrency على (SchoolId, StudentFeeAccountId, CurrencyCode).
- finance.Charge: أضيف FK_Charge_AccountCurrency على الحقول السابقة باتجاه finance.StudentFeeAccount؛ يبقى FK_Charge_Account الأصلي.
- core.AcademicTerm: أضيف TR_AcademicTerm_YearBounds للإدراج والتحديث.
- core.SchoolYear: أضيف TR_SchoolYear_TermBounds للتحديث.
- assessment.GradingPolicy: أضيف TR_GradingPolicy_ApprovedWeights للإدراج والتحديث.
- assessment.GradingComponent: أضيف TR_GradingComponent_ApprovedWeights للإدراج والتحديث والحذف، ويتحقق من السياستين عند نقل مكون بينهما.

التعريفات التنفيذية في database/migrations/006_business_invariants.sql، ونتائج التحقق في C:/Users/user/Desktop/تقارير/BUSINESS-RULES-FIX-REPORT-AR.md.
