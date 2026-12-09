interface ScrollTargetState {
  container: HTMLElement;
  surface: HTMLElement;
  mode: string;
  rx: number;
  ry: number;
  ty: number;
  sc: number;
  targetRx: number;
  targetRy: number;
  targetTy: number;
  targetSc: number;
}

interface TiltState {
  el: HTMLElement;
  maxDeg: number;
  rx: number;
  ry: number;
  gx: number;
  gy: number;
  go: number;
  targetRx: number;
  targetRy: number;
  targetGx: number;
  targetGy: number;
  targetGo: number;
}

interface MarqueeTrack {
  el: HTMLElement;
  direction: number;
  speed: number;
  offset: number;
  halfWidth: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function initScrollStage(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }

  const popNodes = Array.from(document.querySelectorAll<HTMLElement>('[data-pop], [data-reveal]'));
  const progressEl = document.getElementById('rm-scroll-progress');
  const cinemaEl = document.getElementById('cinema');
  const cinemaStageEl = document.getElementById('rm-cinema-stage');
  const phaseButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-cinema-step]'),
  );

  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const coarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const isStackedCinema = () => window.innerWidth <= 820;
  const isCompactViewport = () => window.innerWidth <= 860;

  const revealInViewport = () => {
    const vh = window.innerHeight || 900;
    for (const node of popNodes) {
      if (node.classList.contains('is-revealed')) continue;
      const rect = node.getBoundingClientRect();
      if (rect.top <= vh * 0.94 && rect.bottom >= 0) {
        node.classList.add('is-revealed');
      }
    }
  };

  if (reducedMotion || typeof IntersectionObserver === 'undefined') {
    popNodes.forEach((n) => n.classList.add('is-revealed'));
    if (cinemaStageEl) {
      cinemaStageEl.dataset['phase'] = '3';
      cinemaStageEl.style.setProperty('--hl-sweep', '1');
      cinemaStageEl.style.setProperty('--split-open', '1');
    }
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-revealed');
          observer.unobserve(entry.target);
        }
      }
    },
    { threshold: 0.1, rootMargin: '0px 0px -5% 0px' },
  );

  for (const node of popNodes) {
    observer.observe(node);
  }
  revealInViewport();

  const marquees: MarqueeTrack[] = [];
  document.querySelectorAll<HTMLElement>('[data-marquee]').forEach((track) => {
    const dir = track.dataset['marqueeDir'] === 'right' ? 1 : -1;
    const speed = Number(track.dataset['marqueeSpeed']) || 42;
    const halfWidth = Math.max(400, track.scrollWidth / 2);
    marquees.push({
      el: track,
      direction: dir,
      speed,
      offset: dir > 0 ? -halfWidth * 0.5 : 0,
      halfWidth,
    });
  });

  const measureMarquees = () => {
    for (const m of marquees) {
      m.halfWidth = Math.max(400, m.el.scrollWidth / 2);
    }
  };

  const scrollTargets: ScrollTargetState[] = [];
  document.querySelectorAll<HTMLElement>('[data-scroll-3d]').forEach((container) => {
    const mode = container.dataset['scroll3d'] ?? 'right';
    const surface = container.querySelector<HTMLElement>('[data-scroll-surface]') ?? container;
    scrollTargets.push({
      container,
      surface,
      mode,
      rx: 0,
      ry: 0,
      ty: 0,
      sc: 1,
      targetRx: 0,
      targetRy: 0,
      targetTy: 0,
      targetSc: 1,
    });
  });

  const tiltStates: TiltState[] = [];
  if (!coarsePointer) {
    document.querySelectorAll<HTMLElement>('[data-tilt]').forEach((el) => {
      const strength = el.dataset['tilt'] === 'gentle' ? 2.2 : 8.0;
      const state: TiltState = {
        el,
        maxDeg: strength,
        rx: 0,
        ry: 0,
        gx: 50,
        gy: 50,
        go: 0,
        targetRx: 0,
        targetRy: 0,
        targetGx: 50,
        targetGy: 50,
        targetGo: 0,
      };
      tiltStates.push(state);

      el.addEventListener(
        'pointermove',
        (e: PointerEvent) => {
          const rect = el.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;
          const nx = clamp((e.clientX - rect.left) / rect.width, 0, 1);
          const ny = clamp((e.clientY - rect.top) / rect.height, 0, 1);
          state.targetRy = (nx - 0.5) * 2 * state.maxDeg;
          state.targetRx = (0.5 - ny) * 2 * state.maxDeg;
          state.targetGx = nx * 100;
          state.targetGy = ny * 100;
          state.targetGo = el.dataset['tilt'] === 'gentle' ? 0.35 : 0.85;
        },
        { passive: true },
      );

      el.addEventListener(
        'pointerleave',
        () => {
          state.targetRx = 0;
          state.targetRy = 0;
          state.targetGo = 0;
        },
        { passive: true },
      );
    });
  }

  phaseButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!cinemaEl) return;
      const step = Number(btn.dataset['cinemaStep']) || 1;
      if (isStackedCinema()) {
        phaseButtons.forEach((b) => {
          const active = b === btn;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', String(active));
        });
        const selectors = [
          '.rm-cstage__pdf',
          '.rm-cpop-define',
          '.rm-cstage__board',
          '.rm-cstage__orbit',
        ];
        const targetSelector = selectors[Math.max(0, Math.min(3, step - 1))] ?? '.rm-cstage__pdf';
        const targetEl = cinemaEl.querySelector<HTMLElement>(targetSelector);
        targetEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      const targets = [0.1, 0.38, 0.68, 0.94];
      const frac = targets[Math.max(0, Math.min(3, step - 1))] ?? 0.1;
      const top = cinemaEl.getBoundingClientRect().top + window.scrollY;
      const span = Math.max(1, cinemaEl.offsetHeight - window.innerHeight);
      window.scrollTo({ top: top + span * frac, behavior: 'smooth' });
    });
  });

  let lastScrollY = window.scrollY;
  let scrollVelocity = 0;
  let cinemaTarget = 0;
  let cinemaCurrent = 0;
  let lastPhase = '1';

  const sampleCinema = () => {
    if (!cinemaEl) return;
    const rect = cinemaEl.getBoundingClientRect();
    const total = Math.max(1, cinemaEl.offsetHeight - window.innerHeight);
    cinemaTarget = clamp(-rect.top / total, 0, 1);
  };

  const updateScrollTargets = (snap = false) => {
    const vh = Math.max(1, window.innerHeight);
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - vh);
    if (progressEl) {
      const ratio = clamp(window.scrollY / maxScroll, 0, 1);
      progressEl.style.transform = `scaleX(${ratio.toFixed(4)})`;
    }

    sampleCinema();
    if (snap) {
      cinemaCurrent = cinemaTarget;
    }

    for (const item of scrollTargets) {
      if (isCompactViewport() || coarsePointer) {
        item.targetRx = 0;
        item.targetRy = 0;
        item.targetTy = 0;
        item.targetSc = 1;
        item.rx = 0;
        item.ry = 0;
        item.ty = 0;
        item.sc = 1;
        continue;
      }
      const rect = item.container.getBoundingClientRect();
      const center = rect.top + rect.height * 0.5;
      const p = clamp((vh * 0.5 - center) / (vh * 0.85), -1.15, 1.15);

      if (item.mode === 'desk') {
        const entry = clamp(-p, -0.5, 1);
        item.targetRx = clamp(entry * 5.2, -2.2, 6.2);
        item.targetRy = 0;
        item.targetTy = p * -14;
        item.targetSc = 1 - clamp(Math.abs(p) * 0.018, 0, 0.028);
      } else if (item.mode === 'left') {
        item.targetRx = -p * 7.5;
        item.targetRy = clamp(p * -6.5 + 3.5, -8, 8);
        item.targetTy = p * -22;
        item.targetSc = 1 - clamp(Math.abs(p) * 0.045, 0, 0.06);
      } else if (item.mode === 'right') {
        item.targetRx = -p * 7.5;
        item.targetRy = clamp(p * 6.5 - 3.5, -8, 8);
        item.targetTy = p * -22;
        item.targetSc = 1 - clamp(Math.abs(p) * 0.045, 0, 0.06);
      } else {
        item.targetRx = -p * 4.5;
        item.targetRy = 0;
        item.targetTy = p * -18;
        item.targetSc = 1 - clamp(Math.abs(p) * 0.025, 0, 0.04);
      }

      if (snap) {
        item.rx = item.targetRx;
        item.ry = item.targetRy;
        item.ty = item.targetTy;
        item.sc = item.targetSc;
      }
    }
  };

  let rafId: number | null = null;
  let running = true;
  let prevTime = performance.now();

  const applyCinemaStage = (p: number) => {
    if (!cinemaStageEl) return;
    if (isStackedCinema()) {
      cinemaStageEl.style.setProperty('--hl-sweep', '1');
      cinemaStageEl.style.setProperty('--stage-rx', '0deg');
      cinemaStageEl.style.setProperty('--stage-ry', '0deg');
      return;
    }
    const phase =
      p < 0.27 ? '1' : p < 0.55 ? '2' : p < 0.82 ? '3' : '4';

    if (phase !== lastPhase) {
      lastPhase = phase;
      cinemaStageEl.dataset['phase'] = phase;
      phaseButtons.forEach((btn) => {
        const active = btn.dataset['cinemaStep'] === phase;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
    }

    const hlSweep = clamp((p - 0.04) / 0.22, 0.12, 1);
    const splitOpen = clamp((p - 0.52) / 0.2, 0, 1);
    const exportFan = clamp((p - 0.8) / 0.18, 0, 1);
    const cursorX = clamp(18 + p * 230, 18, 84);
    const cursorY = 36 + Math.sin(p * Math.PI * 3) * 14;
    const stageRy = (p - 0.5) * 10;
    const stageRx = Math.sin(p * Math.PI) * -4.5 + 2.5;

    cinemaStageEl.style.setProperty('--cinema-p', p.toFixed(4));
    cinemaStageEl.style.setProperty('--hl-sweep', hlSweep.toFixed(4));
    cinemaStageEl.style.setProperty('--split-open', splitOpen.toFixed(4));
    cinemaStageEl.style.setProperty('--export-fan', exportFan.toFixed(4));
    cinemaStageEl.style.setProperty('--actor-x', `${cursorX.toFixed(1)}%`);
    cinemaStageEl.style.setProperty('--actor-y', `${cursorY.toFixed(1)}%`);
    cinemaStageEl.style.setProperty('--stage-rx', `${stageRx.toFixed(2)}deg`);
    cinemaStageEl.style.setProperty('--stage-ry', `${stageRy.toFixed(2)}deg`);
  };

  const render = (now: number) => {
    rafId = null;
    if (!running || document.hidden) return;

    const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
    prevTime = now;

    updateScrollTargets(false);
    scrollVelocity *= 0.9;
    const velBoost = clamp(Math.abs(scrollVelocity) * 2.4, 0, 260);

    for (const m of marquees) {
      const signedDelta = m.direction * (m.speed + velBoost) * dt;
      m.offset += signedDelta;
      if (m.direction < 0 && m.offset <= -m.halfWidth) {
        m.offset += m.halfWidth;
      } else if (m.direction > 0 && m.offset >= 0) {
        m.offset -= m.halfWidth;
      }
      m.el.style.transform = `translate3d(${m.offset.toFixed(2)}px, 0, 0)`;
    }

    cinemaCurrent += (cinemaTarget - cinemaCurrent) * 0.14;
    applyCinemaStage(cinemaCurrent);

    for (const item of scrollTargets) {
      if (isCompactViewport() || coarsePointer) {
        item.surface.style.setProperty('--scroll-rx', '0deg');
        item.surface.style.setProperty('--scroll-ry', '0deg');
        item.surface.style.setProperty('--scroll-ty', '0px');
        item.surface.style.setProperty('--scroll-sc', '1');
        continue;
      }
      item.rx += (item.targetRx - item.rx) * 0.16;
      item.ry += (item.targetRy - item.ry) * 0.16;
      item.ty += (item.targetTy - item.ty) * 0.16;
      item.sc += (item.targetSc - item.sc) * 0.16;

      item.surface.style.setProperty('--scroll-rx', `${item.rx.toFixed(3)}deg`);
      item.surface.style.setProperty('--scroll-ry', `${item.ry.toFixed(3)}deg`);
      item.surface.style.setProperty('--scroll-ty', `${item.ty.toFixed(2)}px`);
      item.surface.style.setProperty('--scroll-sc', item.sc.toFixed(4));
    }

    for (const st of tiltStates) {
      st.rx += (st.targetRx - st.rx) * 0.18;
      st.ry += (st.targetRy - st.ry) * 0.18;
      st.gx += (st.targetGx - st.gx) * 0.22;
      st.gy += (st.targetGy - st.gy) * 0.22;
      st.go += (st.targetGo - st.go) * 0.18;

      st.el.style.setProperty('--tilt-rx', `${st.rx.toFixed(3)}deg`);
      st.el.style.setProperty('--tilt-ry', `${st.ry.toFixed(3)}deg`);
      st.el.style.setProperty('--glare-x', `${st.gx.toFixed(1)}%`);
      st.el.style.setProperty('--glare-y', `${st.gy.toFixed(1)}%`);
      st.el.style.setProperty('--glare-o', st.go.toFixed(3));
    }

    rafId = window.requestAnimationFrame(render);
  };

  if (cinemaStageEl) {
    cinemaStageEl.dataset['phase'] = '1';
  }
  updateScrollTargets(true);
  applyCinemaStage(cinemaCurrent);
  rafId = window.requestAnimationFrame(render);

  window.addEventListener(
    'scroll',
    () => {
      const y = window.scrollY;
      scrollVelocity = clamp((y - lastScrollY) * 0.85 + scrollVelocity * 0.5, -180, 180);
      lastScrollY = y;
      revealInViewport();
    },
    { passive: true },
  );

  window.addEventListener(
    'resize',
    () => {
      measureMarquees();
      revealInViewport();
      updateScrollTargets(true);
    },
    { passive: true },
  );

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && rafId === null && running) {
      prevTime = performance.now();
      rafId = window.requestAnimationFrame(render);
    }
  });

  window.addEventListener(
    'pagehide',
    () => {
      running = false;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    },
    { once: true },
  );
}
