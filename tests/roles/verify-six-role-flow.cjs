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
    async login(username, secret = password, status = 200) {
      csrf = (await (await this.request("/index.html")).text()).match(
        /name="awn-csrf-token" content="([^"]+)"/,
      )[1];
      await expect(await this.send("/api/auth/login", { username, password: secret }), status, "login " + username);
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
  const rootClient = client(),
    setup = client(),
    hr = client(),
    admissions = client(),
    teacher = client(),
    parent = client(),
    principal = client(),
    supervisor = client();
  await rootClient.login("awn.admin");
  await setup.login("awn.admin");
  await hr.login("awn.admin");
  await admissions.login("awn.admin");
  const nonce = crypto.randomBytes(4).toString("hex"),
    date = "2026-10-26",
    start = "2026-09-01",
    end = "2027-06-30";
  const make = async (c, p, b) => (await expect(await c.send(p, b), 201, p)).data.id;
  const ac = (kind) => `/api/academic/${school}/${kind}`;
  let existingYear = (await setup.data(ac("years"))).records.find(
    (r) => r.startDate === start && r.endDate === end,
  );
  if (!existingYear) {
    const id = await make(setup, ac("years"), {
      code: "SIX-Y-" + nonce, name: "سنة التشغيل التجريبي", startDate: start, endDate: end, status: "planned",
    });
    existingYear = (await setup.data(ac("years"))).records.find((year) => year.id === id);
  }
  assert(existingYear);
  const year = existingYear.id;
  await expect(
    await setup.send(
      ac("years") + "/" + year,
      {
        code: existingYear.code,
        name: existingYear.name,
        startDate: start,
        endDate: end,
        status: "active",
        revision: existingYear.revision,
      },
      "PATCH",
    ),
    200,
    "Activate flow year",
  );
  const term = await make(setup, ac("terms"), {
    code: "FLOW-T-" + nonce,
    name: "Role flow term",
    yearId: year,
    sequenceNo: 1,
    startDate: start,
    endDate: end,
    status: "active",
  });
  const stage = await make(setup, ac("stages"), {
    code: "FLOW-S-" + nonce,
    name: "Role flow stage",
    sortOrder: 101,
    status: "active",
  });
  const grade = await make(setup, ac("grades"), {
    code: "FLOW-G-" + nonce,
    name: "Role flow grade",
    stageId: stage,
    sortOrder: 101,
    status: "active",
  });
  const section = await make(setup, ac("classes"), {
    code: "FLOW-C-" + nonce,
    name: "Role flow class",
    yearId: year,
    gradeId: grade,
    capacity: 25,
    status: "active",
  });
  const subject = await make(setup, ac("subjects"), {
    code: "FLOW-M-" + nonce,
    name: "Role flow subject",
    stageId: stage,
    status: "active",
  });
  async function identity(role, kind, manager) {
    const username = "flow.qa." + role + "." + nonce;
    await expect(
      await rootClient.send("/api/admin/users", {
        name: "Flow QA " + role,
        username,
        role,
        scope: "school:" + school,
      }),
      201,
      "Flow account " + role,
    );
    const candidate = (
      await manager.data(`/api/people/${school}/${kind}/accounts?search=${username}`)
    ).records.find((r) => r.username === username);
    assert(candidate);
    checks++;
    const id = await make(manager, `/api/people/${school}/${kind}`, {
      givenName: "Flow QA",
      familyName: role,
      accountId: candidate.id,
      personRevision: candidate.personRevision,
      ...(kind === "guardians" ? {} : { number: "FLOW-" + role + "-" + nonce, status: "active" }),
    });
    return { id, userId: candidate.id, username };
  }
  const t = await identity("teacher", "employees", hr),
    s = await identity("student", "students", admissions),
    p = await identity("parent", "guardians", admissions);
  const enrollment = await make(admissions, `/api/enrollments/${school}`, {
    studentId: s.id,
    yearId: year,
    classId: section,
    startDate: start,
    status: "active",
  });
  const link = await make(admissions, `/api/school-links/${school}/guardians`, {
    studentId: s.id,
    guardianId: p.id,
    relationshipCode: "father",
    isPrimaryContact: true,
    canViewAttendance: true,
    canViewGrades: true,
    canViewFinance: false,
    validFrom: start,
    status: "active",
    note: "Role flow family rights",
  });
  const assignment = await make(setup, `/api/school-links/${school}/teaching`, {
    employeeId: t.id,
    yearId: year,
    termId: term,
    classId: section,
    subjectId: subject,
    status: "active",
    note: "Role flow teaching",
  });
  const period = await make(setup, `/api/timetable/${school}/periods`, {
    code: "FLOW-P-" + nonce,
    name: "Role flow period",
    sequenceNo: 201,
    startTime: "09:00:15",
    endTime: "09:45:15",
    status: "active",
    note: "Role flow",
  });
  const lesson = await make(setup, `/api/timetable/${school}/lessons`, {
    assignmentId: assignment,
    dayOfWeek: 1,
    periodId: period,
    effectiveFrom: start,
    effectiveTo: end,
    status: "active",
    note: "Role flow",
  });
  await teacher.login(t.username);
  await parent.login(p.username);
  await principal.login("principal");
  await supervisor.login("supervisor");
  const att = `/api/attendance/lessons/${lesson}?date=${date}`,
    register = await teacher.data(att);
  assert.equal(register.records.length, 1);
  checks++;
  assert.equal(register.records[0].enrollmentId, enrollment);
  checks++;
  await expect(
    await teacher.send(
      att,
      {
        action: "submit",
        revision: register.revision,
        records: [{ enrollmentId: enrollment, status: "present", reason: null }],
        note: "Role flow attendance",
      },
      "PUT",
    ),
    200,
    "Teacher records own assigned lesson",
  );
  assert(
    (await parent.data(`/api/attendance/history?from=${date}&to=${date}`)).records.some(
      (r) => r.studentId === s.id,
    ),
  );
  checks++;
  await expect(await rootClient.request(`/api/attendance/lessons/${lesson}?date=${date}`),400,"Global admin must select a school for attendance");
  const plan = await make(teacher, `/api/workflows/plans`, {
    assignmentId: assignment,
    planType: "daily",
    title: "Role flow plan",
    content: {
      objectives: "Understand roles",
      activities: "Discussion",
      assessment: "Exit ticket",
      resources: "Book",
      lessonDate: date,
      fileIds: [],
    },
    note: "Flow creation",
  });
  let detail = await teacher.data(`/api/workflows/plans/${plan}`);
  await expect(
    await teacher.send(`/api/workflows/plans/${plan}/decision`, {
      action: "submit",
      revision: detail.plan.revision,
      note: "Review role flow",
    }),
    200,
    "Submit plan",
  );
  await expect(
    await supervisor.request(`/api/workflows/plans/${plan}`),
    404,
    "Supervisor requires explicit assignment",
  );
  const scopes = await setup.data(`/api/workflows/supervision-scopes?schoolId=${school}`);
  const supervisorId = scopes.supervisors.find((r) => r.name === "supervisor").id;
  await make(setup, `/api/workflows/supervision-scopes?schoolId=${school}`, {
    supervisorId,
    employeeId: t.id,
    subjectId: subject,
    validFrom: "2026-01-01",
    note: "Explicit scoped flow",
  });
  detail = await supervisor.data(`/api/workflows/plans/${plan}`);
  await expect(
    await supervisor.send(`/api/workflows/plans/${plan}/decision`, {
      action: "approved",
      revision: detail.plan.revision,
      note: "Approved within assigned scope",
    }),
    200,
    "Scoped supervisor reviews plan",
  );
  await expect(await hr.request(`/api/workflows/plans/${plan}?schoolId=${school}`), 403, "Administrative services do not grant educational plan access");
  const current = await principal.data(att);
  await expect(
    await principal.send(att.replace("?", "/decision?"), {
      action: "lock",
      revision: current.revision,
      note: "Principal locks flow attendance",
    }),
    200,
    "Principal still approves attendance",
  );
  for (const role of ["principal", "supervisor", "teacher", "student", "parent"]) {
    const c =
      role === "principal"
        ? principal
        : role === "supervisor"
          ? supervisor
          : role === "teacher"
            ? teacher
            : role === "parent"
              ? parent
              : client();
    if (role === "student") await c.login(s.username);
    await expect(await c.request("/" + role + "-dashboard.html"), 200, "Existing " + role + " page");
    await expect(await c.request("/api/admin/users"), 403, "Existing role cannot administer accounts");
  }

  for (const retired of ['school_admin','finance_officer','hr_officer','payroll_officer','admissions_officer','transport_officer','organization_owner','platform_owner']) {
    await expect(await rootClient.send('/api/admin/users',{name:'Retired role probe',username:'retired.'+nonce+'.'+retired,role:retired,scope:'school:'+school}),400,'Retired role cannot be provisioned');
  }
  const workspace=await rootClient.data('/api/workspace?schoolId='+school);
  for(const module of ['academic','enrollments','grading-policies','admissions','students','guardians','family','finance','payroll','employees','contracts','leaves','balances','transport','clinic','tenancy'])
    assert(workspace.modules.some(m=>m.id===module),'Admin module '+module);
  for (const route of [
    `/api/payroll/${school}/contracts`, `/api/payroll/${school}/components`, `/api/payroll/${school}/runs`,
    `/api/transport/${school}/options`, `/api/admissions/${school}/options`, `/api/tenancy/overview`,
  ]) await rootClient.data(route);
  const contract = await make(rootClient, `/api/payroll/${school}/contracts`, {
    employeeId: t.id, contractNumber: "SIX-CONTRACT-" + nonce, contractType: "fixed_term",
    startDate: start, endDate: end, status: "active",
  });
  assert((await rootClient.data(`/api/payroll/${school}/contracts/${contract}`)));
  const routeId = (await expect(await rootClient.send(`/api/transport/${school}/routes`, {
    code: "SIX-BUS-" + nonce, name: "مسار المدرسة التجريبية", status: "active",
  }), 200, "Admin creates transport route")).data.id;
  assert((await rootClient.data(`/api/transport/${school}/routes/${routeId}`)));
  await expect(await parent.request(`/api/payroll/${school}/contracts`),403,"Guardian cannot read staff contracts");

  // ---- Restored administrative services (transport, clinic, tenancy) under the six-role model ----
  await rootClient.data(`/api/clinic/${school}/options`);
  await rootClient.data(`/api/clinic/${school}/encounters`);
  await rootClient.data(`/api/tenancy/organizations`);
  await expect(await teacher.request(`/api/clinic/${school}/encounters`), 403, "Teacher cannot read clinic records");
  await expect(await parent.request(`/api/tenancy/overview`), 403, "Guardian cannot read platform licensing");
  await expect(await teacher.send(`/api/transport/${school}/routes`, { code: "DENY-" + nonce, name: "x", status: "active" }), 403, "Teacher cannot manage transport");

  // ---- Password lifecycle (057) ----
  const pwUser = "flow.qa.password." + nonce;
  const created = (await expect(await rootClient.send("/api/admin/users", { name: "Flow QA password", username: pwUser, role: "teacher", scope: "school:" + school }), 201, "Account for password checks")).data;
  const pwId = created.user.id;
  const reset = (await expect(await rootClient.send(`/api/admin/users/${pwId}/password-reset`, {}), 200, "Admin issues temporary password")).data;
  assert.equal(typeof reset.temporaryPassword, "string"); checks++;
  assert(reset.temporaryPassword.length >= 14); checks++;
  const me = (await rootClient.data("/api/auth/me")).user;
  await expect(await rootClient.send(`/api/admin/users/${me.id}/password-reset`, {}), 409, "Admin cannot reset own password from the account table");
  await expect(await teacher.send(`/api/admin/users/${pwId}/password-reset`, {}), 403, "Teacher cannot reset passwords");
  const pw = client();
  await pw.login(pwUser, reset.temporaryPassword);
  assert.equal((await pw.data("/api/auth/me")).user.mustChangePassword, true); checks++;
  const gated = await expect(await pw.request(`/api/teaching/mine`), 403, "Temporary password blocks data APIs");
  assert.equal(gated.code, "PASSWORD_CHANGE_REQUIRED"); checks++;
  const gatedPage = await expect(await pw.request(`/finance/receipts/${school}/${crypto.randomUUID()}`), 403, "Temporary password blocks document pages");
  assert(String(gatedPage).includes("كلمة المرور المؤقتة")); checks++;
  await expect(await pw.request("/teacher-dashboard.html"), 200, "Dashboard shell stays reachable to show the change dialog");
  const strong = "Flow" + crypto.randomBytes(6).toString("hex") + "9q";
  await expect(await pw.send("/api/auth/password", { currentPassword: "wrong-" + strong, newPassword: strong }), 400, "Wrong current password rejected");
  await expect(await pw.send("/api/auth/password", { currentPassword: reset.temporaryPassword, newPassword: "short1" }), 400, "Short password rejected");
  await expect(await pw.send("/api/auth/password", { currentPassword: reset.temporaryPassword, newPassword: "ab" + pwUser + "12" }), 400, "Password containing the username rejected");
  const changed = (await expect(await pw.send("/api/auth/password", { currentPassword: reset.temporaryPassword, newPassword: strong }), 200, "Temporary password replaced")).data;
  assert.equal(changed.user.mustChangePassword, false); checks++;
  const afterChange = await pw.request(`/api/teaching/mine`);
  assert(!(await afterChange.text()).includes("PASSWORD_CHANGE_REQUIRED")); checks++;
  await client().login(pwUser, reset.temporaryPassword, 401);
  await client().login(pwUser, strong);

  // ---- Finance: receipt QR (058) and sibling discount (059) ----
  const fin = `/api/finance/${school}`;
  const finMake = async (route, body, label) => (await expect(await rootClient.send(fin + route, { requestId: crypto.randomUUID(), ...body }), 201, label)).data.id;
  const sibling = await (async () => {
    const username = "flow.qa.sibling." + nonce;
    await expect(await rootClient.send("/api/admin/users", { name: "Flow QA sibling", username, role: "student", scope: "school:" + school }), 201, "Sibling account");
    const candidate = (await admissions.data(`/api/people/${school}/students/accounts?search=${username}`)).records.find((r) => r.username === username);
    assert(candidate); checks++;
    // Sorts after FLOW-student-..., so this child is second in the family.
    return make(admissions, `/api/people/${school}/students`, { givenName: "Flow QA", familyName: "sibling", accountId: candidate.id, personRevision: candidate.personRevision, number: "FLOW-zsibling-" + nonce, status: "active" });
  })();
  await make(admissions, `/api/school-links/${school}/guardians`, {
    studentId: sibling, guardianId: p.id, relationshipCode: "father", isPrimaryContact: true,
    canViewAttendance: true, canViewGrades: true, canViewFinance: false, validFrom: start, status: "active", note: "Sibling discount flow",
  });
  const feeItem = await finMake("/items", { code: "SIB-" + nonce, name: "رسوم دراسية فحص", description: null }, "Fee item");
  const charges = {};
  for (const [key, student] of [["first", s.id], ["second", sibling]]) {
    const account = await finMake("/accounts", { studentId: student, yearId: year, currency: "JOD" }, "Fee account " + key);
    charges[key] = await finMake(`/accounts/${account}/charges`, { feeItemId: feeItem, amount: 1000, description: null, installments: [{ dueDate: "2026-12-01", amount: 1000 }] }, "Charge " + key);
    charges[key + "Account"] = account;
  }
  // Receipt QR: pay part of the first child's installment, then verify the printed QR publicly.
  let statement = await rootClient.data(`${fin}/accounts/${charges.firstAccount}`);
  const installment = statement.installments.find((i) => i.chargeId === charges.first);
  await finMake(`/installments/${installment.id}/payments`, { amount: 250, method: "cash", reference: null }, "Cash payment");
  statement = await rootClient.data(`${fin}/accounts/${charges.firstAccount}`);
  const receiptId = statement.payments.find((r) => r.installmentId === installment.id).receiptId;
  const receipt = await rootClient.data(`${fin}/receipts/${receiptId}`);
  assert.match(receipt.verificationPath, /^\/receipts\/verify\/[0-9a-f-]{36}\/[0-9A-F]{64}$/); checks++;
  const verify = await (await fetch(base + "/api" + receipt.verificationPath)).json();
  assert.equal(verify.data.valid, true); checks++;
  assert.equal(Number(verify.data.amount), 250); checks++;
  const tampered = receipt.verificationPath.slice(0, -1) + (receipt.verificationPath.endsWith("A") ? "B" : "A");
  assert.equal((await (await fetch(base + "/api" + tampered)).json()).data.valid, false); checks++;
  assert.equal((await fetch(base + receipt.verificationPath)).status, 200); checks++;
  // Sibling discount: the school sets the rule, only the second child is suggested, requests are not duplicated.
  const before = await rootClient.data(`${fin}/sibling-discounts?yearId=${year}`);
  await expect(await rootClient.send(`${fin}/sibling-discounts/policy`, { isEnabled: true, discountPercent: 10, startsFromChild: 2, siblingOrder: "registration", feeItemIds: [feeItem], revision: before.policy?.revision ?? null }, "PUT"), 200, "Save sibling policy");
  await expect(await rootClient.send(`${fin}/sibling-discounts/policy`, { isEnabled: true, discountPercent: 10, startsFromChild: 2, siblingOrder: "registration", feeItemIds: [feeItem], revision: before.policy?.revision ?? null }, "PUT"), 409, "Stale sibling policy revision rejected");
  await expect(await rootClient.send(`${fin}/sibling-discounts/policy`, { isEnabled: true, discountPercent: 0, startsFromChild: 2, siblingOrder: "registration", feeItemIds: [feeItem], revision: null }, "PUT"), 400, "Zero percent rejected");
  const suggested = (await rootClient.data(`${fin}/sibling-discounts?yearId=${year}`)).suggestions;
  const second = suggested.find((r) => r.chargeId === charges.second);
  assert(second, "Second child is suggested"); checks++;
  assert.equal(Number(second.suggestedAmount), 100); checks++;
  assert(!suggested.some((r) => r.chargeId === charges.first), "First child is not discounted"); checks++;
  await expect(await teacher.request(`${fin}/sibling-discounts`), 403, "Teacher cannot read sibling policy");
  const sent = (await expect(await rootClient.send(`${fin}/sibling-discounts/requests`, { yearId: year, chargeIds: [charges.second, charges.first] }), 200, "Send sibling discount for approval")).data;
  assert.equal(sent.created.length, 1); checks++;
  assert.equal(sent.skipped.length, 1); checks++;
  statement = await rootClient.data(`${fin}/accounts/${charges.secondAccount}`);
  assert.equal(Number(statement.charges.find((c) => c.id === charges.second).balance), 1000, "Balance unchanged before approval"); checks++;
  const again = (await expect(await rootClient.send(`${fin}/sibling-discounts/requests`, { yearId: year, chargeIds: [charges.second] }), 200, "Repeat sibling request")).data;
  assert.equal(again.created.length, 0, "Pending sibling request is not duplicated"); checks++;
  await expect(await teacher.request(`/api/payroll/${school}/runs`),403,"Teacher cannot read payroll administration");
  fs.writeFileSync(path.join(awnReportRoot,'artifacts/finance-flow-fixture.json'),JSON.stringify({school,year,student:s,parent:p,link,teacher:t,assignment,subject,section}));
  fs.writeFileSync(path.join(awnReportRoot,'artifacts/six-role-flow-result.json'),JSON.stringify({database:state.Database,checks,result:'PASS'}));
  console.log('PASS '+checks+' six-role integration checks and administrative module coverage');
})().catch(e=>{console.error(e);process.exitCode=1});
