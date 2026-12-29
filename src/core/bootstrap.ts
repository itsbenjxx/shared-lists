import NetInfo from '@react-native-community/netinfo';
import * as Crypto from 'expo-crypto';
import * as Linking from 'expo-linking';
import { openDatabaseAsync } from 'expo-sqlite';
import { fromExpoSqlite } from '../db/expoSqlite';
import { SerializedDatabase } from '../db/serialized';
import { createSupabaseServices } from '../services/api/supabase';
import { openUserRuntime } from '../services/session/UserRuntime';
import type { NetworkMonitor } from '../services/sync/SyncCoordinator';
import { useDataStore } from '../store/data';
import { createSessionStore, type SessionStore } from '../store/session';
import { loadConfig } from './config';

const network: NetworkMonitor = {
  subscribe: (listener) =>
    NetInfo.addEventListener((state) =>
      listener(state.isConnected === true && state.isInternetReachable !== false),
    ),
};

export type Bootstrap =
  | { ok: true; sessionStore: SessionStore; setAppActive(active: boolean): void }
  | { ok: false; error: string };

let cached: Bootstrap | null = null;

/** Composition root: the only place that wires concrete adapters to the app. */
export function bootstrap(): Bootstrap {
  if (cached) return cached;
  try {
    const backend = createSupabaseServices(loadConfig(), {
      emailRedirectTo: Linking.createURL('auth/callback'),
    });
    const dbPromise = openDatabaseAsync('sharedlists.db').then(async (raw) => {
      await raw.execAsync('PRAGMA journal_mode = WAL');
      return new SerializedDatabase(fromExpoSqlite(raw));
    });
    const sessionStore = createSessionStore({
      auth: backend.auth,
      openRuntime: async (session) =>
        openUserRuntime({
          db: await dbPromise,
          userId: session.userId,
          remote: backend.remote,
          invite: backend.invite,
          network,
          deps: { newId: () => Crypto.randomUUID(), now: () => new Date().toISOString() },
          onDataChanged: () => useDataStore.getState().bump(),
          onSyncStatus: (status) => useDataStore.getState().setSyncStatus(status),
        }),
    });
    cached = { ok: true, sessionStore, setAppActive: backend.setAppActive };
  } catch (e) {
    cached = { ok: false, error: e instanceof Error ? e.message : 'Configuration invalide' };
  }
  return cached;
}
