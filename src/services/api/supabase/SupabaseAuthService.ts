import type { Session, SupabaseClient } from '@supabase/supabase-js';
import {
  ApiError,
  type AuthService,
  type AuthSession,
  type SignUpResult,
  type Unsubscribe,
} from '../types';
import { toApiError } from './errors';

function toSession(session: Session | null): AuthSession | null {
  return session ? { userId: session.user.id, email: session.user.email ?? '' } : null;
}

export class SupabaseAuthService implements AuthService {
  constructor(
    private readonly client: SupabaseClient,
    private readonly options: { emailRedirectTo?: string } = {},
  ) {}

  async getSession(): Promise<AuthSession | null> {
    const { data, error } = await this.client.auth.getSession();
    if (error) throw toApiError(error);
    return toSession(data.session);
  }

  async signIn(email: string, password: string): Promise<AuthSession> {
    const { data, error } = await this.client.auth.signInWithPassword({ email, password });
    if (error) throw toApiError(error);
    const session = toSession(data.session);
    if (!session) throw new ApiError('unknown');
    return session;
  }

  async signUp(email: string, password: string): Promise<SignUpResult> {
    const { data, error } = await this.client.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: this.options.emailRedirectTo },
    });
    // With email confirmation on, Supabase hides existing accounts (no error, no session), which
    // already maps to confirmation_required below. It only reports this error when confirmation
    // is off, where nothing is hidden anyway.
    if (error?.code === 'user_already_exists') throw new ApiError('email_taken');
    if (error) throw toApiError(error);
    const session = toSession(data.session);
    return session ? { status: 'signed_in', session } : { status: 'confirmation_required' };
  }

  async confirmEmail(code: string): Promise<AuthSession> {
    const { data, error } = await this.client.auth.exchangeCodeForSession(code);
    if (error) {
      const mapped = toApiError(error);
      throw mapped.code === 'network' ? mapped : new ApiError('link_invalid');
    }
    const session = toSession(data.session);
    if (!session) throw new ApiError('link_invalid');
    return session;
  }

  async signOut(): Promise<void> {
    const { error } = await this.client.auth.signOut();
    if (error) throw toApiError(error);
  }

  onAuthStateChange(listener: (session: AuthSession | null) => void): Unsubscribe {
    const { data } = this.client.auth.onAuthStateChange((_event, session) => {
      listener(toSession(session));
    });
    return () => data.subscription.unsubscribe();
  }
}
