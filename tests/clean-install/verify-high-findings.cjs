// Regression suite for the high findings H1-H7 (docs/QA-CLEAN-INSTALL-2026-11-22-AR.md).
// Runs on a temporary clean install as a member of awn_backend (--privileged: developer identity).
// H1 runs last: it deliberately trips the per-address failure limit.
"use strict";
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { start } = require("./harness.cjs");

const privileged = process.argv.includes("--privileged");
let passed = 0;
const failed = [];
function check(label, condition, detail = "") {
  if (condition) { passed++; return; }
  failed.push(label);
  console.log(`FAIL ${label}${detail === "" ? "" : " :: " + String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 300)}`);
}
const password = () => "Madrasa" + crypto.randomBytes(8).toString("hex") + "7k";

(async () => {
  const app = await start({ impersonate: !privileged, port: 5082 });
  try {
    async function must(who, label, route, method = "GET", body) {
      const response = await who.request(route, method, body);
      if (![200, 201].includes(response.status)) throw new Error(`Setup step "${label}": ${response.status} ${response.text.slice(0, 300)}`);
      return response;
    }
    async function call(who, label, expected, route, method = "GET", body) {
      const response = await who.request(route, method, body);
      check(label, [].concat(expected).includes(response.status), `${response.status} ${response.text.slice(0, 200)}`);
      return response;
    }

    const admin = app.client("admin");
    if ((await admin.login("qa.owner", app.temporaryPassword)).status !== 200) throw new Error("admin login");
    if (!privileged) check("limited identity is really in use", app.impersonated());
    await must(admin, "admin password", "/api/auth/password", "POST", { currentPassword: app.temporaryPassword, newPassword: password() });
    const org = (await must(admin, "organisation", "/api/tenancy/organizations", "POST", { code: "HIGH", name: "مؤسسة الفحص", countryCode: "JO", status: "active" })).id;
    const school = (await must(admin, "school", "/api/tenancy/schools", "POST", { organizationId: org, code: "H", name: "مدرسة الفحص", timeZoneId: "Asia/Amman", defaultCulture: "ar-JO", status: "active" })).id;

    // ---- H5: a school created through the application has its reference data
    const categories = (await must(admin, "categories", `/api/behavior/${school}/categories`)).data;
    const categoryCodes = (categories.records || categories).map((c) => c.code);
    check("H5 new school has the 8 standard behavior categories", ["merit_academic", "merit_initiative", "merit_discipline", "merit_cooperation", "demerit_tardiness", "demerit_disruption", "demerit_neglect", "demerit_inappropriate"].every((c) => categoryCodes.includes(c)), categoryCodes);
    const components = (await must(admin, "components", `/api/payroll/${school}/components`)).data;
    const componentCodes = (components.records || components).map((c) => c.code);
    check("H5 new school has the 6 standard salary components", ["basic", "housing", "transport", "social_security", "health_insurance", "income_tax"].every((c) => componentCodes.includes(c)), componentCodes);
    if (privileged || app.impersonated()) {
      const count = () => app.sql(`SELECT (SELECT COUNT(*) FROM operations.BehaviorCategory WHERE SchoolId='${school}')+(SELECT COUNT(*) FROM hr.SalaryComponent WHERE SchoolId='${school}');`);
      const before = count();
      try {
        app.sql(`EXEC core.SeedSchoolReferenceData '${school}';`);
        check("H5 seeding twice adds nothing", count() === before && before === "14", before);
      } catch (error) { check("H5 seeding procedure exists", false, String(error.stdout || error.message).slice(0, 160)); }
    }

    // ---- people
    const people = {};
    for (const [key, role, kind] of [["principal", "principal", "employees"], ["teacher", "teacher", "employees"], ["s1", "student", "students"], ["s2", "student", "students"], ["s3", "student", "students"]]) {
      const username = "qa." + key;
      const account = (await must(admin, "account " + key, "/api/admin/users", "POST", { name: "فحص " + key, username, role, scope: "school:" + school })).data;
      const person = { user: account.user.id, username, client: app.client(key) };
      if ((await person.client.login(username, account.temporaryPassword)).status !== 200) throw new Error("login " + key);
      person.password = password();
      await must(person.client, "password " + key, "/api/auth/password", "POST", { currentPassword: account.temporaryPassword, newPassword: person.password });
      const found = (await must(admin, "candidate", `/api/people/${school}/${kind}/accounts?search=${username}`)).data.records.find((r) => r.username === username);
      person.id = (await must(admin, "profile " + key, `/api/people/${school}/${kind}`, "POST", {
        givenName: "فحص", familyName: key, accountId: found.id, personRevision: found.personRevision,
        number: key.toUpperCase(), status: "active", ...(kind === "employees" ? { hireDate: "2025-09-01" } : {}),
      })).id;
      people[key] = person;
    }
    const { principal, teacher } = people;
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Amman" }).format(new Date());
    const day = (offset) => new Date(Date.parse(today) + offset * 864e5).toISOString().slice(0, 10);
    const academic = async (kind, body) => (await must(admin, kind, `/api/academic/${school}/${kind}`, "POST", { ...body, status: "active" })).id;
    const year = await academic("years", { code: "Y", name: "سنة", startDate: day(-60), endDate: day(200) });
    const stage = await academic("stages", { code: "S", name: "مرحلة", sortOrder: 1 });
    const grade = await academic("grades", { code: "G", name: "صف", stageId: stage, sortOrder: 1 });
    const klass = await academic("classes", { code: "C", name: "شعبة", yearId: year, gradeId: grade, capacity: 30 });
    const enrolled = [];
    for (const key of ["s1", "s2", "s3"]) enrolled.push((await must(admin, "enrol", `/api/enrollments/${school}`, "POST", { studentId: people[key].id, yearId: year, classId: klass, startDate: day(-60), status: "active" })).id);

    // ---- H2: the audit log shows every module, not only account changes
    const audit = await call(admin, "H2 the audit log opens as the admin screen requests it", 200, "/api/admin/audit");
    const actions = audit.status === 200 ? JSON.parse(audit.text).data.map((e) => e.action) : [];
    check("H2 audit shows academic events", actions.some((a) => a.startsWith("academic.")), [...new Set(actions)].slice(0, 20));
    check("H2 audit shows school and enrollment events", actions.some((a) => a.startsWith("core.school")) && actions.some((a) => a.startsWith("enrollments")), [...new Set(actions)]);
    check("H2 audit still shows account events", actions.some((a) => ["create", "password.set", "update"].includes(a)), [...new Set(actions)]);
    await call(principal.client, "H2 audit stays admin-only", [403, 404], "/api/admin/audit");

    // ---- H3: the leave-balance screen's employee list opens for whoever manages balances
    const options = await call(admin, "H3 admin loads the employee list for leave balances", 200, `/api/workflows/options/employees?schoolId=${school}`);
    const optionIds = options.status === 200 ? JSON.parse(options.text).data.records.map((r) => r.id) : [];
    check("H3 the list contains the school's employees", [principal.id, teacher.id].every((id) => optionIds.includes(id)), optionIds);
    await call(admin, "H3 leave balances screen data loads", 200, `/api/workflows/leave-balances?schoolId=${school}&offset=0&limit=20`);
    await call(teacher.client, "H3 a teacher still cannot list employees", 403, `/api/workflows/options/employees?schoolId=${school}`);

    // ---- H4: bus capacity
    const bus = "/api/transport/" + school;
    const route = (await must(admin, "route", bus + "/routes", "POST", { code: "R", name: "مسار", status: "active" })).id;
    await must(admin, "stops", `${bus}/routes/${route}/stops`, "POST", [{ name: "الدوار", sequenceNo: 1 }, { name: "المدرسة", sequenceNo: 2 }]);
    const stops = (await must(admin, "route detail", `${bus}/routes/${route}`)).data.stops;
    const riders = [];
    for (const studentEnrollmentId of enrolled) riders.push((await must(admin, "rider", bus + "/enrollments", "POST", { studentEnrollmentId, routeId: route, pickupRouteStopId: stops[0].id, dropoffRouteStopId: stops[1].id, validFrom: day(-60), status: "active" })).id);
    const small = (await must(admin, "vehicle", bus + "/vehicles", "POST", { registrationNo: "TWO-SEATS", capacity: 2, status: "active" })).id;
    const newRun = async (direction) => {
      const id = (await must(admin, "run", bus + "/runs", "POST", { routeId: route, runDate: today, direction, vehicleId: small, driverEmployeeId: teacher.id })).id;
      await must(admin, "run start", `${bus}/runs/${id}/status`, "POST", { status: "in_progress" });
      return id;
    };
    const ride = (run, action, rider) => admin.request(`${bus}/runs/${run}/rides/${action}`, "POST", { transportEnrollmentId: rider });
    const morning = await newRun("morning");
    check("H4 first seat", (await ride(morning, "board", riders[0])).status === 200);
    check("H4 second seat", (await ride(morning, "board", riders[1])).status === 200);
    const third = await ride(morning, "board", riders[2]);
    check("H4 third rider refused on a two-seat bus", third.status === 409 && /ممتلئة/.test(third.text), `${third.status} ${third.text.slice(0, 160)}`);
    check("H4 re-recording a rider already on board is allowed", (await ride(morning, "board", riders[0])).status === 200);
    check("H4 alighting frees a seat", (await ride(morning, "alight", riders[0])).status === 200);
    check("H4 the freed seat can be taken", (await ride(morning, "board", riders[2])).status === 200);
    const afternoon = await newRun("afternoon");
    const parallel = await Promise.all(riders.map((r) => ride(afternoon, "board", r)));
    const statuses = parallel.map((r) => r.status).sort();
    check("H4 concurrent boardings never exceed the seats", JSON.stringify(statuses) === JSON.stringify([200, 200, 409]), statuses);

    // ---- H6: license plans can be created and used; only the platform owner manages them
    const plans = "/api/tenancy/plans";
    const plan = (await call(admin, "H6 platform owner creates a plan", 201, plans, "POST", { code: "school-small", name: "مدرسة صغيرة", maxSchools: 1, maxStudents: 3 })).text;
    const planId = JSON.parse(plan).data?.id;
    await call(admin, "H6 duplicate plan code refused", 409, plans, "POST", { code: "school-small", name: "مكرر", maxSchools: 2, maxStudents: 10 });
    await call(admin, "H6 invalid plan code refused", 400, plans, "POST", { code: "Bad Code!", name: "خطأ", maxSchools: 1, maxStudents: 1 });
    await call(principal.client, "H6 a principal cannot create plans", 403, plans, "POST", { code: "mine", name: "خطتي", maxSchools: 9, maxStudents: 9999 });
    const listed = JSON.parse((await must(admin, "plans", plans)).text).data.records;
    check("H6 the plan is listed for licensing", listed.some((p) => p.id === planId && p.maxStudents === 3), listed);
    await call(admin, "H6 a license is issued from the plan", 201, "/api/tenancy/licenses", "POST", { organizationId: org, licensePlanId: planId, validFrom: day(-1), validTo: day(365), status: "active" });
    await call(principal.client, "H6 a principal cannot issue licenses", 403, "/api/tenancy/licenses", "POST", { organizationId: org, licensePlanId: planId, validFrom: day(-1), validTo: day(365), status: "active" });
    await call(admin, "H6 a plan cannot drop below what a licensed organization uses", 409, plans, "POST", { id: planId, code: "school-small", name: "مدرسة صغيرة", maxSchools: 1, maxStudents: 2 });
    await call(admin, "H6 a plan can be raised", 201, plans, "POST", { id: planId, code: "school-small", name: "مدرسة صغيرة", maxSchools: 2, maxStudents: 50 });

    // ---- H7: the drift clean-up removes exactly the grants no migration defines
    if (privileged || app.impersonated()) {
      const drift = "(r.Code IN('parent','student','receptionist','transport_officer','hr_officer') AND p.Code='communications.manage') OR (r.Code='principal' AND p.Code IN('contracts.read','payroll.read','school.manage','workspace.read','grading.policies.prepare'))";
      const total = () => app.sql("SELECT COUNT(*) FROM security.RolePermission;");
      const baseline = total();
      app.sql(`INSERT security.RolePermission(RoleId,PermissionId) SELECT r.RoleId,p.PermissionId FROM security.Role r CROSS JOIN security.Permission p WHERE (${drift}) AND NOT EXISTS(SELECT 1 FROM security.RolePermission x WHERE x.RoleId=r.RoleId AND x.PermissionId=p.PermissionId);`);
      check("H7 the ten drifted grants were planted", Number(total()) - Number(baseline) === 10, Number(total()) - Number(baseline));
      const file = path.join(__dirname, "../../database/migrations/063_school_reference_data_and_role_drift.sql");
      if (!fs.existsSync(file)) check("H7 drift clean-up migration exists", false); else {
      const migration = fs.readFileSync(path.join(__dirname, "../../database/migrations/063_school_reference_data_and_role_drift.sql"), "utf8");
      const cleanup = migration.slice(migration.indexOf("DELETE rp FROM security.RolePermission rp"), migration.lastIndexOf("GO"));
      app.sql(cleanup);
      check("H7 the clean-up removes them and nothing else", total() === baseline, { before: baseline, after: total() });
      }
    }

    // ---- H1 (last): a school behind one address signs in without being throttled
    const loginStatuses = [];
    for (let i = 0; i < 40; i++) loginStatuses.push((await app.client("rush" + i).login(principal.username, principal.password, { retry: false })).status);
    check("H1 40 sign-ins from one address in a minute all succeed", loginStatuses.every((s) => s === 200), loginStatuses.join(","));
    const changes = [];
    for (let i = 0; i < 11; i++) changes.push((await principal.client.request("/api/auth/password", "POST", { currentPassword: "wrong-" + i, newPassword: password() })).status);
    // The setup step already spent one change of this account's minute, if it was less than a minute ago.
    const firstLimited = changes.indexOf(429);
    check("H1 password change has its own per-account limit", [9, 10].includes(firstLimited) && changes.slice(0, firstLimited).every((s) => s === 400) && changes.slice(firstLimited).every((s) => s === 429), changes.join(","));
    const locked = app.client("locked");
    for (let i = 0; i < 5; i++) await locked.login(teacher.username, "wrong-password-" + i, { retry: false });
    check("H1 the account lockout still stops guessing one account", (await locked.login(teacher.username, teacher.password, { retry: false })).status === 401);
    // 6 failures so far from this address; password spraying across unknown accounts hits the address limit.
    const spray = app.client("spray");
    const sprayStatuses = [];
    for (let i = 0; i < 30; i++) sprayStatuses.push((await spray.login("qa.nobody" + i, "Guess" + i + "secret!", { retry: false })).status);
    const firstBlocked = sprayStatuses.indexOf(429);
    check("H1 failed attempts from one address are limited after 30", firstBlocked === 24 && sprayStatuses.slice(firstBlocked).every((s) => s === 429), sprayStatuses.join(","));
    check("H1 while limited, even a correct password waits", (await app.client("after").login(people.s1.username, people.s1.password, { retry: false })).status === 429);
  } catch (error) {
    failed.push("crash");
    console.error(error);
    console.error(app.log().slice(-3000));
  } finally {
    await app.stop();
  }
  console.log(`\nPASS high findings (${privileged ? "developer identity" : "awn_backend"}): ${passed} passed, ${failed.length} failed${failed.length ? ": " + failed.join(", ") : ""}`);
  process.exitCode = failed.length ? 1 : 0;
})().catch((error) => { console.error(error); process.exitCode = 1; });
