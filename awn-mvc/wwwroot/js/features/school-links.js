(() => {
 // Relationships stored as English codes read in Arabic; anything else shows as typed.
 const relationshipLabels={father:"أب",mother:"أم",guardian:"ولي أمر",grandfather:"جد",grandmother:"جدة",brother:"أخ",sister:"أخت"};
 const relationshipLabel=(code)=>relationshipLabels[String(code||"").trim().toLowerCase()]||code;
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const labels={active:'نشط',revoked:'مسحوب',expired:'منتهٍ',inactive:'متوقف',ended:'منتهٍ'};
 const rights={isPrimaryContact:'جهة الاتصال الأساسية',canViewAttendance:'متابعة الحضور',canViewGrades:'متابعة العلامات',canViewFinance:'متابعة الرسوم'};
 let school='',schools=[],kind='guardians',initialized=false,editing=null,rows=[],dirty=false,busy=false,generation=0,offset=0,search='',lookup=new Map();
 const host=()=>document.querySelector('[data-links-workspace]');
 const endpoint=()=>'/api/school-links/'+encodeURIComponent(school);
 const discard=()=>!dirty||window.confirm('توجد تغييرات غير محفوظة في الرابط أو الإسناد. هل تريد تركها؟');
 const message=(text,error=false)=>{const node=host()?.querySelector('[data-links-message]');if(node){node.textContent=text;node.setAttribute('role',error?'alert':'status');}};
 function reference(key,label){return `<fieldset><legend>${label}</legend><label>بحث بالاسم أو الرقم<input data-ref-query="${key}" maxlength="100"></label><button type="button" data-ref-search="${key}">بحث</button><label>${label}<select name="${key}" required><option value="">اختر…</option></select></label><div class="school-admin-actions"><button type="button" data-ref-prev="${key}" disabled>السابق</button><small data-ref-count="${key}"></small><button type="button" data-ref-next="${key}" disabled>التالي</button></div></fieldset>`;}
 async function personal(key,reset=false){
  const select=host()?.querySelector(`[name="${key}"]`);if(!select)return;
  let state=lookup.get(key);if(!state){state={offset:0,items:new Map(),sequence:0};lookup.set(key,state);}if(reset)state.offset=0;
  const current=++state.sequence,screen=generation;
  const source=key==='studentId'?`/api/enrollments/${school}/options/students`:endpoint()+'/options/'+(key==='guardianId'?'guardians':'teachers');
  try{const data=await AwnHttp.data(source+`?limit=20&offset=${state.offset}&search=${encodeURIComponent(host().querySelector(`[data-ref-query="${key}"]`).value.trim())}`);
   if(current!==state.sequence||screen!==generation||!select.isConnected)return;
   const selected=select.value;
   for(const row of data.records)state.items.set(row.id,row);const choices=[...data.records];if(selected&&state.items.has(selected)&&!choices.some(r=>r.id===selected))choices.unshift(state.items.get(selected));
   select.innerHTML='<option value="">اختر…</option>'+choices.map(r=>`<option value="${esc(r.id)}" ${r.id===selected?'selected':''}>${esc(r.name)}${key==='employeeId'?` · ${esc(r.specialization || "التخصص غير مسجل")}`:''} · ${esc(r.code)}</option>`).join('');
   host().querySelector(`[data-ref-count="${key}"]`).textContent=`${data.total} سجل · ${data.records.length?state.offset+1:0}–${state.offset+data.records.length}`;
   host().querySelector(`[data-ref-prev="${key}"]`).disabled=state.offset===0;host().querySelector(`[data-ref-next="${key}"]`).disabled=state.offset+data.records.length>=data.total;
  }catch(error){if(screen===generation)message(error.message,true);}
 }
 async function options(path){const all=[];let position=0;do{const data=await AwnHttp.data(path+(path.includes('?')?'&':'?')+`limit=200&offset=${position}`);all.push(...data.records);position+=data.records.length;if(!data.records.length||position>=data.total)break;}while(true);return all;}
 async function dependent(key,path){
  const select=host()?.querySelector(`[name="${key}"]`);if(!select)return;const screen=generation,sequence=Number(select.dataset.sequence||0)+1;select.dataset.sequence=sequence;select.disabled=true;
  select.innerHTML='<option value="">جارٍ التحميل…</option>';
  try{const records=path?await options(path):[];if(screen!==generation||!select.isConnected||Number(select.dataset.sequence)!==sequence)return;select.innerHTML='<option value="">اختر…</option>'+records.map(r=>`<option value="${esc(r.id)}">${esc(r.name)} · ${esc(r.code)}</option>`).join('');}
  catch(error){if(screen===generation){select.innerHTML='<option value="">تعذر التحميل؛ أعد اختيار المرجع</option>';message(error.message,true);}}
  finally{if(screen===generation&&select.isConnected&&Number(select.dataset.sequence)===sequence)select.disabled=busy;}
 }
 async function render(refresh=false){
    const requestedSchool = typeof refresh === 'object' ? refresh.schoolId : null;
    if(requestedSchool&&host())host().dataset.recordEmbedded='true';
    if (requestedSchool) refresh = true;
  const target=host();if(!target)return;if(target.dataset.linksKind&&kind!==target.dataset.linksKind){kind=target.dataset.linksKind;editing=null;offset=0;}const current=++generation;target.innerHTML='<p role="status">جارٍ تحميل الروابط والإسنادات…</p>';target.setAttribute('aria-busy','true');
  try{
   if(!initialized||refresh){schools=(await AwnHttp.data('/api/academic/schools')).schools;initialized=true;if(!schools.some(s=>s.id===school))school=schools[0]?.id||'';}
   if (requestedSchool) {
      if (!schools.some(item => item.id === requestedSchool)) throw Error('المدرسة غير متاحة لهذا الحساب.');
      school = requestedSchool;
      editing = null;
      offset = 0;
    }
    if(!school){target.innerHTML='<p>لا توجد مدرسة متاحة لهذا الحساب.</p>';return;}
   const data=await AwnHttp.data(endpoint()+'/'+kind+`?limit=50&offset=${offset}&search=${encodeURIComponent(search)}`);if(current!==generation)return;
   rows=data.records;if(editing){editing=rows.find(r=>r.id===editing.id&&(kind==='teaching'||r.status==='active'))||null;}
   const years=kind==='teaching'&&data.canManage&&!editing?await options(`/api/enrollments/${school}/options/years`):[];if(current!==generation)return;lookup=new Map();
   const selection=editing?`<p><strong>${esc(kind==='guardians'?editing.studentName+' / '+editing.guardianName:editing.employeeName+' / '+editing.subjectName)}</strong>${kind==='teaching'?'<br>'+esc(editing.yearName+' / '+editing.termName+' / '+editing.className):''} · المراجع ثابتة لحفظ التاريخ.</p>`:kind==='guardians'?reference('studentId','الطالب')+reference('guardianId','ولي الأمر'):reference('employeeId','المعلم')+`<label>السنة الدراسية<select name="yearId" required><option value="">اختر…</option>${years.map(y=>`<option value="${esc(y.id)}">${esc(y.name)}</option>`).join('')}</select></label><label>الفصل الدراسي<select name="termId" required><option value="">اختر السنة أولًا</option></select></label><label>الشعبة<select name="classId" required><option value="">اختر السنة أولًا</option></select></label><label>المبحث<select name="subjectId" required><option value="">اختر الشعبة أولًا</option></select></label>`;
   const fields=kind==='guardians'?`<label>صلة القرابة / العلاقة<input name="relationshipCode" maxlength="40" required value="${esc(editing?.relationshipCode)}" placeholder="مثال: أب، أم، ولي أمر"></label><label>ساري من<input type="date" name="validFrom" required value="${esc(editing?.validFrom||data.today)}"></label><label>ساري حتى — اختياري للرابط النشط<input type="date" name="validTo" value="${esc(editing?.validTo)}"></label>${Object.entries(rights).map(([key,title])=>`<label><input type="checkbox" name="${key}" ${editing?.[key]?'checked':''}> ${title}</label>`).join('')}`:'';
   const states=kind==='guardians'?['active','revoked','expired']:['active','inactive','ended'];
   target.innerHTML=`<section class="school-admin-boundary"><strong>روابط الأسرة وإسنادات التدريس</strong><span>الصلاحيات مقيدة بالمدرسة والفترة والحساب المرتبط. لا يُنشئ الربط حسابات أو صلاحيات أدوار جديدة.</span></section><div class="school-admin-form"><label>المدرسة<select data-links-school>${schools.map(s=>`<option value="${esc(s.id)}" ${s.id===school?'selected':''}>${esc(s.organization)} / ${esc(s.name)}</option>`).join('')}</select></label></div><p data-links-message role="status" aria-live="polite"></p>
    <nav class="school-admin-groups" aria-label="أنواع الروابط"><button type="button" data-links-kind="guardians" aria-pressed="${kind==='guardians'}" ${host().dataset.linksKind&&host().dataset.linksKind!=='guardians'?'hidden':''} class="school-admin-section ${kind==='guardians'?'is-active':''}">الأبناء وأولياء الأمور</button><button type="button" data-links-kind="teaching" aria-pressed="${kind==='teaching'}" ${host().dataset.linksKind&&host().dataset.linksKind!=='teaching'?'hidden':''} class="school-admin-section ${kind==='teaching'?'is-active':''}">إسناد المعلمين</button></nav>
    <section class="school-admin-records"><div class="school-admin-record-heading"><h2>${kind==='guardians'?'روابط الأبناء وأولياء الأمور':'إسنادات المعلمين'}</h2><button type="button" data-links-refresh>تحديث</button></div><form data-links-search class="school-admin-form"><label>بحث بالأسماء أو الأرقام<input name="search" maxlength="100" value="${esc(search)}"></label><button type="submit">بحث</button></form><p>${data.total} سجل · ${data.canManage?'يمكنك الإضافة والتعديل.':'عرض فقط.'}</p>
    ${rows.length?rows.map(row=>`<article class="school-admin-record"><div class="school-admin-record-heading"><strong>${esc(kind==='guardians'?row.studentName+' / '+row.guardianName:row.employeeName+' / '+row.subjectName)}</strong><span>${labels[row.status]||esc(row.status)}</span></div>${kind==='guardians'?`<p>${esc(relationshipLabel(row.relationshipCode))} · ${esc(row.validFrom)} ← ${esc(row.validTo||'دون نهاية محددة')} · ${row.effective?'ساري الآن':'غير ساري الآن'}</p><p>${Object.entries(rights).filter(([key])=>row[key]).map(([,title])=>title).join(' · ')||'دون صلاحيات متابعة'}</p>`:`<p>${esc(row.yearName)} / ${esc(row.termName)} / ${esc(row.className)}</p><p>التخصص: ${esc(row.specialization||"غير مسجل لدى الموارد البشرية")} · النصاب لهذه الشعبة: ${esc(row.weeklyPeriods??"غير محدد")} حصة أسبوعيًا · المجدول حاليًا لهذه الشعبة: ${esc(row.scheduledPeriods??0)} · إجمالي النصاب للفصل: ${esc(row.teacherWeeklyPeriods??"غير محدد")}</p>`}${data.canManage&&(kind==='teaching'||row.status==='active')?`<button type="button" data-links-edit="${esc(row.id)}">${kind==='teaching'?'تعديل النصاب والحالة':'تعديل الحالة والصلاحيات'}</button>`:'<small>رابط مغلق محفوظ للقراءة فقط.</small>'}</article>`).join(''):'<p>لا توجد سجلات مطابقة. جهّز ملفات الأشخاص والهيكل الأكاديمي أولًا.</p>'}<div class="school-admin-actions"><button type="button" data-links-prev ${offset===0?'disabled':''}>السابق</button><span>${rows.length?offset+1:0}–${offset+rows.length} من ${data.total}</span><button type="button" data-links-next ${offset+rows.length>=data.total?'disabled':''}>التالي</button></div></section>
    ${data.canManage?`<form data-links-form class="school-admin-form"><h3>${editing?'تعديل سجل':'إضافة سجل'}</h3>${selection}${fields}${kind==='teaching'?`<label>عدد الحصص الأسبوعية لهذه الشعبة<input name="weeklyPeriods" type="number" min="1" max="50" required value="${esc(editing?.weeklyPeriods)}"></label>`:''}<label>الحالة<select name="status">${(editing?states:['active']).map(key=>`<option value="${key}" ${key===(editing?.status||'active')?'selected':''}>${labels[key]}</option>`).join('')}</select></label><label>سبب الإجراء<textarea name="note" required maxlength="500"></textarea></label><p>${kind==='guardians'?'صلاحيات الحضور والعلامات والرسوم مستقلة. سحب الرابط يوقف المتابعة فورًا، والفترة المستقبلية لا تمنح وصولًا الآن.':'الإيقاف يتطلب إغلاق الحصص والواجبات المنشورة ودفاتر العلامات غير النهائية. يمكن إعادة التفعيل بالمراجع نفسها بعد مراجعة الشروط.'}</p><div class="school-admin-actions"><button type="submit">حفظ السجل</button>${editing?'<button type="button" data-links-cancel>إلغاء التعديل</button>':''}</div></form>`:''}`;
window.AwnRecordLayout?.mount(target,{module:'links',embedded:target.dataset.recordEmbedded==='true',editing:Boolean(editing),addLabel:kind==='guardians'?'ربط ولي أمر':'إسناد معلم',formHint:kind==='guardians'?'اختر الطالب وولي الأمر ثم حدد صلاحيات المتابعة.':'حدد المعلم والشعبة والمادة والنصاب.'});
   if(data.canManage&&!editing)await Promise.all((kind==='guardians'?['studentId','guardianId']:['employeeId']).map(key=>personal(key)));
  }catch(error){if(current===generation)target.innerHTML=`<h2>تعذر تحميل الروابط</h2><p role="alert">${esc(error.message)}</p><button type="button" data-links-refresh>إعادة المحاولة</button>`;}
  finally{if(current===generation)target.removeAttribute('aria-busy');}
 }
 document.addEventListener('input',e=>{if(e.target.closest('[data-links-form]')&&!e.target.matches('[data-ref-query]'))dirty=true;});
 document.addEventListener('change',async e=>{
  if(e.target.matches('[data-links-school]')){if(busy||!discard()){e.target.value=school;return;}school=e.target.value;offset=0;editing=null;dirty=false;await render();return;}
  if(!e.target.closest('[data-links-form]'))return;dirty=true;const form=e.target.form;
  if(e.target.name==='yearId'){await Promise.all([dependent('termId',form.elements.yearId.value?endpoint()+'/options/terms?yearId='+form.elements.yearId.value:null),dependent('classId',form.elements.yearId.value?`/api/enrollments/${school}/options/classes?yearId=`+form.elements.yearId.value:null),dependent('subjectId',null)]);}
  if(e.target.name==='classId')await dependent('subjectId',form.elements.classId.value?endpoint()+'/options/subjects?classId='+form.elements.classId.value:null);
 });
 document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.matches('[data-ref-query]')){e.preventDefault();host().querySelector(`[data-ref-search="${e.target.dataset.refQuery}"]`).click();}});
 document.addEventListener('click',async e=>{
  const b=e.target.closest('button');if(!b||!host()?.contains(b)||busy)return;
  const key=b.dataset.refSearch||b.dataset.refPrev||b.dataset.refNext;if(key){const state=lookup.get(key);if(state)state.offset=b.dataset.refPrev?Math.max(0,state.offset-20):b.dataset.refNext?state.offset+20:0;await personal(key);return;}
  if(!b.matches('[data-links-kind],[data-links-edit],[data-links-cancel],[data-links-refresh],[data-links-prev],[data-links-next]')||!discard())return;dirty=false;
  if(b.dataset.linksKind){kind=b.dataset.linksKind;offset=0;search='';editing=null;}
  if(b.dataset.linksEdit)editing=rows.find(r=>r.id===b.dataset.linksEdit)||null;
  if(b.matches('[data-links-cancel]'))editing=null;
  if(b.matches('[data-links-prev],[data-links-next]')){offset=Math.max(0,offset+(b.matches('[data-links-prev]')?-50:50));editing=null;}
  await render();
 });
 document.addEventListener('submit',async e=>{
  const form=e.target;
  if(form.matches('[data-links-search]')){e.preventDefault();if(busy||!discard())return;search=String(new FormData(form).get('search')||'').trim();offset=0;editing=null;dirty=false;await render();return;}
  if(!form.matches('[data-links-form]'))return;e.preventDefault();if(busy||!form.reportValidity())return;
  const values=Object.fromEntries(new FormData(form)),payload={status:values.status,revision:editing?.revision||null,note:values.note.trim()};
  for(const key of kind==='guardians'?['studentId','guardianId']:['employeeId','yearId','termId','classId','subjectId'])payload[key]=editing?.[key]||values[key];
  if(kind==='guardians'){Object.assign(payload,{relationshipCode:values.relationshipCode.trim(),validFrom:values.validFrom,validTo:values.validTo||null});for(const key of Object.keys(rights))payload[key]=form.elements[key].checked;}
  if(editing&&!window.confirm('تأكيد تعديل الحالة أو الصلاحيات؟ ينعكس التغيير على الوصول الفعلي.'))return;
  if(kind==='teaching')payload.weeklyPeriods=Number(values.weeklyPeriods);
  const controls=[...form.elements].map(node=>[node,node.disabled]);busy=true;for(const[node]of controls)node.disabled=true;
  try{await AwnHttp.data(endpoint()+'/'+kind+(editing?'/'+editing.id:''),{method:editing?'PATCH':'POST',body:JSON.stringify(payload)});dirty=false;editing=null;offset=0;search='';await render();message('تم حفظ السجل في قاعدة البيانات.');}
  catch(error){message(error.status===409?error.message+' احتُفظ بالقيم المدخلة؛ حدّث السجل لمراجعة أحدث نسخة.':error.message,true);}
  finally{busy=false;for(const[node,disabled]of controls)node.disabled=disabled;}
 });
 document.addEventListener('click',e=>{if(!e.target.closest('[data-view]')||!host()||host().closest('[data-panel]')?.hidden)return;if(busy||!discard()){e.preventDefault();e.stopImmediatePropagation();}else dirty=false;},true);
 window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
 window.AwnSchoolLinks=Object.freeze({canLeave:()=>!busy&&discard(),commitLeave:()=>{dirty=false;},render,mount(){if(!window.AWN_CONFIG?.apiBaseUrl||window.AWN_CONFIG?.demoMode||document.querySelector('[data-view="school-links"]'))return;const anchor=document.querySelector('[data-view="enrollments"]');if(!anchor)return;const button=document.createElement('button');button.type='button';button.className='admin-nav__item';button.dataset.view='school-links';button.textContent='روابط الأسرة وإسناد المعلمين';anchor.after(button);const panel=document.createElement('section');panel.className='admin-card';panel.dataset.panel='school-links';panel.id='view-school-links';panel.hidden=true;panel.innerHTML='<h2>روابط الأسرة وإسناد المعلمين</h2><div data-links-workspace></div>';document.querySelector('#admin-main').append(panel);}});
})();
