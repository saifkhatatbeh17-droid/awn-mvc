// One school day in «مدرسة الأفق النموذجية», carried out the way the school's people would do it, each through
// their own account and Awn's own API. Every action is logged; a refused action is recorded as a finding and the
// day carries on. Run it once per real school day:
//
//   AWN_DEMO_PASSWORD=... node scripts/demo/school-day.cjs --base http://localhost:5065 --db Awn
//
// The day is the school's current date (Asia/Amman). Re-running the same day skips what is already done.
"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { client } = require("./http-client.cjs");

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i < 0 ? fallback : process.argv[i + 1]; };
const base = arg("--base", "http://localhost:5065"), database = arg("--db", "Awn");
const only = arg("--only", null)?.split(",");
const password = process.env.AWN_DEMO_PASSWORD;
if (!password) throw new Error("Set AWN_DEMO_PASSWORD.");
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Amman" }).format(new Date());
const isoDay = (d) => ((new Date(d + "T00:00:00Z").getUTCDay() + 6) % 7) + 1; // Monday 1 … Sunday 7
const addDays = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
// Jordan keeps UTC+3 all year (since 2022).
const local = (d, hm) => `${d}T${hm}:00+03:00`;

// Deterministic per day, so a rerun of the same day makes the same choices.
let state = Number(today.replace(/-/g, ""));
const random = () => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (list) => list[Math.floor(random() * list.length)];
const sample = (list, n) => { const copy = [...list], out = []; while (copy.length && out.length < n) out.push(copy.splice(Math.floor(random() * copy.length), 1)[0]); return out; };

function sql(query) {
  const file = path.join(os.tmpdir(), `awn-day-${crypto.randomBytes(4).toString("hex")}.sql`);
  fs.writeFileSync(file, "SET NOCOUNT ON;\n" + query, "utf8");
  // Output goes to a file: on the console sqlcmd turns Arabic text into question marks.
  const out = file + ".out";
  try {
    execFileSync("sqlcmd", ["-S", "localhost", "-E", "-C", "-b", "-I", "-f", "i:65001,o:65001", "-y", "0", "-d", database, "-i", file, "-o", out], { windowsHide: true, maxBuffer: 64e6 });
    return fs.readFileSync(out, "utf8").replace(/^﻿/, "").split(/\r?\n/).filter((line) => !/^JSON_F52E2B61|^-+$/.test(line.trim())).join("").trim();
  } finally { fs.rmSync(file, { force: true }); fs.rmSync(out, { force: true }); }
}
// SQL Server writes uniqueidentifiers in upper case and the API in lower case; compare them in one case.
const json = (query) => JSON.parse(sql(query) || "[]", (k, v) => typeof v === "string" && /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/i.test(v) ? v.toLowerCase() : v);

// ---- Steps already finished for this database (setup once, daily steps once per date).
// Kept beside Awn's other local files (the temp folder can be cleared between days).
const stateDir = path.join(process.env.LOCALAPPDATA || os.homedir(), "Awn", "demo");
fs.mkdirSync(stateDir, { recursive: true });
const stateFile = path.join(stateDir, `school-day-state-${database}.json`);
const done = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, "utf8")) : {};
const finished = (key) => Boolean(done[key]);
const finish = (key, value = true) => { done[key] = value; fs.writeFileSync(stateFile, JSON.stringify(done, null, 1)); };

// ---- Findings: every action, its role and outcome.
const log = [];
async function act(module, role, label, fn) {
  const began = Date.now();
  try {
    const result = await fn();
    log.push({ module, role, label, ok: true, ms: Date.now() - began });
    return result;
  } catch (e) {
    log.push({ module, role, label, ok: false, ms: Date.now() - began, error: String(e.message).slice(0, 400) });
    return undefined;
  }
}
const sessions = new Map();
async function as(username) {
  if (sessions.has(username)) return sessions.get(username);
  const c = client(base, username);
  const r = await c.login(username, password);
  if (r.status !== 200) throw new Error(`login ${username}: ${r.status}`);
  sessions.set(username, c);
  return c;
}
async function call(username, route, method = "GET", body) {
  const c = await as(username);
  const r = await c.request(route, method, body);
  if (![200, 201].includes(r.status)) throw new Error(`${method} ${route.replace(/[0-9a-f-]{36}/g, ":id")} → ${r.status} ${JSON.parse(r.text || "{}").message || r.text.slice(0, 200)}`);
  return JSON.parse(r.text || "{}").data;
}

// ---- The school as it stands in the database.
function context() {
  const [s] = json(`SELECT CONVERT(char(36),s.SchoolId) school,CONVERT(char(36),y.SchoolYearId) year,
      (SELECT CONVERT(char(36),TermId) id,Code code,StartDate startDate,EndDate endDate FROM core.AcademicTerm WHERE SchoolYearId=y.SchoolYearId ORDER BY SequenceNo FOR JSON PATH) terms
    FROM core.School s JOIN core.SchoolYear y ON y.SchoolId=s.SchoolId AND y.Status='active' WHERE s.Code='OFUQ' FOR JSON PATH;`);
  if (!s) throw new Error("The demo school is not in " + database);
  const school = s.school;
  const people = json(`SELECT u.Username username,CONVERT(char(36),u.UserId) userId,r.Code role,CONVERT(char(36),e.EmployeeId) employeeId,CONVERT(char(36),st.StudentId) studentId,CONVERT(char(36),g.GuardianId) guardianId,CONVERT(char(36),u.PersonId) personId,
      p.GivenName given,p.FamilyName family
    FROM security.UserAccount u JOIN security.UserRole ur ON ur.UserId=u.UserId AND ur.SchoolId='${school}' AND ur.Status='active' JOIN security.Role r ON r.RoleId=ur.RoleId JOIN people.Person p ON p.PersonId=u.PersonId
    LEFT JOIN people.EmployeeProfile e ON e.PersonId=u.PersonId AND e.SchoolId='${school}' LEFT JOIN people.StudentProfile st ON st.PersonId=u.PersonId AND st.SchoolId='${school}' LEFT JOIN people.GuardianProfile g ON g.PersonId=u.PersonId
    FOR JSON PATH;`);
  const sections = json(`SELECT CONVERT(char(36),c.ClassSectionId) id,c.Code code,c.Name name,CONVERT(char(36),c.GradeLevelId) gradeId,(SELECT CONVERT(char(36),StageId) FROM academic.GradeLevel WHERE GradeLevelId=c.GradeLevelId) stageId,
      (SELECT TOP 1 u.Username FROM academic.HomeroomAssignment h JOIN people.EmployeeProfile e ON e.EmployeeId=h.EmployeeId JOIN security.UserAccount u ON u.PersonId=e.PersonId WHERE h.ClassSectionId=c.ClassSectionId AND h.Status='active') homeroom,
      (SELECT CONVERT(char(36),n.EnrollmentId) enrollmentId,CONVERT(char(36),n.StudentId) studentId,u.Username username,
          (SELECT TOP 1 gu.Username FROM people.StudentGuardian sg JOIN people.GuardianProfile gp ON gp.GuardianId=sg.GuardianId JOIN security.UserAccount gu ON gu.PersonId=gp.PersonId WHERE sg.StudentId=n.StudentId AND sg.Status='active') guardian
        FROM people.StudentEnrollment n JOIN people.StudentProfile sp ON sp.StudentId=n.StudentId JOIN security.UserAccount u ON u.PersonId=sp.PersonId
        WHERE n.ClassSectionId=c.ClassSectionId AND n.Status='active' ORDER BY u.Username FOR JSON PATH) students
    FROM academic.ClassSection c WHERE c.SchoolId='${school}' AND c.SchoolYearId='${s.year}' AND c.Status='active' ORDER BY c.Code FOR JSON PATH;`);
  const teaching = json(`SELECT CONVERT(char(36),a.TeachingAssignmentId) id,CONVERT(char(36),a.ClassSectionId) sectionId,CONVERT(char(36),a.TermId) termId,CONVERT(char(36),a.EmployeeId) employeeId,
      CONVERT(char(36),a.SubjectId) subjectId,su.Code subject,su.Name subjectName,u.Username teacher,a.WeeklyPeriods weekly
    FROM academic.TeachingAssignment a JOIN academic.Subject su ON su.SubjectId=a.SubjectId JOIN people.EmployeeProfile e ON e.EmployeeId=a.EmployeeId JOIN security.UserAccount u ON u.PersonId=e.PersonId
    WHERE a.SchoolId='${school}' AND a.Status='active' FOR JSON PATH;`);
  const lessons = json(`SELECT CONVERT(char(36),l.TimetableLessonId) id,CONVERT(char(36),l.TeachingAssignmentId) assignmentId,l.DayOfWeek day,p.SequenceNo period,CONVERT(varchar(5),p.StartTime) startTime
    FROM academic.TimetableLesson l JOIN academic.PeriodDefinition p ON p.PeriodId=l.PeriodId
    WHERE l.SchoolId='${school}' AND l.Status='active' AND '${today}' BETWEEN l.EffectiveFrom AND COALESCE(l.EffectiveTo,'99991231') FOR JSON PATH;`);
  const scopes = json(`SELECT u.Username supervisor,CONVERT(char(36),x.SubjectId) subjectId FROM academic.SupervisionScope x JOIN security.UserAccount u ON u.UserId=x.SupervisorUserId
    WHERE x.SchoolId='${school}' AND x.Status='active' AND x.SubjectId IS NOT NULL FOR JSON PATH;`);
  return { ...s, people, sections, teaching, lessons, scopes };
}

// ---- The day.
async function main() {
  const ctx = context();
  const S = ctx.school, term = ctx.terms.find((t) => today >= t.startDate && today <= t.endDate) || ctx.terms[0];
  const byRole = (r) => ctx.people.filter((p) => p.role === r);
  // Each department works from its own account (the admin is IT only); payroll is approved by a second person.
  const admin = "ofuq.admin", principal = "ofuq.principal";
  const hr = "ofuq.hr", finance = "ofuq.finance", financeManager = "ofuq.finance.manager", services = "ofuq.services", admissions = "ofuq.admissions";
  const supervisors = byRole("supervisor").map((p) => p.username);
  const teachers = byRole("teacher");
  const day = isoDay(today);
  const teachingById = new Map(ctx.teaching.map((t) => [t.id, t]));
  const todays = ctx.lessons.filter((l) => l.day === day && teachingById.get(l.assignmentId)?.termId === term.id)
    .map((l) => ({ ...l, teaching: teachingById.get(l.assignmentId) })).sort((a, b) => a.period - b.period);
  const sectionById = new Map(ctx.sections.map((s) => [s.id, s]));
  console.log(`${today} (day ${day}): ${ctx.sections.length} sections, ${teachers.length} teachers, ${todays.length} lessons today`);
  if (day === 5 || day === 6) console.log("Friday and Saturday are not school days; only the office work runs.");
  const run = (m) => !only || only.includes(m);

  // Today's absentees and late arrivals, the same in the morning register and in lessons.
  const absent = new Set(), late = new Set(), excused = new Map();
  for (const s of ctx.sections) for (const st of s.students || []) {
    const r = random();
    if (r < 0.035) absent.add(st.enrollmentId); else if (r < 0.06) late.add(st.enrollmentId); else if (r < 0.07) excused.set(st.enrollmentId, pick(["مراجعة طبية", "ظرف عائلي", "سفر مع العائلة"]));
  }
  const mark = (id) => absent.has(id) ? { status: "absent", reason: null } : late.has(id) ? { status: "late", reason: null } : excused.has(id) ? { status: "excused", reason: excused.get(id) } : { status: "present", reason: null };

  // 1) Staff sign in (the admin keeps the staff register).
  if (run("staff")) {
    const staff = ctx.people.filter((p) => p.employeeId);
    const lateStaff = new Set(sample(staff, 2).map((p) => p.employeeId));
    for (const p of staff)
      await act("حضور الموظفين", "الموارد البشرية", p.username, async () => {
        const list = await call(hr, `/api/attendance/staff?schoolId=${S}&date=${today}&limit=200`);
        const row = (list.records || list.items || []).find((r) => (r.employeeId || r.id) === p.employeeId);
        if (row?.status && row.status !== "not_recorded" && row.revision && row.recorded !== false && row.clockIn) return "done";
        const isLate = lateStaff.has(p.employeeId);
        return call(hr, `/api/attendance/staff/${p.employeeId}?schoolId=${S}&date=${today}`, "PUT",
          { status: isLate ? "late" : "present", revision: row?.revision ?? null, clockIn: local(today, isLate ? "07:52" : pick(["07:10", "07:15", "07:20", "07:25"])), clockOut: null, note: isLate ? "تأخر بسبب الازدحام" : "دوام" });
      });
  }

  // 2) The morning register: each homeroom teacher, for their own section.
  if (run("register")) for (const s of ctx.sections)
    await act("الحضور الصباحي", "مربي الصف", s.name, async () => {
      const reg = await call(s.homeroom, `/api/attendance/classes/${s.id}?date=${today}&schoolId=${S}`);
      if (reg.status && !["new", "draft"].includes(reg.status)) return "done";
      return call(s.homeroom, `/api/attendance/classes/${s.id}?date=${today}&schoolId=${S}`, "PUT",
        { revision: reg.revision, action: "submit", note: "الحضور الصباحي", records: reg.records.map((r) => ({ enrollmentId: r.enrollmentId, ...mark(r.enrollmentId) })) });
    });

  // 3) Every lesson's register, by its teacher.
  if (run("lessons")) for (const l of todays)
    await act("حضور الحصص", "المعلم", `${sectionById.get(l.teaching.sectionId).name} · ${l.teaching.subjectName} · ح${l.period}`, async () => {
      const route = `/api/attendance/lessons/${l.id}?date=${today}&schoolId=${S}`;
      const reg = await call(l.teaching.teacher, route);
      if (reg.status && !["new", "draft"].includes(reg.status)) return "done";
      return call(l.teaching.teacher, route, "PUT", { revision: reg.revision, action: "submit", note: "حضور الحصة",
        records: reg.records.map((r) => { const m = mark(r.enrollmentId); return { enrollmentId: r.enrollmentId, status: m.status === "late" && l.period > 1 ? "present" : m.status, reason: m.reason }; }) });
    });

  // 4) The principal approves the morning registers.
  if (run("register")) for (const s of ctx.sections)
    await act("اعتماد الحضور", "المدير", s.name, async () => {
      const reg = await call(principal, `/api/attendance/classes/${s.id}?date=${today}&schoolId=${S}`);
      if (reg.status !== "submitted") return reg.status;
      return call(principal, `/api/attendance/classes/${s.id}/decision?date=${today}&schoolId=${S}`, "POST", { revision: reg.revision, action: "lock", note: "اعتماد الحضور الصباحي" });
    });

  const helpers = { act, call, pick, sample, local, addDays, isoDay, today, finished, finish, done };
  const school = { ctx, S, term, admin, principal, hr, finance, financeManager, services, admissions, supervisors, teachers, todays, sectionById, absent, run };
  for (const part of ["./school-day-teaching.cjs", "./school-day-office.cjs"])
    try { await require(part)(school, helpers); }
    catch (e) { log.push({ module: "خطأ في السكربت", role: "", label: part, ok: false, ms: 0, error: String(e.stack || e).slice(0, 400) }); }

  fs.writeFileSync(path.join(os.tmpdir(), `awn-day-${today}.json`), JSON.stringify(log, null, 1));
  const failed = log.filter((x) => !x.ok);
  const byModule = {};
  for (const x of log) { const m = (byModule[x.module] ||= { ok: 0, failed: 0, ms: 0 }); x.ok ? m.ok++ : m.failed++; m.ms += x.ms; }
  for (const [m, v] of Object.entries(byModule)) console.log(`${m}: ${v.ok} ok, ${v.failed} failed (${Math.round(v.ms / Math.max(v.ok + v.failed, 1))} ms each)`);
  const distinct = new Map();
  for (const f of failed) { const k = f.module + " | " + f.error.replace(/[0-9a-f-]{36}/g, ":id"); distinct.set(k, (distinct.get(k) || 0) + 1); }
  for (const [k, n] of distinct) console.log(`FINDING ×${n}: ${k}`);
}

main().catch((e) => { console.error(e.stack || e); process.exit(1); });
