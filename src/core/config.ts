import { z } from 'zod';

const envSchema = z.object({
  EXPO_PUBLIC_SUPABASE_URL: z
    .string()
    .min(1)
    // No URL.canParse: React Native's URL implementation does not provide it.
    .refine((v) => /^https:\/\/[^\s/?#]+/.test(v), 'must be an https URL'),
  EXPO_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
});

export interface AppConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
}

/** Validates env vars. Error messages name the variables, never their values. */
export function parseConfig(env: Record<string, string | undefined>): AppConfig {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const details = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration (${details})`);
  }
  return {
    supabaseUrl: result.data.EXPO_PUBLIC_SUPABASE_URL,
    supabaseAnonKey: result.data.EXPO_PUBLIC_SUPABASE_ANON_KEY,
  };
}

/** Expo only inlines EXPO_PUBLIC_* when accessed statically, hence the explicit keys. */
export function loadConfig(): AppConfig {
  return parseConfig({
    EXPO_PUBLIC_SUPABASE_URL: process.env.EXPO_PUBLIC_SUPABASE_URL,
    EXPO_PUBLIC_SUPABASE_ANON_KEY: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
  });
}
