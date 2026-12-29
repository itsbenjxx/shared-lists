import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import type { AppConfig } from '../../../core/config';
import { ChunkedSecureStorage } from './secureStorage';

/** The only place that builds a Supabase client. Sessions live in the OS keychain/keystore. */
export function createSupabaseClient(config: AppConfig): SupabaseClient {
  return createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: {
      storage: new ChunkedSecureStorage(SecureStore),
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
      // Email links carry a one-time code bound to this device instead of raw tokens.
      flowType: 'pkce',
    },
  });
}
