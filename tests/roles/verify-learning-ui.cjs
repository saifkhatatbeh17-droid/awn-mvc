const { reportRoot: awnReportRoot } = require("../../scripts/output-paths.cjs");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { load, until, request } = require("./verify-ui.cjs"),
  root = path.resolve(__dirname, "../..");
const fixture = JSON.parse(fs.readFileSync(path.join(awnReportRoot, "artifacts/learning-api-fixture.json"), "utf8"));
let checks = 0;
const wait = async (fn, msg) => {
  await until(fn, msg);
  checks++;
};
const input = (w, f, n, v) => {
  assert(f.elements[n], n);
  f.elements[n].value = v;
  f.elements[n].dispatchEvent(new w.Event("input", { bubbles: true }));
};
const submit = (w, f, intent) => {
  const b = intent ? f.querySelector(`button[value="${intent}"]`) : f.querySelector('button[type="submit"]');
  f.dispatchEvent(new w.SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: b }));
};
const ready = (w) =>
  w.document.querySelector("[data-lw-host]") &&
  !w.document.querySelector("[data-lw-host]").hasAttribute("aria-busy");
async function click(w, action, selector = "") {
  const b = w.document.querySelector(`[data-lw-action="${action}"]${selector}`);
  assert(b, action);
  b.click();
  await wait(() => ready(w), "Action " + action);
}
async function open(role, user, kind = "assignments") {
  const ui = await load(role, user),
    w = ui.w;
  const original = w.fetch;
  w.fetch = async (url, o = {}) => {
    if (o.body instanceof w.FormData) {
      const body = new FormData();
      for (const [k, v] of o.body) {
        if (typeof v === "string") body.append(k, v);
        else {
          const bytes = await new Promise((resolve, reject) => {
            const reader = new w.FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsArrayBuffer(v);
          });
          body.append(k, new Blob([bytes], { type: v.type }), v.name);
        }
      }
      o = { ...o, body };
    }
    return original(url, o);
  };
  w.document.querySelector(`[data-path="view-${kind}"]`).click();
  await wait(() => ready(w), "Learning mounted");
  return ui;
}
async function target(w, id) {
  await click(w, "open", `[data-id="${id}"]`);
}
(async () => {
  let ui = await open("teacher", fixture.teacher.username),
    w = ui.w;
  await click(w, "new");
  let f = w.document.querySelector('[data-lw-form="item"]');
  assert(f);
  checks++;
  assert(f.elements.allowLate.checked);
  checks++;
  input(w, f, "title", "واجب واجهة متكامل");
  input(w, f, "instructions", "شرح الاختبار من الواجهة");
  input(w, f, "maximumScore", "10");
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aN5kAAAAASUVORK5CYII=",
    "base64",
  );
  Object.defineProperty(w.document.querySelector("[data-lw-file]"), "files", {
    value: [new w.File([png], "ui-photo.png", { type: "image/png" })],
    configurable: true,
  });
  await click(w, "upload");
  assert(w.document.querySelector("[data-lw-files]").textContent.includes("ui-photo.png"));
  checks++;

  w.confirm = () => false;
  w.document.querySelector('[data-path="view-dashboard"]').click();
  assert(f.closest("[data-sql-panel]") && !f.closest("[data-sql-panel]").hidden);
  checks++;
  const original = w.fetch;
  w.fetch = (url, o) =>
    o?.method === "POST" && String(url).endsWith("/assignments")
      ? Promise.reject(Error("QA offline"))
      : original(url, o);
  submit(w, f);
  await wait(
    () => w.document.querySelector("[data-lw-message]")?.getAttribute("role") === "alert",
    "Save failure visible",
  );
  assert.equal(f.elements.title.value, "واجب واجهة متكامل");
  checks++;
  assert(!f.querySelector("fieldset").disabled);
  checks++;
  w.fetch = original;
  w.confirm = () => true;
  submit(w, f);
  await wait(() => ready(w) && w.document.querySelector('[data-lw-action="publish"]'), "Draft created");
  const p = "/api/learning/" + fixture.school;
  let list = (await (await request(p + "/assignments")).json()).data;
  const row = list.records.find((x) => x.title === "واجب واجهة متكامل");
  assert(row);
  checks++;
  await click(w, "publish");
  assert(!w.document.querySelector('[data-lw-action="edit"]'));
  checks++;
  await ui.close();
  ui = await open("student", fixture.student.username);
  w = ui.w;
  await target(w, row.id);
  await click(w, "own-submission");
  f = w.document.querySelector('[data-lw-form="submission"]');
  assert(f);
  checks++;
  input(w, f, "text", "إجابة الطالب من الواجهة");
  submit(w, f, "save");
  await wait(
    () => ready(w) && w.document.querySelector("[data-lw-message]")?.textContent === "حُفظت المسودة.",
    "Student draft saved",
  );
  f = w.document.querySelector('[data-lw-form="submission"]');
  assert.equal(f.elements.text.value, "إجابة الطالب من الواجهة");
  checks++;
  submit(w, f, "submit");
  await wait(
    () => ready(w) && w.document.querySelector("[data-lw-message]")?.textContent === "تم التسليم.",
    "Student submits",
  );
  assert(!w.document.querySelector('[data-lw-form="submission"]'));
  checks++;
  await ui.close();
  ui = await open("teacher", fixture.teacher.username);
  w = ui.w;
  await target(w, row.id);
  await click(w, "submission");
  f = w.document.querySelector('[data-lw-form="review"]');
  assert(f);
  checks++;
  input(w, f, "score", "9");
  input(w, f, "feedback", "ملاحظة خاصة حتى الإعلان");
  submit(w, f, "grade");
  await wait(() => ready(w) && w.document.querySelector('[data-lw-action="release"]'), "Teacher grades");
  await ui.close();
  ui = await open("student", fixture.student.username);
  w = ui.w;
  await target(w, row.id);
  await click(w, "own-submission");
  assert(!w.document.querySelector("[data-lw-body]").textContent.includes("ملاحظة خاصة حتى الإعلان"));
  checks++;
  assert(!w.document.querySelector("[data-lw-body]").textContent.includes("العلامة:"));
  checks++;
  await ui.close();
  ui = await open("teacher", fixture.teacher.username);
  w = ui.w;
  await target(w, row.id);
  await click(w, "submission");
  await click(w, "release");
  assert(w.document.querySelector("[data-lw-message]").textContent.includes("أُعلنت"));
  checks++;
  await ui.close();
  ui = await open("student", fixture.student.username);
  w = ui.w;
  await target(w, row.id);
  await click(w, "own-submission");
  assert(w.document.querySelector("[data-lw-body]").textContent.includes("ملاحظة خاصة حتى الإعلان"));
  checks++;
  assert(w.document.querySelector("[data-lw-body]").textContent.includes("العلامة: 9 / 10"));
  checks++;
  await ui.close();
  ui = await open("teacher", fixture.teacher.username, "resources");
  w = ui.w;
  await click(w, "new");
  f = w.document.querySelector('[data-lw-form="item"]');
  input(w, f, "title", "مصدر واجهة متكامل");
  input(w, f, "url", "https://example.org/learning-ui");
  submit(w, f);
  await wait(
    () => ready(w) && w.document.querySelector('[data-lw-action="publish"]'),
    "Resource draft saved",
  );
  await click(w, "publish");
  const rr = (await (await request(p + "/resources")).json()).data.records.find(
    (x) => x.title === "مصدر واجهة متكامل",
  );
  assert(rr);
  checks++;
  await ui.close();
  ui = await open("student", fixture.student.username, "resources");
  w = ui.w;
  await target(w, rr.id);
  assert.equal(
    w.document.querySelector('[data-lw-body] a[target="_blank"]').href,
    "https://example.org/learning-ui",
  );
  checks++;
  assert(!w.document.querySelector('[data-lw-action="new"]'));
  checks++;
  await ui.close();
  fs.writeFileSync(
    path.join(awnReportRoot, "artifacts/learning-ui-result.json"),
    JSON.stringify({ result: "PASS", checks }),
  );
  fs.writeFileSync(
    path.join(awnReportRoot, "artifacts/learning-ui-fixture.json"),
    JSON.stringify({ ...fixture, uiAssignment: row.id, uiResource: rr.id }),
  );
  console.log("PASS " + checks + " learning UI checks");
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
