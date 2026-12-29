import type { SqlDatabase } from '../../db/database';
import { SerializedDatabase } from '../../db/serialized';
import { createTestDb, createTestDeps } from '../../db/testUtils';
import type { InviteService } from '../api/types';
import { FakeRemote, FakeServer } from '../sync/testing/fakeRemote';
import { openUserRuntime, type UserRuntime } from './UserRuntime';

const noNetwork = { subscribe: () => () => {} };
const invite: InviteService = { inviteMember: async () => {} };

async function waitFor(cond: () => boolean | Promise<boolean>) {
  for (let i = 0; i < 100; i++) {
    if (await cond()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error('condition not met');
}

// Serialized like the app database: a local write can overlap the initial sync.
const createDb = async () => new SerializedDatabase(await createTestDb());

async function open(server: FakeServer, db: SqlDatabase, userId = 'u1') {
  const changes = jest.fn();
  const statuses: string[] = [];
  const runtime = await openUserRuntime({
    db,
    userId,
    remote: new FakeRemote(server),
    invite,
    network: noNetwork,
    deps: createTestDeps(),
    onDataChanged: changes,
    onSyncStatus: (s) => statuses.push(s),
    finalSyncTimeoutMs: 200,
  });
  return { runtime, changes, statuses };
}

describe('openUserRuntime', () => {
  let server: FakeServer;
  let db: SqlDatabase;
  let runtime: UserRuntime | null = null;
  beforeEach(async () => {
    server = new FakeServer();
    db = await createDb();
  });
  afterEach(async () => {
    await runtime?.shutdown({ wipe: false });
    runtime = null;
  });

  it('syncs local changes to the server after onLocalChange()', async () => {
    const o = await open(server, db);
    runtime = o.runtime;
    await waitFor(() => o.statuses.includes('idle'));
    const id = await runtime.lists.createList('u1', 'Courses');
    runtime.onLocalChange();
    await waitFor(() => server.tables.lists.length === 1);
    expect(server.tables.lists[0].id).toBe(id);
  });

  it('notifies the UI after local changes and after each sync', async () => {
    const o = await open(server, db);
    runtime = o.runtime;
    await waitFor(() => o.statuses.includes('idle'));
    o.changes.mockClear();
    runtime.onLocalChange();
    expect(o.changes).toHaveBeenCalled();
  });

  it('exposes pulled data from the server', async () => {
    const other = await createDb();
    const o2 = await open(server, other, 'u2');
    await o2.runtime.lists.createList('u2', 'Fêtes');
    o2.runtime.onLocalChange();
    await waitFor(() => server.tables.lists.length === 1);
    await o2.runtime.shutdown({ wipe: false });

    const o = await open(server, db, 'u2');
    runtime = o.runtime;
    await waitFor(async () => (await runtime!.lists.listForUser('u2')).length === 1);
  });

  it('wipes data left by another user on open', async () => {
    const first = await open(server, db, 'u1');
    await first.runtime.lists.createList('u1', 'Privée');
    await first.runtime.shutdown({ wipe: false });
    server.online = false;
    const o = await open(server, db, 'u2');
    runtime = o.runtime;
    expect(await runtime.lists.listForUser('u1')).toEqual([]);
    expect(await db.getAllAsync('SELECT * FROM lists')).toEqual([]);
  });

  it('pushes pending changes before wiping on sign-out, then empties the DB', async () => {
    const o = await open(server, db);
    await waitFor(() => o.statuses.includes('idle'));
    await o.runtime.lists.createList('u1', 'Courses');
    await o.runtime.shutdown({ wipe: true });
    expect(server.tables.lists).toHaveLength(1);
    expect(await db.getAllAsync('SELECT * FROM lists')).toEqual([]);
    expect(await db.getAllAsync('SELECT * FROM outbox')).toEqual([]);
  });

  it('still wipes when offline (unsynced changes are dropped)', async () => {
    const o = await open(server, db);
    await waitFor(() => o.statuses.includes('idle'));
    server.online = false;
    await o.runtime.lists.createList('u1', 'Perdue');
    await o.runtime.shutdown({ wipe: true });
    expect(await db.getAllAsync('SELECT * FROM lists')).toEqual([]);
    expect(server.tables.lists).toHaveLength(0);
  });

  it('keeps local data and stops syncing on shutdown without wipe', async () => {
    const o = await open(server, db);
    await waitFor(() => o.statuses.includes('idle'));
    await o.runtime.lists.createList('u1', 'Gardée');
    await o.runtime.shutdown({ wipe: false });
    o.runtime.onLocalChange();
    await new Promise((r) => setTimeout(r, 30));
    expect(server.tables.lists).toHaveLength(0);
    expect(await db.getAllAsync('SELECT * FROM lists')).toHaveLength(1);
  });
});
