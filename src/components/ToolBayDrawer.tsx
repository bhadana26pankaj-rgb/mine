import React from 'react';
import { X, Check, Lock } from 'lucide-react';
import { TOOL_TIERS, type PlayerSelfState } from '../shared/protocol';

interface ToolBayDrawerProps {
  open: boolean;
  self: PlayerSelfState | null;
  onClose: () => void;
  onBuyTool: (tier: number) => void;
  onEquipTool: (tier: number) => void;
}

export const ToolBayDrawer: React.FC<ToolBayDrawerProps> = ({
  open,
  self,
  onClose,
  onBuyTool,
  onEquipTool,
}) => {
  if (!open) return null;

  const credits = self?.credits ?? 0;
  const unlocked = new Set(self?.unlockedTiers ?? [1]);
  const equippedTier = self?.equippedTier ?? 1;

  return (
    <aside
      className="fixed inset-x-0 bottom-0 md:inset-x-auto md:left-1/2 md:-translate-x-1/2 md:bottom-20 z-40 w-full md:w-[440px] max-h-[68dvh] bg-[#0B101D]/96 border-t md:border border-slate-800/90 md:rounded-xl flex flex-col shadow-2xl"
      aria-label="10-Tier Tool Bay"
    >
      {/* Header */}
      <div className="px-4 py-3.5 border-b border-slate-800/80 flex items-center justify-between gap-4 shrink-0">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-100">Sweeping Tools</h2>
          <div className="text-xs text-slate-400 mt-0.5 flex items-center gap-1.5 font-mono tabular-nums">
            <span>Credits:</span>
            <span className="text-amber-400 font-semibold">{credits.toLocaleString()} cr</span>
            <span aria-hidden="true">·</span>
            <span>1 g = 1 cr</span>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="w-9 h-9 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 transition-colors focus-visible:outline-2 focus-visible:outline-amber-400 shrink-0"
          aria-label="Close tools panel"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Tier List */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-800/60">
        {TOOL_TIERS.map((tool) => {
          const isUnlocked = unlocked.has(tool.tier);
          const isEquipped = equippedTier === tool.tier;
          const canAfford = !isUnlocked && credits >= tool.costCredits;
          const progress =
            !isUnlocked && tool.costCredits > 0
              ? Math.min(1, credits / tool.costCredits)
              : 1;

          return (
            <div
              key={tool.tier}
              className={`px-4 py-3 transition-colors ${
                isEquipped ? 'bg-slate-800/45' : 'hover:bg-slate-900/50'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2">
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {String(tool.tier).padStart(2, '0')}.
                    </span>
                    <span className="text-sm font-medium text-slate-100 truncate">
                      {tool.name}
                    </span>
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5 leading-snug">
                    {tool.description}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-400 mt-1.5 flex items-center gap-1.5">
                    <span className="text-sky-400 font-medium">{tool.powerMultiplier}x power</span>
                    <span aria-hidden="true">·</span>
                    <span>{tool.radiusCells.toFixed(1)} cell radius</span>
                  </div>
                </div>

                <div className="shrink-0 pt-0.5">
                  {isEquipped ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-amber-400 whitespace-nowrap">
                      <Check className="w-3.5 h-3.5" />
                      Active
                    </span>
                  ) : isUnlocked ? (
                    <button
                      type="button"
                      onClick={() => onEquipTool(tool.tier)}
                      className="px-3 py-1.5 min-h-[36px] text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-400"
                    >
                      {tool.tier > equippedTier ? 'Upgrade' : 'Downgrade'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!canAfford}
                      onClick={() => onBuyTool(tool.tier)}
                      className={`px-3 py-1.5 min-h-[36px] text-xs font-mono tabular-nums font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 focus-visible:outline-2 focus-visible:outline-amber-400 ${
                        canAfford
                          ? 'bg-amber-500 text-slate-950 hover:bg-amber-400 cursor-pointer'
                          : 'bg-slate-900 text-slate-500 border border-slate-800 cursor-not-allowed'
                      }`}
                    >
                      {!canAfford && <Lock className="w-3 h-3" />}
                      <span>{canAfford ? `Unlock · ${tool.costCredits.toLocaleString()}` : `${tool.costCredits.toLocaleString()} cr`}</span>
                    </button>
                  )}
                </div>
              </div>

              {!isUnlocked && !canAfford && (
                <div className="mt-2 h-1 w-full bg-slate-800/80 overflow-hidden rounded-full">
                  <div
                    className="h-full bg-amber-500/50 transition-transform duration-150 origin-left"
                    style={{ transform: `scaleX(${progress})` }}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );
};
