// Student-facing schedule, learning resources and live assignment summary.
(() => {
  const scheduleKey = 'awn_student_schedule_v1';
  const escape = value => AwnUtils.escapeHtml(String(value ?? ''));
  const defaultSchedule = [
    { day: 'الأحد', lessons: [{ time: '08:00', subject: 'الرياضيات', room: 'الصف العاشر — أ' }, { time: '09:00', subject: 'اللغة العربية', room: 'الصف العاشر — أ' }, { time: '10:00', subject: 'العلوم', room: 'مختبر العلوم' }] },
    { day: 'الإثنين', lessons: [{ time: '08:00', subject: 'اللغة الإنجليزية', room: 'الصف العاشر — أ' }, { time: '09:00', subject: 'الرياضيات', room: 'الصف العاشر — أ' }, { time: '11:00', subject: 'التربية الإسلامية', room: 'الصف العاشر — أ' }] },
    { day: 'الثلاثاء', lessons: [{ time: '08:00', subject: 'العلوم', room: 'مختبر العلوم' }, { time: '10:00', subject: 'اللغة العربية', room: 'الصف العاشر — أ' }, { time: '11:00', subject: 'الحاسوب', room: 'مختبر الحاسوب' }] },
    { day: 'الأربعاء', lessons: [{ time: '09:00', subject: 'الرياضيات', room: 'الصف العاشر — أ' }, { time: '10:00', subject: 'اللغة الإنجليزية', room: 'الصف العاشر — أ' }, { time: '11:00', subject: 'التربية الرياضية', room: 'الملعب' }] },
    { day: 'الخميس', lessons: [{ time: '08:00', subject: 'اللغة العربية', room: 'الصف العاشر — أ' }, { time: '09:00', subject: 'العلوم', room: 'مختبر العلوم' }, { time: '10:00', subject: 'الفنون', room: 'قاعة الأنشطة' }] },
  ];
  const resources = [
    { id: 'math-fractions', title: 'مراجعة المعادلات الخطية', subject: 'الرياضيات', type: 'ملخص تفاعلي', icon: 'functions', description: 'خطوات حل المعادلة الخطية والتحقق من صحة الناتج.', body: '١. بسّط طرفي المعادلة.\n٢. اجمع الحدود المتشابهة.\n٣. اعزل المتغير بإجراء العملية العكسية على الطرفين.\n٤. عوّض بالقيمة الناتجة للتحقق.' },
    { id: 'arabic-reading', title: 'مهارات فهم المقروء', subject: 'اللغة العربية', type: 'دليل دراسة', icon: 'menu_book', description: 'استراتيجيات تحديد الفكرة الرئيسة ومعاني المفردات.', body: 'اقرأ العنوان أولًا، ثم حدّد الفكرة الرئيسة في كل فقرة. استدل على معنى المفردة من سياقها، واستشهد بجملة من النص قبل صياغة الإجابة.' },
    { id: 'science-cells', title: 'مقدمة في الخلية', subject: 'العلوم', type: 'بطاقة مراجعة', icon: 'biotech', description: 'مراجعة مبسطة لأجزاء الخلية ووظيفة كل جزء.', body: 'الغشاء الخلوي ينظم مرور المواد. السيتوبلازم وسط تحدث فيه عمليات الخلية. النواة تحتوي المادة الوراثية وتنسق أنشطة الخلية.' },
    { id: 'english-vocabulary', title: 'مفردات الوحدة: البيئة', subject: 'اللغة الإنجليزية', type: 'قائمة مفردات', icon: 'translate', description: 'مفردات أساسية مع ترجمتها لمراجعة الوحدة.', body: 'environment — البيئة\nrecycle — يعيد التدوير\npollution — التلوث\nconserve — يحافظ على\nrenewable energy — الطاقة المتجددة' },
    { id: 'islamic-values', title: 'قيم التعاون والإحسان', subject: 'التربية الإسلامية', type: 'ورقة عمل', icon: 'volunteer_activism', description: 'أسئلة تأملية قصيرة حول التعاون في المجتمع.', body: 'فكر في موقف تعاوني عشته أو شاهدته. اذكر أثر التعاون على أفراد المجتمع، واقترح عملًا بسيطًا يمكنك القيام به هذا الأسبوع.' },
    { id: 'computer-web', title: 'أساسيات تصميم صفحة ويب', subject: 'الحاسوب', type: 'دليل عملي', icon: 'code', description: 'تعرف على بنية HTML والعناوين والفقرات والروابط.', body: 'تبدأ صفحة HTML بتعريف نوع المستند، ثم عنصر html. ضع بيانات الصفحة داخل head والمحتوى المرئي داخل body. استخدم العناوين بترتيب منطقي وأضف وصفًا بديلًا للصور.' },
  ];
  let resourceSubject = 'الكل';

  function scheduleState() {
    try {
      const saved = AwnDemo.read(scheduleKey, null);
      if (Array.isArray(saved) && saved.length) return saved;
    } catch {}
    return defaultSchedule;
  }
  function renderSchedule() {
    const select = document.getElementById('student-schedule-day');
    const host = document.getElementById('student-schedule-list');
    if (!select || !host) return;
    const days = scheduleState();
    const previous = select.value;
    select.innerHTML = days.map(day => `<option value="${escape(day.day)}">${escape(day.day)}</option>`).join('');
    select.value = days.some(day => day.day === previous) ? previous : days[0].day;
    const active = days.find(day => day.day === select.value);
    host.innerHTML = active?.lessons?.length ? active.lessons.map((lesson, index) => `<article class="student-lesson-card"><time datetime="${escape(lesson.time)}">${escape(lesson.time)}</time><span class="student-lesson-number">${index + 1}</span><div><h3>${escape(lesson.subject)}</h3><p>${escape(lesson.room || 'لم يحدد المكان')}</p></div><span class="material-symbols-outlined" aria-hidden="true">school</span></article>`).join('') : '<p class="student-learning-empty">لا توجد حصص مسجلة لهذا اليوم في بيانات العرض.</p>';
  }
  function renderIdentityAndStats() {
    const user = window.AwnSession?.current?.();
    const title = document.getElementById('student-welcome-title');
    if (title) title.textContent = user?.name ? `مرحباً بك، ${user.name} 🎓` : 'مرحباً بك 🎓';
    const average = document.getElementById('student-average-value');
    if (average) average.textContent = '—';
  }
  function renderResources() {
    const host = document.getElementById('student-resource-list');
    const filters = document.getElementById('student-resource-filters');
    const search = document.getElementById('student-resource-search');
    if (!host || !filters || !search) return;
    const subjects = ['الكل', ...new Set(resources.map(item => item.subject))];
    filters.innerHTML = subjects.map(subject => `<button type="button" class="student-resource-filter${resourceSubject === subject ? ' is-active' : ''}" data-resource-subject="${escape(subject)}" aria-pressed="${resourceSubject === subject}">${escape(subject)}</button>`).join('');
    const query = search.value.trim().toLocaleLowerCase('ar');
    const matches = resources.filter(item => (resourceSubject === 'الكل' || item.subject === resourceSubject) && `${item.title} ${item.subject} ${item.type} ${item.description}`.toLocaleLowerCase('ar').includes(query));
    host.innerHTML = matches.length ? matches.map(item => `<article class="student-resource-card"><div class="student-resource-icon"><span class="material-symbols-outlined" aria-hidden="true">${escape(item.icon)}</span></div><span class="student-resource-type">${escape(item.type)}</span><h3>${escape(item.title)}</h3><p>${escape(item.subject)} · ${escape(item.description)}</p><button type="button" data-resource-open="${escape(item.id)}">فتح المورد</button></article>`).join('') : '<p class="student-learning-empty">لا توجد مصادر تطابق البحث. جرّب كلمة أخرى أو اختر مادة مختلفة.</p>';
  }
  function previewResource(id) {
    const item = resources.find(resource => resource.id === id);
    const host = document.getElementById('student-resource-preview');
    if (!item || !host) return;
    host.hidden = false;
    host.innerHTML = `<div class="student-resource-preview-heading"><div><span>${escape(item.subject)} · ${escape(item.type)}</span><h3>${escape(item.title)}</h3></div><button type="button" data-resource-close aria-label="إغلاق معاينة المورد">إغلاق</button></div><p>${escape(item.body).replace(/\n/g, '<br>')}</p><small>مورد نصي توضيحي محفوظ ضمن الواجهة، ويمكن استبداله بالمحتوى المعتمد للمدرسة.</small>`;
    host.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
  }
  document.addEventListener('change', event => {
    if (event.target.id === 'student-schedule-day') renderSchedule();
    if (event.target.id === 'student-resource-search') renderResources();
  });
  document.addEventListener('input', event => {
    if (event.target.id === 'student-resource-search') renderResources();
  });
  document.addEventListener('click', event => {
    const filter = event.target.closest('[data-resource-subject]');
    if (filter) { resourceSubject = filter.dataset.resourceSubject; renderResources(); }
    const open = event.target.closest('[data-resource-open]');
    if (open) previewResource(open.dataset.resourceOpen);
    if (event.target.closest('[data-resource-close]')) { const preview = document.getElementById('student-resource-preview'); preview.hidden = true; preview.replaceChildren(); }
  });
  document.addEventListener('DOMContentLoaded', () => { renderSchedule(); renderResources(); renderIdentityAndStats(); });
  window.renderStudentAssignments = async function renderStudentAssignments() {
    if (window.AwnAssignments) await AwnAssignments.summary();
  };
  window.AwnStudentLearning = Object.freeze({ renderSchedule, renderResources, resources: () => resources.map(({ body, ...item }) => item) });
})();
