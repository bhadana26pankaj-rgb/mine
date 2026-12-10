export const GRID_SIZE = 400;
export const CHUNK_SIZE = 16;
export const CHUNKS_PER_AXIS = GRID_SIZE / CHUNK_SIZE; // 25
export const BITMASK_BYTES = (GRID_SIZE * GRID_SIZE) / 8; // 20,000 bytes
export const MOON_CENTER = (GRID_SIZE - 1) / 2; // 199.5
export const MOON_RADIUS = 196;
export const MOON_RADIUS_SQ = MOON_RADIUS * MOON_RADIUS;

export const PLAYER_POOL_SHARE_RATIO = 0.6;
export const BASE_GROSS_PRIZE_POOL_USD = 2500;

export interface PrizeMilestone {
  percent: number;
  bonusGrossUsd: number;
  label: string;
}

export const PRIZE_MILESTONES: PrizeMilestone[] = [
  { percent: 25, bonusGrossUsd: 500, label: 'Quarter Moon Unveiled' },
  { percent: 50, bonusGrossUsd: 1000, label: 'Half Moon Cleared' },
  { percent: 75, bonusGrossUsd: 1500, label: 'Three-Quarter Sweep' },
  { percent: 100, bonusGrossUsd: 2500, label: 'Full Lunar Restoration' },
];

export interface ToolTier {
  tier: number;
  name: string;
  powerMultiplier: number;
  radiusCells: number;
  costCredits: number;
  description: string;
}

export const TOOL_TIERS: ToolTier[] = [
  {
    tier: 1,
    name: 'Toothbrush',
    powerMultiplier: 1,
    radiusCells: 0.85,
    costCredits: 0,
    description: 'Fine manual bristles matching exact brush-head precision.',
  },
  {
    tier: 2,
    name: 'Hand Whisk',
    powerMultiplier: 2,
    radiusCells: 1.2,
    costCredits: 25,
    description: 'Doubles swept area with stiff carbon-fiber filaments.',
  },
  {
    tier: 3,
    name: 'Regolith Broom',
    powerMultiplier: 4,
    radiusCells: 1.7,
    costCredits: 85,
    description: 'Compact low-gravity push head for steady crater lanes.',
  },
  {
    tier: 4,
    name: 'Static Duster',
    powerMultiplier: 8,
    radiusCells: 2.4,
    costCredits: 220,
    description: 'Electrostatic charge lifts clinging lunar silt cleanly.',
  },
  {
    tier: 5,
    name: 'Lunar Push-Rake',
    powerMultiplier: 16,
    radiusCells: 3.4,
    costCredits: 520,
    description: 'Twin-blade titanium plow clears wide maria bands.',
  },
  {
    tier: 6,
    name: 'Vacuum Wand',
    powerMultiplier: 32,
    radiusCells: 4.8,
    costCredits: 1150,
    description: 'Pressurized intake cone draws loose sand rapidly.',
  },
  {
    tier: 7,
    name: 'Ion Blower',
    powerMultiplier: 64,
    radiusCells: 6.8,
    costCredits: 2400,
    description: 'Focused plasma stream strips dust off crater rims.',
  },
  {
    tier: 8,
    name: 'Crater Rover',
    powerMultiplier: 128,
    radiusCells: 9.6,
    costCredits: 4900,
    description: 'Autonomous six-wheel sweeper with rotating drums.',
  },
  {
    tier: 9,
    name: 'Orbital Sweeper',
    powerMultiplier: 256,
    radiusCells: 13.6,
    costCredits: 9500,
    description: 'Low-orbit magnetic beam clears entire highland basins.',
  },
  {
    tier: 10,
    name: 'Mega Lunar Harvester',
    powerMultiplier: 512,
    radiusCells: 19.2,
    costCredits: 18000,
    description: 'Maximum 512x swath restores vast lunar seas in seconds.',
  },
];

export function getToolByTier(tier: number): ToolTier {
  const clamped = Math.max(1, Math.min(TOOL_TIERS.length, Math.floor(tier)));
  return TOOL_TIERS[clamped - 1];
}

export function isInsideMoon(x: number, y: number): boolean {
  const dx = x - MOON_CENTER;
  const dy = y - MOON_CENTER;
  return dx * dx + dy * dy <= MOON_RADIUS_SQ;
}

export function getBit(bitmask: Uint8Array, x: number, y: number): boolean {
  if (x < 0 || x >= GRID_SIZE || y < 0 || y >= GRID_SIZE) return false;
  const idx = y * GRID_SIZE + x;
  return ((bitmask[idx >> 3] >> (idx & 7)) & 1) === 1;
}

export function setBit(bitmask: Uint8Array, x: number, y: number, value: boolean): void {
  if (x < 0 || x >= GRID_SIZE || y < 0 || y >= GRID_SIZE) return;
  const idx = y * GRID_SIZE + x;
  if (value) {
    bitmask[idx >> 3] |= 1 << (idx & 7);
  } else {
    bitmask[idx >> 3] &= ~(1 << (idx & 7));
  }
}

export interface SweepCapsuleResult {
  clearedCount: number;
  dirtyChunks: Set<number>;
}

/**
 * Clears all dusty bits along the capsule segment (prevX, prevY) -> (x, y)
 * with the specified cell radius. Returns cleared count and dirty chunk indices.
 */
export function applySweepCapsule(
  bitmask: Uint8Array,
  prevX: number,
  prevY: number,
  x: number,
  y: number,
  radius: number
): SweepCapsuleResult {
  const dirtyChunks = new Set<number>();
  let clearedCount = 0;

  const r = Math.max(0.55, Math.min(60, radius));
  const rSq = r * r;

  const minX = Math.max(0, Math.floor(Math.min(prevX, x) - r));
  const maxX = Math.min(GRID_SIZE - 1, Math.ceil(Math.max(prevX, x) + r));
  const minY = Math.max(0, Math.floor(Math.min(prevY, y) - r));
  const maxY = Math.min(GRID_SIZE - 1, Math.ceil(Math.max(prevY, y) + r));

  const segDx = x - prevX;
  const segDy = y - prevY;
  const segLenSq = segDx * segDx + segDy * segDy;

  for (let cy = minY; cy <= maxY; cy++) {
    const rowOffset = cy * GRID_SIZE;
    const chunkRow = (cy >> 4) * CHUNKS_PER_AXIS;
    for (let cx = minX; cx <= maxX; cx++) {
      const idx = rowOffset + cx;
      const byteIdx = idx >> 3;
      const bitMask = 1 << (idx & 7);
      if ((bitmask[byteIdx] & bitMask) === 0) continue;

      let distSq: number;
      if (segLenSq < 0.0001) {
        const dx = cx - x;
        const dy = cy - y;
        distSq = dx * dx + dy * dy;
      } else {
        let t = ((cx - prevX) * segDx + (cy - prevY) * segDy) / segLenSq;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
        const projX = prevX + t * segDx;
        const projY = prevY + t * segDy;
        const dx = cx - projX;
        const dy = cy - projY;
        distSq = dx * dx + dy * dy;
      }

      if (distSq <= rSq) {
        bitmask[byteIdx] &= ~bitMask;
        clearedCount++;
        dirtyChunks.add(chunkRow + (cx >> 4));
      }
    }
  }

  return { clearedCount, dirtyChunks };
}

export interface PlayerPublicState {
  id: string;
  callsign: string;
  color: string;
  grams: number;
  equippedTier: number;
  online: boolean;
}

export interface PlayerSelfState extends PlayerPublicState {
  credits: number;
  unlockedTiers: number[];
}

export interface RemotePresence {
  playerId: string;
  callsign: string;
  color: string;
  x: number;
  y: number;
  tier: number;
  active: boolean;
}

export interface WorldSummary {
  roundId: number;
  cleanedCells: number;
  totalPlayableCells: number;
  grossPrizePoolUsd: number;
  playerPrizePoolUsd: number;
  totalDustGrams: number;
  milestonesReached: number[];
  isComplete: boolean;
  completedAt: number | null;
  onlineCount: number;
}

// Client -> Server messages
export type ClientMessage =
  | { type: 'join'; playerId?: string }
  | { type: 'sweep'; x: number; y: number; prevX: number; prevY: number }
  | { type: 'cursor'; x: number; y: number; active: boolean }
  | { type: 'tool:buy'; tier: number }
  | { type: 'tool:equip'; tier: number }
  | { type: 'round:reset' };

// Server -> Client messages
export type ServerMessage =
  | {
      type: 'world:init';
      gridBase64: string;
      world: WorldSummary;
      self: PlayerSelfState;
      leaderboard: PlayerPublicState[];
      presences: RemotePresence[];
    }
  | {
      type: 'sweep:applied';
      playerId: string;
      callsign: string;
      color: string;
      x: number;
      y: number;
      prevX: number;
      prevY: number;
      radius: number;
      tier: number;
      clearedCount: number;
      world: WorldSummary;
      milestoneLabel?: string;
    }
  | {
      type: 'self:update';
      self: PlayerSelfState;
    }
  | {
      type: 'leaderboard:update';
      leaderboard: PlayerPublicState[];
      totalDustGrams: number;
      onlineCount: number;
    }
  | {
      type: 'player:cursor';
      presence: RemotePresence;
    }
  | {
      type: 'player:left';
      playerId: string;
      onlineCount: number;
    }
  | {
      type: 'round:complete';
      world: WorldSummary;
      leaderboard: PlayerPublicState[];
    }
  | {
      type: 'world:reset';
      gridBase64: string;
      world: WorldSummary;
      self: PlayerSelfState;
      leaderboard: PlayerPublicState[];
      presences: RemotePresence[];
    }
  | {
      type: 'error';
      message: string;
    };
