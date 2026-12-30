/**
 * Bespoke procedural 3D supercar & hypercar models for RUSH ORIGINAL and AERO GT.
 *
 * Coordinate contract (matching renderer.ts & vehicle.ts):
 * - Nose faces +Z, left side faces +X, up is +Y.
 * - Overall length = 4.30 m (z from -2.15 to +2.15), tyres rest on y = 0.
 * - Articulated wheels named WheelFrontL, WheelFrontR, WheelRearL, WheelRearR,
 *   centered on each hub with userData.radius set; right-side wheels mirror via an inner
 *   holder rotated PI around Y so the wheel node spins around local +X with identity rotation.
 * - Materials follow renderer.ts naming hooks: CarPaint, WheelFace, WheelSpoke, Tire,
 *   Caliper, Glass, BrakeLight, Headlight, ThrusterGlow, Plate, Chrome, Carbon.
 * - Rear thruster exit empties named ThrusterMount0, ThrusterMount1.
 */
import * as THREE from 'three';
import {
  CageBuilder,
  HARD,
  type Vec3,
  cageToGeometries,
  flatGeo,
  lerp3,
  mirrorX,
  revolveX,
  subdivide,
  weldGeometries,
} from './car-subd.ts';

const DEG = Math.PI / 180;
const SUBD_LEVELS = 2;

export const PROCEDURAL_MODELS = {
  rushOriginal: 'procedural:rush-original',
  aeroGt: 'procedural:aero-gt',
} as const;

export function isProceduralModelPath(path: string): boolean {
  return path === PROCEDURAL_MODELS.rushOriginal || path === PROCEDURAL_MODELS.aeroGt;
}

export function buildProceduralCarModel(path: string): THREE.Group | null {
  if (path === PROCEDURAL_MODELS.rushOriginal) return buildRushOriginal();
  if (path === PROCEDURAL_MODELS.aeroGt) return buildAeroGt();
  return null;
}

// ============================================================================
// Procedural PBR Textures & Automotive Material Suite
// ============================================================================

function makeCanvas(width: number, height: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function createCarbonTexture(): THREE.CanvasTexture | null {
  const canvas = makeCanvas(128, 128);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#14161a';
  ctx.fillRect(0, 0, 128, 128);
  const cell = 16;
  for (let y = 0; y < 128; y += cell) {
    for (let x = 0; x < 128; x += cell) {
      const phase = ((x / cell) + (y / cell)) % 4;
      const bright = phase < 2;
      const grad = ctx.createLinearGradient(x, y, x + cell, y + cell);
      if (bright) {
        grad.addColorStop(0, '#2a2e36');
        grad.addColorStop(0.5, '#1b1e24');
        grad.addColorStop(1, '#101216');
      } else {
        grad.addColorStop(0, '#101216');
        grad.addColorStop(0.5, '#22262e');
        grad.addColorStop(1, '#14171c');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(x + 1, y + 1, cell - 2, cell - 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  return tex;
}

function createRotorTexture(): THREE.CanvasTexture | null {
  const canvas = makeCanvas(256, 256);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const cx = 128;
  const cy = 128;
  ctx.fillStyle = '#6f757e';
  ctx.fillRect(0, 0, 256, 256);
  // Concentric brushed ceramic-iron machining bands
  for (let r = 34; r < 124; r += 2) {
    const v = 104 + Math.round(Math.sin(r * 0.9) * 16 + (r % 6 === 0 ? 12 : 0));
    ctx.strokeStyle = `rgb(${v},${v + 2},${v + 6})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Curved cross-drilled cooling hole pattern
  ctx.fillStyle = '#1b1e23';
  for (let s = 0; s < 12; s++) {
    const base = (s / 12) * Math.PI * 2;
    for (let k = 0; k < 4; k++) {
      const r = 56 + k * 15;
      const a = base + k * 0.085;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 3.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPlateTexture(text: string, accentHex: string): THREE.CanvasTexture | null {
  const canvas = makeCanvas(512, 160);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#101318';
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = '#38404d';
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 496, 144);
  ctx.fillStyle = accentHex;
  ctx.fillRect(16, 16, 48, 128);
  ctx.fillStyle = '#f2f4f7';
  ctx.font = '700 84px "Inter", "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 286, 86);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface CarMaterials {
  paint: THREE.MeshPhysicalMaterial;
  trimBlack: THREE.MeshStandardMaterial;
  carbon: THREE.MeshPhysicalMaterial;
  glass: THREE.MeshPhysicalMaterial;
  clearLens: THREE.MeshPhysicalMaterial;
  wheelFace: THREE.MeshStandardMaterial;
  wheelSpoke: THREE.MeshStandardMaterial;
  wheelDark: THREE.MeshStandardMaterial;
  tire: THREE.MeshStandardMaterial;
  rotor: THREE.MeshStandardMaterial;
  caliper: THREE.MeshStandardMaterial;
  chrome: THREE.MeshStandardMaterial;
  exhaustTint: THREE.MeshStandardMaterial;
  headlight: THREE.MeshStandardMaterial;
  brakeLight: THREE.MeshStandardMaterial;
  thrusterGlow: THREE.MeshStandardMaterial;
  amber: THREE.MeshStandardMaterial;
  interior: THREE.MeshStandardMaterial;
  interiorAccent: THREE.MeshStandardMaterial;
  plate: THREE.MeshStandardMaterial;
  engineCover: THREE.MeshStandardMaterial;
}

function createCarMaterials(options: {
  paintHex: string;
  paintMetalness: number;
  paintRoughness: number;
  rimHex: string;
  plateText: string;
  accentHex: string;
  thrusterGlowHex: string;
}): CarMaterials {
  const carbonMap = createCarbonTexture();
  const rotorMap = createRotorTexture();
  const plateMap = createPlateTexture(options.plateText, options.accentHex);

  const paint = new THREE.MeshPhysicalMaterial({
    name: 'CarPaint',
    color: new THREE.Color(options.paintHex),
    metalness: options.paintMetalness,
    roughness: options.paintRoughness,
    clearcoat: 1,
    clearcoatRoughness: 0.045,
    envMapIntensity: 1.45,
  });

  const trimBlack = new THREE.MeshStandardMaterial({
    name: 'TrimBlack',
    color: '#121418',
    metalness: 0.15,
    roughness: 0.52,
    envMapIntensity: 0.9,
  });

  const carbon = new THREE.MeshPhysicalMaterial({
    name: 'Carbon',
    color: '#181b21',
    map: carbonMap,
    metalness: 0.22,
    roughness: 0.42,
    clearcoat: 0.38,
    clearcoatRoughness: 0.24,
    envMapIntensity: 1.0,
  });

  const glass = new THREE.MeshPhysicalMaterial({
    name: 'Glass',
    color: '#0a121a',
    metalness: 0.16,
    roughness: 0.04,
    clearcoat: 1,
    clearcoatRoughness: 0.025,
    transparent: true,
    opacity: 0.84,
    envMapIntensity: 1.75,
  });

  const clearLens = new THREE.MeshPhysicalMaterial({
    name: 'LensCover',
    color: '#cfe0f0',
    metalness: 0.08,
    roughness: 0.04,
    clearcoat: 1,
    clearcoatRoughness: 0.02,
    transparent: true,
    opacity: 0.26,
    depthWrite: false,
    envMapIntensity: 1.85,
  });

  const wheelFace = new THREE.MeshStandardMaterial({
    name: 'WheelFace',
    color: new THREE.Color(options.rimHex),
    metalness: 0.88,
    roughness: 0.2,
    envMapIntensity: 1.65,
  });

  const wheelSpoke = new THREE.MeshStandardMaterial({
    name: 'WheelSpoke',
    color: '#d8dde3',
    metalness: 0.92,
    roughness: 0.15,
    envMapIntensity: 1.7,
  });

  const wheelDark = new THREE.MeshStandardMaterial({
    name: 'WheelDark',
    color: '#171a20',
    metalness: 0.55,
    roughness: 0.38,
    envMapIntensity: 1.05,
  });

  const tire = new THREE.MeshStandardMaterial({
    name: 'Tire',
    color: '#151619',
    metalness: 0,
    roughness: 0.88,
    envMapIntensity: 0.5,
  });

  // Named 'CeramicRotor' (not matching /brake/i) so renderer.ts keeps realistic cross-drilled metallic ceramic finish
  const rotor = new THREE.MeshStandardMaterial({
    name: 'CeramicRotor',
    color: '#7c838d',
    map: rotorMap,
    metalness: 0.86,
    roughness: 0.34,
    envMapIntensity: 1.25,
  });

  const caliper = new THREE.MeshStandardMaterial({
    name: 'Caliper',
    color: '#dc241c',
    emissive: '#3a0604',
    emissiveIntensity: 0.25,
    metalness: 0.65,
    roughness: 0.24,
    envMapIntensity: 1.4,
  });

  const chrome = new THREE.MeshStandardMaterial({
    name: 'Chrome',
    color: '#dfe4eb',
    metalness: 0.96,
    roughness: 0.1,
    envMapIntensity: 1.75,
  });

  const exhaustTint = new THREE.MeshStandardMaterial({
    name: 'ExhaustTitanium',
    color: '#9ba3b4',
    metalness: 0.92,
    roughness: 0.2,
    envMapIntensity: 1.6,
  });

  const headlight = new THREE.MeshStandardMaterial({
    name: 'Headlight',
    color: '#f7fbff',
    emissive: '#e8f4ff',
    emissiveIntensity: 2.2,
    metalness: 0.1,
    roughness: 0.15,
  });

  const brakeLight = new THREE.MeshStandardMaterial({
    name: 'BrakeLight',
    color: '#ff2818',
    emissive: '#ff1c0e',
    emissiveIntensity: 1.85,
    metalness: 0.1,
    roughness: 0.18,
  });

  const thrusterGlow = new THREE.MeshStandardMaterial({
    name: 'ThrusterGlow',
    color: options.thrusterGlowHex,
    emissive: options.thrusterGlowHex,
    emissiveIntensity: 0.9,
    metalness: 0.1,
    roughness: 0.25,
  });

  const amber = new THREE.MeshStandardMaterial({
    name: 'AmberMarker',
    color: '#f59c1a',
    emissive: '#d87008',
    emissiveIntensity: 0.7,
    metalness: 0.2,
    roughness: 0.22,
  });

  const interior = new THREE.MeshStandardMaterial({
    name: 'InteriorAlcantara',
    color: '#17191e',
    metalness: 0.05,
    roughness: 0.84,
    envMapIntensity: 0.5,
  });

  const interiorAccent = new THREE.MeshStandardMaterial({
    name: 'InteriorAccent',
    color: new THREE.Color(options.accentHex).multiplyScalar(0.55),
    metalness: 0.12,
    roughness: 0.72,
  });

  const plate = new THREE.MeshStandardMaterial({
    name: 'Plate',
    color: '#ffffff',
    map: plateMap,
    metalness: 0.22,
    roughness: 0.32,
  });

  const engineCover = new THREE.MeshStandardMaterial({
    name: 'EnginePlenum',
    color: '#a8191e',
    metalness: 0.58,
    roughness: 0.32,
    envMapIntensity: 1.25,
  });

  return {
    paint,
    trimBlack,
    carbon,
    glass,
    clearLens,
    wheelFace,
    wheelSpoke,
    wheelDark,
    tire,
    rotor,
    caliper,
    chrome,
    exhaustTint,
    headlight,
    brakeLight,
    thrusterGlow,
    amber,
    interior,
    interiorAccent,
    plate,
    engineCover,
  };
}

// ============================================================================
// Shared Manifold Automotive Shell Builder (21 stations x 12 profile rows)
// ============================================================================

const SHELL_MAT = { paint: 0, black: 1, glass: 2, carbon: 3 } as const;
type Row = (Vec3 | null)[];

function archPoint(
  axle: { z: number; y: number },
  radius: number,
  thetaDeg: number,
  x: number,
): Vec3 {
  return [
    x,
    axle.y + radius * Math.sin(thetaDeg * DEG),
    axle.z + radius * Math.cos(thetaDeg * DEG),
  ];
}

interface ShellConfig {
  stations: Row[];
  sleeveMat: (s: number, j: number) => number;
  frontCapPoint: (u: number, w: number, top: Vec3, side: Vec3) => Vec3;
  rearCapPoint: (u: number, w: number, top: Vec3, side: Vec3) => Vec3;
  frontCapMat: (u: number, w: number) => number;
  rearCapMat: (u: number, w: number) => number;
  configureCreases: (
    b: CageBuilder,
    grid: (number | undefined)[][],
    capFront: number[][],
    capRear: number[][],
  ) => void;
  tunnelXFront?: number;
  tunnelXRear?: number;
}

function buildCap(
  b: CageBuilder,
  grid: (number | undefined)[][],
  s: number,
  topRow: number,
  place: (u: number, w: number, top: Vec3, side: Vec3) => Vec3,
): number[][] {
  const C: number[][] = [];
  for (let u = 0; u <= 6; u++) {
    C.push([]);
    for (let w = 0; w <= 5; w++) {
      if (w === 5) C[u].push(grid[s][topRow - u]!);
      else if (u === 6) C[u].push(grid[s][w]!);
      else {
        const top = b.position(grid[s][topRow - u]!);
        const side = b.position(grid[s][w]!);
        const p = place(u, w, top, side);
        if (u === 0) p[0] = 0;
        C[u].push(b.vertex(p));
      }
    }
  }
  return C;
}

function addCapFaces(
  b: CageBuilder,
  C: number[][],
  rear: boolean,
  mat: (u: number, w: number) => number,
) {
  for (let u = 0; u < 6; u++) {
    for (let w = 0; w < 5; w++) {
      const q = [C[u][w], C[u + 1][w], C[u + 1][w + 1], C[u][w + 1]];
      b.face(rear ? q.reverse() : q, mat(u, w));
    }
  }
}

function buildShellMeshes(config: ShellConfig, mats: CarMaterials): THREE.Group {
  const b = new CageBuilder();
  const S = config.stations;
  const NS = S.length;
  const NR = 12;
  const TOP = NR - 1;
  const grid: (number | undefined)[][] = S.map((row) =>
    row.map((p) => (p ? b.vertex(p) : undefined)),
  );
  const g = (s: number, j: number) => {
    const v = grid[s][j];
    if (v === undefined) throw new Error(`missing cage vertex s${s} j${j}`);
    return v;
  };

  for (let s = 0; s + 1 < NS; s++) {
    for (let j = 0; j + 1 < NR; j++) {
      const a = grid[s][j];
      const bb = grid[s + 1][j];
      const c = grid[s + 1][j + 1];
      const d = grid[s][j + 1];
      if (a === undefined || bb === undefined || c === undefined || d === undefined) continue;
      b.face([a, bb, c, d], config.sleeveMat(s, j));
    }
  }

  const capFront = buildCap(b, grid, 0, TOP, config.frontCapPoint);
  const capRear = buildCap(b, grid, NS - 1, TOP, config.rearCapPoint);
  addCapFaces(b, capFront, false, config.frontCapMat);
  addCapFaces(b, capRear, true, config.rearCapMat);

  b.creaseMaterialBorders();
  config.configureCreases(b, grid, capFront, capRear);

  // Wheel-well tunnel & underbody perimeter flange
  const bottom: number[] = [];
  const targets = new Map<number, Vec3>();
  const push = (v: number, t: Vec3) => {
    if (!targets.has(v)) bottom.push(v);
    targets.set(v, t);
  };
  for (let u = 0; u <= 6; u++) {
    const [x, y, z] = b.position(capFront[u][0]);
    push(capFront[u][0], [x * 0.92, y - 0.004, z - 0.24]);
  }
  const archFront = new Set([2, 3, 4, 5]);
  const archRear = new Set([14, 15, 16, 17]);
  const xinF = config.tunnelXFront ?? 0.62;
  const xinR = config.tunnelXRear ?? 0.58;
  for (let s = 1; s < NS - 1; s++) {
    const front = archFront.has(s);
    const inArch = front || archRear.has(s);
    const xin = front ? xinF : xinR;
    const tunnel = (p: Vec3): Vec3 => [
      xin,
      front ? p[1] - 0.035 * Math.max(0, (p[1] - 0.5) / 0.22) : p[1],
      p[2],
    ];
    if (inArch && (s === 2 || s === 14)) {
      for (let j = 0; j <= 4; j++) push(g(s, j), tunnel(b.position(g(s, j))));
    } else if (inArch && (s === 5 || s === 17)) {
      for (let j = 4; j >= 0; j--) push(g(s, j), tunnel(b.position(g(s, j))));
    } else if (inArch) {
      push(g(s, 4), tunnel(b.position(g(s, 4))));
    } else {
      const p = b.position(g(s, 0));
      push(g(s, 0), [p[0] - 0.16, p[1] - 0.004, p[2]]);
    }
  }
  for (let u = 6; u >= 0; u--) {
    const [x, y, z] = b.position(capRear[u][0]);
    push(capRear[u][0], [x * (u >= 4 ? 0.96 : 1), y, z + 0.22]);
  }
  b.flange(bottom, (v) => targets.get(v)!, SHELL_MAT.black, HARD);
  for (const s of [2, 5, 14, 17]) b.corner(g(s, 0));
  b.cornerMaterialTurns(36);

  const mirrored = mirrorX(b.cage);
  const refined = subdivide(mirrored, SUBD_LEVELS);
  const geos = cageToGeometries(refined, {
    splitSharpness: 1.8,
    autoSmoothAngle: 46 * DEG,
  });

  const matLookup: Record<number, { name: string; mat: THREE.Material }> = {
    [SHELL_MAT.paint]: { name: 'BodyShellPaint', mat: mats.paint },
    [SHELL_MAT.black]: { name: 'BodyShellTrim', mat: mats.trimBlack },
    [SHELL_MAT.glass]: { name: 'BodyShellGlass', mat: mats.glass },
    [SHELL_MAT.carbon]: { name: 'BodyShellCarbon', mat: mats.carbon },
  };

  const group = new THREE.Group();
  group.name = 'BodyShell';
  for (const [id, geo] of geos) {
    const entry = matLookup[id];
    if (!entry) continue;
    const mesh = new THREE.Mesh(geo, entry.mat);
    mesh.name = entry.name;
    group.add(mesh);
  }
  return group;
}

// ============================================================================
// Bespoke Multi-Spoke Forged Wheels + Drilled Ceramic Brakes + 6-Piston Calipers
// ============================================================================

interface WheelSpec {
  name: 'WheelFrontL' | 'WheelFrontR' | 'WheelRearL' | 'WheelRearR';
  hub: THREE.Vector3;
  radius: number;
  width: number;
  rimRadius: number;
}

type WheelStyle = 'splitFiveY' | 'centerLockTen';

function buildTyreGeometry(spec: WheelSpec): THREE.BufferGeometry {
  const R = spec.radius;
  const h = spec.width / 2;
  const rim = spec.rimRadius;
  const side = R - rim;
  const half: [number, number][] = [
    [rim + 0.005, h - 0.015],
    [rim + side * 0.28, h - 0.004],
    [rim + side * 0.62, h],
    [rim + side * 0.82, h - 0.002],
    [R - 0.013, h - 0.011],
    [R - 0.004, h - 0.025],
    [R, h - 0.044],
  ];
  const tread: [number, number][] = [
    [R, 0.18 * h],
    [R - 0.006, 0.22 * h],
    [R - 0.006, 0.3 * h],
    [R, 0.34 * h],
  ];
  const flip = (p: [number, number][]) =>
    p.map(([r, x]) => [r, -x] as [number, number]).reverse();
  const outerHalf: [number, number][] = [...tread, ...half.slice().reverse()];
  const profile = [...flip(outerHalf), ...outerHalf];
  const n = outerHalf.length;
  const corners = tread.flatMap((_, i) => [n - 1 - i, n + i]);
  return revolveX(profile, 56, corners);
}

function buildRimBarrelAndLip(spec: WheelSpec): {
  barrel: THREE.BufferGeometry;
  lip: THREE.BufferGeometry;
} {
  const rim = spec.rimRadius;
  const h = spec.width / 2;
  const barrel = revolveX(
    [
      [rim + 0.004, -h + 0.015],
      [rim - 0.012, -h + 0.018],
      [rim - 0.014, h - 0.04],
      [rim - 0.008, h - 0.022],
      [rim + 0.004, h - 0.016],
    ],
    48,
    [1, 3],
  );
  const lip = revolveX(
    [
      [rim + 0.007, h - 0.017],
      [rim + 0.005, h - 0.009],
      [rim - 0.004, h - 0.007],
      [rim - 0.014, h - 0.013],
      [rim - 0.016, h - 0.024],
    ],
    56,
  );
  return { barrel, lip };
}

function buildBrakeRotor(spec: WheelSpec): THREE.BufferGeometry {
  const rOuter = spec.rimRadius - 0.036;
  const rHat = 0.088;
  const discX = -0.024;
  // Two-sided textured rotor disc + inner ventilated ring
  const ring = new THREE.CylinderGeometry(rOuter, rOuter, 0.024, 40, 1, false);
  ring.rotateZ(Math.PI / 2);
  ring.translate(discX, 0, 0);
  // Center rotor hat
  const hat = new THREE.CylinderGeometry(rHat, rHat + 0.012, 0.044, 28);
  hat.rotateZ(Math.PI / 2);
  hat.translate(discX + 0.014, 0, 0);
  return weldGeometries([ring, hat]);
}

function extrudeSpoke(
  shape: THREE.Shape,
  depth: number,
  xBase: number,
  angle: number,
  concaveTilt = 0,
): THREE.BufferGeometry {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.003,
    bevelSize: 0.0024,
    bevelSegments: 2,
    curveSegments: 2,
  });
  geo.rotateY(Math.PI / 2);
  // Apply subtle concave dish (tips sit further outboard than hub root)
  if (concaveTilt !== 0) {
    const pos = geo.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      pos.setX(i, pos.getX(i) + y * concaveTilt);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
  }
  geo.translate(xBase, 0, 0);
  geo.rotateX(angle);
  return flatGeo(geo);
}

/** 5-Twin-Spoke Y-Forged GT Wheels (Rush Original). */
function buildSplitFiveSpokes(spec: WheelSpec): {
  face: THREE.BufferGeometry;
  accents: THREE.BufferGeometry;
  center: THREE.BufferGeometry;
} {
  const h = spec.width / 2;
  const rim = spec.rimRadius;
  const xHub = h - 0.052;
  const faceParts: THREE.BufferGeometry[] = [];
  const accentParts: THREE.BufferGeometry[] = [];

  for (let k = 0; k < 5; k++) {
    const baseAngle = (k * Math.PI * 2) / 5;
    for (const side of [-1, 1]) {
      const s = new THREE.Shape();
      // Sculpted Y-arm splitting cleanly from hub root to outer barrel
      const rootOff = side * 0.015;
      const midOff = side * 0.026;
      const tipOff = side * 0.056;
      const r0 = 0.046;
      const rMid = rim * 0.48;
      const r1 = rim - 0.011;
      s.moveTo(rootOff - 0.011, r0);
      s.lineTo(rootOff + 0.011, r0);
      s.lineTo(midOff + 0.01, rMid);
      s.lineTo(tipOff + 0.009, r1);
      s.lineTo(tipOff - 0.009, r1);
      s.lineTo(midOff - 0.01, rMid);
      s.closePath();
      faceParts.push(extrudeSpoke(s, 0.017, xHub, baseAngle, 0.13));
    }
    // 5 titanium lug bolts around the hub
    const lugAngle = baseAngle + Math.PI / 5;
    const lug = new THREE.CylinderGeometry(0.007, 0.007, 0.022, 10);
    lug.rotateZ(Math.PI / 2);
    lug.translate(xHub + 0.014, Math.cos(lugAngle) * 0.044, Math.sin(lugAngle) * 0.044);
    accentParts.push(lug);
  }

  // Sculpted hub flange + outer lip face ring (paintable with WheelFace)
  const hubRing = revolveX(
    [
      [0.068, xHub - 0.006],
      [0.065, xHub + 0.016],
      [0.032, xHub + 0.022],
      [0.028, xHub + 0.01],
    ],
    36,
  );
  faceParts.push(hubRing);

  const outerRing = revolveX(
    [
      [rim - 0.005, h - 0.011],
      [rim - 0.014, h - 0.01],
      [rim - 0.022, h - 0.022],
      [rim - 0.012, h - 0.025],
    ],
    56,
  );
  faceParts.push(outerRing);

  const centerCap = revolveX(
    [
      [0.032, xHub + 0.012],
      [0.03, xHub + 0.026],
      [0, xHub + 0.029],
    ],
    28,
  );
  const capRing = new THREE.TorusGeometry(0.03, 0.0025, 8, 28);
  capRing.rotateY(Math.PI / 2);
  capRing.translate(xHub + 0.025, 0, 0);
  accentParts.push(capRing);

  return {
    face: weldGeometries(faceParts),
    accents: weldGeometries(accentParts),
    center: centerCap,
  };
}

/** 10-Spoke Ultralight Motorsport Center-Lock Wheels (Aero GT). */
function buildCenterLockSpokes(spec: WheelSpec): {
  face: THREE.BufferGeometry;
  accents: THREE.BufferGeometry;
  center: THREE.BufferGeometry;
} {
  const h = spec.width / 2;
  const rim = spec.rimRadius;
  const xHub = h - 0.058;
  const faceParts: THREE.BufferGeometry[] = [];
  const accentParts: THREE.BufferGeometry[] = [];

  for (let k = 0; k < 10; k++) {
    const angle = (k * Math.PI * 2) / 10;
    const s = new THREE.Shape();
    const r0 = 0.044;
    const r1 = rim - 0.01;
    s.moveTo(-0.011, r0);
    s.lineTo(0.011, r0);
    s.lineTo(0.0075, r1);
    s.lineTo(-0.0075, r1);
    s.closePath();
    faceParts.push(extrudeSpoke(s, 0.015, xHub, angle, 0.165));
  }

  // Stepped motorsport hub + outer rim ring
  const hubCollar = revolveX(
    [
      [0.064, xHub - 0.008],
      [0.06, xHub + 0.016],
      [0.04, xHub + 0.02],
      [0.036, xHub + 0.008],
    ],
    36,
  );
  faceParts.push(hubCollar);

  const rimBand = revolveX(
    [
      [rim - 0.004, h - 0.012],
      [rim - 0.014, h - 0.01],
      [rim - 0.021, h - 0.022],
      [rim - 0.01, h - 0.026],
    ],
    56,
  );
  faceParts.push(rimBand);

  // Machined anodized hex center-lock nut (6-sided motorsport nut!)
  const hexNut = new THREE.CylinderGeometry(0.036, 0.04, 0.028, 6);
  hexNut.rotateZ(Math.PI / 2);
  hexNut.translate(xHub + 0.024, 0, 0);
  const lockRing = new THREE.TorusGeometry(0.044, 0.0032, 8, 32);
  lockRing.rotateY(Math.PI / 2);
  lockRing.translate(xHub + 0.017, 0, 0);
  accentParts.push(lockRing);

  return {
    face: weldGeometries(faceParts),
    accents: weldGeometries(accentParts),
    center: flatGeo(hexNut),
  };
}

function buildWheelsSet(
  specs: WheelSpec[],
  style: WheelStyle,
  mats: CarMaterials,
): { wheelNodes: THREE.Object3D[]; calipersMesh: THREE.Mesh } {
  const wheelNodes: THREE.Object3D[] = [];
  const caliperGeos: THREE.BufferGeometry[] = [];
  const meshCache = new Map<string, THREE.Mesh[]>();

  for (const spec of specs) {
    const key = `${style}/${spec.radius}/${spec.width}/${spec.rimRadius}`;
    let meshes = meshCache.get(key);
    if (!meshes) {
      const { barrel, lip } = buildRimBarrelAndLip(spec);
      const spokes =
        style === 'splitFiveY' ? buildSplitFiveSpokes(spec) : buildCenterLockSpokes(spec);
      const centerMat = style === 'centerLockTen' ? mats.caliper : mats.wheelDark;
      const parts: [string, THREE.BufferGeometry, THREE.Material][] = [
        ['Tyre', buildTyreGeometry(spec), mats.tire],
        ['RimFace', spokes.face, mats.wheelFace],
        ['RimLipAndHardware', weldGeometries([lip, spokes.accents]), mats.wheelSpoke],
        ['RimBarrel', barrel, mats.wheelDark],
        ['CenterHub', spokes.center, centerMat],
        ['BrakeRotor', buildBrakeRotor(spec), mats.rotor],
      ];
      meshes = parts.map(([name, geo, mat]) => {
        if (!geo.getAttribute('normal')) geo.computeVertexNormals();
        const m = new THREE.Mesh(geo, mat);
        m.name = name;
        return m;
      });
      meshCache.set(key, meshes);
    }

    const node = new THREE.Object3D();
    node.name = spec.name;
    node.position.copy(spec.hub);
    node.userData.radius = spec.radius;
    const right = spec.hub.x < 0;
    const holder = new THREE.Group();
    holder.name = `${spec.name}Parts`;
    if (right) holder.rotation.y = Math.PI;
    for (const mesh of meshes) holder.add(mesh.clone());
    node.add(holder);
    wheelNodes.push(node);

    // Sculpted 6-piston monoblock brake caliper behind the spokes (static on hub)
    const front = spec.hub.z > 0;
    const angle = front ? 2.35 : 0.78;
    const rr = spec.rimRadius - 0.068;
    const calShape = new THREE.Shape();
    calShape.moveTo(-0.04, -0.072);
    calShape.lineTo(0.036, -0.068);
    calShape.lineTo(0.044, 0);
    calShape.lineTo(0.036, 0.068);
    calShape.lineTo(-0.04, 0.072);
    calShape.closePath();
    const cal = new THREE.ExtrudeGeometry(calShape, {
      depth: 0.048,
      bevelEnabled: true,
      bevelThickness: 0.006,
      bevelSize: 0.005,
      bevelSegments: 2,
    });
    cal.center();
    cal.rotateY(Math.PI / 2);
    cal.rotateX(-(angle - Math.PI / 2));
    cal.translate(
      spec.hub.x + (right ? 0.028 : -0.028),
      spec.hub.y + Math.sin(angle) * rr,
      spec.hub.z + Math.cos(angle) * rr,
    );
    caliperGeos.push(flatGeo(cal));
  }

  const calipersMesh = new THREE.Mesh(weldGeometries(caliperGeos), mats.caliper);
  calipersMesh.name = 'BrakeCalipers';
  return { wheelNodes, calipersMesh };
}

// ============================================================================
// Shared Cockpit Interior & Mirror / Underbody Details
// ============================================================================

function buildCockpitInterior(
  mats: CarMaterials,
  options: { zCenter: number; seatSpanX: number; floorY: number; f1Yoke: boolean },
): THREE.Group {
  const g = new THREE.Group();
  g.name = 'CockpitInterior';
  const { zCenter, seatSpanX, floorY, f1Yoke } = options;

  // Dark cabin tub + rear bulkhead
  const tub = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.42, 1.55), mats.interior);
  tub.position.set(0, floorY + 0.16, zCenter);
  g.add(tub);

  // Sculpted center console tunnel
  const consoleGeo = new THREE.BoxGeometry(0.24, 0.34, 1.38);
  const consoleMesh = new THREE.Mesh(consoleGeo, mats.carbon);
  consoleMesh.position.set(0, floorY + 0.31, zCenter + 0.04);
  g.add(consoleMesh);

  // Curved dashboard cowl + digital binnacle
  const dash = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.24, 0.42), mats.interior);
  dash.position.set(0, floorY + 0.48, zCenter + 0.62);
  dash.rotation.x = 0.2;
  g.add(dash);

  const cluster = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.1, 0.04), mats.interiorAccent);
  cluster.position.set(seatSpanX, floorY + 0.61, zCenter + 0.48);
  cluster.rotation.x = -0.25;
  g.add(cluster);

  // Twin bolstered racing bucket seats
  for (const side of [-1, 1]) {
    const sx = side * seatSpanX;
    const seatGroup = new THREE.Group();
    const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.11, 0.48), mats.interior);
    cushion.position.set(sx, floorY + 0.28, zCenter - 0.02);
    cushion.rotation.x = -0.14;
    seatGroup.add(cushion);

    const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.62, 0.11), mats.interior);
    backrest.position.set(sx, floorY + 0.56, zCenter - 0.28);
    backrest.rotation.x = -0.34;
    seatGroup.add(backrest);

    // Side seat bolsters
    for (const bSide of [-1, 1]) {
      const bolster = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.52, 0.16), mats.interiorAccent);
      bolster.position.set(sx + bSide * 0.2, floorY + 0.53, zCenter - 0.23);
      bolster.rotation.x = -0.34;
      seatGroup.add(bolster);
    }

    const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 0.09), mats.carbon);
    headrest.position.set(sx, floorY + 0.84, zCenter - 0.39);
    headrest.rotation.x = -0.22;
    seatGroup.add(headrest);
    g.add(seatGroup);
  }

  // Steering wheel (left-hand drive -> x = +seatSpanX)
  const steerGroup = new THREE.Group();
  steerGroup.position.set(seatSpanX, floorY + 0.58, zCenter + 0.36);
  steerGroup.rotation.x = -0.3;
  if (f1Yoke) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.09, 0.03), mats.carbon);
    const gripL = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.16, 0.04), mats.interiorAccent);
    gripL.position.set(-0.13, 0, 0);
    const gripR = gripL.clone();
    gripR.position.x = 0.13;
    steerGroup.add(bar, gripL, gripR);
  } else {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.018, 10, 28), mats.interior);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 16), mats.carbon);
    hub.rotation.x = Math.PI / 2;
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.028, 0.02), mats.wheelSpoke);
    steerGroup.add(rim, hub, spoke);
  }
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.24, 12), mats.trimBlack);
  col.rotation.x = Math.PI / 2;
  col.position.z = 0.12;
  steerGroup.add(col);
  g.add(steerGroup);

  return g;
}

function buildSideMirrors(
  mats: CarMaterials,
  mount: { x: number; y: number; z: number; stalkLen: number; carbonHousing?: boolean },
): THREE.Group {
  const g = new THREE.Group();
  g.name = 'SideMirrors';
  for (const side of [-1, 1]) {
    const mGroup = new THREE.Group();
    // Aerodynamic swept stalk
    const stalk = new THREE.Mesh(
      new THREE.BoxGeometry(mount.stalkLen, 0.022, 0.052),
      mats.carbon,
    );
    stalk.position.set(side * (mount.x + mount.stalkLen * 0.45), mount.y + 0.015, mount.z);
    stalk.rotation.z = side * 0.28;
    stalk.rotation.y = side * -0.22;
    mGroup.add(stalk);

    // Teardrop mirror housing
    const capGeo = new THREE.SphereGeometry(0.055, 16, 12);
    capGeo.scale(1.45, 0.62, 1.15);
    const cap = new THREE.Mesh(capGeo, mount.carbonHousing ? mats.carbon : mats.paint);
    cap.position.set(
      side * (mount.x + mount.stalkLen * 0.92),
      mount.y + 0.045,
      mount.z - 0.018,
    );
    cap.rotation.y = side * -0.18;
    mGroup.add(cap);

    // Mirror glass inset facing -Z
    const mirrorGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.05), mats.chrome);
    mirrorGlass.position.set(
      side * (mount.x + mount.stalkLen * 0.92),
      mount.y + 0.044,
      mount.z - 0.072,
    );
    mirrorGlass.rotation.y = Math.PI + side * -0.18;
    mGroup.add(mirrorGlass);
    g.add(mGroup);
  }
  return g;
}

function buildUnderbodyFloor(mats: CarMaterials, halfWidth: number, y: number): THREE.Mesh {
  const floor = new THREE.Mesh(new THREE.BoxGeometry(halfWidth * 1.72, 0.032, 3.82), mats.trimBlack);
  floor.name = 'UnderbodyFloor';
  floor.position.set(0, y, 0);
  return floor;
}

function buildThrusterNozzlePair(
  mats: CarMaterials,
  options: { xOffset: number; y: number; z: number; radius: number; length: number },
): { group: THREE.Group; mounts: THREE.Object3D[] } {
  const group = new THREE.Group();
  group.name = 'ThrusterNozzles';
  const mounts: THREE.Object3D[] = [];
  const { xOffset, y, z, radius, length } = options;

  const sides = [-1, 1];
  sides.forEach((side, idx) => {
    const x = side * xOffset;
    // Outer chamfered titanium thruster shroud
    const outer = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 1.06, radius * 0.94, length, 28, 1, true),
      mats.exhaustTint,
    );
    outer.rotation.x = Math.PI / 2;
    outer.position.set(x, y, z + length * 0.35);
    group.add(outer);

    // Chrome inner lip ring
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.98, 0.0085, 10, 28), mats.chrome);
    ring.position.set(x, y, z);
    group.add(ring);

    // Dark recessed burner barrel + glowing plasma core disc
    const inner = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.84, radius * 0.72, length * 0.85, 24),
      mats.trimBlack,
    );
    inner.rotation.x = Math.PI / 2;
    inner.position.set(x, y, z + length * 0.44);
    group.add(inner);

    const glow = new THREE.Mesh(new THREE.CircleGeometry(radius * 0.74, 24), mats.thrusterGlow);
    glow.rotation.y = Math.PI; // face -Z (rear)
    glow.position.set(x, y, z + 0.025);
    group.add(glow);

    const mount = new THREE.Object3D();
    mount.name = `ThrusterMount${idx}`;
    mount.position.set(x, y, z - 0.01);
    group.add(mount);
    mounts.push(mount);
  });

  return { group, mounts };
}

// ============================================================================
// CAR #2: RUSH ORIGINAL — Sculpted Mid-Engine Italian/Californian GT Supercar
// ============================================================================

export function buildRushOriginal(): THREE.Group {
  const mats = createCarMaterials({
    paintHex: '#b8bec6', // Liquid Silver Metallic
    paintMetalness: 0.72,
    paintRoughness: 0.24,
    rimHex: '#c8cdd4', // Forged Bright Silver / Titanium
    plateText: 'RUSH 01',
    accentHex: '#d42020',
    thrusterGlowHex: '#48b8ff',
  });

  const FRONT_AXLE = { z: 1.32, y: 0.335 };
  const REAR_AXLE = { z: -1.38, y: 0.36 };
  const RF = 0.362;
  const RR = 0.396;
  const LIP_F = 0.942;
  const LIP_R = 0.978; // muscular wide rear haunches!

  const af = (t: number, x = LIP_F) => archPoint(FRONT_AXLE, RF, t, x);
  const ar = (t: number, x = LIP_R) => archPoint(REAR_AXLE, RR, t, x);

  const sillTopY = (z: number) => 0.235 + 0.045 * ((0.92 - z) / 1.9);
  const shoulderY = (z: number) => 0.675 + 0.095 * ((0.96 - z) / 2.9);

  // Sculpted concave mid-engine side scallop between the front and rear wheels
  const sideRowsGT = (z: number): Vec3[] => {
    const b = sillTopY(z);
    const s = shoulderY(z);
    const y3 = b + (s - b) * 0.38;
    const y4 = b + (s - b) * 0.72;
    // Slight inward waist pinch mid-door feeding into the muscular rear haunch intake
    const tDoor = THREE.MathUtils.clamp((0.88 - z) / 1.85, 0, 1);
    const waist = Math.sin(tDoor * Math.PI) * 0.052;
    const flare = tDoor * tDoor * 0.036;
    const xBase = 0.944 - waist + flare;
    const xLower = xBase - 0.025;
    return [
      [xLower - 0.085, 0.118, z],
      [xLower, 0.148, z],
      [xBase - 0.006, b, z],
      [xBase - 0.022 * Math.sin(tDoor * Math.PI), y3, z],
      [xBase - 0.008, y4, z],
      [xBase + 0.006, s, z],
    ];
  };

  const stations: Row[] = [];
  // s0: sculpted rounded supercar nose (z = +2.15)
  stations.push([
    [0.58, 0.125, 2.02],
    [0.64, 0.165, 2.065],
    [0.67, 0.285, 2.1],
    [0.68, 0.365, 2.118],
    [0.685, 0.435, 2.126],
    [0.68, 0.485, 2.128],
    [0.64, 0.49, 2.132],
    [0.56, 0.478, 2.138],
    [0.46, 0.462, 2.144],
    [0.32, 0.452, 2.148],
    [0.16, 0.448, 2.15],
    [0, 0.446, 2.15],
  ]);
  // s1: front corner sweep with raised curving front fender crest
  {
    const peak: Vec3 = [0.835, 0.615, 1.915];
    const hoodEdge: Vec3 = [0.56, 0.525, 1.935];
    stations.push([
      [0.82, 0.12, 1.88],
      [0.9, 0.162, 1.895],
      [LIP_F, 0.29, 1.908],
      [LIP_F, 0.39, 1.916],
      [LIP_F, 0.49, 1.92],
      [LIP_F, 0.565, 1.92],
      peak,
      lerp3(peak, hoodEdge, 0.52),
      hoodEdge,
      [0.38, 0.515, 1.94],
      [0.19, 0.51, 1.944],
      [0, 0.508, 1.945],
    ]);
  }
  // s2: front of front wheel arch
  {
    const peak: Vec3 = [0.848, 0.715, 1.665];
    const hoodEdge: Vec3 = [0.53, 0.605, 1.675];
    stations.push([
      af(-34, 0.84),
      af(-18, 0.918),
      af(-4, 0.938),
      af(22),
      af(48),
      [LIP_F, 0.682, 1.655],
      peak,
      lerp3(peak, hoodEdge, 0.52),
      hoodEdge,
      [0.355, 0.59, 1.68],
      [0.18, 0.585, 1.682],
      [0, 0.582, 1.684],
    ]);
  }
  // s3: front arch crown & sculpted hood dip
  {
    const peak: Vec3 = [0.855, 0.768, 1.445];
    const hoodEdge: Vec3 = [0.52, 0.665, 1.45];
    stations.push([
      null,
      null,
      null,
      null,
      af(76),
      [LIP_F, 0.74, 1.44],
      peak,
      lerp3(peak, hoodEdge, 0.55),
      hoodEdge,
      [0.345, 0.652, 1.455],
      [0.175, 0.648, 1.458],
      [0, 0.646, 1.46],
    ]);
  }
  // s4: rear of front fender peak -> windshield cowl base
  stations.push([
    null,
    null,
    null,
    null,
    af(104),
    [LIP_F, 0.742, 1.185],
    [0.858, 0.77, 1.18],
    [0.79, 0.768, 1.18],
    [0.71, 0.765, 1.18],
    [0.48, 0.758, 1.188],
    [0.24, 0.756, 1.192],
    [0, 0.755, 1.194],
  ]);

  // Swept panoramic A-pillars (starting cleanly at s5, z = 0.96 -> header at s7, z = 0.22)
  const gtPillar = (z: number): [Vec3, Vec3] => {
    const t = THREE.MathUtils.clamp((0.96 - z) / 0.74, 0, 1);
    return [
      [0.805 - 0.22 * t, 0.775 + 0.315 * t, z],
      [0.755 - 0.21 * t, 0.78 + 0.32 * t, z],
    ];
  };
  const gtWindshieldY = (z: number) => 0.768 + 0.365 * Math.pow(THREE.MathUtils.clamp((1.18 - z) / 0.96, 0, 1), 0.92);

  // s5: rear of front arch, base of windshield & door leading edge
  {
    const [outP, inP] = gtPillar(0.96);
    const wy = gtWindshieldY(0.96);
    stations.push([
      af(214, 0.84),
      af(202, 0.918),
      af(190, 0.938),
      af(162),
      af(132),
      [LIP_F, 0.688, 0.965],
      [0.858, 0.774, 0.96],
      outP,
      inP,
      [0.49, wy - 0.008, 0.96],
      [0.25, wy - 0.002, 0.96],
      [0, wy, 0.96],
    ]);
  }
  // s6: mid windshield / front door
  {
    const [outP, inP] = gtPillar(0.62);
    const wy = gtWindshieldY(0.62);
    stations.push([
      ...sideRowsGT(0.62),
      [0.852, 0.784, 0.62],
      outP,
      inP,
      [0.44, wy - 0.01, 0.62],
      [0.22, wy - 0.003, 0.62],
      [0, wy, 0.62],
    ]);
  }
  // s7: windshield top header front
  stations.push([
    ...sideRowsGT(0.22),
    [0.844, 0.798, 0.22],
    [0.585, 1.09, 0.22],
    [0.545, 1.1, 0.22],
    [0.37, 1.124, 0.22],
    [0.185, 1.135, 0.22],
    [0, 1.138, 0.22],
  ]);
  // s8: header rear -> painted GT roof starts
  stations.push([
    ...sideRowsGT(0.14),
    [0.842, 0.8, 0.14],
    [0.59, 1.104, 0.14],
    [0.55, 1.116, 0.14],
    [0.37, 1.142, 0.14],
    [0.185, 1.154, 0.14],
    [0, 1.158, 0.14],
  ]);
  // s9: roof apex (classic low curved GT roofline, 1.19 m)
  stations.push([
    ...sideRowsGT(-0.2),
    [0.846, 0.818, -0.2],
    [0.605, 1.132, -0.2],
    [0.562, 1.146, -0.2],
    [0.37, 1.174, -0.2],
    [0.185, 1.186, -0.2],
    [0, 1.19, -0.2],
  ]);

  // s10, s11: rear door / quarter-glass trailing edge & B-pillar arch
  stations.push([
    ...sideRowsGT(-0.46),
    [0.854, 0.836, -0.46],
    [0.608, 1.122, -0.46],
    [0.565, 1.136, -0.46],
    [0.37, 1.164, -0.46],
    [0.185, 1.175, -0.46],
    [0, 1.178, -0.46],
  ]);
  stations.push([
    ...sideRowsGT(-0.56),
    [0.858, 0.846, -0.56],
    [0.614, 1.114, -0.56],
    [0.57, 1.128, -0.56],
    [0.37, 1.152, -0.56],
    [0.185, 1.162, -0.56],
    [0, 1.165, -0.56],
  ]);
  // s12, s13: sweeping flying-buttress C-pillars framing the glass engine deck!
  stations.push([
    ...sideRowsGT(-0.74),
    [0.84, 0.882, -0.74],
    [0.63, 1.096, -0.74],
    [0.56, 1.11, -0.74],
    [0.42, 1.124, -0.74],
    [0.21, 1.132, -0.74],
    [0, 1.134, -0.74],
  ]);
  stations.push([
    ...sideRowsGT(-0.84),
    [0.815, 0.905, -0.84],
    [0.642, 1.08, -0.84],
    [0.545, 1.088, -0.84],
    [0.435, 1.092, -0.84],
    [0.215, 1.096, -0.84],
    [0, 1.098, -0.84],
  ]);
  // s14: front of muscular rear arch & sweeping rear haunch
  stations.push([
    ar(-34, 0.86),
    ar(-14, 0.945),
    ar(8, 0.97),
    ar(32),
    ar(56),
    [LIP_R, shoulderY(-1.02), -1.02],
    [0.745, 0.985, -1.02],
    [0.655, 1.036, -1.02],
    [0.495, 1.038, -1.02],
    [0.425, 1.044, -1.02],
    [0.21, 1.048, -1.02],
    [0, 1.05, -1.02],
  ]);
  // s15: rear arch peak with wide sensual Ferrari-style haunch
  stations.push([
    null,
    null,
    null,
    null,
    ar(82),
    [LIP_R + 0.004, shoulderY(-1.26), -1.26],
    [0.71, 0.985, -1.26],
    [0.62, 0.996, -1.26],
    [0.455, 0.99, -1.26],
    [0.395, 0.998, -1.26],
    [0.195, 1.002, -1.26],
    [0, 1.004, -1.26],
  ]);
  // s16: rear arch descent, louvered engine bay glass tapering back
  stations.push([
    null,
    null,
    null,
    null,
    ar(106),
    [LIP_R + 0.002, shoulderY(-1.54), -1.54],
    [0.69, 0.946, -1.54],
    [0.59, 0.954, -1.54],
    [0.415, 0.944, -1.54],
    [0.365, 0.952, -1.54],
    [0.18, 0.956, -1.54],
    [0, 0.958, -1.54],
  ]);
  // s17: rear of rear arch
  stations.push([
    ar(212, 0.86),
    ar(190, 0.942),
    ar(164, 0.968),
    ar(144),
    ar(126),
    [LIP_R - 0.004, shoulderY(-1.76), -1.76],
    [0.685, 0.908, -1.76],
    [0.58, 0.912, -1.76],
    [0.39, 0.906, -1.76],
    [0.34, 0.912, -1.76],
    [0.17, 0.915, -1.76],
    [0, 0.916, -1.76],
  ]);
  // s18: haunch taper into sculpted upswept ducktail spoiler
  stations.push([
    [0.85, 0.112, -1.89],
    [0.925, 0.27, -1.91],
    [0.95, 0.56, -1.92],
    [0.956, 0.67, -1.92],
    [0.958, 0.76, -1.915],
    [0.955, 0.855, -1.915],
    [0.72, 0.896, -1.915],
    [0.605, 0.902, -1.915],
    [0.42, 0.902, -1.915],
    [0.33, 0.904, -1.915],
    [0.165, 0.906, -1.915],
    [0, 0.907, -1.915],
  ]);
  // s19: ducktail kick-up crest
  stations.push([
    [0.84, 0.1, -2.01],
    [0.915, 0.27, -2.025],
    [0.935, 0.62, -2.035],
    [0.938, 0.72, -2.04],
    [0.938, 0.8, -2.045],
    [0.932, 0.885, -2.05],
    [0.75, 0.918, -2.05],
    [0.62, 0.924, -2.05],
    [0.45, 0.926, -2.05],
    [0.32, 0.928, -2.05],
    [0.16, 0.93, -2.05],
    [0, 0.931, -2.05],
  ]);
  // s20: Kammback tail perimeter with crisp upswept ducktail lip (z = -2.15)
  stations.push([
    [0.8, 0.088, -2.1],
    [0.875, 0.28, -2.118],
    [0.895, 0.62, -2.126],
    [0.898, 0.72, -2.132],
    [0.898, 0.81, -2.138],
    [0.892, 0.905, -2.144],
    [0.76, 0.94, -2.148],
    [0.62, 0.948, -2.15],
    [0.46, 0.952, -2.15],
    [0.32, 0.954, -2.15],
    [0.16, 0.955, -2.15],
    [0, 0.956, -2.15],
  ]);

  const shellGroup = buildShellMeshes(
    {
      stations,
      sleeveMat: (s, j) => {
        if (j <= 1) return SHELL_MAT.carbon; // carbon rocker skirts
        if (j === 6 && ((s >= 5 && s <= 10) || (s >= 11 && s <= 12))) return SHELL_MAT.glass; // sleek GT side glass
        if (j >= 8 && j <= 10 && s >= 4 && s <= 6) return SHELL_MAT.glass; // curved panoramic windshield
        if (j >= 9 && j <= 10 && s >= 13 && s <= 16) return SHELL_MAT.glass; // engine deck window
        if (j === 8 && s >= 13 && s <= 16) return SHELL_MAT.carbon; // engine heat vents beside deck glass
        return SHELL_MAT.paint;
      },
      frontCapPoint: (u, w, top, side) => {
        const x = side[0] * [0, 0.28, 0.56, 0.78, 0.9, 0.96][u];
        const y = side[1] + (top[1] - 0.485) * (w / 5);
        const bulge = Math.cos((u / 6) * (Math.PI / 2)) * 0.032;
        const undercut = [0.095, 0.065, 0.042, 0.025, 0.012][w];
        return [x, y, top[2] - undercut + bulge];
      },
      rearCapPoint: (u, w, top, side) => {
        const xs = [0, 0.17, 0.34, 0.52, 0.68, 0.8];
        const x = xs[u] ?? top[0];
        let y = side[1] + (top[1] - 0.905) * (w / 5);
        if (w === 0) y = u <= 3 ? 0.145 : 0.095;
        const z = [-2.09, -2.096, -2.104, -2.114, -2.126][w];
        return [x, y, z];
      },
      frontCapMat: (u, w) => (w >= 4 || (u === 5 && w >= 3) ? SHELL_MAT.paint : SHELL_MAT.black),
      rearCapMat: (_u, w) => (w <= 1 ? SHELL_MAT.carbon : w === 4 ? SHELL_MAT.black : SHELL_MAT.paint),
      configureCreases: (b, grid, _capF, capR) => {
        const rowChain = (j: number, from = 0, to = stations.length - 1) =>
          grid.slice(from, to + 1).map((row) => row[j]);
        b.creaseChain(rowChain(2), 2.5); // crisp rocker skirt top edge
        b.creaseChain(rowChain(5, 0, 4), 1.4); // fluid front fender shoulder
        b.creaseChain(rowChain(5, 13, 20), 1.8); // muscular rear haunch crease
        b.creaseChain(rowChain(6, 13, 18), 1.6); // flying buttress ridge
        b.creaseChain(grid[0].slice(5), 2.2); // crisp nose lip
        b.creaseChain(grid[20].slice(5), HARD); // razor-crisp ducktail spoiler edge
        b.creaseChain(grid[20].slice(0, 6), 2.4);
        b.corner(capR[4][0]);
        b.corner(capR[3][0]);
      },
    },
    mats,
  );

  const root = new THREE.Group();
  root.name = 'RushOriginal';
  root.add(shellGroup);

  // Underbody floorpan & detailed 2-seat cockpit interior
  root.add(buildUnderbodyFloor(mats, 0.91, 0.115));
  root.add(
    buildCockpitInterior(mats, {
      zCenter: -0.04,
      seatSpanX: 0.34,
      floorY: 0.13,
      f1Yoke: false,
    }),
  );

  // Visible Mid-Engine Twin Intake Plenums seated cleanly beneath the rear engine window!
  const engineGroup = new THREE.Group();
  engineGroup.name = 'EngineBay';
  const engineBed = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.14, 0.88), mats.trimBlack);
  engineBed.position.set(0, 0.73, -1.36);
  engineGroup.add(engineBed);
  for (const side of [-1, 1]) {
    const plenum = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.64), mats.engineCover);
    plenum.position.set(side * 0.16, 0.815, -1.34);
    plenum.rotation.x = 0.21;
    plenum.rotation.z = side * -0.12;
    engineGroup.add(plenum);

    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.6, 12), mats.chrome);
    rail.rotation.x = Math.PI / 2 + 0.21;
    rail.position.set(side * 0.23, 0.84, -1.34);
    engineGroup.add(rail);
  }
  // Louvered carbon slats flush across the rear engine glass
  for (let i = 0; i < 4; i++) {
    const z = -1.08 - i * 0.18;
    const y = 1.02 - i * 0.036;
    const w = 0.7 - i * 0.055;
    const louver = new THREE.Mesh(new THREE.BoxGeometry(w, 0.01, 0.048), mats.carbon);
    louver.position.set(0, y, z);
    louver.rotation.x = 0.26;
    engineGroup.add(louver);
  }
  root.add(engineGroup);

  // Exposed Carbon Front Chin Splitter + Twin Front Intake Blades
  const aeroGroup = new THREE.Group();
  aeroGroup.name = 'AeroKit';
  const splitterShape = new THREE.Shape();
  splitterShape.moveTo(-0.88, 1.88);
  splitterShape.quadraticCurveTo(-0.76, 2.12, -0.45, 2.17);
  splitterShape.quadraticCurveTo(0, 2.195, 0.45, 2.17);
  splitterShape.quadraticCurveTo(0.76, 2.12, 0.88, 1.88);
  splitterShape.lineTo(0.74, 1.82);
  splitterShape.lineTo(-0.74, 1.82);
  splitterShape.closePath();
  const splitterGeo = new THREE.ExtrudeGeometry(splitterShape, {
    depth: 0.02,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 2,
  });
  splitterGeo.rotateX(Math.PI / 2);
  const splitter = new THREE.Mesh(splitterGeo, mats.carbon);
  splitter.position.set(0, 0.128, 0);
  aeroGroup.add(splitter);

  // Sculpted trapezoidal side air-intake scoop shape (flush-integrated into mid-engine waist!)
  const gtScoopShape = new THREE.Shape();
  gtScoopShape.moveTo(-0.62, 0.34);
  gtScoopShape.lineTo(-0.96, 0.28);
  gtScoopShape.lineTo(-0.96, 0.64);
  gtScoopShape.lineTo(-0.68, 0.58);
  gtScoopShape.closePath();
  const gtScoopGeo = new THREE.ExtrudeGeometry(gtScoopShape, {
    depth: 0.06,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.006,
    bevelSegments: 2,
  });
  gtScoopGeo.rotateY(-Math.PI / 2);

  for (const side of [-1, 1]) {
    const strake = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.018, 0.1), mats.carbon);
    strake.position.set(side * 0.42, 0.25, 2.085);
    strake.rotation.y = side * -0.18;
    aeroGroup.add(strake);

    // Swept mid-engine carbon intake duct tucked smoothly into the rear haunch curve
    const intakeScoop = new THREE.Mesh(gtScoopGeo, mats.carbon);
    intakeScoop.position.set(side > 0 ? 0.935 : -0.875, 0, 0);
    aeroGroup.add(intakeScoop);

    // Sleek body-colored horizontal intake vane bisecting the carbon scoop
    const intakeBlade = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.02, 0.28), mats.paint);
    intakeBlade.position.set(side * 0.922, 0.46, -0.82);
    intakeBlade.rotation.y = side * 0.14;
    aeroGroup.add(intakeBlade);

    // Side carbon aero skirt extensions between axles
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.022, 1.72), mats.carbon);
    skirt.position.set(side * 0.91, 0.12, -0.04);
    aeroGroup.add(skirt);

    // Amber front fender side marker lenses
    const marker = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.024, 0.095), mats.amber);
    marker.position.set(side * 0.946, 0.44, 1.78);
    aeroGroup.add(marker);
  }

  // Integrated 5-Strake Rear Carbon Venturi Diffuser (tucked flush under rear bumper!)
  const diffBase = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.16, 0.18), mats.carbon);
  diffBase.position.set(0, 0.17, -2.01);
  diffBase.rotation.x = -0.2;
  aeroGroup.add(diffBase);
  for (const fx of [-0.62, -0.34, 0, 0.34, 0.62]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.17, 0.24), mats.carbon);
    fin.position.set(fx, 0.165, -2.0);
    fin.rotation.x = -0.22;
    aeroGroup.add(fin);
  }
  root.add(aeroGroup);

  // Sleek Flush Swept Dual-Projector LED Headlights + C-Blade DRLs
  const lightsGroup = new THREE.Group();
  lightsGroup.name = 'Lighting';
  for (const side of [-1, 1]) {
    const hlGroup = new THREE.Group();
    hlGroup.position.set(side * 0.695, 0.545, 1.915);
    hlGroup.rotation.set(0.39, side * 0.36, side * -0.17);

    // Dark recessed projector pocket sitting flush on fender slope
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.036, 0.26), mats.trimBlack);
    hlGroup.add(housing);

    // Dual crisp LED projector rings + glowing cores
    for (const px of [-0.048, 0.048]) {
      const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.004, 8, 16), mats.chrome);
      bezel.position.set(px, 0.016, 0.05);
      bezel.rotation.x = Math.PI / 2;
      hlGroup.add(bezel);

      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.02, 0.016, 16), mats.headlight);
      pod.position.set(px, 0.018, 0.05);
      hlGroup.add(pod);
    }

    // Razor LED DRL brow sweeping along the outer edge of the dark recess
    const drl = new THREE.Mesh(new THREE.BoxGeometry(0.225, 0.01, 0.022), mats.headlight);
    drl.position.set(0, 0.02, 0.115);
    hlGroup.add(drl);

    const drlSide = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.01, 0.22), mats.headlight);
    drlSide.position.set(side * 0.105, 0.02, 0.005);
    hlGroup.add(drlSide);

    lightsGroup.add(hlGroup);

    // Sculpted Twin Horizontal Crimson LED Taillight Blades (Italian GT signature!)
    const tlBacking = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.11, 0.045), mats.trimBlack);
    tlBacking.position.set(side * 0.55, 0.785, -2.126);
    lightsGroup.add(tlBacking);

    const tlUpper = new THREE.Mesh(new THREE.BoxGeometry(0.49, 0.024, 0.036), mats.brakeLight);
    tlUpper.position.set(side * 0.55, 0.81, -2.138);
    lightsGroup.add(tlUpper);

    const tlLower = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.02, 0.036), mats.brakeLight);
    tlLower.position.set(side * 0.57, 0.76, -2.136);
    lightsGroup.add(tlLower);
  }

  // Center high-mount LED third brake strip tucked under ducktail edge
  const chmsl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.016, 0.026), mats.brakeLight);
  chmsl.position.set(0, 0.922, -2.144);
  lightsGroup.add(chmsl);

  // Recessed Rear License Plate ("RUSH 01")
  const plateMesh = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.135, 0.018), mats.plate);
  plateMesh.name = 'RearPlate';
  plateMesh.position.set(0, 0.54, -2.118);
  lightsGroup.add(plateMesh);
  root.add(lightsGroup);

  // Dual Wide Titanium Jet-Thruster Exhausts + ThrusterMount0/1
  const thrusters = buildThrusterNozzlePair(mats, {
    xOffset: 0.46,
    y: 0.35,
    z: -2.14,
    radius: 0.088,
    length: 0.24,
  });
  root.add(thrusters.group);

  // Sculpted Body-Colored Side Wing Mirrors on Carbon Stalks
  root.add(
    buildSideMirrors(mats, {
      x: 0.85,
      y: 0.79,
      z: 0.76,
      stalkLen: 0.16,
      carbonHousing: false,
    }),
  );

  // Articulated 5-Twin-Spoke Y-Forged Wheels + Ceramic Rotors + Crimson Calipers
  const wheelSpecs: WheelSpec[] = [
    {
      name: 'WheelFrontL',
      hub: new THREE.Vector3(LIP_F - 0.138, FRONT_AXLE.y, FRONT_AXLE.z),
      radius: FRONT_AXLE.y,
      width: 0.265,
      rimRadius: 0.248,
    },
    {
      name: 'WheelFrontR',
      hub: new THREE.Vector3(-(LIP_F - 0.138), FRONT_AXLE.y, FRONT_AXLE.z),
      radius: FRONT_AXLE.y,
      width: 0.265,
      rimRadius: 0.248,
    },
    {
      name: 'WheelRearL',
      hub: new THREE.Vector3(LIP_R - 0.162, REAR_AXLE.y, REAR_AXLE.z),
      radius: REAR_AXLE.y,
      width: 0.315,
      rimRadius: 0.264,
    },
    {
      name: 'WheelRearR',
      hub: new THREE.Vector3(-(LIP_R - 0.162), REAR_AXLE.y, REAR_AXLE.z),
      radius: REAR_AXLE.y,
      width: 0.315,
      rimRadius: 0.264,
    },
  ];
  const { wheelNodes, calipersMesh } = buildWheelsSet(wheelSpecs, 'splitFiveY', mats);
  for (const node of wheelNodes) root.add(node);
  root.add(calipersMesh);

  return root;
}

// ============================================================================
// CAR #3: AERO GT — Track-Bred LMP / Le Mans Aerodynamic Hypercar
// ============================================================================

export function buildAeroGt(): THREE.Group {
  const mats = createCarMaterials({
    paintHex: '#d40c0c', // Factory Carmine Metallic (Showroom repaints to Volt per cars.ts)
    paintMetalness: 0.78,
    paintRoughness: 0.24,
    rimHex: '#3c4149', // Satin Forged Gunmetal Motorsport Center-Lock
    plateText: 'AERO GT',
    accentHex: '#d7ed65',
    thrusterGlowHex: '#ff6a18',
  });

  const FRONT_AXLE = { z: 1.35, y: 0.332 };
  const REAR_AXLE = { z: -1.42, y: 0.358 };
  const RF = 0.36;
  const RR = 0.394;
  const LIP_F = 0.992; // ultra-wide track hypercar front pontoons!
  const LIP_R = 1.015; // ultra-wide LMP rear fenders!

  const af = (t: number, x = LIP_F) => archPoint(FRONT_AXLE, RF, t, x);
  const ar = (t: number, x = LIP_R) => archPoint(REAR_AXLE, RR, t, x);

  const sillTopY = (z: number) => 0.22 + 0.055 * ((0.96 - z) / 2.0);
  const shoulderY = (z: number) => 0.64 + 0.125 * ((0.98 - z) / 2.95);

  // Dramatic LMP undercut side aero tunnels between the raised front/rear pontoons
  const sideRowsLMP = (z: number): Vec3[] => {
    const b = sillTopY(z);
    const s = shoulderY(z);
    const y3 = b + (s - b) * 0.35;
    const y4 = b + (s - b) * 0.7;
    const t = THREE.MathUtils.clamp((0.94 - z) / 1.95, 0, 1);
    const undercut = Math.sin(t * Math.PI) * 0.105; // deep Le Mans venturi waist!
    const xSkirt = 0.98 - undercut * 0.3;
    const xBody = 0.975 - undercut;
    return [
      [xSkirt - 0.09, 0.105, z],
      [xSkirt, 0.135, z],
      [xBody + 0.018, b, z],
      [xBody - 0.015, y3, z],
      [xBody + 0.01, y4, z],
      [xBody + 0.045, s, z],
    ];
  };

  const stations: Row[] = [];
  // s0: ultra-low razor aero nose with dropped central beak (z = +2.15)
  stations.push([
    [0.68, 0.11, 2.05],
    [0.74, 0.155, 2.085],
    [0.76, 0.25, 2.11],
    [0.765, 0.33, 2.122],
    [0.76, 0.395, 2.128],
    [0.75, 0.445, 2.13],
    [0.69, 0.455, 2.134],
    [0.58, 0.425, 2.138],
    [0.44, 0.388, 2.142],
    [0.3, 0.372, 2.146],
    [0.15, 0.365, 2.149],
    [0, 0.362, 2.15],
  ]);
  // s1: dramatic LMP raised front fender pontoons flanking low central nose valley
  {
    const peak: Vec3 = [0.885, 0.635, 1.925];
    const valley: Vec3 = [0.51, 0.465, 1.945];
    stations.push([
      [0.88, 0.108, 1.89],
      [0.96, 0.152, 1.905],
      [LIP_F, 0.265, 1.915],
      [LIP_F, 0.375, 1.922],
      [LIP_F, 0.485, 1.926],
      [LIP_F, 0.575, 1.926],
      peak,
      lerp3(peak, valley, 0.55),
      valley,
      [0.34, 0.455, 1.948],
      [0.17, 0.45, 1.95],
      [0, 0.448, 1.95],
    ]);
  }
  // s2: front of front arch, tall sculpted LMP front wheel pontoon
  {
    const peak: Vec3 = [0.895, 0.742, 1.69];
    const valley: Vec3 = [0.47, 0.545, 1.7];
    stations.push([
      af(-34, 0.88),
      af(-18, 0.962),
      af(-4, 0.988),
      af(22),
      af(48),
      [LIP_F, 0.695, 1.68],
      peak,
      lerp3(peak, valley, 0.55),
      valley,
      [0.315, 0.538, 1.705],
      [0.16, 0.535, 1.708],
      [0, 0.534, 1.71],
    ]);
  }
  // s3: front arch crown + NACA extraction hood scoop valley
  {
    const peak: Vec3 = [0.895, 0.785, 1.46];
    const valley: Vec3 = [0.46, 0.635, 1.468];
    stations.push([
      null,
      null,
      null,
      null,
      af(76),
      [LIP_F, 0.748, 1.455],
      peak,
      lerp3(peak, valley, 0.55),
      valley,
      [0.31, 0.63, 1.47],
      [0.155, 0.628, 1.472],
      [0, 0.626, 1.474],
    ]);
  }
  // s4: teardrop fighter-jet canopy leading edge (narrower than fenders -> true LMP!)
  stations.push([
    null,
    null,
    null,
    null,
    af(104),
    [LIP_F, 0.746, 1.215],
    [0.865, 0.768, 1.21],
    [0.74, 0.745, 1.21],
    [0.64, 0.735, 1.21],
    [0.44, 0.728, 1.218],
    [0.22, 0.725, 1.222],
    [0, 0.724, 1.224],
  ]);

  // Narrow fighter-jet teardrop canopy pillars
  const lmpPillar = (z: number): [Vec3, Vec3] => {
    const t = THREE.MathUtils.clamp((1.0 - z) / 0.78, 0, 1);
    return [
      [0.715 - 0.195 * t, 0.745 + 0.305 * t, z],
      [0.675 - 0.185 * t, 0.752 + 0.308 * t, z],
    ];
  };
  const lmpWsY = (z: number) => 0.73 + 0.345 * Math.pow(THREE.MathUtils.clamp((1.22 - z) / 1.0, 0, 1), 0.88);

  // s5: rear of front arch -> sharp drop into deep LMP side aero channel
  {
    const [outP, inP] = lmpPillar(1.0);
    const wy = lmpWsY(1.0);
    stations.push([
      af(214, 0.88),
      af(202, 0.962),
      af(190, 0.986),
      af(162),
      af(132),
      [LIP_F - 0.015, 0.645, 1.0],
      [0.78, 0.74, 1.0],
      outP,
      inP,
      [0.43, wy - 0.008, 1.0],
      [0.22, wy - 0.002, 1.0],
      [0, wy, 1.0],
    ]);
  }
  // s6: mid canopy / deep undercut side pod
  {
    const [outP, inP] = lmpPillar(0.62);
    const wy = lmpWsY(0.62);
    stations.push([
      ...sideRowsLMP(0.62),
      [0.75, 0.748, 0.62],
      outP,
      inP,
      [0.39, wy - 0.01, 0.62],
      [0.2, wy - 0.003, 0.62],
      [0, wy, 0.62],
    ]);
  }
  // s7: canopy windshield header (ultra-low 1.07 m!)
  stations.push([
    ...sideRowsLMP(0.22),
    [0.735, 0.76, 0.22],
    [0.52, 1.05, 0.22],
    [0.485, 1.06, 0.22],
    [0.33, 1.075, 0.22],
    [0.165, 1.084, 0.22],
    [0, 1.088, 0.22],
  ]);
  // s8: roof leading edge (narrow teardrop bubble)
  stations.push([
    ...sideRowsLMP(0.12),
    [0.73, 0.765, 0.12],
    [0.525, 1.062, 0.12],
    [0.49, 1.072, 0.12],
    [0.33, 1.09, 0.12],
    [0.165, 1.1, 0.12],
    [0, 1.104, 0.12],
  ]);
  // s9: roof apex (sleek 1.11 m Le Mans canopy)
  stations.push([
    ...sideRowsLMP(-0.22),
    [0.735, 0.785, -0.22],
    [0.52, 1.07, -0.22],
    [0.485, 1.082, -0.22],
    [0.32, 1.102, -0.22],
    [0.16, 1.112, -0.22],
    [0, 1.115, -0.22],
  ]);
  // s10, s11: teardrop canopy tapers inward behind driver!
  stations.push([
    ...sideRowsLMP(-0.5),
    [0.75, 0.808, -0.5],
    [0.5, 1.055, -0.5],
    [0.465, 1.066, -0.5],
    [0.3, 1.086, -0.5],
    [0.15, 1.096, -0.5],
    [0, 1.1, -0.5],
  ]);
  stations.push([
    ...sideRowsLMP(-0.62),
    [0.765, 0.822, -0.62],
    [0.49, 1.04, -0.62],
    [0.455, 1.05, -0.62],
    [0.29, 1.068, -0.62],
    [0.145, 1.076, -0.62],
    [0, 1.08, -0.62],
  ]);
  // s12, s13: dramatic LMP rear engine cover spine tapering between wide rear fender pontoons
  stations.push([
    ...sideRowsLMP(-0.8),
    [0.79, 0.85, -0.8],
    [0.52, 1.01, -0.8],
    [0.45, 1.015, -0.8],
    [0.31, 1.028, -0.8],
    [0.155, 1.036, -0.8],
    [0, 1.04, -0.8],
  ]);
  stations.push([
    ...sideRowsLMP(-0.92),
    [0.82, 0.875, -0.92],
    [0.56, 0.978, -0.92],
    [0.46, 0.975, -0.92],
    [0.32, 0.984, -0.92],
    [0.16, 0.992, -0.92],
    [0, 0.995, -0.92],
  ]);
  // s14: front of wide rear LMP fender pontoon
  stations.push([
    ar(-34, 0.89),
    ar(-14, 0.978),
    ar(8, 1.005),
    ar(32),
    ar(56),
    [LIP_R, shoulderY(-1.06), -1.06],
    [0.82, 0.915, -1.06],
    [0.64, 0.928, -1.06],
    [0.44, 0.922, -1.06],
    [0.32, 0.938, -1.06],
    [0.16, 0.946, -1.06],
    [0, 0.95, -1.06],
  ]);
  // s15: rear arch peak with wide vented LMP deck
  stations.push([
    null,
    null,
    null,
    null,
    ar(82),
    [LIP_R + 0.005, shoulderY(-1.3), -1.3],
    [0.8, 0.915, -1.3],
    [0.62, 0.902, -1.3],
    [0.42, 0.885, -1.3],
    [0.3, 0.898, -1.3],
    [0.15, 0.906, -1.3],
    [0, 0.91, -1.3],
  ]);
  // s16: rear arch descent, low rear deck for clean airflow to the swan-neck GT wing!
  stations.push([
    null,
    null,
    null,
    null,
    ar(106),
    [LIP_R + 0.002, shoulderY(-1.58), -1.58],
    [0.78, 0.885, -1.58],
    [0.6, 0.87, -1.58],
    [0.4, 0.855, -1.58],
    [0.28, 0.865, -1.58],
    [0.14, 0.872, -1.58],
    [0, 0.875, -1.58],
  ]);
  // s17: rear of rear arch
  stations.push([
    ar(212, 0.89),
    ar(190, 0.975),
    ar(164, 1.002),
    ar(144),
    ar(126),
    [LIP_R - 0.005, shoulderY(-1.8), -1.8],
    [0.76, 0.862, -1.8],
    [0.58, 0.852, -1.8],
    [0.38, 0.84, -1.8],
    [0.27, 0.848, -1.8],
    [0.135, 0.852, -1.8],
    [0, 0.854, -1.8],
  ]);
  // s18: longtail taper
  stations.push([
    [0.88, 0.1, -1.92],
    [0.96, 0.25, -1.94],
    [0.985, 0.56, -1.945],
    [0.99, 0.66, -1.945],
    [0.99, 0.745, -1.94],
    [0.982, 0.825, -1.94],
    [0.78, 0.848, -1.94],
    [0.6, 0.844, -1.94],
    [0.4, 0.838, -1.94],
    [0.28, 0.842, -1.94],
    [0.14, 0.844, -1.94],
    [0, 0.845, -1.94],
  ]);
  // s19: sharp track rear deck
  stations.push([
    [0.86, 0.09, -2.03],
    [0.94, 0.26, -2.045],
    [0.965, 0.6, -2.05],
    [0.968, 0.7, -2.055],
    [0.968, 0.78, -2.06],
    [0.96, 0.835, -2.062],
    [0.8, 0.844, -2.064],
    [0.62, 0.842, -2.065],
    [0.42, 0.84, -2.065],
    [0.28, 0.84, -2.065],
    [0.14, 0.841, -2.065],
    [0, 0.842, -2.065],
  ]);
  // s20: razor-cut vertical Le Mans tail (z = -2.15)
  stations.push([
    [0.84, 0.08, -2.11],
    [0.91, 0.27, -2.124],
    [0.93, 0.62, -2.132],
    [0.935, 0.71, -2.136],
    [0.935, 0.785, -2.14],
    [0.928, 0.842, -2.144],
    [0.8, 0.848, -2.148],
    [0.64, 0.848, -2.15],
    [0.44, 0.848, -2.15],
    [0.3, 0.848, -2.15],
    [0.15, 0.848, -2.15],
    [0, 0.848, -2.15],
  ]);

  const shellGroup = buildShellMeshes(
    {
      stations,
      sleeveMat: (s, j) => {
        if (j <= 1) return SHELL_MAT.carbon; // exposed carbon aero floor & skirts
        if (j === 6 && s >= 5 && s <= 10) return SHELL_MAT.glass; // teardrop side canopy glass
        if (j >= 8 && j <= 10 && s >= 4 && s <= 6) return SHELL_MAT.glass; // fighter-jet windshield
        if (j === 8 && s >= 13 && s <= 17) return SHELL_MAT.carbon; // carbon engine heat vents
        if (j === 9 && s >= 14 && s <= 17) return SHELL_MAT.carbon; // vented carbon engine bay deck
        return SHELL_MAT.paint;
      },
      frontCapPoint: (u, w, top, side) => {
        const x = side[0] * [0, 0.28, 0.56, 0.78, 0.9, 0.96][u];
        const y = side[1] + (top[1] - 0.445) * (w / 5);
        const undercut = [0.09, 0.062, 0.04, 0.025, 0.012][w];
        return [x, y, top[2] - undercut];
      },
      rearCapPoint: (u, w, top, side) => {
        const xs = [0, 0.18, 0.36, 0.55, 0.72, 0.84];
        const x = xs[u] ?? top[0];
        let y = side[1] + (top[1] - 0.842) * (w / 5);
        if (w === 0) y = u <= 3 ? 0.14 : 0.085;
        const z = [-2.095, -2.102, -2.11, -2.12, -2.13][w];
        return [x, y, z];
      },
      frontCapMat: (_u, w) => (w === 4 ? SHELL_MAT.paint : SHELL_MAT.carbon),
      rearCapMat: (_u, w) => (w <= 3 ? SHELL_MAT.black : SHELL_MAT.carbon),
      configureCreases: (b, grid, _capF, capR) => {
        const rowChain = (j: number, from = 0, to = stations.length - 1) =>
          grid.slice(from, to + 1).map((row) => row[j]);
        b.creaseChain(rowChain(2), HARD); // razor carbon aero skirts
        b.creaseChain(rowChain(5, 0, 5), 2.8); // sharp LMP front pontoon edge
        b.creaseChain(rowChain(6, 0, 4), 2.4); // front pontoon crest
        b.creaseChain(rowChain(5, 13, 20), 2.8); // razor rear fender edge
        b.creaseChain(rowChain(6, 13, 20), 2.4); // rear pontoon inner shoulder
        b.creaseChain(grid[0], HARD); // crisp aero nose lip
        b.creaseChain(grid[20], HARD); // sharp vertical Kammback tail
        b.corner(capR[4][0]);
        b.corner(capR[3][0]);
      },
      tunnelXFront: 0.65,
      tunnelXRear: 0.62,
    },
    mats,
  );

  const root = new THREE.Group();
  root.name = 'AeroGt';
  root.add(shellGroup);

  // Underbody floor + fighter-jet racing cockpit with F1 carbon yoke
  root.add(buildUnderbodyFloor(mats, 0.95, 0.102));
  root.add(
    buildCockpitInterior(mats, {
      zCenter: -0.02,
      seatSpanX: 0.29,
      floorY: 0.115,
      f1Yoke: true,
    }),
  );

  // === SIGNATURE TRACK HYPERCAR AERO PACKAGE ===
  const aero = new THREE.Group();
  aero.name = 'TrackAeroPackage';

  // 1. Massive Exposed Carbon Multi-Element Front Splitter + Upturned Endplates
  const splitShape = new THREE.Shape();
  splitShape.moveTo(-1.01, 1.84);
  splitShape.lineTo(-0.96, 2.13);
  splitShape.quadraticCurveTo(-0.55, 2.21, 0, 2.23);
  splitShape.quadraticCurveTo(0.55, 2.21, 0.96, 2.13);
  splitShape.lineTo(1.01, 1.84);
  splitShape.lineTo(0.76, 1.76);
  splitShape.lineTo(-0.76, 1.76);
  splitShape.closePath();
  const splitGeo = new THREE.ExtrudeGeometry(splitShape, {
    depth: 0.024,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.004,
    bevelSegments: 2,
  });
  splitGeo.rotateX(Math.PI / 2);
  const frontSplitter = new THREE.Mesh(splitGeo, mats.carbon);
  frontSplitter.position.set(0, 0.118, 0);
  aero.add(frontSplitter);

  // Central aero splitter tie rods (CNC titanium struts)
  for (const side of [-1, 1]) {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.24, 10), mats.chrome);
    rod.position.set(side * 0.26, 0.23, 2.135);
    rod.rotation.x = -0.18;
    aero.add(rod);

    // Upturned carbon splitter endplates
    const ep = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.14, 0.34), mats.carbon);
    ep.position.set(side * 0.985, 0.175, 1.98);
    aero.add(ep);

    // Twin sculpted corner dive-plane canards on each front bumper corner
    for (let c = 0; c < 2; c++) {
      const canard = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.015, 0.24), mats.carbon);
      canard.position.set(side * 0.92, 0.28 + c * 0.1, 1.96 - c * 0.04);
      canard.rotation.set(0.24, side * 0.38, side * -0.18);
      aero.add(canard);
    }

    // Front LMP fender-top extraction louver slats (5 flush carbon slats curving over the fender!)
    for (let l = 0; l < 5; l++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.01, 0.034), mats.carbon);
      slat.position.set(
        side * 0.88,
        0.768 - Math.abs(l - 2) * 0.008,
        1.56 - l * 0.068,
      );
      slat.rotation.x = 0.24;
      aero.add(slat);
    }

    // Side carbon bargeboards & stepped aero skirts channeling air into rear tunnels
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.022, 1.88), mats.carbon);
    skirt.position.set(side * 0.94, 0.112, -0.02);
    aero.add(skirt);

    const barge = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.18, 0.54), mats.carbon);
    barge.position.set(side * 0.95, 0.195, 0.52);
    barge.rotation.y = side * -0.1;
    aero.add(barge);

    // Sculpted swept LMP rear radiator pod side intake (flush angled duct!)
    const lmpIntakeShape = new THREE.Shape();
    lmpIntakeShape.moveTo(-0.62, 0.28);
    lmpIntakeShape.lineTo(-0.98, 0.24);
    lmpIntakeShape.lineTo(-0.98, 0.62);
    lmpIntakeShape.lineTo(-0.7, 0.55);
    lmpIntakeShape.closePath();
    const lmpIntakeGeo = new THREE.ExtrudeGeometry(lmpIntakeShape, {
      depth: 0.075,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.006,
      bevelSegments: 2,
    });
    lmpIntakeGeo.rotateY(-Math.PI / 2);
    const podIntake = new THREE.Mesh(lmpIntakeGeo, mats.carbon);
    podIntake.position.set(side > 0 ? 0.945 : -0.87, 0, 0);
    aero.add(podIntake);

    // Angled carbon splitter vane inside the radiator duct
    const podVane = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.018, 0.28), mats.paint);
    podVane.position.set(side * 0.925, 0.43, -0.82);
    podVane.rotation.y = side * 0.15;
    aero.add(podVane);
  }

  // 2. Flush Central Hood NACA Extraction Duct
  const hoodDuct = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.016, 0.3), mats.carbon);
  hoodDuct.position.set(0, 0.542, 1.67);
  hoodDuct.rotation.x = 0.34;
  aero.add(hoodDuct);

  // 3. Sleek Tapered Roof-Mounted Carbon Ram-Air Snorkel Scoop + Razor Dorsal Shark-Fin!
  const scoopShape = new THREE.Shape();
  scoopShape.moveTo(0.02, 0.03);
  scoopShape.lineTo(0, 0.105);
  scoopShape.quadraticCurveTo(-0.18, 0.125, -0.68, 0.055);
  scoopShape.lineTo(-0.68, -0.01);
  scoopShape.closePath();
  const scoopGeo = new THREE.ExtrudeGeometry(scoopShape, {
    depth: 0.17,
    bevelEnabled: true,
    bevelThickness: 0.016,
    bevelSize: 0.014,
    bevelSegments: 2,
  });
  scoopGeo.rotateY(-Math.PI / 2);
  scoopGeo.translate(0.085, 1.055, -0.06);
  const roofScoop = new THREE.Mesh(scoopGeo, mats.carbon);
  aero.add(roofScoop);

  // Dark ram-air intake mouth at front of roof scoop
  const scoopMouth = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.058, 0.035), mats.trimBlack);
  scoopMouth.position.set(0, 1.125, -0.052);
  aero.add(scoopMouth);

  // Dorsal carbon shark-fin running smoothly from roof scoop back to rear deck
  const finShape = new THREE.Shape();
  finShape.moveTo(-0.55, 1.07);
  finShape.lineTo(-0.55, 1.175);
  finShape.lineTo(-1.2, 1.125);
  finShape.lineTo(-1.92, 0.985);
  finShape.lineTo(-1.92, 0.84);
  finShape.lineTo(-0.9, 0.92);
  finShape.closePath();
  const finGeo = new THREE.ExtrudeGeometry(finShape, {
    depth: 0.022,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 2,
  });
  finGeo.rotateY(-Math.PI / 2);
  finGeo.translate(0.011, 0, 0);
  const sharkFin = new THREE.Mesh(finGeo, mats.carbon);
  sharkFin.name = 'DorsalSharkFin';
  aero.add(sharkFin);

  // 4. SIGNATURE HIGH-MOUNTED SWAN-NECK CARBON GT REAR WING!
  const wingGroup = new THREE.Group();
  wingGroup.name = 'SwanNeckGtWing';

  // Swept curved airfoil cross-section extruded across width (1.84 m span!)
  const foil = new THREE.Shape();
  foil.moveTo(-0.19, 0.032); // rear trailing edge kicked up for downforce
  foil.quadraticCurveTo(-0.02, 0.008, 0.16, 0.014); // upper surface
  foil.quadraticCurveTo(0.185, 0.004, 0.16, -0.012); // rounded leading edge (+Z)
  foil.quadraticCurveTo(0.01, -0.028, -0.19, 0.02); // lower cambered suction surface
  foil.closePath();

  const mainPlane = new THREE.ExtrudeGeometry(foil, {
    depth: 1.84,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.006,
    bevelSegments: 2,
    steps: 12,
  });
  mainPlane.rotateY(-Math.PI / 2);
  mainPlane.translate(0.92, 1.135, -1.96);
  const wPos = mainPlane.getAttribute('position');
  for (let i = 0; i < wPos.count; i++) {
    const wx = wPos.getX(i);
    const droop = wx * wx * 0.032;
    const sweep = wx * wx * 0.055;
    wPos.setY(i, wPos.getY(i) - droop);
    wPos.setZ(i, wPos.getZ(i) - sweep);
  }
  wPos.needsUpdate = true;
  mainPlane.computeVertexNormals();
  const wingBlade = new THREE.Mesh(mainPlane, mats.carbon);
  wingGroup.add(wingBlade);

  // Secondary upper Gurney / DRS carbon flap
  const flap = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.016, 0.075), mats.carbon);
  flap.position.set(0, 1.182, -2.09);
  flap.rotation.x = 0.28;
  wingGroup.add(flap);

  // Twin CNC-Machined Titanium Swan-Neck Pylons (arching UP and OVER the leading edge!)
  const pylonShape = new THREE.Shape();
  pylonShape.moveTo(-1.68, 0.845);
  pylonShape.lineTo(-1.86, 0.838);
  pylonShape.lineTo(-1.92, 1.07);
  pylonShape.quadraticCurveTo(-1.93, 1.175, -2.02, 1.168);
  pylonShape.lineTo(-2.03, 1.138);
  pylonShape.quadraticCurveTo(-1.91, 1.138, -1.87, 1.055);
  pylonShape.lineTo(-1.74, 0.86);
  pylonShape.closePath();

  for (const side of [-1, 1]) {
    const pGeo = new THREE.ExtrudeGeometry(pylonShape, {
      depth: 0.024,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.004,
      bevelSegments: 2,
    });
    pGeo.rotateY(-Math.PI / 2);
    pGeo.translate(side * 0.34 + 0.012, 0, 0);
    const pylon = new THREE.Mesh(pGeo, mats.wheelSpoke);
    wingGroup.add(pylon);

    // Notched aerodynamic carbon wing endplates with body-painted trim strip
    const epShape = new THREE.Shape();
    epShape.moveTo(-1.78, 1.01);
    epShape.lineTo(-2.18, 0.94);
    epShape.lineTo(-2.22, 1.2);
    epShape.lineTo(-1.84, 1.21);
    epShape.closePath();
    const epGeo = new THREE.ExtrudeGeometry(epShape, {
      depth: 0.018,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.004,
      bevelSegments: 2,
    });
    epGeo.rotateY(-Math.PI / 2);
    epGeo.translate(side * 0.93 + 0.009, 0, 0);
    const endplate = new THREE.Mesh(epGeo, mats.carbon);
    wingGroup.add(endplate);

    const epAccent = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.042, 0.34), mats.paint);
    epAccent.position.set(side * 0.935, 1.14, -2.01);
    epAccent.rotation.x = 0.06;
    wingGroup.add(epAccent);
  }
  aero.add(wingGroup);

  // 5. Integrated 7-Channel Track Venturi Carbon Rear Diffuser (flush under rear tail!)
  const diffDeck = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.18, 0.2), mats.carbon);
  diffDeck.position.set(0, 0.17, -2.0);
  diffDeck.rotation.x = -0.22;
  aero.add(diffDeck);
  for (const fx of [-0.72, -0.48, -0.24, 0, 0.24, 0.48, 0.72]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.175, 0.25), mats.carbon);
    fin.position.set(fx, 0.165, -2.0);
    fin.rotation.x = -0.24;
    aero.add(fin);
  }
  root.add(aero);

  // === FLUSH LASER-PIXEL HEADLIGHTS & FULL-WIDTH LED REAR LIGHT BLADE ===
  const lights = new THREE.Group();
  lights.name = 'Lighting';
  for (const side of [-1, 1]) {
    const hlGroup = new THREE.Group();
    hlGroup.position.set(side * 0.73, 0.515, 1.945);
    hlGroup.rotation.set(0.4, side * 0.28, side * -0.14);

    const recess = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.032, 0.24), mats.trimBlack);
    hlGroup.add(recess);

    // Quad razor LED laser pixel modules
    for (let q = 0; q < 4; q++) {
      const pixel = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.014, 0.038), mats.headlight);
      pixel.position.set(-0.084 + q * 0.056, 0.015, 0.065 - q * 0.012);
      hlGroup.add(pixel);
    }

    // Thin crisp DRL underscore blade
    const drl = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.009, 0.022), mats.headlight);
    drl.position.set(0, 0.016, 0.108);
    hlGroup.add(drl);

    lights.add(hlGroup);

    // Side amber LMP position markers
    const marker = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.022, 0.09), mats.amber);
    marker.position.set(side * 0.994, 0.43, 1.8);
    lights.add(marker);
  }

  // Dramatic Full-Width Wrap-Around Crimson LED Rear Blade (Le Mans Hypercar signature!)
  const rearBarHousing = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.062, 0.045), mats.trimBlack);
  rearBarHousing.position.set(0, 0.775, -2.132);
  lights.add(rearBarHousing);

  const rearBlade = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.028, 0.034), mats.brakeLight);
  rearBlade.position.set(0, 0.775, -2.144);
  lights.add(rearBlade);

  // Corner vertical winglet LED brake ticks
  for (const side of [-1, 1]) {
    const tick = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.11, 0.034), mats.brakeLight);
    tick.position.set(side * 0.885, 0.735, -2.142);
    lights.add(tick);
  }

  // Central FIA rain-light pulsing square in diffuser center + AERO GT plate
  const rainLight = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.065, 0.028), mats.brakeLight);
  rainLight.position.set(0, 0.28, -2.132);
  lights.add(rainLight);

  const plateMesh = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.135, 0.018), mats.plate);
  plateMesh.name = 'RearPlate';
  plateMesh.position.set(0, 0.61, -2.126);
  lights.add(plateMesh);
  root.add(lights);

  // Twin Central Heat-Tinted Titanium Afterburner Thrusters + ThrusterMount0/1
  const thrusters = buildThrusterNozzlePair(mats, {
    xOffset: 0.24,
    y: 0.44,
    z: -2.142,
    radius: 0.086,
    length: 0.24,
  });
  root.add(thrusters.group);

  // Slim Fender-Mounted Carbon LMP Side Mirrors
  root.add(
    buildSideMirrors(mats, {
      x: 0.8,
      y: 0.77,
      z: 0.94,
      stalkLen: 0.18,
      carbonHousing: true,
    }),
  );

  // Articulated 10-Spoke Ultralight Motorsport Center-Lock Wheels + Ceramic Rotors + Calipers
  const wheelSpecs: WheelSpec[] = [
    {
      name: 'WheelFrontL',
      hub: new THREE.Vector3(LIP_F - 0.145, FRONT_AXLE.y, FRONT_AXLE.z),
      radius: FRONT_AXLE.y,
      width: 0.28,
      rimRadius: 0.252,
    },
    {
      name: 'WheelFrontR',
      hub: new THREE.Vector3(-(LIP_F - 0.145), FRONT_AXLE.y, FRONT_AXLE.z),
      radius: FRONT_AXLE.y,
      width: 0.28,
      rimRadius: 0.252,
    },
    {
      name: 'WheelRearL',
      hub: new THREE.Vector3(LIP_R - 0.17, REAR_AXLE.y, REAR_AXLE.z),
      radius: REAR_AXLE.y,
      width: 0.33,
      rimRadius: 0.268,
    },
    {
      name: 'WheelRearR',
      hub: new THREE.Vector3(-(LIP_R - 0.17), REAR_AXLE.y, REAR_AXLE.z),
      radius: REAR_AXLE.y,
      width: 0.33,
      rimRadius: 0.268,
    },
  ];
  const { wheelNodes, calipersMesh } = buildWheelsSet(wheelSpecs, 'centerLockTen', mats);
  for (const node of wheelNodes) root.add(node);
  root.add(calipersMesh);

  return root;
}
