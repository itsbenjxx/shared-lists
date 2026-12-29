import type { RuntimeDeps } from '../../core/runtime';
import type { SqlDatabase } from '../../db/database';
import { clearLocalData, prepareDbForUser } from '../../db/maintenance';
import { migrate } from '../../db/migrate';
import { ItemsRepository } from '../../db/repositories/items';
import { ListsRepository } from '../../db/repositories/lists';
import { MembersRepository } from '../../db/repositories/members';
import { OutboxRepository } from '../../db/repositories/outbox';
import { SyncStateRepository } from '../../db/repositories/syncState';
import type { InviteService, SyncRemote } from '../api/types';
import { SyncCoordinator, type NetworkMonitor, type SyncStatus } from '../sync/SyncCoordinator';
import { SyncEngine } from '../sync/SyncEngine';

export interface UserRuntime {
  userId: string;
  lists: ListsRepository;
  items: ItemsRepository;
  members: MembersRepository;
  invite: InviteService;
  /** Call after any local mutation: refreshes the UI and schedules a sync. */
  onLocalChange(): void;
  requestSync(): void;
  /** wipe=true on sign-out: tries a last push (bounded), then erases all local data. */
  shutdown(opts: { wipe: boolean }): Promise<void>;
}

export interface OpenUserRuntimeOptions {
  db: SqlDatabase;
  userId: string;
  remote: SyncRemote;
  invite: InviteService;
  network: NetworkMonitor;
  deps: RuntimeDeps;
  onDataChanged: () => void;
  onSyncStatus: (status: SyncStatus) => void;
  finalSyncTimeoutMs?: number;
}

export async function openUserRuntime(o: OpenUserRuntimeOptions): Promise<UserRuntime> {
  await migrate(o.db);
  await prepareDbForUser(o.db, o.userId);

  const outbox = new OutboxRepository(o.db);
  const engine = new SyncEngine({
    db: o.db,
    outbox,
    syncState: new SyncStateRepository(o.db),
    remote: o.remote,
    batchSize: 50,
    maxRetries: 5,
    pullOverlapMs: 5000,
  });
  const coordinator = new SyncCoordinator({
    engine,
    network: o.network,
    remote: o.remote,
    baseDelayMs: 1000,
    maxDelayMs: 60_000,
    onStatus: (status) => {
      o.onSyncStatus(status);
      if (status === 'idle') o.onDataChanged();
    },
  });
  coordinator.start();

  const finalSyncTimeoutMs = o.finalSyncTimeoutMs ?? 5000;
  let closed = false;

  return {
    userId: o.userId,
    lists: new ListsRepository(o.db, o.deps),
    items: new ItemsRepository(o.db, o.deps),
    members: new MembersRepository(o.db, o.deps),
    invite: o.invite,
    onLocalChange() {
      o.onDataChanged();
      coordinator.requestSync();
    },
    requestSync() {
      coordinator.requestSync();
    },
    async shutdown({ wipe }) {
      if (closed) return;
      closed = true;
      if (wipe) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeout = new Promise<void>((resolve) => {
          timer = setTimeout(resolve, finalSyncTimeoutMs);
        });
        // Twice: the first call may join a run that started before the latest mutation.
        const flush = (async () => {
          await engine.sync();
          await engine.sync();
        })().catch(() => undefined);
        await Promise.race([flush, timeout]);
        clearTimeout(timer);
      }
      coordinator.stop();
      if (wipe) await clearLocalData(o.db);
    },
  };
}
