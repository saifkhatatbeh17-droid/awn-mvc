const { reportRoot: awnReportRoot } = require("../../scripts/output-paths.cjs");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const root = path.resolve(__dirname, "../.."),
  base = process.env.AWN_REAL_QA_URL || "http://localhost:5065";
assert.equal(new URL(base).hostname, "localhost");
const password = fs
  .readFileSync(process.env.AWN_ADMIN_CREDENTIAL_FILE, "utf8")
  .match(/^Password: (.+)$/m)[1]
  .trim();
const staff = {
  school_admin: "school.admin",
  hr_officer: "hr.officer",
  admissions_officer: "admissions",
  finance_officer: "finance",
  payroll_officer: "payroll",
  receptionist: "reception",
  service_staff: "services",
  clinic_staff: "clinic",
  transport_officer: "transport",
};
const others = {
  admin: "awn.admin",
  principal: "principal",
  supervisor: "supervisor",
  teacher: "teacher",
  student: "student",
  parent: "parent",
  organization_owner: "owner",
};
let checks = 0;
function eq(a, b, label) {
  assert.equal(a, b, label);
  checks++;
}
async function verify(role, username, isStaff) {
  const jar = new Map();
  let csrf = "";
  const request = async (p, o = {}) => {
    const res = await fetch(base + p, {
      ...o,
      redirect: "manual",
      headers: { ...o.headers, Cookie: [...jar].map(([k, v]) => k + "=" + v).join("; ") },
    });
    for (const c of res.headers.getSetCookie()) {
      const x = c.split(";")[0],
        i = x.indexOf("=");
      jar.set(x.slice(0, i), x.slice(i + 1));
    }
    csrf = res.headers.get("X-XSRF-TOKEN") || csrf;
    return res;
  };
  const send = (p, b) =>
    request(p, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-XSRF-TOKEN": csrf },
      body: JSON.stringify(b),
    });
  const login = await request("/index.html");
  csrf = (await login.text()).match(/name="awn-csrf-token" content="([^"]+)"/)[1];
  const response = await send("/api/auth/login", { username, password });
  eq(response.status, 200, username + " login");
  eq((await response.json()).data.user.role, role, username + " role");
  const portal = await request("/operations-dashboard.html");
  eq(portal.status, isStaff ? 200 : 403, username + " portal authorization");
  const legacy = await request("/" + role + "-dashboard.html");
  eq(legacy.status, isStaff ? 302 : 200, username + " legacy");
  if (isStaff) {
    eq(legacy.headers.get("location"), "/operations-dashboard.html", username + " canonical redirect");
    eq((await portal.text()).includes("data-ops-active-role"), true, username + " active department badge");
    const workspace = await request("/api/workspace");
    eq(workspace.status, 200, username + " workspace");
    const data = (await workspace.json()).data;
    eq(data.role, role, username + " scoped workspace");
    eq(data.portal, "operations", username + " portal type");
    eq(
      data.modules.every(
        (m) => m.group === (m.id.startsWith("own-") || m.id === "profile" ? "personal" : "department"),
      ),
      true,
      username + " module grouping",
    );
    const wrong = role === "hr_officer" ? "finance_officer" : "hr_officer";
    eq(
      (await request("/" + wrong + "-dashboard.html")).status,
      403,
      username + " cross-department legacy denied",
    );
  }
  if (role === "finance_officer" || role === "principal") {
    const me = await (await request("/api/auth/me")).json();
    const fp = "/api/finance/" + me.data.user.schoolId;
    const cat = await request(fp + "/catalog");
    eq(cat.status, 200, username + " live finance catalog");
    const data = (await cat.json()).data;
    eq(data.canManage, role === "finance_officer", username + " finance prepare separation");
    eq(data.canApprove, role === "finance_officer", username + " finance approve separation");
    eq((await request(fp + "/accounts")).status, 200, username + " live financial accounts");
  }
  if(["teacher","supervisor","student"].includes(role)){
    const me=(await (await request('/api/auth/me')).json()).data.user;
    const p='/api/assessment/'+me.schoolId;
    eq((await request(p+'/exams')).status,200,username+' live exam list');
    eq((await request(p+'/questions')).status,role==='student'?403:200,username+' question key isolation');
    if(role==='teacher')eq((await request(p+'/subjects')).status,200,'Teacher subject options');
  }
  const meLearning=(await (await request('/api/auth/me')).json()).data.user;
  if(meLearning.schoolId){for(const kind of ['assignments','resources'])eq((await request('/api/learning/'+meLearning.schoolId+'/'+kind)).status,['teacher','student'].includes(role)?200:403,username+' live '+kind+' boundaries');}
  eq((await send("/api/auth/logout", {})).status, 204, username + " logout");
}
(async () => {
  for (const [role, u] of Object.entries(staff)) await verify(role, u, true);
  for (const [role, u] of Object.entries(others)) await verify(role, u, false);
  const result = {
    verifiedAt: new Date().toISOString(),
    base,
    scope:
      "Read-only real-account authentication, canonical routing and role-scoped modules. No account, grant or domain data changed.",
    accounts: 16,
    staffAccounts: 9,
    checks,
    result: "PASS",
  };
  fs.mkdirSync(path.join(awnReportRoot, "qa/learning-027"), { recursive: true });
  fs.writeFileSync(
    path.join(awnReportRoot, "qa/learning-027/real-account-smoke.json"),
    JSON.stringify(result, null, 2) + "\n",
  );
  console.log("PASS " + checks + " live account checks (16 accounts).");
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
