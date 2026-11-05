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
  const fixture = JSON.parse(
    fs.readFileSync(path.join(awnReportRoot, "artifacts/role-boundaries-context.json"), "utf8"),
  );
  const rootClient = client(),
    setup = client(),
    hr = client(),
    admissions = client(),
    teacher = client(),
    parent = client(),
    principal = client(),
    supervisor = client();
  await rootClient.login("awn.admin");
  await setup.login(fixture.users.school_admin.username);
  await hr.login(fixture.users.hr_officer.username);
  const hrContexts = await hr.data("/api/auth/contexts");
  await expect(
    await hr.send("/api/auth/contexts", {
      grantId: hrContexts.records.find((r) => r.role === "hr_officer").grantId,
    }),
    200,
    "Select HR department",
  );
  await admissions.login(fixture.users.admissions_officer.username);
  const nonce = crypto.randomBytes(4).toString("hex"),
    date = "2026-10-26",
    start = "2026-09-01",
    end = "2027-06-30";
  const make = async (c, p, b) => (await expect(await c.send(p, b), 201, p)).data.id;
  const ac = (kind) => `/api/academic/${school}/${kind}`;
  const existingYear = (await setup.data(ac("years"))).records.find(
    (r) => r.startDate === start && r.endDate === end,
  );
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
  await expect(
    await hr.request(`/api/attendance/lessons/${lesson}?date=${date}`),
    403,
    "HR cannot inspect student lesson attendance",
  );
  await expect(
    await admissions.request(`/api/attendance/lessons/${lesson}?date=${date}`),
    403,
    "Admissions cannot inspect student lesson attendance",
  );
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
  await expect(await hr.request(`/api/workflows/plans/${plan}`), 403, "HR cannot read educational plans");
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
  const org = (await rootClient.data("/api/admin/users/options")).scopes.find((r) =>
    r.value.startsWith("org:"),
  ).value;
  const ownerName = "flow.qa.owner." + nonce;
  await expect(
    await rootClient.send("/api/admin/users", {
      name: "Flow school owner",
      username: ownerName,
      role: "organization_owner",
      scope: org,
    }),
    201,
    "Create organization owner with organization scope",
  );
  const owner = client();
  await owner.login(ownerName);
  const ownerData = await owner.data("/api/workspace");
  assert(ownerData.schools.some((r) => r.id === school));
  checks++;
  assert.deepEqual(ownerData.modules, [{ group: "department", id: "tenancy", label: "إدارة المنصة والتراخيص والمؤسسات" }]);
  checks++;
  await expect(await owner.request("/admin-dashboard.html"), 403, "School owner is not technical admin");
  await expect(
    await owner.request(`/api/people/${school}/employees`),
    403,
    "School owner has no implicit HR access",
  );
  await expect(
    await rootClient.send("/api/admin/users", {
      name: "Invalid scope",
      username: "flow.bad." + nonce,
      role: "hr_officer",
      scope: "global",
    }),
    400,
    "Cannot create global HR",
  );
  const platform = client();
  await platform.login("role.qa.platformowner");
  assert.equal((await platform.data("/api/auth/me")).user.role, "platform_owner");
  checks++;
  await expect(await platform.request("/platform_owner-dashboard.html"), 200, "Distinct platform workspace");
  await expect(await platform.request("/admin-dashboard.html"), 403, "Platform owner has a separate route");
  assert.deepEqual((await platform.data("/api/workspace")).modules, [{ group: "department", id: "tenancy", label: "إدارة المنصة والتراخيص والمؤسسات" }]);
  checks++;
  await expect(
    await platform.request(`/api/people/${school}/employees`),
    403,
    "Platform owner has no implicit HR access",
  );
  const transport = client();
  await transport.login(fixture.users.transport_officer.username);
  const tpVeh = (await expect(
    await transport.send(`/api/transport/${school}/vehicles`, {
      registrationNo: "FLOW-BUS-" + nonce,
      capacity: 30,
      status: "active",
    }),
    200,
    "Create transport vehicle",
  )).data.id;
  const tpRoute = (await expect(
    await transport.send(`/api/transport/${school}/routes`, {
      code: "FLOW-RT-" + nonce,
      name: "Flow QA Route " + nonce,
      status: "active",
    }),
    200,
    "Create transport route",
  )).data.id;
  await expect(
    await transport.send(`/api/transport/${school}/routes/${tpRoute}/stops`, [
      { name: "Flow Stop 1", sequenceNo: 1, plannedArrival: "07:00:00", latitude: 31.95, longitude: 35.91 },
      { name: "Flow Stop 2", sequenceNo: 2, plannedArrival: "07:20:00", latitude: 31.96, longitude: 35.92 },
    ]),
    200,
    "Create transport route stops",
  );
  const tpOpts = await transport.data(`/api/transport/${school}/options`);
  const tpStops = tpOpts.stops.filter((st) => st.routeId === tpRoute);
  assert.equal(tpStops.length, 2, "Route stops loaded");
  const sectionTransport = await make(setup, ac("classes"), { code: "FLOW-CT-" + nonce, name: "Role flow transport class", yearId: year, gradeId: grade, capacity: 25, status: "active" });
  const s2Id = await make(admissions, `/api/people/${school}/students`, { givenName: "Flow QA", familyName: "Student2", number: "FLOW-S2-" + nonce, status: "active" });
  const enrollment2 = await make(admissions, `/api/enrollments/${school}`, { studentId: s2Id, yearId: year, classId: sectionTransport, startDate: start, status: "active" });
  for (const seId of [enrollment, enrollment2]) {
    await expect(
      await transport.send(`/api/transport/${school}/enrollments`, {
        studentEnrollmentId: seId,
        routeId: tpRoute,
        pickupRouteStopId: tpStops[0].id,
        dropoffRouteStopId: tpStops[1].id,
        validFrom: start,
        status: "active",
      }),
      200,
      "Enroll student on transport route",
    );
  }
  const tpRun = (await expect(
    await transport.send(`/api/transport/${school}/runs`, {
      routeId: tpRoute,
      runDate: date,
      direction: "morning",
      vehicleId: tpVeh,
      driverEmployeeId: t.id,
    }),
    201,
    "Create transport run",
  )).data.id;
  const parentRides = await parent.data(`/api/transport/${school}/runs/${tpRun}/rides`);
  assert.equal(parentRides.records.length, 1, "Parent sees only own child on bus manifest");
  assert.equal(parentRides.records[0].studentId, s.id, "Parent manifest scoped to own child");
  checks += 2;
  fs.writeFileSync(
    path.join(awnReportRoot, "artifacts/role-school-flow-result.json"),
    JSON.stringify(
      { verifiedAt: new Date().toISOString(), database: state.Database, checks, result: "PASS" },
      null,
      2,
    ),
  );
  fs.writeFileSync(
    path.join(awnReportRoot, "artifacts/finance-flow-fixture.json"),
    JSON.stringify({ school, year, student: s, parent: p, link,teacher:t,assignment,subject,section }),
  );
  console.log("PASS " + checks + " school role integration checks.");
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
