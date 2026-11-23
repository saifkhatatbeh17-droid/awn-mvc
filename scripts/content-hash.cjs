// SHA-256 of a reviewed file that is the same on every checkout.
// Git may write text files with CRLF (core.autocrlf=true on Windows) or LF, so text files are hashed
// with CRLF folded to LF: the form git stores. Other files are hashed byte for byte.
// Migration ledgers (core.SchemaMigration) keep raw-byte hashes; see scripts/database/migrate.ps1.
"use strict";
const fs = require("node:fs"), crypto = require("node:crypto");

const TEXT = /\.(sql|cjs|mjs|js|css|html|cshtml|cs|csproj|json|md|ps1|txt|svg|xml|csv|ya?ml)$/i;

function normalizeLineEndings(bytes) {
  const out = Buffer.allocUnsafe(bytes.length);
  let length = 0;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] === 0x0d && bytes[i + 1] === 0x0a) continue; // UTF-8 never uses 0x0D/0x0A inside a character
    out[length++] = bytes[i];
  }
  return out.subarray(0, length);
}

function contentSha256(file) {
  const bytes = fs.readFileSync(file);
  return crypto.createHash("sha256").update(TEXT.test(file) ? normalizeLineEndings(bytes) : bytes).digest("hex");
}

module.exports = { contentSha256, normalizeLineEndings };
