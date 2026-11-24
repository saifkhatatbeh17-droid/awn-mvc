// A full school's timetable: 32 sections, 51 teachers and 1000 first-term lessons (the demo school without students).
// Saving a lesson stays fast as the timetable fills, the automatic distribution places a full teacher's load in a
// full school, and the conflict rules still hold in the service and in the database triggers.
// Runs on a temporary clean install as a member of awn_backend.
"use strict";
const crypto = require("node:crypto");
const { start } = require("./harness.cjs");
const { client } = require("../../scripts/demo/http-client.cjs");
const { seed } = require("../../scripts/demo/seed-demo-school.cjs");

let passed = 0;
const failed = [];
function check(label, condition, detail = "") {
  if (condition) { passed++; return; }
  failed.push(label);
  console.log(`FAIL ${label}${detail === "" ? "" : " :: " + String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 400)}`);
}
const average = (list) => Math.round(list.reduce((a, b) => a + b, 0) / Math.max(list.length, 1));

(async () => {
  const app = await start({ impersonate: true, port: 5097 });
  try {
    const admin = client(app.base, "admin");
    if ((await admin.login("qa.owner", app.temporaryPassword)).status !== 200) throw new Error("admin login");
    const password = "Madrasa" + crypto.randomBytes(8).toString("hex") + "7k";
    await admin.request("/api/auth/password", "POST", { currentPassword: app.temporaryPassword, newPassword: password });
    check("limited identity is really in use", app.impersonated());

    // The first teacher with 20 or more periods in four subjects is left for the automatic distribution.
    const chosen = new Map();
    const skipLessons = (t) => {
      if (t.load >= 20 && ["ARB", "MATH", "ENG", "SCI"].includes(t.subject) && !chosen.has(t.subject)) chosen.set(t.subject, t);
      return chosen.get(t.subject) === t;
    };
    const started = Date.now();
    const school = await seed({ admin, sql: app.sql, password, client: (label) => client(app.base, label), log: () => {}, people: false, skipLessons });
    const T = school.T, t1 = school.terms[0].id;
    check("four teachers are left for the distribution", chosen.size === 4, [...chosen.keys()]);
    check("every other lesson is saved without a conflict", school.unplaced.length === 0, school.unplaced.slice(0, 3));
    const saved = school.timings.length;
    check("the school has a full first-term timetable", saved > 850, saved);
    const first = average(school.timings.slice(0, 100)), last = average(school.timings.slice(-100));
    console.log(`lesson save: first 100 average ${first} ms, last 100 average ${last} ms (${saved} lessons, seeded in ${Math.round((Date.now() - started) / 1000)} s)`);
    check("saving a lesson stays fast when the timetable is full", last < 400, last);

    // ---- The automatic distribution places a full load among about 900 fixed lessons.
    for (const [subject, t] of chosen) {
      const began = Date.now();
      const preview = await admin.request(T + "/auto-distribute", "POST", { employeeId: t.id, termId: t1, apply: false }, { timeout: 60000 });
      const took = Date.now() - began;
      check(`${subject}: the preview finds a full week`, preview.status === 200 && preview.data?.records?.length === t.load, `${preview.status} ${preview.text.slice(0, 200)}`);
      check(`${subject}: the preview answers within 10 seconds`, took < 10000, took);
      const applied = await admin.request(T + "/auto-distribute", "POST", { employeeId: t.id, termId: t1, apply: true, token: preview.data?.token }, { timeout: 60000 });
      check(`${subject}: the distribution is saved`, applied.status === 200, `${applied.status} ${applied.text.slice(0, 200)}`);
      const count = Number(app.sql(`SELECT COUNT(*) FROM academic.TimetableLesson l JOIN academic.TeachingAssignment a ON a.TeachingAssignmentId=l.TeachingAssignmentId WHERE a.EmployeeId='${t.id}' AND l.TermId='${t1}' AND l.Status='active';`));
      check(`${subject}: the teacher has the whole load in the timetable`, count === t.load, `${count}/${t.load}`);
      console.log(`distribution ${subject}: ${t.load} periods, preview ${took} ms`);
    }
    const clashes = Number(app.sql(`SELECT COUNT(*) FROM academic.TimetableLesson x JOIN academic.TimetableLesson y ON y.SchoolId=x.SchoolId AND y.TermId=x.TermId AND y.DayOfWeek=x.DayOfWeek AND y.PeriodId=x.PeriodId AND y.TimetableLessonId<x.TimetableLessonId
      JOIN academic.TeachingAssignment a ON a.TeachingAssignmentId=x.TeachingAssignmentId JOIN academic.TeachingAssignment b ON b.TeachingAssignmentId=y.TeachingAssignmentId
      WHERE x.SchoolId='${school.school}' AND x.Status='active' AND y.Status='active' AND (a.EmployeeId=b.EmployeeId OR a.ClassSectionId=b.ClassSectionId OR x.RoomId=y.RoomId);`));
    check("no teacher, section or room has two lessons at once", clashes === 0, clashes);

    // ---- The rules still hold: through the service, and in the database for a write that skips the service.
    const [lessonId, assignmentId, day, periodId, sectionId, employeeId] = app.sql(`SELECT TOP 1 CONVERT(char(36),l.TimetableLessonId)+'|'+CONVERT(char(36),l.TeachingAssignmentId)+'|'+CONVERT(varchar(2),l.DayOfWeek)+'|'+CONVERT(char(36),l.PeriodId)+'|'+CONVERT(char(36),a.ClassSectionId)+'|'+CONVERT(char(36),a.EmployeeId)
      FROM academic.TimetableLesson l JOIN academic.TeachingAssignment a ON a.TeachingAssignmentId=l.TeachingAssignmentId WHERE l.SchoolId='${school.school}' AND l.TermId='${t1}' ORDER BY l.TimetableLessonId;`).split("|");
    const sameSection = app.sql(`SELECT TOP 1 CONVERT(char(36),TeachingAssignmentId) FROM academic.TeachingAssignment WHERE ClassSectionId='${sectionId}' AND TermId='${t1}' AND EmployeeId<>'${employeeId}' ORDER BY TeachingAssignmentId;`);
    let r = await admin.request(T + "/lessons", "POST", { assignmentId: sameSection, dayOfWeek: Number(day), periodId, effectiveFrom: school.terms[0].start, effectiveTo: school.terms[0].end, status: "active", note: "تجربة تعارض" });
    check("the service refuses a second lesson for the section at the same time", r.status === 409, `${r.status} ${r.text.slice(0, 200)}`);
    let error = "";
    try {
      app.sql(`INSERT academic.TimetableLesson(SchoolId,SchoolYearId,TermId,TeachingAssignmentId,DayOfWeek,PeriodId,EffectiveFrom,EffectiveTo,Status)
        SELECT SchoolId,SchoolYearId,TermId,'${sameSection}',DayOfWeek,PeriodId,EffectiveFrom,EffectiveTo,'active' FROM academic.TimetableLesson WHERE TimetableLessonId='${lessonId}';`);
    } catch (e) { error = String(e.stdout || "") + String(e.stderr || "") + e.message; }
    check("the database refuses a clashing lesson written directly", error.includes("TimetableConflict"), error.slice(0, 300));
    // Moving an assignment to a teacher who is busy at that time is refused by the assignment trigger.
    const busyTeacher = app.sql(`SELECT TOP 1 CONVERT(char(36),a.EmployeeId) FROM academic.TimetableLesson l JOIN academic.TeachingAssignment a ON a.TeachingAssignmentId=l.TeachingAssignmentId
      WHERE l.SchoolId='${school.school}' AND l.TermId='${t1}' AND l.DayOfWeek=${Number(day)} AND l.PeriodId='${periodId}' AND a.EmployeeId<>'${employeeId}' ORDER BY a.EmployeeId;`);
    error = "";
    try { app.sql(`UPDATE academic.TeachingAssignment SET EmployeeId='${busyTeacher}' WHERE TeachingAssignmentId='${assignmentId}';`); }
    catch (e) { error = String(e.stdout || "") + String(e.stderr || "") + e.message; }
    check("the database refuses moving a lesson to a busy teacher", /TimetableConflict|52200|invariant/.test(error), error.slice(0, 300));
    // ---- Cover rules, now checked only for the written lessons: an approved leave of the lesson's teacher and a
    // substitute who is free at that time; then writes that break the cover must still be refused.
    const sqlError = (query) => { try { app.sql(query); return ""; } catch (e) { return String(e.stdout || "") + String(e.stderr || "") + e.message; } };
    let coverDate = new Date("2026-09-06T00:00:00Z");
    while (((coverDate.getUTCDay() + 6) % 7) + 1 !== Number(day)) coverDate = new Date(coverDate.getTime() + 864e5);
    const date = coverDate.toISOString().slice(0, 10);
    const owner = app.sql("SELECT CONVERT(char(36),UserId) FROM security.UserAccount WHERE NormalizedUsername='QA.OWNER';");
    // A substitute free at that time, with an assignment whose section is free too (for the busy check below).
    const [substitute, freeAssignment] = app.sql(`SELECT TOP 1 CONVERT(char(36),b.EmployeeId)+'|'+CONVERT(char(36),b.TeachingAssignmentId) FROM academic.TeachingAssignment b
      WHERE b.SchoolId='${school.school}' AND b.TermId='${t1}' AND b.Status='active' AND b.EmployeeId<>'${employeeId}'
        AND NOT EXISTS(SELECT 1 FROM academic.TimetableLesson l JOIN academic.TeachingAssignment a ON a.TeachingAssignmentId=l.TeachingAssignmentId WHERE l.TermId=b.TermId AND l.DayOfWeek=${Number(day)} AND l.PeriodId='${periodId}' AND l.Status='active' AND (a.EmployeeId=b.EmployeeId OR a.ClassSectionId=b.ClassSectionId))
      ORDER BY b.TeachingAssignmentId;`).split("|");
    const leave = crypto.randomUUID();
    error = sqlError(`INSERT attendance.LeaveRequest(LeaveRequestId,SchoolId,EmployeeId,LeaveTypeCode,StartDate,EndDate,Reason,Status) VALUES('${leave}','${school.school}','${employeeId}','sick','${date}','${date}',N'إجازة مرضية','approved');
      INSERT attendance.CoverAssignment(SchoolId,LeaveRequestId,TimetableLessonId,SubstituteEmployeeId,CoverDate,Status,AssignedByUserId) VALUES('${school.school}','${leave}','${lessonId}','${substitute}','${date}','active','${owner}');`);
    check("a valid cover is accepted", error === "", error.slice(0, 300));
    error = sqlError(`INSERT academic.TimetableLesson(SchoolId,SchoolYearId,TermId,TeachingAssignmentId,DayOfWeek,PeriodId,EffectiveFrom,EffectiveTo,Status)
      SELECT SchoolId,SchoolYearId,TermId,'${freeAssignment}',DayOfWeek,PeriodId,EffectiveFrom,EffectiveTo,'active' FROM academic.TimetableLesson WHERE TimetableLessonId='${lessonId}';`);
    check("a new lesson for the substitute at the covered time is refused", error.includes("CoverBusy"), error.slice(0, 300));
    error = sqlError(`UPDATE academic.TimetableLesson SET EffectiveTo=DATEADD(day,-1,'${date}') WHERE TimetableLessonId='${lessonId}';`);
    check("ending the covered lesson before the cover date is refused", error.includes("CoverScope"), error.slice(0, 300));
    error = sqlError(`UPDATE academic.TeachingAssignment SET EmployeeId='${substitute}' WHERE TeachingAssignmentId='${assignmentId}';`);
    check("giving the covered lesson to its substitute is refused", /CoverScope|TimetableConflict|invariant/.test(error), error.slice(0, 300));
    const triggers = Number(app.sql("SELECT COUNT(*) FROM sys.triggers WHERE parent_id=OBJECT_ID('academic.TimetableLesson');"));
    check("the timetable has one integrity trigger, not two copies", triggers === 1, triggers);
  } catch (e) {
    failed.push("run: " + e.message);
    console.log(e.stack);
    console.log(app.log().slice(-1500));
  } finally {
    await app.stop();
  }
  console.log(`${failed.length ? "FAIL" : "PASS"} ${passed}/${passed + failed.length}`);
  process.exit(failed.length ? 1 : 0);
})();
