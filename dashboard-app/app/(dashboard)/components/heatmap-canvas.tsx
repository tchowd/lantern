'use client';

import { useEffect, useRef } from 'react';
import type { HeatClick } from '@/lib/queries';

export function HeatmapCanvas({ clicks }: { clicks: HeatClick[] }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = 'lighter';
    for (const c of clicks) {
      const x = (c.xPct / 100) * canvas.width;
      const y = (c.yPct / 100) * canvas.height;
      const g = ctx.createRadialGradient(x, y, 0, x, y, 28);
      g.addColorStop(0, 'rgba(245,166,35,0.45)');
      g.addColorStop(1, 'rgba(245,166,35,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, 28, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }, [clicks]);

  return (
    <div className="heat-canvas-wrap">
      <canvas ref={ref} className="heat-canvas" width={1000} height={700} />
    </div>
  );
}
