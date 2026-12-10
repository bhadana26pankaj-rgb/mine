import React, { useEffect, useRef } from 'react';
import {
  GRID_SIZE,
  MOON_CENTER,
  MOON_RADIUS,
  type RemotePresence,
} from '../shared/protocol';
import type { PlayerPoseInfo } from '../game/MoonScene3D';

interface LunarRadarProps {
  bitmaskRef: React.MutableRefObject<Uint8Array>;
  playerPoseRef: React.MutableRefObject<PlayerPoseInfo>;
  presencesRef: React.MutableRefObject<Map<string, RemotePresence>>;
  playerColor: string;
}

/**
 * Compact circular lunar radar showing clean vs dusty craters, player FPP heading cone,
 * and nearby online astronauts so players can easily navigate to remaining dust patches.
 */
export const LunarRadar: React.FC<LunarRadarProps> = ({
  bitmaskRef,
  playerPoseRef,
  presencesRef,
  playerColor,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const colorRef = useRef(playerColor);
  colorRef.current = playerColor;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = 104;
    canvas.width = size;
    canvas.height = size;
    const half = size / 2;
    const radarR = half - 4;

    let timer = 0;

    const draw = () => {
      ctx.clearRect(0, 0, size, size);

      // Circular radar disc background
      ctx.save();
      ctx.beginPath();
      ctx.arc(half, half, radarR, 0, Math.PI * 2);
      ctx.fillStyle = '#070B14';
      ctx.fill();
      ctx.clip();

      // Sample 400x400 bitmask at 4-cell stride (100x100 radar pixels) for super-fast live dust overview
      const bm = bitmaskRef.current;
      const step = 4;
      for (let gy = 0; gy < GRID_SIZE; gy += step) {
        for (let gx = 0; gx < GRID_SIZE; gx += step) {
          const dx = gx - MOON_CENTER;
          const dy = gy - MOON_CENTER;
          if (dx * dx + dy * dy > MOON_RADIUS * MOON_RADIUS) continue;

          const idx = gy * GRID_SIZE + gx;
          const isDusty = ((bm[idx >> 3] >> (idx & 7)) & 1) === 1;
          const rx = half + (dx / MOON_RADIUS) * radarR;
          const ry = half + (dy / MOON_RADIUS) * radarR;

          ctx.fillStyle = isDusty ? 'rgba(203, 213, 225, 0.44)' : 'rgba(30, 41, 59, 0.72)';
          ctx.fillRect(rx, ry, 1.5, 1.5);
        }
      }

      // Remote astronauts
      for (const remote of presencesRef.current.values()) {
        const rx = half + ((remote.x - MOON_CENTER) / MOON_RADIUS) * radarR;
        const ry = half + ((remote.y - MOON_CENTER) / MOON_RADIUS) * radarR;
        ctx.fillStyle = remote.color;
        ctx.beginPath();
        ctx.arc(rx, ry, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }

      // Local player position + FPP view cone
      const pose = playerPoseRef.current;
      const px = half + ((pose.gx - MOON_CENTER) / MOON_RADIUS) * radarR;
      const py = half + ((pose.gy - MOON_CENTER) / MOON_RADIUS) * radarR;

      // Forward direction in grid space is (-sin(yaw), -cos(yaw))
      const lookAngle = Math.atan2(-Math.cos(pose.yaw), -Math.sin(pose.yaw));
      ctx.fillStyle = 'rgba(245, 158, 11, 0.25)';
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.arc(px, py, 16, lookAngle - 0.45, lookAngle + 0.45);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#F59E0B';
      ctx.beginPath();
      ctx.arc(px, py, 3, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();

      // Subtle radar rim + N compass tick
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(half, half, radarR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.font = '600 8px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.8)';
      ctx.textAlign = 'center';
      ctx.fillText('N', half, 11);

      timer = window.setTimeout(draw, 120);
    };

    draw();
    return () => clearTimeout(timer);
  }, [bitmaskRef, playerPoseRef, presencesRef]);

  return (
    <div
      className="fixed top-[78px] md:top-[68px] left-3 sm:left-4 z-20 pointer-events-none flex flex-col items-center gap-1"
      aria-hidden="true"
    >
      <canvas
        ref={canvasRef}
        className="w-[88px] h-[88px] sm:w-[104px] sm:h-[104px] rounded-full shadow-lg"
      />
      <span className="text-[10px] font-mono text-slate-400">Dust Radar</span>
    </div>
  );
};
