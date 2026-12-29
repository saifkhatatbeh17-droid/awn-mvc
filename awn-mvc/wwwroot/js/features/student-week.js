/* Student week: school days across, lesson times down. Dates come from the school clock, not the device. */
(() => {
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const clock=v=>String(v).slice(0,5);
 const utc=v=>new Date(v+'T12:00:00Z');
 const addDays=(v,n)=>{const d=utc(v);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
 const format=options=>{const f=new Intl.DateTimeFormat('ar-JO-u-ca-gregory-nu-latn',{timeZone:'UTC',...options});return v=>f.format(utc(v));};
 const dayName=format({weekday:'long'}),dayMonth=format({day:'numeric',month:'long'}),fullDate=format({day:'numeric',month:'long',year:'numeric'});
 const range=(a,b)=>(a.slice(0,7)===b.slice(0,7)?String(utc(a).getUTCDate()):a.slice(0,4)===b.slice(0,4)?dayMonth(a):fullDate(a))+' – '+fullDate(b);
 const sunday=v=>addDays(v,-utc(v).getUTCDay());
 // On the weekend the useful week is the one about to start.
 const currentWeek=today=>utc(today).getUTCDay()>4?addDays(sunday(today),7):sunday(today);
 const countLabel=n=>n===1?'حصة واحدة':n===2?'حصتان':n+' '+(n%100>=3&&n%100<=10?'حصص':'حصة');
 const only=values=>{const set=new Set(values);return set.size===1?[...set][0]:null;};
 let selected='';

 function markup(data){
  const {records,today,from}=data;
  const days=Array.from({length:7},(_,i)=>addDays(from,i)).filter((d,i)=>i<5||records.some(r=>r.date===d));
  if(!days.includes(selected))selected=days.includes(today)?today:days[0];
  const slotOf=r=>r.startTime+'|'+r.endTime;
  const slots=[...new Set(records.map(slotOf))].sort();
  const cells=new Map();
  for(const r of records){const key=r.date+'|'+slotOf(r);cells.set(key,[...(cells.get(key)||[]),r]);}
  // A class or room shared by the whole week is stated once above the table.
  const sharedClass=only(records.map(r=>r.className)),sharedRoom=only(records.map(r=>r.roomName||''));
  const facts=[sharedClass,sharedRoom,only(records.map(r=>r.termName)),records.length?countLabel(records.length)+' في الأسبوع':null].filter(Boolean);
  const mark=d=>`data-day="${d}" class="${[d===today&&'is-today',d===selected&&'is-selected'].filter(Boolean).join(' ')}"`;
  const lesson=r=>`<div class="sw-lesson${r.isCover?' sw-lesson--cover':''}"><strong>${esc(r.subjectName)}</strong><span>${esc(r.teacherName)}</span>${sharedRoom===null?`<span>${esc(r.roomName||'القاعة غير محددة')}</span>`:''}${sharedClass===null?`<span>${esc(r.className)}</span>`:''}${r.isCover?'<em>حصة إشغال</em>':''}</div>`;
  const current=currentWeek(today);
  const nav=(name,week,label)=>`<button type="button" data-student-nav="${name}" data-week="${week}">${label}</button>`;
  return `<header class="sw-heading"><div><h2 tabindex="-1"><span class="sw-week">${esc(range(days[0],days.at(-1)))}</span></h2>${facts.length?`<p class="sw-facts">${facts.map(f=>`<span>${esc(f)}</span>`).join('')}</p>`:''}</div>
    <div class="sw-controls"><div class="sw-nav" role="group" aria-label="التنقل بين الأسابيع">${nav('prev',addDays(from,-7),'السابق')}${from===current?'':nav('current',current,'هذا الأسبوع')}${nav('next',addDays(from,7),'التالي')}</div>
    <form data-schedule-filter><label>أسبوع تاريخ<input name="from" type="date" required value="${esc(from)}"></label><button type="submit">عرض</button></form></div></header>
   <div data-student-feedback role="status"></div>
   ${records.length?`<div class="sw-days" role="group" aria-label="اختر اليوم">${days.map(d=>`<button type="button" data-student-day="${d}" aria-pressed="${d===selected}"${d===today?' aria-current="date"':''}><span>${esc(dayName(d))}</span><small>${utc(d).getUTCDate()}</small></button>`).join('')}</div>
   <div class="sw-grid-wrap" tabindex="0" role="region" aria-label="جدول الحصص الأسبوعي"><table class="sw-grid"><caption>حصص الأسبوع حسب اليوم والوقت</caption><thead><tr><th scope="col" class="sw-time">الوقت</th>${days.map(d=>`<th scope="col" ${mark(d)}><strong>${esc(dayName(d))}</strong><small>${d===today?'اليوم · ':''}${esc(dayMonth(d))}</small></th>`).join('')}</tr></thead>
    <tbody>${slots.map(slot=>{const [start,end]=slot.split('|');return `<tr><th scope="row" class="sw-time"><bdi dir="ltr">${esc(clock(start))}</bdi><small><bdi dir="ltr">${esc(clock(end))}</bdi></small></th>${days.map(d=>`<td ${mark(d)}>${(cells.get(d+'|'+slot)||[]).map(lesson).join('')||'<span class="sw-vacant" aria-label="لا توجد حصة">—</span>'}</td>`).join('')}</tr>`;}).join('')}</tbody></table></div>
   <p class="sw-note">الأوقات بتوقيت المدرسة.</p>`:'<div class="sw-empty"><h3>لا توجد حصص في هذا الأسبوع</h3><p>قد يكون الأسبوع خارج الفصل الدراسي أو لم تنشر المدرسة جدوله بعد.</p></div>'}`;
 }

 const load=from=>AwnHttp.data('/api/timetable/calendar?days=7&offset=0&limit=200&from='+encodeURIComponent(from));

 async function render(host,requested){
  host.classList.add('student-week');host.setAttribute('aria-live','off');
  const shown=Boolean(host.querySelector('.sw-heading')),active=document.activeElement;
  const focus=shown&&host.contains(active)?active.dataset.studentNav?`[data-student-nav="${active.dataset.studentNav}"]`:active.name==='from'?'[name="from"]':'[data-schedule-filter] [type="submit"]':null;
  if(!shown)host.innerHTML='<p role="status">جارٍ تحميل الجدول…</p>';
  else {const feedback=host.querySelector('[data-student-feedback]');feedback.setAttribute('role','status');feedback.textContent='جارٍ تحميل الجدول…';}
  try{
   const now=new Date(),local=new Date(now-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
   const week=requested?sunday(requested):currentWeek(local);
   let data=await load(week);
   // The device date is only a first guess; the school date decides which week is current.
   if(!requested&&currentWeek(data.today)!==week)data=await load(currentWeek(data.today));
   host.innerHTML=markup(data);
   if(focus)(host.querySelector(focus)||host.querySelector('h2')).focus({preventScroll:true});
  }catch(error){
   const retry='<p></p><button type="button" data-schedule-retry>إعادة المحاولة</button>';
   let feedback=host.querySelector('[data-student-feedback]');
   if(!feedback){host.innerHTML='<div data-student-feedback></div>';feedback=host.firstElementChild;}
   feedback.setAttribute('role','alert');feedback.innerHTML=retry;
   feedback.querySelector('p').textContent=(shown?'تعذر تحديث الجدول، والمعروض هو الأسبوع السابق اختياره. ':'')+error.message;
  }
 }

 document.addEventListener('click',e=>{
  const button=e.target.closest('.student-week button');if(!button)return;
  const host=button.closest('.student-week');
  if(button.dataset.week){
   if(host.hasAttribute('aria-busy'))return;
   const form=host.querySelector('[data-schedule-filter]');form.elements.from.value=button.dataset.week;form.requestSubmit();
  }else if(button.dataset.studentDay){
   selected=button.dataset.studentDay;
   host.querySelectorAll('[data-student-day]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
   host.querySelectorAll('[data-day]').forEach(c=>c.classList.toggle('is-selected',c.dataset.day===selected));
  }
 });
 window.AwnStudentWeek=Object.freeze({render});
})();
