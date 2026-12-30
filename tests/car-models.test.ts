import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  PROCEDURAL_MODELS,
  buildAeroGt,
  buildProceduralCarModel,
  buildRushOriginal,
  isProceduralModelPath,
} from '../src/game/car-models.ts';
import { articulateWheels, classifyWheels } from '../src/game/vehicle.ts';
import { CARS } from '../src/game/cars.ts';

function collectStats(root: THREE.Object3D) {
  let meshCount = 0;
  let triangleCount = 0;
  const materialNames = new Set<string>();
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    meshCount++;
    const geo = obj.geometry as THREE.BufferGeometry;
    const pos = geo.getAttribute('position');
    const nor = geo.getAttribute('normal');
    assert.ok(pos && pos.count > 0, `${obj.name} has positions`);
    assert.ok(nor && nor.count === pos.count, `${obj.name} has matching normals`);
    for (let i = 0; i < pos.count; i++) {
      assert.ok(
        Number.isFinite(pos.getX(i)) &&
          Number.isFinite(pos.getY(i)) &&
          Number.isFinite(pos.getZ(i)),
        `${obj.name} vertex ${i} is finite`,
      );
      const nx = nor.getX(i);
      const ny = nor.getY(i);
      const nz = nor.getZ(i);
      const len = Math.hypot(nx, ny, nz);
      assert.ok(Number.isFinite(len) && len > 0.5 && len < 1.5, `${obj.name} normal ${i} is unit-ish`);
    }
    triangleCount += geo.index ? geo.index.count / 3 : pos.count / 3;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) materialNames.add(mat.name);
  });
  return { meshCount, triangleCount, materialNames };
}

test('catalog wires Rush Original and Aero GT to procedural models with full customization', () => {
  const original = CARS.find((c) => c.id === 'original');
  const concept = CARS.find((c) => c.id === 'concept');
  assert.ok(original && concept);
  assert.equal(original.model, PROCEDURAL_MODELS.rushOriginal);
  assert.equal(concept.model, PROCEDURAL_MODELS.aeroGt);
  assert.equal(isProceduralModelPath(original.model), true);
  assert.equal(isProceduralModelPath(concept.model), true);
  assert.equal(isProceduralModelPath('models/roadster.glb'), false);
  assert.equal(original.rims, true);
  assert.equal(original.tintOnly, false);
  assert.equal(concept.rims, true);
  assert.equal(concept.tintOnly, false);
});

for (const [label, builder, expectedPath] of [
  ['Rush Original', buildRushOriginal, PROCEDURAL_MODELS.rushOriginal],
  ['Aero GT', buildAeroGt, PROCEDURAL_MODELS.aeroGt],
] as const) {
  test(`${label} builds manifold high-detail geometry with valid bounds, materials, thrusters, and steerable wheels`, () => {
    const model = builder();
    assert.ok(model instanceof THREE.Group);
    assert.ok(buildProceduralCarModel(expectedPath) instanceof THREE.Group);

    const { meshCount, triangleCount, materialNames } = collectStats(model);
    assert.ok(meshCount >= 25, `${label} should be a detailed multi-part assembly (got ${meshCount})`);
    assert.ok(triangleCount >= 8000, `${label} should have high-detail subdivided geometry (got ${triangleCount})`);

    // Required renderer.ts material hooks
    for (const required of [
      'CarPaint',
      'WheelFace',
      'Tire',
      'Caliper',
      'CeramicRotor',
      'Glass',
      'Carbon',
      'Headlight',
      'BrakeLight',
      'ThrusterGlow',
      'Plate',
    ]) {
      assert.ok(materialNames.has(required), `${label} missing material ${required}`);
    }

    // Realistic supercar dimensions grounded on y = 0
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model, true);
    const size = box.getSize(new THREE.Vector3());
    assert.ok(Math.abs(box.min.y) < 0.015, `${label} tyres touch y = 0 (min.y = ${box.min.y})`);
    assert.ok(size.z >= 4.2 && size.z <= 4.55, `${label} length realistic (${size.z.toFixed(2)} m)`);
    assert.ok(size.x >= 1.9 && size.x <= 2.35, `${label} width realistic (${size.x.toFixed(2)} m)`);
    assert.ok(size.y >= 1.08 && size.y <= 1.32, `${label} height realistic (${size.y.toFixed(2)} m)`);

    // Dual thruster flame mounts positioned at the rear of the car
    const m0 = model.getObjectByName('ThrusterMount0');
    const m1 = model.getObjectByName('ThrusterMount1');
    assert.ok(m0 && m1, `${label} exposes ThrusterMount0 and ThrusterMount1`);
    const p0 = m0.getWorldPosition(new THREE.Vector3());
    const p1 = m1.getWorldPosition(new THREE.Vector3());
    assert.ok(p0.z < -2.0 && p1.z < -2.0, `${label} thruster mounts sit at the rear`);
    assert.ok(Math.abs(p0.x + p1.x) < 1e-4, `${label} thruster mounts are laterally symmetric`);

    // Wheel classification & steering articulation (wrapped in renderer's PI-oriented container)
    const oriented = new THREE.Group();
    oriented.rotation.y = Math.PI;
    oriented.add(model);
    oriented.updateMatrixWorld(true);
    const rig = classifyWheels(oriented);
    assert.equal(rig.all.length, 4, `${label} has 4 classified wheels`);
    assert.ok(rig.frontLeft && rig.frontRight, `${label} has steerable frontLeft & frontRight`);
    assert.ok(rig.rearLeft && rig.rearRight, `${label} has rearLeft & rearRight`);
    for (const wheel of rig.all) {
      const r = wheel.userData.radius as number;
      assert.ok(r > 0.3 && r < 0.4, `${label} wheel radius valid (${r})`);
    }

    articulateWheels(rig, 12.5, 0.35);
    assert.ok(Math.abs(rig.frontLeft.rotation.y) > 0.15, `${label} frontLeft steers`);
    assert.ok(Math.abs(rig.frontRight.rotation.y) > 0.15, `${label} frontRight steers`);
    assert.notEqual(
      rig.frontLeft.rotation.y,
      rig.frontRight.rotation.y,
      `${label} applies Ackermann inner/outer steering difference`,
    );
    assert.equal(rig.rearLeft.rotation.y, 0, `${label} rear wheels do not steer`);
    assert.ok(Math.abs(rig.frontLeft.rotation.x) > 1, `${label} wheels roll`);
  });
}

test('Rush Original and Aero GT have distinct silhouettes and aero hardware', () => {
  const rush = buildRushOriginal();
  const aero = buildAeroGt();
  assert.ok(rush.getObjectByName('EngineBay'), 'Rush Original has visible mid-engine bay');
  assert.equal(rush.getObjectByName('SwanNeckGtWing'), undefined);
  assert.ok(aero.getObjectByName('SwanNeckGtWing'), 'Aero GT has swan-neck carbon GT wing');
  assert.ok(aero.getObjectByName('DorsalSharkFin'), 'Aero GT has dorsal carbon shark fin');
});
