const { reportRoot: awnReportRoot } = require("../../scripts/output-paths.cjs");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto");
const root = path.resolve(__dirname, "../.."),
  base = process.env.AWN_ROLE_QA_URL || "http://localhost:5067";
const state = JSON.parse(
  fs.readFileSync(path.join(awnReportRoot, "artifacts/academic-qa-context.json"), "utf8").replace(/^\uFEFF/, ""),
);
assert(/^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$/.test(state.Database));
const school = state.PrimarySchoolId,
  other = state.OtherSchoolId;
const password = fs
  .readFileSync(process.env.AWN_ADMIN_CREDENTIAL_FILE, "utf8")
  .match(/^Password: (.+)$/m)[1]
  .trim();
let checks = 0;
async function expect(r, status, label) {
  const raw = await r.text();
  assert.equal(r.status, status, label + ": " + raw);
  checks++;
  return raw && r.headers.get("content-type")?.includes("application/json") ? JSON.parse(raw) : raw;
}
function client() {
  let jar = new Map(),
    csrf = "";
  return {
    async request(p, o = {}) {
      const r = await fetch(base + p, {
        ...o,
        redirect: "manual",
        headers: { Cookie: [...jar].map(([k, v]) => k + "=" + v).join("; "), ...o.headers },
      });
      for (const c of r.headers.getSetCookie()) {
        const a = c.split(";")[0],
          i = a.indexOf("=");
        jar.set(a.slice(0, i), a.slice(i + 1));
      }
      csrf = r.headers.get("X-XSRF-TOKEN") || csrf;
      return r;
    },
    send(p, b, m = "POST") {
      return this.request(p, {
        method: m,
        headers: { "Content-Type": "application/json", "X-XSRF-TOKEN": csrf },
        body: JSON.stringify(b),
      });
    },
    async data(p) {
      return (await expect(await this.request(p), 200, p)).data;
    },
    async login(username) {
      csrf = (await (await this.request("/index.html")).text()).match(
        /name="awn-csrf-token" content="([^"]+)"/,
      )[1];
      await expect(await this.send("/api/auth/login", { username, password }), 200, "login " + username);
    },
    async logout() {
      return expect(await this.send("/api/auth/logout", {}), 204, "logout");
    },
  };
}
const person = (id, n) => ({
  givenName: "Role QA",
  familyName: n,
  number: "ROLE-" + n + "-" + crypto.randomBytes(3).toString("hex"),
  status: "active",
  accountId: id,
});
(async () => {
  const rootClient = client();
  await expect(await rootClient.request("/api/workspace"), 401, "Anonymous workspace denied");
  await expect(
    await rootClient.request("/operations-dashboard.html"),
    302,
    "Anonymous portal requires login",
  );
  await rootClient.login("awn.admin");
  await expect(
    await rootClient.request("/operations-dashboard.html"),
    403,
    "Technical admin has separate portal",
  );
  assert.equal((await rootClient.data("/api/academic/qa-context")).database, state.Database);
  checks++;
  for (const p of [
    `/api/people/${school}/employees`,
    `/api/people/${school}/students`,
    `/api/enrollments/${school}`,
    `/api/school-links/${school}/guardians`,
    `/api/school-links/${school}/teaching`,
    `/api/academic/${school}/years`,
    `/api/timetable/${school}/periods`,
    `/api/workflows/leaves?schoolId=${school}`,
    `/api/attendance/staff?schoolId=${school}`,
  ])
    await expect(await rootClient.request(p), 403, "Technical admin cannot operate " + p);
  const roles = [
    "school_admin",
    "hr_officer",
    "admissions_officer",
    "finance_officer",
    "payroll_officer",
    "receptionist",
    "service_staff",
    "clinic_staff",
    "transport_officer",
  ];
  const users = {},
    clients = {};
  const suffix = crypto.randomBytes(4).toString("hex");
  for (const role of roles) {
    const username = "role.qa." + role + "." + suffix;
    const result = await expect(
      await rootClient.send("/api/admin/users", {
        name: "Role QA " + role,
        username,
        role,
        scope: "school:" + school,
      }),
      201,
      "Create scoped " + role,
    );
    users[role] = { id: result.data.user.id, username };
    const c = client();
    await c.login(username);
    clients[role] = c;
    assert.equal((await c.data("/api/auth/me")).user.role, role);
    checks++;
    await expect(await c.request("/admin-dashboard.html"), 403, "Role has no technical dashboard");
    const legacy = await c.request("/" + role + "-dashboard.html");
    assert.equal(legacy.headers.get("location"), "/operations-dashboard.html");
    checks++;
    await expect(legacy, 302, "Legacy operational link redirects to the shared portal");
    await expect(await c.request("/operations-dashboard.html"), 200, "Shared operations portal");
    await expect(await c.request("/api/admin/users"), 403, "No account administration");
    await expect(
      await c.request(`/api/people/${other}/employees`),
      role === "hr_officer" ? 404 : 403,
      "No cross-department/cross-school read",
    );
  }
  const modules = {};
  for (const role of roles) {
    const d = await clients[role].data("/api/workspace");
    assert.equal(d.schoolId, school);
    checks++;
    modules[role] = d.modules.map((m) => m.id);
  }
  assert(
    modules.hr_officer.includes("employees") &&
      modules.hr_officer.includes("staff") &&
      !modules.hr_officer.includes("students"),
  );
  checks++;
  assert(
    modules.admissions_officer.includes("students") &&
      modules.admissions_officer.includes("enrollments") &&
      !modules.admissions_officer.includes("employees"),
  );
  checks++;
  assert(
    modules.school_admin.includes("academic") &&
      modules.school_admin.includes("teaching") &&
      !modules.school_admin.includes("employees") &&
      !modules.school_admin.includes("enrollments"),
  );
  checks++;
  for (const role of [
    "finance_officer",
    "payroll_officer",
    "receptionist",
    "service_staff",
    "clinic_staff",
    "transport_officer",
  ]) {
    assert.deepEqual(
      modules[role].sort(),
      [
        "own-attendance",
        "own-balances",
        "own-leaves",
        "profile",
        ...(role === "finance_officer" ? ["circulars", "finance"] : role === "payroll_officer" ? ["contracts", "payroll"] : role === "receptionist" ? ["admissions", "appointments", "circulars", "visitors"] : role === "clinic_staff" ? ["circulars", "clinic"] : role === "transport_officer" ? ["circulars", "transport"] : []),
        "own-payslips",
      ].sort(),
    );
    checks++;
  }
  const hr = clients.hr_officer,
    admissions = clients.admissions_officer,
    setup = clients.school_admin,
    service = clients.service_staff,
    finance = clients.finance_officer;
  await hr.data(`/api/people/${school}/employees`);
  await expect(await hr.request(`/api/people/${school}/students`), 403, "HR cannot read student profiles");
  await expect(await hr.request(`/api/people/${school}/guardians`), 403, "HR cannot read guardian profiles");
  await admissions.data(`/api/people/${school}/students`);
  await admissions.data(`/api/people/${school}/guardians`);
  await expect(await admissions.request(`/api/people/${school}/employees`), 403, "Admissions cannot read HR");
  await expect(await finance.request(`/api/people/${school}/employees`), 403, "Finance cannot read HR");
  await expect(await finance.request(`/api/enrollments/${school}`), 403, "Finance cannot operate admissions");
  await expect(
    await clients.payroll_officer.request(`/api/people/${school}/employees`),
    403,
    "Payroll does not inherit full HR",
  );
  const employees = {};
  for (const role of ["hr_officer", "service_staff", "finance_officer"]) {
    const candidate = (
      await hr.data(`/api/people/${school}/employees/accounts?search=${users[role].username}`)
    ).records.find((r) => r.id === users[role].id);
    assert(candidate);
    checks++;
    employees[role] = (
      await expect(
        await hr.send(`/api/people/${school}/employees`, {
          ...person(users[role].id, role),
          personRevision: candidate.personRevision,
        }),
        201,
        "HR creates employee " + role,
      )
    ).data.id;
  }
  await expect(
    await admissions.send(`/api/people/${school}/employees`, person(null, "forbidden")),
    403,
    "Admissions cannot create employee",
  );
  assert.equal(
    (await service.data("/api/workspace/profile")).profile.code.startsWith("ROLE-service_staff"),
    true,
  );
  checks++;
  await expect(
    await service.request(`/api/workspace/profile?employeeId=${employees.hr_officer}`),
    200,
    "Own profile ignores injected employee id",
  );
  assert.equal(
    (await service.data(`/api/workspace/profile?employeeId=${employees.hr_officer}`)).profile.name,
    "Role QA service_staff",
  );
  checks++;
  const createLeave = async (c, reason) =>
    (
      await expect(
        await c.send(`/api/workflows/leaves?schoolId=${school}`, {
          leaveType: "personal",
          startDate: "2026-11-02",
          endDate: "2026-11-02",
          reason,
        }),
        201,
        "Employee self-service leave",
      )
    ).data.id;
  const serviceLeave = await createLeave(service, "Services personal request"),
    financeLeave = await createLeave(finance, "Finance personal request"),
    hrLeave = await createLeave(hr, "HR own request");
  let own = await service.data(`/api/workflows/leaves?schoolId=${school}`);
  assert.deepEqual(
    own.records.map((r) => r.id),
    [serviceLeave],
  );
  checks++;
  own = await service.data(`/api/workflows/leaves?schoolId=${school}&ownOnly=false`);
  assert.deepEqual(
    own.records.map((r) => r.id),
    [serviceLeave],
  );
  checks++;
  const hrAll = await hr.data(`/api/workflows/leaves?schoolId=${school}`);
  assert(
    hrAll.records.some((r) => r.id === financeLeave) && hrAll.records.some((r) => r.id === serviceLeave),
  );
  checks++;
  own = await hr.data(`/api/workflows/leaves?schoolId=${school}&ownOnly=true`);
  assert.deepEqual(
    own.records.map((r) => r.id),
    [hrLeave],
  );
  checks++;
  const hrow = own.records[0];
  await expect(
    await hr.send(`/api/workflows/leaves/${hrLeave}/decision?schoolId=${school}`, {
      action: "approved",
      revision: hrow.revision,
      note: "Forbidden self approval",
    }),
    403,
    "HR cannot approve own request",
  );
  let row = hrAll.records.find((r) => r.id === serviceLeave);
  await expect(
    await finance.send(`/api/workflows/leaves/${serviceLeave}/decision?schoolId=${school}`, {
      action: "approved",
      revision: row.revision,
      note: "Forbidden department decision",
    }),
    403,
    "Finance cannot approve leave",
  );
  await expect(
    await hr.send(`/api/workflows/leaves/${serviceLeave}/decision?schoolId=${school}`, {
      action: "approved",
      revision: row.revision,
      note: "Approved by HR",
    }),
    200,
    "HR approves other employee",
  );
  const balance = (
    await expect(
      await hr.send(`/api/workflows/leave-balances?schoolId=${school}`, {
        employeeId: employees.service_staff,
        leaveType: "annual",
        periodStart: "2026-01-01",
        periodEnd: "2026-12-31",
        entitledDays: 5,
        note: "Configured QA policy",
      }),
      201,
      "HR configures balance",
    )
  ).data.id;
  assert.equal(
    (await service.data(`/api/workflows/leave-balances?schoolId=${school}`)).records[0].id,
    balance,
  );
  checks++;
  assert.equal((await finance.data(`/api/workflows/leave-balances?schoolId=${school}`)).records.length, 0);
  checks++;
  assert.equal(
    (await hr.data(`/api/workflows/leave-balances?schoolId=${school}&ownOnly=true`)).canManage,
    false,
  );
  checks++;
  await hr.data(`/api/attendance/staff?schoolId=${school}`);
  await expect(
    await admissions.request(`/api/attendance/staff?schoolId=${school}`),
    403,
    "Admissions cannot read staff attendance",
  );
  await expect(
    await hr.request(`/api/attendance/classes?schoolId=${school}`),
    403,
    "HR cannot read classroom rosters",
  );
  const staffDate = "2026-10-26";
  let staffRows = (await hr.data(`/api/attendance/staff?schoolId=${school}&date=${staffDate}`)).records;
  for (const [role, status] of [
    ["service_staff", "absent"],
    ["hr_officer", "present"],
  ]) {
    const record = staffRows.find((r) => r.employeeId === employees[role]);
    await expect(
      await hr.send(
        `/api/attendance/staff/${employees[role]}?schoolId=${school}&date=${staffDate}`,
        { status, revision: record.revision, note: "QA staff attendance" },
        "PUT",
      ),
      200,
      "HR records staff attendance",
    );
  }
  const myAttendance = await service.data(
    `/api/workspace/attendance?from=${staffDate}&to=${staffDate}&employeeId=${employees.hr_officer}`,
  );
  assert.equal(myAttendance.records.length, 1);
  assert.equal(myAttendance.records[0].status, "absent");
  checks += 2;
  await expect(
    await service.request(`/api/workspace/attendance?from=2026-01-01&to=2026-12-31`),
    400,
    "Bounded personal attendance query",
  );
  const year = (
    await expect(
      await setup.send(`/api/academic/${school}/years`, {
        name: "Role QA year",
        code: "ROLE-" + suffix,
        startDate: "2026-09-01",
        endDate: "2027-06-30",
        status: "planned",
      }),
      201,
      "School setup creates year",
    )
  ).data.id;
  await admissions.data(`/api/enrollments/${school}/options/years`);
  await setup.data(`/api/enrollments/${school}/options/classes?yearId=${year}`);
  await setup.data(`/api/school-links/${school}/teaching`);
  await admissions.data(`/api/school-links/${school}/guardians`);
  await expect(
    await admissions.request(`/api/school-links/${school}/teaching`),
    403,
    "Admissions cannot manage teaching",
  );
  await expect(
    await setup.request(`/api/school-links/${school}/guardians`),
    403,
    "Setup does not inherit family rights",
  );
  await expect(
    await setup.request(`/api/people/${other}/students`),
    403,
    "Setup cannot read unrelated profiles",
  );
  await expect(await admissions.request(`/api/enrollments/${other}`), 404, "Admissions school scope");
  const rootGrants = await rootClient.data("/api/auth/contexts");
  const extra = (
    await expect(
      await rootClient.send(`/api/admin/access?schoolId=${school}`, {
        userId: (await rootClient.data("/api/auth/me")).user.id,
        role: "school_admin",
        note: "Explicit scoped setup grant QA",
      }),
      201,
      "Explicit school context",
    )
  ).data.id;
  await expect(
    await rootClient.send("/api/auth/contexts", { grantId: extra }),
    200,
    "Switch to scoped school setup",
  );
  await rootClient.data(`/api/academic/${school}/years`);
  await expect(
    await rootClient.request("/api/admin/users"),
    403,
    "Scoped context cannot retain global privileges",
  );
  await expect(
    await rootClient.send("/api/auth/contexts", { grantId: rootGrants.currentGrantId }),
    200,
    "Return to technical context",
  );
  await expect(
    await rootClient.request(`/api/academic/${school}/years`),
    403,
    "Technical context cannot retain school privileges",
  );
  const contexts = await hr.data("/api/auth/contexts");
  await expect(
    await finance.send("/api/auth/contexts", { grantId: contexts.currentGrantId }),
    404,
    "Cannot switch into another employee grant",
  );
  await expect(
    await rootClient.send(`/api/admin/access/${contexts.currentGrantId}/revoke?schoolId=${school}`, {
      note: "QA revoke HR access",
    }),
    200,
    "Revoke HR grant",
  );
  await expect(await hr.request("/api/workspace"), 401, "Revoked HR session rejected");
  await expect(
    await rootClient.send(`/api/admin/access?schoolId=${school}`, {
      userId: users.hr_officer.id,
      role: "hr_officer",
      note: "Restore QA HR access for UI tests",
    }),
    201,
    "Reinstate QA HR grant",
  );
  await expect(
    await rootClient.send(`/api/admin/access?schoolId=${school}`, {
      userId: users.hr_officer.id,
      role: "finance_officer",
      note: "QA-only second department for unified portal switch tests",
    }),
    201,
    "Second department on QA user",
  );
  await expect(await admissions.send(`/api/people/${school}/students`,person(null,"finance-ui")),201,"Seed isolated finance UI student");
  const report = {
    verifiedAt: new Date().toISOString(),
    database: state.Database,
    checks,
    result: "PASS",
    roles,
    modules,
  };
  fs.writeFileSync(
    path.join(awnReportRoot, "artifacts/role-boundaries-api-result.json"),
    JSON.stringify(report, null, 2),
  );
  fs.writeFileSync(
    path.join(awnReportRoot, "artifacts/role-boundaries-context.json"),
    JSON.stringify({ users, employees, school, year }, null, 2),
  );
  console.log("PASS " + checks + " role boundary API checks.");
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
