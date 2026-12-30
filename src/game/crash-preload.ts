export type CrashPreloadStatus = 'idle' | 'loading' | 'ready';

export interface CrashPreloadTask {
  id: string;
  label: string;
  weight: number;
  run: () => Promise<void> | void;
}

export interface CrashPreloadSnapshot {
  status: CrashPreloadStatus;
  /** Normalized progress in [0, 1]. */
  progress: number;
  completedTasks: number;
  totalTasks: number;
  stageLabel: string;
  ready: boolean;
  failedTasks: string[];
}

export type CrashPreloadListener = (snapshot: CrashPreloadSnapshot) => void;

export interface CrashPreloadOptions {
  /** Yield between tasks while preloading in the background so startup/driving stay smooth. */
  backgroundYield?: () => Promise<void>;
  /** Shorter yield used once a crash is detected and remaining tasks must finish ASAP. */
  priorityYield?: () => Promise<void>;
}

const defaultBackgroundYield = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 24);
  });

const defaultPriorityYield = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });

/**
 * Coordinates staged, non-blocking preloading of crash animation assets (GPU textures,
 * shaders, offscreen sprite warm-up, and crash audio clips) so everything is resident
 * in memory before impact—and smoothly prioritizes remaining stages if impact happens early.
 */
export class CrashAssetPreloader {
  private readonly tasks: CrashPreloadTask[];
  private readonly totalWeight: number;
  private readonly backgroundYield: () => Promise<void>;
  private readonly priorityYield: () => Promise<void>;
  private readonly listeners = new Set<CrashPreloadListener>();

  private status: CrashPreloadStatus = 'idle';
  private completedWeight = 0;
  private completedTasks = 0;
  private stageLabel = 'STANDBY';
  private failedTasks: string[] = [];
  private prioritized = false;
  private inflight: Promise<CrashPreloadSnapshot> | null = null;

  constructor(tasks: CrashPreloadTask[], options: CrashPreloadOptions = {}) {
    this.tasks = tasks.map((task) => ({
      ...task,
      weight: Math.max(1, task.weight),
    }));
    this.totalWeight = this.tasks.reduce((sum, task) => sum + task.weight, 0);
    this.backgroundYield = options.backgroundYield ?? defaultBackgroundYield;
    this.priorityYield = options.priorityYield ?? defaultPriorityYield;
    if (this.tasks.length === 0) {
      this.status = 'ready';
      this.stageLabel = 'READY';
    }
  }

  snapshot(): CrashPreloadSnapshot {
    const progress =
      this.status === 'ready' || this.totalWeight === 0
        ? 1
        : Math.max(0, Math.min(1, this.completedWeight / this.totalWeight));
    return {
      status: this.status,
      progress,
      completedTasks: this.completedTasks,
      totalTasks: this.tasks.length,
      stageLabel: this.stageLabel,
      ready: this.status === 'ready',
      failedTasks: [...this.failedTasks],
    };
  }

  subscribe(listener: CrashPreloadListener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Switch any remaining preload steps from idle background pacing to urgent impact pacing. */
  prioritize(): void {
    this.prioritized = true;
  }

  /** Begin preloading all crash assets into memory (idempotent across concurrent callers). */
  preload(): Promise<CrashPreloadSnapshot> {
    if (this.status === 'ready') return Promise.resolve(this.snapshot());
    if (this.inflight) return this.inflight;

    this.status = 'loading';
    this.stageLabel = this.tasks[0]?.label ?? 'PREPARING';
    this.emit();

    this.inflight = this.execute();
    return this.inflight;
  }

  private async execute(): Promise<CrashPreloadSnapshot> {
    for (let i = 0; i < this.tasks.length; i++) {
      const task = this.tasks[i];
      this.stageLabel = task.label;
      this.emit();

      // Yield before running heavy GPU/network work so the browser can paint the UI/spinner first.
      await (this.prioritized ? this.priorityYield() : this.backgroundYield());

      try {
        await task.run();
      } catch {
        // Non-fatal: an optional clip or probe failure must never trap the player in a loading state.
        this.failedTasks.push(task.id);
      }

      this.completedWeight += task.weight;
      this.completedTasks = i + 1;
      this.emit();
    }

    this.status = 'ready';
    this.stageLabel = 'READY';
    this.inflight = null;
    this.emit();
    return this.snapshot();
  }

  private emit(): void {
    const snap = this.snapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }
}
