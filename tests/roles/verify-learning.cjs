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
    p = "/api/learning/" + school,
    t = client(),
    s = client(),
    other = client(),
    admin = client(),
    outsider = client();
  await expect(await t.request(p + "/assignments"), 401, "Anonymous denied");
  await t.login(flow.teacher.username);
  await s.login(flow.student.username);
  await other.login("teacher");
  await admin.login("awn.admin");
  await outsider.login("student");
  await expect(await admin.request(p + "/assignments"), 403, "Technical admin denied");
  await expect(await s.send(p + "/assignments", {}), 400, "Invalid assignment binding denied");
  const upload = async (c, name, bytes = "QA attachment") => {
    const fd = new FormData();
    fd.append("file", new Blob([bytes], { type: "text/plain" }), name);
    return (await expect(await c.upload("/api/files?schoolId=" + school, fd), 201, "Private file uploaded"))
      .data;
  };
  const tf = await upload(t, "teacher-instructions.txt"),
    sf = await upload(s, "student-answer.txt");
  await expect(
    await outsider.request(`/api/files/${tf.id}?schoolId=${school}`),
    404,
    "Unrelated file denied",
  );
  const item = {
    id: uuid(),
    teachingAssignmentId: flow.assignment,
    title: "QA assignment past due",
    instructions: "Write an answer",
    dueAt: new Date(Date.now() - 3600000).toISOString(),
    maximumScore: 20,
    allowLate: true,
    fileIds: [tf.id],
    revision: null,
  };
  const defaultBody = { ...item };
  delete defaultBody.allowLate;
  await expect(await t.send(p + "/assignments", defaultBody), 201, "Draft created");
  let a = (await t.data(p + "/assignments/" + item.id)).item;
  eq(a.allowLate, true, "Default late policy persisted");
  await expect(await s.request(p + "/assignments/" + item.id), 404, "Draft hidden");
  await expect(await other.request(p + "/assignments/" + item.id), 404, "Other teacher denied");
  await expect(
    await t.send(p + "/assignments/" + item.id, { ...item, revision: "stale" }, "PUT"),
    409,
    "Stale draft edit denied",
  );
  await expect(
    await t.send(p + "/assignments/" + item.id, { ...item, revision: a.revision, fileIds: [sf.id] }, "PUT"),
    404,
    "Cannot link someone else file",
  );
  await expect(
    await t.send(p + "/assignments/" + item.id + "/decision", { action: "publish", revision: a.revision }),
    200,
    "Published",
  );
  a = (await t.data(p + "/assignments/" + item.id)).item;
  await expect(
    await t.send(p + "/assignments/" + item.id, { ...item, revision: a.revision }, "PUT"),
    409,
    "Published content frozen",
  );
  await s.data(p + "/assignments/" + item.id);
  await expect(
    await s.request(`/api/files/${tf.id}?schoolId=${school}`),
    200,
    "Student reads assigned material",
  );
  await expect(await outsider.request(p + "/assignments/" + item.id), 404, "Other student denied");
  let d = await s.data(p + "/assignments/" + item.id + "/submission");
  eq(d.submission, null, "No phantom submission");
  await expect(
    await s.send(
      p + "/assignments/" + item.id + "/submission",
      { revision: null, text: "", fileIds: [], submit: true },
      "PUT",
    ),
    400,
    "Empty submit denied",
  );
  await expect(
    await s.send(
      p + "/assignments/" + item.id + "/submission",
      { revision: null, text: "Draft", fileIds: [sf.id], submit: false },
      "PUT",
    ),
    200,
    "Draft saved",
  );
  d = await s.data(p + "/assignments/" + item.id + "/submission");
  const first = d.submission.revision;
  const submit = { revision: first, text: "Final answer", fileIds: [sf.id], submit: true };
  const concurrent = await Promise.all([
    s.send(p + "/assignments/" + item.id + "/submission", submit, "PUT"),
    s.send(p + "/assignments/" + item.id + "/submission", submit, "PUT"),
  ]);
  eq(concurrent.map((r) => r.status).sort(), [200, 409], "Concurrent submission accepted once");
  checks += 2;
  d = await s.data(p + "/assignments/" + item.id + "/submission");
  eq(d.submission.status, "late", "Late default marked");
  eq(d.revisions.length, 2, "Draft and final revision preserved");
  eq(d.revisions[0].late, true, "Late metadata");
  const sid = d.submission.id;
  await expect(
    await s.send(
      p + "/assignments/" + item.id + "/submission",
      { ...submit, revision: d.submission.revision },
      "PUT",
    ),
    409,
    "Submitted answer frozen",
  );
  await expect(
    await outsider.request(p + "/assignments/" + item.id + "/submission?submissionId=" + sid),
    404,
    "Other student submission denied",
  );
  await expect(
    await t.request(`/api/files/${sf.id}?schoolId=${school}`),
    200,
    "Teacher can download submitted file",
  );
  await expect(
    await other.request(`/api/files/${sf.id}?schoolId=${school}`),
    404,
    "Other teacher cannot download submitted file",
  );
  const review = async (action, score, feedback, revision = d.submission.revision) =>
    expect(
      await t.send(p + `/assignments/${item.id}/submissions/${sid}/review`, {
        action,
        score,
        feedback,
        revision,
      }),
      200,
      "Review " + action,
    );
  await review("return", null, "Please explain step two");
  d = await s.data(p + "/assignments/" + item.id + "/submission");
  eq(d.submission.status, "returned", "Returned state");
  eq(d.revisions[0].feedback, "Please explain step two", "Return reason visible");
  await expect(
    await s.send(
      p + "/assignments/" + item.id + "/submission",
      { revision: d.submission.revision, text: "Corrected final answer", fileIds: [sf.id], submit: true },
      "PUT",
    ),
    200,
    "Resubmission accepted",
  );
  d = await s.data(p + "/assignments/" + item.id + "/submission");
  eq(d.revisions.length, 3, "History retained on return");
  await expect(
    await t.send(p + `/assignments/${item.id}/submissions/${sid}/review`, {
      action: "grade",
      revision: d.submission.revision,
      score: 21,
      feedback: "Too high",
    }),
    400,
    "Grade bounded",
  );
  await review("grade", 18, "Teacher private feedback");
  d = await s.data(p + "/assignments/" + item.id + "/submission");
  eq(d.revisions[0].score, null, "Grade hidden before announcement");
  eq(d.revisions[0].feedback, null, "Feedback hidden before announcement");
  let td = await t.data(p + "/assignments/" + item.id + "/submission?submissionId=" + sid);
  eq(td.revisions[0].score, 18, "Teacher sees private grade");
  await review("release", null, null, td.submission.revision);
  d = await s.data(p + "/assignments/" + item.id + "/submission");
  eq(d.revisions[0].score, 18, "Announced grade visible");
  eq(d.revisions[0].feedback, "Teacher private feedback", "Announced feedback visible");
  await expect(
    await t.send(p + `/assignments/${item.id}/submissions/${sid}/review`, {
      action: "grade",
      revision: d.submission.revision,
      score: 17,
      feedback: "Changed",
    }),
    409,
    "Announced grade not overwritten",
  );
  await expect(
    await t.send(p + "/assignments/" + item.id + "/decision", { action: "close", revision: a.revision }),
    200,
    "Close assignment",
  );
  a = (await t.data(p + "/assignments/" + item.id)).item;
  await expect(
    await t.send(p + "/assignments/" + item.id + "/decision", { action: "archive", revision: a.revision }),
    200,
    "Archive assignment",
  );
  await s.data(p + "/assignments/" + item.id + "/submission");
  const blocked = { ...item, id: uuid(), title: "QA disallow late", allowLate: false, fileIds: [] };
  await expect(await t.send(p + "/assignments", blocked), 201, "No-late draft");
  let b = (await t.data(p + "/assignments/" + blocked.id)).item;
  await expect(
    await t.send(p + "/assignments/" + b.id + "/decision", { action: "publish", revision: b.revision }),
    200,
    "No-late published",
  );
  await expect(
    await s.send(
      p + "/assignments/" + b.id + "/submission",
      { revision: null, text: "Late answer", fileIds: [], submit: true },
      "PUT",
    ),
    409,
    "Late submit denied per assignment",
  );
  const rf = await upload(t, "resource.txt"),
    res = {
      id: uuid(),
      teachingAssignmentId: flow.assignment,
      title: "QA resource",
      description: "Assigned reference",
      type: "document",
      url: "https://example.org/reference",
      fileIds: [rf.id],
      revision: null,
    };
  await expect(
    await t.send(p + "/resources", { ...res, url: "javascript:alert(1)" }),
    400,
    "Unsafe URL rejected",
  );
  await expect(
    await t.send(p + "/resources", { ...res, url: "https://user:pass@example.org" }),
    400,
    "Credential URL rejected",
  );
  await expect(
    await t.send(p + "/resources", { ...res, fileIds: [], url: null }),
    400,
    "Empty resource rejected",
  );
  await expect(await t.send(p + "/resources", res), 201, "Resource draft");
  await expect(await s.request(p + "/resources/" + res.id), 404, "Resource draft hidden");
  let r = (await t.data(p + "/resources/" + res.id)).item;
  await expect(
    await t.send(p + "/resources/" + res.id + "/decision", { action: "publish", revision: r.revision }),
    200,
    "Resource published",
  );
  await s.data(p + "/resources/" + res.id);
  await expect(await s.request(`/api/files/${rf.id}?schoolId=${school}`), 200, "Assigned resource download");
  await expect(
    await outsider.request(`/api/files/${rf.id}?schoolId=${school}`),
    404,
    "Resource file audience enforced",
  );
  await expect(await outsider.request(p + "/resources/" + res.id), 404, "Resource audience enforced");
  r = (await t.data(p + "/resources/" + res.id)).item;
  await expect(
    await t.send(p + "/resources/" + res.id, { ...res, revision: r.revision }, "PUT"),
    409,
    "Published resource frozen",
  );
  await expect(
    await t.send(p + "/resources/" + res.id + "/decision", { action: "archive", revision: r.revision }),
    200,
    "Resource archived",
  );
  await expect(await s.request(p + "/resources/" + res.id), 404, "Archived resource hidden");
  await expect(
    await s.request(`/api/files/${rf.id}?schoolId=${school}`),
    404,
    "Archived resource download denied",
  );
  await expect(
    await t.upload(
      "/api/files?schoolId=" + school,
      (() => {
        const f = new FormData();
        f.append("file", new Blob(["<script>oops</script>"]), "unsafe.html");
        return f;
      })(),
    ),
    400,
    "Unsafe upload blocked",
  );
  await expect(
    await t.send(`/api/files/${tf.id}?schoolId=${school}`, {}, "DELETE"),
    409,
    "Referenced file protected",
  );
  fs.writeFileSync(
    path.join(awnReportRoot, "artifacts/learning-api-fixture.json"),
    JSON.stringify({
      school,
      teacher: flow.teacher,
      student: flow.student,
      assignment: flow.assignment,
      id: item.id,
      submission: sid,
      revisionId: d.revisions[0].id,
      resource: res.id,
      resourceFile: rf.id,
      file: tf.id,
    }),
  );
  fs.writeFileSync(
    path.join(awnReportRoot, "artifacts/learning-api-result.json"),
    JSON.stringify({ checks, result: "PASS" }),
  );
  console.log(`PASS ${checks} learning API checks`);
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
