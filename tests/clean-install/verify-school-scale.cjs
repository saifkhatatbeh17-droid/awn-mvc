// A full school's daily writes as the year fills up (the demo school: 762 students, 32 sections).
// Fees: tuition in four installments and books, then the cashier's payments; a payment stays fast as payments
// accumulate, and an overpaid installment, an installment plan above its charge and an over-refund are refused.
// Attendance: three months of registers; saving today's register stays fast. The rules that are now checked
// for the written rows only (attendance, enrolments, grade cells, homework marks) still refuse writes that skip
// the service. Runs on a temporary clean install as a member of awn_backend.
"use strict";
const crypto = require("node:crypto");
const { start } = require("./harness.cjs");
const { client } = require("../../scripts/demo/http-client.cjs");
const { seed, sqlFile } = require("../../scripts/demo/seed-demo-school.cjs");

let passed = 0;
const failed = [];
function check(label, condition, detail = "") {
  if (condition) { passed++; return; }
  failed.push(label);
  console.log(`FAIL ${label}${detail === "" ? "" : " :: " + String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 400)}`);
}
const average = (list) => Math.round(list.reduce((a, b) => a + b, 0) / Math.max(list.length, 1));
const uuid = () => crypto.randomUUID();

(async () => {
  const app = await start({ impersonate: true, port: 5099 });
  try {
    const admin = client(app.base, "admin");
    if ((await admin.login("qa.owner", app.temporaryPassword)).status !== 200) throw new Error("admin login");
    const password = "Madrasa" + crypto.randomBytes(8).toString("hex") + "7k";
    await admin.request("/api/auth/password", "POST", { currentPassword: app.temporaryPassword, newPassword: password });
    check("limited identity is really in use", app.impersonated());
    const school = await seed({ admin, sql: (q) => sqlFile(app.database, q), password, client: (label) => client(app.base, label), log: () => {}, people: true, skipLessons: () => true });
    const S = school.school, F = `/api/finance/${S}`;
    const must = async (label, route, method = "GET", body) => {
      const r = await admin.request(route, method, body);
      if (![200, 201].includes(r.status)) throw new Error(`${label}: ${r.status} ${r.text.slice(0, 300)}`);
      return r.data;
    };

    // ---- Every student's account: tuition in four installments and books.
    const tuition = (await must("item", F + "/items", "POST", { requestId: uuid(), code: "TUITION", name: "الرسوم الدراسية", description: null })).id;
    const books = (await must("item", F + "/items", "POST", { requestId: uuid(), code: "BOOKS", name: "الكتب", description: null })).id;
    const students = app.sql(`SELECT CONVERT(char(36),StudentId) FROM people.StudentProfile WHERE SchoolId='${S}' ORDER BY StudentNumber;`).split(/\s+/).filter(Boolean);
    const chargeTimes = [];
    for (const studentId of students) {
      const began = Date.now();
      const account = (await must("account", F + "/accounts", "POST", { requestId: uuid(), studentId, yearId: school.year, currency: "JOD" })).id;
      await must("tuition", `${F}/accounts/${account}/charges`, "POST", { requestId: uuid(), feeItemId: tuition, amount: 2000, description: "الرسوم", installments: ["2026-09-01", "2026-11-15", "2027-02-01", "2027-04-15"].map((dueDate) => ({ dueDate, amount: 500 })) });
      await must("books", `${F}/accounts/${account}/charges`, "POST", { requestId: uuid(), feeItemId: books, amount: 120, description: "الكتب", installments: [{ dueDate: "2026-09-01", amount: 120 }] });
      chargeTimes.push(Date.now() - began);
    }
    console.log(`accounts: first 100 ${average(chargeTimes.slice(0, 100))} ms, last 100 ${average(chargeTimes.slice(-100))} ms (${students.length} students)`);
    check("opening an account stays fast with the whole school charged", average(chargeTimes.slice(-100)) < 600, average(chargeTimes.slice(-100)));

    // ---- The cashier: the first two installments of every student, in order.
    const installments = app.sql(`SELECT CONVERT(char(36),i.InstallmentId)+'|'+CONVERT(varchar(20),i.Amount) FROM finance.Installment i JOIN finance.Charge c ON c.ChargeId=i.ChargeId
      WHERE i.SchoolId='${S}' AND i.DueDate<='2026-11-15' ORDER BY i.DueDate,i.InstallmentId;`).split(/\s+/).filter(Boolean).map((x) => x.split("|"));
    const payTimes = [];
    let serial = 1000;
    for (const [id, amount] of installments) {
      const began = Date.now();
      await must("payment", `${F}/installments/${id}/payments`, "POST", { requestId: uuid(), amount: Number(amount), method: "cash", reference: "سند قبض " + ++serial });
      payTimes.push(Date.now() - began);
    }
    const first = average(payTimes.slice(0, 100)), last = average(payTimes.slice(-100));
    console.log(`payments: first 100 ${first} ms, last 100 ${last} ms (${payTimes.length} payments)`);
    check("the school has a full year's opening payments", payTimes.length > 2000, payTimes.length);
    check("a payment stays fast as payments accumulate", last < 300, last);
    check("the last payments are not slower than the first", last < first * 3 + 50, `${first} → ${last}`);

    // ---- The rules still hold.
    const [open, openAmount] = app.sql(`SELECT TOP 1 CONVERT(char(36),InstallmentId)+'|'+CONVERT(varchar(20),Amount) FROM finance.Installment WHERE SchoolId='${S}' AND DueDate='2027-02-01' ORDER BY InstallmentId;`).split("|");
    let r = await admin.request(`${F}/installments/${open}/payments`, "POST", { requestId: uuid(), amount: Number(openAmount) + 50, method: "cash", reference: "زيادة" });
    check("the cashier cannot take more than the installment", r.status >= 400 && r.status < 500, `${r.status} ${r.text.slice(0, 200)}`);
    const sqlError = (query) => { try { app.sql(query); return ""; } catch (e) { return String(e.stdout || "") + String(e.stderr || "") + e.message; } };
    const attempt = uuid();
    let error = sqlError(`INSERT finance.PaymentAttempt(PaymentAttemptId,SchoolId,InstallmentId,ProviderCode,IdempotencyKey,Amount,CurrencyCode,Status) VALUES('${attempt}','${S}','${open}','cash','test-over',${Number(openAmount) + 50},'JOD','settled');
      INSERT finance.Payment(SchoolId,PaymentAttemptId,Amount,CurrencyCode,SettledAtUtc) VALUES('${S}','${attempt}',${Number(openAmount) + 50},'JOD',SYSUTCDATETIME());`);
    check("the database refuses an overpaid installment written directly", error.includes("InstallmentSettlement"), error.slice(0, 300));
    error = sqlError(`UPDATE finance.Installment SET Amount=Amount+1000 WHERE InstallmentId='${open}';`);
    check("the database refuses installments above their charge", error.includes("InstallmentBudget"), error.slice(0, 300));
    const paid = app.sql(`SELECT TOP 1 CONVERT(char(36),p.PaymentId)+'|'+CONVERT(varchar(20),p.Amount) FROM finance.Payment p WHERE p.SchoolId='${S}' ORDER BY p.PaymentId;`).split("|");
    const owner = app.sql("SELECT CONVERT(char(36),UserId) FROM security.UserAccount WHERE NormalizedUsername='QA.OWNER';");
    error = sqlError(`INSERT finance.PaymentReversal(SchoolId,PaymentId,Amount,Reason,ApprovedByUserId) VALUES('${S}','${paid[0]}',${Number(paid[1]) + 1},N'استرداد زائد','${owner}');`);
    check("the database refuses refunding more than was paid", error.includes("ReversalTotal"), error.slice(0, 300));
    const balance = Number(app.sql(`SELECT CONVERT(varchar(20),SUM(i.Amount)-COALESCE((SELECT SUM(p.Amount) FROM finance.Payment p JOIN finance.PaymentAttempt a ON a.PaymentAttemptId=p.PaymentAttemptId WHERE a.SchoolId='${S}'),0)) FROM finance.Installment i WHERE i.SchoolId='${S}';`));
    check("the books balance: charged minus paid is the two later installments", balance === students.length * 1000, balance);

    // ---- Attendance: three months of past registers (a morning register and six lessons a day for every section).
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Amman" }).format(new Date());
    sqlFile(app.database, `SET QUOTED_IDENTIFIER ON;
      DECLARE @s uniqueidentifier='${S}', @u uniqueidentifier=(SELECT UserId FROM security.UserAccount WHERE NormalizedUsername='QA.OWNER');
      DECLARE @d date=DATEADD(day,-90,'${today}');
      WHILE @d<'${today}'
      BEGIN
        IF DATEPART(weekday,@d) NOT IN (6,7)
        BEGIN
          DECLARE @sessions table(Id uniqueidentifier, ClassSectionId uniqueidentifier, PeriodId uniqueidentifier, SessionType varchar(20));
          DELETE @sessions;
          INSERT @sessions SELECT NEWID(),c.ClassSectionId,NULL,'student_day' FROM academic.ClassSection c WHERE c.SchoolId=@s
            UNION ALL SELECT NEWID(),c.ClassSectionId,p.PeriodId,'student_class' FROM academic.ClassSection c CROSS JOIN academic.PeriodDefinition p WHERE c.SchoolId=@s AND p.SchoolId=@s AND p.SequenceNo<=6;
          INSERT attendance.AttendanceSession(AttendanceSessionId,SchoolId,SessionDate,SessionType,ClassSectionId,PeriodId,TakenByUserId,Status) SELECT Id,@s,@d,SessionType,ClassSectionId,PeriodId,@u,'draft' FROM @sessions;
          INSERT attendance.StudentAttendance(AttendanceSessionId,SchoolId,EnrollmentId,StatusCode,RecordedByUserId)
            SELECT x.Id,@s,e.EnrollmentId,CASE WHEN ABS(CHECKSUM(NEWID()))%30=0 THEN 'absent' ELSE 'present' END,@u FROM @sessions x JOIN people.StudentEnrollment e ON e.ClassSectionId=x.ClassSectionId AND e.Status='active' AND e.StartDate<=@d;
          UPDATE a SET Status='submitted',SubmittedAtUtc=SYSUTCDATETIME() FROM attendance.AttendanceSession a JOIN @sessions x ON x.Id=a.AttendanceSessionId;
        END
        SET @d=DATEADD(day,1,@d);
      END`);
    const marks = Number(app.sql(`SELECT COUNT(*) FROM attendance.StudentAttendance WHERE SchoolId='${S}';`));
    check("three months of attendance are on record", marks > 250000, marks);
    const registerTimes = [];
    for (const s of school.sections.filter((x) => x.homeroom).slice(0, 12)) {
      const teacher = client(app.base, "homeroom");
      await teacher.login(s.homeroom.person.username, password, { retry: false });
      const route = `/api/attendance/classes/${s.id}?date=${today}&schoolId=${S}`;
      const began = Date.now();
      const reg = (await teacher.request(route)).data;
      const saved = await teacher.request(route, "PUT", { revision: reg.revision, action: "submit", note: "الحضور الصباحي", records: reg.records.map((r) => ({ enrollmentId: r.enrollmentId, status: "present", reason: null })) });
      registerTimes.push(Date.now() - began);
      if (saved.status !== 200) check("a homeroom teacher saves today's register", false, `${saved.status} ${saved.text.slice(0, 200)}`);
    }
    console.log(`attendance: ${marks} marks on record, today's register saved in ${average(registerTimes)} ms on average`);
    check("saving a register stays fast with three months on record", average(registerTimes) < 400, average(registerTimes));

    // A mark for a student of another section, and moving a student who has marks to another section.
    const [session, sessionClass] = app.sql(`SELECT TOP 1 CONVERT(char(36),AttendanceSessionId)+'|'+CONVERT(char(36),ClassSectionId) FROM attendance.AttendanceSession WHERE SchoolId='${S}' AND SessionType='student_day' ORDER BY SessionDate,AttendanceSessionId;`).split("|");
    const stranger = app.sql(`SELECT TOP 1 CONVERT(char(36),EnrollmentId) FROM people.StudentEnrollment WHERE SchoolId='${S}' AND ClassSectionId<>'${sessionClass}' ORDER BY EnrollmentId;`);
    error = sqlError(`SET QUOTED_IDENTIFIER ON;INSERT attendance.StudentAttendance(AttendanceSessionId,SchoolId,EnrollmentId,StatusCode,RecordedByUserId) VALUES('${session}','${S}','${stranger}','present','${owner}');`);
    check("the database refuses a mark for a student of another section", /AttendanceEnrollment|Frozen|frozen|submitted/.test(error), error.slice(0, 300));
    const member = app.sql(`SELECT TOP 1 CONVERT(char(36),EnrollmentId) FROM attendance.StudentAttendance WHERE AttendanceSessionId='${session}' ORDER BY EnrollmentId;`);
    const otherClass = app.sql(`SELECT TOP 1 CONVERT(char(36),ClassSectionId) FROM academic.ClassSection WHERE SchoolId='${S}' AND ClassSectionId<>'${sessionClass}' ORDER BY Code;`);
    error = sqlError(`SET QUOTED_IDENTIFIER ON;UPDATE people.StudentEnrollment SET ClassSectionId='${otherClass}' WHERE EnrollmentId='${member}';`);
    check("the database refuses moving a student away from their recorded section", /AttendanceEnrollment|invariant/.test(error), error.slice(0, 300));

    // ---- Grade cells and homework marks, through the school's own screens, then written past them.
    const principal = client(app.base, "principal"), teacherT = school.sections[0].homeroom, teacher = client(app.base, "teacher");
    await principal.login("ofuq.principal", password, { retry: false });
    await teacher.login(teacherT.person.username, password, { retry: false });
    const G = `/api/grading/${S}`, stage = app.sql(`SELECT CONVERT(char(36),g.StageId) FROM academic.ClassSection c JOIN academic.GradeLevel g ON g.GradeLevelId=c.GradeLevelId WHERE c.ClassSectionId='${school.sections[0].id}';`);
    const policyId = uuid();
    await must("policy", G + "/policies", "POST", { id: policyId, yearId: school.year, termId: school.terms[0].id, stageId: stage, gradeId: null, subjectId: null, code: "T1", title: "توزيع الفصل الأول", mode: "weighted", rounding: "nearest", totalMaximum: 100, levels: [],
      components: [{ code: "MONTH1", name: "الشهري الأول", maximumScore: 20, weight: 20, required: true }, { code: "REST", name: "بقية العلامة", maximumScore: 80, weight: 80, required: true }], revision: null });
    for (const [who, action] of [[admin, "submit"], [principal, "approve"]]) {
      const p = (await who.request(`${G}/policies/${policyId}`)).data;
      await who.request(`${G}/policies/${policyId}/decision`, "POST", { action, revision: p.item?.revision ?? p.revision, note: action });
    }
    const assignment = school.lessons.find((l) => l.assignment.term === "T1" && l.assignment.teacher === teacherT).assignment;
    const bookId = uuid();
    r = await teacher.request(G + "/sheets", "POST", { id: bookId, teachingAssignmentId: assignment.id, policyId });
    check("the teacher opens a grade sheet", [200, 201].includes(r.status), `${r.status} ${r.text.slice(0, 200)}`);
    const book = (await teacher.request(`${G}/books/${bookId}`)).data;
    const month1 = book.components.find((c) => c.code === "MONTH1");
    r = await teacher.request(`${G}/books/${bookId}/sheet-marks`, "PUT", { revision: book.item.revision, cells: book.roster.map((row) => ({ enrollmentId: row.id, componentId: month1.id, score: 15, level: null, feedback: null })) });
    check("the teacher saves the first monthly marks", r.status === 200, `${r.status} ${r.text.slice(0, 200)}`);
    error = sqlError(`SET QUOTED_IDENTIFIER ON;UPDATE TOP(1) assessment.GradeItem SET Score=25 WHERE GradebookId='${bookId}';`);
    check("the database refuses a mark above the component's maximum", error.includes("GradeScore"), error.slice(0, 300));

    const L = `/api/learning/${S}`, homework = uuid(), due = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
    await teacher.request(L + "/assignments", "POST", { id: homework, teachingAssignmentId: assignment.id, title: "واجب", instructions: "حل التمارين", dueAt: `${due}T20:00:00Z`, dueAtLocal: `${due}T22:00`, maximumScore: 10, allowLate: true, fileIds: [], revision: null });
    const draft = (await teacher.request(`${L}/assignments/${homework}`)).data;
    await teacher.request(`${L}/assignments/${homework}/decision`, "POST", { action: "publish", revision: draft.revision ?? draft.item?.revision ?? draft.assignment?.revision });
    const studentName = app.sql(`SELECT TOP 1 u.Username FROM people.StudentEnrollment e JOIN people.StudentProfile sp ON sp.StudentId=e.StudentId JOIN security.UserAccount u ON u.PersonId=sp.PersonId WHERE e.ClassSectionId='${assignment.section.id}' ORDER BY u.Username;`);
    const student = client(app.base, "student");
    await student.login(studentName, password, { retry: false });
    const listed = async () => (await student.request(L + "/assignments")).data.records.find((x) => x.id === homework);
    let own = await listed();
    check("the student's list asks for homework that is not handed in", own?.actionable === true && own.submissionStatus === null && own.score === null, JSON.stringify(own));
    const sub = (await student.request(`${L}/assignments/${homework}/submission`)).data;
    r = await student.request(`${L}/assignments/${homework}/submission`, "PUT", { revision: sub?.revision ?? null, text: "الحل", fileIds: [], submit: true });
    check("a student hands in the homework", r.status === 200, `${r.status} ${r.text.slice(0, 200)}`);
    own = await listed();
    check("handed-in homework no longer asks for work", own?.actionable === false && own.submissionStatus === "submitted", JSON.stringify(own));
    const review = async (body) => {
      const mine = (await teacher.request(`${L}/assignments/${homework}`)).data.submissions[0];
      return teacher.request(`${L}/assignments/${homework}/submissions/${mine.id}/review`, "POST", { revision: mine.revision, score: null, feedback: null, ...body });
    };
    r = await review({ action: "grade", score: 9, feedback: "أحسنت" });
    own = await listed();
    check("the list hides a grade the teacher has not released", r.status === 200 && own?.submissionStatus === "graded" && own.score === null, `${r.status} ${JSON.stringify(own)}`);
    r = await review({ action: "release" });
    own = await listed();
    check("the list shows a released grade", r.status === 200 && own?.score === 9 && own.actionable === false, `${r.status} ${JSON.stringify(own)}`);
    error = sqlError(`SET QUOTED_IDENTIFIER ON;UPDATE x SET Score=50 FROM learning.SubmissionRevision x JOIN learning.Submission s ON s.SubmissionId=x.SubmissionId WHERE s.AssignmentId='${homework}';`);
    check("the database refuses a homework mark above its maximum", error.includes("SubmissionScore"), error.slice(0, 300));
  } catch (e) {
    failed.push("run: " + e.message);
    console.log(e.stack);
    console.log(app.log().slice(-4000));
  } finally {
    await app.stop();
  }
  console.log(`${failed.length ? "FAIL" : "PASS"} ${passed}/${passed + failed.length}`);
  process.exit(failed.length ? 1 : 0);
})();
