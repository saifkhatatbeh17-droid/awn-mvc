// Regression suite for the clean-install blockers B1-B5 and H8 (docs/QA-CLEAN-INSTALL-2026-11-22-AR.md).
// Default: the application runs as a member of awn_backend. --privileged uses the developer's SQL identity.
"use strict";
const crypto = require("node:crypto");
const { start } = require("./harness.cjs");

const privileged = process.argv.includes("--privileged");
let passed = 0;
const failed = [];
function check(label, condition, detail = "") {
  if (condition) { passed++; return; }
  failed.push(label);
  console.log(`FAIL ${label}${detail === "" ? "" : " :: " + String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 240)}`);
}
const password = () => "Madrasa" + crypto.randomBytes(8).toString("hex") + "7k";

(async () => {
  const app = await start({ impersonate: !privileged });
  try {
    const OK = [200, 201];
    async function call(who, label, expected, route, method = "GET", body) {
      const response = await who.request(route, method, body);
      check(label, [].concat(expected).includes(response.status), `${response.status} ${response.text}`);
      return response;
    }
    async function must(who, label, route, method = "GET", body) {
      const response = await who.request(route, method, body);
      if (!OK.includes(response.status)) throw new Error(`Setup step "${label}": ${response.status} ${response.text.slice(0, 300)}`);
      return response;
    }

    // B1
    check("B1 Production CLI creates the first admin", app.setup.production.status === 0, app.setup.production.stderr);
    check("B1 second run is refused", app.setup.repeat.status !== 0 && app.setup.accounts === 1);
    check("B1 refusal is the empty-table guard", /52500|empty UserAccount table/.test(app.setup.repeat.stderr), app.setup.repeat.stderr);

    const admin = app.client("admin");
    const signedIn = await admin.login("qa.owner", app.temporaryPassword);
    check("B5 sign-in works with the application's SQL role", signedIn.status === 200, signedIn.text);
    if (signedIn.status !== 200) return;
    if (!privileged) check("B5 limited identity is really in use", app.impersonated());
    await must(admin, "admin password", "/api/auth/password", "POST", { currentPassword: app.temporaryPassword, newPassword: password() });

    const org = (await must(admin, "organisation", "/api/tenancy/organizations", "POST", { code: "NOOR", name: "مؤسسة الفحص", countryCode: "JO", status: "active" })).id;
    const newSchool = async (code) => (await must(admin, "school", "/api/tenancy/schools", "POST", { organizationId: org, code, name: "مدرسة " + code, timeZoneId: "Asia/Amman", defaultCulture: "ar-JO", status: "active" })).id;
    const school = await newSchool("A"), otherSchool = await newSchool("B"), people = {};
    for (const [key, role, kind] of [
      ["admin2", "admin"], ["principal", "principal", "employees"], ["supervisor", "supervisor", "employees"],
      ["teacher", "teacher", "employees"], ["teacher2", "teacher", "employees"],
      ["student", "student", "students"], ["student2", "student", "students"],
      ["parent", "parent", "guardians"], ["parent2", "parent", "guardians"], ["foreign", "teacher", "employees"],
    ]) {
      const target = key === "foreign" ? otherSchool : school, username = "qa." + key;
      const account = (await must(admin, "account " + key, "/api/admin/users", "POST", { name: "فحص " + key, username, role, scope: role === "admin" ? "global" : "school:" + target, ...(role === "admin" ? { departments: ["all"] } : {}) })).data;
      const person = { user: account.user.id, client: app.client(key) };
      if ((await person.client.login(username, account.temporaryPassword)).status !== 200) throw new Error("login " + key);
      await must(person.client, "password " + key, "/api/auth/password", "POST", { currentPassword: account.temporaryPassword, newPassword: password() });
      if (kind) {
        const found = (await must(admin, "candidate", `/api/people/${target}/${kind}/accounts?search=${username}`)).data.records.find((r) => r.username === username);
        person.id = (await must(admin, "profile " + key, `/api/people/${target}/${kind}`, "POST", {
          givenName: "فحص", familyName: key, accountId: found.id, personRevision: found.personRevision,
          ...(kind === "guardians" ? {} : { number: key.toUpperCase(), status: "active", ...(kind === "employees" ? { hireDate: "2025-09-01" } : {}) }),
        })).id;
      }
      people[key] = person;
    }
    const { admin2, principal, supervisor, teacher, teacher2, student, student2, parent, parent2, foreign } = people;

    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Amman" }).format(new Date());
    const day = (offset) => new Date(Date.parse(today) + offset * 864e5).toISOString().slice(0, 10);
    const from = day(-60), until = day(200);
    const academic = async (kind, body) => (await must(admin, kind, `/api/academic/${school}/${kind}`, "POST", { ...body, status: "active" })).id;
    const year = await academic("years", { code: "Y", name: "سنة الفحص", startDate: from, endDate: until });
    const term = await academic("terms", { code: "T", name: "فصل الفحص", yearId: year, sequenceNo: 1, startDate: from, endDate: until });
    const stage = await academic("stages", { code: "S", name: "مرحلة", sortOrder: 1 });
    const grade = await academic("grades", { code: "G", name: "صف", stageId: stage, sortOrder: 1 });
    const subject = await academic("subjects", { code: "M", name: "مادة", stageId: stage });
    const workload = (extra) => must(principal.client, "workload", `/api/timetable/${school}/workload`, "POST", { termId: term, subjectId: subject, periods: 5, reduction: 0, note: "فحص", ...extra });
    await workload({ gradeId: grade });
    const classes = [], enrolled = [];
    for (const [index, pupil, guardian, staff] of [[0, student, parent, teacher], [1, student2, parent2, teacher2]]) {
      classes[index] = await academic("classes", { code: "C" + index, name: "شعبة " + index, yearId: year, gradeId: grade, capacity: 20 });
      enrolled[index] = (await must(admin, "enrol", `/api/enrollments/${school}`, "POST", { studentId: pupil.id, yearId: year, classId: classes[index], startDate: from, status: "active" })).id;
      await must(admin, "family", `/api/school-links/${school}/guardians`, "POST", { studentId: pupil.id, guardianId: guardian.id, relationshipCode: "father", isPrimaryContact: true, canViewAttendance: true, canViewGrades: true, canViewFinance: true, validFrom: from, status: "active", note: "فحص" });
      await workload({ employeeId: staff.id });
      staff.assignment = (await must(admin, "teaching", `/api/school-links/${school}/teaching`, "POST", { employeeId: staff.id, yearId: year, termId: term, classId: classes[index], subjectId: subject, status: "active", note: "فحص", weeklyPeriods: 5 })).id;
    }

    // B2 + B4
    const talk = "/api/communication/" + school;
    const everyone = { principal, supervisor, teacher, teacher2, student, student2, parent, parent2 };
    for (const [who, expected] of [
      ["student", ["principal", "teacher"]], ["parent", ["principal", "teacher"]], ["student2", ["principal", "teacher2"]],
      ["teacher", ["principal", "supervisor", "teacher2", "student", "parent"]],
      ["supervisor", ["principal", "teacher", "teacher2"]],
      ["principal", ["supervisor", "teacher", "teacher2", "student", "student2", "parent", "parent2"]],
    ]) {
      const list = (await must(everyone[who].client, "recipients", talk + "/recipients")).data.recipients;
      check(`B2 recipients of ${who}`, JSON.stringify(list.map((r) => r.id).sort()) === JSON.stringify(expected.map((k) => everyone[k].user).sort()), list.map((r) => r.name));
      check(`B2 no login names for ${who}`, list.every((r) => r.username === undefined));
    }
    const open = (from_, label, to, expected) => call(from_.client, label, expected, talk + "/conversations", "POST", { subject: "فحص", participantUserIds: to.map((p) => p.user), initialMessage: "مرحبا" });
    const denied = [400, 403, 404];
    await open(teacher, "B2 other school rejected", [foreign], denied);
    await open(teacher, "B2 untaught student rejected", [student2], denied);
    await open(teacher, "B2 unrelated parent rejected", [parent2], denied);
    await open(teacher, "B2 one bad participant rejects all", [parent, student2], denied);
    await open(student, "B2 student to student rejected", [student2], denied);
    await open(parent, "B2 parent to parent rejected", [parent2], denied);
    await open(student, "B2 student to untaught teacher rejected", [teacher2], denied);
    await open(teacher, "B2 self-only conversation rejected", [teacher], denied);
    await open(parent, "B4 parent starts a conversation", [teacher], 201);
    await open(student, "B4 student starts a conversation", [teacher], 201);
    await open(parent, "B4 parent writes to the principal", [principal], 201);
    await open(supervisor, "B2 supervisor writes to staff", [teacher], 201);
    const thread = (await open(teacher, "B4 teacher writes to a parent", [parent], 201)).id;
    const pupilThread = (await open(teacher, "B4 teacher writes to a student", [student], 201)).id;
    const messages = `${talk}/conversations/${thread}/messages`;
    await call(parent.client, "B4 parent replies", 201, messages, "POST", { body: "شكرا" });
    await call(student.client, "B4 student replies", 201, `${talk}/conversations/${pupilThread}/messages`, "POST", { body: "شكرا" });
    await call(parent2.client, "B2 non-member cannot reply", 403, messages, "POST", { body: "تطفل" });
    await call(parent2.client, "B2 non-member cannot read", 403, messages);
    const form = new FormData();
    form.append("file", new Blob(["private"], { type: "text/plain" }), "private.txt");
    const file = (await must(teacher.client, "upload", "/api/files?schoolId=" + school, "POST", form)).id;
    await call(parent.client, "B2 cannot attach someone else's file", denied, messages, "POST", { body: "مرفق", attachmentFileId: file });
    await call(parent.client, "B4 parent still cannot publish circulars", 403, talk + "/circulars", "POST", { title: "لا", body: "لا", expiresOn: until, audiences: [{ audienceType: "school" }] });
    if (privileged || app.impersonated()) {
      // A conversation that predates the rule must not become a channel once students can reply.
      const legacy = crypto.randomUUID();
      app.sql(`INSERT learning.Conversation(ConversationId,SchoolId,Subject,CreatedByUserId) VALUES('${legacy}','${school}',N'legacy','${teacher.user}');INSERT learning.ConversationMember(SchoolId,ConversationId,UserId) VALUES('${school}','${legacy}','${teacher.user}'),('${school}','${legacy}','${student2.user}');`);
      await call(student2.client, "B2 legacy improper thread: student cannot reply", 403, `${talk}/conversations/${legacy}/messages`, "POST", { body: "رد" });
      await call(teacher.client, "B2 legacy improper thread: teacher cannot continue", 403, `${talk}/conversations/${legacy}/messages`, "POST", { body: "رد" });
    }

    // H8
    const bus = "/api/transport/" + school;
    const route = (await must(admin, "route", bus + "/routes", "POST", { code: "R", name: "مسار", status: "active" })).id;
    await must(admin, "stops", `${bus}/routes/${route}/stops`, "POST", [{ name: "الدوار", sequenceNo: 1 }, { name: "المدرسة", sequenceNo: 2 }]);
    const stops = (await must(admin, "route detail", `${bus}/routes/${route}`)).data.stops;
    const rider = (await must(admin, "rider", bus + "/enrollments", "POST", { studentEnrollmentId: enrolled[0], routeId: route, pickupRouteStopId: stops[0].id, dropoffRouteStopId: stops[1].id, validFrom: from, status: "active" })).id;
    const vehicle = (await must(admin, "vehicle", bus + "/vehicles", "POST", { registrationNo: "BUS", capacity: 9, status: "active" })).id;
    const run = (await must(admin, "run", bus + "/runs", "POST", { routeId: route, runDate: today, direction: "morning", vehicleId: vehicle, driverEmployeeId: teacher2.id })).id;
    await must(admin, "run start", `${bus}/runs/${run}/status`, "POST", { status: "in_progress" });
    await must(admin, "board", `${bus}/runs/${run}/rides/board`, "POST", { transportEnrollmentId: rider });
    for (const suffix of ["options", "vehicles", "routes", "routes/" + route, "runs", `runs/${run}/rides`, "enrollments"]) {
      for (const who of ["teacher", "supervisor", "student"]) await call(everyone[who].client, `H8 ${who} denied ${suffix.split("/")[0]}/${suffix.split("/").length}`, 403, `${bus}/${suffix}`);
      await call(principal.client, "H8 principal keeps " + suffix.split("/")[0], 200, `${bus}/${suffix}`);
    }
    for (const suffix of ["enrollments", `runs/${run}/rides`]) {
      const own = (await must(parent.client, "own riders", `${bus}/${suffix}`)).data.records;
      const none = (await must(parent2.client, "other riders", `${bus}/${suffix}`)).data.records;
      check("H8 parent sees only the own child", own.length === 1 && own[0].studentId === student.id, own);
      check("H8 parent without riders sees nobody", none.length === 0, none);
    }

    // B3
    const pay = "/api/payroll/" + school;
    // H5: a new school already has the standard salary components.
    const component = (await must(admin, "components", pay + "/components")).data.records.find((c) => c.code === "basic")?.id;
    if (!component) throw new Error("Setup: the seeded basic salary component is missing");
    await must(admin, "contract", pay + "/contracts", "POST", { employeeId: teacher.id, contractNumber: "C-1", contractType: "fixed_term", startDate: from, endDate: until, status: "active" });
    await must(admin, "salary", `${pay}/employees/${teacher.id}/components`, "POST", { employeeId: teacher.id, salaryComponentId: component, effectiveFrom: from, amount: 500, currencyCode: "JOD" });
    const newRun = async (runNo) => (await must(admin, "payroll run", pay + "/runs", "POST", { periodStart: day(-10), periodEnd: day(-1), runNo, currencyCode: "JOD" })).id;
    const decide = (who, label, id, action, expected) => call(who, label, expected, `${pay}/runs/${id}/decision`, "POST", { action, note: "فحص" });
    const flags = async (who, id) => (await must(who, "runs", pay + "/runs")).data.records.find((r) => r.id === id);
    const first = await newRun(1);
    await call(admin, "B5 payroll calculation", 200, `${pay}/runs/${first}/calculate`, "POST", {});
    await decide(admin, "B3 submit", first, "submit", 200);
    check("B3 maker is not offered approval", (await flags(admin, first)).canApprove === false);
    check("B3 independent admin is offered approval", (await flags(admin2.client, first)).canApprove === true);
    await decide(principal.client, "B3 principal has no payroll approval", first, "approve", 403);
    await decide(admin, "B3 maker cannot approve", first, "approve", 403);
    await decide(admin, "B3 unapproved cannot be paid", first, "pay", 409);
    await decide(admin2.client, "B3 independent approval", first, "approve", 200);
    await decide(admin, "B3 payment after independent approval", first, "pay", 200);
    const second = await newRun(2);
    await call(admin2.client, "B3 other admin calculates", 200, `${pay}/runs/${second}/calculate`, "POST", {});
    await decide(admin2.client, "B3 other admin submits", second, "submit", 200);
    await decide(admin, "B3 creator cannot approve after hand-over", second, "approve", 403);
    await decide(admin2.client, "B3 calculator cannot approve", second, "approve", 403);
    const third = await newRun(3);
    await call(admin2.client, "B3 calculation by one admin", 200, `${pay}/runs/${third}/calculate`, "POST", {});
    await decide(admin, "B3 submit by another admin", third, "submit", 200);
    await decide(admin2.client, "B3 the one who only calculated cannot approve", third, "approve", 403);
    await decide(admin, "B3 the one who only submitted cannot approve", third, "approve", 403);
    const payslips = (await must(teacher.client, "payslips", pay + "/my-payslips")).data.records;
    check("B3 only the paid run reaches the employee", payslips.length === 1, payslips);

    // B5: supervisory visits are written only through procedures
    await must(admin, "scope", "/api/workflows/supervision-scopes?schoolId=" + school, "POST", { supervisorId: supervisor.user, employeeId: teacher.id, subjectId: subject, validFrom: from, note: "فحص" });
    const rubricInput = { code: "R1", title: "بطاقة", criteria: [{ code: "C1", description: "إدارة الصف", maximumScore: 5 }], note: "فحص" };
    let rubric = await supervisor.client.request("/api/workflows/rubrics", "POST", rubricInput);
    if (!rubric.id) rubric = await must(principal.client, "rubric", "/api/workflows/rubrics", "POST", rubricInput);
    const visit = await call(supervisor.client, "B5 visit scheduled", OK, "/api/workflows/visits", "POST", { rubricId: rubric.id, employeeId: teacher.id, scheduledAt: new Date(Date.now() + 2 * 864e5).toISOString(), note: "زيارة", durationMinutes: 45 });
    if (visit.id) {
      const detail = (await must(supervisor.client, "visit", "/api/workflows/visits/" + visit.id)).data;
      await call(supervisor.client, "B5 visit cancelled", 200, `/api/workflows/visits/${visit.id}/decision`, "POST", { action: "cancel", revision: detail.visit.revision, recommendations: "تأجيل", ratings: [] });
    }
    // Save, complete and correct through the visit procedures. Completion needs the scheduled time to have passed.
    const soon = await call(supervisor.client, "B5 short visit scheduled", OK, "/api/workflows/visits", "POST", { rubricId: rubric.id, employeeId: teacher.id, scheduledAt: new Date(Date.now() + 4000).toISOString(), note: "زيارة قصيرة", durationMinutes: 45 });
    if (soon.id) {
      const decideVisit = async (label, action, extra = {}) => {
        const current = (await must(supervisor.client, "visit", "/api/workflows/visits/" + soon.id)).data;
        const criterion = current.ratings?.[0]?.id;
        return call(supervisor.client, label, OK, `/api/workflows/visits/${soon.id}/decision`, "POST", { action, revision: current.visit.revision, recommendations: "توصيات", ratings: [{ criterionId: criterion, score: 4, comment: null }], ...extra });
      };
      await decideVisit("B5 visit saved", "save");
      await new Promise((resolve) => setTimeout(resolve, 5000));
      await decideVisit("B5 visit completed", "complete");
      await decideVisit("B5 completed visit corrected", "correct", { ratings: [] });
    }
    if (!privileged) {
      const probe = (statement) => app.sql(`EXECUTE AS USER='qa_backend';BEGIN TRY ${statement};SELECT 'allowed';END TRY BEGIN CATCH SELECT 'denied:'+CONVERT(varchar(10),ERROR_NUMBER());END CATCH;REVERT;`);
      for (const statement of ["UPDATE hr.PayrollRun SET Status=Status WHERE 1=0", "UPDATE learning.SupervisoryVisit SET Status=Status WHERE 1=0", "UPDATE audit.AuditEvent SET Outcome=Outcome WHERE 1=0", "DELETE finance.Payment WHERE 1=0", "UPDATE learning.Message SET Body=Body WHERE 1=0", "DELETE security.RolePermission WHERE 1=0"])
        check("B5 still denied: " + statement, probe(statement).includes("denied:229"), probe(statement));
    }
  } catch (error) {
    check("suite completed", false, error.message);
  } finally {
    const refusals = [...new Set([...app.log().matchAll(/The (\w+) permission was denied on the object '(\w+)'/g)].map((m) => `${m[1]} ${m[2]}`))];
    check("B5 host logged no permission refusal", refusals.length === 0, refusals);
    await app.stop();
    console.log(`${failed.length ? "FAIL" : "PASS"} critical fixes (${privileged ? "privileged" : "awn_backend"}): ${passed} passed, ${failed.length} failed`);
    if (failed.length) process.exitCode = 1;
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
