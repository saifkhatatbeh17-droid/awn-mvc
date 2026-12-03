// Security audit phase 1 (2026-12-03), the two high findings:
//  1. An admin may not grant, nor manage an account holding, a system department ('all', 'it', 'platform') it does not hold;
//     so the IT department cannot mint a platform admin or take over one.
//  2. An admission may name an existing applicant only when that person already belongs to the school.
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

(async () => {
  const app = await start({ impersonate: !privileged, port: 5086 });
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
    const sqlOk = privileged || app.impersonated();
    await must(admin, "admin password", "/api/auth/password", "POST", { currentPassword: app.temporaryPassword, newPassword: password() });
    const org = (await must(admin, "organisation", "/api/tenancy/organizations", "POST", { code: "SEC", name: "مؤسسة أ", countryCode: "JO", status: "active" })).id;
    const school = (await must(admin, "school", "/api/tenancy/schools", "POST", { organizationId: org, code: "A", name: "مدرسة أ", timeZoneId: "Asia/Amman", defaultCulture: "ar-JO", status: "active" })).id;
    const otherOrg = (await must(admin, "other organisation", "/api/tenancy/organizations", "POST", { code: "OTH", name: "مؤسسة ب", countryCode: "JO", status: "active" })).id;
    const otherSchool = (await must(admin, "other school", "/api/tenancy/schools", "POST", { organizationId: otherOrg, code: "B", name: "مدرسة ب", timeZoneId: "Asia/Amman", defaultCulture: "ar-JO", status: "active" })).id;
    const users = "/api/admin/users";
    const account = async (username, body) => json(await must(admin, username, users, "POST", { name: "حساب " + username, username, ...body })).data;

    // ---- 1. System departments
    const platformAdmin = await account("qa.platform", { role: "admin", scope: "global", departments: ["platform"] });
    const hrAdmin = await account("qa.hr", { role: "admin", scope: "school:" + school, departments: ["hr"] });
    const itAccount = await account("qa.it", { role: "admin", scope: "global", departments: ["it"] });
    const it = app.client("it");
    await it.login("qa.it", itAccount.temporaryPassword, { retry: false });
    await must(it, "it password", "/api/auth/password", "POST", { currentPassword: itAccount.temporaryPassword, newPassword: password() });

    const offered = json(await must(it, "options", users + "/options")).data.departments.map((d) => d.value);
    check("IT is not offered the platform or full-admin departments", !offered.includes("platform") && !offered.includes("all") && offered.includes("it") && offered.includes("hr"), offered);
    let r = await it.request(users, "POST", { name: "منصة مزيفة", username: "qa.fake.platform", role: "admin", scope: "global", departments: ["it", "platform"] });
    check("IT cannot create an admin with the platform department", r.status === 403, r.status + " " + r.text.slice(0, 160));
    r = await it.request(users, "POST", { name: "مدير مزيف", username: "qa.fake.all", role: "admin", scope: "global", departments: ["all"] });
    check("IT cannot create a full admin", r.status === 403, r.status + " " + r.text.slice(0, 160));
    if (sqlOk) check("refused accounts leave nothing behind", app.sql(`SELECT COUNT(*) FROM security.UserAccount WHERE Username IN (N'qa.fake.platform', N'qa.fake.all');`) === "0");
    r = await it.request(`${users}/${platformAdmin.user.id}/password-reset`, "POST", {});
    check("IT cannot reset the platform admin's password", r.status === 403, r.status + " " + r.text.slice(0, 160));
    r = await it.request(`${users}/${platformAdmin.user.id}/status`, "PATCH", { isActive: false, revision: "AAAAAAAAB9E=" });
    check("IT cannot suspend the platform admin", r.status === 403, r.status + " " + r.text.slice(0, 160));
    // IT keeps its own job: other IT admins and school department admins.
    r = await it.request(users, "POST", { name: "IT ثانٍ", username: "qa.it2", role: "admin", scope: "global", departments: ["it"] });
    check("IT can still create another IT admin", r.status === 201, r.status + " " + r.text.slice(0, 160));
    r = await it.request(`${users}/${hrAdmin.user.id}/password-reset`, "POST", {});
    check("IT can still reset a school department admin", r.status === 200, r.status + " " + r.text.slice(0, 160));
    r = await admin.request(`${users}/${platformAdmin.user.id}/password-reset`, "POST", {});
    check("the full admin can still reset the platform admin", r.status === 200, r.status + " " + r.text.slice(0, 160));

    // ---- 2. Existing applicant must belong to the school
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Amman" }).format(new Date());
    const day = (offset) => new Date(Date.parse(today) + offset * 864e5).toISOString().slice(0, 10);
    const academic = async (kind, body) => (await must(admin, kind, `/api/academic/${school}/${kind}`, "POST", { status: "active", ...body })).id;
    const year = await academic("years", { code: "Y", name: "سنة", startDate: day(-30), endDate: day(300) });
    const stage = await academic("stages", { code: "S", name: "مرحلة", sortOrder: 1 });
    const grade = await academic("grades", { code: "G3", name: "الثالث", stageId: stage, sortOrder: 3 });
    const A = `/api/admissions/${school}`;
    const apply = (number, extra) => admin.request(A + "/applications", "POST", { schoolYearId: year, desiredGradeLevelId: grade, applicationNumber: number, initialStatus: "submitted", ...extra });
    const stranger = await must(admin, "other school's student", `/api/people/${otherSchool}/students`, "POST", { givenName: "سلمى", familyName: "الغريب", number: "B-1", status: "active" });
    const local = await must(admin, "own student", `/api/people/${school}/students`, "POST", { givenName: "ليث", familyName: "يوسف", number: "A-1", status: "active" });
    if (sqlOk) {
      const person = (id) => app.sql(`SELECT PersonId FROM people.StudentProfile WHERE StudentId='${id}';`);
      r = await apply("SEC-1", { existingPersonId: person(stranger.id) });
      check("another school's child cannot be named as an applicant", r.status === 404, r.status + " " + r.text.slice(0, 160));
      check("the refused application is not stored", app.sql(`SELECT COUNT(*) FROM admissions.Application WHERE ApplicationNumber=N'SEC-1';`) === "0");
      r = await apply("SEC-2", { existingPersonId: crypto.randomUUID() });
      check("an unknown person is refused", r.status === 404, r.status + " " + r.text.slice(0, 160));
      r = await apply("SEC-3", { existingPersonId: person(local.id) });
      check("a child of this school can apply again", [200, 201].includes(r.status), r.status + " " + r.text.slice(0, 160));
    }
  } catch (error) {
    failed.push("crash");
    console.error(error);
    console.error(app.log().slice(-3000));
  } finally {
    await app.stop();
  }
  console.log(`\nPASS security phase 1 (${privileged ? "developer identity" : "awn_backend"}): ${passed} passed, ${failed.length} failed${failed.length ? ": " + failed.join(", ") : ""}`);
  process.exitCode = failed.length ? 1 : 0;
})().catch((error) => { console.error(error); process.exitCode = 1; });
