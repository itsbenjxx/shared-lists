import type { Role } from '../../core/validation';
import type { RemoteChanges } from '../../db/repositories/remoteApply';
import type { OutboxOp } from '../../db/repositories/outbox';

export type Unsubscribe = () => void;

export type ApiErrorCode =
  | 'network' // transient: offline, timeout, 5xx. Never counted against an op.
  | 'invalid_credentials'
  | 'email_taken'
  | 'invite_failed'
  | 'rate_limited' // auth emails/requests throttled by the backend: retry later
  | 'link_invalid' // confirmation link expired, already used, or opened on another device
  | 'unknown';

export class ApiError extends Error {
  constructor(
    readonly code: ApiErrorCode,
    message?: string,
  ) {
    super(message ?? code);
    this.name = 'ApiError';
  }
}

// ---------------------------------------------------------------- Auth

export interface AuthSession {
  userId: string;
  email: string;
}

export type SignUpResult =
  { status: 'signed_in'; session: AuthSession } | { status: 'confirmation_required' };

export interface AuthService {
  getSession(): Promise<AuthSession | null>;
  signIn(email: string, password: string): Promise<AuthSession>;
  signUp(email: string, password: string): Promise<SignUpResult>;
  /** Completes sign-up from the one-time code carried by the confirmation link. */
  confirmEmail(code: string): Promise<AuthSession>;
  signOut(): Promise<void>;
  onAuthStateChange(listener: (session: AuthSession | null) => void): Unsubscribe;
}

// ---------------------------------------------------------------- Sync

export type PushResult = { opId: string; status: 'ok' | 'rejected' };

export interface PullResult {
  changes: RemoteChanges;
  /** Server-side high-water mark (max updated_at seen). Pass it back (minus overlap) as `since`. */
  cursor: string | null;
}

/**
 * Remote sync backend. Semantics every adapter (Supabase, future NestJS) must honor:
 * - push: ops are applied idempotently per opId/primary key. `insert` of an existing id is a
 *   no-op success. `update` applies the payload (minus key columns) to the row.
 *   A permanent refusal (permission, validation) yields status 'rejected'.
 *   A transient failure throws ApiError('network').
 * - pull: rows with updated_at >= since (null = everything), tombstones included.
 * - subscribe: calls onChange when remote data may have changed (a pull should follow).
 */
export interface SyncRemote {
  push(ops: OutboxOp[]): Promise<PushResult[]>;
  pull(since: string | null): Promise<PullResult>;
  subscribe(onChange: () => void): Unsubscribe;
}

/** Online-only action, kept apart from SyncRemote (interface segregation). */
export interface InviteService {
  inviteMember(listId: string, email: string, role: Exclude<Role, 'owner'>): Promise<void>;
}
