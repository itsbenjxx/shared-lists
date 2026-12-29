import type { SqlDatabase, SqlValue } from '../database';
import { SYNC_TABLES, type SyncTable } from '../schema';

export type RemoteRow = Record<string, unknown>;
export type RemoteChanges = Partial<Record<SyncTable, RemoteRow[]>>;

function toSqlValue(v: unknown): SqlValue {
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'string' || typeof v === 'number') return v;
  return null;
}

/**
 * Applies rows pulled from the server. The server is authoritative, except for rows that still
 * have a queued local op: those are left untouched until the op is pushed.
 * Table and column names come from the SYNC_TABLES whitelist; values are always bound.
 */
export async function applyRemoteChanges(db: SqlDatabase, changes: RemoteChanges): Promise<void> {
  await db.withTransactionAsync(async () => {
    for (const table of Object.keys(SYNC_TABLES) as SyncTable[]) {
      const rows = changes[table];
      if (!rows?.length) continue;
      const spec = SYNC_TABLES[table];
      const entityExpr = spec.keys.map((k) => `${table}.${k}`).join(" || ':' || ");
      const sql = `INSERT INTO ${table} (${spec.columns.join(', ')})
        VALUES (${spec.columns.map(() => '?').join(', ')})
        ON CONFLICT (${spec.keys.join(', ')}) DO UPDATE SET
          ${spec.columns
            .filter((c) => !spec.keys.includes(c))
            .map((c) => `${c} = excluded.${c}`)
            .join(', ')}
        WHERE NOT EXISTS (
          SELECT 1 FROM outbox o WHERE o.entity = '${table}' AND o.entity_id = ${entityExpr}
        )`;
      for (const row of rows) {
        await db.runAsync(
          sql,
          spec.columns.map((c) => toSqlValue(row[c])),
        );
      }
    }
  });
}
