import { useEffect, useRef } from 'react';

interface VaporizeTextProps {
  text: string;
  color: string;
  font: string;
  isRTL: boolean;
  width: number;
  height: number;
  scrollLeft?: number;
  onComplete?: () => void;
}

interface DustParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  decay: number;
  triggerProgress: number;
  released: boolean;
  baseAlpha: number;
}

const TOP_HEADROOM = 32;
const BOTTOM_HEADROOM = 10;
const MAX_PARTICLES = 900;
const ALPHA_BINS = 8;

export default function VaporizeText({
  text,
  color,
  font,
  isRTL,
  width,
  height,
  scrollLeft = 0,
  onComplete,
}: VaporizeTextProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const canvas = canvasRef.current;
    if (reduced || !canvas || !text.trim() || width <= 0 || height <= 0) {
      const timer = window.setTimeout(() => onCompleteRef.current?.(), reduced ? 60 : 160);
      return () => window.clearTimeout(timer);
    }

    let cancelled = false;
    const dpr = Math.min(window.devicePixelRatio || 2, 2);
    const totalHeight = height + TOP_HEADROOM + BOTTOM_HEADROOM;

    canvas.width = Math.ceil(width * dpr);
    canvas.height = Math.ceil(totalHeight * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      onCompleteRef.current?.();
      return;
    }

    const offscreen = document.createElement('canvas');
    offscreen.width = canvas.width;
    offscreen.height = canvas.height;
    const offCtx = offscreen.getContext('2d', { willReadFrequently: true });
    if (!offCtx) {
      canvas.width = 0;
      canvas.height = 0;
      onCompleteRef.current?.();
      return;
    }

    offCtx.scale(dpr, dpr);
    offCtx.font = font;
    offCtx.fillStyle = color;
    offCtx.textBaseline = 'middle';
    offCtx.direction = isRTL ? 'rtl' : 'ltr';
    offCtx.textAlign = isRTL ? 'right' : 'left';

    const textX = (isRTL ? width : 0) - scrollLeft;
    const textY = TOP_HEADROOM + height / 2;
    offCtx.fillText(text, textX, textY);

    const measuredWidth = Math.min(width, Math.max(24, offCtx.measureText(text).width + 12));
    const minX = isRTL ? Math.max(0, width - measuredWidth) : 0;
    const maxX = isRTL ? width : Math.min(width, measuredWidth);
    const spanX = Math.max(1, maxX - minX);

    // Sample only the text band (skipping empty top headroom)
    const cropX = Math.max(0, Math.floor(minX * dpr));
    const cropY = Math.max(0, Math.floor((TOP_HEADROOM - 4) * dpr));
    const cropW = Math.max(1, Math.min(offscreen.width - cropX, Math.ceil(spanX * dpr)));
    const cropH = Math.max(
      1,
      Math.min(offscreen.height - cropY, Math.ceil((height + BOTTOM_HEADROOM + 4) * dpr))
    );

    const imgData = offCtx.getImageData(cropX, cropY, cropW, cropH);
    const data = imgData.data;

    // Count opaque pixels quickly to pick an adaptive step capping particles cleanly
    let hitEstimate = 0;
    for (let py = 0; py < cropH; py += 4) {
      for (let px = 0; px < cropW; px += 4) {
        if (data[(py * cropW + px) * 4 + 3] > 28) hitEstimate++;
      }
    }
    const approxAtStep2 = hitEstimate * 4;
    const step = approxAtStep2 > MAX_PARTICLES
      ? Math.max(2, Math.ceil(2 * Math.sqrt(approxAtStep2 / MAX_PARTICLES)))
      : 2;

    const particles: DustParticle[] = [];
    const driftDir = isRTL ? -1 : 1;

    for (let py = 0; py < cropH; py += step) {
      for (let px = 0; px < cropW; px += step) {
        const a = data[(py * cropW + px) * 4 + 3];
        if (a > 24) {
          const cssX = (cropX + px) / dpr;
          const cssY = (cropY + py) / dpr;
          const rawNorm = isRTL ? (maxX - cssX) / spanX : (cssX - minX) / spanX;
          const jitter = (Math.random() - 0.5) * 0.06;
          const triggerProgress = Math.max(0, Math.min(0.68, rawNorm * 0.62 + jitter));

          particles.push({
            x: cssX,
            y: cssY,
            vx: driftDir * (0.08 + Math.random() * 0.42) + (Math.random() - 0.5) * 0.38,
            vy: -(0.28 + Math.random() * 0.85),
            size: 0.9 + Math.random() * 1.1,
            alpha: 1,
            decay: 0.02 + Math.random() * 0.022,
            triggerProgress,
            released: false,
            baseAlpha: a / 255,
          });
        }
      }
    }

    const bins: DustParticle[][] = Array.from({ length: ALPHA_BINS }, () => []);
    let rafId = 0;
    let offscreenFreed = false;
    const startTime = performance.now();
    let lastTime = startTime;
    const totalDuration = 680;

    const renderFrame = (now: number) => {
      if (cancelled) return;
      const elapsed = now - startTime;
      const dt = Math.min((now - lastTime) / 16.667, 2.5);
      lastTime = now;
      const progress = elapsed / totalDuration;

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // 1. Draw the intact portion of the text ahead of the disintegration wave
      const waveRatio = Math.min(1.05, progress / 0.62);
      if (waveRatio < 1 && !offscreenFreed) {
        ctx.save();
        ctx.beginPath();
        if (isRTL) {
          const waveFrontX = (maxX - waveRatio * spanX) * dpr;
          ctx.rect(0, 0, Math.max(0, waveFrontX), canvas.height);
        } else {
          const waveFrontX = (minX + waveRatio * spanX) * dpr;
          ctx.rect(waveFrontX, 0, Math.max(0, canvas.width - waveFrontX), canvas.height);
        }
        ctx.clip();
        ctx.drawImage(offscreen, 0, 0);
        ctx.restore();
      } else if (!offscreenFreed) {
        offscreenFreed = true;
        offscreen.width = 0;
        offscreen.height = 0;
      }

      // 2. Update & batch-draw micro-dust particles by quantized alpha (zero rgba() allocs)
      for (let b = 0; b < ALPHA_BINS; b++) bins[b].length = 0;
      let activeParticles = 0;

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        if (!p.released && progress >= p.triggerProgress) {
          p.released = true;
        }
        if (!p.released) {
          activeParticles++;
          continue;
        }
        if (p.alpha > 0.015) {
          activeParticles++;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.vy -= 0.014 * dt;
          p.vx += Math.sin(p.y * 0.18) * 0.015 * dt;
          p.alpha -= p.decay * dt;

          if (p.alpha > 0.015) {
            const eff = Math.min(1, p.alpha * p.baseAlpha * 0.92);
            const binIdx = Math.min(ALPHA_BINS - 1, Math.floor(eff * ALPHA_BINS));
            bins[binIdx].push(p);
          }
        }
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = color;
      for (let b = 0; b < ALPHA_BINS; b++) {
        const bucket = bins[b];
        if (bucket.length === 0) continue;
        ctx.globalAlpha = (b + 0.5) / ALPHA_BINS;
        for (let j = 0; j < bucket.length; j++) {
          const p = bucket[j];
          ctx.fillRect(p.x, p.y, p.size, p.size);
        }
      }
      ctx.restore();

      if (elapsed < totalDuration + 180 && activeParticles > 0) {
        rafId = requestAnimationFrame(renderFrame);
      } else {
        canvas.width = 0;
        canvas.height = 0;
        onCompleteRef.current?.();
      }
    };

    rafId = requestAnimationFrame(renderFrame);

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      offscreen.width = 0;
      offscreen.height = 0;
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [text, color, font, isRTL, width, height, scrollLeft]);

  return (
    <canvas
      ref={canvasRef}
      style={{
        width: `${width}px`,
        height: `${height + TOP_HEADROOM + BOTTOM_HEADROOM}px`,
        top: `-${TOP_HEADROOM}px`,
      }}
      className="pointer-events-none absolute start-0 z-30"
    />
  );
}
