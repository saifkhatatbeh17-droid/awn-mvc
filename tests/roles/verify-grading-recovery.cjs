const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "../..");
const { JSDOM } = require(path.join(root, "node_modules/jsdom"));
const source = process.argv[2] || path.join(root, "awn-mvc/wwwroot/js/features/grading-workspace.js");
const code = fs.readFileSync(source, "utf8");
const row = {
  id: "b1",
  subjectName: "Mathematics",
  className: "A",
  policyTitle: "Policy",
  policyVersion: 1,
  status: "draft",
};
const detail = {
  item: { ...row, revision: 1, totalMaximum: 10, policyStatus: "approved" },
  components: [{ id: "c1", name: "Exam", maximumScore: 10, weight: 100, required: true }],
  roster: [{ id: "en1", name: "Student", code: "S1", enrollmentStatus: "active" }],
  levels: [],
  grades: [],
  publications: [],
  reopenRequests: [],
  history: [],
  changes: [],
};
function create(api) {
  const dom = new JSDOM("<div data-gr-host></div>", {
    url: "http://localhost:5067",
    runScripts: "outside-only",
  });
  const w = dom.window;
  w.AwnUtils = {
    escapeHtml: (v) => String(v).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;"),
  };
  w.AwnHttp = { data: api };
  w.confirm = () => true;
  w.eval(code);
  return { w, host: w.document.querySelector("[data-gr-host]"), close: () => dom.window.close() };
}
async function idle(ui) {
  for (let i = 0; i < 50; i++) {
    if (!ui.host.hasAttribute("aria-busy")) return;
    await new Promise((r) => setTimeout(r, 2));
  }
  throw Error("UI stayed busy");
}
async function click(ui, action, extra = "") {
  const button = ui.host.querySelector(`[data-gr-action="${action}"]${extra}`);
  assert(button, `Missing action ${action}`);
  button.click();
  await idle(ui);
}
async function startupRecovery() {
  let fail = true;
  const ui = create(async () => {
    if (fail) throw Error("Offline at first load");
    return { records: [], total: 0 };
  });
  try {
    await ui.w.AwnGrading.mount(ui.host, { school: "school", role: "teacher" });
    assert(
      ui.host.querySelector('[role="alert"]')?.textContent.includes("Offline at first load"),
      "Initial failure must be visible",
    );
    assert(ui.host.querySelector('[data-gr-action="list"]'), "Initial failure must offer retry");
    assert.equal(
      ui.host.querySelector("[data-gr-loading]"),
      null,
      "Finished failed load must not still announce loading",
    );
    fail = false;
    await click(ui, "list");
    assert(ui.host.textContent.includes("لا توجد سجلات متاحة"), "Retry must recover to empty state");
    assert.equal(ui.host.querySelector('[role="alert"]'), null);
  } finally {
    ui.close();
  }
}
async function navigationFailure(action) {
  let failList = false,
    writes = [];
  const ui = create(async (url, options = {}) => {
    if (options.method === "PUT") {
      writes.push(JSON.parse(options.body));
      return {};
    }
    if (url.includes("books/b1")) return structuredClone(detail);
    if (failList) throw Error("Navigation request failed");
    return { records: [row], total: 1 };
  });
  try {
    await ui.w.AwnGrading.mount(ui.host, { school: "school", role: "teacher" });
    await click(ui, "book");
    await click(ui, "student");
    const form = ui.host.querySelector('[data-gr-form="marks"]');
    const score = form.querySelector('[name="score"]');
    score.value = "4";
    score.dispatchEvent(new ui.w.Event("input", { bubbles: true }));
    failList = true;
    await click(ui, action, action === "tab" ? '[data-kind="results"]' : "");
    assert(form.isConnected, "Failed navigation must preserve form");
    assert.equal(score.value, "4", "Failed navigation must preserve mark");
    let prompts = 0;
    ui.w.confirm = () => {
      prompts++;
      return false;
    };
    assert.equal(ui.w.AwnGrading.canLeave(), false, "Preserved draft must remain protected");
    assert.equal(prompts, 1, "Draft guard still asks before departure");
    failList = false;
    ui.w.confirm = () => true;
    form.dispatchEvent(new ui.w.Event("submit", { bubbles: true, cancelable: true }));
    await idle(ui);
    assert.equal(writes.length, 1, "Retained form must still save using retained book identity");
    assert.equal(writes[0].revision, 1);
    assert.equal(writes[0].cells[0].score, 4);
    assert(ui.host.textContent.includes("حُفظت العلامات"), "Successful retry must acknowledge save");
    assert.equal(
      ui.host.querySelector('[data-gr-action="tab"][data-kind="books"]').getAttribute("aria-pressed"),
      "true",
      "Failed tab change must not change committed list kind",
    );
  } finally {
    ui.close();
  }
}
(async () => {
  const failures = [];
  for (const [name, test] of [
    ["initial load retry", startupRecovery],
    ["failed refresh retains usable draft", () => navigationFailure("list")],
    ["failed tab change retains usable draft", () => navigationFailure("tab")],
  ]) {
    try {
      await test();
      console.log("PASS " + name);
    } catch (e) {
      failures.push(name + ": " + e.message);
      console.error("FAIL " + name + ": " + e.message);
    }
  }
  if (failures.length) process.exitCode = 1;
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
