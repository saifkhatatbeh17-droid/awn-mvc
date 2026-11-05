SET NOCOUNT ON;
SELECT
 JSON_QUERY((SELECT s.name AS [schema],t.name,
 JSON_QUERY((SELECT c.name,ty.name AS [type],c.max_length,c.precision,c.scale,c.is_nullable,c.is_identity,c.is_computed,
 CONVERT(bit,CASE WHEN EXISTS(SELECT 1 FROM sys.index_columns ic JOIN sys.indexes i ON i.object_id=ic.object_id AND i.index_id=ic.index_id WHERE ic.object_id=c.object_id AND ic.column_id=c.column_id AND i.is_primary_key=1) THEN 1 ELSE 0 END) AS is_primary_key
 FROM sys.columns c JOIN sys.types ty ON ty.user_type_id=c.user_type_id WHERE c.object_id=t.object_id ORDER BY c.column_id FOR JSON PATH)) AS columns
 FROM sys.tables t JOIN sys.schemas s ON s.schema_id=t.schema_id WHERE t.is_ms_shipped=0 ORDER BY s.name,t.name FOR JSON PATH)) AS tables,
 JSON_QUERY((SELECT fk.name,SCHEMA_NAME(ct.schema_id)+'.'+ct.name AS child,SCHEMA_NAME(pt.schema_id)+'.'+pt.name AS parent,fk.delete_referential_action_desc AS onDelete,fk.update_referential_action_desc AS onUpdate,
 JSON_QUERY((SELECT cc.name AS childColumn,pc.name AS parentColumn,cc.is_nullable AS nullable FROM sys.foreign_key_columns fkc JOIN sys.columns cc ON cc.object_id=fkc.parent_object_id AND cc.column_id=fkc.parent_column_id JOIN sys.columns pc ON pc.object_id=fkc.referenced_object_id AND pc.column_id=fkc.referenced_column_id WHERE fkc.constraint_object_id=fk.object_id ORDER BY fkc.constraint_column_id FOR JSON PATH)) AS columns
 FROM sys.foreign_keys fk JOIN sys.tables ct ON ct.object_id=fk.parent_object_id JOIN sys.tables pt ON pt.object_id=fk.referenced_object_id ORDER BY child,fk.name FOR JSON PATH)) AS foreignKeys
FOR JSON PATH,WITHOUT_ARRAY_WRAPPER;
