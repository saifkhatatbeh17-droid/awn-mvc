(() => {
 const esc=v=>AwnUtils.escapeHtml(String(v??''));
 const bell='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>';
 async function mount(host,{school}){
  const base=`/api/integrations/${encodeURIComponent(school)}/notifications`;let busy=false;
  async function load(){const data=await AwnHttp.data(base);const rows=(data.records||[]).filter(x=>x.title.startsWith('واجب جديد · '));host.innerHTML=`<section class="hw-notices"><header><span>${bell}</span><div><h2>واجبات أبنائي</h2><p>إشعارات الواجبات لجميع الأبناء، مع المادة وموعد التسليم بتوقيت المدرسة.</p></div><button type="button" data-hw-refresh>تحديث الإشعارات</button></header><p class="hw-notice-feedback" role="status" data-hw-feedback></p>${rows.length?rows.map(x=>`<article class="${x.readAt?'':'hw-unread'}"><div class="hw-notice-icon">${bell}</div><div><h3>${esc(x.title)}</h3><time>${new Date(x.createdAt).toLocaleDateString('ar-JO-u-nu-latn')}</time><p>${esc(x.body)}</p></div>${x.readAt?'<span class="hw-read-label">تم الاطلاع</span>':`<button type="button" data-hw-read="${esc(x.id)}">تم الاطلاع</button>`}</article>`).join(''):'<div class="hw-notices-empty">لا توجد إشعارات واجبات بعد. تصلك هنا عند إرسال معلم المادة واجبًا لأحد أبنائك.</div>'}<p class="hw-notices-hint">تفاصيل الواجب والمرفقات وتسليم الحل متاحة في حساب الطالب.</p></section>`;}
  host.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b||busy)return;busy=true;b.disabled=true;try{if(b.dataset.hwRead)await AwnHttp.data(`${base}/${b.dataset.hwRead}/read`,{method:'POST',body:{}});await load();}catch(err){const n=host.querySelector('[data-hw-feedback]');if(n)n.textContent=err.message;b.disabled=false;}finally{busy=false;}});
  try{await load();}catch(e){host.innerHTML=`<p role="alert">${esc(e.message)}</p><button type="button" data-hw-refresh>إعادة المحاولة</button>`;}
 }
 window.AwnHomeworkNotices={mount};
})();
