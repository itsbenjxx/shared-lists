import type { SQLiteDatabase } from 'expo-sqlite';
import { fromExpoSqlite } from './expoSqlite';

function fakeExpoDb() {
  return {
    execAsync: jest.fn(async () => {}),
    runAsync: jest.fn(async () => ({ changes: 3, lastInsertRowId: 9 })),
    getAllAsync: jest.fn(async () => [{ a: 1 }]),
    getFirstAsync: jest.fn(async () => ({ a: 1 })),
    withTransactionAsync: jest.fn(async (task: () => Promise<void>) => task()),
  };
}

describe('fromExpoSqlite', () => {
  it('always passes an explicit params array and maps the run result', async () => {
    const raw = fakeExpoDb();
    const db = fromExpoSqlite(raw as unknown as SQLiteDatabase);
    expect(await db.runAsync('DELETE FROM t')).toEqual({ changes: 3 });
    expect(raw.runAsync).toHaveBeenCalledWith('DELETE FROM t', []);
    await db.runAsync('INSERT INTO t VALUES (?)', ['x']);
    expect(raw.runAsync).toHaveBeenLastCalledWith('INSERT INTO t VALUES (?)', ['x']);
  });

  it('delegates reads, exec and transactions', async () => {
    const raw = fakeExpoDb();
    const db = fromExpoSqlite(raw as unknown as SQLiteDatabase);
    expect(await db.getAllAsync('SELECT 1')).toEqual([{ a: 1 }]);
    expect(raw.getAllAsync).toHaveBeenCalledWith('SELECT 1', []);
    expect(await db.getFirstAsync('SELECT 1', ['p'])).toEqual({ a: 1 });
    await db.execAsync('PRAGMA x');
    expect(raw.execAsync).toHaveBeenCalledWith('PRAGMA x');
    const task = jest.fn(async () => {});
    await db.withTransactionAsync(task);
    expect(task).toHaveBeenCalled();
  });
});
