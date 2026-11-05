-- Copy-only delivery backup and isolated restore; never replaces an existing database.
SET NOCOUNT ON;
IF DB_ID(N'Awn_RestoreValidation_20261030') IS NOT NULL THROW 51200,'Restore validation database already exists; stopping.',1;
DECLARE @backupDir nvarchar(4000)=CONVERT(nvarchar(4000),SERVERPROPERTY('InstanceDefaultBackupPath')),
 @dataDir nvarchar(4000)=CONVERT(nvarchar(4000),SERVERPROPERTY('InstanceDefaultDataPath')),
 @logDir nvarchar(4000)=CONVERT(nvarchar(4000),SERVERPROPERTY('InstanceDefaultLogPath'));
IF @backupDir IS NULL OR @dataDir IS NULL OR @logDir IS NULL THROW 51201,'Server storage paths unavailable.',1;
DECLARE @backup nvarchar(4000)=@backupDir+N'\Awn_Delivery_20261030_006_01.bak',
 @data nvarchar(4000)=@dataDir+N'Awn_RestoreValidation_20261030.mdf',
 @log nvarchar(4000)=@logDir+N'Awn_RestoreValidation_20261030_log.ldf';
IF EXISTS(SELECT 1 FROM sys.dm_os_file_exists(@backup) WHERE file_exists=1) THROW 51202,'Backup file exists; choose a new filename.',1;
IF EXISTS(SELECT 1 FROM sys.dm_os_file_exists(@data) WHERE file_exists=1) OR EXISTS(SELECT 1 FROM sys.dm_os_file_exists(@log) WHERE file_exists=1) THROW 51203,'Restore target files exist; stopping.',1;
BACKUP DATABASE [Awn] TO DISK=@backup WITH COPY_ONLY,CHECKSUM,NAME=N'Awn delivery schema 006';
RESTORE VERIFYONLY FROM DISK=@backup WITH FILE=1,CHECKSUM;
RESTORE DATABASE [Awn_RestoreValidation_20261030] FROM DISK=@backup
 WITH FILE=1,MOVE N'Awn' TO @data,MOVE N'Awn_log' TO @log,CHECKSUM,RECOVERY;
SELECT @backup AS BackupFile,@data AS RestoredDataFile,@log AS RestoredLogFile;
