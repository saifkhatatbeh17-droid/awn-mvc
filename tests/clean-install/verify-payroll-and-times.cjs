// Found walking the school cycle: a payroll run was calculated for 0 employees and offered for approval with no
// word that the staff had no salary items (and no screen could add them); and times were shown in UTC or the
// device's zone, so one application read 09:11 in the list and 12:11 in its file.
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
  console.log(`FAIL ${label}${detail === "" ? "" : " :: " + String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 300)}`);
}
const password = () => "Madrasa" + crypto.randomBytes(8).toString("hex") + "7k";
const zoned = (iso, zone) => new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
  .format(new Date(iso)).replace(/-/g, "/").replace(", ", " ");

(async () => {
  const app = await start({ impersonate: !privileged, port: 5087 });
  try {
    async function must(who, label, route, method = "GET", body) {
      const response = await who.request(route, method, body);
      if (![200, 201].includes(response.status)) throw new Error(`Setup step "${label}": ${response.status} ${response.text.slice(0, 300)}`);
      return response;
    }
    const json = (r) => JSON.parse(r.text);
    const admin = app.client("admin");
    if ((await admin.login("qa.owner", app.temporaryPassword)).status !== 200) throw new Error("admin login");
    if (!privileged) check("limited identity is really in use", app.impersonated());
    await must(admin, "admin password", "/api/auth/password", "POST", { currentPassword: app.temporaryPassword, newPassword: password() });
    const org = (await must(admin, "organisation", "/api/tenancy/organizations", "POST", { code: "PT", name: "مؤسسة الرواتب", countryCode: "JO", status: "active" })).id;
    // A school east of Amman makes a zone mistake visible: Asia/Dubai is UTC+4 all year.
    const zone = "Asia/Dubai";
    const school = (await must(admin, "school", "/api/tenancy/schools", "POST", { organizationId: org, code: "P", name: "مدرسة الرواتب", timeZoneId: zone, defaultCulture: "ar-JO", status: "active" })).id;
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(new Date());
    const day = (offset) => new Date(Date.parse(today) + offset * 864e5).toISOString().slice(0, 10);

    const staff = {};
    for (const key of ["lina", "omar"]) {
      const username = "qa." + key;
      const account = (await must(admin, "account " + key, "/api/admin/users", "POST", { name: "موظف " + key, username, role: "teacher", scope: "school:" + school })).data;
      const client = app.client(key);
      await client.login(username, account.temporaryPassword, { retry: false });
      await must(client, "password " + key, "/api/auth/password", "POST", { currentPassword: account.temporaryPassword, newPassword: password() });
      const found = (await must(admin, "candidate", `/api/people/${school}/employees/accounts?search=${username}`)).data.records.find((r) => r.username === username);
      const id = (await must(admin, "profile " + key, `/api/people/${school}/employees`, "POST", {
        givenName: key === "lina" ? "لينا" : "عمر", familyName: "الموظف", accountId: found.id, personRevision: found.personRevision, number: key.toUpperCase(), status: "active", hireDate: "2025-09-01" })).id;
      staff[key] = { id, client };
    }

    // ---- Payroll: a run that would pay no one is refused, naming who lacks salary items.
    const pay = `/api/payroll/${school}`;
    const run = (await must(admin, "run", pay + "/runs", "POST", { periodStart: day(-10), periodEnd: day(-1), runNo: 1, currencyCode: "JOD" })).id;
    let r = await admin.request(`${pay}/runs/${run}/calculate`, "POST", {});
    check("a run with no salaried employee is not calculated", r.status === 409 && r.text.includes("لينا الموظف") && r.text.includes("عمر الموظف"), r.status + " " + r.text.slice(0, 300));
    let detail = json(await must(admin, "run", `${pay}/runs/${run}`)).data;
    check("the refused run stays a draft", detail.run.status === "draft", detail.run.status);
    check("the run file lists who it would leave out", detail.excluded.length === 2 && detail.excluded.every((e) => e.hasContract === false), detail.excluded);
    r = await admin.request(`${pay}/runs/${run}/decision`, "POST", { action: "submit", note: "x" });
    check("an empty run cannot be submitted", r.status === 409, r.status);

    let employees = json(await must(admin, "employees", pay + "/employees")).data.records;
    check("payroll lists the active staff to choose from", employees.length === 2 && employees.every((e) => e.hasContract === false && e.currentItems === 0), employees);
    r = await staff.omar.client.request(pay + "/employees");
    check("a teacher cannot read the payroll staff list", r.status === 403, r.status);

    const basic = json(await must(admin, "components", pay + "/components")).data.records.find((c) => c.code === "basic").id;
    await must(admin, "contract", pay + "/contracts", "POST", { employeeId: staff.lina.id, contractNumber: "C-1", contractType: "full_time", startDate: day(-60), endDate: null, status: "active" });
    await must(admin, "salary", `${pay}/employees/${staff.lina.id}/components`, "POST", { employeeId: staff.lina.id, salaryComponentId: basic, effectiveFrom: day(-60), amount: 700, currencyCode: "JOD" });
    employees = json(await must(admin, "employees", pay + "/employees")).data.records;
    const lina = employees.find((e) => e.id === staff.lina.id), omar = employees.find((e) => e.id === staff.omar.id);
    check("the staff list shows the new contract and salary item", lina.hasContract === true && lina.currentItems === 1 && omar.currentItems === 0, employees);

    r = await admin.request(`${pay}/runs/${run}/calculate`, "POST", {});
    const calculated = r.status === 200 ? json(r).data : {};
    check("a run with one salaried employee is calculated", r.status === 200 && calculated.linesCount === 1, r.status + " " + r.text.slice(0, 200));
    check("the calculation names the employee left out", calculated.excluded?.length === 1 && calculated.excluded[0].employeeName === "عمر الموظف" && calculated.excluded[0].hasContract === false, calculated.excluded);
    detail = json(await must(admin, "run", `${pay}/runs/${run}`)).data;
    check("the run file still names the employee left out", detail.excluded.length === 1 && detail.excluded[0].employeeId === staff.omar.id, detail.excluded);
    r = await admin.request(`${pay}/runs/${run}/decision`, "POST", { action: "submit", note: "x" });
    check("a run with employees is submitted", r.status === 200, r.status + " " + r.text.slice(0, 160));
    detail = json(await must(admin, "run", `${pay}/runs/${run}`)).data;
    check("a submitted run no longer reports exclusions", detail.excluded.length === 0, detail.excluded);

    // ---- Times: UTC on the wire, the school's zone in the session and on paper.
    const me = json(await must(staff.lina.client, "me", "/api/auth/me")).data.user;
    check("the session carries the school's time zone", me.timeZone === zone, me);
    const workspace = json(await must(admin, "workspace", "/api/workspace?schoolId=" + school)).data;
    check("an admin's school list carries each school's time zone", workspace.schools.find((s) => s.id === school)?.timeZoneId === zone, workspace.schools);

    const year = (await must(admin, "year", `/api/academic/${school}/years`, "POST", { code: "Y", name: "سنة", startDate: day(-30), endDate: day(300), status: "active" })).id;
    const stage = (await must(admin, "stage", `/api/academic/${school}/stages`, "POST", { code: "S", name: "مرحلة", sortOrder: 1, status: "active" })).id;
    const grade = (await must(admin, "grade", `/api/academic/${school}/grades`, "POST", { code: "G1", name: "الأول", stageId: stage, sortOrder: 1, status: "active" })).id;
    const klass = (await must(admin, "class", `/api/academic/${school}/classes`, "POST", { code: "G1A", name: "الأول (أ)", yearId: year, gradeId: grade, capacity: 30, status: "active" })).id;
    const A = `/api/admissions/${school}`;
    const application = (await must(admin, "application", A + "/applications", "POST", {
      schoolYearId: year, desiredGradeLevelId: grade, applicationNumber: "T-1", initialStatus: "submitted", newApplicant: { givenName: "ريم", familyName: "الوقت", dateOfBirth: "2019-05-04" } })).id;
    const listed = json(await must(admin, "applications", A + "/applications?limit=10")).data.records.find((x) => x.id === application);
    const file = json(await must(admin, "application file", `${A}/applications/${application}`)).data.application;
    check("the application list sends its time as UTC", /Z$/.test(listed.submittedAt), listed.submittedAt);
    check("the list and the file show the same moment", Date.parse(listed.submittedAt) === Date.parse(file.submittedAt), [listed.submittedAt, file.submittedAt]);
    check("the moment is the real submission time", Math.abs(Date.parse(file.submittedAt) - Date.now()) < 5 * 60e3, file.submittedAt);
    check("a calendar date stays a date, not a UTC instant", !/Z$/.test(String(file.dateOfBirth)) && String(file.dateOfBirth).startsWith("2019-05-04"), file.dateOfBirth);

    // The printed receipt states the school's local time.
    await must(admin, "accept", `${A}/applications/${application}/decision`, "POST", { decision: "accepted", reason: "مكتمل" });
    const student = json(await must(admin, "enrol", `${A}/applications/${application}/enroll`, "POST", { studentNumber: "T-1", classId: klass, startDate: today })).data.studentId;
    const F = `/api/finance/${school}`;
    const item = (await must(admin, "fee item", F + "/items", "POST", { requestId: crypto.randomUUID(), code: "TUI", name: "رسوم", description: "فحص" })).id;
    const account = (await must(admin, "fee account", F + "/accounts", "POST", { requestId: crypto.randomUUID(), studentId: student, yearId: year, currency: "JOD" })).id;
    await must(admin, "charge", `${F}/accounts/${account}/charges`, "POST", { requestId: crypto.randomUUID(), feeItemId: item, amount: 100, description: "فحص", installments: [{ dueDate: day(30), amount: 100 }] });
    let statement = json(await must(admin, "statement", `${F}/accounts/${account}`)).data;
    await must(admin, "payment", `${F}/installments/${statement.installments[0].id}/payments`, "POST", { requestId: crypto.randomUUID(), amount: 40, method: "cash", reference: "CASH-77" });
    statement = json(await must(admin, "statement", `${F}/accounts/${account}`)).data;
    const paid = statement.payments.find((p) => p.receiptId);
    check("payments are sent with UTC times", paid && /Z$/.test(paid.settledAt), paid);
    const receipt = await admin.request(`/finance/receipts/${school}/${paid?.receiptId}`);
    const expected = paid ? zoned(paid.settledAt, zone) : "";
    check("the receipt states the school's local time", receipt.status === 200 && receipt.text.includes(expected) && receipt.text.includes("بتوقيت المدرسة"), receipt.status + " expected " + expected + " :: " + (receipt.text.match(/تاريخ الإصدار[\s\S]{0,200}/) || [""])[0]);
    check("the receipt no longer prints UTC", !/\d\d:\d\d UTC/.test(receipt.text));
    // The cashier's own reference reaches the receipt; a cash payment without one shows none.
    check("the receipt shows the cashier's reference", receipt.text.includes("CASH-77"), (receipt.text.match(/مرجع الاستلام[\s\S]{0,120}/) || [""])[0]);
    await must(admin, "payment without reference", `${F}/installments/${statement.installments[0].id}/payments`, "POST", { requestId: crypto.randomUUID(), amount: 10, method: "cash", reference: null });
    statement = json(await must(admin, "statement", `${F}/accounts/${account}`)).data;
    const plain = statement.payments.find((p) => p.receiptId && Number(p.amount) === 10);
    const plainReceipt = await admin.request(`/finance/receipts/${school}/${plain?.receiptId}`);
    check("a cash receipt without a reference shows none, not a generated code", plainReceipt.status === 200 && !/CASH-[0-9a-f]{32}/.test(plainReceipt.text), plainReceipt.status + " " + (plainReceipt.text.match(/مرجع الاستلام[\s\S]{0,120}/) || [""])[0]);
    r = await admin.request(`${F}/installments/${statement.installments[0].id}/payments`, "POST", { requestId: crypto.randomUUID(), amount: 5, method: "bank_transfer", reference: null });
    check("a bank transfer still needs its reference", r.status === 400, r.status);
    // The account picker says which students already hold an account, and for which year.
    const catalog = json(await must(admin, "catalog", `${F}/catalog?limit=50&offset=0&search=`)).data;
    const holder = catalog.students.find((s) => s.id === student);
    check("the account picker knows the student already has this year's account", String(holder?.accountYearIds || "").toLowerCase().includes(String(year).toLowerCase()), holder);
  } catch (error) {
    failed.push("crash");
    console.error(error);
    console.error(app.log().slice(-3000));
  } finally {
    await app.stop();
  }
  console.log(`\nPASS payroll and times (${privileged ? "developer identity" : "awn_backend"}): ${passed} passed, ${failed.length} failed${failed.length ? ": " + failed.join(", ") : ""}`);
  process.exitCode = failed.length ? 1 : 0;
})().catch((error) => { console.error(error); process.exitCode = 1; });
