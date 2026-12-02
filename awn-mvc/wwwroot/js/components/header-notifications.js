(() => {
  let dispose;
  const esc=v=>AwnUtils.escapeHtml(String(v??"")).replace(/"/g,"&quot;").replace(/'/g,"&#39;");
  const icon=n=>`<span class="material-symbols-outlined" aria-hidden="true">${n}</span>`;
  function mount(header) {
    dispose?.();
    if(!document.querySelector('[data-header-notification-css]')){const css=document.createElement('link');css.rel='stylesheet';css.href='/assets/css/header-notifications.css?v=2';css.dataset.headerNotificationCss='';document.head.append(css);}
    const root=document.createElement('div');root.className='awn-notifications';
    root.innerHTML=`<button type="button" class="ahn-bell" aria-label="الإشعارات" aria-expanded="false" aria-controls="awn-header-inbox">${icon('notifications')}<span class="ahn-count" hidden></span></button><section id="awn-header-inbox" class="ahn-panel" role="dialog" aria-modal="false" aria-labelledby="ahn-title" tabindex="-1" hidden><header><div><h2 id="ahn-title">الإشعارات</h2><p data-ahn-summary></p></div><button type="button" data-ahn-close aria-label="إغلاق الإشعارات">${icon('close')}</button></header><div class="ahn-toolbar"><button type="button" data-ahn-filter aria-pressed="false">غير المقروء فقط</button><button type="button" data-ahn-read-all>تحديد الكل كمقروء</button><button type="button" data-ahn-refresh aria-label="تحديث الإشعارات">${icon('refresh')}</button></div><div class="ahn-status" role="status" aria-live="polite"></div><div class="ahn-list"></div><nav class="ahn-pagination" aria-label="صفحات الإشعارات"><button type="button" data-ahn-prev aria-label="الإشعارات السابقة">السابق</button><span data-ahn-page role="status" aria-live="polite"></span><button type="button" data-ahn-next aria-label="الإشعارات التالية">التالي</button></nav></section>`;
    header.querySelector('.awn-header__profile')?.before(root);
    if(!root.isConnected)header.append(root);
    const bell=root.querySelector('.ahn-bell'),badge=root.querySelector('.ahn-count'),panel=root.querySelector('.ahn-panel'),list=root.querySelector('.ahn-list'),status=root.querySelector('.ahn-status');
    let rows=[],user=null,error='',loading=false,filter=false,sequence=0,destroyed=false,reading=new Set(),readingAll=false,page=0;
    const base=()=>`/api/integrations/${encodeURIComponent(user.schoolId)}/notifications`;
    function render(){
      const unread=rows.filter(r=>!r.readAt).length;
      badge.hidden=!error&&!unread;badge.textContent=error?'!':unread>99?'99+':String(unread);
      bell.setAttribute('aria-label',error?'الإشعارات · تعذر تحديث العدد':`الإشعارات${unread?` · ${unread} غير مقروء`:' · لا توجد إشعارات غير مقروءة'}`);
      root.querySelector('[data-ahn-summary]').textContent=user?.schoolId?`${unread} غير مقروء`:'إشعارات حسابك المدرسي';
      status.textContent=error||(!user?.schoolId?'تظهر إشعاراتك بعد اختيار حساب مرتبط بمدرسة.':loading&&!rows.length?'جارٍ تحميل الإشعارات…':'');status.setAttribute('role',error?'alert':'status');
      const filtered=filter?rows.filter(r=>!r.readAt):rows;
      const pages=Math.max(1,Math.ceil(filtered.length/5));page=Math.min(page,pages-1);
      const visible=filtered.slice(page*5,page*5+5);
      root.querySelector('.ahn-pagination').hidden=!filtered.length;
      root.querySelector('[data-ahn-page]').textContent=`${page+1} من ${pages}`;
      root.querySelector('[data-ahn-prev]').disabled=page===0;root.querySelector('[data-ahn-next]').disabled=page>=pages-1;
      list.innerHTML=visible.map(r=>{const d=new Date(/(?:Z|[+-]\d\d:\d\d)$/.test(r.createdAt)?r.createdAt:r.createdAt+'Z');const date=Number.isNaN(d.getTime())?'':new Intl.DateTimeFormat('ar-JO-u-nu-latn',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Amman'}).format(d);return `<article class="ahn-item ${r.readAt?'':'is-unread'}"><div class="ahn-item-heading"><h3>${esc(r.title)}</h3><span>${r.readAt?'مقروء':'جديد'}</span></div><details class="ahn-details"><summary><span>${esc(r.body)}</span><span class="ahn-details-label">تفاصيل الإشعار</span></summary><p>${esc(r.body)}</p></details><footer><time datetime="${esc(r.createdAt)}">${esc(date)}</time>${!r.readAt?`<button type="button" data-ahn-read="${esc(r.id)}" ${reading.has(r.id)?'disabled':''}>${reading.has(r.id)?'جارٍ الحفظ…':'تحديد كمقروء'}</button>`:''}</footer></article>`;}).join('')||(!loading&&!error&&user?.schoolId?`<div class="ahn-empty">${icon('notifications_none')}<strong>${filter?'لا توجد إشعارات غير مقروءة':'لا توجد إشعارات بعد'}</strong><p>ستظهر هنا تحديثات حسابك المدرسي.</p></div>`:'');
      root.querySelector('[data-ahn-refresh]').disabled=loading||readingAll;
      const all=root.querySelector('[data-ahn-read-all]');all.disabled=loading||readingAll||reading.size>0||!unread||!user?.schoolId;all.textContent=readingAll?'جارٍ تحديد الكل…':'تحديد الكل كمقروء';
    }
    async function refresh(){
      if(!user?.schoolId||window.AWN_CONFIG?.demoMode||destroyed||readingAll)return;
      const version=++sequence;loading=true;error='';render();
      try{const data=await AwnHttp.data(base());if(version!==sequence||destroyed)return;rows=data.records||[];error='';}
      catch(e){if(version!==sequence||destroyed)return;error='تعذر تحميل الإشعارات. اضغط زر التحديث لإعادة المحاولة.';}
      finally{if(version===sequence&&!destroyed){loading=false;render();}}
    }
    function close(restore=true){panel.hidden=true;bell.setAttribute('aria-expanded','false');if(restore)bell.focus();}
    bell.addEventListener('click',()=>{if(!panel.hidden){close();return;}panel.hidden=false;bell.setAttribute('aria-expanded','true');panel.focus();refresh();});
    root.addEventListener('click',async e=>{
      if(e.target.closest('[data-ahn-close]'))return close();
      if(e.target.closest('[data-ahn-prev]')||e.target.closest('[data-ahn-next]')){page+=e.target.closest('[data-ahn-next]')?1:-1;render();list.scrollTop=0;return;}
      if(e.target.closest('[data-ahn-refresh]'))return refresh();
      if(e.target.closest('[data-ahn-read-all]')){
        if(readingAll||loading||reading.size||!user?.schoolId)return;
        const account=`${user.id}:${user.schoolId}`;readingAll=true;++sequence;render();
        try{await AwnHttp.post(`${base()}/read-all`,{});if(account!==`${user?.id}:${user?.schoolId}`||destroyed)return;error='';window.dispatchEvent(new CustomEvent('awn:notifications-updated',{detail:{source:'header'}}));}
        catch(e){if(account===`${user?.id}:${user?.schoolId}`&&!destroyed)error='تعذر تحديد الإشعارات كمقروءة. أعد المحاولة.';}
        finally{if(account===`${user?.id}:${user?.schoolId}`&&!destroyed){readingAll=false,page=0;if(!error)await refresh();else render();root.querySelector('[data-ahn-filter]')?.focus();}}
        return;
      }
      const toggle=e.target.closest('[data-ahn-filter]');if(toggle){filter=!filter;page=0;toggle.setAttribute('aria-pressed',String(filter));render();return;}
      const b=e.target.closest('[data-ahn-read]');if(!b||readingAll||reading.has(b.dataset.ahnRead))return;
      const id=b.dataset.ahnRead,account=`${user?.id}:${user?.schoolId}`;reading.add(id);b.disabled=true;b.textContent='جارٍ الحفظ…';
      try{await AwnHttp.post(`${base()}/${encodeURIComponent(id)}/read`,{});if(account!==`${user?.id}:${user?.schoolId}`||destroyed)return;sequence++;loading=false;const row=rows.find(r=>r.id===id);if(row)row.readAt=new Date().toISOString();error='';window.dispatchEvent(new CustomEvent('awn:notifications-updated',{detail:{source:'header'}}));}
      catch(e){if(account===`${user?.id}:${user?.schoolId}`&&!destroyed)error='تعذر حفظ حالة الإشعار. أعد المحاولة.';}
      finally{reading.delete(id);if(!destroyed&&account===`${user?.id}:${user?.schoolId}`){render();root.querySelector('[data-ahn-filter]')?.focus();}}
    });
    const outside=e=>{if(!panel.hidden&&!root.contains(e.target))close(false);};
    const keyboard=e=>{if(e.key==='Escape'&&!panel.hidden){e.preventDefault();close();}};
    const session=()=>{sequence++;user=AwnSession.current();page=0;rows=[];error='';loading=false;readingAll=false;reading.clear();close(false);render();refresh();};
    const updated=e=>{if(e.detail?.source!=='header')refresh();};
    const visible=()=>{if(!document.hidden)refresh();};
    document.addEventListener('click',outside);document.addEventListener('keydown',keyboard);document.addEventListener('visibilitychange',visible);window.addEventListener('awn:session',session);window.addEventListener('awn:notifications-updated',updated);
    const interval=setInterval(()=>{if(!document.hidden)refresh();},60000);
    dispose=()=>{destroyed=true;sequence++;clearInterval(interval);root.remove();document.removeEventListener('click',outside);document.removeEventListener('keydown',keyboard);document.removeEventListener('visibilitychange',visible);window.removeEventListener('awn:session',session);window.removeEventListener('awn:notifications-updated',updated);};
    AwnSession.ready.then(()=>{if(!destroyed)session();});render();
  }
  window.AwnHeaderNotifications={mount};
})();
