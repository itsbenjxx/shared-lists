import { SYNC_TABLES, type SyncTable } from '../../../db/schema';
import type { RemoteRow } from '../../../db/repositories/remoteApply';
import type { OutboxOp } from '../../../db/repositories/outbox';
import { ApiError, type PullResult, type PushResult, type SyncRemote } from '../../api/types';

/** Test-only in-memory server shared by several FakeRemote clients (devices). */
export class FakeServer {
  tables: Record<SyncTable, RemoteRow[]> = {
    profiles: [],
    lists: [],
    list_members: [],
    list_items: [],
  };
  online = true;
  /** Apply pushes but lose the response (simulates a dropped connection after commit). */
  dropResponses = false;
  /** Op ids to refuse permanently (simulates RLS denial). */
  rejectOpIds = new Set<string>();
  /** Op ids that make push throw an unknown (non-network) error. */
  crashOpIds = new Set<string>();
  pushCalls: string[][] = [];
  pullSince: (string | null)[] = [];
  private tick = 0;
  private listeners = new Set<() => void>();

  now(): string {
    return new Date(Date.UTC(2026, 0, 1, 0, 0, ++this.tick)).toISOString();
  }

  notify(): void {
    this.listeners.forEach((l) => l());
  }

  addListener(l: () => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  find(table: SyncTable, keyValues: Record<string, unknown>): RemoteRow | undefined {
    return this.tables[table].find((r) =>
      SYNC_TABLES[table].keys.every((k) => r[k] === keyValues[k]),
    );
  }
}

export class FakeRemote implements SyncRemote {
  constructor(private readonly server: FakeServer) {}

  async push(ops: OutboxOp[]): Promise<PushResult[]> {
    const s = this.server;
    if (!s.online) throw new ApiError('network');
    s.pushCalls.push(ops.map((o) => o.opId));
    const results: PushResult[] = [];
    for (const op of ops) {
      if (s.crashOpIds.has(op.opId)) throw new ApiError('unknown', 'boom');
      if (s.rejectOpIds.has(op.opId)) {
        results.push({ opId: op.opId, status: 'rejected' });
        continue;
      }
      const table = op.entity;
      const existing = s.find(table, op.payload);
      if (op.action === 'insert') {
        if (!existing) {
          const t = s.now();
          s.tables[table].push({ created_at: t, deleted_at: null, ...op.payload, updated_at: t });
          if (table === 'lists') {
            // Mirrors the on_list_created trigger: the creator becomes the owner member.
            s.tables.list_members.push({
              list_id: op.payload.id,
              user_id: op.payload.owner_id,
              role: 'owner',
              created_at: t,
              updated_at: t,
              deleted_at: null,
            });
          }
        }
      } else if (!existing) {
        results.push({ opId: op.opId, status: 'rejected' });
        continue;
      } else {
        const keys = SYNC_TABLES[table].keys;
        for (const [k, v] of Object.entries(op.payload)) if (!keys.includes(k)) existing[k] = v;
        existing.updated_at = s.now();
      }
      results.push({ opId: op.opId, status: 'ok' });
    }
    s.notify();
    if (s.dropResponses) throw new ApiError('network');
    return results;
  }

  async pull(since: string | null): Promise<PullResult> {
    const s = this.server;
    if (!s.online) throw new ApiError('network');
    s.pullSince.push(since);
    const changes: PullResult['changes'] = {};
    let cursor: string | null = null;
    for (const table of Object.keys(s.tables) as SyncTable[]) {
      const rows = s.tables[table].filter((r) => since === null || String(r.updated_at) >= since);
      if (rows.length) changes[table] = rows.map((r) => ({ ...r }));
      for (const r of rows)
        if (cursor === null || String(r.updated_at) > cursor) cursor = String(r.updated_at);
    }
    return { changes, cursor };
  }

  subscribe(onChange: () => void): () => void {
    return this.server.addListener(onChange);
  }
}
