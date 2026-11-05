const { reportRoot: awnReportRoot } = require("../../scripts/output-paths.cjs");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { load, until, request } = require("./verify-ui.cjs");
const root = path.resolve(__dirname, "../..");
const fixture = JSON.parse(fs.readFileSync(path.join(awnReportRoot, "artifacts/assessment-ui-fixture.json"), "utf8"));
let checks = 0;
const wait = async (test, label) => {
  await until(test, label);
  checks++;
};
function input(w, form, name, value) {
  const f = form.elements[name];
  assert(f, name);
  f.value = value;
  f.dispatchEvent(new w.Event("input", { bubbles: true }));
}
function submit(w, f) {
  f.dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
}
async function open(role, user) {
  const ui = await load(role, user),
    w = ui.w;
  w.document.querySelector('[data-path="view-assessment"]').click();
  await wait(
    () =>
      w.document.querySelector(role === "student" ? "[data-as-exam]" : "[data-as-new-question]") ||
      (role === "supervisor" && w.document.querySelector("[data-as-search]")),
    "Assessment initialized " + role,
  );
  return ui;
}
async function exam(ui, id) {
  const w = ui.w;
  if (!w.document.querySelector(`[data-as-exam="${id}"]`))
    w.document.querySelector('[data-as-view="exams"]').click();
  await wait(
    () =>
      w.document.querySelector(`[data-as-exam="${id}"]`) &&
      !w.document.querySelector("[data-as-host]").hasAttribute("aria-busy"),
    "Exam list",
  );
  w.document.querySelector(`[data-as-exam="${id}"]`).click();
  await wait(
    () => w.document.querySelector("[data-as-start],[data-as-action],[data-as-attempt]"),
    "Exam detail",
  );
}
async function action(ui, name) {
  const w = ui.w;
  w.document.querySelector(`[data-as-action="${name}"]`).click();
  await wait(() => w.document.querySelector('[data-as-form="decision"]'), "Decision form " + name);
  const f = w.document.querySelector('[data-as-form="decision"]');
  input(w, f, "note", "QA UI " + name);
  submit(w, f);
  await wait(
    () => w.document.querySelector("[data-as-message]")?.textContent.includes("تم حفظ الإجراء"),
    "Decision saved " + name,
  );
}
const localDate = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
(async () => {
  let ui = await open("teacher", fixture.teacher.username),
    w = ui.w;
  w.document.querySelector("[data-as-new-question]").click();
  await wait(() => w.document.querySelector('[data-as-form="question"]'), "Question form");
  let f = w.document.querySelector('[data-as-form="question"]'),
    questionId = f.dataset.id;
  input(w, f, "prompt", "سؤال واجهة التقييم: اختر نعم");
  input(w, f, "optionsText", "نعم\nلا");
  input(w, f, "correctChoices", "1");
  w.confirm = () => false;
  w.document.querySelector('[data-path="view-dashboard"]').click();
  assert(!f.closest("[data-sql-panel]").hidden);
  checks++;
  w.confirm = () => true;
  const original = w.fetch;
  w.fetch = (url, o) =>
    o?.method === "POST" && String(url).endsWith("/questions")
      ? Promise.reject(new Error("QA offline"))
      : original(url, o);
  submit(w, f);
  await wait(
    () => w.document.querySelector("[data-as-message]")?.getAttribute("role") === "alert",
    "Question failure visible",
  );
  assert.equal(f.elements.prompt.value, "سؤال واجهة التقييم: اختر نعم");
  checks++;
  assert.equal(f.dataset.id, questionId);
  checks++;
  w.fetch = original;
  submit(w, f);
  await wait(
    () => w.document.querySelector('[data-as-question="' + questionId + '"]'),
    "Question retry saved",
  );
  w.document.querySelector('[data-as-view="exams"]').click();
  await wait(() => w.document.querySelector("[data-as-new-exam]"), "Exam toolbar");
  w.document.querySelector("[data-as-new-exam]").click();
  await wait(() => w.document.querySelector('[data-as-form="exam"]'), "Exam form");
  f = w.document.querySelector('[data-as-form="exam"]');
  const id = f.dataset.id;
  input(w, f, "title", "اختبار واجهة مستقل");
  input(w, f, "opensAt", localDate(new Date(Date.now() - 60000)));
  input(w, f, "closesAt", localDate(new Date(Date.now() + 3600000)));
  await wait(
    () => w.document.querySelector('[data-as-add-question="' + questionId + '"]'),
    "Question picker",
  );
  w.document.querySelector('[data-as-add-question="' + questionId + '"]').click();
  input(w, f, "maximumScore", "2");
  submit(w, f);
  await wait(() => w.document.querySelector('[data-as-action="submit"]'), "Exam draft saved");
  await action(ui, "submit");
  assert(!w.document.querySelector('[data-as-action="publish"]'));
  checks++;
  await ui.close();
  ui = await open("supervisor", "supervisor");
  await exam(ui, id);
  await action(ui, "approve");
  assert(!ui.w.document.querySelector('[data-as-action="publish"]'));
  checks++;
  await ui.close();
  ui = await open("teacher", fixture.teacher.username);
  await exam(ui, id);
  await action(ui, "publish");
  await ui.close();
  ui = await open("student", fixture.student.username);
  await exam(ui, id);
  ui.w.document.querySelector("[data-as-start]").click();
  await wait(() => ui.w.document.querySelector('[data-as-form="answers"]'), "Student answer form");
  w = ui.w;
  f = w.document.querySelector('[data-as-form="answers"]');
  const choice = f.querySelector('input[type=radio][value="1"]');
  choice.checked = true;
  choice.dispatchEvent(new w.Event("input", { bubbles: true }));
  submit(w, f);
  await wait(
    () => w.document.querySelector("[data-as-message]")?.textContent.includes("تم حفظ الإجابات"),
    "Draft answer saved",
  );
  w.document.querySelector("[data-as-submit-attempt]").click();
  await wait(
    () => w.document.querySelector("[data-as-message]")?.textContent.includes("تم تسليم المحاولة"),
    "Student submission",
  );
  assert(!w.document.querySelector(".as-reference"));
  checks++;
  assert(!w.document.querySelector('[name^="score-"]'));
  checks++;
  await ui.close();
  ui = await open("teacher", fixture.teacher.username);
  await exam(ui, id);
  await action(ui, "close");
  w = ui.w;
  const data = (await (await request("/api/assessment/" + fixture.school + "/exams/" + id)).json()).data;
  const attempt = data.attempts[0].id;
  w.document.querySelector('[data-as-attempt="' + attempt + '"]').click();
  await wait(() => w.document.querySelector('[data-as-form="grading"]'), "Teacher grading form");
  f = w.document.querySelector('[data-as-form="grading"]');
  assert.equal(f.querySelector('input[name^="score-"]').value, "2");
  checks++;
  input(w, f, "note", "اعتماد التصحيح من الواجهة");
  submit(w, f);
  await wait(
    () => w.document.querySelector("[data-as-message]")?.textContent.includes("تم حفظ الإجراء"),
    "Grading saved",
  );
  w.document.querySelector("[data-as-cancel]").click();
  await wait(() => w.document.querySelector('[data-as-action="release"]'), "Ready to announce");
  await action(ui, "release");
  await ui.close();
  ui = await open("student", fixture.student.username);
  await exam(ui, id);
  ui.w.document.querySelector('[data-as-attempt="' + attempt + '"]').click();
  await wait(() => ui.w.document.querySelector(".as-reference"), "Announced answers displayed");
  assert(ui.w.document.querySelector("[data-as-content]").textContent.includes("الدرجة: 2 / 2"));
  checks++;
  assert(!ui.w.document.querySelector('[data-as-form="answers"]'));
  checks++;
  await ui.close();
  fs.writeFileSync(
    path.join(awnReportRoot, "artifacts/assessment-ui-result.json"),
    JSON.stringify({
      verifiedAt: new Date().toISOString(),
      checks,
      result: "PASS",
      scope:
        "Question draft/retry, exam preparation, supervisor approval, teacher publication, student save/submit, grading, announcement across real HTTP/SQL",
    }),
  );
  console.log("PASS " + checks + " assessment UI lifecycle checks.");
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
