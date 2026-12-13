import React, { useEffect, useRef } from 'react';

interface VaporizeTextProps {
  text: string;
  color: string;
  font: string;
  isRTL: boolean;
  width: number;
  height: number;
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
  r: number;
  g: number;
  b: number;
  baseAlpha: number;
}

export default function VaporizeText({
  text,
  color,
  font,
  isRTL,
  width,
  height,
  onComplete,
}: VaporizeTextProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !text.trim() || width <= 0 || height <= 0) {
      const timer = window.setTimeout(() => onCompleteRef.current?.(), 180);
      return () => window.clearTimeout(timer);
    }

    const dpr = Math.min(window.devicePixelRatio || 2, 2);
    const topHeadroom = 32; // Extra vertical room above the row for dust to float into the air
    const totalHeight = height + topHeadroom;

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
    const offCtx = offscreen.getContext('2d');
    if (!offCtx) {
      onCompleteRef.current?.();
      return;
    }

    offCtx.scale(dpr, dpr);
    offCtx.font = font;
    offCtx.fillStyle = color;
    offCtx.textBaseline = 'middle';
    offCtx.direction = isRTL ? 'rtl' : 'ltr';
    offCtx.textAlign = isRTL ? 'right' : 'left';

    const textX = isRTL ? width : 0;
    const textY = topHeadroom + height / 2;
    offCtx.fillText(text, textX, textY);

    const measuredWidth = Math.min(width, Math.max(36, offCtx.measureText(text).width + 14));
    const minX = isRTL ? Math.max(0, width - measuredWidth) : 0;
    const maxX = isRTL ? width : Math.min(width, measuredWidth);
    const spanX = Math.max(1, maxX - minX);

    const imgData = offCtx.getImageData(0, 0, offscreen.width, offscreen.height);
    const data = imgData.data;
    const wPx = offscreen.width;
    const hPx = offscreen.height;

    const particles: DustParticle[] = [];
    // Fine sampling for delicate, powdery micro-grains
    const step = 2;

    for (let py = 0; py < hPx; py += step) {
      for (let px = 0; px < wPx; px += step) {
        const idx = (py * wPx + px) * 4;
        const a = data[idx + 3];
        if (a > 24) {
          const cssX = px / dpr;
          const cssY = py / dpr;

          const rawNorm = isRTL
            ? (maxX - cssX) / spanX
            : (cssX - minX) / spanX;
          const jitter = (Math.random() - 0.5) * 0.06;
          const triggerProgress = Math.max(0, Math.min(0.68, rawNorm * 0.62 + jitter));

          const driftDir = isRTL ? -1 : 1;
          particles.push({
            x: cssX,
            y: cssY,
            vx: driftDir * (0.08 + Math.random() * 0.42) + (Math.random() - 0.5) * 0.38,
            vy: -(0.28 + Math.random() * 0.85),
            size: 0.45 + Math.random() * 0.55,
            alpha: 1,
            decay: 0.02 + Math.random() * 0.022,
            triggerProgress,
            released: false,
            r: data[idx],
            g: data[idx + 1],
            b: data[idx + 2],
            baseAlpha: a / 255,
          });
        }
      }
    }

    let rafId = 0;
    const startTime = performance.now();
    const totalDuration = 680;

    const renderFrame = (now: number) => {
      const elapsed = now - startTime;
      const progress = elapsed / totalDuration;

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // 1. Draw the intact portion of the text ahead of the disintegration wave
      const waveRatio = Math.min(1.05, progress / 0.62);
      if (waveRatio < 1) {
        ctx.save();
        ctx.beginPath();
        if (isRTL) {
          // Wave moves right -> left: keep everything to the left of waveFront
          const waveFrontX = (maxX - waveRatio * spanX) * dpr;
          ctx.rect(0, 0, Math.max(0, waveFrontX), canvas.height);
        } else {
          // Wave moves left -> right: keep everything to the right of waveFront
          const waveFrontX = (minX + waveRatio * spanX) * dpr;
          ctx.rect(waveFrontX, 0, Math.max(0, canvas.width - waveFrontX), canvas.height);
        }
        ctx.clip();
        ctx.drawImage(offscreen, 0, 0);
        ctx.restore();
      }

      // 2. Update & draw the released micro-dust grains floating up into the air
      ctx.save();
      ctx.scale(dpr, dpr);

      let activeParticles = 0;

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        if (progress >= p.triggerProgress) {
          p.released = true;
        }
        if (!p.released) {
          activeParticles++;
          continue;
        }

        if (p.alpha > 0.01) {
          activeParticles++;
          p.x += p.vx;
          p.y += p.vy;
          p.vy -= 0.014; // Delicate upward thermal lift
          p.vx += Math.sin(p.y * 0.18) * 0.015; // Subtle air curl
          p.alpha -= p.decay;

          if (p.alpha > 0.01) {
            ctx.fillStyle = `rgba(${p.r},${p.g},${p.b},${Math.max(0, p.alpha * p.baseAlpha * 0.92)})`;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      ctx.restore();

      if (elapsed < totalDuration + 160 && activeParticles > 0) {
        rafId = requestAnimationFrame(renderFrame);
      } else {
        onCompleteRef.current?.();
      }
    };

    rafId = requestAnimationFrame(renderFrame);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [text, color, font, isRTL, width, height]);

  return (
    <canvas
      ref={canvasRef}
      style={{
        width: `${width}px`,
        height: `${height + 32}px`,
        top: '-32px',
      }}
      className="pointer-events-none absolute left-0 right-0 z-30"
    />
  );
}
