import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, Object3D, Vector3 } from 'three';
import {
  articulateWheels,
  classifyWheels,
  computeAckermannAngles,
  computeVehicleLightState,
  createSuspensionPose,
  spinWheels,
  stepSuspensionPose,
} from '../src/game/vehicle.ts';

test('a steered front wheel spins without moving its local axle', () => {
  const wheel = new Object3D();
  wheel.rotation.y = -Math.PI / 6;
  const before = new Vector3(1, 0, 0).applyQuaternion(wheel.quaternion);
  const originalRotation = wheel.quaternion.clone();
  spinWheels([wheel], Math.PI * 0.2);
  const after = new Vector3(1, 0, 0).applyQuaternion(wheel.quaternion);
  assert.ok(before.distanceTo(after) < 1e-10, 'axle must not wobble as the tyre spins');
  assert.ok(originalRotation.angleTo(wheel.quaternion) > 1, 'tyre must actually rotate');
});

test('wheels roll forward on a player model turned to face the road', () => {
  // GameRenderer turns nose-forward (+Z) models around so they drive toward -Z.
  const model = new Object3D();
  model.rotation.y = Math.PI;
  const wheel = new Object3D();
  wheel.userData.radius = 0.35;
  model.add(wheel);
  spinWheels([wheel], 0.1);
  model.updateMatrixWorld(true);
  const top = wheel.localToWorld(new Vector3(0, 0.35, 0));
  assert.ok(top.z < -0.05, 'the top of the tyre moves toward the direction of travel');
  assert.ok(Math.abs(top.z + 0.35 * Math.sin(0.1 / 0.35)) < 1e-9, 'uses the declared radius');
});

test('front tyres turn into the lane-change direction with Ackermann geometry and zero axle wobble', () => {
  const model = new Group();
  model.rotation.y = Math.PI;
  for (const [name, x, z] of [
    ['WheelFrontL', 0.8, 1.35],
    ['WheelFrontR', -0.8, 1.35],
    ['WheelRearL', 0.8, -1.35],
    ['WheelRearR', -0.8, -1.35],
  ] as const) {
    const hub = new Object3D();
    hub.name = name;
    hub.position.set(x, 0.34, z);
    hub.userData.radius = 0.34;
    model.add(hub);
  }
  const rig = classifyWheels(model);
  assert.equal(rig.all.length, 4);

  // Turning right (+1 in world +X): both front wheel ground headings (worldAxle x UP) must point toward +X.
  const worldHeading = (wheel: Object3D) => {
    const axle = new Vector3(1, 0, 0).applyQuaternion(
      wheel.getWorldQuaternion(new Object3D().quaternion),
    );
    return axle.cross(new Vector3(0, 1, 0));
  };
  articulateWheels(rig, 1.2, 1, 0);
  model.updateMatrixWorld(true);
  const rightAngles = computeAckermannAngles(1);
  assert.ok(
    Math.abs(rightAngles.right) > Math.abs(rightAngles.left),
    'inner right wheel turns sharper on a right turn',
  );
  const frontLeftForward = worldHeading(rig.frontLeft!);
  const frontRightForward = worldHeading(rig.frontRight!);
  assert.ok(frontLeftForward.x > 0.25, 'front-left tyre turns right toward +X');
  assert.ok(frontRightForward.x > 0.25, 'front-right tyre turns right toward +X');
  assert.equal(rig.rearLeft!.rotation.y, 0, 'rear-left wheel stays straight');
  assert.equal(rig.rearRight!.rotation.y, 0, 'rear-right wheel stays straight');

  // Spinning further while steered keeps the kingpin vertical (axle stays level in Y).
  articulateWheels(rig, 3.7, 1, 0);
  const axle = new Vector3(1, 0, 0).applyEuler(rig.frontLeft!.rotation);
  assert.ok(Math.abs(axle.y) < 1e-10, 'YXZ articulation keeps the wheel axle level');

  // Turning left (-1 in world -X): front tyres point toward world -X.
  articulateWheels(rig, 0.4, -1, 0);
  model.updateMatrixWorld(true);
  const leftTurnForward = worldHeading(rig.frontLeft!);
  assert.ok(leftTurnForward.x < -0.25, 'front-left tyre turns left toward -X');
});

test('suspension dives on braking, squats on boost, and deploys the active airbrake', () => {
  let brakePose = createSuspensionPose();
  let boostPose = createSuspensionPose();
  for (let i = 0; i < 40; i++) {
    brakePose = stepSuspensionPose(
      brakePose,
      {
        menu: false,
        braking: true,
        boosting: false,
        steer: 0.8,
        speed: 48,
        y: 0,
        vy: 0,
        time: i * (1 / 60),
      },
      1 / 60,
    );
    boostPose = stepSuspensionPose(
      boostPose,
      {
        menu: false,
        braking: false,
        boosting: true,
        steer: 0,
        speed: 62,
        y: 0,
        vy: 0,
        time: i * (1 / 60),
      },
      1 / 60,
    );
  }
  assert.ok(brakePose.pitch < -0.03, 'braking pitches the nose down');
  assert.ok(brakePose.wingDeploy > 0.8 && brakePose.wingTilt > 0.8, 'braking deploys the airbrake');
  assert.ok(brakePose.roll > 0.02, 'turning rolls the body on its springs');
  assert.ok(boostPose.pitch > 0.015, 'boosting squats the rear');
  assert.ok(boostPose.wingTilt < 0.05, 'boosting keeps the wing flat rather than airbraking');
});

test('vehicle lighting flares brake lamps when braking and blinks turn signals matching steering', () => {
  const cruise = computeVehicleLightState({
    menu: false,
    braking: false,
    boosting: false,
    rocket: false,
    steer: 0,
    night: 0,
    time: 0.05,
  });
  const braking = computeVehicleLightState({
    menu: false,
    braking: true,
    boosting: false,
    rocket: false,
    steer: -0.7,
    night: 0,
    time: 0.05,
  });
  assert.ok(braking.brakeIntensity > cruise.brakeIntensity * 5, 'brake lamps flare brightly');
  assert.ok(braking.brakeGlowOpacity > 0.7, 'rear crimson glow intensifies when braking');
  assert.equal(braking.leftSignal, true, 'left turn signal blinks on left steer');
  assert.equal(braking.rightSignal, false);
  const nightCruise = computeVehicleLightState({
    menu: false,
    braking: false,
    boosting: false,
    rocket: false,
    steer: 0,
    night: 0.8,
    time: 0.05,
  });
  assert.ok(
    nightCruise.headlightBeamOpacity > cruise.headlightBeamOpacity * 2,
    'headlight beams strengthen at night',
  );
});
