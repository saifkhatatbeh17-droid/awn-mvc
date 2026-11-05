SET NOCOUNT ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;
DECLARE @schema sysname,@table sysname,@old sysname,@new sysname,@kind varchar(2),@definition nvarchar(max),@qualified nvarchar(776);
DECLARE names CURSOR LOCAL FAST_FORWARD FOR
SELECT s.name,t.name,o.name,o.type,COALESCE(c.definition,COL_NAME(d.parent_object_id,d.parent_column_id),k.cols)
FROM sys.objects o JOIN sys.tables t ON t.object_id=o.parent_object_id JOIN sys.schemas s ON s.schema_id=t.schema_id
LEFT JOIN sys.check_constraints c ON c.object_id=o.object_id
LEFT JOIN sys.default_constraints d ON d.object_id=o.object_id
OUTER APPLY(SELECT STRING_AGG(CONVERT(nvarchar(max),COL_NAME(ic.object_id,ic.column_id)),N'_') WITHIN GROUP(ORDER BY ic.key_ordinal) cols FROM sys.index_columns ic JOIN sys.key_constraints kc ON kc.parent_object_id=ic.object_id AND kc.unique_index_id=ic.index_id WHERE kc.object_id=o.object_id AND ic.key_ordinal>0) k
WHERE c.is_system_named=1 OR d.is_system_named=1 OR EXISTS(SELECT 1 FROM sys.key_constraints kc WHERE kc.object_id=o.object_id AND kc.is_system_named=1);
OPEN names; FETCH NEXT FROM names INTO @schema,@table,@old,@kind,@definition;
WHILE @@FETCH_STATUS=0 BEGIN
 SET @new=CONVERT(sysname,LEFT(@kind+'_'+@table,95)+'_'+LEFT(CONVERT(varchar(64),HASHBYTES('SHA2_256',@definition),2),16));
 SET @qualified=QUOTENAME(@schema)+N'.'+QUOTENAME(@old);
 IF @old<>@new EXEC sys.sp_rename @objname=@qualified,@newname=@new,@objtype=N'OBJECT';
 FETCH NEXT FROM names INTO @schema,@table,@old,@kind,@definition;
END;
CLOSE names; DEALLOCATE names;
COMMIT;
GO
