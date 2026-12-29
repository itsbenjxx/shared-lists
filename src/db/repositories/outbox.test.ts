import type { SqlDatabase } from '../database';
import { OutboxRepository } from './outbox';
import { createTestDb } from '../testUtils';

const op = (id: string, extra: Partial<Parameters<OutboxRepository['enqueue']>[0]> = {}) => ({
  opId: id,
  entity: 'list_items' as const,
  entityId: 'item-1',
  action: 'insert' as const,
  payload: { id: 'item-1', name: 'Lait' },
  clientTs: '2026-01-01T00:00:01.000Z',
  ...extra,
});

describe('OutboxRepository', () => {
  let db: SqlDatabase;
  let repo: OutboxRepository;
  beforeEach(async () => {
    db = await createTestDb();
    repo = new OutboxRepository(db);
  });

  it('enqueues a pending op with retry_count 0 and a JSON payload round-trip', async () => {
    await repo.enqueue(op('op-1'));
    const [row] = await repo.listPending(10);
    expect(row).toMatchObject({
      opId: 'op-1',
      entity: 'list_items',
      entityId: 'item-1',
      action: 'insert',
      payload: { id: 'item-1', name: 'Lait' },
      status: 'pending',
      retryCount: 0,
    });
  });

  it('is idempotent on duplicate op_id', async () => {
    await repo.enqueue(op('op-1'));
    await repo.enqueue(op('op-1', { payload: { id: 'other' } }));
    const rows = await repo.listPending(10);
    expect(rows).toHaveLength(1);
    expect(rows[0].payload).toEqual({ id: 'item-1', name: 'Lait' });
  });

  it('returns pending ops in client_ts then insertion order, honoring the limit', async () => {
    await repo.enqueue(op('b', { clientTs: '2026-01-01T00:00:02.000Z' }));
    await repo.enqueue(op('a', { clientTs: '2026-01-01T00:00:01.000Z' }));
    await repo.enqueue(op('c', { clientTs: '2026-01-01T00:00:02.000Z' }));
    expect((await repo.listPending(10)).map((r) => r.opId)).toEqual(['a', 'b', 'c']);
    expect(await repo.listPending(2)).toHaveLength(2);
  });

  it('removes an op once done', async () => {
    await repo.enqueue(op('op-1'));
    await repo.markDone('op-1');
    expect(await repo.listPending(10)).toEqual([]);
  });

  it('increments retry_count on failure and flips to failed at the max', async () => {
    await repo.enqueue(op('op-1'));
    await repo.recordFailure('op-1', 3);
    expect((await repo.listPending(10))[0]).toMatchObject({ retryCount: 1, status: 'pending' });
    await repo.recordFailure('op-1', 3);
    await repo.recordFailure('op-1', 3);
    expect(await repo.listPending(10)).toEqual([]);
    expect(await repo.countByStatus('failed')).toBe(1);
  });

  it('can retry failed ops', async () => {
    await repo.enqueue(op('op-1'));
    await repo.recordFailure('op-1', 1);
    await repo.retryFailed();
    expect((await repo.listPending(10))[0]).toMatchObject({ status: 'pending', retryCount: 0 });
  });

  it('stores hostile strings literally (parameterized SQL)', async () => {
    const evil = "x'); DROP TABLE outbox;--";
    await repo.enqueue(op('op-1', { entityId: evil, payload: { name: evil } }));
    const [row] = await repo.listPending(10);
    expect(row.entityId).toBe(evil);
    expect(row.payload).toEqual({ name: evil });
  });
});
