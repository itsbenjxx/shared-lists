import { migrate } from './migrate';
import { createRawTestDb } from './testUtils';

const names = async (db: ReturnType<typeof createRawTestDb>) =>
  (
    await db.getAllAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
  ).map((r) => r.name);

describe('migrate', () => {
  it('creates all local tables including outbox and sync_state', async () => {
    const db = createRawTestDb();
    await migrate(db);
    expect(await names(db)).toEqual([
      'list_items',
      'list_members',
      'lists',
      'outbox',
      'profiles',
      'sync_state',
    ]);
  });

  it('has the required outbox columns', async () => {
    const db = createRawTestDb();
    await migrate(db);
    const cols = (await db.getAllAsync<{ name: string }>('PRAGMA table_info(outbox)')).map(
      (c) => c.name,
    );
    expect(cols).toEqual(
      expect.arrayContaining([
        'op_id',
        'entity',
        'entity_id',
        'action',
        'payload',
        'client_ts',
        'status',
        'retry_count',
      ]),
    );
  });

  it('is idempotent', async () => {
    const db = createRawTestDb();
    await migrate(db);
    await expect(migrate(db)).resolves.toBeUndefined();
    expect(await names(db)).toHaveLength(6);
  });

  it('stores the schema version in user_version', async () => {
    const db = createRawTestDb();
    await migrate(db);
    const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    expect(row?.user_version).toBeGreaterThanOrEqual(1);
  });

  it('rejects duplicate op_id and invalid roles at the schema level', async () => {
    const db = createRawTestDb();
    await migrate(db);
    const ins =
      "INSERT INTO outbox (op_id, entity, entity_id, action, payload, client_ts) VALUES ('a','lists','1','insert','{}','t')";
    await db.execAsync(ins);
    await expect(db.execAsync(ins)).rejects.toThrow();
    await expect(
      db.execAsync(
        "INSERT INTO list_members (list_id,user_id,role,created_at,updated_at) VALUES ('l','u','admin','t','t')",
      ),
    ).rejects.toThrow();
  });
});
