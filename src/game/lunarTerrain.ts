import * as THREE from 'three';
import {
  GRID_SIZE,
  MOON_CENTER,
  MOON_RADIUS,
  isInsideMoon,
} from '../shared/protocol';

/**
 * Playable lunar crater basin radius in meters (112m diameter).
 * At 400x400 cells (MOON_RADIUS=196), each cell is ~0.285m wide, so a Tier 1 Toothbrush
 * (0.85 cells) cleans a crisp ~0.24m radius patch matching the actual brush head!
 */
export const WORLD_RADIUS = 56;
/** Outer lunar mountain highlands extend naturally to 245m so the Moon horizon looks vast and real. */
export const TERRAIN_EXTENT = 245;
/** Realistic gentle planetary curvature drop-off. */
const CURVATURE_RADIUS = 480;

interface ProceduralCrater {
  x: number;
  z: number;
  r: number;
  depth: number;
  rimHeight: number;
}

// Authentic multi-scale lunar craters across the walkable basin and majestic distant mountain rims
const CRATERS: ProceduralCrater[] = [
  // Walkable basin craters
  { x: -18, z: -14, r: 11, depth: 1.05, rimHeight: 0.34 },
  { x: 22, z: -19, r: 13.5, depth: 1.25, rimHeight: 0.42 },
  { x: 11, z: 18, r: 9.5, depth: 0.9, rimHeight: 0.3 },
  { x: -26, z: 21, r: 12, depth: 1.15, rimHeight: 0.38 },
  { x: 34, z: 9, r: 10.5, depth: 0.95, rimHeight: 0.32 },
  { x: -6, z: 33, r: 11.5, depth: 1.05, rimHeight: 0.36 },
  { x: -34, z: -26, r: 14, depth: 1.35, rimHeight: 0.45 },
  { x: 3, z: -34, r: 10, depth: 0.9, rimHeight: 0.3 },
  { x: 36, z: -31, r: 12.5, depth: 1.15, rimHeight: 0.4 },
  { x: -38, z: 3, r: 10.5, depth: 0.95, rimHeight: 0.32 },
  { x: 24, z: 36, r: 11.5, depth: 1.05, rimHeight: 0.36 },
  // Fine boot-scale impact pockmarks
  { x: -7, z: 4, r: 3.8, depth: 0.38, rimHeight: 0.14 },
  { x: 7.5, z: -5.5, r: 4.2, depth: 0.42, rimHeight: 0.16 },
  { x: -2, z: -16, r: 4.8, depth: 0.48, rimHeight: 0.17 },
  { x: 14, z: 5, r: 4.5, depth: 0.45, rimHeight: 0.16 },
  { x: -16, z: 8, r: 5.2, depth: 0.52, rimHeight: 0.18 },
  // Distant Apollo-style lunar highland ridges & massive outer craters
  { x: 120, z: 32, r: 46, depth: 6.0, rimHeight: 11.5 },
  { x: -128, z: -28, r: 52, depth: 6.5, rimHeight: 13.0 },
  { x: 24, z: -136, r: 54, depth: 6.8, rimHeight: 14.0 },
  { x: -32, z: 132, r: 48, depth: 6.0, rimHeight: 12.0 },
  { x: 102, z: -102, r: 48, depth: 6.2, rimHeight: 12.5 },
  { x: -106, z: 98, r: 50, depth: 6.4, rimHeight: 11.8 },
  { x: 96, z: 104, r: 50, depth: 6.2, rimHeight: 12.4 },
  { x: -98, z: -106, r: 48, depth: 6.0, rimHeight: 12.2 },
];

export function worldToGrid(wx: number, wz: number): { gx: number; gy: number } {
  return {
    gx: MOON_CENTER + (wx / WORLD_RADIUS) * MOON_RADIUS,
    gy: MOON_CENTER + (wz / WORLD_RADIUS) * MOON_RADIUS,
  };
}

export function gridToWorld(gx: number, gy: number): { wx: number; wz: number } {
  return {
    wx: ((gx - MOON_CENTER) / MOON_RADIUS) * WORLD_RADIUS,
    wz: ((gy - MOON_CENTER) / MOON_RADIUS) * WORLD_RADIUS,
  };
}

export function gridRadiusToWorld(radiusCells: number): number {
  return (radiusCells / MOON_RADIUS) * WORLD_RADIUS;
}

/**
 * Computes realistic lunar terrain height at world (wx, wz):
 * planetary horizon curvature + crisp crater bowls & raised ejecta rims + distant highland mountains.
 */
export function groundHeightAt(wx: number, wz: number): number {
  const distSq = wx * wx + wz * wz;
  const dist = Math.sqrt(distSq);

  // Subtle curved lunar horizon drop-off
  let h = -distSq / (2 * CURVATURE_RADIUS);

  // Rolling lunar regolith terrain
  h +=
    Math.sin(wx * 0.065 + wz * 0.042) * 0.32 +
    Math.cos(wx * 0.048 - wz * 0.078) * 0.28 +
    Math.sin(wx * 0.19 + wz * 0.16) * 0.09;

  // Dramatic outer lunar crater wall massif encircling the walkable valley
  if (dist > WORLD_RADIUS + 4) {
    const t = Math.min(1, (dist - (WORLD_RADIUS + 4)) / 65);
    const angle = Math.atan2(wz, wx);
    const massif =
      1 +
      0.42 * Math.sin(angle * 5 + 0.7) +
      0.28 * Math.cos(angle * 11 - 0.4) +
      0.16 * Math.sin(angle * 19 + 1.2);
    h += t * t * 14.5 * massif;
  }

  for (let i = 0; i < CRATERS.length; i++) {
    const c = CRATERS[i];
    const dx = wx - c.x;
    const dz = wz - c.z;
    const dSq = dx * dx + dz * dz;
    const outerR = c.r * 1.48;
    if (dSq >= outerR * outerR) continue;

    const d = Math.sqrt(dSq);
    const u = d / c.r;
    if (u < 1.0) {
      const bowl = (u * u - 1) * c.depth;
      const rimLift = Math.pow(u, 4) * c.rimHeight;
      h += bowl + rimLift;
    } else {
      const falloff = 1 - (u - 1) / 0.48;
      h += falloff * falloff * c.rimHeight;
    }
  }

  return h;
}

export function groundNormalAt(wx: number, wz: number, target: THREE.Vector3): THREE.Vector3 {
  const eps = 0.35;
  const hL = groundHeightAt(wx - eps, wz);
  const hR = groundHeightAt(wx + eps, wz);
  const hD = groundHeightAt(wx, wz - eps);
  const hU = groundHeightAt(wx, wz + eps);
  return target.set(hL - hR, 2 * eps, hD - hU).normalize();
}

export function grainHash(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) ^ 0x5bf03635;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/**
 * Builds the 400x400 powdery sand-sized lunar dust RGBA lookup table.
 * Warm-pale silty regolith dust creates an unmistakable, tactile contrast against the dark
 * rocky volcanic lunar bedrock revealed beneath each brush stroke.
 */
export function buildRegolithDustLUT(): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(GRID_SIZE * GRID_SIZE * 4);
  for (let y = 0; y < GRID_SIZE; y++) {
    for (let x = 0; x < GRID_SIZE; x++) {
      const idx = (y * GRID_SIZE + x) * 4;
      if (!isInsideMoon(x, y)) {
        lut[idx + 3] = 0;
        continue;
      }

      const micro = grainHash(x, y);
      const med = grainHash(x >> 1, y >> 1);
      const ripple =
        Math.sin(x * 0.08 + y * 0.05) * 8 + Math.cos(x * 0.045 - y * 0.09) * 7;

      const base = 184 + (micro - 0.5) * 44 + (med - 0.5) * 18 + ripple;
      lut[idx] = Math.max(122, Math.min(242, Math.round(base * 1.03)));
      lut[idx + 1] = Math.max(116, Math.min(234, Math.round(base * 0.99)));
      lut[idx + 2] = Math.max(106, Math.min(220, Math.round(base * 0.91)));
      lut[idx + 3] = micro > 0.82 ? 250 : micro < 0.14 ? 222 : 242;
    }
  }
  return lut;
}

/**
 * Creates a displaced circular lunar terrain BufferGeometry with dual UV channels:
 * - `uv` (channel 0): seamlessly tiled world-meter UVs for crisp close-up Apollo soil / thick dust photos
 * - `uv1` (channel 1): exact 1:1 mapping onto the 400x400 server dust bitmask
 */
export function createLunarDiscGeometry(
  radius: number,
  segments: number,
  yOffset = 0,
  uvMode: 'tiled' | 'bitmask' = 'tiled',
  tileMeters = 5.5
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(radius * 2, radius * 2, segments, segments);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const uv1Array = new Float32Array(pos.count * 2);
  const colors = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let z = pos.getZ(i);

    const maxAxis = Math.max(Math.abs(x), Math.abs(z));
    if (maxAxis > 0.0001) {
      const rNorm = maxAxis / radius;
      const len = Math.hypot(x, z);
      const scale = (rNorm * radius) / len;
      x *= scale;
      z *= scale;
    }

    const y = groundHeightAt(x, z) + yOffset;
    pos.setXYZ(i, x, y, z);

    const { gx, gy } = worldToGrid(x, z);
    const bitU = gx / GRID_SIZE;
    const bitV = 1 - gy / GRID_SIZE;
    uv1Array[i * 2] = bitU;
    uv1Array[i * 2 + 1] = bitV;

    if (uvMode === 'bitmask') {
      uv.setXY(i, bitU, bitV);
    } else {
      uv.setXY(i, x / tileMeters, z / tileMeters);
    }

    // Subtle velvety macro shading (soft cool periwinkle depressions, creamy bright crater rims)
    const mareNoise =
      Math.sin(x * 0.035 + z * 0.028) * 0.08 +
      Math.cos(x * 0.022 - z * 0.041) * 0.07;
    const heightShade = THREE.MathUtils.clamp(0.86 + y * 0.022 + mareNoise, 0.72, 1.06);
    colors[i * 3] = heightShade * 0.96;
    colors[i * 3 + 1] = heightShade * 0.98;
    colors[i * 3 + 2] = Math.min(1.08, heightShade * 1.03);
  }

  geo.setAttribute('uv1', new THREE.BufferAttribute(uv1Array, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}
