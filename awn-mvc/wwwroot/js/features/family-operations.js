/* Parent-only views share a selected child and keep each action inside its own boundary. */
window.AwnFamilyPortal = (() => {
  const esc=value=>AwnUtils.escapeHtml(String(value??'')).replace(/"/g,'&quot;').replace(/'/g,'&#39;');
  const unwrap=result=>{if(!result.success)throw new Error(result.message);return result.data;};
  const money=value=>`<bdi class="family-money" dir="ltr">${new Intl.NumberFormat('ar-JO-u-nu-latn',{minimumFractionDigits:3,maximumFractionDigits:3}).format(value/1000)} <span>د.أ</span></bdi>`;
  const methods={efawateercom:'eFAWATEERcom',cliq:'CliQ',card:'بطاقة بنكية'};
  const directions={both:'الذهاب والعودة',morning:'رحلة الذهاب',afternoon:'رحلة العودة'};
  let dialog,checkout,focusBefore;
  const child=()=>AwnFamilyDirectory.current();
  const action=(name,text,id='',primary=false)=>`<button type="button" data-family-action="${name}" data-id="${esc(id)}" class="${primary?'assignment-primary':''}">${text}</button>`;
  const status=()=>'<p class="assignment-status" data-family-status role="status" aria-live="polite" tabindex="-1"></p>';
  function announce(page,text,error=false){const node=document.querySelector(`[data-family-page="${page}"] [data-family-status]`);if(node){node.textContent=text;node.dataset.error=String(error);node.focus();}}
  function headline(title,text){return `<div class="assignment-toolbar"><div><h2>${title}</h2><p class="assignment-muted">${text}</p></div>${action('refresh','تحديث')}</div>${status()}`;}
  function fees(){
    const data=unwrap(FamilyOperations.fees(child().id));
    return headline('الرسوم والأقساط',`${esc(data.child.name)} · السنة <bdi dir="ltr">${esc(data.year)}</bdi>`)+`<p class="assignment-notice family-demo-note"><span aria-hidden="true">ⓘ</span><span>بيانات توضيحية فقط. الدفع محاكاة محلية ولا يخصم أموالًا أو يرسل بيانات إلى بنك.</span></p>
      <div class="family-stats" aria-label="ملخص الرسوم"><div class="family-stat-balance"><span>المتبقي</span><strong>${money(data.balance)}</strong></div><div><span>المسدد في العرض</span><strong>${money(data.paid)}</strong></div><div><span>إجمالي الرسوم بعد الخصم</span><strong>${money(data.total)}</strong></div></div>
      <section class="assignment-card family-section"><div class="family-section-heading"><div><h3>تفاصيل الرسوم</h3><p>توزيع الرسوم المسجل لهذا الابن في العرض.</p></div></div><dl class="family-breakdown"><div><dt>الرسوم الدراسية</dt><dd>${money(data.tuition)}</dd></div><div><dt>خصم الإخوة (${data.discountPercent}%)</dt><dd class="family-discount">− ${money(data.discount)}</dd></div><div><dt>التسجيل</dt><dd>${money(data.registration)}</dd></div><div><dt>النقل</dt><dd>${money(data.transport)}</dd></div><div class="family-breakdown-total"><dt>الإجمالي المستحق</dt><dd>${money(data.total)}</dd></div></dl><small>في بيانات العرض يُطبق خصم 10% على الرسوم الدراسية للأبناء بعد الابن الأول، ولا يشمل التسجيل أو النقل.</small></section>
      <section class="assignment-card family-section"><div class="family-section-heading"><div><h3>الأقساط المستحقة</h3><p>راجع تاريخ الاستحقاق والمبلغ المتبقي لكل قسط.</p></div><span class="assignment-badge">${data.installments.filter(item=>item.balance===0).length} من ${data.installments.length} مسدد</span></div><div class="gradebook-table-wrap"><table class="gradebook-table family-installments"><caption>أقساط ${esc(data.child.name)}</caption><thead><tr><th>القسط</th><th>الاستحقاق</th><th>قيمة القسط</th><th>المتبقي</th><th>الحالة</th><th>الإجراء</th></tr></thead><tbody>${data.installments.map(item=>`<tr><th scope="row">${esc(item.title)}</th><td><bdi dir="ltr">${esc(item.dueDate)}</bdi></td><td>${money(item.amount)}</td><td class="family-installment-balance">${money(item.balance)}</td><td><span class="assignment-badge family-payment-state" data-state="${item.status}">${{paid:'مسدد في العرض',overdue:'متأخر',pending:'قادم'}[item.status]}</span></td><td>${item.balance?`<span class="family-table-action">${action('pay','محاكاة الدفع',item.id,true)}</span>`:'<span class="family-paid-label">تم السداد</span>'}</td></tr>`).join('')}</tbody></table></div></section>
      <section class="assignment-card family-section"><div class="family-section-heading"><div><h3>الإيصالات التجريبية</h3><p>الإيصالات المسجلة محليًا لهذا الحساب.</p></div><span class="assignment-badge">${data.payments.length} إيصال</span></div>${data.payments.length?data.payments.map(payment=>`<div class="family-record"><div><strong>${esc(payment.installmentTitle)}</strong><p>${money(payment.amount)} · <bdi dir="ltr">${esc(new Date(payment.createdAt).toLocaleString('ar-JO-u-nu-latn',{timeZone:'Asia/Amman'}))}</bdi></p></div>${action('receipt','عرض الإيصال وQR',payment.id)}</div>`).join(''):'<p class="family-empty-state">لا توجد إيصالات بعد.</p>'}
      <form data-family-form="verify" class="assignment-form-grid"><label>التحقق من رقم إيصال محلي<input name="receiptId" required maxlength="100" autocomplete="off"></label><div class="assignment-actions"><button type="submit">عرض سجل الإيصال</button></div></form></section>`;
  }
  function transport(){
    const data=unwrap(FamilyOperations.transport(child().id));
    return headline('النقل المدرسي',esc(data.child.name)+' · '+data.date)+`<p class="assignment-notice">عرض توضيحي لمسار الحافلة، وليس تتبع GPS حيًا. إشعار عدم الركوب يُحفظ محليًا ولا يُرسل إلى السائق أو المرافقة.</p>
      <div class="family-stats"><div><span>الحافلة</span><strong>${data.bus}</strong></div><div><span>حالة الرحلة</span><strong>مجدولة — نموذج عرض</strong></div><div><span>الصعود والنزول</span><strong>لا سجلات متصلة</strong></div></div>
      <section class="assignment-card"><h3>مخطط الرحلة التوضيحي</h3><svg class="family-route" viewBox="0 0 640 120" role="img" aria-label="مسار توضيحي من انطلاق الحافلة إلى نقطة الصعود ثم المدرسة"><path d="M70 60H570" fill="none" stroke="#cbd5e1" stroke-width="7" stroke-dasharray="12 8"/>${[570,320,70].map((x,i)=>`<circle cx="${x}" cy="60" r="23" fill="${data.checkpoints[i].status==='skipped'?'#64748b':'#8a1538'}"/><text x="${x}" y="66" text-anchor="middle" fill="white" font-size="20">${i+1}</text>`).join('')}</svg>${[['الذهاب',data.checkpoints],['العودة',data.returnCheckpoints]].map(([label,points])=>`<h4>رحلة ${label}</h4><ol class="family-checkpoints">${points.map((point,i)=>`<li><strong>${i+1}. ${esc(point.label)}</strong><span>${point.status==='skipped'?'تجاوز النقطة في نموذج اليوم':'مجدولة في نموذج العرض'}</span></li>`).join('')}</ol>`).join('')}</section>
      <div class="assignment-form-grid"><section class="assignment-card"><h3>السائق</h3><p>${data.driver}</p><small>رقم التواصل غير مهيأ في العرض.</small></section><section class="assignment-card"><h3>مرافقة الحافلة</h3><p>${data.chaperone}</p><small>رقم التواصل غير مهيأ في العرض.</small></section></div>
      <section class="assignment-card"><h3>لن يركب اليوم</h3>${data.notice?`<div class="assignment-feedback"><strong>إشعار محفوظ محليًا ليوم ${data.date}</strong><p>${directions[data.notice.direction]}</p><p>${esc(data.notice.reason)}</p></div>${action('cancel-ride','إلغاء إشعار اليوم',data.notice.id)}`:`<form data-family-form="ride" class="assignment-editor"><label>الرحلة<select name="direction"><option value="both">الذهاب والعودة</option><option value="morning">الذهاب فقط</option><option value="afternoon">العودة فقط</option></select></label><label>ملاحظة اختيارية<textarea name="reason" rows="3" maxlength="300"></textarea></label><label class="family-check"><input type="checkbox" name="confirmed" required>أؤكد حفظ إشعار عدم الركوب لهذا الطالب اليوم في العرض المحلي</label><button class="assignment-primary" type="submit">حفظ إشعار اليوم</button></form>`}</section>`;
  }
  function futureDate(offset=1){const date=new Date(AwnUtils.today('Asia/Amman')+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+offset);return date.toISOString().slice(0,10);}
  function nextWorkingDay(){for(let i=1;i<=7;i++){const date=futureDate(i),day=new Date(date+'T12:00:00Z').getUTCDay();if(day!==5&&day!==6)return date;}}
  function appointments(){
    const data=unwrap(FamilyOperations.appointments(child().id));
    return headline('مواعيد المعلمين والإدارة',esc(data.child.name))+`<p class="assignment-notice">الحجز هنا محلي للتجربة؛ لا يرسل طلبًا للمدرسة ولا ينشئ رابط اجتماع. ساعات الاستقبال التوضيحية: الأحد إلى الخميس، من 09:00 إلى 13:00 بتوقيت عمّان.</p>
      <form class="assignment-editor" data-family-form="appointment"><h3>حجز موعد</h3><div class="assignment-form-grid"><label>المعلم أو الجهة<select name="teacherId" data-family-slot-field>${data.teachers.map(teacher=>`<option value="${teacher.id}">${esc(teacher.name)} · ${esc(teacher.subject)}</option>`).join('')}</select></label><label>التاريخ<input name="date" type="date" required min="${AwnUtils.today('Asia/Amman')}" max="${futureDate(30)}" value="${nextWorkingDay()}" data-family-slot-field></label><label>الوقت المتاح<select name="time" required data-family-slots></select></label><label>نوع اللقاء<select name="format"><option value="in-person">حضوري</option><option value="virtual">عن بُعد</option></select></label><label class="assignment-wide">موضوع اللقاء<textarea name="topic" rows="3" required minlength="3" maxlength="500"></textarea></label></div><p class="assignment-muted" data-family-slot-note></p><label class="family-check"><input type="checkbox" name="confirmed" required>أوافق على حفظ هذا الحجز التجريبي محليًا</label><button type="submit" class="assignment-primary">حفظ الحجز المحلي</button></form>
      <section class="assignment-card"><h3>سجل المواعيد (${data.bookings.length})</h3>${data.bookings.length?data.bookings.slice().reverse().map(booking=>`<article class="family-record"><div><h3>${esc(booking.teacherName)}</h3><p>${booking.date} · ${booking.time} · ${booking.format==='virtual'?'عن بُعد':'حضوري'}</p><p>${esc(booking.topic)}</p><small>${booking.status==='cancelled'?'ملغى':booking.format==='virtual'?'حجز محلي؛ لم يُنشأ رابط اجتماع.':'حجز محلي · '+esc(booking.venue)}</small></div>${booking.canCancel?action('cancel-booking','إلغاء الموعد',booking.id):'<span class="assignment-badge">'+(booking.status==='cancelled'?'ملغى':'انتهى موعده')+'</span>'}</article>`).join(''):'<p class="assignment-muted">لم تحجز مواعيد لهذا الطالب بعد.</p>'}</section>`;
  }
  function overview(onlyChildren=false){
    const own=AwnFamilyDirectory.children();
    const selected=child()?.id;
    return headline(onlyChildren?'الأبناء المسجلون':'متابعة الأسرة',onlyChildren?'اختر ابنًا لمتابعة خدماته، أو استخدم المبدّل أعلى الصفحة.':'اختر الابن من المبدّل أعلى الصفحة لمتابعة خدماته.')+`<div class="family-children">${own.map(entry=>{const active=entry.id===selected;return `<article class="assignment-card family-child-card ${active?'is-selected':''}" ${active?'aria-current="true"':''}><div class="family-child-heading"><div><h3>${esc(entry.name)}</h3><p>${esc(entry.className)}</p></div><span class="family-child-state" ${active?'aria-current="true"':''}>${active?'الابن المحدد':'مسجل في الأسرة'}</span></div><button type="button" data-family-action="select-child" data-id="${esc(entry.id)}" class="family-child-select" ${active?'disabled aria-pressed="true"':'aria-pressed="false"'}>${active?'محدد للمتابعة':'متابعة هذا الابن'}</button><div class="family-child-links" aria-label="خدمات ${esc(entry.name)}">${action('child-fees','الرسوم والأقساط',entry.id)}${action('child-transport','النقل المدرسي',entry.id)}${action('child-appointments','مواعيد المعلمين',entry.id)}</div></article>`;}).join('')}</div>${onlyChildren?'':`<section class="assignment-card"><h3>إشعارات الابن المختار</h3><div id="parent-notifications-container"></div></section>`}`;
  }
  function updateSlots(form){
    const result=FamilyOperations.slots(child().id,form.elements.teacherId.value,form.elements.date.value),slots=result.success?result.data:[];
    form.querySelector('[data-family-slots]').innerHTML=slots.length?'<option value="">اختر الوقت</option>'+slots.map(time=>`<option value="${time}">${time}</option>`).join(''):'<option value="">لا توجد أوقات متاحة لهذا اليوم</option>';
    form.querySelector('[data-family-slot-note]').textContent=slots.length?'اللقاء 30 دقيقة. لا يمكن حجز موعدين متزامنين للأسرة أو للمعلم.':'اختر يوم عمل قادمًا خلال 30 يومًا، أو غيّر المعلم.';
  }
  function render(){
    const switcher=document.getElementById('parent-family-switcher');if(!switcher)return;
    const roots=[...document.querySelectorAll('[data-family-page]')];
    if(!AwnDemo.enabled()){switcher.innerHTML='';roots.forEach(root=>root.innerHTML='<p class="assignment-notice">خدمات الأسرة غير متاحة حتى تفعيل الخدمة. لا تُحفظ عمليات محلية في وضع الربط.</p>');return;}
    const own=AwnFamilyDirectory.children();
    switcher.innerHTML=own.length?`<div class="assignment-toolbar"><label>متابعة الابن / الابنة<select data-family-child>${own.map(entry=>`<option value="${entry.id}" ${entry.id===child()?.id?'selected':''}>${esc(entry.name)} · ${esc(entry.className)}</option>`).join('')}</select></label><small>يتغير عرض الرسوم والنقل والمواعيد والنتائج والحضور مع الابن المختار.</small></div>`:'<p class="assignment-notice">لا يوجد أبناء مرتبطون بهذا الحساب.</p>';
    for(const root of roots){try{root.innerHTML=!own.length?'<p class="assignment-notice">لا توجد بيانات لأبناء هذا الحساب.</p>':({fees,transport,appointments,overview:()=>overview(),children:()=>overview(true)})[root.dataset.familyPage]();}catch(error){root.innerHTML=`<p role="alert">${esc(error.message)}</p>${action('refresh','إعادة المحاولة')}`;}}
    document.querySelectorAll('[data-family-form="appointment"]').forEach(updateSlots);
    if(own.length&&typeof renderParentNotifications==='function')Promise.resolve(renderParentNotifications()).catch(()=>{});
  }
  function ensureDialog(){
    if(dialog)return;dialog=document.createElement('dialog');dialog.className='family-dialog assignment-workspace';dialog.setAttribute('aria-labelledby','family-dialog-title');dialog.addEventListener('click',click);dialog.addEventListener('submit',submit);dialog.addEventListener('cancel',()=>checkout=null);dialog.addEventListener('close',()=>{checkout=null;document.body.classList.remove('family-print');});document.body.append(dialog);
  }
  function show(content,title){ensureDialog();focusBefore=document.activeElement;dialog.innerHTML=`<div class="assignment-toolbar"><h2 id="family-dialog-title">${title}</h2>${action('close','إغلاق')}</div>${content}<p class="assignment-status" data-family-dialog-status role="status" tabindex="-1"></p>`;if(!dialog.open){if(dialog.showModal)dialog.showModal();else dialog.setAttribute('open','');}}
  function close(){if(!dialog)return;if(dialog.close)dialog.close();else dialog.removeAttribute('open');checkout=null;document.body.classList.remove('family-print');if(focusBefore?.isConnected)focusBefore.focus();}
  function showReceipt(receipt){
    if(child()?.id!==receipt.childId)AwnFamilyDirectory.select(receipt.childId);
    const url=new URL('parent-dashboard.html',location.href);url.searchParams.set('receipt',receipt.id);url.hash='view-fees';
    let qr='';if(typeof qrcode==='function'){const code=qrcode(0,'M');code.addData(url.href);code.make();qr=code.createSvgTag(3,12);}
    show(`<section class="family-receipt"><strong class="family-demo-stamp">إيصال عرض تجريبي — ليس إيصالًا رسميًا</strong><h3>عون · سجل محاكاة الدفع</h3><dl class="family-breakdown"><div><dt>الطالب</dt><dd>${esc(receipt.childName)}</dd></div><div><dt>القسط</dt><dd>${esc(receipt.installmentTitle)}</dd></div><div><dt>المبلغ</dt><dd>${money(receipt.amount)}</dd></div><div><dt>الوسيلة التجريبية</dt><dd>${methods[receipt.method]}</dd></div><div><dt>السنة</dt><dd>${receipt.year}</dd></div><div><dt>وقت التسجيل</dt><dd>${esc(new Date(receipt.createdAt).toLocaleString('ar-JO-u-nu-latn',{timeZone:'Asia/Amman'}))}</dd></div></dl><p class="family-receipt-id" dir="ltr">${esc(receipt.id)}</p><div class="family-qr" role="img" aria-label="رمز QR للوصول إلى سجل الإيصال المحلي">${qr}</div><p>الرمز يفتح السجل المحلي للأسرة بعد تسجيل الدخول؛ لا يمثل توقيعًا رسميًا أو تحصيلًا بنكيًا.</p><a href="${esc(url.href)}">فتح سجل الإيصال</a></section><div class="assignment-actions">${action('print','طباعة نسخة تجريبية')}</div>`,'الإيصال المحلي');
  }
  function showCheckout(installmentId){
    const data=unwrap(FamilyOperations.fees(child().id)),item=data.installments.find(item=>item.id===installmentId);
    if(!item||!item.balance)throw new Error('القسط غير متاح للدفع. حدّث الكشف.');
    checkout={childId:child().id,installmentId,revision:data.revision,requestId:globalThis.crypto?.randomUUID?.()||'payment-'+Date.now()+'-'+Math.random().toString(36).slice(2)};
    show(`<form data-family-form="payment" class="assignment-editor"><p>${esc(data.child.name)} · ${item.title}</p><strong>${money(item.balance)}</strong><label>وسيلة المحاكاة<select name="method">${Object.entries(methods).map(([id,label])=>`<option value="${id}">${label}</option>`).join('')}</select></label><p class="assignment-notice">لن تُخصم أموال. لا تدخل رقم بطاقة أو بيانات حساب؛ هذه محاكاة لإظهار حالات الدفع والإيصال فقط.</p><label class="family-check"><input name="confirmed" type="checkbox" required>أوافق على تسجيل دفعة تجريبية محلية</label><button class="assignment-primary" type="submit">تأكيد محاكاة الدفع</button></form>`,'محاكاة دفع قسط');
  }
  function click(event){
    event.stopPropagation();const target=event.target.closest('[data-family-action]');if(!target)return;event.preventDefault();
    const name=target.dataset.familyAction,page=target.closest('[data-family-page]')?.dataset.familyPage || 'fees';
    try{
      if(name==='close')return close();if(name==='refresh')return render();
      if(name==='pay')return showCheckout(target.dataset.id);
      if(name==='receipt')return showReceipt(unwrap(FamilyOperations.receipt(target.dataset.id)));
      if(name==='print'){document.body.classList.add('family-print');window.print();return;}
      if(name==='select-child'){AwnFamilyDirectory.select(target.dataset.id);announce('children','تم اختيار الابن؛ ستتغير بيانات الخدمات المرتبطة به.');return;}
      if(name.startsWith('child-')){AwnFamilyDirectory.select(target.dataset.id);navigateTo('view-'+name.slice(6));return;}
      if(name==='cancel-ride'){unwrap(FamilyOperations.cancelRide(target.dataset.id));render();announce('transport','أُلغي إشعار عدم الركوب المحلي.');}
      if(name==='cancel-booking'){unwrap(FamilyOperations.cancelBooking(target.dataset.id));render();announce('appointments','أُلغي الموعد المحلي وأُتيح الوقت للحجز مجددًا.');}
    }catch(error){announce(page,error.message,true);}
  }
  function submit(event){
    event.preventDefault();event.stopPropagation();const form=event.target;if(!form.matches('[data-family-form]')||form.dataset.busy)return;
    const fields=Object.fromEntries(new FormData(form)),kind=form.dataset.familyForm,page=kind==='payment'||kind==='verify'?'fees':kind==='ride'?'transport':'appointments';form.dataset.busy='true';
    try{
      if(['payment','ride','appointment'].includes(kind)&&fields.confirmed!=='on')throw new Error('أكد العملية قبل الحفظ.');
      if(kind==='payment'){if(!checkout)throw new Error('أعد فتح القسط للمحاولة.');const receipt=unwrap(FamilyOperations.pay(checkout.childId,checkout.installmentId,fields.method,checkout.revision,checkout.requestId));render();showReceipt(receipt);announce('fees','سُجلت الدفعة التجريبية محليًا دون تحصيل أموال.');}
      if(kind==='verify')showReceipt(unwrap(FamilyOperations.receipt(fields.receiptId.trim())));
      if(kind==='ride'){unwrap(FamilyOperations.noRide(child().id,fields.direction,fields.reason));render();announce('transport','حُفظ إشعار اليوم محليًا. لم يُرسل إشعار خارجي للسائق أو المرافقة.');}
      if(kind==='appointment'){unwrap(FamilyOperations.book(child().id,fields));render();announce('appointments','حُفظ الحجز محليًا. لم يُرسل طلب خارجي للمدرسة.');}
    }catch(error){const node=dialog?.open?dialog.querySelector('[data-family-dialog-status]'):null;if(node){node.textContent=error.message;node.dataset.error='true';node.focus();}else announce(page,error.message,true);}
    finally{delete form.dataset.busy;}
  }
  function mount(){
    const switcher=document.getElementById('parent-family-switcher');if(!switcher||switcher.dataset.bound)return;switcher.dataset.bound='true';
    switcher.addEventListener('change',event=>{event.stopPropagation();if(event.target.matches('[data-family-child]')){try{AwnFamilyDirectory.select(event.target.value);}catch(error){switcher.textContent=error.message;}}});
    for(const root of document.querySelectorAll('[data-family-page]')){root.addEventListener('click',click);root.addEventListener('submit',submit);root.addEventListener('change',event=>{event.stopPropagation();if(event.target.matches('[data-family-slot-field]'))updateSlots(event.target.form);});}
    window.addEventListener('awn:family-child',()=>{close();render();});
    window.addEventListener('afterprint',()=>document.body.classList.remove('family-print'));
    window.addEventListener('storage',event=>{if(['awn_family_operations_v1','awn_family_child_'+AwnSession.current()?.username].includes(event.key)) {close();render();}});
    render();const receiptId=new URLSearchParams(location.search).get('receipt');if(receiptId){try{showReceipt(unwrap(FamilyOperations.receipt(receiptId)));}catch(error){announce('fees',error.message,true);}}
  }
  document.addEventListener('DOMContentLoaded',async()=>{await AwnSession.ready;if(AwnSession.current()?.role==='parent')mount();});
  return Object.freeze({render,mount});
})();
