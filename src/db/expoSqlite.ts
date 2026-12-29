import type { SQLiteDatabase } from 'expo-sqlite';
import type { SqlDatabase } from './database';

/** Adapts expo-sqlite to the app SqlDatabase interface (explicit params, plain run result). */
export function fromExpoSqlite(db: SQLiteDatabase): SqlDatabase {
  return {
    execAsync: (sql) => db.execAsync(sql),
    runAsync: async (sql, params = []) => {
      const { changes } = await db.runAsync(sql, params);
      return { changes };
    },
    getAllAsync: (sql, params = []) => db.getAllAsync(sql, params),
    getFirstAsync: (sql, params = []) => db.getFirstAsync(sql, params),
    withTransactionAsync: (task) => db.withTransactionAsync(task),
  };
}
