/* Presentation only. Reuse the existing controls, forms, and event handlers. */
(() => {
  const svg = (type) => {
    const paths = { add:'M12 5v14M5 12h14',search:'M21 21l-6-6M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0',edit:'m16 3 5 5-13 13H3v-5L16 3Z',refresh:'M20 7a9 9 0 1 0 1 8M20 2v6h-6',person:'M20 21v-3a5 5 0 0 0-5-5H9a5 5 0 0 0-5 5v3M16 6a4 4 0 1 1-8 0 4 4 0 0 1 8 0',close:'m6 6 12 12M6 18 18 6'};
    const ns='http://www.w3.org/2000/svg',node=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
    node.setAttribute('viewBox','0 0 24 24');node.setAttribute('fill','none');node.setAttribute('stroke','currentColor');node.setAttribute('stroke-width','1.7');node.setAttribute('stroke-linecap','round');node.setAttribute('stroke-linejoin','round');node.setAttribute('aria-hidden','true');path.setAttribute('d',paths[type]||paths.person);node.append(path);return node;
  };
  function fieldset(title,fields) {
    const group=document.createElement('fieldset'),legend=document.createElement('legend');
    group.className='record-form-group';legend.textContent=title;group.append(legend,...fields);return group;
  }
  function mount(host, options) {
    const {module,embedded,editing}=options;
    const list=host.querySelector('.school-admin-records');
    if(!list)return;
    host.classList.add('record-workspace');host.dataset.recordModule=module;
    if(embedded) {
      host.querySelector('.school-admin-boundary')?.setAttribute('hidden','');
      host.querySelector('[data-people-school],[data-enrollment-school],[data-links-school]')?.closest('.school-admin-form')?.setAttribute('hidden','');
      host.querySelector('nav.school-admin-groups')?.setAttribute('hidden','');
    }
    const message=host.querySelector('[data-people-message],[data-enrollment-message],[data-links-message]');
    message?.classList.add('record-message');
    const heading=list.querySelector(':scope > .school-admin-record-heading');heading?.classList.add('record-list-heading');
    const refresh=heading?.querySelector('button');if(refresh){refresh.prepend(svg('refresh'));refresh.classList.add('record-button','record-button--quiet');}
    const search=list.querySelector('form');search?.classList.add('record-search');
    if(search){const submit=search.querySelector('button[type="submit"]');submit?.prepend(svg('search'));submit?.classList.add('record-button','record-button--outline');const query=search.querySelector('input');if(query&&!query.placeholder)query.placeholder='اكتب الاسم أو الرقم…';}
    for(const input of list.querySelectorAll(':scope > label > input[type="checkbox"]'))input.parentElement.classList.add('record-archive-filter');
    for(const p of list.querySelectorAll(':scope > p'))p.classList.add('record-list-note');
    const articles=[...list.querySelectorAll(':scope > article')],cards=document.createElement('div');cards.className='record-cards';
    if(articles.length){articles[0].before(cards);cards.append(...articles);}
    for(const article of articles){
      const title=article.querySelector('.school-admin-record-heading > strong');if(title)title.prepend(svg('person'));
      const status=article.querySelector('.school-admin-record-heading > span');
      if(status){status.classList.add('record-state');status.dataset.state=/غير|انتهت|ملغ|مغلق|مؤرشف|منسحب|منقول|مكتمل/.test(status.textContent)?'neutral':'active';}
      for(const button of article.querySelectorAll('button')){button.classList.add('record-button','record-button--outline');button.prepend(svg('edit'));const name=title?.textContent?.trim();if(name)button.setAttribute('aria-label',button.textContent.trim()+' — '+name);}
      for(const dd of article.querySelectorAll('dd')){
        if(dd.textContent.trim()==='—'){dd.parentElement.remove();continue;}
        if(/^[\w.@+\-]+$/.test(dd.textContent))dd.dir='ltr';
      }
    }
    const paging=list.querySelector(':scope > .school-admin-actions:last-child');paging?.classList.add('record-pagination');
    const form=host.querySelector('[data-people-form],[data-enrollment-form],[data-links-form]');
    if(!form)return;
    const grid=document.createElement('div');grid.className='record-grid';list.before(grid);grid.append(list);
    const editor=document.createElement('aside');editor.className='record-editor';editor.hidden=!editing&&(module==='people'||articles.length>0);grid.append(editor);editor.append(form);
    const editorTitle=form.querySelector(':scope > h3'),header=document.createElement('header');header.className='record-editor-heading';
    const badge=document.createElement('span');badge.className='record-editor-icon';badge.append(svg(editing?'edit':'person'));header.append(badge);
    const titleBox=document.createElement('div');if(editorTitle){editorTitle.id='record-editor-title';titleBox.append(editorTitle);editor.setAttribute('aria-labelledby',editorTitle.id);}
    if(options.formHint){const subtitle=document.createElement('p');subtitle.textContent=options.formHint;titleBox.append(subtitle);}header.append(titleBox);form.prepend(header);
    if(module==='people') {
      const labels=[...form.querySelectorAll(':scope > label')],take=names=>labels.filter(label=>names.includes(label.querySelector('[name]')?.name));
      const identity=take(['givenName','middleName','familyName','preferredName']);if(identity.length)form.insertBefore(fieldset('البيانات الشخصية',identity),header.nextSibling);
      const work=take(['number','specialization','hireDate','terminationDate','status']);if(work.length)form.append(fieldset(options.kind==='employees'?'البيانات الوظيفية':'بيانات الملف',work));
      const optional=take(['dateOfBirth','email','phone']);if(optional.length){const details=document.createElement('details'),summary=document.createElement('summary');details.className='record-optional';details.open=editing&&optional.some(label=>label.querySelector('input').value);summary.textContent='بيانات إضافية · الميلاد والتواصل';details.append(summary,fieldset('بيانات إضافية',optional));form.append(details);}
      const account=form.querySelector(':scope > fieldset:not(.record-form-group)');if(account)header.after(account);
    }
    if(module==='enrollments') {
      const labels=[...form.querySelectorAll(':scope > label')];
      if(labels.length)form.append(fieldset('بيانات التسجيل',labels));
    }
    if(module==='links') {
      const labels=[...form.querySelectorAll(':scope > label')],rights=labels.filter(label=>label.querySelector('input[type="checkbox"]')),remaining=labels.filter(label=>!rights.includes(label));
      if(remaining.length)form.append(fieldset('بيانات العلاقة والفترة',remaining));
      if(rights.length)form.append(fieldset('صلاحيات المتابعة',rights));
    }
    for(const input of form.querySelectorAll('input[required],select[required],textarea[required]')) {
      const label=input.closest('label');if(!label)continue;label.classList.add('record-required');
      const marker=document.createElement('span');marker.className='record-required-marker';marker.textContent=' *';marker.setAttribute('aria-hidden','true');label.insertBefore(marker,input);
    }
    for(const label of form.querySelectorAll('label:has(> input[type="checkbox"])'))label.classList.add('record-right');
    const notes=[...form.querySelectorAll(':scope > p')];
    for(const p of notes)p.classList.add('record-form-note');
    const actions=form.querySelector(':scope > .school-admin-actions');
    if(actions){actions.classList.add('record-form-actions');form.append(...notes,actions);actions.querySelector('button[type="submit"]')?.classList.add('record-button','record-button--primary');}
    const showEditor=()=>{editor.hidden=false;grid.classList.add('has-editor');form.querySelector('input:not([type="hidden"]),select,textarea')?.focus({preventScroll:true});editor.scrollIntoView?.({block:'start',behavior:'auto'});};
    grid.classList.toggle('has-editor',!editor.hidden);
    if(!editing){
      const add=document.createElement('button');add.type='button';add.className='record-button record-button--primary';add.append(svg('add'),document.createTextNode(options.addLabel));add.onclick=showEditor;heading?.append(add);
      const close=document.createElement('button');close.type='button';close.className='record-button record-button--quiet record-editor-close';if(options.backLabel)close.textContent=options.backLabel;else{close.setAttribute('aria-label','طي نموذج الإضافة');close.append(svg('close'));}close.onclick=()=>{editor.hidden=true;grid.classList.remove('has-editor');add.focus();};header.append(close);
    } else if(options.backLabel){
      const back=document.createElement('button');back.type='button';back.className='record-button record-button--quiet record-editor-close';back.dataset.peopleCancel='';back.textContent=options.backLabel;header.append(back);
    }
  }
  window.AwnRecordLayout=Object.freeze({mount});
})();
