import type { AuthService, AuthSession, SignUpResult } from '../services/api/types';
import { ApiError } from '../services/api/types';
import type { UserRuntime } from '../services/session/UserRuntime';
import { createSessionStore } from './session';

const alice: AuthSession = { userId: 'u1', email: 'a@x.fr' };

function setup(opts: { session?: AuthSession | null } = {}) {
  let listener: (s: AuthSession | null) => void = () => {};
  const auth = {
    getSession: jest.fn(async () => opts.session ?? null),
    signIn: jest.fn(async () => alice),
    signUp: jest.fn(async (): Promise<SignUpResult> => ({ status: 'confirmation_required' })),
    confirmEmail: jest.fn(async (_code: string) => alice),
    signOut: jest.fn(async () => {}),
    onAuthStateChange: jest.fn((l: typeof listener) => {
      listener = l;
      return () => {};
    }),
  };
  const runtime = { shutdown: jest.fn(async () => {}) } as unknown as UserRuntime;
  const openRuntime = jest.fn(async () => runtime);
  const store = createSessionStore({ auth: auth as unknown as AuthService, openRuntime });
  return { store, auth, runtime, openRuntime, emit: (s: AuthSession | null) => listener(s) };
}

describe('session store', () => {
  it('starts loading and becomes signedOut without a stored session', async () => {
    const t = setup();
    expect(t.store.getState().status).toBe('loading');
    await t.store.getState().init();
    expect(t.store.getState().status).toBe('signedOut');
    expect(t.openRuntime).not.toHaveBeenCalled();
  });

  it('restores a stored session and opens the runtime', async () => {
    const t = setup({ session: alice });
    await t.store.getState().init();
    expect(t.store.getState()).toMatchObject({ status: 'signedIn', session: alice });
    expect(t.store.getState().runtime).toBe(t.runtime);
  });

  it('signIn opens the runtime exactly once even if the auth listener fires too', async () => {
    const t = setup();
    await t.store.getState().init();
    await t.store.getState().signIn('A@x.fr ', 'password1');
    t.emit(alice);
    await Promise.resolve();
    expect(t.auth.signIn).toHaveBeenCalledWith('a@x.fr', 'password1');
    expect(t.openRuntime).toHaveBeenCalledTimes(1);
    expect(t.store.getState().status).toBe('signedIn');
  });

  it('shows a clear message for wrong credentials', async () => {
    const t = setup();
    t.auth.signIn.mockRejectedValueOnce(new ApiError('invalid_credentials'));
    await t.store.getState().init();
    await t.store.getState().signIn('a@x.fr', 'password1');
    expect(t.store.getState().status).toBe('signedOut');
    expect(t.store.getState().error).toMatch(/incorrect/i);
  });

  it('shows a network message when offline', async () => {
    const t = setup();
    t.auth.signIn.mockRejectedValueOnce(new ApiError('network'));
    await t.store.getState().init();
    await t.store.getState().signIn('a@x.fr', 'password1');
    expect(t.store.getState().error).toMatch(/réseau/i);
  });

  it('validates input before calling the backend', async () => {
    const t = setup();
    await t.store.getState().init();
    await t.store.getState().signIn('not-an-email', 'password1');
    expect(t.store.getState().error).toBeTruthy();
    await t.store.getState().signUp('a@x.fr', 'short');
    expect(t.store.getState().error).toMatch(/8 caractères/);
    expect(t.auth.signIn).not.toHaveBeenCalled();
    expect(t.auth.signUp).not.toHaveBeenCalled();
  });

  it('signUp asks to verify the email and stays signed out', async () => {
    const t = setup();
    await t.store.getState().init();
    await t.store.getState().signUp('a@x.fr', 'password1');
    expect(t.store.getState().notice).toMatch(/Vérifiez votre email/);
    expect(t.store.getState().status).toBe('signedOut');
    expect(t.openRuntime).not.toHaveBeenCalled();
  });

  it('signUp signs in directly when the backend returns a session', async () => {
    const t = setup();
    t.auth.signUp.mockResolvedValueOnce({ status: 'signed_in', session: alice });
    await t.store.getState().init();
    await t.store.getState().signUp('a@x.fr', 'password1');
    expect(t.store.getState().status).toBe('signedIn');
  });

  it('signUp tells the user to sign in when the account already exists', async () => {
    const t = setup();
    t.auth.signUp.mockRejectedValueOnce(new ApiError('email_taken'));
    await t.store.getState().init();
    await t.store.getState().signUp('a@x.fr', 'password1');
    expect(t.store.getState().error).toMatch(/compte existe déjà.*Connectez-vous/);
    expect(t.store.getState().notice).toBeNull();
    expect(t.store.getState().status).toBe('signedOut');
  });

  it('confirmEmail signs the user in from the link code', async () => {
    const t = setup();
    await t.store.getState().init();
    await t.store.getState().confirmEmail('code-1');
    expect(t.auth.confirmEmail).toHaveBeenCalledWith('code-1');
    expect(t.store.getState()).toMatchObject({ status: 'signedIn', session: alice });
  });

  it('confirmEmail with a bad link asks the user to sign in instead', async () => {
    const t = setup();
    t.auth.confirmEmail.mockRejectedValueOnce(new ApiError('link_invalid'));
    await t.store.getState().init();
    await t.store.getState().confirmEmail('stale');
    expect(t.store.getState().error).toMatch(/lien.*invalide ou expiré.*connecter/i);
    expect(t.store.getState().status).toBe('signedOut');
  });

  it('signUp explains when the email rate limit is reached', async () => {
    const t = setup();
    t.auth.signUp.mockRejectedValueOnce(new ApiError('rate_limited'));
    await t.store.getState().init();
    await t.store.getState().signUp('a@x.fr', 'password1');
    expect(t.store.getState().error).toMatch(/trop de demandes.*réessayez/i);
  });

  it('signOut flushes and wipes local data then signs out', async () => {
    const t = setup({ session: alice });
    await t.store.getState().init();
    await t.store.getState().signOut();
    expect(t.runtime.shutdown).toHaveBeenCalledWith({ wipe: true });
    expect(t.auth.signOut).toHaveBeenCalled();
    expect(t.store.getState()).toMatchObject({ status: 'signedOut', session: null, runtime: null });
  });

  it('reacts to a sign-out coming from the auth layer (expired refresh token)', async () => {
    const t = setup({ session: alice });
    await t.store.getState().init();
    t.emit(null);
    await new Promise((r) => setTimeout(r, 0));
    expect(t.runtime.shutdown).toHaveBeenCalledWith({ wipe: true });
    expect(t.store.getState().status).toBe('signedOut');
  });
});
