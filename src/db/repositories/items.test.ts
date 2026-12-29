import { createTestDb, createTestDeps } from '../testUtils';
import type { SqlDatabase } from '../database';
import { ItemsRepository } from './items';
import { OutboxRepository } from './outbox';

describe('ItemsRepository', () => {
  let db: SqlDatabase;
  let items: ItemsRepository;
  let outbox: OutboxRepository;
  beforeEach(async () => {
    db = await createTestDb();
    items = new ItemsRepository(db, createTestDeps());
    outbox = new OutboxRepository(db);
  });

  it('adds an item locally and enqueues an insert op atomically', async () => {
    const id = await items.addItem('list-1', 'user-1', '  Lait  ');
    expect(await items.listItems('list-1')).toEqual([
      { id, listId: 'list-1', name: 'Lait', checked: false },
    ]);
    const [op] = await outbox.listPending(10);
    expect(op).toMatchObject({
      entity: 'list_items',
      entityId: id,
      action: 'insert',
      payload: { id, list_id: 'list-1', name: 'Lait', checked: false, created_by: 'user-1' },
    });
  });

  it.each(['', '   ', 'x'.repeat(201)])('rejects invalid name %#', async (name) => {
    await expect(items.addItem('list-1', 'user-1', name)).rejects.toThrow();
    expect(await items.listItems('list-1')).toEqual([]);
    expect(await outbox.listPending(10)).toEqual([]);
  });

  it('toggles checked and enqueues an update op carrying the key', async () => {
    const id = await items.addItem('list-1', 'user-1', 'Pain');
    await items.setChecked(id, true);
    expect((await items.listItems('list-1'))[0].checked).toBe(true);
    const ops = await outbox.listPending(10);
    expect(ops[1]).toMatchObject({ action: 'update', payload: { id, checked: true } });
    await items.setChecked(id, false);
    expect((await items.listItems('list-1'))[0].checked).toBe(false);
  });

  it('soft deletes: hidden from the list, row kept, update op enqueued', async () => {
    const id = await items.addItem('list-1', 'user-1', 'Oeufs');
    await items.softDelete(id);
    expect(await items.listItems('list-1')).toEqual([]);
    const row = await db.getFirstAsync<{ deleted_at: string | null }>(
      'SELECT deleted_at FROM list_items WHERE id = ?',
      [id],
    );
    expect(row?.deleted_at).not.toBeNull();
    const ops = await outbox.listPending(10);
    expect(ops[1]).toMatchObject({ action: 'update', payload: { id } });
    expect(ops[1].payload.deleted_at).toEqual(expect.any(String));
  });

  it('only lists items of the requested list, oldest first', async () => {
    const a = await items.addItem('list-1', 'u', 'A');
    await items.addItem('list-2', 'u', 'Z');
    const b = await items.addItem('list-1', 'u', 'B');
    expect((await items.listItems('list-1')).map((i) => i.id)).toEqual([a, b]);
  });
});
