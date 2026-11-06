const { reportRoot: awnReportRoot } = require("../../scripts/output-paths.cjs");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  { randomUUID: uuid } = require("node:crypto");
const root = path.resolve(__dirname, "../.."),
  base = process.env.AWN_ROLE_QA_URL || "http://localhost:5067";
const state = JSON.parse(
  fs.readFileSync(path.join(awnReportRoot, "artifacts/academic-qa-context.json"), "utf8").replace(/^\uFEFF/, ""),
);
assert(/^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$/.test(state.Database));
const fixture = JSON.parse(
  fs.readFileSync(path.join(awnReportRoot, "artifacts/role-boundaries-context.json"), "utf8"),
);
const flow = JSON.parse(fs.readFileSync(path.join(awnReportRoot, "artifacts/finance-flow-fixture.json"), "utf8"));
const password = fs
  .readFileSync(process.env.AWN_ADMIN_CREDENTIAL_FILE, "utf8")
  .match(/^Password: (.+)$/m)[1]
  .trim();
const linkBody = (r, allowed, note) =>
  Object.fromEntries(
    [
      "studentId",
      "guardianId",
      "relationshipCode",
      "isPrimaryContact",
      "canViewAttendance",
      "canViewGrades",
      "validFrom",
      "validTo",
      "status",
      "revision",
    ]
      .map((k) => [k, r[k]])
      .concat([
        ["canViewFinance", allowed],
        ["note", note],
      ]),
  );
let checks = 0;
async function expect(r, status, label) {
  const raw = await r.text();
  assert.equal(r.status, status, label + ": " + raw);
  checks++;
  return raw && r.headers.get("content-type")?.includes("application/json") ? JSON.parse(raw) : raw;
}
function eq(a, b, label) {
  assert.deepEqual(a, b, label);
  checks++;
}
function client() {
  const jar = new Map();
  let csrf = "";
  return {
    async request(p, o = {}) {
      const r = await fetch(base + p, {
        ...o,
        redirect: "manual",
        headers: { ...o.headers, Cookie: [...jar].map(([k, v]) => k + "=" + v).join("; ") },
      });
      for (const c of r.headers.getSetCookie()) {
        const x = c.split(";")[0],
          i = x.indexOf("=");
        jar.set(x.slice(0, i), x.slice(i + 1));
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
  };
}
(async () => {
  const school = flow.school,
    p = "/api/assessment/" + school,
    teacher = client(),
    student = client(),
    supervisor = client(),
    otherTeacher = client(),
    parent = client(),
    admin = client(),
    principal = client();
  await expect(await teacher.request(p + "/exams"), 401, "Anonymous exams denied");
  await teacher.login(flow.teacher.username);
  await student.login(flow.student.username);
  await supervisor.login("supervisor");
  await otherTeacher.login("teacher");
  await parent.login(flow.parent.username);
  await admin.login("awn.admin");
  await principal.login("principal");
  for (const c of [student, parent, admin, principal])
    await expect(await c.request(p + "/questions"), 403, "Question bank hidden from unrelated role");
  await expect(
    await teacher.request("/api/assessment/" + state.OtherSchoolId + "/questions"),
    404,
    "Cross-school questions denied",
  );
  const outsider = client(),
    outsideName = "assessment.qa.reviewer." + uuid().slice(0, 8);
  await expect(
    await admin.send("/api/admin/users", {
      name: "QA unassigned reviewer",
      username: outsideName,
      role: "supervisor",
      scope: "school:" + school,
    }),
    201,
    "Create isolated unassigned reviewer",
  );
  await outsider.login(outsideName);
  const subjects = await teacher.data(p + "/subjects");
  assert(subjects.records.some((r) => r.id === flow.subject));
  checks++;
  const qBody = {
    id: uuid(),
    subjectId: flow.subject,
    sourceId: null,
    revision: null,
    prompt: "QA select one",
    type: "single_choice",
    bloomLevel: 1,
    options: [
      { code: "A", text: "One" },
      { code: "B", text: "Two" },
    ],
    correctCodes: ["A"],
    numericValue: null,
    tolerance: null,
    markingNotes: null,
  };
  await expect(await otherTeacher.send(p + "/questions", qBody), 404, "Cannot author an unassigned subject");
  await expect(
    await teacher.send(p + "/questions", { ...qBody, correctCodes: ["UNKNOWN"] }),
    400,
    "Correct answer must be an option",
  );
  await expect(
    await teacher.send(p + "/questions", { ...qBody, correctCodes: ["A", "B"] }),
    400,
    "Single choice has one key",
  );
  await expect(
    await teacher.send(p + "/questions", {
      ...qBody,
      options: [
        { code: "A", text: "x" },
        { code: "A", text: "y" },
      ],
    }),
    400,
    "Duplicate options denied",
  );
  const question = (await expect(await teacher.send(p + "/questions", qBody), 201, "Create question")).data
    .id;
  await expect(await teacher.send(p + "/questions", qBody), 409, "Reused creation id cannot duplicate");
  const multiple = {
    ...qBody,
    id: uuid(),
    prompt: "QA select multiple",
    type: "multiple_choice",
    options: [
      { code: "A", text: "x" },
      { code: "B", text: "y" },
      { code: "C", text: "z" },
    ],
    correctCodes: ["A", "C"],
  };
  const multi = (await expect(await teacher.send(p + "/questions", multiple), 201, "Create multiple choice"))
    .data.id;
  const numericBody = {
    ...qBody,
    id: uuid(),
    prompt: "QA numeric",
    type: "numeric",
    options: [],
    correctCodes: [],
    numericValue: 10,
    tolerance: 0.1,
  };
  await expect(
    await teacher.send(p + "/questions", { ...numericBody, tolerance: -1 }),
    400,
    "Negative numeric tolerance denied",
  );
  const numeric = (await expect(await teacher.send(p + "/questions", numericBody), 201, "Create numeric"))
    .data.id;
  const text = (
    await expect(
      await teacher.send(p + "/questions", {
        ...numericBody,
        id: uuid(),
        prompt: "QA essay",
        type: "text",
        numericValue: null,
        tolerance: null,
        markingNotes: "Explain the method",
      }),
      201,
      "Create essay",
    )
  ).data.id;
  const examId = uuid(),
    examBody = {
      id: examId,
      assignmentId: flow.assignment,
      title: "QA reviewed exam",
      opensAt: new Date(Date.now() - 60000).toISOString(),
      closesAt: new Date(Date.now() + 3600000).toISOString(),
      durationMinutes: 30,
      maximumAttempts: 1,
      revision: null,
      questions: [
        { questionId: question, maximumScore: 2 },
        { questionId: multi, maximumScore: 3 },
        { questionId: numeric, maximumScore: 2 },
        { questionId: text, maximumScore: 3 },
      ],
    };
  await expect(await teacher.send(p + "/exams", { ...examBody, questions: [] }), 400, "Exam needs questions");
  await expect(await otherTeacher.send(p + "/exams", examBody), 404, "Only assignment owner can create exam");
  await expect(await teacher.send(p + "/exams", examBody), 201, "Create exam draft");
  await expect(await student.request(p + "/exams/" + examId), 404, "Student cannot see draft");
  await expect(
    await supervisor.request(p + "/exams/" + examId),
    404,
    "Supervisor cannot see unsubmitted draft",
  );
  async function act(c, id, action, status = 200) {
    const d = await c.data(p + "/exams/" + id);
    return (
      await expect(
        await c.send(p + "/exams/" + id + "/decision", {
          action,
          revision: d.exam.revision,
          note: "QA " + action,
        }),
        status,
        action,
      )
    ).data;
  }
  await act(teacher, examId, "publish", 409);
  await act(teacher, examId, "submit");
  await expect(
    await outsider.request(p + "/exams/" + examId),
    404,
    "Unassigned supervisor cannot inspect submitted exam",
  );
  await expect(
    await outsider.request(p + "/questions/" + question),
    404,
    "Unassigned supervisor cannot read answer key",
  );
  await expect(
    await teacher.send(
      p + "/exams/" + examId,
      { ...examBody, revision: (await teacher.data(p + "/exams/" + examId)).exam.revision },
      "PUT",
    ),
    409,
    "Submitted exam frozen to author",
  );
  await act(teacher, examId, "approve", 403);
  await act(supervisor, examId, "return");
  let exam = (await teacher.data(p + "/exams/" + examId)).exam;
  await expect(
    await teacher.send(
      p + "/exams/" + examId,
      { ...examBody, title: "QA revised exam", revision: exam.revision },
      "PUT",
    ),
    200,
    "Returned exam can be revised",
  );
  await act(teacher, examId, "submit");
  await act(supervisor, examId, "approve");
  await expect(
    await supervisor.send(p + "/exams/" + examId + "/decision", {
      action: "publish",
      revision: (await supervisor.data(p + "/exams/" + examId)).exam.revision,
      note: "Not publisher",
    }),
    403,
    "Supervisor cannot publish",
  );
  await act(teacher, examId, "publish");
  eq((await teacher.data(p + "/exams/" + examId)).reviews.length, 2, "Review cycles retained");
  const source = (await teacher.data(p + "/questions/" + question)).question;
  const versions = await Promise.all([
    teacher.send(p + "/questions", {
      ...qBody,
      id: uuid(),
      sourceId: question,
      revision: source.revision,
      prompt: "Version 2 A",
    }),
    teacher.send(p + "/questions", {
      ...qBody,
      id: uuid(),
      sourceId: question,
      revision: source.revision,
      prompt: "Version 2 B",
    }),
  ]);
  eq(versions.map((r) => r.status).sort(), [201, 409], "Only one successor of current question");
  for (const r of versions) await r.text();
  eq(
    (await teacher.data(p + "/exams/" + examId)).questions[0].version,
    1,
    "Published exam keeps original question version",
  );
  const publicExam = await student.data(p + "/exams/" + examId);
  assert(!JSON.stringify(publicExam).includes("answerKey"));
  checks++;
  const starts = await Promise.all([
    student.send(p + "/exams/" + examId + "/attempts", { id: uuid() }),
    student.send(p + "/exams/" + examId + "/attempts", { id: uuid() }),
  ]);
  const startIds = [];
  for (const r of starts) startIds.push((await expect(r, 201, "Concurrent start")).data.id);
  eq(startIds[0], startIds[1], "Concurrent start resumes one attempt");
  const attempt = startIds[0];
  let detail = await student.data(p + "/attempts/" + attempt);
  assert(detail.questions.every((q) => !("answerKey" in q) && !("score" in q) && !("feedback" in q)));
  checks++;
  await expect(
    await otherTeacher.request(p + "/attempts/" + attempt),
    404,
    "Other teacher cannot see attempt",
  );
  await expect(
    await parent.request(p + "/attempts/" + attempt),
    403,
    "Parent cannot access exam attempt endpoint",
  );
  const questions = detail.questions,
    answer = (q) =>
      q.type === "single_choice"
        ? ["A"]
        : q.type === "multiple_choice"
          ? ["C", "A"]
          : q.type === "numeric"
            ? 10.05
            : "Student explanation";
  let answers = questions.map((q) => ({ examQuestionId: q.questionId, answer: answer(q) }));
  await expect(
    await student.send(
      p + "/attempts/" + attempt + "/answers",
      {
        revision: detail.attempt.revision,
        submit: false,
        answers: [{ examQuestionId: uuid(), answer: null }],
      },
      "PUT",
    ),
    404,
    "Foreign question cannot be injected",
  );
  await expect(
    await student.send(
      p + "/attempts/" + attempt + "/answers",
      {
        revision: detail.attempt.revision,
        submit: false,
        answers: [{ examQuestionId: questions.find((q) => q.type === "single_choice").questionId, answer: ["A", "B"] }],
      },
      "PUT",
    ),
    400,
    "Single choice response cardinality",
  );
  await expect(
    await student.request(p + "/attempts/" + attempt + "/answers", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ revision: detail.attempt.revision, submit: false, answers }),
    }),
    400,
    "Answer save CSRF enforced",
  );
  const oldRevision = detail.attempt.revision;
  await expect(
    await student.send(
      p + "/attempts/" + attempt + "/answers",
      { revision: oldRevision, submit: false, answers },
      "PUT",
    ),
    200,
    "Save draft answers",
  );
  await expect(
    await student.send(
      p + "/attempts/" + attempt + "/answers",
      { revision: oldRevision, submit: false, answers },
      "PUT",
    ),
    409,
    "Stale answer draft cannot overwrite",
  );
  detail = await student.data(p + "/attempts/" + attempt);
  eq(detail.questions.find((q) => q.type === "text").answer, "Student explanation", "Saved text restored");
  await expect(
    await student.send(
      p + "/attempts/" + attempt + "/answers",
      { revision: detail.attempt.revision, submit: true, answers },
      "PUT",
    ),
    200,
    "Submit attempt",
  );
  await expect(
    await student.send(
      p + "/attempts/" + attempt + "/answers",
      { revision: detail.attempt.revision, submit: true, answers },
      "PUT",
    ),
    200,
    "Repeat submit safe",
  );
  detail = await student.data(p + "/attempts/" + attempt);
  eq(detail.attempt.status, "submitted", "Submitted state");
  assert(!JSON.stringify(detail).includes("answerKey"));
  checks++;
  await expect(
    await student.send(p + "/exams/" + examId + "/attempts", { id: uuid() }),
    409,
    "Attempt limit enforced",
  );
  await act(teacher, examId, "release", 409);
  let grading = await teacher.data(p + "/attempts/" + attempt);
  eq(
    Object.fromEntries(grading.questions.filter((q) => q.type !== "text").map((q) => [q.type, q.score])),
    { single_choice: 2, multiple_choice: 3, numeric: 2 },
    "Automatic choice and numeric scores",
  );
  eq(grading.questions.find((q) => q.type === "text").score, null, "Essay requires manual grade");
  const grades = {
    revision: grading.attempt.revision,
    note: "QA verified grading",
    scores: grading.questions.map((q) => ({
      examResponseId: q.responseId,
      score: q.type === "text" ? 2 : q.score,
      feedback: "QA feedback",
    })),
  };
  await expect(
    await student.send(p + "/attempts/" + attempt + "/grade", grades),
    403,
    "Student cannot grade",
  );
  await expect(
    await supervisor.send(p + "/attempts/" + attempt + "/grade", grades),
    403,
    "Reviewer cannot grade",
  );
  await expect(
    await teacher.send(p + "/attempts/" + attempt + "/grade", {
      ...grades,
      scores: grades.scores.map((g, i) => (i ? g : { ...g, score: 100 })),
    }),
    400,
    "Grade cannot exceed question max",
  );
  await expect(
    await teacher.send(p + "/attempts/" + attempt + "/grade", grades),
    200,
    "Teacher approves grading",
  );
  detail = await student.data(p + "/attempts/" + attempt);
  eq(detail.resultsVisible, false, "Approved grades still hidden before announcement");
  assert(detail.questions.every((q) => !("score" in q) && !("answerKey" in q)));
  checks++;
  await act(teacher, examId, "close");
  await act(teacher, examId, "release");
  detail = await student.data(p + "/attempts/" + attempt);
  eq(detail.resultsVisible, true, "Announced results visible");
  eq(
    detail.questions.reduce((n, q) => n + q.score, 0),
    9,
    "Exact announced total",
  );
  assert(detail.questions.every((q) => "answerKey" in q));
  checks++;
  await expect(
    await teacher.send(p + "/attempts/" + attempt + "/grade", {
      ...grades,
      revision: (await teacher.data(p + "/attempts/" + attempt)).attempt.revision,
    }),
    409,
    "Announced grading frozen",
  );
  // Actual wall-clock expiry: final deadline is clipped to the exam close time.
  const timed = uuid(),
    closeAt = new Date(Date.now() + 12000).toISOString();
  await expect(
    await teacher.send(p + "/exams", {
      ...examBody,
      id: timed,
      title: "QA real deadline",
      closesAt: closeAt,
      durationMinutes: 1,
      questions: [{ questionId: question, maximumScore: 1 }],
    }),
    201,
    "Create timed exam",
  );
  await act(teacher, timed, "submit");
  await act(supervisor, timed, "approve");
  await act(teacher, timed, "publish");
  const ta = (
    await expect(
      await student.send(p + "/exams/" + timed + "/attempts", { id: uuid() }),
      201,
      "Start timed attempt",
    )
  ).data.id;
  let td = await student.data(p + "/attempts/" + ta);
  await expect(
    await student.send(
      p + "/attempts/" + ta + "/answers",
      {
        revision: td.attempt.revision,
        submit: false,
        answers: [{ examQuestionId: td.questions[0].questionId, answer: ["A"] }],
      },
      "PUT",
    ),
    200,
    "Save before deadline",
  );
  await new Promise((resolve) =>
    setTimeout(resolve, Math.max(0, Date.parse(td.attempt.deadline) - Date.now()) + 150),
  );
  td = await student.data(p + "/attempts/" + ta);
  const late = await expect(
    await student.send(
      p + "/attempts/" + ta + "/answers",
      {
        revision: td.attempt.revision,
        submit: true,
        answers: [{ examQuestionId: td.questions[0].questionId, answer: ["B"] }],
      },
      "PUT",
    ),
    200,
    "Late submission seals saved answers",
  );
  eq(late.data.expired, true, "Server expiry detected");
  const sealed = await teacher.data(p + "/attempts/" + ta);
  eq(sealed.questions[0].answer, ["A"], "Late input does not replace saved answer");
  eq(sealed.questions[0].score, 1, "Saved answer scored");
  fs.writeFileSync(
    path.join(awnReportRoot, "artifacts/assessment-api-result.json"),
    JSON.stringify({
      verifiedAt: new Date().toISOString(),
      database: state.Database,
      checks,
      result: "PASS",
    }),
  );
  fs.writeFileSync(
    path.join(awnReportRoot, "artifacts/assessment-ui-fixture.json"),
    JSON.stringify({
      school,
      teacher: flow.teacher,
      student: flow.student,
      examId,
      attempt,
      timed,
      question,
    }),
  );
  console.log("PASS " + checks + " assessment lifecycle checks.");
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
