import type { Unsubscribe } from '../api/types';
import type { SyncResult } from './SyncEngine';

export type SyncStatus = 'idle' | 'syncing' | 'offline' | 'error';

export interface NetworkMonitor {
  /** Called with true each time connectivity is (re)gained. */
  subscribe(listener: (online: boolean) => void): Unsubscribe;
}

export interface SyncCoordinatorOptions {
  engine: { sync(): Promise<SyncResult> };
  network: NetworkMonitor;
  remote: { subscribe(onChange: () => void): Unsubscribe };
  baseDelayMs: number;
  maxDelayMs: number;
  onStatus?: (status: SyncStatus) => void;
}

/** Decides WHEN to sync: start, local change, realtime event, network regained, backoff retry. */
export class SyncCoordinator {
  private running = false;
  private dirty = false;
  private stopped = true;
  private failures = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private unsubs: Unsubscribe[] = [];

  constructor(private readonly o: SyncCoordinatorOptions) {}

  start(): void {
    this.stopped = false;
    this.unsubs = [
      this.o.network.subscribe((online) => {
        if (online) this.requestSync();
      }),
      this.o.remote.subscribe(() => this.requestSync()),
    ];
    this.requestSync();
  }

  stop(): void {
    this.stopped = true;
    this.clearTimer();
    this.unsubs.forEach((u) => u());
    this.unsubs = [];
  }

  requestSync(): void {
    if (this.stopped) return;
    this.clearTimer();
    if (this.running) {
      this.dirty = true;
      return;
    }
    void this.run();
  }

  private async run(): Promise<void> {
    this.running = true;
    this.o.onStatus?.('syncing');
    let status: SyncStatus = 'idle';
    try {
      const result = await this.o.engine.sync();
      if (result.offline) status = 'offline';
    } catch {
      status = 'error';
    }
    this.running = false;
    if (this.stopped) return;

    if (status === 'idle') this.failures = 0;
    this.o.onStatus?.(status);

    if (status !== 'idle') {
      this.dirty = false;
      const delay = Math.min(this.o.baseDelayMs * 2 ** this.failures, this.o.maxDelayMs);
      this.failures++;
      this.timer = setTimeout(() => this.requestSync(), delay);
    } else if (this.dirty) {
      this.dirty = false;
      void this.run();
    }
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
