const { reportRoot: awnReportRoot } = require("../../scripts/output-paths.cjs");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto");
const root = path.resolve(__dirname, "../.."),
  base = process.env.AWN_ACADEMIC_QA_URL || "http://localhost:5067";
const context = JSON.parse(
  fs.readFileSync(path.join(awnReportRoot, "artifacts/academic-qa-context.json"), "utf8").replace(/^\uFEFF/, ""),
);
assert(/^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$/.test(context.Database));
const tc = JSON.parse(fs.readFileSync(path.join(awnReportRoot, "artifacts/timetable-api-context.json"), "utf8")),
  ctx = tc.ctx,
  school = tc.school;
const password = fs
  .readFileSync(process.env.AWN_ADMIN_CREDENTIAL_FILE, "utf8")
  .match(/^Password: (.+)$/m)[1]
  .trim();
let cases = 0;
async function expect(r, status, label) {
  const text = await r.text();
  assert.equal(r.status, status, label + ": " + text);
  cases++;
  return text
    ? r.headers.get("content-type")?.includes("application/json")
      ? JSON.parse(text)
      : text
    : null;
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
      const s = await (await this.request("/index.html")).text();
      csrf = s.match(/name="awn-csrf-token" content="([^"]+)"/)[1];
      await expect(await this.send("/api/auth/login", { username, password }), 200, "login");
    },
    async logout() {
      await this.send("/api/auth/logout", {});
    },
    async upload(name, body, type = "text/plain") {
      const form = new FormData();
      form.append("file", new Blob([body], { type }), name);
      return this.request("/api/files?schoolId=" + school, {
        method: "POST",
        headers: { "X-XSRF-TOKEN": csrf },
        body: form,
      });
    },
  };
}
const wp = (kind, id) => "/api/workflows/" + kind + (id ? "/" + id : "") + "?schoolId=" + school;
(async () => {
  const admin = client(),
    teacher = client(),
    principal = client(),
    parent = client(),
    supervisor = client(),
    second = client();
  await expect(await admin.request(wp("plans")), 401, "Anonymous denied");
  await admin.login("awn.admin");
  assert.equal((await admin.data("/api/academic/qa-context")).database, context.Database);
  await teacher.login(ctx.teacher.username);
  await principal.login("principal");
  await parent.login(ctx.parent.username);
  await supervisor.login("supervisor");
  await second.login(tc.teacher2.username);
  const today = (await admin.data("/api/timetable/calendar?schoolId=" + school + "&limit=1")).today;
  const day = (n) => {
    let d = new Date(today + "T12:00:00Z");
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  const date = day(-1);
  // A current school-year fixture exercises the production prohibition on future attendance.
  const years = (await admin.data(`/api/academic/${school}/years?limit=200`)).records;
  for (const y of years.filter((y) => y.status === "active"))
    await expect(
      await admin.send(
        `/api/academic/${school}/years/${y.id}`,
        {
          code: y.code,
          name: y.name,
          startDate: y.startDate,
          endDate: y.endDate,
          status: "planned",
          revision: y.revision,
        },
        "PATCH",
      ),
      200,
      "Deactivate future fixture year",
    );
  const year = {
    id: (
      await expect(
        await admin.send(`/api/academic/${school}/years`, {
          code: "WF-YEAR",
          name: "Workflow current year",
          startDate: date.slice(0, 4) + "-01-01",
          endDate: date.slice(0, 4) + "-12-31",
          status: "active",
        }),
        201,
        "Current year fixture",
      )
    ).data.id,
  };
  const term = {
    id: (
      await expect(
        await admin.send(`/api/academic/${school}/terms`, {
          code: "WF-TERM",
          name: "Workflow current term",
          yearId: year.id,
          sequenceNo: 1,
          startDate: date.slice(0, 4) + "-01-01",
          endDate: date.slice(0, 4) + "-12-31",
          status: "active",
        }),
        201,
        "Current term fixture",
      )
    ).data.id,
    startDate: date.slice(0, 4) + "-01-01",
    endDate: date.slice(0, 4) + "-12-31",
  };
  const originalClass = (await admin.data(`/api/academic/${school}/classes?limit=200`)).records.find(
    (r) => r.id === ctx.section,
  );
  const make = async (p, b) => (await expect(await admin.send(p, b), 201, "fixture")).data.id;
  const classId = await make(`/api/academic/${school}/classes`, {
    code: "WF-CLASS",
    name: "Workflow QA Class",
    yearId: year.id,
    gradeId: originalClass.gradeId,
    capacity: 30,
    status: "active",
  });
  const assignment = await make(`/api/school-links/${school}/teaching`, {
    employeeId: ctx.teacher.id,
    yearId: year.id,
    termId: term.id,
    classId,
    subjectId: ctx.subject,
    status: "active",
    note: "Workflow fixture",
  });
  await make(`/api/enrollments/${school}`, {
    studentId: tc.student.id,
    yearId: year.id,
    classId,
    startDate: term.startDate,
    status: "active",
  });
  const period = await make(`/api/timetable/${school}/periods`, {
    code: "WF-P",
    name: "Workflow period",
    sequenceNo: 101,
    startTime: "14:00",
    endTime: "14:45",
    status: "active",
    note: "Fixture",
  });
  const lesson = await make(`/api/timetable/${school}/lessons`, {
    assignmentId: assignment,
    dayOfWeek: ((new Date(date + "T12:00:00Z").getUTCDay() + 6) % 7) + 1,
    periodId: period,
    effectiveFrom: term.startDate,
    effectiveTo: term.endDate,
    status: "active",
    note: "Fixture",
  });
  const att = () => `/api/attendance/lessons/${lesson}?schoolId=${school}&date=${date}`;
  let register = await teacher.data(att());
  assert.equal(register.records.length, 1);
  cases++;
  await expect(await parent.request(att()), 403, "Parent cannot enumerate class");
  await expect(await second.request(att()), 404, "Unassigned teacher");
  const mark = { enrollmentId: register.records[0].enrollmentId, status: "late", reason: "QA arrival" };
  const save = (revision, action = "draft", records = [mark]) => ({
    revision,
    action,
    note: "QA attendance",
    records,
  });
  await expect(
    await teacher.send(att(), { ...save(register.revision), actorUserId: crypto.randomUUID() }, "PUT"),
    400,
    "Actor injection",
  );
  await expect(
    await teacher.request(att(), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(save(register.revision)),
    }),
    400,
    "Attendance CSRF",
  );
  await expect(
    await teacher.send(att(), save(register.revision, "draft", [{ ...mark, status: "unknown" }]), "PUT"),
    400,
    "Invalid mark",
  );
  await expect(
    await teacher.send(
      att(),
      save(register.revision, "draft", [{ ...mark, status: "excused", reason: "" }]),
      "PUT",
    ),
    400,
    "Excuse needs reason",
  );
  await expect(
    await teacher.send(att(), save(register.revision, "draft", []), "PUT"),
    409,
    "Roster mismatch",
  );
  await expect(await teacher.send(att(), save(register.revision), "PUT"), 200, "Draft saved");
  await expect(await teacher.send(att(), save(register.revision), "PUT"), 409, "Stale draft rejected");
  assert.equal((await parent.data("/api/attendance/history?from=" + date + "&to=" + date)).total, 0);
  cases++;
  register = await teacher.data(att());
  await expect(
    await teacher.send(att(), save(register.revision, "submit"), "PUT"),
    200,
    "Submitted attendance",
  );
  assert(
    (await parent.data("/api/attendance/history?from=" + date + "&to=" + date)).records.some(
      (r) => r.studentId === tc.student.id && r.status === "late",
    ),
  );
  cases++;
  register = await principal.data(att());
  const decision = att().replace("?", "/decision?");
  await expect(
    await teacher.send(decision, { revision: register.revision, action: "lock", note: "Try lock" }),
    403,
    "Teacher cannot approve",
  );
  await expect(
    await principal.send(decision, { revision: register.revision, action: "lock", note: "Approved QA" }),
    200,
    "Principal locks",
  );
  await expect(await teacher.send(att(), save(register.revision), "PUT"), 409, "Locked attendance");
  register = await principal.data(att());
  await expect(
    await principal.send(decision, { revision: register.revision, action: "reopen", note: "Correction QA" }),
    200,
    "Reopen",
  );
  register = await teacher.data(att());
  const races = await Promise.all([
    teacher.send(att(), save(register.revision), "PUT"),
    teacher.send(att(), save(register.revision), "PUT"),
  ]);
  assert.deepEqual(races.map((r) => r.status).sort(), [200, 409]);
  cases++;
  const daily = `/api/attendance/classes/${classId}?schoolId=${school}&date=${date}`;
  assert((await teacher.data(`/api/attendance/classes?date=${date}`)).records.some((r) => r.id === classId));
  cases++;
  let morning = await teacher.data(daily);
  assert.equal(morning.records.length, 1);
  cases++;
  await expect(
    await teacher.send(daily, save(morning.revision, "submit"), "PUT"),
    200,
    "Morning attendance submitted",
  );
  assert(
    (await parent.data("/api/attendance/history?from=" + date + "&to=" + date)).records.some(
      (r) => r.sessionType === "student_day",
    ),
  );
  cases++;
  await expect(await teacher.request("/api/attendance/staff"), 403, "Teacher cannot record staff attendance");
  let staff = (await principal.data("/api/attendance/staff?date=" + date)).records.find(
    (r) => r.employeeId === ctx.teacher.id,
  );
  assert(staff);
  cases++;
  const staffUrl = `/api/attendance/staff/${ctx.teacher.id}?date=${date}`;
  await expect(
    await principal.send(
      staffUrl,
      { status: "absent", revision: staff.revision, note: "QA staff absence" },
      "PUT",
    ),
    200,
    "Staff attendance saved",
  );
  await expect(
    await principal.send(
      staffUrl,
      { status: "present", revision: staff.revision, note: "Stale staff edit" },
      "PUT",
    ),
    409,
    "Staff stale revision",
  );
  await expect(
    await principal.request("/api/attendance/staff?schoolId=" + context.OtherSchoolId),
    404,
    "Staff cross-school scope",
  );
  const summary = await principal.data(`/api/attendance/summary?date=${date}`);
  assert.equal(summary.students.states.late, 1);
  cases++;
  assert.equal(summary.students.unrecorded, summary.students.total - summary.students.recorded);
  cases++;
  await expect(
    await parent.request(`/api/attendance/summary?date=${date}`),
    403,
    "Parent cannot read school summary",
  );
  assert(
    (await teacher.data(`/api/attendance/history?from=${date}&to=${date}`)).records.some(
      (r) => r.sessionType === "student_day",
    ),
  );
  cases++;
  // Private uploads are content checked, scoped and protected on download.
  await expect(await teacher.upload("bad.pdf", "not a PDF", "application/pdf"), 400, "Signature mismatch");
  await expect(
    await teacher.upload("bad.html", "<script>alert(1)</script>", "text/html"),
    400,
    "Active content rejected",
  );
  const file = (
    await expect(await teacher.upload("plan.txt", "QA private attachment"), 201, "Private upload")
  ).data.id;
  let download = await teacher.request("/api/files/" + file);
  assert.equal(download.status, 200);
  assert.equal(await download.text(), "QA private attachment");
  assert(download.headers.get("content-disposition").startsWith("attachment"));
  cases++;
  await expect(await second.request("/api/files/" + file), 404, "Other teacher denied file");
  await expect(await principal.request("/api/files/" + file), 404, "No blanket principal file access");
  // Versioned plans, separate review, immutable content and pacing.
  const planBody = {
    assignmentId: assignment,
    planType: "daily",
    title: "QA lesson",
    content: {
      objectives: "Learning outcome",
      activities: "Discussion",
      assessment: "Exit ticket",
      resources: "Book",
      lessonDate: date,
      fileIds: [file],
    },
    note: "Create QA",
  };
  const plan = (await expect(await teacher.send(wp("plans"), planBody), 201, "Create plan")).data.id;
  await expect(await second.request(wp("plans", plan)), 404, "Other teacher plan denied");
  await expect(await parent.request(wp("plans")), 403, "Parent plans denied");
  await expect(await supervisor.request(wp("plans", plan)), 404, "Unsubmitted plan private");
  let detail = await teacher.data(wp("plans", plan));
  await expect(
    await teacher.send(
      wp("plans", plan),
      { ...planBody, title: "QA revised", revision: detail.plan.revision },
      "PUT",
    ),
    200,
    "Append version",
  );
  await expect(
    await teacher.send(wp("plans", plan), { ...planBody, revision: detail.plan.revision }, "PUT"),
    409,
    "Plan stale revision",
  );
  detail = await teacher.data(wp("plans", plan));
  assert.equal(detail.versions.length, 2);
  cases++;
  const pd = () => `/api/workflows/plans/${plan}/decision?schoolId=${school}`;
  await expect(
    await teacher.send(pd(), { action: "submit", revision: detail.plan.revision, note: "Please review" }),
    200,
    "Submit plan",
  );
  await expect(await principal.request("/api/files/" + file), 200, "Reviewer file access after submission");
  await expect(await supervisor.request(wp("plans", plan)), 404, "No implicit school-wide supervisor access");
  await expect(
    await supervisor.request("/api/files/" + file),
    404,
    "Unassigned supervisor cannot download plan file",
  );
  const scopeOptions = await principal.data(wp("supervision-scopes"));
  const supervisorId = scopeOptions.supervisors.find((r) => r.name === "supervisor").id;
  const scopeBody = {
    supervisorId,
    employeeId: ctx.teacher.id,
    validFrom: today,
    note: "QA explicit supervision",
  };
  let scopeId = (
    await expect(
      await principal.send(wp("supervision-scopes"), scopeBody),
      201,
      "Assign supervisor teacher scope",
    )
  ).data.id;
  await expect(
    await supervisor.send(wp("supervision-scopes"), scopeBody),
    403,
    "Supervisor cannot expand own scope",
  );
  await expect(await principal.send(wp("supervision-scopes"), scopeBody), 409, "Duplicate supervision scope");
  await expect(await supervisor.request("/api/files/" + file), 200, "Scoped supervisor file access");
  detail = await supervisor.data(wp("plans", plan));
  await expect(
    await supervisor.send(pd(), {
      action: "returned",
      revision: detail.plan.revision,
      note: "Revise activity",
    }),
    200,
    "Return plan",
  );
  detail = await teacher.data(wp("plans", plan));
  assert.equal(detail.reviews[0].comments, "Revise activity");
  cases++;
  await expect(
    await teacher.send(wp("plans", plan), { ...planBody, revision: detail.plan.revision }, "PUT"),
    200,
    "Returned plan new version",
  );
  detail = await teacher.data(wp("plans", plan));
  await expect(
    await teacher.send(pd(), { action: "submit", revision: detail.plan.revision, note: "Review again" }),
    200,
    "Resubmit",
  );
  detail = await supervisor.data(wp("plans", plan));
  await expect(
    await supervisor.send(pd(), { action: "approved", revision: detail.plan.revision, note: "Approved" }),
    200,
    "Approve plan",
  );
  detail = await teacher.data(wp("plans", plan));
  await expect(
    await teacher.send(wp("plans", plan), { ...planBody, revision: detail.plan.revision }, "PUT"),
    409,
    "Approved plan frozen",
  );
  await expect(
    await teacher.send(
      `/api/workflows/plans/${plan}/progress?schoolId=${school}`,
      { completedUnits: 2, totalUnits: 10, note: "Two units" },
      "PUT",
    ),
    200,
    "Pacing saved",
  );
  detail = await teacher.data(wp("plans", plan));
  assert.equal(detail.progress.completedUnits, 2);
  cases++;
  await expect(
    await teacher.send(
      `/api/workflows/plans/${plan}/progress?schoolId=${school}`,
      { completedUnits: 11, totalUnits: 10, revision: detail.progress.revision, note: "Invalid" },
      "PUT",
    ),
    400,
    "Pacing bound",
  );
  await expect(
    await teacher.request("/api/files/" + file, { method: "DELETE", headers: { "X-XSRF-TOKEN": "invalid" } }),
    400,
    "File delete CSRF",
  );
  // Leave decision and coverage, including simultaneous assignments.
  const leaveBody = {
    leaveType: "personal",
    startDate: date,
    endDate: date,
    reason: "QA leave",
    fileId: file,
  };
  const leave = (await expect(await teacher.send(wp("leaves"), leaveBody), 201, "Create leave")).data.id;
  await expect(await teacher.send(wp("leaves"), leaveBody), 409, "Duplicate leave");
  let row = (await teacher.data(wp("leaves"))).records.find((r) => r.id === leave);
  const ld = () => `/api/workflows/leaves/${leave}/decision?schoolId=${school}`;
  await expect(
    await teacher.send(ld(), { action: "approved", revision: row.revision, note: "Self approve" }),
    403,
    "No self approval",
  );
  await expect(
    await principal.send(ld(), { action: "approved", revision: row.revision, note: "Approved" }),
    200,
    "Approve leave",
  );
  morning = await teacher.data(daily);
  await principal.send(daily.replace("?", "/decision?"), {
    revision: morning.revision,
    action: "reopen",
    note: "QA leave write guard",
  });
  morning = await teacher.data(daily);
  await expect(
    await teacher.send(daily, save(morning.revision), "PUT"),
    409,
    "Full day leave prevents morning recording",
  );

  const candidates = await principal.data(
    `/api/workflows/covers/candidates?schoolId=${school}&leaveId=${leave}&lessonId=${lesson}&date=${date}`,
  );
  assert(
    candidates.records.some((r) => r.id === tc.teacher2.id && !r.hasLesson && !r.onLeave && !r.hasCover),
  );
  cases++;
  const cb = { leaveId: leave, lessonId: lesson, substituteId: tc.teacher2.id, date, note: "Coverage QA" };
  const cr = await Promise.all([principal.send(wp("covers"), cb), principal.send(wp("covers"), cb)]);
  assert.deepEqual(cr.map((r) => r.status).sort(), [201, 409]);
  cases++;
  assert(
    (await second.data(wp("covers"))).records.some((r) => r.lessonId === lesson && r.status === "active"),
  );
  cases++;
  const substituteCalendar = await second.data(
    `/api/timetable/calendar?schoolId=${school}&from=${date}&days=1`,
  );
  assert(substituteCalendar.records.some((r) => r.id === lesson && r.isCover));
  cases++;
  const familyCalendar = await parent.data(`/api/timetable/calendar?schoolId=${school}&from=${date}&days=1`);
  assert(familyCalendar.records.some((r) => r.id === lesson && r.isCover));
  cases++;
  register = await teacher.data(att());
  await expect(
    await teacher.send(att(), save(register.revision), "PUT"),
    409,
    "Absent teacher cannot record",
  );
  register = await second.data(att());
  await expect(await second.send(att(), save(register.revision), "PUT"), 200, "Assigned substitute records");
  row = (await principal.data(wp("leaves"))).records.find((r) => r.id === leave);
  await expect(
    await principal.send(ld(), { action: "cancelled", revision: row.revision, note: "Cancelled leave" }),
    200,
    "Cancel leave",
  );
  assert(
    (await second.data(wp("covers"))).records.some((r) => r.lessonId === lesson && r.status === "cancelled"),
  );
  cases++;
  const balanceBody = {
    employeeId: ctx.teacher.id,
    leaveType: "annual",
    periodStart: date.slice(0, 4) + "-01-01",
    periodEnd: date.slice(0, 4) + "-12-31",
    entitledDays: 2,
    note: "QA configurable balance",
  };
  const balance = (
    await expect(await admin.send(wp("leave-balances"), balanceBody), 201, "Configure leave balance")
  ).data.id;
  await expect(
    await teacher.send(wp("leave-balances"), balanceBody),
    403,
    "Teacher cannot assign own balance",
  );
  await expect(await admin.send(wp("leave-balances"), balanceBody), 409, "Overlapping balance period");
  const annual = (
    await expect(
      await teacher.send(wp("leaves"), {
        leaveType: "annual",
        startDate: day(1),
        endDate: day(2),
        reason: "QA annual leave",
      }),
      201,
      "Annual request",
    )
  ).data.id;
  let annualRow = (await principal.data(wp("leaves"))).records.find((r) => r.id === annual);
  const annualDecision = `/api/workflows/leaves/${annual}/decision?schoolId=${school}`;
  await expect(
    await principal.send(annualDecision, {
      action: "approved",
      revision: annualRow.revision,
      note: "Missing counted days",
    }),
    400,
    "Counted days required for configured balance",
  );
  await expect(
    await principal.send(annualDecision, {
      action: "approved",
      revision: annualRow.revision,
      note: "Too many days",
      daysUsed: 3,
    }),
    409,
    "Cannot overdraw balance",
  );
  await expect(
    await principal.send(annualDecision, {
      action: "approved",
      revision: annualRow.revision,
      note: "Approved counted days",
      daysUsed: 1.5,
    }),
    200,
    "Consume configured balance",
  );
  let currentBalance = (await admin.data(wp("leave-balances"))).records.find((r) => r.id === balance);
  assert.equal(currentBalance.remainingDays, 0.5);
  cases++;
  await expect(
    await admin.send(
      wp("leave-balances", balance),
      { ...balanceBody, entitledDays: 1, revision: currentBalance.revision },
      "PUT",
    ),
    409,
    "Cannot lower below consumed balance",
  );
  annualRow = (await principal.data(wp("leaves"))).records.find((r) => r.id === annual);
  await expect(
    await principal.send(annualDecision, {
      action: "cancelled",
      revision: annualRow.revision,
      note: "Cancel and restore balance",
    }),
    200,
    "Return consumed balance",
  );
  assert.equal(
    (await admin.data(wp("leave-balances"))).records.find((r) => r.id === balance).remainingDays,
    2,
  );
  cases++;
  await expect(
    await teacher.send("/api/files/" + file, null, "DELETE"),
    409,
    "Referenced attachment cannot be deleted",
  );
  const disposable = (
    await expect(await teacher.upload("disposable.txt", "QA temporary file"), 201, "Disposable file")
  ).data.id;
  await expect(
    await teacher.send("/api/files/" + disposable, null, "DELETE"),
    204,
    "Soft delete unused file",
  );
  await expect(await teacher.request("/api/files/" + disposable), 404, "Deleted file unavailable");
  // Versioned observation rubric and immutable completed visits.
  const rubricBody = {
    code: "QA-RUBRIC",
    title: "QA observation rubric",
    criteria: [
      { code: "A", description: "Instruction", maximumScore: 5 },
      { code: "B", description: "Assessment", maximumScore: 5 },
    ],
    note: "QA rubric",
  };
  const rubric = (await expect(await supervisor.send(wp("rubrics"), rubricBody), 201, "Create rubric")).data
    .id;
  const rubric2 = (await expect(await supervisor.send(wp("rubrics"), rubricBody), 201, "New rubric version"))
    .data;
  assert.equal(rubric2.version, 2);
  cases++;
  const visit = (
    await expect(
      await supervisor.send(wp("visits"), {
        rubricId: rubric,
        employeeId: ctx.teacher.id,
        scheduledAt: date + "T10:00:00+03:00",
        note: "QA visit",
      }),
      201,
      "Schedule visit",
    )
  ).data.id;
  await expect(
    await supervisor.send(wp("visits"), {
      rubricId: rubric,
      employeeId: ctx.teacher.id,
      scheduledAt: date + "T10:15:00+03:00",
      durationMinutes: 30,
      note: "Overlap visit",
    }),
    409,
    "Overlapping visit interval",
  );
  let vd = await supervisor.data(wp("visits", visit));
  const ratings = vd.ratings.map((r) => ({ criterionId: r.id, score: 4, comment: "Evidence" }));
  const vep = `/api/workflows/visits/${visit}/decision?schoolId=${school}`;
  await expect(
    await teacher.send(vep, {
      action: "complete",
      revision: vd.visit.revision,
      recommendations: "Try complete",
      ratings,
    }),
    403,
    "Teacher cannot complete visit",
  );
  await expect(
    await supervisor.send(vep, {
      action: "complete",
      revision: vd.visit.revision,
      recommendations: "Incomplete",
      ratings: ratings.slice(0, 1),
    }),
    400,
    "All criteria required",
  );
  await expect(
    await supervisor.send(vep, {
      action: "save",
      revision: vd.visit.revision,
      recommendations: "Draft",
      ratings,
    }),
    200,
    "Save visit",
  );
  await expect(
    await supervisor.send(vep, {
      action: "complete",
      revision: vd.visit.revision,
      recommendations: "Stale",
      ratings,
    }),
    409,
    "Visit stale edit",
  );
  vd = await supervisor.data(wp("visits", visit));
  await expect(
    await supervisor.send(vep, {
      action: "complete",
      revision: vd.visit.revision,
      recommendations: "Completed evidence",
      ratings,
    }),
    200,
    "Complete visit",
  );
  vd = await teacher.data(wp("visits", visit));
  assert.equal(vd.visit.status, "completed");
  assert(vd.ratings.every((r) => r.score === 4));
  cases++;
  await expect(
    await supervisor.send(vep, {
      action: "save",
      revision: vd.visit.revision,
      recommendations: "Overwrite",
      ratings,
    }),
    409,
    "Completed frozen",
  );
  await expect(
    await supervisor.send(vep, {
      action: "correct",
      revision: vd.visit.revision,
      recommendations: "Correction record",
      ratings: [],
    }),
    200,
    "Append correction",
  );
  await expect(await teacher.request(wp("visits", crypto.randomUUID())), 404, "Unknown visit");
  const assignedScope = (await principal.data(wp("supervision-scopes"))).records.find(
    (r) => r.id === scopeId,
  );
  await expect(
    await principal.send(`/api/workflows/supervision-scopes/${scopeId}/revoke?schoolId=${school}`, {
      revision: assignedScope.revision,
      note: "QA revoke scope",
    }),
    200,
    "Revoke supervisor scope",
  );
  await expect(await supervisor.request(wp("plans", plan)), 404, "Scope revocation affects existing session");
  await expect(await supervisor.request("/api/files/" + file), 404, "Scope revocation blocks file download");
  await expect(
    await principal.send(wp("supervision-scopes"), scopeBody),
    201,
    "Restore teacher scope for UI checks",
  );
  const ownContexts = await teacher.data("/api/auth/contexts"),
    foreignContexts = await principal.data("/api/auth/contexts");
  await expect(
    await teacher.send("/api/auth/contexts", { grantId: foreignContexts.currentGrantId }),
    404,
    "Cannot switch to someone else grant",
  );
  await expect(
    await teacher.request(`/api/admin/access/users?schoolId=${school}`),
    403,
    "Teacher cannot enumerate account grants",
  );
  const accessBody = { userId: ctx.teacher.accountId, role: "principal", note: "QA role assignment" };
  const added = (
    await expect(
      await admin.send(`/api/admin/access?schoolId=${school}`, accessBody),
      201,
      "Assign additional role through API",
    )
  ).data.id;
  await expect(
    await admin.send(`/api/admin/access?schoolId=${school}`, accessBody),
    409,
    "Duplicate assigned role",
  );
  await expect(
    await admin.send(`/api/admin/access?schoolId=${school}`, { ...accessBody, role: "platform_owner" }),
    400,
    "No platform role escalation",
  );
  const accountRow = (
    await admin.data(`/api/admin/access/users?schoolId=${school}&search=${ctx.teacher.username}`)
  ).records.find((r) => r.id === ctx.teacher.accountId);
  await expect(
    await admin.send(
      `/api/admin/access/${accountRow.id}/basics?schoolId=${school}`,
      {
        name: "Workflow teacher QA",
        username: accountRow.username,
        revision: accountRow.revision,
        note: "Edit basics with multiple roles",
      },
      "PUT",
    ),
    200,
    "Edit multi-role account basics without revoking roles",
  );
  assert.equal((await teacher.data("/api/auth/contexts")).records.length, 2);
  cases++;
  await expect(await teacher.send("/api/auth/contexts", { grantId: added }), 200, "Switch to assigned role");
  assert.equal((await teacher.data("/api/auth/me")).user.role, "principal");
  cases++;
  await expect(await teacher.send(wp("leaves"), leaveBody), 403, "Active context prevents privilege mixing");
  await expect(
    await teacher.send("/api/auth/contexts", { grantId: ownContexts.currentGrantId }),
    200,
    "Return to teacher context",
  );
  await expect(
    await admin.send(`/api/admin/access/${added}/revoke?schoolId=${school}`, {
      note: "QA revoke additional role",
    }),
    200,
    "Revoke role through API",
  );
  await expect(await teacher.request("/api/auth/me"), 401, "Role change revokes previous tickets");
  await teacher.login(ctx.teacher.username);
  await expect(
    await teacher.send("/api/auth/contexts", { grantId: added }),
    404,
    "Revoked context unavailable",
  );
  for (const c of [teacher, principal, parent, supervisor, second]) await c.logout();
  fs.writeFileSync(
    path.join(awnReportRoot, "artifacts/operations-api-context.json"),
    JSON.stringify(
      {
        school,
        date,
        lesson,
        assignment,
        classId,
        plan,
        file,
        leave,
        visit,
        rubric,
        teacher: ctx.teacher,
        second: tc.teacher2,
        parent: ctx.parent,
      },
      null,
      2,
    ),
  );
  fs.writeFileSync(
    path.join(awnReportRoot, "artifacts/operations-api-qa-result.json"),
    JSON.stringify(
      { verifiedAt: new Date().toISOString(), database: context.Database, cases, result: "PASS" },
      null,
      2,
    ),
  );
  console.log("PASS " + cases + " school workflow API checks.");
})().catch((e) => {
  console.error(e.stack);
  process.exitCode = 1;
});
