# CLAUDE.md

Behavioral guidelines to reduce common LLM coding mistakes. Merge with project-specific instructions as needed.

**Tradeoff:** These guidelines bias toward caution over speed. For trivial tasks, use judgment.

## 1. Think Before Coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

Before implementing:
- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them - don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

## 2. Simplicity First

**Minimum code that solves the problem. Nothing speculative.**

- No features beyond what was asked.
- No abstractions for single-use code (exception: repository/sync interfaces required to decouple Supabase from UI so NestJS can be plugged in later).
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

## 3. Surgical Changes

**Touch only what you must. Clean up only your own mess.**

When editing existing code:
- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it - don't delete it.

When your changes create orphans:
- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.

The test: Every changed line should trace directly to the user's request.

## 4. Goal-Driven Execution

**Define success criteria. Loop until verified.**

Transform tasks into verifiable goals:
- "Add validation" → "Write tests for invalid inputs, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"
- "Refactor X" → "Ensure tests pass before and after"

For multi-step tasks, state a brief plan:
```
1. [Step] → verify: [check]
2. [Step] → verify: [check]
3. [Step] → verify: [check]
```

Strong success criteria let you loop independently. Weak criteria ("make it work") require constant clarification.

## 5. Test-Driven Development (TDD)

**Red → Green → Refactor. Never write production behavior before a failing test.**

- Write a failing test first for every new behavior or bugfix, then write the minimal code to make it pass, then clean up while keeping tests green.
- Cover happy paths, edge cases (offline mode, duplicate `op_id`, soft deletes, conflict resolution), and invalid/error cases.
- Keep unit tests deterministic and isolated from external I/O; mock Supabase/network and SQLite boundaries cleanly in unit tests.
- Run tests via `npm test` (Jest / `jest-expo`) and type-check via `npx tsc --noEmit` before finishing. Never weaken, skip, or delete tests just to get green runs.

## 6. SOLID Principles

**Keep modules modular and extensible without over-engineering (respect Simplicity First).**

- **Single Responsibility (SRP)**: Separate UI/screens (`app/`), reusable components (`src/components/`), domain/sync logic (`src/services/sync/`), local persistence (`src/db/`), and remote adapters (`src/services/api/`).
- **Open/Closed (OCP)**: Add new behaviors or remote backends (e.g., future NestJS API) via interfaces/adapters rather than rewriting UI or sync logic.
- **Liskov Substitution (LSP)**: Ensure implementations (Supabase adapter vs. future NestJS adapter, or mocks) honor base TypeScript interfaces and expected error semantics.
- **Interface Segregation (ISP)**: Keep repository/sync interfaces small and focused on what consumers actually need.
- **Dependency Inversion (DIP)**: Core sync/domain logic and UI hooks depend on TypeScript interfaces, never directly on `@supabase/supabase-js`. Inject concrete adapters at the boundary.

## 7. OWASP Mobile & Backend Security Baseline

**Build security into auth, local storage, RLS, and network calls by default.**

- **Access Control & RLS**: Enforce strict PostgreSQL Row-Level Security (RLS) on every Supabase table (`profiles`, `lists`, `list_members`, `list_items`). Fail closed: users can only read/write lists they belong to according to their role (`owner`, `editor`, `viewer`).
- **Injection & Data Handling**: Always use parameterized SQL queries in `expo-sqlite` (never string interpolation for user inputs). Validate external payloads and user inputs strictly in TypeScript (e.g., `zod` if needed) before writing to SQLite or sending remotely.
- **Secrets & Session Storage**: Never hardcode API keys, URLs, or secrets in code or tests; load public keys from `EXPO_PUBLIC_*` env vars (`.env` gitignored, `.env.example` committed). Store auth tokens securely via `expo-secure-store`, never in plain `AsyncStorage`.
- **Logging & Privacy**: Never log auth tokens, session payloads, passwords, or sensitive PII.

## 8. Mobile Offline-First Architecture (React Native + Supabase)

**Use a lightweight layered architecture inside `src/` and `app/` (Expo Router).**

- **UI / Routing (`app/`, `src/components/`)**: Expo Router screens and presentational components. Read reactively from local state/SQLite—never call `@supabase/supabase-js` or raw SQL directly inside screens.
- **Local Persistence (`src/db/`)**: `expo-sqlite` schema, migrations, and `outbox` table (`op_id` UUID idempotent, `entity`, `entity_id`, `action`, `payload`, `client_ts`, `status`, `retry_count`). Soft delete only (`deleted_at`).
- **Sync Engine (`src/services/sync/`)**: Coordinates local mutations → `outbox`, push/pull batching, backoff, and conflict handling (e.g., `updated_at` / HLC + soft delete tombstones) without tying itself to Supabase specifics.
- **Remote Adapters (`src/services/api/`)**: Focused TypeScript interfaces + initial Supabase implementation (`auth`, `push`, `pull`, Realtime subscription). Designed so a NestJS adapter can later swap in behind the exact same interfaces.
- **Config & State (`src/core/`, `src/store/`)**: Centralized env config validation and lightweight state (`zustand`).
- **Supabase Migrations (`supabase/migrations/`)**: Versioned SQL files defining tables, triggers (`updated_at`), and RLS policies. Initial workflow runs against **Supabase Cloud (no Docker required)**; keep migrations clean so local `supabase start` can be adopted later.

### Architecture Consistency Rules
- Local SQLite is the single source of truth for the UI (optimistic, instant offline experience).
- Every remote call goes through `src/services/api/` interfaces. Never import `@supabase/supabase-js` outside `src/services/api/supabase/`.
- Never leave a table without RLS policies enabled.
- Update this section when real modules or conventions are added.

### Implemented Modules & Conventions (current state)
- **Composition root**: `src/core/bootstrap.ts` is the only place wiring concrete adapters (expo-sqlite, Supabase, NetInfo, expo-crypto). The backend is exposed through `createSupabaseServices()` (`src/services/api/supabase/index.ts`) returning `{ auth, remote, invite }`; a NestJS backend must expose the same shape.
- **Sync contract**: `src/services/api/types.ts` documents the `SyncRemote` semantics (idempotent `insert`/`update` ops, permanent refusal = `rejected`, transient failure = `ApiError('network')`). Outbox actions are only `insert` | `update` (soft delete = update of `deleted_at`); `list_members` rows are only added via the `add_member_by_email` RPC.
- **Pull model**: single cursor on server `updated_at` with an overlap window. Anything that must reach a client whose cursor is already past it has to bump `updated_at` server-side (see migration `invite_resync`). Remote rows never overwrite rows that still have a queued outbox op.
- **DB access**: all SQL goes through `SqlDatabase` (`src/db/database.ts`). Transactions are serialized by `SerializedDatabase` (expo-sqlite transactions are not exclusive). Table/column names in generated SQL come from the `SYNC_TABLES` whitelist only.
- **Account isolation**: local data belongs to one user (`prepareDbForUser`); sign-out flushes (bounded) then wipes (`UserRuntime.shutdown({ wipe: true })`).
- **UI state**: screens read SQLite through `useLiveQuery` (re-run on `useDataStore.version`) and call `runtime.onLocalChange()` after every mutation. With zustand 5, never return a new object from a selector; select one field per call.
- **Tests**: SQL-level tests run on `node:sqlite` behind `SqlDatabase` (`src/db/testUtils.ts`); `src/services/sync/testing/fakeRemote.ts` is an in-memory server (mirrors the owner-membership trigger) for multi-device tests. Migrations are checked statically in `supabase/migrations.test.ts` (no Postgres available). Regex built from template strings must use `String.raw`.
- **Migrations**: `<timestamp>_<name>.sql`, the version matching the remote history (`supabase db push` compares them): `init` (schema + RLS), `realtime` (publication), `invite_resync` (invitation bumps `updated_at`), `table_privileges` (explicit GRANTs). Never edit an applied migration; add a new one with `supabase migration new <name>`. Applying one through the MCP server records its own timestamp: rename the local file to match.
- **Table privileges**: RLS is not enough. This Supabase project does not grant API roles access to new tables, so every new table needs explicit, minimal `GRANT`s for `authenticated` (column-level for `UPDATE`/`INSERT` where keys or ownership must stay immutable; never `anon`, `DELETE` or `TRUNCATE`). Missing grants surface as HTTP 403 on every request. `supabase/migrations.test.ts` checks this statically; real behaviour was verified on the live DB by impersonating roles inside a rolled-back transaction.
