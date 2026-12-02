import "./academic-setup.js?v=academic-20261101";
import "../services/school-administration-service.js";

(() => {
  const groups=['الهيكل الأكاديمي','الإسنادات والربط','الموارد البشرية والمالية','خدمات المدرسة','إدارة المنصة'];
  const escape=value=>AwnUtils.escapeHtml(String(value??''));
  const labels=new Map();
  let section='years',group=groups[0],editing='',revision=0,users=[],platformSearch='',platformStatus='all',platformPlan='all';
  const root=()=>document.querySelector('[data-school-admin-workspace]');
  const schemaFor=key=>SchoolAdministration.schemas[key];
  const sections=()=>Object.entries(SchoolAdministration.schemas).filter(([,schema])=>schema.group===group);
  const format=(field,value)=>field.options?.find(item=>item.value===String(value))?.label||labels.get(field.ref)?.get(String(value))||String(value??'—')||'—';
  async function referenceOptions(field){
    if(field.ref==='users'){
      const result=await AdminService.listUsers();if(!result.success)return [];
      labels.set('users',new Map(result.data.map(user=>[user.id,`${user.name} · ${user.username}`])));
      return result.data.filter(user=>!field.role||(Array.isArray(field.role)?field.role.includes(user.role):user.role===field.role)).map(user=>({value:user.id,label:`${user.name} · ${user.username}`}));
    }
    const result=SchoolAdministration.list(field.ref);if(!result.success)return [];
    labels.set(field.ref,new Map(result.data.records.map(item=>[item.id,item.name||item.code||item.vehicle||item.period||item.id])));
    return result.data.records.filter(item=>item.status!=='archived'&&item.status!=='inactive'&&item.status!=='ended').map(item=>({value:item.id,label:item.name||item.code||item.vehicle||item.period||item.id}));
  }
  function notice(message,isError=false){const target=root()?.querySelector('[data-school-admin-status]');if(target){target.textContent=message;target.dataset.error=String(isError);}}
  function summaryCards(counts){return `<div class="school-admin-summary">${[['years','السنوات'],['classes','الشعب'],['assignments','الإسنادات'],['employees','ملفات الموظفين'],['institutions','المؤسسات']].map(([key,label])=>`<article><span>${label}</span><strong>${counts[key]||0}</strong></article>`).join('')}</div>`;}
  function derivedCards(){
    if(group==='إدارة المنصة'){
      const result=SchoolAdministration.list('institutions');const records=result.success?result.data.records.filter(item=>item.status!=='archived'):[];const todayText=AwnUtils.today('Asia/Amman'),today=new Date(todayText+'T12:00:00Z'),soon=new Date(today);soon.setUTCDate(soon.getUTCDate()+30);const soonText=soon.toISOString().slice(0,10);const valid=records.filter(item=>item.status==='active'&&item.licenseEnd>=todayText);const expired=records.filter(item=>item.status==='expired'||item.licenseEnd<todayText);const expiring=records.filter(item=>item.status==='active'&&item.licenseEnd>=todayText&&item.licenseEnd<=soonText);const suspended=records.filter(item=>item.status==='suspended');const institutions=new Set(records.map(item=>item.code));return `<div class="school-admin-summary school-admin-summary--derived"><article><span>مؤسسات مسجلة</span><strong>${institutions.size}</strong></article><article><span>فروع مسجلة</span><strong>${records.length}</strong></article><article><span>تراخيص سارية</span><strong>${valid.length}</strong></article><article><span>تنتهي خلال 30 يومًا</span><strong>${expiring.length}</strong></article><article><span>منتهية</span><strong>${expired.length}</strong></article><article><span>فروع موقوفة</span><strong>${suspended.length}</strong></article></div>`;
    }
    if(group==='الموارد البشرية والمالية'&&section==='finance'){
      const result=SchoolAdministration.list('finance');const rows=result.success?result.data.records.filter(item=>item.status==='approved'):[];const income=rows.filter(item=>item.type==='income').reduce((sum,item)=>sum+Number(item.amount||0),0);const expenses=rows.filter(item=>item.type==='expense').reduce((sum,item)=>sum+Number(item.amount||0),0);return `<div class="school-admin-summary school-admin-summary--derived"><article><span>إيرادات معتمدة محليًا</span><strong>${income.toLocaleString('ar-JO-u-nu-latn')} د.أ</strong></article><article><span>مصروفات معتمدة محليًا</span><strong>${expenses.toLocaleString('ar-JO-u-nu-latn')} د.أ</strong></article><article><span>الصافي المسجل</span><strong>${(income-expenses).toLocaleString('ar-JO-u-nu-latn')} د.أ</strong></article></div>`;
    }
    if(group==='الموارد البشرية والمالية'&&section==='payroll'){
      const result=SchoolAdministration.list('payroll');const rows=result.success?result.data.records.filter(item=>['approved','paid'].includes(item.status)):[];const net=rows.reduce((sum,item)=>sum+Number(item.basic||0)+Number(item.allowances||0)-Number(item.deductions||0),0);return `<div class="school-admin-summary school-admin-summary--derived"><article><span>مسيرات معتمدة / مصروفة</span><strong>${rows.length}</strong></article><article><span>صافي مستحق مسجل</span><strong>${net.toLocaleString('ar-JO-u-nu-latn')} د.أ</strong></article></div>`;
    }
    return '';
  }
  function platformDashboard(){
    if(group!=='إدارة المنصة')return '';
    const response=SchoolAdministration.list('institutions');if(!response.success)return `<p role="alert">${escape(response.message)}</p>`;
    const records=response.data.records.filter(item=>item.status!=='archived');const today=AwnUtils.today('Asia/Amman'),soonDate=new Date(today+'T12:00:00Z');soonDate.setUTCDate(soonDate.getUTCDate()+30);const soon=soonDate.toISOString().slice(0,10);
    const stateFor=item=>item.status==='expired'||item.licenseEnd<today?'expired':item.status==='suspended'?'suspended':item.status==='active'&&item.licenseEnd<=soon?'expiring':'active';
    const stateLabels={active:'ساري',expiring:'ينتهي خلال 30 يومًا',expired:'منتهي',suspended:'موقوف'};
    const rows=records.slice().sort((a,b)=>a.licenseEnd.localeCompare(b.licenseEnd)).map(item=>`<tr data-platform-row data-search="${escape(`${item.name} ${item.code} ${item.branch}`.toLocaleLowerCase('ar'))}" data-license-state="${stateFor(item)}" data-plan="${escape(item.plan)}"><td><strong>${escape(item.name)}</strong><small>${escape(item.code)}</small></td><td>${escape(item.branch)}</td><td>${escape(item.plan)}</td><td dir="ltr">${escape(item.licenseEnd)}</td><td><span class="school-admin-license-state" data-state="${stateFor(item)}">${stateLabels[stateFor(item)]}</span></td><td><button type="button" data-school-edit="${escape(item.id)}">إدارة السجل</button></td></tr>`).join('');
    const plans=[...new Set(records.map(item=>item.plan).filter(Boolean))];
    return `<section class="school-admin-platform"><div class="school-admin-platform-heading"><div><h2>لوحة المالك والمؤسسات</h2><p>نظرة تنفيذية على المؤسسات والفروع وحالة التراخيص المسجلة محليًا.</p></div><button type="button" data-platform-export ${records.length?'':'disabled'}>تصدير سجل المؤسسات CSV</button></div><div class="school-admin-platform-filters"><label>بحث عن مؤسسة أو فرع<input type="search" data-platform-search value="${escape(platformSearch)}" placeholder="الاسم أو الرمز أو اسم الفرع"></label><label>حالة الترخيص<select data-platform-status><option value="all">كل الحالات</option><option value="active" ${platformStatus==='active'?'selected':''}>ساري</option><option value="expiring" ${platformStatus==='expiring'?'selected':''}>ينتهي قريبًا</option><option value="expired" ${platformStatus==='expired'?'selected':''}>منتهي</option><option value="suspended" ${platformStatus==='suspended'?'selected':''}>موقوف</option></select></label><label>الباقة<select data-platform-plan><option value="all">كل الباقات</option>${plans.map(plan=>`<option value="${escape(plan)}" ${platformPlan===plan?'selected':''}>${escape(plan)}</option>`).join('')}</select></label><span data-platform-count role="status" aria-live="polite"></span></div><div class="school-admin-platform-table"><table><thead><tr><th>المؤسسة / الرمز</th><th>الفرع</th><th>الباقة</th><th>انتهاء الترخيص</th><th>الحالة</th><th>إجراء</th></tr></thead><tbody>${rows||'<tr><td colspan="6">لا توجد مؤسسات مسجلة. أضف أول فرع من نموذج سجل المؤسسة أدناه.</td></tr>'}</tbody></table></div><small class="school-admin-platform-note">كل سجل يمثل فرعًا؛ توحيد بيانات المؤسسة يتم باستخدام الرمز. حالة الترخيص مشتقة من التاريخ والحالة المدخلة، ولا ترسل تنبيهًا خارج هذه الصفحة.</small></section>`;
  }
  async function render(){
    const host=root();if(!host)return;
    if(!AwnDemo.enabled() && window.AWN_CONFIG?.apiBaseUrl && window.AwnAcademicSetup){return window.AwnAcademicSetup.render();}
    if(!AwnDemo.enabled()){host.innerHTML='<section class="school-admin-notice"><h2>إدارة المؤسسة تحتاج ربط API</h2><p>تعطّل هذه الواجهة في وضع الإنتاج حتى تتوفر نقاط API بصلاحيات وتدقيق خادميين. لا تُحفظ سجلات تشغيلية في المتصفح.</p></section>';return;}
    const list=SchoolAdministration.list(section);if(!list.success){host.innerHTML=`<p role="alert">${escape(list.message)}</p>`;return;}
    revision=list.data.revision;
    const result=await AdminService.listUsers();users=result.success?result.data:[];
    const schema=list.data.schema,rows=list.data.records.filter(item=>item.status!=='archived');
    const counts=SchoolAdministration.summary();
    const groupButtons=groups.map(item=>`<button type="button" class="school-admin-group${item===group?' is-active':''}" data-school-group="${escape(item)}">${item}</button>`).join('');
    const sectionButtons=sections().map(([key,item])=>`<button type="button" class="school-admin-section${key===section?' is-active':''}" data-school-section="${key}">${item.title}</button>`).join('');
    const editingRecord=rows.find(item=>item.id===editing);
    const inputFields=await Promise.all(schema.fields.filter(field=>!(field.key==='status'&&SchoolAdministration.workflows[section])).map(async field=>{
      const value=editingRecord?.[field.key]??'';const required=field.required?'required':'';
      if(field.type==='select'||field.type==='reference'){
        const options=field.type==='select'?field.options:await referenceOptions(field);
        return `<label>${field.label}<select name="${field.key}" ${required}><option value="">اختر…</option>${options.map(option=>`<option value="${escape(option.value)}" ${String(value)===String(option.value)?'selected':''}>${escape(option.label)}</option>`).join('')}</select></label>`;
      }
      return `<label>${field.label}<input name="${field.key}" type="${field.type}" value="${escape(value)}" ${required} ${field.min!==undefined?`min="${field.min}"`:''} ${field.max!==undefined?`max="${field.max}"`:''} ${field.placeholder?`placeholder="${escape(field.placeholder)}"`:''} maxlength="${field.type==='text'?(field.max||500):''}"></label>`;
    }));
    const cards=rows.slice().reverse().map(record=>{const workflow=SchoolAdministration.workflows[section],transitions=workflow?.[record.status]||[];const history=(record.history||[]).slice(-3).reverse().map(item=>`<p class="school-admin-history">${escape(item.label)} · ${escape(item.actor)} · ${escape(item.note||'دون ملاحظة')}</p>`).join('');return `<article class="school-admin-record"><div class="school-admin-record-heading"><strong>${escape(record.name||record.applicant||record.visitor||record.vehicle||record.period||schema.title)}</strong><span class="school-admin-status">${escape(format(schema.fields.find(field=>field.key==='status')||{},record.status||'active'))}</span></div><dl>${schema.fields.filter(field=>!['name','applicant','visitor','vehicle','period','status'].includes(field.key)).map(field=>`<div><dt>${field.label}</dt><dd>${escape(format(field,record[field.key]||'—'))}</dd></div>`).join('')}</dl>${history}${transitions.length?`<form data-school-transition data-id="${escape(record.id)}" data-revision="${revision}" class="school-admin-transition"><label>ملاحظة الإجراء<input name="note" maxlength="300" placeholder="مطلوبة عند الرفض أو الإلغاء أو الإعادة"></label><div class="school-admin-actions">${transitions.map(([next,action,label])=>`<button type="submit" name="transition" value="${escape(action)}">${escape(label)}</button>`).join('')}</div></form>`:''}<div class="school-admin-actions"><button type="button" data-school-edit="${escape(record.id)}">تعديل البيانات</button>${!workflow?`<button type="button" data-school-archive="${escape(record.id)}">أرشفة</button>`:''}</div></article>`;}).join('');
    host.innerHTML=`${summaryCards(counts.success?counts.data:{})}${derivedCards()}<div class="school-admin-boundary"><strong>بيانات تشغيل تجريبية محلية</strong><span>الإضافة والتعديل والأرشفة تعمل في هذا المتصفح. الصلاحيات التفصيلية لا تُطبّق على الدخول بعد، ولا توجد خدمة إنتاج لهذه السجلات.</span></div><div class="school-admin-layout"><nav class="school-admin-groups" aria-label="مجموعات الإدارة">${groupButtons}</nav><div class="school-admin-main"><nav class="school-admin-sections" aria-label="أقسام الإدارة">${sectionButtons}</nav>${platformDashboard()}<p class="school-admin-status" data-school-admin-status role="status" aria-live="polite"></p><section class="school-admin-panel"><h2>${schema.title}</h2><p>${schema.group} · ${rows.length} سجل نشط</p><form data-school-admin-form class="school-admin-form" data-id="${escape(editingRecord?.id||'')}">${inputFields.join('')}<div class="school-admin-actions"><button class="is-primary" type="submit">${editingRecord?'حفظ التعديل':'إضافة سجل'}</button>${editingRecord?'<button type="button" data-school-cancel>إلغاء التعديل</button>':''}</div></form></section>${group==='إدارة المنصة'?'':`<section class="school-admin-records"><h3>السجلات</h3>${cards||'<p class="school-admin-empty">لا توجد سجلات هنا بعد. أضف أول سجل من النموذج.</p>'}</section>`}<p class="school-admin-privacy">تجنب إدخال بيانات طبية أو مالية أو شخصية حقيقية في العرض المحلي. السجلات الحساسة تحتاج تخزينًا مشفرًا، صلاحيات خادمية، وسياسة احتفاظ قبل الاستخدام الفعلي.</p></div></div>`;
    const applyPlatformFilters=()=>{const search=platformSearch.trim().toLocaleLowerCase('ar');let shown=0;host().querySelectorAll('[data-platform-row]').forEach(row=>{const matchText=!search||row.dataset.search.includes(search),matchStatus=platformStatus==='all'||row.dataset.licenseState===platformStatus,matchPlan=platformPlan==='all'||row.dataset.plan===platformPlan;row.hidden=!(matchText&&matchStatus&&matchPlan);if(!row.hidden)shown++;});const count=host().querySelector('[data-platform-count]');if(count)count.textContent=`عرض ${shown} من ${recordsForPlatform().length} فرع`};
    function recordsForPlatform(){return group==='إدارة المنصة'?SchoolAdministration.list('institutions').data?.records.filter(item=>item.status!=='archived')||[]:[];}
    applyPlatformFilters();
    host().querySelector('[data-platform-search]')?.addEventListener('input',event=>{platformSearch=event.target.value;applyPlatformFilters();});
    host().querySelector('[data-platform-status]')?.addEventListener('change',event=>{platformStatus=event.target.value;applyPlatformFilters();});
    host().querySelector('[data-platform-plan]')?.addEventListener('change',event=>{platformPlan=event.target.value;applyPlatformFilters();});
    host().querySelector('[data-platform-export]')?.addEventListener('click',()=>{const response=SchoolAdministration.list('institutions');if(response.success)AwnUtils.downloadCsv('awn-platform-institutions-local.csv',[['حالة تجريبية محلية — ليست سجل تراخيص رسميًا'],['اسم المؤسسة','رمز المؤسسة','الفرع','الباقة','انتهاء الترخيص','الحالة'],...response.data.records.filter(item=>item.status!=='archived').map(item=>[item.name,item.code,item.branch,item.plan,item.licenseEnd,item.status])]);});
  }
  document.addEventListener('click',async event=>{
    const target=event.target.closest('[data-school-group],[data-school-section],[data-school-edit],[data-school-archive],[data-school-cancel]');if(!target)return;
    if(target.dataset.schoolGroup){group=target.dataset.schoolGroup;section=sections()[0]?.[0]||section;editing='';return render();}
    if(target.dataset.schoolSection){section=target.dataset.schoolSection;editing='';return render();}
    if(target.dataset.schoolEdit){editing=target.dataset.schoolEdit;return render();}
    if(target.hasAttribute('data-school-cancel')){editing='';return render();}
    if(target.dataset.schoolArchive){const result=SchoolAdministration.archive(section,target.dataset.schoolArchive,revision);if(!result.success)return notice(result.message,true);editing='';await render();return notice('تمت أرشفة السجل محليًا.');}
  });
  document.addEventListener('submit',async event=>{
    const transitionForm=event.target.closest('[data-school-transition]');if(transitionForm){event.preventDefault();const action=event.submitter?.value;if(!action)return;const result=SchoolAdministration.transition(section,transitionForm.dataset.id,action,revision,new FormData(transitionForm).get('note'));if(!result.success)return notice(result.message,true);await render();notice('سُجل الإجراء في سجل الحركة المحلي.');return;}
    const form=event.target.closest('[data-school-admin-form]');if(!form)return;event.preventDefault();
    const values=Object.fromEntries(new FormData(form));const result=SchoolAdministration.save(section,values,form.dataset.id,revision);
    if(!result.success)return notice(result.message,true);
    editing='';await render();notice('حُفظ السجل محليًا.');
  });
  window.AwnSchoolAdmin=Object.freeze({render});
})();
