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
const fixture = JSON.parse(
  fs.readFileSync(path.join(awnReportRoot, "artifacts/role-boundaries-context.json"), "utf8"),
);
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
  const me = (await (await request("/api/auth/me")).json()).data.user;
  if (me.role !== role) {
    const contexts = (await (await request("/api/auth/contexts")).json()).data;
    const grant = contexts.records.find((r) => r.role === role);
    assert(grant, "Expected role context");
    assert.equal((await send("/api/auth/contexts", { grantId: grant.grantId })).status, 200);
  }
  let navigating = false;
  const errors = [],
    vc = new VirtualConsole();
  vc.on("jsdomError", (e) => {
    if (!(navigating && /Not implemented: navigation/.test(e.message))) errors.push(e.message);
  });
  vc.on("error", (...args) => errors.push(args.join(" ")));
  const portalPath = [
    "school_admin",
    "hr_officer",
    "admissions_officer",
    "finance_officer",
    "payroll_officer",
    "receptionist",
    "service_staff",
    "clinic_staff",
    "transport_officer",
  ].includes(role)
    ? "/operations-dashboard.html"
    : "/" + role + "-dashboard.html";
  let html = await (await request(portalPath)).text();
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
    url: base + portalPath,
    runScripts: "dangerously",
    pretendToBeVisual: true,
    virtualConsole: vc,
    beforeParse(w) {
      w.Headers = Headers;
      w.crypto.randomUUID ||= require("node:crypto").randomUUID;
      w.fetch = request;
      w.confirm = () => true;
      // JSDOM has no native dialog lifecycle. Keep the real AwnUI event handlers
      // and buttons; the test's existing confirm policy chooses accept/cancel.
      w.HTMLDialogElement.prototype.showModal = function () {
        if (this.open) throw new w.DOMException("Dialog already open", "InvalidStateError");
        this.open = true;
        if (this.classList.contains("awn-confirm-dialog")) {
          const modal = this;
          queueMicrotask(() => {
            if (!modal.open) return;
            const accepted = w.confirm(modal.textContent);
            modal.querySelector(accepted ? 'button[type="submit"]' : 'button[type="button"]').click();
          });
        }
      };
      w.HTMLDialogElement.prototype.close = function (value = "") {
        if (!this.open) return;
        this.returnValue = value;
        this.open = false;
        this.dispatchEvent(new w.Event("close"));
      };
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
    path.join(
      web,
      "js/features/" +
        (["admin"].includes(role)
          ? "admin-dashboard.js"
          : ["principal", "supervisor", "teacher", "student", "parent"].includes(role)
            ? "sql-role-dashboard.js"
            : "operations-workspace.js"),
    ),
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
  return {
    w,
    dom,
    host,
    form,
    nav,
    fill,
    submit,
    saved,
    close,
    allowNavigation() {
      navigating = true;
    },
  };
}

if (require.main === module)
  (async () => {
    for (const [role, record] of Object.entries(fixture.users)) {
      const ui = await load(role, record.username),
        w = ui.w;
      await until(
        () => !w.document.querySelector("[data-ops-status]").textContent,
        "Workspace initialized " + role,
      );
      assert.equal(w.document.querySelector("[data-ops-title]").textContent, "بوابة الإدارة والتشغيل");
      checks++;
      assert(
        w.document
          .querySelector("[data-ops-active-role]")
          .textContent.includes(w.AwnRoles.definitions[role].label),
      );
      checks++;
      assert(w.document.querySelector(".brand-lockup") && w.document.querySelector(".awn-header__profile"));
      checks++;
      assert(w.document.querySelector('[data-ops-group="personal"]'));
      checks++;
      const modules = [...w.document.querySelectorAll("[data-ops-navigation] [data-view]")].map(
        (b) => b.dataset.view,
      );
      const open = async (id, test) => {
        w.document.querySelector(`[data-ops-navigation] [data-view="${id}"]`).click();
        await until(test, "Open " + role + " " + id);
      };
      if (role === "hr_officer") {
        assert(modules.includes("employees") && !modules.includes("students"));
        checks++;
        await open("employees", () => w.document.querySelector("[data-people-form]"));
        assert(!w.document.querySelector('[data-people-kind="students"]'));
        checks++;
        const f = w.document.querySelector("[data-people-form]");
        for (const [k, v] of Object.entries({
          givenName: "UI Role",
          familyName: "Employee",
          number: "UI-R-" + Date.now(),
          status: "active",
        })) {
          f.elements[k].value = v;
          f.elements[k].dispatchEvent(new w.Event("input", { bubbles: true }));
        }
        f.dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
        await until(
          () =>
            w.document.querySelector("[data-people-message]")?.textContent ===
            "تم حفظ الملف في قاعدة البيانات.",
          "HR profile save",
        );
        await open("own-leaves", () => ui.form("leave-create") && !ui.host().hasAttribute("aria-busy"));
        assert(!ui.host().querySelector('button[value="approved"]'));
        checks++;
        await open("balances", () => ui.host().querySelector(".lb-workspace") && !ui.host().hasAttribute("aria-busy"));
        await open("staff", () => ui.form("staff-date") && !ui.host().hasAttribute("aria-busy"));
        await open("employees", () => w.document.querySelector("[data-people-form]"));
        const draft = w.document.querySelector('[data-people-form] [name="givenName"]');
        draft.value = "Unsaved department draft";
        draft.dispatchEvent(new w.Event("input", { bubbles: true }));
        await until(() => w.document.querySelector('[aria-label="الدور والمدرسة"]'), "Department selector");
        const select = w.document.querySelector('[aria-label="الدور والمدرسة"]');
        const contexts = (await (await request("/api/auth/contexts")).json()).data;
        const finance = contexts.records.find((r) => r.role === "finance_officer");
        assert(finance);
        checks++;
        w.confirm = () => false;
        select.value = finance.grantId;
        select.dispatchEvent(new w.Event("change", { bubbles: true }));
        assert.equal(select.value, contexts.currentGrantId);
        checks++;
        assert.equal((await (await request("/api/auth/me")).json()).data.user.role, "hr_officer");
        checks++;
        const originalFetch = w.fetch;
        w.confirm = () => true;
        w.fetch = (url, options) =>
          options?.method === "POST" && String(url).includes("/api/auth/contexts")
            ? Promise.reject(new Error("QA context switch unavailable"))
            : originalFetch(url, options);
        select.value = finance.grantId;
        select.dispatchEvent(new w.Event("change", { bubbles: true }));
        await until(
          () => select.parentElement.querySelector('[role="status"]').textContent === "تعذر الاتصال بالخادم",
          "Switch failure displayed",
        );
        assert.equal(draft.value, "Unsaved department draft");
        checks++;
        assert(!w.document.querySelector("main").hasAttribute("inert"));
        checks++;
        w.confirm = () => false;
        assert.equal(w.AwnSession.canLeave(), false);
        checks++;
        w.fetch = originalFetch;
        w.confirm = () => true;
        ui.allowNavigation();
        select.value = finance.grantId;
        select.dispatchEvent(new w.Event("change", { bubbles: true }));
        await until(() => w.AwnSession.current().role === "finance_officer", "Successful department switch");
        assert.equal((await request(`/api/people/${fixture.school}/employees`)).status, 403);
        checks++;
        const workspace = (await (await request("/api/workspace")).json()).data;
        assert(!workspace.modules.some((m) => m.id === "employees"));
        checks++;
        const unload = new w.Event("beforeunload", { cancelable: true });
        w.dispatchEvent(unload);
        assert.equal(unload.defaultPrevented, false);
        checks++;
      } else if (role === "admissions_officer") {
        assert(modules.includes("enrollments") && !modules.includes("employees"));
        checks++;
        await open("students", () => w.document.querySelector("[data-people-form]"));
        assert(!w.document.querySelector('[data-people-kind="employees"]'));
        checks++;
        await open("enrollments", () => w.document.querySelector("[data-enrollment-search]"));
        await open("family", () => w.document.querySelector("[data-links-form]"));
        assert(w.document.querySelector('[data-links-kind="teaching"]').hidden);
        checks++;
      } else if (role === "school_admin") {
        assert(modules.includes("academic") && !modules.includes("employees"));
        checks++;
        await open("academic", () => w.document.querySelector("[data-academic-form]"));
        await open("teaching", () => w.document.querySelector("[data-links-form]"));
        assert(w.document.querySelector('[data-links-kind="guardians"]').hidden);
        checks++;
        await open("timetable", () => w.document.querySelector("[data-timetable-form]"));
        await open("scopes", () => ui.form("scope-create") && !ui.host().hasAttribute("aria-busy"));
      } else if (role === "finance_officer") {
        assert(modules.includes("finance") && !modules.includes("employees"));
        checks++;
        await open("finance", () => w.document.querySelector("[data-fin-content]"));
        const fin = w.document.querySelector("[data-fin-host]");
        assert(fin.textContent.includes("الحسابات المالية للطلاب"));
        checks++;
        fin.querySelector('[data-fin-view="items"]').click();
        await until(() => fin.querySelector('[data-fin-form="item"]'), "Fee item form");
        const f = fin.querySelector('[data-fin-form="item"]');
        for (const [key, value] of Object.entries({ code: "UI-FIN-" + Date.now(), name: "UI tuition" })) {
          f.elements[key].value = value;
          f.elements[key].dispatchEvent(new w.Event("input", { bubbles: true }));
        }
        w.confirm = () => false;
        w.document.querySelector('[data-view="overview"]').click();
        assert(!fin.closest("[data-panel]").hidden);
        checks++;
        w.confirm = () => true;
        f.dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
        await until(
          () => fin.querySelector("[data-fin-message]")?.textContent.includes("تم حفظ العملية"),
          "Fee item saved",
        );
        assert(fin.textContent.includes("UI tuition"));
        checks++;
        fin.querySelector('[data-fin-view="accounts"]').click();
        await until(() => fin.querySelector('[data-fin-form="account"]'), "Open student account form");
        const af = fin.querySelector('[data-fin-form="account"]');
        af.dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
        await until(() => fin.querySelector("[data-fin-statement]"), "Student account created");
        fin.querySelector("[data-fin-new-charge]").click();
        const cf = fin.querySelector('[data-fin-form="charge"]');
        for (const [key, value] of Object.entries({ amount: "200", lineAmount: "200" })) {
          cf.elements[key].value = value;
          cf.elements[key].dispatchEvent(new w.Event("input", { bubbles: true }));
        }
        cf.dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
        await until(() => fin.querySelector("[data-fin-pay]"), "Charge and installment saved");
        fin.querySelector("[data-fin-pay]").click();
        const pf = fin.querySelector('[data-fin-form="payment"]');
        pf.elements.amount.value = "100";
        pf.elements.amount.dispatchEvent(new w.Event("input", { bubbles: true }));
        const original = w.fetch;
        w.fetch = (url, o) =>
          o?.method === "POST" && String(url).includes("/payments")
            ? Promise.reject(new Error("QA offline"))
            : original(url, o);
        pf.dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
        await until(
          () => fin.querySelector("[data-fin-message]")?.getAttribute("role") === "alert",
          "Payment failure visible",
        );
        const requestId = pf.dataset.requestId;
        assert(requestId);
        checks++;
        assert.equal(pf.elements.amount.value, "100");
        checks++;
        w.fetch = original;
        pf.dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
        await until(() => fin.querySelector('a[href^="/finance/receipts/"]'), "Payment receipt issued");
        const receipt = await request(
          fin.querySelector('a[href^="/finance/receipts/"]').getAttribute("href"),
        );
        assert.equal(receipt.status, 200);
        checks++;
        assert((await receipt.text()).includes("إيصال استلام"));
        checks++;
        assert(!fin.querySelector('[data-fin-form="payment"]'));
        checks++;
        fin.querySelector('[data-fin-request="discount"]').click();
        const df = fin.querySelector('[data-fin-form="approval"]');
        df.elements.amount.value = "10";
        df.elements.reason.value = "QA UI principal approval";
        df.dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
        await until(
          () => fin.querySelector("[data-fin-message]")?.textContent.includes("بانتظار اعتماد موظف مالية آخر"),
          "Financial request prepared in UI",
        );
      } else {
        assert.deepEqual(
          modules.sort(),
          ["overview", "own-attendance", "own-leaves", "own-balances", "own-payslips", "profile", ...(role === "payroll_officer" ? ["contracts", "payroll"] : role === "receptionist" ? ["admissions", "appointments", "circulars", "visitors"] : role === "clinic_staff" ? ["circulars", "clinic"] : role === "transport_officer" ? ["circulars", "transport"] : [])].sort(),
        );
        checks++;
        if (role === "service_staff") assert(w.document.querySelector(".ops-pending"));
        checks++;
        await open(
          "profile",
          () => !w.document.querySelector("[data-ops-profile]").textContent.includes("جارٍ"),
        );
      }
      await ui.close();
    }
    const managerUi = await load("principal", "principal");
    managerUi.w.document.querySelector('[data-path="view-finance"]').click();
    await until(
      () => managerUi.w.document.querySelector('[data-fin-form="decision"]'),
      "Principal finance approval form",
    );
    const decisionForm = managerUi.w.document.querySelector('[data-fin-form="decision"]');
    decisionForm.elements.decision.value = "approved";
    decisionForm.elements.note.value = "QA independent UI decision";
    decisionForm.dispatchEvent(new managerUi.w.Event("submit", { bubbles: true, cancelable: true }));
    await until(
      () => managerUi.w.document.querySelector("[data-fin-message]")?.textContent.includes("تم حفظ العملية"),
      "Principal financial decision saved",
    );
    assert(!managerUi.w.document.querySelector('[data-fin-form="decision"]'));
    checks++;
    assert(!managerUi.w.document.querySelector("[data-fin-new-charge]"));
    checks++;
    await managerUi.close();
    const ownerUi = await load("platform_owner", "role.qa.platformowner");
    await until(
      () => !ownerUi.w.document.querySelector("[data-ops-status]").textContent,
      "Platform owner workspace initialized",
    );
    assert(ownerUi.w.document.querySelector('[data-view="tenancy"]'));
    checks++;
    assert(!ownerUi.w.document.querySelector('[data-view="users"]'));
    checks++;
    await ownerUi.close();
    const ui = await load("admin", "awn.admin");
    assert.equal(
      ui.w.document.querySelector("[data-quality-missing]").textContent,
      "0",
      "Global technical identities are valid without a school",
    );
    checks++;
    const rootNav = [...ui.w.document.querySelectorAll("[data-view]")]
      .filter((n) => !n.hidden)
      .map((n) => n.dataset.view);
    assert(!rootNav.includes("people") && !rootNav.includes("enrollments") && !rootNav.includes("timetable"));
    checks++;
    assert([...ui.w.document.querySelectorAll('[name="role"] option')].some((n) => n.value === "hr_officer"));
    checks++;
    await ui.close();
    fs.writeFileSync(
      path.join(awnReportRoot, "artifacts/role-boundaries-ui-result.json"),
      JSON.stringify({ verifiedAt: new Date().toISOString(), checks, result: "PASS" }, null, 2),
    );
    console.log("PASS " + checks + " role workspace UI checks.");
  })().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });

module.exports = { load, until, request };
