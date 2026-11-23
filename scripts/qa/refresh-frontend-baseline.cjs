// Refreshes docs/frontend-migration-manifest.json after an intentional UI change.
// Requires the "Awn MVC" demo profile running (default http://localhost:5063, or MVC_URL).
// Usage: node scripts/qa/refresh-frontend-baseline.cjs "short description of the reviewed change"
"use strict";
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const { JSDOM } = require("jsdom");
const { contentSha256 } = require("../content-hash.cjs");
const root = path.resolve(__dirname, "../..");
const base = process.env.MVC_URL || "http://localhost:5063";
const scope = process.argv[2];
if (!scope) throw Error("Describe the reviewed change as the first argument.");
const file = path.join(root, "docs/frontend-migration-manifest.json");
const raw = fs.readFileSync(file);
const manifest = JSON.parse(raw);
const sha = data => crypto.createHash("sha256").update(data).digest("hex");
// Same normalization as tests/verify-migration.cjs.
const normalize = html => {
  const document = new JSDOM(html).window.document;
  document.querySelector('meta[name="awn-demo-mode"]').content = "false";
  document.querySelector('meta[name="awn-api-base-url"]').content = "";
  const walk = node => node.nodeType === 3 ? (node.textContent.trim() ? ["text", node.textContent.trim()] : null)
    : node.nodeType === 1 ? [node.tagName, [...node.attributes].map(a => [a.name, a.value]).sort(), [...node.childNodes].map(walk).filter(Boolean)] : null;
  return walk(document.documentElement);
};
(async () => {
  for (const page of manifest.pages) {
    const response = await fetch(base + page.route);
    if (response.status !== 200) throw Error(page.route + " returned " + response.status);
    page.domSha256 = sha(JSON.stringify(normalize(await response.text())));
  }
  manifest.assets = manifest.assets
    .filter(asset => fs.existsSync(path.join(root, "awn-mvc/wwwroot", asset.path)))
    .map(asset => ({ ...asset, sha256: contentSha256(path.join(root, "awn-mvc/wwwroot", asset.path)) }));
  manifest.previousManifestSha256 = sha(raw);
  manifest.updatedAt = new Date().toISOString();
  manifest.scope = scope;
  fs.writeFileSync(file, JSON.stringify(manifest, null, 2) + "\n");
  console.log(`Updated ${manifest.pages.length} page fingerprints and ${manifest.assets.length} asset hashes.`);
})().catch(error => { console.error(error); process.exitCode = 1; });
