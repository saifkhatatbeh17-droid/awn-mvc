(() => {
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const days={1:'الاثنين',2:'الثلاثاء',3:'الأربعاء',4:'الخميس',5:'الجمعة',6:'السبت',7:'الأحد'},states={active:'نشط',inactive:'غير نشط',cancelled:'ملغى',archived:'مؤرشف'};
 const definitions={periods:{title:'أوقات الحصص',fields:[['code','الرمز','text',true,30],['name','الاسم','text',true,80],['sequenceNo','الترتيب','number',true,32767],['startTime','البداية','time',true],['endTime','النهاية','time',true]]},rooms:{title:'القاعات',fields:[['code','الرمز','text',true,40],['name','الاسم','text',true,120],['capacity','السعة — اختيارية','number',false,32767]]},lessons:{title:'الحصص الدراسية',fields:[['effectiveFrom','سارية من','date',true],['effectiveTo','سارية حتى — ضمن الفصل','date',false]]}};
 let school='',schools=[],initialized=false,kind='periods',offset=0,editing=null,rows=[],dirty=false,busy=false,generation=0,assignments=new Map(),lookupOffset=0,lookupGeneration=0;
 const host=()=>document.querySelector('[data-timetable-workspace]');
 const endpoint=()=>'/api/timetable/'+encodeURIComponent(school);
 const discard=()=>!dirty||window.confirm('توجد تعديلات غير محفوظة في الجدول. هل تريد تركها؟');
 function message(text,error=false,conflicts=[]){const node=host()?.querySelector('[data-timetable-message]');if(node){node.textContent=text;node.setAttribute('role',error?'alert':'status');}const details=host()?.querySelector('[data-timetable-conflicts]');if(details)details.innerHTML=conflicts.length?'<h3>الحصص المتعارضة</h3>'+conflicts.map(c=>`<p>${esc(c.subject)} / ${esc(c.className)} / ${esc(c.teacher)} · ${esc(c.startTime)}–${esc(c.endTime)} · ${[c.teacherConflict?'المعلم':'',c.classConflict?'الشعبة':'',c.roomConflict?'القاعة':''].filter(Boolean).join('، ')}</p>`).join(''):'';}
 async function all(path){let position=0;const records=[];do{const data=await AwnHttp.data(path+(path.includes('?')?'&':'?')+`offset=${position}&limit=200`);records.push(...data.records);position+=data.records.length;if(!data.records.length||position>=data.total)break;}while(true);return records;}
 async function searchAssignments(reset=false){
  if(reset)lookupOffset=0;const select=host()?.querySelector('[name="assignmentId"]');if(!select)return;const current=++lookupGeneration,screen=generation;
  try{const data=await AwnHttp.data(endpoint()+`/options/assignments?offset=${lookupOffset}&limit=20&search=${encodeURIComponent(host().querySelector('[data-assignment-query]').value.trim())}`);if(current!==lookupGeneration||screen!==generation||!select.isConnected)return;const selected=select.value;for(const row of data.records)assignments.set(row.id,row);const choices=[...data.records];if(selected&&assignments.has(selected)&&!choices.some(r=>r.id===selected))choices.unshift(assignments.get(selected));select.innerHTML='<option value="">اختر الإسناد…</option>'+choices.map(r=>`<option value="${esc(r.id)}" ${r.id===selected?'selected':''}>${esc(r.name)}</option>`).join('');host().querySelector('[data-assignment-count]').textContent=`${data.total} إسناد · عرض ${data.records.length?lookupOffset+1:0}–${lookupOffset+data.records.length}`;host().querySelector('[data-assignment-prev]').disabled=lookupOffset===0;host().querySelector('[data-assignment-next]').disabled=lookupOffset+data.records.length>=data.total;}
  catch(error){if(screen===generation)message(error.message,true);}
 }
 async function render(refresh=false){
    const requestedSchool = typeof refresh === 'object' ? refresh.schoolId : null;
    if (requestedSchool) refresh = true;
  const target=host();if(!target)return;target.hidden=false;const calendar=document.querySelector('[data-admin-calendar]');if(calendar)calendar.hidden=true;const current=++generation;target.innerHTML='<p role="status">جارٍ تحميل إعدادات الجدول…</p>';target.setAttribute('aria-busy','true');
  try{
   if(!initialized||refresh){schools=(await AwnHttp.data('/api/academic/schools')).schools;initialized=true;if(!schools.some(s=>s.id===school))school=schools[0]?.id||'';}
   if (requestedSchool) {
      if (!schools.some(item => item.id === requestedSchool)) throw Error('المدرسة غير متاحة لهذا الحساب.');
      school = requestedSchool;
      editing = null;
      offset = 0;
    }
    if(!school){target.innerHTML='<p>لا توجد مدرسة متاحة.</p>';return;}
   const data=await AwnHttp.data(endpoint()+'/'+kind+`?offset=${offset}&limit=50`);if(current!==generation)return;rows=data.records;if(editing)editing=rows.find(r=>r.id===editing.id&&r.status!=='archived')||null;
   const refs=kind==='lessons'?await Promise.all([all(endpoint()+'/periods'),all(endpoint()+'/rooms')]):kind==='rooms'?[await all(endpoint()+'/options/buildings')]:[];if(current!==generation)return;
   assignments=new Map();lookupOffset=0;const d=definitions[kind];
   const field=([key,title,type,required,max])=>`<label>${title}<input name="${key}" type="${type}" ${required?'required':''} ${max?(type==='number'?`min="1" max="${max}" step="1"`:`maxlength="${max}"`):''} ${type==='time'?'step="1"':''} value="${esc(editing?.[key]??'')}"></label>`;
   const reference=(key,title,options,required=false)=>`<label>${title}<select name="${key}" ${required?'required':''}><option value="">${required?'اختر…':'دون تحديد'}</option>${editing?.[key]&&!options.some(r=>r.id===editing[key])?`<option value="${esc(editing[key])}" selected>مرجع سابق مرتبط بالسجل</option>`:''}${options.filter(r=>r.status===undefined||r.status==='active'||r.id===editing?.[key]).map(r=>`<option value="${esc(r.id)}" ${r.id===editing?.[key]?'selected':''}>${esc(r.name)}${r.startTime?' · '+esc(r.startTime)+'–'+esc(r.endTime):''}</option>`).join('')}</select></label>`;
   const lessonFields=kind==='lessons'?`${editing?'<p>الإسناد: '+esc(editing.assignmentName)+' · ثابت لحفظ التاريخ.</p>':'<fieldset><legend>إسناد المعلم</legend><label>بحث بالمعلم أو المبحث أو الشعبة<input data-assignment-query maxlength="100"></label><button type="button" data-assignment-search>بحث الإسنادات</button><label>الإسناد<select name="assignmentId" required><option value="">اختر الإسناد…</option></select></label><div class="school-admin-actions"><button type="button" data-assignment-prev disabled>السابق</button><small data-assignment-count></small><button type="button" data-assignment-next disabled>التالي</button></div></fieldset>'}<label>اليوم<select name="dayOfWeek" required>${Object.entries(days).map(([key,title])=>`<option value="${key}" ${Number(key)===Number(editing?.dayOfWeek)?'selected':''}>${title}</option>`).join('')}</select></label>${reference('periodId','وقت الحصة',refs[0],true)}${reference('roomId','القاعة — اختيارية',refs[1])}`:'';
   target.innerHTML=`<section class="school-admin-boundary"><strong>الجداول الدراسية</strong><span>حفظ الحصة النشطة يجعلها متاحة في الجدول حسب الدور. الأوقات بتوقيت المدرسة، والأيام من الاثنين إلى الأحد.</span></section><div class="school-admin-form"><label>المدرسة<select data-timetable-school>${schools.map(s=>`<option value="${esc(s.id)}" ${school===s.id?'selected':''}>${esc(s.organization)} / ${esc(s.name)}</option>`).join('')}</select></label></div><p data-timetable-message role="status" aria-live="polite"></p><div data-timetable-conflicts></div>
    <nav class="school-admin-groups" aria-label="أقسام الجدول">${Object.entries(definitions).map(([key,item])=>`<button type="button" class="school-admin-section ${key===kind?'is-active':''}" data-timetable-kind="${key}" aria-pressed="${key===kind}">${item.title}</button>`).join('')}<button type="button" data-timetable-calendar>عرض الجدول بالتاريخ</button></nav>
    <section class="school-admin-records"><div class="school-admin-record-heading"><h2>${d.title}</h2><button type="button" data-timetable-refresh>تحديث</button></div><p>${data.total} سجل · ${data.canManage?'يمكنك الإضافة والتعديل.':'عرض فقط.'}</p>${rows.length?rows.map(row=>`<article class="school-admin-record"><strong>${esc(kind==='lessons'?row.assignmentName:row.name)}</strong><span> · ${states[row.status]||esc(row.status)}</span>${kind==='lessons'?`<p>${days[row.dayOfWeek]} · ${esc(row.startTime)}–${esc(row.endTime)} · ${esc(row.roomName||'دون قاعة محددة')}<br>${esc(row.effectiveFrom)} ← ${esc(row.effectiveTo||'نهاية الفصل')}</p>`:kind==='periods'?`<p>${esc(row.code)} · الترتيب ${row.sequenceNo} · ${esc(row.startTime)}–${esc(row.endTime)}</p>`:`<p>${esc(row.code)} · السعة ${row.capacity??'غير محددة'}</p>`}${data.canManage&&row.status!=='archived'?`<button type="button" data-timetable-edit="${esc(row.id)}">تعديل</button>`:''}</article>`).join(''):'<p>لا توجد سجلات بعد. ابدأ بأوقات الحصص والقاعات ثم الحصص الدراسية.</p>'}<div class="school-admin-actions"><button type="button" data-timetable-prev ${offset===0?'disabled':''}>السابق</button><span>${rows.length?offset+1:0}–${offset+rows.length} من ${data.total}</span><button type="button" data-timetable-next ${offset+rows.length>=data.total?'disabled':''}>التالي</button></div></section>
    ${data.canManage?`<form data-timetable-form class="school-admin-form"><h3>${editing?'تعديل سجل':'إضافة سجل'}</h3>${lessonFields}${d.fields.map(field).join('')}${kind==='rooms'?reference('buildingId','المبنى — اختياري',refs[0]):''}<label>الحالة<select name="status">${(editing?(kind==='lessons'?['active','cancelled','archived']:['active','inactive','archived']):['active']).map(key=>`<option value="${key}" ${key===(editing?.status||'active')?'selected':''}>${states[key]}</option>`).join('')}</select></label><label>سبب الإجراء<textarea name="note" required maxlength="500"></textarea></label><p>${kind==='lessons'?'لا يمكن تغيير الإسناد بعد الإنشاء. الحصص المرتبطة بحضور أو تغطية تحتاج حفظ مراجعها وإغلاق الفترة قبل إنشاء بديل.':'لتغيير توقيت مستخدم سابقًا، أنشئ تعريف وقت جديدًا. لا تؤرشف موردًا تستخدمه حصص نشطة.'}</p><div class="school-admin-actions"><button type="submit">${kind==='lessons'?'حفظ الحصة ونشرها':'حفظ السجل'}</button>${editing?'<button type="button" data-timetable-cancel>إلغاء التعديل</button>':''}</div></form>`:''}`;
   if(data.canManage&&kind==='lessons'&&!editing)await searchAssignments();
  }catch(error){if(current===generation)target.innerHTML=`<h2>تعذر تحميل الجدول</h2><p role="alert">${esc(error.message)}</p><button type="button" data-timetable-refresh>إعادة المحاولة</button>`;}
  finally{if(current===generation)target.removeAttribute('aria-busy');}
 }
 document.addEventListener('input',e=>{if(e.target.closest('[data-timetable-form]')&&!e.target.matches('[data-assignment-query]'))dirty=true;});
 document.addEventListener('change',async e=>{
  if(e.target.matches('[data-timetable-school]')){if(busy||!discard()){e.target.value=school;return;}school=e.target.value;offset=0;editing=null;dirty=false;await render();return;}
  if(e.target.closest('[data-timetable-form]')){dirty=true;if(e.target.name==='assignmentId'){const row=assignments.get(e.target.value);if(row){const form=e.target.form;form.elements.effectiveFrom.value=row.startDate;form.elements.effectiveFrom.min=row.startDate;form.elements.effectiveFrom.max=row.endDate;form.elements.effectiveTo.min=row.startDate;form.elements.effectiveTo.max=row.endDate;}}}
 });
 document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.matches('[data-assignment-query]')){e.preventDefault();host().querySelector('[data-assignment-search]').click();}});
 document.addEventListener('click',async e=>{
  const b=e.target.closest('button');if(!b||!host()?.contains(b)||busy)return;
  if(b.matches('[data-assignment-search],[data-assignment-prev],[data-assignment-next]')){lookupOffset=b.matches('[data-assignment-prev]')?Math.max(0,lookupOffset-20):b.matches('[data-assignment-next]')?lookupOffset+20:0;await searchAssignments();return;}
  if(b.matches('[data-timetable-calendar]')){if(!discard())return;dirty=false;window.AwnScheduleView?.openAdmin(school);return;}
  if(!b.matches('[data-timetable-kind],[data-timetable-edit],[data-timetable-refresh],[data-timetable-cancel],[data-timetable-prev],[data-timetable-next]')||!discard())return;dirty=false;
  if(b.dataset.timetableKind){kind=b.dataset.timetableKind;offset=0;editing=null;}
  if(b.dataset.timetableEdit)editing=rows.find(r=>r.id===b.dataset.timetableEdit)||null;
  if(b.matches('[data-timetable-cancel]'))editing=null;
  if(b.matches('[data-timetable-prev],[data-timetable-next]')){offset=Math.max(0,offset+(b.matches('[data-timetable-prev]')?-50:50));editing=null;}await render();
  if(b.hasAttribute('data-timetable-edit')&&editing?.id===b.dataset.timetableEdit&&!host()?.closest('[hidden]')){
    const field=host()?.querySelector('[data-timetable-form] input:not([type="hidden"]):not(:disabled),[data-timetable-form] select:not(:disabled),[data-timetable-form] textarea:not(:disabled)');
    if(field){field.focus({preventScroll:true});field.scrollIntoView?.({block:'center',behavior:'auto'});}
  }
 });
 document.addEventListener('submit',async e=>{
  const form=e.target;if(!form.matches('[data-timetable-form]'))return;e.preventDefault();if(busy||!form.reportValidity())return;
  const values=Object.fromEntries(new FormData(form)),payload={status:values.status,revision:editing?.revision||null,note:values.note.trim()};
  for(const[key,,type]of definitions[kind].fields)payload[key]=type==='number'?(values[key]?Number(values[key]):null):(values[key]||null);
  if(kind==='rooms')payload.buildingId=values.buildingId||null;
  if(kind==='lessons')Object.assign(payload,{assignmentId:editing?.assignmentId||values.assignmentId,dayOfWeek:Number(values.dayOfWeek),periodId:values.periodId,roomId:values.roomId||null});
  if(!window.confirm(kind==='lessons'?'تأكيد حفظ الحصة وتحديث الجدول المنشور؟':'تأكيد تعديل إعدادات الجدول؟'))return;
  const controls=[...form.elements].map(n=>[n,n.disabled]);busy=true;for(const[n]of controls)n.disabled=true;
  try{await AwnHttp.data(endpoint()+'/'+kind+(editing?'/'+editing.id:''),{method:editing?'PATCH':'POST',body:JSON.stringify(payload)});editing=null;dirty=false;offset=0;await render();message('تم حفظ السجل في قاعدة البيانات.');}
  catch(error){message(error.status===409?error.message+' احتُفظ بالقيم المدخلة؛ راجع التعارض أو حدّث السجل.':error.message,true,error.conflicts||[]);}
  finally{busy=false;for(const[n,disabled]of controls)n.disabled=disabled;}
 });
 document.addEventListener('click',e=>{if(!e.target.closest('[data-view]')||!host()||host().closest('[data-panel]')?.hidden)return;if(busy||!discard()){e.preventDefault();e.stopImmediatePropagation();}else dirty=false;},true);
 window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
 window.AwnTimetable=Object.freeze({canLeave:()=>!busy&&discard(),commitLeave:()=>{dirty=false;},render,mount(){if(!window.AWN_CONFIG?.apiBaseUrl||window.AWN_CONFIG?.demoMode||document.querySelector('[data-view="timetable"]'))return;const anchor=document.querySelector('[data-view="school-links"]');if(!anchor)return;const b=document.createElement('button');b.type='button';b.className='admin-nav__item';b.dataset.view='timetable';b.textContent='الجداول الدراسية';anchor.after(b);const panel=document.createElement('section');panel.className='admin-card';panel.dataset.panel='timetable';panel.id='view-timetable';panel.hidden=true;panel.innerHTML='<h2>الجداول الدراسية</h2><div data-timetable-workspace></div><div data-admin-calendar hidden></div>';document.querySelector('#admin-main').append(panel);}});
})();
