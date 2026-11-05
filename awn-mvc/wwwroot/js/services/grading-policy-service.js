/* School-defined assessment policies; no current statutory distribution is assumed. */
window.GradingPolicy = (() => {
  const KEY = 'awn_grading_policies_v1';
  const stages = [{ id: 'kg', label: 'رياض الأطفال' }, { id: 'early', label: 'الصفوف الثلاثة الأولى' }, { id: 'basic', label: 'الصفوف 4–10' }, { id: 'secondary', label: 'الصفوف 11–12' }];
  const names = ['الأول','الثاني','الثالث','الرابع','الخامس','السادس','السابع','الثامن','التاسع','العاشر','الحادي عشر','الثاني عشر'];
  const grades = [{ id:'kg1', label:'الروضة الأولى', stage:'kg' },{ id:'kg2', label:'الروضة الثانية', stage:'kg' }, ...names.map((name,i)=>({id:String(i+1),label:'الصف '+name,stage:i<3?'early':i<10?'basic':'secondary'}))];
  const programs = [{id:'national',label:'البرنامج الوطني'},{id:'international',label:'البرنامج الدولي'},{id:'vocational',label:'البرنامج المهني / التقني'}];
  const clone = value => JSON.parse(JSON.stringify(value));
  function state() { return AwnDemo.read(KEY, { version:0, policies:[] }); }
  function validate(input, version) {
    const name=String(input.name || '').trim(), mode=input.mode, program=input.program;
    if (!name || name.length>150 || !programs.some(item=>item.id===program) || !['numeric','descriptive'].includes(mode)) throw new Error('أدخل اسم المخطط والبرنامج ونوع التقييم.');
    if (!Array.isArray(input.grades) || !input.grades.length || input.grades.some(id=>!grades.some(grade=>grade.id===id)) || new Set(input.grades).size!==input.grades.length) throw new Error('اختر صفًا واحدًا على الأقل دون تكرار.');
    const subject=String(input.subject ?? '*').trim();
    if (!subject || subject.length>120) throw new Error('اسم المبحث غير صالح.');
    const academicYear=String(input.academicYear ?? '2026-2027').trim();
    if(!/^\d{4}-\d{4}$/.test(academicYear)||Number(academicYear.slice(5))!==Number(academicYear.slice(0,4))+1)throw new Error('اكتب السنة الدراسية بصيغة 2026-2027، بسنتين متتاليتين.');
    if (!Array.isArray(input.components) || !input.components.length || input.components.length>20) throw new Error('أضف من مكون واحد إلى 20 مكونًا للتقييم.');
    const components=input.components.map((item,i)=>{
      const label=String(item.label || '').trim(); if(!label || label.length>100)throw new Error('اكتب اسم كل مكون أو مهارة.');
      const component={id:'component-'+i,label};
      if(mode==='numeric') {
        const max=Number(item.max),weight=Number(item.weight);
        if(!Number.isFinite(max)||max<=0||max>10000||!Number.isFinite(weight)||weight<=0||weight>100)throw new Error('الحد الأعلى والوزن يجب أن يكونا أرقامًا موجبة وصحيحة.');
        Object.assign(component,{max,weight});
      }
      return component;
    });
    if(new Set(components.map(item=>item.label)).size!==components.length)throw new Error('أسماء المكونات يجب ألا تتكرر.');
    const totalMaximum=mode==='numeric'?Number(input.totalMaximum):null;
    if(mode==='numeric'&&(!Number.isFinite(totalMaximum)||totalMaximum<=0||totalMaximum>10000||Math.abs(components.reduce((sum,item)=>sum+item.weight,0)-100)>0.000001))throw new Error('مجموع الأوزان يجب أن يساوي 100%، والعلامة النهائية يجب أن تكون موجبة.');
    let levels=[];
    if(mode==='descriptive') {
      if(!Array.isArray(input.levels)||input.levels.length<2||input.levels.length>12)throw new Error('أضف من مستويين إلى 12 مستوى وصفيًا.');
      levels=input.levels.map((label,i)=>({id:'level-'+i,label:String(label).trim()}));
      if(levels.some(item=>!item.label||item.label.length>80)||new Set(levels.map(item=>item.label)).size!==levels.length)throw new Error('مستويات التقييم يجب أن تكون واضحة وغير مكررة.');
    }
    const source=String(input.source || '').trim(), note=String(input.note || '').trim();
    if(source.length>500||note.length>2000)throw new Error('مرجع أو ملاحظة المخطط أطول من الحد المسموح.');
    return { id:input.id || (globalThis.crypto?.randomUUID?.() || 'policy-'+Date.now()), version, name, program, academicYear, grades:[...input.grades], subject, mode, components, totalMaximum, levels, source, note, active:input.active===true, approvedBy:input.active===true?AwnSession.current().username:null, updatedAt:new Date().toISOString() };
  }
  function list() {
    try { AwnDemo.assertEnabled(); if(AwnSession.current()?.role!=='admin')throw new Error('إعداد المخططات متاح لمسؤول النظام فقط.'); return AwnUtils.response(true,clone(state())); }
    catch(error){return AwnUtils.response(false,null,error.message);}
  }
  function save(input, expectedVersion) {
    try {
      AwnDemo.assertEnabled(); if(AwnSession.current()?.role!=='admin')throw new Error('إعداد المخططات متاح لمسؤول النظام فقط.');
      const current=state();if(current.version!==expectedVersion)throw new Error('تغيرت إعدادات التقييم. حدّثها قبل الحفظ.');
      if(input.id&&!current.policies.some(policy=>policy.id===input.id))throw new Error('المخطط غير موجود.');
      const next=validate(input,current.version+1);
      if(next.active&&current.policies.some(policy=>policy.id!==next.id&&policy.active&&policy.program===next.program&&(policy.academicYear || '2026-2027')===next.academicYear&&policy.subject===next.subject&&policy.grades.some(grade=>next.grades.includes(grade))))throw new Error('يوجد مخطط فعال يتقاطع مع هذه الصفوف والمبحث والسنة. عدّله أو عطّله أولًا.');
      AwnDemo.write(KEY,{version:current.version+1,policies:[...current.policies.filter(policy=>policy.id!==next.id),next]});
      return AwnUtils.response(true,clone(next));
    }catch(error){return AwnUtils.response(false,null,error.name==='QuotaExceededError'?'مساحة التخزين ممتلئة؛ لم تُحفظ الإعدادات.':error.message);}
  }
  function resolve(scope) {
    AwnDemo.assertEnabled();
    const matching=state().policies.filter(policy=>policy.active&&policy.program===scope.program&&(policy.academicYear || '2026-2027')===scope.year.replace(/[–—]/g,'-')&&policy.grades.includes(scope.gradeId)&&(policy.subject==='*'||policy.subject===scope.subject));
    return clone(matching.find(policy=>policy.subject===scope.subject)||matching.find(policy=>policy.subject==='*')||null);
  }
  function calculate(schema,scores) {
    if(!schema||scores.length!==schema.components.length||scores.some(value=>value===null||value===''))return {total:null,outcome:null};
    if(schema.mode==='descriptive')return {total:null,outcome:'اكتمل تقييم المهارات'};
    return {total:Number((scores.reduce((sum,value,i)=>sum+Number(value)/schema.components[i].max*schema.components[i].weight,0)/100*schema.totalMaximum).toFixed(2)),outcome:null};
  }
  function legacy() {
    return {id:'legacy-20-20-20-40',version:1,name:'توزيع السجل السابق المحفوظ',program:'national',mode:'numeric',totalMaximum:100,components:['التقويم الأول','التقويم الثاني','المشاركة','الاختبار النهائي'].map((label,i)=>({id:'component-'+i,label,max:[20,20,20,40][i],weight:[20,20,20,40][i]})),levels:[],source:'نسخة السجل المحلية السابقة؛ لا تمثل تحققًا من تعليمات السنة الحالية.'};
  }
  const catalog=Object.freeze({stages:Object.freeze(stages.map(Object.freeze)),grades:Object.freeze(grades.map(Object.freeze)),programs:Object.freeze(programs.map(Object.freeze))});
  return Object.freeze({list,save,resolve,calculate,legacy,catalog});
})();
