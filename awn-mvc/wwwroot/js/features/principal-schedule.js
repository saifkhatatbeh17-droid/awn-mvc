(() => {
  const states = new WeakMap();
  const esc = value => AwnUtils.escapeHtml(String(value ?? ""));
  const weekdays = new Intl.DateTimeFormat("ar-JO-u-nu-latn", {weekday:"long", day:"numeric", month:"short", timeZone:"UTC"});
  const dayLabel = date => weekdays.format(new Date(date + "T00:00:00Z"));
  const time = value => esc(String(value ?? "").slice(0,5));
  const needsCover = row => row.absenceStatus && !row.isCover;

  function options(rows, key, label) {
    const values = new Map(rows.filter(row => row[key]).map(row => [row[key], row[label]]));
    return [...values].sort((a,b) => a[1].localeCompare(b[1],"ar"))
      .map(([id,name]) => `<option value="${esc(id)}">${esc(name)}</option>`).join("");
  }

  function weeklyTable(state, rows) {
    if (!rows.length) return '<p class="ps-empty">لا توجد حصص مطابقة في هذا الأسبوع.</p>';
    const slots=[...new Map(state.rows.map(r=>[r.startTime+'|'+r.endTime,{start:r.startTime,end:r.endTime}])).values()].sort((a,b)=>a.start.localeCompare(b.start));
    const classes=[...new Map(rows.map(r=>[r.classId,r.className])).entries()].sort((a,b)=>a[1].localeCompare(b[1],'ar',{numeric:true}));
    const first=new Date(state.from+'T00:00:00Z');first.setUTCDate(first.getUTCDate()-first.getUTCDay());
    const dates=Array.from({length:5},(_,i)=>{const d=new Date(first);d.setUTCDate(d.getUTCDate()+i);return d.toISOString().slice(0,10);});
    const cell=r=>'<article class="ps-grid-lesson '+(needsCover(r)?'ps-warning':'')+'"><strong>'+esc(r.subjectName)+'</strong><span class="ps-grid-teacher">'+esc(r.originalTeacherName||r.teacherName)+'</span>'+(r.roomName?'<small>'+esc(r.roomName)+'</small>':'')+(r.absenceStatus?'<span class="ps-alert">'+(r.absenceStatus==='absent'?'المعلم غائب':'إجازة معتمدة')+'</span>':'')+(r.isCover?'<span class="ps-covered">إشغال: '+esc(r.teacherName)+'</span>':'')+(needsCover(r)?'<button type="button" class="ps-primary" data-ps-cover="'+state.rows.indexOf(r)+'">إسناد إشغال</button>':'')+'</article>';
    return '<p class="ps-grid-hint">الأحد إلى الخميس · المادة واسم المعلم لكل شعبة · مرّر الجدول أفقيًا لرؤية بقية الحصص.</p><div class="ps-grid-scroll" tabindex="0" role="region" aria-label="الجدول الأسبوعي للمدرسة"><table class="ps-week-grid"><caption>الجدول الأسبوعي للحصص حسب الأيام والشعب</caption><thead><tr><th scope="col">اليوم</th><th scope="col">الشعبة</th>'+slots.map((v,i)=>'<th scope="col">الحصة '+(i+1)+'<small dir="ltr">'+time(v.start)+' – '+time(v.end)+'</small></th>').join('')+'</tr></thead><tbody>'+dates.map(date=>classes.map(([id,name],i)=>'<tr class="'+(i===0?'ps-day-start':'')+'">'+(i===0?'<th scope="rowgroup" rowspan="'+classes.length+'" class="ps-grid-day">'+'<div class="ps-day-label"><strong>'+new Intl.DateTimeFormat('ar-JO-u-nu-latn',{weekday:'long',timeZone:'UTC'}).format(new Date(date+'T00:00:00Z'))+'</strong><span>'+new Intl.DateTimeFormat('ar-JO-u-nu-latn',{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(date+'T00:00:00Z'))+'</span></div></th>':'')+'<th scope="row" class="ps-grid-class">'+esc(name)+'</th>'+slots.map(v=>{const lessons=rows.filter(r=>r.date===date&&r.classId===id&&r.startTime===v.start&&r.endTime===v.end);return '<td>'+ (lessons.length?lessons.map(cell).join(''):'<span class="ps-grid-free" aria-label="لا توجد حصة">—</span>')+'</td>';}).join('')+'</tr>').join('')).join('')+'</tbody></table></div>';
  }

  function list(state) {
    const form = state.host.querySelector("[data-ps-filters]");
    const filters = form ? new FormData(form) : null;
    const rows = state.rows.filter(row =>
      !filters ? needsCover(row) :
        ["employeeId","subjectId","classId","buildingName"].every(key => !filters.get(key) || filters.get(key) === row[key]));
    if(filters){state.host.querySelector("[data-ps-results]").innerHTML=weeklyTable(state,rows);state.host.querySelector("[data-ps-count]").textContent=`${rows.length} حصة أسبوعية · ${new Set(rows.map(r=>r.classId)).size} شعب`;return;}
    const days = Map.groupBy(rows, row => row.date);
    state.host.querySelector("[data-ps-count]").textContent = filters
      ? rows.length === state.rows.length ? "" : `عرض ${rows.length} من ${state.rows.length} حصة`
      : `${rows.length} حصة بانتظار الإسناد`;
    state.host.querySelector("[data-ps-results]").innerHTML = [...days].map(([date, lessons]) => `
      <section class="ps-day">
        <h3>${dayLabel(date)} <small>${lessons.length} حصة</small></h3>
        <div class="ps-lessons">${lessons.map(row => `<article class="ps-lesson ${needsCover(row) ? "ps-warning" : ""}">
          <bdi dir="ltr" class="ps-time">${time(row.startTime)} – ${time(row.endTime)}</bdi>
          <div><h4>${esc(row.subjectName)} · ${esc(row.className)}</h4>
            <p>${esc(row.originalTeacherName || row.teacherName)}</p>
            <small>${esc([row.buildingName,row.roomName].filter(Boolean).join(" · ") || "الموقع غير محدد")}</small>
          </div>
          <div class="ps-lesson-status">
            ${row.absenceStatus ? `<span class="ps-alert">${row.absenceStatus === "absent" ? "المعلم غائب" : "إجازة معتمدة"}</span>` : ""}
            ${row.isCover ? `<span class="ps-covered">الإشغال · ${esc(row.teacherName)}</span>` : ""}
            ${needsCover(row) ? `<button type="button" class="ps-primary" data-ps-cover="${state.rows.indexOf(row)}" aria-label="إسناد إشغال · ${esc(row.subjectName)} · ${esc(row.className)} · ${time(row.startTime)}">إسناد إشغال</button>` : ""}
          </div>
        </article>`).join("")}</div>
      </section>`).join("") || (filters
        ? '<p class="ps-empty">لا توجد حصص مطابقة في هذا الأسبوع.</p>'
        : '<p class="ps-empty">لا توجد حصص تحتاج إلى معلم بديل في الفترة المعروضة.</p>');
  }

  async function cover(state, row, opener) {
    const dialog = state.host.querySelector("dialog");
    dialog.innerHTML = `<h3 id="ps-cover-title">إسناد حصة إشغال</h3>
      <p>${esc(row.subjectName)} · ${esc(row.className)} · ${dayLabel(row.date)} · <bdi dir="ltr">${time(row.startTime)} – ${time(row.endTime)}</bdi></p>
      <p data-ps-dialog-status role="status">جارٍ فحص المعلمين المتاحين…</p>
      <form data-ps-assign hidden>
        <label>المعلم البديل<select name="substituteId" required></select></label>
        <label>ملاحظة التكليف <small>اختيارية</small><input name="note" maxlength="1000"></label>
        <button class="ps-primary" type="submit">حفظ التكليف وإشعار المعلم</button>
      </form>
      <form method="dialog"><button type="submit">إغلاق</button></form>`;
    dialog.addEventListener("close", () => opener.focus(), {once:true});
    dialog.showModal();
    const status = dialog.querySelector("[data-ps-dialog-status]");
    const assign = dialog.querySelector("[data-ps-assign]");
    try {
      const query = new URLSearchParams({lessonId:row.id,date:row.date});
      if (state.school) query.set("schoolId",state.school);
      if (row.leaveId) query.set("leaveId",row.leaveId);
      const candidates = await AwnHttp.data("/api/workflows/covers/candidates?" + query);
      if (!dialog.open || !status.isConnected) return;
      const available = candidates.records.filter(candidate => !candidate.onLeave && !candidate.hasLesson && !candidate.hasCover);
      if (!available.length) {
        status.textContent = "لا يوجد معلم متاح لهذه الفترة.";
        return;
      }
      assign.elements.substituteId.innerHTML = '<option value="">اختر المعلم البديل</option>' + options(available,"id","name");
      assign.hidden = false;
      status.textContent = "اختر معلمًا متاحًا لإسناد الحصة إليه.";
      assign.addEventListener("submit",async event => {
        event.preventDefault();
        if (!assign.reportValidity()) return;
        const submit = assign.querySelector("button");
        if (submit.disabled) return;
        const substituteId = assign.elements.substituteId.value;
        const substituteName = assign.elements.substituteId.selectedOptions[0].textContent;
        submit.disabled = true;
        status.setAttribute("role","status");
        status.textContent = "جارٍ حفظ التكليف…";
        try {
          const endpoint = "/api/workflows/covers" + (state.school ? "?" + new URLSearchParams({schoolId:state.school}) : "");
          await AwnHttp.data(endpoint, {method:"POST",body:JSON.stringify({
            lessonId:row.id,date:row.date,leaveId:row.leaveId ?? null,substituteId,
            note:assign.elements.note.value.trim() || "إشغال لحصة معلم غير متاح"
          })});
          row.isCover = true;
          row.teacherName = substituteName;
          dialog.close();
          draw(state,"تم إسناد الإشغال إلى " + substituteName + ".");
          state.host.querySelector("[data-ps-feedback]").focus();
          state.coverage?.();
        } catch (error) {
          status.setAttribute("role","alert");
          status.textContent = error.message;
        } finally { submit.disabled = false; }
      });
    } catch (error) {
      status.setAttribute("role","alert");
      status.textContent = error.message;
    }
  }

  function draw(state, message = "") {
    const {host,rows,from,to} = state;
    const previous = host.querySelector("[data-ps-filters]");
    const values = previous ? new FormData(previous) : null;
    const filter = (key,label,name) => `<label>${label}<select name="${key}"><option value="">الكل</option>${options(rows,key,name)}</select></label>`;
    const weekForm = `<form data-ps-week><label>${state.coverage ? "بداية الفترة" : "ابتداءً من"}<input type="date" name="from" value="${esc(from)}" required></label><button type="submit" class="ps-primary">${state.coverage ? "عرض ٧ أيام" : "عرض الأسبوع"}</button></form>`;
    const results = '<div data-ps-results></div><dialog aria-labelledby="ps-cover-title"></dialog>';
    host.innerHTML = state.coverage ? `
      <header class="ps-coverage-head">
        <div>
          <h2>الحصص التي تحتاج بديلًا</h2>
        </div>
      </header>
      <p data-ps-feedback role="status" tabindex="-1">${esc(message)}</p>
      <section class="ps-coverage-queue" aria-label="قائمة الحصص بانتظار الإشغال">
        <div class="ps-coverage-toolbar">
          <div><p data-ps-count role="status"></p><p>${dayLabel(from)} إلى ${dayLabel(to)} · بتوقيت المدرسة</p></div>
          ${weekForm}
        </div>
        ${results}
      </section>` : `
      <div class="ps-coverage-toolbar ps-schedule-toolbar">
        <div>
          <p><strong>${rows.length} حصة</strong> · ${new Set(rows.map(row=>row.employeeId)).size} معلم</p>
          <p>${dayLabel(from)} إلى ${dayLabel(to)} · بتوقيت المدرسة</p>
        </div>
        ${weekForm}
      </div>
      <p data-ps-feedback role="status" tabindex="-1">${esc(message)}</p>
      <form data-ps-filters aria-label="تصفية حصص المدرسة">
        ${filter("employeeId","المعلم","originalTeacherName")}${filter("subjectId","المادة","subjectName")}${filter("classId","الشعبة","className")}${filter("buildingName","المبنى","buildingName")}
      </form>
      <p data-ps-count role="status"></p>${results}`;
    const filters = host.querySelector("[data-ps-filters]");
    if (values) for (const [key,value] of values) {
      const field = filters.elements[key];
      if ([...field.options].some(option=>option.value===value)) field.value = value;
    }
    filters?.addEventListener("change",()=>list(state));
    filters?.addEventListener("submit",event=>event.preventDefault());
    host.querySelector("[data-ps-results]").addEventListener("click",event=>{
      const button=event.target.closest("[data-ps-cover]");
      if (button) cover(state,rows[Number(button.dataset.psCover)],button);
    });
    host.querySelector("[data-ps-week]").addEventListener("submit",event=>{
      event.preventDefault();
      const date = event.target.elements.from.value;
      if (date) render(host,date);
    });
    list(state);
  }

  async function render(host, from) {
    let state = states.get(host);
    if (!state) { state = {host,rows:[]}; states.set(host,state); }
    if (state.loading || host.querySelector("dialog[open]")) return;
    state.loading = true;
    const feedback = host.querySelector("[data-ps-feedback]");
    if (feedback) {
      feedback.setAttribute("role", "status");
      feedback.textContent = "جارٍ تحديث الحصص…";
    } else host.innerHTML = '<p role="status">جارٍ تحميل الحصص…</p>';
    host.classList.add("principal-schedule");
    try {
      if(!state.coverage){const selected=from||state.from||new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Amman',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());const d=new Date(selected+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-d.getUTCDay());from=d.toISOString().slice(0,10);}
      const params = new URLSearchParams({days:state.coverage?"7":"5",limit:"200"});
      if (state.school) params.set("schoolId",state.school);
      if (from || state.from) params.set("from",from || state.from);
      const rows = [];
      let page;
      do {
        params.set("offset",rows.length);
        page = await AwnHttp.data("/api/timetable/calendar?" + params);
        rows.push(...page.records);
      } while (page.records.length && rows.length < page.total);
      Object.assign(state,{rows,from:page.from,to:page.to});
      draw(state);
    } catch (error) {
      const status = feedback || document.createElement("p");
      status.setAttribute("role","alert");
      status.textContent = "تعذّر تحميل الجدول. " + error.message;
      if (!feedback) {
        const retry = document.createElement("button");
        retry.type = "button";
        retry.textContent = "إعادة المحاولة";
        retry.addEventListener("click",()=>render(host,from));
        host.replaceChildren(status,retry);
      }
    } finally { state.loading = false; }
  }

  function renderCoverage(host, school, refreshHistory) {
    states.set(host, {host, school, rows:[], coverage:refreshHistory});
    return render(host);
  }

  window.AwnPrincipalSchedule = Object.freeze({render, renderCoverage});
})();
