import type { GameState } from './simulation';
import * as THREE from 'three';

interface Position {
  x: number;
  y: number;
  z: number;
}

/** Keep presentation movement separate from the camera's cinematic smoothing. */
export function updatePlayerPosition(
  position: Position,
  state: Pick<GameState, 'status' | 'x' | 'y'>,
  dt: number,
): void {
  if (state.status !== 'menu') {
    position.x = state.x;
    position.y = state.y;
    position.z = 0;
    return;
  }
  const blend = 1 - Math.exp(-dt * 14);
  position.x += -position.x * blend;
  position.y += -position.y * blend;
  position.z += -position.z * blend;
}

export interface TrafficLights {
  brakes: THREE.MeshStandardMaterial[];
  left: THREE.Group;
  right: THREE.Group;
  brakeFlare: THREE.Group;
  geometry: THREE.BoxGeometry;
  material: THREE.MeshStandardMaterial;
  extraGeometries: THREE.BufferGeometry[];
  extraMaterials: THREE.Material[];
}

let sharedSoftRadial: THREE.DataTexture | null = null;
function softRadialTexture(): THREE.DataTexture {
  if (sharedSoftRadial) return sharedSoftRadial;
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5) / size - 0.5;
      const dy = (y + 0.5) / size - 0.5;
      const r = Math.min(1, Math.hypot(dx, dy) * 2);
      const a = Math.pow(1 - r, 2.1);
      const idx = (y * size + x) * 4;
      data[idx] = 255;
      data[idx + 1] = 255;
      data[idx + 2] = 255;
      data[idx + 3] = Math.round(a * 255);
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.needsUpdate = true;
  sharedSoftRadial = tex;
  return tex;
}

/** Each pooled vehicle owns its changing light materials; asset geometry remains shared. */
export function createTrafficLights(vehicle: THREE.Group): TrafficLights {
  const copies = new Map<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>();
  vehicle.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const independentBrake = (original: THREE.Material): THREE.Material => {
      if (
        !(original instanceof THREE.MeshStandardMaterial) ||
        !/^(brake|brakelight)$/i.test(original.name)
      )
        return original;
      let copy = copies.get(original);
      if (!copy) {
        copy = original.clone();
        copy.emissive.set('#ff2212');
        copies.set(original, copy);
      }
      return copy;
    };
    object.material = Array.isArray(object.material)
      ? object.material.map(independentBrake)
      : independentBrake(object.material);
  });

  vehicle.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(vehicle, true);
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const scale = vehicle.getWorldScale(new THREE.Vector3());
  const geometry = new THREE.BoxGeometry(0.22, 0.12, 0.08);
  const material = new THREE.MeshStandardMaterial({
    color: '#ffb526',
    emissive: '#ff970b',
    emissiveIntensity: 3.4,
    roughness: 0.35,
  });
  const left = new THREE.Group();
  const right = new THREE.Group();
  for (const [direction, group] of [
    [-1, left],
    [1, right],
  ] as const) {
    for (const z of [bounds.min.z - 0.05, bounds.max.z + 0.05]) {
      const lamp = new THREE.Mesh(geometry, material);
      lamp.position.copy(
        vehicle.worldToLocal(
          new THREE.Vector3(
            center.x + direction * Math.max(0.25, size.x / 2 - 0.16),
            bounds.min.y + Math.min(1.6, size.y * 0.56),
            z,
          ),
        ),
      );
      lamp.scale.set(1 / scale.x, 1 / scale.y, 1 / scale.z);
      group.add(lamp);
    }
    group.visible = false;
    vehicle.add(group);
  }

  const extraGeometries: THREE.BufferGeometry[] = [];
  const extraMaterials: THREE.Material[] = [];

  // Rear crimson brake flare halo + road-bounce glow shown when the NPC brakes.
  const brakeFlare = new THREE.Group();
  const glowTex = softRadialTexture();
  const flareGeo = new THREE.PlaneGeometry(size.x * 1.15, size.y * 0.52);
  const flareMat = new THREE.MeshBasicMaterial({
    color: '#ff2816',
    map: glowTex,
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const flareMesh = new THREE.Mesh(flareGeo, flareMat);
  flareMesh.position.copy(
    vehicle.worldToLocal(
      new THREE.Vector3(center.x, bounds.min.y + Math.min(1.15, size.y * 0.45), bounds.max.z + 0.08),
    ),
  );
  flareMesh.scale.set(1 / scale.x, 1 / scale.y, 1 / scale.z);
  brakeFlare.add(flareMesh);

  const groundGlowGeo = new THREE.PlaneGeometry(size.x * 1.5, Math.min(3.2, size.z * 0.6));
  const groundGlowMat = new THREE.MeshBasicMaterial({
    color: '#ff1f12',
    map: glowTex,
    transparent: true,
    opacity: 0.45,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const groundGlow = new THREE.Mesh(groundGlowGeo, groundGlowMat);
  groundGlow.rotation.x = -Math.PI / 2;
  groundGlow.position.copy(
    vehicle.worldToLocal(new THREE.Vector3(center.x, bounds.min.y + 0.025, bounds.max.z + 0.9)),
  );
  groundGlow.scale.set(1 / scale.x, 1 / scale.z, 1);
  brakeFlare.add(groundGlow);
  brakeFlare.visible = false;
  vehicle.add(brakeFlare);

  // Grounded contact shadow beneath every traffic vehicle.
  const shadowGeo = new THREE.PlaneGeometry(size.x * 1.28, size.z * 1.12);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: '#050607',
    map: glowTex,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
  });
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.copy(
    vehicle.worldToLocal(new THREE.Vector3(center.x, bounds.min.y + 0.018, center.z)),
  );
  shadow.scale.set(1 / scale.x, 1 / scale.z, 1);
  vehicle.add(shadow);

  extraGeometries.push(flareGeo, groundGlowGeo, shadowGeo);
  extraMaterials.push(flareMat, groundGlowMat, shadowMat);

  return {
    brakes: [...copies.values()],
    left,
    right,
    brakeFlare,
    geometry,
    material,
    extraGeometries,
    extraMaterials,
  };
}

export function updateTrafficLights(
  lights: TrafficLights,
  traffic: { signal?: -1 | 0 | 1; braking?: boolean },
  time: number,
): void {
  const blink = time % 0.8 < 0.4;
  lights.left.visible = traffic.signal === -1 && blink;
  lights.right.visible = traffic.signal === 1 && blink;
  lights.brakeFlare.visible = Boolean(traffic.braking);
  for (const material of lights.brakes) material.emissiveIntensity = traffic.braking ? 5.5 : 0.45;
}

/** Release instance-only resources without disposing the shared vehicle geometry. */
export function disposeTrafficLights(lights: TrafficLights): void {
  for (const material of lights.brakes) material.dispose();
  for (const geometry of lights.extraGeometries) geometry.dispose();
  for (const material of lights.extraMaterials) material.dispose();
  lights.geometry.dispose();
  lights.material.dispose();
}

/** Release clone-owned instance buffers while preserving the prototype's shared assets. */
export function disposeInstanceBuffers(root: THREE.Object3D): void {
  root.traverse((object) => {
    if (object instanceof THREE.InstancedMesh) object.dispose();
  });
}
