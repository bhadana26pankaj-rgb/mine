import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';

export type SupportedModelExt = 'fbx' | 'glb' | 'gltf' | 'obj';

export interface StoredCustomCharacter {
  name: string;
  ext: SupportedModelExt;
  buffer: ArrayBuffer;
  yawOffsetRad: number;
  savedAt: number;
}

export interface CustomCharacterInfo {
  name: string;
  ext: SupportedModelExt;
  animationCount: number;
  hasHandBone: boolean;
  yawOffsetDeg: number;
}

export interface LoadedCustomCharacter {
  root: THREE.Group;
  modelPivot: THREE.Group;
  modelObj: THREE.Object3D;
  toolPivot: THREE.Group;
  toolMount: THREE.Group;
  attachedToBone: boolean;
  mixer: THREE.AnimationMixer | null;
  idleAction: THREE.AnimationAction | null;
  walkAction: THREE.AnimationAction | null;
  info: CustomCharacterInfo;
  yawOffsetRad: number;
  dispose: () => void;
}

const DB_NAME = 'moon_sweepers_assets';
const DB_VERSION = 1;
const STORE_NAME = 'custom_character';
const RECORD_KEY = 'main_avatar';
const MAX_MODEL_BYTES = 45 * 1024 * 1024; // 45 MB safety cap
const TARGET_CHARACTER_HEIGHT = 1.78; // Meters (matches Apollo astronaut)

export function getSupportedModelExt(filename: string): SupportedModelExt | null {
  const lower = filename.trim().toLowerCase();
  if (lower.endsWith('.fbx')) return 'fbx';
  if (lower.endsWith('.glb')) return 'glb';
  if (lower.endsWith('.gltf')) return 'gltf';
  if (lower.endsWith('.obj')) return 'obj';
  return null;
}

function openAssetDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open asset DB'));
  });
}

export async function saveStoredCustomCharacter(record: StoredCustomCharacter): Promise<void> {
  try {
    const db = await openAssetDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record, RECORD_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Non-fatal if browser storage quota or private mode blocks persistence
  }
}

export async function loadStoredCustomCharacter(): Promise<StoredCustomCharacter | null> {
  try {
    const db = await openAssetDb();
    const result = await new Promise<StoredCustomCharacter | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(RECORD_KEY);
      req.onsuccess = () => resolve((req.result as StoredCustomCharacter | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return result;
  } catch {
    return null;
  }
}

export async function updateStoredCharacterYaw(yawOffsetRad: number): Promise<void> {
  const existing = await loadStoredCustomCharacter();
  if (!existing) return;
  existing.yawOffsetRad = yawOffsetRad;
  await saveStoredCustomCharacter(existing);
}

export async function clearStoredCustomCharacter(): Promise<void> {
  try {
    const db = await openAssetDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(RECORD_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore storage cleanup errors
  }
}

function findRightHandBone(root: THREE.Object3D): THREE.Object3D | null {
  let bestMatch: THREE.Object3D | null = null;
  const exactRegex = /(right|r[._\-\s])?(hand|wrist)[._\-\s]?(r|right)?/i;
  const rightIndicator = /(right|[\._\-\s]r$|^r[\._\-\s]|_r_|handr)/i;

  root.traverse((obj) => {
    if (bestMatch) return;
    const isBoneLike = (obj as THREE.Bone).isBone || obj.type === 'Bone';
    if (!isBoneLike) return;
    const n = obj.name || '';
    if (exactRegex.test(n) && rightIndicator.test(n) && !/thumb|index|middle|ring|pinky|finger/i.test(n)) {
      bestMatch = obj;
    }
  });
  return bestMatch;
}

function normalizeMaterials(model: THREE.Object3D, allowShadows: boolean): void {
  const fallbackSuitMat = new THREE.MeshStandardMaterial({
    color: 0xe6eaf0,
    roughness: 0.62,
    metalness: 0.14,
  });

  model.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = allowShadows;
    mesh.receiveShadow = allowShadows;

    if (!mesh.material) {
      mesh.material = fallbackSuitMat.clone();
      return;
    }

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    mats.forEach((m) => {
      const std = m as THREE.MeshStandardMaterial;
      if (std.map) {
        std.map.colorSpace = THREE.SRGBColorSpace;
        std.map.needsUpdate = true;
      }
      // Prevent overly dark Phong/Lambert FBX materials from turning flat black in space lighting
      if ('color' in std && std.color instanceof THREE.Color) {
        const lum = std.color.r * 0.299 + std.color.g * 0.587 + std.color.b * 0.114;
        if (lum < 0.03 && !std.map) {
          std.color.setHex(0x2d3748);
        }
      }
      if ('shininess' in m) {
        const phong = m as THREE.MeshPhongMaterial;
        phong.shininess = Math.min(phong.shininess ?? 30, 48);
      }
      m.needsUpdate = true;
    });
  });
}

function disposeObjectTree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mats.forEach((m) => {
        const std = m as THREE.MeshStandardMaterial;
        std.map?.dispose();
        std.normalMap?.dispose();
        std.roughnessMap?.dispose();
        std.metalnessMap?.dispose();
        std.bumpMap?.dispose();
        std.emissiveMap?.dispose();
        m.dispose();
      });
    }
  });
}

async function parseRawModel(
  ext: SupportedModelExt,
  buffer: ArrayBuffer
): Promise<{ object: THREE.Object3D; animations: THREE.AnimationClip[] }> {
  if (buffer.byteLength === 0) {
    throw new Error('The selected file is empty.');
  }
  if (buffer.byteLength > MAX_MODEL_BYTES) {
    throw new Error('Model file exceeds the 45 MB browser limit.');
  }

  if (ext === 'fbx') {
    const loader = new FBXLoader();
    // Clone buffer because FBXLoader may inspect underlying ArrayBuffer directly
    const group = loader.parse(buffer.slice(0), '');
    const animations = Array.isArray(group.animations) ? group.animations : [];
    return { object: group, animations };
  }

  if (ext === 'glb' || ext === 'gltf') {
    const loader = new GLTFLoader();
    return new Promise((resolve, reject) => {
      loader.parse(
        buffer.slice(0),
        '',
        (gltf) => {
          resolve({
            object: gltf.scene,
            animations: Array.isArray(gltf.animations) ? gltf.animations : [],
          });
        },
        (err) => {
          reject(err instanceof Error ? err : new Error('Failed to parse glTF/GLB model.'));
        }
      );
    });
  }

  // .obj
  const text = new TextDecoder('utf-8').decode(buffer);
  const loader = new OBJLoader();
  const group = loader.parse(text);
  return { object: group, animations: [] };
}

export async function buildCustomCharacterFromBuffer(
  name: string,
  ext: SupportedModelExt,
  buffer: ArrayBuffer,
  yawOffsetRad = 0,
  allowShadows = true
): Promise<LoadedCustomCharacter> {
  const { object: modelObj, animations } = await parseRawModel(ext, buffer);

  normalizeMaterials(modelObj, allowShadows);

  // Measure raw bounds and normalize to exact astronaut scale (1.78m tall, centered X/Z, feet at Y=0)
  modelObj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(modelObj);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const rawHeight = size.y > 0.0001 ? size.y : Math.max(size.x, size.z, 1);
  const normScale = TARGET_CHARACTER_HEIGHT / rawHeight;

  modelObj.scale.multiplyScalar(normScale);
  modelObj.updateMatrixWorld(true);

  // Recompute bounds after scaling to sit feet squarely at Y = 0 and center X/Z
  const scaledBox = new THREE.Box3().setFromObject(modelObj);
  const scaledCenter = new THREE.Vector3();
  scaledBox.getCenter(scaledCenter);
  modelObj.position.x -= scaledCenter.x;
  modelObj.position.z -= scaledCenter.z;
  modelObj.position.y -= scaledBox.min.y;
  modelObj.updateMatrixWorld(true);

  const root = new THREE.Group();
  const modelPivot = new THREE.Group();
  modelPivot.rotation.y = yawOffsetRad;
  modelPivot.add(modelObj);
  root.add(modelPivot);

  // Tool attachment: prefer right-hand bone if rigged, otherwise place articulated right-hand pivot
  const handBone = findRightHandBone(modelObj);
  const toolPivot = new THREE.Group();
  const toolMount = new THREE.Group();
  let attachedToBone = false;

  if (handBone) {
    attachedToBone = true;
    // Compensate for bone's accumulated world scale so the sweeping tool stays true-to-life size
    handBone.updateWorldMatrix(true, false);
    const boneWorldScale = new THREE.Vector3();
    handBone.getWorldScale(boneWorldScale);
    const safeInv = (v: number) => (Math.abs(v) > 0.0001 ? 1 / v : 1);
    toolMount.scale.set(
      safeInv(boneWorldScale.x),
      safeInv(boneWorldScale.y),
      safeInv(boneWorldScale.z)
    );
    toolMount.rotation.set(0.35, 0, 0);
    handBone.add(toolMount);
  } else {
    // Positioned at the character's right hand (local +Z is forward because root is rotated by characterYaw + Math.PI)
    toolPivot.position.set(-0.34, 0.96, 0.24);
    toolMount.position.set(0, -0.22, 0.14);
    toolMount.rotation.set(0.45, Math.PI, 0);
    toolPivot.add(toolMount);
    root.add(toolPivot);
  }

  // Optional embedded skeletal animation mixer
  let mixer: THREE.AnimationMixer | null = null;
  let idleAction: THREE.AnimationAction | null = null;
  let walkAction: THREE.AnimationAction | null = null;

  if (animations.length > 0) {
    mixer = new THREE.AnimationMixer(modelObj);
    const walkClip =
      animations.find((c) => /walk|run|jog|move|stride|locomotion/i.test(c.name)) ??
      animations[0];
    const idleClip =
      animations.find((c) => /idle|stand|breath|wait/i.test(c.name)) ??
      (animations.length > 1 ? animations.find((c) => c !== walkClip) : null) ??
      null;

    if (walkClip) {
      walkAction = mixer.clipAction(walkClip);
      walkAction.play();
      if (idleClip) {
        walkAction.setEffectiveWeight(0);
      } else {
        walkAction.setEffectiveTimeScale(0);
      }
    }
    if (idleClip) {
      idleAction = mixer.clipAction(idleClip);
      idleAction.play();
      idleAction.setEffectiveWeight(1);
    }
  }

  const normalizedDeg = (((Math.round((yawOffsetRad * 180) / Math.PI) % 360) + 360) % 360);

  return {
    root,
    modelPivot,
    modelObj,
    toolPivot,
    toolMount,
    attachedToBone,
    mixer,
    idleAction,
    walkAction,
    yawOffsetRad,
    info: {
      name,
      ext,
      animationCount: animations.length,
      hasHandBone: attachedToBone,
      yawOffsetDeg: normalizedDeg,
    },
    dispose: () => {
      mixer?.stopAllAction();
      disposeObjectTree(root);
    },
  };
}
