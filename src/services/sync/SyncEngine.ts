import type { SqlDatabase } from '../../db/database';
import type { OutboxOp, OutboxRepository } from '../../db/repositories/outbox';
import { applyRemoteChanges } from '../../db/repositories/remoteApply';
import type { SyncStateRepository } from '../../db/repositories/syncState';
import { ApiError, type SyncRemote } from '../api/types';

export const PULL_CURSOR_KEY = 'pull_cursor';

export interface SyncResult {
  pushed: number;
  failed: number;
  offline: boolean;
}

export interface SyncEngineOptions {
  db: SqlDatabase;
  outbox: OutboxRepository;
  syncState: SyncStateRepository;
  remote: SyncRemote;
  batchSize: number;
  maxRetries: number;
  /** Re-read this much history on every pull (now() is transaction time: commits can land late). */
  pullOverlapMs: number;
}

/** Push the outbox, then pull remote changes. Knows nothing about Supabase. */
export class SyncEngine {
  private inFlight: Promise<SyncResult> | null = null;

  constructor(private readonly o: SyncEngineOptions) {}

  sync(): Promise<SyncResult> {
    this.inFlight ??= this.run().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  private async run(): Promise<SyncResult> {
    const result: SyncResult = { pushed: 0, failed: 0, offline: false };
    try {
      await this.pushAll(result);
      await this.pull();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'network') result.offline = true;
      else throw e;
    }
    return result;
  }

  private async pushAll(result: SyncResult): Promise<void> {
    for (;;) {
      const batch = await this.o.outbox.listPending(this.o.batchSize);
      if (batch.length === 0) return;
      let outcomes;
      try {
        outcomes = await this.o.remote.push(batch);
      } catch (e) {
        if (e instanceof ApiError && e.code === 'network') throw e; // not the ops' fault
        await this.recordBatchFailure(batch, result);
        return;
      }
      const byId = new Map(outcomes.map((r) => [r.opId, r.status]));
      for (const op of batch) {
        const status = byId.get(op.opId);
        if (status === 'ok') {
          await this.o.outbox.markDone(op.opId);
          result.pushed++;
        } else if (status === 'rejected') {
          await this.o.outbox.markFailed(op.opId);
          result.failed++;
        } else {
          await this.o.outbox.recordFailure(op.opId, this.o.maxRetries);
          result.failed++;
        }
      }
    }
  }

  private async recordBatchFailure(batch: OutboxOp[], result: SyncResult): Promise<void> {
    for (const op of batch) {
      await this.o.outbox.recordFailure(op.opId, this.o.maxRetries);
      result.failed++;
    }
  }

  private async pull(): Promise<void> {
    const cursor = await this.o.syncState.get(PULL_CURSOR_KEY);
    const since =
      cursor === null ? null : new Date(Date.parse(cursor) - this.o.pullOverlapMs).toISOString();
    const pulled = await this.o.remote.pull(since);
    await applyRemoteChanges(this.o.db, pulled.changes);
    if (pulled.cursor !== null && (cursor === null || pulled.cursor > cursor)) {
      await this.o.syncState.set(PULL_CURSOR_KEY, pulled.cursor);
    }
  }
}
