import { createTestDb, createTestDeps } from '../testUtils';
import type { SqlDatabase } from '../database';
import { applyRemoteChanges } from './remoteApply';
import { ItemsRepository } from './items';
import { SyncStateRepository } from './syncState';

const item = (over: Record<string, unknown> = {}) => ({
  id: 'i1',
  list_id: 'l1',
  name: 'Lait',
  checked: false,
  created_by: 'u1',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  deleted_at: null,
  ...over,
});

describe('applyRemoteChanges', () => {
  let db: SqlDatabase;
  beforeEach(async () => {
    db = await createTestDb();
  });

  it('inserts new rows and converts booleans', async () => {
    await applyRemoteChanges(db, { list_items: [item({ checked: true })] });
    const items = new ItemsRepository(db, createTestDeps());
    expect(await items.listItems('l1')).toEqual([
      { id: 'i1', listId: 'l1', name: 'Lait', checked: true },
    ]);
  });

  it('overwrites an existing row (server is authoritative)', async () => {
    await applyRemoteChanges(db, { list_items: [item()] });
    await applyRemoteChanges(db, { list_items: [item({ name: 'Lait entier' })] });
    const rows = await db.getAllAsync<{ name: string }>('SELECT name FROM list_items');
    expect(rows).toEqual([{ name: 'Lait entier' }]);
  });

  it('applies tombstones', async () => {
    await applyRemoteChanges(db, { list_items: [item()] });
    await applyRemoteChanges(db, { list_items: [item({ deleted_at: '2026-01-02T00:00:00Z' })] });
    const items = new ItemsRepository(db, createTestDeps());
    expect(await items.listItems('l1')).toEqual([]);
  });

  it('does not clobber a row that has a pending local op', async () => {
    const items = new ItemsRepository(db, createTestDeps());
    const id = await items.addItem('l1', 'u1', 'Local');
    await applyRemoteChanges(db, { list_items: [item({ id, name: 'Remote' })] });
    expect((await items.listItems('l1'))[0].name).toBe('Local');
  });

  it('handles composite-key members and profiles', async () => {
    await applyRemoteChanges(db, {
      profiles: [
        { id: 'u1', email: 'a@x.fr', display_name: null, created_at: 't', updated_at: 't' },
      ],
      list_members: [
        {
          list_id: 'l1',
          user_id: 'u1',
          role: 'owner',
          created_at: 't',
          updated_at: 't',
          deleted_at: null,
        },
      ],
    });
    expect(await db.getAllAsync('SELECT * FROM list_members')).toHaveLength(1);
  });

  it('ignores unknown tables and unknown columns', async () => {
    await applyRemoteChanges(db, {
      evil: [{ id: 'x' }],
      list_items: [item({ injected: "'); DROP TABLE outbox;--" })],
    } as never);
    expect(await db.getAllAsync('SELECT * FROM list_items')).toHaveLength(1);
    expect(await db.getAllAsync('SELECT * FROM outbox')).toEqual([]);
  });
});

describe('SyncStateRepository', () => {
  it('gets, sets and overwrites values', async () => {
    const repo = new SyncStateRepository(await createTestDb());
    expect(await repo.get('pull_cursor')).toBeNull();
    await repo.set('pull_cursor', 'a');
    await repo.set('pull_cursor', 'b');
    expect(await repo.get('pull_cursor')).toBe('b');
  });
});
