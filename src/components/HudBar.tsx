import React from 'react';
import type { PlayerSelfState, WorldSummary } from '../shared/protocol';

interface HudBarProps {
  world: WorldSummary | null;
  self: PlayerSelfState | null;
  connected: boolean;
  reconnecting: boolean;
}

function formatGrams(grams: number): string {
  if (grams >= 100000) return `${(grams / 1000).toFixed(1)} kg`;
  return `${grams.toLocaleString()} g`;
}

function formatUsd(amount: number): string {
  return `$${amount.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export const HudBar: React.FC<HudBarProps> = ({
  world,
  self,
  connected,
  reconnecting,
}) => {
  const cleanedPct =
    world && world.totalPlayableCells > 0
      ? Math.min(100, (world.cleanedCells / world.totalPlayableCells) * 100)
      : 0;

  const yourGrams = self?.grams ?? 0;
  const totalGrams = world?.totalDustGrams ?? 0;
  const prizePool = world?.playerPrizePoolUsd ?? 0;
  const estimatedShare =
    totalGrams > 0 && yourGrams > 0 ? (yourGrams / totalGrams) * prizePool : 0;

  return (
    <header className="fixed top-0 inset-x-0 z-30 bg-[#070B14]/92 border-b border-slate-800/80">
      <div className="max-w-[1600px] mx-auto px-3 sm:px-5 py-2 sm:py-2.5 flex flex-col md:flex-row md:items-center md:justify-between gap-2 md:gap-6">
        {/* Left: Brand Wordmark & Clean Inline Session Metadata */}
        <div className="flex items-center justify-between md:justify-start gap-4 min-w-0">
          <div className="flex items-baseline gap-3 min-w-0">
            <h1 className="text-sm sm:text-base font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
              Moon Sweepers
            </h1>
            <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-slate-400 font-mono tabular-nums truncate">
              <span>Round {world?.roundId ?? 1}</span>
              <span aria-hidden="true">·</span>
              <span>
                {world?.onlineCount ?? 1}{' '}
                {(world?.onlineCount ?? 1) === 1 ? 'sweeper' : 'sweepers'}
              </span>
              {!connected && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-400">
                    {reconnecting ? 'Reconnecting...' : 'Connecting...'}
                  </span>
                </>
              )}
            </div>
          </div>

          {self && (
            <div className="md:hidden text-[11px] font-mono text-slate-300 whitespace-nowrap shrink-0 flex items-center gap-1.5">
              <span
                className="inline-block w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: self.color }}
                aria-hidden="true"
              />
              <span>{self.callsign}</span>
            </div>
          )}
        </div>

        {/* Center/Right: Four Live Tabular HUD Readouts */}
        <div className="grid grid-cols-4 gap-2 sm:gap-5 md:flex md:items-center md:gap-6 border-t border-slate-800/70 pt-1.5 md:border-t-0 md:pt-0">
          {/* Moon Cleaned (%) */}
          <div className="min-w-0 md:min-w-[126px]">
            <div className="text-[10px] sm:text-[11px] text-slate-400 leading-tight truncate">
              Moon Cleaned
            </div>
            <div className="flex items-baseline gap-1 mt-0.5">
              <span className="font-mono tabular-nums text-xs sm:text-base font-semibold text-sky-400">
                {cleanedPct.toFixed(2)}%
              </span>
            </div>
            <div className="h-[2px] w-full bg-slate-800 mt-1 overflow-hidden">
              <div
                className="h-full bg-sky-400 transition-transform duration-150 origin-left"
                style={{ transform: `scaleX(${cleanedPct / 100})` }}
              />
            </div>
          </div>

          <div className="hidden md:block w-px h-7 bg-slate-800/80 shrink-0" aria-hidden="true" />

          {/* Your Dust Collected (grams) */}
          <div className="min-w-0">
            <div className="text-[10px] sm:text-[11px] text-slate-400 leading-tight truncate">
              Your Dust
            </div>
            <div className="font-mono tabular-nums text-xs sm:text-base font-semibold text-slate-100 mt-0.5 whitespace-nowrap">
              {formatGrams(yourGrams)}
            </div>
          </div>

          <div className="hidden md:block w-px h-7 bg-slate-800/80 shrink-0" aria-hidden="true" />

          {/* Live Prize Pool ($) */}
          <div className="min-w-0">
            <div className="text-[10px] sm:text-[11px] text-slate-400 leading-tight truncate">
              Live Prize Pool
            </div>
            <div className="font-mono tabular-nums text-xs sm:text-base font-semibold text-amber-400 mt-0.5 whitespace-nowrap">
              {formatUsd(prizePool)}
            </div>
          </div>

          <div className="hidden md:block w-px h-7 bg-slate-800/80 shrink-0" aria-hidden="true" />

          {/* Your Estimated Pool Share ($) */}
          <div className="min-w-0">
            <div className="text-[10px] sm:text-[11px] text-slate-400 leading-tight truncate">
              Est. Pool Share
            </div>
            <div className="font-mono tabular-nums text-xs sm:text-base font-semibold text-emerald-400 mt-0.5 whitespace-nowrap">
              {formatUsd(estimatedShare)}
            </div>
          </div>

          {self && (
            <>
              <div
                className="hidden lg:block w-px h-7 bg-slate-800/80 shrink-0"
                aria-hidden="true"
              />
              <div className="hidden lg:flex flex-col items-end shrink-0">
                <div className="text-[11px] text-slate-400 leading-tight">Callsign</div>
                <div className="font-mono text-xs font-medium text-slate-200 mt-0.5 flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    className="inline-block w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: self.color }}
                    aria-hidden="true"
                  />
                  <span>{self.callsign}</span>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </header>
  );
};
