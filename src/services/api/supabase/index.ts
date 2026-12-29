import type { AppConfig } from '../../../core/config';
import type { AuthService, InviteService, SyncRemote } from '../types';
import { createSupabaseClient } from './client';
import { SupabaseAuthService } from './SupabaseAuthService';
import { SupabaseInviteService } from './SupabaseInviteService';
import { SupabaseSyncRemote } from './SupabaseSyncRemote';

export interface BackendServices {
  auth: AuthService;
  remote: SyncRemote;
  invite: InviteService;
  /** Token auto-refresh must only run while the app is in the foreground. */
  setAppActive(active: boolean): void;
}

/** Single entry point to the Supabase backend. A NestJS backend would expose the same shape. */
export function createSupabaseServices(
  config: AppConfig,
  options: { emailRedirectTo?: string } = {},
): BackendServices {
  const client = createSupabaseClient(config);
  return {
    auth: new SupabaseAuthService(client, options),
    remote: new SupabaseSyncRemote(client),
    invite: new SupabaseInviteService(client),
    setAppActive(active) {
      if (active) void client.auth.startAutoRefresh();
      else void client.auth.stopAutoRefresh();
    },
  };
}
