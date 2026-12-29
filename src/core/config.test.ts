import { parseConfig } from './config';

describe('parseConfig', () => {
  const valid = {
    EXPO_PUBLIC_SUPABASE_URL: 'https://abc.supabase.co',
    EXPO_PUBLIC_SUPABASE_ANON_KEY: 'anon-key',
  };

  it('returns typed config for valid env', () => {
    expect(parseConfig(valid)).toEqual({
      supabaseUrl: 'https://abc.supabase.co',
      supabaseAnonKey: 'anon-key',
    });
  });

  it('works without URL.canParse (missing in the React Native runtime)', () => {
    const original = URL.canParse;
    // @ts-expect-error simulate Hermes/React Native, which does not implement canParse
    URL.canParse = undefined;
    try {
      expect(parseConfig(valid).supabaseUrl).toBe('https://abc.supabase.co');
      expect(() => parseConfig({ ...valid, EXPO_PUBLIC_SUPABASE_URL: 'https://' })).toThrow(
        /EXPO_PUBLIC_SUPABASE_URL/,
      );
    } finally {
      URL.canParse = original;
    }
  });

  it('throws a clear error when a variable is missing', () => {
    expect(() => parseConfig({ EXPO_PUBLIC_SUPABASE_URL: valid.EXPO_PUBLIC_SUPABASE_URL })).toThrow(
      /EXPO_PUBLIC_SUPABASE_ANON_KEY/,
    );
  });

  it('rejects an empty value', () => {
    expect(() => parseConfig({ ...valid, EXPO_PUBLIC_SUPABASE_URL: '' })).toThrow(
      /EXPO_PUBLIC_SUPABASE_URL/,
    );
  });

  it('rejects a non-https URL', () => {
    expect(() =>
      parseConfig({ ...valid, EXPO_PUBLIC_SUPABASE_URL: 'http://abc.supabase.co' }),
    ).toThrow(/EXPO_PUBLIC_SUPABASE_URL/);
  });

  it('does not leak the key value in the error', () => {
    try {
      parseConfig({ ...valid, EXPO_PUBLIC_SUPABASE_URL: 'nope' });
    } catch (e) {
      expect(String(e)).not.toContain('anon-key');
    }
  });
});
