export type CrashKind = 'traffic' | 'barrier' | 'gantry';

export interface CrashImpact {
  kind: CrashKind;
  /** ID of the struck traffic vehicle or barricade so it can physically react. */
  entityId: number | null;
  /** Signed lateral offset: playerX - obstacleX (< 0 clips player's right front, > 0 clips left front). */
  lateralOffset: number;
  /** Relative collision speed in metres/second. */
  impactSpeed: number;
  playerX: number;
  playerY: number;
  playerVy: number;
  obstacleX: number;
  obstacleY: number;
  obstacleZ: number;
  oncoming: boolean;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type DebrisKind = 'paint' | 'carbon' | 'glass' | 'trim' | 'wheel';

export interface DebrisPiece {
  kind: DebrisKind;
  pos: Vec3;
  vel: Vec3;
  rot: Vec3;
  angVel: Vec3;
  scale: Vec3;
  active: boolean;
  bounces: number;
}

export interface SparkParticle {
  pos: Vec3;
  vel: Vec3;
  age: number;
  life: number;
  active: boolean;
}

export interface SmokePuff {
  pos: Vec3;
  vel: Vec3;
  age: number;
  life: number;
  scale: number;
  growth: number;
  opacity: number;
  rotation: number;
  spin: number;
  active: boolean;
}

export interface ObstacleCrashBody {
  entityId: number;
  offset: Vec3;
  vel: Vec3;
  rot: Vec3;
  angVel: Vec3;
  baseY: number;
  lightweight?: boolean;
}

export interface CrashSimulation {
  impact: CrashImpact;
  roadHalfWidth: number;
  realTime: number;
  simTime: number;
  hitstopRemaining: number;
  timeScale: number;
  phase: 'impact' | 'tumble' | 'settled';
  /** Player chassis rigid-body state in world coordinates. */
  pos: Vec3;
  vel: Vec3;
  rot: Vec3;
  angVel: Vec3;
  bounces: number;
  lastBounceTime: number;
  /** Progressive front-end crush intensity (0..1). */
  crumple: number;
  /** Corner sign (-1 = left, 1 = right) that took the brunt of the collision. */
  impactSide: -1 | 1;
  /** Optional wheel name detached by a violent corner hit ('WheelFrontL' | 'WheelFrontR' | null). */
  detachedWheel: 'WheelFrontL' | 'WheelFrontR' | null;
  /** Impact shockwave ring progress (0..1). */
  shockwave: number;
  /** Damped camera shake trauma (0..1). */
  shake: number;
  /** Struck NPC car or barricade rigid-body knockback. */
  obstacle: ObstacleCrashBody | null;
  debris: DebrisPiece[];
  sparks: SparkParticle[];
  smoke: SmokePuff[];
  smokeTimer: number;
  rngState: number;
  /** Number of new bounces emitted during the most recent step (for audio/spark triggers). */
  bounceEvents: number;
}

export interface CrashCameraPose {
  position: Vec3;
  lookAt: Vec3;
  fov: number;
  roll: number;
}

export interface CrashLightingState {
  hazardsOn: boolean;
  headlightIntensity: number;
  brakeIntensity: number;
  impactFlashIntensity: number;
  shockwaveOpacity: number;
  shockwaveScale: number;
}

const GRAVITY = 24;
const HITSTOP_DURATION = 0.055;
const SPARK_POOL_SIZE = 56;
const SMOKE_POOL_SIZE = 28;
const DEBRIS_COUNT = 22;

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

function nextRand(sim: { rngState: number }): number {
  let t = (sim.rngState + 0x6d2b79f5) | 0;
  sim.rngState = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function randRange(sim: { rngState: number }, low: number, high: number): number {
  return low + (high - low) * nextRand(sim);
}

function chassisClearance(rotX: number, rotZ: number): number {
  // Keep tires flush on tarmac when level, lifting proportionally as chassis pitches or rolls.
  return (
    0.01 +
    Math.abs(Math.sin(rotZ)) * 0.52 +
    Math.abs(Math.sin(rotX)) * 0.58 +
    (Math.cos(rotZ) < -0.25 ? 0.72 : 0)
  );
}

function spawnSparkBurst(
  sim: CrashSimulation,
  origin: Vec3,
  count: number,
  speedMin: number,
  speedMax: number,
  biasX = 0,
  biasZ = 0,
): void {
  let spawned = 0;
  for (let i = 0; i < sim.sparks.length && spawned < count; i++) {
    const spark = sim.sparks[i];
    if (spark.active && spark.age < spark.life * 0.65) continue;
    const angle = randRange(sim, 0, Math.PI * 2);
    const speed = randRange(sim, speedMin, speedMax);
    spark.active = true;
    spark.age = 0;
    spark.life = randRange(sim, 0.28, 0.78);
    spark.pos.x = origin.x + randRange(sim, -0.45, 0.45);
    spark.pos.y = Math.max(0.12, origin.y + randRange(sim, 0.08, 0.72));
    spark.pos.z = origin.z + randRange(sim, -0.55, 0.55);
    spark.vel.x = Math.cos(angle) * speed * 0.75 + biasX;
    spark.vel.y = randRange(sim, 3.2, 11.5);
    spark.vel.z = Math.sin(angle) * speed * 0.75 + biasZ;
    spawned++;
  }
}

function spawnSmokePuff(sim: CrashSimulation, origin: Vec3, initialBurst = false): void {
  let target: SmokePuff | null = null;
  let oldestAge = -1;
  for (const puff of sim.smoke) {
    if (!puff.active) {
      target = puff;
      break;
    }
    if (puff.age > oldestAge) {
      oldestAge = puff.age;
      target = puff;
    }
  }
  if (!target) return;
  target.active = true;
  target.age = 0;
  target.life = initialBurst ? randRange(sim, 1.4, 2.2) : randRange(sim, 1.8, 2.9);
  target.pos.x = origin.x + randRange(sim, -0.35, 0.35);
  target.pos.y = Math.max(0.35, origin.y + randRange(sim, 0.28, 0.62));
  target.pos.z = origin.z + randRange(sim, -0.45, 0.45);
  target.vel.x = randRange(sim, -1.2, 1.2) + (initialBurst ? sim.vel.x * 0.14 : 0.45);
  target.vel.y = randRange(sim, 1.8, 3.4);
  target.vel.z = randRange(sim, -0.9, 0.9) + (initialBurst ? sim.vel.z * 0.12 : 0.6);
  target.scale = initialBurst ? randRange(sim, 0.75, 1.25) : randRange(sim, 0.42, 0.72);
  target.growth = initialBurst ? randRange(sim, 1.35, 2.1) : randRange(sim, 0.95, 1.55);
  target.opacity = initialBurst ? 0.58 : 0.48;
  target.rotation = randRange(sim, 0, Math.PI * 2);
  target.spin = randRange(sim, -1.1, 1.1);
}

/** Create a deterministic, physically-driven 3D crash simulation from a collision descriptor. */
export function createCrashSimulation(
  impact: CrashImpact,
  roadHalfWidth = 9.5,
  seed = 1337,
): CrashSimulation {
  const rng = { rngState: (seed ^ Math.round(impact.impactSpeed * 97) ^ Math.round(impact.playerX * 53)) | 0 };
  const energy = clamp(impact.impactSpeed / 46, 0.68, 2.2);
  const isGantry = impact.kind === 'gantry';
  const isBarrier = impact.kind === 'barrier';
  const offset = isGantry ? clamp(impact.lateralOffset * 0.12, -0.45, 0.45) : impact.lateralOffset;
  // Lever arm scales rotational torque: dead-center hits barely yaw; corner clips deflect and skid.
  const leverArm = isGantry ? randRange(rng, 0.15, 0.4) : clamp(Math.abs(offset) / 1.15, 0, 1);

  // Determine which side took the hit: if player is to the left of obstacle (offset < 0), right corner struck.
  const impactSide: -1 | 1 = offset < -0.06 ? 1 : offset > 0.06 ? -1 : nextRand(rng) > 0.5 ? 1 : -1;
  const deflectionDir = Math.abs(offset) < 0.06 ? -impactSide : Math.sign(offset);

  // Heavy forward carry down the highway (-Z), transferring momentum realistically to struck obstacles.
  const forwardVel =
    -(isGantry ? 13 : impact.oncoming ? 10.5 : isBarrier ? 17.5 : 16.0) *
    clamp(energy * 0.88, 0.78, 1.38);
  // Lateral deflection scales with corner offset so dead-center hits stay mostly in-lane.
  const lateralVel = isGantry
    ? randRange(rng, -2.8, 2.8)
    : deflectionDir *
      (1.8 + leverArm * randRange(rng, 3.4, 5.8)) *
      clamp(energy * 0.9, 0.82, 1.35);
  // Grounded low-CG vertical jolt: visibly unloads suspension (0.3–0.9m hop) and slams back down, never moon-launching.
  const launchVy = isGantry
    ? Math.min(-1.8, impact.playerVy - 3.2)
    : (impact.oncoming ? 5.0 : isBarrier ? 3.5 : 4.05) * clamp(energy * 0.88, 0.82, 1.28);

  // Realistic bounded angular impulse: yaw proportional to lever arm, mild wide-track roll, nose-dive pitch.
  const yawMag = clamp(
    (0.18 + leverArm * randRange(rng, 1.15, 1.85) + (impact.oncoming ? leverArm * 0.45 : 0)) *
      clamp(energy * 0.88, 0.78, 1.28),
    0.15,
    2.75,
  );
  const yawSpin = impactSide * yawMag;

  const rollMag = clamp(
    (isGantry ? 0.25 : 0.14 + leverArm * randRange(rng, 0.52, 0.98)) *
      clamp(energy * 0.85, 0.78, 1.25),
    0.1,
    1.55,
  );
  const rollSpin = -deflectionDir * rollMag;

  const pitchMag = clamp(
    (isGantry ? 1.45 : randRange(rng, 0.85, 1.55)) * clamp(energy * 0.85, 0.78, 1.25),
    0.65,
    2.05,
  );
  const pitchSpin = -pitchMag;

  const detachedWheel: 'WheelFrontL' | 'WheelFrontR' | null =
    !isGantry && energy >= 0.85 && leverArm >= 0.2
      ? impactSide > 0
        ? 'WheelFrontR'
        : 'WheelFrontL'
      : null;

  const debris: DebrisPiece[] = [];
  const impactPoint: Vec3 = {
    x: impact.playerX + impactSide * 0.65,
    y: Math.max(0.45, impact.playerY + 0.55),
    z: -1.65,
  };

  for (let i = 0; i < DEBRIS_COUNT; i++) {
    const isWheel = i === 0 && detachedWheel !== null;
    const kind: DebrisKind = isWheel
      ? 'wheel'
      : i <= 6
        ? 'paint'
        : i <= 11
          ? 'carbon'
          : i <= 17
            ? 'glass'
            : 'trim';
    const spread = randRange(rng, -1, 1);
    const debrisForward = forwardVel * randRange(rng, 0.65, 1.45);
    const debrisLateral =
      lateralVel * randRange(rng, 0.4, 1.35) +
      (isWheel ? impactSide * randRange(rng, 4.5, 7.8) : spread * randRange(rng, 3.2, 10));
    const debrisUp = isWheel
      ? randRange(simOrRng(rng), 4.5, 7.6)
      : randRange(rng, 3.0, 9.8) * Math.min(1.35, energy);
    const scale: Vec3 = isWheel
      ? { x: 1, y: 1, z: 1 }
      : kind === 'paint'
        ? {
            x: randRange(rng, 0.24, 0.54),
            y: randRange(rng, 0.04, 0.09),
            z: randRange(rng, 0.26, 0.68),
          }
        : kind === 'carbon'
          ? {
              x: randRange(rng, 0.18, 0.46),
              y: randRange(rng, 0.03, 0.07),
              z: randRange(rng, 0.18, 0.48),
            }
          : kind === 'glass'
            ? {
                x: randRange(rng, 0.12, 0.28),
                y: 0.018,
                z: randRange(rng, 0.12, 0.3),
              }
            : {
                x: randRange(rng, 0.12, 0.28),
                y: randRange(rng, 0.05, 0.11),
                z: randRange(rng, 0.14, 0.34),
              };
    debris.push({
      kind,
      pos: {
        x: impactPoint.x + randRange(rng, -0.45, 0.45),
        y: Math.max(0.25, impactPoint.y + randRange(rng, -0.15, 0.45)),
        z: impactPoint.z + randRange(rng, -0.4, 0.6),
      },
      vel: { x: debrisLateral, y: debrisUp, z: debrisForward },
      rot: {
        x: randRange(rng, 0, Math.PI * 2),
        y: randRange(rng, 0, Math.PI * 2),
        z: randRange(rng, 0, Math.PI * 2),
      },
      angVel: {
        x: randRange(rng, -11, 11),
        y: randRange(rng, -11, 11),
        z: randRange(rng, -11, 11),
      },
      scale,
      active: true,
      bounces: 0,
    });
  }

  const sparks: SparkParticle[] = Array.from({ length: SPARK_POOL_SIZE }, () => ({
    pos: { x: 0, y: 0, z: 0 },
    vel: { x: 0, y: 0, z: 0 },
    age: 0,
    life: 0.5,
    active: false,
  }));

  const smoke: SmokePuff[] = Array.from({ length: SMOKE_POOL_SIZE }, () => ({
    pos: { x: 0, y: 0, z: 0 },
    vel: { x: 0, y: 0, z: 0 },
    age: 0,
    life: 2,
    scale: 0.5,
    growth: 1,
    opacity: 0.5,
    rotation: 0,
    spin: 0,
    active: false,
  }));

  // Conservation of momentum: rear-ended vehicles lunge ahead faster than the slowing player car
  // so they separate cleanly instead of ghost-clipping; oncoming vehicles carry past in +Z.
  const obstacleForwardVel = isBarrier
    ? forwardVel * randRange(rng, 1.2, 1.5)
    : impact.oncoming
      ? randRange(rng, 7.5, 14.0) * Math.min(1.25, energy)
      : forwardVel * randRange(rng, 1.24, 1.48);

  const obstacle: ObstacleCrashBody | null =
    impact.entityId !== null
      ? {
          entityId: impact.entityId,
          offset: { x: 0, y: 0, z: 0 },
          vel: {
            x: isBarrier
              ? -deflectionDir * randRange(rng, 6.5, 11.5) * Math.min(1.35, energy)
              : -deflectionDir * (2.0 + leverArm * randRange(rng, 2.4, 4.4)) * Math.min(1.3, energy),
            y: isBarrier
              ? randRange(rng, 4.5, 7.5)
              : randRange(rng, 0.5, 1.35) * Math.min(1.25, energy),
            z: obstacleForwardVel,
          },
          rot: { x: 0, y: 0, z: 0 },
          angVel: {
            x: isBarrier ? randRange(rng, -7.5, 7.5) : randRange(rng, -0.45, 0.45),
            y: isBarrier
              ? -impactSide * randRange(rng, 4.5, 8.5)
              : -impactSide * clamp(0.55 + leverArm * randRange(rng, 0.85, 1.65), 0.55, 2.35),
            z: isBarrier
              ? deflectionDir * randRange(rng, 4.5, 8.5)
              : deflectionDir * randRange(rng, 0.25, 0.85),
          },
          baseY: impact.obstacleY,
          lightweight: isBarrier,
        }
      : null;

  const sim: CrashSimulation = {
    impact,
    roadHalfWidth,
    realTime: 0,
    simTime: 0,
    hitstopRemaining: HITSTOP_DURATION,
    timeScale: 0.42,
    phase: 'impact',
    pos: { x: impact.playerX, y: Math.max(0, impact.playerY), z: 0 },
    vel: { x: lateralVel, y: launchVy, z: forwardVel },
    rot: { x: 0, y: 0, z: 0 },
    angVel: { x: pitchSpin, y: yawSpin, z: rollSpin },
    bounces: 0,
    lastBounceTime: -1,
    crumple: 0.25,
    impactSide,
    detachedWheel,
    shockwave: 0,
    shake: 1,
    obstacle,
    debris,
    sparks,
    smoke,
    smokeTimer: 0,
    rngState: rng.rngState,
    bounceEvents: 0,
  };

  // Immediate high-energy impact burst of sparks and initial smoke cloud.
  spawnSparkBurst(sim, impactPoint, 34, 6, 22, lateralVel * 0.35, forwardVel * 0.35);
  for (let i = 0; i < 6; i++) spawnSmokePuff(sim, impactPoint, true);

  return sim;
}

function simOrRng(rng: { rngState: number }) {
  return rng;
}

/** Advance crash rigid-body physics, debris, sparks, smoke, and time dilation by real frame dt. */
export function stepCrashSimulation(sim: CrashSimulation, rawDt: number): CrashSimulation {
  const realDt = clamp(Number.isFinite(rawDt) ? rawDt : 0, 0, 0.1);
  sim.bounceEvents = 0;
  sim.realTime += realDt;
  sim.shockwave = clamp(sim.realTime / 0.42, 0, 1);
  sim.crumple = clamp(0.25 + sim.realTime * 4.2, 0.25, 1);

  // Brief impact hitstop freezes the frame on crunch while letting trauma shake vibrate.
  if (sim.hitstopRemaining > 0) {
    sim.hitstopRemaining = Math.max(0, sim.hitstopRemaining - realDt);
    sim.shake = Math.max(0.85, sim.shake);
    return sim;
  }

  // Punchy bullet-time slow-mo right after impact, smoothly ramping back to real time.
  const slowBlend = clamp((sim.realTime - 0.48) / 1.05, 0, 1);
  sim.timeScale = 0.42 + 0.58 * (slowBlend * slowBlend * (3 - 2 * slowBlend));
  const dt = realDt * sim.timeScale;
  sim.simTime += dt;
  sim.shake = Math.max(0, sim.shake * Math.exp(-realDt * 3.1));

  // 1. Player vehicle 6-DOF rigid-body dynamics with grounded wide-track stability.
  const minClearance = chassisClearance(sim.rot.x, sim.rot.z);
  const grounded = sim.pos.y <= minClearance + 0.03 && sim.vel.y <= 0 && Math.abs(sim.vel.y) < 1.15;

  if (!grounded) {
    sim.vel.y -= GRAVITY * dt;
  }
  sim.pos.x += sim.vel.x * dt;
  sim.pos.y += sim.vel.y * dt;
  sim.pos.z += sim.vel.z * dt;

  sim.rot.x += sim.angVel.x * dt;
  sim.rot.y += sim.angVel.y * dt;
  sim.rot.z += sim.angVel.z * dt;

  // Physical nose/fender pitch & roll stops prevent unrealistic somersaults or endless barrel-rolling.
  if (sim.rot.x < -0.52) {
    sim.rot.x = -0.52;
    sim.angVel.x = Math.max(0, -sim.angVel.x * 0.28);
  } else if (sim.rot.x > 0.44) {
    sim.rot.x = 0.44;
    sim.angVel.x = Math.min(0, -sim.angVel.x * 0.28);
  }
  if (Math.abs(sim.rot.z) > 0.78) {
    const rollSign = Math.sign(sim.rot.z);
    sim.rot.z = rollSign * 0.78;
    sim.angVel.z = -rollSign * Math.min(0.65, Math.abs(sim.angVel.z) * 0.32);
  }

  // Asphalt impact & suspension slam response (only resolve when descending or resting).
  const floorY = chassisClearance(sim.rot.x, sim.rot.z);
  const touchingAsphalt =
    (sim.pos.y <= floorY && sim.vel.y <= 0) ||
    (grounded && sim.pos.y <= floorY + 0.06 && sim.vel.y <= 0.1);
  if (touchingAsphalt) {
    sim.pos.y = floorY;
    if (sim.vel.y < -1.15) {
      const impactIntensity = clamp(Math.abs(sim.vel.y) / 8.5, 0.22, 1);
      // Real cars deform metal and absorb ~78% of vertical velocity on asphalt slam.
      sim.vel.y = -sim.vel.y * 0.22;
      sim.vel.x *= 0.86;
      sim.vel.z *= 0.84;
      // Wide-track tire/chassis contact arrests roll & pitch and scrubs yaw spin.
      sim.angVel.x = -sim.angVel.x * 0.25;
      sim.angVel.y *= 0.78;
      sim.angVel.z = -sim.angVel.z * 0.28 + clamp(sim.vel.x * 0.04, -0.35, 0.35);
      sim.bounces++;
      sim.lastBounceTime = sim.realTime;
      sim.bounceEvents++;
      sim.shake = Math.min(1, sim.shake + impactIntensity * 0.58);
      spawnSparkBurst(
        sim,
        { x: sim.pos.x, y: 0.16, z: sim.pos.z },
        Math.round(10 + impactIntensity * 12),
        4,
        14,
        sim.vel.x * 0.35,
        sim.vel.z * 0.35,
      );
    } else {
      sim.vel.y = 0;
      // Continuous asphalt sliding friction & strong tire/metal yaw scrub.
      const groundDrag = Math.exp(-dt * 2.25);
      sim.vel.x *= groundDrag;
      sim.vel.z *= groundDrag;
      sim.angVel.y *= Math.exp(-dt * 2.65);

      // Spring-damper suspension righting torque settles nose-dive & body roll smoothly back onto all wheels.
      sim.angVel.x += (-sim.rot.x * 20 - sim.angVel.x * 8.2) * dt;
      sim.angVel.z += (-sim.rot.z * 22 - sim.angVel.z * 8.4) * dt;

      const slideSpeed = Math.hypot(sim.vel.x, sim.vel.z);
      if (slideSpeed > 3.8 && nextRand(sim) < dt * 18) {
        const cosY = Math.cos(sim.rot.y);
        const sinY = Math.sin(sim.rot.y);
        const cornerLocalX = sim.impactSide * 0.75;
        const cornerLocalZ = -1.45;
        const sparkX = sim.pos.x + cornerLocalX * cosY + cornerLocalZ * sinY;
        const sparkZ = sim.pos.z - cornerLocalX * sinY + cornerLocalZ * cosY;
        spawnSparkBurst(
          sim,
          { x: sparkX, y: 0.12, z: sparkZ },
          3,
          3,
          9,
          sim.vel.x * 0.4,
          sim.vel.z * 0.4,
        );
      }
    }
  } else {
    // Inertial aerodynamic & rotational damping while briefly airborne.
    const airDrag = Math.exp(-dt * 0.38);
    sim.vel.x *= airDrag;
    sim.vel.z *= airDrag;
    sim.angVel.x *= Math.exp(-dt * 1.15);
    sim.angVel.y *= Math.exp(-dt * 0.65);
    sim.angVel.z *= Math.exp(-dt * 1.2);
  }

  // Highway guardrail scrape & redirect: sheds energy, dampens spin, sprays steel sparks.
  const wallLimit = Math.max(2.2, sim.roadHalfWidth - 1.15);
  if (Math.abs(sim.pos.x) > wallLimit) {
    const sign = Math.sign(sim.pos.x);
    sim.pos.x = sign * wallLimit;
    if (sim.vel.x * sign > 0.6) {
      sim.vel.x = -sim.vel.x * 0.24;
      sim.vel.z *= 0.8;
      sim.angVel.y = sim.angVel.y * 0.45 - sign * 0.35;
      sim.angVel.z *= 0.55;
      sim.bounces++;
      sim.bounceEvents++;
      sim.shake = Math.min(1, sim.shake + 0.38);
      spawnSparkBurst(
        sim,
        { x: sign * (wallLimit + 0.35), y: Math.max(0.4, sim.pos.y), z: sim.pos.z },
        16,
        5,
        14,
        -sign * 3.5,
        sim.vel.z * 0.35,
      );
    }
  }

  // 2. Struck NPC traffic vehicle or barricade rigid-body knockback.
  if (sim.obstacle) {
    const ob = sim.obstacle;
    ob.vel.y -= GRAVITY * dt;
    ob.offset.x += ob.vel.x * dt;
    ob.offset.y += ob.vel.y * dt;
    ob.offset.z += ob.vel.z * dt;
    ob.rot.x += ob.angVel.x * dt;
    ob.rot.y += ob.angVel.y * dt;
    ob.rot.z += ob.angVel.z * dt;
    if (!ob.lightweight) {
      ob.rot.x = clamp(ob.rot.x, -0.35, 0.35);
      ob.rot.z = clamp(ob.rot.z, -0.45, 0.45);
    }
    if (ob.baseY + ob.offset.y < 0) {
      ob.offset.y = -ob.baseY;
      if (ob.vel.y < -1.1) {
        ob.vel.y = -ob.vel.y * (ob.lightweight ? 0.34 : 0.2);
        ob.vel.x *= 0.82;
        ob.vel.z *= 0.82;
        ob.angVel.x *= ob.lightweight ? 0.65 : 0.3;
        ob.angVel.y *= 0.78;
        ob.angVel.z *= ob.lightweight ? 0.65 : 0.3;
      } else {
        ob.vel.y = 0;
        const obDrag = Math.exp(-dt * (ob.lightweight ? 2.8 : 2.3));
        ob.vel.x *= obDrag;
        ob.vel.z *= obDrag;
        ob.angVel.y *= Math.exp(-dt * (ob.lightweight ? 3.5 : 2.8));
        if (ob.lightweight) {
          ob.angVel.x *= Math.exp(-dt * 4);
          ob.angVel.z *= Math.exp(-dt * 4);
        } else {
          // Struck passenger cars self-right onto all four tires as they skid to a stop.
          ob.angVel.x += (-ob.rot.x * 16 - ob.angVel.x * 7) * dt;
          ob.angVel.z += (-ob.rot.z * 18 - ob.angVel.z * 7.5) * dt;
        }
      }
    }
  }

  // 3. Physical 3D debris pieces (detached wheel, paint/carbon panels, shattered glass).
  for (const piece of sim.debris) {
    if (!piece.active) continue;
    piece.vel.y -= GRAVITY * dt;
    piece.pos.x += piece.vel.x * dt;
    piece.pos.y += piece.vel.y * dt;
    piece.pos.z += piece.vel.z * dt;
    piece.rot.x += piece.angVel.x * dt;
    piece.rot.y += piece.angVel.y * dt;
    piece.rot.z += piece.angVel.z * dt;
    const minY = piece.kind === 'wheel' ? 0.34 : 0.05;
    if (piece.pos.y < minY) {
      piece.pos.y = minY;
      if (piece.vel.y < -0.9) {
        const restitution = piece.kind === 'wheel' ? 0.56 : piece.kind === 'glass' ? 0.28 : 0.44;
        piece.vel.y = -piece.vel.y * restitution;
        piece.vel.x *= piece.kind === 'wheel' ? 0.9 : 0.78;
        piece.vel.z *= piece.kind === 'wheel' ? 0.92 : 0.78;
        piece.angVel.x *= 0.8;
        piece.angVel.y *= 0.8;
        piece.angVel.z *= 0.8;
        piece.bounces++;
      } else {
        piece.vel.y = 0;
        const drag = Math.exp(-dt * (piece.kind === 'wheel' ? 1.15 : 3.4));
        piece.vel.x *= drag;
        piece.vel.z *= drag;
        piece.angVel.x *= Math.exp(-dt * (piece.kind === 'wheel' ? 1.4 : 4.5));
        piece.angVel.y *= Math.exp(-dt * 4.5);
        piece.angVel.z *= Math.exp(-dt * 4.5);
      }
    }
    if (Math.abs(piece.pos.x) > sim.roadHalfWidth - 0.3) {
      piece.pos.x = Math.sign(piece.pos.x) * (sim.roadHalfWidth - 0.3);
      piece.vel.x *= -0.5;
    }
  }

  // 4. Metallic sparks (ballistic + asphalt ricochet).
  for (const spark of sim.sparks) {
    if (!spark.active) continue;
    spark.age += dt;
    if (spark.age >= spark.life) {
      spark.active = false;
      continue;
    }
    spark.vel.y -= GRAVITY * 0.9 * dt;
    spark.pos.x += spark.vel.x * dt;
    spark.pos.y += spark.vel.y * dt;
    spark.pos.z += spark.vel.z * dt;
    if (spark.pos.y < 0.05) {
      spark.pos.y = 0.05;
      spark.vel.y = Math.abs(spark.vel.y) * 0.45;
      spark.vel.x *= 0.82;
      spark.vel.z *= 0.82;
    }
  }

  // 5. Continuous rising engine smoke plumes from the damaged car hood.
  sim.smokeTimer += realDt;
  const emitInterval = sim.realTime < 1.2 ? 0.065 : 0.11;
  while (sim.smokeTimer >= emitInterval) {
    sim.smokeTimer -= emitInterval;
    // Offset slightly toward the car's crushed nose along its current yaw.
    const noseX = -Math.sin(sim.rot.y) * 1.15;
    const noseZ = -Math.cos(sim.rot.y) * 1.15;
    spawnSmokePuff(sim, {
      x: sim.pos.x + noseX,
      y: Math.max(0.35, sim.pos.y + 0.35),
      z: sim.pos.z + noseZ,
    });
  }
  for (const puff of sim.smoke) {
    if (!puff.active) continue;
    puff.age += realDt;
    if (puff.age >= puff.life) {
      puff.active = false;
      continue;
    }
    puff.pos.x += puff.vel.x * realDt;
    puff.pos.y += puff.vel.y * realDt;
    puff.pos.z += puff.vel.z * realDt;
    puff.vel.x *= Math.exp(-realDt * 0.8);
    puff.vel.z *= Math.exp(-realDt * 0.8);
    puff.scale += puff.growth * realDt;
    puff.rotation += puff.spin * realDt;
  }

  // Update high-level crash phase for camera & telemetry.
  const linearSpeed = Math.hypot(sim.vel.x, sim.vel.y, sim.vel.z);
  const angularSpeed = Math.hypot(sim.angVel.x, sim.angVel.y, sim.angVel.z);
  if (sim.realTime < 0.35) sim.phase = 'impact';
  else if (sim.realTime > 1.35 && linearSpeed < 2.2 && angularSpeed < 0.65 && sim.pos.y <= floorY + 0.15)
    sim.phase = 'settled';
  else sim.phase = 'tumble';

  return sim;
}

/** Compute cinematic orbiting crash camera tracking the skidding wreck with damped impact shake. */
export function computeCrashCameraPose(sim: CrashSimulation, aspect: number): CrashCameraPose {
  const portrait = aspect < 0.85;
  const t = sim.realTime;
  const orbitAngle = sim.impactSide * (0.3 + Math.min(1.0, t * 0.32));
  const dist = (portrait ? 10.6 : 8.0) + Math.min(2.2, t * 0.72);
  const height = (portrait ? 3.9 : 2.5) + Math.min(0.85, t * 0.24) + sim.pos.y * 0.3;

  const shakeAmp = sim.shake * sim.shake * 0.52;
  const shakeX = Math.sin(t * 73) * shakeAmp + Math.cos(t * 47) * shakeAmp * 0.45;
  const shakeY = Math.cos(t * 64) * shakeAmp * 0.85;

  const camX = sim.pos.x + Math.sin(orbitAngle) * dist + shakeX;
  const camY = Math.max(1.25, height + shakeY);
  const camZ = sim.pos.z + Math.cos(orbitAngle) * dist;

  return {
    position: { x: camX, y: camY, z: camZ },
    lookAt: {
      x: sim.pos.x + shakeX * 0.25,
      y: Math.max(0.5, sim.pos.y * 0.65 + 0.58) + shakeY * 0.2,
      z: sim.pos.z,
    },
    fov: 53 + Math.max(0, 1 - t * 2.2) * 7,
    roll: Math.sin(t * 38) * sim.shake * 0.04 + sim.impactSide * Math.min(0.045, t * 0.025),
  };
}

/** Damaged electrical lighting: urgent hazard flashers, sputtering headlights, and impact flash. */
export function computeCrashLighting(sim: CrashSimulation): CrashLightingState {
  const t = sim.realTime;
  const hazardsOn = Math.floor(t * 4.4) % 2 === 0;
  // Electrical short-circuit flicker right after impact, settling into faint sputtering glow.
  const flickerWave = Math.sin(t * 42) * Math.sin(t * 17.3);
  const headlightIntensity = t < 0.22 ? 3.2 : flickerWave > 0.25 ? 1.45 : 0.18;
  const brakeIntensity = t < 0.3 ? 6.5 : hazardsOn ? 3.6 : 0.9;
  const impactFlashIntensity =
    Math.max(0, 1 - t / 0.32) * 14 +
    (sim.lastBounceTime >= 0 ? Math.max(0, 1 - (t - sim.lastBounceTime) / 0.18) * 6 : 0);
  const shockwaveFade = Math.max(0, 1 - sim.shockwave);
  const shockwaveOpacity = shockwaveFade * shockwaveFade * 0.76;
  const shockwaveScale = 0.55 + sim.shockwave * 4.2;

  return {
    hazardsOn,
    headlightIntensity,
    brakeIntensity,
    impactFlashIntensity,
    shockwaveOpacity,
    shockwaveScale,
  };
}
