import { createStore } from 'zustand/vanilla';
import { emailSchema, passwordSchema } from '../core/validation';
import {
  ApiError,
  type ApiErrorCode,
  type AuthService,
  type AuthSession,
} from '../services/api/types';
import type { UserRuntime } from '../services/session/UserRuntime';

export interface SessionState {
  status: 'loading' | 'signedOut' | 'signedIn';
  session: AuthSession | null;
  runtime: UserRuntime | null;
  error: string | null;
  notice: string | null;
  init(): Promise<void>;
  signIn(email: string, password: string): Promise<void>;
  signUp(email: string, password: string): Promise<void>;
  confirmEmail(code: string): Promise<void>;
  signOut(): Promise<void>;
}

export interface SessionDeps {
  auth: AuthService;
  openRuntime(session: AuthSession): Promise<UserRuntime>;
}

const MESSAGES: Record<ApiErrorCode, string> = {
  network: 'Connexion impossible. Vérifiez votre réseau.',
  invalid_credentials: 'Email ou mot de passe incorrect.',
  email_taken: 'Un compte existe déjà avec cet email. Connectez-vous.',
  invite_failed: "Invitation impossible. Vérifiez l'adresse email.",
  rate_limited: 'Trop de demandes. Réessayez dans quelques minutes.',
  link_invalid: 'Lien invalide ou expiré. Essayez de vous connecter.',
  unknown: 'Une erreur est survenue. Réessayez.',
};

export const messageFor = (e: unknown): string =>
  MESSAGES[e instanceof ApiError ? e.code : 'unknown'];

export function createSessionStore(deps: SessionDeps) {
  let activation: Promise<void> | null = null;
  let listening = false;

  const store = createStore<SessionState>((set, get) => {
    async function activate(session: AuthSession): Promise<void> {
      const current = get();
      if (current.runtime && current.session?.userId === session.userId) return;
      activation ??= (async () => {
        const runtime = await deps.openRuntime(session);
        set({ status: 'signedIn', session, runtime, error: null, notice: null });
      })().finally(() => {
        activation = null;
      });
      return activation;
    }

    async function deactivate(): Promise<void> {
      const runtime = get().runtime;
      set({ status: 'signedOut', session: null, runtime: null });
      await runtime?.shutdown({ wipe: true });
    }

    async function authenticate(
      action: () => Promise<AuthSession | null>,
      email: string,
      password: string,
      passwordRule: typeof passwordSchema | null,
    ): Promise<void> {
      set({ error: null, notice: null });
      const e = emailSchema.safeParse(email);
      if (!e.success) return set({ error: 'Adresse email invalide.' });
      if (!password) return set({ error: 'Saisissez votre mot de passe.' });
      if (passwordRule && !passwordRule.safeParse(password).success) {
        return set({ error: 'Le mot de passe doit contenir au moins 8 caractères.' });
      }
      try {
        const session = await action();
        if (session) await activate(session);
      } catch (err) {
        set({ error: messageFor(err) });
      }
    }

    return {
      status: 'loading',
      session: null,
      runtime: null,
      error: null,
      notice: null,

      async init() {
        if (!listening) {
          listening = true;
          deps.auth.onAuthStateChange((session) => {
            if (session) void activate(session).catch(() => undefined);
            else if (get().runtime) void deactivate();
          });
        }
        try {
          const session = await deps.auth.getSession();
          if (session) await activate(session);
          else set({ status: 'signedOut' });
        } catch {
          set({ status: 'signedOut', error: MESSAGES.unknown });
        }
      },

      signIn: (email, password) =>
        authenticate(
          () => deps.auth.signIn(emailSchema.parse(email), password),
          email,
          password,
          null,
        ),

      signUp: (email, password) =>
        authenticate(
          async () => {
            const result = await deps.auth.signUp(emailSchema.parse(email), password);
            if (result.status === 'signed_in') return result.session;
            set({ notice: 'Vérifiez votre email pour confirmer votre inscription.' });
            return null;
          },
          email,
          password,
          passwordSchema,
        ),

      async confirmEmail(code) {
        set({ error: null, notice: null });
        try {
          await activate(await deps.auth.confirmEmail(code));
        } catch (err) {
          set({ error: messageFor(err) });
        }
      },

      async signOut() {
        await deactivate();
        try {
          await deps.auth.signOut();
        } catch (err) {
          set({ error: messageFor(err) });
        }
      },
    };
  });

  return store;
}

export type SessionStore = ReturnType<typeof createSessionStore>;
