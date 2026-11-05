-- Read-only as-built comparison against a clean installation of the reviewed migration files.
SET NOCOUNT ON;
-- Validation databases were removed after successful checks at the user request.
-- Recreate clean/install and restored validation databases explicitly before rerunning.
IF DB_ID(N'Awn_SQLAcceptance_20261031') IS NULL OR DB_ID(N'Awn_RestoreValidation_20261030') IS NULL THROW 53010,'Recreate the isolated clean-install and restore validation databases before comparison. They are not required for Awn runtime.',1;
CREATE TABLE #Signatures(Db sysname,Kind varchar(30),ObjectName nvarchar(512),Definition nvarchar(max));
DECLARE @Db sysname,@Sql nvarchar(max);
DECLARE DbCursor CURSOR LOCAL FAST_FORWARD FOR SELECT name FROM sys.databases WHERE name IN (N'Awn',N'Awn_SQLAcceptance_20261031',N'Awn_RestoreValidation_20261030');
OPEN DbCursor; FETCH NEXT FROM DbCursor INTO @Db;
WHILE @@FETCH_STATUS=0 BEGIN
 SET @Sql=N'USE '+QUOTENAME(@Db)+N';
 INSERT #Signatures SELECT DB_NAME(),''COLUMN'',s.name+''.''+t.name+''.''+c.name,CONCAT(c.column_id,''|'',TYPE_NAME(c.user_type_id),''|'',c.max_length,''|'',c.precision,''|'',c.scale,''|'',c.is_nullable,''|'',c.is_identity,''|'',c.is_computed,''|'',c.collation_name,''|'',cc.definition) FROM sys.tables t JOIN sys.schemas s ON s.schema_id=t.schema_id JOIN sys.columns c ON c.object_id=t.object_id LEFT JOIN sys.computed_columns cc ON cc.object_id=c.object_id AND cc.column_id=c.column_id WHERE t.is_ms_shipped=0;
 INSERT #Signatures SELECT DB_NAME(),''CHECK'',OBJECT_SCHEMA_NAME(parent_object_id)+''.''+OBJECT_NAME(parent_object_id)+''.''+name,CONCAT(definition,''|'',is_disabled,''|'',is_not_trusted) FROM sys.check_constraints;
 INSERT #Signatures SELECT DB_NAME(),''DEFAULT'',OBJECT_SCHEMA_NAME(parent_object_id)+''.''+OBJECT_NAME(parent_object_id)+''.''+name,CONCAT(COL_NAME(parent_object_id,parent_column_id),''|'',definition) FROM sys.default_constraints;
 INSERT #Signatures SELECT DB_NAME(),''INDEX'',OBJECT_SCHEMA_NAME(i.object_id)+''.''+OBJECT_NAME(i.object_id)+''.''+i.name,CONCAT(i.type_desc,''|'',i.is_unique,''|'',i.is_primary_key,''|'',i.is_unique_constraint,''|'',i.is_disabled,''|'',i.filter_definition,''|'',k.Cols) FROM sys.indexes i CROSS APPLY(SELECT STRING_AGG(CONVERT(nvarchar(max),CONCAT(c.name,'':'',ic.key_ordinal,'':'',ic.is_descending_key,'':'',ic.is_included_column)),''|'') WITHIN GROUP(ORDER BY ic.index_column_id) AS Cols FROM sys.index_columns ic JOIN sys.columns c ON c.object_id=ic.object_id AND c.column_id=ic.column_id WHERE ic.object_id=i.object_id AND ic.index_id=i.index_id) k JOIN sys.tables t ON t.object_id=i.object_id WHERE t.is_ms_shipped=0 AND i.index_id>0;
 INSERT #Signatures SELECT DB_NAME(),''FK'',OBJECT_SCHEMA_NAME(f.parent_object_id)+''.''+OBJECT_NAME(f.parent_object_id)+''.''+f.name,CONCAT(OBJECT_SCHEMA_NAME(f.referenced_object_id),''.'',OBJECT_NAME(f.referenced_object_id),''|'',f.delete_referential_action_desc,''|'',f.update_referential_action_desc,''|'',f.is_disabled,''|'',f.is_not_trusted,''|'',k.Cols) FROM sys.foreign_keys f CROSS APPLY(SELECT STRING_AGG(CONVERT(nvarchar(max),CONCAT(COL_NAME(fc.parent_object_id,fc.parent_column_id),'':'',COL_NAME(fc.referenced_object_id,fc.referenced_column_id))),''|'') WITHIN GROUP(ORDER BY fc.constraint_column_id) AS Cols FROM sys.foreign_key_columns fc WHERE fc.constraint_object_id=f.object_id) k;
 INSERT #Signatures SELECT DB_NAME(),''TRIGGER'',OBJECT_SCHEMA_NAME(t.parent_id)+''.''+OBJECT_NAME(t.parent_id)+''.''+t.name,CONCAT(t.is_disabled,''|'',SUBSTRING(m.definition,CHARINDEX(''TRIGGER'',UPPER(m.definition)),LEN(m.definition))) FROM sys.triggers t JOIN sys.sql_modules m ON m.object_id=t.object_id WHERE t.is_ms_shipped=0;
 INSERT #Signatures SELECT DB_NAME(),''MODULE'',SCHEMA_NAME(o.schema_id)+''.''+o.name,SUBSTRING(m.definition,CASE WHEN o.type=''P'' THEN CHARINDEX(''PROCEDURE'',UPPER(m.definition)) ELSE CHARINDEX(''FUNCTION'',UPPER(m.definition)) END,LEN(m.definition)) FROM sys.objects o JOIN sys.sql_modules m ON m.object_id=o.object_id WHERE o.type IN (''P'',''FN'',''IF'',''TF'') AND o.is_ms_shipped=0;
 INSERT #Signatures SELECT DB_NAME(),''SQL_PERMISSION'',CONCAT(USER_NAME(grantee_principal_id),'':'',class,'':'',OBJECT_SCHEMA_NAME(major_id),''.'',OBJECT_NAME(major_id),'':'',minor_id,'':'',permission_name),state_desc FROM sys.database_permissions WHERE class=1;
 INSERT #Signatures SELECT DB_NAME(),''ROLE'',Code,CONCAT(Name,''|'',IsSystemRole) FROM security.Role;
 INSERT #Signatures SELECT DB_NAME(),''PERMISSION'',Code,Description FROM security.Permission;
 INSERT #Signatures SELECT DB_NAME(),''ROLE_PERMISSION'',r.Code+''/''+p.Code,N'''' FROM security.RolePermission rp JOIN security.Role r ON r.RoleId=rp.RoleId JOIN security.Permission p ON p.PermissionId=rp.PermissionId;
 ';
 EXEC sys.sp_executesql @Sql;
 FETCH NEXT FROM DbCursor INTO @Db;
END;
CLOSE DbCursor; DEALLOCATE DbCursor;
IF (SELECT COUNT(DISTINCT Db) FROM #Signatures)<>3 THROW 51311,'One of the comparison databases is missing.',1;
CREATE TABLE #Differences(Db sysname,Side varchar(15),Kind varchar(30),ObjectName nvarchar(512),Definition nvarchar(max));
DECLARE CompareCursor CURSOR LOCAL FAST_FORWARD FOR SELECT DISTINCT Db FROM #Signatures WHERE Db<>N'Awn_SQLAcceptance_20261031';
OPEN CompareCursor; FETCH NEXT FROM CompareCursor INTO @Db;
WHILE @@FETCH_STATUS=0 BEGIN
 INSERT #Differences SELECT @Db,'MissingChanged',a.* FROM (SELECT Kind,ObjectName,Definition FROM #Signatures WHERE Db=N'Awn_SQLAcceptance_20261031' EXCEPT SELECT Kind,ObjectName,Definition FROM #Signatures WHERE Db=@Db) a;
 INSERT #Differences SELECT @Db,'ExtraChanged',a.* FROM (SELECT Kind,ObjectName,Definition FROM #Signatures WHERE Db=@Db EXCEPT SELECT Kind,ObjectName,Definition FROM #Signatures WHERE Db=N'Awn_SQLAcceptance_20261031') a;
 FETCH NEXT FROM CompareCursor INTO @Db;
END;
CLOSE CompareCursor; DEALLOCATE CompareCursor;
SELECT Db,Kind,COUNT(*) AS ObjectsChecked FROM #Signatures GROUP BY Db,Kind ORDER BY Db,Kind;
SELECT Db,Side,Kind,ObjectName,LEFT(Definition,400) AS Definition FROM #Differences;
SELECT COUNT(*) AS DefinitionDifferences FROM #Differences;
IF EXISTS(SELECT 1 FROM #Differences) THROW 51312,'Live/restored schema differs from clean migration installation.',1;
