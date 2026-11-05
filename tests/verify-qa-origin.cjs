const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const helper = require.resolve('./qa-origin.cjs');
for (const port of [undefined, '5067', '5077', '5065', '80', '5077/path', '']) {
  const env = { ...process.env };
  if (port === undefined) delete env.AWN_QA_PORT;
  else env.AWN_QA_PORT = port;
  const result = spawnSync(process.execPath, ['-e', `process.stdout.write(require(${JSON.stringify(helper)}))`], { env, encoding: 'utf8' });
  const allowed = port === undefined || port === '' || port === '5067' || port === '5077';
  assert.equal(result.status === 0, allowed, `QA port ${port}`);
  if (allowed) assert.equal(result.stdout, `http://localhost:${port || '5067'}`);
}
console.log('PASS QA origin: reserved listeners accepted; production and malformed ports rejected');
