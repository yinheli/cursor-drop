import { useEffect, useRef, type RefObject } from 'react';

interface Band {
  y: number;
  amp: number;
  freq: number;
  speed: number;
  width: number;
  rgb: string;
  alpha: number;
  shift: number;
}

interface Dot {
  x: number;
  y: number;
  r: number;
  sp: number;
  ph: number;
}

const BANDS: Band[] = [
  { y: 0.66, amp: 0.11, freq: 0.0032, speed: 0.00019, width: 0.28, rgb: '184,245,106', alpha: 0.14, shift: 0.5 },
  { y: 0.8, amp: 0.085, freq: 0.0041, speed: 0.00024, width: 0.22, rgb: '143,233,221', alpha: 0.12, shift: 1.8 },
  { y: 0.92, amp: 0.055, freq: 0.0052, speed: 0.00016, width: 0.16, rgb: '184,245,106', alpha: 0.085, shift: 3.1 },
];

const DOTS: Dot[] = Array.from({ length: 30 }, (_, index) => ({
  x: ((index * 37) % 100) / 100,
  y: 0.16 + ((index * 53) % 72) / 100,
  r: 1 + (index % 3) * 0.45,
  sp: 0.12 + (index % 5) * 0.04,
  ph: index * 1.7,
}));

export function AuroraCanvas({ heroRef }: { heroRef: RefObject<HTMLElement | null> }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const hero = heroRef.current;
    if (!canvas || !hero || !canvas.getContext) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let width = 0;
    let height = 0;
    let dpr = 1;
    let time = 0;
    let raf = 0;
    let heroVisible = true;
    let px = 0;
    let py = 0;
    let tx = 0;
    let ty = 0;

    const pathBand = (band: Band, t: number) => {
      ctx.beginPath();
      const base = height * band.y + py * 14;
      for (let x = -20; x <= width + 20; x += 14) {
        const y =
          base +
          Math.sin(x * band.freq + t * band.speed + band.shift + px * 0.4) * height * band.amp +
          Math.sin(x * band.freq * 2.2 - t * band.speed * 1.4 + band.shift) * height * band.amp * 0.34;
        if (x === -20) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
    };

    const paint = (t: number) => {
      ctx.clearRect(0, 0, width, height);
      const hg = ctx.createLinearGradient(0, height * 0.42, 0, height);
      hg.addColorStop(0, 'rgba(5,8,7,0)');
      hg.addColorStop(0.58, 'rgba(14,27,21,0.38)');
      hg.addColorStop(1, 'rgba(4,7,6,0.94)');
      ctx.fillStyle = hg;
      ctx.fillRect(0, 0, width, height);

      BANDS.forEach((band, bandIndex) => {
        ctx.save();
        pathBand(band, t);
        for (let x = width + 20; x >= -20; x -= 14) {
          const y =
            height * band.y +
            py * 14 +
            Math.sin(x * band.freq + t * band.speed + band.shift + px * 0.4) * height * band.amp * 2.4 +
            Math.sin(x * band.freq * 1.6 - t * band.speed + band.shift) * height * band.amp * 0.5 +
            height * band.width;
          ctx.lineTo(x, y);
        }
        ctx.closePath();
        const g = ctx.createLinearGradient(0, height * (band.y - band.amp), 0, height);
        g.addColorStop(0, `rgba(${band.rgb},${band.alpha})`);
        g.addColorStop(1, `rgba(${band.rgb},0)`);
        ctx.fillStyle = g;
        ctx.fill();
        pathBand(band, t);
        ctx.strokeStyle = `rgba(${band.rgb},${Math.min(0.7, band.alpha * 3.1)})`;
        ctx.lineWidth = bandIndex === 0 ? 1.25 : 0.9;
        ctx.shadowColor = `rgba(${band.rgb},0.5)`;
        ctx.shadowBlur = 16;
        ctx.stroke();
        ctx.restore();
      });

      DOTS.forEach((dot) => {
        const x =
          (dot.x * width + Math.sin(t * 0.0003 * dot.sp + dot.ph) * 26 + px * 24 + width) % width;
        const y = dot.y * height + Math.cos(t * 0.00026 * dot.sp + dot.ph) * 18 + py * 8;
        const tw = 0.28 + 0.28 * Math.sin(t * 0.0012 * dot.sp + dot.ph);
        ctx.fillStyle = `rgba(184,245,106,${tw})`;
        ctx.beginPath();
        ctx.arc(x, y, dot.r, 0, Math.PI * 2);
        ctx.fill();
      });
    };

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = hero.clientWidth;
      height = hero.clientHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      paint(reduced ? 0 : time);
    };

    const loop = (timestamp: number) => {
      if (!heroVisible || document.hidden) {
        raf = 0;
        return;
      }
      time = timestamp;
      px += (tx - px) * 0.045;
      py += (ty - py) * 0.045;
      paint(timestamp);
      raf = requestAnimationFrame(loop);
    };

    const kick = () => {
      if (reduced || raf) return;
      raf = requestAnimationFrame(loop);
    };

    const onResize = () => {
      resize();
      if (!reduced) kick();
    };

    const onPointerMove = (event: PointerEvent) => {
      const rect = hero.getBoundingClientRect();
      const nx = (event.clientX - rect.left) / Math.max(rect.width, 1) - 0.5;
      const ny = (event.clientY - rect.top) / Math.max(rect.height, 1) - 0.5;
      tx = nx;
      ty = ny;
      hero.style.setProperty('--mx', `${(nx + 0.5) * 100}%`);
      hero.style.setProperty('--my', `${(ny + 0.5) * 100}%`);
    };

    const onVisibility = () => {
      if (!document.hidden) kick();
    };

    let io: IntersectionObserver | null = null;
    resize();
    window.addEventListener('resize', onResize, { passive: true });
    if (!reduced) {
      io = new IntersectionObserver(
        (entries) => {
          heroVisible = entries[0]?.isIntersecting ?? true;
          if (heroVisible) kick();
        },
        { threshold: 0.02 },
      );
      io.observe(hero);
      document.addEventListener('visibilitychange', onVisibility);
      hero.addEventListener('pointermove', onPointerMove, { passive: true });
      kick();
    }

    return () => {
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
      hero.removeEventListener('pointermove', onPointerMove);
      io?.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [heroRef]);

  return <canvas ref={canvasRef} id="aurora" aria-hidden="true" />;
}
