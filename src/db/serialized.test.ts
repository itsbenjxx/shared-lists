import { SerializedDatabase } from './serialized';
import { createRawTestDb } from './testUtils';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function make() {
  const db = new SerializedDatabase(createRawTestDb());
  await db.execAsync('CREATE TABLE t (v TEXT)');
  return db;
}

describe('SerializedDatabase', () => {
  it('runs concurrent transactions one after the other (no nested BEGIN)', async () => {
    const db = await make();
    await Promise.all([
      db.withTransactionAsync(async () => {
        await db.runAsync('INSERT INTO t VALUES (?)', ['a1']);
        await sleep(10);
        await db.runAsync('INSERT INTO t VALUES (?)', ['a2']);
      }),
      db.withTransactionAsync(async () => {
        await db.runAsync('INSERT INTO t VALUES (?)', ['b1']);
      }),
    ]);
    const rows = await db.getAllAsync<{ v: string }>('SELECT v FROM t ORDER BY rowid');
    expect(rows.map((r) => r.v)).toEqual(['a1', 'a2', 'b1']);
  });

  it('releases the lock and rolls back when a transaction fails', async () => {
    const db = await make();
    await expect(
      db.withTransactionAsync(async () => {
        await db.runAsync('INSERT INTO t VALUES (?)', ['x']);
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    await db.withTransactionAsync(async () => {
      await db.runAsync('INSERT INTO t VALUES (?)', ['y']);
    });
    const rows = await db.getAllAsync<{ v: string }>('SELECT v FROM t');
    expect(rows.map((r) => r.v)).toEqual(['y']);
  });

  it('delegates reads and writes outside transactions', async () => {
    const db = await make();
    expect((await db.runAsync('INSERT INTO t VALUES (?)', ['z'])).changes).toBe(1);
    expect(await db.getFirstAsync<{ v: string }>('SELECT v FROM t')).toEqual({ v: 'z' });
  });
});
