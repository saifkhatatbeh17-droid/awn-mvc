/* Decorative effects are isolated from account and school data. */
document.addEventListener('DOMContentLoaded', () => {
  const page = document.querySelector('.awn-story');
  if (!page) return;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
  const control = page.querySelector('.motion-control');
  let paused = reduced.matches;
  const applyMotion = () => {
    page.classList.toggle('motion-paused', paused);
    if (control) {
      control.hidden = false;
      control.setAttribute('aria-pressed', String(paused));
      control.textContent = paused ? 'تشغيل التأثيرات المتحركة' : 'إيقاف التأثيرات المتحركة';
    }
    if (paused) page.querySelectorAll('.is-pending').forEach(el => el.classList.remove('is-pending'));
  };
  control?.addEventListener('click', () => { paused = !paused; applyMotion(); });
  reduced.addEventListener('change', () => { paused = reduced.matches; applyMotion(); });
  applyMotion();

  const progress = document.createElement('div');
  progress.className = 'reading-progress';
  progress.setAttribute('aria-hidden', 'true');
  page.append(progress);
  let frame = 0;
  const updateProgress = () => {
    frame = 0;
    const available = document.documentElement.scrollHeight - window.innerHeight;
    progress.style.transform = `scaleX(${available > 0 ? Math.min(1, Math.max(0, window.scrollY / available)) : 0})`;
  };
  const scheduleProgress = () => { if (!frame) frame = requestAnimationFrame(updateProgress); };
  window.addEventListener('scroll', scheduleProgress, { passive: true });
  window.addEventListener('resize', scheduleProgress, { passive: true });
  updateProgress();

  if ('IntersectionObserver' in window && !paused) {
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        entry.target.classList.remove('is-pending');
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.08 });
    page.querySelectorAll('.story-heading,.story-body,.section-heading,.role-panel,.journey-track li,.identity-copy,.school-stationery,.ai-paper,.ai-copy,.principles-list article,.faq-list,.contact-copy,.demo-form').forEach(el => {
      el.classList.add('experience-reveal');
      if (el.getBoundingClientRect().top > window.innerHeight) {
        el.classList.add('is-pending');
        observer.observe(el);
      }
    });
    // Keyboard navigation must never land on invisible content.
    page.addEventListener('focusin', event => event.target.closest('.is-pending')?.classList.remove('is-pending'));
  }

  const map = page.querySelector('.connection-map');
  map?.addEventListener('pointermove', event => {
    if (paused || reduced.matches || !finePointer.matches) return;
    const bounds = map.getBoundingClientRect();
    map.style.setProperty('--tilt-x', `${-(event.clientY - bounds.top - bounds.height / 2) / bounds.height * 6}deg`);
    map.style.setProperty('--tilt-y', `${(event.clientX - bounds.left - bounds.width / 2) / bounds.width * 8}deg`);
  });
  map?.addEventListener('pointerleave', () => {
    map.style.removeProperty('--tilt-x');
    map.style.removeProperty('--tilt-y');
  });

  [['teacher', 'teacher'], ['school', 'principal'], ['family', 'parent']].forEach(([node, role]) => {
    const target = page.querySelector(`.connection-node--${node} > div`);
    if (!target) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'node-explore';
    button.textContent = 'استكشف هذه المساحة ←';
    button.addEventListener('click', () => {
      const tab = document.getElementById(`tab-${role}`);
      tab?.click();
      document.getElementById('roles')?.scrollIntoView({ behavior: paused || reduced.matches ? 'instant' : 'smooth', block: 'start' });
      tab?.focus({ preventScroll: true });
    });
    target.append(button);
  });
});
