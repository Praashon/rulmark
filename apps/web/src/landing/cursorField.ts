interface TrailNode {
  x: number;
  y: number;
  born: number;
}

interface Ripple {
  x: number;
  y: number;
  born: number;
  color: string;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  born: number;
  size: number;
  color: string;
}

export function initCursorField(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const coarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  if (reducedMotion || coarsePointer) {
    return;
  }

  const canvas = document.getElementById('rm-cursor-canvas');
  if (!(canvas instanceof HTMLCanvasElement)) {
    return;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return;
  }

  let width = window.innerWidth;
  let height = window.innerHeight;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  const resize = () => {
    width = window.innerWidth;
    height = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.max(1, Math.floor(height * dpr));
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();

  const pointer = {
    x: -999,
    y: -999,
    smoothX: -999,
    smoothY: -999,
    active: false,
    speed: 0,
  };
  const trail: TrailNode[] = [];
  const ripples: Ripple[] = [];
  const sparks: Spark[] = [];
  const sparkColors = ['212, 148, 30', '61, 138, 94', '41, 98, 217'];
  let rafId: number | null = null;
  let running = true;

  const scheduleFrame = () => {
    if (!running || rafId !== null || document.hidden) {
      return;
    }
    rafId = window.requestAnimationFrame(render);
  };

  const onPointerMove = (e: PointerEvent) => {
    const prevX = pointer.active ? pointer.x : e.clientX;
    const prevY = pointer.active ? pointer.y : e.clientY;
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    if (!pointer.active) {
      pointer.smoothX = e.clientX;
      pointer.smoothY = e.clientY;
      pointer.active = true;
    }
    const dx = e.clientX - prevX;
    const dy = e.clientY - prevY;
    const dist = Math.hypot(dx, dy);
    pointer.speed = Math.min(44, pointer.speed * 0.6 + dist * 0.4);

    const now = performance.now();
    const last = trail[trail.length - 1];
    if (!last || Math.hypot(e.clientX - last.x, e.clientY - last.y) > 4) {
      trail.push({ x: e.clientX, y: e.clientY, born: now });
      if (trail.length > 24) {
        trail.shift();
      }
    }

    if (dist > 14 && sparks.length < 28) {
      const col = sparkColors[sparks.length % sparkColors.length]!;
      sparks.push({
        x: e.clientX + (Math.random() - 0.5) * 10,
        y: e.clientY + (Math.random() - 0.5) * 10,
        vx: -dx * 0.04 + (Math.random() - 0.5) * 0.9,
        vy: -dy * 0.04 - 0.35 - Math.random() * 0.6,
        born: now,
        size: 1.5 + Math.random() * 2,
        color: col,
      });
    }
    scheduleFrame();
  };

  const onPointerLeave = () => {
    pointer.active = false;
    scheduleFrame();
  };

  const onPointerDown = (e: PointerEvent) => {
    const col = sparkColors[Math.round(e.clientX / 90) % sparkColors.length]!;
    ripples.push({
      x: e.clientX,
      y: e.clientY,
      born: performance.now(),
      color: col,
    });
    if (ripples.length > 6) {
      ripples.shift();
    }
    scheduleFrame();
  };

  const render = (now: number) => {
    rafId = null;
    if (!running || document.hidden) {
      return;
    }

    if (pointer.active) {
      pointer.smoothX += (pointer.x - pointer.smoothX) * 0.22;
      pointer.smoothY += (pointer.y - pointer.smoothY) * 0.22;
      pointer.speed *= 0.92;
    } else {
      pointer.speed *= 0.85;
    }

    ctx.clearRect(0, 0, width, height);

    const scrollOffsetY = window.scrollY || 0;
    const spacing = 36;
    const startY = -(scrollOffsetY % spacing);
    const radius = 156;
    const radiusSq = radius * radius;
    const activeGlow = pointer.active;

    for (let gx = spacing * 0.5; gx < width; gx += spacing) {
      for (let gy = startY; gy < height + spacing; gy += spacing) {
        let drawX = gx;
        let drawY = gy;
        let dotRadius = 1.05;
        let fill = 'rgba(23, 22, 19, 0.08)';

        if (activeGlow) {
          const dx = gx - pointer.smoothX;
          const dy = gy - pointer.smoothY;
          const distSq = dx * dx + dy * dy;
          if (distSq < radiusSq && distSq > 0.001) {
            const dist = Math.sqrt(distSq);
            const falloff = 1 - dist / radius;
            const eased = falloff * falloff;
            const push = eased * 11;
            drawX += (dx / dist) * push;
            drawY += (dy / dist) * push;
            dotRadius = 1.05 + eased * 1.65;
            const mixAlpha = 0.09 + eased * 0.42;
            const zone = (Math.floor(gx / spacing) + Math.floor((gy + scrollOffsetY) / spacing)) % 3;
            const rgb = zone === 0 ? '212, 148, 30' : zone === 1 ? '61, 138, 94' : '41, 98, 217';
            fill = `rgba(${rgb}, ${mixAlpha.toFixed(3)})`;
          }
        }

        ctx.beginPath();
        ctx.arc(drawX, drawY, dotRadius, 0, Math.PI * 2);
        ctx.fillStyle = fill;
        ctx.fill();
      }
    }

    if (pointer.active) {
      const halo = ctx.createRadialGradient(
        pointer.smoothX,
        pointer.smoothY,
        4,
        pointer.smoothX,
        pointer.smoothY,
        145,
      );
      halo.addColorStop(0, 'rgba(212, 148, 30, 0.08)');
      halo.addColorStop(0.55, 'rgba(61, 138, 94, 0.035)');
      halo.addColorStop(1, 'rgba(212, 148, 30, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(pointer.smoothX, pointer.smoothY, 145, 0, Math.PI * 2);
      ctx.fill();
    }

    while (trail.length > 0 && now - trail[0]!.born > 500) {
      trail.shift();
    }
    if (trail.length > 1) {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let i = 1; i < trail.length; i++) {
        const a = trail[i - 1]!;
        const b = trail[i]!;
        const life = 1 - (now - b.born) / 500;
        if (life <= 0) continue;
        ctx.strokeStyle = `rgba(212, 148, 30, ${(life * 0.25).toFixed(3)})`;
        ctx.lineWidth = 1.2 + life * 4;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }

    for (let i = sparks.length - 1; i >= 0; i--) {
      const sp = sparks[i]!;
      const age = now - sp.born;
      if (age > 650) {
        sparks.splice(i, 1);
        continue;
      }
      const p = age / 650;
      const sx = sp.x + sp.vx * age * 0.06;
      const sy = sp.y + sp.vy * age * 0.06;
      ctx.fillStyle = `rgba(${sp.color}, ${((1 - p) * 0.55).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, sp.size * (1 - p * 0.45), 0, Math.PI * 2);
      ctx.fill();
    }

    for (let i = ripples.length - 1; i >= 0; i--) {
      const rp = ripples[i]!;
      const age = now - rp.born;
      if (age > 640) {
        ripples.splice(i, 1);
        continue;
      }
      const p = age / 640;
      const r = 8 + p * 56;
      ctx.strokeStyle = `rgba(${rp.color}, ${((1 - p) * 0.36).toFixed(3)})`;
      ctx.lineWidth = 1.5 * (1 - p * 0.5);
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    const stillMoving =
      pointer.active &&
      (Math.abs(pointer.x - pointer.smoothX) > 0.35 ||
        Math.abs(pointer.y - pointer.smoothY) > 0.35 ||
        pointer.speed > 0.25);

    if (stillMoving || trail.length > 0 || ripples.length > 0 || sparks.length > 0) {
      scheduleFrame();
    }
  };

  window.addEventListener('resize', () => {
    resize();
    scheduleFrame();
  });
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerleave', onPointerLeave, { passive: true });
  window.addEventListener('pointerdown', onPointerDown, { passive: true });
  window.addEventListener('scroll', scheduleFrame, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      scheduleFrame();
    }
  });

  scheduleFrame();
  window.addEventListener(
    'pagehide',
    () => {
      running = false;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    },
    { once: true },
  );
}
