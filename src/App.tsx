import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Wrench,
  Trophy,
  Volume2,
  VolumeX,
  ArrowUpCircle,
  Sparkles,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  ArrowUp,
  User,
} from 'lucide-react';
import {
  BITMASK_BYTES,
  MOON_CENTER,
  TOOL_TIERS,
  applySweepCapsule,
  getToolByTier,
  type ClientMessage,
  type PlayerPublicState,
  type PlayerSelfState,
  type RemotePresence,
  type ServerMessage,
  type WorldSummary,
} from './shared/protocol';
import {
  MoonScene3D,
  type MoonScene3DHandle,
  type PlayerPoseInfo,
} from './game/MoonScene3D';
import { HudBar } from './components/HudBar';
import { LunarRadar } from './components/LunarRadar';
import { ToolBayDrawer } from './components/ToolBayDrawer';
import { LeaderboardDrawer } from './components/LeaderboardDrawer';
import { CharacterDrawer } from './components/CharacterDrawer';
import { EndgameModal } from './components/EndgameModal';
import type { CustomCharacterInfo } from './game/customCharacterLoader';
import { soundEngine } from './audio/soundEngine';

const PLAYER_ID_KEY = 'moon_sweepers_guest_id';

function decodeBase64ToBitmask(base64: string, target: Uint8Array): void {
  const binary = atob(base64);
  const len = Math.min(binary.length, target.length);
  for (let i = 0; i < len; i++) {
    target[i] = binary.charCodeAt(i);
  }
}

export default function App() {
  const bitmaskRef = useRef<Uint8Array>(new Uint8Array(BITMASK_BYTES));
  const sceneHandleRef = useRef<MoonScene3DHandle | null>(null);
  const playerPoseRef = useRef<PlayerPoseInfo>({
    gx: MOON_CENTER,
    gy: MOON_CENTER + 20,
    yaw: 0,
  });
  const presencesRef = useRef<Map<string, RemotePresence>>(new Map());
  const wsRef = useRef<WebSocket | null>(null);
  const selfRef = useRef<PlayerSelfState | null>(null);

  const [connected, setConnected] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [world, setWorld] = useState<WorldSummary | null>(null);
  const [self, setSelf] = useState<PlayerSelfState | null>(null);
  const [leaderboard, setLeaderboard] = useState<PlayerPublicState[]>([]);
  const [activeDrawer, setActiveDrawer] = useState<'none' | 'tools' | 'leaderboard' | 'character'>('none');
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [autoSweep, setAutoSweep] = useState(true);
  const [, setPointerLocked] = useState(false);
  const [muted, setMuted] = useState<boolean>(() => soundEngine.isMuted());
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [customCharacterInfo, setCustomCharacterInfo] = useState<CustomCharacterInfo | null>(null);
  const [customCharLoading, setCustomCharLoading] = useState(false);
  const [customCharError, setCustomCharError] = useState<string | null>(null);

  // Mobile virtual walk joystick visual offset
  const [stickOffset, setStickOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const stickTouchIdRef = useRef<number | null>(null);
  const stickOriginRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((message: string, durationMs = 3400) => {
    setToastMessage(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
    }, durationMs);
  }, []);

  selfRef.current = self;

  const sendMessage = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  // Keyboard shortcuts for Auto-Sweep (F), Dock Collapse (H), and Tool Bay (B)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.repeat
      ) {
        return;
      }
      if (e.code === 'KeyF') {
        setAutoSweep((prev) => !prev);
      } else if (e.code === 'KeyH') {
        setDockCollapsed((prev) => !prev);
      } else if (e.code === 'KeyB') {
        setActiveDrawer((prev) => {
          const next = prev === 'tools' ? 'none' : 'tools';
          if (next !== 'none') sceneHandleRef.current?.exitPointerLock();
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Connect & auto-reconnect to authoritative Moon Sweepers WebSocket server
  useEffect(() => {
    let disposed = false;
    let reconnectAttempt = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed) return;
        reconnectAttempt = 0;
        setConnected(true);
        setReconnecting(false);

        let savedId: string | undefined;
        try {
          savedId = localStorage.getItem(PLAYER_ID_KEY) || undefined;
        } catch {
          savedId = undefined;
        }
        ws.send(JSON.stringify({ type: 'join', playerId: savedId } satisfies ClientMessage));
      };

      ws.onmessage = (event) => {
        if (disposed) return;
        let msg: ServerMessage;
        try {
          msg = JSON.parse(String(event.data)) as ServerMessage;
        } catch {
          return;
        }

        if (msg.type === 'world:init' || msg.type === 'world:reset') {
          decodeBase64ToBitmask(msg.gridBase64, bitmaskRef.current);
          sceneHandleRef.current?.syncFullBitmask(bitmaskRef.current);
          sceneHandleRef.current?.setPresences(msg.presences);
          presencesRef.current.clear();
          for (const p of msg.presences) {
            presencesRef.current.set(p.playerId, p);
          }

          setWorld(msg.world);
          setSelf(msg.self);
          setLeaderboard(msg.leaderboard);

          try {
            localStorage.setItem(PLAYER_ID_KEY, msg.self.id);
          } catch {
            // Ignore storage errors
          }

          if (msg.type === 'world:reset') {
            sceneHandleRef.current?.resetPosition();
            showToast(`Round ${msg.world.roundId} started — fresh lunar dust settled.`);
          }
          return;
        }

        if (msg.type === 'sweep:applied') {
          setWorld(msg.world);

          const isRemote = msg.playerId !== selfRef.current?.id;
          if (isRemote) {
            const { dirtyChunks } = applySweepCapsule(
              bitmaskRef.current,
              msg.prevX,
              msg.prevY,
              msg.x,
              msg.y,
              msg.radius
            );
            if (dirtyChunks.size > 0) {
              sceneHandleRef.current?.markChunksDirty(dirtyChunks);
            }
            sceneHandleRef.current?.spawnSweepBurst({
              x: msg.x,
              y: msg.y,
              prevX: msg.prevX,
              prevY: msg.prevY,
              radius: msg.radius,
              clearedCount: msg.clearedCount,
              color: msg.color,
            });
            const pres: RemotePresence = {
              playerId: msg.playerId,
              callsign: msg.callsign,
              color: msg.color,
              x: msg.x,
              y: msg.y,
              tier: msg.tier,
              active: true,
            };
            presencesRef.current.set(msg.playerId, pres);
            sceneHandleRef.current?.upsertPresence(pres);
          }

          if (msg.milestoneLabel) {
            soundEngine.playMilestone();
            showToast(msg.milestoneLabel, 4500);
          }
          return;
        }

        if (msg.type === 'self:update') {
          setSelf(msg.self);
          return;
        }

        if (msg.type === 'leaderboard:update') {
          setLeaderboard(msg.leaderboard);
          setWorld((prev) =>
            prev
              ? {
                  ...prev,
                  totalDustGrams: msg.totalDustGrams,
                  onlineCount: msg.onlineCount,
                }
              : prev
          );
          return;
        }

        if (msg.type === 'player:cursor') {
          if (msg.presence.playerId !== selfRef.current?.id) {
            presencesRef.current.set(msg.presence.playerId, msg.presence);
            sceneHandleRef.current?.upsertPresence(msg.presence);
          }
          return;
        }

        if (msg.type === 'player:left') {
          presencesRef.current.delete(msg.playerId);
          sceneHandleRef.current?.removePresence(msg.playerId);
          setWorld((prev) => (prev ? { ...prev, onlineCount: msg.onlineCount } : prev));
          return;
        }

        if (msg.type === 'round:complete') {
          setWorld(msg.world);
          setLeaderboard(msg.leaderboard);
          soundEngine.playVictory();
          setActiveDrawer('none');
          sceneHandleRef.current?.exitPointerLock();
          return;
        }

        if (msg.type === 'error') {
          showToast(msg.message);
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        setConnected(false);
        setReconnecting(true);
        reconnectAttempt += 1;
        const delay = Math.min(6000, 600 * Math.pow(1.6, reconnectAttempt - 1));
        reconnectTimer = setTimeout(connect, delay);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [showToast]);

  // Optimistic local sweeping + server broadcast
  const handleLocalSweep = useCallback(
    (prevX: number, prevY: number, x: number, y: number) => {
      soundEngine.unlock();
      const currentSelf = selfRef.current;
      const tier = currentSelf?.equippedTier ?? 1;
      const tool = getToolByTier(tier);

      const { clearedCount, dirtyChunks } = applySweepCapsule(
        bitmaskRef.current,
        prevX,
        prevY,
        x,
        y,
        tool.radiusCells
      );

      if (dirtyChunks.size > 0) {
        sceneHandleRef.current?.markChunksDirty(dirtyChunks);
      }

      if (clearedCount > 0) {
        sceneHandleRef.current?.spawnSweepBurst({
          x,
          y,
          prevX,
          prevY,
          radius: tool.radiusCells,
          clearedCount,
          color: currentSelf?.color ?? '#F59E0B',
        });
        soundEngine.playSweep(tier, clearedCount);

        setSelf((prev) =>
          prev
            ? {
                ...prev,
                grams: prev.grams + clearedCount,
                credits: prev.credits + clearedCount,
              }
            : prev
        );
        setWorld((prev) =>
          prev
            ? {
                ...prev,
                cleanedCells: Math.min(prev.totalPlayableCells, prev.cleanedCells + clearedCount),
                totalDustGrams: prev.totalDustGrams + clearedCount,
              }
            : prev
        );
      }

      sendMessage({ type: 'sweep', x, y, prevX, prevY });
    },
    [sendMessage]
  );

  const handleCursorMove = useCallback(
    (x: number, y: number, active: boolean) => {
      sendMessage({ type: 'cursor', x, y, active });
    },
    [sendMessage]
  );

  const handleBuyTool = useCallback(
    (tier: number) => {
      soundEngine.unlock();
      soundEngine.playUpgrade(tier);
      const tool = getToolByTier(tier);
      // Optimistically unlock & equip immediately so the 3D held object transforms right away
      setSelf((prev) => {
        if (!prev) return prev;
        if (prev.unlockedTiers.includes(tier)) {
          return { ...prev, equippedTier: tier };
        }
        if (prev.credits < tool.costCredits) return prev;
        return {
          ...prev,
          credits: prev.credits - tool.costCredits,
          unlockedTiers: [...prev.unlockedTiers, tier].sort((a, b) => a - b),
          equippedTier: tier,
        };
      });
      sendMessage({ type: 'tool:buy', tier });
      showToast(`Upgraded to ${tool.name} (${tool.powerMultiplier}x)`, 2600);
    },
    [sendMessage, showToast]
  );

  const handleEquipTool = useCallback(
    (tier: number) => {
      soundEngine.unlock();
      const prevTier = selfRef.current?.equippedTier ?? 1;
      if (prevTier === tier) return;
      const tool = getToolByTier(tier);
      // Optimistically update equippedTier so the 3D held object swaps instantaneously
      setSelf((prev) => (prev ? { ...prev, equippedTier: tier } : prev));
      soundEngine.playUpgrade(tier);
      sendMessage({ type: 'tool:equip', tier });
      showToast(
        `${tier > prevTier ? 'Upgraded' : 'Switched'} to ${tool.name} (${tool.powerMultiplier}x)`,
        2200
      );
    },
    [sendMessage, showToast]
  );

  const handleToggleMute = useCallback(() => {
    const next = !muted;
    soundEngine.setMuted(next);
    setMuted(next);
    if (!next) {
      soundEngine.unlock();
    }
  }, [muted]);

  const handleStartFreshRound = useCallback(() => {
    soundEngine.unlock();
    sendMessage({ type: 'round:reset' });
  }, [sendMessage]);

  const toggleDrawer = useCallback((drawer: 'tools' | 'leaderboard' | 'character') => {
    setActiveDrawer((prev) => {
      const next = prev === drawer ? 'none' : drawer;
      if (next !== 'none') {
        sceneHandleRef.current?.exitPointerLock();
      }
      return next;
    });
  }, []);

  const handleUploadCharacterFile = useCallback(
    async (file: File) => {
      if (!sceneHandleRef.current) return;
      setCustomCharError(null);
      setCustomCharLoading(true);
      try {
        const info = await sceneHandleRef.current.loadCustomCharacterFile(file);
        setCustomCharacterInfo(info);
        showToast(`Loaded 3D character: ${info.name}`, 3000);
      } catch (err) {
        setCustomCharError(
          err instanceof Error ? err.message : 'Could not load that 3D model file.'
        );
      } finally {
        setCustomCharLoading(false);
      }
    },
    [showToast]
  );

  const handleRotateCustomCharacter = useCallback(async () => {
    if (!sceneHandleRef.current) return;
    const info = await sceneHandleRef.current.rotateCustomCharacter(Math.PI / 2);
    if (info) setCustomCharacterInfo(info);
  }, []);

  const handleResetDefaultCharacter = useCallback(async () => {
    if (!sceneHandleRef.current) return;
    setCustomCharError(null);
    await sceneHandleRef.current.clearCustomCharacter();
    setCustomCharacterInfo(null);
    showToast('Restored default Apollo astronaut', 2400);
  }, [showToast]);

  // Touch Virtual Walk Joystick handlers (mobile/tablet)
  const handleStickTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    soundEngine.unlock();
    if (stickTouchIdRef.current !== null) return;
    const t = e.changedTouches[0];
    if (!t) return;
    stickTouchIdRef.current = t.identifier;
    const rect = e.currentTarget.getBoundingClientRect();
    stickOriginRef.current = {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    };
  };

  const handleStickTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (stickTouchIdRef.current === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === stickTouchIdRef.current) {
        const maxR = 34;
        let dx = t.clientX - stickOriginRef.current.x;
        let dy = t.clientY - stickOriginRef.current.y;
        const dist = Math.hypot(dx, dy);
        if (dist > maxR) {
          dx = (dx / dist) * maxR;
          dy = (dy / dist) * maxR;
        }
        setStickOffset({ x: dx, y: dy });
        sceneHandleRef.current?.setVirtualStick(dx / maxR, dy / maxR);
        break;
      }
    }
  };

  const handleStickTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === stickTouchIdRef.current) {
        stickTouchIdRef.current = null;
        setStickOffset({ x: 0, y: 0 });
        sceneHandleRef.current?.setVirtualStick(0, 0);
        break;
      }
    }
  };

  const nextLockedTool = useMemo(() => {
    const unlocked = new Set(self?.unlockedTiers ?? [1]);
    return TOOL_TIERS.find((t) => !unlocked.has(t.tier)) ?? null;
  }, [self?.unlockedTiers]);

  const canQuickUpgrade =
    Boolean(nextLockedTool) && (self?.credits ?? 0) >= (nextLockedTool?.costCredits ?? Infinity);

  const equippedTier = self?.equippedTier ?? 1;
  const equippedTool = getToolByTier(equippedTier);

  const unlockedSorted = useMemo(() => {
    return Array.from(new Set(self?.unlockedTiers ?? [1])).sort((a, b) => a - b);
  }, [self?.unlockedTiers]);

  const prevUnlockedTier = useMemo(() => {
    let best: number | null = null;
    for (const t of unlockedSorted) {
      if (t < equippedTier) best = t;
    }
    return best;
  }, [unlockedSorted, equippedTier]);

  const nextAvailableTier = useMemo(() => {
    const nextUnlocked = unlockedSorted.find((t) => t > equippedTier);
    if (nextUnlocked !== undefined) return { tier: nextUnlocked, buy: false };
    const nextTierNum = equippedTier + 1;
    if (nextTierNum <= TOOL_TIERS.length) {
      const candidate = getToolByTier(nextTierNum);
      if ((self?.credits ?? 0) >= candidate.costCredits) {
        return { tier: nextTierNum, buy: true };
      }
    }
    return null;
  }, [unlockedSorted, equippedTier, self?.credits]);

  // Bracket keys [ / ] step tool tier down or up live
  useEffect(() => {
    const onStepKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.repeat
      ) {
        return;
      }
      if (e.code === 'BracketLeft' && prevUnlockedTier !== null) {
        handleEquipTool(prevUnlockedTier);
      } else if (e.code === 'BracketRight' && nextAvailableTier !== null) {
        if (nextAvailableTier.buy) {
          handleBuyTool(nextAvailableTier.tier);
        } else {
          handleEquipTool(nextAvailableTier.tier);
        }
      }
    };
    window.addEventListener('keydown', onStepKey);
    return () => window.removeEventListener('keydown', onStepKey);
  }, [prevUnlockedTier, nextAvailableTier, handleEquipTool, handleBuyTool]);

  return (
    <div className="relative w-full h-[100dvh] overflow-hidden bg-[#03050A]">
      {/* Full-Viewport 3D Top-View Moon Surface & Solar System Sky */}
      <MoonScene3D
        bitmaskRef={bitmaskRef}
        equippedTier={equippedTier}
        playerColor={self?.color ?? '#38BDF8'}
        playerCallsign={self?.callsign ?? ''}
        isComplete={Boolean(world?.isComplete)}
        viewMode="3pp"
        autoSweep={autoSweep}
        drawerOpen={activeDrawer !== 'none'}
        onLocalSweep={handleLocalSweep}
        onCursorMove={handleCursorMove}
        onPointerLockChange={setPointerLocked}
        onCustomCharacterChange={setCustomCharacterInfo}
        playerPoseRef={playerPoseRef}
        sceneHandleRef={sceneHandleRef}
      />

      {/* Top Telemetry HUD */}
      <HudBar
        world={world}
        self={self}
        connected={connected}
        reconnecting={reconnecting}
      />

      {/* Compact Circular Lunar Dust Radar (Top-Left below HUD) */}
      <LunarRadar
        bitmaskRef={bitmaskRef}
        playerPoseRef={playerPoseRef}
        presencesRef={presencesRef}
        playerColor={self?.color ?? '#38BDF8'}
      />

      {/* Milestone / Unlock Toast */}
      {toastMessage && (
        <div
          className="fixed top-[84px] md:top-[72px] left-1/2 -translate-x-1/2 z-40 px-4 py-2 bg-[#0B101D]/95 border border-amber-500/40 rounded-lg text-xs sm:text-sm font-medium text-amber-200 shadow-lg pointer-events-none whitespace-nowrap"
          role="status"
        >
          {toastMessage}
        </div>
      )}

      {/* Mobile Touch Controls (Left Walk Joystick + Right Sweep & Jump) */}
      {!world?.isComplete && activeDrawer === 'none' && (
        <>
          <div
            onTouchStart={handleStickTouchStart}
            onTouchMove={handleStickTouchMove}
            onTouchEnd={handleStickTouchEnd}
            onTouchCancel={handleStickTouchEnd}
            className="md:hidden fixed bottom-24 left-4 z-30 w-24 h-24 rounded-full bg-[#0B101D]/75 border border-slate-700/80 flex items-center justify-center touch-none"
            aria-label="Walk joystick"
          >
            <div
              className="w-10 h-10 rounded-full bg-slate-200/25 border border-slate-300/60 pointer-events-none"
              style={{
                transform: `translate3d(${stickOffset.x}px, ${stickOffset.y}px, 0)`,
              }}
            />
          </div>

          <div className="md:hidden fixed bottom-24 right-4 z-30 flex flex-col items-end gap-2.5">
            <button
              type="button"
              onTouchStart={(e) => {
                e.stopPropagation();
                sceneHandleRef.current?.triggerJump();
              }}
              className="w-12 h-12 rounded-full bg-[#0B101D]/85 border border-slate-700/80 text-slate-200 flex items-center justify-center active:bg-slate-800"
              aria-label="Lunar jump"
            >
              <ArrowUp className="w-5 h-5" />
            </button>
            <button
              type="button"
              onTouchStart={(e) => {
                e.stopPropagation();
                soundEngine.unlock();
                sceneHandleRef.current?.setVirtualSweep(true);
              }}
              onTouchEnd={(e) => {
                e.stopPropagation();
                sceneHandleRef.current?.setVirtualSweep(false);
              }}
              onTouchCancel={() => sceneHandleRef.current?.setVirtualSweep(false)}
              className="w-16 h-16 rounded-full bg-amber-500/90 active:bg-amber-400 text-slate-950 font-semibold text-xs flex items-center justify-center shadow-lg"
              aria-label="Hold to sweep lunar dust"
            >
              Sweep
            </button>
          </div>
        </>
      )}

      {/* Unified Collapsible Bottom Control Dock (Zero Side-Panel Viewport Occlusion) */}
      <div className="fixed bottom-3 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center max-w-[96vw]">
        {/* Collapse / Expand Handle + Desktop Controls Hint */}
        <div className="flex items-center gap-3 mb-1.5">
          {!dockCollapsed && (
            <span className="hidden lg:inline text-[11px] font-mono text-slate-400 whitespace-nowrap pointer-events-none">
              WASD walk to auto-clean · Right-drag or Q/E rotate · Scroll zoom · [ / ] switch tool · Hold Left-Click to scrub
            </span>
          )}
          <button
            type="button"
            onClick={() => setDockCollapsed((prev) => !prev)}
            className="px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:text-slate-100 bg-[#0B101D]/92 border border-slate-800 rounded-md inline-flex items-center gap-1 transition-colors whitespace-nowrap"
            aria-label={dockCollapsed ? 'Show controls' : 'Hide controls'}
          >
            {dockCollapsed ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>Show Controls</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>Hide</span>
              </>
            )}
          </button>
        </div>

        {/* Main Horizontal Control Dock */}
        {!dockCollapsed && (
          <div className="flex items-center gap-1.5 bg-[#0B101D]/94 border border-slate-800/90 p-1.5 rounded-xl shadow-2xl overflow-x-auto max-w-full">
            {/* Quick Upgrade Button when next tool tier is affordable */}
            {canQuickUpgrade && nextLockedTool && !world?.isComplete && (
              <button
                type="button"
                onClick={() => handleBuyTool(nextLockedTool.tier)}
                className="px-3 py-2 min-h-[40px] bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs rounded-lg transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-300"
              >
                <ArrowUpCircle className="w-4 h-4 shrink-0" />
                <span>
                  Upgrade: {nextLockedTool.name} ({nextLockedTool.powerMultiplier}x)
                </span>
              </button>
            )}

            {/* Tool Tier Stepper + Tools Drawer Toggle (Instant Upgrade / Downgrade) */}
            <div className="inline-flex items-center bg-slate-900/70 border border-slate-800/80 rounded-lg p-0.5 shrink-0">
              <button
                type="button"
                disabled={prevUnlockedTier === null}
                onClick={() => prevUnlockedTier !== null && handleEquipTool(prevUnlockedTier)}
                className={`w-8 h-9 inline-flex items-center justify-center rounded-md transition-colors shrink-0 ${
                  prevUnlockedTier !== null
                    ? 'text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer'
                    : 'text-slate-600 cursor-not-allowed'
                }`}
                aria-label="Downgrade equipped tool"
                title="Downgrade tool ([)"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => toggleDrawer('tools')}
                className={`px-2.5 py-2 min-h-[36px] rounded-md text-xs font-medium transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400 ${
                  activeDrawer === 'tools'
                    ? 'bg-slate-800 text-amber-400'
                    : 'text-slate-200 hover:bg-slate-800/70'
                }`}
              >
                <Wrench className="w-3.5 h-3.5 shrink-0" />
                <span>{equippedTool.name}</span>
                <span className="font-mono text-[11px] text-sky-400">
                  {equippedTool.powerMultiplier}x
                </span>
              </button>
              <button
                type="button"
                disabled={nextAvailableTier === null}
                onClick={() => {
                  if (!nextAvailableTier) return;
                  if (nextAvailableTier.buy) {
                    handleBuyTool(nextAvailableTier.tier);
                  } else {
                    handleEquipTool(nextAvailableTier.tier);
                  }
                }}
                className={`w-8 h-9 inline-flex items-center justify-center rounded-md transition-colors shrink-0 ${
                  nextAvailableTier !== null
                    ? nextAvailableTier.buy
                      ? 'text-amber-400 hover:text-amber-300 hover:bg-amber-500/15 cursor-pointer'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer'
                    : 'text-slate-600 cursor-not-allowed'
                }`}
                aria-label="Upgrade equipped tool"
                title="Upgrade tool (])"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Leaderboard Drawer Toggle */}
            <button
              type="button"
              onClick={() => toggleDrawer('leaderboard')}
              className={`px-3 py-2 min-h-[40px] rounded-lg text-xs font-medium transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-400 ${
                activeDrawer === 'leaderboard'
                  ? 'bg-slate-800 text-sky-400'
                  : 'text-slate-200 hover:bg-slate-800/70'
              }`}
            >
              <Trophy className="w-3.5 h-3.5 shrink-0" />
              <span>Leaderboard</span>
            </button>

            {/* Custom 3D Character Drawer Toggle */}
            <button
              type="button"
              onClick={() => toggleDrawer('character')}
              className={`px-3 py-2 min-h-[40px] rounded-lg text-xs font-medium transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-400 ${
                activeDrawer === 'character'
                  ? 'bg-slate-800 text-sky-400'
                  : customCharacterInfo
                  ? 'text-emerald-300 hover:bg-slate-800/70'
                  : 'text-slate-200 hover:bg-slate-800/70'
              }`}
              title="Upload custom .fbx / .glb / .obj 3D character"
            >
              <User className="w-3.5 h-3.5 shrink-0" />
              <span>Character</span>
            </button>

            <div className="w-px h-5 bg-slate-800 mx-0.5 shrink-0" aria-hidden="true" />

            {/* Auto-Sweep while Walking Toggle */}
            <button
              type="button"
              onClick={() => setAutoSweep((prev) => !prev)}
              className={`px-3 py-2 min-h-[40px] rounded-lg text-xs font-medium transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400 ${
                autoSweep
                  ? 'bg-amber-500/15 text-amber-300 border border-amber-500/35'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/70'
              }`}
              title="Toggle continuous sweeping while walking (F)"
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>Auto-Sweep: {autoSweep ? 'On' : 'Off'}</span>
            </button>

            <div className="w-px h-5 bg-slate-800 mx-0.5 shrink-0" aria-hidden="true" />

            {/* Synthesized Audio Mute Toggle */}
            <button
              type="button"
              onClick={handleToggleMute}
              className={`inline-flex w-10 h-10 items-center justify-center rounded-lg transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400 ${
                muted
                  ? 'text-slate-500 hover:text-slate-300 hover:bg-slate-800/70'
                  : 'text-slate-200 hover:bg-slate-800/70'
              }`}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              title={muted ? 'Unmute audio' : 'Mute audio'}
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
          </div>
        )}
      </div>

      {/* Collapsible 10-Tier Tool Bay Drawer */}
      <ToolBayDrawer
        open={activeDrawer === 'tools'}
        self={self}
        onClose={() => setActiveDrawer('none')}
        onBuyTool={handleBuyTool}
        onEquipTool={handleEquipTool}
      />

      {/* Collapsible Live Leaderboard Drawer */}
      <LeaderboardDrawer
        open={activeDrawer === 'leaderboard'}
        world={world}
        leaderboard={leaderboard}
        selfId={self?.id ?? null}
        onClose={() => setActiveDrawer('none')}
      />

      {/* Collapsible Custom 3D Character Upload Drawer */}
      <CharacterDrawer
        open={activeDrawer === 'character'}
        characterInfo={customCharacterInfo}
        loading={customCharLoading}
        errorMessage={customCharError}
        onClose={() => setActiveDrawer('none')}
        onUploadFile={handleUploadCharacterFile}
        onRotate90={handleRotateCustomCharacter}
        onResetDefault={handleResetDefaultCharacter}
      />

      {/* Celebratory 100% Spotless Endgame Screen */}
      {world?.isComplete && (
        <EndgameModal
          world={world}
          leaderboard={leaderboard}
          self={self}
          onStartFreshRound={handleStartFreshRound}
        />
      )}
    </div>
  );
}
