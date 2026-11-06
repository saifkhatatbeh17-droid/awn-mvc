SET NOCOUNT ON;SET XACT_ABORT ON;
IF DB_NAME()<>'Awn_AcademicQA_20261104_225407_125dc8' THROW 52829,'Wrong QA database',1;
DECLARE @blocked bit=0;
BEGIN TRY
 BEGIN TRAN;
 UPDATE assessment.Gradebook SET Status='reviewed',Revision=Revision+1 WHERE GradebookId='f0410000-0000-4000-8000-000000000011' AND Status='submitted';
 ROLLBACK;
END TRY
BEGIN CATCH
 IF @@TRANCOUNT>0 ROLLBACK;
 IF ERROR_NUMBER()<>52822 THROW;
 SET @blocked=1;
END CATCH;
IF @blocked<>1 THROW 52829,'Homeroom gate was bypassed',1;
SELECT 'PASS: SQL transition gate blocks bypass before homeroom approval' AS result;
