import type { SqlDatabase } from '../../db/database';
import { ItemsRepository } from '../../db/repositories/items';
import { ListsRepository } from '../../db/repositories/lists';
import { OutboxRepository } from '../../db/repositories/outbox';
import { SyncStateRepository } from '../../db/repositories/syncState';
import { createTestDb, createTestDeps } from '../../db/testUtils';
import { SyncEngine } from './SyncEngine';
import { FakeRemote, FakeServer } from './testing/fakeRemote';

interface Device {
  db: SqlDatabase;
  items: ItemsRepository;
  lists: ListsRepository;
  outbox: OutboxRepository;
  state: SyncStateRepository;
  engine: SyncEngine;
}

async function makeDevice(
  server: FakeServer,
  prefix: string,
  opts: { batchSize?: number; maxRetries?: number } = {},
): Promise<Device> {
  const db = await createTestDb();
  const base = createTestDeps();
  // unique ids per device so two devices never collide
  const deps = { now: base.now, newId: () => `${prefix}-${base.newId()}` };
  const outbox = new OutboxRepository(db);
  const state = new SyncStateRepository(db);
  const engine = new SyncEngine({
    db,
    outbox,
    syncState: state,
    remote: new FakeRemote(server),
    batchSize: opts.batchSize ?? 50,
    maxRetries: opts.maxRetries ?? 3,
    pullOverlapMs: 2000,
  });
  return {
    db,
    items: new ItemsRepository(db, deps),
    lists: new ListsRepository(db, deps),
    outbox,
    state,
    engine,
  };
}

describe('SyncEngine', () => {
  let server: FakeServer;
  beforeEach(() => {
    server = new FakeServer();
  });

  it('pushes pending ops in order and empties the outbox', async () => {
    const a = await makeDevice(server, 'a');
    const listId = await a.lists.createList('u1', 'Courses');
    await a.items.addItem(listId, 'u1', 'Lait');
    const res = await a.engine.sync();
    expect(res).toMatchObject({ pushed: 2, offline: false });
    expect(await a.outbox.listPending(10)).toEqual([]);
    expect(server.tables.lists).toHaveLength(1);
    expect(server.tables.list_items).toHaveLength(1);
  });

  it('pulls remote changes into the local DB and persists the cursor', async () => {
    const a = await makeDevice(server, 'a');
    const b = await makeDevice(server, 'b');
    const listId = await a.lists.createList('u1', 'Courses');
    await a.items.addItem(listId, 'u1', 'Lait');
    await a.engine.sync();
    await b.engine.sync();
    const rows = await b.db.getAllAsync<{ name: string }>('SELECT name FROM list_items');
    expect(rows).toEqual([{ name: 'Lait' }]);
    expect(await b.state.get('pull_cursor')).not.toBeNull();
  });

  it('goes offline without consuming retries, then catches up when back online', async () => {
    const a = await makeDevice(server, 'a');
    await a.items.addItem('l1', 'u1', 'Pain');
    server.online = false;
    expect(await a.engine.sync()).toMatchObject({ pushed: 0, offline: true });
    const [op] = await a.outbox.listPending(10);
    expect(op.retryCount).toBe(0);
    server.online = true;
    expect(await a.engine.sync()).toMatchObject({ pushed: 1, offline: false });
    expect(server.tables.list_items).toHaveLength(1);
  });

  it('replays a push whose response was lost without duplicating (idempotent op_id)', async () => {
    const a = await makeDevice(server, 'a');
    await a.items.addItem('l1', 'u1', 'Oeufs');
    server.dropResponses = true;
    expect((await a.engine.sync()).offline).toBe(true);
    server.dropResponses = false;
    await a.engine.sync();
    expect(server.tables.list_items).toHaveLength(1);
    expect(await a.outbox.listPending(10)).toEqual([]);
    const sent = server.pushCalls.flat();
    expect(new Set(sent).size).toBe(1);
    expect(sent).toHaveLength(2);
  });

  it('marks permanently rejected ops as failed and keeps syncing the others', async () => {
    const a = await makeDevice(server, 'a');
    await a.items.addItem('l1', 'u1', 'Refusé');
    const [bad] = await a.outbox.listPending(10);
    server.rejectOpIds.add(bad.opId);
    await a.items.addItem('l1', 'u1', 'Accepté');
    const res = await a.engine.sync();
    expect(res).toMatchObject({ pushed: 1, failed: 1 });
    expect(await a.outbox.countByStatus('failed')).toBe(1);
    expect(server.tables.list_items.map((r) => r.name)).toEqual(['Accepté']);
    await a.engine.sync();
    expect(server.pushCalls.flat().filter((id) => id === bad.opId)).toHaveLength(1);
  });

  it('counts unknown errors as retries and flips to failed at maxRetries', async () => {
    const a = await makeDevice(server, 'a', { maxRetries: 2 });
    await a.items.addItem('l1', 'u1', 'Cassé');
    const [op] = await a.outbox.listPending(10);
    server.crashOpIds.add(op.opId);
    await a.engine.sync();
    expect((await a.outbox.listPending(10))[0].retryCount).toBe(1);
    await a.engine.sync();
    expect(await a.outbox.countByStatus('failed')).toBe(1);
  });

  it('respects the batch size', async () => {
    const a = await makeDevice(server, 'a', { batchSize: 2 });
    for (const n of ['1', '2', '3']) await a.items.addItem('l1', 'u1', n);
    await a.engine.sync();
    expect(server.pushCalls.map((c) => c.length)).toEqual([2, 1]);
  });

  it('pulls from the stored cursor minus the overlap window', async () => {
    const a = await makeDevice(server, 'a');
    await a.items.addItem('l1', 'u1', 'X');
    await a.engine.sync();
    const cursor = (await a.state.get('pull_cursor')) as string;
    await a.engine.sync();
    const since = server.pullSince.at(-1) as string;
    expect(Date.parse(cursor) - Date.parse(since)).toBe(2000);
    expect(server.pullSince[0]).toBeNull();
  });

  it('shares one run between concurrent sync() calls (single flight)', async () => {
    const a = await makeDevice(server, 'a');
    await a.items.addItem('l1', 'u1', 'X');
    await Promise.all([a.engine.sync(), a.engine.sync(), a.engine.sync()]);
    expect(server.pushCalls).toHaveLength(1);
  });

  it('keeps local changes that are still queued when pulling', async () => {
    const a = await makeDevice(server, 'a');
    const b = await makeDevice(server, 'b');
    const id = await a.items.addItem('l1', 'u1', 'Lait');
    await a.engine.sync();
    await b.engine.sync();
    await b.items.setChecked(id, true); // queued on B, not pushed
    await a.items.softDelete(id);
    await a.engine.sync();
    await b.engine.sync(); // pushes B's check then pulls
    const row = await b.db.getFirstAsync<{ checked: number; deleted_at: string | null }>(
      'SELECT checked, deleted_at FROM list_items WHERE id = ?',
      [id],
    );
    expect(row?.checked).toBe(1);
    expect(row?.deleted_at).not.toBeNull(); // converged: both edits merged on the server
  });

  it('converges on last-write-wins for the same field', async () => {
    const a = await makeDevice(server, 'a');
    const b = await makeDevice(server, 'b');
    const id = await a.items.addItem('l1', 'u1', 'Lait');
    await a.engine.sync();
    await b.engine.sync();
    await a.items.setChecked(id, true);
    await b.items.setChecked(id, false);
    await a.engine.sync();
    await b.engine.sync(); // B pushes last, so B wins
    await a.engine.sync();
    const read = (d: Device) =>
      d.db.getFirstAsync<{ checked: number }>('SELECT checked FROM list_items WHERE id = ?', [id]);
    expect((await read(a))?.checked).toBe(0);
    expect((await read(b))?.checked).toBe(0);
  });
});
