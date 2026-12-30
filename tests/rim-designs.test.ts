import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { RIM_DESIGNS, type RimDesign } from '../src/game/cars.ts';
import { buildAeroGt, buildRushOriginal } from '../src/game/car-models.ts';
import { applyRimDesignToCar, buildCustomRimMeshGroup } from '../src/game/rim-designs.ts';

test('every custom 3D rim design builds valid non-empty geometry within wheel bounds', () => {
  const designs: Exclude<RimDesign, 'stock'>[] = ['mesh', 'turbine', 'five-star', 'aerodisc'];
  const mats = {
    face: new THREE.MeshStandardMaterial({ name: 'WheelFace', color: '#d4a94a' }),
    accent: new THREE.MeshStandardMaterial({ name: 'CustomRimMachinedAccent', color: '#e0e4ec' }),
    barrel: new THREE.MeshStandardMaterial({ name: 'CustomRimBarrel', color: '#181b22' }),
    rotor: new THREE.MeshStandardMaterial({ name: 'CeramicRotor', color: '#9aa2ae' }),
  };

  for (const design of designs) {
    const group = buildCustomRimMeshGroup(
      design,
      { rimRadius: 0.27, width: 0.3, includeBrakeRotor: true },
      mats,
    );
    let triangles = 0;
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        const g = obj.geometry;
        triangles += g.index ? g.index.count / 3 : g.attributes.position.count / 3;
      }
    });
    assert.ok(triangles > 150, `${design} rim has sculpted geometry (${triangles} tris)`);

    const box = new THREE.Box3().setFromObject(group, true);
    const size = box.getSize(new THREE.Vector3());
    assert.ok(
      size.y > 0.5 && size.y < 0.6 && size.z > 0.5 && size.z < 0.6,
      `${design} rim diameter fits rimRadius=0.27 (got ${size.y.toFixed(3)}x${size.z.toFixed(3)})`,
    );
    assert.ok(size.x > 0.22 && size.x <= 0.32, `${design} rim axial width fits tyre (${size.x.toFixed(3)})`);
  }
});

test('applyRimDesignToCar swaps all 4 wheels cleanly between custom designs and stock while sharing paintable rim material', () => {
  for (const car of [buildRushOriginal(), buildAeroGt()]) {
    let primaryRimMat: THREE.MeshStandardMaterial | null = null;
    car.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
        if (obj.material.name === 'WheelFace') primaryRimMat = obj.material;
      }
    });
    assert.ok(primaryRimMat, 'car exposes paintable WheelFace material');

    for (const { id } of RIM_DESIGNS) {
      applyRimDesignToCar(car, id, primaryRimMat);
      let activeCustomWheels = 0;
      let activeStockRimFaces = 0;
      let activeTyres = 0;
      car.traverse((obj) => {
        if (obj.name === 'Tyre' && obj.visible) activeTyres++;
        if (obj.name === 'RimFace' && obj.visible) activeStockRimFaces++;
        if (obj.userData.customRimDesign === id && obj.visible) activeCustomWheels++;
      });
      assert.equal(activeTyres, 4, `${id}: all 4 tyres stay visible`);
      if (id === 'stock') {
        assert.equal(activeStockRimFaces, 4, 'stock restores original 4 rim faces');
        assert.equal(activeCustomWheels, 0, 'stock hides custom rim groups');
      } else {
        assert.equal(activeStockRimFaces, 0, `${id}: hides stock rim faces`);
        assert.equal(activeCustomWheels, 4, `${id}: mounts custom rim on all 4 wheels`);
      }
    }

    // Re-applying stock restores original meshes cleanly
    applyRimDesignToCar(car, 'stock', primaryRimMat);
    let visibleCustom = 0;
    car.traverse((obj) => {
      if (obj.userData.customRimDesign && obj.visible) visibleCustom++;
    });
    assert.equal(visibleCustom, 0);
  }
});
