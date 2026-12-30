import test from 'node:test';
import assert from 'node:assert/strict';
import { CrashAssetPreloader, type CrashPreloadSnapshot } from '../src/game/crash-preload.ts';

const instantYield = () => Promise.resolve();

test('CrashAssetPreloader runs all stages in order, reports monotonic progress, and resolves ready', async () => {
  const ran: string[] = [];
  const snapshots: CrashPreloadSnapshot[] = [];

  const preloader = new CrashAssetPreloader(
    [
      { id: 'textures', label: 'TEXTURES', weight: 25, run: () => void ran.push('textures') },
      { id: 'audio', label: 'AUDIO', weight: 25, run: () => void ran.push('audio') },
      { id: 'shaders', label: 'SHADERS', weight: 50, run: () => void ran.push('shaders') },
    ],
    { backgroundYield: instantYield, priorityYield: instantYield },
  );

  assert.equal(preloader.snapshot().status, 'idle');
  assert.equal(preloader.snapshot().ready, false);
  assert.equal(preloader.snapshot().progress, 0);

  const unsubscribe = preloader.subscribe((snap) => snapshots.push(snap));

  // Concurrent preload() calls share the same run and never duplicate work.
  const [first, second] = await Promise.all([preloader.preload(), preloader.preload()]);
  unsubscribe();

  assert.deepEqual(ran, ['textures', 'audio', 'shaders']);
  assert.equal(first.status, 'ready');
  assert.equal(first.ready, true);
  assert.equal(first.progress, 1);
  assert.equal(second.completedTasks, 3);
  assert.equal(first.failedTasks.length, 0);

  for (let i = 1; i < snapshots.length; i++) {
    assert.ok(
      snapshots[i].progress >= snapshots[i - 1].progress,
      'preload progress must be monotonically non-decreasing',
    );
  }
  assert.equal(snapshots[snapshots.length - 1].stageLabel, 'READY');
});

test('CrashAssetPreloader switches to priorityYield when prioritize() is called mid-flight', async () => {
  let backgroundYields = 0;
  let priorityYields = 0;

  let releaseFirstTask!: () => void;
  const firstTaskGate = new Promise<void>((resolve) => {
    releaseFirstTask = resolve;
  });

  const preloader = new CrashAssetPreloader(
    [
      { id: 'step1', label: 'STEP 1', weight: 1, run: () => firstTaskGate },
      { id: 'step2', label: 'STEP 2', weight: 1, run: () => {} },
      { id: 'step3', label: 'STEP 3', weight: 1, run: () => {} },
    ],
    {
      backgroundYield: async () => {
        backgroundYields++;
      },
      priorityYield: async () => {
        priorityYields++;
      },
    },
  );

  const runPromise = preloader.preload();
  await Promise.resolve();
  await Promise.resolve();

  // Crash detected mid-preload: prioritize remaining tasks immediately.
  preloader.prioritize();
  releaseFirstTask();

  const final = await runPromise;
  assert.equal(final.ready, true);
  assert.equal(backgroundYields, 1, 'only initial background step used backgroundYield');
  assert.equal(priorityYields, 2, 'subsequent stages switched to priorityYield');
});

test('CrashAssetPreloader tolerates an individual asset failure and still finishes ready', async () => {
  const ran: string[] = [];
  const preloader = new CrashAssetPreloader(
    [
      {
        id: 'voice',
        label: 'VOICE',
        weight: 1,
        run: async () => {
          throw new Error('network offline');
        },
      },
      { id: 'gpu', label: 'GPU', weight: 1, run: () => void ran.push('gpu') },
    ],
    { backgroundYield: instantYield, priorityYield: instantYield },
  );

  const final = await preloader.preload();
  assert.equal(final.ready, true);
  assert.deepEqual(ran, ['gpu']);
  assert.deepEqual(final.failedTasks, ['voice']);
});
