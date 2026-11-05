/* Local grade publication lifecycle. Server enforcement is required in production. */
window.GradebookService = (() => {
  const KEY = 'awn_gradebooks_v1';
  const students = [...AwnFamilyDirectory.students];
  const scopes = [];
  for (const classId of ['a', 'b']) for (const subject of ['arabic', 'islamic']) for (const term of [1, 2]) {
    scopes.push({ id: `2026-2027|${term}|${classId}|${subject}|teacher`, teacherId: 'teacher', year: '2026–2027', term, gradeId:'10', gradeLabel:'الصف العاشر', stage:'basic', program:'national',
      className: `العاشر الأساسي — شعبة (${classId === 'a' ? 'أ' : 'ب'})`, subject: subject === 'arabic' ? 'اللغة العربية' : 'التربية الإسلامية',
      roster: students.filter(student => student.classId === classId).map(({ id, name }) => ({ id, name })) });
  }
  for (const grade of GradingPolicy.catalog.grades) for (const program of GradingPolicy.catalog.programs) {
    if ((grade.id==='10'&&program.id==='national') || (program.id==='vocational'&&grade.stage!=='secondary')) continue;
    const studentId=`demo-${program.id}-${grade.id}`;
    students.push({id:studentId,name:`طالب تجريبي — ${grade.label}`,classId:`${program.id}-${grade.id}`,guardians:[]});
    for(const term of [1,2]) scopes.push({id:`2026-2027|${term}|${program.id}-${grade.id}|teacher`,teacherId:'teacher',year:'2026–2027',term,gradeId:grade.id,gradeLabel:grade.label,stage:grade.stage,program:program.id,className:`${grade.label} — شعبة تجريبية`,subject:grade.stage==='kg'?'التعلم والنمو':'اللغة العربية',roster:[{id:studentId,name:`طالب تجريبي — ${grade.label}`}]});
  }
  const me = () => AwnSession.current();
  const read = () => AwnDemo.read(KEY, []).map(sheet => ({...scopeFor(sheet.id),...sheet,schema:sheet.schema || GradingPolicy.legacy(),publications:(sheet.publications || []).map(publication=>({...publication,schema:publication.schema || GradingPolicy.legacy()}))}));
  function guard(roles) {
    AwnDemo.assertEnabled();
    if (!me()?.username || !roles.includes(me().role)) throw new Error('ليس لديك صلاحية لهذا الإجراء.');
  }
  function response(action) {
    try { return AwnUtils.response(true, action(), 'تم الحفظ محليًا.'); }
    catch (error) { return AwnUtils.response(false, null, error.name === 'QuotaExceededError' ? 'مساحة التخزين ممتلئة. لم يُحفظ التغيير؛ أعد المحاولة بعد توفير مساحة.' : error.message); }
  }
  function scopeFor(id) { const scope = scopes.find(scope => scope.id === id); if (!scope) throw new Error('سجل غير معروف.'); return scope; }
  function initial(scope) {
    const schema=GradingPolicy.resolve(scope);
    return { ...scope, schema, status: 'draft', revision: 0, rows: scope.roster.map(row => ({ studentId: row.id, name: row.name, scores: Array(schema?.components.length || 0).fill(null),total:null })), history: [], publications: [] };
  }
  function event(sheet, action, note) {
    return { action, note, actor: me().username, role: me().role, name: me().name || me().username, at: new Date().toISOString(), revision: sheet.revision + 1 };
  }
  function current(id, revision) {
    const scope = scopeFor(id), all = read(), sheet = all.find(sheet => sheet.id === id) || initial(scope);
    if (sheet.revision !== revision) throw new Error('تغير السجل منذ فتحه. حدّث الصفحة قبل المتابعة.');
    return { all, sheet, scope };
  }
  function persist(all, sheet, action, note) {
    const updated = { ...sheet, revision: sheet.revision + 1, updatedAt: new Date().toISOString(), history: [...sheet.history, event(sheet, action, note)] };
    AwnDemo.write(KEY, [...all.filter(item => item.id !== sheet.id), updated]);
    return updated;
  }
  const ownChildren = () => students.filter(student => student.guardians.includes(me().username));
  function list() {
    return response(() => {
      guard(['teacher', 'supervisor', 'principal', 'student', 'parent', 'admin']);
      const all = read();
      if (me().role === 'teacher') return { sheets: scopes.filter(scope => scope.teacherId === me().username).map(scope => ({...(all.find(sheet => sheet.id === scope.id) || initial(scope)),availableSchema:GradingPolicy.resolve(scope)})), children: [] };
      if (['supervisor','principal','admin'].includes(me().role)) return { sheets: all, children: [] };
      const allowed = me().role === 'student' ? [me().username] : ownChildren().map(student => student.id);
      const sheets = all.filter(sheet => sheet.status === 'published').flatMap(sheet => {
        const rows = sheet.rows.filter(row => allowed.includes(row.studentId));
        return rows.length ? [{ id: sheet.id, year: sheet.year, term: sheet.term, className: sheet.className, subject: sheet.subject, gradeId:sheet.gradeId,gradeLabel:sheet.gradeLabel,stage:sheet.stage,program:sheet.program,schema:sheet.schema, status: sheet.status, publishedAt: sheet.publishedAt, rows }] : [];
      });
      return { sheets, children: me().role === 'parent' ? ownChildren().map(({ id, name }) => ({ id, name })) : [] };
    });
  }
  function save(id, rows, submit, revision, schemaToken) {
    return response(() => {
      guard(['teacher']); const { all, sheet, scope } = current(id, revision);
      if (scope.teacherId !== me().username) throw new Error('هذا السجل ليس من تكليفك.');
      if (!['draft','returned'].includes(sheet.status)) throw new Error('السجل مقفل للتعديل في هذه المرحلة.');
      const schema=sheet.schema;
      if(!schema)throw new Error('لا يوجد مخطط تقييم فعال لهذا الصف والمبحث. اطلب من مسؤول النظام إعداده.');
      if(schemaToken!==`${schema.id}:${schema.version}`)throw new Error('تغير مخطط التقييم منذ فتح السجل. حدّثه قبل الحفظ.');
      if (!Array.isArray(rows) || rows.length !== scope.roster.length || new Set(rows.map(row => row.studentId)).size !== rows.length) throw new Error('قائمة الطلاب غير مطابقة للسجل.');
      const checked = scope.roster.map(student => {
        const input = rows.find(row => row.studentId === student.id);
        if (!input || !Array.isArray(input.scores) || input.scores.length !== schema.components.length) throw new Error('أكمل مكونات تقييم كل طالب بحسب المخطط.');
        const scores = input.scores.map((value, index) => {
          if (value === null || value === '') { if (submit) throw new Error('أكمل جميع العلامات قبل الإرسال للتدقيق.'); return null; }
          if(schema.mode==='descriptive') {
            if(!schema.levels.some(level=>level.id===value))throw new Error('اختر مستوى وصفيًا صالحًا لكل مهارة.');
            return value;
          }
          if (!['number','string'].includes(typeof value) || String(value).trim() === '' || !Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > schema.components[index].max) throw new Error('العلامات يجب أن تكون ضمن الحدود المحددة في مخطط التقييم.');
          return Number(value);
        });
        return { studentId: student.id, name: student.name, scores, ...GradingPolicy.calculate(schema,scores) };
      });
      return persist(all, { ...sheet, rows: checked, status: submit ? 'submitted' : sheet.status }, submit ? 'submit' : 'save', submit ? 'إرسال إلى المشرف للتدقيق' : 'حفظ مسودة');
    });
  }
  function transition(id, action, note, revision) {
    return response(() => {
      guard(['supervisor', 'principal', 'teacher', 'admin']);
      const { all, sheet, scope } = current(id, revision);
      note = String(note || '').trim();
      if (note.length > 2000) throw new Error('الملاحظة يجب ألا تتجاوز 2000 حرف.');
      const role = me().role;
      if (action === 'audit' && role === 'supervisor' && sheet.status === 'submitted') {
        return persist(all, { ...sheet, status: 'reviewed' }, action, note || 'اجتاز التدقيق التربوي');
      }
      if (action === 'return' && ((role === 'supervisor' && sheet.status === 'submitted') || (role === 'principal' && sheet.status === 'reviewed'))) {
        if (!note) throw new Error('اكتب سبب إعادة السجل للمعلم.');
        return persist(all, { ...sheet, status: 'returned' }, action, note);
      }
      if (action === 'publish' && role === 'principal' && sheet.status === 'reviewed') {
        const publishedAt = new Date().toISOString();
        return persist(all, { ...sheet, status: 'published', publishedAt, reopenRequest: null,
          publications: [...sheet.publications, { at: publishedAt, rows: sheet.rows, schema:sheet.schema, revision: sheet.revision + 1 }] }, action, note || 'اعتماد المدير ونشر النتائج وقفلها');
      }
      if (action === 'request-reopen' && role === 'teacher' && scope.teacherId === me().username && sheet.status === 'published' && sheet.reopenRequest?.status !== 'pending') {
        if (note.length < 5) throw new Error('وضح سبب طلب فتح السجل بخمسة أحرف على الأقل.');
        return persist(all, { ...sheet, reopenRequest: { status: 'pending', reason: note, by: me().username, at: new Date().toISOString() } }, action, note);
      }
      if (['allow-reopen', 'deny-reopen'].includes(action) && role === 'admin' && sheet.status === 'published' && sheet.reopenRequest?.status === 'pending') {
        if (!note) throw new Error('اكتب مبرر القرار الإداري.');
        const allow = action === 'allow-reopen';
        return persist(all, { ...sheet, status: allow ? 'returned' : 'published', reopenRequest: { ...sheet.reopenRequest, status: allow ? 'approved' : 'rejected', decision: note, decidedBy: me().username, decidedAt: new Date().toISOString() } }, action, note);
      }
      throw new Error('الإجراء غير متاح لدورك أو لحالة السجل الحالية.');
    });
  }
  function adoptSchema(id,revision) {
    return response(()=>{
      guard(['teacher']);const {all,sheet,scope}=current(id,revision);
      if(scope.teacherId!==me().username||!['draft','returned'].includes(sheet.status))throw new Error('لا يمكن تغيير مخطط هذا السجل في حالته الحالية.');
      if(sheet.rows.some(row=>row.scores.some(value=>value!==null&&value!=='')))throw new Error('لا يمكن تبديل المخطط بعد إدخال تقييمات. تبقى العلامات والمخطط المحفوظان دون تغيير.');
      const schema=GradingPolicy.resolve(scope);if(!schema)throw new Error('لا يوجد مخطط فعال حاليًا.');
      return persist(all,{...sheet,schema,rows:sheet.rows.map(row=>({...row,scores:Array(schema.components.length).fill(null),total:null,outcome:null}))},'schema','اعتماد نسخة مخطط التقييم: '+schema.name);
    });
  }
  return Object.freeze({ list, save, transition, adoptSchema });
})();
