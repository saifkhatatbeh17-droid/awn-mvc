SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;
CREATE TABLE learning.Rubric(
 RubricId uniqueidentifier NOT NULL CONSTRAINT DF_Rubric_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,
 Code nvarchar(50) NOT NULL,
 VersionNo int NOT NULL,
 Title nvarchar(200) NOT NULL,
 Status varchar(20) NOT NULL DEFAULT 'draft',
 CONSTRAINT PK_Rubric PRIMARY KEY(RubricId),
 CONSTRAINT UQ_Rubric_Scope UNIQUE(SchoolId,RubricId),
 CONSTRAINT FK_Rubric_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 UNIQUE(SchoolId,Code,VersionNo),
 CHECK(VersionNo>0 AND Status IN ('draft','approved','retired'))
);
CREATE TABLE learning.RubricCriterion(
 RubricCriterionId uniqueidentifier NOT NULL CONSTRAINT DF_RubricCriterion_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,
 RubricId uniqueidentifier NOT NULL,
 Code nvarchar(50) NOT NULL,
 Description nvarchar(1000) NOT NULL,
 MaximumScore decimal(9,4) NOT NULL,
 SortOrder smallint NOT NULL,
 CONSTRAINT PK_RubricCriterion PRIMARY KEY(RubricCriterionId),
 CONSTRAINT UQ_RubricCriterion_Scope UNIQUE(SchoolId,RubricCriterionId),
 CONSTRAINT FK_RubricCriterion_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 CONSTRAINT FK_RubricCriterion_Rubric FOREIGN KEY(SchoolId,RubricId) REFERENCES learning.Rubric(SchoolId,RubricId),
 UNIQUE(SchoolId,RubricId,Code),
 UNIQUE(SchoolId,RubricId,RubricCriterionId),
 CHECK(MaximumScore>0 AND SortOrder>=0)
);
CREATE TABLE learning.SupervisoryVisit(
 SupervisoryVisitId uniqueidentifier NOT NULL CONSTRAINT DF_SupervisoryVisit_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,
 RubricId uniqueidentifier NOT NULL,
 EmployeeId uniqueidentifier NOT NULL,
 SupervisorUserId uniqueidentifier NOT NULL,
 ScheduledAtUtc datetime2(3) NOT NULL,
 CompletedAtUtc datetime2(3) NULL,
 Status varchar(20) NOT NULL DEFAULT 'scheduled',
 Recommendations nvarchar(3000) NULL,
 CONSTRAINT PK_SupervisoryVisit PRIMARY KEY(SupervisoryVisitId),
 CONSTRAINT UQ_SupervisoryVisit_Scope UNIQUE(SchoolId,SupervisoryVisitId),
 CONSTRAINT FK_SupervisoryVisit_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 CONSTRAINT FK_SupervisoryVisit_Rubric FOREIGN KEY(SchoolId,RubricId) REFERENCES learning.Rubric(SchoolId,RubricId),
 CONSTRAINT FK_SupervisoryVisit_Employee FOREIGN KEY(SchoolId,EmployeeId) REFERENCES people.EmployeeProfile(SchoolId,EmployeeId),
 CONSTRAINT FK_SupervisoryVisit_Supervisor FOREIGN KEY(SupervisorUserId) REFERENCES security.UserAccount(UserId),
 UNIQUE(SchoolId,SupervisoryVisitId,RubricId),
 CHECK(Status IN ('scheduled','in_progress','completed','cancelled')),
 CHECK((Status='completed' AND CompletedAtUtc IS NOT NULL) OR (Status<>'completed' AND CompletedAtUtc IS NULL))
);
CREATE TABLE learning.VisitRating(
 VisitRatingId uniqueidentifier NOT NULL CONSTRAINT DF_VisitRating_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,
 SupervisoryVisitId uniqueidentifier NOT NULL,
 RubricId uniqueidentifier NOT NULL,
 RubricCriterionId uniqueidentifier NOT NULL,
 Score decimal(9,4) NOT NULL,
 Comment nvarchar(2000) NULL,
 CONSTRAINT PK_VisitRating PRIMARY KEY(VisitRatingId),
 CONSTRAINT UQ_VisitRating_Scope UNIQUE(SchoolId,VisitRatingId),
 CONSTRAINT FK_VisitRating_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 CONSTRAINT FK_VisitRating_Visit FOREIGN KEY(SchoolId,SupervisoryVisitId,RubricId) REFERENCES learning.SupervisoryVisit(SchoolId,SupervisoryVisitId,RubricId),
 CONSTRAINT FK_VisitRating_Criterion FOREIGN KEY(SchoolId,RubricId,RubricCriterionId) REFERENCES learning.RubricCriterion(SchoolId,RubricId,RubricCriterionId),
 UNIQUE(SchoolId,SupervisoryVisitId,RubricCriterionId),
 CHECK(Score>=0)
);
CREATE TABLE assessment.Question(
 QuestionId uniqueidentifier NOT NULL CONSTRAINT DF_Question_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,
 SubjectId uniqueidentifier NOT NULL,
 Code nvarchar(80) NOT NULL,
 VersionNo int NOT NULL,
 Prompt nvarchar(max) NOT NULL,
 QuestionType varchar(20) NOT NULL,
 BloomLevel tinyint NOT NULL,
 AnswerKeyJson nvarchar(max) NOT NULL,
 CreatedByUserId uniqueidentifier NOT NULL,
 CONSTRAINT PK_Question PRIMARY KEY(QuestionId),
 CONSTRAINT UQ_Question_Scope UNIQUE(SchoolId,QuestionId),
 CONSTRAINT FK_Question_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 CONSTRAINT FK_Question_Subject FOREIGN KEY(SchoolId,SubjectId) REFERENCES academic.Subject(SchoolId,SubjectId),
 CONSTRAINT FK_Question_Author FOREIGN KEY(CreatedByUserId) REFERENCES security.UserAccount(UserId),
 UNIQUE(SchoolId,Code,VersionNo),
 CHECK(VersionNo>0 AND BloomLevel BETWEEN 1 AND 6 AND QuestionType IN ('single_choice','multiple_choice','text','numeric')),
 CHECK(ISJSON(AnswerKeyJson)=1)
);
CREATE TABLE assessment.QuestionOption(
 QuestionOptionId uniqueidentifier NOT NULL CONSTRAINT DF_QuestionOption_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,
 QuestionId uniqueidentifier NOT NULL,
 Code nvarchar(30) NOT NULL,
 OptionText nvarchar(2000) NOT NULL,
 SortOrder smallint NOT NULL,
 CONSTRAINT PK_QuestionOption PRIMARY KEY(QuestionOptionId),
 CONSTRAINT UQ_QuestionOption_Scope UNIQUE(SchoolId,QuestionOptionId),
 CONSTRAINT FK_QuestionOption_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 CONSTRAINT FK_QuestionOption_Question FOREIGN KEY(SchoolId,QuestionId) REFERENCES assessment.Question(SchoolId,QuestionId),
 UNIQUE(SchoolId,QuestionId,Code),
 CHECK(SortOrder>=0)
);
CREATE TABLE assessment.Exam(
 ExamId uniqueidentifier NOT NULL CONSTRAINT DF_Exam_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,
 TeachingAssignmentId uniqueidentifier NOT NULL,
 Title nvarchar(200) NOT NULL,
 OpensAtUtc datetime2(3) NOT NULL,
 ClosesAtUtc datetime2(3) NOT NULL,
 DurationMinutes smallint NOT NULL,
 MaximumAttempts smallint NOT NULL,
 Status varchar(20) NOT NULL DEFAULT 'draft',
 CONSTRAINT PK_Exam PRIMARY KEY(ExamId),
 CONSTRAINT UQ_Exam_Scope UNIQUE(SchoolId,ExamId),
 CONSTRAINT FK_Exam_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 CONSTRAINT FK_Exam_Teaching FOREIGN KEY(SchoolId,TeachingAssignmentId) REFERENCES academic.TeachingAssignment(SchoolId,TeachingAssignmentId),
 CHECK(OpensAtUtc<ClosesAtUtc AND DurationMinutes>0 AND MaximumAttempts>0),
 CHECK(Status IN ('draft','published','closed','archived'))
);
CREATE TABLE assessment.ExamQuestion(
 ExamQuestionId uniqueidentifier NOT NULL CONSTRAINT DF_ExamQuestion_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,
 ExamId uniqueidentifier NOT NULL,
 QuestionId uniqueidentifier NOT NULL,
 MaximumScore decimal(9,4) NOT NULL,
 SortOrder smallint NOT NULL,
 CONSTRAINT PK_ExamQuestion PRIMARY KEY(ExamQuestionId),
 CONSTRAINT UQ_ExamQuestion_Scope UNIQUE(SchoolId,ExamQuestionId),
 CONSTRAINT FK_ExamQuestion_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 CONSTRAINT FK_ExamQuestion_Exam FOREIGN KEY(SchoolId,ExamId) REFERENCES assessment.Exam(SchoolId,ExamId),
 CONSTRAINT FK_ExamQuestion_Question FOREIGN KEY(SchoolId,QuestionId) REFERENCES assessment.Question(SchoolId,QuestionId),
 UNIQUE(SchoolId,ExamId,QuestionId),
 UNIQUE(SchoolId,ExamId,ExamQuestionId),
 CHECK(MaximumScore>0 AND SortOrder>=0)
);
CREATE TABLE assessment.ExamAttempt(
 ExamAttemptId uniqueidentifier NOT NULL CONSTRAINT DF_ExamAttempt_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,
 ExamId uniqueidentifier NOT NULL,
 EnrollmentId uniqueidentifier NOT NULL,
 AttemptNo smallint NOT NULL,
 StartedAtUtc datetime2(3) NOT NULL,
 SubmittedAtUtc datetime2(3) NULL,
 Status varchar(20) NOT NULL DEFAULT 'in_progress',
 CONSTRAINT PK_ExamAttempt PRIMARY KEY(ExamAttemptId),
 CONSTRAINT UQ_ExamAttempt_Scope UNIQUE(SchoolId,ExamAttemptId),
 CONSTRAINT FK_ExamAttempt_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 CONSTRAINT FK_ExamAttempt_Exam FOREIGN KEY(SchoolId,ExamId) REFERENCES assessment.Exam(SchoolId,ExamId),
 CONSTRAINT FK_ExamAttempt_Enrollment FOREIGN KEY(SchoolId,EnrollmentId) REFERENCES people.StudentEnrollment(SchoolId,EnrollmentId),
 UNIQUE(SchoolId,ExamId,EnrollmentId,AttemptNo),
 UNIQUE(SchoolId,ExamAttemptId,ExamId),
 CHECK(AttemptNo>0 AND Status IN ('in_progress','submitted','graded','void')),
 CHECK(SubmittedAtUtc IS NULL OR SubmittedAtUtc>=StartedAtUtc)
);
CREATE TABLE assessment.ExamResponse(
 ExamResponseId uniqueidentifier NOT NULL CONSTRAINT DF_ExamResponse_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,
 ExamAttemptId uniqueidentifier NOT NULL,
 ExamId uniqueidentifier NOT NULL,
 ExamQuestionId uniqueidentifier NOT NULL,
 AnswerJson nvarchar(max) NOT NULL,
 Score decimal(9,4) NULL,
 Feedback nvarchar(2000) NULL,
 CONSTRAINT PK_ExamResponse PRIMARY KEY(ExamResponseId),
 CONSTRAINT UQ_ExamResponse_Scope UNIQUE(SchoolId,ExamResponseId),
 CONSTRAINT FK_ExamResponse_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 CONSTRAINT FK_ExamResponse_Attempt FOREIGN KEY(SchoolId,ExamAttemptId,ExamId) REFERENCES assessment.ExamAttempt(SchoolId,ExamAttemptId,ExamId),
 CONSTRAINT FK_ExamResponse_Question FOREIGN KEY(SchoolId,ExamId,ExamQuestionId) REFERENCES assessment.ExamQuestion(SchoolId,ExamId,ExamQuestionId),
 UNIQUE(SchoolId,ExamAttemptId,ExamQuestionId),
 CHECK(ISJSON(AnswerJson)=1 AND (Score IS NULL OR Score>=0))
);
CREATE TABLE operations.OfficeHourSlot(
 OfficeHourSlotId uniqueidentifier NOT NULL CONSTRAINT DF_OfficeHourSlot_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,
 EmployeeId uniqueidentifier NOT NULL,
 StartsAtUtc datetime2(3) NOT NULL,
 EndsAtUtc datetime2(3) NOT NULL,
 Status varchar(20) NOT NULL DEFAULT 'open',
 CONSTRAINT PK_OfficeHourSlot PRIMARY KEY(OfficeHourSlotId),
 CONSTRAINT UQ_OfficeHourSlot_Scope UNIQUE(SchoolId,OfficeHourSlotId),
 CONSTRAINT FK_OfficeHourSlot_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 CONSTRAINT FK_OfficeHourSlot_Employee FOREIGN KEY(SchoolId,EmployeeId) REFERENCES people.EmployeeProfile(SchoolId,EmployeeId),
 CHECK(StartsAtUtc<EndsAtUtc AND Status IN ('open','closed','cancelled'))
);
CREATE TABLE operations.Appointment(
 AppointmentId uniqueidentifier NOT NULL CONSTRAINT DF_Appointment_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,
 OfficeHourSlotId uniqueidentifier NOT NULL,
 GuardianId uniqueidentifier NOT NULL,
 StudentId uniqueidentifier NOT NULL,
 Reason nvarchar(1000) NOT NULL,
 Status varchar(20) NOT NULL DEFAULT 'booked',
 CreatedAtUtc datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
 CONSTRAINT PK_Appointment PRIMARY KEY(AppointmentId),
 CONSTRAINT UQ_Appointment_Scope UNIQUE(SchoolId,AppointmentId),
 CONSTRAINT FK_Appointment_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 CONSTRAINT FK_Appointment_Slot FOREIGN KEY(SchoolId,OfficeHourSlotId) REFERENCES operations.OfficeHourSlot(SchoolId,OfficeHourSlotId),
 CONSTRAINT FK_Appointment_Student FOREIGN KEY(SchoolId,StudentId) REFERENCES people.StudentProfile(SchoolId,StudentId),
 CONSTRAINT FK_Appointment_Guardian FOREIGN KEY(GuardianId) REFERENCES people.GuardianProfile(GuardianId),
 CHECK(Status IN ('booked','completed','cancelled','no_show'))
);
CREATE UNIQUE INDEX UX_Appointment_Slot ON operations.Appointment(SchoolId,OfficeHourSlotId) WHERE Status<>'cancelled';
CREATE TABLE learning.Conversation(
 ConversationId uniqueidentifier NOT NULL CONSTRAINT DF_Conversation_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,
 Subject nvarchar(200) NOT NULL,
 CreatedByUserId uniqueidentifier NOT NULL,
 CreatedAtUtc datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
 CONSTRAINT PK_Conversation PRIMARY KEY(ConversationId),
 CONSTRAINT UQ_Conversation_Scope UNIQUE(SchoolId,ConversationId),
 CONSTRAINT FK_Conversation_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 CONSTRAINT FK_Conversation_Author FOREIGN KEY(CreatedByUserId) REFERENCES security.UserAccount(UserId)
);
CREATE TABLE learning.ConversationMember(
 ConversationMemberId uniqueidentifier NOT NULL CONSTRAINT DF_ConversationMember_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,
 ConversationId uniqueidentifier NOT NULL,
 UserId uniqueidentifier NOT NULL,
 JoinedAtUtc datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
 LeftAtUtc datetime2(3) NULL,
 CONSTRAINT PK_ConversationMember PRIMARY KEY(ConversationMemberId),
 CONSTRAINT UQ_ConversationMember_Scope UNIQUE(SchoolId,ConversationMemberId),
 CONSTRAINT FK_ConversationMember_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 CONSTRAINT FK_ConversationMember_Conversation FOREIGN KEY(SchoolId,ConversationId) REFERENCES learning.Conversation(SchoolId,ConversationId),
 CONSTRAINT FK_ConversationMember_User FOREIGN KEY(UserId) REFERENCES security.UserAccount(UserId),
 UNIQUE(SchoolId,ConversationId,UserId),
 CHECK(LeftAtUtc IS NULL OR LeftAtUtc>=JoinedAtUtc)
);
CREATE TABLE learning.Message(
 MessageId uniqueidentifier NOT NULL CONSTRAINT DF_Message_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,
 ConversationId uniqueidentifier NOT NULL,
 SenderUserId uniqueidentifier NOT NULL,
 Body nvarchar(max) NOT NULL,
 SentAtUtc datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
 AttachmentFileObjectId uniqueidentifier NULL,
 CONSTRAINT PK_Message PRIMARY KEY(MessageId),
 CONSTRAINT UQ_Message_Scope UNIQUE(SchoolId,MessageId),
 CONSTRAINT FK_Message_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 CONSTRAINT FK_Message_Member FOREIGN KEY(SchoolId,ConversationId,SenderUserId) REFERENCES learning.ConversationMember(SchoolId,ConversationId,UserId),
 CONSTRAINT FK_Message_File FOREIGN KEY(SchoolId,AttachmentFileObjectId) REFERENCES core.FileObject(SchoolId,FileObjectId)
);
CREATE TABLE learning.Notification(
 NotificationId uniqueidentifier NOT NULL CONSTRAINT DF_Notification_Id DEFAULT NEWSEQUENTIALID(),
 SchoolId uniqueidentifier NOT NULL,
 RecipientUserId uniqueidentifier NOT NULL,
 Title nvarchar(200) NOT NULL,
 Body nvarchar(2000) NOT NULL,
 CreatedAtUtc datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
 ReadAtUtc datetime2(3) NULL,
 CONSTRAINT PK_Notification PRIMARY KEY(NotificationId),
 CONSTRAINT UQ_Notification_Scope UNIQUE(SchoolId,NotificationId),
 CONSTRAINT FK_Notification_School FOREIGN KEY(SchoolId) REFERENCES core.School(SchoolId),
 CONSTRAINT FK_Notification_Recipient FOREIGN KEY(RecipientUserId) REFERENCES security.UserAccount(UserId),
 CHECK(ReadAtUtc IS NULL OR ReadAtUtc>=CreatedAtUtc)
);
COMMIT;
GO
