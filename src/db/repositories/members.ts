import type { Role } from '../../core/validation';
import type { RuntimeDeps } from '../../core/runtime';
import type { SqlDatabase } from '../database';
import { enqueueOp } from './outbox';

export interface Member {
  userId: string;
  email: string;
  role: Role;
}

export class MembersRepository {
  constructor(
    private readonly db: SqlDatabase,
    private readonly deps: RuntimeDeps,
  ) {}

  async listMembers(listId: string): Promise<Member[]> {
    const rows = await this.db.getAllAsync<{ user_id: string; email: string | null; role: Role }>(
      `SELECT m.user_id, p.email, m.role
       FROM list_members m
       LEFT JOIN profiles p ON p.id = m.user_id
       WHERE m.list_id = ? AND m.deleted_at IS NULL
       ORDER BY m.created_at, m.rowid`,
      [listId],
    );
    return rows.map((r) => ({ userId: r.user_id, email: r.email ?? '', role: r.role }));
  }

  async removeMember(listId: string, userId: string): Promise<void> {
    const now = this.deps.now();
    await this.db.withTransactionAsync(async () => {
      await this.db.runAsync(
        'UPDATE list_members SET deleted_at = ?, updated_at = ? WHERE list_id = ? AND user_id = ?',
        [now, now, listId, userId],
      );
      await enqueueOp(this.db, {
        opId: this.deps.newId(),
        entity: 'list_members',
        entityId: `${listId}:${userId}`,
        action: 'update',
        payload: { list_id: listId, user_id: userId, deleted_at: now },
        clientTs: now,
      });
    });
  }
}
