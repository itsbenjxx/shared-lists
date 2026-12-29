import type { SqlDatabase, SqlValue } from './database';

/**
 * expo-sqlite transactions are not exclusive: two concurrent withTransactionAsync calls on one
 * connection (e.g. a sync applying remote rows while the user adds an item) would nest BEGINs.
 * This wrapper queues transactions so they run strictly one after the other.
 * Do not call withTransactionAsync from inside a transaction task (it would wait on itself).
 */
export class SerializedDatabase implements SqlDatabase {
  private tail: Promise<unknown> = Promise.resolve();

  constructor(private readonly inner: SqlDatabase) {}

  execAsync(sql: string): Promise<void> {
    return this.inner.execAsync(sql);
  }

  runAsync(sql: string, params?: SqlValue[]): Promise<{ changes: number }> {
    return this.inner.runAsync(sql, params);
  }

  getAllAsync<T>(sql: string, params?: SqlValue[]): Promise<T[]> {
    return this.inner.getAllAsync<T>(sql, params);
  }

  getFirstAsync<T>(sql: string, params?: SqlValue[]): Promise<T | null> {
    return this.inner.getFirstAsync<T>(sql, params);
  }

  withTransactionAsync(task: () => Promise<void>): Promise<void> {
    const run = this.tail.then(() => this.inner.withTransactionAsync(task));
    this.tail = run.catch(() => undefined);
    return run;
  }
}
