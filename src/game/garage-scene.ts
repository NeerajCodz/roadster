/**
 * Full 3D architectural luxury supercar garage showroom ("ROASTER LAB · BAY 01").
 *
 * Built entirely from procedural PBR materials, canvas textures, and composite multi-part
 * geometry (zero external assets). Designed around the central motorized turntable at (0, 0, 0)
 * so every camera angle in Garage and Rims focus stays cleanly framed inside the hall.
 */
import * as THREE from 'three';

export const GARAGE_DIMENSIONS = {
  width: 26,
  depth: 28,
  height: 8.2,
  turntableRadius: 3.45,
  turntableHeight: 0.11,
} as const;

export interface GarageScene {
  root: THREE.Group;
  turntableSpinGroup: THREE.Group;
  textures: THREE.Texture[];
  /** Updates subtle pulsing LED/telemetry ambiance inside the garage. */
  animate: (elapsed: number) => void;
}

/**
 * Computes a guaranteed-in-bounds garage camera target for landscape and portrait viewports
 * so the camera never clips outside the architectural walls or ceiling.
 */
export function computeGarageCameraPose(
  aspect: number,
  wheelsFocus: boolean,
  drawerOpen = false,
): { position: THREE.Vector3; aimX: number; aimY: number; aimZ: number; fov: number } {
  const safeAspect = Number.isFinite(aspect) && aspect > 0.1 ? aspect : 16 / 9;
  const portrait = safeAspect < 0.8;

  if (portrait) {
    const pos = wheelsFocus
      ? new THREE.Vector3(4.5, 2.0, 6.0)
      : new THREE.Vector3(6.0, 4.4, 8.2);
    return {
      position: pos,
      aimX: 0,
      aimY: wheelsFocus ? 0.55 : -0.75,
      aimZ: 0,
      fov: 52,
    };
  }

  // Clean centered showroom framing when Paint/Rims drawer is closed;
  // smoothly pans the car right when a customization drawer opens on the left.
  const base = drawerOpen
    ? new THREE.Vector3(5.2, 2.45, 6.5)
    : new THREE.Vector3(4.65, 2.25, 5.95);
  base.multiplyScalar(THREE.MathUtils.clamp(1.6 / safeAspect, 1, 1.16));
  if (wheelsFocus) {
    base.set(base.x * 0.62, 1.22, base.z * 0.62);
  }
  return {
    position: base,
    aimX: wheelsFocus ? -1.55 : drawerOpen ? -3.15 : -0.45,
    aimY: wheelsFocus ? 0.52 : 0.72,
    aimZ: drawerOpen ? -0.25 : -0.15,
    fov: wheelsFocus ? 46 : drawerOpen ? 48 : 46,
  };
}

function makeCanvas(width: number, height: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function createEpoxyFloorTexture(): THREE.CanvasTexture | null {
  const canvas = makeCanvas(512, 512);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Deep architectural slate epoxy concrete base
  ctx.fillStyle = '#1b1f26';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle concrete aggregate micro-speckle
  let seed = 4219;
  for (let i = 0; i < 14000; i++) {
    seed = (seed * 16807) % 2147483647;
    const x = seed % 512;
    seed = (seed * 16807) % 2147483647;
    const y = seed % 512;
    const bright = i % 3 === 0;
    ctx.fillStyle = bright ? 'rgba(210,222,238,0.038)' : 'rgba(8,10,14,0.08)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Polished concrete expansion joints (2x2 large slabs per tile)
  ctx.strokeStyle = 'rgba(8, 10, 14, 0.72)';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, 509, 509);
  ctx.beginPath();
  ctx.moveTo(256, 0);
  ctx.lineTo(256, 512);
  ctx.moveTo(0, 256);
  ctx.lineTo(512, 256);
  ctx.stroke();

  // Subtle sheen bevel along slab seam
  ctx.strokeStyle = 'rgba(180, 198, 220, 0.06)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(258.5, 0);
  ctx.lineTo(258.5, 512);
  ctx.moveTo(0, 258.5);
  ctx.lineTo(512, 258.5);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(9, 10);
  return tex;
}

function createTurntableDeckTexture(): THREE.CanvasTexture | null {
  const canvas = makeCanvas(512, 512);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const cx = 256;
  const cy = 256;
  const grad = ctx.createRadialGradient(cx, cy, 18, cx, cy, 256);
  grad.addColorStop(0, '#272c35');
  grad.addColorStop(0.62, '#1c2028');
  grad.addColorStop(0.92, '#14171d');
  grad.addColorStop(1, '#262b34');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle concentric machined rings
  for (const r of [72, 138, 198, 232, 244]) {
    ctx.strokeStyle = r === 232 ? 'rgba(215, 237, 101, 0.34)' : 'rgba(215, 225, 240, 0.09)';
    ctx.lineWidth = r === 232 ? 2.5 : 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Radial degree tick marks around outer deck perimeter
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const major = i % 6 === 0;
    const r0 = major ? 216 : 224;
    const r1 = 236;
    ctx.strokeStyle = major ? 'rgba(215, 237, 101, 0.45)' : 'rgba(210, 220, 235, 0.16)';
    ctx.lineWidth = major ? 2.2 : 1.2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.stroke();
  }

  // Wheel track centerline guides
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 2;
  ctx.setLineDash([12, 10]);
  ctx.beginPath();
  ctx.moveTo(cx - 56, 70);
  ctx.lineTo(cx - 56, 442);
  ctx.moveTo(cx + 56, 70);
  ctx.lineTo(cx + 56, 442);
  ctx.stroke();
  ctx.setLineDash([]);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createWallConcreteTexture(): THREE.CanvasTexture | null {
  const canvas = makeCanvas(512, 512);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#252931';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle architectural board-formed concrete horizontal panels
  for (let y = 0; y < 512; y += 128) {
    const shade = 34 + ((y / 128) % 2) * 5;
    ctx.fillStyle = `rgb(${shade}, ${shade + 4}, ${shade + 11})`;
    ctx.fillRect(0, y, 512, 126);
    ctx.fillStyle = '#14171d';
    ctx.fillRect(0, y + 126, 512, 2);
  }
  for (let x = 0; x < 512; x += 256) {
    ctx.fillStyle = 'rgba(12, 14, 18, 0.55)';
    ctx.fillRect(x, 0, 2, 512);
  }
  // Form-tie recessed bolt dots
  ctx.fillStyle = 'rgba(10, 12, 16, 0.65)';
  for (let y = 64; y < 512; y += 128) {
    for (let x = 64; x < 512; x += 128) {
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 2);
  return tex;
}

function createSignageTexture(): THREE.CanvasTexture | null {
  const canvas = makeCanvas(1024, 256);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#11141a';
  ctx.fillRect(0, 0, 1024, 256);
  ctx.strokeStyle = '#2b313d';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 1008, 240);

  // Volt-lime geometric brand mark
  ctx.fillStyle = '#d7ed65';
  ctx.beginPath();
  ctx.moveTo(56, 184);
  ctx.lineTo(94, 72);
  ctx.lineTo(126, 72);
  ctx.lineTo(88, 184);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(114, 184);
  ctx.lineTo(152, 72);
  ctx.lineTo(184, 72);
  ctx.lineTo(146, 184);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#eef2f6';
  ctx.font = '700 84px "Inter", "Segoe UI", system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText('ROASTER', 218, 106);

  ctx.fillStyle = '#d7ed65';
  ctx.font = '600 40px "Inter", "Segoe UI", system-ui, sans-serif';
  ctx.fillText('CUSTOMS  ·  BAY 01  ·  PACIFIC LAB', 222, 178);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createTelemetryBoardTexture(): THREE.CanvasTexture | null {
  const canvas = makeCanvas(512, 320);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#0c1016';
  ctx.fillRect(0, 0, 512, 320);
  ctx.strokeStyle = '#2a3342';
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, 492, 300);

  ctx.fillStyle = '#d7ed65';
  ctx.font = '700 22px monospace';
  ctx.fillText('AERO / DYNO TELEMETRY', 28, 46);

  ctx.fillStyle = '#6f7e94';
  ctx.font = '600 15px monospace';
  ctx.fillText('DOWNFORCE BALANCE  44% F / 56% R', 28, 76);

  // Subtle grid + torque / downforce curves
  ctx.strokeStyle = 'rgba(130, 155, 190, 0.16)';
  ctx.lineWidth = 1;
  for (let gx = 32; gx <= 480; gx += 44) {
    ctx.beginPath();
    ctx.moveTo(gx, 102);
    ctx.lineTo(gx, 250);
    ctx.stroke();
  }
  for (let gy = 102; gy <= 250; gy += 37) {
    ctx.beginPath();
    ctx.moveTo(32, gy);
    ctx.lineTo(480, gy);
    ctx.stroke();
  }

  // Volt curve
  ctx.strokeStyle = '#d7ed65';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(32, 238);
  ctx.bezierCurveTo(160, 210, 290, 125, 476, 118);
  ctx.stroke();

  // Cyan boost curve
  ctx.strokeStyle = '#4fc3f7';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(32, 246);
  ctx.bezierCurveTo(180, 175, 340, 165, 476, 150);
  ctx.stroke();

  // Bottom bar readouts
  const metrics = [
    ['THRUST', '100%'],
    ['CHAMBER', '21.4°C'],
    ['PRESSURE', '2.3 BAR'],
  ];
  metrics.forEach(([k, v], i) => {
    const x = 32 + i * 155;
    ctx.fillStyle = '#738298';
    ctx.font = '600 13px monospace';
    ctx.fillText(k, x, 278);
    ctx.fillStyle = '#edf2f7';
    ctx.font = '700 18px monospace';
    ctx.fillText(v, x, 298);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ============================================================================
// Composite 3D Garage Workshop Props
// ============================================================================

/** 2-Post Hydraulic Supercar Lift (multi-part composite assembly). */
function buildHydraulicLift(
  steelMat: THREE.Material,
  crimsonMat: THREE.Material,
  darkMat: THREE.Material,
): THREE.Group {
  const g = new THREE.Group();
  g.name = 'HydraulicCarLift';

  for (const side of [-1, 1]) {
    const x = side * 1.65;
    // Heavy base anchor plate
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.04, 0.62), darkMat);
    base.position.set(x, 0.02, 0);
    g.add(base);

    // Tall vertical H-column post
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.85, 0.3), crimsonMat);
    post.position.set(x, 1.945, 0);
    g.add(post);

    // Inner steel carriage channel + hydraulic ram rod
    const channel = new THREE.Mesh(new THREE.BoxGeometry(0.14, 3.6, 0.16), steelMat);
    channel.position.set(x - side * 0.08, 1.9, 0);
    g.add(channel);

    // Sliding lifting carriage + twin articulated rubber-padded lift arms
    const carriage = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.56, 0.36), darkMat);
    carriage.position.set(x - side * 0.06, 0.42, 0);
    g.add(carriage);

    for (const armZ of [-0.52, 0.52]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.07, 0.11), darkMat);
      arm.position.set(x - side * 0.5, 0.18, armZ * 0.72);
      arm.rotation.y = side * (armZ > 0 ? -0.45 : 0.45);
      g.add(arm);

      const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.085, 0.045, 16), steelMat);
      pad.position.set(x - side * 0.84, 0.22, armZ * 1.15);
      g.add(pad);
    }
  }

  // Overhead safety equalizer cross-beam connecting both posts
  const beam = new THREE.Mesh(new THREE.BoxGeometry(3.62, 0.22, 0.28), crimsonMat);
  beam.position.set(0, 3.82, 0);
  g.add(beam);

  // Hydraulic motor pump unit mounted on left post
  const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.42, 16), darkMat);
  motor.position.set(-1.92, 1.68, 0.14);
  g.add(motor);
  const tank = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.44, 0.22), steelMat);
  tank.position.set(-1.92, 1.24, 0.14);
  g.add(tank);

  return g;
}

/** Rolling Mechanic Tool Chest + Stainless Workbench + Pegboard. */
function buildToolStation(
  crimsonMat: THREE.Material,
  darkMat: THREE.Material,
  steelMat: THREE.Material,
  accentMat: THREE.Material,
): THREE.Group {
  const g = new THREE.Group();
  g.name = 'MechanicToolStation';

  // Main rolling tool chest cabinet (grounded on casters)
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.96, 0.68), crimsonMat);
  body.position.set(0, 0.58, 0);
  g.add(body);

  // Brushed stainless steel worktop
  const top = new THREE.Mesh(new THREE.BoxGeometry(2.18, 0.055, 0.74), steelMat);
  top.position.set(0, 1.085, 0);
  g.add(top);

  // Recessed drawer faces + brushed chrome pull handles (2 columns x 5 drawers)
  for (const col of [-0.5, 0.5]) {
    for (let d = 0; d < 5; d++) {
      const dy = 0.24 + d * 0.175;
      const drawer = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.14, 0.03), darkMat);
      drawer.position.set(col, dy, 0.345);
      g.add(drawer);

      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.022, 0.03), steelMat);
      handle.position.set(col, dy + 0.042, 0.365);
      g.add(handle);
    }
  }

  // 4 Heavy-duty caster wheels touching y = 0
  for (const cx of [-0.88, 0.88]) {
    for (const cz of [-0.24, 0.24]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 14), darkMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(cx, 0.055, cz);
      g.add(wheel);
    }
  }

  // Wall-mounted steel pegboard + backlit LED workstrip above bench
  const pegboard = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.92, 0.04), darkMat);
  pegboard.position.set(0, 1.85, -0.32);
  g.add(pegboard);

  // Organized chrome wrenches hanging neatly on the pegboard
  for (let w = 0; w < 8; w++) {
    const len = 0.18 + w * 0.032;
    const wrench = new THREE.Mesh(new THREE.BoxGeometry(0.028, len, 0.014), steelMat);
    wrench.position.set(-0.78 + w * 0.12, 1.92 - (0.42 - len) * 0.5, -0.29);
    g.add(wrench);
  }

  // Overhead cabinet hutch + under-cabinet LED task bar
  const hutch = new THREE.Mesh(new THREE.BoxGeometry(2.18, 0.42, 0.46), darkMat);
  hutch.position.set(0, 2.52, -0.14);
  g.add(hutch);

  const taskLed = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.024, 0.04), accentMat);
  taskLed.position.set(0, 2.3, -0.05);
  g.add(taskLed);

  return g;
}

/** Multi-Tier Forged Wheel & Performance Tyre Display Rack. */
function buildWheelDisplayRack(
  darkMat: THREE.Material,
  steelMat: THREE.Material,
  tireMat: THREE.Material,
  rimMat: THREE.Material,
  voltMat: THREE.Material,
): THREE.Group {
  const g = new THREE.Group();
  g.name = 'WheelDisplayRack';

  // Vertical black steel rack uprights
  for (const x of [-1.45, 1.45]) {
    for (const z of [-0.32, 0.32]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.45, 0.06), darkMat);
      post.position.set(x, 1.225, z);
      g.add(post);
    }
  }

  // Two tyre cradle shelves with 4 sculpted performance tyres + forged alloy rims each
  for (const shelfY of [0.52, 1.52]) {
    for (const railZ of [-0.24, 0.24]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(2.96, 0.05, 0.05), steelMat);
      rail.position.set(0, shelfY, railZ);
      g.add(rail);
    }
    for (let i = 0; i < 4; i++) {
      const tx = -1.05 + i * 0.7;
      const wheelGrp = new THREE.Group();
      wheelGrp.position.set(tx, shelfY + 0.35, 0);
      const tyre = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.26, 24), tireMat);
      tyre.rotation.z = Math.PI / 2;
      wheelGrp.add(tyre);

      const alloy = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.27, 20), rimMat);
      alloy.rotation.z = Math.PI / 2;
      wheelGrp.add(alloy);

      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.285, 12), voltMat);
      hub.rotation.z = Math.PI / 2;
      wheelGrp.add(hub);
      g.add(wheelGrp);
    }
  }

  // Top illuminated rack header
  const header = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.16, 0.7), darkMat);
  header.position.set(0, 2.48, 0);
  g.add(header);
  const strip = new THREE.Mesh(new THREE.BoxGeometry(2.86, 0.025, 0.03), voltMat);
  strip.position.set(0, 2.4, 0.355);
  g.add(strip);

  return g;
}

/** Sectional Glass & Aluminum Architectural Garage Bay Door. */
function buildGlassBayDoor(
  frameMat: THREE.Material,
  glassMat: THREE.Material,
  width: number,
  height: number,
): THREE.Group {
  const g = new THREE.Group();
  const rows = 5;
  const cols = 4;
  const frameThick = 0.09;

  // Outer perimeter steel jambs
  const topBar = new THREE.Mesh(new THREE.BoxGeometry(width, 0.18, 0.16), frameMat);
  topBar.position.set(0, height - 0.09, 0);
  g.add(topBar);
  for (const sx of [-width / 2 + 0.07, width / 2 - 0.07]) {
    const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.14, height, 0.16), frameMat);
    jamb.position.set(sx, height / 2, 0);
    g.add(jamb);
  }

  // Horizontal aluminum muntins between sectional panels
  for (let r = 0; r <= rows; r++) {
    const y = (r / rows) * (height - 0.16) + 0.05;
    const bar = new THREE.Mesh(new THREE.BoxGeometry(width - 0.12, frameThick, 0.12), frameMat);
    bar.position.set(0, y, 0);
    g.add(bar);
  }
  // Vertical mullions
  for (let c = 1; c < cols; c++) {
    const x = -width / 2 + (c / cols) * width;
    const bar = new THREE.Mesh(new THREE.BoxGeometry(frameThick, height - 0.12, 0.12), frameMat);
    bar.position.set(x, height / 2, 0);
    g.add(bar);
  }

  // Frosted smoked architectural glass pane backing
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(width - 0.18, height - 0.2), glassMat);
  pane.position.set(0, height / 2, -0.02);
  g.add(pane);

  return g;
}

// ============================================================================
// Main 3D Garage Showroom Builder
// ============================================================================

export function buildGarageScene(): GarageScene {
  const { width: W, depth: D, height: H, turntableRadius: TR, turntableHeight: TH } =
    GARAGE_DIMENSIONS;
  const root = new THREE.Group();
  root.name = 'GarageShowroom3D';
  const textures: THREE.Texture[] = [];

  const floorTex = createEpoxyFloorTexture();
  const deckTex = createTurntableDeckTexture();
  const wallTex = createWallConcreteTexture();
  const signTex = createSignageTexture();
  const telemetryTex = createTelemetryBoardTexture();
  for (const t of [floorTex, deckTex, wallTex, signTex, telemetryTex]) {
    if (t) textures.push(t);
  }

  // === Architectural PBR Materials ===
  const epoxyFloorMat = new THREE.MeshStandardMaterial({
    name: 'GarageEpoxyFloor',
    color: '#505866',
    map: floorTex,
    roughness: 0.56,
    metalness: 0.08,
    envMapIntensity: 0.42,
  });

  const wallConcreteMat = new THREE.MeshStandardMaterial({
    name: 'GarageConcreteWall',
    color: '#8c96a6',
    map: wallTex,
    roughness: 0.86,
    metalness: 0.05,
    envMapIntensity: 0.45,
  });

  const darkSteelMat = new THREE.MeshStandardMaterial({
    name: 'GarageDarkSteel',
    color: '#161a22',
    roughness: 0.5,
    metalness: 0.62,
    envMapIntensity: 0.75,
  });

  const brushedSteelMat = new THREE.MeshStandardMaterial({
    name: 'GarageBrushedSteel',
    color: '#8f99a8',
    roughness: 0.36,
    metalness: 0.8,
    envMapIntensity: 0.9,
  });

  const deckMat = new THREE.MeshStandardMaterial({
    name: 'GarageTurntableDeck',
    color: '#6b7482',
    map: deckTex,
    roughness: 0.5,
    metalness: 0.22,
    envMapIntensity: 0.52,
  });

  const ceilingMat = new THREE.MeshStandardMaterial({
    name: 'GarageCeiling',
    color: '#11141a',
    roughness: 0.92,
    metalness: 0.08,
  });

  const crimsonMat = new THREE.MeshStandardMaterial({
    name: 'GarageCrimsonEquip',
    color: '#a81b1e',
    roughness: 0.38,
    metalness: 0.44,
    envMapIntensity: 0.85,
  });

  const voltEmissiveMat = new THREE.MeshStandardMaterial({
    name: 'GarageVoltAccent',
    color: '#d7ed65',
    emissive: '#d7ed65',
    emissiveIntensity: 1.05,
    roughness: 0.35,
    metalness: 0.05,
  });

  const studioLightBarMat = new THREE.MeshStandardMaterial({
    name: 'GarageStudioSoftbox',
    color: '#f2f6ff',
    emissive: '#e8f0ff',
    emissiveIntensity: 1.25,
    roughness: 0.25,
    metalness: 0.02,
  });

  const warmWallWashMat = new THREE.MeshStandardMaterial({
    name: 'GarageWarmAccent',
    color: '#ffd6a4',
    emissive: '#ffbe78',
    emissiveIntensity: 0.9,
    roughness: 0.35,
  });

  const bayGlassMat = new THREE.MeshStandardMaterial({
    name: 'GarageBayFrostedGlass',
    color: '#2c3648',
    emissive: '#382a42',
    emissiveIntensity: 0.42,
    roughness: 0.18,
    metalness: 0.32,
    envMapIntensity: 1.4,
    side: THREE.DoubleSide,
  });

  const tirePropMat = new THREE.MeshStandardMaterial({
    name: 'GaragePropTire',
    color: '#17181c',
    roughness: 0.88,
    metalness: 0.02,
  });

  const rimPropMat = new THREE.MeshStandardMaterial({
    name: 'GaragePropRim',
    color: '#c2c8d2',
    roughness: 0.22,
    metalness: 0.88,
    envMapIntensity: 1.5,
  });

  // === 1. Architectural Shell (Floor, 4 Walls, Ceiling, Structural Columns & Roof Trusses) ===
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), epoxyFloorMat);
  floor.name = 'GarageFloor';
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  root.add(floor);

  // Subtle Volt-lime painted safety/showroom perimeter bay stripe around the turntable zone
  const bayOutline = new THREE.Mesh(
    new THREE.RingGeometry(TR + 1.05, TR + 1.13, 64),
    new THREE.MeshBasicMaterial({
      color: '#d7ed65',
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    }),
  );
  bayOutline.rotation.x = -Math.PI / 2;
  bayOutline.position.y = 0.004;
  root.add(bayOutline);

  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(W, D), ceilingMat);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = H;
  root.add(ceiling);

  // Four enclosing architectural walls (camera always stays inside [-W/2, W/2] x [-D/2, D/2])
  const wallBack = new THREE.Mesh(new THREE.PlaneGeometry(W, H), wallConcreteMat);
  wallBack.position.set(0, H / 2, D / 2);
  wallBack.rotation.y = Math.PI;
  wallBack.receiveShadow = true;
  root.add(wallBack);

  const wallFront = new THREE.Mesh(new THREE.PlaneGeometry(W, H), wallConcreteMat);
  wallFront.position.set(0, H / 2, -D / 2);
  root.add(wallFront);

  const wallRight = new THREE.Mesh(new THREE.PlaneGeometry(D, H), wallConcreteMat);
  wallRight.position.set(W / 2, H / 2, 0);
  wallRight.rotation.y = -Math.PI / 2;
  wallRight.receiveShadow = true;
  root.add(wallRight);

  const wallLeft = new THREE.Mesh(new THREE.PlaneGeometry(D, H), wallConcreteMat);
  wallLeft.position.set(-W / 2, H / 2, 0);
  wallLeft.rotation.y = Math.PI / 2;
  wallLeft.receiveShadow = true;
  root.add(wallLeft);

  // Dark steel baseboard skirting & architectural concrete pilasters around the perimeter
  for (const zSign of [-1, 1]) {
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(W, 0.24, 0.14), darkSteelMat);
    skirt.position.set(0, 0.12, zSign * (D / 2 - 0.07));
    root.add(skirt);
  }
  for (const xSign of [-1, 1]) {
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.24, D), darkSteelMat);
    skirt.position.set(xSign * (W / 2 - 0.07), 0.12, 0);
    root.add(skirt);
  }

  // Structural steel columns along left/right walls + overhead roof I-beams
  const columnZs = [-10, -3.5, 3.5, 10];
  for (const cz of columnZs) {
    for (const xSign of [-1, 1]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.55, H, 0.55), darkSteelMat);
      col.position.set(xSign * (W / 2 - 0.28), H / 2, cz);
      root.add(col);

      // Subtle vertical architectural light strip on inner face of columns
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 3.6, 0.06), warmWallWashMat);
      strip.position.set(xSign * (W / 2 - 0.57), 3.4, cz);
      root.add(strip);
    }

    // Overhead structural I-beam truss spanning the hall
    const truss = new THREE.Mesh(new THREE.BoxGeometry(W, 0.42, 0.36), darkSteelMat);
    truss.position.set(0, H - 0.22, cz);
    root.add(truss);
  }

  // Longitudinal ventilation ducts near ceiling
  for (const dx of [-6.5, 6.5]) {
    const duct = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, D - 1, 16), darkSteelMat);
    duct.rotation.x = Math.PI / 2;
    duct.position.set(dx, H - 0.72, 0);
    root.add(duct);
  }

  // === 2. Centerpiece Motorized Turntable Pedestal ===
  const turntableStatic = new THREE.Group();
  turntableStatic.name = 'TurntablePedestal';

  // Chamfered brushed-steel outer ramp ring
  const outerRing = new THREE.Mesh(
    new THREE.CylinderGeometry(TR + 0.02, TR + 0.34, TH, 72, 1, true),
    brushedSteelMat,
  );
  outerRing.position.y = TH / 2;
  turntableStatic.add(outerRing);

  // Recessed glowing Volt-lime perimeter LED halo ring around turntable lip
  const ledRing = new THREE.Mesh(new THREE.TorusGeometry(TR + 0.04, 0.022, 10, 72), voltEmissiveMat);
  ledRing.rotation.x = Math.PI / 2;
  ledRing.position.y = TH - 0.015;
  turntableStatic.add(ledRing);

  // Inner rotating platform deck (synced to player.rotation.y in renderer.ts!)
  const turntableSpinGroup = new THREE.Group();
  turntableSpinGroup.name = 'TurntableSpinDeck';
  const deckMesh = new THREE.Mesh(new THREE.CylinderGeometry(TR, TR, TH, 72), deckMat);
  deckMesh.position.y = TH / 2;
  deckMesh.receiveShadow = true;
  turntableSpinGroup.add(deckMesh);

  // Four subtle machined wheel-stop accents recessed on the rotating deck
  for (const sx of [-0.95, 0.95]) {
    for (const sz of [-1.4, 1.4]) {
      const marker = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.008, 0.06), brushedSteelMat);
      marker.position.set(sx, TH + 0.004, sz);
      turntableSpinGroup.add(marker);
    }
  }
  root.add(turntableStatic, turntableSpinGroup);

  // === 3. Suspended Automotive Studio Lightbox Grid (Directly Above Turntable) ===
  const lightRig = new THREE.Group();
  lightRig.name = 'OverheadStudioLightRig';
  // Mounted high at 6.35 m so the top HUD navigation stays crisp over dark ceiling architecture
  const rigY = 6.35;

  // Suspension steel cables from ceiling
  for (const cx of [-3.4, 3.4]) {
    for (const cz of [-4.2, 4.2]) {
      const cable = new THREE.Mesh(
        new THREE.CylinderGeometry(0.015, 0.015, H - rigY, 8),
        brushedSteelMat,
      );
      cable.position.set(cx, rigY + (H - rigY) / 2, cz);
      lightRig.add(cable);
    }
  }

  // Outer sleek matte-black aluminum light-frame perimeter baffle
  const frameW = 7.4;
  const frameD = 8.8;
  const frameBars: [number, number, number, number, number][] = [
    [0, -frameD / 2, frameW, 0.24, 0.2],
    [0, frameD / 2, frameW, 0.24, 0.2],
    [-frameW / 2, 0, 0.2, 0.24, frameD],
    [frameW / 2, 0, 0.2, 0.24, frameD],
  ];
  for (const [bx, bz, bw, bh, bd] of frameBars) {
    const housing = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), darkSteelMat);
    housing.position.set(bx, rigY, bz);
    lightRig.add(housing);
  }

  // 4 Longitudinal studio softbox LED lightbars recessed inside the overhead baffle
  for (const lx of [-2.4, -0.8, 0.8, 2.4]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.04, frameD - 0.5), studioLightBarMat);
    strip.position.set(lx, rigY - 0.06, 0);
    lightRig.add(strip);
  }
  // 2 Transverse accent strips
  for (const lz of [-3.8, 3.8]) {
    const crossStrip = new THREE.Mesh(
      new THREE.BoxGeometry(frameW - 0.5, 0.04, 0.18),
      studioLightBarMat,
    );
    crossStrip.position.set(0, rigY - 0.06, lz);
    lightRig.add(crossStrip);
  }
  root.add(lightRig);

  // === 4. Hero Back Wall (+Z = +13.9, directly behind the car in Garage 3/4 view!) ===
  // Twin tall sectional glass garage bay doors framing a central illuminated brand monolith
  for (const doorX of [-7.2, 7.2]) {
    const door = buildGlassBayDoor(darkSteelMat, bayGlassMat, 5.8, 4.6);
    door.position.set(doorX, 0, D / 2 - 0.12);
    door.rotation.y = Math.PI;
    root.add(door);
  }

  // Center architectural feature monolith + illuminated "ROASTER CUSTOMS · BAY 01" sign
  const monolith = new THREE.Mesh(new THREE.BoxGeometry(6.8, H, 0.42), darkSteelMat);
  monolith.position.set(0, H / 2, D / 2 - 0.22);
  root.add(monolith);

  // Vertical Volt-lime architectural lightblades flanking the monolith
  for (const sx of [-3.46, 3.46]) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.07, 5.6, 0.08), voltEmissiveMat);
    blade.position.set(sx, 3.2, D / 2 - 0.42);
    root.add(blade);
  }

  if (signTex) {
    const signBoard = new THREE.Mesh(
      new THREE.PlaneGeometry(5.6, 1.4),
      new THREE.MeshStandardMaterial({
        name: 'GarageSignage',
        map: signTex,
        emissive: '#ffffff',
        emissiveMap: signTex,
        emissiveIntensity: 0.78,
        roughness: 0.84,
        metalness: 0.0,
      }),
    );
    signBoard.position.set(0, 4.75, D / 2 - 0.45);
    signBoard.rotation.y = Math.PI;
    root.add(signBoard);
  }

  // Large Matte Anti-Glare Telemetry / Dyno Wall Monitor beneath the brand sign
  const monitorFrame = new THREE.Mesh(new THREE.BoxGeometry(3.6, 2.28, 0.12), darkSteelMat);
  monitorFrame.position.set(0, 2.35, D / 2 - 0.48);
  root.add(monitorFrame);
  if (telemetryTex) {
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(3.36, 2.08),
      new THREE.MeshStandardMaterial({
        name: 'GarageTelemetryScreen',
        map: telemetryTex,
        emissive: '#ffffff',
        emissiveMap: telemetryTex,
        emissiveIntensity: 0.9,
        roughness: 0.92,
        metalness: 0.0,
      }),
    );
    screen.position.set(0, 2.35, D / 2 - 0.55);
    screen.rotation.y = Math.PI;
    root.add(screen);
  }

  // === 5. Screen-Left Bay (+X side, seen between left paint HUD and central monolith) ===
  // 2-Post Hydraulic Supercar Lift in the adjacent left bay
  const lift = buildHydraulicLift(brushedSteelMat, crimsonMat, darkSteelMat);
  lift.position.set(7.2, 0, 7.6);
  lift.rotation.y = Math.PI * 0.45;
  root.add(lift);

  // Side Wall Forged Wheel Rack (+X wall)
  const rightWallRack = buildWheelDisplayRack(
    darkSteelMat,
    brushedSteelMat,
    tirePropMat,
    rimPropMat,
    voltEmissiveMat,
  );
  rightWallRack.position.set(W / 2 - 0.68, 0, -2.2);
  rightWallRack.rotation.y = -Math.PI / 2;
  root.add(rightWallRack);

  // === 6. Screen-Right Bay (-X side, prominently framed next to the hero car!) ===
  // Rolling Crimson Mechanic Tool Cabinet & Workbench angled cleanly in the right bay
  const toolStation = buildToolStation(crimsonMat, darkSteelMat, brushedSteelMat, studioLightBarMat);
  toolStation.position.set(-7.6, 0, 10.2);
  toolStation.rotation.y = Math.PI * 0.86;
  root.add(toolStation);

  // Forged Wheel & Performance Tyre Display Rack framing the right flank
  const leftRack = buildWheelDisplayRack(
    darkSteelMat,
    brushedSteelMat,
    tirePropMat,
    rimPropMat,
    voltEmissiveMat,
  );
  leftRack.position.set(-10.8, 0, 5.2);
  leftRack.rotation.y = Math.PI * 0.58;
  root.add(leftRack);

  // Stacked spare motorsport slick tyres beside the right-bay workbench
  const tyreStack = new THREE.Group();
  tyreStack.name = 'SpareTyreStack';
  for (let t = 0; t < 3; t++) {
    const tire = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.13, 12, 24), tirePropMat);
    tire.rotation.x = Math.PI / 2;
    tire.position.set(t === 2 ? 0.04 : 0, 0.13 + t * 0.255, t === 2 ? -0.03 : 0);
    tyreStack.add(tire);
    const alloy = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.18, 18), rimPropMat);
    alloy.position.set(tire.position.x, tire.position.y, tire.position.z);
    tyreStack.add(alloy);
  }
  tyreStack.position.set(-5.8, 0, 9.8);
  root.add(tyreStack);

  // Sleek dark acoustic louver accent panels along -X wall
  for (let i = 0; i < 6; i++) {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.18, 4.4, 1.35), darkSteelMat);
    panel.position.set(-W / 2 + 0.14, 2.7, -5.5 + i * 2.2);
    root.add(panel);
  }

  // Rear Entrance Glass Bay Door (-Z wall behind camera so 360° reflections are realistic)
  const entryDoor = buildGlassBayDoor(darkSteelMat, bayGlassMat, 7.6, 4.8);
  entryDoor.position.set(0, 0, -D / 2 + 0.12);
  root.add(entryDoor);

  // === 7. Dedicated Automotive Studio Lighting Rig ===
  // Controlled hemisphere fill: neutral studio ceiling bounce + deep charcoal floor grounding
  const studioHemi = new THREE.HemisphereLight('#dce6f6', '#181d26', 0.64);
  root.add(studioHemi);

  // Primary overhead studio key light (front-3/4 sculptural modeling, calibrated to avoid chrome/bloom blowout)
  const keyLight = new THREE.DirectionalLight('#fffaf4', 1.45);
  keyLight.position.set(5.2, 7.6, -5.2);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  Object.assign(keyLight.shadow.camera, {
    left: -7.5,
    right: 7.5,
    top: 7.5,
    bottom: -7.5,
    near: 0.5,
    far: 24,
  });
  keyLight.shadow.bias = -0.0004;
  keyLight.shadow.normalBias = 0.03;
  root.add(keyLight, keyLight.target);

  // Soft directional front-side fill (replaces harsh point light so the turntable & chrome paint never glare)
  const frontFill = new THREE.DirectionalLight('#d8e6ff', 0.72);
  frontFill.position.set(-5.8, 2.8, -6.5);
  root.add(frontFill);

  // Cool architectural rim separation light from rear-left to trace bodywork creases and aero edges
  const rimLight = new THREE.DirectionalLight('#b8d4ff', 0.88);
  rimLight.position.set(-6.5, 5.2, 7.8);
  root.add(rimLight);

  // Subtle high Volt ambient wash near the back monolith (gentle, glare-free)
  const accentFill = new THREE.PointLight('#d7ed65', 2.0, 12, 1.8);
  accentFill.position.set(-4.2, 6.4, D / 2 - 4.4);
  root.add(accentFill);

  const animate = (elapsed: number) => {
    const pulse = 1.05 + Math.sin(elapsed * 2.2) * 0.08;
    voltEmissiveMat.emissiveIntensity = pulse;
  };

  return {
    root,
    turntableSpinGroup,
    textures,
    animate,
  };
}
