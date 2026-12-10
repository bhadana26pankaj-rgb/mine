import React, { useState } from 'react';
import { RotateCcw, Eye, Trophy } from 'lucide-react';
import type { PlayerPublicState, PlayerSelfState, WorldSummary } from '../shared/protocol';

interface EndgameModalProps {
  world: WorldSummary;
  leaderboard: PlayerPublicState[];
  self: PlayerSelfState | null;
  onStartFreshRound: () => void;
}

export const EndgameModal: React.FC<EndgameModalProps> = ({
  world,
  leaderboard,
  self,
  onStartFreshRound,
}) => {
  const [minimized, setMinimized] = useState(false);

  const totalGrams = Math.max(1, world.totalDustGrams);
  const playerPool = world.playerPrizePoolUsd;
  const selfGrams = self?.grams ?? 0;
  const selfPct = (selfGrams / totalGrams) * 100;
  const selfPayout = (selfGrams / totalGrams) * playerPool;

  if (minimized) {
    return (
      <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 px-4 py-2.5 bg-[#0B101D]/96 border border-slate-700/90 rounded-xl shadow-2xl">
        <span className="text-sm font-semibold text-slate-100 whitespace-nowrap">
          Moon Spotless!
        </span>
        <button
          type="button"
          onClick={() => setMinimized(false)}
          className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap"
        >
          View Final Payouts
        </button>
        <button
          type="button"
          onClick={onStartFreshRound}
          className="px-3.5 py-1.5 text-xs font-semibold text-slate-950 bg-amber-500 hover:bg-amber-400 rounded-lg transition-colors whitespace-nowrap inline-flex items-center gap-1.5"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Start Fresh Round
        </button>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#05070D]/80"
      role="dialog"
      aria-modal="true"
      aria-labelledby="moon-spotless-title"
    >
      <div className="w-full max-w-2xl max-h-[86dvh] bg-[#0B101D]/96 border border-slate-700/90 rounded-xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-5 border-b border-slate-800/80 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="text-xs font-mono text-amber-400">
              Round {world.roundId} Complete · 100.00% Clean
            </div>
            <h2
              id="moon-spotless-title"
              className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-50 mt-1"
              style={{ textWrap: 'balance' }}
            >
              Moon Spotless!
            </h2>
            <p className="text-sm text-slate-400 mt-1">
              Every sand grain on the lunar disc has been cleared. Here is the final 60% player prize pool split.
            </p>
          </div>
          <div className="hidden sm:flex items-center justify-center w-12 h-12 rounded-xl bg-amber-500/12 border border-amber-500/30 text-amber-400 shrink-0">
            <Trophy className="w-6 h-6" />
          </div>
        </div>

        {/* Summary Strip */}
        <div className="grid grid-cols-3 divide-x divide-slate-800/80 border-b border-slate-800/80 bg-[#080C16]/80">
          <div className="px-4 sm:px-6 py-3.5">
            <div className="text-[11px] text-slate-400">60% Player Pool</div>
            <div className="font-mono tabular-nums text-base sm:text-xl font-bold text-amber-400 mt-0.5">
              ${playerPool.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
          </div>
          <div className="px-4 sm:px-6 py-3.5">
            <div className="text-[11px] text-slate-400">Your Dust Share</div>
            <div className="font-mono tabular-nums text-base sm:text-xl font-bold text-sky-400 mt-0.5">
              {selfPct.toFixed(2)}%
            </div>
          </div>
          <div className="px-4 sm:px-6 py-3.5">
            <div className="text-[11px] text-slate-400">Your Final Payout</div>
            <div className="font-mono tabular-nums text-base sm:text-xl font-bold text-emerald-400 mt-0.5">
              ${selfPayout.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
          </div>
        </div>

        {/* Final Leaderboard */}
        <div className="flex-1 overflow-y-auto">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 bg-[#0B101D] border-b border-slate-800/80 text-xs text-slate-400">
              <tr>
                <th className="py-2.5 pl-6 pr-2 font-medium w-12">Rank</th>
                <th className="py-2.5 px-3 font-medium">Sweeper</th>
                <th className="py-2.5 px-3 font-medium text-right">Dust Collected</th>
                <th className="py-2.5 px-3 font-medium text-right">Pool Share</th>
                <th className="py-2.5 pl-3 pr-6 font-medium text-right">Payout (60% Pool)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50 text-sm">
              {leaderboard.map((p, idx) => {
                const isSelf = p.id === self?.id;
                const pct = (p.grams / totalGrams) * 100;
                const payout = (p.grams / totalGrams) * playerPool;

                return (
                  <tr
                    key={p.id}
                    className={isSelf ? 'bg-slate-800/45' : 'hover:bg-slate-900/40'}
                  >
                    <td className="py-3 pl-6 pr-2 font-mono tabular-nums text-slate-400">
                      {idx + 1}
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: p.color }}
                          aria-hidden="true"
                        />
                        <span className="font-mono text-slate-100 font-medium">
                          {p.callsign}
                        </span>
                        {isSelf && <span className="text-xs text-amber-400">You</span>}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-200 whitespace-nowrap">
                      {p.grams.toLocaleString()} g
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-sky-400 whitespace-nowrap">
                      {pct.toFixed(2)}%
                    </td>
                    <td className="py-3 pl-3 pr-6 text-right font-mono tabular-nums text-emerald-400 font-semibold whitespace-nowrap">
                      ${payout.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Actions */}
        <div className="px-6 py-4 border-t border-slate-800/80 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3 bg-[#080C16]/90">
          <button
            type="button"
            onClick={() => setMinimized(true)}
            className="px-4 py-2.5 min-h-[42px] text-sm font-medium text-slate-300 hover:text-slate-100 hover:bg-slate-800/70 border border-slate-800 rounded-lg transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <Eye className="w-4 h-4" />
            Admire Clean Moon
          </button>

          <button
            type="button"
            onClick={onStartFreshRound}
            className="px-5 py-2.5 min-h-[42px] text-sm font-semibold text-slate-950 bg-amber-500 hover:bg-amber-400 rounded-lg transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-300"
          >
            <RotateCcw className="w-4 h-4" />
            Start Fresh Moon Round
          </button>
        </div>
      </div>
    </div>
  );
};
