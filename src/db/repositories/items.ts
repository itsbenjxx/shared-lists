import { itemNameSchema } from '../../core/validation';
import type { RuntimeDeps } from '../../core/runtime';
import type { SqlDatabase } from '../database';
import { enqueueOp } from './outbox';

export interface Item {
  id: string;
  listId: string;
  name: string;
  checked: boolean;
}

export class ItemsRepository {
  constructor(
    private readonly db: SqlDatabase,
    private readonly deps: RuntimeDeps,
  ) {}

  async listItems(listId: string): Promise<Item[]> {
    const rows = await this.db.getAllAsync<{
      id: string;
      list_id: string;
      name: string;
      checked: number;
    }>(
      `SELECT id, list_id, name, checked FROM list_items
       WHERE list_id = ? AND deleted_at IS NULL ORDER BY created_at, rowid`,
      [listId],
    );
    return rows.map((r) => ({
      id: r.id,
      listId: r.list_id,
      name: r.name,
      checked: r.checked === 1,
    }));
  }

  async addItem(listId: string, userId: string, rawName: string): Promise<string> {
    const name = itemNameSchema.parse(rawName);
    const id = this.deps.newId();
    const now = this.deps.now();
    await this.db.withTransactionAsync(async () => {
      await this.db.runAsync(
        `INSERT INTO list_items (id, list_id, name, checked, created_by, created_at, updated_at)
         VALUES (?, ?, ?, 0, ?, ?, ?)`,
        [id, listId, name, userId, now, now],
      );
      await enqueueOp(this.db, {
        opId: this.deps.newId(),
        entity: 'list_items',
        entityId: id,
        action: 'insert',
        payload: { id, list_id: listId, name, checked: false, created_by: userId },
        clientTs: now,
      });
    });
    return id;
  }

  async setChecked(id: string, checked: boolean): Promise<void> {
    const now = this.deps.now();
    await this.db.withTransactionAsync(async () => {
      await this.db.runAsync('UPDATE list_items SET checked = ?, updated_at = ? WHERE id = ?', [
        checked ? 1 : 0,
        now,
        id,
      ]);
      await enqueueOp(this.db, {
        opId: this.deps.newId(),
        entity: 'list_items',
        entityId: id,
        action: 'update',
        payload: { id, checked },
        clientTs: now,
      });
    });
  }

  async softDelete(id: string): Promise<void> {
    const now = this.deps.now();
    await this.db.withTransactionAsync(async () => {
      await this.db.runAsync('UPDATE list_items SET deleted_at = ?, updated_at = ? WHERE id = ?', [
        now,
        now,
        id,
      ]);
      await enqueueOp(this.db, {
        opId: this.deps.newId(),
        entity: 'list_items',
        entityId: id,
        action: 'update',
        payload: { id, deleted_at: now },
        clientTs: now,
      });
    });
  }
}
