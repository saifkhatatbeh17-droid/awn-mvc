(() => {
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const own=document.querySelector('[data-own-timetable]');let termId='',school='',from='',child='',offset=0,busy=false,pending=false,children=null,admin=false;
 const target=()=>admin?document.querySelector('[data-admin-calendar]'):own;
 const teacherWeek=()=>!admin&&own?.dataset.ownTimetable==='teacher'&&window.AwnTeacherWeek;
 async function render(){const host=target();if(!host||busy)return;busy=true;host.setAttribute('aria-busy','true');
  if(!admin&&host.dataset.ownTimetable==="principal"){
   try{await AwnPrincipalSchedule.render(host);}finally{busy=false;host.removeAttribute("aria-busy");if(pending){pending=false;render();}}
   return;
  }
  if(!admin&&host.dataset.ownTimetable==='student'&&window.AwnStudentWeek){
   try{await AwnStudentWeek.render(host,from);}finally{busy=false;host.removeAttribute('aria-busy');if(pending){pending=false;render();}}
   return;
  }
  const weekly=teacherWeek();const preserved=weekly&&host.querySelector('.tw-heading');
  const focused=document.activeElement;
  const focusSelector=preserved&&host.contains(focused)?focused.matches('[name="termId"]')?'[name="termId"]':focused.matches('[type="submit"]')?'[type="submit"]':null:null;
  const controls=preserved?Array.from(host.querySelectorAll('button,input,select'),el=>({el,disabled:el.disabled})):[];
  controls.forEach(({el})=>el.disabled=true);
  if(!preserved)host.innerHTML='<p role="status">جارٍ تحميل الجدول…</p>';
  else {const feedback=host.querySelector('[data-teacher-week-feedback]');feedback.setAttribute('role','status');feedback.textContent='جارٍ تحميل الجدول…';}
  try{
   if(weekly){
    const data=await AwnHttp.data('/api/timetable/teacher-week'+(termId?'?termId='+encodeURIComponent(termId):''));
    termId=data.termId||'';host.dataset.termId=termId;host.classList.add('teacher-week');host.setAttribute('aria-live','off');
    host.innerHTML=weekly.markup(data);if(focusSelector){const next=host.querySelector(focusSelector);(next&&!next.disabled?next:host.querySelector('h2')).focus({preventScroll:true});}return;
   }
   if(own?.dataset.ownTimetable==='parent'&&!admin&&children===null){children=[];let pos=0;do{const page=await AwnHttp.data('/api/family/children?area=attendance&offset='+pos+'&limit=200');children.push(...page.records);pos+=page.records.length;if(!page.records.length||pos>=page.total)break;}while(true);}
   const data=await AwnHttp.data('/api/timetable/calendar?days=7&offset='+offset+'&limit=50'+(admin?'&schoolId='+encodeURIComponent(school):'')+(from?'&from='+encodeURIComponent(from):'')+(child?'&childId='+encodeURIComponent(child):''));from=data.from;
   host.innerHTML=`<h2>${admin?'جدول المدرسة':'الجدول الدراسي'}</h2><p>الأوقات بتوقيت المدرسة · ${esc(data.from)} ← ${esc(data.to)}</p><form data-schedule-filter><label>ابتداءً من<input name="from" type="date" required value="${esc(from)}"></label>${children?.length&&!admin&&!own?.closest('[data-sql-role]')?`<label>الابن / الابنة<select name="child"><option value="">كل الأبناء المسموح بمتابعة حضورهم</option>${children.map(r=>`<option value="${esc(r.id)}" ${child===r.id?'selected':''}>${esc(r.name)}</option>`).join('')}</select></label>`:''}<button type="submit">عرض / تحديث</button></form>
    ${data.records.length?`<div style="overflow-x:auto"><table><caption>الحصص المسموح بعرضها</caption><thead><tr><th>التاريخ والوقت</th><th>المبحث والشعبة</th><th>المعلم</th><th>القاعة</th></tr></thead><tbody>${data.records.map(r=>`<tr><td>${esc(r.date)}<br>${esc(r.startTime)}–${esc(r.endTime)}</td><td>${esc(r.subjectName)} / ${esc(r.className)}</td><td>${esc(r.teacherName)}${r.isCover ? `<br><small>حصة إشغال${r.originalTeacherName ? ` (بديل عن ${esc(r.originalTeacherName)})` : ''}</small>` : ''}</td><td>${esc(r.roomName||'غير محددة')}</td></tr>`).join('')}</tbody></table></div>`:'<p>لا توجد حصص متاحة في هذه الفترة ضمن صلاحياتك وتسجيلاتك.</p>'}<div><button type="button" data-schedule-prev ${offset===0?'disabled':''}>السابق</button> ${data.records.length?offset+1:0}–${offset+data.records.length} من ${data.total} <button type="button" data-schedule-next ${offset+data.records.length>=data.total?'disabled':''}>التالي</button>${admin?'<button type="button" data-schedule-back>العودة للإعدادات</button>':''}</div>`;
  }catch(error){if(preserved){const feedback=host.querySelector('[data-teacher-week-feedback]');feedback.setAttribute('role','alert');feedback.innerHTML='<p></p><button type="button" data-schedule-retry>إعادة المحاولة</button>';feedback.querySelector('p').textContent='تعذر تحديث الجدول. المعروض ما زال للفصل المبين أعلاه. '+error.message;}else{host.innerHTML='<p role="alert"></p><button type="button" data-schedule-retry>إعادة المحاولة</button>'+(admin?'<button type="button" data-schedule-back>العودة للإعدادات</button>':'');host.querySelector('[role="alert"]').textContent=error.message;}children=null;}
  finally{controls.forEach(({el,disabled})=>{if(el.isConnected)el.disabled=disabled;});busy=false;host.removeAttribute('aria-busy');if(pending){pending=false;render();}}
 }
 document.addEventListener('submit',async e=>{if(!e.target.matches('[data-schedule-filter]'))return;e.preventDefault();if(busy||!e.target.reportValidity())return;const data=new FormData(e.target);if(teacherWeek())termId=String(data.get('termId')||'');else from=String(data.get('from'));if(data.has('child'))child=String(data.get('child')||'');offset=0;await render();});
 document.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b||!target()?.contains(b)||busy)return;if(b.matches('[data-schedule-back]')){document.querySelector('[data-admin-calendar]').hidden=true;document.querySelector('[data-timetable-workspace]').hidden=false;admin=false;return;}if(b.matches('[data-schedule-prev]'))offset=Math.max(0,offset-50);else if(b.matches('[data-schedule-next]'))offset+=50;else if(!b.matches('[data-schedule-retry]'))return;await render();});
 window.AwnScheduleView=Object.freeze({selectChild(id){child=String(id||'');offset=0;if(busy){pending=true;return;}return render();},refresh(){if(busy){pending=true;return;}children=null;return render();},openAdmin(id){admin=true;school=id;child='';offset=0;document.querySelector('[data-timetable-workspace]').hidden=true;document.querySelector('[data-admin-calendar]').hidden=false;return render();}});
 if(own)AwnSession.ready.then(()=>render());
})();
