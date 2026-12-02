/* Server authorization and exam timing are authoritative; no credentials or school records here. */
(() => {
  async function mount() {
    await window.AwnSession?.ready;
    const user = window.AwnSession?.current();
    if (!user || !['student', 'principal', 'supervisor', 'parent', 'teacher'].includes(user.role) || document.querySelector('.awn-ai')) return;

    const robot = `<svg class="awn-bot" viewBox="0 0 80 80" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <linearGradient id="awn-bot-wine" x1="16" y1="10" x2="64" y2="70" gradientUnits="userSpaceOnUse">
          <stop offset="0" stop-color="#9E2A5B"/>
          <stop offset="0.55" stop-color="#772347"/>
          <stop offset="1" stop-color="#4A1129"/>
        </linearGradient>
        <linearGradient id="awn-bot-gold" x1="20" y1="6" x2="60" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0" stop-color="#FFF0C9"/>
          <stop offset="0.45" stop-color="#E9B878"/>
          <stop offset="1" stop-color="#B78157"/>
        </linearGradient>
        <linearGradient id="awn-bot-pearl" x1="22" y1="14" x2="58" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0" stop-color="#FFFFFF"/>
          <stop offset="0.65" stop-color="#FFF7ED"/>
          <stop offset="1" stop-color="#F2DFEA"/>
        </linearGradient>
        <linearGradient id="awn-bot-visor" x1="24" y1="22" x2="56" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0" stop-color="#521632"/>
          <stop offset="1" stop-color="#270918"/>
        </linearGradient>
        <radialGradient id="awn-bot-glow" cx="50%" cy="46%" r="50%">
          <stop offset="0" stop-color="#E9B878" stop-opacity="0.48"/>
          <stop offset="0.65" stop-color="#9E2A5B" stop-opacity="0.18"/>
          <stop offset="1" stop-color="#772347" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <circle class="awn-bot-halo" cx="40" cy="40" r="36" fill="url(#awn-bot-glow)"/>
      <g class="awn-bot-orbit">
        <circle cx="40" cy="40" r="33" stroke="url(#awn-bot-gold)" stroke-width="1.2" stroke-dasharray="5 7" opacity="0.65"/>
        <circle cx="40" cy="7" r="2.6" fill="#FFF0C9"/>
        <circle cx="73" cy="40" r="2" fill="#E9B878"/>
        <circle cx="11" cy="56" r="1.8" fill="#E9B878" opacity="0.8"/>
      </g>
      <ellipse class="awn-bot-shadow" cx="40" cy="73" rx="17" ry="3.4" fill="#2A0B19" opacity="0.26"/>
      <g class="awn-bot-float">
        <path class="awn-bot-legs" d="M33 60v6.5M47 60v6.5" stroke="#EBCFE0" stroke-width="5" stroke-linecap="round"/>
        <path class="awn-bot-arm-left" d="M24 50c-5.5 0.5-8 4.2-9 8" stroke="#F7E5F0" stroke-width="5" stroke-linecap="round"/>
        <g class="awn-bot-wave">
          <path d="M56 50c6.2-1.2 8.8-5.4 10-10.5" stroke="#F7E5F0" stroke-width="5" stroke-linecap="round"/>
          <circle cx="66.5" cy="38.5" r="3" fill="url(#awn-bot-gold)"/>
        </g>
        <rect x="24" y="44" width="32" height="20" rx="10" fill="url(#awn-bot-pearl)" stroke="#E9B878" stroke-width="1.2"/>
        <path class="awn-bot-book" d="M31 50.5c3.5-1.3 6.2-0.3 9 2 2.8-2.3 5.5-3.3 9-2v8.2c-3.5-1.2-6.2-0.3-9 1.8-2.8-2.1-5.5-3-9-1.8v-8.2Z" fill="url(#awn-bot-wine)"/>
        <path d="M40 52.2v8.2" stroke="#FFF0C9" stroke-width="1.4" stroke-linecap="round"/>
        <circle class="awn-bot-core-gem" cx="40" cy="48.5" r="2.1" fill="url(#awn-bot-gold)"/>
        <g class="awn-bot-head">
          <path d="M40 16V9.5" stroke="url(#awn-bot-gold)" stroke-width="2.6" stroke-linecap="round"/>
          <path class="awn-bot-leaf" d="M40 11.5C36.5 9.5 34.5 6.5 36.5 4.5C38.5 3 40 6 40 8.5C40 6 41.5 3 43.5 4.5C45.5 6.5 43.5 9.5 40 11.5Z" fill="url(#awn-bot-gold)"/>
          <circle class="awn-bot-antenna" cx="40" cy="5.5" r="3.2" fill="#FFF3D1" stroke="#E9B878" stroke-width="1.2"/>
          <rect class="awn-bot-ear" x="14" y="27" width="6" height="12" rx="3" fill="url(#awn-bot-gold)"/>
          <rect class="awn-bot-ear" x="60" y="27" width="6" height="12" rx="3" fill="url(#awn-bot-gold)"/>
          <rect x="18" y="16" width="44" height="32" rx="15" fill="url(#awn-bot-pearl)" stroke="#E9B878" stroke-width="1.4"/>
          <rect x="22.5" y="21.5" width="35" height="21" rx="10" fill="url(#awn-bot-visor)" stroke="#9E2A5B" stroke-width="1"/>
          <path d="M26 24.5h12" stroke="#FFFFFF" stroke-width="1.4" stroke-linecap="round" opacity="0.28"/>
          <g class="awn-bot-gaze">
            <g class="awn-bot-eyes">
              <rect x="28.5" y="27.5" width="6" height="8" rx="3" fill="#FFF7E8"/>
              <circle cx="32.5" cy="30" r="1.4" fill="#E9B878"/>
              <rect x="45.5" y="27.5" width="6" height="8" rx="3" fill="#FFF7E8"/>
              <circle cx="49.5" cy="30" r="1.4" fill="#E9B878"/>
            </g>
            <circle class="awn-bot-cheek" cx="26.5" cy="37" r="2.2" fill="#E57399" opacity="0.65"/>
            <circle class="awn-bot-cheek" cx="53.5" cy="37" r="2.2" fill="#E57399" opacity="0.65"/>
            <path class="awn-bot-smile" d="M36 37.5q4 3.2 8 0" stroke="url(#awn-bot-gold)" stroke-width="1.8" stroke-linecap="round"/>
            <g class="awn-bot-think-wave">
              <circle cx="34" cy="32" r="1.8" fill="#FFF0C9"/>
              <circle cx="40" cy="32" r="1.8" fill="#E9B878"/>
              <circle cx="46" cy="32" r="1.8" fill="#FFF0C9"/>
            </g>
          </g>
        </g>
      </g>
      <path class="awn-bot-spark" d="m66 15 1.8-4.5 1.8 4.5 4.5 1.8-4.5 1.8-1.8 4.5-1.8-4.5-4.5-1.8 4.5-1.8Z" fill="#FFF0C9"/>
      <path class="awn-bot-spark awn-bot-spark-b" d="m12 18 1.2-3.2 1.2 3.2 3.2 1.2-3.2 1.2-1.2 3.2-1.2-3.2-3.2-1.2 3.2-1.2Z" fill="#E9B878"/>
    </svg>`;

    const roleMeta = {
      student: {
        badge: 'رفيق التعلّم الذكي',
        tagline: 'نفهم الدروس معًا خطوة بخطوة',
        welcome: 'أهلًا بك! أنا «عون»، رفيقك الذكي في منصة عون. اسألني لتبسيط أي فكرة أو تنظيم خطة مذاكرتك.',
        prompts: [
          'اشرح لي فكرة صعبة بخطوات بسيطة وأمثلة',
          'ساعدني أضع خطة مذاكرة ذكية لهذا الأسبوع',
          'اختبر فهمي بأسئلة تدريجية مع تلميحات'
        ]
      },
      principal: {
        badge: 'مستشار القيادة التربوية',
        tagline: 'تخطيط مدرسي ومتابعة تربوية منظمة',
        welcome: 'مرحبًا بك سيادة المدير. أنا «عون»، مساعدك الذكي في التخطيط التربوي وتنظيم المتابعة المدرسية.',
        prompts: [
          'ساعدني أنظم خطة متابعة المعلمين هذا الشهر',
          'اقترح مبادرة عملية لتحسين الانضباط والحضور',
          'صغ لي رسالة تربوية محفزة للهيئة التدريسية'
        ]
      },
      supervisor: {
        badge: 'معين الإشراف التربوي',
        tagline: 'تغذية راجعة بنّاءة وتطوير مهني',
        welcome: 'أهلًا بك في مساحة الإشراف التربوي. أنا «عون»، كيف أساعدك في بناء معايير الملاحظة والتغذية الراجعة اليوم؟',
        prompts: [
          'كيف أقدم تغذية راجعة بنّاءة ومحفزة للمعلم؟',
          'ساعدني أبني معايير دقيقة لملاحظة حصة صفية',
          'اقترح خطة دعم مهني لمعلم جديد في القسم'
        ]
      },
      teacher: {
        badge: 'مساعد التدريس والتحضير',
        tagline: 'تحضير الدروس والأنشطة والتقويم التربوي',
        welcome: 'أهلًا بك أستاذنا الكريم! أنا «عون»، مساعدك الذكي في تحضير الدروس، تصميم الأنشطة الصفية، وبناء أدوات التقويم.',
        prompts: [
          'ساعدني في صياغة نتاجات تعليمية وأنشطة لدرس جديد',
          'اقترح استراتيجية تدريس تفاعلية تراعي الفروق الفردية',
          'صمم لي أسئلة تقويم تكويني وغلق ختامي للحصة'
        ]
      },
      parent: {
        badge: 'شريك الأسرة التربوي',
        tagline: 'متابعة هادئة ودعم تعلّم الأبناء',
        welcome: 'أهلًا بك ولي الأمر الكريم. أنا «عون»، رفيقك لدعم تعلّم أبنائك وبناء روتين دراسي محفز في المنزل.',
        prompts: [
          'كيف أساعد ابني يفهم الدرس بدل الحفظ الآلي؟',
          'اقترح روتينًا مريحًا للمذاكرة وتنظيم الوقت في البيت',
          'كيف أحفز ابني قبل الاختبارات دون توتر؟'
        ]
      }
    }[user.role];

    const prompts = roleMeta.prompts;
    const root = document.createElement('div');
    root.className = 'awn-ai';
    root.dataset.role = user.role;
    root.innerHTML = `<button type="button" class="awn-ai-launcher" hidden aria-label="المساعد الذكي عونك" title="عون · المساعد الذكي" aria-controls="awn-ai-panel" aria-expanded="false"><span class="awn-ai-launcher-glow" aria-hidden="true"></span><span class="awn-ai-robot">${robot}</span><span class="awn-ai-launcher-copy"><span class="awn-ai-launcher-head"><strong>عون</strong><em class="awn-ai-live-pill">عونك الذكي</em></span><small>${roleMeta.badge}</small><span class="awn-ai-cta" aria-hidden="true">تحدّث مع عون الآن ←</span></span></button><section class="awn-ai-panel" id="awn-ai-panel" role="dialog" aria-labelledby="awn-ai-title" hidden><header class="awn-ai-header"><span class="awn-ai-robot">${robot}</span><div class="awn-ai-header-copy"><div class="awn-ai-title-row"><h2 id="awn-ai-title">عونك</h2><span class="awn-ai-role-chip">${roleMeta.badge}</span></div><p>${roleMeta.tagline}</p></div><button type="button" data-ai-close aria-label="إغلاق عونك">×</button></header><div class="awn-ai-body"><div class="awn-ai-welcome">${robot}<div class="awn-ai-welcome-copy"><strong>أهلًا، أنا عون · رفيقك الذكي في منصة عون</strong><p>${roleMeta.welcome}</p></div></div><div class="awn-ai-prompts"></div><div class="awn-ai-messages" aria-live="polite" aria-relevant="additions"></div></div><footer class="awn-ai-composer"><form data-ignore-dirty><label class="awn-sr-only" for="awn-ai-question">سؤالك لعونك</label><textarea id="awn-ai-question" rows="2" maxlength="2000" required placeholder="اسأل عون عن أي فكرة أو خطة تربوية…"></textarea><button type="submit" class="awn-ai-send" aria-label="إرسال السؤال"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m20 4-7 16-3-7-7-3 17-6ZM10 13 20 4"/></svg></button></form><p class="awn-ai-status" role="status"></p><div class="awn-ai-footer"><small>المحادثة متصلة عبر خدمة الذكاء الاصطناعي (Gemini API).<br>تجنّب مشاركة البيانات الشخصية.</small><button type="button" data-ai-clear>محادثة جديدة</button></div></footer></section>`;
    document.body.append(root);

    const trigger = root.querySelector('.awn-ai-launcher'),
      panel = root.querySelector('.awn-ai-panel'),
      input = root.querySelector('textarea'),
      form = root.querySelector('form'),
      send = root.querySelector('[type="submit"]'),
      clear = root.querySelector('[data-ai-clear]'),
      status = root.querySelector('.awn-ai-status'),
      messages = root.querySelector('.awn-ai-messages'),
      suggestions = root.querySelector('.awn-ai-prompts');

    let history = [],
      busy = false,
      controller = null,
      allowed = false,
      configured = false,
      nextTimer = null,
      blockedLocally = false,
      checkSequence = 0;

    function resetGaze() {
      root.style.setProperty('--eye-x', '0px');
      root.style.setProperty('--eye-y', '0px');
      root.style.setProperty('--head-x', '0px');
      root.style.setProperty('--head-y', '0px');
      root.style.setProperty('--head-rot', '0deg');
    }

    window.addEventListener('pointermove', e => {
      if (trigger.hidden) return;
      const targetEl = !panel.hidden ? panel.querySelector('.awn-ai-header .awn-ai-robot') : trigger.querySelector('.awn-ai-robot');
      if (!targetEl || typeof targetEl.getBoundingClientRect !== 'function') return;
      const rect = targetEl.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;
      const dist = Math.hypot(dx, dy) || 1;
      const factor = Math.min(dist / 220, 1);
      const nx = (dx / dist) * factor;
      const ny = (dy / dist) * factor;
      root.style.setProperty('--eye-x', `${(nx * 3.2).toFixed(2)}px`);
      root.style.setProperty('--eye-y', `${(ny * 2.4).toFixed(2)}px`);
      root.style.setProperty('--head-x', `${(nx * 1.6).toFixed(2)}px`);
      root.style.setProperty('--head-y', `${(ny * 1.2).toFixed(2)}px`);
      root.style.setProperty('--head-rot', `${(nx * 4.5).toFixed(2)}deg`);
    }, { passive: true });

    window.addEventListener('pointerleave', resetGaze, { passive: true });

    function close(focus = true) {
      panel.hidden = true;
      root.classList.remove('is-open');
      trigger.setAttribute('aria-expanded', 'false');
      if (focus && !trigger.hidden) trigger.focus();
    }
    function note(text, error = false) {
      status.textContent = text;
      status.dataset.error = String(error);
    }
    function block() {
      allowed = false;
      trigger.hidden = true;
      close(false);
      controller?.abort();
      history = [];
      messages.replaceChildren();
      input.value = '';
    }
    function examForm() {
      return user.role === 'student' && [...document.querySelectorAll('[data-as-form="answers"]')].some(f => !f.closest('[hidden]'));
    }
    async function check() {
      const seq = ++checkSequence;
      try {
        const s = await AwnHttp.data('/api/smart-assistant/status');
        if (seq !== checkSequence) return false;
        configured = s.configured;
        allowed = s.allowed && !examForm();
        trigger.hidden = !allowed;
        if (!allowed) {
          block();
          return false;
        }
        send.disabled = busy || !configured;
        input.disabled = !configured;
        note(configured ? 'اسألني عن الفهم والتعلّم والتخطيط.' : 'عونك ينتظر تفعيل مفتاح Gemini API من إعدادات الخادم.');
        clearTimeout(nextTimer);
        if (s.nextExamAt) {
          const delay = Date.parse(s.nextExamAt) - Date.parse(s.serverNow);
          if (delay > 0 && delay < 2147483000) nextTimer = setTimeout(() => { block(); check(); }, delay);
        }
        return true;
      } catch {
        if (seq === checkSequence) block();
        return false;
      }
    }
    function bubble(speaker, text) {
      const el = document.createElement('div');
      el.className = 'awn-ai-bubble';
      el.dataset.speaker = speaker;
      const label = document.createElement('small');
      label.textContent = speaker === 'user' ? 'أنت' : 'عونك';
      el.append(label, document.createTextNode(text));
      messages.append(el);
      root.querySelector('.awn-ai-body').scrollTop = 1e9;
    }
    for (const text of prompts) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      b.addEventListener('click', () => {
        input.value = text;
        input.focus();
      });
      suggestions.append(b);
    }
    trigger.addEventListener('click', async () => {
      if (!panel.hidden) {
        close();
        return;
      }
      if (await check()) {
        panel.hidden = false;
        root.classList.add('is-open');
        trigger.setAttribute('aria-expanded', 'true');
        (configured ? input : root.querySelector('[data-ai-close]')).focus();
      }
    });
    root.querySelector('[data-ai-close]').addEventListener('click', () => close());
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !panel.hidden) {
        e.preventDefault();
        close();
      }
    });
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      }
    });
    clear.addEventListener('click', () => {
      controller?.abort();
      history = [];
      messages.replaceChildren();
      input.value = '';
      suggestions.hidden = false;
      note(configured ? 'ماذا تحب أن نفهم معًا؟' : 'عونك ينتظر تفعيل مفتاح Gemini API من إعدادات الخادم.');
      input.focus();
    });
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const text = input.value.trim();
      if (busy || !text || !await check() || !configured) return;
      busy = true;
      root.classList.add('is-thinking');
      send.disabled = true;
      clear.disabled = true;
      controller = new AbortController();
      bubble('user', text);
      input.value = '';
      suggestions.hidden = true;
      note('عونك يفكر في سؤالك…');
      try {
        const result = await AwnHttp.data('/api/smart-assistant/messages', {
          method: 'POST',
          body: { message: text, history: history.slice(-10) },
          signal: controller.signal,
          timeoutMs: 60000
        });
        if (!allowed || examForm()) return;
        bubble('assistant', result.answer);
        history.push({ role: 'user', text }, { role: 'assistant', text: result.answer.slice(0, 4000) });
        history = history.slice(-6);
        note('تابع بسؤال آخر أو أخبرني بما لم يتضح.');
      } catch (error) {
        if (error.name !== 'AbortError') {
          if (error.status === 403) block();
          else {
            input.value = text;
            note(error.status === 429 ? 'خذ لحظة ثم أعد المحاولة؛ وصلت للحد المؤقت للأسئلة.' : error.message, true);
          }
        }
      } finally {
        busy = false;
        root.classList.remove('is-thinking');
        send.disabled = !configured;
        clear.disabled = false;
        controller = null;
      }
    });
    new MutationObserver(() => {
      const active = examForm();
      if (active) {
        blockedLocally = true;
        block();
      } else if (blockedLocally) {
        blockedLocally = false;
        check();
      }
    }).observe(document.querySelector('main') || document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['hidden']
    });
    window.addEventListener('hashchange', () => {
      if (examForm()) block();
      else check();
    });
    window.addEventListener('awn:unauthorized', block);
    window.addEventListener('awn:session', () => {
      if (window.AwnSession?.current()?.id !== user.id) {
        block();
        root.remove();
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) check();
    });
    if (user.role === 'student') setInterval(() => {
      if (!document.hidden) check();
    }, 15000);
    await check();
  }
  mount();
})();
