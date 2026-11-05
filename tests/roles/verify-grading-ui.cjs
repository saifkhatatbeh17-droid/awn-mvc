const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { load, until, request } = require("./verify-ui.cjs");
const { reportRoot } = require("../../scripts/output-paths.cjs");
const root = path.resolve(__dirname, "../.."),
  fixture = JSON.parse(fs.readFileSync(path.join(reportRoot, "artifacts/grading-api-fixture.json"), "utf8"));
const qaContext = JSON.parse(
  fs.readFileSync(path.join(reportRoot, "artifacts/academic-qa-context.json"), "utf8").replace(/^\uFEFF/, ""),
);
assert(/^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$/.test(qaContext.Database), "Owned QA database required");
assert.equal(fixture.database, qaContext.Database, "Grading fixture belongs to this QA run");
assert.equal(
  new URL(process.env.AWN_ACADEMIC_QA_URL || "http://localhost:5067").origin,
  require('../qa-origin.cjs'),
  "Only isolated QA listener allowed",
);
let checks = 0;
const wait = async (fn, l) => {
  await until(fn, l);
  checks++;
};
const ready = (w) =>
  w.document.querySelector("[data-gr-host]") &&
  !w.document.querySelector("[data-gr-host]").hasAttribute("aria-busy");
function input(w, node, name, value) {
  const el = node.querySelector(`[name="${name}"]`);
  assert(el, name);
  el.value = value;
  el.dispatchEvent(new w.Event("input", { bubbles: true }));
  if (el.tagName === "SELECT") el.dispatchEvent(new w.Event("change", { bubbles: true }));
}
function submit(w, f) {
  f.dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
}
async function click(w, a, extra = "") {
  const b = w.document.querySelector(`[data-gr-action="${a}"]${extra}`);
  assert(b, a + extra);
  b.click();
  await wait(() => ready(w), "Action " + a);
}
async function open(role, user) {
  const ui = await load(role, user),
    w = ui.w;
  w.document
    .querySelector(role === "school_admin" ? '[data-view="grading-policies"]' : role === "principal" ? '[data-path="view-grade-approvals"]' : '[data-path="view-grades"]')
    .click();
  await wait(() => ready(w), "Grading initialized " + role);
  return ui;
}
async function decision(w, action) {
  await click(w, action);
  const f = w.document.querySelector('[data-gr-form="decision"]');
  assert(f);
  input(w, f, "note", "QA UI " + action);
  submit(w, f);
  await wait(
    () =>
      ready(w) &&
      w.document.querySelector("[data-gr-message]")?.textContent === "تم حفظ الإجراء وتحديث الحالة.",
    "Decision " + action,
  );
}
(async () => {
  const adminUi = await load("admin", "awn.admin");
  try {
    const check = await request("/api/academic/qa-context");
    assert.equal(check.status, 200, "QA host must expose protected database identity");
    assert.equal((await check.json()).data.database, qaContext.Database, "UI host uses owned QA database");
    checks += 2;
  } finally {
    await adminUi.close();
  }
  let ui = await open("principal", "principal"),
    w = ui.w;
  await click(w, "tab", '[data-kind="policies"]');
  await click(w, "policy", `[data-id="${fixture.descriptivePolicy}"]`);
  await decision(w, "policy-retire");
  await ui.close();
  ui = await open("school_admin", fixture.setup);
  w = ui.w;
  await click(w, "new-policy");
  let f = w.document.querySelector('[data-gr-form="policy"]');
  assert(f);
  checks++;
  const policy = f.dataset.id,
    code = "UI_" + policy.slice(0, 8);
  input(w, f, "yearId", fixture.year);
  input(w, f, "termId", fixture.term);
  input(w, f, "stageId", fixture.stage);
  input(w, f, "gradeId", fixture.grade);
  input(w, f, "subjectId", fixture.subject);
  input(w, f, "code", code);
  input(w, f, "title", "سياسة تقييم مختلط من الواجهة");
  input(w, f, "mode", "hybrid");
  input(w, f, "totalMaximum", "10");
  input(w, f, "levels", "متقن\nنامٍ");
  let rows = w.document.querySelectorAll("[data-gr-component]");
  input(w, rows[0], "component-code", "NUM");
  input(w, rows[0], "component-name", "علامة رقمية");
  input(w, rows[0], "component-max", "5");
  input(w, rows[0], "component-weight", "100");
  await click(w, "add-component");
  rows = w.document.querySelectorAll("[data-gr-component]");
  input(w, rows[1], "component-code", "SKILL");
  input(w, rows[1], "component-name", "مهارة وصفية");
  input(w, rows[1], "component-kind", "skill");
  assert(rows[1].querySelector('[name="component-max"]').disabled);
  checks++;
  f = w.document.querySelector('[data-gr-form="policy"]');
  w.confirm = () => false;
  w.document.querySelector('[data-view="overview"]').click();
  assert(!f.closest("[data-panel]").hidden);
  checks++;
  w.confirm = () => true;
  const original = w.fetch;
  w.fetch = (url, o) =>
    o?.method === "POST" && String(url).endsWith("/policies")
      ? Promise.reject(Error("QA offline"))
      : original(url, o);
  submit(w, f);
  await wait(
    () => ready(w) && w.document.querySelector("[data-gr-message]")?.getAttribute("role") === "alert",
    "Policy failure preserves draft",
  );
  assert.equal(f.elements.title.value, "سياسة تقييم مختلط من الواجهة");
  checks++;
  assert.equal(f.dataset.id, policy);
  checks++;
  w.fetch = original;
  submit(w, f);
  await wait(() => ready(w) && w.document.querySelector('[data-gr-action="policy-submit"]'), "Policy saved");
  await decision(w, "policy-submit");
  assert(!w.document.querySelector('[data-gr-action="edit-policy"]'));
  checks++;
  await ui.close();
  ui = await open("principal", "principal");
  w = ui.w;
  await click(w, "tab", '[data-kind="policies"]');
  await click(w, "policy", `[data-id="${policy}"]`);
  await decision(w, "policy-approve");
  await ui.close();
  ui = await open("teacher", fixture.teacher.username);
  w = ui.w;
  await click(w, "new-book");
  f = w.document.querySelector('[data-gr-form="book"]');
  const book = f.dataset.id;
  input(w, f, "teachingAssignmentId", fixture.assignment);
  input(w, f, "policyId", policy);
  submit(w, f);
  await wait(
    () =>
      ready(w) &&
      w.document.querySelector("[data-gr-message]")?.textContent === "فُتح السجل والتُقطت قائمة الطلاب.",
    "Book created",
  );
  await click(w, "student");
  f = w.document.querySelector('[data-gr-form="marks"]');
  assert(f);
  checks++;
  input(w, f, "score", "4");
  input(w, f, "level", "متقن");
  const marks = w.document.querySelectorAll("[data-gr-mark]");
  input(w, marks[0], "feedback", "<script>window.grInjected=true</script>");
  input(w, marks[1], "feedback", "ملاحظة المهارة");
  const fetchMarks = w.fetch;
  w.fetch = (url, o) =>
    o?.method === "PUT" && String(url).endsWith("/marks")
      ? Promise.reject(Error("QA marks offline"))
      : fetchMarks(url, o);
  submit(w, f);
  await wait(
    () => ready(w) && w.document.querySelector("[data-gr-message]")?.getAttribute("role") === "alert",
    "Grade failure visible",
  );
  assert.equal(f.querySelector('[name="score"]').value, "4");
  checks++;
  w.fetch = fetchMarks;
  submit(w, f);
  await wait(
    () =>
      ready(w) &&
      w.document.querySelector("[data-gr-message]")?.textContent === "حُفظت العلامات مع تاريخ التعديل.",
    "Marks saved",
  );
  await decision(w, "book-submit");
  await ui.close();
  ui = await open("supervisor", "supervisor");
  w = ui.w;
  await click(w, "book", `[data-id="${book}"]`);
  assert(!w.document.querySelector('[data-gr-action="import-form"]'));
  checks++;
  await decision(w, "book-review");
  await ui.close();
  ui = await open("principal", "principal");
  w = ui.w;
  await click(w, "book", `[data-id="${book}"]`);
  await decision(w, "book-approve");
  await click(w, "book-publish");
  f = w.document.querySelector('[data-gr-form="decision"]');
  input(w, f, "note", "Publish UI reviewed result");
  w.confirm = () => false;
  submit(w, f);
  await wait(() => ready(w), "Publication cancellation handled");
  assert(f.isConnected);
  checks++;
  w.confirm = () => true;
  submit(w, f);
  await wait(
    () =>
      ready(w) &&
      w.document.querySelector("[data-gr-message]")?.textContent === "تم حفظ الإجراء وتحديث الحالة.",
    "Publication successful",
  );
  const p = "/api/grading/" + fixture.school;
  const published = (await (await request(p + "/results?studentId=" + fixture.student.id)).json()).data
    .records[0];
  assert.equal(published.score, 8);
  checks++;
  await click(w, "result", `[data-id="${published.id}"]`);
  await click(w, "issue");
  await wait(
    () => ready(w) && w.document.querySelector('[data-gr-body] a[href^="/certificates/"]'),
    "Certificate issued from UI",
  );
  const href = w.document.querySelector('[data-gr-body] a[href^="/certificates/"]').getAttribute("href");
  const html = await (await request(href)).text();
  const { JSDOM } = require("jsdom");
  const print = new JSDOM(html, { url: require('../qa-origin.cjs') + href, runScripts: "outside-only" });
  const certificateText = print.window.document.body.textContent;
    const verificationLink = print.window.document.querySelector("[data-gr-verify]");
    assert(verificationLink && verificationLink.getAttribute("href") === print.window.document.querySelector("[data-gr-qr]").dataset.verificationPath);
    const verificationResponse = await request(verificationLink.getAttribute("href"));
    assert.equal(verificationResponse.status, 200);
    checks++;

  assert(certificateText.includes("كشف نتائج منشور") && certificateText.includes("مهارة وصفية"));
  checks++;
  print.window.print = () => {
    print.window.didPrint = true;
  };
  print.window.eval(fs.readFileSync(path.join(root, "awn-mvc/wwwroot/js/vendor/qrcode.js"), "utf8"));
  print.window.eval(
    fs.readFileSync(path.join(root, "awn-mvc/wwwroot/js/features/certificate-document.js"), "utf8"),
  );
  assert(print.window.document.querySelector("[data-gr-qr] svg"));
  checks++;
  print.window.document.querySelector("[data-gr-print]").click();
  assert(print.window.didPrint);
  checks++;
  print.window.close();
  await ui.close();
  ui = await open("student", fixture.student.username);
  w = ui.w;
  await click(w, "result", `[data-id="${published.id}"]`);
  const body = w.document.querySelector("[data-gr-body]");
  assert(body.textContent.includes("8 / 10"));
  checks++;
  assert(body.textContent.includes("متقن"));
  checks++;
  assert(body.textContent.includes("<script>window.grInjected=true</script>"));
  checks++;
  assert.equal(w.grInjected, undefined);
  checks++;
  assert.equal(body.querySelectorAll("script").length, 0);
  checks++;
  assert(!body.querySelector('[data-gr-action="issue"]'));
  checks++;
  assert(body.querySelector('a[href^="/certificates/"]'));
  checks++;
  await ui.close();
  ui = await open("parent", fixture.parent.username);
  w = ui.w;
  await click(w, "result", `[data-id="${published.id}"]`);
  assert(w.document.querySelector("[data-gr-body]").textContent.includes("8 / 10"));
  checks++;
  await ui.close();
  fs.writeFileSync(
    path.join(reportRoot, "artifacts/grading-ui-fixture.json"),
    JSON.stringify({
      ...fixture,
      uiPolicy: policy,
      uiBook: book,
      uiPublication: published.id,
      uiEnrollment: published.enrollmentId,
      uiCertificatePath: href,
    }),
  );
  fs.writeFileSync(
    path.join(reportRoot, "artifacts/grading-ui-result.json"),
    JSON.stringify({ verifiedAt: new Date().toISOString(), checks, result: "PASS" }),
  );
  console.log("PASS " + checks + " grading UI checks");
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
