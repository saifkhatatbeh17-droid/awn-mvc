// Found walking the school cycle: the parent dashboard counted homework from a route that does not exist (always
// "0 إشعار واجب" although the homework arrived), and creating a school claimed "within licence limits" when the
// organisation had no licence. This checks the data both screens now read.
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
  const app = await start({ impersonate: !privileged, port: 5088 });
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

    // ---- School creation reports the organisation's licence as it is.
    const newOrg = async (code) => (await must(admin, "organisation " + code, "/api/tenancy/organizations", "POST", { code, name: "مؤسسة " + code, countryCode: "JO", status: "active" })).id;
    const newSchool = async (org, code) => json(await must(admin, "school " + code, "/api/tenancy/schools", "POST", { organizationId: org, code, name: "مدرسة " + code, timeZoneId: "Asia/Amman", defaultCulture: "ar-JO", status: "active" })).data;
    const evalOrg = await newOrg("EV"), paidOrg = await newOrg("PD"), lapsedOrg = await newOrg("LP");
    const created = await newSchool(evalOrg, "E");
    check("a school in an organisation without a licence is in evaluation mode", created.licenseState === "evaluation", created);
    const plan = json(await must(admin, "plan", "/api/tenancy/plans", "POST", { code: "std", name: "خطة", maxSchools: 5, maxStudents: 500 })).data.id;
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Amman" }).format(new Date());
    const day = (offset) => new Date(Date.parse(today) + offset * 864e5).toISOString().slice(0, 10);
    await must(admin, "licence", "/api/tenancy/licenses", "POST", { organizationId: paidOrg, licensePlanId: plan, validFrom: day(-10), validTo: day(300), status: "active" });
    await must(admin, "lapsed licence", "/api/tenancy/licenses", "POST", { organizationId: lapsedOrg, licensePlanId: plan, validFrom: day(-10), validTo: day(300), status: "suspended" });
    const paid = await newSchool(paidOrg, "P"), lapsed = await newSchool(lapsedOrg, "L");
    check("a school under an active licence says so", paid.licenseState === "active", paid);
    check("a school under a suspended licence is flagged", lapsed.licenseState === "inactive", lapsed);

    // ---- A parent gets the homework notification the dashboard now counts.
    const school = created.id;
    const academic = async (kind, body) => (await must(admin, kind, `/api/academic/${school}/${kind}`, "POST", { status: "active", ...body })).id;
    const year = await academic("years", { code: "Y", name: "سنة", startDate: day(-60), endDate: day(300) });
    const term = await academic("terms", { code: "T", name: "فصل", yearId: year, sequenceNo: 1, startDate: day(-60), endDate: day(100) });
    const stage = await academic("stages", { code: "S", name: "مرحلة", sortOrder: 1 });
    const grade = await academic("grades", { code: "G2", name: "الثاني", stageId: stage, sortOrder: 2 });
    const subject = await academic("subjects", { code: "SCI", name: "العلوم", stageId: stage });
    const klass = await academic("classes", { code: "G2A", name: "الثاني (أ)", yearId: year, gradeId: grade, capacity: 30 });

    const account = (await must(admin, "teacher", "/api/admin/users", "POST", { name: "معلمة العلوم", username: "qa.teacher", role: "teacher", scope: "school:" + school })).data;
    const teacher = app.client("teacher");
    await teacher.login("qa.teacher", account.temporaryPassword, { retry: false });
    await must(teacher, "teacher password", "/api/auth/password", "POST", { currentPassword: account.temporaryPassword, newPassword: password() });
    const found = (await must(admin, "candidate", `/api/people/${school}/employees/accounts?search=qa.teacher`)).data.records.find((r) => r.username === "qa.teacher");
    const employee = (await must(admin, "employee", `/api/people/${school}/employees`, "POST", { givenName: "هند", familyName: "المعلمة", accountId: found.id, personRevision: found.personRevision, number: "T1", status: "active", hireDate: "2025-09-01" })).id;
    await must(admin, "subject plan", `/api/timetable/${school}/workload`, "POST", { termId: term, subjectId: subject, periods: 4, reduction: 0, note: "خطة", gradeId: grade });
    await must(admin, "teacher load", `/api/timetable/${school}/workload`, "POST", { termId: term, subjectId: subject, periods: 20, reduction: 0, note: "طاقة", employeeId: employee });
    const teaching = (await must(admin, "teaching", `/api/school-links/${school}/teaching`, "POST", { employeeId: employee, yearId: year, termId: term, classId: klass, subjectId: subject, status: "active", note: "إسناد", weeklyPeriods: 4 })).id;

    const A = `/api/admissions/${school}`;
    const application = (await must(admin, "application", A + "/applications", "POST", { schoolYearId: year, desiredGradeLevelId: grade, applicationNumber: "H-1", initialStatus: "submitted",
      newApplicant: { givenName: "سارة", familyName: "الواجب" }, guardian: { existingGuardianId: null, relationship: "mother", newGuardian: { givenName: "منى", familyName: "الواجب", primaryPhone: "0790001111" } } })).id;
    await must(admin, "accept", `${A}/applications/${application}/decision`, "POST", { decision: "accepted", reason: "مكتمل" });
    const enrolled = json(await must(admin, "enrol", `${A}/applications/${application}/enroll`, "POST", { studentNumber: "H-1", classId: klass, startDate: today, guardianUsername: "qa.mona" })).data;
    const parent = app.client("parent");
    await parent.login("qa.mona", enrolled.guardian.temporaryPassword, { retry: false });
    await must(parent, "parent password", "/api/auth/password", "POST", { currentPassword: enrolled.guardian.temporaryPassword, newPassword: password() });

    const L = `/api/learning/${school}`;
    const saved = json(await must(teacher, "assignment", L + "/assignments", "POST", { id: crypto.randomUUID(), teachingAssignmentId: teaching, title: "تجربة المغناطيس", instructions: "سجّلي ملاحظاتك",
      dueAt: new Date(Date.now() + 3 * 864e5).toISOString(), dueAtLocal: day(3) + "T17:00", maximumScore: 10, allowLate: false, fileIds: [], revision: null })).data;
    const sent = json(await must(teacher, "publish", `${L}/assignments/${saved.id}/decision`, "POST", { action: "publish", revision: saved.revision })).data;
    check("publishing homework notifies the guardian", sent.guardianNotifications >= 1, sent);

    const unread = json(await must(parent, "parent notifications", `/api/integrations/${school}/notifications?unreadOnly=true`)).data.records;
    const homework = unread.filter((n) => String(n.title).startsWith("واجب جديد · "));
    check("the dashboard's source holds the unread homework notice", homework.length === 1 && homework[0].title === "واجب جديد · العلوم", unread);
    check("the homework notice names the child and the local due time", homework[0]?.body.includes("سارة") && homework[0]?.body.includes("17:00"), homework[0]?.body);
    const old = await parent.request(`${L}/homework-notices?limit=10`);
    check("the route the dashboard used to call does not exist", old.status === 404, old.status);
    await must(parent, "read", `/api/integrations/${school}/notifications/${homework[0].id}/read`, "POST", {});
    const after = json(await must(parent, "parent notifications", `/api/integrations/${school}/notifications?unreadOnly=true`)).data.records.filter((n) => String(n.title).startsWith("واجب جديد · "));
    check("a read homework notice leaves the unread count", after.length === 0, after);
  } catch (error) {
    failed.push("crash");
    console.error(error);
    console.error(app.log().slice(-3000));
  } finally {
    await app.stop();
  }
  console.log(`\nPASS parent dashboard and messages (${privileged ? "developer identity" : "awn_backend"}): ${passed} passed, ${failed.length} failed${failed.length ? ": " + failed.join(", ") : ""}`);
  process.exitCode = failed.length ? 1 : 0;
})().catch((error) => { console.error(error); process.exitCode = 1; });
