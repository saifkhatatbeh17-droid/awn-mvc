// End of year and promotion, following the ministry's pass, make-up and fail rules as school settings:
// suggestions from sealed results and attendance, decisions with reasons, admin prepares, principal approves,
// admin executes in one transaction (next-year enrolments, graduates, old year closed).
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
const password = () => "Madrasa" + crypto.randomBytes(8).toString("hex") + "7k";

(async () => {
  const app = await start({ impersonate: !privileged, port: 5089 });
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
    const org = (await must(admin, "organisation", "/api/tenancy/organizations", "POST", { code: "YE", name: "مؤسسة نهاية السنة", countryCode: "JO", status: "active" })).id;
    const school = (await must(admin, "school", "/api/tenancy/schools", "POST", { organizationId: org, code: "Y", name: "مدرسة نهاية السنة", timeZoneId: "Asia/Amman", defaultCulture: "ar-JO", status: "active" })).id;
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Amman" }).format(new Date());
    const day = (offset) => new Date(Date.parse(today) + offset * 864e5).toISOString().slice(0, 10);
    const academic = async (kind, body) => (await must(admin, kind + " " + (body.code || ""), `/api/academic/${school}/${kind}`, "POST", { status: "active", ...body })).id;

    const y1 = await academic("years", { code: "Y1", name: "2025/2026", startDate: day(-300), endDate: day(10) });
    const y2 = await academic("years", { code: "Y2", name: "2026/2027", startDate: day(30), endDate: day(330), status: "planned" });
    const t1 = await academic("terms", { code: "T1", name: "الفصل الأول", yearId: y1, sequenceNo: 1, startDate: day(-300), endDate: day(-150), status: "planned" });
    const t2 = await academic("terms", { code: "T2", name: "الفصل الثاني", yearId: y1, sequenceNo: 2, startDate: day(-149), endDate: day(10) });
    const stage = await academic("stages", { code: "S", name: "الأساسية", sortOrder: 1 });
    const g = {};
    for (const [code, name, order] of [["G3", "الثالث", 3], ["G4", "الرابع", 4], ["G5", "الخامس", 5], ["G6", "السادس", 6]]) g[code] = await academic("grades", { code, name, stageId: stage, sortOrder: order });
    const subjects = {};
    for (const [code, name] of [["MATH", "الرياضيات"], ["ARAB", "اللغة العربية"], ["ENG", "اللغة الإنجليزية"], ["SCI", "العلوم"], ["ART", "مادة إضافية"]]) subjects[code] = await academic("subjects", { code, name, stageId: stage });
    const cls = {};
    for (const [code, year, grade, capacity] of [["G3B", y1, "G3", 500], ["N4B", y2, "G4", 500], ["G3A", y1, "G3"], ["G4A", y1, "G4"], ["G4B", y1, "G4"], ["G6A", y1, "G6"],
      ["N4A", y2, "G4"], ["N4R", y2, "G4"], ["N5A", y2, "G5"], ["N5B", y2, "G5"], ["N6A", y2, "G6"]])
      cls[code] = await academic("classes", { code, name: code, yearId: year, gradeId: g[grade], capacity: capacity || 30 });

    // Staff: a teacher for the teaching assignments and a principal who approves.
    const staff = {};
    // A teacher teaches one subject per term, so each subject has its own teacher.
    for (const [key, role] of [["teacher", "teacher"], ["principal", "principal"], ["tMATH", "teacher"], ["tARAB", "teacher"], ["tENG", "teacher"], ["tSCI", "teacher"], ["tART", "teacher"]]) {
      const username = "qa." + key.toLowerCase();
      const account = (await must(admin, key, "/api/admin/users", "POST", { name: key, username, role, scope: "school:" + school })).data;
      const client = app.client(key);
      await client.login(username, account.temporaryPassword, { retry: false });
      await must(client, key + " password", "/api/auth/password", "POST", { currentPassword: account.temporaryPassword, newPassword: password() });
      const found = (await must(admin, "candidate", `/api/people/${school}/employees/accounts?search=${username}`)).data.records.find((r) => r.username === username);
      const id = (await must(admin, key + " profile", `/api/people/${school}/employees`, "POST", { givenName: key, familyName: "الكادر", accountId: found.id, personRevision: found.personRevision, number: key.toUpperCase(), status: "active", hireDate: "2024-09-01" })).id;
      staff[key] = { id, client };
    }
    const graded = ["G4A", "G4B", "G6A"], counted = ["MATH", "ARAB", "ENG", "SCI", "ART"];
    const teaching = {};
    for (const term of [t1, t2]) {
      for (const s of counted) {
        await must(admin, "teacher load", `/api/timetable/${school}/workload`, "POST", { termId: term, subjectId: subjects[s], periods: 30, reduction: 0, note: "طاقة", employeeId: staff["t" + s].id });
        for (const grade of ["G4", "G6"]) await must(admin, "subject plan", `/api/timetable/${school}/workload`, "POST", { termId: term, subjectId: subjects[s], periods: 2, reduction: 0, note: "خطة", gradeId: g[grade] });
        for (const c of graded) teaching[`${c}|${s}|${term}`] = (await must(admin, "teaching", `/api/school-links/${school}/teaching`, "POST", { employeeId: staff["t" + s].id, yearId: y1, termId: term, classId: cls[c], subjectId: subjects[s], status: "active", note: "إسناد", weeklyPeriods: 2 })).id;
      }
    }

    const P = "/api/timetable/" + school;
    const period = (await must(admin, "period", P + "/periods", "POST", { code: "P1", name: "الحصة الأولى", sequenceNo: 1, startTime: "08:00:00", endTime: "08:45:00", status: "active", note: "إعداد" })).id;
    await must(admin, "lesson", P + "/lessons", "POST", { assignmentId: teaching[`G4A|MATH|${t2}`], dayOfWeek: 1, periodId: period, effectiveFrom: day(-149), effectiveTo: day(10), status: "active", note: "جدول" });
    await must(staff.principal.client, "homeroom", "/api/homeroom", "POST", { classSectionId: cls.G4A, employeeId: staff.tMATH.id });

    // Students and their enrolments.
    const students = {};
    for (const [key, cl] of [["s1", "G4A"], ["s2", "G4A"], ["s3", "G4A"], ["s4", "G4A"], ["s5", "G4A"], ["s7", "G4B"], ["s8", "G3A"], ["s9", "G6A"]]) {
      const id = (await must(admin, "student " + key, `/api/people/${school}/students`, "POST", { givenName: "طالب", familyName: key, number: key.toUpperCase(), status: "active" })).id;
      await must(admin, "enrol " + key, `/api/enrollments/${school}`, "POST", { studentId: id, yearId: y1, classId: cls[cl], startDate: day(-300), status: "active" });
      students[key] = { id, enrollment: app.sql(`SELECT EnrollmentId FROM people.StudentEnrollment WHERE StudentId='${id}';`) };
    }

    app.sql(`DECLARE @i int=0; WHILE @i<400 BEGIN DECLARE @p uniqueidentifier=NEWID(),@st uniqueidentifier=NEWID();
      INSERT people.Person(PersonId,GivenName,FamilyName) VALUES(@p,N'كثير',CONCAT(N'رقم ',@i));
      INSERT people.StudentProfile(StudentId,SchoolId,PersonId,StudentNumber,Status) VALUES(@st,'${school}',@p,CONCAT('B',@i),'active');
      INSERT people.StudentEnrollment(EnrollmentId,SchoolId,StudentId,SchoolYearId,ClassSectionId,StartDate,Status) VALUES(NEWID(),'${school}',@st,'${y1}','${cls.G3B}','${day(-300)}','active');
      SET @i+=1; END`);
    // Sealed published results, seeded directly (the grading workflow has its own tests).
    const scoreOf = (key, subject, term) => ({
      s1: subject === "ART" ? 30 : 80,
      s2: subject === "MATH" ? 40 : subject === "ARAB" ? 45 : 70,
      s3: ["MATH", "ARAB", "ENG", "SCI"].includes(subject) ? 30 : 70,
      s4: subject === "MATH" && term === t2 ? null : 70,
      s5: 75, s7: 65, s9: 90,
    })[key];
    const owner = app.sql(`SELECT UserId FROM security.UserAccount WHERE NormalizedUsername='QA.OWNER';`);
    const policies = {};
    for (const term of [t1, t2]) {
      policies[term] = crypto.randomUUID();
      app.sql(`INSERT assessment.GradingPolicy(GradingPolicyId,SchoolId,SchoolYearId,TermId,StageId,Code,VersionNo,AssessmentMode,RoundingRule,Status,EffectiveFrom,CreatedByUserId,Title,TotalMaximum) VALUES('${policies[term]}','${school}','${y1}','${term}','${stage}','P${term.slice(0, 4)}',1,'weighted','none','draft','${day(-300)}','${owner}',N'سياسة',100);`);
    }
    const classOf = { s1: "G4A", s2: "G4A", s3: "G4A", s4: "G4A", s5: "G4A", s7: "G4B", s9: "G6A" };
    for (const c of graded) for (const s of counted) for (const term of [t1, t2]) {
      const book = crypto.randomUUID(), pub = crypto.randomUUID();
      const rows = Object.entries(classOf).filter(([, k]) => k === c).map(([key]) => [key, scoreOf(key, s, term)]).filter(([, score]) => score !== null)
        .map(([key, score]) => `INSERT assessment.PublishedGrade(SchoolId,GradePublicationId,EnrollmentId,Score,MaximumScore,DetailsJson) VALUES('${school}','${pub}','${students[key].enrollment}',${score},100,N'{}');`).join("");
      app.sql(`INSERT assessment.Gradebook(GradebookId,SchoolId,TeachingAssignmentId,GradingPolicyId,CreatedByUserId) VALUES('${book}','${school}','${teaching[`${c}|${s}|${term}`]}','${policies[term]}','${owner}');
        INSERT assessment.GradePublication(GradePublicationId,SchoolId,GradebookId,VersionNo,SnapshotHash,PublishedByUserId) VALUES('${pub}','${school}','${book}',1,0x00,'${owner}');
        ${rows} UPDATE assessment.GradePublication SET SealedAtUtc=SYSUTCDATETIME() WHERE GradePublicationId='${pub}';`);
    }
    // Ten school days of attendance: s5 is absent on three of them (30% > 10%).
    for (let i = 0; i < 10; i++) {
      const session = crypto.randomUUID();
      app.sql(`INSERT attendance.AttendanceSession(AttendanceSessionId,SchoolId,SessionDate,SessionType,ClassSectionId,TakenByUserId,Status) VALUES('${session}','${school}','${day(-40 + i)}','student_day','${cls.G4A}','${owner}','draft');
        INSERT attendance.StudentAttendance(AttendanceSessionId,SchoolId,EnrollmentId,StatusCode,RecordedByUserId)
        SELECT '${session}','${school}',e.EnrollmentId,CASE WHEN e.EnrollmentId='${students.s5.enrollment}' AND ${i}<3 THEN 'absent' ELSE 'present' END,'${owner}' FROM people.StudentEnrollment e WHERE e.ClassSectionId='${cls.G4A}';
        UPDATE attendance.AttendanceSession SET Status='submitted' WHERE AttendanceSessionId='${session}';`);
    }

    const Y = `/api/year-end/${school}`;
    // ---- Settings: ministry defaults, then the school's own grades and excluded subject.
    let settings = json(await must(admin, "settings", Y + "/settings")).data;
    check("the rules start from the ministry defaults", settings.policy.passPercent === 50 && settings.policy.makeupMaxSubjects === 3 && settings.policy.absenceLimitPercent === 10 && settings.policy.failCapPercent === 15, settings.policy);
    const grade = (id) => settings.grades.find((x) => x.id === id);
    check("the last grade defaults to graduation and others to the next grade", grade(g.G6).isFinal === true && grade(g.G4).nextGradeId === g.G5, settings.grades);
    let r = await staff.teacher.client.request(Y + "/settings");
    check("a teacher cannot see the year-end rules", r.status === 403, r.status);
    const rules = [["G3", true, false, g.G4], ["G4", false, false, g.G5], ["G5", false, false, g.G6], ["G6", false, true, null]].map(([k, autoPromote, isFinal, nextGradeId]) => ({ gradeId: g[k], autoPromote, isFinal, nextGradeId }));
    r = await admin.request(Y + "/settings", "PUT", { passPercent: 50, makeupMaxSubjects: 3, absenceLimitPercent: 10, failCapPercent: 15, grades: rules.map((x) => x.gradeId === g.G5 ? { ...x, nextGradeId: null } : x), excludedSubjectIds: [] });
    check("a non-final grade needs a next grade", r.status === 400, r.status);
    r = await staff.principal.client.request(Y + "/settings", "PUT", { passPercent: 50, makeupMaxSubjects: 3, absenceLimitPercent: 10, failCapPercent: 15, grades: rules, excludedSubjectIds: [] });
    check("the principal does not edit the rules", r.status === 403, r.status);
    await must(admin, "save settings", Y + "/settings", "PUT", { passPercent: 50, makeupMaxSubjects: 3, absenceLimitPercent: 10, failCapPercent: 15, grades: rules, excludedSubjectIds: [subjects.ART] });

    // ---- Preparing the run: a suggestion for every student.
    r = await admin.request(Y + "/runs", "POST", { fromYearId: y2, toYearId: y1 });
    check("the next year must come after the finished one", r.status === 409, r.status);
    const created = json(await must(admin, "run", Y + "/runs", "POST", { fromYearId: y1, toYearId: y2 })).data;
    check("the run covers every enrolled student", created.students === 408, created);
    r = await admin.request(Y + "/settings", "PUT", { passPercent: 60, makeupMaxSubjects: 3, absenceLimitPercent: 10, failCapPercent: 15, grades: rules, excludedSubjectIds: [subjects.ART] });
    check("the rules cannot change under an open run", r.status === 409, r.status);
    r = await admin.request(Y + "/runs", "POST", { fromYearId: y1, toYearId: y2 });
    check("one open run per year", r.status === 409, r.status);
    let view = json(await must(admin, "run view", Y + "/run?fromYearId=" + y1)).data;
    const d = (key) => view.decisions.find((x) => x.studentId === students[key].id);
    check("passing every counted subject suggests promotion to the matching section", d("s1").suggestion === "promote" && d("s1").targetClassId === cls.N5A, d("s1"));
    check("an excluded subject does not decide promotion", d("s1").failedSubjects === 0, d("s1"));
    check("failing three subjects or fewer means make-up", d("s2").suggestion === "makeup" && d("s2").decision === null && d("s2").failedSubjects === 2, d("s2"));
    check("failing four subjects means repeating", d("s3").suggestion === "repeat" && d("s3").targetClassId === cls.N4A, d("s3"));
    check("a missing result is undecided, never a fail", d("s4").suggestion === "undecided" && d("s4").decision === null && JSON.parse(d("s4").details).notes.some((n) => n.includes("الرياضيات")), d("s4"));
    check("absence over the limit means repeating", d("s5").suggestion === "repeat" && Number(d("s5").absence) === 30, d("s5"));
    check("the second section moves to the second section of the next grade", d("s7").suggestion === "promote" && d("s7").targetClassId === cls.N5B, d("s7"));
    check("an automatically promoted grade needs no results", d("s8").suggestion === "promote" && d("s8").targetClassId === cls.N4A, d("s8"));
    check("the final grade graduates", d("s9").suggestion === "graduate" && d("s9").targetClassId === null, d("s9"));
    check("the annual average is the mean of the two terms", Number(d("s1").average) === 80, d("s1").average);
    r = await staff.teacher.client.request(Y + "/run?fromYearId=" + y1);
    check("a teacher cannot see the decisions", r.status === 403, r.status);

    // ---- Decisions.
    const run = created.id, S = (key) => `${Y}/runs/${run}/students/${students[key].id}`;
    r = await admin.request(`${Y}/runs/${run}/submit`, "POST", {});
    check("undecided students block submission", r.status === 409 && r.text.includes("s2") && r.text.includes("s4"), r.status + " " + r.text.slice(0, 200));
    r = await admin.request(S("s2"), "PUT", { decision: null, targetClassId: cls.N5A, reason: null, makeup: { [subjects.MATH]: "pass" } });
    check("make-up results are needed for every failed subject", r.status === 400, r.status);
    r = await admin.request(S("s2"), "PUT", { decision: null, targetClassId: cls.N5A, reason: null, makeup: { [subjects.MATH]: "pass", [subjects.ARAB]: "pass" } });
    check("passing every make-up promotes", r.status === 200 && json(r).data.decision === "promote", r.status + " " + r.text.slice(0, 200));
    r = await admin.request(S("s4"), "PUT", { decision: "promote", targetClassId: cls.N5A, reason: "" });
    check("deciding against the rules needs a reason", r.status === 400, r.status);
    r = await admin.request(S("s4"), "PUT", { decision: "promote", targetClassId: cls.N5A, reason: "نتيجة الرياضيات اعتُمدت ورقياً" });
    check("an undecided student can be decided with a reason", r.status === 200, r.status + " " + r.text.slice(0, 200));
    r = await admin.request(S("s3"), "PUT", { decision: "promote", targetClassId: cls.N4R, reason: "x" });
    check("a normal promotion goes to the next grade only", r.status === 400, r.status);
    r = await admin.request(S("s3"), "PUT", { decision: "exceptional", targetClassId: cls.N5B, reason: "" });
    check("exceptional promotion needs a reason", r.status === 400, r.status);
    r = await admin.request(S("s3"), "PUT", { decision: "exceptional", targetClassId: cls.N5B, reason: "ترفيع استثنائي بقرار لجنة المدرسة" });
    check("exceptional promotion is available with a reason", r.status === 200, r.status + " " + r.text.slice(0, 200));
    r = await admin.request(S("s9"), "PUT", { decision: "promote", targetClassId: cls.N6A, reason: "x" });
    check("the final grade cannot be promoted", r.status === 400, r.status);
    r = await admin.request(`${Y}/runs/${run}/classes`, "PUT", { fromClassId: cls.G4A, kind: "repeat", targetClassId: cls.N4R });
    check("a section's repeaters move together", r.status === 200 && json(r).data.changed === 1, r.status + " " + r.text.slice(0, 200));
    view = json(await must(admin, "run view", Y + "/run?fromYearId=" + y1)).data;
    check("the repeater now goes to the chosen section", d("s5").targetClassId === cls.N4R, d("s5"));
    check("the summary counts every outcome", view.summary.promote === 406 && view.summary.repeat === 1 && view.summary.graduate === 1 && view.summary.pending === 0, view.summary);
    check("the large section moves to its matching section", view.decisions.filter((x) => x.fromClassId === cls.G3B).every((x) => x.targetClassId === cls.N4B));

    // A student enrolled after the decisions were prepared must not be stranded by closing the year.
    const late = (await must(admin, "late student", `/api/people/${school}/students`, "POST", { givenName: "طالب", familyName: "s10", number: "S10", status: "active" })).id;
    await must(admin, "late enrol", `/api/enrollments/${school}`, "POST", { studentId: late, yearId: y1, classId: cls.G4B, startDate: day(-5), status: "active" });
    r = await admin.request(`${Y}/runs/${run}/submit`, "POST", {});
    check("a student missing from the run blocks submission", r.status === 409 && r.text.includes("s10"), r.status + " " + r.text.slice(0, 200));
    app.sql(`UPDATE people.StudentEnrollment SET Status='withdrawn',EndDate='${day(-1)}' WHERE StudentId='${late}';`);

    // ---- Submit, return, approve, execute.
    await must(admin, "submit", `${Y}/runs/${run}/submit`, "POST", {});
    r = await admin.request(S("s1"), "PUT", { decision: "repeat", targetClassId: cls.N4A, reason: "x" });
    check("a submitted run cannot be edited", r.status === 409, r.status);
    r = await admin.request(`${Y}/runs/${run}/review`, "POST", { action: "approve" });
    check("the admin who prepared it cannot approve it", r.status === 403, r.status);
    r = await staff.principal.client.request(`${Y}/runs/${run}/review`, "POST", { action: "return", note: "" });
    check("returning needs a note", r.status === 400, r.status);
    await must(staff.principal.client, "return", `${Y}/runs/${run}/review`, "POST", { action: "return", note: "راجع قرار الطالب s4" });
    view = json(await must(admin, "run view", Y + "/run?fromYearId=" + y1)).data;
    check("a returned run is a draft with the principal's note", view.run.status === "draft" && view.run.decisionNote === "راجع قرار الطالب s4", view.run);
    await must(admin, "resubmit", `${Y}/runs/${run}/submit`, "POST", {});
    r = await admin.request(`${Y}/runs/${run}/execute`, "POST", {});
    check("nothing moves before approval", r.status === 409, r.status);
    await must(staff.principal.client, "approve", `${Y}/runs/${run}/review`, "POST", { action: "approve" });
    r = await staff.principal.client.request(`${Y}/runs/${run}/execute`, "POST", {});
    check("the principal approves but does not execute", r.status === 403, r.status);
    const started = Date.now();
    r = await admin.request(`${Y}/runs/${run}/execute`, "POST", {});
    const seconds = (Date.now() - started) / 1000;
    console.log(`execute: ${seconds.toFixed(1)} s for 408 students`);
    check("the approved run is executed", r.status === 200 && json(r).data.status === "executed", r.status + " " + r.text.slice(0, 300));
    check("executing 408 students stays within a minute", seconds < 60, seconds);
    if (privileged || app.impersonated()) {
      const one = (sql) => app.sql(sql);
      check("the finished year is closed and the next one active", one(`SELECT Status FROM core.SchoolYear WHERE SchoolYearId='${y1}';`) === "closed" && one(`SELECT Status FROM core.SchoolYear WHERE SchoolYearId='${y2}';`) === "active");
      check("every old enrolment is completed", one(`SELECT COUNT(*) FROM people.StudentEnrollment WHERE SchoolYearId='${y1}' AND Status='active';`) === "0");
      check("407 students are enrolled in the next year", one(`SELECT COUNT(*) FROM people.StudentEnrollment WHERE SchoolYearId='${y2}' AND Status='active';`) === "407");
      check("the homeroom assignment of the old year is ended", one(`SELECT COUNT(*) FROM academic.HomeroomAssignment WHERE SchoolYearId='${y1}' AND Status='active';`) === "0");
      check("the promoted student sits in the next grade's section", one(`SELECT COUNT(*) FROM people.StudentEnrollment WHERE StudentId='${students.s1.id}' AND ClassSectionId='${cls.N5A}' AND Status='active';`) === "1");
      check("the exceptional promotion lands where decided", one(`SELECT COUNT(*) FROM people.StudentEnrollment WHERE StudentId='${students.s3.id}' AND ClassSectionId='${cls.N5B}' AND Status='active';`) === "1");
      check("the repeater stays in the grade", one(`SELECT COUNT(*) FROM people.StudentEnrollment WHERE StudentId='${students.s5.id}' AND ClassSectionId='${cls.N4R}' AND Status='active';`) === "1");
      check("the graduate is marked graduated with no new enrolment", one(`SELECT Status FROM people.StudentProfile WHERE StudentId='${students.s9.id}';`) === "graduated" && one(`SELECT COUNT(*) FROM people.StudentEnrollment WHERE StudentId='${students.s9.id}' AND SchoolYearId='${y2}';`) === "0");
      check("the old year's sections, terms and assignments are closed", one(`SELECT (SELECT COUNT(*) FROM academic.ClassSection WHERE SchoolYearId='${y1}' AND Status='active')+(SELECT COUNT(*) FROM core.AcademicTerm WHERE SchoolYearId='${y1}' AND Status IN ('active','planned'))+(SELECT COUNT(*) FROM academic.TeachingAssignment WHERE SchoolYearId='${y1}' AND Status='active');`) === "0");
      check("published results stay untouched", Number(one(`SELECT COUNT(*) FROM assessment.PublishedGrade WHERE SchoolId='${school}';`)) > 0);
    }
    r = await admin.request(`${Y}/runs/${run}/execute`, "POST", {});
    check("a run executes once", r.status === 409, r.status);
    // The next year starts a new cycle: the executed run is history and preparing is offered again.
    const after = json(await must(admin, "run after", Y + "/run")).data;
    check("after execution no run is open and the executed one is history", after.run === null && after.history.length === 1, after);
    await must(admin, "save settings after", Y + "/settings", "PUT", { passPercent: 50, makeupMaxSubjects: 3, absenceLimitPercent: 10, failCapPercent: 15, grades: rules, excludedSubjectIds: [subjects.ART] });
  } catch (error) {
    failed.push("crash");
    console.error(error);
    console.error(app.log().slice(-3000));
  } finally {
    await app.stop();
  }
  console.log(`\nPASS year end (${privileged ? "developer identity" : "awn_backend"}): ${passed} passed, ${failed.length} failed${failed.length ? ": " + failed.join(", ") : ""}`);
  process.exitCode = failed.length ? 1 : 0;
})().catch((error) => { console.error(error); process.exitCode = 1; });
