import type { SupabaseClient } from '@supabase/supabase-js';
import type { OutboxOp } from '../../../db/repositories/outbox';
import { ApiError } from '../types';
import { SupabaseInviteService } from './SupabaseInviteService';
import { SupabaseSyncRemote } from './SupabaseSyncRemote';

type Call = [string, unknown[]];
type Response = { data?: unknown; error?: unknown; status?: number };

class Query {
  calls: Call[] = [];
  constructor(
    readonly table: string,
    private readonly respond: (q: Query) => Response,
  ) {}
  private rec(name: string) {
    return (...args: unknown[]) => {
      this.calls.push([name, args]);
      return this;
    };
  }
  upsert = this.rec('upsert');
  update = this.rec('update');
  select = this.rec('select');
  eq = this.rec('eq');
  gte = this.rec('gte');
  order = this.rec('order');
  range = this.rec('range');
  then(resolve: (v: Response) => unknown, reject: (e: unknown) => unknown) {
    return Promise.resolve(this.respond(this)).then(resolve, reject);
  }
}

function makeRemote(respond: (q: Query) => Response) {
  const queries: Query[] = [];
  const client = {
    from: (table: string) => {
      const q = new Query(table, respond);
      queries.push(q);
      return q;
    },
  } as unknown as SupabaseClient;
  return { remote: new SupabaseSyncRemote(client), queries };
}

const op = (over: Partial<OutboxOp>): OutboxOp => ({
  opId: 'op-1',
  entity: 'list_items',
  entityId: 'i1',
  action: 'insert',
  payload: { id: 'i1', name: 'Lait' },
  clientTs: 't',
  status: 'pending',
  retryCount: 0,
  ...over,
});

describe('SupabaseSyncRemote.push', () => {
  it('inserts idempotently (upsert ignoring duplicates on the primary key)', async () => {
    const { remote, queries } = makeRemote(() => ({ error: null, status: 201 }));
    expect(await remote.push([op({})])).toEqual([{ opId: 'op-1', status: 'ok' }]);
    expect(queries[0].table).toBe('list_items');
    expect(queries[0].calls[0]).toEqual([
      'upsert',
      [
        { id: 'i1', name: 'Lait' },
        { onConflict: 'id', ignoreDuplicates: true },
      ],
    ]);
  });

  it('updates by key without sending the key columns in the body', async () => {
    const { remote, queries } = makeRemote(() => ({
      data: [{ id: 'i1' }],
      error: null,
      status: 200,
    }));
    const res = await remote.push([op({ action: 'update', payload: { id: 'i1', checked: true } })]);
    expect(res).toEqual([{ opId: 'op-1', status: 'ok' }]);
    const names = queries[0].calls.map((c) => c[0]);
    expect(queries[0].calls[0]).toEqual(['update', [{ checked: true }]]);
    expect(names).toContain('eq');
    expect(queries[0].calls.find((c) => c[0] === 'eq')?.[1]).toEqual(['id', 'i1']);
  });

  it('uses both key columns for list_members', async () => {
    const { remote, queries } = makeRemote(() => ({
      data: [{ list_id: 'l' }],
      error: null,
      status: 200,
    }));
    await remote.push([
      op({
        entity: 'list_members',
        entityId: 'l:u',
        action: 'update',
        payload: { list_id: 'l', user_id: 'u', deleted_at: 'x' },
      }),
    ]);
    const eqs = queries[0].calls.filter((c) => c[0] === 'eq').map((c) => c[1]);
    expect(eqs).toEqual([
      ['list_id', 'l'],
      ['user_id', 'u'],
    ]);
    expect(queries[0].calls[0]).toEqual(['update', [{ deleted_at: 'x' }]]);
  });

  it('rejects an update that touched no row (missing row or RLS denial)', async () => {
    const { remote } = makeRemote(() => ({ data: [], error: null, status: 200 }));
    expect(
      await remote.push([op({ action: 'update', payload: { id: 'i1', checked: true } })]),
    ).toEqual([{ opId: 'op-1', status: 'rejected' }]);
  });

  it('rejects permanently on RLS/constraint errors (4xx)', async () => {
    const { remote } = makeRemote(() => ({
      error: { code: '42501', message: 'rls' },
      status: 403,
    }));
    expect(await remote.push([op({})])).toEqual([{ opId: 'op-1', status: 'rejected' }]);
  });

  it('rejects inserts into list_members (invitations go through the RPC)', async () => {
    const { remote, queries } = makeRemote(() => ({ error: null, status: 201 }));
    const res = await remote.push([
      op({ entity: 'list_members', payload: { list_id: 'l', user_id: 'u' } }),
    ]);
    expect(res[0].status).toBe('rejected');
    expect(queries).toHaveLength(0);
  });

  it.each([0, 500, 503, 401, 429])(
    'throws a network ApiError on transient status %d',
    async (status) => {
      const { remote } = makeRemote(() => ({ error: { message: 'x' }, status }));
      await expect(remote.push([op({})])).rejects.toMatchObject({ code: 'network' });
    },
  );

  it('throws network when the fetch itself throws', async () => {
    const client = {
      from: () => ({
        upsert: () => Promise.reject(new TypeError('Network request failed')),
      }),
    } as unknown as SupabaseClient;
    await expect(new SupabaseSyncRemote(client).push([op({})])).rejects.toMatchObject({
      code: 'network',
    });
  });
});

describe('SupabaseSyncRemote.pull', () => {
  const row = (id: string, updated: string) => ({
    id,
    list_id: 'l1',
    name: id,
    checked: false,
    created_by: 'u',
    created_at: '2026-01-01T00:00:00.000000+00:00',
    updated_at: updated,
    deleted_at: null,
  });

  it('reads every table, normalizes timestamps and returns the max updated_at as cursor', async () => {
    const { remote } = makeRemote((q) =>
      q.table === 'list_items'
        ? {
            data: [
              row('a', '2026-01-01T00:00:05.123456+00:00'),
              row('b', '2026-01-01T00:00:03+00:00'),
            ],
            error: null,
          }
        : { data: [], error: null },
    );
    const res = await remote.pull(null);
    expect(res.cursor).toBe('2026-01-01T00:00:05.123Z');
    expect(res.changes.list_items?.[0]).toMatchObject({
      id: 'a',
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:05.123Z',
      deleted_at: null,
    });
    expect(res.changes.lists).toBeUndefined();
  });

  it('filters with gte(updated_at, since) only when a cursor is given', async () => {
    const a = makeRemote(() => ({ data: [], error: null }));
    await a.remote.pull(null);
    expect(a.queries.every((q) => !q.calls.some((c) => c[0] === 'gte'))).toBe(true);
    const b = makeRemote(() => ({ data: [], error: null }));
    await b.remote.pull('2026-01-01T00:00:00.000Z');
    expect(
      b.queries.every((q) => q.calls.some((c) => c[0] === 'gte' && c[1][0] === 'updated_at')),
    ).toBe(true);
  });

  it('pages through large tables', async () => {
    let page = 0;
    const full = Array.from({ length: 1000 }, (_, i) => row(`r${i}`, '2026-01-01T00:00:01.000Z'));
    const { remote } = makeRemote((q) =>
      q.table === 'list_items'
        ? { data: page++ === 0 ? full : [row('last', '2026-01-01T00:00:02.000Z')], error: null }
        : { data: [], error: null },
    );
    const res = await remote.pull(null);
    expect(res.changes.list_items).toHaveLength(1001);
  });

  it('maps transient failures to network and others to unknown', async () => {
    const t = makeRemote(() => ({ error: { message: 'x' }, status: 503 }));
    await expect(t.remote.pull(null)).rejects.toMatchObject({ code: 'network' });
    const u = makeRemote(() => ({ error: { message: 'x' }, status: 400 }));
    await expect(u.remote.pull(null)).rejects.toBeInstanceOf(ApiError);
  });
});

describe('SupabaseSyncRemote.subscribe', () => {
  it('listens to every synced table and removes the channel on unsubscribe', () => {
    const handlers: (() => void)[] = [];
    interface FakeChannel {
      on: jest.Mock<FakeChannel, [string, unknown, () => void]>;
      subscribe: jest.Mock<FakeChannel, []>;
    }
    const channel: FakeChannel = {
      on: jest.fn((_t: string, _f: unknown, cb: () => void) => {
        handlers.push(cb);
        return channel;
      }),
      subscribe: jest.fn(() => channel),
    };
    const removeChannel = jest.fn();
    const client = { channel: () => channel, removeChannel } as unknown as SupabaseClient;
    const onChange = jest.fn();
    const off = new SupabaseSyncRemote(client).subscribe(onChange);
    expect(channel.on).toHaveBeenCalledTimes(3); // profiles are not published; they follow members
    handlers[0]();
    expect(onChange).toHaveBeenCalledTimes(1);
    off();
    expect(removeChannel).toHaveBeenCalledWith(channel);
  });
});

describe('SupabaseInviteService', () => {
  it('calls the RPC with bound parameters', async () => {
    const rpc = jest.fn(async () => ({ error: null, status: 204 }));
    await new SupabaseInviteService({ rpc } as unknown as SupabaseClient).inviteMember(
      'l1',
      'b@x.fr',
      'editor',
    );
    expect(rpc).toHaveBeenCalledWith('add_member_by_email', {
      p_list_id: 'l1',
      p_email: 'b@x.fr',
      p_role: 'editor',
    });
  });

  it('maps the generic server refusal to invite_failed', async () => {
    const rpc = async () => ({ error: { message: 'invite_failed', code: 'P0001' }, status: 400 });
    await expect(
      new SupabaseInviteService({ rpc } as unknown as SupabaseClient).inviteMember(
        'l1',
        'x@x.fr',
        'viewer',
      ),
    ).rejects.toMatchObject({ code: 'invite_failed' });
  });

  it('maps transient failures to network', async () => {
    const rpc = async () => ({ error: { message: 'x' }, status: 0 });
    await expect(
      new SupabaseInviteService({ rpc } as unknown as SupabaseClient).inviteMember(
        'l1',
        'x@x.fr',
        'viewer',
      ),
    ).rejects.toMatchObject({ code: 'network' });
  });
});
