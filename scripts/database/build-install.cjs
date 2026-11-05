"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const root = path.resolve(__dirname, "../.."),
  dir = path.join(root, "database/migrations");
const files = fs
  .readdirSync(dir)
  .filter((n) => /^\d{3}_[a-z_]+\.sql$/.test(n))
  .sort();
if (files.length === 0 || files.some((n, i) => Number(n.slice(0, 3)) !== i + 1))
  throw Error("Expected nonempty contiguous migrations starting at 001.");
const execute = (sql) => " EXEC sys.sp_executesql N'" + sql.replaceAll("'", "''") + "';\n";
// The generated installer owns one transaction. Remove only top-level migration
// BEGIN/COMMIT controls; never change module bodies, quoted SQL or comments.
function installationBatch(sql) {
  const tokens = [];
  let i = 0;
  while (i < sql.length) {
    if (sql.startsWith("--", i)) {
      const end = sql.indexOf("\n", i);
      i = end < 0 ? sql.length : end + 1;
      continue;
    }
    if (sql.startsWith("/*", i)) {
      let depth = 1;
      i += 2;
      while (i < sql.length && depth) {
        if (sql.startsWith("/*", i)) {
          depth++;
          i += 2;
        } else if (sql.startsWith("*/", i)) {
          depth--;
          i += 2;
        } else i++;
      }
      continue;
    }
    if (sql[i] === "'" || sql[i] === '"' || sql[i] === "[") {
      const end = sql[i] === "[" ? "]" : sql[i];
      i++;
      while (i < sql.length) {
        if (sql[i] === end) {
          if (sql[i + 1] === end) {
            i += 2;
            continue;
          }
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (/[a-z_]/i.test(sql[i])) {
      const start = i;
      while (i < sql.length && /[a-z_0-9]/i.test(sql[i])) i++;
      tokens.push({ word: sql.slice(start, i).toUpperCase(), start, end: i });
    } else i++;
  }
  const head = tokens
    .slice(0, 5)
    .map((t) => t.word)
    .join(" ");
  if (/^(?:CREATE OR ALTER|CREATE|ALTER) (?:PROCEDURE|PROC|FUNCTION|TRIGGER)\b/.test(head)) return sql;
  const cuts = [];
  for (let n = 0; n < tokens.length; n++) {
    const t = tokens[n],
      next = tokens[n + 1];
    if (t.word === "BEGIN" && ["TRANSACTION", "TRAN"].includes(next?.word)) {
      let end = next.end;
      if (sql[end] === ";") end++;
      cuts.push([t.start, end]);
      n++;
    } else if (t.word === "COMMIT") {
      let end = t.end;
      if (["TRANSACTION", "TRAN"].includes(next?.word)) {
        end = next.end;
        n++;
      }
      if (sql[end] === ";") end++;
      cuts.push([t.start, end]);
    }
  }
  for (const [start, end] of cuts.reverse()) sql = sql.slice(0, start) + sql.slice(end);
  return sql;
}
let output = `-- Generated from immutable migrations. Entire empty installation and ledger are atomic.
-- Use the migration runner to upgrade an existing database.
USE [Awn];
GO
SET ANSI_NULLS ON;SET QUOTED_IDENTIFIER ON;SET ANSI_PADDING ON;SET ANSI_WARNINGS ON;
SET ARITHABORT ON;SET CONCAT_NULL_YIELDS_NULL ON;SET NUMERIC_ROUNDABORT OFF;SET XACT_ABORT ON;
DECLARE @ExpectedDatabase sysname=N'Awn';
IF DB_NAME()<>@ExpectedDatabase THROW 52568,'Select the expected empty database.',1;
IF EXISTS(SELECT 1 FROM sys.tables WHERE is_ms_shipped=0) THROW 52569,'Installer requires an empty database; use migrations for upgrades.',1;
BEGIN TRY
 BEGIN TRANSACTION;
`;
output += execute("IF SCHEMA_ID(N'core') IS NULL EXEC(N'CREATE SCHEMA core AUTHORIZATION dbo');");
output += execute(
  "CREATE TABLE core.SchemaMigration(Version int NOT NULL CONSTRAINT PK_SchemaMigration PRIMARY KEY,FileName nvarchar(180) NOT NULL,FileHash binary(32) NOT NULL,AppliedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_SchemaMigration_Applied DEFAULT SYSUTCDATETIME(),ApplicationMode varchar(12) NOT NULL CONSTRAINT CK_SchemaMigration_Mode CHECK(ApplicationMode IN ('executed','adopted')));",
);
for (const file of files) {
  const bytes = fs.readFileSync(path.join(dir, file)),
    hash = crypto.createHash("sha256").update(bytes).digest("hex");
  output += " -- BEGIN " + file + "\n";
  for (const batch of bytes
    .toString("utf8")
    .replace(/^\uFEFF/, "")
    .split(/^\s*GO\s*(?:--[^\r\n]*)?\r?$/im))
    if (batch.trim()) output += execute(installationBatch(batch));
  output += execute(
    `INSERT core.SchemaMigration(Version,FileName,FileHash,ApplicationMode) VALUES(${Number(file.slice(0, 3))},N'${file}',0x${hash},'executed');`,
  );
}
output += ` IF @@TRANCOUNT<>1 THROW 52570,'Unexpected installation transaction depth.',1;
 COMMIT;
END TRY
BEGIN CATCH
 IF @@TRANCOUNT>0 ROLLBACK;
 THROW;
END CATCH;
`;
fs.mkdirSync(path.join(root, "database/scripts"), { recursive: true });
fs.writeFileSync(path.join(root, "database/scripts/INSTALL-AWN.sql"), output, "utf8");
console.log(`Built atomic installer from ${files.length} immutable migrations.`);
