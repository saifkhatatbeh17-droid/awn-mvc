"use strict";
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const ownedTokens = new Map();
const crypto = require("node:crypto");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");

function sqlcmd(database, query) {
  // ODBC sqlcmd may decode piped stdin using the Windows console code page.
  // A BOM-marked input file preserves Arabic SQL literals and backup paths.
  const input = path.join(os.tmpdir(), `awn-qa-${crypto.randomBytes(16).toString('hex')}.sql`);
  try {
    fs.writeFileSync(input, '\uFEFF' + query, 'utf8');
    return execFileSync('sqlcmd', ['-S', 'localhost', '-E', '-C', '-b', '-f', '65001', '-d', database, '-i', input], { encoding: 'utf8', windowsHide: true });
  } finally {
    fs.rmSync(input, { force: true });
  }
}

const root = path.resolve(__dirname, "../..");

function formatTimestamp(d = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return (
    d.getFullYear() +
    pad(d.getMonth() + 1) +
    pad(d.getDate()) +
    "_" +
    pad(d.getHours()) +
    pad(d.getMinutes()) +
    pad(d.getSeconds())
  );
}

function getIsolatedQaDb() {
  const envDb = process.env.AWN_QA_DB;
  if (envDb) {
    assert(
      /^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$/.test(envDb),
      `Refusing to run write tests against non-isolated database: ${envDb}`,
    );
    return { dbName: envDb, owned: false };
  }

  const dbName = `Awn_AcademicQA_${formatTimestamp()}_${crypto.randomBytes(3).toString("hex")}`;
  const backupPath = process.env.AWN_QA_BACKUP;
  assert(backupPath && path.isAbsolute(backupPath), "Set AWN_QA_BACKUP to a verified SQL Server backup path");
  const token = crypto.randomBytes(16).toString("hex");

  const restoreSql = `
SET NOCOUNT ON;
DECLARE @DataPath nvarchar(260) = CONVERT(nvarchar(260), SERVERPROPERTY('InstanceDefaultDataPath'));
DECLARE @LogPath nvarchar(260) = CONVERT(nvarchar(260), SERVERPROPERTY('InstanceDefaultLogPath'));
DECLARE @DataFile nvarchar(260) = @DataPath + N'${dbName}.mdf';
DECLARE @LogFile nvarchar(260) = @LogPath + N'${dbName}_log.ldf';
RESTORE DATABASE [${dbName}]
FROM DISK = N'${backupPath.replace(/'/g, "''")}'
WITH MOVE N'Awn' TO @DataFile,
     MOVE N'Awn_log' TO @LogFile,
     RECOVERY, CHECKSUM;
IF EXISTS (SELECT 1 FROM [${dbName}].sys.extended_properties WHERE class=0 AND name=N'Awn.QaRunToken')
  EXEC [${dbName}].sys.sp_updateextendedproperty @name=N'Awn.QaRunToken',@value=N'${token}';
ELSE EXEC [${dbName}].sys.sp_addextendedproperty @name=N'Awn.QaRunToken',@value=N'${token}';
`;
  sqlcmd('master', restoreSql);

  ownedTokens.set(dbName, token);
  try {
    // Windows PowerShell must initialize its own module search path. Inheriting
    // PowerShell 7's path can make Get-FileHash unavailable in the child process.
    const migrationEnv = { ...process.env };
    delete migrationEnv.PSModulePath;
    execFileSync(process.env.AWN_QA_POWERSHELL || "powershell.exe", [
      "-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
      path.join(root, "scripts/database/migrate.ps1"), "-Database", dbName
    ], { encoding: "utf8", env: migrationEnv, windowsHide: true });
  } catch (error) {
    dropIsolatedQaDb(dbName, true);
    throw error;
  }

  process.env.AWN_QA_DB = dbName;
  return { dbName, owned: true };
}

function dropIsolatedQaDb(dbName, owned) {
  if (!owned || !dbName) return;
  assert(/^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$/.test(dbName));
  const token = ownedTokens.get(dbName);
  assert(token, "Cannot drop a QA database without this process ownership token");
  const dropSql = `
IF DB_ID(N'${dbName}') IS NOT NULL
BEGIN
    IF NOT EXISTS (SELECT 1 FROM [${dbName}].sys.extended_properties WHERE class=0
      AND name=N'Awn.QaRunToken' AND CONVERT(nvarchar(100),value)=N'${token}')
      THROW 52572,'QA ownership token mismatch; cleanup refused.',1;
    ALTER DATABASE [${dbName}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
    DROP DATABASE [${dbName}];
END;
`;
  try {
    sqlcmd('master', dropSql);
  } catch (err) {
    console.warn(`Warning: failed to drop temporary QA database ${dbName}: ${err.message}`);
  }
}

function createRunner() {
  const ctx = getIsolatedQaDb();
  if (ctx.owned) {
    process.on("exit", () => dropIsolatedQaDb(ctx.dbName, true));
  }
  return {
    dbName: ctx.dbName,
    owned: ctx.owned,
    runSql(query) {
      assert.notEqual(ctx.dbName.toLowerCase(), "awn", "NEVER run write tests on primary Awn database!");
      return sqlcmd(ctx.dbName, query);
    },
    cleanup() {
      dropIsolatedQaDb(ctx.dbName, ctx.owned);
    },
  };
}

module.exports = { createRunner };
