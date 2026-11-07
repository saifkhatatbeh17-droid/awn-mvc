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
  let schools=[],initialized=false,schoolId='',section='years',offset=0,includeArchived=false,editing=null,dirty=false,busy=false,records=[],canManage=false,generation=0;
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
    if (requestedSchool) refreshSchools = true;
    const target=host();if(!target)return;const current=++generation;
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
      target.innerHTML=`<section class="school-admin-boundary"><strong>الإعداد الأكاديمي للمدرسة</strong><span>تُحفظ البيانات في سجلات المدرسة، مع التحقق من الصلاحيات والتواريخ والعلاقات.</span></section>
      <div class="school-admin-form"><label>المدرسة<select data-academic-school>${schools.map(s=>`<option value="${esc(s.id)}" ${s.id===schoolId?'selected':''}>${esc(s.organization)} / ${esc(s.name)}</option>`).join('')}</select></label></div>
      <p data-academic-message role="status" aria-live="polite"></p>
      <div class="school-admin-layout"><nav class="school-admin-groups" aria-label="أقسام الإعداد الأكاديمي">${Object.entries(definitions).map(([key,item])=>`<button type="button" data-academic-section="${key}" class="school-admin-section${section===key?' is-active':''}" ${section===key?'aria-current="page"':''}>${item.title}</button>`).join('')}</nav>
      <div><section class="school-admin-records"><div class="school-admin-record-heading"><h2>${definition.title}</h2><button type="button" data-academic-refresh>تحديث</button></div>
      <label><input type="checkbox" data-academic-archived ${includeArchived?'checked':''}> عرض السجلات المؤرشفة أيضًا</label>
      <p>${data.total} سجل · ${canManage?'يمكنك إضافة السجلات وتعديلها.':'عرض فقط وفق صلاحيات حسابك.'}</p>
      ${records.length?records.map(row=>`<article class="school-admin-record"><div class="school-admin-record-heading"><strong>${esc(row.name)}</strong><span>${esc([...definition.statuses,['archived','مؤرشف']].find(([value])=>value===row.status)?.[1]||row.status)}</span></div><dl><div><dt>الرمز</dt><dd>${esc(row.code)}</dd></div>${definition.fields.map(field=>`<div><dt>${esc(field.label)}</dt><dd>${esc(label(field,row[field.key]))}</dd></div>`).join('')}</dl>${canManage&&row.status!=='archived'?`<div class="school-admin-actions"><button type="button" data-academic-edit="${esc(row.id)}">تعديل</button><button type="button" data-academic-archive="${esc(row.id)}">أرشفة</button></div>`:''}</article>`).join(''):'<p>لا توجد سجلات في هذا القسم بعد.</p>'}
      <div class="school-admin-actions"><button type="button" data-academic-prev ${offset===0?'disabled':''}>السابق</button><span>عرض ${records.length?offset+1:0}–${offset+records.length} من ${data.total}</span><button type="button" data-academic-next ${offset+records.length>=data.total?'disabled':''}>التالي</button></div></section>
      ${canManage?`<form class="school-admin-form" data-academic-form><h3>${editing?'تعديل سجل':'إضافة سجل'}</h3><label>الاسم<input name="name" required maxlength="${definition.nameMax}" value="${esc(editing?.name||'')}"></label><label>الرمز<input name="code" required maxlength="${definition.codeMax}" value="${esc(editing?.code||'')}"></label>${inputs}<label>الحالة<select name="status" required>${definition.statuses.map(([value,title])=>`<option value="${value}" ${value===(editing?.status||definition.statuses[0][0])?'selected':''}>${title}</option>`).join('')}</select></label><div class="school-admin-actions"><button type="submit">حفظ السجل</button>${editing?'<button type="button" data-academic-cancel>إلغاء التعديل</button>':''}</div></form>`:''}</div></div>`;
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
    try{await AwnHttp.data(endpoint()+(editing?'/'+encodeURIComponent(editing.id):''),{method:editing?'PATCH':'POST',body:JSON.stringify(body)});editing=null;dirty=false;busy=false;await render();notice('حُفظ السجل في قاعدة البيانات.');}catch(error){notice(error.message,true);}finally{busy=false;button.disabled=false;}
  });
  window.AwnAcademicSetup=Object.freeze({canLeave:()=>!busy&&discard(),commitLeave:()=>{dirty=false;},render});
})();
