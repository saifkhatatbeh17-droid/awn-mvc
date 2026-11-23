// Cursor (keyset) paging: every list walked page by page must equal one ordered SQL read of the same rows:
// same ids, same order, no duplicates, no gaps, including timestamp ties that straddle page boundaries,
// rows inserted or deleted mid-walk, NULL sort keys (draft circulars) and mixed sort directions (attendance).
// Runs in a temporary database as a member of awn_backend (--privileged: developer identity).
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
const numbers = (n) => `(SELECT TOP(${n}) ROW_NUMBER() OVER(ORDER BY (SELECT 1))-1 AS i FROM sys.all_objects a CROSS JOIN sys.all_objects b) n`;
const T0 = "CONVERT(datetime2(3),'2026-10-01T08:00:00')";

(async () => {
  const app = await start({ impersonate: !privileged, port: 5078 });
  try {
    const ids = (query) => app.sql(query).split(/\r?\n/).map((l) => l.trim().toLowerCase()).filter(Boolean);
    async function must(who, label, route, method = "GET", body) {
      const response = await who.request(route, method, body);
      if (![200, 201].includes(response.status)) throw new Error(`Setup step "${label}": ${response.status} ${response.text.slice(0, 300)}`);
      return response;
    }
    const json = (response) => JSON.parse(response.text);

    // ---- school with people, a class per student, and a conversation
    const admin = app.client("admin");
    if ((await admin.login("qa.owner", app.temporaryPassword)).status !== 200) throw new Error("admin login");
    if (!privileged) check("limited identity is really in use", app.impersonated());
    await must(admin, "admin password", "/api/auth/password", "POST", { currentPassword: app.temporaryPassword, newPassword: password() });
    const org = (await must(admin, "organisation", "/api/tenancy/organizations", "POST", { code: "KEYS", name: "مؤسسة الصفحات", countryCode: "JO", status: "active" })).id;
    const newSchool = async (code) => (await must(admin, "school", "/api/tenancy/schools", "POST", { organizationId: org, code, name: "مدرسة " + code, timeZoneId: "Asia/Amman", defaultCulture: "ar-JO", status: "active" })).id;
    const school = await newSchool("A"), otherSchool = await newSchool("B"), people = {};
    for (const [key, role, kind] of [["principal", "principal", "employees"], ["teacher", "teacher", "employees"], ["student", "student", "students"], ["student2", "student", "students"], ["parent", "parent", "guardians"]]) {
      const username = "qa." + key;
      const account = (await must(admin, "account " + key, "/api/admin/users", "POST", { name: "فحص " + key, username, role, scope: "school:" + school })).data;
      const person = { user: account.user.id, client: app.client(key) };
      if ((await person.client.login(username, account.temporaryPassword)).status !== 200) throw new Error("login " + key);
      await must(person.client, "password " + key, "/api/auth/password", "POST", { currentPassword: account.temporaryPassword, newPassword: password() });
      const found = (await must(admin, "candidate", `/api/people/${school}/${kind}/accounts?search=${username}`)).data.records.find((r) => r.username === username);
      person.id = (await must(admin, "profile " + key, `/api/people/${school}/${kind}`, "POST", {
        givenName: "فحص", familyName: key, accountId: found.id, personRevision: found.personRevision,
        ...(kind === "guardians" ? {} : { number: key.toUpperCase(), status: "active", ...(kind === "employees" ? { hireDate: "2025-09-01" } : {}) }),
      })).id;
      people[key] = person;
    }
    const { principal, teacher, student, student2, parent } = people;
    const academic = async (kind, body) => (await must(admin, kind, `/api/academic/${school}/${kind}`, "POST", { ...body, status: "active" })).id;
    const year = await academic("years", { code: "Y", name: "سنة", startDate: "2026-08-01", endDate: "2027-06-30" });
    const stage = await academic("stages", { code: "S", name: "مرحلة", sortOrder: 1 });
    const grade = await academic("grades", { code: "G", name: "صف", stageId: stage, sortOrder: 1 });
    const classes = [], enrolments = [];
    for (const [index, pupil] of [[0, student], [1, student2]]) {
      classes[index] = await academic("classes", { code: "C" + index, name: "شعبة " + index, yearId: year, gradeId: grade, capacity: 20 });
      enrolments[index] = (await must(admin, "enrol", `/api/enrollments/${school}`, "POST", { studentId: pupil.id, yearId: year, classId: classes[index], startDate: "2026-08-01", status: "active" })).id;
    }
    const talk = "/api/communication/" + school;
    const conversation = (await must(principal.client, "conversation", talk + "/conversations", "POST", { subject: "صفحات", participantUserIds: [teacher.user], initialMessage: "بداية" })).id;
    const otherConversation = (await must(principal.client, "conversation 2", talk + "/conversations", "POST", { subject: "أخرى", participantUserIds: [teacher.user], initialMessage: "أخرى" })).id;

    // ---- seed (developer identity): groups of rows share one millisecond so ties cross every page boundary
    const S = `'${school}'`;
    const category = crypto.randomUUID();
    app.sql(`
      INSERT learning.Message(MessageId,SchoolId,ConversationId,SenderUserId,Body,SentAtUtc)
        SELECT NEWID(),${S},'${conversation}',CASE WHEN i%2=0 THEN '${principal.user}' ELSE '${teacher.user}' END,CONCAT(N'رسالة ',i),DATEADD(ms,i/4,${T0}) FROM ${numbers(137)};
      INSERT learning.Circular(CircularId,SchoolId,Title,Body,VersionNo,Status,CreatedByUserId,PublishedAtUtc,CreatedAtUtc)
        SELECT NEWID(),${S},CONCAT(N'تعميم ',i),N'نص',1,CASE WHEN i%3=0 THEN 'draft' ELSE 'published' END,'${principal.user}',
               CASE WHEN i%3=0 THEN NULL ELSE DATEADD(ms,i/5,${T0}) END,DATEADD(ms,i/7,${T0}) FROM ${numbers(61)};
      INSERT operations.BehaviorCategory(BehaviorCategoryId,SchoolId,Code,Name,DefaultPoints) VALUES('${category}',${S},N'K',N'فئة',1);
      INSERT operations.BehaviorEntry(BehaviorEntryId,SchoolId,StudentId,BehaviorCategoryId,Points,Note,RecordedByUserId,OccurredAtUtc,CreatedAtUtc)
        SELECT NEWID(),${S},CASE WHEN i%2=0 THEN '${student.id}' ELSE '${student2.id}' END,'${category}',1,N'قيد','${teacher.user}',DATEADD(ms,i/6,${T0}),DATEADD(ms,i/3,${T0}) FROM ${numbers(83)};
      INSERT operations.Incident(IncidentId,SchoolId,OccurredAtUtc,CreatedAtUtc,CategoryCode,Severity,Summary,ReportedByUserId)
        SELECT NEWID(),${S},DATEADD(ms,i/5,${T0}),DATEADD(ms,i/2,${T0}),'other','low',N'حادثة','${principal.user}' FROM ${numbers(47)};
      INSERT operations.VisitorLog(VisitorLogId,SchoolId,VisitorName,Purpose,HostEmployeeId,ArrivedAtUtc,RecordedByUserId)
        SELECT NEWID(),${S},CONCAT(N'زائر ',i),N'زيارة','${principal.id}',DATEADD(ms,i/4,${T0}),'${principal.user}' FROM ${numbers(53)};
      INSERT health.ClinicEncounter(ClinicEncounterId,SchoolId,StudentId,ClinicianUserId,OccurredAtUtc,Symptoms)
        SELECT NEWID(),${S},'${student.id}','${principal.user}',DATEADD(ms,i/4,${T0}),N'صداع' FROM ${numbers(41)};
      INSERT admissions.Application(ApplicationId,SchoolId,ApplicationNumber,ApplicantPersonId,SchoolYearId,DesiredGradeLevelId,SubmittedAtUtc)
        SELECT NEWID(),${S},CONCAT(N'APP-',i),(SELECT PersonId FROM people.StudentProfile WHERE StudentId='${student.id}'),'${year}','${grade}',DATEADD(ms,i/4,${T0}) FROM ${numbers(45)};
      INSERT operations.ExportJob(ExportJobId,SchoolId,EntityType,FormatCode,RequestedByUserId,CreatedAtUtc)
        SELECT NEWID(),${S},'students','csv','${principal.user}',DATEADD(ms,i/4,${T0}) FROM ${numbers(39)};
      INSERT operations.ImportJob(ImportJobId,SchoolId,SourceSystem,EntityType,FileName,FileHash,TotalRows,CreatedByUserId,CreatedAtUtc)
        SELECT NEWID(),${S},N'csv',N'students',CONCAT(N'f',i,N'.csv'),HASHBYTES('SHA2_256',CONCAT(N'f',i)),0,'${principal.user}',DATEADD(ms,i/4,${T0}) FROM ${numbers(37)};
      INSERT audit.AuditEvent(ActionCode,EntityType,EntityId,Outcome,OrganizationId,SchoolId,ActorUserId,OccurredAtUtc)
        SELECT 'users.updated','security.UserAccount',CONVERT(nvarchar(36),'${teacher.user}'),'success','${org}',${S},'${principal.user}',DATEADD(ms,i/5,${T0}) FROM ${numbers(64)};
      DECLARE @d date='2026-10-01';
      INSERT attendance.AttendanceSession(AttendanceSessionId,SchoolId,SessionDate,SessionType,ClassSectionId,TakenByUserId,Status)
        SELECT NEWID(),${S},DATEADD(day,-(i/2),@d),'student_day',CASE WHEN i%2=0 THEN '${classes[0]}' ELSE '${classes[1]}' END,'${teacher.user}','draft' FROM ${numbers(52)};
      INSERT attendance.StudentAttendance(AttendanceSessionId,SchoolId,EnrollmentId,StatusCode,RecordedByUserId)
        SELECT se.AttendanceSessionId,${S},CASE WHEN se.ClassSectionId='${classes[0]}' THEN '${enrolments[0]}' ELSE '${enrolments[1]}' END,'present','${teacher.user}'
        FROM attendance.AttendanceSession se WHERE se.SchoolId=${S};
      UPDATE attendance.AttendanceSession SET Status='submitted' WHERE SchoolId=${S};`);

    // ---- walk helpers
    async function walk(who, route, limit, { records = (b) => b.data.records, next = (b) => b.data.nextCursor, newestFirstPage = false, between } = {}) {
      const seen = [];
      let cursor = null, pages = 0;
      for (;;) {
        const sep = route.includes("?") ? "&" : "?";
        const response = await who.request(`${route}${sep}limit=${limit}${cursor ? "&cursor=" + encodeURIComponent(cursor) : ""}`);
        if (response.status !== 200) return { error: `${response.status} ${response.text.slice(0, 200)}`, seen };
        const body = json(response);
        let page = records(body).map((r) => String(r.id).toLowerCase());
        if (newestFirstPage) page = page.reverse();
        if (page.length > limit) return { error: "page larger than limit", seen };
        seen.push(...page);
        cursor = next(body);
        pages++;
        if (between) await between(pages);
        if (!cursor || pages > 500) break;
      }
      return { seen, pages };
    }
    function compare(label, result, expected) {
      if (result.error) return check(label, false, result.error);
      const duplicates = result.seen.length - new Set(result.seen).size;
      check(`${label}: no duplicates`, duplicates === 0, duplicates);
      check(`${label}: no gaps (${expected.length} rows)`, result.seen.length === expected.length && expected.every((id) => result.seen.includes(id)), `${result.seen.length} vs ${expected.length}`);
      check(`${label}: exact SQL order`, JSON.stringify(result.seen) === JSON.stringify(expected));
    }

    const base = (area) => `/api/${area}/${school}`;
    const lists = [
      ["messages", principal.client, `${talk}/conversations/${conversation}/messages`, { newestFirstPage: true },
        `SELECT MessageId FROM learning.Message WHERE SchoolId=${S} AND ConversationId='${conversation}' ORDER BY SentAtUtc DESC,MessageId DESC`],
      ["circulars (drafts have NULL publish time)", admin, `${talk}/circulars`, {},
        `SELECT CircularId FROM learning.Circular WHERE SchoolId=${S} ORDER BY ISNULL(PublishedAtUtc,'0001-01-01') DESC,CreatedAtUtc DESC,CircularId DESC`],
      ["behavior entries", admin, base("behavior") + "/entries", {},
        `SELECT BehaviorEntryId FROM operations.BehaviorEntry WHERE SchoolId=${S} ORDER BY OccurredAtUtc DESC,CreatedAtUtc DESC,BehaviorEntryId DESC`],
      ["incidents", admin, base("behavior") + "/incidents", {},
        `SELECT IncidentId FROM operations.Incident WHERE SchoolId=${S} ORDER BY OccurredAtUtc DESC,CreatedAtUtc DESC,IncidentId DESC`],
      ["visitors", admin, base("admissions") + "/visitors", {},
        `SELECT VisitorLogId FROM operations.VisitorLog WHERE SchoolId=${S} ORDER BY ArrivedAtUtc DESC,VisitorLogId DESC`],
      ["applications", admin, base("admissions") + "/applications", {},
        `SELECT ApplicationId FROM admissions.Application WHERE SchoolId=${S} ORDER BY SubmittedAtUtc DESC,ApplicationId DESC`],
      ["clinic encounters", admin, base("clinic") + "/encounters", {},
        `SELECT ClinicEncounterId FROM health.ClinicEncounter WHERE SchoolId=${S} ORDER BY OccurredAtUtc DESC,ClinicEncounterId DESC`],
      ["export jobs", admin, base("integrations") + "/exports", {},
        `SELECT ExportJobId FROM operations.ExportJob WHERE SchoolId=${S} ORDER BY CreatedAtUtc DESC,ExportJobId DESC`],
      ["import jobs", admin, base("integrations") + "/imports", {},
        `SELECT ImportJobId FROM operations.ImportJob WHERE SchoolId=${S} ORDER BY CreatedAtUtc DESC,ImportJobId DESC`],
      ["attendance history (date DESC, ids ASC)", principal.client, `/api/attendance/history?schoolId=${school}&from=2026-08-01&to=2026-10-01`,
        { records: (b) => b.data.records.map((r) => ({ id: r.date + "|" + r.studentId })) },
        `SELECT CONCAT(CONVERT(char(10),se.SessionDate,23),'|',st.StudentId) FROM attendance.StudentAttendance sa JOIN attendance.AttendanceSession se ON se.AttendanceSessionId=sa.AttendanceSessionId JOIN people.StudentEnrollment e ON e.EnrollmentId=sa.EnrollmentId JOIN people.StudentProfile st ON st.StudentId=e.StudentId WHERE sa.SchoolId=${S} ORDER BY se.SessionDate DESC,se.AttendanceSessionId,e.EnrollmentId`],
      ["admin audit log", admin, `/api/admin/audit`, { records: (b) => b.data, next: (b) => b.nextCursor },
        `SELECT AuditEventId FROM audit.AuditEvent ORDER BY OccurredAtUtc DESC,AuditEventId DESC`],
    ];
    for (const [label, who, route, options, order] of lists) {
      const expected = ids(order);
      for (const limit of [1, 7, 50]) {
        if (limit === 1 && expected.length > 70) continue;
        compare(`${label} limit=${limit}`, await walk(who, route, limit, options), expected);
      }
    }

    // ---- role-scoped and filtered walks: the cursor predicate is appended after each role's own filter.
    // Oracle: the same request without a cursor in one page (offset mode, same ORDER BY).
    await must(admin, "family link", `/api/school-links/${school}/guardians`, "POST", { studentId: student.id, guardianId: parent.id, relationshipCode: "father", isPrimaryContact: true, canViewAttendance: true, canViewGrades: true, canViewFinance: true, validFrom: "2026-08-01", status: "active", note: "فحص" });
    const scoped = [
      ["parent: behavior entries of own child", parent.client, base("behavior") + "/entries", 200],
      ["parent: attendance history of own child", parent.client, `/api/attendance/history?schoolId=${school}&from=2026-08-01&to=2026-10-01`, 200],
      ["parent: published circulars only", parent.client, `${talk}/circulars`, 200],
      ["teacher: circulars", teacher.client, `${talk}/circulars`, 200],
      ["student: own positive behavior", student.client, base("behavior") + "/entries", 200],
      ["filter studentId: behavior entries", admin, `${base("behavior")}/entries?studentId=${student2.id}`, 200],
      ["filter status: circulars", admin, `${talk}/circulars?status=published`, 200],
      ["filter status: incidents", admin, `${base("behavior")}/incidents?status=open`, 200],
      ["filter date: visitors", admin, `${base("admissions")}/visitors?date=2026-10-01`, 100],
      ["filter studentId: attendance", principal.client, `/api/attendance/history?schoolId=${school}&studentId=${student2.id}&from=2026-08-01&to=2026-10-01`, 200],
    ];
    for (const [label, who, route, max] of scoped) {
      const isAttendance = route.includes("/attendance/");
      const key = (r) => (isAttendance ? r.date + "|" + r.studentId : String(r.id)).toLowerCase();
      const oracleResponse = await who.request(route + (route.includes("?") ? "&" : "?") + "limit=" + max);
      if (oracleResponse.status !== 200) { check(label + ": oracle request", false, oracleResponse.status + " " + oracleResponse.text.slice(0, 200)); continue; }
      const oracleBody = json(oracleResponse).data;
      const oracle = oracleBody.records.map(key);
      check(`${label}: has rows and fits one oracle page`, oracle.length > 3 && !oracleBody.nextCursor, oracle.length);
      for (const limit of [3, 7]) compare(`${label} limit=${limit}`, await walk(who, route, limit, { records: (b) => b.data.records.map((r) => ({ id: key(r) })) }), oracle);
    }
    const parentRows = json(await parent.client.request(base("behavior") + "/entries?limit=200")).data.records;
    check("parent walk never shows another family's child", parentRows.length > 0 && parentRows.every((r) => r.studentId.toLowerCase() === student.id.toLowerCase()));

    // ---- accuracy under change: rows added at the top and a not-yet-seen row deleted during the walk
    const messages = `${talk}/conversations/${conversation}/messages`;
    const before = ids(lists[0][4]);
    const doomed = before[before.length - 20];
    const mutate = (pages) => {
      if (pages !== 2) return;
      app.sql(`INSERT learning.Message(MessageId,SchoolId,ConversationId,SenderUserId,Body,SentAtUtc) SELECT NEWID(),${S},'${conversation}','${principal.user}',N'جديدة',SYSUTCDATETIME() FROM ${numbers(5)};
               DELETE learning.Message WHERE MessageId='${doomed}';`);
    };
    compare("messages under concurrent change (cursor)", await walk(principal.client, messages, 10, { newestFirstPage: true, between: mutate }), before.filter((id) => id !== doomed));
    // The same change against offset paging repeats rows: this is what cursor paging removes.
    const offsetSeen = [];
    const behaviorRoute = base("behavior") + "/entries";
    for (let offset = 0; ; offset += 10) {
      const body = json(await admin.request(`${behaviorRoute}?limit=10&offset=${offset}`));
      offsetSeen.push(...body.data.records.map((r) => r.id));
      if (offset === 10) app.sql(`INSERT operations.BehaviorEntry(BehaviorEntryId,SchoolId,StudentId,BehaviorCategoryId,Points,Note,RecordedByUserId,OccurredAtUtc) SELECT NEWID(),${S},'${student.id}','${category}',1,N'جديد','${teacher.user}',SYSUTCDATETIME() FROM ${numbers(4)};`);
      if (body.data.records.length < 10) break;
    }
    check("offset paging under the same change repeats rows (baseline the cursor fixes)", offsetSeen.length - new Set(offsetSeen).size === 4, offsetSeen.length - new Set(offsetSeen).size);

    // ---- first page shows the newest messages (offset 0 used to return the oldest 50)
    const latest = json(await principal.client.request(messages)).data;
    const newest = ids(`SELECT TOP(1) MessageId FROM learning.Message WHERE ConversationId='${conversation}' ORDER BY SentAtUtc DESC,MessageId DESC`)[0];
    check("messages: first page ends with the newest message", latest.records.at(-1)?.id.toLowerCase() === newest);
    check("messages: first page is chronological", latest.records.every((r, i, a) => i === 0 || Date.parse(a[i - 1].sentAt) <= Date.parse(r.sentAt)));
    check("messages: first page offers older messages", typeof latest.nextCursor === "string");

    // ---- cursor validation and scope binding
    const cursorOf = async (who, route) => json(await who.request(route + (route.includes("?") ? "&" : "?") + "limit=3")).data?.nextCursor;
    const mc = await cursorOf(principal.client, messages);
    const status = async (who, route) => (await who.request(route)).status;
    check("garbage cursor is 400", await status(principal.client, `${messages}?cursor=not-a-cursor`) === 400);
    check("oversized cursor is 400", await status(principal.client, `${messages}?cursor=${"A".repeat(600)}`) === 400);
    check("cursor of another conversation is 400", await status(principal.client, `${talk}/conversations/${otherConversation}/messages?cursor=${encodeURIComponent(mc)}`) === 400);
    check("cursor with offset is 400", await status(principal.client, `${messages}?offset=3&cursor=${encodeURIComponent(mc)}`) === 400);
    const bc = await cursorOf(admin, behaviorRoute);
    check("cursor reused with another filter is 400", await status(admin, `${behaviorRoute}?studentId=${student.id}&cursor=${encodeURIComponent(bc)}`) === 400);
    check("cursor reused for another school is 400", await status(admin, `/api/behavior/${otherSchool}/entries?cursor=${encodeURIComponent(bc)}`) === 400);
    check("cursor does not bypass membership", [403, 404].includes(await status(parent.client, `${messages}?cursor=${encodeURIComponent(mc)}`)));
    const tampered = Buffer.from(JSON.stringify({ S: "x", K: ["1", "00000000000000000000000000000000"] })).toString("base64url");
    check("forged cursor is 400", await status(principal.client, `${messages}?cursor=${tampered}`) === 400);
    const cursorPage = json(await admin.request(`${behaviorRoute}?limit=5&cursor=${encodeURIComponent(bc)}`)).data;
    check("cursor pages skip COUNT(*)", cursorPage.total === null);
    check("first page keeps total for existing screens", typeof json(await admin.request(`${behaviorRoute}?limit=5`)).data.total === "number");
    check("audit log default request (as the admin screen sends it) is served", await status(admin, "/api/admin/audit") === 200);
    check("no hidden key columns leak", !/__k\d/.test(JSON.stringify(cursorPage)));

    // ---- speed at volume: 100,000 messages in one conversation; a deep page must cost what the first page costs
    const VOLUME = 100000;
    app.sql(`INSERT learning.Message(MessageId,SchoolId,ConversationId,SenderUserId,Body,SentAtUtc)
      SELECT NEWID(),${S},'${otherConversation}','${principal.user}',N'نص رسالة للاختبار',DATEADD(ms,-(i/3),${T0}) FROM ${numbers(VOLUME)};
      UPDATE STATISTICS learning.Message;`);
    const deep = app.sql(`SELECT CONCAT(DATEDIFF_BIG(microsecond,'0001-01-01',SentAtUtc)*10,'|',REPLACE(LOWER(CONVERT(char(36),MessageId)),'-','')) FROM learning.Message WHERE ConversationId='${otherConversation}' ORDER BY SentAtUtc DESC,MessageId DESC OFFSET ${VOLUME - 1000} ROWS FETCH NEXT 1 ROWS ONLY;`).trim().split("|");
    const scopeHash = crypto.createHash("sha256").update(`awn.keyset.v1|comm.messages|${school}|${otherConversation}`).digest().subarray(0, 12).toString("base64");
    const deepCursor = Buffer.from(JSON.stringify({ S: scopeHash, K: deep })).toString("base64url");
    const volumeRoute = `${talk}/conversations/${otherConversation}/messages`;
    const timed = async (route) => { const t = process.hrtime.bigint(); const r = await principal.client.request(route); return { r, ms: Number(process.hrtime.bigint() - t) / 1e6 }; };
    await timed(volumeRoute + "?limit=50"); // warm-up
    const first = await timed(volumeRoute + "?limit=50");
    const deepPage = await timed(`${volumeRoute}?limit=50&cursor=${encodeURIComponent(deepCursor)}`);
    const deepOffset = await timed(`${volumeRoute}?limit=50&offset=${VOLUME - 1000}`);
    check("deep cursor page is served", deepPage.r.status === 200 && json(deepPage.r).data.records.length === 50, deepPage.r.text.slice(0, 200));
    const reads = (query) => {
      const out = app.sql(`SET STATISTICS IO ON; ${query}`);
      return [...out.matchAll(/Table '(\w+)'\. Scan count \d+, logical reads (\d+)/g)].reduce((s, m) => s + Number(m[2]), 0);
    };
    const shape = (where, tail) => `SELECT m.MessageId,m.Body,m.SentAtUtc,COALESCE(NULLIF(LTRIM(RTRIM(CONCAT(p.GivenName,N' ',p.FamilyName))),N''),u.Username) FROM learning.Message m JOIN security.UserAccount u ON u.UserId=m.SenderUserId LEFT JOIN people.Person p ON p.PersonId=u.PersonId WHERE m.SchoolId=${S} AND m.ConversationId='${otherConversation}'${where} ORDER BY m.SentAtUtc DESC,m.MessageId DESC ${tail};`;
    const [ticks, guid] = deep;
    const at = `DATEADD(ms,(${ticks}/10000)%86400000,DATEADD(day,${ticks}/864000000000,CONVERT(datetime2(3),'0001-01-01')))`;
    const g = guid.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
    const firstReads = reads(shape("", "OFFSET 0 ROWS FETCH NEXT 51 ROWS ONLY"));
    const deepReads = reads(shape(` AND (m.SentAtUtc <= ${at} AND (m.SentAtUtc < ${at} OR (m.SentAtUtc = ${at} AND m.MessageId < '${g}')))`, "OFFSET 0 ROWS FETCH NEXT 51 ROWS ONLY"));
    const offsetReads = reads(shape("", `OFFSET ${VOLUME - 1000} ROWS FETCH NEXT 51 ROWS ONLY`));
    console.log(`volume ${VOLUME}: logical reads first=${firstReads} cursor-deep=${deepReads} offset-deep=${offsetReads}; API ms first=${first.ms.toFixed(1)} cursor-deep=${deepPage.ms.toFixed(1)} offset-deep=${deepOffset.ms.toFixed(1)}`);
    check("deep cursor page reads about as much as the first page", deepReads > 0 && deepReads <= firstReads * 2 + 20, { firstReads, deepReads });
    check("deep offset page is the slow path the cursor avoids", offsetReads > deepReads * 10, { offsetReads, deepReads });

    // ---- audit log at volume (its query joins ~25 lookup tables per row)
    app.sql(`INSERT audit.AuditEvent(ActionCode,EntityType,EntityId,Outcome,OrganizationId,SchoolId,ActorUserId,OccurredAtUtc)
      SELECT 'users.updated','security.UserAccount',CONVERT(nvarchar(36),'${teacher.user}'),'success','${org}',${S},'${principal.user}',DATEADD(ms,-(i/3),${T0}) FROM ${numbers(VOLUME)};
      UPDATE STATISTICS audit.AuditEvent;`);
    const ownerId = ids("SELECT UserId FROM security.UserAccount WHERE Username='qa.owner'")[0];
    const auditDeep = app.sql(`SELECT CONCAT(DATEDIFF_BIG(microsecond,'0001-01-01',OccurredAtUtc)*10,'|',AuditEventId) FROM audit.AuditEvent ORDER BY OccurredAtUtc DESC,AuditEventId DESC OFFSET ${VOLUME - 1000} ROWS FETCH NEXT 1 ROWS ONLY;`).trim().split("|");
    const auditHash = crypto.createHash("sha256").update(`awn.keyset.v1|admin.audit|${ownerId}`).digest().subarray(0, 12).toString("base64");
    const auditCursor = Buffer.from(JSON.stringify({ S: auditHash, K: auditDeep })).toString("base64url");
    const adminTimed = async (route) => { const t = process.hrtime.bigint(); const r = await admin.request(route); return { r, ms: Number(process.hrtime.bigint() - t) / 1e6 }; };
    await adminTimed("/api/admin/audit?limit=50");
    const auditFirst = await adminTimed("/api/admin/audit?limit=50");
    const auditDeepPage = await adminTimed(`/api/admin/audit?limit=50&cursor=${encodeURIComponent(auditCursor)}`);
    const deepRows = auditDeepPage.r.status === 200 ? json(auditDeepPage.r).data : [];
    console.log(`audit ${VOLUME}+: API ms first=${auditFirst.ms.toFixed(1)} cursor-deep=${auditDeepPage.ms.toFixed(1)}`);
    check("audit deep cursor page is served", deepRows.length === 50, auditDeepPage.r.text.slice(0, 200));
    check("audit deep page is not slower than 5x the first page", auditDeepPage.ms <= Math.max(auditFirst.ms * 5, 250), { first: auditFirst.ms, deep: auditDeepPage.ms });
  } catch (error) {
    failed.push("crash");
    console.error(error);
    console.error(app.log().slice(-3000));
  } finally {
    await app.stop();
  }
  console.log(`\n${passed} passed, ${failed.length} failed${failed.length ? ": " + failed.join(", ") : ""}`);
  process.exitCode = failed.length ? 1 : 0;
})().catch((error) => { console.error(error); process.exitCode = 1; });
