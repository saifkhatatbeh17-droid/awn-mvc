/* Local parent workflows. No real payments, GPS requests, or external notifications. */
window.FamilyOperations = (() => {
  const KEY='awn_family_operations_v1';
  const charges={student:{tuition:2200000,transport:240000,registration:50000},'student-3':{tuition:1800000,transport:220000,registration:50000},'student-2':{tuition:2100000,transport:240000,registration:50000}};
  const methods=['efawateercom','cliq','card'];
  const teachers=[{id:'teacher',name:'أ. رامي الحمد',subject:'اللغة العربية',venue:'غرفة اللقاءات 1'},{id:'math-teacher',name:'معلم الرياضيات — حساب عرض',subject:'الرياضيات',venue:'غرفة اللقاءات 2'},{id:'principal',name:'إدارة المدرسة',subject:'متابعة إدارية',venue:'مكتب الإدارة'}];
  const me=()=>AwnSession.current();
  const state=()=>AwnDemo.read(KEY,{revision:0,payments:[],notices:[],bookings:[]});
  function guard(){AwnDemo.assertEnabled();if(me()?.role!=='parent'||!me()?.username)throw new Error('هذه الخدمات متاحة لولي الأمر فقط.');}
  function own(id){guard();const child=AwnFamilyDirectory.children().find(child=>child.id===id);if(!child)throw new Error('الطالب غير مرتبط بحساب الأسرة.');return child;}
  function response(action){try{return AwnUtils.response(true,action());}catch(error){return AwnUtils.response(false,null,error.name==='QuotaExceededError'?'مساحة المتصفح ممتلئة؛ لم تُحفظ العملية.':error.message);}}
  function persist(current,patch){AwnDemo.write(KEY,{...current,...patch,revision:current.revision+1});}
  function id(prefix){return prefix+'-'+(globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2));}
  function dateTime(){const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Amman',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date());const p=Object.fromEntries(parts.map(part=>[part.type,part.value]));return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;}
  function ledger(childId,current=state()) {
    const child=own(childId),base=charges[childId];if(!base)throw new Error('لم تُهيأ رسوم لهذا الطالب.');
    const sibling=AwnFamilyDirectory.children().findIndex(entry=>entry.id===childId)>0;
    const discount=sibling?Math.round(base.tuition*0.10):0,total=base.tuition-discount+base.transport+base.registration;
    const first=Math.min(300000,total),part=Math.floor((total-first)/3);
    const amounts=[first,part,part,total-first-2*part];
    const titles=['دفعة التسجيل','منتصف الفصل الأول','بداية الفصل الثاني','نهاية الفصل الثاني'];
    const dates=['2026-08-25','2026-11-01','2027-02-01','2027-05-01'];
    const payments=current.payments.filter(payment=>payment.parentId===me().username&&payment.childId===childId);
    const installments=amounts.map((amount,index)=>{
      const installmentId='installment-'+(index+1),paid=payments.filter(payment=>payment.installmentId===installmentId).reduce((sum,payment)=>sum+payment.amount,0);
      return {id:installmentId,title:titles[index],dueDate:dates[index],amount,paid,balance:Math.max(0,amount-paid),status:paid>=amount?'paid':dates[index]<AwnUtils.today('Asia/Amman')?'overdue':'pending'};
    });
    return {child,year:'2026–2027',...base,discount,discountPercent:sibling?10:0,total,paid:payments.reduce((sum,payment)=>sum+payment.amount,0),balance:installments.reduce((sum,item)=>sum+item.balance,0),installments,payments,revision:current.revision};
  }
  function fees(childId){return response(()=>ledger(childId));}
  function pay(childId,installmentId,method,expectedRevision,requestId){
    return response(()=>{
      own(childId);if(!methods.includes(method)||typeof requestId!=='string'||requestId.length<8||requestId.length>100)throw new Error('بيانات محاكاة الدفع غير صالحة.');
      const current=state(),existing=current.payments.find(payment=>payment.requestId===requestId);
      if(existing){if(existing.parentId!==me().username||existing.childId!==childId||existing.installmentId!==installmentId||existing.method!==method)throw new Error('مرجع العملية غير صالح.');return existing;}
      if(expectedRevision!==current.revision)throw new Error('تغير كشف الأسرة. حدّث الصفحة قبل محاكاة الدفع.');
      const account=ledger(childId,current),installment=account.installments.find(item=>item.id===installmentId);
      if(!installment||installment.balance<=0)throw new Error('هذا القسط غير متاح للدفع أو سُدد مسبقًا.');
      const receipt={id:id('AWN-DEMO'),requestId,parentId:me().username,childId,childName:account.child.name,installmentId,installmentTitle:installment.title,year:account.year,amount:installment.balance,method,createdAt:new Date().toISOString(),kind:'demo'};
      persist(current,{payments:[...current.payments,receipt]});return receipt;
    });
  }
  function receipt(receiptId){return response(()=>{guard();const entry=state().payments.find(payment=>payment.id===receiptId&&payment.parentId===me().username);if(!entry)throw new Error('الإيصال غير موجود ضمن سجلات هذه الأسرة.');own(entry.childId);return entry;});}
  function transport(childId){
    return response(()=>{
      const child=own(childId),today=AwnUtils.today('Asia/Amman');
      const notice=state().notices.find(item=>item.childId===childId&&item.date===today&&item.status==='active'&&item.parentId===me().username)||null;
      return {child,date:today,mode:'sample',status:'scheduled',bus:'حافلة العرض 03',route:'المسار التجريبي — المدرسة',driver:'سائق الحافلة — بيانات عرض',chaperone:'مرافقة الحافلة — بيانات عرض',notice,
        checkpoints:[{label:'انطلاق الحافلة',status:'scheduled'},{label:'نقطة صعود '+child.name,status:notice&&['both','morning'].includes(notice.direction)?'skipped':'scheduled'},{label:'الوصول إلى المدرسة',status:'scheduled'}],
        returnCheckpoints:[{label:'المغادرة من المدرسة',status:'scheduled'},{label:'نقطة نزول '+child.name,status:notice&&['both','afternoon'].includes(notice.direction)?'skipped':'scheduled'},{label:'نهاية مسار العودة',status:'scheduled'}],pickup:null,dropoff:null};
    });
  }
  function noRide(childId,direction,reason){
    return response(()=>{
      own(childId);if(!['both','morning','afternoon'].includes(direction))throw new Error('اختر الرحلة المطلوبة.');
      reason=String(reason||'').trim();if(reason.length>300)throw new Error('الملاحظة يجب ألا تتجاوز 300 حرف.');
      const current=state(),date=AwnUtils.today('Asia/Amman');
      if(current.notices.some(item=>item.childId===childId&&item.date===date&&item.status==='active'))throw new Error('يوجد إشعار فعال لهذا الطالب اليوم. ألغِه أولًا لتغييره.');
      const notice={id:id('ride'),childId,parentId:me().username,date,direction,reason,status:'active',createdAt:new Date().toISOString()};
      persist(current,{notices:[...current.notices,notice]});return notice;
    });
  }
  function cancelRide(noticeId){return response(()=>{guard();const current=state(),notice=current.notices.find(item=>item.id===noticeId&&item.parentId===me().username);if(!notice)throw new Error('الإشعار غير موجود.');own(notice.childId);if(notice.status!=='active'||notice.date!==AwnUtils.today('Asia/Amman'))throw new Error('لم يعد هذا الإشعار قابلًا للإلغاء.');const updated={...notice,status:'cancelled',cancelledAt:new Date().toISOString()};persist(current,{notices:current.notices.map(item=>item.id===notice.id?updated:item)});return updated;});}
  function validateSlot(teacherId,date,time){
    if(!teachers.some(teacher=>teacher.id===teacherId)||!AwnUtils.validDate(date)||!['09:00','09:30','10:00','10:30','11:00','11:30','12:00','12:30'].includes(time))throw new Error('الموعد خارج ساعات الاستقبال المتاحة.');
    const day=new Date(date+'T12:00:00Z').getUTCDay();
    if(day===5||day===6||date+'T'+time<=dateTime())throw new Error('اختر موعدًا قادمًا من الأحد إلى الخميس.');
    const days=Math.round((new Date(date+'T12:00:00Z')-new Date(AwnUtils.today('Asia/Amman')+'T12:00:00Z'))/86400000);
    if(days>30)throw new Error('الحجز متاح خلال الثلاثين يومًا القادمة فقط.');
  }
  function appointments(childId){return response(()=>{const child=own(childId);return {child,teachers:teachers.map(teacher=>({...teacher})),bookings:state().bookings.filter(item=>item.parentId===me().username&&item.childId===childId).map(item=>({...item,canCancel:item.status==='booked'&&item.date+'T'+item.time>dateTime()}))};});}
  function slots(childId,teacherId,date){return response(()=>{own(childId);return ['09:00','09:30','10:00','10:30','11:00','11:30','12:00','12:30'].filter(time=>{try{validateSlot(teacherId,date,time);return !state().bookings.some(item=>item.status==='booked'&&item.date===date&&item.time===time&&(item.teacherId===teacherId||item.parentId===me().username));}catch{return false;}});});}
  function book(childId,input){return response(()=>{
    const child=own(childId);validateSlot(input.teacherId,input.date,input.time);
    const topic=String(input.topic||'').trim();if(topic.length<3||topic.length>500||!['in-person','virtual'].includes(input.format))throw new Error('حدد نوع اللقاء وموضوعه من 3 إلى 500 حرف.');
    const current=state();if(current.bookings.some(item=>item.status==='booked'&&item.date===input.date&&item.time===input.time&&(item.teacherId===input.teacherId||item.parentId===me().username)))throw new Error('حُجز هذا الوقت أو لديك لقاء متزامن. اختر وقتًا آخر.');
    const teacher=teachers.find(teacher=>teacher.id===input.teacherId);
    const booking={id:id('appointment'),parentId:me().username,childId,childName:child.name,teacherId:teacher.id,teacherName:teacher.name,date:input.date,time:input.time,format:input.format,topic,venue:teacher.venue,status:'booked',createdAt:new Date().toISOString()};
    persist(current,{bookings:[...current.bookings,booking]});return booking;
  });}
  function cancelBooking(bookingId){return response(()=>{guard();const current=state(),booking=current.bookings.find(item=>item.id===bookingId&&item.parentId===me().username);if(!booking)throw new Error('الحجز غير موجود.');own(booking.childId);if(booking.status!=='booked'||booking.date+'T'+booking.time<=dateTime())throw new Error('لا يمكن إلغاء هذا الموعد الآن.');const updated={...booking,status:'cancelled',cancelledAt:new Date().toISOString()};persist(current,{bookings:current.bookings.map(item=>item.id===booking.id?updated:item)});return updated;});}
  return Object.freeze({fees,pay,receipt,transport,noRide,cancelRide,appointments,slots,book,cancelBooking});
})();
