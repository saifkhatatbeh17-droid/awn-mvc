// The admission application names the child's guardian; enrolment turns that same person into the guardian
// profile, the family link and (on request) the parent account, so the family is never entered twice.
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
  const app = await start({ impersonate: !privileged, port: 5085 });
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
    const org = (await must(admin, "organisation", "/api/tenancy/organizations", "POST", { code: "GRD", name: "مؤسسة الأسر", countryCode: "JO", status: "active" })).id;
    const school = (await must(admin, "school", "/api/tenancy/schools", "POST", { organizationId: org, code: "G", name: "مدرسة الأسر", timeZoneId: "Asia/Amman", defaultCulture: "ar-JO", status: "active" })).id;
    const other = (await must(admin, "other school", "/api/tenancy/schools", "POST", { organizationId: org, code: "H", name: "مدرسة أخرى", timeZoneId: "Asia/Amman", defaultCulture: "ar-JO", status: "active" })).id;
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Amman" }).format(new Date());
    const day = (offset) => new Date(Date.parse(today) + offset * 864e5).toISOString().slice(0, 10);
    const academic = async (kind, body, s = school) => (await must(admin, kind, `/api/academic/${s}/${kind}`, "POST", { status: "active", ...body })).id;
    const year = await academic("years", { code: "Y", name: "سنة", startDate: day(-30), endDate: day(300) });
    const stage = await academic("stages", { code: "S", name: "مرحلة", sortOrder: 1 });
    const grade = await academic("grades", { code: "G3", name: "الثالث", stageId: stage, sortOrder: 3 });
    const klass = await academic("classes", { code: "G3A", name: "الثالث (أ)", yearId: year, gradeId: grade, capacity: 30 });

    const A = `/api/admissions/${school}`;
    const create = (number, child, guardian) => admin.request(A + "/applications", "POST", {
      schoolYearId: year, desiredGradeLevelId: grade, applicationNumber: number, initialStatus: "submitted",
      newApplicant: { givenName: child, familyName: "العمري", dateOfBirth: "2018-02-01" }, guardian,
    });
    const accept = (id) => must(admin, "accept", `${A}/applications/${id}/decision`, "POST", { decision: "accepted", reason: "مكتمل" });
    const enroll = (id, body, who = admin) => who.request(`${A}/applications/${id}/enroll`, "POST", body);
    const newFather = { existingGuardianId: null, relationship: "father", newGuardian: { givenName: "خالد", familyName: "العمري", primaryPhone: "0791234567", primaryEmail: "khaled@example.com" } };

    // Validation.
    let r = await create("BAD-1", "تجربة", { ...newFather, relationship: "uncle" });
    check("an unknown relationship is refused", r.status === 400, r.status + " " + r.text.slice(0, 160));
    r = await create("BAD-2", "تجربة", { ...newFather, newGuardian: { givenName: "خالد", familyName: "العمري" } });
    check("a new guardian needs a phone", r.status === 400, r.status + " " + r.text.slice(0, 160));
    r = await create("BAD-3", "تجربة", { existingGuardianId: crypto.randomUUID(), newGuardian: null, relationship: "mother" });
    check("an unknown guardian is refused", r.status === 404, r.status + " " + r.text.slice(0, 160));
    if (sqlOk) check("refused applications leave no person behind", app.sql(`SELECT COUNT(*) FROM people.Person WHERE GivenName IN (N'تجربة', N'خالد');`) === "0");

    // First child with a new father.
    r = await create("FAM-1", "ريم", newFather);
    check("an application with a new guardian is saved", [200, 201].includes(r.status), r.status + " " + r.text.slice(0, 200));
    const reem = json(r).id ?? json(r).data?.id;
    let detail = json(await must(admin, "application", `${A}/applications/${reem}`)).data.application;
    check("the application file shows the guardian", detail.hasGuardian === true && detail.guardianName === "خالد العمري" && detail.guardianRelationship === "father" && detail.guardianPhone === "0791234567", detail);
    check("the guardian has no account yet", detail.guardianHasAccount === false);
    await accept(reem);

    const teacher = app.client("teacher");
    const account = (await must(admin, "teacher", "/api/admin/users", "POST", { name: "معلم", username: "qa.teacher", role: "teacher", scope: "school:" + school })).data;
    await teacher.login("qa.teacher", account.temporaryPassword, { retry: false });
    await must(teacher, "teacher password", "/api/auth/password", "POST", { currentPassword: account.temporaryPassword, newPassword: password() });
    r = await enroll(reem, { studentNumber: "F-1", classId: klass, startDate: today, guardianUsername: "khaled.parent" }, teacher);
    check("a teacher cannot enrol or open parent accounts", r.status === 403, r.status);

    // A username already taken rolls the whole enrolment back.
    r = await enroll(reem, { studentNumber: "F-1", classId: klass, startDate: today, guardianUsername: "qa.teacher" });
    check("a taken guardian username is refused", r.status === 409, r.status + " " + r.text.slice(0, 160));
    if (sqlOk) {
      check("the refused enrolment leaves no student", app.sql(`SELECT COUNT(*) FROM people.StudentProfile WHERE StudentNumber=N'F-1';`) === "0");
      check("the refused enrolment leaves no guardian profile", app.sql(`SELECT COUNT(*) FROM people.GuardianProfile gp JOIN people.Person p ON p.PersonId=gp.PersonId WHERE p.GivenName=N'خالد';`) === "0");
    }
    check("the refused enrolment keeps the application accepted", json(await must(admin, "application", `${A}/applications/${reem}`)).data.application.status === "accepted");

    r = await enroll(reem, { studentNumber: "F-1", classId: klass, startDate: today, guardianUsername: "khaled.parent" });
    check("the child is enrolled with the guardian", r.status === 200, r.status + " " + r.text.slice(0, 200));
    const first = r.status === 200 ? json(r).data : {};
    check("the guardian account is opened with a one-time password", first.guardian?.username === "khaled.parent" && typeof first.guardian?.temporaryPassword === "string" && first.guardian.temporaryPassword.length >= 12, first.guardian);
    if (sqlOk) {
      check("the guardian is one person, not entered twice", app.sql(`SELECT COUNT(*) FROM people.Person WHERE GivenName=N'خالد' AND FamilyName=N'العمري';`) === "1");
      check("profile, account and application share the guardian's person",
        app.sql(`SELECT COUNT(*) FROM admissions.Application a JOIN people.GuardianProfile gp ON gp.PersonId=a.GuardianPersonId JOIN security.UserAccount u ON u.PersonId=a.GuardianPersonId WHERE a.ApplicationId='${reem}' AND gp.GuardianId='${first.guardian?.guardianId}' AND u.UserId='${first.guardian?.accountId}';`) === "1");
      check("the family link is primary with father relationship",
        app.sql(`SELECT COUNT(*) FROM people.StudentGuardian WHERE StudentId='${first.studentId}' AND GuardianId='${first.guardian?.guardianId}' AND RelationshipCode='father' AND IsPrimaryContact=1 AND Status='active';`) === "1");
    }
    const file = json(await must(admin, "application", `${A}/applications/${reem}`)).data;
    detail = file.application;
    check("the application now shows the guardian's account", detail.guardianHasAccount === true);
    // The install owner has no person record; its decisions must still appear in the history.
    check("the decision history keeps decisions by an account without a person", file.decisions.some((d) => d.decision === "accepted" && d.decidedByName === "qa.owner"), file.decisions);

    // The guardian signs in and sees the child.
    const parent = app.client("parent");
    const signIn = await parent.login("khaled.parent", first.guardian?.temporaryPassword, { retry: false });
    check("the guardian can sign in", signIn.status === 200, signIn.status + " " + signIn.text.slice(0, 160));
    await must(parent, "parent password", "/api/auth/password", "POST", { currentPassword: first.guardian?.temporaryPassword, newPassword: password() });
    const children = await parent.request("/api/family/children");
    check("the guardian sees the enrolled child", children.status === 200 && children.text.includes("ريم"), children.status + " " + children.text.slice(0, 200));

    // A sibling's application reuses the same guardian.
    const options = json(await must(admin, "options", A + "/options")).data;
    const listed = (options.guardians || []).find((g) => g.id === first.guardian?.guardianId);
    check("admission options offer the school's existing guardians", !!listed && listed.name === "خالد العمري", options.guardians);
    const otherOptions = json(await must(admin, "other options", `/api/admissions/${other}/options`)).data;
    check("another school does not see this school's guardians", !(otherOptions.guardians || []).some((g) => g.id === first.guardian?.guardianId), otherOptions.guardians);
    r = await admin.request(`/api/admissions/${other}/applications`, "POST", {
      schoolYearId: year, desiredGradeLevelId: grade, applicationNumber: "X-1", initialStatus: "submitted",
      newApplicant: { givenName: "غريب", familyName: "س" }, guardian: { existingGuardianId: first.guardian?.guardianId, newGuardian: null, relationship: "father" },
    });
    check("another school cannot attach this school's guardian", r.status === 404 || r.status === 400, r.status + " " + r.text.slice(0, 160));

    r = await create("FAM-2", "عمر", { existingGuardianId: first.guardian?.guardianId, newGuardian: null, relationship: "father" });
    check("a sibling's application uses the existing guardian", [200, 201].includes(r.status), r.status + " " + r.text.slice(0, 200));
    const omar = json(r).id ?? json(r).data?.id;
    detail = json(await must(admin, "application", `${A}/applications/${omar}`)).data.application;
    check("the sibling's file shows the guardian already has an account", detail.guardianHasAccount === true && detail.guardianName === "خالد العمري", detail);
    await accept(omar);
    r = await enroll(omar, { studentNumber: "F-2", classId: klass, startDate: today });
    const second = r.status === 200 ? json(r).data : {};
    check("the sibling is enrolled onto the same guardian", r.status === 200 && second.guardian?.guardianId === first.guardian?.guardianId && second.guardian?.temporaryPassword == null, r.status + " " + r.text.slice(0, 200));
    if (sqlOk) {
      check("still one guardian profile", app.sql(`SELECT COUNT(*) FROM people.GuardianProfile WHERE GuardianId='${first.guardian?.guardianId}';`) === "1");
      check("still one guardian account", app.sql(`SELECT COUNT(*) FROM security.UserAccount u JOIN people.GuardianProfile gp ON gp.PersonId=u.PersonId WHERE gp.GuardianId='${first.guardian?.guardianId}';`) === "1");
    }
    const both = await parent.request("/api/family/children");
    check("the guardian now sees both children", both.status === 200 && both.text.includes("ريم") && both.text.includes("عمر"), both.text.slice(0, 300));

    // An application without a guardian still works and enrols without a link.
    r = await create("FAM-3", "لين", undefined);
    check("a guardian is optional on the application", [200, 201].includes(r.status), r.status + " " + r.text.slice(0, 160));
    const leen = json(r).id ?? json(r).data?.id;
    await accept(leen);
    r = await enroll(leen, { studentNumber: "F-3", classId: klass, startDate: today, guardianUsername: "nobody.parent" });
    check("enrolment without a guardian ignores the username", r.status === 200 && json(r).data.guardian == null, r.status + " " + r.text.slice(0, 160));
  } catch (error) {
    failed.push("crash");
    console.error(error);
    console.error(app.log().slice(-3000));
  } finally {
    await app.stop();
  }
  console.log(`\nPASS application guardian (${privileged ? "developer identity" : "awn_backend"}): ${passed} passed, ${failed.length} failed${failed.length ? ": " + failed.join(", ") : ""}`);
  process.exitCode = failed.length ? 1 : 0;
})().catch((error) => { console.error(error); process.exitCode = 1; });
