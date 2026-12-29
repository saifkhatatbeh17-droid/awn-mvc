// The leave register puts requests that need a decision first, wherever they fall in the history, and shows the balance
// an approval draws from.
// Runs on a temporary clean install as a member of awn_backend (--privileged: developer identity).
"use strict";
const crypto = require("node:crypto");
const { start } = require("./harness.cjs");

const privileged = process.argv.includes("--privileged");
let passed = 0;
const failed = [];
function check(label, condition, detail = "") {
  if (condition) { passed++; return; }
  failed.push(label);
  console.log(`FAIL ${label}${detail === "" ? "" : " :: " + String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 400)}`);
}
const password = () => "Madrasa" + crypto.randomBytes(8).toString("hex") + "7k", uuid = () => crypto.randomUUID();

(async () => {
  const app = await start({ impersonate: !privileged, port: 5090 });
  try {
    async function must(who, label, route, method = "GET", body) {
      const response = await who.request(route, method, body);
      if (![200, 201].includes(response.status)) throw new Error(`Setup step "${label}": ${response.status} ${response.text.slice(0, 300)}`);
      return response;
    }
    const admin = app.client("admin");
    if ((await admin.login("qa.owner", app.temporaryPassword)).status !== 200) throw new Error("admin login");
    await must(admin, "admin password", "/api/auth/password", "POST", { currentPassword: app.temporaryPassword, newPassword: password() });
    const org = (await must(admin, "organisation", "/api/tenancy/organizations", "POST", { code: "EX", name: "مؤسسة", countryCode: "JO", status: "active" })).id;
    const school = (await must(admin, "school", "/api/tenancy/schools", "POST", { organizationId: org, code: "E", name: "مدرسة", timeZoneId: "Asia/Amman", defaultCulture: "ar-JO", status: "active" })).id;
    const people = {};
    for (const [key, role, kind] of [["principal", "principal", "employees"], ["teacher", "teacher", "employees"]]) {
      const username = "qa." + key, account = (await must(admin, "account " + key, "/api/admin/users", "POST", { name: "فحص " + key, username, role, scope: "school:" + school })).data;
      const person = { user: account.user.id, client: app.client(key) };
      if ((await person.client.login(username, account.temporaryPassword)).status !== 200) throw new Error("login " + key);
      await must(person.client, "password " + key, "/api/auth/password", "POST", { currentPassword: account.temporaryPassword, newPassword: password() });
      const found = (await must(admin, "candidate", `/api/people/${school}/${kind}/accounts?search=${username}`)).data.records.find((r) => r.username === username);
      person.id = (await must(admin, "profile " + key, `/api/people/${school}/${kind}`, "POST", { givenName: "فحص", familyName: key, accountId: found.id, personRevision: found.personRevision, number: key.toUpperCase(), status: "active", ...(kind === "employees" ? { hireDate: "2025-09-01" } : {}) })).id;
      people[key] = person;
    }
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Amman" }).format(new Date());
    const day = (offset) => new Date(Date.parse(today) + offset * 864e5).toISOString().slice(0, 10);
    const L = "/api/workflows/leaves", q = "?schoolId=" + school, teacher = people.teacher.client, principal = people.principal.client;
    const ask = async (who, from, to, leaveType = "annual") => (await must(who, "request", L, "POST", { leaveType, startDate: day(from), endDate: day(to), startTime: null, endTime: null, reason: "فحص", fileId: null })).data.id;
    const list = async (who = admin, more = "") => (await must(who, "list", L + (who === admin ? q : "?x=1") + more)).data;
    const decide = async (who, id, action, daysUsed = null) => who.request(`${L}/${id}/decision${who === admin ? q : ""}`, "POST", { action, revision: (await list(who)).records.find((r) => r.id === id).revision, note: "فحص", daysUsed });

    const oldest = await ask(principal, 20, 21), past = await ask(teacher, -10, -9), later = await ask(teacher, 5, 6), now = await ask(teacher, 0, 1), open = await ask(teacher, 40, 41);
    await must(admin, "balance", "/api/workflows/leave-balances" + q, "POST", { employeeId: people.principal.id, leaveType: "annual", periodStart: day(-100), periodEnd: day(200), entitledDays: 10, note: "فحص", revision: null });
    for (const id of [past, later, now]) check("a request without a balance is approved without days", (await decide(admin, id, "approved")).status === 200);

    let data = await list();
    check("what waits for the administration is first, then the principal's, then current by date, then the past", data.records.map((r) => r.id).join() === [oldest, open, now, later, past].join() && data.records.map((r) => r.phase).join() === "waiting,principal,current,current,past", data.records.map((r) => r.phase));
    check("the school's day comes with the list", data.today === today, data.today);
    check("the balance is shown where one exists", data.records[0].balanceDays === 10 && data.records[1].balanceDays === null, data.records.map((r) => r.balanceDays));
    check("paging keeps the same order", (await list(admin, "&offset=2&limit=2")).records.map((r) => r.id).join() === [now, later].join());
    check("a person's own history stays newest first", (await list(teacher)).records.map((r) => r.id).join() === [open, now, later, past].join());
    check("the principal sees only staff requests, waiting ones first", (await list(principal)).records[0].id === open && !(await list(principal)).records.some((r) => r.id === oldest));

    check("a balance needs its days", (await decide(admin, oldest, "approved")).status === 400);
    check("approval takes the days", (await decide(admin, oldest, "approved", 2)).status === 200);
    data = await list();
    check("a decided request leaves the waiting group and carries its note", data.records[0].id === open && data.records.find((r) => r.id === oldest).phase === "current" && data.records.find((r) => r.id === oldest).decisionNote === "فحص");
    const next = await ask(principal, 30, 31);
    check("the next request shows what is left", (await list()).records.find((r) => r.id === next).balanceDays === 8);
    check("cancelling gives the days back", (await decide(admin, oldest, "cancelled")).status === 200 && (await list()).records.find((r) => r.id === next).balanceDays === 10);

    const B = "/api/workflows/leave-balances", balances = async (who, more) => (await must(who, "balances", B + (who === admin ? q : "?x=1") + more)).data;
    await must(admin, "past balance", B + q, "POST", { employeeId: people.teacher.id, leaveType: "sick", periodStart: day(-400), periodEnd: day(-101), entitledDays: 5, note: "فحص", revision: null });
    const current = await balances(admin, "&current=true"), old = await balances(admin, "&current=false");
    check("current balances leave out finished periods", current.total === 1 && current.records[0].employeeId === people.principal.id && current.canManage && current.today === today, current);
    check("finished periods are listed apart", old.total === 1 && old.records[0].employeeId === people.teacher.id, old);
    check("without the filter both are listed", (await balances(admin, "")).total === 2);
    check("a teacher still sees only their own", (await balances(teacher, "")).total === 1 && (await balances(teacher, "&current=true")).total === 0);
    const row = current.records[0], edit = { employeeId: row.employeeId, leaveType: row.leaveType, periodStart: row.periodStart, periodEnd: row.periodEnd, entitledDays: 12, note: "فحص", revision: row.revision };
    check("the filtered row can be edited", (await admin.request(`${B}/${row.id}${q}`, "PUT", edit)).status === 200 && (await balances(admin, "&current=true")).records[0].entitledDays === 12);
    check("a stale edit is refused", (await admin.request(`${B}/${row.id}${q}`, "PUT", edit)).status === 409);
  } catch (error) {
    failed.push("crash");
    console.error(error);
    console.error(app.log().slice(-3000));
  } finally {
    await app.stop();
  }
  console.log(`\n${failed.length ? "FAIL" : "PASS"} leave register (${privileged ? "developer identity" : "awn_backend"}): ${passed} passed, ${failed.length} failed${failed.length ? ": " + failed.join(", ") : ""}`);
  process.exitCode = failed.length ? 1 : 0;
})().catch((error) => { console.error(error); process.exitCode = 1; });
