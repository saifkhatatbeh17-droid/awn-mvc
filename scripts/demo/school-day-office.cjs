// The school's office and records for the day: fees and the cashier, transport runs, the term's grade sheets,
// a quiz through supervisor approval, lesson plans, payroll contracts (the run itself is at month end) and
// admissions. Called by school-day.cjs with the school's context and its helpers.
"use strict";
const crypto = require("node:crypto");

module.exports = async function officeDay(school, h) {
  const { ctx, S, term, admin, principal, hr, finance, financeManager, services, admissions, supervisors, teachers, todays, sectionById, absent, run } = school;
  const { act, call, pick, sample, local, addDays, isoDay, today, finished, finish, done } = h;
  const list = (x) => x?.records || x?.items || (Array.isArray(x) ? x : []);
  const F = `/api/finance/${S}`, T = `/api/transport/${S}`, G = `/api/grading/${S}`, A = `/api/assessment/${S}`, W = "/api/workflows", P = `/api/payroll/${S}`;
  const students = ctx.sections.flatMap((s) => s.students.map((st) => ({ ...st, section: s })));
  const gradeNo = (section) => Number(section.code.slice(1, 3));
  const present = (st) => !absent.has(st.enrollmentId);
  const tomorrow = isoDay(today) === 4 ? addDays(today, 3) : addDays(today, 1);
  const uuid = () => crypto.randomUUID();

  // 12) Fees: items and every student's account once; the cashier's payments every day.
  if (run("finance")) {
    if (!finished("finance:setup")) {
      const items = {};
      for (const [code, name] of [["TUITION", "الرسوم الدراسية"], ["BOOKS", "الكتب والقرطاسية"]])
        items[code] = await act("المالية", "المالية", "بند " + name, async () => (await call(finance, F + "/items", "POST", { requestId: uuid(), code, name, description: "العام الدراسي 2026/2027" }))?.id);
      const fee = (g) => g <= 4 ? 1800 : g <= 8 ? 2100 : g <= 10 ? 2400 : 2800;
      const dues = ["2026-09-01", "2026-11-15", "2027-02-01", "2027-04-15"];
      for (const st of students)
        await act("حسابات الطلاب", "المالية", st.username, async () => {
          const account = await call(finance, F + "/accounts", "POST", { requestId: uuid(), studentId: st.studentId, yearId: ctx.year, currency: "JOD" });
          const total = fee(gradeNo(st.section));
          await call(finance, `${F}/accounts/${account.id}/charges`, "POST", { requestId: uuid(), feeItemId: items.TUITION, amount: total, description: "الرسوم الدراسية " + st.section.name, installments: dues.map((d) => ({ dueDate: d, amount: total / 4 })) });
          await call(finance, `${F}/accounts/${account.id}/charges`, "POST", { requestId: uuid(), feeItemId: items.BOOKS, amount: 120, description: "الكتب والقرطاسية", installments: [{ dueDate: "2026-09-01", amount: 120 }] });
          return account.id;
        });
      finish("finance:setup");
    }
    // The cashier finds a family's account by the student, as at the counter.
    const accounts = { get: async (studentId) => list(await call(finance, `${F}/accounts?studentId=${studentId}`))[0]?.id };
    // Opening balance: what families paid in September and October, recorded once with the cashier's receipt numbers.
    if (!finished("finance:opening")) {
      let serial = 2026000;
      for (const st of students) {
        const id = await accounts.get(st.studentId).catch(() => null);
        if (!id) continue;
        await act("المالية", "أمين الصندوق", "دفعات سابقة " + st.username, async () => {
          const detail = await call(finance, `${F}/accounts/${id}`);
          const open = list(detail.installments).filter((i) => Number(i.balance) > 0 && i.dueDate <= "2026-11-15");
          const paying = open.filter((i) => i.dueDate === "2026-09-01" ? h.pick([1, 1, 1, 1, 1, 1, 0]) : h.pick([1, 1, 0]));
          for (const i of paying) await call(finance, `${F}/installments/${i.id}/payments`, "POST", { requestId: uuid(), amount: Number(i.balance), method: pick(["cash", "cash", "bank_transfer"]), reference: "سند قبض " + ++serial });
          return paying.length;
        });
      }
      finish("finance:opening");
    }
    if (!finished("cashier:" + today)) {
      let serial = Number(today.replace(/-/g, "").slice(2)) * 100;
      for (const st of sample(students, 25)) {
        const id = await accounts.get(st.studentId).catch(() => null);
        if (!id) continue;
        await act("الصندوق", "أمين الصندوق", st.username, async () => {
          const i = list((await call(finance, `${F}/accounts/${id}`)).installments).filter((x) => Number(x.balance) > 0).sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
          if (!i) return "paid up";
          return call(finance, `${F}/installments/${i.id}/payments`, "POST", { requestId: uuid(), amount: Number(i.balance), method: "cash", reference: "سند قبض " + ++serial });
        });
      }
      finish("cashier:" + today);
    }
  }

  // 13) Transport: buses, drivers, routes and riders once; the morning and afternoon runs every school day.
  if (run("transport") && isoDay(today) <= 4 || run("transport") && isoDay(today) === 7) {
    let setup = done["transport:setup"];
    if (!setup) {
      setup = { routes: [] };
      const areas = [["NORTH", "خط شمال عمّان", ["صويلح", "الجبيهة", "تلاع العلي"]], ["WEST", "خط غرب عمّان", ["عبدون", "دير غبار", "الصويفية"]], ["EAST", "خط شرق عمّان", ["ماركا", "طبربور", "أبو نصير"]]];
      // Each piece is looked up first, so an interrupted setup continues instead of duplicating.
      for (const [i, [code, name, stops]] of areas.entries()) {
        const r = await act("النقل", "الخدمات", name, async () => {
          const plate = ["20-12345", "21-40871", "22-66310"][i];
          const vehicle = list(await call(services, T + "/vehicles")).find((v) => v.registrationNo === plate)
            || await call(services, T + "/vehicles", "POST", { id: null, registrationNo: plate, capacity: 40, status: "active" });
          const driverName = [["خالد", "الزيود"], ["محمود", "العبادي"], ["سامي", "الحوراني"]][i], number = "D00" + (i + 1);
          const driver = list(await call(services, `/api/people/${S}/employees?search=${number}`)).find((e) => e.number === number)
            || await call(services, `/api/people/${S}/employees`, "POST", { givenName: driverName[0], familyName: driverName[1], number, status: "active", hireDate: "2024-08-15", specialization: "سائق حافلة", accountId: null, personRevision: null });
          const route = list(await call(services, T + "/routes")).find((x) => x.code === code)
            || await call(services, T + "/routes", "POST", { id: null, code, name, status: "active" });
          let stopRows = list((await call(services, `${T}/routes/${route.id}`)).stops);
          if (!stopRows.length) {
            await call(services, `${T}/routes/${route.id}/stops`, "POST", [...stops.map((n, k) => ({ id: null, name: n, sequenceNo: k + 1, plannedArrival: `0${6 + Math.floor((40 + k * 10) / 60)}:${String((40 + k * 10) % 60).padStart(2, "0")}:00`, latitude: null, longitude: null })),
              { id: null, name: "المدرسة", sequenceNo: stops.length + 1, plannedArrival: "07:30:00", latitude: null, longitude: null }]);
            stopRows = list((await call(services, `${T}/routes/${route.id}`)).stops);
          }
          return { id: route.id, vehicle: vehicle.id, driver: driver.id, stops: stopRows.map((s) => s.id), name };
        });
        if (r) setup.routes.push(r);
      }
      // Riders are enrolled once; a school that already has them keeps them.
      const enrolled = setup.routes.length ? list(await call(services, `${T}/enrollments?limit=200`).catch(() => [])).length : 0;
      if (!setup.routes.length) setup = null;
      else if (!enrolled) for (const st of sample(students, 90)) {
        const r = pick(setup.routes), stop = pick(r.stops.slice(0, -1));
        await act("النقل", "الخدمات", "اشتراك " + st.username, () => call(services, T + "/enrollments", "POST", { id: null, studentEnrollmentId: st.enrollmentId, routeId: r.id, pickupRouteStopId: stop, dropoffRouteStopId: stop, validFrom: "2026-09-01", validTo: null, status: "active" }));
      }
      if (setup) finish("transport:setup", setup);
    }
    if (setup)
    for (const direction of ["morning", "afternoon"]) {
      if (finished(`bus:${today}:${direction}`)) continue;
      const riders = list(await act("النقل", "الخدمات", "قائمة المشتركين", () => call(services, `${T}/enrollments?limit=500`)));
      for (const r of setup.routes)
        await act("رحلات الحافلات", "الخدمات", `${r.name} · ${direction === "morning" ? "صباحاً" : "ظهراً"}`, async () => {
          const runRow = await call(services, T + "/runs", "POST", { routeId: r.id, runDate: today, direction, vehicleId: r.vehicle, driverEmployeeId: r.driver });
          await call(services, `${T}/runs/${runRow.id}/status`, "POST", { status: "in_progress" });
          const mine = riders.filter((x) => x.routeId === r.id && x.status === "active" && !absent.has(x.studentEnrollmentId));
          for (const x of mine) {
            await call(services, `${T}/runs/${runRow.id}/rides/board`, "POST", { transportEnrollmentId: x.id });
            await call(services, `${T}/runs/${runRow.id}/rides/alight`, "POST", { transportEnrollmentId: x.id });
          }
          await call(services, `${T}/runs/${runRow.id}/status`, "POST", { status: "completed" });
          return mine.length;
        });
      finish(`bus:${today}:${direction}`);
    }
  }

  // 14) Grades: the term's distribution once (admin prepares, principal approves); teachers keep their sheets.
  if (run("grades")) {
    let policies = done["grades:policies:" + term.id];
    if (!policies) {
      policies = {};
      const stages = [...new Set(ctx.sections.map((s) => s.stageId))];
      for (const stageId of stages)
        await act("سياسة العلامات", "القبول والتهيئة", "توزيع العلامات للمرحلة", async () => {
          const id = uuid();
          await call(admissions, G + "/policies", "POST", { id, yearId: ctx.year, termId: term.id, stageId, gradeId: null, subjectId: null, code: "T1-" + stageId.slice(0, 4).toUpperCase(), title: "توزيع علامات الفصل الأول",
            mode: "weighted", rounding: "nearest", totalMaximum: 100, levels: [],
            components: [{ code: "MONTH1", name: "الامتحان الشهري الأول", maximumScore: 20, weight: 20, required: true }, { code: "MONTH2", name: "الامتحان الشهري الثاني", maximumScore: 20, weight: 20, required: true },
              { code: "WORK", name: "المشاركة والواجبات", maximumScore: 20, weight: 20, required: true }, { code: "FINAL", name: "الامتحان النهائي", maximumScore: 40, weight: 40, required: true }], revision: null });
          for (const [who, action] of [[admin, "submit"], [principal, "approve"]]) {
            const p = await call(who, `${G}/policies/${id}`);
            await call(who, `${G}/policies/${id}/decision`, "POST", { action, revision: p.item?.revision ?? p.revision, note: action === "submit" ? "توزيع الفصل الأول" : "معتمد" });
          }
          policies[stageId] = id;
        });
      if (Object.keys(policies).length) finish("grades:policies:" + term.id, policies);
    }
    // The first monthly exam has been held: every teacher opens the sheet of each section and enters it.
    if (!finished("grades:month1:" + term.id)) {
      const sectionStage = new Map(ctx.sections.map((s) => [s.id, s.stageId]));
      for (const t of ctx.teaching.filter((x) => x.termId === term.id))
        await act("كشوف العلامات", "المعلم", `${sectionById.get(t.sectionId).name} · ${t.subjectName}`, async () => {
          const policyId = policies[sectionStage.get(t.sectionId)];
          const bookId = uuid();
          await call(t.teacher, G + "/sheets", "POST", { id: bookId, teachingAssignmentId: t.id, policyId });
          const book = await call(t.teacher, `${G}/books/${bookId}`);
          const month1 = book.components.find((c) => c.code === "MONTH1");
          const cells = book.roster.map((row) => ({ enrollmentId: row.id, componentId: month1.id, score: Math.max(6, Math.min(20, Math.round(15 + (h.pick([-1, 1]) * h.pick([0, 1, 2, 3, 4, 5]))))), level: null, feedback: null }));
          return call(t.teacher, `${G}/books/${bookId}/sheet-marks`, "PUT", { revision: book.item.revision, cells });
        });
      finish("grades:month1:" + term.id);
    }
  }

  // 15) A quiz: a teacher in each supervisor's area writes it, the supervisor approves, the class takes it.
  if (run("quiz") && !finished("quiz:" + today)) {
    for (const sv of supervisors) {
      const subjects = new Set(ctx.scopes.filter((x) => x.supervisor === sv).map((x) => x.subjectId));
      const l = pick(todays.filter((x) => subjects.has(x.teaching.subjectId) && x.period <= 4));
      if (!l) continue;
      const t = l.teaching, section = sectionById.get(t.sectionId);
      const quiz = await act("الاختبارات القصيرة", "المعلم", `${section.name} · ${t.subjectName}`, async () => {
        const qs = [];
        for (const [prompt, options, correct] of [["أي العبارات التالية صحيحة؟", ["العبارة الأولى", "العبارة الثانية", "العبارة الثالثة"], "B"], ["اختر الإجابة الصحيحة", ["أ", "ب", "ج", "د"], "A"], ["ما الناتج الصحيح؟", ["12", "15", "18"], "C"]]) {
          const id = uuid();
          await call(t.teacher, A + "/questions", "POST", { id, subjectId: t.subjectId, sourceId: null, revision: null, prompt: `${t.subjectName}: ${prompt}`, type: "single_choice", bloomLevel: 2,
            options: options.map((text, k) => ({ code: "ABCD"[k], text })), correctCodes: [correct], numericValue: null, tolerance: null, markingNotes: null });
          qs.push({ questionId: id, maximumScore: 2 });
        }
        const text = uuid();
        await call(t.teacher, A + "/questions", "POST", { id: text, subjectId: t.subjectId, sourceId: null, revision: null, prompt: `${t.subjectName}: اشرح بإيجاز ما تعلمته في الدرس السابق.`, type: "text", bloomLevel: 3,
          options: [], correctCodes: [], numericValue: null, tolerance: null, markingNotes: "تُعطى العلامة كاملة لإجابة واضحة ومترابطة" });
        qs.push({ questionId: text, maximumScore: 4 });
        const id = uuid();
        await call(t.teacher, A + "/exams", "POST", { id, assignmentId: t.id, title: "اختبار قصير: " + t.subjectName, opensAt: new Date().toISOString(), closesAt: local(today, "23:00"), durationMinutes: 20, maximumAttempts: 1, questions: qs, revision: null, examKind: "quiz" });
        const step = async (who, action) => { const e = await call(who, `${A}/exams/${id}`); return call(who, `${A}/exams/${id}/decision`, "POST", { action, revision: e.exam.revision, note: action }); };
        await step(t.teacher, "submit");
        await step(sv, "approve");
        await step(t.teacher, "publish");
        return { id, section };
      });
      if (!quiz) continue;
      for (const st of quiz.section.students.filter(present))
        await act("حل الاختبار", "الطالب", st.username, async () => {
          const attemptId = uuid();
          await call(st.username, `${A}/exams/${quiz.id}/attempts`, "POST", { id: attemptId });
          const attempt = await call(st.username, `${A}/attempts/${attemptId}`);
          const questions = list(attempt.questions || attempt.items);
          return call(st.username, `${A}/attempts/${attemptId}/answers`, "PUT", { revision: attempt.attempt.revision, submit: true,
            answers: questions.map((q) => ({ examQuestionId: q.questionId, answer: q.type === "text" ? "تعلمنا في الدرس السابق المفهوم الأساسي وأمثلة عليه." : [pick((q.options || []).map((o) => o.code)) || "A"] })) });
        });
    }
    finish("quiz:" + today);
  }

  // 16) Lesson plans for tomorrow: a third of the teachers submit, the supervisors review them.
  if (run("plans") && !finished("plans:" + today)) {
    const nextDay = isoDay(tomorrow);
    const lessons = ctx.lessons.filter((l) => l.day === nextDay).map((l) => ctx.teaching.find((a) => a.id === l.assignmentId && a.termId === term.id)).filter(Boolean);
    const byTeacher = [...new Map(lessons.map((a) => [a.teacher, a])).values()];
    const plans = [];
    for (const a of sample(byTeacher, 17)) {
      const plan = await act("خطط الدروس", "المعلم", `${a.teacher} · ${a.subjectName}`, async () => {
        const saved = await call(a.teacher, `${W}/plans?schoolId=${S}`, "POST", { assignmentId: a.id, planType: "daily", title: `خطة درس ${a.subjectName} ليوم ${tomorrow}`,
          content: { objectives: "أن يتعرف الطالب على المفهوم الجديد ويطبقه في أمثلة متنوعة.", activities: "تهيئة بسؤال مثير، عرض المفهوم، عمل في مجموعات، مناقشة النتائج.", assessment: "أسئلة شفوية وورقة عمل قصيرة في نهاية الحصة.", resources: "الكتاب المدرسي والسبورة الذكية", lessonDate: tomorrow, fileIds: [] },
          revision: null, note: "خطة اليوم التالي" });
        const detail = await call(a.teacher, `${W}/plans/${saved.id}?schoolId=${S}`);
        await call(a.teacher, `${W}/plans/${saved.id}/decision?schoolId=${S}`, "POST", { action: "submit", revision: detail.plan.revision, note: "للاعتماد" });
        return { id: saved.id, subjectId: a.subjectId };
      });
      if (plan) plans.push(plan);
    }
    for (const p of plans) {
      const sv = supervisors.find((x) => ctx.scopes.some((s) => s.supervisor === x && s.subjectId === p.subjectId));
      if (!sv) continue;
      await act("مراجعة الخطط", "المشرف", sv, async () => {
        const detail = await call(sv, `${W}/plans/${p.id}?schoolId=${S}`);
        return call(sv, `${W}/plans/${p.id}/decision?schoolId=${S}`, "POST", { action: "approved", revision: detail.plan.revision, note: "خطة واضحة الأهداف" });
      });
    }
    finish("plans:" + today);
  }

  // 17) Payroll: contracts and salaries once; the month's run happens on its last day.
  if (run("payroll")) {
    if (!finished("payroll:setup")) {
      // Every school starts with the standard components (basic, transport, social_security, …).
      const standard = list(await act("الرواتب", "المالية", "بنود الرواتب", () => call(finance, P + "/components")));
      const components = { BASIC: standard.find((c) => c.code === "basic")?.id, TRANSPORT: standard.find((c) => c.code === "transport")?.id, SSC: standard.find((c) => c.code === "social_security")?.id };
      for (const [i, p] of ctx.people.filter((x) => x.employeeId).entries())
        await act("عقود الموظفين", "المالية", p.username, async () => {
          const existing = list(await call(finance, P + "/contracts?employeeId=" + p.employeeId)).find((c) => c.employeeId === p.employeeId);
          if (!existing) await call(finance, P + "/contracts", "POST", { id: null, employeeId: p.employeeId, contractNumber: "2026-" + String(i + 1).padStart(3, "0"), contractType: "full_time", startDate: "2026-08-15", endDate: "2027-08-14", status: "active", documentFileObjectId: null });
          const basic = p.role === "principal" ? 1400 : p.role === "supervisor" ? 1100 : 650 + 25 * (i % 12);
          for (const [code, amount] of [["BASIC", basic], ["TRANSPORT", 40], ["SSC", Math.round(basic * 0.075)]])
            await call(finance, `${P}/employees/${p.employeeId}/components`, "POST", { id: null, employeeId: p.employeeId, salaryComponentId: components[code], effectiveFrom: "2026-08-15", effectiveTo: null, amount, currencyCode: "JOD" });
        });
      finish("payroll:setup");
    }
    const monthEnd = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0)).toISOString().slice(0, 10);
    if (today === monthEnd && !finished("payroll:" + monthEnd)) {
      await act("مسير الرواتب", "المالية", "رواتب " + today.slice(0, 7), async () => {
        const periodStart = today.slice(0, 8) + "01";
        const runRow = list(await call(finance, P + "/runs")).find((x) => String(x.periodStart).slice(0, 10) === periodStart && x.status !== "cancelled")
          || await call(finance, P + "/runs", "POST", { periodStart, periodEnd: monthEnd, runNo: 1, currencyCode: "JOD" });
        await call(finance, `${P}/runs/${runRow.id}/calculate`, "POST", {});
        // Finance prepares the month and submits it for approval.
        await call(finance, `${P}/runs/${runRow.id}/decision`, "POST", { action: "submit", note: "رواتب الشهر جاهزة للاعتماد" });
        // A second person approves (maker-checker).
        return call(financeManager, `${P}/runs/${runRow.id}/decision`, "POST", { action: "approve", note: "اعتماد رواتب الشهر" });
      });
      finish("payroll:" + monthEnd);
    }
  }

  // 18) Admissions: two families apply for a place; the admin accepts one.
  if (run("admissions") && !finished("admissions:" + today)) {
    const grade3 = ctx.sections.find((s) => s.code.startsWith("G03"));
    for (const [i, [child, parent, family]] of [["لين", "رامي", "الطراونة"], ["عمر", "ماجد", "النسور"]].entries())
      await act("القبول", "القبول والتهيئة", `${child} ${family}`, async () => {
        const app = await call(admissions, `/api/admissions/${S}/applications`, "POST", { schoolYearId: ctx.year, desiredGradeLevelId: grade3.gradeId, applicationNumber: `ADM-${today.replace(/-/g, "")}-${i + 1}`, initialStatus: "submitted",
          newApplicant: { givenName: child, familyName: family }, guardian: { existingGuardianId: null, relationship: "father", newGuardian: { givenName: parent, familyName: family, primaryPhone: "079" + String(1000000 + i * 4321) } } });
        if (i === 0) await call(admissions, `/api/admissions/${S}/applications/${app.id}/decision`, "POST", { decision: "accepted", reason: "اجتاز المقابلة والمقعد متاح" });
        return app.id;
      });
    finish("admissions:" + today);
  }
};
