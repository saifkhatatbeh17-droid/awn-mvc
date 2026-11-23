const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {contentSha256}=require('../scripts/content-hash.cjs');
const root=path.resolve(__dirname,'..'),manifest=JSON.parse(fs.readFileSync(path.join(root,'docs/database-transfer-manifest.json'),'utf8'));
for(const file of manifest.files)assert.equal(contentSha256(path.join(root,file.path)),file.sha256,file.path);
console.log('PASS '+manifest.files.length+' SQL files and tools match reviewed transfer hashes (line endings normalized).');
