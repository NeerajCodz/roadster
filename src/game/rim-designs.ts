/**
 * Procedural 3D forged motorsport rim designs ("Y-MESH", "TURBINE", "5-STAR", "TURBOFAN")
 * and universal runtime rim-swapper compatible with both GLB and procedural player vehicles.
 *
 * Wheel local space contract (matches Roadster GLB & procedural supercars):
 * - +X is the outboard face of the wheel; right-side wheel holders are already rotated PI about Y.
 * - Wheel hub center is at (0, 0, 0).
 */
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { lathe, latheWithCorners } from './car-subd';
import type { RimDesign } from './cars';

export interface RimSpec {
  rimRadius: number;
  width: number;
  includeBrakeRotor: boolean;
}

export interface RimMaterials {
  face: THREE.MeshStandardMaterial;
  accent: THREE.MeshStandardMaterial;
  barrel: THREE.MeshStandardMaterial;
  rotor: THREE.MeshStandardMaterial;
}

function revolveX(
  profile: [number, number][],
  segments: number,
  corners: number[] = [],
): THREE.BufferGeometry {
  const geo = corners.length
    ? latheWithCorners(profile, segments, corners)
    : lathe(profile, segments);
  geo.rotateZ(-Math.PI / 2);
  return geo;
}

function flatGeo(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g;
}

function weldGeos(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normalized = list.map((g) => {
    const c = g.index ? g.toNonIndexed() : g.clone();
    c.deleteAttribute('uv');
    if (!c.getAttribute('normal')) c.computeVertexNormals();
    return mergeVertices(c, 1e-4);
  });
  return mergeGeometries(normalized)!;
}

function buildBarrelAndLip(spec: RimSpec): {
  barrel: THREE.BufferGeometry;
  lip: THREE.BufferGeometry;
} {
  const r = spec.rimRadius;
  const h = spec.width / 2;
  const barrel = revolveX(
    [
      [r - 0.012, -h + 0.022],
      [r + 0.004, -h + 0.018],
      [r + 0.005, h - 0.02],
      [r - 0.012, h - 0.022],
      [r - 0.024, h - 0.044],
      [r - 0.024, -h + 0.036],
      [r - 0.012, -h + 0.022],
    ],
    56,
    [0, 1, 2, 3],
  );
  const lip = revolveX(
    [
      [r + 0.006, h - 0.02],
      [r + 0.002, h - 0.009],
      [r - 0.01, h - 0.009],
      [r - 0.022, h - 0.026],
      [r - 0.026, h - 0.048],
      [r - 0.02, h - 0.048],
      [r - 0.008, h - 0.02],
    ],
    56,
    [0, 1, 2],
  );
  return { barrel, lip };
}

function buildFallbackBrakeRotor(spec: RimSpec): THREE.BufferGeometry {
  const rOuter = spec.rimRadius - 0.04;
  const rInner = 0.088;
  const xCenter = -0.022;
  const disc = revolveX(
    [
      [rInner, xCenter - 0.016],
      [rOuter, xCenter - 0.016],
      [rOuter, xCenter + 0.012],
      [rInner, xCenter + 0.012],
      [rInner, xCenter - 0.016],
    ],
    40,
    [0, 1, 2, 3],
  );
  const hat = revolveX(
    [
      [0.056, xCenter - 0.012],
      [rInner + 0.006, xCenter - 0.012],
      [rInner + 0.004, xCenter + 0.03],
      [0.056, xCenter + 0.03],
    ],
    28,
    [1, 2],
  );
  return weldGeos([disc, hat]);
}

function addAngledSpokeBar(
  rStart: number,
  rEnd: number,
  xStart: number,
  xEnd: number,
  wStart: number,
  wEnd: number,
  thickness: number,
  angleStart: number,
  angleEnd: number,
): THREE.BufferGeometry {
  const p0 = new THREE.Vector3(
    xStart,
    Math.sin(angleStart) * rStart,
    Math.cos(angleStart) * rStart,
  );
  const p1 = new THREE.Vector3(xEnd, Math.sin(angleEnd) * rEnd, Math.cos(angleEnd) * rEnd);
  const dir = p1.clone().sub(p0);
  const len = dir.length();
  const mid = p0.clone().addScaledVector(dir, 0.5);
  const avgW = (wStart + wEnd) * 0.5;

  const box = new THREE.BoxGeometry(thickness, len, avgW);
  // Taper outer end slightly for forged sculptural feel
  const pos = box.getAttribute('position');
  const scaleTop = wEnd / Math.max(0.004, avgW);
  const scaleBot = wStart / Math.max(0.004, avgW);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const z = pos.getZ(i);
    pos.setZ(i, z * (y > 0 ? scaleTop : scaleBot));
  }
  pos.needsUpdate = true;

  const up = new THREE.Vector3(0, 1, 0);
  const quat = new THREE.Quaternion().setFromUnitVectors(up, dir.clone().normalize());
  const mat4 = new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(1, 1, 1));
  box.applyMatrix4(mat4);
  return flatGeo(box);
}

/** 1. Y-MESH FORGED: BBS FI-R / GT3 style 5 split-Y (10 outer arms) concave forged mesh. */
function buildYMeshParts(spec: RimSpec): {
  face: THREE.BufferGeometry;
  accent: THREE.BufferGeometry;
  barrel: THREE.BufferGeometry;
} {
  const r = spec.rimRadius;
  const h = spec.width / 2;
  const xOuter = h - 0.028;
  const xHub = h - 0.072;
  const { barrel, lip } = buildBarrelAndLip(spec);

  const faceParts: THREE.BufferGeometry[] = [lip];
  const accentParts: THREE.BufferGeometry[] = [];

  // Recessed machined center hub bowl
  const bowl = revolveX(
    [
      [0.028, xHub + 0.008],
      [0.068, xHub + 0.012],
      [0.084, xHub + 0.024],
      [0.084, xHub - 0.006],
      [0.028, xHub - 0.006],
    ],
    36,
    [1, 2],
  );
  faceParts.push(bowl);

  for (let i = 0; i < 5; i++) {
    const baseAngle = (i * Math.PI * 2) / 5;
    // Short muscular Y-stem from hub bowl to split knee
    faceParts.push(
      addAngledSpokeBar(0.066, r * 0.45, xHub + 0.012, xHub + 0.026, 0.028, 0.026, 0.02, baseAngle, baseAngle),
    );
    // Split twin Y-arms curving to the outer barrel lip
    for (const side of [-1, 1]) {
      const a0 = baseAngle + side * 0.035;
      const a1 = baseAngle + side * 0.255;
      faceParts.push(
        addAngledSpokeBar(
          r * 0.42,
          r - 0.018,
          xHub + 0.026,
          xOuter - 0.004,
          0.019,
          0.015,
          0.017,
          a0,
          a1,
        ),
      );
    }
    // Cross-bridge tie bar near outer barrel for authentic motorsport mesh rigidity
    const bridgeA0 = baseAngle + 0.255;
    const bridgeA1 = baseAngle + (Math.PI * 2) / 5 - 0.255;
    faceParts.push(
      addAngledSpokeBar(
        r - 0.024,
        r - 0.024,
        xOuter - 0.006,
        xOuter - 0.006,
        0.014,
        0.014,
        0.012,
        bridgeA0,
        bridgeA1,
      ),
    );

    // Titanium lug bolt in recessed hub pocket
    const boltA = baseAngle + Math.PI / 5;
    const bolt = new THREE.CylinderGeometry(0.0075, 0.0075, 0.024, 6);
    bolt.rotateZ(Math.PI / 2);
    bolt.translate(xHub + 0.014, Math.sin(boltA) * 0.052, Math.cos(boltA) * 0.052);
    accentParts.push(flatGeo(bolt));
  }

  // Polished center cap ring
  const capRing = new THREE.TorusGeometry(0.032, 0.0045, 8, 28);
  capRing.rotateY(Math.PI / 2);
  capRing.translate(xHub + 0.014, 0, 0);
  accentParts.push(flatGeo(capRing));

  return {
    face: weldGeos(faceParts),
    accent: weldGeos(accentParts),
    barrel,
  };
}

/** 2. AERO TURBINE: Directional 8-blade swept forged impeller spokes + sculpted aero cone hub. */
function buildTurbineParts(spec: RimSpec): {
  face: THREE.BufferGeometry;
  accent: THREE.BufferGeometry;
  barrel: THREE.BufferGeometry;
} {
  const r = spec.rimRadius;
  const h = spec.width / 2;
  const xOuter = h - 0.024;
  const xHub = h - 0.058;
  const { barrel, lip } = buildBarrelAndLip(spec);

  const faceParts: THREE.BufferGeometry[] = [lip];
  const accentParts: THREE.BufferGeometry[] = [];

  // Aero center cone
  const cone = revolveX(
    [
      [0.012, xHub + 0.028],
      [0.064, xHub + 0.018],
      [0.088, xHub + 0.004],
      [0.088, xHub - 0.01],
    ],
    36,
    [1, 2],
  );
  faceParts.push(cone);

  // 8 directional swept & twisted turbine blades
  const blades = 8;
  for (let i = 0; i < blades; i++) {
    const a0 = (i * Math.PI * 2) / blades;
    const aMid = a0 + 0.16;
    const aEnd = a0 + 0.44;
    // Inner blade root
    faceParts.push(
      addAngledSpokeBar(0.068, r * 0.56, xHub + 0.01, xHub + 0.028, 0.034, 0.042, 0.016, a0, aMid),
    );
    // Swept outer vane leading edge
    faceParts.push(
      addAngledSpokeBar(
        r * 0.54,
        r - 0.016,
        xHub + 0.028,
        xOuter - 0.002,
        0.042,
        0.024,
        0.014,
        aMid,
        aEnd,
      ),
    );
    // Machined metallic leading-edge highlight fin
    accentParts.push(
      addAngledSpokeBar(
        0.082,
        r - 0.022,
        xHub + 0.018,
        xOuter + 0.003,
        0.007,
        0.006,
        0.007,
        a0 + 0.04,
        aEnd - 0.05,
      ),
    );
  }

  // Center brushed turbine spinner cap
  const spinner = new THREE.CylinderGeometry(0.024, 0.032, 0.018, 24);
  spinner.rotateZ(Math.PI / 2);
  spinner.translate(xHub + 0.024, 0, 0);
  accentParts.push(flatGeo(spinner));

  return {
    face: weldGeos(faceParts),
    accent: weldGeos(accentParts),
    barrel,
  };
}

/** 3. 5-STAR DEEP DISH: Aggressive sculpted deep-concave 5-spoke star with polished mirror lip. */
function buildFiveStarParts(spec: RimSpec): {
  face: THREE.BufferGeometry;
  accent: THREE.BufferGeometry;
  barrel: THREE.BufferGeometry;
} {
  const r = spec.rimRadius;
  const h = spec.width / 2;
  const xOuter = h - 0.036; // deeper inset face to show off the wide deep-dish barrel lip!
  const xHub = h - 0.084;
  const { barrel, lip } = buildBarrelAndLip(spec);

  const faceParts: THREE.BufferGeometry[] = [];
  const accentParts: THREE.BufferGeometry[] = [lip]; // Deep polished mirror dish lip!

  // Inner stepped dish ring accent
  const stepRing = new THREE.TorusGeometry(r - 0.024, 0.006, 10, 48);
  stepRing.rotateY(Math.PI / 2);
  stepRing.translate(xOuter + 0.006, 0, 0);
  accentParts.push(flatGeo(stepRing));

  // Deep hub center
  const hub = revolveX(
    [
      [0.024, xHub + 0.012],
      [0.072, xHub + 0.016],
      [0.082, xHub + 0.002],
      [0.024, xHub - 0.008],
    ],
    32,
    [1, 2],
  );
  faceParts.push(hub);

  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI * 2) / 5;
    // Bold wide muscular 5-star spoke with dramatic concave depth
    faceParts.push(
      addAngledSpokeBar(0.068, r - 0.02, xHub + 0.012, xOuter, 0.048, 0.034, 0.024, a, a),
    );
    // Sculpted raised twin chamfers flanking each spoke
    for (const side of [-1, 1]) {
      accentParts.push(
        addAngledSpokeBar(
          0.078,
          r - 0.024,
          xHub + 0.02,
          xOuter + 0.008,
          0.008,
          0.006,
          0.008,
          a + side * 0.12,
          a + side * 0.055,
        ),
      );
    }
    // 5 gleaming lug nuts between the spokes
    const boltA = a + Math.PI / 5;
    const bolt = new THREE.CylinderGeometry(0.0085, 0.0085, 0.026, 6);
    bolt.rotateZ(Math.PI / 2);
    bolt.translate(xHub + 0.018, Math.sin(boltA) * 0.05, Math.cos(boltA) * 0.05);
    accentParts.push(flatGeo(bolt));
  }

  return {
    face: weldGeos(faceParts),
    accent: weldGeos(accentParts),
    barrel,
  };
}

/** 4. TURBOFAN AERODISC: Group C / Porsche 935 style full aerodisc with 24 perimeter cooling fins & center-lock nut. */
function buildAerodiscParts(spec: RimSpec): {
  face: THREE.BufferGeometry;
  accent: THREE.BufferGeometry;
  barrel: THREE.BufferGeometry;
} {
  const r = spec.rimRadius;
  const h = spec.width / 2;
  const xFace = h - 0.022;
  const { barrel, lip } = buildBarrelAndLip(spec);

  const faceParts: THREE.BufferGeometry[] = [];
  const accentParts: THREE.BufferGeometry[] = [lip];

  // Smooth sculpted concave aero disc face (painted with chosen Rim Colour!)
  const disc = revolveX(
    [
      [0.056, xFace - 0.024],
      [0.088, xFace - 0.012],
      [r * 0.68, xFace - 0.002],
      [r * 0.78, xFace + 0.003],
      [r * 0.78, xFace - 0.012],
      [0.056, xFace - 0.028],
    ],
    56,
    [1, 3],
  );
  faceParts.push(disc);

  // Recessed dark fan extraction ring + 24 radial perimeter turbofan fins!
  const fanBack = revolveX(
    [
      [r * 0.75, xFace - 0.018],
      [r - 0.018, xFace - 0.018],
      [r - 0.018, xFace - 0.026],
      [r * 0.75, xFace - 0.026],
    ],
    48,
  );
  const barrelWithBack = weldGeos([barrel, fanBack]);

  const finCount = 24;
  for (let i = 0; i < finCount; i++) {
    const a = (i * Math.PI * 2) / finCount;
    faceParts.push(
      addAngledSpokeBar(
        r * 0.76,
        r - 0.016,
        xFace - 0.004,
        xFace - 0.002,
        0.011,
        0.013,
        0.018,
        a,
        a + 0.075,
      ),
    );
  }

  // Concentric machined aero accent ring around mid-disc
  const midRing = new THREE.TorusGeometry(r * 0.75, 0.0055, 8, 56);
  midRing.rotateY(Math.PI / 2);
  midRing.translate(xFace + 0.003, 0, 0);
  accentParts.push(flatGeo(midRing));

  // Center-lock motorsport hex nut + locking flange
  const flange = new THREE.CylinderGeometry(0.054, 0.06, 0.016, 24);
  flange.rotateZ(Math.PI / 2);
  flange.translate(xFace - 0.016, 0, 0);
  accentParts.push(flatGeo(flange));

  const hexNut = new THREE.CylinderGeometry(0.036, 0.04, 0.024, 6);
  hexNut.rotateZ(Math.PI / 2);
  hexNut.translate(xFace - 0.006, 0, 0);
  accentParts.push(flatGeo(hexNut));

  return {
    face: weldGeos(faceParts),
    accent: weldGeos(accentParts),
    barrel: barrelWithBack,
  };
}

/** Build a custom 3D rim group matching a wheel's exact dimensions. */
export function buildCustomRimMeshGroup(
  design: Exclude<RimDesign, 'stock'>,
  spec: RimSpec,
  mats: RimMaterials,
): THREE.Group {
  const group = new THREE.Group();
  group.name = `CustomRim_${design}`;
  group.userData.customRimDesign = design;

  const built =
    design === 'mesh'
      ? buildYMeshParts(spec)
      : design === 'turbine'
        ? buildTurbineParts(spec)
        : design === 'five-star'
          ? buildFiveStarParts(spec)
          : buildAerodiscParts(spec);

  const faceMesh = new THREE.Mesh(built.face, mats.face);
  faceMesh.name = 'CustomRimFace';
  const accentMesh = new THREE.Mesh(built.accent, mats.accent);
  accentMesh.name = 'CustomRimAccent';
  const barrelMesh = new THREE.Mesh(built.barrel, mats.barrel);
  barrelMesh.name = 'CustomRimBarrel';
  group.add(faceMesh, accentMesh, barrelMesh);

  if (spec.includeBrakeRotor) {
    const rotorMesh = new THREE.Mesh(buildFallbackBrakeRotor(spec), mats.rotor);
    rotorMesh.name = 'CustomBrakeRotor';
    group.add(rotorMesh);
  }

  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  return group;
}

function createCustomRimMaterials(sourceRimMat: THREE.MeshStandardMaterial | null): RimMaterials {
  // Reuse the car's existing paintable WheelFace material when available so rim color changes
  // automatically paint both stock and custom 3D rim faces seamlessly!
  const face =
    sourceRimMat ??
    new THREE.MeshStandardMaterial({
      name: 'WheelFace',
      color: '#c4c8cc',
      metalness: 0.88,
      roughness: 0.22,
    });

  const accent = new THREE.MeshStandardMaterial({
    name: 'CustomRimMachinedAccent',
    color: '#d8dde5',
    metalness: 0.94,
    roughness: 0.16,
  });

  const barrel = new THREE.MeshStandardMaterial({
    name: 'CustomRimBarrel',
    color: '#181b22',
    metalness: 0.65,
    roughness: 0.44,
  });

  const rotor = new THREE.MeshStandardMaterial({
    name: 'CeramicRotor',
    color: '#9aa2ae',
    metalness: 0.84,
    roughness: 0.34,
  });

  return { face, accent, barrel, rotor };
}

function isTyreMesh(obj: THREE.Object3D): obj is THREE.Mesh {
  if (!(obj instanceof THREE.Mesh)) return false;
  if (/^Tyre(?:[_\d]*)?$/i.test(obj.name)) return true;
  const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
  return Boolean(mat && /^Tire$/i.test(mat.name));
}

function isBrakeRotorMesh(obj: THREE.Object3D): boolean {
  return obj instanceof THREE.Mesh && /^BrakeRotor(?:[_\d]*)?$/i.test(obj.name);
}

/**
 * Measure a wheel node's exact tyre geometry to derive millimeter-accurate custom rim dimensions.
 */
function measureWheelRimSpec(holder: THREE.Object3D): RimSpec {
  let width = 0.28;
  let outerRadius = 0.36;
  let hasStandaloneRotor = false;

  for (const child of holder.children) {
    if (isBrakeRotorMesh(child)) hasStandaloneRotor = true;
    if (isTyreMesh(child)) {
      child.geometry.computeBoundingBox();
      const bb = child.geometry.boundingBox;
      if (bb) {
        width = Math.max(0.2, bb.max.x - bb.min.x);
        outerRadius = Math.max(0.28, (bb.max.y - bb.min.y) / 2);
      }
    }
  }

  // Bead seat fits cleanly inside the tyre inner sidewall lip across all 3 vehicles
  const rimRadius = outerRadius * 0.725;
  return {
    rimRadius,
    width,
    includeBrakeRotor: !hasStandaloneRotor,
  };
}

/**
 * Swaps the 3D rim design across all 4 wheels of any loaded player car (GLB or procedural),
 * caching generated custom rim meshes per wheel so switching designs is instantaneous and leak-free.
 */
export function applyRimDesignToCar(
  carRoot: THREE.Object3D,
  design: RimDesign,
  primaryRimMaterial: THREE.MeshStandardMaterial | null,
): void {
  const wheelNodes: THREE.Object3D[] = [];
  carRoot.traverse((obj) => {
    if (/^Wheel(?:Front|Rear)[LR]$/i.test(obj.name)) wheelNodes.push(obj);
  });
  if (wheelNodes.length === 0) return;

  // Reuse one shared material set per car model so changing rim color updates every wheel together
  let mats = carRoot.userData.customRimMats as RimMaterials | undefined;
  if (!mats) {
    mats = createCustomRimMaterials(primaryRimMaterial);
    carRoot.userData.customRimMats = mats;
  }

  for (const wheel of wheelNodes) {
    const holder =
      wheel.children.find((c) => /Parts$/i.test(c.name)) ??
      (wheel.children.length === 1 && wheel.children[0] instanceof THREE.Group
        ? wheel.children[0]
        : wheel);

    // One-time tag of stock rim meshes (everything inside wheel holder except Tyre & BrakeRotor)
    if (!holder.userData.stockRimTagged) {
      const stockMeshes: THREE.Object3D[] = [];
      for (const child of holder.children) {
        if (child.userData.customRimDesign) continue;
        if (isTyreMesh(child) || isBrakeRotorMesh(child)) continue;
        stockMeshes.push(child);
      }
      holder.userData.stockRimMeshes = stockMeshes;
      holder.userData.rimSpec = measureWheelRimSpec(holder);
      holder.userData.customRimCache = new Map<string, THREE.Group>();
      holder.userData.stockRimTagged = true;
    }

    const stockMeshes = holder.userData.stockRimMeshes as THREE.Object3D[];
    const cache = holder.userData.customRimCache as Map<string, THREE.Group>;
    const spec = holder.userData.rimSpec as RimSpec;

    const useStock = design === 'stock';
    for (const m of stockMeshes) m.visible = useStock;
    for (const [key, grp] of cache) grp.visible = !useStock && key === design;

    if (!useStock && !cache.has(design)) {
      const customGroup = buildCustomRimMeshGroup(design, spec, mats);
      holder.add(customGroup);
      cache.set(design, customGroup);
    }
  }
}
