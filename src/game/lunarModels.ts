import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { grainHash, groundHeightAt, WORLD_RADIUS, TERRAIN_EXTENT } from './lunarTerrain';
import milkywaySkyUrl from '../assets/images/deep_space_milkyway_1796826248406.jpg';
import earthMapUrl from '../assets/images/planet_earth_map_1796826247060.jpg';
import saturnMapUrl from '../assets/images/planet_saturn_map_1796826249787.jpg';
import jupiterMapUrl from '../assets/images/planet_jupiter_map_1796826248890.jpg';
import marsMapUrl from '../assets/images/planet_mars_map_1796826249899.jpg';

export interface AstronautRig {
  group: THREE.Group;
  squashGroup: THREE.Group;
  bodyGroup: THREE.Group;
  torsoGroup: THREE.Group;
  headGroup: THREE.Group;
  scarfTail: THREE.Group;
  scarfTailLower: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftKnee: THREE.Group;
  rightKnee: THREE.Group;
  leftFoot: THREE.Group;
  rightFoot: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftForearm: THREE.Group;
  rightForearm: THREE.Group;
  toolMount: THREE.Group;
  sweepRing: THREE.Mesh;
  labelSprite: THREE.Sprite;
  currentTier: number;
}

/**
 * Builds 10 completely distinct composite procedural 3D lunar sweeping tools (Tiers 1..10).
 * Every upgrade or downgrade swaps the held object visibly — from a compact Toothbrush,
 * Hand Whisk, Regolith Broom, Static Duster, and wide-tined Lunar Push-Rake up to a
 * Vacuum Wand, twin-pod Ion Blower, 6-wheel Crater Rover, Orbital Sweeper halo, and
 * massive dual-drum Mega Lunar Harvester.
 */
export function createToolModel(tier: number): THREE.Group {
  const root = new THREE.Group();

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: tier >= 8 ? 0xe2eaf4 : 0xf4f0e8,
    metalness: 0.04,
    roughness: 0.48,
    sheen: 0.3,
    sheenColor: new THREE.Color(0xffffff),
  });
  const darkSlateMat = new THREE.MeshPhysicalMaterial({
    color: 0x354566,
    metalness: 0.08,
    roughness: 0.52,
    sheen: 0.25,
    sheenColor: new THREE.Color(0x90b4e8),
  });
  const gripMat = new THREE.MeshPhysicalMaterial({
    color: 0x222f4a,
    metalness: 0.02,
    roughness: 0.68,
  });
  const tierColors = [
    0x29b6f6, // 1 Toothbrush (sky cyan)
    0x38bdf8, // 2 Hand Whisk (light azure)
    0xff7b63, // 3 Regolith Broom (coral)
    0x34d399, // 4 Static Duster (mint electric)
    0xf59e0b, // 5 Lunar Push-Rake (bold amber-gold)
    0x38c2f5, // 6 Vacuum Wand (pressurized cyan)
    0xa78bfa, // 7 Ion Blower (plasma violet)
    0xfb923c, // 8 Crater Rover (rover orange)
    0x22d3ee, // 9 Orbital Sweeper (orbital aqua)
    0xfbbf24, // 10 Mega Lunar Harvester (golden reactor)
  ];
  const accentColor = tierColors[Math.max(0, Math.min(tierColors.length - 1, tier - 1))];
  const accentMat = new THREE.MeshPhysicalMaterial({
    color: accentColor,
    metalness: 0.05,
    roughness: 0.42,
    sheen: 0.32,
    sheenColor: new THREE.Color(0xffffff),
    emissive: tier >= 4 ? new THREE.Color(accentColor) : new THREE.Color(0x000000),
    emissiveIntensity: tier >= 9 ? 0.52 : tier >= 7 ? 0.36 : tier >= 4 ? 0.18 : 0,
  });
  const bristleMat = new THREE.MeshPhysicalMaterial({
    color: tier === 1 ? 0xfff8ec : tier === 2 ? 0xd9e4f2 : 0xe8edf5,
    metalness: 0.0,
    roughness: 0.78,
  });

  // Ergonomic grip handle shared at z = 0..+0.08 so the character's right hand always holds cleanly
  const addGrip = (length = 0.2) => {
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.03, length, 14), gripMat);
    grip.position.set(0, 0, 0.02);
    grip.rotation.x = Math.PI / 2;
    root.add(grip);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.031, 0.006, 8, 16), accentMat);
    collar.position.set(0, 0, -length * 0.42);
    root.add(collar);
  };

  if (tier === 1) {
    // Tier 1: Compact Precision Lunar Toothbrush
    addGrip(0.18);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.48, 12), bodyMat);
    shaft.position.set(0, 0, -0.22);
    shaft.rotation.x = Math.PI / 2;
    root.add(shaft);

    const headBack = new THREE.Mesh(new RoundedBoxGeometry(0.068, 0.028, 0.14, 3, 0.008), accentMat);
    headBack.position.set(0, -0.012, -0.49);
    root.add(headBack);

    for (let row = 0; row < 4; row++) {
      for (let col = -1; col <= 1; col += 2) {
        const tuft = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.01, 0.048, 6), bristleMat);
        tuft.position.set(col * 0.017, -0.044, -0.535 + row * 0.03);
        root.add(tuft);
      }
    }
  } else if (tier === 2) {
    // Tier 2: Fanned Carbon Hand Whisk
    addGrip(0.2);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.036, 0.16, 14), darkSlateMat);
    neck.position.set(0, 0, -0.14);
    neck.rotation.x = Math.PI / 2;
    root.add(neck);

    const ferrule = new THREE.Mesh(new RoundedBoxGeometry(0.13, 0.045, 0.09, 3, 0.012), accentMat);
    ferrule.position.set(0, -0.008, -0.25);
    root.add(ferrule);

    // 7 splayed fanned whisk bristles
    for (let i = -3; i <= 3; i++) {
      const fan = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.016, 0.24, 8), bristleMat);
      fan.position.set(i * 0.032, -0.032, -0.4);
      fan.rotation.x = Math.PI / 2 - 0.18;
      fan.rotation.z = -i * 0.14;
      root.add(fan);
    }
  } else if (tier === 3) {
    // Tier 3: Wide Regolith Push-Broom
    addGrip(0.22);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.78, 14), bodyMat);
    pole.position.set(0, -0.01, -0.38);
    pole.rotation.x = Math.PI / 2;
    root.add(pole);

    const headW = 0.42;
    const headBlock = new THREE.Mesh(new RoundedBoxGeometry(headW, 0.055, 0.095, 3, 0.012), darkSlateMat);
    headBlock.position.set(0, -0.025, -0.78);
    root.add(headBlock);

    const trim = new THREE.Mesh(new RoundedBoxGeometry(headW * 0.96, 0.022, 0.102, 2, 0.006), accentMat);
    trim.position.set(0, 0.01, -0.78);
    root.add(trim);

    for (let i = 0; i < 9; i++) {
      const t = i / 8 - 0.5;
      const tuft = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.11, 0.068), bristleMat);
      tuft.position.set(t * (headW - 0.045), -0.095, -0.78);
      root.add(tuft);
    }
  } else if (tier === 4) {
    // Tier 4: Glowing Electrostatic Fuzzy Duster
    addGrip(0.22);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.5, 14), darkSlateMat);
    rod.position.set(0, 0, -0.26);
    rod.rotation.x = Math.PI / 2;
    root.add(rod);

    // Glowing static emitter collar + plush fluffy electrostatic roller puff
    const emitter = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.035, 0.1, 16), bodyMat);
    emitter.position.set(0, 0, -0.48);
    emitter.rotation.x = Math.PI / 2;
    root.add(emitter);

    const core = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.34, 10, 18), accentMat);
    core.position.set(0, -0.01, -0.75);
    core.rotation.x = Math.PI / 2;
    root.add(core);

    for (let r = 0; r < 3; r++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.012, 8, 22), bristleMat);
      ring.position.set(0, -0.01, -0.62 - r * 0.13);
      root.add(ring);
    }
  } else if (tier === 5) {
    // Tier 5: Twin-Blade Titanium Lunar Push-Rake (Unmistakable wide T-rake with 9 tines + twin plow blades!)
    addGrip(0.24);
    const mainShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.026, 0.82, 14), bodyMat);
    mainShaft.position.set(0, 0, -0.4);
    mainShaft.rotation.x = Math.PI / 2;
    root.add(mainShaft);

    // Angled twin Y-brace struts connecting pole to wide rake bar
    for (const side of [-1, 1]) {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.34, 10), darkSlateMat);
      strut.position.set(side * 0.15, -0.01, -0.68);
      strut.rotation.x = Math.PI / 2;
      strut.rotation.z = side * 0.72;
      root.add(strut);
    }

    const rakeW = 0.68;
    const crossBar = new THREE.Mesh(new RoundedBoxGeometry(rakeW, 0.055, 0.068, 3, 0.012), darkSlateMat);
    crossBar.position.set(0, -0.02, -0.82);
    root.add(crossBar);

    // Twin titanium plow scraper blades along the front & top edge
    const plowBlade = new THREE.Mesh(new RoundedBoxGeometry(rakeW + 0.04, 0.036, 0.045, 2, 0.008), accentMat);
    plowBlade.position.set(0, 0.015, -0.84);
    root.add(plowBlade);

    // 9 curved rake tines digging cleanly into the lunar dust!
    for (let i = 0; i < 9; i++) {
      const t = i / 8 - 0.5;
      const tine = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.145, 8), accentMat);
      tine.position.set(t * (rakeW - 0.06), -0.1, -0.82);
      tine.rotation.x = Math.PI + 0.22;
      root.add(tine);
    }
  } else if (tier === 6) {
    // Tier 6: Pressurized Vacuum Wand (Canister tank + suction tube + wide flared intake vacuum head!)
    addGrip(0.22);
    const canister = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.22, 10, 18), darkSlateMat);
    canister.position.set(0, 0.05, -0.18);
    canister.rotation.x = Math.PI / 2;
    root.add(canister);

    const gaugeBand = new THREE.Mesh(new THREE.TorusGeometry(0.098, 0.014, 8, 22), accentMat);
    gaugeBand.position.set(0, 0.05, -0.2);
    root.add(gaugeBand);

    const hose = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.038, 0.62, 16), bodyMat);
    hose.position.set(0, -0.01, -0.52);
    hose.rotation.x = Math.PI / 2;
    root.add(hose);

    // Wide flared suction nozzle bell + glowing intake lip
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.055, 0.26, 22), bodyMat);
    nozzle.position.set(0, -0.04, -0.9);
    nozzle.rotation.x = Math.PI / 2.25;
    root.add(nozzle);

    const intakeRim = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.02, 10, 28), accentMat);
    intakeRim.position.set(0, -0.065, -1.02);
    intakeRim.rotation.x = 0.22;
    root.add(intakeRim);
  } else if (tier === 7) {
    // Tier 7: Twin-Pod Plasma Ion Blower
    addGrip(0.22);
    const coreHousing = new THREE.Mesh(new RoundedBoxGeometry(0.2, 0.16, 0.56, 4, 0.025), darkSlateMat);
    coreHousing.position.set(0, 0.01, -0.32);
    root.add(coreHousing);

    // Twin glowing side ion turbine pods
    for (const side of [-1, 1]) {
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.074, 0.44, 16), bodyMat);
      pod.position.set(side * 0.165, 0.01, -0.36);
      pod.rotation.x = Math.PI / 2;
      root.add(pod);

      const podRing = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.014, 8, 20), accentMat);
      podRing.position.set(side * 0.165, 0.01, -0.55);
      root.add(podRing);
    }

    // Wide plasma emitter cannon nozzle + triple glowing containment coils
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.07, 0.34, 20), bodyMat);
    barrel.position.set(0, 0, -0.76);
    barrel.rotation.x = Math.PI / 2;
    root.add(barrel);

    for (let i = 0; i < 3; i++) {
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.11 + i * 0.022, 0.016, 10, 26), accentMat);
      coil.position.set(0, 0, -0.66 - i * 0.12);
      root.add(coil);
    }
  } else if (tier === 8) {
    // Tier 8: 6-Wheel Autonomous Crater Rover (Pushed/guided miniature lunar rover with rotating front drum!)
    addGrip(0.2);
    const tetherArm = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.46, 10), darkSlateMat);
    tetherArm.position.set(0, 0.02, -0.24);
    tetherArm.rotation.x = Math.PI / 2;
    root.add(tetherArm);

    const roverZ = -0.74;
    const chassis = new THREE.Mesh(new RoundedBoxGeometry(0.56, 0.16, 0.56, 4, 0.03), bodyMat);
    chassis.position.set(0, -0.02, roverZ);
    root.add(chassis);

    const solarDeck = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.04, 0.38, 2, 0.01), darkSlateMat);
    solarDeck.position.set(0, 0.08, roverZ + 0.04);
    root.add(solarDeck);

    // 6 chunky lunar rover wheels (3 per side)
    for (const side of [-1, 1]) {
      for (const wz of [-0.19, 0, 0.19]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.068, 16), gripMat);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(side * 0.32, -0.09, roverZ + wz);
        root.add(wheel);

        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.076, 10), accentMat);
        hub.rotation.z = Math.PI / 2;
        hub.position.set(side * 0.32, -0.09, roverZ + wz);
        root.add(hub);
      }
    }

    // Wide glowing front sweeper drum + radar dish mast
    const frontDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.72, 18), accentMat);
    frontDrum.rotation.z = Math.PI / 2;
    frontDrum.position.set(0, -0.07, roverZ - 0.34);
    root.add(frontDrum);

    const dish = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.07, 16), accentMat);
    dish.position.set(0.12, 0.17, roverZ + 0.12);
    dish.rotation.x = -0.5;
    root.add(dish);
  } else if (tier === 9) {
    // Tier 9: Orbital Magnetic Ring Sweeper (Glowing suspended orbital halo + triple stabilizer fins!)
    addGrip(0.22);
    const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.56, 14), darkSlateMat);
    boom.position.set(0, 0.04, -0.3);
    boom.rotation.x = Math.PI / 2;
    root.add(boom);

    const ringCenterZ = -0.92;
    const outerHalo = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.042, 14, 40), bodyMat);
    outerHalo.rotation.x = Math.PI / 2;
    outerHalo.position.set(0, -0.02, ringCenterZ);
    root.add(outerHalo);

    const innerEnergyRing = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.028, 12, 36), accentMat);
    innerEnergyRing.rotation.x = Math.PI / 2;
    innerEnergyRing.position.set(0, -0.02, ringCenterZ);
    root.add(innerEnergyRing);

    const coreOrb = new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 16), accentMat);
    coreOrb.position.set(0, 0.02, ringCenterZ);
    root.add(coreOrb);

    // Triple orbital wing fins radiating around the halo
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const fin = new THREE.Mesh(new RoundedBoxGeometry(0.12, 0.05, 0.28, 2, 0.01), darkSlateMat);
      fin.position.set(Math.cos(a) * 0.44, 0.04, ringCenterZ + Math.sin(a) * 0.44);
      fin.rotation.y = -a;
      root.add(fin);
    }
  } else {
    // Tier 10: Mega Lunar Harvester (Massive industrial dual-drum wing-plow harvester with reactor core!)
    addGrip(0.24);
    const gantry = new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.14, 0.6, 3, 0.02), darkSlateMat);
    gantry.position.set(0, 0.03, -0.32);
    root.add(gantry);

    const hullZ = -0.88;
    const mainHull = new THREE.Mesh(new RoundedBoxGeometry(0.86, 0.22, 0.56, 4, 0.035), bodyMat);
    mainHull.position.set(0, 0.01, hullZ);
    root.add(mainHull);

    // Central golden reactor dome + dual glowing energy rings
    const reactor = new THREE.Mesh(new THREE.SphereGeometry(0.18, 22, 18), accentMat);
    reactor.position.set(0, 0.15, hullZ);
    root.add(reactor);

    // Twin massive side harvester wing-plows
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(new RoundedBoxGeometry(0.38, 0.12, 0.44, 3, 0.02), darkSlateMat);
      wing.position.set(side * 0.54, -0.02, hullZ - 0.12);
      wing.rotation.y = side * -0.26;
      root.add(wing);

      const wingEdge = new THREE.Mesh(new RoundedBoxGeometry(0.4, 0.05, 0.08, 2, 0.01), accentMat);
      wingEdge.position.set(side * 0.56, -0.05, hullZ - 0.32);
      wingEdge.rotation.y = side * -0.26;
      root.add(wingEdge);
    }

    // Twin giant glowing front harvester drums
    for (const dz of [-0.36, -0.52]) {
      const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.18, 20), accentMat);
      drum.rotation.z = Math.PI / 2;
      drum.position.set(0, -0.06, hullZ + dz);
      root.add(drum);
    }
  }

  root.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      child.castShadow = false;
      child.receiveShadow = false;
    }
  });

  return root;
}

/**
 * Builds the First-Person smooth cobalt-blue rounded arm that holds the active sweeping tool in FPP.
 */
export function createFirstPersonArm(): THREE.Group {
  const arm = new THREE.Group();

  const armMat = new THREE.MeshPhysicalMaterial({
    color: 0x1b98e0,
    roughness: 0.54,
    metalness: 0.0,
    sheen: 0.3,
    sheenRoughness: 0.7,
    sheenColor: new THREE.Color(0x63c5f8),
  });

  const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.36, 10, 18), armMat);
  forearm.rotation.x = Math.PI / 2;
  forearm.position.set(0.02, -0.035, 0.24);
  arm.add(forearm);

  const handTip = new THREE.Mesh(new THREE.SphereGeometry(0.072, 18, 16), armMat);
  handTip.position.set(0.01, -0.025, 0.03);
  arm.add(handTip);

  return arm;
}

function createCallsignSprite(callsign: string, colorHex: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = 'rgba(7, 11, 20, 0.88)';
  ctx.fillRect(16, 12, 224, 40);
  ctx.strokeStyle = colorHex;
  ctx.lineWidth = 2;
  ctx.strokeRect(16, 12, 224, 40);

  ctx.font = '700 22px "JetBrains Mono", monospace';
  ctx.fillStyle = '#F1F5F9';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(callsign, 128, 33);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.1, 0.52, 1);
  sprite.position.set(0, 2.48, 0);
  return sprite;
}

/**
 * Builds the seamless, smooth tapered bell-pill silhouette (head + torso in one fluid LatheGeometry)
 * matching the exact proportions of the user's reference character.
 */
function createSmoothPillBodyGeometry(): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [
    // Flat bottom with crisp soft bevel at y = 0.64
    new THREE.Vector2(0.0, 0.64),
    new THREE.Vector2(0.245, 0.64),
    new THREE.Vector2(0.275, 0.652),
    new THREE.Vector2(0.292, 0.68),
    new THREE.Vector2(0.296, 0.74),
    // Gently tapering pastel torso
    new THREE.Vector2(0.292, 0.88),
    new THREE.Vector2(0.28, 1.04),
    new THREE.Vector2(0.262, 1.2),
    // Subtle shoulder-to-neck transition under the ribbed scarf
    new THREE.Vector2(0.24, 1.32),
    new THREE.Vector2(0.222, 1.42),
    // Smooth round face & dome crown up to y = 1.78
    new THREE.Vector2(0.214, 1.5),
    new THREE.Vector2(0.205, 1.57),
    new THREE.Vector2(0.184, 1.64),
    new THREE.Vector2(0.146, 1.705),
    new THREE.Vector2(0.092, 1.752),
    new THREE.Vector2(0.036, 1.775),
    new THREE.Vector2(0.0, 1.78),
  ];
  const geo = new THREE.LatheGeometry(pts, 48);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the upper half of the smooth teardrop arm (shoulder y = 0 down to rounded elbow y = -0.34).
 * Overlaps seamlessly with the lower forearm ball so at rest it looks like one fluid clay shape,
 * while bending softly at the elbow during walking, jumping, and sweeping!
 */
function createUpperTeardropArmGeometry(): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.0, -0.422),
    new THREE.Vector2(0.044, -0.41),
    new THREE.Vector2(0.072, -0.384),
    new THREE.Vector2(0.084, -0.34),
    new THREE.Vector2(0.08, -0.22),
    new THREE.Vector2(0.072, -0.11),
    new THREE.Vector2(0.062, -0.04),
    new THREE.Vector2(0.046, -0.006),
    new THREE.Vector2(0.022, 0.012),
    new THREE.Vector2(0.0, 0.018),
  ];
  const geo = new THREE.LatheGeometry(pts, 28);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the plump lower half of the teardrop arm (elbow pivot y = 0 down to rounded hand tip y = -0.42).
 */
function createLowerTeardropArmGeometry(): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.0, -0.42),
    new THREE.Vector2(0.036, -0.412),
    new THREE.Vector2(0.072, -0.385),
    new THREE.Vector2(0.092, -0.34),
    new THREE.Vector2(0.096, -0.27),
    new THREE.Vector2(0.093, -0.15),
    new THREE.Vector2(0.086, -0.04),
    new THREE.Vector2(0.083, 0.0),
    new THREE.Vector2(0.072, 0.042),
    new THREE.Vector2(0.044, 0.07),
    new THREE.Vector2(0.0, 0.082),
  ];
  const geo = new THREE.LatheGeometry(pts, 28);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Compact, ultra-flexible sculpted minimalist blue scarf character faithful to the reference image:
 * scaled cleanly to ~1.03m tall with articulated waist, knees, ankles, elbows, squash-and-stretch root,
 * and a 2-segment flowing ribbed scarf tail for expressive clay motion.
 */
export function createAstronautRig(
  callsign: string,
  colorHex: string,
  tier: number,
  showLabel = true
): AstronautRig {
  const group = new THREE.Group();

  // Compact toy-clay scale (~1.03m tall instead of 1.78m) so character feels nimble and matches the brush
  const scaleGroup = new THREE.Group();
  scaleGroup.scale.setScalar(0.58);
  group.add(scaleGroup);

  // Volume-preserving squash & stretch pivot grounded cleanly at y = 0
  const squashGroup = new THREE.Group();
  scaleGroup.add(squashGroup);

  // Pelvis / hip root at y = 0.58 (handles hip roll, hop, and center-of-gravity motion)
  const bodyGroup = new THREE.Group();
  bodyGroup.position.set(0, 0.58, 0);
  squashGroup.add(bodyGroup);

  // Soft pastel sky-blue matte clay/vinyl body & head (#89D4F5)
  const bodySkyMat = new THREE.MeshPhysicalMaterial({
    color: 0x89d4f5,
    roughness: 0.52,
    metalness: 0.0,
    sheen: 0.36,
    sheenRoughness: 0.68,
    sheenColor: new THREE.Color(0xd2f2ff),
  });

  // Vibrant cerulean cyan ribbed scarf (#25B2EA)
  const scarfMat = new THREE.MeshPhysicalMaterial({
    color: 0x25b2ea,
    roughness: 0.58,
    metalness: 0.0,
    sheen: 0.28,
    sheenRoughness: 0.72,
    sheenColor: new THREE.Color(0x88dfff),
  });

  // Crisp dark-teal knit groove shadow lines on scarf (#115F85)
  const scarfGrooveMat = new THREE.MeshStandardMaterial({
    color: 0x115f85,
    roughness: 0.72,
    metalness: 0.02,
  });

  // Rich cobalt-azure arms, pelvis & legs (#1997E0)
  const limbBlueMat = new THREE.MeshPhysicalMaterial({
    color: 0x1997e0,
    roughness: 0.52,
    metalness: 0.0,
    sheen: 0.32,
    sheenRoughness: 0.68,
    sheenColor: new THREE.Color(0x6ec9fa),
  });

  // Deep navy-indigo deadpan eyes & mouth (#282C47)
  const faceDarkMat = new THREE.MeshStandardMaterial({
    color: 0x282c47,
    roughness: 0.26,
    metalness: 0.05,
  });

  // 1. Cobalt-Blue Pelvis Base (directly beneath the light-blue torso waist seam)
  const pelvis = new THREE.Mesh(
    new RoundedBoxGeometry(0.51, 0.14, 0.42, 6, 0.06),
    limbBlueMat
  );
  pelvis.position.set(0, 0.02, 0);
  pelvis.castShadow = true;
  bodyGroup.add(pelvis);

  // 2. Articulated Flexible Cobalt-Blue Legs (Hip -> Knee -> Ankle/Foot)
  const makeLeg = (xOffset: number) => {
    const legGroup = new THREE.Group();
    legGroup.position.set(xOffset, 0, 0);

    // Smooth hip ball so big leg swings never reveal gaps
    const hipBall = new THREE.Mesh(new THREE.SphereGeometry(0.097, 18, 14), limbBlueMat);
    hipBall.castShadow = true;
    legGroup.add(hipBall);

    // Upper thigh segment (0 down to -0.26)
    const thigh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.098, 0.096, 0.26, 22),
      limbBlueMat
    );
    thigh.position.set(0, -0.13, 0);
    thigh.castShadow = true;
    legGroup.add(thigh);

    // Flexible knee joint at y = -0.26
    const kneeGroup = new THREE.Group();
    kneeGroup.position.set(0, -0.26, 0);
    legGroup.add(kneeGroup);

    const kneeBall = new THREE.Mesh(new THREE.SphereGeometry(0.096, 18, 14), limbBlueMat);
    kneeBall.castShadow = true;
    kneeGroup.add(kneeBall);

    // Lower shin segment (0 down to -0.24)
    const shin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.096, 0.094, 0.24, 22),
      limbBlueMat
    );
    shin.position.set(0, -0.12, 0);
    shin.castShadow = true;
    kneeGroup.add(shin);

    // Flexible ankle & pillowy rounded marshmallow foot at y = -0.252 (sole sits cleanly at total y = 0!)
    const footGroup = new THREE.Group();
    footGroup.position.set(0, -0.252, 0);
    kneeGroup.add(footGroup);

    const heelBall = new THREE.Mesh(new THREE.SphereGeometry(0.095, 18, 14), limbBlueMat);
    heelBall.scale.set(1, 0.72, 1);
    heelBall.castShadow = true;
    footGroup.add(heelBall);

    const footMesh = new THREE.Mesh(
      new RoundedBoxGeometry(0.188, 0.135, 0.31, 6, 0.064),
      limbBlueMat
    );
    footMesh.position.set(0, -0.002, 0.072);
    footMesh.castShadow = true;
    footGroup.add(footMesh);

    return { legGroup, kneeGroup, footGroup };
  };

  // In local space (+Z forward): +X is character's LEFT, -X is character's RIGHT
  const leftLegParts = makeLeg(0.136);
  const rightLegParts = makeLeg(-0.136);
  bodyGroup.add(leftLegParts.legGroup, rightLegParts.legGroup);

  // 3. Articulated Waist / Torso Pivot (sits right at the pelvis seam so upper body twists & leans fluidly!)
  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, 0.06, 0);
  bodyGroup.add(torsoGroup);

  const bodyMesh = new THREE.Mesh(createSmoothPillBodyGeometry(), bodySkyMat);
  bodyMesh.position.set(0, -0.64, 0); // Aligns body bottom (y=0.64) directly to waist pivot (y=0)
  bodyMesh.scale.set(1.0, 1.0, 0.86);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  torsoGroup.add(bodyMesh);

  // 4. Deadpan Cute Minimalist Face (subtle look-ahead yaw & curious tilt!)
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.84, 0);
  torsoGroup.add(headGroup);

  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.018, 14, 12), faceDarkMat);
    eye.scale.set(1.0, 1.08, 0.52);
    eye.position.set(side * 0.082, 0.052, 0.173);
    headGroup.add(eye);
  }

  const mouth = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.0068, 0.056, 6, 12),
    faceDarkMat
  );
  mouth.rotation.z = Math.PI / 2;
  mouth.scale.set(1.0, 1.0, 0.6);
  mouth.position.set(0.016, -0.008, 0.185);
  headGroup.add(mouth);

  // 5. Iconic Ribbed Cyan Scarf Wrapped Around the Neck + 2-Segment Flowing Pleated Scarf Tail
  const scarfWrapGroup = new THREE.Group();
  scarfWrapGroup.position.set(0, 0.715, 0);
  torsoGroup.add(scarfWrapGroup);

  const wrapSpecs = [
    { y: 0.054, r: 0.246, tube: 0.026, zScale: 0.89 },
    { y: 0.018, r: 0.256, tube: 0.027, zScale: 0.89 },
    { y: -0.018, r: 0.266, tube: 0.027, zScale: 0.89 },
    { y: -0.054, r: 0.275, tube: 0.028, zScale: 0.89 },
  ];
  for (let i = 0; i < wrapSpecs.length; i++) {
    const w = wrapSpecs[i];
    const ridge = new THREE.Mesh(
      new THREE.TorusGeometry(w.r, w.tube, 14, 44),
      scarfMat
    );
    ridge.rotation.x = Math.PI / 2;
    ridge.scale.set(1, w.zScale, 1);
    ridge.position.y = w.y;
    ridge.castShadow = true;
    scarfWrapGroup.add(ridge);

    if (i < wrapSpecs.length - 1) {
      const next = wrapSpecs[i + 1];
      const groove = new THREE.Mesh(
        new THREE.TorusGeometry((w.r + next.r) * 0.5 + 0.014, 0.0055, 8, 44),
        scarfGrooveMat
      );
      groove.rotation.x = Math.PI / 2;
      groove.scale.set(1, w.zScale, 1);
      groove.position.y = (w.y + next.y) * 0.5;
      scarfWrapGroup.add(groove);
    }
  }

  // 2-segment articulated pleated scarf tail (upper + lower trailing hinge for fluid wave motion!)
  const scarfTail = new THREE.Group();
  scarfTail.position.set(-0.042, 0.67, 0.238);
  torsoGroup.add(scarfTail);

  const scarfTailLower = new THREE.Group();
  scarfTailLower.position.set(0, -0.255, 0.012);
  scarfTail.add(scarfTailLower);

  const ribCount = 6;
  const ribSpacing = 0.024;
  const ribStartX = -((ribCount - 1) * ribSpacing) / 2;
  const upperLen = 0.268;
  const lowerLengths = [0.255, 0.268, 0.252, 0.272, 0.262, 0.246];

  for (let i = 0; i < ribCount; i++) {
    const rx = ribStartX + i * ribSpacing;
    // Upper segment rib
    const upperRib = new THREE.Mesh(
      new RoundedBoxGeometry(0.021, upperLen, 0.032, 3, 0.008),
      scarfMat
    );
    upperRib.position.set(rx, -upperLen * 0.5, 0.014);
    upperRib.rotation.x = -0.045;
    upperRib.castShadow = true;
    scarfTail.add(upperRib);

    // Lower segment rib (articulates smoothly behind upper segment!)
    const lowLen = lowerLengths[i];
    const lowerRib = new THREE.Mesh(
      new RoundedBoxGeometry(0.021, lowLen, 0.031, 3, 0.008),
      scarfMat
    );
    lowerRib.position.set(rx, -lowLen * 0.5 + 0.008, 0.006);
    lowerRib.castShadow = true;
    scarfTailLower.add(lowerRib);

    if (i < ribCount - 1) {
      const upperSeam = new THREE.Mesh(
        new THREE.BoxGeometry(0.0045, upperLen * 0.96, 0.028),
        scarfGrooveMat
      );
      upperSeam.position.set(rx + ribSpacing * 0.5, -upperLen * 0.5, 0.018);
      upperSeam.rotation.x = -0.045;
      scarfTail.add(upperSeam);

      const lowerSeam = new THREE.Mesh(
        new THREE.BoxGeometry(0.0045, lowLen * 0.94, 0.027),
        scarfGrooveMat
      );
      lowerSeam.position.set(rx + ribSpacing * 0.5, -lowLen * 0.5 + 0.008, 0.01);
      scarfTailLower.add(lowerSeam);
    }
  }

  // 6. Flexible 2-Segment Teardrop Arms (Shoulder + Softly Bending Elbow Forearm!)
  const upperArmGeo = createUpperTeardropArmGeometry();
  const lowerArmGeo = createLowerTeardropArmGeometry();

  const makeArm = (side: -1 | 1) => {
    const armGroup = new THREE.Group();
    // +1 = LEFT (+X), -1 = RIGHT (-X)
    armGroup.position.set(side * 0.302, 0.615, -0.005);

    const upperMesh = new THREE.Mesh(upperArmGeo, limbBlueMat);
    upperMesh.rotation.z = side * 0.085;
    upperMesh.castShadow = true;
    armGroup.add(upperMesh);

    const forearmGroup = new THREE.Group();
    forearmGroup.position.set(side * 0.029, -0.34, 0);
    armGroup.add(forearmGroup);

    const lowerMesh = new THREE.Mesh(lowerArmGeo, limbBlueMat);
    lowerMesh.rotation.z = side * 0.06;
    lowerMesh.castShadow = true;
    forearmGroup.add(lowerMesh);

    return { armGroup, forearmGroup };
  };

  const leftArmParts = makeArm(1);
  const rightArmParts = makeArm(-1);
  torsoGroup.add(leftArmParts.armGroup, rightArmParts.armGroup);

  // Mount active sweeping tool right at the lower tip of the flexible right teardrop forearm!
  const toolMount = new THREE.Group();
  toolMount.position.set(-0.028, -0.33, 0.075);
  toolMount.rotation.y = Math.PI;
  toolMount.rotation.x = -0.28;
  toolMount.scale.setScalar(1.22); // Keeps brush head crisp & readable on the smaller clay body
  toolMount.add(createToolModel(tier));
  rightArmParts.forearmGroup.add(toolMount);

  const ringGeo = new THREE.RingGeometry(0.88, 1.0, 40);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(colorHex),
    transparent: true,
    opacity: 0.45,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const sweepRing = new THREE.Mesh(ringGeo, ringMat);
  sweepRing.position.set(0, 0.08, 0);
  group.add(sweepRing);

  const labelSprite = createCallsignSprite(callsign, colorHex);
  labelSprite.scale.set(1.45, 0.36, 1);
  labelSprite.position.set(0, 1.38, 0);
  labelSprite.visible = showLabel;
  group.add(labelSprite);

  return {
    group,
    squashGroup,
    bodyGroup,
    torsoGroup,
    headGroup,
    scarfTail,
    scarfTailLower,
    leftLeg: leftLegParts.legGroup,
    rightLeg: rightLegParts.legGroup,
    leftKnee: leftLegParts.kneeGroup,
    rightKnee: rightLegParts.kneeGroup,
    leftFoot: leftLegParts.footGroup,
    rightFoot: rightLegParts.footGroup,
    leftArm: leftArmParts.armGroup,
    rightArm: rightArmParts.armGroup,
    leftForearm: leftArmParts.forearmGroup,
    rightForearm: rightArmParts.forearmGroup,
    toolMount,
    sweepRing,
    labelSprite,
    currentTier: tier,
  };
}

function createSolarCoronaTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const half = size / 2;

  const grad = ctx.createRadialGradient(half, half, 4, half, half, half);
  grad.addColorStop(0, 'rgba(255, 254, 245, 1.0)');
  grad.addColorStop(0.14, 'rgba(255, 245, 214, 0.9)');
  grad.addColorStop(0.36, 'rgba(255, 214, 152, 0.34)');
  grad.addColorStop(0.68, 'rgba(180, 208, 255, 0.08)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates a crisp pinpoint star sprite with subtle authentic optical diffraction halo
 * so stars stay razor-sharp at native screen resolution across the entire lunar sky.
 */
function createCrispStarTexture(): THREE.CanvasTexture {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const half = size / 2;

  const grad = ctx.createRadialGradient(half, half, 0.5, half, half, half);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.18, 'rgba(248, 252, 255, 0.92)');
  grad.addColorStop(0.42, 'rgba(210, 232, 255, 0.32)');
  grad.addColorStop(0.75, 'rgba(170, 205, 255, 0.06)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * High-detail realistic Saturn ring texture with authentic C/B/A ring opacity and Cassini Division.
 */
function createSaturnRingTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 8;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  for (let x = 0; x < w; x++) {
    const t = x / (w - 1);
    const fineBand = Math.sin(t * 140) * 0.07 + Math.cos(t * 62) * 0.05;
    let alpha = 0;
    let color = '226, 204, 172';

    if (t < 0.14) {
      // Translucent inner C ring
      alpha = 0.24 * (t / 0.14);
      color = '178, 162, 144';
    } else if (t < 0.56) {
      // Bright dense B ring
      alpha = THREE.MathUtils.clamp(0.9 + fineBand, 0.65, 0.98);
      color = t < 0.34 ? '234, 212, 178' : '220, 194, 158';
    } else if (t < 0.635) {
      // Sharp dark Cassini Division
      alpha = 0.04;
    } else if (t < 0.94) {
      // Outer A ring with subtle Encke gap
      const isEncke = t > 0.855 && t < 0.87;
      alpha = isEncke ? 0.08 : THREE.MathUtils.clamp(0.76 + fineBand, 0.5, 0.88);
      color = '208, 190, 166';
    } else {
      alpha = Math.max(0, (1 - t) / 0.06) * 0.35;
    }

    ctx.fillStyle = `rgba(${color}, ${alpha.toFixed(3)})`;
    ctx.fillRect(x, 0, 1, h);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Realistic Rayleigh Fresnel atmospheric limb scattering shell for Earth.
 */
function createEarthAtmosphereMaterial(sunDir: THREE.Vector3): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: sunDir.clone().normalize() },
    },
    vertexShader: `
      varying vec3 vNormalWorld;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDir;
      varying vec3 vNormalWorld;
      varying vec3 vWorldPos;
      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(0.0, dot(viewDir, vNormalWorld)), 3.1);
        float sunTerm = smoothstep(-0.28, 0.52, dot(vNormalWorld, uSunDir));
        vec3 col = mix(vec3(0.24, 0.64, 1.0), vec3(0.76, 0.92, 1.0), fresnel);
        float alpha = fresnel * (0.16 + 0.84 * sunTerm);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.FrontSide,
  });
}

export interface SolarSystemSkyRig {
  group: THREE.Group;
  earthMesh: THREE.Mesh;
  jupiterMesh: THREE.Mesh;
  saturnMesh: THREE.Mesh;
  marsMesh: THREE.Mesh;
  sunDirection: THREE.Vector3;
}

/**
 * High-Resolution Real Deep-Space Solar System Sky:
 * Photorealistic Milky Way astrophotography dome + dual-pass native-crisp pinpoint starfield
 * (6,300+ sharp stars with authentic spectral colors) + realistic Sun & NASA-mapped Earth,
 * ringed Saturn, Jupiter, and Mars.
 */
export function createSolarSystemSky(anisotropy: number): SolarSystemSkyRig {
  const group = new THREE.Group();
  const texLoader = new THREE.TextureLoader();

  const loadSkyTex = (url: string) => {
    const tex = texLoader.load(url);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = anisotropy;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    return tex;
  };

  // 1. Real Deep-Space Milky Way Astrophotography Dome (tilted dramatically across the lunar sky)
  const milkywayTex = loadSkyTex(milkywaySkyUrl);
  milkywayTex.wrapS = THREE.RepeatWrapping;
  milkywayTex.wrapT = THREE.ClampToEdgeWrapping;

  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(960, 64, 48),
    new THREE.MeshBasicMaterial({
      map: milkywayTex,
      color: 0xffffff,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    })
  );
  skyDome.rotation.set(0.18, 0.55, 0.36);
  group.add(skyDome);

  // 2. Dual-Pass Native-Resolution Real Astronomical Starfield (razor-sharp on 4K/Retina displays!)
  const starPalette = [
    new THREE.Color('#FFFFFF'), // A/F white
    new THREE.Color('#D4E6FF'), // B blue-white
    new THREE.Color('#A8CBFF'), // O hot blue
    new THREE.Color('#FFF5DF'), // G solar yellow-white
    new THREE.Color('#FFD9A8'), // K warm amber
    new THREE.Color('#FFC092'), // M pale red-orange
  ];

  // Pass A: 5,500 ultra-fine pinpoint background stars (pixel-crisp at every viewing angle)
  const fineCount = 5500;
  const finePos = new Float32Array(fineCount * 3);
  const fineColors = new Float32Array(fineCount * 3);

  for (let i = 0; i < fineCount; i++) {
    const u = grainHash(i * 17 + 1, 5);
    const v = grainHash(i * 31 + 7, 13);
    const theta = u * Math.PI * 2;
    // Concentrate ~35% of fine stars near the galactic Milky Way plane for realistic star density
    const inBand = i % 3 === 0;
    const bandSpread = (grainHash(i * 43 + 3, 59) - 0.5) * 0.42;
    const phi = inBand ? Math.PI * 0.5 + bandSpread : Math.acos(2 * v - 1);
    const r = 740 + grainHash(i * 7, 19) * 140;

    let sx = r * Math.sin(phi) * Math.cos(theta);
    let sy = r * Math.cos(phi);
    let sz = r * Math.sin(phi) * Math.sin(theta);

    if (inBand) {
      // Align galactic star band with the tilted Milky Way dome
      const cZ = Math.cos(0.36);
      const sZ = Math.sin(0.36);
      const rx = sx * cZ - sy * sZ;
      const ry = sx * sZ + sy * cZ;
      sx = rx;
      sy = ry;
    }

    finePos[i * 3] = sx;
    finePos[i * 3 + 1] = sy;
    finePos[i * 3 + 2] = sz;

    const col = starPalette[Math.floor(grainHash(i * 23, 41) * starPalette.length)];
    const brightness = 0.28 + Math.pow(grainHash(i * 11, 29), 1.9) * 0.72;
    fineColors[i * 3] = col.r * brightness;
    fineColors[i * 3 + 1] = col.g * brightness;
    fineColors[i * 3 + 2] = col.b * brightness;
  }

  const fineStarGeo = new THREE.BufferGeometry();
  fineStarGeo.setAttribute('position', new THREE.BufferAttribute(finePos, 3));
  fineStarGeo.setAttribute('color', new THREE.BufferAttribute(fineColors, 3));
  group.add(
    new THREE.Points(
      fineStarGeo,
      new THREE.PointsMaterial({
        size: 1.65,
        sizeAttenuation: false,
        vertexColors: true,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
        fog: false,
      })
    )
  );

  // Pass B: 800 bright constellation & hero stars with crisp optical glow
  const heroCount = 800;
  const heroPos = new Float32Array(heroCount * 3);
  const heroColors = new Float32Array(heroCount * 3);

  for (let i = 0; i < heroCount; i++) {
    const u = grainHash(i * 53 + 11, 71);
    const v = grainHash(i * 67 + 19, 89);
    const theta = u * Math.PI * 2;
    const phi = Math.acos(2 * v - 1);
    const r = 700 + grainHash(i * 13, 97) * 140;

    heroPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    heroPos[i * 3 + 1] = r * Math.cos(phi);
    heroPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

    const col = starPalette[Math.floor(grainHash(i * 37, 103) * starPalette.length)];
    const brightness = 0.58 + Math.pow(grainHash(i * 29, 109), 1.3) * 0.42;
    heroColors[i * 3] = col.r * brightness;
    heroColors[i * 3 + 1] = col.g * brightness;
    heroColors[i * 3 + 2] = col.b * brightness;
  }

  const heroStarGeo = new THREE.BufferGeometry();
  heroStarGeo.setAttribute('position', new THREE.BufferAttribute(heroPos, 3));
  heroStarGeo.setAttribute('color', new THREE.BufferAttribute(heroColors, 3));
  group.add(
    new THREE.Points(
      heroStarGeo,
      new THREE.PointsMaterial({
        map: createCrispStarTexture(),
        size: 4.5,
        sizeAttenuation: false,
        vertexColors: true,
        transparent: true,
        blending: THREE.AdditiveBlending,
        opacity: 0.95,
        depthWrite: false,
        fog: false,
      })
    )
  );

  // 3. Blazing Realistic Sun + Soft Solar Corona Glare
  const sunDirection = new THREE.Vector3(-0.62, 0.38, -0.68).normalize();
  const sunPos = sunDirection.clone().multiplyScalar(640);

  const sunCore = new THREE.Mesh(
    new THREE.SphereGeometry(16, 32, 24),
    new THREE.MeshBasicMaterial({ color: 0xfffdf2, fog: false })
  );
  sunCore.position.copy(sunPos);
  group.add(sunCore);

  const sunCorona = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: createSolarCoronaTexture(),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    })
  );
  sunCorona.position.copy(sunPos);
  sunCorona.scale.set(240, 240, 1);
  group.add(sunCorona);

  // 4. Photorealistic NASA-Mapped Earthrise with Rayleigh Fresnel Atmosphere Glow
  const earthGroup = new THREE.Group();
  earthGroup.position.set(170, 120, -355);

  const earthMesh = new THREE.Mesh(
    new THREE.SphereGeometry(50, 64, 48),
    new THREE.MeshStandardMaterial({
      map: loadSkyTex(earthMapUrl),
      roughness: 0.72,
      metalness: 0.06,
      fog: false,
    })
  );
  earthMesh.rotation.z = THREE.MathUtils.degToRad(22);
  earthMesh.rotation.y = THREE.MathUtils.degToRad(-35);
  earthGroup.add(earthMesh);

  const earthAtmo = new THREE.Mesh(
    new THREE.SphereGeometry(52.2, 48, 36),
    createEarthAtmosphereMaterial(sunDirection)
  );
  earthGroup.add(earthAtmo);
  group.add(earthGroup);

  // 5. Photorealistic Ringed Saturn
  const saturnGroup = new THREE.Group();
  saturnGroup.position.set(365, 185, 165);

  const saturnMesh = new THREE.Mesh(
    new THREE.SphereGeometry(22, 48, 36),
    new THREE.MeshStandardMaterial({
      map: loadSkyTex(saturnMapUrl),
      roughness: 0.82,
      metalness: 0.02,
      fog: false,
    })
  );
  saturnGroup.add(saturnMesh);

  const innerR = 27;
  const outerR = 50;
  const ringGeo = new THREE.RingGeometry(innerR, outerR, 96, 1);
  const ringPos = ringGeo.attributes.position as THREE.BufferAttribute;
  const ringUv = ringGeo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < ringPos.count; i++) {
    const rx = ringPos.getX(i);
    const ry = ringPos.getY(i);
    const radialT = (Math.hypot(rx, ry) - innerR) / (outerR - innerR);
    ringUv.setXY(i, THREE.MathUtils.clamp(radialT, 0, 1), 0.5);
  }
  ringGeo.rotateX(Math.PI / 2);

  const saturnRing = new THREE.Mesh(
    ringGeo,
    new THREE.MeshStandardMaterial({
      map: createSaturnRingTexture(),
      roughness: 0.78,
      metalness: 0.02,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      fog: false,
    })
  );
  saturnRing.rotation.z = THREE.MathUtils.degToRad(26);
  saturnRing.rotation.x = THREE.MathUtils.degToRad(14);
  saturnGroup.add(saturnRing);
  group.add(saturnGroup);

  // 6. Photorealistic Jupiter
  const jupiterMesh = new THREE.Mesh(
    new THREE.SphereGeometry(28, 48, 36),
    new THREE.MeshStandardMaterial({
      map: loadSkyTex(jupiterMapUrl),
      roughness: 0.8,
      metalness: 0.02,
      fog: false,
    })
  );
  jupiterMesh.position.set(-340, 162, 235);
  jupiterMesh.rotation.y = THREE.MathUtils.degToRad(50);
  group.add(jupiterMesh);

  // 7. Photorealistic Mars
  const marsMesh = new THREE.Mesh(
    new THREE.SphereGeometry(14, 40, 32),
    new THREE.MeshStandardMaterial({
      map: loadSkyTex(marsMapUrl),
      roughness: 0.88,
      metalness: 0.02,
      fog: false,
    })
  );
  marsMesh.position.set(-285, 102, 72);
  group.add(marsMesh);

  return { group, earthMesh, jupiterMesh, saturnMesh, marsMesh, sunDirection };
}

/**
 * Smooth, pillowy soft-matte clay Moon pebbles & rounded horizon stones matching the Blue Scarf Character.
 */
export function createLunarBouldersInstanced(_anisotropy: number): THREE.InstancedMesh {
  const count = 165;
  // Smooth organic river-pebble clay rock (soft low-frequency undulation, zero jagged spikes!)
  const rockGeo = new THREE.SphereGeometry(1.0, 22, 16);
  const pos = rockGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const smoothWarp =
      1.0 +
      Math.sin(vx * 2.4 + vz * 1.9) * 0.1 +
      Math.cos(vy * 2.8 - vx * 1.6) * 0.08;
    // Gently flatten bottom so every clay pebble nestles snugly into the Moon floor
    const ySquash = vy < 0 ? 0.44 : 0.68;
    pos.setXYZ(i, vx * smoothWarp, vy * smoothWarp * ySquash, vz * smoothWarp);
  }
  rockGeo.computeVertexNormals();

  const rockMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 1.0,
    metalness: 0.0,
    specularIntensity: 0.0,
    envMapIntensity: 0.0,
    sheen: 0.0,
    clearcoat: 0.0,
  });

  const instanced = new THREE.InstancedMesh(rockGeo, rockMat, count);
  instanced.castShadow = true;
  instanced.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const pebblePalette = [
    new THREE.Color('#4B4D52'),
    new THREE.Color('#575A60'),
    new THREE.Color('#3F4146'),
    new THREE.Color('#63666D'),
    new THREE.Color('#6E7178'),
  ];

  for (let i = 0; i < count; i++) {
    const angle = grainHash(i * 19 + 3, 17) * Math.PI * 2;
    const isOuter = i < count * 0.7;
    const radius = isOuter
      ? WORLD_RADIUS + 3.5 + grainHash(i * 23, 31) * (TERRAIN_EXTENT - WORLD_RADIUS - 28)
      : 9 + grainHash(i * 29, 41) * (WORLD_RADIUS - 13);

    const wx = Math.cos(angle) * radius;
    const wz = Math.sin(angle) * radius;
    const wy = groundHeightAt(wx, wz);

    const baseScale = isOuter
      ? 1.3 + grainHash(i * 37, 53) * 3.6
      : 0.22 + grainHash(i * 43, 61) * 0.48;

    dummy.position.set(wx, wy + baseScale * 0.18, wz);
    dummy.rotation.set(
      (grainHash(i, 71) - 0.5) * 0.25,
      grainHash(i, 79) * Math.PI * 2,
      (grainHash(i, 83) - 0.5) * 0.25
    );
    dummy.scale.set(
      baseScale * (0.9 + grainHash(i, 89) * 0.32),
      baseScale * (0.78 + grainHash(i, 97) * 0.32),
      baseScale * (0.9 + grainHash(i, 101) * 0.32)
    );
    dummy.updateMatrix();
    instanced.setMatrixAt(i, dummy.matrix);

    const baseCol = pebblePalette[Math.floor(grainHash(i, 107) * pebblePalette.length)];
    color.copy(baseCol);
    instanced.setColorAt(i, color);
  }

  instanced.instanceMatrix.needsUpdate = true;
  if (instanced.instanceColor) instanced.instanceColor.needsUpdate = true;
  instanced.computeBoundingSphere();

  return instanced;
}
