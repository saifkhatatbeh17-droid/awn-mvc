// Security audit phase 1 (2026-12-03), the medium findings:
//  - a parent or student never learns another child's behaviour score;
//  - only active files count against the storage share, and a student or parent has a personal share;
//  - a restricted clinic visit is shown only to its clinician, the principal and the full admin;
//  - a restricted incident is shown only to the management and its reporter;
//  - nobody changes their own salary items, and an edit stays on the employee in the route.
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
const LEARNER_QUOTA = 64;

(async () => {
  const app = await start({ impersonate: !privileged, port: 5087, env: { Storage__LearnerQuotaBytes: String(LEARNER_QUOTA) } });
  try {
    async function must(who, label, route, method = "GET", body) {
      const response = await who.request(route, method, body);
      if (![200, 201, 204].includes(response.status)) throw new Error(`Setup step "${label}": ${response.status} ${response.text.slice(0, 300)}`);
      return response;
    }
    const json = (r) => JSON.parse(r.text);
    const admin = app.client("admin");
    if ((await admin.login("qa.owner", app.temporaryPassword)).status !== 200) throw new Error("admin login");
    if (!privileged) check("limited identity is really in use", app.impersonated());
    await must(admin, "admin password", "/api/auth/password", "POST", { currentPassword: app.temporaryPassword, newPassword: password() });
    const org = (await must(admin, "organisation", "/api/tenancy/organizations", "POST", { code: "MED", name: "مؤسسة الفحص", countryCode: "JO", status: "active" })).id;
    const school = (await must(admin, "school", "/api/tenancy/schools", "POST", { organizationId: org, code: "M", name: "مدرسة الفحص", timeZoneId: "Asia/Amman", defaultCulture: "ar-JO", status: "active" })).id;

    const people = {};
    for (const [key, role, kind, departments] of [
      ["principal", "principal", "employees"], ["supervisor", "supervisor", "employees"], ["teacher", "teacher", "employees"],
      ["services", "admin", null, ["services"]], ["hr", "admin", "employees", ["hr"]],
      ["student", "student", "students"], ["student2", "student", "students"], ["parent", "parent", "guardians"],
    ]) {
      const username = "qa." + key;
      const account = (await must(admin, "account " + key, "/api/admin/users", "POST", { name: "فحص " + key, username, role, scope: "school:" + school, ...(departments ? { departments } : {}) })).data;
      const person = { user: account.user.id, client: app.client(key) };
      if ((await person.client.login(username, account.temporaryPassword)).status !== 200) throw new Error("login " + key);
      await must(person.client, "password " + key, "/api/auth/password", "POST", { currentPassword: account.temporaryPassword, newPassword: password() });
      if (kind) {
        const found = (await must(admin, "candidate", `/api/people/${school}/${kind}/accounts?search=${username}`)).data.records.find((r) => r.username === username);
        person.id = (await must(admin, "profile " + key, `/api/people/${school}/${kind}`, "POST", {
          givenName: "فحص", familyName: key, accountId: found.id, personRevision: found.personRevision,
          ...(kind === "guardians" ? {} : { number: key.toUpperCase(), status: "active", ...(kind === "employees" ? { hireDate: "2025-09-01" } : {}) }),
        })).id;
      }
      people[key] = person;
    }
    const { principal, supervisor, teacher, services, hr, student, student2, parent } = people;
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Amman" }).format(new Date());
    const from = new Date(Date.parse(today) - 60 * 864e5).toISOString().slice(0, 10);
    await must(admin, "family", `/api/school-links/${school}/guardians`, "POST", { studentId: student.id, guardianId: parent.id, relationshipCode: "father", isPrimaryContact: true, canViewAttendance: true, canViewGrades: true, canViewFinance: true, validFrom: from, status: "active", note: "فحص" });

    // ---- Behaviour score of another child
    const B = `/api/behavior/${school}`;
    const categories = json(await must(admin, "categories", B + "/categories")).data;
    const demerit = (categories.records || categories).find((c) => c.code === "demerit_tardiness");
    const merit = (categories.records || categories).find((c) => c.code === "merit_academic");
    await must(teacher.client, "demerit", B + "/entries", "POST", { studentId: student2.id, categoryId: demerit.id, points: -3, note: "تأخر" });
    await must(teacher.client, "demerit own", B + "/entries", "POST", { studentId: student.id, categoryId: demerit.id, points: -2, note: "تأخر" });
    await must(teacher.client, "merit own", B + "/entries", "POST", { studentId: student.id, categoryId: merit.id, points: 5, note: "تميز" });
    let r = await parent.client.request(`${B}/entries?studentId=${student2.id}`);
    check("a parent gets no score for another family's child", r.status !== 200 || Number(json(r).data.netPoints) === 0, r.status + " " + r.text.slice(0, 200));
    r = await parent.client.request(`${B}/entries?studentId=${student.id}`);
    check("a parent still gets their own child's score", r.status === 200 && Number(json(r).data.netPoints) === 3, r.text.slice(0, 200));
    r = await student.client.request(`${B}/entries?studentId=${student2.id}`);
    check("a student gets no score for a classmate", r.status !== 200 || Number(json(r).data.netPoints) === 0, r.status + " " + r.text.slice(0, 200));
    r = await teacher.client.request(`${B}/entries?studentId=${student2.id}`);
    check("staff still see a student's score", r.status === 200 && Number(json(r).data.netPoints) === -3, r.text.slice(0, 200));

    // ---- Storage: deletions free space; a learner has a personal share
    const upload = (who, bytes) => {
      const form = new FormData();
      form.append("file", new Blob(["x".repeat(bytes)], { type: "text/plain" }), "note.txt");
      return who.client.request("/api/files?schoolId=" + school, "POST", form);
    };
    r = await upload(student, 40);
    check("a student uploads within the share", r.status === 201, r.status + " " + r.text.slice(0, 160));
    const first = json(r).data?.id ?? json(r).id;
    r = await upload(student, 40);
    check("a student is refused past the personal share", r.status === 409, r.status + " " + r.text.slice(0, 160));
    r = await upload(teacher, 40);
    check("staff are not held to the learner share", r.status === 201, r.status + " " + r.text.slice(0, 160));
    await must(student.client, "delete", "/api/files/" + first, "DELETE");
    r = await upload(student, 40);
    check("deleting a file frees its space", r.status === 201, r.status + " " + r.text.slice(0, 160));

    // ---- Clinic: restricted visits
    const C = `/api/clinic/${school}/encounters`;
    const visit = (who, flag, text) => must(who.client, "visit", C, "POST", { studentId: student.id, symptoms: text, assessment: text, actionTaken: text, restrictedFlag: flag });
    await visit(principal, true, "سر-المدير");
    await visit(services, true, "سر-الخدمات");
    await visit(principal, false, "عادي");
    const seen = async (who) => JSON.stringify(json(await must(who.client, "encounters", C)).data);
    const servicesView = await seen(services);
    check("the services department does not read the principal's restricted visit", !servicesView.includes("سر-المدير"), servicesView.slice(0, 300));
    check("the clinician reads their own restricted visit", servicesView.includes("سر-الخدمات"));
    check("an ordinary visit stays readable", servicesView.includes("عادي"));
    const principalView = await seen(principal);
    check("the principal reads every restricted visit", principalView.includes("سر-المدير") && principalView.includes("سر-الخدمات"));

    // ---- Incidents: restricted level
    const I = `${B}/incidents`;
    const incident = (level, summary) => must(principal.client, "incident", I, "POST", { occurredAt: new Date().toISOString(), categoryCode: "safety", severity: "medium", summary, followUp: null, confidentiality: level, parties: [] });
    const created = json(await incident("restricted", "واقعة-مقيدة")), restricted = created.data?.id ?? created.id;
    await incident("school", "واقعة-عامة");
    const list = JSON.stringify(json(await must(supervisor.client, "incidents", I)).data);
    check("a supervisor does not list a restricted incident", !list.includes("واقعة-مقيدة"), list.slice(0, 300));
    check("a supervisor lists a school-level incident", list.includes("واقعة-عامة"));
    r = await supervisor.client.request(`${I}/${restricted}`);
    check("a supervisor cannot open a restricted incident", r.status === 403, r.status + " " + r.text.slice(0, 160));
    r = await principal.client.request(`${I}/${restricted}`);
    check("the principal opens a restricted incident", r.status === 200 && !r.text.includes("reporterId"), r.status + " " + r.text.slice(0, 160));

    // ---- Payroll: no one sets their own pay
    const pay = `/api/payroll/${school}`;
    const basic = json(await must(admin, "components", pay + "/components")).data.records.find((c) => c.code === "basic").id;
    const salary = (who, employee, body = {}) => who.client.request(`${pay}/employees/${employee}/components`, "POST", { employeeId: employee, salaryComponentId: basic, effectiveFrom: from, amount: 900, currencyCode: "JOD", ...body });
    r = await salary(hr, hr.id);
    check("the HR admin cannot set their own salary", r.status === 403 && r.text.includes("راتبك"), r.status + " " + r.text.slice(0, 160));
    r = await salary(hr, teacher.id);
    check("the HR admin sets a teacher's salary", [200, 201].includes(r.status), r.status + " " + r.text.slice(0, 160));
    const item = json(r).data?.id ?? json(r).id;
    r = await salary(hr, supervisor.id, { id: item });
    check("an edit cannot move to another employee's item", r.status === 404, r.status + " " + r.text.slice(0, 160));
  } catch (error) {
    failed.push("crash");
    console.error(error);
    console.error(app.log().slice(-3000));
  } finally {
    await app.stop();
  }
  console.log(`\nPASS security medium (${privileged ? "developer identity" : "awn_backend"}): ${passed} passed, ${failed.length} failed${failed.length ? ": " + failed.join(", ") : ""}`);
  process.exitCode = failed.length ? 1 : 0;
})().catch((error) => { console.error(error); process.exitCode = 1; });
