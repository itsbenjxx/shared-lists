import { DatabaseSync } from 'node:sqlite';
import type { RuntimeDeps } from '../core/runtime';
import type { SqlDatabase, SqlValue } from './database';
import { migrate } from './migrate';

/** Test-only: real SQLite engine (node:sqlite) behind the app SqlDatabase interface. */
export function createRawTestDb(): SqlDatabase {
  const db = new DatabaseSync(':memory:');
  return {
    execAsync: async (sql) => {
      db.exec(sql);
    },
    runAsync: async (sql, params: SqlValue[] = []) => {
      const r = db.prepare(sql).run(...params);
      return { changes: Number(r.changes) };
    },
    getAllAsync: async <T>(sql: string, params: SqlValue[] = []) =>
      db
        .prepare(sql)
        .all(...params)
        .map((r) => ({ ...r }) as T),
    getFirstAsync: async <T>(sql: string, params: SqlValue[] = []) => {
      const r = db.prepare(sql).get(...params);
      return r ? ({ ...r } as T) : null;
    },
    withTransactionAsync: async (task) => {
      db.exec('BEGIN');
      try {
        await task();
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
}

export async function createTestDb(): Promise<SqlDatabase> {
  const db = createRawTestDb();
  await migrate(db);
  return db;
}

/** Deterministic ids (id-1, id-2...) and a clock advancing one second per call. */
export function createTestDeps(): RuntimeDeps {
  let n = 0;
  let t = Date.parse('2026-01-01T00:00:00.000Z');
  return {
    newId: () => `id-${++n}`,
    now: () => new Date((t += 1000)).toISOString(),
  };
}
