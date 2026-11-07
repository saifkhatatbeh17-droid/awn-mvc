/* SQL academic setup. No fallback to local prototype data. */
(() => {
  const esc=value=>AwnUtils.escapeHtml(String(value??''));
  const f=(key,label,type='text',extra={})=>({key,label,type,...extra});
  const standard=[['active','فعال'],['inactive','غير فعال']];
  const calendar=[['planned','مخطط'],['active','نشط'],['closed','مغلق']];
  const definitions={
    years:{title:'السنوات الدراسية',codeMax:20,nameMax:100,statuses:calendar,fields:[f('startDate','تاريخ البداية','date',{required:true}),f('endDate','تاريخ النهاية','date',{required:true})]},
    terms:{title:'الفصول الدراسية',codeMax:30,nameMax:100,statuses:calendar,fields:[f('yearId','السنة الدراسية','reference',{ref:'years',required:true}),f('sequenceNo','ترتيب الفصل','number',{required:true,min:1,max:32767,defaultValue:1}),f('startDate','تاريخ البداية','date',{required:true}),f('endDate','تاريخ النهاية','date',{required:true})]},
    stages:{title:'المراحل التعليمية',codeMax:40,nameMax:120,statuses:standard,fields:[f('sortOrder','ترتيب المرحلة','number',{required:true,min:0,max:32767,defaultValue:0})]},
    grades:{title:'الصفوف',codeMax:40,nameMax:120,statuses:standard,fields:[f('stageId','المرحلة','reference',{ref:'stages',required:true}),f('sortOrder','ترتيب الصف','number',{required:true,min:0,max:32767,defaultValue:0})]},
    classes:{title:'الشعب',codeMax:40,nameMax:120,statuses:[...standard,['closed','مغلقة']],fields:[f('yearId','السنة الدراسية','reference',{ref:'years',required:true}),f('gradeId','الصف','reference',{ref:'grades',required:true}),f('capacity','السعة','number',{min:1,max:32767})]},
    subjects:{title:'المواد والمباحث',codeMax:40,nameMax:160,statuses:standard,fields:[f('stageId','المرحلة — اختياري للمبحث العام','reference',{ref:'stages'})]}
  };
  let schools=[],initialized=false,schoolId='',section='years',offset=0,includeArchived=false,editing=null,dirty=false,busy=false,records=[],canManage=false,generation=0,embeddedSchool=false;
  const descriptions={years:'حدد فترة العام الدراسي وحالته.',terms:'قسّم العام الدراسي إلى فصول بتواريخ واضحة.',stages:'نظّم المراحل التعليمية التي تقدمها المدرسة.',grades:'اربط كل صف بمرحلته التعليمية.',classes:'أنشئ الشعب وحدد صفوفها وسعتها الاستيعابية.',subjects:'نظّم المباحث واربطها بالمرحلة المناسبة.'};
  const icons={years:'M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2Z',terms:'M4 4h16v16H4zM4 10h16M12 10v10',stages:'M3 20h18M5 20v-6h5v6m0-10V8h5v12m0-6V3h5v17',grades:'m3 8 9-5 9 5-9 5-9-5Zm4 3v6l5 3 5-3v-6',classes:'M3 3h18v18H3zM3 9h18M9 9v12M15 9v12',subjects:'M12 5C8 2 4 3 2 4v16c4-2 7-1 10 1 3-2 6-3 10-1V4c-3-1-7-2-10 1Zm0 0v16',refresh:'M20 7a9 9 0 1 0 1 8M20 2v6h-6',save:'M4 3h13l4 4v14H3V3h1Zm3 0v6h10V3M7 21v-8h10v8',edit:'m15 4 5 5M4 20l4-1L21 6l-5-5L3 14v6Z',archive:'M3 4h18v5H3zM5 9v12h14V9M9 13h6'};
  const icon=key=>`<svg class="academic-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${(icons[key]||icons.subjects).split('|').map(d=>`<path d="${d}"/>`).join('')}</svg>`;
  const host=()=>document.querySelector('[data-school-admin-workspace]');
  const endpoint=(kind=section)=>`/api/academic/${encodeURIComponent(schoolId)}/${encodeURIComponent(kind)}`;
  const notice=(message,error=false)=>{const target=host()?.querySelector('[data-academic-message]');if(target){target.textContent=message;target.setAttribute('role',error?'alert':'status');}};
  const discard=()=>!dirty||window.confirm('توجد تعديلات غير محفوظة. هل تريد تركها والمتابعة؟');
  async function references(kind){
    const all=[];let position=0;
    do{const page=await AwnHttp.data(endpoint(kind)+`?offset=${position}&limit=200&includeArchived=true`);all.push(...page.records);position+=page.records.length;if(!page.records.length||position>=page.total)break;}while(true);
    return all;
  }
  function payload(values){
    const result={code:String(values.code??'').trim(),name:String(values.name??'').trim(),status:String(values.status??'')};
    for(const field of definitions[section].fields){const value=values[field.key];result[field.key]=field.type==='number'?(value===''||value==null?null:Number(value)):field.type==='reference'?(value||null):value;}
    if(values.revision)result.revision=values.revision;
    return result;
  }
  async function render(refreshSchools=false){
    const requestedSchool = typeof refreshSchools === 'object' ? refreshSchools.schoolId : null;
    if(requestedSchool)embeddedSchool=true;
    if (requestedSchool) refreshSchools = true;
    const target=host();if(!target)return;target.classList.add('academic-workspace');const current=++generation;
    target.setAttribute('aria-busy','true');target.innerHTML='<section class="school-admin-notice" role="status">جارٍ تحميل الإعداد الأكاديمي…</section>';
    try{
      if(!initialized||refreshSchools){const data=await AwnHttp.data('/api/academic/schools');schools=data.schools;initialized=true;if(!schools.some(s=>s.id===schoolId))schoolId=schools[0]?.id||'';}
      if (requestedSchool) {
      if (!schools.some(item => item.id === requestedSchool)) throw Error('المدرسة غير متاحة لهذا الحساب.');
      schoolId = requestedSchool;
      editing = null;
      offset = 0;
    }
    if(!schoolId){target.innerHTML='<section class="school-admin-notice"><h2>لا توجد مدرسة متاحة</h2><p>يلزم تسجيل مدرسة نشطة وإسناد صلاحية الوصول إليها.</p></section>';return;}
      const data=await AwnHttp.data(endpoint()+`?offset=${offset}&limit=100&includeArchived=${includeArchived}`);
      const definition=definitions[section];const refMap=new Map();
      await Promise.all([...new Set(definition.fields.filter(f=>f.ref).map(f=>f.ref))].map(async kind=>refMap.set(kind,await references(kind))));
      if(current!==generation)return;
      records=data.records;canManage=data.canManage;
      if(editing)editing=records.find(row=>row.id===editing.id)||null;
      const label=(field,value)=>field.type==='reference'?(refMap.get(field.ref)?.find(r=>r.id===value)?.name||value||'—'):value??'—';
      const inputs=definition.fields.map(field=>{
        const value=editing?.[field.key]??field.defaultValue??'';
        if(field.type==='reference')return `<label>${esc(field.label)}<select name="${field.key}" ${field.required?'required':''}><option value="">اختر…</option>${(refMap.get(field.ref)||[]).filter(row=>row.status!=="archived" || row.id===value).map(row=>`<option value="${esc(row.id)}" ${row.id===value?'selected':''}>${esc(row.name)} · ${esc(row.code)}</option>`).join('')}</select></label>`;
        return `<label>${esc(field.label)}<input name="${field.key}" type="${field.type}" value="${esc(value)}" ${field.required?'required':''} ${field.min!==undefined?`min="${field.min}"`:''} ${field.max!==undefined?`max="${field.max}"`:''} ${field.type==='number'?'step="1"':''}></label>`;
      }).join('');
      target.innerHTML=`
      ${embeddedSchool?'':`<div class="academic-school"><label>المدرسة<select data-academic-school>${schools.map(s=>`<option value="${esc(s.id)}" ${s.id===schoolId?'selected':''}>${esc(s.name)}</option>`).join('')}</select></label></div>`}
      <nav class="academic-tabs" aria-label="أقسام الإعداد الأكاديمي">${Object.entries(definitions).map(([key,item])=>`<button type="button" data-academic-section="${key}" class="school-admin-section${section===key?' is-active':''}" ${section===key?'aria-current="page"':''}>${icon(key)}<span>${item.title}</span></button>`).join('')}</nav>
      <p class="academic-message" data-academic-message role="status" aria-live="polite"></p>
      <div class="academic-columns"><section class="school-admin-records academic-list" aria-labelledby="academic-list-title">
      <header class="academic-list-header"><div><div class="academic-title-line"><h2 id="academic-list-title">${definition.title}</h2><span class="academic-count">${data.total}</span></div><p>${descriptions[section]}</p></div><button class="academic-button academic-button--quiet" type="button" data-academic-refresh aria-label="تحديث ${definition.title}">${icon('refresh')}<span>تحديث</span></button></header>
      <div class="academic-list-filter"><span>${canManage?'السجلات المسجلة':'عرض فقط'}</span><label class="academic-checkbox"><input type="checkbox" data-academic-archived ${includeArchived?'checked':''}><span>إظهار المؤرشف</span></label></div>
      <div class="academic-record-grid">${records.length?records.map(row=>`<article class="school-admin-record academic-record"><div class="school-admin-record-heading"><strong>${esc(row.name)}</strong><span class="academic-badge" data-state="${esc(row.status)}">${esc([...definition.statuses,['archived','مؤرشف']].find(([value])=>value===row.status)?.[1]||row.status)}</span></div><dl><div><dt>الرمز</dt><dd class="academic-code" dir="ltr">${esc(row.code)}</dd></div>${definition.fields.map(field=>`<div><dt>${esc(field.label)}</dt><dd>${esc(label(field,row[field.key]))}</dd></div>`).join('')}</dl>${canManage&&row.status!=='archived'?`<div class="academic-record-actions"><button class="academic-button academic-button--outline" type="button" data-academic-edit="${esc(row.id)}" aria-label="تعديل ${esc(row.name)}">${icon('edit')}<span>تعديل</span></button><button class="academic-button academic-button--quiet" type="button" data-academic-archive="${esc(row.id)}" aria-label="أرشفة ${esc(row.name)}">${icon('archive')}<span>أرشفة</span></button></div>`:''}</article>`).join(''):`<div class="academic-empty">${icon(section)}<h3>لا توجد سجلات بعد</h3><p>${canManage?'ابدأ بإضافة أول سجل من النموذج المجاور.':'ستظهر السجلات هنا عند إضافتها.'}</p></div>`}</div>
      <div class="academic-pagination"><span>عرض ${records.length?offset+1:0}–${offset+records.length} من ${data.total}</span><div><button class="academic-button academic-button--outline" type="button" data-academic-prev ${offset===0?'disabled':''}>السابق</button><button class="academic-button academic-button--outline" type="button" data-academic-next ${offset+records.length>=data.total?'disabled':''}>التالي</button></div></div></section>
      ${canManage?`<form class="school-admin-form academic-editor" data-academic-form aria-labelledby="academic-form-title"><header><span class="academic-form-icon">${icon(editing?'edit':section)}</span><div><h3 id="academic-form-title">${editing?'تعديل السجل':'إضافة سجل جديد'}</h3><p>${editing?'عدّل البيانات ثم احفظ التغييرات.':'أدخل البيانات واحفظها لإضافتها إلى القائمة.'}</p></div></header><div class="academic-form-fields"><label>الاسم <span class="academic-required" aria-hidden="true">*</span><input name="name" required maxlength="${definition.nameMax}" placeholder="اسم واضح للسجل" value="${esc(editing?.name||'')}"></label><label>الرمز <span class="academic-required" aria-hidden="true">*</span><input name="code" dir="ltr" required maxlength="${definition.codeMax}" value="${esc(editing?.code||'')}"><small>رمز فريد لتمييز السجل داخل المدرسة.</small></label>${inputs}<label>الحالة<select name="status" required>${definition.statuses.map(([value,title])=>`<option value="${value}" ${value===(editing?.status||definition.statuses[0][0])?'selected':''}>${title}</option>`).join('')}</select></label></div><footer><button class="academic-button academic-button--primary" type="submit">${icon('save')}<span>${editing?'حفظ التغييرات':'إضافة السجل'}</span></button>${editing?'<button class="academic-button academic-button--outline" type="button" data-academic-cancel>إلغاء التعديل</button>':''}<small>الحقول بعلامة * مطلوبة.</small></footer></form>`:''}</div>`;
    }catch(error){if(current===generation)target.innerHTML=`<section class="school-admin-notice"><h2>تعذر تحميل الإعداد الأكاديمي</h2><p role="alert">${esc(error.message)}</p><button type="button" data-academic-refresh>إعادة المحاولة</button></section>`;}
    finally{if(current===generation)target.removeAttribute('aria-busy');}
  }
  document.addEventListener('input',event=>{if(event.target.closest('[data-academic-form]'))dirty=true;});
  document.addEventListener('change',async event=>{
    if(event.target.closest('[data-academic-form]'))dirty=true;
    if(event.target.matches('[data-academic-school]')){if(!discard()){event.target.value=schoolId;return;}schoolId=event.target.value;offset=0;editing=null;dirty=false;await render();}
    if(event.target.matches('[data-academic-archived]')){if(!discard()){event.target.checked=includeArchived;return;}includeArchived=event.target.checked;offset=0;editing=null;dirty=false;await render();}
  });
  document.addEventListener('click',async event=>{
    const button=event.target.closest('[data-academic-section],[data-academic-refresh],[data-academic-edit],[data-academic-cancel],[data-academic-archive],[data-academic-prev],[data-academic-next]');
    if(!button||!host()?.contains(button)||busy)return;
    if(button.hasAttribute('data-academic-archive')){
      if(!discard())return;
      const row=records.find(r=>r.id===button.dataset.academicArchive);if(!row||!window.confirm('سيُؤرشف السجل ويبقى محفوظًا للقراءة. هل تريد المتابعة؟'))return;
      busy=true;button.disabled=true;
      try{await AwnHttp.data(endpoint()+'/'+encodeURIComponent(row.id),{method:'PATCH',body:JSON.stringify({...payload(row),status:'archived'})});editing=null;dirty=false;busy=false;await render();notice('أُرشف السجل.');}catch(error){notice(error.message,true);}finally{busy=false;button.disabled=false;}
      return;
    }
    if(!discard())return;
    dirty=false;
    if(button.dataset.academicSection){section=button.dataset.academicSection;offset=0;editing=null;}
    if(button.dataset.academicEdit)editing=records.find(r=>r.id===button.dataset.academicEdit)||null;
    if(button.hasAttribute('data-academic-cancel'))editing=null;
    if(button.hasAttribute('data-academic-prev')){offset=Math.max(0,offset-100);editing=null;}
    if(button.hasAttribute('data-academic-next')){offset+=100;editing=null;}
    await render(button.hasAttribute('data-academic-refresh'));
    if(button.hasAttribute('data-academic-edit')&&editing?.id===button.dataset.academicEdit&&!host()?.closest('[hidden]')){
      const field=host()?.querySelector('[data-academic-form] input:not([type="hidden"]):not(:disabled),[data-academic-form] select:not(:disabled),[data-academic-form] textarea:not(:disabled)');
      if(field){field.focus({preventScroll:true});field.scrollIntoView?.({block:'center',behavior:'auto'});}
    }
  });
  document.addEventListener('submit',async event=>{
    const form=event.target.closest('[data-academic-form]');if(!form)return;event.preventDefault();if(busy||!form.reportValidity())return;
    const body=payload(Object.fromEntries(new FormData(form)));if(editing)body.revision=editing.revision;
    busy=true;const button=event.submitter||form.querySelector('[type="submit"]');button.disabled=true;
    try{await AwnHttp.data(endpoint()+(editing?'/'+encodeURIComponent(editing.id):''),{method:editing?'PATCH':'POST',body:JSON.stringify(body)});editing=null;dirty=false;busy=false;await render();notice('تم حفظ السجل بنجاح.');}catch(error){notice(error.message,true);}finally{busy=false;button.disabled=false;}
  });
  window.AwnAcademicSetup=Object.freeze({canLeave:()=>!busy&&discard(),commitLeave:()=>{dirty=false;},render});
})();
