import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  GRID_SIZE,
  CHUNK_SIZE,
  CHUNKS_PER_AXIS,
  getToolByTier,
  isInsideMoon,
  type RemotePresence,
} from '../shared/protocol';
import {
  WORLD_RADIUS,
  TERRAIN_EXTENT,
  worldToGrid,
  gridToWorld,
  gridRadiusToWorld,
  groundHeightAt,
  groundNormalAt,
  grainHash,
  createLunarDiscGeometry,
} from './lunarTerrain';
import {
  createAstronautRig,
  createFirstPersonArm,
  createToolModel,
  createSolarSystemSky,
  createLunarBouldersInstanced,
  type AstronautRig,
} from './lunarModels';
import { soundEngine } from '../audio/soundEngine';
import {
  buildCustomCharacterFromBuffer,
  clearStoredCustomCharacter,
  getSupportedModelExt,
  loadStoredCustomCharacter,
  saveStoredCustomCharacter,
  updateStoredCharacterYaw,
  type CustomCharacterInfo,
  type LoadedCustomCharacter,
} from './customCharacterLoader';

// Stylized soft-matte clay world uses seamless procedural CanvasTextures (no gritty photo maps)

export interface SweepBurstEvent {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  radius: number;
  clearedCount: number;
  color: string;
}

export interface PlayerPoseInfo {
  gx: number;
  gy: number;
  yaw: number;
}

export interface MoonScene3DHandle {
  syncFullBitmask: (bitmask: Uint8Array) => void;
  markChunksDirty: (chunks: Set<number>) => void;
  spawnSweepBurst: (burst: SweepBurstEvent) => void;
  upsertPresence: (presence: RemotePresence) => void;
  removePresence: (playerId: string) => void;
  setPresences: (list: RemotePresence[]) => void;
  requestPointerLock: () => void;
  exitPointerLock: () => void;
  resetPosition: () => void;
  setVirtualStick: (x: number, y: number) => void;
  setVirtualSweep: (active: boolean) => void;
  triggerJump: () => void;
  loadCustomCharacterFile: (file: File) => Promise<CustomCharacterInfo>;
  rotateCustomCharacter: (deltaRad: number) => Promise<CustomCharacterInfo | null>;
  clearCustomCharacter: () => Promise<void>;
}

interface MoonScene3DProps {
  bitmaskRef: React.MutableRefObject<Uint8Array>;
  equippedTier: number;
  playerColor: string;
  playerCallsign: string;
  isComplete: boolean;
  viewMode: 'fpp' | '3pp';
  autoSweep: boolean;
  drawerOpen: boolean;
  onLocalSweep: (prevX: number, prevY: number, x: number, y: number) => void;
  onCursorMove: (x: number, y: number, active: boolean) => void;
  onPointerLockChange: (locked: boolean) => void;
  onCustomCharacterChange?: (info: CustomCharacterInfo | null) => void;
  playerPoseRef: React.MutableRefObject<PlayerPoseInfo>;
  sceneHandleRef: React.MutableRefObject<MoonScene3DHandle | null>;
}

interface RemoteAstronautState {
  rig: AstronautRig;
  targetX: number;
  targetZ: number;
  renderX: number;
  renderZ: number;
  facingYaw: number;
  walkPhase: number;
  active: boolean;
  tier: number;
  lastUpdated: number;
}

interface DustParticle3D {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

interface SurfaceDustGrain {
  cellIdx: number;
  wx: number;
  wy: number;
  wz: number;
  visible: boolean;
}

// Pre-allocated math helpers outside the render loop (zero GC churn)
const _vecA = new THREE.Vector3();
const _vecCamTarget = new THREE.Vector3();
const _vecCamLook = new THREE.Vector3();
const _vecNormal = new THREE.Vector3();
const _upVec = new THREE.Vector3(0, 1, 0);
const _quatA = new THREE.Quaternion();

const TOP_VIEW_MIN_PITCH = -1.38; // Near-overhead (~79° looking down)
const TOP_VIEW_MAX_PITCH = -0.86; // Elevated top-down (~49° looking down)
const TOP_VIEW_DEFAULT_PITCH = -1.12; // Clean ~64° top-down view

function replaceToolChildren(mount: THREE.Group, tier: number): void {
  while (mount.children.length > 0) {
    const child = mount.children[0];
    mount.remove(child);
    child.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      if (mesh.material) {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        mats.forEach((m) => m.dispose());
      }
    });
  }
  mount.add(createToolModel(tier));
}

/**
 * Generates stylized soft-matte 3D clay sprites:
 * - `!isPuff`: clean, softly shaded spherical kinetic-sand bead with offset top-left highlight
 * - `isPuff`: plush, marshmallow-soft creamy clay powder cloud puff
 */
function createDustGrainSpriteTexture(isPuff: boolean): THREE.CanvasTexture {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const half = size / 2;

  if (isPuff) {
    // Soft plush multi-lobe clay powder puff
    const lobes = [
      { x: half, y: half, r: 22 },
      { x: half - 9, y: half + 4, r: 15 },
      { x: half + 10, y: half + 3, r: 15 },
      { x: half - 4, y: half - 8, r: 14 },
      { x: half + 6, y: half - 7, r: 13 },
    ];
    for (const lobe of lobes) {
      const g = ctx.createRadialGradient(
        lobe.x - lobe.r * 0.2,
        lobe.y - lobe.r * 0.25,
        1,
        lobe.x,
        lobe.y,
        lobe.r
      );
      g.addColorStop(0, 'rgba(202, 206, 214, 0.54)');
      g.addColorStop(0.55, 'rgba(164, 168, 176, 0.26)');
      g.addColorStop(1, 'rgba(136, 140, 148, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(lobe.x, lobe.y, lobe.r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Clean, tactile 3D matte lunar-ash gray dust bead sphere
    const beadR = half * 0.84;
    const grad = ctx.createRadialGradient(
      half - beadR * 0.3,
      half - beadR * 0.34,
      beadR * 0.12,
      half,
      half,
      beadR
    );
    grad.addColorStop(0, 'rgba(218, 221, 226, 1.0)');
    grad.addColorStop(0.52, 'rgba(176, 180, 188, 0.98)');
    grad.addColorStop(0.84, 'rgba(130, 134, 142, 0.94)');
    grad.addColorStop(0.95, 'rgba(108, 112, 120, 0.55)');
    grad.addColorStop(1, 'rgba(108, 112, 120, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(half, half, beadR, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates seamless 512x512 soft-matte sculpted clay Moon bedrock albedo + bump maps.
 * Smooth velvety undulations & pillowy pastel micro-dimples complement the Blue Scarf Character.
 */
function createStylizedClayBedrockTextures(maxAniso: number): {
  colorTex: THREE.CanvasTexture;
  bumpTex: THREE.CanvasTexture;
} {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  // Smooth velvety periwinkle-cream neutral base (tinted cleanly by material color)
  cCtx.fillStyle = '#dce6f7';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#868686';
  bCtx.fillRect(0, 0, size, size);

  // Seamless soft-sculpted clay swell patches (wrapped across all 9 tile neighbors)
  const drawWrapped = (
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    r: number,
    stops: Array<[number, string]>
  ) => {
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const px = cx + ox * size;
        const py = cy + oy * size;
        if (px + r < 0 || px - r > size || py + r < 0 || py - r > size) continue;
        const g = ctx.createRadialGradient(px, py, 0, px, py, r);
        for (const [stop, col] of stops) g.addColorStop(stop, col);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };

  for (let i = 0; i < 28; i++) {
    const cx = grainHash(i * 19 + 3, 101) * size;
    const cy = grainHash(i * 23 + 7, 131) * size;
    const r = 36 + grainHash(i * 11, 157) * 58;
    const raised = i % 2 === 0;
    drawWrapped(cCtx, cx, cy, r, [
      [0, raised ? 'rgba(244, 249, 255, 0.24)' : 'rgba(176, 194, 224, 0.22)'],
      [0.65, raised ? 'rgba(232, 240, 252, 0.08)' : 'rgba(190, 206, 232, 0.08)'],
      [1, 'rgba(220, 230, 247, 0)'],
    ]);
    drawWrapped(bCtx, cx, cy, r, [
      [0, raised ? 'rgba(182, 182, 182, 0.34)' : 'rgba(92, 92, 92, 0.34)'],
      [1, 'rgba(134, 134, 134, 0)'],
    ]);
  }

  // Cute rounded toy-clay crater dimples (smooth pressed-thumb indentations with soft rim)
  for (let i = 0; i < 16; i++) {
    const cx = grainHash(i * 37 + 13, 211) * size;
    const cy = grainHash(i * 41 + 17, 251) * size;
    const r = 16 + grainHash(i * 29, 283) * 28;
    drawWrapped(cCtx, cx, cy, r, [
      [0, 'rgba(162, 182, 216, 0.34)'],
      [0.58, 'rgba(182, 200, 230, 0.16)'],
      [0.82, 'rgba(246, 251, 255, 0.26)'],
      [1, 'rgba(220, 230, 247, 0)'],
    ]);
    drawWrapped(bCtx, cx, cy, r, [
      [0, 'rgba(66, 66, 66, 0.48)'],
      [0.62, 'rgba(105, 105, 105, 0.22)'],
      [0.84, 'rgba(198, 198, 198, 0.36)'],
      [1, 'rgba(134, 134, 134, 0)'],
    ]);
  }

  const colorTex = new THREE.CanvasTexture(colorCanvas);
  colorTex.colorSpace = THREE.SRGBColorSpace;
  colorTex.wrapS = THREE.RepeatWrapping;
  colorTex.wrapT = THREE.RepeatWrapping;
  colorTex.anisotropy = maxAniso;

  const bumpTex = new THREE.CanvasTexture(bumpCanvas);
  bumpTex.wrapS = THREE.RepeatWrapping;
  bumpTex.wrapT = THREE.RepeatWrapping;
  bumpTex.anisotropy = maxAniso;

  return { colorTex, bumpTex };
}

/**
 * Generates seamless 512x512 plush kinetic clay sand albedo + bump maps:
 * Smooth sinusoidal wind-swept pastel sand ripples + tactile rounded micro-sand beads.
 */
function createStylizedKineticSandTextures(maxAniso: number): {
  colorTex: THREE.CanvasTexture;
  bumpTex: THREE.CanvasTexture;
} {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;
  const cImg = cCtx.createImageData(size, size);

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;
  const bImg = bCtx.createImageData(size, size);

  const tau = Math.PI * 2;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // 100% periodic seamless wind-swept kinetic sand dunes
      const warp = Math.sin(tau * (u * 2 + v * 1)) * 0.22 + Math.cos(tau * (u * 1 - v * 2)) * 0.18;
      const duneA = Math.sin(tau * (u * 4 + v * 2) + warp * 3.1);
      const duneB = Math.sin(tau * (u * 2 - v * 3) - warp * 2.0) * 0.45;
      const microRipple = Math.sin(tau * (u * 9 + v * 5) + warp * 1.4) * 0.18;
      const fineGrain = (grainHash(x, y) - 0.5) * 0.14;

      const h = THREE.MathUtils.clamp(0.54 + duneA * 0.17 + duneB * 0.1 + microRipple * 0.06 + fineGrain, 0, 1);
      const idx = (y * size + x) * 4;

      // Richer medium-light matte lunar ash gray dust ramp
      const baseGray = Math.round(142 + h * 46);
      cImg.data[idx] = baseGray;
      cImg.data[idx + 1] = Math.min(255, baseGray + 2);
      cImg.data[idx + 2] = Math.min(255, baseGray + 5);
      cImg.data[idx + 3] = 255;

      const bv = Math.round(62 + h * 165);
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  // Layer plush rounded clay sand beads & tiny pastel speckles (tiled seamlessly)
  const drawDotWrapped = (
    ctx: CanvasRenderingContext2D,
    px: number,
    py: number,
    r: number,
    fill: string
  ) => {
    ctx.fillStyle = fill;
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const dx = px + ox * size;
        const dy = py + oy * size;
        if (dx + r < 0 || dx - r > size || dy + r < 0 || dy - r > size) continue;
        ctx.beginPath();
        ctx.arc(dx, dy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };

  for (let i = 0; i < 650; i++) {
    const px = grainHash(i * 17 + 5, 313) * size;
    const py = grainHash(i * 31 + 11, 353) * size;
    const r = 1.4 + grainHash(i * 13, 389) * 3.1;
    const bright = grainHash(i * 7, 419) > 0.42;
    drawDotWrapped(
      cCtx,
      px,
      py,
      r,
      bright ? 'rgba(210, 214, 220, 0.52)' : 'rgba(108, 112, 120, 0.42)'
    );
    drawDotWrapped(
      bCtx,
      px,
      py,
      r * 1.15,
      bright ? 'rgba(235, 235, 235, 0.42)' : 'rgba(105, 105, 105, 0.3)'
    );
  }

  const colorTex = new THREE.CanvasTexture(colorCanvas);
  colorTex.colorSpace = THREE.SRGBColorSpace;
  colorTex.wrapS = THREE.RepeatWrapping;
  colorTex.wrapT = THREE.RepeatWrapping;
  colorTex.anisotropy = maxAniso;

  const bumpTex = new THREE.CanvasTexture(bumpCanvas);
  bumpTex.wrapS = THREE.RepeatWrapping;
  bumpTex.wrapT = THREE.RepeatWrapping;
  bumpTex.anisotropy = maxAniso;

  return { colorTex, bumpTex };
}

export const MoonScene3D: React.FC<MoonScene3DProps> = ({
  bitmaskRef,
  equippedTier,
  playerColor,
  playerCallsign,
  isComplete,
  viewMode,
  autoSweep,
  drawerOpen,
  onLocalSweep,
  onCursorMove,
  onPointerLockChange,
  onCustomCharacterChange,
  playerPoseRef,
  sceneHandleRef,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const equippedTierRef = useRef(equippedTier);
  const playerColorRef = useRef(playerColor);
  const playerCallsignRef = useRef(playerCallsign);
  const isCompleteRef = useRef(isComplete);
  const viewModeRef = useRef(viewMode);
  const autoSweepRef = useRef(autoSweep);
  const drawerOpenRef = useRef(drawerOpen);
  const onLocalSweepRef = useRef(onLocalSweep);
  const onCursorMoveRef = useRef(onCursorMove);
  const onPointerLockChangeRef = useRef(onPointerLockChange);
  const onCustomCharacterChangeRef = useRef(onCustomCharacterChange);

  equippedTierRef.current = equippedTier;
  playerColorRef.current = playerColor;
  playerCallsignRef.current = playerCallsign;
  isCompleteRef.current = isComplete;
  viewModeRef.current = viewMode;
  autoSweepRef.current = autoSweep;
  drawerOpenRef.current = drawerOpen;
  onLocalSweepRef.current = onLocalSweep;
  onCursorMoveRef.current = onCursorMove;
  onPointerLockChangeRef.current = onPointerLockChange;
  onCustomCharacterChangeRef.current = onCustomCharacterChange;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;
    let disposed = false;

    const isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(window.innerWidth, window.innerHeight);

    const domEl = renderer.domElement;
    domEl.style.display = 'block';
    domEl.style.width = '100%';
    domEl.style.height = '100%';
    domEl.style.touchAction = 'none';
    container.innerHTML = '';
    container.appendChild(domEl);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x020307);
    // Subtle dark-space horizon fade blends far outer lunar edge cleanly into the real black Milky Way sky
    scene.fog = new THREE.FogExp2(0x04060c, 0.0014);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envRT = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(
      64,
      window.innerWidth / window.innerHeight,
      0.06,
      1600
    );
    scene.add(camera);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    // 1. Stylized Soft-Matte Clay Solar System Sky (Velvet Twilight Dome + Pastel Planets + Stars)
    const solarSky = createSolarSystemSky(maxAniso);
    scene.add(solarSky.group);

    // 2. Soft Warm-Key / Cool-Fill Studio Lighting Rig (Cinema4D Clay Diorama Look)
    const sunKeyLight = new THREE.DirectionalLight(0xfff3de, 2.2);
    sunKeyLight.position.copy(solarSky.sunDirection).multiplyScalar(140);
    sunKeyLight.castShadow = !isSoftwareGl;
    sunKeyLight.shadow.mapSize.set(1024, 1024);
    sunKeyLight.shadow.radius = 4;
    sunKeyLight.shadow.camera.near = 10;
    sunKeyLight.shadow.camera.far = 260;
    const shadowSpan = 38;
    sunKeyLight.shadow.camera.left = -shadowSpan;
    sunKeyLight.shadow.camera.right = shadowSpan;
    sunKeyLight.shadow.camera.top = shadowSpan;
    sunKeyLight.shadow.camera.bottom = -shadowSpan;
    sunKeyLight.shadow.bias = -0.0004;
    sunKeyLight.shadow.normalBias = 0.025;
    scene.add(sunKeyLight);
    scene.add(sunKeyLight.target);

    // Soft sky-blue top light with neutral matte-gray ground bounce
    const earthshineLight = new THREE.HemisphereLight(0xa4d8ff, 0x26282c, 0.72);
    scene.add(earthshineLight);

    // Soft cool cyan rim fill from Earth's direction
    const earthBounceLight = new THREE.DirectionalLight(0x88ccff, 0.48);
    earthBounceLight.position.set(120, 80, -200);
    scene.add(earthBounceLight);

    // 3. Matte Gray Lunar Bedrock (Zero light reflection — clean non-reflective neutral lunar gray!)
    const { colorTex: soilColorTex, bumpTex: soilBumpTex } =
      createStylizedClayBedrockTextures(maxAniso);

    const outerTerrainGeo = createLunarDiscGeometry(TERRAIN_EXTENT, 110, -0.05, 'tiled', 11.5);
    const outerTerrainMat = new THREE.MeshPhysicalMaterial({
      map: soilColorTex,
      bumpMap: soilBumpTex,
      bumpScale: 0.16,
      vertexColors: true,
      color: 0x3c3f45,
      roughness: 1.0,
      metalness: 0.0,
      specularIntensity: 0.0,
      envMapIntensity: 0.0,
      sheen: 0.0,
      clearcoat: 0.0,
    });
    const outerTerrainMesh = new THREE.Mesh(outerTerrainGeo, outerTerrainMat);
    outerTerrainMesh.receiveShadow = true;
    scene.add(outerTerrainMesh);

    const playableGeo = createLunarDiscGeometry(WORLD_RADIUS, 144, 0, 'tiled', 5.2);
    const playableMat = new THREE.MeshPhysicalMaterial({
      map: soilColorTex,
      bumpMap: soilBumpTex,
      bumpScale: 0.12,
      vertexColors: true,
      color: 0x303236, // Darker matte lunar gray bedrock so medium-gray dust stands out cleanly!
      roughness: 1.0,
      metalness: 0.0,
      specularIntensity: 0.0,
      envMapIntensity: 0.0,
      sheen: 0.0,
      clearcoat: 0.0,
    });
    const playableMesh = new THREE.Mesh(playableGeo, playableMat);
    playableMesh.receiveShadow = true;
    playableMesh.layers.enable(1);
    scene.add(playableMesh);

    // 4. THICK Multi-Layer Stylized Kinetic Clay Sand Blanket (4 Stacked Non-Reflective Matte Shells)
    // Uses seamless soft-matte sculpted kinetic sand on UV0 + dynamic 400x400 feathered mask on UV1!
    const { colorTex: thickDustColorTex, bumpTex: thickDustBumpTex } =
      createStylizedKineticSandTextures(maxAniso);

    const dustMaskCanvas = document.createElement('canvas');
    dustMaskCanvas.width = GRID_SIZE;
    dustMaskCanvas.height = GRID_SIZE;
    const dustMaskCtx = dustMaskCanvas.getContext('2d')!;
    const dustMaskImageData = dustMaskCtx.createImageData(GRID_SIZE, GRID_SIZE);

    const dustMaskTex = new THREE.CanvasTexture(dustMaskCanvas);
    dustMaskTex.channel = 1; // Samples uv1 (exact 1:1 400x400 bitmask coords)
    dustMaskTex.magFilter = THREE.LinearFilter;
    dustMaskTex.minFilter = THREE.LinearFilter;
    dustMaskTex.generateMipmaps = false;

    // 4 stacked plush medium-gray matte lunar dust shells form a thick beveled edge over the darker gray bedrock!
    const dustShellSpecs = [
      { heightOffset: 0.028, alphaTest: 0.16, tint: 0x7d818a, bumpScale: 0.14 },
      { heightOffset: 0.064, alphaTest: 0.36, tint: 0x90949e, bumpScale: 0.18 },
      { heightOffset: 0.1, alphaTest: 0.58, tint: 0xa3a7b0, bumpScale: 0.22 },
      { heightOffset: 0.136, alphaTest: 0.78, tint: 0xb6bac4, bumpScale: 0.26 },
    ];

    const dustShellMeshes: THREE.Mesh[] = [];
    for (let s = 0; s < dustShellSpecs.length; s++) {
      const spec = dustShellSpecs[s];
      const shellGeo = createLunarDiscGeometry(
        WORLD_RADIUS,
        128,
        spec.heightOffset,
        'tiled',
        4.2 // Smooth sculpted kinetic sand dunes matching the character's clay scale
      );
      const shellMat = new THREE.MeshPhysicalMaterial({
        map: thickDustColorTex,
        bumpMap: thickDustBumpTex,
        bumpScale: spec.bumpScale,
        alphaMap: dustMaskTex,
        color: spec.tint,
        roughness: 1.0,
        metalness: 0.0,
        specularIntensity: 0.0,
        envMapIntensity: 0.0,
        sheen: 0.0,
        clearcoat: 0.0,
        alphaTest: spec.alphaTest,
        transparent: false,
        polygonOffset: true,
        polygonOffsetFactor: -1 - s,
        polygonOffsetUnits: -1 - s,
      });
      const shellMesh = new THREE.Mesh(shellGeo, shellMat);
      shellMesh.receiveShadow = true;
      scene.add(shellMesh);
      dustShellMeshes.push(shellMesh);
    }

    // 5. Real 3D Particulate Dust Grains Sitting Directly ON the Thick Dust Surface (20,000 Grains!)
    // Indexed by 25x25 chunk so clearing any chunk instantly hides & lifts those exact 3D dust particles!
    const SURFACE_GRAIN_COUNT = 20000;
    const surfaceGrains: SurfaceDustGrain[] = [];
    const chunkToGrainIndices: number[][] = Array.from(
      { length: CHUNKS_PER_AXIS * CHUNKS_PER_AXIS },
      () => []
    );

    const surfaceGrainPositions = new Float32Array(SURFACE_GRAIN_COUNT * 3);
    const surfaceGrainColors = new Float32Array(SURFACE_GRAIN_COUNT * 3);
    let builtGrains = 0;
    let seedCursor = 0;

    while (builtGrains < SURFACE_GRAIN_COUNT && seedCursor < SURFACE_GRAIN_COUNT * 4) {
      seedCursor++;
      const u = grainHash(seedCursor * 17 + 3, 29);
      const v = grainHash(seedCursor * 31 + 7, 43);
      const angle = u * Math.PI * 2;
      const rad = Math.sqrt(v) * (WORLD_RADIUS - 0.5);
      const wx = Math.cos(angle) * rad;
      const wz = Math.sin(angle) * rad;
      const { gx, gy } = worldToGrid(wx, wz);
      const cellX = Math.floor(gx);
      const cellY = Math.floor(gy);
      if (
        cellX < 0 ||
        cellX >= GRID_SIZE ||
        cellY < 0 ||
        cellY >= GRID_SIZE ||
        !isInsideMoon(cellX, cellY)
      ) {
        continue;
      }

      const cellIdx = cellY * GRID_SIZE + cellX;
      const chunkIdx = (cellY >> 4) * CHUNKS_PER_AXIS + (cellX >> 4);
      const wy =
        groundHeightAt(wx, wz) + 0.135 + grainHash(seedCursor * 11, 59) * 0.045;

      surfaceGrains.push({ cellIdx, wx, wy, wz, visible: true });
      chunkToGrainIndices[chunkIdx].push(builtGrains);

      surfaceGrainPositions[builtGrains * 3] = wx;
      surfaceGrainPositions[builtGrains * 3 + 1] = wy;
      surfaceGrainPositions[builtGrains * 3 + 2] = wz;

      // Richer medium-gray matte lunar dust bead palette
      const shade = 0.64 + grainHash(seedCursor * 19, 71) * 0.18;
      surfaceGrainColors[builtGrains * 3] = shade * 0.96;
      surfaceGrainColors[builtGrains * 3 + 1] = shade * 0.98;
      surfaceGrainColors[builtGrains * 3 + 2] = Math.min(1, shade * 1.02);
      builtGrains++;
    }

    const grainSpriteTex = createDustGrainSpriteTexture(false);
    const puffSpriteTex = createDustGrainSpriteTexture(true);

    const surfaceGrainGeo = new THREE.BufferGeometry();
    surfaceGrainGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(surfaceGrainPositions, 3)
    );
    surfaceGrainGeo.setAttribute(
      'color',
      new THREE.BufferAttribute(surfaceGrainColors, 3)
    );
    const surfaceGrainMat = new THREE.PointsMaterial({
      map: grainSpriteTex,
      size: 0.16,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      alphaTest: 0.18,
      opacity: 0.94,
      depthWrite: false,
    });
    const surfaceGrainPoints = new THREE.Points(surfaceGrainGeo, surfaceGrainMat);
    surfaceGrainPoints.frustumCulled = false;
    scene.add(surfaceGrainPoints);

    // 6. Dual Dynamic Flying Dust Particle Systems (Crisp Flying Sand Grains + Soft Billowing Powder Clouds)
    const MAX_FLY_GRAINS = 900;
    const flyGrains: DustParticle3D[] = Array.from({ length: MAX_FLY_GRAINS }, () => ({
      active: false,
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 0,
      maxLife: 1,
    }));
    const flyGrainPos = new Float32Array(MAX_FLY_GRAINS * 3);
    const flyGrainCol = new Float32Array(MAX_FLY_GRAINS * 3);
    for (let i = 0; i < MAX_FLY_GRAINS; i++) flyGrainPos[i * 3 + 1] = -999;

    const flyGrainGeo = new THREE.BufferGeometry();
    flyGrainGeo.setAttribute('position', new THREE.BufferAttribute(flyGrainPos, 3));
    flyGrainGeo.setAttribute('color', new THREE.BufferAttribute(flyGrainCol, 3));
    const flyGrainPoints = new THREE.Points(
      flyGrainGeo,
      new THREE.PointsMaterial({
        map: grainSpriteTex,
        size: 0.13,
        sizeAttenuation: true,
        vertexColors: true,
        transparent: true,
        opacity: 0.94,
        depthWrite: false,
      })
    );
    flyGrainPoints.frustumCulled = false;
    scene.add(flyGrainPoints);
    let nextFlyGrainIdx = 0;

    const MAX_PUFFS = 320;
    const dustPuffs: DustParticle3D[] = Array.from({ length: MAX_PUFFS }, () => ({
      active: false,
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 0,
      maxLife: 1,
    }));
    const puffPos = new Float32Array(MAX_PUFFS * 3);
    const puffCol = new Float32Array(MAX_PUFFS * 3);
    for (let i = 0; i < MAX_PUFFS; i++) puffPos[i * 3 + 1] = -999;

    const puffGeo = new THREE.BufferGeometry();
    puffGeo.setAttribute('position', new THREE.BufferAttribute(puffPos, 3));
    puffGeo.setAttribute('color', new THREE.BufferAttribute(puffCol, 3));
    const puffPoints = new THREE.Points(
      puffGeo,
      new THREE.PointsMaterial({
        map: puffSpriteTex,
        size: 0.72,
        sizeAttenuation: true,
        vertexColors: true,
        transparent: true,
        opacity: 0.68,
        depthWrite: false,
      })
    );
    puffPoints.frustumCulled = false;
    scene.add(puffPoints);
    let nextPuffIdx = 0;

    const launchSingleDustGrain = (wx: number, wy: number, wz: number, boost = 1) => {
      const p = flyGrains[nextFlyGrainIdx];
      const idx = nextFlyGrainIdx;
      nextFlyGrainIdx = (nextFlyGrainIdx + 1) % MAX_FLY_GRAINS;
      const ang = Math.random() * Math.PI * 2;
      p.active = true;
      p.x = wx;
      p.y = wy;
      p.z = wz;
      p.vx = Math.cos(ang) * (0.35 + Math.random() * 1.15) * boost;
      p.vz = Math.sin(ang) * (0.35 + Math.random() * 1.15) * boost;
      p.vy = (0.75 + Math.random() * 1.45) * boost;
      p.life = 0;
      p.maxLife = 0.55 + Math.random() * 0.65;

      const shade = 0.66 + Math.random() * 0.16;
      flyGrainCol[idx * 3] = shade * 0.96;
      flyGrainCol[idx * 3 + 1] = shade * 0.98;
      flyGrainCol[idx * 3 + 2] = Math.min(1, shade * 1.02);
      (flyGrainGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    };

    const launchDustPuff = (wx: number, wy: number, wz: number, spread = 0.25) => {
      const p = dustPuffs[nextPuffIdx];
      const idx = nextPuffIdx;
      nextPuffIdx = (nextPuffIdx + 1) % MAX_PUFFS;
      const ang = Math.random() * Math.PI * 2;
      p.active = true;
      p.x = wx + Math.cos(ang) * Math.random() * spread;
      p.y = wy + 0.08;
      p.z = wz + Math.sin(ang) * Math.random() * spread;
      p.vx = Math.cos(ang) * (0.18 + Math.random() * 0.45);
      p.vz = Math.sin(ang) * (0.18 + Math.random() * 0.45);
      p.vy = 0.35 + Math.random() * 0.55;
      p.life = 0;
      p.maxLife = 0.65 + Math.random() * 0.55;

      const shade = 0.68 + Math.random() * 0.14;
      puffCol[idx * 3] = shade * 0.97;
      puffCol[idx * 3 + 1] = shade * 0.98;
      puffCol[idx * 3 + 2] = Math.min(1, shade * 1.01);
      (puffGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    };

    const spawnParticles3D = (burst: SweepBurstEvent) => {
      const { wx, wz } = gridToWorld(burst.x, burst.y);
      const baseY = groundHeightAt(wx, wz) + 0.12;
      const worldR = Math.min(7, gridRadiusToWorld(burst.radius));
      const grainCount = Math.min(34, Math.max(6, Math.ceil(Math.sqrt(burst.clearedCount) * 2.8)));
      const puffCount = Math.min(9, Math.max(2, Math.ceil(Math.sqrt(burst.clearedCount) * 0.7)));
      const boost = Math.min(1.65, 0.75 + worldR * 0.25);

      for (let i = 0; i < grainCount; i++) {
        const ang = Math.random() * Math.PI * 2;
        const d = Math.random() * worldR * 0.85;
        launchSingleDustGrain(
          wx + Math.cos(ang) * d,
          baseY + Math.random() * 0.08,
          wz + Math.sin(ang) * d,
          boost
        );
      }
      for (let i = 0; i < puffCount; i++) {
        launchDustPuff(wx, baseY, wz, Math.max(0.18, worldR * 0.75));
      }
    };

    // Helper: compute thick beveled dust alpha value from bitmask neighborhood (0..255)
    // Neighboring cleaned cells soften the edge so our 4 stacked shells form a genuine 3D thick dust ridge!
    const computeThickMaskValue = (bitmask: Uint8Array, x: number, y: number): number => {
      const idx = y * GRID_SIZE + x;
      const isDusty = ((bitmask[idx >> 3] >> (idx & 7)) & 1) === 1;
      if (!isDusty) return 0;

      // Count dusty immediate 4-neighbors to bevel thick dust walls cleanly
      let nCount = 0;
      if (x > 0 && ((bitmask[(idx - 1) >> 3] >> ((idx - 1) & 7)) & 1) === 1) nCount++;
      if (x < GRID_SIZE - 1 && ((bitmask[(idx + 1) >> 3] >> ((idx + 1) & 7)) & 1) === 1) nCount++;
      if (y > 0 && ((bitmask[(idx - GRID_SIZE) >> 3] >> ((idx - GRID_SIZE) & 7)) & 1) === 1) nCount++;
      if (y < GRID_SIZE - 1 && ((bitmask[(idx + GRID_SIZE) >> 3] >> ((idx + GRID_SIZE) & 7)) & 1) === 1)
        nCount++;

      const jitter = Math.round((grainHash(x, y) - 0.5) * 42);
      if (nCount === 4) {
        return Math.min(255, Math.max(205, 240 + jitter));
      }
      if (nCount === 3) {
        return Math.min(235, Math.max(130, 178 + jitter));
      }
      if (nCount === 2) {
        return Math.min(180, Math.max(85, 128 + jitter));
      }
      return Math.min(130, Math.max(52, 86 + jitter));
    };

    const refreshChunk = (chunkIdx: number, bitmask: Uint8Array, liftClearedParticles: boolean) => {
      const chunkX = chunkIdx % CHUNKS_PER_AXIS;
      const chunkY = Math.floor(chunkIdx / CHUNKS_PER_AXIS);
      // Expand update by 1 cell border so neighbor edge bevels stay seamless across chunks
      const startX = Math.max(0, chunkX * CHUNK_SIZE - 1);
      const endX = Math.min(GRID_SIZE - 1, (chunkX + 1) * CHUNK_SIZE);
      const startY = Math.max(0, chunkY * CHUNK_SIZE - 1);
      const endY = Math.min(GRID_SIZE - 1, (chunkY + 1) * CHUNK_SIZE);
      const data = dustMaskImageData.data;

      for (let y = startY; y <= endY; y++) {
        const rowOffset = y * GRID_SIZE;
        for (let x = startX; x <= endX; x++) {
          const val = computeThickMaskValue(bitmask, x, y);
          const pIdx = (rowOffset + x) * 4;
          data[pIdx] = val;
          data[pIdx + 1] = val;
          data[pIdx + 2] = val;
          data[pIdx + 3] = 255;
        }
      }
      dustMaskCtx.putImageData(
        dustMaskImageData,
        0,
        0,
        startX,
        startY,
        endX - startX + 1,
        endY - startY + 1
      );
      dustMaskTex.needsUpdate = true;

      // Update 3D surface dust grain particles in this chunk — any freshly swept particle lifts off!
      const grainIndices = chunkToGrainIndices[chunkIdx];
      let grainPosChanged = false;
      for (let i = 0; i < grainIndices.length; i++) {
        const gi = grainIndices[i];
        const g = surfaceGrains[gi];
        const isDusty = ((bitmask[g.cellIdx >> 3] >> (g.cellIdx & 7)) & 1) === 1;
        if (g.visible && !isDusty) {
          g.visible = false;
          surfaceGrainPositions[gi * 3 + 1] = -999;
          grainPosChanged = true;
          if (liftClearedParticles) {
            launchSingleDustGrain(g.wx, g.wy, g.wz, 1.0);
          }
        } else if (!g.visible && isDusty) {
          g.visible = true;
          surfaceGrainPositions[gi * 3 + 1] = g.wy;
          grainPosChanged = true;
        }
      }
      if (grainPosChanged) {
        (surfaceGrainGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      }
    };

    const refreshAllChunks = (bitmask: Uint8Array) => {
      const data = dustMaskImageData.data;
      for (let y = 0; y < GRID_SIZE; y++) {
        const rowOffset = y * GRID_SIZE;
        for (let x = 0; x < GRID_SIZE; x++) {
          const val = computeThickMaskValue(bitmask, x, y);
          const pIdx = (rowOffset + x) * 4;
          data[pIdx] = val;
          data[pIdx + 1] = val;
          data[pIdx + 2] = val;
          data[pIdx + 3] = 255;
        }
      }
      dustMaskCtx.putImageData(dustMaskImageData, 0, 0);
      dustMaskTex.needsUpdate = true;

      for (let gi = 0; gi < surfaceGrains.length; gi++) {
        const g = surfaceGrains[gi];
        const isDusty = ((bitmask[g.cellIdx >> 3] >> (g.cellIdx & 7)) & 1) === 1;
        g.visible = isDusty;
        surfaceGrainPositions[gi * 3 + 1] = isDusty ? g.wy : -999;
      }
      (surfaceGrainGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    };
    refreshAllChunks(bitmaskRef.current);

    // 7. Realistic Textured Lunar Basalt Boulders & Subtle Crater Basin Perimeter
    const boulders = createLunarBouldersInstanced(maxAniso);
    scene.add(boulders);

    const perimeterRingGeo = new THREE.RingGeometry(WORLD_RADIUS - 0.16, WORLD_RADIUS + 0.16, 112);
    perimeterRingGeo.rotateX(-Math.PI / 2);
    const perimPos = perimeterRingGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < perimPos.count; i++) {
      const px = perimPos.getX(i);
      const pz = perimPos.getZ(i);
      perimPos.setY(i, groundHeightAt(px, pz) + 0.15);
    }
    scene.add(
      new THREE.Mesh(
        perimeterRingGeo,
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.24,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      )
    );

    // 8. First-Person Held Tool Viewmodel (kept hidden in locked Top View)
    const fpToolHolder = new THREE.Group();
    fpToolHolder.position.set(0.31, -0.29, -0.5);
    fpToolHolder.visible = false;
    camera.add(fpToolHolder);
    fpToolHolder.add(createFirstPersonArm());
    const fpToolSlot = new THREE.Group();
    fpToolHolder.add(fpToolSlot);
    let currentFpTier = -1;

    const syncFirstPersonTool = (tier: number) => {
      if (tier === currentFpTier) return;
      currentFpTier = tier;
      replaceToolChildren(fpToolSlot, tier);
    };
    syncFirstPersonTool(equippedTierRef.current);

    // 9. Local Blue Scarf Character (plus optional custom uploaded model!)
    const localRig = createAstronautRig(
      playerCallsignRef.current || 'YOU',
      playerColorRef.current || '#38BDF8',
      equippedTierRef.current,
      false
    );
    localRig.group.visible = true;
    // Hide the rig's built-in static ring so our dynamic sloped targetRingMesh leads cleanly
    localRig.sweepRing.visible = false;
    scene.add(localRig.group);

    let customCharacter: LoadedCustomCharacter | null = null;
    let customCharTier = -1;

    const syncCustomCharacterTool = (tier: number) => {
      if (!customCharacter || customCharTier === tier) return;
      customCharTier = tier;
      replaceToolChildren(customCharacter.toolMount, tier);
    };

    const mountCustomCharacter = (loaded: LoadedCustomCharacter | null) => {
      if (customCharacter) {
        scene.remove(customCharacter.root);
        customCharacter.dispose();
        customCharacter = null;
      }
      customCharTier = -1;
      if (loaded) {
        customCharacter = loaded;
        customCharacter.root.visible = true;
        scene.add(customCharacter.root);
        syncCustomCharacterTool(equippedTierRef.current);
      }
      onCustomCharacterChangeRef.current?.(customCharacter ? { ...customCharacter.info } : null);
    };

    // Auto-restore saved custom 3D character from browser IndexedDB on page load
    void (async () => {
      const saved = await loadStoredCustomCharacter();
      if (!saved || disposed) return;
      try {
        const loaded = await buildCustomCharacterFromBuffer(
          saved.name,
          saved.ext,
          saved.buffer,
          saved.yawOffsetRad || 0,
          !isSoftwareGl
        );
        if (disposed) {
          loaded.dispose();
          return;
        }
        mountCustomCharacter(loaded);
      } catch {
        // Ignore corrupted stored asset and fall back gracefully to Apollo astronaut
      }
    })();

    // 10. Ground Precision Brush Target Ring (Rests right on top of the thick dust where the tool scrubs!)
    const targetRingGeo = new THREE.RingGeometry(0.84, 1.0, 48);
    targetRingGeo.rotateX(-Math.PI / 2);
    const targetRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const targetRingMesh = new THREE.Mesh(targetRingGeo, targetRingMat);
    scene.add(targetRingMesh);

    const targetFillGeo = new THREE.CircleGeometry(0.84, 48);
    targetFillGeo.rotateX(-Math.PI / 2);
    const targetFillMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    targetRingMesh.add(new THREE.Mesh(targetFillGeo, targetFillMat));

    // 11. Remote Multiplayer Astronauts
    const remoteAstronauts = new Map<string, RemoteAstronautState>();

    const upsertRemoteAstronaut = (p: RemotePresence) => {
      const { wx, wz } = gridToWorld(p.x, p.y);
      const existing = remoteAstronauts.get(p.playerId);
      if (existing) {
        existing.targetX = wx;
        existing.targetZ = wz;
        existing.active = p.active;
        existing.lastUpdated = performance.now();
        if (existing.tier !== p.tier) {
          existing.tier = p.tier;
          replaceToolChildren(existing.rig.toolMount, p.tier);
          const ringR = Math.max(0.24, gridRadiusToWorld(getToolByTier(p.tier).radiusCells));
          existing.rig.sweepRing.scale.set(ringR, 1, ringR);
        }
      } else {
        const rig = createAstronautRig(p.callsign, p.color, p.tier, true);
        const wy = groundHeightAt(wx, wz);
        rig.group.position.set(wx, wy, wz);
        const ringR = Math.max(0.24, gridRadiusToWorld(getToolByTier(p.tier).radiusCells));
        rig.sweepRing.scale.set(ringR, 1, ringR);
        scene.add(rig.group);
        remoteAstronauts.set(p.playerId, {
          rig,
          targetX: wx,
          targetZ: wz,
          renderX: wx,
          renderZ: wz,
          facingYaw: 0,
          walkPhase: Math.random() * Math.PI * 2,
          active: p.active,
          tier: p.tier,
          lastUpdated: performance.now(),
        });
      }
    };

    const removeRemoteAstronaut = (playerId: string) => {
      const existing = remoteAstronauts.get(playerId);
      if (!existing) return;
      scene.remove(existing.rig.group);
      remoteAstronauts.delete(playerId);
    };

    // 12. Player Character & Locked Smooth Overhead Top-View Camera State
    const startGroundY = groundHeightAt(0, 6);
    const player = {
      x: 0,
      y: startGroundY,
      z: 6,
      vy: 0,
      grounded: true,
      cameraYaw: -0.18,
      cameraPitch: TOP_VIEW_DEFAULT_PITCH, // Locked overhead top-down view (~64° looking down)
      characterYaw: -0.18,
      tppDistance: 6.2,
      targetTppDistance: 6.2,
      camFocusX: 0,
      camFocusY: startGroundY + 0.45,
      camFocusZ: 6,
      walkPhase: 0,
      stepSoundAccum: 0,
      sweepAnimPhase: 0,
      sweepBlend: 0,
      smoothWalkHop: 0,
      squashY: 1.0,
      squashVel: 0,
      toolSwapScale: 1.0,
      toolSwapVel: 0,
      turnRate: 0,
      moveBlend: 0,
      hasPrevSweep: false,
      prevSweepGx: 200,
      prevSweepGy: 200,
      lastSweepEmit: 0,
      lastCursorEmit: 0,
    };

    // Initialize camera cleanly in overhead Top View on frame 0 so there is zero jump
    {
      const cosInitPitch = Math.cos(player.cameraPitch);
      const sinInitPitch = Math.sin(player.cameraPitch);
      camera.position.set(
        player.x + Math.sin(player.cameraYaw) * player.tppDistance * cosInitPitch,
        player.y + 0.65 - sinInitPitch * player.tppDistance,
        player.z + Math.cos(player.cameraYaw) * player.tppDistance * cosInitPitch
      );
      camera.lookAt(player.camFocusX, player.camFocusY, player.camFocusZ);
    }

    const keysDown = new Set<string>();
    let pointerLocked = false;
    let mouseSweeping = false;
    let mouseDragLooking = false;
    let lastDragX = 0;
    let lastDragY = 0;
    let virtualMoveX = 0;
    let virtualMoveY = 0;
    let virtualSweeping = false;

    let lookTouchId: number | null = null;
    let lookTouchX = 0;
    let lookTouchY = 0;

    sceneHandleRef.current = {
      syncFullBitmask: (bm) => refreshAllChunks(bm),
      markChunksDirty: (chunks) => {
        const bm = bitmaskRef.current;
        for (const cIdx of chunks) {
          refreshChunk(cIdx, bm, true);
        }
      },
      spawnSweepBurst: (burst) => spawnParticles3D(burst),
      upsertPresence: (p) => upsertRemoteAstronaut(p),
      removePresence: (id) => removeRemoteAstronaut(id),
      setPresences: (list) => {
        for (const id of Array.from(remoteAstronauts.keys())) {
          removeRemoteAstronaut(id);
        }
        for (const p of list) {
          upsertRemoteAstronaut(p);
        }
      },
      requestPointerLock: () => {
        try {
          domEl.requestPointerLock?.();
        } catch {
          // Fallback seamlessly to drag-look
        }
      },
      exitPointerLock: () => {
        if (document.pointerLockElement === domEl) {
          document.exitPointerLock?.();
        }
      },
      resetPosition: () => {
        player.x = 0;
        player.z = 6;
        player.y = groundHeightAt(0, 6);
        player.vy = 0;
        player.grounded = true;
        player.cameraYaw = -0.18;
        player.characterYaw = -0.18;
        player.cameraPitch = TOP_VIEW_DEFAULT_PITCH;
        player.camFocusX = player.x;
        player.camFocusY = player.y + 0.45;
        player.camFocusZ = player.z;
      },
      setVirtualStick: (x, y) => {
        virtualMoveX = x;
        virtualMoveY = y;
      },
      setVirtualSweep: (active) => {
        virtualSweeping = active;
        if (!active) player.hasPrevSweep = false;
      },
      triggerJump: () => {
        if (player.grounded) {
          player.vy = 3.2;
          player.grounded = false;
          player.squashY = 1.24;
          player.squashVel = 1.6;
          soundEngine.playFootstep();
        }
      },
      loadCustomCharacterFile: async (file: File) => {
        const ext = getSupportedModelExt(file.name);
        if (!ext) {
          throw new Error('Unsupported format. Please choose a .fbx, .glb, .gltf, or .obj file.');
        }
        const buffer = await file.arrayBuffer();
        const loaded = await buildCustomCharacterFromBuffer(
          file.name,
          ext,
          buffer,
          0,
          !isSoftwareGl
        );
        if (disposed) {
          loaded.dispose();
          return loaded.info;
        }
        mountCustomCharacter(loaded);
        await saveStoredCustomCharacter({
          name: file.name,
          ext,
          buffer,
          yawOffsetRad: 0,
          savedAt: Date.now(),
        });
        return { ...loaded.info };
      },
      rotateCustomCharacter: async (deltaRad: number) => {
        if (!customCharacter) return null;
        customCharacter.yawOffsetRad =
          (customCharacter.yawOffsetRad + deltaRad) % (Math.PI * 2);
        customCharacter.modelPivot.rotation.y = customCharacter.yawOffsetRad;
        const deg =
          (((Math.round((customCharacter.yawOffsetRad * 180) / Math.PI) % 360) + 360) % 360);
        customCharacter.info.yawOffsetDeg = deg;
        await updateStoredCharacterYaw(customCharacter.yawOffsetRad);
        const infoCopy = { ...customCharacter.info };
        onCustomCharacterChangeRef.current?.(infoCopy);
        return infoCopy;
      },
      clearCustomCharacter: async () => {
        mountCustomCharacter(null);
        await clearStoredCustomCharacter();
      },
    };

    const handlePointerLockChange = () => {
      pointerLocked = document.pointerLockElement === domEl;
      onPointerLockChangeRef.current(pointerLocked);
      if (!pointerLocked) {
        mouseSweeping = false;
        player.hasPrevSweep = false;
      }
    };

    const handleMouseDown = (e: MouseEvent) => {
      if (drawerOpenRef.current || isCompleteRef.current) return;
      soundEngine.unlock();

      if (e.button === 2) {
        mouseDragLooking = true;
        lastDragX = e.clientX;
        lastDragY = e.clientY;
        return;
      }

      if (e.button === 0) {
        mouseSweeping = true;
        lastDragX = e.clientX;
        lastDragY = e.clientY;
      }
    };

    const handleMouseMove = (e: MouseEvent) => {
      if (drawerOpenRef.current) return;
      if (pointerLocked) {
        player.cameraYaw -= e.movementX * 0.0022;
        player.cameraPitch = THREE.MathUtils.clamp(
          player.cameraPitch - e.movementY * 0.0018,
          TOP_VIEW_MIN_PITCH,
          TOP_VIEW_MAX_PITCH
        );
      } else if (mouseDragLooking || (mouseSweeping && e.shiftKey)) {
        const dx = e.clientX - lastDragX;
        const dy = e.clientY - lastDragY;
        lastDragX = e.clientX;
        lastDragY = e.clientY;
        player.cameraYaw -= dx * 0.0042;
        player.cameraPitch = THREE.MathUtils.clamp(
          player.cameraPitch - dy * 0.0032,
          TOP_VIEW_MIN_PITCH,
          TOP_VIEW_MAX_PITCH
        );
      }
    };

    const handleMouseUp = (e: MouseEvent) => {
      if (e.button === 0) {
        mouseSweeping = false;
        player.hasPrevSweep = false;
      }
      if (e.button === 2) {
        mouseDragLooking = false;
      }
    };

    const handleWheel = (e: WheelEvent) => {
      if (drawerOpenRef.current) return;
      e.preventDefault();
      player.targetTppDistance = THREE.MathUtils.clamp(
        player.targetTppDistance + e.deltaY * 0.0045,
        3.4,
        13.5
      );
    };

    const handleContextMenu = (e: MouseEvent) => e.preventDefault();

    const handleTouchStart = (e: TouchEvent) => {
      if (drawerOpenRef.current || isCompleteRef.current) return;
      soundEngine.unlock();
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (lookTouchId === null) {
          lookTouchId = t.identifier;
          lookTouchX = t.clientX;
          lookTouchY = t.clientY;
        }
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (lookTouchId === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.identifier === lookTouchId) {
          const dx = t.clientX - lookTouchX;
          const dy = t.clientY - lookTouchY;
          lookTouchX = t.clientX;
          lookTouchY = t.clientY;
          player.cameraYaw -= dx * 0.0052;
          player.cameraPitch = THREE.MathUtils.clamp(
            player.cameraPitch - dy * 0.0036,
            TOP_VIEW_MIN_PITCH,
            TOP_VIEW_MAX_PITCH
          );
          break;
        }
      }
    };

    const handleTouchEnd = (e: TouchEvent) => {
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === lookTouchId) {
          lookTouchId = null;
        }
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      soundEngine.unlock();
      const code = e.code;
      if (
        [
          'KeyW',
          'KeyA',
          'KeyS',
          'KeyD',
          'ArrowUp',
          'ArrowDown',
          'ArrowLeft',
          'ArrowRight',
          'KeyQ',
          'KeyE',
          'ShiftLeft',
          'ShiftRight',
          'Space',
        ].includes(code)
      ) {
        if (code === 'Space' && !e.repeat && player.grounded && !isCompleteRef.current) {
          player.vy = 3.2;
          player.grounded = false;
          player.squashY = 1.24;
          player.squashVel = 1.6;
          soundEngine.playFootstep();
        }
        keysDown.add(code);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      keysDown.delete(e.code);
    };

    const handleResize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    const handleContextLost = (e: Event) => {
      e.preventDefault();
    };

    document.addEventListener('pointerlockchange', handlePointerLockChange);
    domEl.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    domEl.addEventListener('wheel', handleWheel, { passive: false });
    domEl.addEventListener('contextmenu', handleContextMenu);
    domEl.addEventListener('touchstart', handleTouchStart, { passive: true });
    domEl.addEventListener('touchmove', handleTouchMove, { passive: true });
    domEl.addEventListener('touchend', handleTouchEnd);
    domEl.addEventListener('touchcancel', handleTouchEnd);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('resize', handleResize);
    domEl.addEventListener('webglcontextlost', handleContextLost);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let frameId = 0;
    let lastNow = performance.now();

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (disposed) return;

      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;

      const activeTier = equippedTierRef.current;
      syncFirstPersonTool(activeTier);
      if (customCharacter && customCharTier !== activeTier) {
        syncCustomCharacterTool(activeTier);
        player.toolSwapScale = 0.25;
        player.toolSwapVel = 7.2;
      }
      if (localRig.currentTier !== activeTier) {
        localRig.currentTier = activeTier;
        replaceToolChildren(localRig.toolMount, activeTier);
        // Satisfying elastic pop animation so upgrading/downgrading tools is unmistakable!
        player.toolSwapScale = 0.25;
        player.toolSwapVel = 7.2;
      }

      // Smooth spring for tool-swap pop scale back to resting 1.0
      const toolSpringForce = (1.0 - player.toolSwapScale) * 165 - player.toolSwapVel * 16;
      player.toolSwapVel += toolSpringForce * dt;
      player.toolSwapScale = THREE.MathUtils.clamp(
        player.toolSwapScale + player.toolSwapVel * dt,
        0.2,
        1.28
      );
      localRig.toolMount.scale.setScalar(1.22 * player.toolSwapScale);
      if (customCharacter) {
        customCharacter.toolMount.scale.setScalar(player.toolSwapScale);
      }

      if (keysDown.has('KeyQ')) player.cameraYaw += 1.9 * dt;
      if (keysDown.has('KeyE')) player.cameraYaw -= 1.9 * dt;

      let moveForward = 0;
      let moveRight = 0;
      if (keysDown.has('KeyW') || keysDown.has('ArrowUp')) moveForward += 1;
      if (keysDown.has('KeyS') || keysDown.has('ArrowDown')) moveForward -= 1;
      if (keysDown.has('KeyD') || keysDown.has('ArrowRight')) moveRight += 1;
      if (keysDown.has('KeyA') || keysDown.has('ArrowLeft')) moveRight -= 1;

      moveRight += virtualMoveX;
      moveForward -= virtualMoveY;

      const moveMag = Math.hypot(moveForward, moveRight);
      const isMoving = moveMag > 0.05 && !isCompleteRef.current;
      const isSprinting = keysDown.has('ShiftLeft') || keysDown.has('ShiftRight');

      const wantsSweep =
        !isCompleteRef.current &&
        !drawerOpenRef.current &&
        (mouseSweeping || virtualSweeping || (autoSweepRef.current && isMoving));

      const sinCam = Math.sin(player.cameraYaw);
      const cosCam = Math.cos(player.cameraYaw);

      if (isMoving) {
        const normF = moveForward / Math.max(1, moveMag);
        const normR = moveRight / Math.max(1, moveMag);
        const baseWalkSpeed = (isSprinting ? 7.8 : 4.4) + (activeTier - 1) * 0.42;

        const vx = (-sinCam * normF + cosCam * normR) * baseWalkSpeed;
        const vz = (-cosCam * normF - sinCam * normR) * baseWalkSpeed;

        player.x += vx * dt;
        player.z += vz * dt;

        const distFromCenter = Math.hypot(player.x, player.z);
        const maxWalkR = WORLD_RADIUS - 1.2;
        if (distFromCenter > maxWalkR) {
          player.x = (player.x / distFromCenter) * maxWalkR;
          player.z = (player.z / distFromCenter) * maxWalkR;
        }

        // Smoothly rotate character toward movement direction (or camera aim when manually scrubbing)
        const manualScrub = mouseSweeping || virtualSweeping;
        const targetCharYaw = manualScrub
          ? player.cameraYaw
          : Math.atan2(-vx, -vz);
        let yawDiff = targetCharYaw - player.characterYaw;
        while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
        while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
        const yawStep = yawDiff * Math.min(1, dt * 13);
        player.characterYaw += yawStep;
        player.turnRate = THREE.MathUtils.damp(
          player.turnRate,
          THREE.MathUtils.clamp(yawDiff, -1.2, 1.2),
          10,
          dt
        );

        if (player.grounded) {
          const strideRate = isSprinting ? 10.6 : 7.4;
          player.walkPhase += dt * strideRate;
          player.stepSoundAccum += dt * strideRate;
          if (player.stepSoundAccum >= Math.PI) {
            player.stepSoundAccum -= Math.PI;
            // Gentle silky clay micro-squish on every footplant
            player.squashVel -= isSprinting ? 0.95 : 0.55;
            soundEngine.playFootstep();
            const stepGrid = worldToGrid(player.x, player.z);
            const sx = Math.floor(stepGrid.gx);
            const sy = Math.floor(stepGrid.gy);
            if (sx >= 0 && sx < GRID_SIZE && sy >= 0 && sy < GRID_SIZE) {
              const sIdx = sy * GRID_SIZE + sx;
              if (((bitmaskRef.current[sIdx >> 3] >> (sIdx & 7)) & 1) === 1) {
                launchDustPuff(player.x, player.y + 0.08, player.z, 0.22);
                launchSingleDustGrain(player.x, player.y + 0.12, player.z, 0.55);
              }
            }
          }
        }
      } else if (wantsSweep) {
        // Turn character smoothly toward camera aim when standing and scrubbing
        let yawDiff = player.cameraYaw - player.characterYaw;
        while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
        while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
        player.characterYaw += yawDiff * Math.min(1, dt * 13);
        player.turnRate = THREE.MathUtils.damp(
          player.turnRate,
          THREE.MathUtils.clamp(yawDiff, -1.0, 1.0),
          10,
          dt
        );
      } else {
        player.turnRate = THREE.MathUtils.damp(player.turnRate, 0, 10, dt);
      }

      player.moveBlend = THREE.MathUtils.damp(
        player.moveBlend,
        isMoving ? (isSprinting ? 1.35 : 1.0) : 0,
        11,
        dt
      );

      // 1/6th lunar gravity vertical physics with smooth bouncy clay landing squish
      const groundY = groundHeightAt(player.x, player.z);
      if (!player.grounded) {
        player.vy -= 4.2 * dt;
        player.y += player.vy * dt;
        if (player.y <= groundY) {
          player.y = groundY;
          player.vy = 0;
          player.grounded = true;
          player.squashY = 0.82;
          player.squashVel = -0.65;
          soundEngine.playFootstep();
          launchDustPuff(player.x, player.y + 0.1, player.z, 0.35);
        }
      } else {
        player.y = THREE.MathUtils.damp(player.y, groundY, 14, dt);
      }

      // Smooth damped harmonic spring for volume-preserving squash & stretch
      const squashForce = (1.0 - player.squashY) * 105 - player.squashVel * 16;
      player.squashVel += squashForce * dt;
      player.squashY = THREE.MathUtils.clamp(player.squashY + player.squashVel * dt, 0.78, 1.24);

      const playerGrid = worldToGrid(player.x, player.z);
      playerPoseRef.current.gx = playerGrid.gx;
      playerPoseRef.current.gy = playerGrid.gy;
      playerPoseRef.current.yaw = player.cameraYaw;

      sunKeyLight.position
        .copy(solarSky.sunDirection)
        .multiplyScalar(110)
        .add(_vecA.set(player.x, player.y, player.z));
      sunKeyLight.target.position.set(player.x, player.y, player.z);
      sunKeyLight.target.updateMatrixWorld();

      // Always keep camera locked in silky-smooth overhead Top View
      player.cameraPitch = THREE.MathUtils.clamp(
        player.cameraPitch,
        TOP_VIEW_MIN_PITCH,
        TOP_VIEW_MAX_PITCH
      );
      const tierAltitudeBonus = Math.max(0, activeTier - 5) * 0.55;
      player.tppDistance = THREE.MathUtils.damp(
        player.tppDistance,
        player.targetTppDistance + tierAltitudeBonus,
        7.5,
        dt
      );

      // Smoothly damp focus point so walking across lunar craters or jumping never jolts the camera
      player.camFocusX = THREE.MathUtils.damp(player.camFocusX, player.x, 9, dt);
      player.camFocusY = THREE.MathUtils.damp(player.camFocusY, player.y + 0.45, 7.5, dt);
      player.camFocusZ = THREE.MathUtils.damp(player.camFocusZ, player.z, 9, dt);

      const dist = player.tppDistance;
      const cosPitch = Math.cos(player.cameraPitch);
      const sinPitch = Math.sin(player.cameraPitch);
      const desiredCamX = player.camFocusX + sinCam * dist * cosPitch;
      const desiredCamZ = player.camFocusZ + cosCam * dist * cosPitch;
      const desiredCamY = player.camFocusY + 0.35 - sinPitch * dist;
      const minCamY = groundHeightAt(desiredCamX, desiredCamZ) + 2.2;

      _vecCamTarget.set(desiredCamX, Math.max(minCamY, desiredCamY), desiredCamZ);
      const camDampAlpha = 1 - Math.exp(-8.5 * dt);
      camera.position.lerp(_vecCamTarget, camDampAlpha);

      _vecCamLook.set(
        player.camFocusX - sinCam * 0.45,
        player.camFocusY,
        player.camFocusZ - cosCam * 0.45
      );
      camera.lookAt(_vecCamLook);

      fpToolHolder.visible = false;
      if (customCharacter) {
        localRig.group.visible = false;
        customCharacter.root.visible = true;
      } else {
        localRig.group.visible = true;
      }

      // Smooth sweep animation blend (zero snappy pop when starting or stopping scrubbing)
      player.sweepBlend = THREE.MathUtils.damp(player.sweepBlend, wantsSweep ? 1 : 0, 10, dt);
      if (wantsSweep || player.sweepBlend > 0.02) {
        player.sweepAnimPhase += dt * (11.5 + Math.min(4.5, activeTier * 0.35)) * Math.max(0.25, player.sweepBlend);
      } else {
        player.sweepAnimPhase = THREE.MathUtils.damp(player.sweepAnimPhase, 0, 8, dt);
      }

      if (customCharacter && customCharacter.root.visible) {
        // Custom uploaded 3D character (.fbx / .glb / .obj)
        const strideBob =
          isMoving && player.grounded ? Math.abs(Math.sin(player.walkPhase)) * 0.065 : 0;
        customCharacter.root.position.set(player.x, player.y + 0.04 + strideBob, player.z);
        customCharacter.root.rotation.y = player.characterYaw + Math.PI;

        if (customCharacter.mixer) {
          if (customCharacter.walkAction && customCharacter.idleAction) {
            const targetWalk = isMoving ? 1 : 0;
            const curWalk = customCharacter.walkAction.getEffectiveWeight();
            const nextWalk = THREE.MathUtils.damp(curWalk, targetWalk, 10, dt);
            customCharacter.walkAction.setEffectiveWeight(nextWalk);
            customCharacter.idleAction.setEffectiveWeight(1 - nextWalk);
            customCharacter.walkAction.setEffectiveTimeScale(isSprinting ? 1.45 : 1.0);
          } else if (customCharacter.walkAction) {
            customCharacter.walkAction.setEffectiveTimeScale(
              isMoving ? (isSprinting ? 1.45 : 1.0) : 0
            );
          }
          customCharacter.mixer.update(dt);
          customCharacter.modelPivot.rotation.x = THREE.MathUtils.damp(
            customCharacter.modelPivot.rotation.x,
            isMoving ? 0.06 : 0,
            10,
            dt
          );
          customCharacter.modelPivot.rotation.z = 0;
        } else {
          // Smooth procedural lunar locomotion for static sculpted 3D characters
          const targetLean = isMoving ? (isSprinting ? 0.13 : 0.08) : 0;
          const targetSway =
            isMoving && player.grounded
              ? Math.sin(player.walkPhase) * 0.065
              : wantsSweep
              ? Math.sin(player.sweepAnimPhase) * 0.04
              : 0;
          customCharacter.modelPivot.rotation.x = THREE.MathUtils.damp(
            customCharacter.modelPivot.rotation.x,
            targetLean,
            10,
            dt
          );
          customCharacter.modelPivot.rotation.z = THREE.MathUtils.damp(
            customCharacter.modelPivot.rotation.z,
            targetSway,
            12,
            dt
          );
        }

        if (!customCharacter.attachedToBone) {
          const swing = isMoving && player.grounded ? Math.sin(player.walkPhase) * 0.35 : 0;
          customCharacter.toolPivot.rotation.x = wantsSweep
            ? -0.45 + Math.sin(player.sweepAnimPhase) * 0.24
            : -0.15 + swing * 0.4;
          customCharacter.toolPivot.rotation.y = wantsSweep
            ? Math.sin(player.sweepAnimPhase) * 0.46
            : 0;
        }
      } else if (localRig.group.visible) {
        // Silky-smooth flexible Blue Scarf Character: damped hop, gentle squash & stretch,
        // articulated knees/ankles, blended sweeping arms, turn banking, and flowing scarf!
        const mb = player.moveBlend;
        const sb = player.sweepBlend;
        const airborne = !player.grounded;
        const walkSin = Math.sin(player.walkPhase);
        const walkCos = Math.cos(player.walkPhase);
        const sweepSin = Math.sin(player.sweepAnimPhase);
        const sweepCos = Math.cos(player.sweepAnimPhase);

        const targetWalkHop = !airborne ? Math.abs(walkSin) * 0.075 * Math.min(1.2, mb) : 0;
        player.smoothWalkHop = THREE.MathUtils.damp(player.smoothWalkHop, targetWalkHop, 12, dt);
        const idleBreath = Math.sin(now * 0.0026) * 0.018 * Math.max(0, 1 - mb);

        localRig.group.position.set(player.x, player.y + 0.04 + player.smoothWalkHop, player.z);
        localRig.group.rotation.y = player.characterYaw + Math.PI;

        // Volume-preserving squash & stretch
        const airStretch = airborne ? THREE.MathUtils.clamp(player.vy * 0.04, -0.07, 0.12) : 0;
        const stepSquash = !airborne ? Math.cos(player.walkPhase * 2) * 0.024 * Math.min(1, mb) : 0;
        const sy = THREE.MathUtils.clamp(player.squashY + idleBreath + airStretch + stepSquash, 0.78, 1.24);
        const sxz = 1 / Math.sqrt(sy);
        localRig.squashGroup.scale.set(sxz, sy, sxz);

        // Pelvis / hip bounce & stride hip-roll
        const targetBodyY = 0.58 + (!airborne ? -Math.abs(walkCos) * 0.024 * mb : 0);
        localRig.bodyGroup.position.y = THREE.MathUtils.damp(
          localRig.bodyGroup.position.y,
          targetBodyY,
          12,
          dt
        );
        localRig.bodyGroup.rotation.z = THREE.MathUtils.damp(
          localRig.bodyGroup.rotation.z,
          !airborne ? walkSin * 0.065 * Math.min(1, mb) : 0,
          10,
          dt
        );
        localRig.bodyGroup.rotation.y = THREE.MathUtils.damp(
          localRig.bodyGroup.rotation.y,
          !airborne ? -walkSin * 0.1 * Math.min(1, mb) : 0,
          10,
          dt
        );

        // Flexible waist / upper torso: leans smoothly into runs, turns, and sweeps
        const targetTorsoPitch = airborne
          ? THREE.MathUtils.clamp(-player.vy * 0.06, -0.2, 0.22)
          : 0.12 * mb + sb * (0.1 + Math.abs(sweepSin) * 0.04);
        const targetTorsoRoll =
          -player.turnRate * 0.24 +
          (!airborne ? -walkSin * 0.06 * Math.min(1.1, mb) : 0) +
          sb * sweepSin * 0.075;
        const targetTorsoTwist =
          (!airborne ? walkSin * 0.18 * Math.min(1.1, mb) : 0) +
          sb * (0.14 + sweepSin * 0.2) +
          player.turnRate * 0.16;

        localRig.torsoGroup.rotation.x = THREE.MathUtils.damp(
          localRig.torsoGroup.rotation.x,
          targetTorsoPitch,
          9.5,
          dt
        );
        localRig.torsoGroup.rotation.z = THREE.MathUtils.damp(
          localRig.torsoGroup.rotation.z,
          targetTorsoRoll,
          9.5,
          dt
        );
        localRig.torsoGroup.rotation.y = THREE.MathUtils.damp(
          localRig.torsoGroup.rotation.y,
          targetTorsoTwist,
          10,
          dt
        );

        // Subtle expressive face glance into turns and toward the sweeping tool
        localRig.headGroup.rotation.y = THREE.MathUtils.damp(
          localRig.headGroup.rotation.y,
          player.turnRate * 0.18 + sb * sweepSin * 0.06,
          9,
          dt
        );
        localRig.headGroup.rotation.z = THREE.MathUtils.damp(
          localRig.headGroup.rotation.z,
          -player.turnRate * 0.1 + (!isMoving ? Math.sin(now * 0.0018) * 0.03 : 0),
          9,
          dt
        );

        // Articulated flexible legs: hip swing + smooth knee bend + ankle flex
        if (airborne) {
          localRig.leftLeg.rotation.x = THREE.MathUtils.damp(localRig.leftLeg.rotation.x, -0.54, 9, dt);
          localRig.rightLeg.rotation.x = THREE.MathUtils.damp(localRig.rightLeg.rotation.x, -0.2, 9, dt);
          localRig.leftKnee.rotation.x = THREE.MathUtils.damp(localRig.leftKnee.rotation.x, 0.86, 9, dt);
          localRig.rightKnee.rotation.x = THREE.MathUtils.damp(localRig.rightKnee.rotation.x, 0.48, 9, dt);
          localRig.leftFoot.rotation.x = THREE.MathUtils.damp(localRig.leftFoot.rotation.x, 0.32, 9, dt);
          localRig.rightFoot.rotation.x = THREE.MathUtils.damp(localRig.rightFoot.rotation.x, 0.22, 9, dt);
        } else {
          const strideAmp = 0.64 * Math.min(1.2, mb);
          const lHip = -walkSin * strideAmp;
          const rHip = walkSin * strideAmp;
          const lKnee = Math.max(0, walkCos) * 0.88 * Math.min(1.15, mb) + 0.05 * Math.min(1, mb);
          const rKnee = Math.max(0, -walkCos) * 0.88 * Math.min(1.15, mb) + 0.05 * Math.min(1, mb);
          const lFoot = -lHip * 0.36 - lKnee * 0.26;
          const rFoot = -rHip * 0.36 - rKnee * 0.26;

          localRig.leftLeg.rotation.x = THREE.MathUtils.damp(localRig.leftLeg.rotation.x, lHip, 13, dt);
          localRig.rightLeg.rotation.x = THREE.MathUtils.damp(localRig.rightLeg.rotation.x, rHip, 13, dt);
          localRig.leftKnee.rotation.x = THREE.MathUtils.damp(localRig.leftKnee.rotation.x, lKnee, 13, dt);
          localRig.rightKnee.rotation.x = THREE.MathUtils.damp(localRig.rightKnee.rotation.x, rKnee, 13, dt);
          localRig.leftFoot.rotation.x = THREE.MathUtils.damp(localRig.leftFoot.rotation.x, lFoot, 13, dt);
          localRig.rightFoot.rotation.x = THREE.MathUtils.damp(localRig.rightFoot.rotation.x, rFoot, 13, dt);
        }

        // Smoothly blended 2-segment teardrop arms
        const targetLArmX = airborne
          ? -0.78
          : walkSin * 0.66 * Math.min(1.2, mb) + sb * (0.12 - sweepSin * 0.14);
        const targetLArmZ = airborne
          ? 0.38
          : 0.06 + 0.09 * Math.min(1, mb) + Math.max(0, -player.turnRate) * 0.18;
        const targetLForearmX = airborne
          ? -0.42
          : (-0.26 - Math.max(0, -walkCos) * 0.52) * Math.min(1.15, mb) - sb * 0.22;

        localRig.leftArm.rotation.x = THREE.MathUtils.damp(localRig.leftArm.rotation.x, targetLArmX, 11, dt);
        localRig.leftArm.rotation.z = THREE.MathUtils.damp(localRig.leftArm.rotation.z, targetLArmZ, 10, dt);
        localRig.leftForearm.rotation.x = THREE.MathUtils.damp(
          localRig.leftForearm.rotation.x,
          targetLForearmX,
          10,
          dt
        );

        const baseRArmX = airborne ? -0.72 : -walkSin * 0.62 * Math.min(1.15, mb);
        const sweepRArmX = -0.56 + sweepSin * 0.22;
        const targetRArmX = THREE.MathUtils.lerp(baseRArmX, sweepRArmX, sb);
        const targetRArmY = sb * sweepSin * 0.36;
        const baseRArmZ = airborne ? -0.35 : -0.06 - 0.08 * Math.min(1, mb);
        const sweepRArmZ = -0.14 - sweepCos * 0.11;
        const targetRArmZ = THREE.MathUtils.lerp(baseRArmZ, sweepRArmZ, sb);
        const baseRForearmX = airborne
          ? -0.38
          : (-0.24 - Math.max(0, walkCos) * 0.48) * Math.min(1.15, mb);
        const sweepRForearmX = -0.44 + sweepCos * 0.2;
        const targetRForearmX = THREE.MathUtils.lerp(baseRForearmX, sweepRForearmX, sb);
        const targetRForearmY = sb * sweepSin * 0.32;

        localRig.rightArm.rotation.x = THREE.MathUtils.damp(localRig.rightArm.rotation.x, targetRArmX, 12, dt);
        localRig.rightArm.rotation.y = THREE.MathUtils.damp(localRig.rightArm.rotation.y, targetRArmY, 12, dt);
        localRig.rightArm.rotation.z = THREE.MathUtils.damp(localRig.rightArm.rotation.z, targetRArmZ, 11, dt);
        localRig.rightForearm.rotation.x = THREE.MathUtils.damp(
          localRig.rightForearm.rotation.x,
          targetRForearmX,
          12,
          dt
        );
        localRig.rightForearm.rotation.y = THREE.MathUtils.damp(
          localRig.rightForearm.rotation.y,
          targetRForearmY,
          12,
          dt
        );

        // 2-Segment Flowing Pleated Scarf Tail (secondary follow-through wave!)
        const targetScarf1X = airborne
          ? -0.34 - Math.max(0, -player.vy) * 0.08
          : -0.04 - 0.18 * mb - Math.abs(walkSin) * 0.11 * mb + Math.sin(now * 0.0024) * 0.02;
        const targetScarf1Z =
          -player.turnRate * 0.32 +
          walkSin * 0.13 * Math.min(1.1, mb) +
          (wantsSweep ? sweepSin * 0.1 : 0);

        const targetScarf2X = airborne
          ? -0.42
          : -0.02 - 0.24 * mb + Math.cos(player.walkPhase * 2) * 0.14 * Math.min(1, mb) + Math.sin(now * 0.0024 - 0.8) * 0.03;
        const targetScarf2Z =
          -player.turnRate * 0.45 +
          Math.sin(player.walkPhase - 0.9) * 0.18 * Math.min(1.1, mb) +
          (wantsSweep ? Math.sin(player.sweepAnimPhase - 0.8) * 0.14 : 0);

        localRig.scarfTail.rotation.x = THREE.MathUtils.damp(localRig.scarfTail.rotation.x, targetScarf1X, 10, dt);
        localRig.scarfTail.rotation.z = THREE.MathUtils.damp(localRig.scarfTail.rotation.z, targetScarf1Z, 10, dt);
        localRig.scarfTailLower.rotation.x = THREE.MathUtils.damp(
          localRig.scarfTailLower.rotation.x,
          targetScarf2X,
          7.5,
          dt
        );
        localRig.scarfTailLower.rotation.z = THREE.MathUtils.damp(
          localRig.scarfTailLower.rotation.z,
          targetScarf2Z,
          7.5,
          dt
        );
      }

      // Compute exact brush-sized sweep impact point in front of the character's held tool
      const tool = getToolByTier(activeTier);
      const sweepRadiusWorld = gridRadiusToWorld(tool.radiusCells);
      const sinChar = Math.sin(player.characterYaw);
      const cosChar = Math.cos(player.characterYaw);

      const brushForwardDist = Math.min(5.2, 0.72 + sweepRadiusWorld * 0.68);
      const lateralScrub =
        player.sweepBlend *
        Math.sin(player.sweepAnimPhase) *
        Math.min(0.24, sweepRadiusWorld * 0.55);
      let aimWorldX = player.x - sinChar * brushForwardDist + cosChar * lateralScrub;
      let aimWorldZ = player.z - cosChar * brushForwardDist - sinChar * lateralScrub;

      const aimR = Math.hypot(aimWorldX, aimWorldZ);
      if (aimR > WORLD_RADIUS - 0.35) {
        aimWorldX = (aimWorldX / aimR) * (WORLD_RADIUS - 0.35);
        aimWorldZ = (aimWorldZ / aimR) * (WORLD_RADIUS - 0.35);
      }
      const aimWorldY = groundHeightAt(aimWorldX, aimWorldZ);
      const isActivelySweeping = wantsSweep;

      // Ground target ring rests cleanly on top of the thick dust blanket
      targetRingMesh.visible = !isCompleteRef.current;
      if (targetRingMesh.visible) {
        targetRingMesh.position.set(aimWorldX, aimWorldY + 0.16, aimWorldZ);
        groundNormalAt(aimWorldX, aimWorldZ, _vecNormal);
        _quatA.setFromUnitVectors(_upVec, _vecNormal);
        targetRingMesh.quaternion.copy(_quatA);
        targetRingMesh.scale.set(sweepRadiusWorld, 1, sweepRadiusWorld);
        targetRingMat.color.setHex(isActivelySweeping ? 0xf59e0b : 0x38bdf8);
        targetRingMat.opacity = isActivelySweeping ? 0.92 : 0.62;
        targetFillMat.opacity = isActivelySweeping ? 0.16 : 0.0;
      }

      if (isActivelySweeping && now - player.lastSweepEmit >= 36) {
        player.lastSweepEmit = now;
        const aimGrid = worldToGrid(aimWorldX, aimWorldZ);
        const prevGx = player.hasPrevSweep ? player.prevSweepGx : aimGrid.gx;
        const prevGy = player.hasPrevSweep ? player.prevSweepGy : aimGrid.gy;
        player.prevSweepGx = aimGrid.gx;
        player.prevSweepGy = aimGrid.gy;
        player.hasPrevSweep = true;
        onLocalSweepRef.current(prevGx, prevGy, aimGrid.gx, aimGrid.gy);
      } else if (!isActivelySweeping) {
        player.hasPrevSweep = false;
        if (now - player.lastCursorEmit >= 65) {
          player.lastCursorEmit = now;
          onCursorMoveRef.current(playerGrid.gx, playerGrid.gy, false);
        }
      }

      // Remote astronauts walking & sweeping
      const staleAt = now - 25000;
      for (const [pid, remote] of remoteAstronauts.entries()) {
        if (remote.lastUpdated < staleAt) {
          removeRemoteAstronaut(pid);
          continue;
        }
        const prevX = remote.renderX;
        const prevZ = remote.renderZ;
        remote.renderX = THREE.MathUtils.damp(remote.renderX, remote.targetX, 10, dt);
        remote.renderZ = THREE.MathUtils.damp(remote.renderZ, remote.targetZ, 10, dt);

        const moveDx = remote.renderX - prevX;
        const moveDz = remote.renderZ - prevZ;
        const speed = Math.hypot(moveDx, moveDz) / dt;
        const ry = groundHeightAt(remote.renderX, remote.renderZ);
        remote.rig.group.position.set(remote.renderX, ry + 0.04, remote.renderZ);

        if (speed > 0.25) {
          const desiredYaw = Math.atan2(moveDx, moveDz);
          let diff = desiredYaw - remote.facingYaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          remote.facingYaw += diff * Math.min(1, dt * 10);
          remote.walkPhase += dt * Math.min(10, 4 + speed * 0.7);
        }
        remote.rig.group.rotation.y = remote.facingYaw;

        const rMoving = speed > 0.25 ? Math.min(1.2, speed / 4.2) : 0;
        const rSin = Math.sin(remote.walkPhase);
        const rCos = Math.cos(remote.walkPhase);
        remote.rig.group.position.y = ry + 0.04 + Math.abs(rSin) * 0.075 * rMoving;
        remote.rig.torsoGroup.rotation.x = 0.12 * rMoving + (remote.active ? 0.1 : 0);
        remote.rig.torsoGroup.rotation.y = rSin * 0.18 * rMoving;
        remote.rig.leftLeg.rotation.x = -rSin * 0.6 * rMoving;
        remote.rig.rightLeg.rotation.x = rSin * 0.6 * rMoving;
        remote.rig.leftKnee.rotation.x = Math.max(0, rCos) * 0.85 * rMoving;
        remote.rig.rightKnee.rotation.x = Math.max(0, -rCos) * 0.85 * rMoving;
        remote.rig.leftArm.rotation.x = rSin * 0.62 * rMoving;
        remote.rig.leftForearm.rotation.x = -0.35 * rMoving;
        remote.rig.rightArm.rotation.x = remote.active
          ? -0.58 + Math.sin(now * 0.015) * 0.26
          : -rSin * 0.62 * rMoving;
        remote.rig.rightForearm.rotation.x = remote.active
          ? -0.45 + Math.cos(now * 0.015) * 0.2
          : -0.35 * rMoving;
        remote.rig.scarfTail.rotation.x = -0.05 - 0.18 * rMoving;
        remote.rig.scarfTailLower.rotation.x = -0.04 - 0.22 * rMoving;
        remote.rig.scarfTailLower.rotation.z = Math.sin(remote.walkPhase - 0.8) * 0.16 * rMoving;
      }

      // Update Flying Sand Grains (1/6th lunar gravity arcs)
      let flyGrainsDirty = false;
      for (let i = 0; i < MAX_FLY_GRAINS; i++) {
        const p = flyGrains[i];
        if (!p.active) continue;
        flyGrainsDirty = true;
        p.life += dt;
        if (p.life >= p.maxLife) {
          p.active = false;
          flyGrainPos[i * 3 + 1] = -999;
          continue;
        }
        p.vy -= 2.1 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.vx *= 0.96;
        p.vz *= 0.96;

        flyGrainPos[i * 3] = p.x;
        flyGrainPos[i * 3 + 1] = p.y;
        flyGrainPos[i * 3 + 2] = p.z;
      }
      if (flyGrainsDirty) {
        (flyGrainGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      }

      // Update Soft Billowing Lunar Dust Puffs
      let puffsDirty = false;
      for (let i = 0; i < MAX_PUFFS; i++) {
        const p = dustPuffs[i];
        if (!p.active) continue;
        puffsDirty = true;
        p.life += dt;
        if (p.life >= p.maxLife) {
          p.active = false;
          puffPos[i * 3 + 1] = -999;
          continue;
        }
        p.vy -= 0.45 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.vx *= 0.95;
        p.vz *= 0.95;

        puffPos[i * 3] = p.x;
        puffPos[i * 3 + 1] = p.y;
        puffPos[i * 3 + 2] = p.z;
      }
      if (puffsDirty) {
        (puffGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      }

      // Slow astronomical planet rotations
      solarSky.earthMesh.rotation.y += dt * 0.009;
      solarSky.jupiterMesh.rotation.y += dt * 0.016;
      solarSky.saturnMesh.rotation.y += dt * 0.012;
      solarSky.group.position.copy(camera.position);

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      document.removeEventListener('pointerlockchange', handlePointerLockChange);
      domEl.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      domEl.removeEventListener('wheel', handleWheel);
      domEl.removeEventListener('contextmenu', handleContextMenu);
      domEl.removeEventListener('touchstart', handleTouchStart);
      domEl.removeEventListener('touchmove', handleTouchMove);
      domEl.removeEventListener('touchend', handleTouchEnd);
      domEl.removeEventListener('touchcancel', handleTouchEnd);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('resize', handleResize);
      domEl.removeEventListener('webglcontextlost', handleContextLost);

      if (document.pointerLockElement === domEl) {
        document.exitPointerLock?.();
      }

      if (customCharacter) {
        scene.remove(customCharacter.root);
        customCharacter.dispose();
        customCharacter = null;
      }
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        if (mesh.material) {
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          mats.forEach((m) => m.dispose());
        }
      });
      envRT.dispose();
      soilColorTex.dispose();
      soilBumpTex.dispose();
      thickDustColorTex.dispose();
      thickDustBumpTex.dispose();
      dustMaskTex.dispose();
      grainSpriteTex.dispose();
      puffSpriteTex.dispose();
      renderer.dispose();
    };
  }, [bitmaskRef, playerPoseRef, sceneHandleRef]);

  return (
    <div
      ref={mountRef}
      className="fixed inset-0 w-full h-full overflow-hidden bg-[#020307]"
      aria-label="Moon Sweepers 3D third-person lunar surface"
    />
  );
};
