const { reportRoot: awnReportRoot } = require("../../scripts/output-paths.cjs");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const root = path.resolve(__dirname, "../.."),
  web = path.join(root, "awn-mvc/wwwroot"),
  base = process.env.AWN_ACADEMIC_QA_URL || "http://localhost:5067";
const { JSDOM, VirtualConsole } = require(path.join(root, "node_modules/jsdom"));
const context = JSON.parse(
  fs.readFileSync(path.join(awnReportRoot, "artifacts/academic-qa-context.json"), "utf8").replace(/^\uFEFF/, ""),
);
const fixture = JSON.parse(fs.readFileSync(path.join(awnReportRoot, "artifacts/operations-api-context.json"), "utf8"));
const password = fs
  .readFileSync(process.env.AWN_ADMIN_CREDENTIAL_FILE, "utf8")
  .match(/^Password: (.+)$/m)[1]
  .trim();
const cookies = new Map();
let csrf = "",
  checks = 0;
async function request(p, o = {}) {
  const { signal, ...settings } = o;
  const r = await fetch(new URL(p, base), {
    ...settings,
    headers: {
      ...Object.fromEntries(new Headers(o.headers)),
      Cookie: [...cookies].map(([k, v]) => k + "=" + v).join("; "),
    },
  });
  for (const raw of r.headers.getSetCookie()) {
    const a = raw.split(";")[0],
      i = a.indexOf("=");
    cookies.set(a.slice(0, i), a.slice(i + 1));
  }
  csrf = r.headers.get("X-XSRF-TOKEN") || csrf;
  return r;
}
const send = (p, b) =>
  request(p, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-XSRF-TOKEN": csrf },
    body: JSON.stringify(b),
  });
async function until(test, label) {
  for (let i = 0; i < 400; i++) {
    if (test()) {
      checks++;
      return;
    }
    await new Promise((r) => setTimeout(r, 20));
  }
  throw Error(label);
}
async function load(role, username) {
  const login = await (await request("/index.html")).text();
  csrf = login.match(/name="awn-csrf-token" content="([^"]+)"/)[1];
  assert.equal((await send("/api/auth/login", { username, password })).status, 200);
  const errors = [],
    vc = new VirtualConsole();
  vc.on("jsdomError", (e) => errors.push(e.message));
  vc.on("error", (...args) => errors.push(args.join(" ")));
  let html = await (await request("/" + role + "-dashboard.html")).text();
  html = html.replace(/<script\b([^>]*?)src="([^"]+)"([^>]*)><\/script>/g, (_, a, url, b) => {
    if (/^https?:/.test(url) || (a + b).includes('type="module"')) return "";
    const code = fs
      .readFileSync(path.join(web, url.split("?")[0]), "utf8")
      .replace(/<\/script/gi, "<\\/script");
    return (
      "<script>" +
      ((a + b).includes("defer") && !/document\.addEventListener\(["']DOMContentLoaded/.test(code)
        ? 'document.addEventListener("DOMContentLoaded",()=>{' + code + "});"
        : code) +
      "</script>"
    );
  });
  const dom = new JSDOM(html, {
    url: base + "/" + role + "-dashboard.html",
    runScripts: "dangerously",
    pretendToBeVisual: true,
    virtualConsole: vc,
    beforeParse(w) {
      w.Headers = Headers;
      w.fetch = request;
      w.confirm = () => true;
      w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
      w.scrollTo = () => {};
      w.HTMLElement.prototype.scrollIntoView = () => {};
    },
  });
  const w = dom.window;
  await new Promise((r) => w.addEventListener("load", r, { once: true }));
  await w.AwnSession.ready;
  const loaded = new Set();
  async function module(file) {
    file = path.resolve(file);
    if (loaded.has(file)) return;
    loaded.add(file);
    let code = fs.readFileSync(file, "utf8");
    for (const entry of code.matchAll(/^import\s+["']([^"']+)["'];?\r?$/gm))
      await module(path.resolve(path.dirname(file), entry[1].split("?")[0]));
    code = code.replace(/^import .*;\r?\n/gm, "");
    await w.eval("(async()=>{" + code + "})()");
  }
  await module(
    path.join(web, "js/features/" + (role === "admin" ? "admin-dashboard.js" : "sql-role-dashboard.js")),
  );
  const host = () => [...w.document.querySelectorAll("[data-wf-host]")].find((e) => !e.closest("[hidden]"));
  const form = (kind) => host()?.querySelector('[data-wf-form="' + kind + '"]');
  async function nav(id, kind) {
    w.document.querySelector('[data-path="' + id + '"]').click();
    await until(
      () => host() && !host().hasAttribute("aria-busy") && (!kind || form(kind)),
      role + " " + id,
    ).catch((e) => {
      throw Error(e.message + ": " + w.document.querySelector("[data-sql-panel]:not([hidden])")?.textContent);
    });
  }
  function fill(kind, values) {
    const f = form(kind);
    assert(f, "Missing form " + kind + " " + host()?.textContent);
    for (const [k, v] of Object.entries(values)) {
      const input = f.elements.namedItem(k);
      assert(input, "Missing " + k);
      input.value = String(v ?? "");
      input.dispatchEvent(new w.Event("input", { bubbles: true }));
    }
  }
  function submit(kind, action) {
    const f = form(kind);
    const button = action
      ? f.querySelector('button[value="' + action + '"]')
      : f.querySelector('button:not([type="button"])');
    assert(button, "Missing submit " + kind + " " + action);
    f.dispatchEvent(new w.SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: button }));
  }
  const saved = () =>
    until(
      () => host()?.querySelector("[data-wf-message]")?.textContent === "تم حفظ الإجراء وتحديث البيانات.",
      "Saved: " + host()?.textContent,
    );
  async function close() {
    assert.equal(errors.length, 0, errors.join("\n"));
    checks++;
    dom.window.close();
    await send("/api/auth/logout", {});
  }
  return { w, dom, host, form, nav, fill, submit, saved, close };
}
(async () => {
  // Assert the QA guard before exercising any UI write.
  const p = await (await request("/index.html")).text();
  csrf = p.match(/name="awn-csrf-token" content="([^"]+)"/)[1];
  assert.equal((await send("/api/auth/login", { username: "awn.admin", password })).status, 200);
  assert.equal((await (await request("/api/academic/qa-context")).json()).data.database, context.Database);
  await send("/api/auth/logout", {});
  let ui = await load("teacher", fixture.teacher.username);
  await ui.nav("view-attendance", "attendance-filter");
  ui.fill("attendance-filter", { date: fixture.date });
  ui.submit("attendance-filter");
  await until(() => ui.form("attendance-save"), "Current-date roster");
  ui.host().querySelector("[data-wf-action=all-present]").click();
  assert([...ui.host().querySelectorAll('input[type="radio"]:checked')].every(n => n.value === 'present'));
  checks++;
  ui.host().querySelector('input[name="status-0"][value="absent"]').click();
  ui.fill("attendance-save", { note: "UI save attendance" });
  ui.w.confirm = () => false;
  ui.w.document.querySelector('[data-path="view-leave-requests"]').click();
  assert(ui.form("attendance-save"));
  checks++;
  ui.w.confirm = () => true;
  ui.submit("attendance-save", "submit");
  await ui.saved();
  assert(ui.host().textContent.includes("مرسل"));
  checks++;
  await ui.nav("view-daily-plans");
  ui.host().querySelector('[data-wf-action="new-plan"]').click();
  await until(() => ui.form("plan-save"), "New plan form");
  ui.fill("plan-save", {
    assignmentId: fixture.assignment,
    planType: "daily",
    title: "UI actual plan",
    lessonDate: fixture.date,
    objectives: "UI outcome",
    activities: "UI activity",
    assessment: "UI assessment",
    note: "UI plan create",
  });
  ui.submit("plan-save");
  await ui.saved();
  assert(ui.host().textContent.includes("UI actual plan"));
  checks++;
  ui.fill("plan-decision", { note: "UI submit for review" });
  ui.submit("plan-decision", "submit");
  await ui.saved();
  await ui.close();
  ui = await load("supervisor", "supervisor");
  await ui.nav("view-plans");
  const planButton = [...ui.host().querySelectorAll('[data-wf-action="plan-open"]')].find((b) =>
    b.closest("article").textContent.includes("UI actual plan"),
  );
  assert(planButton);
  planButton.click();
  await until(() => ui.form("plan-decision"), "Review UI");
  ui.fill("plan-decision", { note: "UI approved" });
  ui.submit("plan-decision", "approved");
  await ui.saved();
  await ui.nav("view-visits", "rubric-create");
  ui.fill("rubric-create", {
    code: "UI-WF-R",
    title: "UI rubric",
    "criterion-code-0": "X",
    "criterion-description-0": "UI evidence",
    "criterion-max-0": 5,
    note: "UI rubric",
  });
  ui.submit("rubric-create");
  await ui.saved();
  const rubric = [...ui.form("visit-create").elements.rubricId.options].find((o) =>
    o.textContent.includes("UI rubric"),
  );
  assert(rubric);
  ui.fill("visit-create", {
    rubricId: rubric.value,
    employeeId: fixture.teacher.id,
    scheduledAt: fixture.date + "T12:00",
    note: "UI visit",
  });
  ui.submit("visit-create");
  await ui.saved();
  const vb = [...ui.host().querySelectorAll('[data-wf-action="visit-open"]')].find((b) =>
    b.closest("article").textContent.includes("UI rubric"),
  );
  assert(vb);
  vb.click();
  await until(() => ui.form("visit-decision"), "Visit rating UI");
  ui.fill("visit-decision", {
    "score-0": 4,
    "comment-0": "UI evidence",
    recommendations: "UI final recommendations",
  });
  ui.submit("visit-decision", "complete");
  await ui.saved();
  assert(ui.host().textContent.includes("مكتمل"));
  checks++;
  await ui.close();
  ui = await load("teacher", fixture.teacher.username);
  await ui.nav("view-supervision");
  assert(ui.host().textContent.includes("UI rubric"));
  checks++;
  await ui.nav("view-leave-requests", "leave-create");
  const future = new Date(fixture.date + "T12:00:00Z");
  future.setUTCDate(future.getUTCDate() + 4);
  const leaveDate = future.toISOString().slice(0, 10);
  ui.fill("leave-create", {
    leaveType: "personal",
    startDate: leaveDate,
    endDate: leaveDate,
    reason: "UI leave",
  });
  ui.submit("leave-create");
  await ui.saved();
  assert(ui.host().textContent.includes("UI leave"));
  checks++;
  await ui.close();
  ui = await load("principal", "principal");
  await ui.nav("view-approvals");
  const leaveForm = [...ui.host().querySelectorAll('[data-wf-form="leave-decision"]')].find((f) =>
    f.closest("article").textContent.includes("UI leave"),
  );
  assert(leaveForm);
  leaveForm.elements.note.value = "UI decision";
  leaveForm.dispatchEvent(
    new ui.w.SubmitEvent("submit", {
      bubbles: true,
      cancelable: true,
      submitter: leaveForm.querySelector('[value="approved"]'),
    }),
  );
  await ui.saved();
  await ui.nav("view-cover-classes", "cover-create");
  assert(ui.form("cover-create").elements.leaveId.options.length > 1);
  checks++;
  await ui.close();
  ui = await load("parent", fixture.parent.username);
  const select = ui.w.document.querySelector("[data-sql-child]");
  select.value = JSON.parse(
    fs.readFileSync(path.join(awnReportRoot, "artifacts/timetable-api-context.json"), "utf8"),
  ).student.id;
  select.dispatchEvent(new ui.w.Event("change", { bubbles: true }));
  await until(
    () => !ui.w.document.querySelector("[data-sql-panel]:not([hidden])").hasAttribute("aria-busy"),
    "Choose child",
  );
  await ui.nav("view-attendance", "history");
  assert(ui.host().textContent.includes("UI justified absence"));
  checks++;
  await ui.close();
  ui = await load("admin", "awn.admin");
  ui.w.document.querySelector('[data-view="workflows"]').click();
  await until(() => ui.w.document.querySelector("[data-workflow-school]"), "Admin operations school");
  const sel = ui.w.document.querySelector("[data-workflow-school]");
  sel.value = fixture.school;
  sel.dispatchEvent(new ui.w.Event("change", { bubbles: true }));
  await until(() => ui.form("attendance-filter"), "Admin register workspace");
  async function section(kind, formKind) {
    const select = ui.w.document.querySelector("[data-workflow-kind]");
    select.value = kind;
    select.dispatchEvent(new ui.w.Event("change", { bubbles: true }));
    await until(() => (formKind ? ui.form(formKind) : ui.host().querySelector("[data-wf-action]")) && !ui.host().hasAttribute("aria-busy"), "Admin " + kind);
  }
  await section("balances", null);
  [...ui.host().querySelectorAll('[data-wf-action="balance-add"]')].find((b) => b.dataset.wfId === fixture.teacher.id).click();
  await until(() => ui.form("balance-save") && !ui.host().hasAttribute("aria-busy"), "Balance form");
  const nextYear = String(Number(fixture.date.slice(0, 4)) + 1);
  ui.fill("balance-save", {
    leaveType: "personal",
    periodStart: nextYear + "-01-01",
    periodEnd: nextYear + "-12-31",
    entitledDays: 3.5,
    note: "UI configure balance",
  });
  ui.submit("balance-save");
  await ui.saved();
  assert(ui.host().textContent.includes("3.5"));
  checks++;
  await section("scopes", "scope-create");
  const supervisorOption = [...ui.form("scope-create").elements.supervisorId.options].find(
    (o) => o.textContent === "supervisor",
  );
  assert(supervisorOption);
  ui.fill("scope-create", {
    supervisorId: supervisorOption.value,
    employeeId: fixture.second.id,
    note: "UI supervision assignment",
  });
  ui.submit("scope-create");
  await ui.saved();
  const scopes = (
    await (await request("/api/workflows/supervision-scopes?schoolId=" + fixture.school)).json()
  ).data.records;
  const assigned = scopes.find((r) => r.employeeId === fixture.second.id && r.status === "active");
  assert(assigned);
  const revoke = ui.host().querySelector('[data-wf-form="scope-revoke"][data-wf-id="' + assigned.id + '"]');
  assert(revoke);
  revoke.elements.note.value = "UI revoke scope";
  revoke.dispatchEvent(
    new ui.w.SubmitEvent("submit", {
      bubbles: true,
      cancelable: true,
      submitter: revoke.querySelector("button"),
    }),
  );
  await ui.saved();
  await section("staff", "staff-date");
  ui.fill("staff-date", { date: fixture.date });
  ui.submit("staff-date");
  await until(
    () =>
      ui.host()?.querySelector('[data-wf-id="' + fixture.teacher.id + '"]') &&
      !ui.host().hasAttribute("aria-busy"),
    "Staff date",
  );
  ui.host()
    .querySelector('[data-wf-id="' + fixture.teacher.id + '"]')
    .click();
  await until(() => ui.form("staff-save"), "Edit staff");
  ui.fill("staff-save", { status: "late", note: "UI staff correction" });
  ui.submit("staff-save");
  await ui.saved();
  await section("access", "access-search");
  ui.fill("access-search", { search: fixture.second.username });
  ui.submit("access-search");
  await until(
    () =>
      ui.host()?.querySelector('[data-wf-action="access-open"]') &&
      ui.host().querySelectorAll('[data-wf-action="access-open"]').length === 1,
    "Find account for grants",
  );
  const open = ui.host().querySelector('[data-wf-action="access-open"]'),
    userId = open.dataset.wfId;
  open.click();
  await until(() => ui.form("access-grant"), "Role grant form");
  ui.fill("access-grant", { role: "parent", note: "UI assign second role" });
  ui.submit("access-grant");
  await ui.saved();
  ui.fill("access-basics", {
    name: "UI multi-role staff",
    username: fixture.second.username,
    note: "UI edit basic profile",
  });
  ui.submit("access-basics");
  await ui.saved();
  const grants = (await (await request("/api/admin/access/" + userId + "?schoolId=" + fixture.school)).json())
    .data.records;
  const parentGrant = grants.find((r) => r.role === "parent" && r.status === "active");
  assert(parentGrant);
  const form = ui.host().querySelector('[data-wf-form="access-revoke"][data-wf-id="' + parentGrant.id + '"]');
  assert(form);
  form.elements.note.value = "UI revoke additional role";
  form.dispatchEvent(
    new ui.w.SubmitEvent("submit", {
      bubbles: true,
      cancelable: true,
      submitter: form.querySelector("button"),
    }),
  );
  await ui.saved();
  await ui.close();
  fs.writeFileSync(
    path.join(awnReportRoot, "artifacts/operations-ui-qa-result.json"),
    JSON.stringify(
      { verifiedAt: new Date().toISOString(), database: context.Database, checks, result: "PASS" },
      null,
      2,
    ),
  );
  console.log("PASS " + checks + " school workflow UI checks.");
})().catch((e) => {
  console.error(e.stack);
  process.exitCode = 1;
});
