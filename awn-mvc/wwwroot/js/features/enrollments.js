(() => {
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const statuses={active:'نشط',transferred:'منقول',withdrawn:'منسحب',completed:'مكتمل',cancelled:'ملغى'};
  let school='',schools=[],initialized=false,offset=0,search='',filterStatus='',rows=[],editing=null,mode='create',dirty=false,busy=false,generation=0,lookupGeneration=0,classesGeneration=0,students=new Map(),studentOffset=0,studentSearch='';
  const host=()=>document.querySelector('[data-enrollment-workspace]');
  const endpoint=()=>'/api/enrollments/'+encodeURIComponent(school);
  const discard=()=>!dirty||window.confirm('توجد تعديلات غير محفوظة في التسجيل. هل تريد تركها؟');
  function message(text,error=false){const node=host()?.querySelector('[data-enrollment-message]');if(node){node.textContent=text;node.setAttribute('role',error?'alert':'status');}}
  async function references(kind,year=''){
    const records=[];let position=0;
    do{const data=await AwnHttp.data(endpoint()+`/options/${kind}?limit=200&offset=${position}`+(year?'&yearId='+encodeURIComponent(year):''));records.push(...data.records);position+=data.records.length;if(!data.records.length||position>=data.total)break;}while(true);
    return records;
  }
  async function loadClasses(){
    const select=host()?.querySelector('[name="classId"]');if(!select)return;
    const year=editing?.yearId||host().querySelector('[name="yearId"]')?.value;
    const selected=select.value,current=++classesGeneration,screen=generation;
    select.disabled=true;select.innerHTML='<option value="">جارٍ تحميل الشعب…</option>';
    try{
      const records=year?await references('classes',year):[];
      if(current!==classesGeneration||screen!==generation||!select.isConnected)return;
      select.innerHTML='<option value="">اختر الشعبة…</option>'+records.filter(row=>mode!=='transfer'||row.id!==editing.classId).map(row=>`<option value="${esc(row.id)}" ${row.id===selected?'selected':''}>${esc(row.name)} · ${row.activeCount}/${row.capacity??'سعة غير محددة'}</option>`).join('');
      if(year&&!records.length)message('لا توجد شعب نشطة في السنة المحددة. جهّز السنة والمرحلة والصف والشعب أولًا.');
    }catch(error){if(current===classesGeneration&&screen===generation){select.innerHTML='<option value="">تعذر تحميل الشعب؛ أعد المحاولة</option>';message(error.message,true);}}
    finally{if(current===classesGeneration&&screen===generation&&select.isConnected)select.disabled=busy;}
  }
  async function loadStudents(reset=false){
    if(reset)studentOffset=0;const select=host()?.querySelector('[name="studentId"]');if(!select)return;
    const current=++lookupGeneration,screen=generation;
    try{
      const data=await AwnHttp.data(endpoint()+`/options/students?limit=20&offset=${studentOffset}&search=${encodeURIComponent(studentSearch)}`);
      if(current!==lookupGeneration||screen!==generation||!select.isConnected)return;
      const selected=select.value;
      for(const row of data.records)students.set(row.id,row);const choices=[...data.records];if(selected&&students.has(selected)&&!choices.some(r=>r.id===selected))choices.unshift(students.get(selected));
      select.innerHTML='<option value="">اختر الطالب…</option>'+choices.map(r=>`<option value="${esc(r.id)}" ${r.id===selected?'selected':''}>${esc(r.code)} · ${esc(r.name)}</option>`).join('');
      host().querySelector('[data-student-count]').textContent=`${data.total} طالب متاح · عرض ${data.records.length?studentOffset+1:0}–${studentOffset+data.records.length}`;
      host().querySelector('[data-student-prev]').disabled=studentOffset===0;host().querySelector('[data-student-next]').disabled=studentOffset+data.records.length>=data.total;
    }catch(error){if(current===lookupGeneration&&screen===generation)message(error.message,true);}
  }
  async function render(refreshSchools=false){
    const requestedSchool = typeof refreshSchools === 'object' ? refreshSchools.schoolId : null;
    if(requestedSchool&&host())host().dataset.recordEmbedded='true';
    if (requestedSchool) refreshSchools = true;
    const target=host();if(!target)return;const current=++generation;
    target.innerHTML='<section class="school-admin-notice" role="status">جارٍ تحميل التسجيلات…</section>';target.setAttribute('aria-busy','true');
    try{
      if(!initialized||refreshSchools){schools=(await AwnHttp.data('/api/academic/schools')).schools;initialized=true;if(!schools.some(s=>s.id===school))school=schools[0]?.id||'';}
      if (requestedSchool) {
      if (!schools.some(item => item.id === requestedSchool)) throw Error('المدرسة غير متاحة لهذا الحساب.');
      school = requestedSchool;
      editing = null;
      offset = 0;
    }
    if(!school){target.innerHTML='<p role="status">لا توجد مدرسة متاحة لهذا الحساب.</p>';return;}
      const data=await AwnHttp.data(endpoint()+`?limit=50&offset=${offset}&search=${encodeURIComponent(search)}`+(filterStatus?'&status='+filterStatus:''));
      if(current!==generation)return;
      rows=data.records;if(editing){editing=rows.find(r=>r.id===editing.id&&r.status==='active')||null;if(!editing)mode='create';}
      const years=data.canManage&&(!editing||mode==='create')?await references('years'):[];
      if(current!==generation)return;
      students=new Map();studentOffset=0;studentSearch='';
      const studentInput=`<fieldset><legend>اختيار الطالب</legend><label>بحث بالاسم أو رقم الطالب<input data-student-search maxlength="100"></label><button type="button" data-student-lookup>بحث الطلاب</button><label>الطالب<select name="studentId" required><option value="">اختر الطالب…</option></select></label><div class="school-admin-actions"><button type="button" data-student-prev disabled>الطلاب السابقون</button><small data-student-count></small><button type="button" data-student-next disabled>الطلاب التاليون</button></div></fieldset>`;
      const context=editing?`<p><strong>${esc(editing.studentName)}</strong> · ${esc(editing.studentNumber)}<br>${esc(editing.yearName)} · ${esc(editing.gradeName)} / ${esc(editing.className)}</p>`:'';
      const selectors=mode==='create'?`${studentInput}<label>السنة الدراسية<select name="yearId" required><option value="">اختر السنة…</option>${years.map(y=>`<option value="${esc(y.id)}">${esc(y.name)}</option>`).join('')}</select></label><label>الشعبة<select name="classId" required><option value="">اختر السنة أولًا</option></select></label>`:mode==='transfer'?'<label>الشعبة الجديدة<select name="classId" required><option value="">اختر الشعبة…</option></select></label>':'';
      const controls=mode==='transfer'?'<label>تاريخ بداية التسجيل الجديد<input name="startDate" type="date" required></label><label>سبب النقل<textarea name="note" required maxlength="500"></textarea></label>':`<label>بداية التسجيل<input name="startDate" type="date" required value="${esc(editing?.startDate)}"></label>${mode==='edit'?`<label>الحالة<select name="status">${['active','withdrawn','completed','cancelled'].map(key=>`<option value="${key}">${statuses[key]}</option>`).join('')}</select></label><label>نهاية التسجيل — مطلوبة عند الإغلاق<input name="endDate" type="date" value="${esc(editing?.endDate)}"></label><label>سبب الإغلاق أو ملاحظة التعديل<textarea name="note" maxlength="500"></textarea></label>`:'<input type="hidden" name="status" value="active">'}`;
      target.innerHTML=`<section class="school-admin-boundary"><strong>تسجيل الطلاب بالشعب</strong><span>يتحقق الخادم من المدرسة والسنة وحالة الطالب وسعة الشعبة. النقل يغلق التسجيل السابق وينشئ الجديد ضمن عملية واحدة.</span></section>
        <div class="school-admin-form"><label>المدرسة<select data-enrollment-school>${schools.map(s=>`<option value="${esc(s.id)}" ${s.id===school?'selected':''}>${esc(s.organization)} / ${esc(s.name)}</option>`).join('')}</select></label></div><p data-enrollment-message role="status" aria-live="polite"></p>
        <section class="school-admin-records"><div class="school-admin-record-heading"><h2>التسجيلات</h2><button type="button" data-enrollment-refresh>تحديث</button></div>
          <form data-enrollment-search class="school-admin-form"><label>بحث بالطالب أو رقمه أو الشعبة<input name="search" maxlength="100" value="${esc(search)}"></label><label>الحالة<select name="status"><option value="">كل الحالات</option>${Object.entries(statuses).map(([key,title])=>`<option value="${key}" ${key===filterStatus?'selected':''}>${title}</option>`).join('')}</select></label><button type="submit">بحث وتصفية</button></form>
          <p>${data.total} تسجيل · ${data.canManage?'إدارة التسجيلات متاحة.':'عرض فقط حسب صلاحياتك.'}</p>
          ${rows.length?rows.map(row=>`<article class="school-admin-record"><div class="school-admin-record-heading"><strong>${esc(row.studentName)} · ${esc(row.studentNumber)}</strong><span>${statuses[row.status]||esc(row.status)}</span></div><dl><div><dt>السنة الدراسية</dt><dd>${esc(row.yearName)}</dd></div><div><dt>الصف / الشعبة</dt><dd>${esc(row.gradeName)} / ${esc(row.className)}</dd></div><div><dt>الفترة</dt><dd>${esc(row.startDate)} ← ${esc(row.endDate||'مستمر')}</dd></div></dl>${data.canManage&&row.status==='active'?`<div class="school-admin-actions"><button type="button" data-enrollment-edit="${esc(row.id)}">تعديل / إغلاق</button><button type="button" data-enrollment-transfer="${esc(row.id)}">نقل إلى شعبة أخرى</button></div>`:`<small>${row.status==='active'?'عرض فقط حسب صلاحياتك.':'سجل مغلق محفوظ للقراءة فقط.'}</small>`}</article>`).join(''):'<p>لا توجد تسجيلات مطابقة. جهّز ملفات الطلاب والهيكل الأكاديمي، ثم أضف أول تسجيل.</p>'}
          <div class="school-admin-actions"><button type="button" data-enrollment-prev ${offset===0?'disabled':''}>السابق</button><span>عرض ${rows.length?offset+1:0}–${offset+rows.length} من ${data.total}</span><button type="button" data-enrollment-next ${offset+rows.length>=data.total?'disabled':''}>التالي</button></div></section>
        ${data.canManage?`<form data-enrollment-form class="school-admin-form"><h3>${mode==='transfer'?'نقل الطالب':mode==='edit'?'تعديل / إغلاق التسجيل':'تسجيل طالب جديد'}</h3>${context}${selectors}${controls}<p>${mode==='transfer'?'ينتهي التسجيل السابق في اليوم الذي يسبق التاريخ المختار. لا تُنقل العلامات أو التسليمات القديمة إلى التسجيل الجديد.':'تغيير الطالب أو السنة أو الشعبة يحتاج تسجيلًا جديدًا أو إجراء النقل. التسجيل النشط بلا تاريخ نهاية.'}</p><div class="school-admin-actions"><button type="submit">${mode==='transfer'?'تأكيد النقل':'حفظ التسجيل'}</button>${editing?'<button type="button" data-enrollment-cancel>إلغاء التعديل</button>':''}</div></form>`:''}`;
window.AwnRecordLayout?.mount(target,{module:'enrollments',embedded:target.dataset.recordEmbedded==='true',editing:Boolean(editing),addLabel:'تسكين طالب',formHint:'اختر الطالب والسنة والشعبة وحدد بداية التسجيل.'});
      if(data.canManage){if(mode==='create')await loadStudents();if(mode==='transfer')await loadClasses();}
    }catch(error){if(current===generation)target.innerHTML=`<section class="school-admin-notice"><h2>تعذر تحميل التسجيلات</h2><p role="alert">${esc(error.message)}</p><button type="button" data-enrollment-refresh>إعادة المحاولة</button></section>`;}
    finally{if(current===generation)target.removeAttribute('aria-busy');}
  }
  document.addEventListener('input',e=>{if(e.target.closest('[data-enrollment-form]')&&!e.target.matches('[data-student-search]'))dirty=true;});
  document.addEventListener('change',async e=>{
    if(e.target.matches('[data-enrollment-school]')){if(busy||!discard()){e.target.value=school;return;}school=e.target.value;offset=0;editing=null;mode='create';dirty=false;await render();return;}
    if(e.target.closest('[data-enrollment-form]')){dirty=true;if(e.target.name==='yearId')await loadClasses();if(e.target.name==='status'){const closed=e.target.value!=='active';e.target.form.elements.endDate.required=closed;e.target.form.elements.note.required=closed;}}
  });
  document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.matches('[data-student-search]')){e.preventDefault();host().querySelector('[data-student-lookup]').click();}});
  document.addEventListener('click',async e=>{
    const b=e.target.closest('button');if(!b||!host()?.contains(b)||busy)return;
    if(b.matches('[data-student-lookup],[data-student-prev],[data-student-next]')){studentSearch=host().querySelector('[data-student-search]').value.trim();studentOffset=b.matches('[data-student-prev]')?Math.max(0,studentOffset-20):b.matches('[data-student-next]')?studentOffset+20:0;await loadStudents();return;}
    if(!b.matches('[data-enrollment-refresh],[data-enrollment-edit],[data-enrollment-transfer],[data-enrollment-cancel],[data-enrollment-prev],[data-enrollment-next]')||!discard())return;dirty=false;
    if(b.dataset.enrollmentEdit){editing=rows.find(r=>r.id===b.dataset.enrollmentEdit);mode='edit';}
    if(b.dataset.enrollmentTransfer){editing=rows.find(r=>r.id===b.dataset.enrollmentTransfer);mode='transfer';}
    if(b.matches('[data-enrollment-cancel]')){editing=null;mode='create';}
    if(b.matches('[data-enrollment-prev],[data-enrollment-next]')){offset=Math.max(0,offset+(b.matches('[data-enrollment-prev]')?-50:50));editing=null;mode='create';}
    await render();
    if(b.matches('[data-enrollment-edit],[data-enrollment-transfer]')&&editing?.id===(b.dataset.enrollmentEdit||b.dataset.enrollmentTransfer)&&!host()?.closest('[hidden]')){
      const field=host()?.querySelector('[data-enrollment-form] input:not([type="hidden"]):not(:disabled),[data-enrollment-form] select:not(:disabled),[data-enrollment-form] textarea:not(:disabled)');
      if(field){field.focus({preventScroll:true});field.scrollIntoView?.({block:'center',behavior:'auto'});}
    }
  });
  document.addEventListener('submit',async e=>{
    const form=e.target;
    if(form.matches('[data-enrollment-search]')){e.preventDefault();if(busy||!discard())return;const values=new FormData(form);search=String(values.get('search')||'').trim();filterStatus=String(values.get('status')||'');offset=0;editing=null;mode='create';dirty=false;await render();return;}
    if(!form.matches('[data-enrollment-form]'))return;e.preventDefault();if(busy||!form.reportValidity())return;
    const values=Object.fromEntries(new FormData(form));const transfer=mode==='transfer';
    if((transfer||values.status!=='active')&&!window.confirm(transfer?'تأكيد نقل الطالب وإغلاق تسجيله السابق؟':'تأكيد إغلاق التسجيل وحفظه للقراءة فقط؟'))return;
    const payload=transfer?{classId:values.classId,startDate:values.startDate,revision:editing.revision,note:values.note.trim()}:{studentId:editing?.studentId||values.studentId,yearId:editing?.yearId||values.yearId,classId:editing?.classId||values.classId,startDate:values.startDate,endDate:values.endDate||null,status:values.status||'active',revision:editing?.revision||null,note:values.note?.trim()||null};
    const controls=[...form.elements].map(node=>[node,node.disabled]);busy=true;for(const[node]of controls)node.disabled=true;form.setAttribute('aria-busy','true');
    try{await AwnHttp.data(endpoint()+(editing?'/'+encodeURIComponent(editing.id):'')+(transfer?'/transfer':''),{method:transfer||!editing?'POST':'PATCH',body:JSON.stringify(payload)});dirty=false;editing=null;mode='create';offset=0;search='';filterStatus='';await render();message(transfer?'تم نقل الطالب وحفظ التسجيلين معًا.':'تم حفظ التسجيل في قاعدة البيانات.');}
    catch(error){message(error.status===409?error.message+' احتُفظ بالقيم المدخلة؛ حدّث التسجيل لمراجعة أحدث نسخة.':error.message,true);}
    finally{busy=false;for(const[node,disabled]of controls)node.disabled=disabled;form.removeAttribute('aria-busy');}
  });
  document.addEventListener('click',e=>{const button=e.target.closest('[data-view]');if(!button||!host()||host().closest('[data-panel]')?.hidden)return;if(busy||!discard()){e.preventDefault();e.stopImmediatePropagation();}else dirty=false;},true);
  window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
  window.AwnEnrollments=Object.freeze({canLeave:()=>!busy&&discard(),commitLeave:()=>{dirty=false;},render,mount(){
    if(!window.AWN_CONFIG?.apiBaseUrl||window.AWN_CONFIG?.demoMode||document.querySelector('[data-view="enrollments"]'))return;
    const anchor=document.querySelector('[data-view="people"]');if(!anchor)return;
    const button=document.createElement('button');button.type='button';button.className='admin-nav__item';button.dataset.view='enrollments';button.textContent='تسجيل الطلاب بالشعب';anchor.after(button);
    const panel=document.createElement('section');panel.className='admin-card';panel.dataset.panel='enrollments';panel.id='view-enrollments';panel.hidden=true;panel.innerHTML='<h2>تسجيل الطلاب بالشعب</h2><div data-enrollment-workspace></div>';document.querySelector('#admin-main').append(panel);
  }});
})();
