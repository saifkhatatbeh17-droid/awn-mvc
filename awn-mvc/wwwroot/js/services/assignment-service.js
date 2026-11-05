/**
 * Awn LMS - Assignment Service
 * Standardized with async/await and unified response contract: { success: boolean, data: any, message: string }
 */
(() => {
  const STORAGE_KEY = "awn_assignments";
  const config = () => window.AWN_CONFIG || { apiBaseUrl: "", demoMode: false };


  const response = AwnUtils.response;
  const attachmentTypes = Object.freeze({pdf:'application/pdf',jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',doc:'application/msword',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',txt:'text/plain'});
  function validateAttachment(file) {
    const type = attachmentTypes[String(file?.name || '').split('.').pop().toLowerCase()];
    const prefix = 'data:' + type + ';base64,';
    if (!type || file.type !== type || !Number.isInteger(file.size) || file.size < 1 || file.size > 1024 * 1024 ||
        typeof file.data !== 'string' || file.data.length > 1450000 || !file.data.startsWith(prefix) || !/^[A-Za-z0-9+/]+={0,2}$/.test(file.data.slice(prefix.length))) {
      throw new Error('اختر صورة JPG/PNG/WebP أو ملف PDF/Word/TXT حتى 1 ميغابايت.');
    }
    const originalName=String(file.name), extension=originalName.split('.').pop();
    const name=originalName.length>180?originalName.slice(0,179-extension.length)+'.'+extension:originalName;
    return {name,type,size:file.size,data:file.data};
  }

  async function apiRequest(path, options = {}) { return AwnHttp.data(path, options); }

  async function readDemoAssignments() { return AwnDemo.collection(STORAGE_KEY, "assignments.json"); }

  function persistDemo(items) {
    AwnDemo.write(STORAGE_KEY, items);
  }

  function createId() {
    return globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }

  async function list() {
    try {
      AwnRoles.requirePermission("assignments:read");
      if (config().apiBaseUrl) {
        const payload = await apiRequest("/api/assignments");
        const items = Array.isArray(payload) ? payload : (payload?.items || payload?.data || []);
        if (!Array.isArray(items)) throw new Error("ASSIGNMENTS_RESPONSE_INVALID");
        return response(true, items, "تم جلب الواجبات بنجاح");
      }
      if (!config().demoMode) throw new Error("ASSIGNMENTS_API_NOT_CONFIGURED");
      const items = await readDemoAssignments();
      return response(true, items, "تم جلب الواجبات بنجاح");
    } catch (err) {
      console.error("AssignmentService.list error:", err);
      return response(false, [], err.message || "تعذر جلب الواجبات");
    }
  }

  async function create(input = {}) {
    try {
      AwnRoles.requirePermission("assignments:create");
      const title = String(input?.title ?? "").trim();
      const subject = String(input?.subject ?? "").trim();
      const dueDate = String(input?.dueDate ?? "").trim();
      const instructions = String(input?.instructions ?? '').trim();
      const maxScore = Number(input?.maxScore ?? 100);
      const validDateFormat = /^\d{4}-\d{2}-\d{2}$/.test(dueDate);
      const parsedDate = validDateFormat ? new Date(dueDate + "T00:00:00.000Z") : null;
      if (
        !title || title.length > 160 ||
        !subject || subject.length > 100 || instructions.length > 6000 ||
        !Number.isFinite(maxScore) || maxScore < 1 || maxScore > 1000 ||
        !parsedDate ||
        Number.isNaN(parsedDate.valueOf()) ||
        parsedDate.toISOString().slice(0, 10) !== dueDate
      ) {
        throw new Error("ASSIGNMENT_VALIDATION_FAILED");
      }

      const assignmentInput = { title, subject, dueDate, instructions, maxScore };
      const attachment = input.attachment ? validateAttachment(input.attachment) : null;
      if (config().apiBaseUrl) {
        if (attachment) throw new Error('رفع مرفق الواجب غير مربوط بالخادم بعد.');
        const payload = await apiRequest("/api/assignments", {
          method: "POST",
          body: JSON.stringify(assignmentInput),
        });
        const created = payload?.assignment ?? payload?.data ?? payload;
        return response(true, created, "تم حفظ الواجب بنجاح");
      }
      if (!config().demoMode) throw new Error("ASSIGNMENTS_API_NOT_CONFIGURED");

      const items = await readDemoAssignments();
      const assignment = {
        id: createId(),
        ...assignmentInput,
        attachment,
        teacherId: AwnSession.current().username,
        status: "pending",
        createdAt: new Date().toISOString(),
      };
      persistDemo([assignment, ...items]);

      const notifications = [
        ["student", "واجب جديد: " + assignment.title, "مادة " + assignment.subject + ". التسليم: " + assignment.dueDate],
        ["parent", "واجب جديد لابنك", "مادة " + assignment.subject + ". التسليم: " + assignment.dueDate],
      ];
      for (const [role, notificationTitle, message] of notifications) {
        try {
          if (window.SchoolService?.addNotification) {
            window.SchoolService.addNotification(role, notificationTitle, message);
          }
        } catch (error) {
          console.warn("Assignment was saved, but a demo notification could not be stored.", error);
        }
      }
      return response(true, assignment, "تم حفظ الواجب بنجاح");
    } catch (err) {
      console.error("AssignmentService.create error:", err);
      return response(false, null, err.name === 'QuotaExceededError' ? 'مساحة المتصفح ممتلئة؛ اختر مرفقًا أصغر ثم أعد الحفظ.' : err.message || "تعذر حفظ الواجب");
    }
  }

  async function setStatus(id, status) {
    try {
      AwnRoles.requirePermission("assignments:complete");
      if (!new Set(["pending", "completed"]).has(status)) throw new Error("ASSIGNMENT_STATUS_INVALID");
      if (config().apiBaseUrl) {
        await apiRequest(`/api/assignments/${encodeURIComponent(id)}/status`, {
          method: "PATCH",
          body: JSON.stringify({ status }),
        });
        return response(true, { id, status }, "تم تحديث حالة الواجب بنجاح");
      }
      if (!config().demoMode) throw new Error("ASSIGNMENTS_API_NOT_CONFIGURED");
      const items = await readDemoAssignments();
      if (!items.some((item) => item.id === id)) throw new Error("ASSIGNMENT_NOT_FOUND");
      persistDemo(items.map((item) => (item.id === id ? { ...item, status } : item)));
      return response(true, { id, status }, "تم تحديث حالة الواجب بنجاح");
    } catch (err) {
      console.error("AssignmentService.setStatus error:", err);
      return response(false, null, err.message || "تعذر تحديث حالة الواجب");
    }
  }

  // API contract: GET/POST /api/assignments and PATCH /api/assignments/{id}/status.
  window.AssignmentService = Object.freeze({ list, create, setStatus, validateAttachment, attachmentTypes });
})();
