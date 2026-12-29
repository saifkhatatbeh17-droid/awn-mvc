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

    // Next year's balances: a summary first, then exactly what it showed.
    const year = Number(today.slice(0, 4)), whole = { periodStart: `${year}-01-01`, periodEnd: `${year}-12-31` }, coming = { periodStart: `${year + 1}-01-01`, periodEnd: `${year + 1}-12-31` };
    const add = (employeeId, leaveType, entitledDays) => must(admin, "yearly balance", B + q, "POST", { employeeId, leaveType, ...whole, entitledDays, note: "فحص", revision: null });
    await add(people.principal.id, "sick", 14); await add(people.teacher.id, "annual", 7.5);
    check("this year's days are used", (await decide(admin, await ask(principal, 0, 0, "sick"), "approved", 1)).status === 200);
    const R = B + "/renewal" + q, plan = async () => (await must(admin, "renewal", R)).data, renew = (group) => admin.request(R, "POST", { periodStart: group.periodStart, periodEnd: group.periodEnd, revision: group.revision });
    const first = await plan(), group = first.groups[0];
    check("the summary repeats each yearly balance for the year after it", first.groups.length === 1 && group.periodStart === coming.periodStart && group.periodEnd === coming.periodEnd && group.records.map((r) => r.leaveType + r.entitledDays).sort().join() === "annual7.5,sick14", first);
    check("a period that is not a year is left out and named", first.skipped.length === 2 && first.skipped.every((r) => r.reason === "period" && r.employeeName), first.skipped);
    check("the summary saves nothing", (await balances(admin, "")).total === 4);
    check("only who manages balances may prepare them", (await teacher.request(B + "/renewal")).status === 403 && (await teacher.request(B + "/renewal", "POST", { ...coming, revision: group.revision })).status === 403);
    const annual = (await balances(admin, "&current=true")).records.find((r) => r.employeeId === people.teacher.id && r.leaveType === "annual");
    await must(admin, "change after the summary", `${B}/${annual.id}${q}`, "PUT", { employeeId: annual.employeeId, leaveType: "annual", ...whole, entitledDays: 9, note: "فحص", revision: annual.revision });
    check("a summary that is out of date is refused", (await renew(group)).status === 409 && (await balances(admin, "")).total === 4);
    const fresh = (await plan()).groups[0], both = (await Promise.all([renew(fresh), renew(fresh)])).map((r) => r.status);
    check("approving twice adds the balances once", both.filter((x) => x === 201).length === 1 && (await balances(admin, "")).total === 6, both);
    const added = (await balances(admin, "")).records.filter((r) => r.periodStart === coming.periodStart);
    check("the days are repeated in full, with nothing carried or used", added.map((r) => `${r.leaveType}${r.entitledDays}-${r.usedDays}`).sort().join() === "annual9-0,sick14-0", added);
    check("this year's balances are untouched", (await balances(admin, "")).records.some((r) => r.leaveType === "sick" && r.periodStart === whole.periodStart && r.entitledDays === 14 && r.usedDays === 1));
    const after = await plan();
    check("nothing is left to prepare", after.groups.length === 0 && after.ready === 2, after);
    // In January the balances have already ended: the plan is then for the year that has begun.
    await must(admin, "last year's balance", B + q, "POST", { employeeId: people.teacher.id, leaveType: "personal", periodStart: `${year - 1}-01-01`, periodEnd: `${year - 1}-12-31`, entitledDays: 3, note: "فحص", revision: null });
    const late = (await plan()).groups;
    check("a year that has ended is still prepared for this one", late.length === 1 && late[0].periodStart === whole.periodStart && late[0].periodEnd === whole.periodEnd && late[0].records.length === 1, late);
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
