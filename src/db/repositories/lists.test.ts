import { createTestDb, createTestDeps } from '../testUtils';
import type { SqlDatabase } from '../database';
import { ListsRepository } from './lists';
import { MembersRepository } from './members';
import { OutboxRepository } from './outbox';

describe('ListsRepository', () => {
  let db: SqlDatabase;
  let lists: ListsRepository;
  let outbox: OutboxRepository;
  beforeEach(async () => {
    db = await createTestDb();
    lists = new ListsRepository(db, createTestDeps());
    outbox = new OutboxRepository(db);
  });

  it('creates a list, makes the creator owner locally, enqueues one insert op', async () => {
    const id = await lists.createList('user-1', ' Courses ');
    expect(await lists.listForUser('user-1')).toEqual([
      { id, name: 'Courses', ownerId: 'user-1', role: 'owner' },
    ]);
    const ops = await outbox.listPending(10);
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({
      entity: 'lists',
      action: 'insert',
      payload: { id, name: 'Courses', owner_id: 'user-1' },
    });
  });

  it('rejects an empty or oversized name', async () => {
    await expect(lists.createList('u', '  ')).rejects.toThrow();
    await expect(lists.createList('u', 'x'.repeat(121))).rejects.toThrow();
    expect(await lists.listForUser('u')).toEqual([]);
  });

  it('does not show lists the user is not an active member of', async () => {
    await lists.createList('user-1', 'Privée');
    expect(await lists.listForUser('user-2')).toEqual([]);
  });

  it('soft deletes a list and enqueues an update op', async () => {
    const id = await lists.createList('user-1', 'Courses');
    await lists.softDelete(id);
    expect(await lists.listForUser('user-1')).toEqual([]);
    const ops = await outbox.listPending(10);
    expect(ops[1]).toMatchObject({ entity: 'lists', action: 'update', payload: { id } });
  });
});

describe('MembersRepository', () => {
  it('lists active members with email and soft-removes one via an update op', async () => {
    const db = await createTestDb();
    const members = new MembersRepository(db, createTestDeps());
    const outbox = new OutboxRepository(db);
    await db.execAsync(`
      INSERT INTO profiles VALUES ('u1','a@x.fr',NULL,'t','t'), ('u2','b@x.fr',NULL,'t','t');
      INSERT INTO list_members VALUES ('l1','u1','owner','t','t',NULL), ('l1','u2','editor','t','t',NULL);
    `);
    expect(await members.listMembers('l1')).toEqual([
      { userId: 'u1', email: 'a@x.fr', role: 'owner' },
      { userId: 'u2', email: 'b@x.fr', role: 'editor' },
    ]);
    await members.removeMember('l1', 'u2');
    expect((await members.listMembers('l1')).map((m) => m.userId)).toEqual(['u1']);
    const [op] = await outbox.listPending(10);
    expect(op).toMatchObject({
      entity: 'list_members',
      entityId: 'l1:u2',
      action: 'update',
      payload: { list_id: 'l1', user_id: 'u2' },
    });
    expect(op.payload.deleted_at).toEqual(expect.any(String));
  });
});
