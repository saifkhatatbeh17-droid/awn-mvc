SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;
ALTER TABLE assessment.Exam ADD ExamKind varchar(20) NOT NULL CONSTRAINT DF_Exam_Kind DEFAULT 'quiz';
ALTER TABLE assessment.GradeItem ADD SourceExamId uniqueidentifier NULL;
GO
ALTER TABLE assessment.Exam ADD CONSTRAINT CK_Exam_Kind CHECK(ExamKind IN('quiz','month1','month2','final_exam'));
ALTER TABLE assessment.GradeItem ADD CONSTRAINT FK_GradeItem_SourceExam FOREIGN KEY(SchoolId,SourceExamId) REFERENCES assessment.Exam(SchoolId,ExamId);
COMMIT;
GO
