// An accepted admission becomes a student without re-entry (found walking the school cycle):
// same person record, enrolled with the regular rules, application marked enrolled, all in one transaction.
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
  const app = await start({ impersonate: !privileged, port: 5084 });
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
    // Direct SQL checks run as the developer identity; the marker exists once the host has served a request.
    const sqlOk = privileged || app.impersonated();
    await must(admin, "admin password", "/api/auth/password", "POST", { currentPassword: app.temporaryPassword, newPassword: password() });
    const org = (await must(admin, "organisation", "/api/tenancy/organizations", "POST", { code: "ADM", name: "مؤسسة القبول", countryCode: "JO", status: "active" })).id;
    const school = (await must(admin, "school", "/api/tenancy/schools", "POST", { organizationId: org, code: "A", name: "مدرسة القبول", timeZoneId: "Asia/Amman", defaultCulture: "ar-JO", status: "active" })).id;
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Amman" }).format(new Date());
    const day = (offset) => new Date(Date.parse(today) + offset * 864e5).toISOString().slice(0, 10);
    const academic = async (kind, body) => (await must(admin, kind, `/api/academic/${school}/${kind}`, "POST", { status: "active", ...body })).id;
    const year = await academic("years", { code: "Y", name: "سنة", startDate: day(-30), endDate: day(300) });
    const nextYear = await academic("years", { code: "Y2", name: "السنة التالية", startDate: day(301), endDate: day(600), status: "planned" });
    const stage = await academic("stages", { code: "S", name: "مرحلة", sortOrder: 1 });
    const grade = await academic("grades", { code: "G4", name: "الرابع", stageId: stage, sortOrder: 4 });
    const small = await academic("classes", { code: "G4A", name: "الرابع (أ)", yearId: year, gradeId: grade, capacity: 1 });
    const roomy = await academic("classes", { code: "G4B", name: "الرابع (ب)", yearId: year, gradeId: grade, capacity: 30 });
    const later = await academic("classes", { code: "G4N", name: "الرابع (السنة التالية)", yearId: nextYear, gradeId: grade, capacity: 30 });

    const A = `/api/admissions/${school}`;
    const apply = async (number, applicant) => (await must(admin, "application " + number, A + "/applications", "POST", {
      schoolYearId: year, desiredGradeLevelId: grade, applicationNumber: number, initialStatus: "submitted", ...applicant,
    })).id;
    const accept = (id) => must(admin, "accept", `${A}/applications/${id}/decision`, "POST", { decision: "accepted", reason: "اجتاز المقابلة" });
    const enroll = (id, body, who = admin) => who.request(`${A}/applications/${id}/enroll`, "POST", body);
    const persons = (given) => Number(app.sql(`SELECT COUNT(*) FROM people.Person WHERE GivenName=N'${given}';`));

    const salma = await apply("ADM-1", { newApplicant: { givenName: "سلمى", familyName: "النجار", dateOfBirth: "2017-03-10", primaryPhone: "0790000001" } });
    let r = await enroll(salma, { studentNumber: "S-1", classId: small, startDate: today });
    check("an application must be accepted before enrolment", r.status === 409, r.status + " " + r.text.slice(0, 160));
    await accept(salma);
    const options = json(await must(admin, "options", A + "/options")).data;
    check("admission options list the year's class sections", options.classes.filter((c) => c.yearId === year).length === 2, options.classes);
    r = await enroll(salma, { studentNumber: "S-1", classId: later, startDate: today });
    check("a class from another year is refused", r.status === 400, r.status + " " + r.text.slice(0, 160));
    r = await enroll(salma, { studentNumber: "", classId: small, startDate: today });
    check("a new student needs a student number", r.status === 400, r.status + " " + r.text.slice(0, 160));

    const teacher = app.client("teacher");
    const account = (await must(admin, "teacher", "/api/admin/users", "POST", { name: "معلم", username: "qa.teacher", role: "teacher", scope: "school:" + school })).data;
    await teacher.login("qa.teacher", account.temporaryPassword, { retry: false });
    await must(teacher, "teacher password", "/api/auth/password", "POST", { currentPassword: account.temporaryPassword, newPassword: password() });
    r = await enroll(salma, { studentNumber: "S-1", classId: small, startDate: today }, teacher);
    check("a teacher cannot enrol admissions", r.status === 403, r.status);

    r = await enroll(salma, { studentNumber: "S-1", classId: small, startDate: today });
    check("an accepted applicant is enrolled", r.status === 200, r.status + " " + r.text.slice(0, 200));
    const result = r.status === 200 ? json(r).data : {};
    check("a new student profile was created", result.createdProfile === true);
    if (sqlOk) {
      check("no second copy of the child is created", persons("سلمى") === 1, persons("سلمى"));
      check("the profile uses the applicant's own person record",
        app.sql(`SELECT COUNT(*) FROM people.StudentProfile sp JOIN admissions.Application a ON a.ApplicantPersonId=sp.PersonId WHERE a.ApplicationId='${salma}' AND sp.StudentId='${result.studentId}';`) === "1");
      check("the student is actively enrolled in the chosen class",
        app.sql(`SELECT COUNT(*) FROM people.StudentEnrollment WHERE EnrollmentId='${result.enrollmentId}' AND StudentId='${result.studentId}' AND ClassSectionId='${small}' AND Status='active';`) === "1");
    }
    const detail = json(await must(admin, "application", `${A}/applications/${salma}`)).data.application;
    check("the application is marked enrolled", detail.status === "enrolled", detail.status);
    r = await enroll(salma, { studentNumber: "S-9", classId: roomy, startDate: today });
    check("an application cannot be enrolled twice", r.status === 409, r.status);
    const listed = json(await must(admin, "students", `/api/people/${school}/students?limit=50`)).data.records;
    check("the student appears in the student files", listed.some((s) => s.number === "S-1" || s.studentNumber === "S-1" || JSON.stringify(s).includes("S-1")), listed);

    // The small class is now full: the whole conversion rolls back, nothing half-done remains.
    const omar = await apply("ADM-2", { newApplicant: { givenName: "عمر", familyName: "الخطيب", dateOfBirth: "2017-05-01" } });
    await accept(omar);
    r = await enroll(omar, { studentNumber: "S-2", classId: small, startDate: today });
    check("a full class refuses the enrolment", r.status === 409 && /سعة/.test(r.text), r.status + " " + r.text.slice(0, 160));
    if (sqlOk) check("a refused enrolment leaves no student profile behind", app.sql(`SELECT COUNT(*) FROM people.StudentProfile WHERE StudentNumber=N'S-2';`) === "0");
    check("a refused enrolment keeps the application accepted", json(await must(admin, "application", `${A}/applications/${omar}`)).data.application.status === "accepted");
    r = await enroll(omar, { studentNumber: "S-1", classId: roomy, startDate: today });
    check("a student number already in use is refused", r.status === 409, r.status + " " + r.text.slice(0, 160));
    r = await enroll(omar, { studentNumber: "S-2", classId: roomy, startDate: today });
    check("the applicant is enrolled into another class", r.status === 200, r.status + " " + r.text.slice(0, 160));

    // A returning child who already has a profile in this school keeps it.
    const returning = await must(admin, "returning profile", `/api/people/${school}/students`, "POST", { givenName: "ليث", familyName: "يوسف", number: "S-3", status: "active" });
    if (sqlOk) {
      const person = app.sql(`SELECT PersonId FROM people.StudentProfile WHERE StudentId='${returning.id}';`);
      const back = await apply("ADM-3", { existingPersonId: person });
      await accept(back);
      r = await enroll(back, { studentNumber: null, classId: roomy, startDate: today });
      const again = r.status === 200 ? json(r).data : {};
      check("a returning student is enrolled on the existing profile", r.status === 200 && again.createdProfile === false && again.studentId === returning.id, r.status + " " + r.text.slice(0, 200));
      check("still one profile for the returning student", app.sql(`SELECT COUNT(*) FROM people.StudentProfile WHERE PersonId='${person}';`) === "1");
    }
  } catch (error) {
    failed.push("crash");
    console.error(error);
    console.error(app.log().slice(-3000));
  } finally {
    await app.stop();
  }
  console.log(`\nPASS admission enrolment (${privileged ? "developer identity" : "awn_backend"}): ${passed} passed, ${failed.length} failed${failed.length ? ": " + failed.join(", ") : ""}`);
  process.exitCode = failed.length ? 1 : 0;
})().catch((error) => { console.error(error); process.exitCode = 1; });
