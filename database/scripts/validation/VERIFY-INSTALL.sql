SET NOCOUNT ON;
IF DB_NAME() NOT IN (N'Awn',N'Awn_InstallValidation_20261030',N'Awn_BusinessRulesValidation_20261030',N'Awn_RestoreValidation_20261030',N'Awn_DeliveryRestore_20261030') THROW 51010, 'Wrong validation database.', 1;
DECLARE @Checks table(Metric nvarchar(100),Actual int,Expected int);
INSERT @Checks
SELECT N'Tables' AS Metric, COUNT(*) AS Actual, 116 AS Expected FROM sys.tables WHERE is_ms_shipped=0
UNION ALL SELECT N'Columns', COUNT(*),933 FROM sys.columns c JOIN sys.tables t ON t.object_id=c.object_id WHERE t.is_ms_shipped=0
UNION ALL SELECT N'PrimaryKeys', COUNT(*),116 FROM sys.key_constraints WHERE type='PK'
UNION ALL SELECT N'UniqueConstraints', COUNT(*),153 FROM sys.key_constraints WHERE type='UQ'
UNION ALL SELECT N'ForeignKeys', COUNT(*),259 FROM sys.foreign_keys
UNION ALL SELECT N'CheckConstraints', COUNT(*),179 FROM sys.check_constraints
UNION ALL SELECT N'NamedDefaults', COUNT(*),236 FROM sys.default_constraints
UNION ALL SELECT N'ExplicitIndexes', COUNT(*),41 FROM sys.indexes WHERE index_id>0 AND is_primary_key=0 AND is_unique_constraint=0 AND object_id IN (SELECT object_id FROM sys.tables WHERE is_ms_shipped=0)
UNION ALL SELECT N'InvalidForeignKeys', COUNT(*),0 FROM sys.foreign_keys WHERE is_disabled=1 OR is_not_trusted=1
UNION ALL SELECT N'InvalidChecks', COUNT(*),0 FROM sys.check_constraints WHERE is_disabled=1 OR is_not_trusted=1
UNION ALL SELECT N'Roles', COUNT(*),12 FROM security.Role
UNION ALL SELECT N'Permissions', COUNT(*),31 FROM security.Permission
UNION ALL SELECT N'Schools', COUNT(*),0 FROM core.School;
SELECT * FROM @Checks;
IF EXISTS(SELECT 1 FROM @Checks WHERE Actual<>Expected) THROW 51320,'Database inventory differs from expected baseline.',1;

;WITH ExpectedColumns AS (
 SELECT s.name AS SchemaName,t.name AS TableName,c.name AS ColumnName,c.column_id,c.system_type_id,c.max_length,c.precision,c.scale,c.is_nullable,c.is_identity,c.is_computed
 FROM Awn.sys.tables t JOIN Awn.sys.schemas s ON s.schema_id=t.schema_id JOIN Awn.sys.columns c ON c.object_id=t.object_id WHERE t.is_ms_shipped=0
), InstalledColumns AS (
 SELECT s.name AS SchemaName,t.name AS TableName,c.name AS ColumnName,c.column_id,c.system_type_id,c.max_length,c.precision,c.scale,c.is_nullable,c.is_identity,c.is_computed
 FROM sys.tables t JOIN sys.schemas s ON s.schema_id=t.schema_id JOIN sys.columns c ON c.object_id=t.object_id WHERE t.is_ms_shipped=0
), Missing AS (SELECT * FROM ExpectedColumns EXCEPT SELECT * FROM InstalledColumns), Extra AS (SELECT * FROM InstalledColumns EXCEPT SELECT * FROM ExpectedColumns)
INSERT @Checks
SELECT N'MissingOrDifferentColumns' AS Metric,COUNT(*) AS Actual,0 AS Expected FROM Missing
UNION ALL SELECT N'ExtraOrDifferentColumns',COUNT(*),0 FROM Extra;
SELECT * FROM @Checks WHERE Metric IN (N'MissingOrDifferentColumns',N'ExtraOrDifferentColumns');
IF EXISTS(SELECT 1 FROM @Checks WHERE Actual<>Expected) THROW 51321,'Column metadata differs from the comparison database.',1;
DBCC CHECKCONSTRAINTS WITH ALL_CONSTRAINTS;
DBCC CHECKDB WITH NO_INFOMSGS;
SELECT N'Validation completed' AS Result;

SELECT name,is_disabled FROM sys.triggers WHERE is_ms_shipped=0;
IF (SELECT COUNT(*) FROM sys.triggers WHERE is_ms_shipped=0 AND is_disabled=0)<>75 THROW 51191,'Expected 75 enabled business triggers.',1;



