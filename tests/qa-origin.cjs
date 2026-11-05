// Only reserved local QA listeners are allowed; production 5065 is excluded.
const assert = require('node:assert/strict');
const port = process.env.AWN_QA_PORT || '5067';
assert(['5067', '5077'].includes(port), 'Unsupported isolated QA port');
module.exports = `http://localhost:${port}`;
