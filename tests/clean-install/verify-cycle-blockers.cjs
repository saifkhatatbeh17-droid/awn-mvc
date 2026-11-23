// Regression suite for the three blockers found walking the school cycle from the screens
// (docs/QA-CLEAN-INSTALL-2026-11-22-AR.md, "المشي الفعلي على الدورة"):
//   1. the period and room setup service is missing from the section portal;
//   2. an approved policy that is not the classic four-slot distribution never reaches the teacher's sheet,
//      and homeroom review refuses it;
//   3. an active user's session ends after a fixed 30 minutes.
// Runs on a temporary clean install as a member of awn_backend, with a one-minute idle session.
"use strict";
const crypto = require("node:crypto");
const { start, sleep } = require("./harness.cjs");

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
  const app = await start({ impersonate: !privileged, port: 5083, env: { Session__IdleMinutes: "1" } });
  try {
    async function must(who, label, route, method = "GET", body) {
      const response = await who.request(route, method, body);
      if (![200, 201].includes(response.status)) throw new Error(`Setup step "${label}": ${response.status} ${response.text.slice(0, 300)}`);
      return response;
    }
    const json = (r) => JSON.parse(r.text);
    const admin = app.client("admin");
    if ((await admin.login("qa.owner", app.temporaryPassword)).status !== 200) throw new Error("admin login");
    if (!privileged) check("limited identity is really in use", app.impersonated());
    await must(admin, "admin password", "/api/auth/password", "POST", { currentPassword: app.temporaryPassword, newPassword: password() });
    const org = (await must(admin, "organisation", "/api/tenancy/organizations", "POST", { code: "CYCLE", name: "مؤسسة الدورة", countryCode: "JO", status: "active" })).id;
    const school = (await must(admin, "school", "/api/tenancy/schools", "POST", { organizationId: org, code: "C", name: "مدرسة الدورة", timeZoneId: "Asia/Amman", defaultCulture: "ar-JO", status: "active" })).id;

    // ---- blocker 1: the setup department lists period and room setup again
    const modules = (who) => who.request(`/api/workspace?schoolId=${school}`).then((r) => r.status === 200 ? (json(r).data?.modules || []).map((m) => m.id) : []);
    const adminModules = await modules(admin);
    check("1 the setup department offers period and room setup", adminModules.includes("timetable-setup"), adminModules);

    const people = {};
    for (const [key, role, kind] of [["principal", "principal", "employees"], ["supervisor", "supervisor", "employees"], ["teacher", "teacher", "employees"], ["s1", "student", "students"], ["s2", "student", "students"]]) {
      const username = "qa." + key;
      const account = (await must(admin, "account " + key, "/api/admin/users", "POST", { name: "فحص " + key, username, role, scope: "school:" + school })).data;
      const person = { user: account.user.id, username, client: app.client(key) };
      if ((await person.client.login(username, account.temporaryPassword, { retry: false })).status !== 200) throw new Error("login " + key);
      person.password = password();
      await must(person.client, "password " + key, "/api/auth/password", "POST", { currentPassword: account.temporaryPassword, newPassword: person.password });
      const found = (await must(admin, "candidate", `/api/people/${school}/${kind}/accounts?search=${username}`)).data.records.find((r) => r.username === username);
      person.id = (await must(admin, "profile " + key, `/api/people/${school}/${kind}`, "POST", {
        givenName: "فحص", familyName: key, accountId: found.id, personRevision: found.personRevision,
        number: key.toUpperCase(), status: "active", ...(kind === "employees" ? { hireDate: "2025-09-01" } : {}),
      })).id;
      people[key] = person;
    }
    const { principal, supervisor, teacher } = people;
    check("1 the principal does not get setup services", !(await modules(principal.client)).includes("timetable-setup"));
    const P = "/api/timetable/" + school;
    const period = await admin.request(P + "/periods", "POST", { code: "P1", name: "الحصة الأولى", sequenceNo: 1, startTime: "08:00:00", endTime: "08:45:00", status: "active", note: "إعداد" });
    check("1 the setup department creates a period", period.status === 201, period.status + " " + period.text.slice(0, 160));
    const room = await admin.request(P + "/rooms", "POST", { code: "R1", name: "قاعة", capacity: 30, status: "active", note: "إعداد" });
    check("1 the setup department creates a room", room.status === 201, room.status + " " + room.text.slice(0, 160));

    // ---- school structure
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Amman" }).format(new Date());
    const day = (offset) => new Date(Date.parse(today) + offset * 864e5).toISOString().slice(0, 10);
    const academic = async (kind, body) => (await must(admin, kind, `/api/academic/${school}/${kind}`, "POST", { ...body, status: "active" })).id;
    const year = await academic("years", { code: "Y", name: "سنة", startDate: day(-60), endDate: day(200) });
    const term = await academic("terms", { code: "T", name: "فصل", yearId: year, sequenceNo: 1, startDate: day(-60), endDate: day(100) });
    const stage = await academic("stages", { code: "S", name: "مرحلة", sortOrder: 1 });
    const grade = await academic("grades", { code: "G", name: "صف", stageId: stage, sortOrder: 1 });
    const subject = await academic("subjects", { code: "SCI", name: "العلوم", stageId: stage });
    const klass = await academic("classes", { code: "C1", name: "شعبة", yearId: year, gradeId: grade, capacity: 20 });
    for (const key of ["s1", "s2"]) await must(admin, "enrol", `/api/enrollments/${school}`, "POST", { studentId: people[key].id, yearId: year, classId: klass, startDate: day(-60), status: "active" });
    await must(principal.client, "workload", `/api/timetable/${school}/workload`, "POST", { termId: term, subjectId: subject, periods: 4, reduction: 0, note: "خطة", gradeId: grade });
    await must(principal.client, "capacity", `/api/timetable/${school}/workload`, "POST", { termId: term, subjectId: subject, periods: 20, reduction: 0, note: "طاقة", employeeId: teacher.id });
    const assignment = (await must(admin, "teaching", `/api/school-links/${school}/teaching`, "POST", { employeeId: teacher.id, yearId: year, termId: term, classId: klass, subjectId: subject, status: "active", note: "إسناد", weeklyPeriods: 4 })).id;
    await must(principal.client, "homeroom", "/api/homeroom", "POST", { classSectionId: klass, employeeId: teacher.id });
    await must(principal.client, "supervision scope", `/api/workflows/supervision-scopes?schoolId=${school}`, "POST", { supervisorId: supervisor.user, employeeId: teacher.id, subjectId: subject, validFrom: day(-60), validTo: null, note: "نطاق" });

    // ---- blocker 2: a school's own distribution (two numeric components and one descriptive skill)
    const G = "/api/grading/" + school;
    const policyId = crypto.randomUUID();
    await must(admin, "policy", G + "/policies", "POST", {
      id: policyId, yearId: year, termId: term, stageId: stage, gradeId: null, subjectId: null, code: "OWN", title: "توزيع المدرسة الخاص",
      mode: "hybrid", rounding: "nearest", totalMaximum: 100, levels: ["متقن", "يحتاج دعماً"],
      components: [
        { code: "PROJECT", name: "المشروع", maximumScore: 60, weight: 60, required: true },
        { code: "QUIZ", name: "الاختبار القصير", maximumScore: 40, weight: 40, required: true },
        { code: "TEAM", name: "مهارة التعاون", maximumScore: null, weight: null, required: true },
      ],
      revision: null,
    });
    const decide = async (who, action) => {
      const policy = json(await must(who, "policy detail", `${G}/policies/${policyId}`)).data;
      return must(who, "policy " + action, `${G}/policies/${policyId}/decision`, "POST", { action, revision: policy.item?.revision ?? policy.revision, note: "قرار " + action });
    };
    await decide(admin, "submit");
    await decide(principal.client, "approve");
    const sheetOptions = json(await must(teacher.client, "sheet options", G + "/sheets/options")).data;
    const offered = sheetOptions.options.policies.find((p) => p.id === policyId);
    check("2 the approved policy is offered on the teacher's sheet", offered?.isSheet === true, sheetOptions.options.policies);
    const bookId = crypto.randomUUID();
    const opened = await teacher.client.request(G + "/sheets", "POST", { id: bookId, teachingAssignmentId: assignment, policyId });
    check("2 the teacher opens a sheet for it", [200, 201].includes(opened.status), opened.status + " " + opened.text.slice(0, 200));
    let book = json(await must(teacher.client, "book", `${G}/books/${bookId}`)).data;
    check("2 the sheet carries the policy's own three components", book.components.map((c) => c.code).sort().join() === "PROJECT,QUIZ,TEAM", book.components.map((c) => c.code));
    const cells = [];
    for (const [index, row] of book.roster.entries()) for (const c of book.components)
      cells.push({ enrollmentId: row.id, componentId: c.id, score: c.maximumScore == null ? null : Number(c.maximumScore) * (index ? 0.5 : 0.9), level: c.maximumScore == null ? "متقن" : null, feedback: null });
    const saved = await teacher.client.request(`${G}/books/${bookId}/sheet-marks`, "PUT", { revision: book.item.revision, cells });
    check("2 numeric marks and descriptive levels are saved together", saved.status === 200, saved.status + " " + saved.text.slice(0, 200));
    book = json(await must(teacher.client, "book", `${G}/books/${bookId}`)).data;
    check("2 the saved levels come back", book.grades.filter((g) => g.level === "متقن").length === 2, book.grades);
    await must(teacher.client, "submit", `${G}/books/${bookId}/decision`, "POST", { action: "submit", revision: book.item.revision, note: "إرسال" });
    const homeroom = json(await must(teacher.client, "homeroom", "/api/homeroom")).data.assignments.find((h) => h.classId === klass);
    const marks = json(await must(teacher.client, "homeroom marks", `/api/homeroom/${homeroom.id}/grades?termId=${term}`)).data;
    check("2 homeroom sees the rows as complete", marks.rows.length === 2 && marks.rows.every((r) => r.complete), marks.rows.map((r) => [r.complete, r.finalScore]));
    check("2 homeroom lists the school's own components", marks.rows.every((r) => JSON.parse(r.descriptiveMarks || "[]").length === 3), marks.rows[0]?.descriptiveMarks);
    check("2 homeroom computes the weighted term total", marks.rows.map((r) => Number(r.finalScore)).sort().join() === "50,90", marks.rows.map((r) => r.finalScore));
    book = json(await must(teacher.client, "book", `${G}/books/${bookId}`)).data;
    const approved = await teacher.client.request(`/api/homeroom/${homeroom.id}/grades/approve`, "POST", { termId: term, books: [{ id: bookId, revision: book.item.revision }], note: "تدقيق مربي الصف" });
    check("2 the homeroom teacher approves it", approved.status === 200, approved.status + " " + approved.text.slice(0, 200));
    const step = async (who, action) => { const b = json(await must(who, "book", `${G}/books/${bookId}`)).data; return who.request(`${G}/books/${bookId}/decision`, "POST", { action, revision: b.item.revision, note: "قرار " + action }); };
    check("2 the supervisor reviews it", (await step(supervisor.client, "review")).status === 200);
    check("2 the principal approves it", (await step(principal.client, "approve")).status === 200);
    const published = await step(principal.client, "publish");
    check("2 the principal publishes it", published.status === 200, published.status + " " + published.text.slice(0, 200));

    // ---- blocker 3: activity keeps the session; one idle minute ends it
    const active = app.client("active");
    await active.login(people.s1.username, people.s1.password, { retry: false });
    const statuses = [];
    for (let i = 0; i < 6; i++) { await sleep(20000); statuses.push((await active.request("/api/auth/me")).status); }
    check("3 an active user stays signed in past the idle limit", statuses.every((s) => s === 200), statuses.join(","));
    await sleep(75000);
    check("3 an idle user is signed out after the idle limit", (await active.request("/api/auth/me")).status === 401);
  } catch (error) {
    failed.push("crash");
    console.error(error);
    console.error(app.log().slice(-3000));
  } finally {
    await app.stop();
  }
  console.log(`\nPASS cycle blockers (${privileged ? "developer identity" : "awn_backend"}): ${passed} passed, ${failed.length} failed${failed.length ? ": " + failed.join(", ") : ""}`);
  process.exitCode = failed.length ? 1 : 0;
})().catch((error) => { console.error(error); process.exitCode = 1; });
