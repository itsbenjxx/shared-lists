import type { SupabaseClient } from '@supabase/supabase-js';
import { ApiError } from '../types';
import { SupabaseAuthService } from './SupabaseAuthService';

const user = { id: 'u1', email: 'a@x.fr' };
const session = { user };

function make(auth: Record<string, unknown>, emailRedirectTo?: string) {
  return new SupabaseAuthService({ auth } as unknown as SupabaseClient, { emailRedirectTo });
}

describe('SupabaseAuthService', () => {
  it('getSession maps the Supabase session, or null', async () => {
    const some = make({ getSession: async () => ({ data: { session }, error: null }) });
    expect(await some.getSession()).toEqual({ userId: 'u1', email: 'a@x.fr' });
    const none = make({ getSession: async () => ({ data: { session: null }, error: null }) });
    expect(await none.getSession()).toBeNull();
  });

  it('signIn returns the session and passes the credentials through', async () => {
    const signInWithPassword = jest.fn(async () => ({ data: { session, user }, error: null }));
    const svc = make({ signInWithPassword });
    expect(await svc.signIn('a@x.fr', 'secret-pw')).toEqual({ userId: 'u1', email: 'a@x.fr' });
    expect(signInWithPassword).toHaveBeenCalledWith({ email: 'a@x.fr', password: 'secret-pw' });
  });

  it('signIn maps bad credentials to invalid_credentials', async () => {
    const svc = make({
      signInWithPassword: async () => ({
        data: { session: null },
        error: { name: 'AuthApiError', code: 'invalid_credentials', status: 400, message: 'x' },
      }),
    });
    await expect(svc.signIn('a@x.fr', 'bad')).rejects.toMatchObject({
      code: 'invalid_credentials',
    });
  });

  it('signIn maps fetch failures to network', async () => {
    const svc = make({
      signInWithPassword: async () => ({
        data: { session: null },
        error: { name: 'AuthRetryableFetchError', status: 0, message: 'Network request failed' },
      }),
    });
    await expect(svc.signIn('a@x.fr', 'pw')).rejects.toMatchObject({ code: 'network' });
  });

  it('error messages never contain the password', async () => {
    const svc = make({
      signInWithPassword: async () => ({
        data: { session: null },
        error: { name: 'AuthApiError', status: 500, message: 'boom secret-pw' },
      }),
    });
    const err = await svc.signIn('a@x.fr', 'secret-pw').catch((e: ApiError) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(String((err as ApiError).message)).not.toContain('secret-pw');
  });

  it('signUp signs in when a session is returned', async () => {
    const svc = make({ signUp: async () => ({ data: { session, user }, error: null }) });
    expect(await svc.signUp('a@x.fr', 'password1')).toEqual({
      status: 'signed_in',
      session: { userId: 'u1', email: 'a@x.fr' },
    });
  });

  it('signUp asks for email confirmation when there is no session', async () => {
    const svc = make({ signUp: async () => ({ data: { session: null, user }, error: null }) });
    expect(await svc.signUp('a@x.fr', 'password1')).toEqual({ status: 'confirmation_required' });
  });

  it('signUp sends the confirmation link back to the app', async () => {
    const signUp = jest.fn(async () => ({ data: { session: null, user }, error: null }));
    await make({ signUp }, 'sharedlists://auth/callback').signUp('a@x.fr', 'password1');
    expect(signUp).toHaveBeenCalledWith({
      email: 'a@x.fr',
      password: 'password1',
      options: { emailRedirectTo: 'sharedlists://auth/callback' },
    });
  });

  it('confirmEmail exchanges the link code for a session', async () => {
    const exchangeCodeForSession = jest.fn(async () => ({ data: { session, user }, error: null }));
    const svc = make({ exchangeCodeForSession });
    expect(await svc.confirmEmail('code-1')).toEqual({ userId: 'u1', email: 'a@x.fr' });
    expect(exchangeCodeForSession).toHaveBeenCalledWith('code-1');
  });

  it('confirmEmail maps a rejected code to link_invalid and a network failure to network', async () => {
    const bad = make({
      exchangeCodeForSession: async () => ({
        data: { session: null },
        error: { name: 'AuthApiError', code: 'flow_state_not_found', status: 404, message: 'x' },
      }),
    });
    await expect(bad.confirmEmail('c')).rejects.toMatchObject({ code: 'link_invalid' });
    const offline = make({
      exchangeCodeForSession: async () => ({
        data: { session: null },
        error: { name: 'AuthRetryableFetchError', status: 0, message: 'x' },
      }),
    });
    await expect(offline.confirmEmail('c')).rejects.toMatchObject({ code: 'network' });
  });

  it('signUp maps the email rate limit (HTTP 429) to rate_limited, not network', async () => {
    const svc = make({
      signUp: async () => ({
        data: { session: null, user: null },
        error: {
          name: 'AuthApiError',
          code: 'over_email_send_rate_limit',
          status: 429,
          message: 'x',
        },
      }),
    });
    await expect(svc.signUp('a@x.fr', 'password1')).rejects.toMatchObject({
      code: 'rate_limited',
    });
  });

  it('signUp reports email_taken when Supabase says the user already exists', async () => {
    // Happens when email confirmation is disabled: Supabase does not hide existing accounts.
    // (With confirmation enabled it returns a session-less user without error: see test above.)
    const svc = make({
      signUp: async () => ({
        data: { session: null, user: null },
        error: { name: 'AuthApiError', code: 'user_already_exists', status: 422, message: 'x' },
      }),
    });
    await expect(svc.signUp('a@x.fr', 'password1')).rejects.toMatchObject({ code: 'email_taken' });
  });

  it('signOut delegates and surfaces failures as ApiError', async () => {
    const ok = make({ signOut: jest.fn(async () => ({ error: null })) });
    await expect(ok.signOut()).resolves.toBeUndefined();
    const ko = make({
      signOut: async () => ({ error: { name: 'AuthApiError', message: 'x', status: 500 } }),
    });
    await expect(ko.signOut()).rejects.toBeInstanceOf(ApiError);
  });

  it('onAuthStateChange forwards mapped sessions and unsubscribes', () => {
    const unsubscribe = jest.fn();
    let handler: (event: string, s: unknown) => void = () => {};
    const svc = make({
      onAuthStateChange: (h: typeof handler) => {
        handler = h;
        return { data: { subscription: { unsubscribe } } };
      },
    });
    const seen: unknown[] = [];
    const off = svc.onAuthStateChange((s) => seen.push(s));
    handler('SIGNED_IN', session);
    handler('SIGNED_OUT', null);
    expect(seen).toEqual([{ userId: 'u1', email: 'a@x.fr' }, null]);
    off();
    expect(unsubscribe).toHaveBeenCalled();
  });
});
