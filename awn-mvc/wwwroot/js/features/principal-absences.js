(() => {
  const escape = value => AwnUtils.escapeHtml(String(value ?? ""));
  let selectedDate = "";
  const icon = name => `<span class="material-symbols-outlined" aria-hidden="true">${name}</span>`;
  function table(records) {
    if (!records.length) return `<div class="pa-empty">${icon('event_available')}<h3>لا يوجد غياب مسجّل</h3><p>لا توجد أسماء غائبة في الكشوف الصباحية المرسلة لهذا التاريخ.</p></div>`;
    return `<div class="pa-table-scroll"><table class="pa-table"><caption class="pa-sr-only">أسماء الطلبة الغائبين حسب الصف والشعبة</caption><thead><tr><th scope="col">#</th><th scope="col">اسم الطالب</th><th scope="col">الصف</th><th scope="col">الشعبة</th></tr></thead><tbody>${records.map((row,i)=>`<tr><td class="pa-index">${i+1}</td><th scope="row"><span class="pa-student">${icon('person')}<span>${escape(row.studentName)}</span></span></th><td>${escape(row.gradeName)}</td><td><span class="pa-section">${escape(row.className)}</span></td></tr>`).join('')}</tbody></table></div>`;
  }
  async function mount(host) {
    host.innerHTML = `<section class="sql-card pa-workspace"><header class="pa-heading"><div class="pa-title-icon">${icon('groups')}</div><div><h2>كشف الغياب الصباحي</h2><p>أسماء الطلبة الغائبين في الكشوف المرسلة، مرتبة حسب الصف والشعبة.</p></div></header><div class="pa-toolbar"><form data-absence-date data-ignore-dirty><label>تاريخ الكشف<input type="date" name="date" value="${escape(selectedDate)}" required></label><button type="submit">${icon('calendar_month')}<span>عرض الكشف</span></button></form><label class="pa-search">بحث عن طالب أو صف أو شعبة<div>${icon('search')}<input type="search" placeholder="اكتب اسم الطالب أو شعبته…" data-absence-search disabled></div></label></div><p data-absence-status role="status" class="pa-status"></p><div data-absence-summary class="pa-summary" hidden></div><div data-absence-results aria-busy="false"></div></section>`;
    const form=host.querySelector('form'), status=host.querySelector('[data-absence-status]'),results=host.querySelector('[data-absence-results]'),summary=host.querySelector('[data-absence-summary]'),search=host.querySelector('[data-absence-search]'),dateInput=form.elements.date,button=form.querySelector('button');
    let records=[];
    function render(){const q=search.value.trim().toLocaleLowerCase('ar');const filtered=records.filter(r=>[r.studentName,r.gradeName,r.className].some(v=>String(v??'').toLocaleLowerCase('ar').includes(q)));results.innerHTML=q&&!filtered.length?'<div class="pa-empty"><h3>لا توجد نتائج مطابقة</h3><p>جرّب اسمًا آخر أو امسح البحث لعرض الكشف كاملًا.</p></div>':table(filtered);status.textContent=q?`عرض ${filtered.length} من ${records.length} طالب غائب`:'';}
    search.addEventListener('input',render);
    async function load(date){dateInput.disabled=button.disabled=search.disabled=true;results.setAttribute('aria-busy','true');status.setAttribute('role','status');status.textContent='جارٍ تحميل كشف الغياب…';results.replaceChildren();summary.hidden=true;
      try{const data=await AwnHttp.data('/api/attendance/absences'+(date?'?date='+encodeURIComponent(date):''));selectedDate=dateInput.value=data.date;records=data.records;search.value='';summary.innerHTML=`<div>${icon('person_off')}<span>الطلبة الغائبون<strong>${records.length}</strong></span></div><div>${icon('school')}<span>الصفوف المشمولة<strong>${new Set(records.map(r=>r.gradeId)).size}</strong></span></div><div>${icon('meeting_room')}<span>الشعب المشمولة<strong>${new Set(records.map(r=>r.classId)).size}</strong></span></div>`;summary.hidden=false;render();search.disabled=false;}
      catch{status.setAttribute('role','alert');status.textContent='تعذّر تحميل كشف الغياب. أعد المحاولة.';}
      finally{dateInput.disabled=button.disabled=false;results.setAttribute('aria-busy','false');}
    }
    form.addEventListener('submit',e=>{e.preventDefault();if(!button.disabled)load(dateInput.value);});await load(selectedDate);
  }
  window.AwnPrincipalAbsences=Object.freeze({mount});
})();
