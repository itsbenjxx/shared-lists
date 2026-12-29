import type { SyncResult } from './SyncEngine';
import { SyncCoordinator, type NetworkMonitor, type SyncStatus } from './SyncCoordinator';

const ok: SyncResult = { pushed: 0, failed: 0, offline: false };
const offline: SyncResult = { pushed: 0, failed: 0, offline: true };

function setup(results: (SyncResult | Error)[] = []) {
  const queue = [...results];
  const engine = {
    sync: jest.fn(async () => {
      const next = queue.shift() ?? ok;
      if (next instanceof Error) throw next;
      return next;
    }),
  };
  let netCb: ((online: boolean) => void) | null = null;
  const network: NetworkMonitor = {
    subscribe: (cb) => {
      netCb = cb;
      return () => {
        netCb = null;
      };
    },
  };
  let remoteCb: (() => void) | null = null;
  const remote = {
    subscribe: (cb: () => void) => {
      remoteCb = cb;
      return () => {
        remoteCb = null;
      };
    },
  };
  const statuses: SyncStatus[] = [];
  const coordinator = new SyncCoordinator({
    engine,
    network,
    remote,
    baseDelayMs: 1000,
    maxDelayMs: 4000,
    onStatus: (s) => statuses.push(s),
  });
  return {
    engine,
    coordinator,
    statuses,
    emitNet: (online: boolean) => netCb?.(online),
    emitRemote: () => remoteCb?.(),
    hasNet: () => netCb !== null,
    hasRemote: () => remoteCb !== null,
  };
}

const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

describe('SyncCoordinator', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('syncs immediately on start and reports idle', async () => {
    const t = setup();
    t.coordinator.start();
    await flush();
    expect(t.engine.sync).toHaveBeenCalledTimes(1);
    expect(t.statuses).toEqual(['syncing', 'idle']);
  });

  it('runs one follow-up when requested during a run', async () => {
    const t = setup();
    t.coordinator.start();
    t.coordinator.requestSync();
    t.coordinator.requestSync();
    await flush();
    expect(t.engine.sync).toHaveBeenCalledTimes(2);
  });

  it('retries with exponential backoff while offline, capped at maxDelay', async () => {
    const t = setup([offline, offline, offline, offline, ok]);
    t.coordinator.start();
    await flush();
    expect(t.statuses.at(-1)).toBe('offline');
    expect(t.engine.sync).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(999);
    expect(t.engine.sync).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1); // 1s
    expect(t.engine.sync).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(2000); // 2s
    expect(t.engine.sync).toHaveBeenCalledTimes(3);
    await jest.advanceTimersByTimeAsync(4000); // 4s (cap)
    expect(t.engine.sync).toHaveBeenCalledTimes(4);
    await jest.advanceTimersByTimeAsync(4000); // stays at the cap
    expect(t.engine.sync).toHaveBeenCalledTimes(5);
    expect(t.statuses.at(-1)).toBe('idle');
    await jest.advanceTimersByTimeAsync(60000);
    expect(t.engine.sync).toHaveBeenCalledTimes(5); // success stops retries
  });

  it('syncs right away when the network comes back and cancels the pending retry', async () => {
    const t = setup([offline]);
    t.coordinator.start();
    await flush();
    t.emitNet(true);
    await flush();
    expect(t.engine.sync).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(10000);
    expect(t.engine.sync).toHaveBeenCalledTimes(2);
  });

  it('ignores network-lost events', async () => {
    const t = setup();
    t.coordinator.start();
    await flush();
    t.emitNet(false);
    await flush();
    expect(t.engine.sync).toHaveBeenCalledTimes(1);
  });

  it('syncs when the remote signals a change', async () => {
    const t = setup();
    t.coordinator.start();
    await flush();
    t.emitRemote();
    await flush();
    expect(t.engine.sync).toHaveBeenCalledTimes(2);
  });

  it('reports error and backs off when the engine throws', async () => {
    const t = setup([new Error('boom')]);
    t.coordinator.start();
    await flush();
    expect(t.statuses.at(-1)).toBe('error');
    await jest.advanceTimersByTimeAsync(1000);
    expect(t.engine.sync).toHaveBeenCalledTimes(2);
  });

  it('stop() unsubscribes and cancels timers', async () => {
    const t = setup([offline]);
    t.coordinator.start();
    await flush();
    t.coordinator.stop();
    expect(t.hasNet()).toBe(false);
    expect(t.hasRemote()).toBe(false);
    await jest.advanceTimersByTimeAsync(10000);
    expect(t.engine.sync).toHaveBeenCalledTimes(1);
    t.coordinator.requestSync();
    await flush();
    expect(t.engine.sync).toHaveBeenCalledTimes(1);
  });
});
