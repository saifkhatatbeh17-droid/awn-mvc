// The student exam list tells each student where they stand (open, running, handed in, graded) and must not show a
// grade before the teacher releases it. One exam goes through its whole cycle here.
// Runs on a temporary clean install as a member of awn_backend (--privileged: developer identity).
"use strict";
const crypto = require("node:crypto");
const { start } = require("./harness.cjs");

const privileged = process.argv.includes("--privileged");
let passed = 0;
const failed = [];
function check(label, condition, detail = "") {
  if (condition) { passed++; return; }
  failed.push(label);
  console.log(`FAIL ${label}${detail === "" ? "" : " :: " + String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 400)}`);
}
const password = () => "Madrasa" + crypto.randomBytes(8).toString("hex") + "7k", uuid = () => crypto.randomUUID();

(async () => {
  const app = await start({ impersonate: !privileged, port: 5089 });
  try {
    async function must(who, label, route, method = "GET", body) {
      const response = await who.request(route, method, body);
      if (![200, 201].includes(response.status)) throw new Error(`Setup step "${label}": ${response.status} ${response.text.slice(0, 300)}`);
      return response;
    }
    const admin = app.client("admin");
    if ((await admin.login("qa.owner", app.temporaryPassword)).status !== 200) throw new Error("admin login");
    await must(admin, "admin password", "/api/auth/password", "POST", { currentPassword: app.temporaryPassword, newPassword: password() });
    const org = (await must(admin, "organisation", "/api/tenancy/organizations", "POST", { code: "EX", name: "مؤسسة", countryCode: "JO", status: "active" })).id;
    const school = (await must(admin, "school", "/api/tenancy/schools", "POST", { organizationId: org, code: "E", name: "مدرسة", timeZoneId: "Asia/Amman", defaultCulture: "ar-JO", status: "active" })).id;
    const people = {};
    for (const [key, role, kind] of [["supervisor", "supervisor", "employees"], ["teacher", "teacher", "employees"], ["student", "student", "students"], ["other", "student", "students"]]) {
      const username = "qa." + key, account = (await must(admin, "account " + key, "/api/admin/users", "POST", { name: "فحص " + key, username, role, scope: "school:" + school })).data;
      const person = { user: account.user.id, client: app.client(key) };
      if ((await person.client.login(username, account.temporaryPassword)).status !== 200) throw new Error("login " + key);
      await must(person.client, "password " + key, "/api/auth/password", "POST", { currentPassword: account.temporaryPassword, newPassword: password() });
      const found = (await must(admin, "candidate", `/api/people/${school}/${kind}/accounts?search=${username}`)).data.records.find((r) => r.username === username);
      person.id = (await must(admin, "profile " + key, `/api/people/${school}/${kind}`, "POST", { givenName: "فحص", familyName: key, accountId: found.id, personRevision: found.personRevision, number: key.toUpperCase(), status: "active", ...(kind === "employees" ? { hireDate: "2025-09-01" } : {}) })).id;
      people[key] = person;
    }
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Amman" }).format(new Date());
    const day = (offset) => new Date(Date.parse(today) + offset * 864e5).toISOString().slice(0, 10), from = day(-60);
    const academic = async (kind, body) => (await must(admin, kind, `/api/academic/${school}/${kind}`, "POST", { ...body, status: "active" })).id;
    const year = await academic("years", { code: "Y", name: "سنة", startDate: from, endDate: day(200) });
    const term = await academic("terms", { code: "T", name: "فصل", yearId: year, sequenceNo: 1, startDate: from, endDate: day(200) });
    const stage = await academic("stages", { code: "S", name: "مرحلة", sortOrder: 1 });
    const grade = await academic("grades", { code: "G", name: "صف", stageId: stage, sortOrder: 1 });
    const subject = await academic("subjects", { code: "M", name: "مادة", stageId: stage });
    const klass = await academic("classes", { code: "C", name: "شعبة", yearId: year, gradeId: grade, capacity: 20 });
    for (const pupil of [people.student, people.other]) await must(admin, "enrol", `/api/enrollments/${school}`, "POST", { studentId: pupil.id, yearId: year, classId: klass, startDate: from, status: "active" });
    for (const extra of [{ gradeId: grade }, { employeeId: people.teacher.id }]) await must(admin, "workload", `/api/timetable/${school}/workload`, "POST", { termId: term, subjectId: subject, periods: 5, reduction: 0, note: "فحص", ...extra });
    const assignment = (await must(admin, "teaching", `/api/school-links/${school}/teaching`, "POST", { employeeId: people.teacher.id, yearId: year, termId: term, classId: klass, subjectId: subject, status: "active", note: "فحص", weeklyPeriods: 5 })).id;
    await must(admin, "scope", "/api/workflows/supervision-scopes?schoolId=" + school, "POST", { supervisorId: people.supervisor.user, employeeId: people.teacher.id, subjectId: subject, validFrom: from, note: "فحص" });

    const A = "/api/assessment/" + school, teacher = people.teacher.client, student = people.student.client;
    const question = uuid();
    await must(teacher, "question", A + "/questions", "POST", { id: question, subjectId: subject, sourceId: null, revision: null, prompt: "2 + 2؟", type: "single_choice", bloomLevel: 1, options: [{ code: "1", text: "4" }, { code: "2", text: "5" }], correctCodes: ["1"], numericValue: null, tolerance: null, markingNotes: null });
    const decide = async (who, id, action) => must(who, action, `${A}/exams/${id}/decision`, "POST", { action, revision: (await must(who, "exam", `${A}/exams/${id}`)).data.exam.revision, note: "فحص" });
    const publish = async (title, opens, closes, maximumAttempts) => {
      const id = uuid();
      await must(teacher, "exam", A + "/exams", "POST", { id, assignmentId: assignment, title, opensAt: new Date(Date.now() + opens * 6e4).toISOString(), closesAt: new Date(Date.now() + closes * 6e4).toISOString(), durationMinutes: 20, maximumAttempts, questions: [{ questionId: question, maximumScore: 5 }], revision: null });
      await decide(teacher, id, "submit"); await decide(people.supervisor.client, id, "approve"); await decide(teacher, id, "publish");
      return id;
    };
    const later = await publish("لاحق", 60, 180, 1), late = await publish("يغلق آخرًا", -2, 170, 2), soon = await publish("يغلق أولًا", -2, 60, 1);
    const list = async (who = student) => (await must(who, "list", A + "/exams")).data.records;
    const one = async (id, who) => (await list(who)).find((e) => e.id === id);

    let rows = await list();
    check("what can be taken now comes first, by closing time, then what is coming", rows.map((e) => e.id).join() === [soon, late, later].join() && rows.map((e) => e.phase).join() === "open,open,upcoming", rows.map((e) => [e.title, e.phase]));
    check("an exam not taken yet has no attempt and no score", rows[0].attemptCount === 0 && rows[0].attemptStatus === null && rows[0].score === null && rows[0].maximumScore === 5, rows[0]);

    const attempt = (await must(student, "start", `${A}/exams/${soon}/attempts`, "POST", { id: uuid() })).id;
    let own = await one(soon);
    check("a running attempt is offered to continue", own.phase === "active" && own.activeAttemptId === attempt && own.attemptCount === 1, own);
    check("another student's list does not change", (await one(soon, people.other.client)).phase === "open");
    let paper = (await must(student, "paper", `${A}/attempts/${attempt}`)).data;
    check("the paper names its exam and hides the answer key", paper.attempt.title === "يغلق أولًا" && !("answerKey" in paper.questions[0]), paper);
    await must(student, "submit", `${A}/attempts/${attempt}/answers`, "PUT", { revision: paper.attempt.revision, submit: true, answers: [{ examQuestionId: paper.questions[0].questionId, answer: ["1"] }] });
    own = await one(soon);
    check("a handed-in exam is finished and shows no score", own.phase === "done" && own.attemptStatus === "submitted" && own.score === null, own);

    const first = (await must(student, "start", `${A}/exams/${late}/attempts`, "POST", { id: uuid() })).id;
    paper = (await must(student, "paper", `${A}/attempts/${first}`)).data;
    await must(student, "submit", `${A}/attempts/${first}/answers`, "PUT", { revision: paper.attempt.revision, submit: true, answers: [] });
    own = await one(late);
    check("a second allowed attempt keeps the exam open", own.phase === "open" && own.attemptCount === 1, own);

    await decide(teacher, soon, "close");
    const marking = (await must(teacher, "marking", `${A}/attempts/${attempt}`)).data;
    await must(teacher, "grade", `${A}/attempts/${attempt}/grade`, "POST", { revision: marking.attempt.revision, note: "فحص", scores: marking.questions.map((q) => ({ examResponseId: q.responseId, score: 4, feedback: null })) });
    own = await one(soon);
    check("a graded exam hides its score until release", own.attemptStatus === "graded" && own.score === null, own);
    await decide(teacher, soon, "release");
    own = await one(soon);
    check("a released exam shows the score", own.score === 4 && own.maximumScore === 5 && own.phase === "done", own);
    const detail = (await must(student, "detail", `${A}/exams/${soon}`)).data;
    check("the exam page agrees with the list", detail.exam.score === 4 && detail.exam.phase === "done" && detail.attempts.length === 1, detail);
    check("the teacher's list carries no student state", !("phase" in (await list(teacher))[0]));
  } catch (error) {
    failed.push("crash");
    console.error(error);
    console.error(app.log().slice(-3000));
  } finally {
    await app.stop();
  }
  console.log(`\n${failed.length ? "FAIL" : "PASS"} student exams (${privileged ? "developer identity" : "awn_backend"}): ${passed} passed, ${failed.length} failed${failed.length ? ": " + failed.join(", ") : ""}`);
  process.exitCode = failed.length ? 1 : 0;
})().catch((error) => { console.error(error); process.exitCode = 1; });
