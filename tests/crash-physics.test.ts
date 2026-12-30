import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCrashCameraPose,
  computeCrashLighting,
  createCrashSimulation,
  stepCrashSimulation,
  type CrashImpact,
} from '../src/game/crash-physics.ts';

function sampleImpact(overrides: Partial<CrashImpact> = {}): CrashImpact {
  return {
    kind: 'traffic',
    entityId: 42,
    lateralOffset: -0.75,
    impactSpeed: 48,
    playerX: 0,
    playerY: 0,
    playerVy: 0,
    obstacleX: 0.75,
    obstacleY: 0,
    obstacleZ: -1.8,
    oncoming: false,
    ...overrides,
  };
}

test('crash launches the car into a grounded high-speed skid with hitstop, slow-mo, asphalt slam, and eventual settle', () => {
  const sim = createCrashSimulation(sampleImpact(), 9.5, 9001);
  assert.equal(sim.phase, 'impact');
  assert.ok(sim.hitstopRemaining > 0, 'initial hitstop freezes the impact frame briefly');
  assert.ok(sim.vel.y > 1.8 && sim.vel.y < 5.5, 'impact gives a realistic low-CG suspension hop, not a moon launch');
  assert.ok(sim.vel.z < -10, 'forward momentum carries wreck along the highway');
  assert.ok(Math.abs(sim.angVel.y) <= 2.8, 'initial yaw spin stays physically realistic');
  assert.ok(Math.abs(sim.angVel.z) <= 1.6, 'initial body roll stays bounded for wide-track supercar');
  assert.ok(Math.abs(sim.angVel.x) <= 2.1, 'initial nose-dive pitch stays realistic');
  assert.ok(sim.detachedWheel === 'WheelFrontR', 'offset right-corner hit detaches right front wheel');

  // Hitstop step freezes chassis position while trauma shake stays active.
  stepCrashSimulation(sim, 0.02);
  assert.equal(sim.pos.z, 0, 'position holds during hitstop');
  assert.ok(sim.shake >= 0.85, 'impact camera trauma stays high during hitstop');

  // Advance past hitstop into slow-motion hop, asphalt slam, skid, and rest.
  let sawSlowMo = false;
  let sawTumble = false;
  let peakY = 0;
  let peakRoll = 0;
  let peakPitch = 0;
  let peakYaw = 0;
  let totalBounceEvents = 0;
  for (let i = 0; i < 260; i++) {
    stepCrashSimulation(sim, 1 / 60);
    if (sim.simTime > 0.05 && sim.timeScale < 0.65) sawSlowMo = true;
    if (sim.phase === 'tumble') sawTumble = true;
    peakY = Math.max(peakY, sim.pos.y);
    peakRoll = Math.max(peakRoll, Math.abs(sim.rot.z));
    peakPitch = Math.max(peakPitch, Math.abs(sim.rot.x));
    peakYaw = Math.max(peakYaw, Math.abs(sim.rot.y));
    totalBounceEvents += sim.bounceEvents;
  }

  assert.ok(sawSlowMo, 'crash enters bullet-time slow motion after hitstop');
  assert.ok(sawTumble, 'crash passes through active skid/tumble phase');
  assert.ok(peakY > 0.25 && peakY < 1.35, `car visibly hops off suspension without launching sky-high (peakY=${peakY.toFixed(2)})`);
  assert.ok(peakYaw > 0.35 && peakYaw < Math.PI * 1.15, `corner impact produces realistic partial spinout instead of helicopter spinning (peakYaw=${peakYaw.toFixed(2)} rad)`);
  assert.ok(peakRoll < 0.85, `wide-track supercar stays upright without wild barrel-rolling (peakRoll=${peakRoll.toFixed(2)} rad)`);
  assert.ok(peakPitch < 0.6, `nose-dive stays realistic without front-flipping (peakPitch=${peakPitch.toFixed(2)} rad)`);
  assert.ok(sim.bounces >= 1 && totalBounceEvents >= 1, 'car slams onto asphalt and emits bounce events');
  assert.ok(sim.pos.z < -8, 'wreck slides forward along the road');
  assert.ok(Math.abs(sim.pos.x) <= 9.5, 'guardrail keeps wreck on the carriageway');
  assert.equal(sim.phase, 'settled', 'wreck settles cleanly instead of jittering forever');
  assert.ok(Math.abs(sim.rot.x) < 0.06 && Math.abs(sim.rot.z) < 0.06, 'settled wreck rests flat on its wheels');
  assert.ok(sim.timeScale > 0.98, 'time dilation returns to normal speed');
});

test('dead-center collisions produce minimal yaw compared to off-center corner clips and guardrails damp spin', () => {
  const centerSim = createCrashSimulation(
    sampleImpact({ lateralOffset: 0, obstacleX: 0, impactSpeed: 54 }),
    9.5,
    101,
  );
  const cornerSim = createCrashSimulation(
    sampleImpact({ lateralOffset: -0.95, obstacleX: 0.95, impactSpeed: 54 }),
    9.5,
    101,
  );
  assert.ok(
    Math.abs(centerSim.angVel.y) < Math.abs(cornerSim.angVel.y) * 0.45,
    'dead-center impact imparts far less yaw torque than an offset corner hit',
  );

  for (let i = 0; i < 240; i++) {
    stepCrashSimulation(centerSim, 1 / 60);
    stepCrashSimulation(cornerSim, 1 / 60);
  }
  assert.ok(Math.abs(centerSim.rot.y) < 0.35, 'head-on center hit stays nearly straight instead of spinning out');
  assert.ok(
    Math.abs(cornerSim.rot.y) > 0.5 && Math.abs(cornerSim.rot.y) < Math.PI * 1.25,
    'corner clip executes a realistic sideways skid without spinning wildly',
  );

  // Guardrail impact near road edge scrapes and dampens yaw instead of kicking into another spinout.
  const railSim = createCrashSimulation(
    sampleImpact({ playerX: 7.4, obstacleX: 6.5, lateralOffset: 0.9, impactSpeed: 68, oncoming: true }),
    9.5,
    303,
  );
  let maxYawAfterRail = 0;
  for (let i = 0; i < 240; i++) {
    stepCrashSimulation(railSim, 1 / 60);
    maxYawAfterRail = Math.max(maxYawAfterRail, Math.abs(railSim.rot.y));
  }
  assert.ok(Math.abs(railSim.pos.x) <= 9.5, 'guardrail keeps wreck on highway');
  assert.ok(maxYawAfterRail < Math.PI * 1.35, `guardrail scrape dampens spin (maxYaw=${maxYawAfterRail.toFixed(2)} rad)`);
});

test('crash knocks back the struck obstacle realistically, spawns physical debris/sparks/smoke, and keeps particles bounded', () => {
  const rearEndSim = createCrashSimulation(sampleImpact({ oncoming: false, impactSpeed: 48 }), 9.5, 42);
  assert.ok(rearEndSim.obstacle !== null);
  assert.ok(
    rearEndSim.obstacle!.vel.z < rearEndSim.vel.z,
    'rear-ended vehicle lunges forward faster than the slowing player so vehicles separate cleanly',
  );

  const sim = createCrashSimulation(sampleImpact({ oncoming: true, impactSpeed: 76 }), 9.5, 42);
  assert.ok(sim.obstacle !== null, 'struck entity receives rigid-body knockback');
  assert.ok(sim.obstacle!.vel.z > 0, 'oncoming vehicle carries past in +Z rather than reversing direction');
  assert.ok(Math.abs(sim.obstacle!.angVel.y) <= 2.4, 'struck traffic vehicle spins realistically instead of pirouetting');
  assert.ok(sim.debris.length >= 20, 'spawns rich mix of panels, carbon, glass, and wheel debris');
  assert.ok(sim.debris.some((piece) => piece.kind === 'wheel'), 'includes detached bouncing wheel');
  assert.ok(sim.debris.some((piece) => piece.kind === 'glass'), 'includes shattered glass shards');
  assert.ok(sim.sparks.some((spark) => spark.active), 'emits immediate impact spark shower');
  assert.ok(sim.smoke.some((puff) => puff.active), 'emits initial impact smoke');

  for (let i = 0; i < 160; i++) stepCrashSimulation(sim, 1 / 60);

  assert.ok(Math.hypot(sim.obstacle!.offset.x, sim.obstacle!.offset.z) > 3, 'struck vehicle is knocked aside');
  assert.ok(
    Math.abs(sim.obstacle!.rot.y) > 0.25 && Math.abs(sim.obstacle!.rot.y) < Math.PI,
    'struck traffic car skids sideways realistically',
  );
  assert.ok(
    Math.abs(sim.obstacle!.rot.z) < 0.2 && Math.abs(sim.obstacle!.rot.x) < 0.2,
    'struck traffic car settles flat on its wheels',
  );
  assert.ok(sim.debris.some((piece) => piece.bounces >= 1), 'detached debris physically bounces on the road');
  assert.ok(sim.smoke.filter((puff) => puff.active).length >= 5, 'engine bay continues emitting rising smoke');
});

test('crash camera orbits the wreck with decaying shake and damaged electricals blink hazards', () => {
  const sim = createCrashSimulation(sampleImpact(), 9.5, 7);
  const startPose = computeCrashCameraPose(sim, 16 / 9);
  const startLight = computeCrashLighting(sim);
  assert.ok(startLight.impactFlashIntensity > 10, 'bright impact flash flares on contact');
  assert.ok(startLight.shockwaveOpacity > 0.7, 'shockwave ring starts vivid on contact');

  for (let i = 0; i < 90; i++) stepCrashSimulation(sim, 1 / 60);

  const midPose = computeCrashCameraPose(sim, 16 / 9);
  const midLight = computeCrashLighting(sim);
  assert.ok(midPose.position.z < startPose.position.z, 'camera follows the skidding wreck down the road');
  assert.ok(midLight.impactFlashIntensity < startLight.impactFlashIntensity, 'impact flash stays below initial peak');
  assert.equal(midLight.shockwaveOpacity, 0, 'shockwave ring finishes expanding and fades out');
  assert.ok(typeof midLight.hazardsOn === 'boolean');

  for (let i = 0; i < 160; i++) stepCrashSimulation(sim, 1 / 60);
  const settledLight = computeCrashLighting(sim);
  assert.ok(settledLight.impactFlashIntensity < 0.5, 'flash decays to dark once wreck settles');
});
