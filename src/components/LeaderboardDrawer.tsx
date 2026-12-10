import React from 'react';
import { X } from 'lucide-react';
import {
  getToolByTier,
  PRIZE_MILESTONES,
  PLAYER_POOL_SHARE_RATIO,
  type PlayerPublicState,
  type WorldSummary,
} from '../shared/protocol';

interface LeaderboardDrawerProps {
  open: boolean;
  world: WorldSummary | null;
  leaderboard: PlayerPublicState[];
  selfId: string | null;
  onClose: () => void;
}

export const LeaderboardDrawer: React.FC<LeaderboardDrawerProps> = ({
  open,
  world,
  leaderboard,
  selfId,
  onClose,
}) => {
  if (!open) return null;

  const totalGrams = world?.totalDustGrams ?? 0;
  const playerPool = world?.playerPrizePoolUsd ?? 0;
  const milestonesReached = new Set(world?.milestonesReached ?? []);

  return (
    <aside
      className="fixed inset-x-0 bottom-0 md:inset-x-auto md:left-1/2 md:-translate-x-1/2 md:bottom-20 z-40 w-full md:w-[460px] max-h-[68dvh] bg-[#0B101D]/96 border-t md:border border-slate-800/90 md:rounded-xl flex flex-col shadow-2xl"
      aria-label="Live Leaderboard"
    >
      {/* Header */}
      <div className="px-4 py-3.5 border-b border-slate-800/80 flex items-center justify-between gap-4 shrink-0">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">Round Leaderboard</h2>
          <div className="text-xs text-slate-400 mt-0.5 font-mono tabular-nums">
            60% Player Pool: <span className="text-amber-400">${playerPool.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="w-9 h-9 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 shrink-0"
          aria-label="Close leaderboard"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Milestone Pool Progress Strip */}
      <div className="px-4 py-3 border-b border-slate-800/70 shrink-0">
        <div className="text-[11px] text-slate-400 mb-2">Prize Pool Cleaning Milestones</div>
        <div className="grid grid-cols-4 gap-2 text-center font-mono tabular-nums">
          {PRIZE_MILESTONES.map((m) => {
            const reached = milestonesReached.has(m.percent);
            const bonusPlayerUsd = Math.round(m.bonusGrossUsd * PLAYER_POOL_SHARE_RATIO);
            return (
              <div
                key={m.percent}
                className={`py-1.5 px-1 rounded-md border text-[11px] ${
                  reached
                    ? 'border-amber-500/50 bg-amber-500/10 text-amber-300'
                    : 'border-slate-800 bg-slate-900/50 text-slate-500'
                }`}
              >
                <div className="font-semibold">{m.percent}%</div>
                <div className="text-[10px]">+${bonusPlayerUsd}</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Player Table */}
      <div className="flex-1 overflow-y-auto">
        {leaderboard.length === 0 ? (
          <div className="px-4 py-10 text-center text-xs text-slate-400">
            Sweep the lunar surface to record the first grams this round.
          </div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 bg-[#0B101D] border-b border-slate-800/80 text-[11px] text-slate-400">
              <tr>
                <th className="py-2 pl-4 pr-2 font-medium w-9">#</th>
                <th className="py-2 px-2 font-medium">Sweeper</th>
                <th className="py-2 px-2 font-medium text-right">Dust</th>
                <th className="py-2 pl-2 pr-4 font-medium text-right">Est. Share</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50 text-xs">
              {leaderboard.map((p, idx) => {
                const isSelf = p.id === selfId;
                const pct = totalGrams > 0 ? (p.grams / totalGrams) * 100 : 0;
                const payout = totalGrams > 0 ? (p.grams / totalGrams) * playerPool : 0;
                const tool = getToolByTier(p.equippedTier);

                return (
                  <tr
                    key={p.id}
                    className={isSelf ? 'bg-slate-800/45' : 'hover:bg-slate-900/40'}
                  >
                    <td className="py-2.5 pl-4 pr-2 font-mono tabular-nums text-slate-500">
                      {idx + 1}
                    </td>
                    <td className="py-2.5 px-2 min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: p.color }}
                          aria-hidden="true"
                        />
                        <span
                          className={`font-mono truncate ${
                            isSelf ? 'text-slate-100 font-semibold' : 'text-slate-200'
                          }`}
                        >
                          {p.callsign}
                        </span>
                        {isSelf && (
                          <span className="text-[11px] text-amber-400 shrink-0">You</span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 pl-4 font-mono">
                        {tool.powerMultiplier}x · {p.online ? 'Online' : 'Offline'}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-200 whitespace-nowrap">
                      {p.grams.toLocaleString()} g
                    </td>
                    <td className="py-2.5 pl-2 pr-4 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="text-emerald-400 font-medium">
                        ${payout.toFixed(2)}
                      </div>
                      <div className="text-[10px] text-slate-500">{pct.toFixed(1)}%</div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Formula Footer */}
      <div className="px-4 py-2.5 border-t border-slate-800/80 text-[11px] text-slate-500 font-mono shrink-0">
        Share = (Your Grams / Total Grams) × Live 60% Pool
      </div>
    </aside>
  );
};
