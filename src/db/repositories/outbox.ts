import type { SqlDatabase } from '../database';

export type OutboxEntity = 'lists' | 'list_members' | 'list_items';
export type OutboxAction = 'insert' | 'update';
export type OutboxStatus = 'pending' | 'failed';
export type OutboxPayload = Record<string, unknown>;

export interface NewOutboxOp {
  opId: string;
  entity: OutboxEntity;
  entityId: string;
  action: OutboxAction;
  payload: OutboxPayload;
  clientTs: string;
}

export interface OutboxOp extends NewOutboxOp {
  status: OutboxStatus;
  retryCount: number;
}

interface OutboxRow {
  op_id: string;
  entity: OutboxEntity;
  entity_id: string;
  action: OutboxAction;
  payload: string;
  client_ts: string;
  status: OutboxStatus;
  retry_count: number;
}

/** Writes an op using the given connection (call inside the caller's transaction). */
export async function enqueueOp(db: SqlDatabase, op: NewOutboxOp): Promise<void> {
  await db.runAsync(
    `INSERT OR IGNORE INTO outbox (op_id, entity, entity_id, action, payload, client_ts)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [op.opId, op.entity, op.entityId, op.action, JSON.stringify(op.payload), op.clientTs],
  );
}

export class OutboxRepository {
  constructor(private readonly db: SqlDatabase) {}

  enqueue(op: NewOutboxOp): Promise<void> {
    return enqueueOp(this.db, op);
  }

  async listPending(limit: number): Promise<OutboxOp[]> {
    const rows = await this.db.getAllAsync<OutboxRow>(
      `SELECT * FROM outbox WHERE status = 'pending' ORDER BY client_ts, rowid LIMIT ?`,
      [limit],
    );
    return rows.map((r) => ({
      opId: r.op_id,
      entity: r.entity,
      entityId: r.entity_id,
      action: r.action,
      payload: JSON.parse(r.payload) as OutboxPayload,
      clientTs: r.client_ts,
      status: r.status,
      retryCount: r.retry_count,
    }));
  }

  async markDone(opId: string): Promise<void> {
    await this.db.runAsync('DELETE FROM outbox WHERE op_id = ?', [opId]);
  }

  /** Permanent refusal by the server: park the op, do not retry automatically. */
  async markFailed(opId: string): Promise<void> {
    await this.db.runAsync("UPDATE outbox SET status = 'failed' WHERE op_id = ?", [opId]);
  }

  async recordFailure(opId: string, maxRetries: number): Promise<void> {
    await this.db.runAsync(
      `UPDATE outbox
       SET retry_count = retry_count + 1,
           status = CASE WHEN retry_count + 1 >= ? THEN 'failed' ELSE 'pending' END
       WHERE op_id = ?`,
      [maxRetries, opId],
    );
  }

  async retryFailed(): Promise<void> {
    await this.db.runAsync(
      `UPDATE outbox SET status = 'pending', retry_count = 0 WHERE status = 'failed'`,
    );
  }

  async countByStatus(status: OutboxStatus): Promise<number> {
    const row = await this.db.getFirstAsync<{ n: number }>(
      'SELECT COUNT(*) AS n FROM outbox WHERE status = ?',
      [status],
    );
    return row?.n ?? 0;
  }
}
