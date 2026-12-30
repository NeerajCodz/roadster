import type { Object3D } from 'three';

/** Fallback tyre radius in metres for models that do not declare `userData.radius`. */
const DEFAULT_RADIUS = 0.4;

/** Maximum visual front-wheel steering lock in radians (~32 deg). */
export const MAX_FRONT_STEER_RAD = 0.56;

export interface WheelRig {
  frontLeft: Object3D | null;
  frontRight: Object3D | null;
  rearLeft: Object3D | null;
  rearRight: Object3D | null;
  all: Object3D[];
}

export interface AckermannAngles {
  left: number;
  right: number;
}

export interface SuspensionPose {
  pitch: number;
  roll: number;
  heave: number;
  heaveVelocity: number;
  droop: number;
  wingDeploy: number;
  wingTilt: number;
  wasAirborne: boolean;
}

export interface SuspensionInput {
  menu: boolean;
  braking: boolean;
  boosting: boolean;
  steer: number;
  speed: number;
  y: number;
  vy: number;
  time: number;
}

export interface VehicleLightState {
  brakeIntensity: number;
  brakeGlowOpacity: number;
  brakeLightPower: number;
  headlightIntensity: number;
  headlightBeamOpacity: number;
  leftSignal: boolean;
  rightSignal: boolean;
  thrusterGlowIntensity: number;
}

export interface VehicleLightInput {
  menu: boolean;
  braking: boolean;
  boosting: boolean;
  rocket: boolean;
  steer: number;
  night: number;
  time: number;
}

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const damp = (current: number, target: number, rate: number, dt: number) =>
  target + (current - target) * Math.exp(-rate * dt);

/**
 * Advance tyre rotation by road travel in metres. Player models are authored nose-forward (+Z) and
 * turned around to face the road (-Z), so a positive turn about the wheel's own axle rolls forward.
 */
export function spinWheels(wheels: Object3D[], travel: number): void {
  for (const wheel of wheels) wheel.rotateX(travel / (wheel.userData.radius ?? DEFAULT_RADIUS));
}

/**
 * Compute front-wheel steering yaw angles (in local model space where +Z is nose and +Y is up)
 * with realistic Ackermann geometry so the inner tyre turns slightly sharper than the outer tyre.
 *
 * `steer` is normalized world steering in [-1, 1]: negative = turn left (-X), positive = turn right (+X).
 * Because the player model is rotated by PI around Y to face -Z, a negative local Y rotation steers
 * the nose toward world +X (right) and a positive local Y rotation steers toward world -X (left).
 */
export function computeAckermannAngles(
  steer: number,
  maxAngle = MAX_FRONT_STEER_RAD,
): AckermannAngles {
  const s = clamp(steer, -1, 1);
  if (Math.abs(s) < 1e-4) return { left: 0, right: 0 };
  const base = -s * maxAngle;
  // Turning right (s > 0): right wheel is inner; turning left (s < 0): left wheel is inner.
  const inner = base * 1.12;
  const outer = base * 0.9;
  return s > 0 ? { left: outer, right: inner } : { left: inner, right: outer };
}

/** Discover articulated front/rear wheel hub nodes on a loaded player vehicle model. */
export function classifyWheels(root: Object3D): WheelRig {
  const rig: WheelRig = {
    frontLeft: null,
    frontRight: null,
    rearLeft: null,
    rearRight: null,
    all: [],
  };
  root.traverse((object) => {
    if (!/^Wheel(?:Front|Rear)[LR]$/i.test(object.name)) return;
    object.rotation.order = 'YXZ';
    if (object.userData.restY === undefined) object.userData.restY = object.position.y;
    if (object.userData.spinAngle === undefined) object.userData.spinAngle = 0;
    rig.all.push(object);
    const lower = object.name.toLowerCase();
    if (lower === 'wheelfrontl') rig.frontLeft = object;
    else if (lower === 'wheelfrontr') rig.frontRight = object;
    else if (lower === 'wheelrearl') rig.rearLeft = object;
    else if (lower === 'wheelrearr') rig.rearRight = object;
  });
  return rig;
}

/**
 * Apply rolling spin, Ackermann front-wheel steering, and airborne suspension droop with zero
 * axle wobble (YXZ Euler composition keeps kingpin yaw vertical and spin aligned to the steered hub).
 */
export function articulateWheels(
  rig: WheelRig,
  travel: number,
  steer: number,
  droop = 0,
  maxAngle = MAX_FRONT_STEER_RAD,
): void {
  const angles = computeAckermannAngles(steer, maxAngle);
  for (const wheel of rig.all) {
    const radius = Number(wheel.userData.radius) || DEFAULT_RADIUS;
    const nextSpin = ((Number(wheel.userData.spinAngle) || 0) + travel / radius) % (Math.PI * 200);
    wheel.userData.spinAngle = nextSpin;
    wheel.rotation.order = 'YXZ';
    wheel.rotation.x = nextSpin;
    if (wheel === rig.frontLeft) wheel.rotation.y = angles.left;
    else if (wheel === rig.frontRight) wheel.rotation.y = angles.right;
    else wheel.rotation.y = 0;
    const restY = Number(wheel.userData.restY ?? wheel.position.y);
    wheel.position.y = restY - droop;
  }
}

export function createSuspensionPose(): SuspensionPose {
  return {
    pitch: 0,
    roll: 0,
    heave: 0,
    heaveVelocity: 0,
    droop: 0,
    wingDeploy: 0,
    wingTilt: 0,
    wasAirborne: false,
  };
}

/**
 * Step spring-damped body suspension pose: braking nose-dive, acceleration squat, cornering body
 * roll, touchdown compression, airborne wheel droop, and active rear aero / airbrake deployment.
 */
export function stepSuspensionPose(
  prev: SuspensionPose,
  input: SuspensionInput,
  dt: number,
): SuspensionPose {
  const safeDt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
  const grounded = !input.menu && input.y <= 0.12;
  const airborne = !input.menu && input.y > 0.25;

  // Negative X rotation dips the nose (-Z) toward the asphalt; positive squats the rear.
  const targetPitch = input.menu
    ? 0
    : grounded
      ? input.braking
        ? -0.068
        : input.boosting
          ? 0.032
          : 0
      : 0;
  const targetRoll = input.menu ? 0 : grounded ? clamp(input.steer * 0.055, -0.065, 0.065) : 0;
  const targetDroop = airborne ? clamp(input.y * 0.025, 0, 0.048) : 0;
  // Keep rear deck flush during normal cruise; deploy aero spoiler only at boost speeds or under braking.
  const speedDeploy = input.menu ? 0 : clamp((input.speed - 52) / 26, 0, 0.72);
  const targetWingDeploy = input.menu
    ? 0
    : input.braking
      ? 1
      : input.boosting
        ? 0.88
        : speedDeploy;
  const targetWingTilt = !input.menu && input.braking ? 1 : 0;

  let heave = prev.heave;
  let heaveVelocity = prev.heaveVelocity;
  // Touchdown compression impulse when landing back onto tarmac.
  if (prev.wasAirborne && grounded) {
    heaveVelocity -= clamp(Math.abs(input.vy) * 0.085 + 0.45, 0.45, 1.35);
  }
  const roadMicro =
    grounded && input.speed > 5
      ? Math.sin(input.time * 28) * 0.004 + Math.sin(input.time * 47.3) * 0.0025
      : 0;
  const targetHeave = grounded && input.braking ? -0.018 + roadMicro : roadMicro;
  // Critically damped vertical suspension spring.
  const springAccel = (targetHeave - heave) * 140 - heaveVelocity * 18;
  heaveVelocity += springAccel * safeDt;
  heave = clamp(heave + heaveVelocity * safeDt, -0.095, 0.06);

  return {
    pitch: damp(prev.pitch, targetPitch, input.braking ? 11 : 7.5, safeDt),
    roll: damp(prev.roll, targetRoll, 10, safeDt),
    heave,
    heaveVelocity,
    droop: damp(prev.droop, targetDroop, airborne ? 9 : 18, safeDt),
    wingDeploy: damp(prev.wingDeploy, targetWingDeploy, 8, safeDt),
    wingTilt: damp(prev.wingTilt, targetWingTilt, 14, safeDt),
    wasAirborne: airborne,
  };
}

/** Compute dynamic player vehicle lamp intensities, turn signals, and road-bounce glow. */
export function computeVehicleLightState(input: VehicleLightInput): VehicleLightState {
  const night = clamp(input.night, 0, 1);
  const blink = Math.floor(input.time * 5.2) % 2 === 0;
  const braking = !input.menu && input.braking;
  const turningLeft = !input.menu && input.steer < -0.12;
  const turningRight = !input.menu && input.steer > 0.12;

  return {
    brakeIntensity: braking ? 8.5 : input.menu ? 1.8 : 0.75 + night * 0.9,
    brakeGlowOpacity: braking ? 0.92 : input.menu ? 0.12 : 0.06 + night * 0.12,
    brakeLightPower: braking ? 6.8 : 0.25 + night * 0.35,
    headlightIntensity: 1.8 + night * 2.4 + (input.boosting && !input.menu ? 0.5 : 0),
    headlightBeamOpacity: input.menu ? 0.12 : 0.16 + night * 0.36,
    leftSignal: turningLeft && blink,
    rightSignal: turningRight && blink,
    thrusterGlowIntensity: input.rocket ? 4.5 : input.boosting && !input.menu ? 2.6 : 0.2,
  };
}
