/* Staged acceptance test. Execute only in the coordinated, disposable QA window. */
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

const root = process.env.AWN_PROJECT_ROOT || path.resolve(__dirname, "../..");
assert(
  root && path.isAbsolute(root),
  "AWN_PROJECT_ROOT must be the absolute active MVC project root",
);
const base = process.env.AWN_ROLE_QA_URL;
assert.equal(
  base && new URL(base).origin,
  require('../qa-origin.cjs'),
  "Explicit isolated QA URL required",
);
assert.equal(
  new URL(base).pathname,
  "/",
  "QA URL must not contain an alternate base path",
);
const { reportRoot } = require(path.join(root, "scripts/output-paths.cjs"));
const readJson = (name) =>
  JSON.parse(
    fs
      .readFileSync(path.join(reportRoot, "artifacts", name), "utf8")
      .replace(/^\uFEFF/, ""),
  );
const state = readJson("academic-qa-context.json");
assert(
  /^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$/.test(state.Database),
  "Owned disposable QA database required",
);
const fixture = readJson("role-boundaries-context.json");
const flow = readJson("finance-flow-fixture.json");
assert.equal(
  fixture.school.toLowerCase(),
  state.PrimarySchoolId.toLowerCase(),
  "Role fixture school mismatch",
);
assert.equal(
  flow.school.toLowerCase(),
  state.PrimarySchoolId.toLowerCase(),
  "Flow fixture school mismatch",
);
assert.notEqual(
  state.PrimarySchoolId,
  state.OtherSchoolId,
  "Second isolated school required",
);
assert(
  process.env.AWN_ADMIN_CREDENTIAL_FILE,
  "Private credential file path required",
);
const passwordMatch = fs
  .readFileSync(process.env.AWN_ADMIN_CREDENTIAL_FILE, "utf8")
  .match(/^Password: (.+)$/m);
assert(
  passwordMatch,
  "Private credential file must contain the Password field",
);
const password = passwordMatch[1].trim();
const school = state.PrimarySchoolId,
  other = state.OtherSchoolId;
const checks = [],
  resources = {},
  deferred = [];
let qaVerified = false;
const writes = process.env.AWN_RUN_OPERATIONAL_WRITES === "1";
const nonce = randomUUID().replaceAll("-", "").slice(0, 12);
function verify(condition, label) {
  assert(condition, label);
  checks.push({ label, result: "PASS" });
}
function equal(actual, expected, label) {
  assert.deepEqual(actual, expected, label);
  checks.push({ label, result: "PASS" });
}
async function block(label, fn) {
  try {
    await fn();
  } catch (error) {
    checks.push({ label, result: "FAIL", error: error.message });
    console.error("FAIL " + label + ": " + error.message);
  }
}
function client(label) {
  const jar = new Map();
  let csrf = "";
  return {
    label,
    async request(route, options = {}) {
      const url = new URL(route, base);
      assert.equal(
        url.origin,
        require('../qa-origin.cjs'),
        "Requests must stay on owned QA listener",
      );
      const method = options.method || "GET";
      if (
        !["GET", "HEAD"].includes(method) &&
        !url.pathname.startsWith("/api/auth/")
      ) {
        assert(
          qaVerified && writes,
          "Domain write blocked until runtime database identity and explicit write mode verified",
        );
      }
      const response = await fetch(url, {
        ...options,
        redirect: "manual",
        signal: AbortSignal.timeout(20000),
        headers: {
          Cookie: [...jar].map(([k, v]) => k + "=" + v).join("; "),
          ...options.headers,
        },
      });
      for (const cookie of response.headers.getSetCookie()) {
        const pair = cookie.split(";")[0],
          index = pair.indexOf("=");
        jar.set(pair.slice(0, index), pair.slice(index + 1));
      }
      csrf = response.headers.get("X-XSRF-TOKEN") || csrf;
      return response;
    },
    send(route, body = {}, method = "POST") {
      return this.request(route, {
        method,
        headers: { "Content-Type": "application/json", "X-XSRF-TOKEN": csrf },
        body: JSON.stringify(body),
      });
    },
    async expect(route, status, options = {}, description = route) {
      const response = await this.request(route, options);
      const text = await response.text();
      // Do not emit payloads, cookies, credentials, personal records or clinical data on failure.
      equal(
        response.status,
        status,
        this.label + " " + description + " status",
      );
      if (!text) return undefined;
      verify(
        response.headers.get("content-type")?.includes("application/json"),
        this.label + " " + description + " JSON",
      );
      const json = JSON.parse(text);
      if (status >= 200 && status < 300)
        equal(
          json.success,
          true,
          this.label + " " + description + " success envelope",
        );
      return json.data;
    },
    async data(route) {
      return this.expect(route, 200);
    },
    async mutate(route, body = {}, status = 200) {
      const response = await this.send(route, body),
        text = await response.text();
      equal(response.status, status, this.label + " " + route + " status");
      const json = JSON.parse(text);
      equal(json.success, true, this.label + " " + route + " success envelope");
      return json.data;
    },
    async denyMutation(route, body, status) {
      const response = await this.send(route, body);
      equal(
        response.status,
        status,
        this.label + " unauthorized mutation rejected",
      );
      equal(
        (await response.json()).success,
        false,
        this.label + " rejected mutation failure envelope",
      );
    },
    async login(username, role) {
      const html = await (await this.request("/index.html")).text();
      const match = html.match(/name="awn-csrf-token" content="([^"]+)"/);
      assert(match, "Login CSRF token missing");
      csrf = match[1];
      const response = await this.send("/api/auth/login", {
        username,
        password,
      });
      equal(response.status, 200, label + " login");
      let me = (await this.data("/api/auth/me")).user;
      if (me.role !== role) {
        const grants = await this.data("/api/auth/contexts");
        const grant = grants.records.find(
          (g) =>
            g.role === role &&
            (!g.schoolId || g.schoolId.toLowerCase() === school.toLowerCase()),
        );
        assert(grant, "Expected role context missing: " + role);
        const selected = await this.send("/api/auth/contexts", {
          grantId: grant.grantId,
        });
        equal(selected.status, 200, label + " select role");
        me = (await this.data("/api/auth/me")).user;
      }
      equal(me.role, role, label + " active role");
      return me;
    },
  };
}
const clients = {};
async function account(key, username, role = key) {
  const c = client(key);
  await c.login(username, role);
  clients[key] = c;
  return c;
}
async function reads() {
  const matrix = [
    ["principal", "behavior", "entries"],
    ["principal", "behavior", "incidents"],
    ["principal", "communication", "circulars"],
    ["principal", "communication", "slots"],
    ["admissions_officer", "integrations", "exports"],
    ["hr_officer", "integrations", "imports"],
    ["teacher", "communication", "circulars"],
    ["teacher", "communication", "slots"],
    ["teacher", "communication", "conversations"],
    ["teacher", "integrations", "notifications"],
    ["parent", "communication", "circulars"],
    ["parent", "communication", "slots"],
    ["parent", "behavior", "entries"],
    ["student", "behavior", "entries"],
    ["hr_officer", "payroll", "contracts"],
    ["payroll_officer", "payroll", "runs"],
    ["payroll_officer", "payroll", "components"],
    ["admissions_officer", "admissions", "applications"],
    ["receptionist", "admissions", "visitors"],
    ["transport_officer", "transport", "vehicles"],
    ["transport_officer", "transport", "routes"],
    ["transport_officer", "transport", "runs"],
    ["clinic_staff", "clinic", "profiles"],
    ["clinic_staff", "clinic", "encounters"],
  ];
  for (const [role, area, resource] of matrix)
    await block(role + " " + area + "/" + resource, async () => {
      const c = clients[role],
        p = "/api/" + area + "/";
      const data = await c.data(p + school + "/" + resource);
      verify(
        Array.isArray(data.records),
        role + " " + resource + " returns records array",
      );
      await c.expect(
        p + other + "/" + resource,
        403,
        {},
        "other school " + resource + " denied",
      );
    });
  const denied = [
    ["principal", "integrations", "exports"],
    ["principal", "integrations", "imports"],
    ["service_staff", "integrations", "exports"],
    ["parent", "clinic", "profiles"],
    ["teacher", "clinic", "profiles"],
    ["parent", "payroll", "runs"],
    ["teacher", "payroll", "runs"],
    ["admissions_officer", "payroll", "contracts"],
    ["payroll_officer", "clinic", "encounters"],
    ["admin", "payroll", "runs"],
    ["admin", "clinic", "profiles"],
  ];
  for (const [role, area, resource] of denied)
    await block(role + " restricted " + resource, () =>
      clients[role].expect("/api/" + area + "/" + school + "/" + resource, 403),
    );
  for (const role of ["parent", "student"])
    await block(role + " behavior student options scope", async () => {
      const options = await clients[role].data(
        "/api/behavior/" + school + "/options",
      );
      verify(
        options.students == null || Array.isArray(options.students),
        role + " behavior options omit or bound student lookups",
      );
      verify(
        (options.students || []).every((r) => r.id === flow.student.id),
        role + " options contain no unrelated student names or numbers",
      );
    });
  await block("Parent transport rider scope", async () => {
    const runs = (
      await clients.transport_officer.data("/api/transport/" + school + "/runs")
    ).records;
    if (!runs.length) {
      deferred.push(
        "Transport rider privacy: no seeded trip/passenger manifest; requires two-family route fixture from peer QA",
      );
      return;
    }
    let observedPopulatedManifest = false;
    for (const run of runs.slice(0, 10)) {
      const staff = await clients.transport_officer.data(
        "/api/transport/" + school + "/runs/" + run.id + "/rides",
      );
      if (!staff.records?.length) continue;
      observedPopulatedManifest = true;
      const response = await clients.parent.request(
        "/api/transport/" + school + "/runs/" + run.id + "/rides",
      );
      // Either deny manifest access or return only authorized child records; both preserve the boundary.
      verify(
        [200, 403, 404].includes(response.status),
        "Parent manifest request is processed without runtime failure",
      );
      if (response.status === 200) {
        const data = (await response.json()).data;
        verify(
          Array.isArray(data.records),
          "Parent manifest response is structured",
        );
        verify(
          data.records.every((r) => r.studentId === flow.student.id),
          "Parent manifest contains no classmates",
        );
      }
    }
    if (!observedPopulatedManifest)
      deferred.push(
        "Transport rider privacy: existing trip manifests are empty; needs seeded two-family riders",
      );
  });
}
async function circularFlow() {
  const p = "/api/communication/" + school;
  const item = await clients.principal.mutate(
    p + "/circulars",
    {
      id: null,
      title: "QA targeted circular " + nonce,
      body: "QA audience acceptance " + nonce,
      expiresOn: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
      audiences: [
        {
          audienceType: "class",
          classSectionId: flow.section,
          gradeLevelId: null,
          roleId: null,
        },
      ],
    },
    201,
  );
  resources.circularId = item.id;
  await clients.student.expect(
    p + "/circulars/" + item.id,
    404,
    {},
    "draft circular unavailable",
  );
  const before = await clients.student.data(p + "/circulars");
  verify(
    !before.records.some((r) => r.id === item.id),
    "Draft absent from student circular list",
  );
  await clients.principal.mutate(p + "/circulars/" + item.id + "/publish");
  equal(
    (await clients.student.data(p + "/circulars/" + item.id)).item.body,
    "QA audience acceptance " + nonce,
    "Published body reaches targeted student",
  );
  equal(
    (await clients.parent.data(p + "/circulars/" + item.id)).item.id,
    item.id,
    "Published circular reaches linked family",
  );
  for (const key of ["outsiderStudent", "outsiderParent"]) {
    await clients[key].expect(
      p + "/circulars/" + item.id,
      404,
      {},
      "nontargeted family or student denied detail",
    );
    verify(
      !(await clients[key].data(p + "/circulars")).records.some(
        (r) => r.id === item.id,
      ),
      key + " does not receive targeted circular",
    );
    await clients[key].denyMutation(
      p + "/circulars/" + item.id + "/acknowledge",
      {},
      404,
    );
  }
  await clients.student.mutate(p + "/circulars/" + item.id + "/acknowledge");
  await clients.student.mutate(p + "/circulars/" + item.id + "/acknowledge");
  equal(
    (await clients.principal.data(p + "/circulars/" + item.id)).item.ackCount,
    1,
    "Repeated acknowledgment does not duplicate record",
  );
}
async function appointmentFlow() {
  const p = "/api/communication/" + school;
  const starts = new Date(
    Date.now() + (60 + parseInt(nonce.slice(0, 2), 16)) * 86400000,
  );
  starts.setUTCHours(10, 0, 0, 0);
  const slot = await clients.teacher.mutate(
    p + "/slots",
    {
      employeeId: null,
      startsAtUtc: starts.toISOString(),
      endsAtUtc: new Date(+starts + 1800000).toISOString(),
    },
    201,
  );
  resources.slotId = slot.id;
  const reason = "QA confidential booking " + nonce;
  const payload = {
    officeHourSlotId: slot.id,
    studentId: flow.student.id,
    reason,
  };
  const responses = await Promise.all([
    clients.parent.send(p + "/appointments", payload),
    clients.parent.send(p + "/appointments", payload),
  ]);
  equal(
    responses.map((r) => r.status).sort(),
    [201, 409],
    "Concurrent booking has exactly one winner",
  );
  const winner = responses.find((r) => r.status === 201);
  const booking = (await winner.json()).data;
  resources.appointmentId = booking.id;
  const own = (await clients.parent.data(p + "/slots")).records.find(
    (r) => r.id === slot.id,
  );
  assert(own, "Own booking slot must remain visible");
  equal(own.appointmentReason, reason, "Guardian can read own booking reason");
  const unrelated = (
    await clients.outsiderParent.data(p + "/slots")
  ).records.find((r) => r.id === slot.id);
  assert(
    unrelated,
    "Availability must be observable without revealing booking data",
  );
  for (const field of [
    "appointmentId",
    "appointmentStatus",
    "appointmentReason",
    "studentName",
    "guardianName",
  ])
    verify(
      unrelated[field] == null,
      "Other family booking " + field + " omitted or redacted",
    );
  const teacherView = (
    await clients.outsiderTeacher.data(
      p + "/slots?employeeId=" + flow.teacher.id,
    )
  ).records;
  verify(
    !teacherView.some((r) => r.id === slot.id),
    "Employee query cannot bypass another teacher scope",
  );
  const staffView = (await clients.teacher.data(p + "/slots")).records.find(
    (r) => r.id === slot.id,
  );
  equal(
    staffView?.appointmentReason,
    reason,
    "Assigned teacher receives booked appointment",
  );
}
async function payrollFlow() {
  const p = "/api/payroll/" + school,
    employeeId = fixture.employees.service_staff;
  assert(employeeId, "Service employee fixture required");
  const periodStart = "2090-01-01",
    periodEnd = "2090-01-31";
  const components = await clients.hr_officer.data(
    p + "/employees/" + employeeId + "/components",
  );
  assert(
    !components.records.some(
      (r) =>
        r.effectiveFrom <= periodEnd &&
        (!r.effectiveTo || r.effectiveTo >= periodStart),
    ),
    "QA employee must have no existing salary components in test period",
  );
  for (const [kind, amount] of [
    ["earning", 1250],
    ["deduction", 250],
  ]) {
    const component = await clients.hr_officer.mutate(
      p + "/components",
      {
        id: null,
        code: "QA_" + kind + "_" + nonce,
        name: "QA " + kind + " " + nonce,
        componentType: kind,
      },
      201,
    );
    await clients.hr_officer.mutate(
      p + "/employees/" + employeeId + "/components",
      {
        id: null,
        employeeId,
        salaryComponentId: component.id,
        effectiveFrom: periodStart,
        effectiveTo: periodEnd,
        amount,
        currencyCode: "JOD",
      },
      201,
    );
  }
  const run = await clients.payroll_officer.mutate(
    p + "/runs",
    { periodStart, periodEnd, runNo: 1, currencyCode: "JOD" },
    201,
  );
  resources.payrollRunId = run.id;
  await clients.payroll_officer.mutate(p + "/runs/" + run.id + "/calculate");
  const calculated = await clients.payroll_officer.data(p + "/runs/" + run.id);
  equal(
    calculated.run.status,
    "calculated",
    "Payroll C# DateOnly calculation completes",
  );
  const line = calculated.lines.find((r) => r.employeeId === employeeId);
  assert(line, "QA employee payroll line required");
  equal(
    [line.grossAmount, line.deductionAmount, line.netAmount],
    [1250, 250, 1000],
    "Reference payroll amounts preserved",
  );
  verify(
    !(await clients.service_staff.data(p + "/my-payslips")).records.some(
      (r) => r.id === line.id,
    ),
    "Draft/calculated payslip hidden from employee",
  );
  await clients.payroll_officer.mutate(p + "/runs/" + run.id + "/decision", {
    action: "submit",
    note: "QA submit",
  });
  await clients.principal.mutate(p + "/runs/" + run.id + "/decision", {
    action: "approve",
    note: "QA independent approval",
  });
  equal(
    (await clients.payroll_officer.data(p + "/runs/" + run.id)).run.status,
    "approved",
    "Principal approves payroll",
  );
  const payslip = (
    await clients.service_staff.data(p + "/my-payslips")
  ).records.find((r) => r.id === line.id);
  equal(payslip?.netAmount, 1000, "Approved payslip reaches correct employee");
  const locked = await clients.payroll_officer.send(
    p + "/runs/" + run.id + "/calculate",
  );
  equal(locked.status, 400, "Approved payroll cannot be recalculated");
  equal(
    (await clients.payroll_officer.data(p + "/runs/" + run.id)).lines.find(
      (r) => r.id === line.id,
    )?.netAmount,
    1000,
    "Rejected recalculation preserves approved amount",
  );
}
async function main() {
  const anon = client("anonymous");
  await anon.expect("/api/payroll/" + school + "/runs", 401);
  const admin = await account("admin", "awn.admin");
  equal(
    (await admin.data("/api/academic/qa-context")).database,
    state.Database,
    "Runtime host database matches owned QA context",
  );
  qaVerified = true;
  await account("principal", "principal");
  for (const role of [
    "hr_officer",
    "payroll_officer",
    "admissions_officer",
    "receptionist",
    "transport_officer",
    "clinic_staff",
    "service_staff",
  ]) {
    assert(
      fixture.users[role]?.username,
      "Required operational fixture " + role,
    );
    await account(role, fixture.users[role].username);
  }
  await account("teacher", flow.teacher.username);
  await account("student", flow.student.username);
  await account("parent", flow.parent.username);
  await account("outsiderTeacher", "teacher", "teacher");
  await account("outsiderStudent", "student", "student");
  await account("outsiderParent", "parent", "parent");
  await reads();
  if (writes) {
    await block("Targeted circular round trip", circularFlow);
    await block("Appointment race and family privacy", appointmentFlow);
    await block(
      "Payroll calculation approval and employee readback",
      payrollFlow,
    );
  }
}
main()
  .catch((error) =>
    checks.push({
      label: "Setup or mandatory guard",
      result: "FAIL",
      error: error.message,
    }),
  )
  .finally(() => {
    const failures = checks.filter((c) => c.result === "FAIL");
    const result = failures.length
      ? "FAIL"
      : !writes
        ? "INCOMPLETE_WRITES_NOT_RUN"
        : deferred.length
          ? "PASS_WITH_DEFERRED_SCOPE"
          : "PASS_IN_TESTED_HTTP_SCOPE";
    const report = {
      verifiedAt: new Date().toISOString(),
      database: state.Database,
      result,
      domainWriteMode: writes,
      checks,
      resources,
      deferred,
      notCovered: [
        "Visual/browser rendering, responsive layout and print",
        "SMTP/SMS/provider delivery",
        "Import upload/preview/commit",
        "Payroll proration, tax and statutory policy",
        "Expired circulars and attachment access",
        "Time-expired guardian authorization fixtures",
        "Production deployment, restore and load testing",
      ],
    };
    const dir = path.join(reportRoot, "qa/release-http");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "operational-http-result.json"),
      JSON.stringify(report, null, 2),
    );
    console.log(
      result +
        ": " +
        checks.filter((c) => c.result === "PASS").length +
        " passing assertions, " +
        failures.length +
        " failed blocks",
    );
    process.exitCode = failures.length ? 1 : writes ? 0 : 2;
  });
