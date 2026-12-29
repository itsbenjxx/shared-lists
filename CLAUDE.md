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
- No abstractions for single-use code.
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
- Cover happy paths, edge cases, and invalid/error cases. Keep unit tests deterministic and isolated from external I/O; test FastAPI endpoints/boundaries with dedicated integration tests.
- Run tests via `uv run pytest` once configured and verify all tests pass before finishing. Never weaken, skip, or delete tests just to get green runs.

## 6. SOLID Principles

**Keep modules modular and extensible without over-engineering (respect Simplicity First).**

- **Single Responsibility (SRP)**: Give each module, class, router, service, and function one clear reason to change; separate HTTP/FastAPI transport, business logic, and data/external I/O.
- **Open/Closed (OCP)**: Add new behaviors via extension points (protocols/ABCs, strategies, configuration) rather than editing stable existing logic, without creating speculative abstractions for single-use code.
- **Liskov Substitution (LSP)**: Ensure implementations and subclasses honor base contracts, types, and expected errors without breaking callers or silently no-oping required behavior.
- **Interface Segregation (ISP)**: Keep interfaces/protocols small and focused on what a consumer actually needs instead of forcing wide dependencies.
- **Dependency Inversion (DIP)**: Depend on abstractions/protocols in core domain/service logic rather than concrete clients or framework details; inject dependencies cleanly (including FastAPI `Depends` at the boundary).

## 7. OWASP Top 10 Security Baseline

**Build security into inputs, auth, configuration, and outbound calls by default.**

- **Access Control & Auth**: Enforce authentication and authorization checks on every protected route/action; fail closed, prevent IDOR/broken object-level access and privilege escalation, and use safe session/token handling.
- **Injection & Data Handling**: Validate and type-check untrusted inputs (Pydantic schemas/strict parsing); use parameterized queries/safe APIs and never interpolate untrusted data into SQL, shell commands, HTML/templates, or `eval`/`exec`.
- **Secrets & Configuration**: Never hardcode secrets, API keys, tokens, or credentials in code or tests; load config from environment variables, keep debug/verbose error exposure off in production, and avoid vulnerable dependencies.
- **Cryptography & Integrity**: Use modern, vetted cryptographic primitives and secure randomness (`secrets`, never `random` for security); verify integrity of external payloads, deserialization, and build/supply-chain artifacts.
- **Logging & SSRF**: Log security events without leaking secrets, tokens, credentials, or sensitive PII; validate/allowlist outbound URLs and hosts before making network requests to prevent Server-Side Request Forgery (SSRF).

## 8. Microservice Architecture (LCB-FT & AI Screening)

**Use a lightweight layered modular architecture inside `src/analyse_google/`—no over-engineered Clean/Hexagonal layers, but strict separation of concerns.**

- **API / Transport (`routers/`, `schemas/`, `main.py` or `app.py`)**: FastAPI routes, Pydantic request/response schemas (`nom`, `prenom`, optional `nom_usage`, structured LCB-FT vigilance output), auth/header checks, and HTTP status mapping. Keep LCB-FT decision rules out of routers.
- **Orchestration & Vigilance (`services/`, `prompts/`)**: Build search queries/identity variants (`nom`, `prenom`, `nom_usage`), coordinate Google search via AI and LCB-FT risk analysis, apply deterministic vigilance guardrails (uncertain/ambiguous results, missing sources, or malformed AI output fall back to a safe vigilance state), and return traceable output (sources, rationale, timestamp, correlation ID).
- **External Integrations (`clients/` + focused protocols)**: Isolate outbound calls to Google search via AI and LLM vigilance analysis behind small protocols/clients with explicit timeouts, error handling, and strict response parsing. Mock these client boundaries in `pytest` unit tests rather than hitting live APIs.
- **Config & Observability (`core/`)**: Centralized settings (`pydantic-settings` / env vars), structured logging without sensitive PII/secrets, and correlation IDs for Symfony calls.

### Architecture Consistency Rules
- Keep source retrieval/search and LCB-FT vigilance evaluation distinct so prompts, models, or search behavior can evolve independently.
- Validate all AI outputs through Pydantic schemas before returning or applying vigilance rules.
- Keep `src/analyse_google/` as the single source of truth for application modules; do not scatter core app logic in `src/main.py`.
- Update this section when real modules or conventions are added.
