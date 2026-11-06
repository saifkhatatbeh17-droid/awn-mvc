const { reportRoot: awnReportRoot } = require("../../scripts/output-paths.cjs");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  { randomUUID: uuid } = require("node:crypto");
const root = path.resolve(__dirname, "../.."),
  base = process.env.AWN_ROLE_QA_URL || "http://localhost:5067";
const state = JSON.parse(
  fs
    .readFileSync(path.join(awnReportRoot, "artifacts/academic-qa-context.json"), "utf8")
    .replace(/^\uFEFF/, ""),
);
assert(/^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$/.test(state.Database));
assert.equal(new URL(base).origin, require('../qa-origin.cjs'), "Only the isolated QA listener is allowed");
const fixture = JSON.parse(
  fs.readFileSync(path.join(awnReportRoot, "artifacts/role-boundaries-context.json"), "utf8"),
);
const flow = JSON.parse(
  fs.readFileSync(path.join(awnReportRoot, "artifacts/finance-flow-fixture.json"), "utf8"),
);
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
    upload(p, body) {
      return this.request(p, { method: "POST", headers: { "X-XSRF-TOKEN": csrf }, body });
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
    p = "/api/grading/" + school,
    t = client(),
    s = client(),
    parent = client(),
    setup = client(),
    principal = client(),
    supervisor = client(),
    other = client(),
    admin = client(),
    outsider = client();
  await expect(await t.request(p + "/books"), 401, "Anonymous gradebook denied");
  await setup.login(fixture.users.school_admin.username);
  await t.login(flow.teacher.username);
  await s.login(flow.student.username);
  await parent.login(flow.parent.username);
  await principal.login("principal");
  await supervisor.login("supervisor");
  await other.login("teacher");
  await admin.login("awn.admin");
  eq(
    (await admin.data("/api/academic/qa-context")).database,
    state.Database,
    "Grading host uses owned QA database",
  );
  await outsider.login("student");
  await expect(await admin.request(p + "/policies"), 403, "Technical admin cannot read school policies");
  await expect(await setup.request(p + "/books"), 403, "Setup cannot read teacher marks");
  await expect(await t.request(p + "/policies"), 403, "Teacher cannot prepare policy");
  await expect(await supervisor.request(p + "/policies"), 403, "Supervisor cannot prepare policy");
  const options = await setup.data(p + "/options");
  const classes = (await setup.data("/api/academic/" + school + "/classes?limit=200")).records;
  const cl = classes.find((r) => r.id === flow.section);
  assert(cl, "Flow class");
  const grade = options.grades.find((g) => g.id === cl.gradeId);
  assert(grade, "Flow grade");
  const term = options.terms.find((x) => x.yearId === flow.year && x.name === "Role flow term");
  assert(term, "Flow term");
  checks += 3;
  const homeroom = (await expect(
    await principal.send("/api/homeroom", { classSectionId: flow.section, employeeId: flow.teacher.id }),
    200,
    "Principal assigns a homeroom teacher for the flow class",
  )).data.id;
  const policy = {
    id: uuid(),
    yearId: flow.year,
    termId: term.id,
    stageId: grade.stageId,
    gradeId: grade.id,
    subjectId: flow.subject,
    code: "GRADE_QA_" + uuid().slice(0, 8),
    title: "QA numeric policy",
    mode: "weighted",
    rounding: "none",
    totalMaximum: 100,
    levels: [],
    components: [
      { code: "WORK", name: "Month 1", maximumScore: 20, weight: 20, required: true, registrySlot: "month1" },
      { code: "MONTH2", name: "Month 2", maximumScore: 10, weight: 10, required: true, registrySlot: "month2" },
      { code: "PART", name: "Participation", maximumScore: 10, weight: 10, required: true, registrySlot: "participation" },
      { code: "FINAL", name: "Final", maximumScore: 30, weight: 60, required: true, registrySlot: "final_exam" },
    ],
    revision: null,
  };
  await expect(
    await setup.send(p + "/policies", {
      ...policy,
      components: [{ ...policy.components[0], weight: 19 }, ...policy.components.slice(1)],
    }),
    400,
    "Weights must total 100",
  );
  await expect(await principal.send(p + "/policies", policy), 403, "Principal cannot author policy");
  await expect(await setup.send(p + "/policies", policy), 201, "Setup creates draft policy");
  let pd = await setup.data(p + "/policies/" + policy.id);
  eq(pd.item.status, "draft", "Policy draft");
  await expect(
    await principal.send(p + `/policies/${policy.id}/decision`, {
      action: "approve",
      revision: pd.item.revision,
      note: "Too early",
    }),
    409,
    "Policy must be submitted before approval",
  );
  await expect(
    await setup.send(p + `/policies/${policy.id}/decision`, {
      action: "submit",
      revision: pd.item.revision,
      note: "Ready for approval",
    }),
    200,
    "Policy submitted",
  );
  pd = await principal.data(p + "/policies/" + policy.id);
  await expect(
    await setup.send(p + `/policies/${policy.id}/decision`, {
      action: "approve",
      revision: pd.item.revision,
      note: "Wrong role",
    }),
    409,
    "Setup cannot approve own policy",
  );
  await expect(
    await principal.send(p + `/policies/${policy.id}/decision`, {
      action: "return",
      revision: pd.item.revision,
      note: "Clarify component names",
    }),
    200,
    "Principal returns policy",
  );
  pd = await setup.data(p + "/policies/" + policy.id);
  await expect(
    await setup.send(p + "/policies/" + policy.id, { ...policy, revision: pd.item.revision }, "PUT"),
    200,
    "Returned policy edited",
  );
  pd = await setup.data(p + "/policies/" + policy.id);
  await expect(
    await setup.send(p + `/policies/${policy.id}/decision`, {
      action: "submit",
      revision: pd.item.revision,
      note: "Clarified",
    }),
    200,
    "Policy resubmitted",
  );
  pd = await principal.data(p + "/policies/" + policy.id);
  await expect(
    await principal.send(p + `/policies/${policy.id}/decision`, {
      action: "approve",
      revision: pd.item.revision,
      note: "Approved by school principal",
    }),
    200,
    "Principal approves policy",
  );
  pd = await setup.data(p + "/policies/" + policy.id);
  await expect(
    await setup.send(p + "/policies/" + policy.id, { ...policy, revision: pd.item.revision }, "PUT"),
    409,
    "Approved policy frozen",
  );
  const choices = await t.data(p + "/options");
  assert(choices.policies.some((x) => x.id === policy.id && x.assignmentId === flow.assignment));
  checks++;
  const book = { id: uuid(), teachingAssignmentId: flow.assignment, policyId: policy.id };
  async function approveAsHomeroom(bookId = book.id) {
    const { item } = await t.data(p + "/books/" + bookId);
    await expect(
      await t.send(`/api/homeroom/${homeroom}/grades/approve`, {
        termId: term.id,
        books: [{ id: bookId, revision: item.revision }],
        note: "Verified current marks before supervisor review",
      }),
      200,
      "Homeroom teacher approves the current revision",
    );
  }
  await expect(await other.send(p + "/books", book), 404, "Other teacher cannot create book");
  await expect(await t.send(p + "/books", book), 201, "Teacher creates book and captures roster");
  let bd = await t.data(p + "/books/" + book.id);
  assert(bd.roster.some((x) => x.id === flow.student.enrollmentId) || bd.roster.length === 1);
  checks++;
  const en = bd.roster[0].id,
    a = pd.components.find((x) => x.code === "WORK").id,
    b = pd.components.find((x) => x.code === "FINAL").id;
  const otherTermMarks = (score) => ["MONTH2", "PART"].map((code) => ({
    enrollmentId: en,
    componentId: pd.components.find((component) => component.code === code).id,
    score,
    level: null,
    feedback: null,
  }));
  await expect(await s.request(p + "/books/" + book.id), 403, "Student cannot read unpublished book");
  await expect(await other.request(p + "/books/" + book.id), 404, "Other teacher cannot read book");
  await expect(
    await supervisor.request(p + "/books/" + book.id),
    404,
    "Unsubmitted book hidden from supervisor",
  );
  eq((await s.data(p + "/results")).total, 0, "Student sees no unannounced result");
  eq(
    (await parent.data(p + "/results?studentId=" + flow.student.id)).total,
    0,
    "Parent sees no unannounced result",
  );
  const act = async (c, action, expected = 200) => {
    const before = await t.data(p + "/books/" + book.id);
    return expect(
      await c.send(p + `/books/${book.id}/decision`, {
        action,
        revision: before.item.revision,
        note: "QA " + action,
      }),
      expected,
      "Book " + action,
    );
  };
  await act(t, "submit", 409);
  await expect(
    await t.send(
      p + `/books/${book.id}/marks`,
      {
        revision: bd.item.revision,
        cells: [{ enrollmentId: en, componentId: a, score: 21, level: null, feedback: null }],
      },
      "PUT",
    ),
    400,
    "Component maximum enforced",
  );
  let cells = [
    { enrollmentId: en, componentId: a, score: 10, level: null, feedback: "Private grade A" },
    { enrollmentId: en, componentId: b, score: 15, level: null, feedback: "Private grade B" },
  ];
  const gradeBody = { revision: bd.item.revision, cells };
  const race = await Promise.all([
    t.send(p + `/books/${book.id}/marks`, gradeBody, "PUT"),
    t.send(p + `/books/${book.id}/marks`, gradeBody, "PUT"),
  ]);
  eq(race.map((x) => x.status).sort(), [200, 409], "Concurrent grade update accepted once");
  checks += 2;
  bd = await t.data(p + "/books/" + book.id);
  assert(bd.changes.length >= 2);
  checks++;
  eq((await parent.data(p + "/results")).total, 0, "Private grades remain hidden");
  const learning = JSON.parse(
    fs.readFileSync(path.join(awnReportRoot, "artifacts/learning-api-fixture.json"), "utf8"),
  );
  const preview = {
    revision: bd.item.revision,
    componentId: a,
    type: "assignment",
    sourceId: learning.id,
    replaceExisting: false,
  };
  let pv = (
    await expect(
      await t.send(p + `/books/${book.id}/import-preview`, preview),
      200,
      "Announced assignment preview",
    )
  ).data;
  eq(pv.available, 0, "Import preserves existing marks by default");
  pv = (
    await expect(
      await t.send(p + `/books/${book.id}/import-preview`, { ...preview, replaceExisting: true }),
      200,
      "Replacement preview",
    )
  ).data;
  eq(pv.records[0].score, 18, "Source score normalized to component maximum");
  await expect(
    await t.send(p + `/books/${book.id}/import`, { ...preview, replaceExisting: true }),
    200,
    "Teacher confirms import",
  );
  bd = await t.data(p + "/books/" + book.id);
  await expect(
    await t.send(
      p + `/books/${book.id}/marks`,
      {
        revision: bd.item.revision,
        cells: [{ enrollmentId: en, componentId: b, score: 27, level: null, feedback: "Published feedback" }, ...otherTermMarks(9)],
      },
      "PUT",
    ),
    200,
    "Teacher completes grades",
  );
  await act(t, "submit");
  await expect(
    await t.send(
      p + `/books/${book.id}/marks`,
      { revision: (await t.data(p + "/books/" + book.id)).item.revision, cells },
      "PUT",
    ),
    409,
    "Submitted grades locked",
  );
  await act(principal, "approve", 409);
  await act(supervisor, "return");
  await expect(
    await supervisor.request(p + "/books/" + book.id),
    404,
    "Returned edits hidden until resubmission",
  );
  await act(t, "submit");
  await act(supervisor, "review", 409);
  await approveAsHomeroom();
  await act(supervisor, "review");
  await act(principal, "approve");
  eq((await s.data(p + "/results")).total, 0, "Approval alone does not announce results");
  await act(principal, "publish");
  let results = await s.data(p + "/results");
  eq(results.total, 1, "Exactly one current published subject result");
  eq(results.records[0].score, 90, "Weighted score calculated by SQL");
  const pub = results.records[0].id;
  const view = await s.data(p + `/results/${pub}/${en}`);
  assert(JSON.parse(view.item.details).components.length === 4);
  checks++;
  eq(
    (await parent.data(p + "/results?studentId=" + flow.student.id)).records[0].score,
    90,
    "Authorized parent sees published score",
  );
  eq((await outsider.data(p + "/results")).total, 0, "Unrelated student sees no results");
  await expect(await outsider.request(p + `/results/${pub}/${en}`), 404, "Cross-student result denied");
  await expect(
    await t.send(p + `/results/${pub}/${en}/certificates`, {}),
    403,
    "Teacher cannot issue official certificate",
  );
  const issued = (
    await expect(
      await principal.send(p + `/results/${pub}/${en}/certificates`, {}),
      201,
      "Principal issues certificate",
    )
  ).data;
  const twice = (
    await expect(
      await principal.send(p + `/results/${pub}/${en}/certificates`, {}),
      201,
      "Certificate retry reuses document",
    )
  ).data;
  eq(twice.id, issued.id, "Certificate issuance idempotent");
  const cert = await s.data(p + "/certificates/" + issued.id);
  assert(cert.verificationPath);
  checks++;
  const publicClient = client();
  let verify = (
    await expect(await publicClient.request("/api" + cert.verificationPath), 200, "Public QR verification")
  ).data;
  eq(verify.valid, true, "Certificate currently valid");
  assert(
    !JSON.stringify(verify).includes("Published feedback") &&
      !JSON.stringify(verify).includes("studentName") &&
      !JSON.stringify(verify).includes("score"),
  );
  checks++;
  const printed = await expect(
    await s.request(`/certificates/${school}/${issued.id}`),
    200,
    "Authenticated certificate print",
  );
  assert(printed.includes("qrcode.js") && printed.includes("كشف نتائج منشور"));
  checks++;
  await expect(
    await outsider.request(p + "/certificates/" + issued.id),
    404,
    "Other student certificate denied",
  );
  await expect(
    await publicClient.request("/api/certificates/verify/" + issued.id + "/" + "A".repeat(64)),
    200,
    "Invalid QR handled",
  );
  await act(t, "request-reopen");
  await act(t, "request-reopen", 409);
  await act(principal, "approve-reopen");
  bd = await t.data(p + "/books/" + book.id);
  await expect(
    await t.send(
      p + `/books/${book.id}/marks`,
      {
        revision: bd.item.revision,
        cells: [
          { enrollmentId: en, componentId: a, score: 20, level: null, feedback: "Corrected A" },
          { enrollmentId: en, componentId: b, score: 30, level: null, feedback: "Corrected B" },
          ...otherTermMarks(10),
        ],
      },
      "PUT",
    ),
    200,
    "Reopened grades corrected",
  );
  eq(
    (await s.data(p + "/results")).records[0].score,
    90,
    "Previous sealed publication remains until replacement",
  );
  await act(t, "submit");
  await act(supervisor, "review", 409);
  await approveAsHomeroom();
  await act(supervisor, "review");
  await act(principal, "approve");
  await act(principal, "publish");
  results = await s.data(p + "/results");
  eq(results.total, 1, "Replacement yields one current result");
  eq(results.records[0].score, 100, "Corrected result published");
  eq((await s.data(p + `/results/${pub}/${en}`)).item.score, 90, "Original publication unchanged");
  verify = (await expect(await publicClient.request("/api" + cert.verificationPath), 200, "Old QR rechecked"))
    .data;
  eq(verify.status, "superseded", "Old certificate marked historical");
  await expect(
    await principal.send(p + `/results/${pub}/${en}/certificates`, {}),
    409,
    "Cannot issue stale publication certificate",
  );
  console.log("PASS numeric grades: teacher, homeroom, supervisor, principal, student and guardian; correction and certificate verified");
  // Descriptive policy uses configured levels; it never converts skills to numeric zero.
  pd = await principal.data(p + "/policies/" + policy.id);
  await expect(
    await principal.send(p + `/policies/${policy.id}/decision`, {
      action: "retire",
      revision: pd.item.revision,
      note: "Replace for descriptive QA",
    }),
    200,
    "Retire immutable policy for new books",
  );
  const desc = {
    ...policy,
    id: uuid(),
    code: "DESC_" + uuid().slice(0, 8),
    title: "QA descriptive policy",
    mode: "descriptive",
    totalMaximum: null,
    levels: ["متقن", "نامٍ"],
    components: [{ code: "SKILL", name: "مهارة", maximumScore: null, weight: null, required: true }],
    revision: null,
  };
  await expect(await setup.send(p + "/policies", desc), 201, "Descriptive draft");
  let dp = await setup.data(p + "/policies/" + desc.id);
  await expect(
    await setup.send(p + `/policies/${desc.id}/decision`, {
      action: "submit",
      revision: dp.item.revision,
      note: "Skill policy",
    }),
    200,
    "Descriptive submitted",
  );
  dp = await principal.data(p + "/policies/" + desc.id);
  await expect(
    await principal.send(p + `/policies/${desc.id}/decision`, {
      action: "approve",
      revision: dp.item.revision,
      note: "School-defined levels approved",
    }),
    200,
    "Descriptive approved",
  );
  dp = await principal.data(p + "/policies/" + desc.id);
  const db = { id: uuid(), teachingAssignmentId: flow.assignment, policyId: desc.id };
  await expect(await t.send(p + "/books", db), 201, "Descriptive book");
  let dd = await t.data(p + "/books/" + db.id);
  await expect(
    await t.send(
      p + `/books/${db.id}/marks`,
      {
        revision: dd.item.revision,
        cells: [
          {
            enrollmentId: dd.roster[0].id,
            componentId: dp.components[0].id,
            score: null,
            level: "غير معتمد",
            feedback: null,
          },
        ],
      },
      "PUT",
    ),
    400,
    "Unknown descriptive level rejected",
  );
  await expect(
    await t.send(
      p + `/books/${db.id}/marks`,
      {
        revision: dd.item.revision,
        cells: [
          {
            enrollmentId: dd.roster[0].id,
            componentId: dp.components[0].id,
            score: null,
            level: "متقن",
            feedback: "Skill feedback",
          },
        ],
      },
      "PUT",
    ),
    200,
    "Descriptive skill saved",
  );
  for (const [c, action] of [
    [t, "submit"],
    [supervisor, "review"],
    [principal, "approve"],
    [principal, "publish"],
  ]) {
    if (action === "review") {
      const registry = await t.data(`/api/homeroom/${homeroom}/grades?termId=${term.id}`);
      const row = registry.rows.find((record) => record.bookId === db.id);
      assert.equal(row.assessmentMode, "descriptive");
      assert.deepEqual(JSON.parse(row.descriptiveMarks), [{ name: "مهارة", level: "متقن" }]);
      await approveAsHomeroom(db.id);
    }
    dd = await t.data(p + "/books/" + db.id);
    await expect(
      await c.send(p + `/books/${db.id}/decision`, {
        action,
        revision: dd.item.revision,
        note: "Descriptive " + action,
      }),
      200,
      "Descriptive " + action,
    );
  }
  results = await s.data(p + "/results");
  eq(results.total, 1, "Current result spans replacement policy versions");
  eq(results.records[0].score, null, "Descriptive total remains nonnumeric");
  eq(JSON.parse(results.records[0].details).components[0].level, "متقن", "Configured skill level published");
  const guardianResults = await parent.data(p + "/results?studentId=" + flow.student.id);
  eq(guardianResults.records[0].id, results.records[0].id, "Guardian sees the same descriptive publication");
  eq(JSON.parse(guardianResults.records[0].details).components[0].level, "متقن", "Guardian sees the published skill level");
  fs.writeFileSync(
    path.join(awnReportRoot, "artifacts/grading-api-fixture.json"),
    JSON.stringify({
      database: state.Database,
      school,
      teacher: flow.teacher,
      student: flow.student,
      parent: flow.parent,
      policy: policy.id,
      book: book.id,
      enrollment: en,
      component: a,
      publication: pub,
      certificate: issued.id,
      descriptivePolicy: desc.id,
      descriptiveBook: db.id,
      stage: grade.stageId,
      grade: grade.id,
      term: term.id,
      year: flow.year,
      subject: flow.subject,
      assignment: flow.assignment,
      setup: fixture.users.school_admin.username,
    }),
  );
  fs.writeFileSync(
    path.join(awnReportRoot, "artifacts/grading-api-result.json"),
    JSON.stringify({
      verifiedAt: new Date().toISOString(),
      database: state.Database,
      checks,
      result: "PASS",
    }),
  );
  console.log("PASS " + checks + " grading API checks");
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
