/* Frontend-only assignment lifecycle. Student records are keyed by account, not names. */
(() => {
  const key = 'awn_assignment_submissions_v1';
  const me = () => AwnSession.current();
  const result = AwnUtils.response;
  function guard(role) {
    if (!AwnDemo.enabled()) throw new Error('هذه الدورة متاحة في العرض المحلي؛ لم تُربط بالخادم بعد.');
    if (!me()?.username || me().role !== role) throw new Error('غير مسموح بهذا الإجراء.');
  }
  function records() { return AwnDemo.read(key, []); }
  async function assignment(id) {
    const response = await AssignmentService.list();
    if (!response.success) throw new Error(response.message);
    const item = response.data.find(item => item.id === id);
    if (!item) throw new Error('الواجب غير موجود.');
    return item;
  }
  function owns(item) {
    if (item.teacherId ? item.teacherId !== me().username : me().username !== 'teacher') throw new Error('هذا الواجب لمعلم آخر.');
  }
  async function safely(action) {
    try { return result(true, await action(), 'تم الحفظ محليًا.'); }
    catch (error) { return result(false, null, error.name === 'QuotaExceededError' ? 'مساحة المتصفح ممتلئة؛ احذف المرفق أو استخدم ملفًا أصغر ثم أعد المحاولة.' : error.message); }
  }
  function validateAttachment(file) {
    if (!file || !Number.isInteger(file.size) || file.size < 1 || file.size > 1024 * 1024 ||
        !['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
        !new RegExp('^data:' + file.type.replace('/', '\\/') + ';base64,[A-Za-z0-9+/]+=*$').test(file.data || '')) {
      throw new Error('اختر PDF أو صورة JPG/PNG/WebP بحجم لا يتجاوز 1 ميغابايت.');
    }
    if (file.data.length > 1450000) throw new Error('المرفق أكبر من الحجم المسموح.');
    return { name: String(file.name).slice(0, 180), type: file.type, size: file.size, data: file.data };
  }
  async function list(id) {
    return safely(async () => {
      if (!['teacher', 'student'].includes(me()?.role)) throw new Error('غير مسموح.');
      guard(me().role);
      if (me().role === 'teacher' && !id) return [];
      if (me().role === 'teacher') owns(await assignment(id));
      return records().filter(row => (!id || row.assignmentId === id) &&
        (me().role === 'student' ? row.studentId === me().username : row.status !== 'draft'));
    });
  }
  async function save(id, input, submit = false) {
    return safely(async () => {
      guard('student');
      const item = await assignment(id);
      if (item.archived) throw new Error('هذا الواجب مؤرشف ولا يقبل تسليمًا جديدًا.');
      const all = records();
      const old = all.find(row => row.assignmentId === id && row.studentId === me().username);
      if (old && ['submitted', 'graded'].includes(old.status)) throw new Error('تم التسليم؛ يمكن التعديل فقط إذا أعاده المعلم.');
      const text = String(input.text || '').trim();
      if (text.length > 6000) throw new Error('الإجابة يجب ألا تتجاوز 6000 حرف.');
      const attachment = input.attachment ? validateAttachment(input.attachment) : null;
      if (submit && !text && !attachment) throw new Error('أضف إجابة أو مرفقًا قبل التسليم.');
      const now = new Date().toISOString();
      const row = { assignmentId: id, studentId: me().username, studentName: me().name || me().username,
        text, attachment, status: submit ? 'submitted' : 'draft', updatedAt: now,
        submittedAt: submit ? now : null, revision: (old?.revision || 0) + 1,
        previousFeedback: old?.feedback || old?.previousFeedback || '',
        late: submit && AwnUtils.today('Asia/Amman') > item.dueDate };
      AwnDemo.write(key, [...all.filter(entry => entry.assignmentId !== id || entry.studentId !== me().username), row]);
      return row;
    });
  }
  async function review(id, studentId, input) {
    return safely(async () => {
      guard('teacher'); const item = await assignment(id); owns(item);
      const all = records(); const old = all.find(row => row.assignmentId === id && row.studentId === studentId);
      if (!old || !['submitted', 'graded'].includes(old.status)) throw new Error('لا يوجد تسليم قابل للتصحيح.');
      const feedback = String(input.feedback || '').trim();
      const returning = input.status === 'returned';
      const score = Number(input.score);
      if (feedback.length > 3000 || (returning && !feedback)) throw new Error('أضف سبب الإعادة، بحد أقصى 3000 حرف.');
      if (!returning && (String(input.score).trim() === '' || !Number.isFinite(score) || score < 0 || score > (item.maxScore || 100))) throw new Error('أدخل علامة صحيحة ضمن الحد الأعلى.');
      const row = { ...old, status: returning ? 'returned' : 'graded', score: returning ? null : score,
        feedback, reviewedAt: new Date().toISOString(), reviewedBy: me().username };
      AwnDemo.write(key, all.map(entry => entry === old ? row : entry)); return row;
    });
  }
  async function update(id, input) {
    return safely(async () => {
      guard('teacher'); const item = await assignment(id); owns(item);
      const title = String(input.title || '').trim(), subject = String(input.subject || '').trim();
      const instructions = String(input.instructions || '').trim(), maxScore = Number(input.maxScore);
      if (!title || title.length > 160 || !subject || subject.length > 100 || instructions.length > 6000 ||
          !AwnUtils.validDate(input.dueDate) || !Number.isFinite(maxScore) || maxScore < 1 || maxScore > 1000) throw new Error('تحقق من العنوان والمادة والموعد والعلامة القصوى (1–1000).');
      const reviewed = records().filter(row => row.assignmentId === id && row.status === 'graded');
      if (reviewed.length && maxScore !== (item.maxScore || 100)) throw new Error('لا يمكن تغيير العلامة القصوى بعد تصحيح تسليمات.');
      const all = await AwnDemo.collection('awn_assignments', 'assignments.json');
      const attachment = input.attachment === undefined ? item.attachment || null : input.attachment ? AssignmentService.validateAttachment(input.attachment) : null;
      const changed = { ...item, title, subject, dueDate: input.dueDate, instructions, maxScore, attachment, archived: Boolean(input.archived), teacherId: me().username };
      AwnDemo.write('awn_assignments', all.map(row => row.id === id ? changed : row)); return changed;
    });
  }
  window.AssignmentWorkflow = Object.freeze({ list, save, review, update });
})();
