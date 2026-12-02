// The teaching day after attendance: homework, behaviour, the clinic, communication, staff leave with cover,
// supervision visits and reception. Called by school-day.cjs with the school's context and its helpers.
"use strict";
const crypto = require("node:crypto");

module.exports = async function teachingDay(school, h) {
  const { ctx, S, admin, principal, hr, services, admissions, supervisors, teachers, todays, sectionById, absent, run } = school;
  const { act, call, pick, sample, local, addDays, isoDay, today, finished, finish, done } = h;
  const user = (username) => ctx.people.find((p) => p.username === username);
  const list = (x) => x?.records || x?.items || (Array.isArray(x) ? x : []);
  const L = `/api/learning/${S}`, C = `/api/communication/${S}`, B = `/api/behavior/${S}`, H = `/api/clinic/${S}`, W = "/api/workflows";
  const present = (st) => !absent.has(st.enrollmentId);
  const tomorrow = isoDay(today) === 4 ? addDays(today, 3) : addDays(today, 1); // Thursday → Sunday

  // 5) Homework: a teacher in about fifteen of today's lessons sets one, due in two days.
  if (run("homework") && !finished("homework:" + today)) {
    const titles = { ARB: "تعبير كتابي: وصف رحلة مدرسية", ENG: "Workbook page 34: reading questions", MATH: "حل تمارين الدرس صفحة 58", SCI: "تقرير قصير عن دورة الماء في الطبيعة",
      ISL: "حفظ الآيات المقررة وتفسير الكلمات", SOC: "خريطة صامتة لمحافظات الأردن", PHY: "مسائل الحركة بتسارع ثابت", CHEM: "موازنة المعادلات الكيميائية", BIO: "رسم الخلية النباتية وتسمية أجزائها",
      HIST: "ملخص الثورة العربية الكبرى", GEO: "تحليل جدول السكان", CS: "خوارزمية لحساب المعدل", EARTH: "أنواع الصخور", VOC: "تصميم بطاقة معايدة", ART: "لوحة بالألوان المائية", PE: "برنامج تمارين منزلية" };
    const chosen = [...new Map(sample(todays, 30).map((l) => [l.teaching.id, l])).values()].slice(0, 15);
    const published = [];
    for (const l of chosen) {
      const t = l.teaching, section = sectionById.get(t.sectionId);
      const item = await act("الواجبات", "المعلم", `${section.name} · ${t.subjectName}`, async () => {
        const id = crypto.randomUUID(), due = addDays(today, 2);
        const saved = await call(t.teacher, L + "/assignments", "POST", { id, teachingAssignmentId: t.id, title: titles[t.subject] || "واجب " + t.subjectName,
          instructions: "حلّ الواجب في الدفتر ثم أرسل الإجابة هنا قبل الموعد.", dueAt: local(due, "22:00"), dueAtLocal: `${due}T22:00`, maximumScore: 10, allowLate: true, fileIds: [], revision: null });
        await call(t.teacher, `${L}/assignments/${saved?.id || id}/decision`, "POST", { action: "publish", revision: saved?.revision });
        return { id: saved?.id || id, teacher: t.teacher, section };
      });
      if (item) published.push(item);
    }
    // Students who came today hand in about half the homework the same evening.
    for (const hw of published) for (const st of sample(hw.section.students.filter(present), Math.ceil(hw.section.students.length * 0.45)))
      await act("تسليم الواجبات", "الطالب", st.username, async () => {
        const sub = await call(st.username, `${L}/assignments/${hw.id}/submission`);
        return call(st.username, `${L}/assignments/${hw.id}/submission`, "PUT", { revision: sub?.revision ?? sub?.submission?.revision ?? null,
          text: pick(["حللت جميع الأسئلة في الدفتر.", "أرفقت الحل كما طلب المعلم.", "هذه إجابتي مع خطوات الحل."]), fileIds: [], submit: true });
      });
    // Each teacher marks a few submissions straight away.
    for (const hw of published)
      await act("تصحيح الواجبات", "المعلم", hw.section.name, async () => {
        const detail = await call(hw.teacher, `${L}/assignments/${hw.id}`);
        const subs = list(detail.submissions || detail).filter((x) => x.status === "submitted").slice(0, 4);
        if (!subs.length) throw new Error("لا تظهر التسليمات للمعلم: " + JSON.stringify(Object.keys(detail || {})));
        for (const x of subs) await call(hw.teacher, `${L}/assignments/${hw.id}/submissions/${x.id}/review`, "POST",
          { revision: x.revision, action: "grade", score: pick([7, 8, 9, 10]), feedback: pick(["أحسنت، عمل مرتب.", "إجابة جيدة، راجع السؤال الأخير.", "ممتاز!"]) });
        return subs.length;
      });
    finish("homework:" + today, published.length);
  }

  // 6) Behaviour: categories once, then the day's notes by teachers and one incident.
  if (run("behavior")) {
    let categories = list(await act("السلوك", "المدير", "قائمة فئات السلوك", () => call(principal, B + "/categories")));
    if (!categories.length) {
      for (const [code, name, points] of [["PARTICIPATION", "مشاركة صفية متميزة", 2], ["HELPING", "مساعدة الزملاء", 3], ["LATE_CLASS", "تأخر عن الحصة", -1], ["NO_HOMEWORK", "عدم حل الواجب", -2], ["DISRUPTION", "إزعاج في الصف", -3]])
        await act("السلوك", "المدير", "فئة " + name, () => call(principal, B + "/categories", "POST", { id: null, code, name, defaultPoints: points, status: "active" }));
      categories = list(await act("السلوك", "المدير", "قائمة فئات السلوك", () => call(principal, B + "/categories")));
    }
    if (!finished("behavior:" + today) && categories.length) {
      for (const l of sample(todays, 12)) {
        const section = sectionById.get(l.teaching.sectionId), st = pick(section.students.filter(present)), cat = pick(categories);
        await act("السلوك", "المعلم", `${cat.name} · ${st.username}`, () => call(l.teaching.teacher, B + "/entries", "POST",
          { studentId: st.studentId, categoryId: cat.id, points: cat.defaultPoints, note: cat.defaultPoints > 0 ? "تميز اليوم في الحصة" : "تم التنبيه شفهياً قبل التسجيل", occurredAt: local(today, String(7 + l.period).padStart(2, "0") + ":30") }));
      }
      const s1 = pick(ctx.sections.filter((x) => Number(x.code.slice(1, 3)) >= 7)), [a, b] = sample(s1.students.filter(present), 2);
      await act("السلوك", "المدير", "حادثة: مشادة في الاستراحة", () => call(principal, B + "/incidents", "POST", { occurredAt: local(today, "10:20"), categoryCode: "conflict", severity: "medium",
        summary: "مشادة كلامية بين طالبين في الاستراحة، تدخل المناوب وفض الخلاف.", followUp: "استدعاء ولي الأمر وجلسة مع المرشد", confidentiality: "school",
        parties: [{ personId: user(a.username).personId, partyRole: "student", notes: null }, { personId: user(b.username).personId, partyRole: "student", notes: null }] }));
      finish("behavior:" + today);
    }
  }

  // 7) The clinic: medical profiles once, then the day's visits.
  if (run("clinic")) {
    const students = ctx.sections.flatMap((x) => x.students);
    if (!finished("clinic:setup")) {
      for (const st of sample(students, 20))
        await act("العيادة", "الخدمات", "ملف صحي " + st.username, () => call(services, H + "/profiles", "POST", { id: null, studentId: st.studentId,
          allergies: pick(["حساسية من الفول السوداني", "حساسية من البنسلين", null]), chronicConditions: pick(["ربو خفيف", "سكري من النوع الأول", null]),
          emergencyPlan: "الاتصال بولي الأمر فوراً وإعطاء الدواء المرفق", emergencyContact: "ولي الأمر 0791234567" }));
      finish("clinic:setup");
    }
    if (!finished("clinic:" + today)) {
      const cases = [["صداع وارتفاع بسيط في الحرارة", "قياس الحرارة وإبلاغ ولي الأمر"], ["ألم في البطن", "راحة في العيادة ثم العودة للصف"], ["جرح بسيط في اليد أثناء حصة الرياضة", "تعقيم الجرح ووضع ضماد"]];
      for (const [i, st] of sample(students.filter(present), 3).entries())
        await act("العيادة", "الخدمات", st.username, () => call(services, H + "/encounters", "POST", { studentId: st.studentId, occurredAtUtc: new Date().toISOString(), symptoms: cases[i][0], assessment: "حالة بسيطة", actionTaken: cases[i][1], restrictedFlag: false }));
      finish("clinic:" + today);
    }
  }

  // 8) Communication: the week's circular, parents' messages to teachers and office hours.
  if (run("communication")) {
    const parents = ctx.people.filter((p) => p.role === "parent");
    if (!finished("circular:week")) {
      const circular = await act("التعاميم", "المدير", "اجتماع أولياء الأمور", async () => {
        const options = await call(principal, C + "/circulars/audience-options");
        const parentRole = list(options.roles).find((x) => x.code === "parent");
        const saved = await call(principal, C + "/circulars", "POST", { id: null, title: "دعوة لاجتماع أولياء الأمور",
          body: "يسر إدارة المدرسة دعوتكم لاجتماع أولياء الأمور لمناقشة نتائج الشهر الأول وخطة الفصل. نرجو تأكيد الاطلاع.",
          expiresOn: addDays(today, 14), audiences: [parentRole ? { audienceType: "role", roleId: parentRole.id } : { audienceType: "all_school" }],
          eventKind: "parent_meeting", eventStartsAt: local(addDays(today, 7), "16:00"), eventEndsAt: local(addDays(today, 7), "18:00"), eventLocation: "قاعة المدرسة الرئيسية" });
        await call(principal, `${C}/circulars/${saved.id}/publish`, "POST", {});
        return saved.id;
      });
      if (circular) {
        for (const p of sample(parents, 40)) await act("التعاميم", "ولي الأمر", p.username, () => call(p.username, `${C}/circulars/${circular}/acknowledge`, "POST", {}));
        finish("circular:week", circular);
      }
    }
    if (!finished("messages:" + today)) {
      const pairs = ctx.sections.flatMap((x) => x.students.map((s) => ({ ...s, section: x }))).filter((x) => x.guardian && x.section.homeroom);
      for (const st of sample(pairs, 6)) {
        const teacher = user(st.section.homeroom);
        await act("المراسلات", "ولي الأمر", `${st.guardian} → ${teacher.username}`, async () => {
          const conv = await call(st.guardian, C + "/conversations", "POST", { subject: "استفسار عن مستوى " + user(st.username).given, participantUserIds: [teacher.userId],
            initialMessage: "السلام عليكم، أود الاستفسار عن مستوى ابني/ابنتي في الصف وكيف أساعد في البيت." });
          await call(teacher.username, `${C}/conversations/${conv.id}/messages`, "POST", { body: "وعليكم السلام، المستوى جيد ويحتاج متابعة القراءة يومياً، وسأرسل لكم ملاحظات أسبوعية.", attachmentFileId: null });
          return conv.id;
        });
      }
      finish("messages:" + today);
    }
    if (!finished("office:" + today)) {
      for (const t of sample(teachers, 4)) {
        const slot = await act("الساعات المكتبية", "المعلم", t.username, () => call(t.username, C + "/slots", "POST", { employeeId: t.employeeId, startsAtUtc: `${tomorrow}T11:40:00Z`, endsAtUtc: `${tomorrow}T11:55:00Z` }));
        const mine = ctx.teaching.filter((x) => x.teacher === t.username).map((x) => sectionById.get(x.sectionId));
        const st = mine.length ? pick(pick(mine).students.filter((x) => x.guardian)) : null;
        if (slot && st) await act("الساعات المكتبية", "ولي الأمر", st.guardian, () => call(st.guardian, C + "/appointments", "POST", { officeHourSlotId: slot.id, studentId: st.studentId, reason: "مناقشة تحصيل الطالب في المادة" }));
      }
      finish("office:" + today);
    }
  }

  // 9) Staff: leave balances once, a sick leave for tomorrow, approved, and cover for its lessons.
  if (run("staff-leave")) {
    if (!finished("leave:setup")) {
      for (const p of ctx.people.filter((x) => x.employeeId)) for (const [type, days] of [["annual", 14], ["sick", 14]])
        await act("أرصدة الإجازات", "الموارد البشرية", `${p.username} ${type}`, () => call(hr, `${W}/leave-balances?schoolId=${S}`, "POST",
          { employeeId: p.employeeId, leaveType: type, periodStart: "2026-01-01", periodEnd: "2026-12-31", entitledDays: days, revision: null, note: "رصيد السنة" }));
      finish("leave:setup");
    }
    if (!finished("leave:" + today)) {
      const t = pick(teachers.filter((x) => ctx.teaching.some((a) => a.teacher === x.username)));
      // A leave already requested for that day (an interrupted run) is used as it is.
      const leaves = () => call(principal, `${W}/leaves?schoolId=${S}`).then(list);
      const existing = (await leaves().catch(() => [])).find((x) => x.employeeId === t.employeeId && x.startDate === tomorrow && x.status !== "rejected");
      const leave = existing || await act("الإجازات", "المعلم", t.username, () => call(t.username, `${W}/leaves?schoolId=${S}`, "POST",
        { leaveType: "sick", startDate: tomorrow, endDate: tomorrow, startTime: null, endTime: null, reason: "مراجعة طبية مجدولة", fileId: null }));
      if (leave) {
        if (leave.status !== "approved") await act("الإجازات", "المدير", "اعتماد إجازة " + t.username, async () => {
          const row = (await leaves()).find((x) => x.id === leave.id);
          return call(principal, `${W}/leaves/${leave.id}/decision?schoolId=${S}`, "POST", { action: "approved", revision: row?.revision, note: "تمنياتنا بالسلامة", daysUsed: 1 });
        });
        const nextDay = isoDay(tomorrow);
        for (const l of ctx.lessons.filter((x) => x.day === nextDay && ctx.teaching.find((a) => a.id === x.assignmentId && a.termId === school.term.id)?.teacher === t.username))
          await act("الحصص البديلة", "المدير", `حصة ${l.period}`, async () => {
            // Every teacher is listed with flags; the principal picks one who is free at that time.
            const c = list(await call(principal, `${W}/covers/candidates?schoolId=${S}&leaveId=${leave.id}&lessonId=${l.id}&date=${tomorrow}`)).find((x) => !x.onLeave && !x.hasLesson && !x.hasCover);
            if (!c) throw new Error("لا يوجد معلم متاح للتغطية");
            return call(principal, `${W}/covers?schoolId=${S}`, "POST", { leaveId: leave.id, lessonId: l.id, substituteId: c.employeeId || c.id, date: tomorrow, note: "تغطية إجازة مرضية" });
          });
      }
      finish("leave:" + today);
    }
  }

  // 10) Supervision: a rubric once per supervisor, and a visit today with its ratings.
  if (run("supervision") && !finished("visit:" + today)) {
    for (const sv of supervisors) {
      let rubric = done["rubric:" + sv];
      if (!rubric) {
        rubric = await act("الإشراف", "المشرف", "أداة الزيارة الصفية", async () => (await call(sv, `${W}/rubrics?schoolId=${S}`, "POST", { code: "VISIT-" + sv.split(".").pop().toUpperCase(), title: "أداة الزيارة الصفية",
          criteria: [["PLAN", "التخطيط للدرس ووضوح الأهداف"], ["MGMT", "إدارة الصف والوقت"], ["METHOD", "تنوع استراتيجيات التدريس"], ["ASSESS", "التقويم والتغذية الراجعة"]].map(([code, description]) => ({ code, description, maximumScore: 5 })),
          note: "أداة الفصل الأول" }))?.id);
        if (rubric) finish("rubric:" + sv, rubric);
      }
      // Listing scopes is the principal's tool; the supervisor's own subjects come from the school's records.
      const subjects = new Set(ctx.scopes.filter((x) => x.supervisor === sv).map((x) => x.subjectId));
      const l = pick(todays.filter((x) => subjects.has(x.teaching.subjectId)));
      if (!rubric || !l) continue;
      await act("الإشراف", "المشرف", `زيارة ${l.teaching.teacher}`, async () => {
        const visit = await call(sv, `${W}/visits?schoolId=${S}`, "POST", { rubricId: rubric, employeeId: l.teaching.employeeId, scheduledAt: local(today, l.startTime), note: "زيارة صفية دورية", durationMinutes: 45 });
        const detail = await call(sv, `${W}/visits/${visit.id}?schoolId=${S}`);
        const criteria = list(detail.ratings);
        return call(sv, `${W}/visits/${visit.id}/decision?schoolId=${S}`, "POST", { action: "complete", revision: detail.visit.revision,
          recommendations: "التركيز على إشراك جميع الطلبة وتنويع أسئلة التقويم الختامي.", ratings: criteria.map((c) => ({ criterionId: c.id, score: pick([3, 4, 4, 5]), comment: null })) });
      });
    }
    finish("visit:" + today);
  }

  // 11) Visitors at reception.
  if (run("visitors") && !finished("visitors:" + today)) {
    const host = ctx.people.find((p) => p.role === "principal").employeeId;
    for (const [name, purpose] of [["أبو محمد العمري", "مراجعة بخصوص تسجيل طالب"], ["مندوب شركة الكتب", "تسليم كتب الفصل الثاني"], ["مشرفة من مديرية التربية", "زيارة إشرافية"]])
      await act("الزوار", "القبول والتهيئة", name, async () => {
        const v = await call(admissions, `/api/admissions/${S}/visitors`, "POST", { visitorName: name, purpose, hostEmployeeId: host, arrivedAtUtc: null });
        return call(admissions, `/api/admissions/${S}/visitors/${v.id}/departure`, "POST", { departedAtUtc: null });
      });
    finish("visitors:" + today);
  }
};
