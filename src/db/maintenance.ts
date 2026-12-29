import type { SqlDatabase } from './database';

const ALL_TABLES = [
  'list_items',
  'list_members',
  'lists',
  'profiles',
  'outbox',
  'sync_state',
] as const;

export async function clearLocalData(db: SqlDatabase): Promise<void> {
  await db.withTransactionAsync(async () => {
    for (const t of ALL_TABLES) await db.runAsync(`DELETE FROM ${t}`);
  });
}

/** Local data belongs to one account: anything left by another (or unknown) user is wiped. */
export async function prepareDbForUser(db: SqlDatabase, userId: string): Promise<void> {
  const row = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM sync_state WHERE key = 'user_id'",
  );
  if (row?.value === userId) return;
  await clearLocalData(db);
  await db.runAsync("INSERT INTO sync_state (key, value) VALUES ('user_id', ?)", [userId]);
}
