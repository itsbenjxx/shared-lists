import type { SupabaseClient } from '@supabase/supabase-js';
import type { OutboxOp } from '../../../db/repositories/outbox';
import type { RemoteChanges, RemoteRow } from '../../../db/repositories/remoteApply';
import { SYNC_TABLES, type SyncTable } from '../../../db/schema';
import {
  ApiError,
  type PullResult,
  type PushResult,
  type SyncRemote,
  type Unsubscribe,
} from '../types';
import { isTransientStatus } from './errors';

const PAGE_SIZE = 1000;
const TIMESTAMP_COLUMNS = ['created_at', 'updated_at', 'deleted_at'];
/** Tables published to Supabase Realtime (see the realtime migration). */
const REALTIME_TABLES: SyncTable[] = ['lists', 'list_members', 'list_items'];

interface QueryResult {
  data?: unknown;
  error: { message?: string } | null;
  status?: number;
}

/** Normalize Postgres timestamps ("...123456+00:00") to the ISO format used locally. */
function normalizeRow(row: RemoteRow): RemoteRow {
  const out = { ...row };
  for (const c of TIMESTAMP_COLUMNS) {
    if (typeof out[c] === 'string') out[c] = new Date(out[c]).toISOString();
  }
  return out;
}

async function execute(query: PromiseLike<QueryResult>): Promise<QueryResult> {
  let res: QueryResult;
  try {
    res = await query;
  } catch {
    throw new ApiError('network'); // fetch itself failed
  }
  if (res.error && isTransientStatus(res.status)) throw new ApiError('network');
  return res;
}

export class SupabaseSyncRemote implements SyncRemote {
  constructor(private readonly client: SupabaseClient) {}

  async push(ops: OutboxOp[]): Promise<PushResult[]> {
    const results: PushResult[] = [];
    for (const op of ops) {
      results.push({ opId: op.opId, status: (await this.pushOne(op)) ? 'ok' : 'rejected' });
    }
    return results;
  }

  private async pushOne(op: OutboxOp): Promise<boolean> {
    const keys = SYNC_TABLES[op.entity].keys;
    if (op.action === 'insert') {
      // Members are only added through the add_member_by_email RPC.
      if (op.entity === 'list_members') return false;
      const res = await execute(
        this.client
          .from(op.entity)
          .upsert(op.payload, { onConflict: keys.join(','), ignoreDuplicates: true }),
      );
      return !res.error;
    }
    if (keys.some((k) => op.payload[k] === undefined)) return false;
    const body = Object.fromEntries(Object.entries(op.payload).filter(([k]) => !keys.includes(k)));
    let query = this.client.from(op.entity).update(body);
    for (const k of keys) query = query.eq(k, op.payload[k] as string);
    const res = await execute(query.select(keys[0]));
    // Zero affected rows: the row is gone or RLS denies it. Either way it will never succeed.
    return !res.error && Array.isArray(res.data) && res.data.length > 0;
  }

  async pull(since: string | null): Promise<PullResult> {
    const changes: RemoteChanges = {};
    let cursor: string | null = null;
    for (const table of Object.keys(SYNC_TABLES) as SyncTable[]) {
      const rows = await this.pullTable(table, since);
      if (rows.length === 0) continue;
      changes[table] = rows;
      for (const r of rows) {
        const u = String(r.updated_at);
        if (cursor === null || u > cursor) cursor = u;
      }
    }
    return { changes, cursor };
  }

  private async pullTable(table: SyncTable, since: string | null): Promise<RemoteRow[]> {
    const rows: RemoteRow[] = [];
    for (let from = 0; ; from += PAGE_SIZE) {
      let query = this.client.from(table).select('*');
      if (since !== null) query = query.gte('updated_at', since);
      const res = await execute(
        query
          .order('updated_at', { ascending: true })
          .order(SYNC_TABLES[table].keys[0])
          .range(from, from + PAGE_SIZE - 1),
      );
      if (res.error) throw new ApiError('unknown');
      const page = (res.data ?? []) as RemoteRow[];
      rows.push(...page.map(normalizeRow));
      if (page.length < PAGE_SIZE) return rows;
    }
  }

  subscribe(onChange: () => void): Unsubscribe {
    let channel = this.client.channel('shared-lists-sync');
    for (const table of REALTIME_TABLES) {
      channel = channel.on('postgres_changes', { event: '*', schema: 'public', table }, () =>
        onChange(),
      );
    }
    channel.subscribe();
    return () => {
      void this.client.removeChannel(channel);
    };
  }
}
