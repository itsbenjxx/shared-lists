import { listNameSchema, type Role } from '../../core/validation';
import type { RuntimeDeps } from '../../core/runtime';
import type { SqlDatabase } from '../database';
import { enqueueOp } from './outbox';

export interface ShoppingList {
  id: string;
  name: string;
  ownerId: string;
  role: Role;
}

export class ListsRepository {
  constructor(
    private readonly db: SqlDatabase,
    private readonly deps: RuntimeDeps,
  ) {}

  async listForUser(userId: string): Promise<ShoppingList[]> {
    const rows = await this.db.getAllAsync<{
      id: string;
      name: string;
      owner_id: string;
      role: Role;
    }>(
      `SELECT l.id, l.name, l.owner_id, m.role
       FROM lists l
       JOIN list_members m ON m.list_id = l.id AND m.user_id = ? AND m.deleted_at IS NULL
       WHERE l.deleted_at IS NULL
       ORDER BY l.created_at, l.rowid`,
      [userId],
    );
    return rows.map((r) => ({ id: r.id, name: r.name, ownerId: r.owner_id, role: r.role }));
  }

  /** The owner member row is also created server-side by a trigger; pulling it back is a no-op. */
  async createList(userId: string, rawName: string): Promise<string> {
    const name = listNameSchema.parse(rawName);
    const id = this.deps.newId();
    const now = this.deps.now();
    await this.db.withTransactionAsync(async () => {
      await this.db.runAsync(
        'INSERT INTO lists (id, name, owner_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
        [id, name, userId, now, now],
      );
      await this.db.runAsync(
        `INSERT INTO list_members (list_id, user_id, role, created_at, updated_at)
         VALUES (?, ?, 'owner', ?, ?)`,
        [id, userId, now, now],
      );
      await enqueueOp(this.db, {
        opId: this.deps.newId(),
        entity: 'lists',
        entityId: id,
        action: 'insert',
        payload: { id, name, owner_id: userId },
        clientTs: now,
      });
    });
    return id;
  }

  async softDelete(id: string): Promise<void> {
    const now = this.deps.now();
    await this.db.withTransactionAsync(async () => {
      await this.db.runAsync('UPDATE lists SET deleted_at = ?, updated_at = ? WHERE id = ?', [
        now,
        now,
        id,
      ]);
      await enqueueOp(this.db, {
        opId: this.deps.newId(),
        entity: 'lists',
        entityId: id,
        action: 'update',
        payload: { id, deleted_at: now },
        clientTs: now,
      });
    });
  }
}
