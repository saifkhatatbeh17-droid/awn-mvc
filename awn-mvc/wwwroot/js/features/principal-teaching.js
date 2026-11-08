(() => {
  const states = new Set();
  const esc = value => AwnUtils.escapeHtml(String(value ?? "")).replace(/"/g,"&quot;").replace(/'/g,"&#39;");
  const days = {7:"الأحد",1:"الإثنين",2:"الثلاثاء",3:"الأربعاء",4:"الخميس"};
  const symbol = name => `<span class="material-symbols-outlined" aria-hidden="true">${name}</span>`;
  const options = (rows, selected = "") => rows.map(r=>`<option value="${esc(r.id)}" ${r.id===selected?"selected":""}>${esc(r.name)}</option>`).join("");
  async function all(url) {
    const rows=[]; let offset=0;
    while(true){const d=await AwnHttp.data(`${url}${url.includes("?")?"&":"?"}offset=${offset}&limit=200`);rows.push(...d.records);offset+=d.records.length;if(!d.records.length||offset>=d.total)return rows;}
  }
  const assignments = s => s.rows.filter(r=>r.employeeId===s.teacher&&r.termId===s.term);
  const activeRows = s => assignments(s).filter(r=>r.status==="active");
  function message(s, text, error=false) {
    const node=s.host.querySelector("[data-pt-message]");if(!node)return;
    node.textContent=text;node.setAttribute("role",error?"alert":"status");node.hidden=!text;
    if(error)node.focus();
  }
  function discard(s){if(window.AwnWorkloadConfiguration&&!AwnWorkloadConfiguration.canLeave())return false;return !s.dirty||window.confirm("لديك نصاب أو إسناد غير محفوظ. هل تريد ترك التعديلات؟");}
  async function context(s) {
    s.terms=await all(`/api/school-links/${s.school}/options/terms?yearId=${encodeURIComponent(s.year)}`);
    if(!s.terms.some(t=>t.id===s.term))s.term=s.terms.find(t=>t.startDate<=s.today&&s.today<=t.endDate)?.id||s.terms[0]?.id||"";
    s.classes=await all(`/api/enrollments/${s.school}/options/classes?yearId=${encodeURIComponent(s.year)}`);
  }
  function teacherList(s) {
    const termRows=s.rows.filter(r=>r.termId===s.term&&r.status==="active");
    const filtered=s.teachers.filter(t=>(!s.specialty||(s.specialty==="__missing"?!t.specialization:t.specialization===s.specialty))&&`${t.name} ${t.specialization||""} ${t.code}`.toLocaleLowerCase().includes(s.search.toLocaleLowerCase()));
    s.host.querySelector("[data-pt-teachers]").innerHTML=filtered.map(t=>{
      const rows=termRows.filter(r=>r.employeeId===t.id),complete=rows.every(r=>r.weeklyPeriods!==null);
      return `<button type="button" class="pt-teacher ${s.teacher===t.id?"is-selected":""}" data-pt-teacher="${esc(t.id)}" aria-pressed="${s.teacher===t.id}"><span class="pt-avatar">${symbol("person")}</span><span><strong>${esc(t.name)}</strong><small>${esc(t.specialization||"التخصص غير مسجل")}</small><small>${rows.length} شعبة · ${complete?rows.reduce((n,r)=>n+(r.weeklyPeriods||0),0)+" حصة أسبوعيًا":"النصاب غير مكتمل"}</small></span>${s.teacher===t.id?symbol("check_circle"):""}</button>`;
    }).join("")||'<p class="pt-empty">لا يوجد معلم مطابق للبحث.</p>';
    s.host.querySelector("[data-pt-count]").textContent=`${filtered.length} معلم`;
  }
  function quotaRow(s,r) {
    return `<form data-pt-quota="${esc(r.id)}" class="pt-quota"><div><strong>${esc(r.className)}</strong><small>${esc(r.subjectName)}${r.status!=="active"?" · إسناد متوقف":""}</small></div><label>حصص أسبوعية<input name="weeklyPeriods" aria-label="عدد حصص ${esc(r.className)} الأسبوعية" type="number" min="1" max="50" required value="${esc(s.drafts.get(r.id)??r.weeklyPeriods)}"></label><span class="pt-scheduled">${r.scheduledPeriods||0}<small>مجدولة حاليًا</small></span><button type="submit" class="pt-secondary">${symbol(r.status==="active"?"save":"refresh")}${r.status==="active"?"حفظ النصاب":"إعادة تفعيل"}</button></form>`;
  }
  function preview(s) {
    const p=s.preview;if(!p)return "";
    return `<section class="pt-card pt-preview" aria-labelledby="pt-preview-title"><header class="pt-section-title"><div><h3 id="pt-preview-title" tabindex="-1">${symbol("calendar_month")}معاينة توزيع الحصص</h3><p>النصاب ${p.total} حصة أسبوعيًا · ${p.existing} سجل مثبت · ${p.records.length} موعد جديد</p><p>يسري من <bdi>${esc(p.from)}</bdi> إلى <bdi>${esc(p.to)}</bdi>. تبقى الحصص المثبتة في مواقعها.</p></div></header>${p.records.length?`<div class="pt-week">${[7,1,2,3,4].map(day=>`<section><h4>${days[day]}</h4>${p.records.filter(r=>r.day===day).sort((a,b)=>a.startTime.localeCompare(b.startTime)).map(r=>`<article><bdi>${esc(r.startTime)}–${esc(r.endTime)}</bdi><strong>${esc(r.label)}</strong><small>${esc(r.periodName)} · ${esc(r.roomName)}</small>${r.effectiveFrom?`<small>من ${esc(r.effectiveFrom)} إلى ${esc(r.effectiveTo)}</small>`:""}</article>`).join("")||'<p>لا حصص جديدة</p>'}</section>`).join("")}</div><footer class="pt-footer"><p>حفظ التوزيع يضيف الحصص إلى جدول المعلم الدراسي.</p><button type="button" class="pt-primary" data-pt-apply>${symbol("check_circle")}حفظ التوزيع في الجدول</button><button type="button" class="pt-secondary" data-pt-close-preview>إغلاق المعاينة</button></footer>`:'<p class="pt-empty">النصاب موزع بالفعل؛ لا توجد حصص إضافية لحفظها.</p>'}</section>`;
  }
  function detail(s) {
    const t=s.teachers.find(t=>t.id===s.teacher);
    if(!t)return '<section class="pt-card pt-empty">اختر معلمًا لعرض شعبه وتحديد نصابه.</section>';
    const rows=activeRows(s),old=assignments(s).filter(r=>r.status!=="active"),total=rows.reduce((n,r)=>n+(r.weeklyPeriods||0),0),missing=rows.some(r=>r.weeklyPeriods===null);
    return `<section class="pt-card"><header class="pt-selected-heading"><div class="pt-person"><span class="pt-avatar">${symbol("person")}</span><div><h2>${esc(t.name)}</h2><p>${symbol("school")}${esc(t.specialization||"التخصص غير مسجل لدى الموارد البشرية")}</p></div></div><div class="pt-total"><strong>${missing?"—":total}</strong><span>${missing?"أكمل نصاب الشعب":"حصة أسبوعيًا"}</span></div></header>
      <div class="pt-section-title"><div><h3>الشعب المسندة</h3><p>حدد عدد الحصص لكل شعبة ثم احفظ النصاب.</p></div><button type="button" class="pt-secondary" data-pt-add>${symbol("add")}إسناد شعبة</button></div>
      <div class="pt-quotas">${rows.map(r=>quotaRow(s,r)).join("")||'<div class="pt-empty">لم تسند شعب لهذا المعلم في الفصل المحدد. ابدأ بإسناد شعبة.</div>'}</div>
      ${old.length?`<details class="pt-old"><summary>إسنادات متوقفة (${old.length})</summary>${old.map(r=>quotaRow(s,r)).join("")}</details>`:""}
      <form class="pt-add-form" data-pt-add-form hidden><h3>إسناد شعبة جديدة</h3><div class="pt-fields"><label>الشعبة<select name="classId" required><option value="">اختر الشعبة</option>${options(s.classes)}</select></label><label>المادة<select name="subjectId" required disabled><option value="">اختر الشعبة أولًا</option></select></label><label>الحصص الأسبوعية<input name="weeklyPeriods" type="number" min="1" max="50" required placeholder="مثال: 5"></label></div><div class="pt-buttons"><button type="submit" class="pt-primary">${symbol("save")}حفظ إسناد الشعبة</button><button type="button" class="pt-secondary" data-pt-cancel-add>إلغاء</button></div></form>
      <footer class="pt-distribute"><div><h3>${symbol("auto_awesome")}توزيع الحصص تلقائيًا</h3><p>يوزع نصاب هذا المعلم من الأحد إلى الخميس، مع مراعاة الحصص المثبتة وتعارضات المعلم والشعبة والقاعة.</p><small>تحديد العدد يحفظ النصاب. تظهر مواعيد الحصص في جدول المعلم بعد معاينة التوزيع وحفظه.</small></div><button type="button" class="pt-primary" data-pt-generate ${!rows.length||missing?"disabled":""}>${symbol("calendar_month")}معاينة التوزيع</button></footer></section>${preview(s)}`;
  }
  function render(s) {
    const specs=[...new Set(s.teachers.map(t=>t.specialization).filter(Boolean))].sort();
    s.host.innerHTML=`<div class="pt-context"><label>السنة الدراسية<select data-pt-year>${options(s.years,s.year)}</select></label><label>الفصل الدراسي<select data-pt-term>${options(s.terms,s.term)}</select></label><p>اختر المعلم ← أسند الشعب وحدد النصاب ← عاين التوزيع واحفظه.</p></div><p data-pt-message role="status" tabindex="-1" hidden></p><div data-workload-config></div><div class="pt-layout"><aside class="pt-card pt-directory" aria-label="قائمة المعلمين"><header><h2>المعلمون</h2><span data-pt-count></span></header><label>التخصص<select data-pt-specialty><option value="">جميع التخصصات</option>${specs.map(v=>`<option value="${esc(v)}" ${s.specialty===v?"selected":""}>${esc(v)}</option>`).join("")}<option value="__missing" ${s.specialty==="__missing"?"selected":""}>تخصص غير مسجل</option></select></label><label>بحث عن معلم<input type="search" data-pt-search value="${esc(s.search)}" placeholder="اسم المعلم أو رقمه"></label><div class="pt-teachers" data-pt-teachers></div></aside><div class="pt-detail">${detail(s)}</div></div>`;
    teacherList(s);
    window.AwnWorkloadConfiguration?.mount(s.host.querySelector("[data-workload-config]"),{school:s.school,term:s.term,teachers:s.teachers,teacher:s.teacher});
  }
  async function refresh(s, savedId) {s.rows=await all(`/api/school-links/${s.school}/teaching`);if(savedId)s.drafts.delete(savedId);s.preview=null;s.addDirty=false;s.dirty=s.drafts.size>0;render(s);}
  async function run(s, action) {
    if(s.busy||window.AwnWorkloadConfiguration&&!AwnWorkloadConfiguration.canLeave())return;s.busy=true;s.host.setAttribute("aria-busy","true");
    const controls=[...s.host.querySelectorAll("input,select,button")].map(e=>[e,e.disabled]);controls.forEach(([e])=>e.disabled=true);
    try{await action();}catch(e){message(s,e.message,true);}finally{s.busy=false;s.host.removeAttribute("aria-busy");controls.forEach(([e,disabled])=>{if(e.isConnected)e.disabled=disabled;});}
  }
  async function mount(host,{school}) {
    if(!document.querySelector('[data-pt-styles]')){const style=document.createElement("link");style.rel="stylesheet";style.href="/assets/css/principal-teaching.css?v=teacher-directory-20261108";style.dataset.ptStyles="";document.head.append(style);}
    const s={host,school:encodeURIComponent(school),rows:[],teachers:[],years:[],terms:[],classes:[],year:"",term:"",teacher:"",specialty:"",search:"",preview:null,dirty:false,addDirty:false,drafts:new Map(),busy:false,lookup:0,today:AwnUtils.today("Asia/Amman")};
    states.add(s);host.classList.add("principal-teaching");host.innerHTML='<p role="status">جارٍ تحميل المعلمين والشعب…</p>';
    try {
      [s.teachers,s.years,s.rows]=await Promise.all([all(`/api/school-links/${s.school}/options/teachers`),all(`/api/enrollments/${s.school}/options/years`),all(`/api/school-links/${s.school}/teaching`)]);
      s.year=s.years.find(y=>y.startDate<=s.today&&s.today<=y.endDate)?.id||s.years[0]?.id||"";
      if(s.year)await context(s);
      s.teacher=s.teachers[0]?.id||"";render(s);
    }catch(e){host.innerHTML=`<p role="alert">تعذر تحميل المعلمين والأنصبة: ${esc(e.message)}</p><button type="button" data-sql-go="view-teachers">إعادة المحاولة</button>`;return;}
    host.addEventListener("input",e=>{
      if(e.target.closest("[data-workload-config]"))return;
      if(e.target.matches("[data-pt-search]")){s.search=e.target.value;teacherList(s);return;}
      if(e.target.closest("form")){const quota=e.target.closest("[data-pt-quota]");if(quota)s.drafts.set(quota.dataset.ptQuota,e.target.value);else s.addDirty=true;s.dirty=true;s.preview=null;host.querySelector(".pt-preview")?.remove();}
    });
    host.addEventListener("change",async e=>{
      if(s.busy)return;
      if(e.target.matches("[data-pt-specialty]")){s.specialty=e.target.value;teacherList(s);return;}
      if(e.target.matches("[data-pt-year],[data-pt-term]")) {
        if(!discard(s)){e.target.value=e.target.matches("[data-pt-year]")?s.year:s.term;return;}
        const year=e.target.matches("[data-pt-year]");const value=e.target.value;
        await run(s,async()=>{if(year){s.year=value;s.term="";await context(s);}else s.term=value;s.drafts.clear();s.addDirty=false;s.dirty=false;s.preview=null;render(s);});return;
      }
      if(e.target.name==="classId") {
        const form=e.target.form,select=form.elements.subjectId,seq=++s.lookup;select.disabled=true;
        select.innerHTML='<option value="">جارٍ تحميل المواد…</option>';s.dirty=true;s.addDirty=true;
        try{const subjects=e.target.value?await all(`/api/school-links/${s.school}/options/subjects?classId=${encodeURIComponent(e.target.value)}`):[];if(seq!==s.lookup||!form.isConnected)return;select.innerHTML='<option value="">اختر المادة</option>'+options(subjects);select.disabled=!subjects.length;if(!subjects.length)message(s,"لا توجد مواد متاحة لهذه الشعبة.",true);}catch(err){if(seq===s.lookup){select.innerHTML='<option value="">تعذر تحميل المواد</option>';message(s,err.message,true);}}
      }
    });
    host.addEventListener("click",async e=>{
      const b=e.target.closest("button");if(!b||s.busy)return;
      if(b.dataset.ptTeacher){if(!discard(s))return;s.teacher=b.dataset.ptTeacher;s.drafts.clear();s.addDirty=false;s.dirty=false;s.preview=null;render(s);return;}
      if(b.hasAttribute("data-pt-add")){const f=host.querySelector("[data-pt-add-form]");f.hidden=false;f.elements.classId.focus();return;}
      if(b.hasAttribute("data-pt-cancel-add")){if(!discard(s))return;s.drafts.clear();s.addDirty=false;s.dirty=false;render(s);return;}
      if(b.hasAttribute("data-pt-close-preview")){s.preview=null;host.querySelector(".pt-preview")?.remove();return;}
      if(b.hasAttribute("data-pt-generate")||b.hasAttribute("data-pt-apply")) {
        if(s.dirty){message(s,"احفظ تغييرات النصاب أو إسناد الشعبة قبل معاينة التوزيع.",true);return;}
        const apply=b.hasAttribute("data-pt-apply"),token=s.preview?.token;
        await run(s,async()=>{
          const result=await AwnHttp.data(`/api/timetable/${s.school}/auto-distribute`,{method:"POST",body:JSON.stringify({employeeId:s.teacher,termId:s.term,apply,token:apply?token:null}),timeoutMs:30000});
          if(apply){await refresh(s);message(s,"حُفظ التوزيع. الحصص متاحة الآن في الجدول الدراسي للمعلم.");}
          else{s.preview=result;render(s);host.querySelector("#pt-preview-title")?.focus();}
        });
      }
    });
    host.addEventListener("submit",async e=>{
      const form=e.target;if(!form.matches("[data-pt-quota],[data-pt-add-form]"))return;e.preventDefault();if(s.busy||!form.reportValidity())return;
      const values=Object.fromEntries(new FormData(form)),row=s.rows.find(r=>r.id===form.dataset.ptQuota);
      if(row&&s.addDirty){message(s,"احفظ إسناد الشعبة الجديدة أو ألغِه قبل تعديل الأنصبة الأخرى.",true);return;}
      const payload={employeeId:s.teacher,yearId:s.year,termId:s.term,classId:row?.classId||values.classId,subjectId:row?.subjectId||values.subjectId,weeklyPeriods:Number(values.weeklyPeriods),status:"active",revision:row?.revision||null,note:row?"تحديث النصاب الأسبوعي للشعبة من مدير المدرسة":"إسناد شعبة ونصاب أسبوعي من مدير المدرسة"};
      await run(s,async()=>{await AwnHttp.data(`/api/school-links/${s.school}/teaching${row?"/"+encodeURIComponent(row.id):""}`,{method:row?"PATCH":"POST",body:JSON.stringify(payload)});await refresh(s,row?.id);message(s,s.dirty?"حُفظ نصاب الشعبة. بقيت تعديلات شعب أخرى غير محفوظة.":"حُفظ إسناد الشعبة والنصاب. يمكنك الآن معاينة التوزيع التلقائي.");});
    });
  }
  window.addEventListener("beforeunload",e=>{if([...states].some(s=>s.host.isConnected&&s.dirty)){e.preventDefault();e.returnValue="";}});
  window.AwnPrincipalTeaching={mount,canLeave(){for(const s of states){if(!s.host.isConnected){states.delete(s);continue;}if(s.busy||!discard(s))return false;}return true;},commitLeave(){for(const s of states){s.dirty=false;s.addDirty=false;s.drafts.clear();}}};
})();
