// Generated QA evidence stays outside the source tree. Override for CI if needed.
const path = require('node:path');
const reportRoot = path.resolve(process.env.AWN_REPORTS_ROOT || path.join(__dirname, '../../تقارير عون'));
module.exports = Object.freeze({ reportRoot, reportPath: (...parts) => path.join(reportRoot, ...parts) });
