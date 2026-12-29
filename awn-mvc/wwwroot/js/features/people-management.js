// Real SQL profiles. Account credentials and role grants remain in account management.
(() => {
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const definitions={
    students:{title:'ملفات الطلاب',all:'كل الطلاب',number:'رقم الطالب',statuses:[['active','نشط'],['inactive','غير نشط'],['withdrawn','منسحب'],['graduated','متخرج']]},
    employees:{title:'المعلمون والموظفون',all:'كل الموظفين',number:'الرقم الوظيفي',statuses:[['active','على رأس عمله'],['on_leave','في إجازة'],['terminated','انتهت خدمته']]},
    guardians:{title:'ملفات أولياء الأمور',all:'كل أولياء الأمور',statuses:[]}
  };
  const fields=[['givenName','الاسم الأول',100],['middleName','اسم الأب / الاسم الأوسط',100],['familyName','اسم العائلة',100],['preferredName','اسم العرض — اختياري',150],['dateOfBirth','تاريخ الميلاد',null,'date'],['email','البريد الإلكتروني',254,'email'],['phone','رقم الهاتف',40,'tel']];
  let school='',kind='students',schools=[],initialized=false,offset=0,search='',includeArchived=false,rows=[],editing=null,dirty=false,busy=false,generation=0,candidateGeneration=0,candidates=new Map(),candidateOffset=0,candidateQuery='',candidateTotal=0;
  const host=()=>document.querySelector('[data-people-workspace]');
  const endpoint=()=>`/api/people/${encodeURIComponent(school)}/${kind}`;
  const discard=()=>!dirty||window.confirm('توجد تعديلات غير محفوظة في ملف الشخص. هل تريد تركها؟');
  function message(text,error=false){const element=host()?.querySelector('[data-people-message]');if(element){element.textContent=text;element.setAttribute('role',error?'alert':'status');}}
  const name=row=>row.preferredName||[row.givenName,row.middleName,row.familyName].filter(Boolean).join(' ');
  const count=n=>n===0?'لا ملفات':n===1?'ملف واحد':n===2?'ملفان':`${n} ${n%100>=3&&n%100<=10?'ملفات':n%100>=11?'ملفًا':'ملف'}`;
  // Almost everyone is active, so only the exceptions carry a label.
  function personRow(row,d,canManage){
    const id=esc(row.id),person=esc(name(row)),state=row.status&&row.status!=='active'?[...d.statuses,['archived','مؤرشف']].find(([key])=>key===row.status)?.[1]||row.status:'';
    const contact=[row.phone&&`<a href="tel:${esc(row.phone.replace(/[^\d+]/g,''))}" dir="ltr">${esc(row.phone)}</a>`,row.email&&`<a href="mailto:${esc(row.email)}" dir="ltr">${esc(row.email)}</a>`].filter(Boolean).join('');
    return `<li class="people-row"><div class="people-name"><strong>${person}</strong>${state?`<span class="people-state">${esc(state)}</span>`:''}${kind==='employees'?`<small>${esc(row.specialization||'التخصص غير محدد')}</small>`:''}</div>
      <div class="people-ids">${d.number?`<span><span class="sr-only">${d.number}: </span><bdi>${esc(row.number)}</bdi></span>`:''}<small><span class="sr-only">الحساب: </span><bdi>${esc(row.username||'بلا حساب')}</bdi></small></div>
      <div class="people-contact">${contact||'<small>لا توجد بيانات تواصل</small>'}</div>
      ${canManage&&row.status!=='archived'?`<div class="people-actions"><button type="button" class="record-button record-button--outline" data-people-edit="${id}" aria-label="تعديل ملف ${person}">تعديل</button>${kind!=='guardians'?`<button type="button" class="record-button record-button--quiet" data-people-archive="${id}" aria-label="أرشفة ملف ${person}">أرشفة</button>`:''}</div>`:''}</li>`;
  }
  function backToRow(id){
    const button=[...host()?.querySelectorAll('[data-people-edit]')||[]].find(b=>b.dataset.peopleEdit===id);
    if(button){button.focus({preventScroll:true});button.scrollIntoView?.({block:'center',behavior:'auto'});}
  }
  // A render replaces the page, so the keyboard is put back where the person was working.
  const focusOn=selector=>host()?.querySelector(selector)?.focus();
  function fieldError(field){
    const label=field.closest('label'),id=`people-error-${field.name}`;if(!label)return;
    let note=label.querySelector('.people-error');
    if(field.validity.valid){note?.remove();field.removeAttribute('aria-invalid');field.removeAttribute('aria-describedby');return;}
    if(!note){note=document.createElement('span');note.className='people-error';note.id=id;label.append(note);}
    note.textContent=field.validity.valueMissing?(field.tagName==='SELECT'?'اختر قيمة من القائمة.':'هذا الحقل مطلوب.'):field.type==='email'?'اكتب بريدًا صحيحًا، مثل name@school.jo.':field.validity.rangeOverflow?'لا يمكن أن يكون التاريخ في المستقبل.':'القيمة غير صحيحة.';
    field.setAttribute('aria-invalid','true');field.setAttribute('aria-describedby',id);
  }
  function inputPayload(form){
    const values=Object.fromEntries(new FormData(form));const data={};
    for(const [key]of fields)data[key]=String(values[key]||'').trim()||null;
    data.accountId=editing?.accountId||values.accountId||null;
    data.personRevision=editing?.personRevision||(data.accountId?candidates.get(data.accountId)?.personRevision:null);
    data.revision=editing?.revision||null;
    data.number=kind==='guardians'?null:String(values.number||'').trim();data.status=kind==='guardians'?null:values.status;
    data.hireDate=kind==='employees'?(values.hireDate||null):null;data.terminationDate=kind==='employees'?(values.terminationDate||null):null;
    if(kind==='employees')data.specialization=String(values.specialization||'').trim()||null;
    return data;
  }
  async function loadCandidates(reset=true){
    if(reset)candidateOffset=0;
    const select=host()?.querySelector('[name="accountId"]');if(!select||select.disabled)return;

    const requestGeneration=++candidateGeneration,screenGeneration=generation;
    try{
      const data=await AwnHttp.data(endpoint()+`/accounts?limit=20&offset=${candidateOffset}&search=${encodeURIComponent(candidateQuery)}`);
      if(requestGeneration!==candidateGeneration||screenGeneration!==generation||!select.isConnected)return;
      const selected=select.value;
      candidateTotal=data.total;for(const row of data.records)candidates.set(row.id,row);
      const entries=[...data.records];if(selected&&candidates.has(selected)&&!entries.some(r=>r.id===selected))entries.unshift(candidates.get(selected));
      select.innerHTML=`<option value="">${kind==='guardians'?'اختر حساب ولي أمر':'دون حساب حاليًا'}</option>`+entries.map(r=>`<option value="${esc(r.id)}" ${r.id===selected?'selected':''}>${esc(r.username)} · ${esc(name(r))}</option>`).join('');
      host().querySelector('[data-candidate-count]').textContent=`${data.total} حساب متاح · عرض ${data.records.length?candidateOffset+1:0}–${candidateOffset+data.records.length}`;
      host().querySelector('[data-candidate-prev]').disabled=candidateOffset===0;
      host().querySelector('[data-candidate-next]').disabled=candidateOffset+data.records.length>=candidateTotal;
    }catch(error){if(requestGeneration===candidateGeneration&&screenGeneration===generation)message(error.message,true);}
  }
  async function render(refreshSchools=false){
    const requestedSchool = typeof refreshSchools === 'object' ? refreshSchools.schoolId : null;
    if(requestedSchool&&host())host().dataset.recordEmbedded='true';
    if (requestedSchool) refreshSchools = true;
    const target=host();if(!target)return;
    const allowed=(target.dataset.peopleKinds||'students,employees,guardians').split(',');
    if(target.dataset.peopleInitial){if(kind!==target.dataset.peopleInitial){search='';includeArchived=false;}kind=target.dataset.peopleInitial;delete target.dataset.peopleInitial;editing=null;offset=0;}
    if(!allowed.includes(kind))kind=allowed[0];
    const current=++generation;
    target.setAttribute('aria-busy','true');target.innerHTML='<section class="school-admin-notice" role="status">جارٍ تحميل ملفات الأشخاص…</section>';
    try{
      if(!initialized||refreshSchools){schools=(await AwnHttp.data('/api/academic/schools')).schools;initialized=true;if(!schools.some(s=>s.id===school))school=schools[0]?.id||'';}
      if (requestedSchool) {
      if (!schools.some(item => item.id === requestedSchool)) throw Error('المدرسة غير متاحة لهذا الحساب.');
      school = requestedSchool;
      editing = null;
      offset = 0;
    }
    if(!school){target.innerHTML='<p role="status">لا توجد مدرسة متاحة لهذا الحساب.</p>';return;}
      const data=await AwnHttp.data(endpoint()+`?limit=50&offset=${offset}&includeArchived=${includeArchived}&search=${encodeURIComponent(search)}`);
      if(current!==generation)return;rows=data.records;
      if(editing)editing=rows.find(row=>row.id===editing.id)||null;
      candidates=new Map();candidateQuery='';candidateOffset=0;candidateTotal=0;
      const d=definitions[kind];
      const inputs=fields.map(([key,label,max,type='text'])=>`<label>${label}<input name="${key}" type="${type}" value="${esc(editing?.[key])}" ${['givenName','familyName'].includes(key)?'required':''} ${max?`maxlength="${max}"`:''} ${key==='dateOfBirth'?`max="${new Date().toISOString().slice(0,10)}"`:''} ${['email','tel'].includes(type)?'dir="ltr"':''} autocomplete="off"></label>`).join('');
      const accountField=editing?.accountId?`<p>الحساب المرتبط: <strong>${esc(editing.username)}</strong> · لا يمكن استبداله من ملف الشخص.</p>`:
        `<fieldset><legend>${kind==='guardians'?'حساب ولي الأمر — مطلوب':'ربط حساب — اختياري'}</legend><label>بحث عن حساب من المدرسة<input data-candidate-query maxlength="100" placeholder="اسم الدخول أو الاسم"></label><button type="button" data-candidate-search>بحث الحسابات</button><label>الحساب<select name="accountId" ${kind==='guardians'?'required':''}><option value="">${kind==='guardians'?'اختر حساب ولي أمر':'دون حساب حاليًا'}</option></select></label><div class="school-admin-actions"><button type="button" data-candidate-prev disabled>الحسابات السابقة</button><small data-candidate-count></small><button type="button" data-candidate-next disabled>الحسابات التالية</button></div></fieldset>`;
      target.innerHTML=`<section class="school-admin-boundary"><strong>ملفات الأشخاص</strong><span>بيانات فعلية مرتبطة بالمدرسة. تسجيل الطالب بالشعبة وربط الأبناء والإسنادات لها إجراءات مستقلة لاحقًا.</span></section>
        <div class="school-admin-form"><label>المدرسة<select data-people-school>${schools.map(s=>`<option value="${esc(s.id)}" ${s.id===school?'selected':''}>${esc(s.organization)} / ${esc(s.name)}</option>`).join('')}</select></label></div>
        <p data-people-message role="status" aria-live="polite"></p>
        <nav class="school-admin-groups" aria-label="أنواع ملفات الأشخاص">${Object.entries(definitions).filter(([key])=>allowed.includes(key)).map(([key,item])=>`<button type="button" class="school-admin-section ${key===kind?'is-active':''}" data-people-kind="${key}" ${key===kind?'aria-current="page"':''}>${item.title}</button>`).join('')}</nav>
        <section class="school-admin-records"><div class="school-admin-record-heading"><h2>${d.title}</h2><button type="button" data-people-refresh>تحديث</button></div>
          <form data-people-search class="school-admin-form"><label>بحث بالاسم${d.number?' أو '+d.number:''}<input name="search" type="search" maxlength="100" value="${esc(search)}" placeholder="${d.number?'اكتب الاسم أو الرقم…':'اكتب الاسم…'}"></label><button type="submit">بحث</button></form>
          <div class="people-summary"><p tabindex="-1">${search?`${data.total?count(data.total):'لا نتائج'} للبحث عن «${esc(search)}»`:count(data.total)}${data.canManage?'':' · عرض فقط وفق صلاحياتك'}</p>${search?'<button type="button" class="record-button record-button--quiet" data-people-clear>مسح البحث</button>':''}${kind!=='guardians'?`<label class="record-archive-filter"><input type="checkbox" data-people-archived ${includeArchived?'checked':''}> عرض المؤرشف أيضًا</label>`:''}</div>
          ${rows.length?`<ul class="people-list">${rows.map(row=>personRow(row,d,data.canManage)).join('')}</ul>`:`<p class="people-empty">${search?'تأكد من كتابة الاسم أو الرقم، أو امسح البحث لعرض الكل.':data.canManage?'لا توجد ملفات بعد. ابدأ بإضافة أول ملف.':'لا توجد ملفات بعد.'}</p>`}
          ${data.total>rows.length?`<div class="school-admin-actions"><button type="button" data-people-prev ${offset===0?'disabled':''}>السابق</button><span>عرض ${rows.length?offset+1:0}–${offset+rows.length} من ${data.total}</span><button type="button" data-people-next ${offset+rows.length>=data.total?'disabled':''}>التالي</button></div>`:''}</section>
        ${data.canManage?`<form data-people-form class="school-admin-form"><h3>${editing?'تعديل ملف '+esc(name(editing)):{students:'إضافة طالب',employees:'إضافة موظف',guardians:'إضافة ولي أمر'}[kind]}</h3>${accountField}${inputs}${d.number?`<label>${d.number}<input name="number" maxlength="50" required value="${esc(editing?.number)}"></label>`:''}${kind==='employees'?`<label>التخصص الأكاديمي<input name="specialization" maxlength="160" value="${esc(editing?.specialization)}" placeholder="مثال: الرياضيات"></label><label>تاريخ التعيين<input name="hireDate" type="date" value="${esc(editing?.hireDate)}"></label><label>تاريخ انتهاء الخدمة<input name="terminationDate" type="date" value="${esc(editing?.terminationDate)}"></label>`:''}${d.statuses.length?`<label>الحالة<select name="status">${d.statuses.map(([key,title])=>`<option value="${key}" ${key===editing?.status?'selected':''}>${title}</option>`).join('')}</select></label>`:''}<p>${kind==='guardians'?'حدد الأبناء وصلاحيات متابعتهم لاحقًا من قسم ربط الطلاب بأولياء الأمور.':kind==='students'?'بعد حفظ ملف الطالب، سكّنه في شعبته واربطه بولي أمره من القسمين المخصصين.':'بعد حفظ الملف، يستطيع المدير إسناد الشعب والحصص للمعلم المرتبط بحساب فعال.'}</p><div class="school-admin-actions"><button type="submit">حفظ الملف</button>${editing?'<button type="button" data-people-cancel>إلغاء التعديل</button>':''}</div></form>`:''}`;
window.AwnRecordLayout?.mount(target,{module:'people',embedded:target.dataset.recordEmbedded==='true',kind,editing:Boolean(editing),addLabel:kind==='employees'?'إضافة موظف':kind==='students'?'إضافة طالب':'إضافة ولي أمر',backLabel:d.all,formHint:editing?'':'اربط الحساب ثم أكمل بيانات الملف.'});
      if(data.canManage&&!editing?.accountId)await loadCandidates();
    }catch(error){if(current===generation)target.innerHTML=`<section class="school-admin-notice"><h2>تعذر تحميل الملفات</h2><p role="alert">${esc(error.message)}</p><button type="button" data-people-refresh>إعادة المحاولة</button></section>`;}
    finally{if(current===generation)target.removeAttribute('aria-busy');}
  }
  document.addEventListener('input',event=>{if(event.target.closest('[data-people-form]')&&!event.target.matches('[data-candidate-query]'))dirty=true;});
  document.addEventListener('change',async event=>{
    const element=event.target;
    if(element.matches('[data-people-school]')){if(busy||!discard()){element.value=school;return;}school=element.value;offset=0;editing=null;dirty=false;await render();}
    if(element.matches('[data-people-archived]')){if(busy||!discard()){element.checked=includeArchived;return;}includeArchived=element.checked;offset=0;editing=null;dirty=false;await render();focusOn('[data-people-archived]');}
    if(element.closest('[data-people-form]'))dirty=true;
    if(element.matches('[name="accountId"]')&&!editing){const candidate=candidates.get(element.value);if(candidate)for(const [key]of fields)element.form.elements[key].value=candidate[key]||'';}
  });
  document.addEventListener('click',async event=>{
    const button=event.target.closest('button');if(!button||!host()?.contains(button))return;if(busy)return;
    if(button.matches('[data-candidate-search],[data-candidate-prev],[data-candidate-next]')){
      candidateQuery=host().querySelector('[data-candidate-query]').value.trim();
      if(button.matches('[data-candidate-prev]'))candidateOffset=Math.max(0,candidateOffset-20);else if(button.matches('[data-candidate-next]'))candidateOffset+=20;else candidateOffset=0;
      await loadCandidates(false);return;
    }
    if(button.matches('[data-people-archive]')){
      if(!discard())return;const row=rows.find(r=>r.id===button.dataset.peopleArchive);if(!row||!window.confirm(`أرشفة ملف ${name(row)} مع الاحتفاظ بعلاقاته وتاريخه؟`))return;
      busy=true;button.disabled=true;
      try{const {id,personId,username,...data}=row;await AwnHttp.data(endpoint()+'/'+encodeURIComponent(id),{method:'PATCH',body:JSON.stringify({...data,status:'archived'})});dirty=false;editing=null;await render();focusOn('.people-summary p');message('تمت أرشفة الملف.');}catch(error){message(error.message,true);}finally{busy=false;button.disabled=false;}return;
    }
    if(!button.matches('[data-people-kind],[data-people-refresh],[data-people-edit],[data-people-cancel],[data-people-prev],[data-people-next],[data-people-clear]'))return;
    if(!discard())return;dirty=false;const left=button.matches('[data-people-cancel]')?editing?.id:null;
    if(button.matches('[data-people-clear]')){search='';offset=0;editing=null;}
    if(button.dataset.peopleKind){kind=button.dataset.peopleKind;offset=0;editing=null;search='';includeArchived=false;}
    if(button.matches('[data-people-edit]'))editing=rows.find(r=>r.id===button.dataset.peopleEdit)||null;
    if(button.matches('[data-people-cancel]'))editing=null;
    if(button.matches('[data-people-prev],[data-people-next]')){offset=Math.max(0,offset+(button.matches('[data-people-prev]')?-50:50));editing=null;}
    await render();
    if(left)backToRow(left);
    if(button.matches('[data-people-clear]'))focusOn('[data-people-search] input');
    if(button.matches('[data-people-prev],[data-people-next]'))focusOn('.people-summary p');
    if(button.matches('[data-people-refresh]'))focusOn('[data-people-refresh]');
    if(button.hasAttribute('data-people-edit')&&editing?.id===button.dataset.peopleEdit&&!host()?.closest('[hidden]')){
      const field=host()?.querySelector('[data-people-form] input:not([type="hidden"]):not(:disabled),[data-people-form] select:not(:disabled),[data-people-form] textarea:not(:disabled)');
      if(field){field.focus({preventScroll:true});host().querySelector('.record-editor')?.scrollIntoView?.({block:'start',behavior:'auto'});}
    }
  });
  document.addEventListener('invalid',event=>{
    const field=event.target,form=field.closest?.('[data-people-form]');if(!form)return;
    event.preventDefault();fieldError(field);
    // The browser cannot point at a field inside a closed section, so the section opens first.
    const section=field.closest('details');if(section)section.open=true;
    if(form.querySelector(':invalid:not(fieldset)')===field)field.focus();
  },true);
  for(const type of ['input','change'])document.addEventListener(type,event=>{if(event.target.matches('[data-people-form] [aria-invalid]'))fieldError(event.target);});
  document.addEventListener('focusout',event=>{const field=event.target;if(field.matches('[data-people-form] [name]')&&field.value&&!field.validity.valid)fieldError(field);});
  document.addEventListener('keydown',event=>{if(event.key==='Enter'&&event.target.matches('[data-candidate-query]')){event.preventDefault();host()?.querySelector('[data-candidate-search]')?.click();}});
  document.addEventListener('submit',async event=>{
    const form=event.target;
    if(form.matches('[data-people-search]')){event.preventDefault();if(busy||!discard())return;search=String(new FormData(form).get('search')||'').trim();offset=0;editing=null;dirty=false;await render();focusOn('.people-summary p');return;}
    if(!form.matches('[data-people-form]'))return;event.preventDefault();if(busy||!form.reportValidity())return;
    const payload=inputPayload(form),controls=[...form.elements].map(element=>[element,element.disabled]);
    const submit=form.querySelector('button[type="submit"]'),label=submit.textContent;
    busy=true;for(const [element]of controls)element.disabled=true;form.setAttribute('aria-busy','true');submit.textContent='جارٍ الحفظ…';
    try{await AwnHttp.data(endpoint()+(editing?'/'+encodeURIComponent(editing.id):''),{method:editing?'PATCH':'POST',body:JSON.stringify(payload)});const saved=editing?.id;dirty=false;editing=null;if(!saved){offset=0;search='';}await render();message('تم حفظ الملف في قاعدة البيانات.');if(saved)backToRow(saved);}
    catch(error){message(error.status===409?error.message+' القيم المدخلة ما زالت محفوظة في النموذج.':error.message,true);}
    finally{busy=false;submit.textContent=label;for(const [element,disabled]of controls)element.disabled=disabled;form.removeAttribute('aria-busy');}
  });
  document.addEventListener('click',event=>{const button=event.target.closest('[data-view]');if(!button||!host()||host().hidden||host().closest('[data-panel]')?.hidden)return;if(busy||!discard()){event.preventDefault();event.stopImmediatePropagation();}else dirty=false;},true);
  window.addEventListener('beforeunload',event=>{if(dirty){event.preventDefault();event.returnValue='';}});
  window.AwnPeople=Object.freeze({canLeave:()=>!busy&&discard(),commitLeave:()=>{dirty=false;},render,mount(){
    if(!window.AWN_CONFIG?.apiBaseUrl||window.AWN_CONFIG?.demoMode||document.querySelector('[data-view="people"]'))return;
    const anchor=document.querySelector('[data-view="school-management"]');if(!anchor)return;
    const button=document.createElement('button');button.type='button';button.className='admin-nav__item';button.dataset.view='people';button.textContent='ملفات الأشخاص';anchor.after(button);
    const panel=document.createElement('section');panel.className='admin-card';panel.dataset.panel='people';panel.id='view-people';panel.hidden=true;
    panel.innerHTML='<h2>ملفات الطلاب والكادر وأولياء الأمور</h2><div data-people-workspace></div>';document.querySelector('#admin-main').append(panel);
  }});
})();
