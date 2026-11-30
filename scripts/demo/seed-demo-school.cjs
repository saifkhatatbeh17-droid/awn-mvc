// Builds the demo school «مدرسة الأفق النموذجية» through Awn's own API: grades 1-12 with several sections,
// subjects with weekly plans, teachers with loads and assignments, a timetable, students, guardians and one
// account for every person. Every account gets the shared demo password from AWN_DEMO_PASSWORD.
//
//   node scripts/demo/seed-demo-school.cjs --harness            rehearsal on a temporary clean install
//   node scripts/demo/seed-demo-school.cjs --awn http://localhost:5065   the Awn database behind that host
"use strict";
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const D = require("./demo-school-data.cjs");

const SCHOOL_CODE = "OFUQ", SCHOOL_NAME = "مدرسة الأفق النموذجية";
// One admin per department (migration 070). The platform works across the system; the others in this school.
// IT is ofuq.admin itself, once the seed is done. Payroll and refunds need a second finance admin to approve.
const DEPARTMENT_ACCOUNTS = [
  ["admissions", "ofuq.admissions", "موظفة القبول والتسجيل", "قسم القبول والتسجيل وتهيئة المدرسة"],
  ["finance", "ofuq.finance", "محاسب المدرسة", "قسم المالية والرواتب"],
  ["finance", "ofuq.finance.manager", "مدير المالية", "قسم المالية والرواتب (الاعتماد)"],
  ["hr", "ofuq.hr", "موظفة الموارد البشرية", "قسم الموارد البشرية (HR)"],
  ["services", "ofuq.services", "موظف الخدمات المدرسية", "قسم الخدمات المدرسية"],
  ["platform", "ofuq.platform", "مسؤول المنصة والتراخيص", "إدارة المنصة والتراخيص"],
];
const YEAR = { code: "2026-2027", name: "2026/2027", start: "2026-08-30", end: "2027-06-30" };
const TERMS = [{ code: "T1", name: "الفصل الدراسي الأول", start: "2026-08-30", end: "2027-01-14", status: "active" },
  { code: "T2", name: "الفصل الدراسي الثاني", start: "2027-02-07", end: "2027-06-30", status: "planned" }];
const LOAD = 24; // a full teacher's weekly periods

// Fixed seed: a rerun on a fresh database produces the same people.
let state = 20261124;
const random = () => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (list) => list[Math.floor(random() * list.length)];
const between = (a, b) => a + Math.floor(random() * (b - a + 1));
const pad = (n, w) => String(n).padStart(w, "0");
const phone = () => "07" + pick(["7", "8", "9"]) + pad(between(0, 9999999), 7);
const date = (y1, y2) => `${between(y1, y2)}-${pad(between(1, 12), 2)}-${pad(between(1, 28), 2)}`;

function hashPassword(password) {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16);
    crypto.pbkdf2(password, salt, 210000, 32, "sha512", (error, key) => {
      if (error) return reject(error);
      const out = Buffer.alloc(61);
      out[0] = 1; out.writeUInt32BE(2, 1); out.writeUInt32BE(210000, 5); out.writeUInt32BE(16, 9);
      salt.copy(out, 13); key.copy(out, 29);
      resolve(out.toString("base64"));
    });
  });
}

function sqlFile(database, text) {
  const file = path.join(os.tmpdir(), `awn-demo-${crypto.randomBytes(4).toString("hex")}.sql`);
  fs.writeFileSync(file, "SET NOCOUNT ON;\n" + text, "utf8");
  try {
    return execFileSync("sqlcmd", ["-S", "localhost", "-E", "-C", "-b", "-I", "-f", "65001", "-W", "-h", "-1", "-d", database, "-i", file], { encoding: "utf8", windowsHide: true, maxBuffer: 64e6 }).trim();
  } finally { fs.rmSync(file, { force: true }); }
}

// people: false builds the school without students, guardians and the principal's work (used by the timetable test).
// skipLessons(teacher): true for teachers whose first-term lessons are left for the school's automatic distribution.
async function seed({ admin, sql, password, client, log = console.log, people = true, skipLessons = () => false }) {
  const started = Date.now();
  const must = async (label, route, method = "GET", body, who = admin) => {
    for (let attempt = 0; ; attempt++) {
      const r = await who.request(route, method, body);
      if ([200, 201].includes(r.status)) return r;
      if (r.status === 503 && attempt < 3) continue; // a deadlock victim is rolled back, so a retry is safe
      throw new Error(`${label}: ${r.status} ${r.text.slice(0, 400)}`);
    }
  };
  const data = (r) => JSON.parse(r.text).data;

  // ---- The organisation and the school.
  const org = (await must("organisation", "/api/tenancy/organizations", "POST", { code: SCHOOL_CODE, name: "مؤسسة الأفق التعليمية", countryCode: "JO", status: "active" })).id;
  const school = (await must("school", "/api/tenancy/schools", "POST", { organizationId: org, code: SCHOOL_CODE, name: SCHOOL_NAME, timeZoneId: "Asia/Amman", defaultCulture: "ar-JO", status: "active" })).id;
  const academic = async (kind, body) => (await must(`${kind} ${body.code}`, `/api/academic/${school}/${kind}`, "POST", { status: "active", ...body })).id;
  log(`school ${school}`);

  const year = await academic("years", { code: YEAR.code, name: YEAR.name, startDate: YEAR.start, endDate: YEAR.end });
  const terms = [];
  for (const [i, t] of TERMS.entries()) terms.push({ ...t, id: await academic("terms", { code: t.code, name: t.name, yearId: year, sequenceNo: i + 1, startDate: t.start, endDate: t.end, status: t.status }) });
  const stage = {};
  for (const [i, [code, name]] of D.stages.entries()) stage[code] = await academic("stages", { code, name, sortOrder: i + 1 });
  const grade = {};
  for (const [i, [code, name, st]] of D.grades.entries()) grade[code] = { id: await academic("grades", { code, name, stageId: stage[st], sortOrder: i + 1 }), name };
  const subject = {};
  for (const [code, name, specialization] of D.subjects) subject[code] = { id: await academic("subjects", { code, name }), name, specialization };
  const sections = [];
  for (const [gcode] of D.grades) for (const [suffix, label, stream] of D.sectionsOf(gcode)) {
    const name = `${grade[gcode].name} ${label}`.replace(" (التوجيهي) ", " ");
    sections.push({ code: gcode + suffix, name, grade: gcode, stream, id: await academic("classes", { code: gcode + suffix, name, yearId: year, gradeId: grade[gcode].id, capacity: 30 }) });
  }
  log(`structure: ${D.grades.length} grades, ${sections.length} sections, ${D.subjects.length} subjects (${Date.now() - started} ms)`);

  // ---- Weekly plans for each grade and term.
  const T = `/api/timetable/${school}`;
  for (const term of terms) for (const [gcode] of D.grades) for (const [s, periods] of Object.entries(D.gradePlan(gcode)))
    await must("plan", T + "/workload", "POST", { termId: term.id, subjectId: subject[s].id, gradeId: grade[gcode].id, periods, reduction: 0, note: "الخطة الدراسية الأسبوعية" });

  // ---- Teachers: one subject each, sections grouped by grade up to a full load.
  const used = new Set();
  const person = (gender) => {
    for (;;) {
      const first = pick(gender === "f" ? D.femaleNames : D.maleNames), father = pick(D.maleNames), family = pick(D.families);
      let username = `${first[1]}.${family[1]}`;
      for (let n = 2; used.has(username); n++) username = `${first[1]}.${family[1]}${n}`;
      used.add(username);
      return { first, father, family, username, gender };
    }
  };
  const accounts = [];
  async function account(p, role, kind) {
    const name = `${p.first[0]} ${p.family[0]}`;
    const made = await must("account " + p.username, "/api/admin/users", "POST", { name, username: p.username, role, scope: "school:" + school });
    let listed;
    for (let attempt = 0; attempt < 10; attempt++) {
      listed = await must("candidate", `/api/people/${school}/${kind}/accounts?search=${encodeURIComponent(p.username)}`);
      if (data(listed).records.some((r) => r.username === p.username)) break;
      if (attempt === 0) console.log("candidate retry " + p.username);
      await new Promise((r) => setTimeout(r, 300));
    }
    const found = data(listed).records.find((r) => r.username === p.username);
    if (!found) throw new Error("No account candidate for " + p.username + " :: " + made.text.slice(0, 300) + " :: " + listed.text.slice(0, 500) + " :: " + sql(`SELECT u.Username,r.Code,ur.Status,CONVERT(char(36),ur.SchoolId) FROM security.UserAccount u JOIN security.UserRole ur ON ur.UserId=u.UserId JOIN security.Role r ON r.RoleId=ur.RoleId WHERE u.Username LIKE '%${p.username.split(".")[0]}%'; SELECT u.Username,CONVERT(char(36),u.PersonId),(SELECT COUNT(*) FROM security.SchoolMembership m WHERE m.UserId=u.UserId),(SELECT TOP 1 m.MemberType+' '+m.Status+' '+CONVERT(varchar(30),m.ValidFrom) FROM security.SchoolMembership m WHERE m.UserId=u.UserId),(SELECT COUNT(*) FROM people.EmployeeProfile x WHERE x.PersonId=u.PersonId),CONVERT(varchar(30),SYSUTCDATETIME()),(SELECT CONVERT(varchar(30),ValidFrom) FROM security.UserRole WHERE UserId=u.UserId) FROM security.UserAccount u WHERE u.Username='${p.username}';`));
    accounts.push({ role, username: p.username, name });
    return found;
  }
  const staffEmail = (p) => `${p.username}@${D.domain}`;
  async function employee(p, role, number, specialization) {
    const found = await account(p, role, "employees");
    return (await must("employee " + p.username, `/api/people/${school}/employees`, "POST", {
      givenName: p.first[0], middleName: p.father[0], familyName: p.family[0], dateOfBirth: date(1972, 1998), email: staffEmail(p), phone: phone(),
      accountId: found.id, personRevision: found.personRevision, number, status: "active", hireDate: date(2010, 2025).slice(0, 7) + "-01", specialization })).id;
  }

  const principalPerson = { ...person("m"), username: "ofuq.principal" };
  const principal = await employee(principalPerson, "principal", "E0001", "إدارة تربوية");
  const supervisors = [];
  for (const [i, [label, subjects]] of [["supervisor.languages", ["ARB", "ENG", "ISL", "SOC", "HIST", "GEO", "ART"]], ["supervisor.sciences", ["MATH", "SCI", "PHY", "CHEM", "BIO", "EARTH", "CS", "VOC", "PE"]]].entries()) {
    const p = { ...person(i ? "m" : "f"), username: "ofuq." + label };
    supervisors.push({ p, subjects, employee: await employee(p, "supervisor", `E000${i + 2}`, i ? "إشراف تربوي - العلوم والرياضيات" : "إشراف تربوي - اللغات والإنسانيات") });
  }

  for (const [department, username, name] of DEPARTMENT_ACCOUNTS)
    await must("department admin " + username, "/api/admin/users", "POST", { name, username, role: "admin", scope: ["it", "platform"].includes(department) ? "global" : "school:" + school, departments: [department] });

  const demand = {}; // subject -> [{section, periods}]
  for (const s of sections) for (const [code, periods] of Object.entries(D.planOf(s.grade, s.stream))) (demand[code] ||= []).push({ section: s, periods });
  const teachers = [];
  let employeeNo = 100;
  for (const [code] of D.subjects) {
    let current = null;
    for (const item of demand[code] || []) {
      if (!current || current.load + item.periods > LOAD) teachers.push(current = { subject: code, load: 0, items: [] });
      current.items.push(item); current.load += item.periods;
    }
  }
  for (const t of teachers) {
    const lowest = Number(t.items[0].section.grade.slice(1));
    t.person = person(lowest <= 4 || random() < 0.5 ? "f" : "m");
    t.id = await employee(t.person, "teacher", "E" + pad(++employeeNo, 4), subject[t.subject].specialization);
  }
  log(`staff: principal, ${supervisors.length} supervisors, ${teachers.length} teachers (${Date.now() - started} ms)`);

  // ---- Loads and assignments for both terms.
  const assignments = [];
  for (const term of terms) for (const t of teachers) {
    await must("load", T + "/workload", "POST", { termId: term.id, subjectId: subject[t.subject].id, employeeId: t.id, periods: LOAD, reduction: 0, note: "نصاب المعلم" });
    for (const item of t.items) {
      const id = (await must("teaching", `/api/school-links/${school}/teaching`, "POST", { employeeId: t.id, yearId: year, termId: term.id, classId: item.section.id, subjectId: subject[t.subject].id, status: "active", note: "إسناد العام الدراسي", weeklyPeriods: item.periods })).id;
      assignments.push({ id, term: term.code, teacher: t, section: item.section });
    }
  }
  log(`assignments: ${assignments.length} (${Date.now() - started} ms)`);

  // ---- The school day: seven periods, Sunday to Thursday.
  const times = [["08:00", "08:45"], ["08:45", "09:30"], ["09:30", "10:15"], ["10:35", "11:20"], ["11:20", "12:05"], ["12:05", "12:50"], ["12:50", "13:35"]];
  const ordinals = ["الأولى", "الثانية", "الثالثة", "الرابعة", "الخامسة", "السادسة", "السابعة"];
  const periodIds = [];
  for (const [i, [from, to]] of times.entries())
    periodIds[i] = (await must("period", T + "/periods", "POST", { code: "P" + (i + 1), name: "الحصة " + ordinals[i], sequenceNo: i + 1, startTime: from + ":00", endTime: to + ":00", status: "active", note: "الدوام المدرسي" })).id;

  const rooms = [...sections.map((x, i) => ["R" + pad(i + 1, 3), "غرفة صف " + (i + 1), 30]), ["LAB-SCI", "مختبر العلوم", 30], ["LAB-CS", "مختبر الحاسوب", 30], ["ART", "مرسم التربية الفنية", 30], ["GYM", "الصالة الرياضية", 60]];
  const roomIds = {};
  for (const [code, name, capacity] of rooms)
    roomIds[code] = (await must("room " + code, T + "/rooms", "POST", { code, name, capacity, status: "active", note: "مرافق المدرسة" })).id;
  sections.forEach((x, i) => { x.room = roomIds["R" + pad(i + 1, 3)]; });

  const children = [], families = [];
  if (people) {
  // ---- Students and their guardians: families of one to three children in different grades.
  const seats = sections.map((s) => ({ section: s, left: between(20, 27) }));
  let studentNo = 0;
  while (seats.some((x) => x.left > 0)) {
    const family = pick(D.families), father = pick(D.maleNames), mother = pick(D.femaleNames);
    const size = random() < 0.5 ? 1 : random() < 0.7 ? 2 : 3;
    const kids = [];
    for (let k = 0; k < size; k++) {
      const open = seats.filter((x) => x.left > 0 && !kids.some((c) => c.section.grade === x.section.grade));
      if (!open.length) break;
      const seat = pick(open); seat.left--;
      const gender = random() < 0.5 ? "m" : "f";
      let first;
      do first = pick(gender === "f" ? D.femaleNames : D.maleNames); while (first[0] === father[0] || kids.some((c) => c.first[0] === first[0]));
      const child = { first, father, family, gender, section: seat.section, number: "26" + pad(++studentNo, 4) };
      child.username = "s" + child.number;
      kids.push(child); children.push(child);
    }
    families.push({ family, father, mother, kids, guardian: random() < 0.85 ? "father" : "mother" });
  }
  const birthYear = (g) => 2020 - (Number(g.slice(1)) - 1);
  for (const c of children) {
    const found = await account({ ...c, username: c.username }, "student", "students");
    c.id = (await must("student " + c.number, `/api/people/${school}/students`, "POST", {
      givenName: c.first[0], middleName: c.father[0], familyName: c.family[0], dateOfBirth: date(birthYear(c.section.grade), birthYear(c.section.grade)),
      email: `${c.username}@students.${D.domain}`, accountId: found.id, personRevision: found.personRevision, number: c.number, status: "active" })).id;
    await must("enrol " + c.number, `/api/enrollments/${school}`, "POST", { studentId: c.id, yearId: year, classId: c.section.id, startDate: YEAR.start, status: "active" });
  }
  log(`students: ${children.length} (${Date.now() - started} ms)`);
  for (const f of families) {
    const who = f.guardian === "father" ? f.father : f.mother;
    const p = { ...person(f.guardian === "father" ? "m" : "f"), first: who, family: f.family };
    used.delete(p.username);
    let username = `${who[1]}.${f.family[1]}`;
    for (let n = 2; used.has(username); n++) username = `${who[1]}.${f.family[1]}${n}`;
    used.add(username); p.username = username;
    const found = await account(p, "parent", "guardians");
    const guardian = (await must("guardian " + username, `/api/people/${school}/guardians`, "POST", {
      givenName: who[0], familyName: f.family[0], email: `${username}@families.${D.domain}`, phone: phone(), accountId: found.id, personRevision: found.personRevision })).id;
    for (const c of f.kids)
      await must("link", `/api/school-links/${school}/guardians`, "POST", { studentId: c.id, guardianId: guardian, relationshipCode: f.guardian, isPrimaryContact: true,
        canViewAttendance: true, canViewGrades: true, canViewFinance: true, validFrom: YEAR.start, status: "active", note: "ولي الأمر المسجل عند القبول" });
    f.username = username;
  }
  log(`guardians: ${families.length} (${Date.now() - started} ms)`);

  // ---- The shared demo password on every account of this school.
  const ids = sql(`SELECT CONVERT(char(36),u.UserId) FROM security.UserAccount u WHERE EXISTS(SELECT 1 FROM security.UserRole ur WHERE ur.UserId=u.UserId AND ur.SchoolId='${school}') OR u.Username IN (${DEPARTMENT_ACCOUNTS.map((a) => `N'${a[1]}'`).join(",")});`).split(/\s+/).filter(Boolean);
  const hashes = [];
  for (let i = 0; i < ids.length; i += 8) hashes.push(...await Promise.all(ids.slice(i, i + 8).map(() => hashPassword(password))));
  for (let i = 0; i < ids.length; i += 200)
    sql(ids.slice(i, i + 200).map((id, k) => `UPDATE security.UserAccount SET CredentialHash='${hashes[i + k]}',CredentialScheme='AspNetCore.Identity.V3',MustChangePassword=0,PasswordChangedAtUtc=SYSUTCDATETIME(),FailedSignInCount=0,LockedUntilUtc=NULL WHERE UserId='${id}';`).join("\n"));
  log(`passwords: ${ids.length} accounts (${Date.now() - started} ms)`);

  // ---- The principal's work: homeroom teachers and the supervisors' areas.
  const principalClient = client("principal");
  const signed = await principalClient.login("ofuq.principal", password);
  if (signed.status !== 200) throw new Error("principal login: " + signed.status + " " + signed.text.slice(0, 200));
  const homeroom = new Set();
  for (const s of sections) {
    const mine = assignments.filter((a) => a.term === "T1" && a.section === s && !homeroom.has(a.teacher)).sort((a, b) => b.teacher.items.find((x) => x.section === s).periods - a.teacher.items.find((x) => x.section === s).periods);
    if (!mine.length) continue;
    homeroom.add(mine[0].teacher);
    await must("homeroom " + s.code, "/api/homeroom", "POST", { classSectionId: s.id, employeeId: mine[0].teacher.id }, principalClient);
    s.homeroom = mine[0].teacher;
  }
  const supervisorUsers = sql(`SELECT u.Username+'|'+CONVERT(char(36),u.UserId) FROM security.UserAccount u WHERE u.Username LIKE 'ofuq.supervisor.%';`).split(/\s+/).filter(Boolean).map((x) => x.split("|"));
  for (const sv of supervisors) {
    const userId = supervisorUsers.find(([u]) => u === sv.p.username)[1];
    for (const code of sv.subjects) {
      const body = { supervisorId: userId, subjectId: subject[code].id, validFrom: YEAR.start, validTo: YEAR.end, note: "الإشراف على مبحث " + subject[code].name };
      const r = await admin.request(`/api/workflows/supervision-scopes?schoolId=${school}`, "POST", body);
      if (![200, 201].includes(r.status)) await must("supervision " + code, `/api/workflows/supervision-scopes?schoolId=${school}`, "POST", body, principalClient);
    }
  }
  log(`homerooms ${homeroom.size}, supervision scopes ${supervisors.reduce((n, s) => n + s.subjects.length, 0)} (${Date.now() - started} ms)`);

  }

  // ---- The first term's timetable. Teachers and sections form a bipartite graph whose largest degree
  // (a section's 32 periods) is below the week's 35 slots, so an edge colouring with alternating-path swaps
  // always finds a slot free for both. Each section keeps its own classroom. The API checks every lesson.
  const SLOTS = 35, days = [7, 1, 2, 3, 4];
  const busy = new Map(); // node -> Map(slot -> lessonIndex)
  const at = (node) => busy.get(node) || busy.set(node, new Map()).get(node);
  const lessons = [];
  const freeSlot = (node) => { const m = at(node); for (let c = 0; c < SLOTS; c++) if (!m.has(c)) return c; return -1; };
  const t1Assignments = assignments.filter((a) => a.term === "T1");
  for (const a of t1Assignments) {
    const periods = a.teacher.items.find((x) => x.section === a.section).periods;
    for (let k = 0; k < periods; k++) {
      const u = "t:" + a.teacher.id, v = "s:" + a.section.id;
      // Prefer a slot free for both, on a day with fewest periods of this assignment.
      const both = [];
      for (let c = 0; c < SLOTS; c++) if (!at(u).has(c) && !at(v).has(c)) both.push(c);
      let colour;
      if (both.length) {
        const perDay = (c) => lessons.filter((l) => l.assignment === a && Math.floor(l.slot / 7) === Math.floor(c / 7)).length;
        colour = both.sort((x, y) => perDay(x) - perDay(y) || (x % 7) - (y % 7))[0];
      } else {
        const ca = freeSlot(u), cb = freeSlot(v); // ca free at the teacher, cb free at the section
        // Flip the ca/cb alternating path that starts at the section, then ca is free at both.
        let node = v, want = ca, other = cb;
        const path = [];
        while (at(node).has(want)) {
          const li = at(node).get(want); path.push(li);
          const l = lessons[li]; node = l.u === node ? l.v : l.u;
          [want, other] = [other, want];
        }
        for (const li of path) { const l = lessons[li]; at(l.u).delete(l.slot); at(l.v).delete(l.slot); }
        for (const li of path) { const l = lessons[li]; l.slot = l.slot === ca ? cb : ca; }
        for (const li of path) { const l = lessons[li]; at(l.u).set(l.slot, li); at(l.v).set(l.slot, li); }
        colour = ca;
      }
      const li = lessons.push({ assignment: a, u, v, slot: colour }) - 1;
      at(u).set(colour, li); at(v).set(colour, li);
    }
  }
  const unplaced = [], timings = [];
  for (const l of lessons.filter((x) => !skipLessons(x.assignment.teacher))) {
    const began = Date.now();
    const r = await admin.request(T + "/lessons", "POST", { assignmentId: l.assignment.id, dayOfWeek: days[Math.floor(l.slot / 7)], periodId: periodIds[l.slot % 7], roomId: l.assignment.section.room,
      effectiveFrom: TERMS[0].start, effectiveTo: TERMS[0].end, status: "active", note: "الجدول المدرسي للفصل الأول" });
    timings.push(Date.now() - began);
    if (![200, 201].includes(r.status)) unplaced.push(`${l.assignment.teacher.person.username} ${l.assignment.section.code}: ${r.status} ${r.text.slice(0, 160)}`);
  }
  log(`timetable: ${timings.length - unplaced.length}/${lessons.length} lessons (${Date.now() - started} ms)`);

  return { school, org, year, terms, sections, teachers, supervisors, principal: principalPerson, families, children, accounts, unplaced, timings, lessons, periodIds, roomIds, T };
}

function report(result) {
  const lines = ["# مدرسة الأفق النموذجية (مدرسة تجريبية)", "",
    "مدرسة تجريبية بأسماء مخترعة لتجربة عون. كلمة المرور مشتركة لكل الحسابات وهي التي اخترتها، ولا تُكتب هنا.", "",
    "## حساب لكل دور", "", "| الدور | اسم المستخدم | الاسم |", "|---|---|---|",
    `| مسؤول النظام (قسم IT) | \`ofuq.admin\` | إدارة الحسابات والصلاحيات فقط |`,
    `| المدير | \`${result.principal.username}\` | ${result.principal.first[0]} ${result.principal.family[0]} |`,
    ...result.supervisors.map((s) => `| المشرف | \`${s.p.username}\` | ${s.p.first[0]} ${s.p.family[0]} |`),
    ...DEPARTMENT_ACCOUNTS.map(([, username, name, title]) => `| آدمن ${title} | \`${username}\` | ${name} |`)];
  const homeroomT = result.sections.find((s) => s.homeroom)?.homeroom;
  if (homeroomT) lines.push(`| المعلم | \`${homeroomT.person.username}\` | ${homeroomT.person.first[0]} ${homeroomT.person.family[0]} (${D.subjects.find((x) => x[0] === homeroomT.subject)[1]}) |`);
  const fam = result.families.find((f) => f.kids.length >= 2) || result.families[0];
  lines.push(`| الطالب | \`${fam.kids[0].username}\` | ${fam.kids[0].first[0]} ${fam.kids[0].father[0]} ${fam.kids[0].family[0]} (${fam.kids[0].section.name}) |`);
  lines.push(`| ولي الأمر | \`${fam.username}\` | ولي أمر ${fam.kids.map((k) => k.first[0]).join(" و")} |`, "",
    "## المعلمون وأنصبتهم", "", "| المعلم | اسم المستخدم | المادة | النصاب | الشعب |", "|---|---|---|---|---|");
  for (const t of result.teachers) lines.push(`| ${t.person.first[0]} ${t.person.family[0]} | \`${t.person.username}\` | ${D.subjects.find((x) => x[0] === t.subject)[1]} | ${t.load} | ${t.items.map((i) => i.section.name).join("، ")} |`);
  lines.push("", "## الشعب", "", "| الشعبة | الطلاب | مربي الصف |", "|---|---|---|");
  for (const s of result.sections) lines.push(`| ${s.name} | ${result.children.filter((c) => c.section === s).length} | ${s.homeroom ? s.homeroom.person.first[0] + " " + s.homeroom.person.family[0] : "—"} |`);
  lines.push("", `الطلاب: ${result.children.length} · الأسر: ${result.families.length} · المعلمون: ${result.teachers.length}.`,
    "اسم مستخدم الطالب هو حرف s ثم رقمه، واسم مستخدم ولي الأمر اسمه الأول بالإنجليزية ثم العائلة.", "");
  return lines.join("\n");
}

async function main() {
  const harness = process.argv.includes("--harness");
  const at = process.argv.indexOf("--awn");
  if (harness) {
    const { start } = require("../../tests/clean-install/harness.cjs");
    const app = await start({ impersonate: true, port: 5095 });
    try {
      const { client } = require("./http-client.cjs");
      const admin = client(app.base, "admin");
      if ((await admin.login("qa.owner", app.temporaryPassword)).status !== 200) throw new Error("admin login");
      const password = "Ofuq" + crypto.randomBytes(6).toString("hex") + "*#";
      await admin.request("/api/auth/password", "POST", { currentPassword: app.temporaryPassword, newPassword: password });
      const result = await seed({ admin, sql: (q) => sqlFile(app.database, q), password, client: (label) => client(app.base, label) });
      for (const [role, username] of [["principal", result.principal.username], ["supervisor", result.supervisors[0].p.username], ["teacher", result.teachers[0].person.username], ["student", result.children[0].username], ["parent", result.families[0].username]]) {
        const r = await client(app.base, role).login(username, password, { retry: false });
        console.log(`login ${role} ${username}: ${r.status}`);
      }
      if (result.unplaced.length) console.log("unplaced:\n" + result.unplaced.slice(0, 10).join("\n"));
      fs.writeFileSync(path.join(os.tmpdir(), "awn-demo-rehearsal.md"), report(result));
    } catch (e) {
      console.log(app.log().slice(-1500));
      throw e;
    } finally { await app.stop(); }
    return;
  }
  if (at < 0) throw new Error("Use --harness or --awn <base url>");
  const base = process.argv[at + 1], password = process.env.AWN_DEMO_PASSWORD;
  if (!password || password.length < 12) throw new Error("Set AWN_DEMO_PASSWORD (12 characters or more).");
  const sql = (q) => sqlFile("Awn", q);
  if (sql(`SELECT COUNT(*) FROM core.School WHERE Code='${SCHOOL_CODE}';`) !== "0") throw new Error("The demo school already exists in Awn.");
  // The demo's admin seeds the school with every department ('all', migration 070), then keeps IT only.
  if (sql("SELECT COUNT(*) FROM security.UserAccount WHERE NormalizedUsername='OFUQ.ADMIN';") === "0") {
    const hash = await hashPassword(password);
    sql(`DECLARE @id uniqueidentifier=NEWID();
      INSERT security.UserAccount(UserId,Username,NormalizedUsername,CredentialHash,CredentialScheme,Status,MustChangePassword) VALUES(@id,N'ofuq.admin',N'OFUQ.ADMIN','${hash}','AspNetCore.Identity.V3','active',0);
      DECLARE @grant TABLE(Id uniqueidentifier NOT NULL);
      INSERT security.UserRole(UserId,RoleId) OUTPUT INSERTED.UserRoleId INTO @grant SELECT @id,RoleId FROM security.Role WHERE Code='admin';
      INSERT security.UserRoleDepartment(UserRoleId,DepartmentCode) SELECT Id,'all' FROM @grant;
      INSERT audit.AuditEvent(ActionCode,EntityType,EntityId,Outcome,MetadataJson) VALUES('users.create','security.UserAccount',CONVERT(nvarchar(100),@id),'success',N'{"source":"demo-school-seed"}');`);
  }
  const { client } = require("./http-client.cjs");
  const admin = client(base, "admin");
  const signed = await admin.login("ofuq.admin", password);
  if (signed.status !== 200) throw new Error("admin login: " + signed.status + " " + signed.text.slice(0, 200));
  const result = await seed({ admin, sql, password, client: (label) => client(base, label) });
  if (result.unplaced.length) console.log("unplaced:\n" + result.unplaced.join("\n"));
  // Every role sees only its own work: once the school is seeded, ofuq.admin is the school's IT admin.
  sql(`DECLARE @grant uniqueidentifier=(SELECT ur.UserRoleId FROM security.UserRole ur JOIN security.UserAccount u ON u.UserId=ur.UserId JOIN security.Role r ON r.RoleId=ur.RoleId AND r.Code='admin' WHERE u.NormalizedUsername=N'OFUQ.ADMIN' AND ur.Status='active');
    DELETE security.UserRoleDepartment WHERE UserRoleId=@grant;
    INSERT security.UserRoleDepartment(UserRoleId,DepartmentCode) VALUES(@grant,'it');`);
  const out = path.resolve(__dirname, "../../docs/DEMO-SCHOOL-AR.md");
  fs.writeFileSync(out, report(result));
  console.log("report: " + out);
}

if (require.main === module) main().catch((e) => { console.error(e.stack || e); process.exit(1); });
module.exports = { seed, hashPassword, sqlFile };
