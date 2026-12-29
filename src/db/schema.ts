/** Ordered, append-only local migrations. user_version = number of applied migrations. */
export const MIGRATIONS: string[] = [
  `
  CREATE TABLE profiles (
    id TEXT PRIMARY KEY NOT NULL,
    email TEXT NOT NULL,
    display_name TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE lists (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE TABLE list_members (
    list_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    PRIMARY KEY (list_id, user_id)
  );
  CREATE TABLE list_items (
    id TEXT PRIMARY KEY NOT NULL,
    list_id TEXT NOT NULL,
    name TEXT NOT NULL,
    checked INTEGER NOT NULL DEFAULT 0,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE INDEX list_items_list_idx ON list_items (list_id);
  CREATE TABLE outbox (
    op_id TEXT PRIMARY KEY NOT NULL,
    entity TEXT NOT NULL CHECK (entity IN ('lists', 'list_members', 'list_items')),
    entity_id TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('insert', 'update')),
    payload TEXT NOT NULL,
    client_ts TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'failed')),
    retry_count INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE sync_state (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  );
  `,
];

export type SyncTable = 'profiles' | 'lists' | 'list_members' | 'list_items';

interface TableSpec {
  keys: string[];
  columns: string[];
  booleans: string[];
}

/** Whitelist used to build SQL: table/column names never come from external input. */
export const SYNC_TABLES: Record<SyncTable, TableSpec> = {
  profiles: {
    keys: ['id'],
    columns: ['id', 'email', 'display_name', 'created_at', 'updated_at'],
    booleans: [],
  },
  lists: {
    keys: ['id'],
    columns: ['id', 'name', 'owner_id', 'created_at', 'updated_at', 'deleted_at'],
    booleans: [],
  },
  list_members: {
    keys: ['list_id', 'user_id'],
    columns: ['list_id', 'user_id', 'role', 'created_at', 'updated_at', 'deleted_at'],
    booleans: [],
  },
  list_items: {
    keys: ['id'],
    columns: [
      'id',
      'list_id',
      'name',
      'checked',
      'created_by',
      'created_at',
      'updated_at',
      'deleted_at',
    ],
    booleans: ['checked'],
  },
};
