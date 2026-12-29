import { clearLocalData, prepareDbForUser } from './maintenance';
import { createTestDb } from './testUtils';

async function seed(db: Awaited<ReturnType<typeof createTestDb>>) {
  await db.execAsync(`
    INSERT INTO lists VALUES ('l1','Courses','u1','t','t',NULL);
    INSERT INTO list_members VALUES ('l1','u1','owner','t','t',NULL);
    INSERT INTO list_items VALUES ('i1','l1','Lait',0,'u1','t','t',NULL);
    INSERT INTO profiles VALUES ('u1','a@x.fr',NULL,'t','t');
    INSERT INTO outbox (op_id, entity, entity_id, action, payload, client_ts)
      VALUES ('o1','lists','l1','insert','{}','t');
    INSERT INTO sync_state VALUES ('pull_cursor','2026-01-01T00:00:00.000Z');
  `);
}

const counts = async (db: Awaited<ReturnType<typeof createTestDb>>) => {
  const out: Record<string, number> = {};
  for (const t of ['lists', 'list_members', 'list_items', 'profiles', 'outbox', 'sync_state']) {
    out[t] = (await db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t}`))?.n ?? -1;
  }
  return out;
};

describe('clearLocalData', () => {
  it('empties every table, including the outbox and the sync cursor', async () => {
    const db = await createTestDb();
    await seed(db);
    await clearLocalData(db);
    expect(Object.values(await counts(db))).toEqual([0, 0, 0, 0, 0, 0]);
  });
});

describe('prepareDbForUser', () => {
  it('keeps data for the same user across launches', async () => {
    const db = await createTestDb();
    await prepareDbForUser(db, 'u1');
    await seed(db);
    await prepareDbForUser(db, 'u1');
    expect((await counts(db)).list_items).toBe(1);
  });

  it('wipes data left by a different user', async () => {
    const db = await createTestDb();
    await prepareDbForUser(db, 'u1');
    await seed(db);
    await prepareDbForUser(db, 'u2');
    const c = await counts(db);
    expect([c.lists, c.list_items, c.outbox]).toEqual([0, 0, 0]);
    expect(await db.getFirstAsync("SELECT value FROM sync_state WHERE key = 'user_id'")).toEqual({
      value: 'u2',
    });
  });

  it('wipes data of unknown origin (no recorded owner)', async () => {
    const db = await createTestDb();
    await seed(db);
    await prepareDbForUser(db, 'u1');
    expect((await counts(db)).list_items).toBe(0);
  });
});
