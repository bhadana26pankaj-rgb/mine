import 'dotenv/config';
import express from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import {
  GRID_SIZE,
  BITMASK_BYTES,
  BASE_GROSS_PRIZE_POOL_USD,
  PLAYER_POOL_SHARE_RATIO,
  PRIZE_MILESTONES,
  TOOL_TIERS,
  isInsideMoon,
  setBit,
  getToolByTier,
  applySweepCapsule,
  type ClientMessage,
  type ServerMessage,
  type PlayerPublicState,
  type PlayerSelfState,
  type RemotePresence,
  type WorldSummary,
} from './src/shared/protocol.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(__dirname, 'data');
const STATE_FILE = path.join(DATA_DIR, 'moon-sweepers-state.json');

const CALLSIGN_PREFIXES = [
  'LUNAR',
  'APOLLO',
  'ORBIT',
  'TYCHO',
  'MARE',
  'NOVA',
  'SOLAR',
  'VEGA',
  'ATLAS',
  'SELENE',
  'CRATER',
  'COMET',
];

const AVATAR_COLORS = [
  '#38BDF8',
  '#F59E0B',
  '#34D399',
  '#A78BFA',
  '#FB7185',
  '#2DD4BF',
  '#FBBF24',
  '#60A5FA',
  '#F472B6',
  '#4ADE80',
];

interface StoredPlayer {
  id: string;
  callsign: string;
  color: string;
  grams: number;
  credits: number;
  unlockedTiers: number[];
  equippedTier: number;
  lastActiveAt: number;
}

interface PersistedState {
  roundId: number;
  gridBase64: string;
  cleanedCells: number;
  totalPlayableCells: number;
  grossPrizePoolUsd: number;
  milestonesReached: number[];
  isComplete: boolean;
  completedAt: number | null;
  players: Record<string, StoredPlayer>;
}

interface ClientConn {
  ws: WebSocket;
  playerId: string | null;
  lastCursorAt: number;
}

class MoonWorldServer {
  public roundId = 1;
  public bitmask = new Uint8Array(BITMASK_BYTES);
  public totalPlayableCells = 0;
  public cleanedCells = 0;
  public grossPrizePoolUsd = BASE_GROSS_PRIZE_POOL_USD;
  public milestonesReached: number[] = [];
  public isComplete = false;
  public completedAt: number | null = null;
  public players = new Map<string, StoredPlayer>();
  public presences = new Map<string, RemotePresence>();
  public connections = new Map<WebSocket, ClientConn>();

  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private leaderboardTimer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;

  constructor() {
    this.loadOrInitialize();
  }

  private fillFreshMoon(): void {
    this.bitmask = new Uint8Array(BITMASK_BYTES);
    let playable = 0;
    for (let y = 0; y < GRID_SIZE; y++) {
      for (let x = 0; x < GRID_SIZE; x++) {
        if (isInsideMoon(x, y)) {
          setBit(this.bitmask, x, y, true);
          playable++;
        }
      }
    }
    this.totalPlayableCells = playable;
    this.cleanedCells = 0;
    this.grossPrizePoolUsd = BASE_GROSS_PRIZE_POOL_USD;
    this.milestonesReached = [];
    this.isComplete = false;
    this.completedAt = null;
  }

  private loadOrInitialize(): void {
    try {
      if (fs.existsSync(STATE_FILE)) {
        const raw = fs.readFileSync(STATE_FILE, 'utf8');
        const parsed = JSON.parse(raw) as PersistedState;
        const buf = Buffer.from(parsed.gridBase64, 'base64');
        if (buf.length === BITMASK_BYTES && parsed.totalPlayableCells > 0) {
          this.roundId = parsed.roundId || 1;
          this.bitmask = new Uint8Array(buf);
          this.totalPlayableCells = parsed.totalPlayableCells;
          // Recompute exact cleaned cells from bitmask so state is always 100% consistent
          let remainingDust = 0;
          for (let y = 0; y < GRID_SIZE; y++) {
            for (let x = 0; x < GRID_SIZE; x++) {
              if (!isInsideMoon(x, y)) continue;
              const idx = y * GRID_SIZE + x;
              if (((this.bitmask[idx >> 3] >> (idx & 7)) & 1) === 1) {
                remainingDust++;
              }
            }
          }
          this.cleanedCells = Math.max(0, this.totalPlayableCells - remainingDust);
          this.grossPrizePoolUsd = parsed.grossPrizePoolUsd || BASE_GROSS_PRIZE_POOL_USD;
          this.milestonesReached = Array.isArray(parsed.milestonesReached)
            ? parsed.milestonesReached
            : [];
          this.isComplete = Boolean(parsed.isComplete) || remainingDust === 0;
          this.completedAt = parsed.completedAt ?? null;
          this.players.clear();
          if (parsed.players && typeof parsed.players === 'object') {
            for (const [id, p] of Object.entries(parsed.players)) {
              this.players.set(id, {
                id,
                callsign: String(p.callsign || this.generateCallsign()),
                color: String(p.color || AVATAR_COLORS[0]),
                grams: Number(p.grams) || 0,
                credits: Number(p.credits) || 0,
                unlockedTiers:
                  Array.isArray(p.unlockedTiers) && p.unlockedTiers.length > 0
                    ? p.unlockedTiers
                    : [1],
                equippedTier: Number(p.equippedTier) || 1,
                lastActiveAt: Number(p.lastActiveAt) || Date.now(),
              });
            }
          }
          return;
        }
      }
    } catch (err) {
      console.error('Failed to load persisted Moon state, starting fresh:', err);
    }
    this.fillFreshMoon();
    this.saveNow();
  }

  public scheduleSave(): void {
    this.dirty = true;
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      if (this.dirty) {
        this.saveNow();
      }
    }, 1500);
  }

  public saveNow(): void {
    this.dirty = false;
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const playersObj: Record<string, StoredPlayer> = {};
      for (const [id, p] of this.players.entries()) {
        playersObj[id] = p;
      }
      const payload: PersistedState = {
        roundId: this.roundId,
        gridBase64: Buffer.from(this.bitmask).toString('base64'),
        cleanedCells: this.cleanedCells,
        totalPlayableCells: this.totalPlayableCells,
        grossPrizePoolUsd: this.grossPrizePoolUsd,
        milestonesReached: this.milestonesReached,
        isComplete: this.isComplete,
        completedAt: this.completedAt,
        players: playersObj,
      };
      const tmpFile = `${STATE_FILE}.tmp`;
      fs.writeFileSync(tmpFile, JSON.stringify(payload), 'utf8');
      fs.renameSync(tmpFile, STATE_FILE);
    } catch (err) {
      console.error('Error saving Moon state:', err);
    }
  }

  private generateCallsign(): string {
    const existing = new Set(Array.from(this.players.values()).map((p) => p.callsign));
    for (let i = 0; i < 30; i++) {
      const prefix = CALLSIGN_PREFIXES[Math.floor(Math.random() * CALLSIGN_PREFIXES.length)];
      const num = 100 + Math.floor(Math.random() * 900);
      const candidate = `${prefix}-${num}`;
      if (!existing.has(candidate)) return candidate;
    }
    return `LUNAR-${crypto.randomInt(1000, 9999)}`;
  }

  public getOrCreatePlayer(requestedId?: string): StoredPlayer {
    if (
      typeof requestedId === 'string' &&
      requestedId.length >= 8 &&
      requestedId.length <= 64 &&
      this.players.has(requestedId)
    ) {
      const existing = this.players.get(requestedId)!;
      existing.lastActiveAt = Date.now();
      return existing;
    }

    const id =
      typeof requestedId === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(requestedId)
        ? requestedId
        : crypto.randomUUID();
    const color = AVATAR_COLORS[this.players.size % AVATAR_COLORS.length];
    const player: StoredPlayer = {
      id,
      callsign: this.generateCallsign(),
      color,
      grams: 0,
      credits: 0,
      unlockedTiers: [1],
      equippedTier: 1,
      lastActiveAt: Date.now(),
    };
    this.players.set(id, player);
    this.scheduleSave();
    return player;
  }

  public getOnlinePlayerIds(): Set<string> {
    const ids = new Set<string>();
    for (const conn of this.connections.values()) {
      if (conn.playerId && conn.ws.readyState === WebSocket.OPEN) {
        ids.add(conn.playerId);
      }
    }
    return ids;
  }

  public getTotalDustGrams(): number {
    let total = 0;
    for (const p of this.players.values()) {
      total += p.grams;
    }
    return total;
  }

  public getWorldSummary(): WorldSummary {
    const onlineIds = this.getOnlinePlayerIds();
    return {
      roundId: this.roundId,
      cleanedCells: this.cleanedCells,
      totalPlayableCells: this.totalPlayableCells,
      grossPrizePoolUsd: this.grossPrizePoolUsd,
      playerPrizePoolUsd: Number((this.grossPrizePoolUsd * PLAYER_POOL_SHARE_RATIO).toFixed(2)),
      totalDustGrams: this.getTotalDustGrams(),
      milestonesReached: [...this.milestonesReached],
      isComplete: this.isComplete,
      completedAt: this.completedAt,
      onlineCount: onlineIds.size,
    };
  }

  public toPublicPlayer(p: StoredPlayer, onlineIds: Set<string>): PlayerPublicState {
    return {
      id: p.id,
      callsign: p.callsign,
      color: p.color,
      grams: p.grams,
      equippedTier: p.equippedTier,
      online: onlineIds.has(p.id),
    };
  }

  public toSelfPlayer(p: StoredPlayer): PlayerSelfState {
    return {
      id: p.id,
      callsign: p.callsign,
      color: p.color,
      grams: p.grams,
      credits: p.credits,
      unlockedTiers: [...p.unlockedTiers],
      equippedTier: p.equippedTier,
      online: true,
    };
  }

  public getLeaderboard(limit = 50): PlayerPublicState[] {
    const onlineIds = this.getOnlinePlayerIds();
    return Array.from(this.players.values())
      .filter((p) => p.grams > 0 || onlineIds.has(p.id))
      .sort((a, b) => b.grams - a.grams || a.callsign.localeCompare(b.callsign))
      .slice(0, limit)
      .map((p) => this.toPublicPlayer(p, onlineIds));
  }

  public send(ws: WebSocket, msg: ServerMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  public broadcast(msg: ServerMessage, excludeWs?: WebSocket): void {
    const data = JSON.stringify(msg);
    for (const [ws] of this.connections.entries()) {
      if (ws === excludeWs) continue;
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(data);
      }
    }
  }

  private scheduleLeaderboardBroadcast(): void {
    if (this.leaderboardTimer) return;
    this.leaderboardTimer = setTimeout(() => {
      this.leaderboardTimer = null;
      const onlineIds = this.getOnlinePlayerIds();
      this.broadcast({
        type: 'leaderboard:update',
        leaderboard: this.getLeaderboard(),
        totalDustGrams: this.getTotalDustGrams(),
        onlineCount: onlineIds.size,
      });
    }, 300);
  }

  public handleMessage(ws: WebSocket, raw: string): void {
    const conn = this.connections.get(ws);
    if (!conn) return;

    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw) as ClientMessage;
    } catch {
      return;
    }

    if (msg.type === 'join') {
      const player = this.getOrCreatePlayer(msg.playerId);
      conn.playerId = player.id;
      const gridBase64 = Buffer.from(this.bitmask).toString('base64');
      this.send(ws, {
        type: 'world:init',
        gridBase64,
        world: this.getWorldSummary(),
        self: this.toSelfPlayer(player),
        leaderboard: this.getLeaderboard(),
        presences: Array.from(this.presences.values()).filter((p) => p.playerId !== player.id),
      });
      this.scheduleLeaderboardBroadcast();
      return;
    }

    if (!conn.playerId) return;
    const player = this.players.get(conn.playerId);
    if (!player) return;

    if (msg.type === 'cursor') {
      const now = Date.now();
      if (now - conn.lastCursorAt < 35) return;
      conn.lastCursorAt = now;
      const x = Math.max(0, Math.min(GRID_SIZE - 1, Number(msg.x) || 0));
      const y = Math.max(0, Math.min(GRID_SIZE - 1, Number(msg.y) || 0));
      const presence: RemotePresence = {
        playerId: player.id,
        callsign: player.callsign,
        color: player.color,
        x,
        y,
        tier: player.equippedTier,
        active: Boolean(msg.active),
      };
      this.presences.set(player.id, presence);
      this.broadcast({ type: 'player:cursor', presence }, ws);
      return;
    }

    if (msg.type === 'sweep') {
      if (this.isComplete) return;
      const x = Math.max(0, Math.min(GRID_SIZE - 1, Number(msg.x)));
      const y = Math.max(0, Math.min(GRID_SIZE - 1, Number(msg.y)));
      const prevX = Math.max(0, Math.min(GRID_SIZE - 1, Number(msg.prevX)));
      const prevY = Math.max(0, Math.min(GRID_SIZE - 1, Number(msg.prevY)));
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(prevX) || !Number.isFinite(prevY)) {
        return;
      }

      // Clamp segment jump length to avoid abusive teleport strokes across the whole Moon
      const dx = x - prevX;
      const dy = y - prevY;
      const dist = Math.hypot(dx, dy);
      const maxJump = 110;
      const startX = dist > maxJump ? x - (dx / dist) * maxJump : prevX;
      const startY = dist > maxJump ? y - (dy / dist) * maxJump : prevY;

      const tool = getToolByTier(player.equippedTier);
      const { clearedCount } = applySweepCapsule(
        this.bitmask,
        startX,
        startY,
        x,
        y,
        tool.radiusCells
      );

      // Always update presence so others see sweeping movement smoothly
      const presence: RemotePresence = {
        playerId: player.id,
        callsign: player.callsign,
        color: player.color,
        x,
        y,
        tier: player.equippedTier,
        active: true,
      };
      this.presences.set(player.id, presence);

      if (clearedCount === 0) {
        this.broadcast({ type: 'player:cursor', presence }, ws);
        return;
      }

      this.cleanedCells = Math.min(this.totalPlayableCells, this.cleanedCells + clearedCount);
      player.grams += clearedCount;
      player.credits += clearedCount;
      player.lastActiveAt = Date.now();

      // Check cleaning milestones for Live Prize Pool bonuses
      const percentCleaned = (this.cleanedCells / this.totalPlayableCells) * 100;
      let milestoneLabel: string | undefined;
      for (const m of PRIZE_MILESTONES) {
        if (percentCleaned >= m.percent && !this.milestonesReached.includes(m.percent)) {
          this.milestonesReached.push(m.percent);
          this.grossPrizePoolUsd += m.bonusGrossUsd;
          milestoneLabel = `${m.label} (+$${Math.round(m.bonusGrossUsd * PLAYER_POOL_SHARE_RATIO)} pool)`;
        }
      }

      const justCompleted = this.cleanedCells >= this.totalPlayableCells;
      if (justCompleted) {
        this.isComplete = true;
        this.completedAt = Date.now();
      }

      const world = this.getWorldSummary();
      this.broadcast({
        type: 'sweep:applied',
        playerId: player.id,
        callsign: player.callsign,
        color: player.color,
        x,
        y,
        prevX: startX,
        prevY: startY,
        radius: tool.radiusCells,
        tier: player.equippedTier,
        clearedCount,
        world,
        milestoneLabel,
      });

      this.send(ws, {
        type: 'self:update',
        self: this.toSelfPlayer(player),
      });

      this.scheduleLeaderboardBroadcast();

      if (justCompleted) {
        this.saveNow();
        this.broadcast({
          type: 'round:complete',
          world: this.getWorldSummary(),
          leaderboard: this.getLeaderboard(100),
        });
      } else if (milestoneLabel) {
        this.saveNow();
      } else {
        this.scheduleSave();
      }
      return;
    }

    if (msg.type === 'tool:buy') {
      const targetTier = Math.floor(Number(msg.tier));
      if (targetTier < 1 || targetTier > TOOL_TIERS.length) return;
      if (player.unlockedTiers.includes(targetTier)) {
        player.equippedTier = targetTier;
        this.send(ws, { type: 'self:update', self: this.toSelfPlayer(player) });
        return;
      }
      const tool = getToolByTier(targetTier);
      if (player.credits < tool.costCredits) {
        this.send(ws, {
          type: 'error',
          message: `Need ${tool.costCredits.toLocaleString()} credits for ${tool.name}.`,
        });
        return;
      }
      player.credits -= tool.costCredits;
      player.unlockedTiers.push(targetTier);
      player.unlockedTiers.sort((a, b) => a - b);
      player.equippedTier = targetTier;
      player.lastActiveAt = Date.now();

      const presence = this.presences.get(player.id);
      if (presence) {
        presence.tier = targetTier;
        this.broadcast({ type: 'player:cursor', presence }, ws);
      }

      this.send(ws, { type: 'self:update', self: this.toSelfPlayer(player) });
      this.scheduleLeaderboardBroadcast();
      this.saveNow();
      return;
    }

    if (msg.type === 'tool:equip') {
      const targetTier = Math.floor(Number(msg.tier));
      if (!player.unlockedTiers.includes(targetTier)) return;
      player.equippedTier = targetTier;
      player.lastActiveAt = Date.now();
      const presence = this.presences.get(player.id);
      if (presence) {
        presence.tier = targetTier;
        this.broadcast({ type: 'player:cursor', presence }, ws);
      }
      this.send(ws, { type: 'self:update', self: this.toSelfPlayer(player) });
      this.scheduleLeaderboardBroadcast();
      this.scheduleSave();
      return;
    }

    if (msg.type === 'round:reset') {
      if (!this.isComplete) return;
      this.roundId += 1;
      this.fillFreshMoon();

      // Keep active connected players with their callsigns/colors, reset round scores & tools
      const onlineIds = this.getOnlinePlayerIds();
      for (const [id, p] of Array.from(this.players.entries())) {
        if (onlineIds.has(id)) {
          p.grams = 0;
          p.credits = 0;
          p.unlockedTiers = [1];
          p.equippedTier = 1;
          p.lastActiveAt = Date.now();
        } else {
          this.players.delete(id);
        }
      }
      for (const pres of this.presences.values()) {
        pres.tier = 1;
      }

      this.saveNow();
      const gridBase64 = Buffer.from(this.bitmask).toString('base64');
      const world = this.getWorldSummary();
      const leaderboard = this.getLeaderboard();

      for (const [clientWs, clientConn] of this.connections.entries()) {
        if (!clientConn.playerId) continue;
        const clientPlayer = this.players.get(clientConn.playerId);
        if (!clientPlayer) continue;
        this.send(clientWs, {
          type: 'world:reset',
          gridBase64,
          world,
          self: this.toSelfPlayer(clientPlayer),
          leaderboard,
          presences: Array.from(this.presences.values()).filter(
            (p) => p.playerId !== clientPlayer.id
          ),
        });
      }
    }
  }

  public handleDisconnect(ws: WebSocket): void {
    const conn = this.connections.get(ws);
    this.connections.delete(ws);
    if (!conn || !conn.playerId) return;

    // Check if the same playerId still has another tab open
    const stillOnline = Array.from(this.connections.values()).some(
      (c) => c.playerId === conn.playerId && c.ws.readyState === WebSocket.OPEN
    );
    if (!stillOnline) {
      this.presences.delete(conn.playerId);
      const onlineCount = this.getOnlinePlayerIds().size;
      this.broadcast({
        type: 'player:left',
        playerId: conn.playerId,
        onlineCount,
      });
      this.scheduleLeaderboardBroadcast();
    }
  }
}

async function startServer() {
  const app = express();
  app.use(express.json());

  const world = new MoonWorldServer();

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      world: world.getWorldSummary(),
    });
  });

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  wss.on('connection', (ws) => {
    world.connections.set(ws, { ws, playerId: null, lastCursorAt: 0 });

    ws.on('message', (data) => {
      const text = typeof data === 'string' ? data : data.toString('utf8');
      world.handleMessage(ws, text);
    });

    ws.on('close', () => {
      world.handleDisconnect(ws);
    });

    ws.on('error', () => {
      world.handleDisconnect(ws);
    });
  });

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(__dirname, 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const shutdown = () => {
    world.saveNow();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Moon Sweepers server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Moon Sweepers server:', err);
  process.exit(1);
});
