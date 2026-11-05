/* Administration of versioned numeric and descriptive school assessment schemes. */
window.AwnGradingPolicies = (() => {
  const esc=value=>AwnUtils.escapeHtml(String(value??'')).replace(/"/g,'&quot;').replace(/'/g,'&#39;');
  const empty=()=>({name:'',program:'national',academicYear:'2026-2027',grades:[],subject:'*',mode:'numeric',totalMaximum:100,components:[{label:'',max:100,weight:100}],levels:['متقن','قيد التطور','يحتاج دعمًا'],source:'',note:'',active:false});
  let root,state,draft=empty(),dirty=false;
  const unwrap=result=>{if(!result.success)throw new Error(result.message);return result.data;};
  const option=(value,label,current)=>`<option value="${esc(value)}" ${value===current?'selected':''}>${esc(label)}</option>`;
  function message(text,error=false){const node=root.querySelector('[data-policy-status]');node.textContent=text;node.dataset.error=String(error);node.focus();}
  function collect(){
    const form=root.querySelector('form');if(!form)return draft;
    const values=Object.fromEntries(new FormData(form));
    return {...draft,...values,active:form.elements.active.checked,grades:[...form.querySelectorAll('[name=grades]:checked')].map(field=>field.value),
      components:[...form.querySelectorAll('[data-policy-component]')].map(row=>({label:row.querySelector('[data-component-label]').value,max:row.querySelector('[data-component-max]')?.value,weight:row.querySelector('[data-component-weight]')?.value})),
      levels:(values.levels || draft.levels.map(level=>typeof level==='string'?level:level.label).join('\n')).split('\n').map(level=>level.trim()).filter(Boolean)};
  }
  function draw(){
    root.innerHTML=`<div class="assignment-toolbar"><h2>أنظمة التقييم لكل المراحل</h2><div class="assignment-actions"><button type="button" data-policy-action="new">مخطط جديد</button><button type="button" data-policy-action="refresh">تحديث</button></div></div>
      <p class="assignment-notice">حدّد مخطط المدرسة حسب البرنامج والصف والمبحث. القوالب أمثلة قابلة للتعديل وليست تعليمات رسمية للسنة الحالية. لا يُفرض توزيع واحد على كل المراحل، ولا تتغير السجلات المحفوظة عند تعديل المخطط.</p>
      <p class="assignment-status" data-policy-status role="status" aria-live="polite" tabindex="-1"></p>
      <label>المخططات المحفوظة<select data-policy-select>${option('','إضافة مخطط جديد',draft.id || '')}${state.policies.map(policy=>option(policy.id,policy.name+' — '+(policy.active?'فعال':'غير فعال')+' — نسخة '+policy.version,draft.id)).join('')}</select></label>
      <form class="assignment-editor" data-policy-form><h3>${draft.id?'تعديل المخطط':'إعداد مخطط جديد'}</h3><div class="assignment-form-grid">
      <label>اسم المخطط<input name="name" required maxlength="150" value="${esc(draft.name)}"></label><label>السنة الدراسية<input name="academicYear" required pattern="[0-9]{4}-[0-9]{4}" value="${esc(draft.academicYear || '2026-2027')}" dir="ltr"></label><label>البرنامج<select name="program">${GradingPolicy.catalog.programs.map(program=>option(program.id,program.label,draft.program)).join('')}</select></label>
      <label>المبحث أو جميع المباحث<input name="subject" required maxlength="120" value="${esc(draft.subject)}"><small>اكتب * لكل المباحث، أو اسم المبحث كما يظهر في السجل. مخطط المبحث المحدد يتقدم على المخطط العام.</small></label>
      <label>نوع التقييم<select name="mode" data-policy-mode>${option('numeric','علامات رقمية موزونة',draft.mode)}${option('descriptive','تقييم وصفي للمهارات',draft.mode)}</select></label>
      <fieldset class="assignment-wide policy-grades"><legend>الصفوف المشمولة</legend>${GradingPolicy.catalog.stages.map(stage=>`<div><strong>${stage.label}</strong><button type="button" data-policy-action="stage" data-stage="${stage.id}">تحديد / إلغاء صفوف المرحلة</button><div class="policy-grade-options">${GradingPolicy.catalog.grades.filter(grade=>grade.stage===stage.id).map(grade=>`<label><input type="checkbox" name="grades" value="${grade.id}" ${draft.grades.includes(grade.id)?'checked':''}>${grade.label}</label>`).join('')}</div></div>`).join('')}</fieldset>
      <label>البدء من قالب اختياري<select data-policy-template><option value="">المخطط الحالي / تخصيص يدوي</option><option value="equal">أربع فترات متساوية — مثال</option><option value="exam">20/20/20/40 — مثال</option><option value="skills">مهارات بمستويات وصفية — مثال</option></select></label>
      ${draft.mode==='numeric'?`<label>النهاية العظمى لنتيجة المبحث<input name="totalMaximum" type="number" min="0.01" max="10000" step="any" required value="${esc(draft.totalMaximum || 100)}"><small>تُحسب النتيجة بجمع (علامة المكون ÷ حده الأعلى × وزنه) ثم تحويلها للنهاية العظمى.</small></label>`:`<label>المستويات الوصفية — كل مستوى بسطر<textarea name="levels" rows="4" required>${esc(draft.levels.map(level=>typeof level==='string'?level:level.label).join('\n'))}</textarea><small>لا تُحوَّل المستويات إلى أرقام أو معدل آلي.</small></label>`}
      </div><div class="assignment-toolbar"><h3>${draft.mode==='numeric'?'مكونات التقييم':'المهارات أو المعايير'}</h3><button type="button" data-policy-action="add">إضافة مكون</button></div>
      <div class="policy-components">${draft.components.map((component,i)=>`<div class="policy-component" data-policy-component><label>اسم ${draft.mode==='numeric'?'المكون':'المهارة'} ${i+1}<input data-component-label required maxlength="100" value="${esc(component.label)}"></label>${draft.mode==='numeric'?`<label>الحد الأعلى<input data-component-max type="number" min="0.01" max="10000" step="any" required value="${esc(component.max ?? '')}"></label><label>الوزن %<input data-component-weight type="number" min="0.01" max="100" step="any" required value="${esc(component.weight ?? '')}"></label>`:''}<button type="button" data-policy-action="remove" data-index="${i}">إزالة المكون ${i+1}</button></div>`).join('')}</div>
      ${draft.mode==='numeric'?'<p data-policy-weight role="status"></p>':''}
      <label>المرجع وسنة التعليمات<input name="source" maxlength="500" value="${esc(draft.source)}" placeholder="اسم المرجع أو رابطه والسنة الدراسية"></label><label>ملاحظات التطبيق<textarea name="note" rows="3" maxlength="2000">${esc(draft.note)}</textarea></label>
      <label class="policy-active"><input name="active" type="checkbox" ${draft.active?'checked':''}>تفعيل هذا المخطط بعد مراجعة المدرسة لتوزيعه ونطاقه</label>
      <p class="assignment-notice">يطبق المخطط الفعال على السجلات الجديدة المطابقة. كل سجل محفوظ يحتفظ بنسخة مخططه؛ لا تُحذف درجات أو تُبدل مكونات سجل به تقييمات.</p>
      <div class="assignment-actions"><button type="submit" class="assignment-primary">حفظ المخطط</button></div></form>`;
    updateWeight();
  }
  function updateWeight(){const node=root.querySelector('[data-policy-weight]');if(node){const sum=[...root.querySelectorAll('[data-component-weight]')].reduce((total,input)=>total+(Number(input.value)||0),0);node.textContent=`مجموع الأوزان: ${Number(sum.toFixed(4))}% — المطلوب 100%.`;}}
  function confirmDiscard(){return !dirty||window.confirm('لديك إعدادات غير محفوظة. هل تريد تجاهلها والمتابعة؟');}
  function render(){
    root=document.getElementById('grading-policies-workspace');if(!root)return;
    if(!root.dataset.bound){root.dataset.bound='true';root.addEventListener('click',click);root.addEventListener('change',change);root.addEventListener('input',event=>{event.stopPropagation();if(event.target.closest('form'))dirty=true;updateWeight();});root.addEventListener('submit',submit);}
    try{if(!AwnDemo.enabled()){root.innerHTML='<p class="assignment-notice">إعداد مخططات التقييم متاح في النسخة المحلية فقط.</p>';return;}state=unwrap(GradingPolicy.list());draw();dirty=false;}
    catch(error){root.innerHTML=`<p role="alert">${esc(error.message)}</p><button type="button" data-policy-action="refresh">إعادة المحاولة</button>`;}
  }
  function click(event){
    event.stopPropagation();const target=event.target.closest('[data-policy-action]');if(!target)return;event.preventDefault();const action=target.dataset.policyAction;
    if(['new','refresh'].includes(action)){if(confirmDiscard()){draft=empty();render();}return;}
    if(action==='stage'){const inputs=[...root.querySelectorAll('[name=grades]')].filter(input=>GradingPolicy.catalog.grades.some(grade=>grade.id===input.value&&grade.stage===target.dataset.stage));const next=!inputs.every(input=>input.checked);inputs.forEach(input=>input.checked=next);dirty=true;return;}
    draft=collect();
    if(action==='add'){if(draft.components.length>=20){message('الحد الأعلى 20 مكونًا.',true);return;}draft.components.push({label:'',max:100,weight:0});}
    if(action==='remove'){if(draft.components.length<=1){message('يجب أن يبقى مكون واحد على الأقل.',true);return;}draft.components.splice(Number(target.dataset.index),1);}
    dirty=true;draw();
  }
  function change(event){
    event.stopPropagation();const field=event.target;
    if(field.matches('[data-policy-select]')){if(confirmDiscard()){draft=field.value?JSON.parse(JSON.stringify(state.policies.find(policy=>policy.id===field.value))):empty();draw();dirty=false;}else field.value=draft.id||'';return;}
    if(field.matches('[data-policy-mode]')){draft=collect();draft.mode=field.value;draft.components=draft.components.map(component=>({...component,max:component.max||100,weight:component.weight||100/draft.components.length}));dirty=true;draw();return;}
    if(field.matches('[data-policy-template]')&&field.value){
      draft=collect();const template=field.value;
      if(template==='skills'){draft.mode='descriptive';draft.components=[{label:'المهارة الأولى'},{label:'المهارة الثانية'}];if(draft.levels.length<2)draft.levels=['متقن','قيد التطور','يحتاج دعمًا'];}
      else{draft.mode='numeric';draft.totalMaximum=100;draft.components=(template==='equal'?[25,25,25,25]:[20,20,20,40]).map((value,i)=>({label:template==='equal'?'الفترة '+(i+1):['التقويم الأول','التقويم الثاني','الأداء المستمر','التقويم النهائي'][i],max:value,weight:value}));}
      draft.active=false;dirty=true;draw();message('تم تحميل قالب توضيحي. عدّل توزيعه ونطاقه وراجعه قبل التفعيل.');
    }
  }
  function submit(event){event.preventDefault();event.stopPropagation();if(!event.target.matches('[data-policy-form]'))return;try{draft=collect();const saved=unwrap(GradingPolicy.save(draft,state.version));state=unwrap(GradingPolicy.list());draft=saved;dirty=false;draw();message('حُفظ مخطط التقييم. السجلات السابقة احتفظت بتقييماتها ونسخ مخططاتها.');}catch(error){message(error.message,true);}}
  document.addEventListener('DOMContentLoaded',async()=>{await AwnSession.ready;if(AwnSession.current()?.role==='admin')render();});
  return Object.freeze({render});
})();
