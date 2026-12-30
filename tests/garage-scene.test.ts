import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  GARAGE_DIMENSIONS,
  buildGarageScene,
  computeGarageCameraPose,
} from '../src/game/garage-scene.ts';

test('buildGarageScene constructs a complete enclosed 3D architectural showroom with turntable and props', () => {
  const garage = buildGarageScene();
  assert.ok(garage.root instanceof THREE.Group);
  assert.ok(garage.turntableSpinGroup instanceof THREE.Group);

  let meshes = 0;
  let lights = 0;
  garage.root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) meshes++;
    if (obj instanceof THREE.Light) lights++;
  });
  assert.ok(meshes >= 80, `garage should have rich multi-part architectural geometry (got ${meshes})`);
  assert.ok(lights >= 4, `garage should include dedicated studio lighting rig (got ${lights})`);

  for (const name of [
    'GarageFloor',
    'TurntablePedestal',
    'TurntableSpinDeck',
    'OverheadStudioLightRig',
    'HydraulicCarLift',
    'MechanicToolStation',
    'WheelDisplayRack',
  ]) {
    assert.ok(garage.root.getObjectByName(name), `missing expected garage component: ${name}`);
  }

  // Verify turntable deck sits cleanly on the floor and matches GARAGE_DIMENSIONS.turntableHeight
  garage.root.updateMatrixWorld(true);
  const deckBox = new THREE.Box3().setFromObject(garage.turntableSpinGroup, true);
  assert.ok(Math.abs(deckBox.min.y) < 0.01, `turntable rests flush on floor (min.y=${deckBox.min.y})`);
  assert.ok(
    Math.abs(deckBox.max.y - GARAGE_DIMENSIONS.turntableHeight) < 0.02,
    `turntable deck top matches GARAGE_DIMENSIONS.turntableHeight (${deckBox.max.y})`,
  );

  // Animate pulse does not throw or produce invalid values
  garage.animate(0);
  garage.animate(1.7);
});

test('computeGarageCameraPose keeps camera strictly inside garage bounds across all viewport aspects', () => {
  const aspects = [2.35, 16 / 9, 4 / 3, 1.0, 0.72, 9 / 16];
  const maxRadiusX = GARAGE_DIMENSIONS.width / 2 - 1.2;
  const maxRadiusZ = GARAGE_DIMENSIONS.depth / 2 - 1.2;
  const maxHeight = GARAGE_DIMENSIONS.height - 1.2;

  for (const aspect of aspects) {
    for (const wheels of [false, true]) {
      for (const drawerOpen of [false, true]) {
        const pose = computeGarageCameraPose(aspect, wheels, drawerOpen);
        const radius = Math.hypot(pose.position.x, pose.position.z);
        assert.ok(
          radius < Math.min(maxRadiusX, maxRadiusZ),
          `aspect=${aspect} wheels=${wheels} drawer=${drawerOpen} radius=${radius.toFixed(2)} must stay inside garage walls`,
        );
        assert.ok(
          pose.position.y > 0.6 && pose.position.y < maxHeight,
          `aspect=${aspect} wheels=${wheels} drawer=${drawerOpen} y=${pose.position.y.toFixed(2)} must stay under ceiling`,
        );
        assert.ok(pose.fov >= 44 && pose.fov <= 60);
      }
    }
  }
});
