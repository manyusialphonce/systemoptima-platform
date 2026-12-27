# API Reference

All protected endpoints require `Authorization: Bearer <token>`. Every response includes an `X-Request-Id` correlation header, CSP, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy`.

## Health & Readiness
- `GET /api/health` — Returns fast non-blocking service status and non-secret capability flags (`storageBackend`, `sessionSecretConfigured`, `geminiConfigured`, `smtpConfigured`, `githubTokenConfigured`).
- `GET /api/health/ready` — Executes a live repository connectivity check (`SELECT 1` on PostgreSQL) and returns `200` (`status: "ready"`) or `503` (`status: "degraded"`).

## Authentication (`/api/auth`)
- `POST /api/auth/register` — Register account, atomically provision personal workspace/membership/audit event, store SHA-256 hashed 24h verification token, and dispatch verification email when SMTP is configured.
- `POST /api/auth/login` — Authenticate and receive signed in-memory bearer token + `HttpOnly` session cookie.
- `GET /api/auth/session` — Non-failing (`200`) bootstrap/bfcache session inspection returning `{ authenticated, user, appVersion, capabilities }` (`smtpConfigured`, `unverifiedAccountPolicy`, `geminiConfigured`, `storageBackend`).
- `GET /api/auth/me` — Fetch active user profile & capability flags (requires valid session; returns HTTP `401` when unauthenticated).
- `PATCH /api/auth/profile` — Update full name & title.
- `POST /api/auth/change-password` — Verify current password, rotate salted `scrypt` password, revoke all prior tokens via `tokenVersion`, write audit event, and issue fresh bearer token + cookie.
- `POST /api/auth/verify-email` — Validate SHA-256 hashed single-use expiring verification token (`{ token }`), mark `emailVerified: true`, clear token fields, and record `account.email_verified`.
- `POST /api/auth/resend-verification` — Rate-limited (per-IP & pre-lookup per-email) and non-enumerating resend endpoint rotating the SHA-256 verification token and dispatching a fresh verification link via SMTP (`503` when SMTP is unconfigured, `502` on upstream SMTP failure).
- `POST /api/auth/reset-request` — Rate-limited non-enumerating password reset request storing SHA-256 hashed 30-minute reset token and sending reset email via SMTP (reverts unused token and returns uniform `502` on upstream SMTP outage).
- `POST /api/auth/reset-confirm` — Confirm single-use reset token, update salted `scrypt` password, clear session cookie, and revoke all prior sessions via `tokenVersion`.
- `POST /api/auth/logout` — Revokes active sessions by incrementing `tokenVersion` and clears `HttpOnly` session cookie.

## Workspaces (`/api/workspaces`)
- `GET /api/workspaces` — List authenticated user's workspaces with roles & counts (`strict` unverified policy requires `emailVerified: true`).
- `POST /api/workspaces` — Create personal or team workspace (`collaboration` / `strict` unverified policy requires `emailVerified: true` for `type: 'team'`).
- `PATCH /api/workspaces/:workspaceId` — Update name/description (`admin+`).
- `GET|POST /api/workspaces/:workspaceId/members` — List or add registered members (`viewer` / `admin+`; `POST` requires `emailVerified: true` under `collaboration` or `strict` unverified account policies).
- `PATCH|DELETE /api/workspaces/:workspaceId/members/:memberId` — Update role or remove member (`admin+`).
- `GET /api/workspaces/:workspaceId/audit` — View audit trail (`viewer+`).
- `GET /api/workspaces/:workspaceId/notifications`, `POST /notifications/:id/read` (user-scoped), `POST /notifications/read-all` — List or mark notifications read.
- `GET|POST|PATCH|DELETE /api/workspaces/:workspaceId/standards` — Manage workspace engineering standards.
- `GET /api/workspaces/:workspaceId/integrations` — Live configuration status of external providers.
- `GET /api/workspaces/:workspaceId/usage` — Active resource counts & analysis limits.

## Projects, Assessments, Visual Evidence & Intelligence (`/api/workspaces/:workspaceId/...`)
- `GET|POST /projects` — List or create projects.
- `GET|PATCH|DELETE /projects/:projectId` — Retrieve, update/archive, or delete project.
- `POST /projects/:projectId/upload-zip` — Safe in-memory ZIP ingestion, AST analysis (`@babel/parser`), OSV lookup, secret scan, redaction, and atomic assessment + visual artifact persistence (`engineer+`).
- `POST /projects/:projectId/analyze-files` — Structured source snapshot analysis with path-traversal validation (`engineer+`).
- `POST /assessments/github` — Import & analyze GitHub/GitLab repository via REST API (`engineer+`).
- `POST /assessments/live` — Safe read-only SSRF-protected and IP-pinned live URL assessment with headless Chromium screenshots & `axe-core` WCAG audit (`engineer+`). Supports `async: false` (`201` synchronous) and `async: true` (`202` queued `{ assessmentId, status, stages, assessment }` with SSE progress).
- `POST /assessments/api` — Authorized OpenAPI/Swagger, GraphQL introspection, and header inspection (`engineer+`).
- `POST /assessments/load-test` — Bounded authorized HTTP load test with p50/p95/p99 histogram artifact (`engineer+`).
- `GET /assessments/stream` — Authenticated Server-Sent Events stream (`Authorization: Bearer <token>` via `fetch` streaming) emitting `connected`, `assessment:stage`, `assessment:log`, `assessment:completed`, `assessment:failed`, and `assessment:cancelled`.
- `GET /assessments/compare?a=<id>&b=<id>` — Server-computed comparison returning score/coverage/dimension deltas and added/resolved findings.
- `GET /assessments` & `GET /assessments/:assessmentId` — List history or inspect full detail including findings & visual artifacts.
- `POST /assessments/:assessmentId/cancel` — Abort an active assessment job (`engineer+`).
- `GET /visual-artifacts` & `GET /visual-artifacts/:artifactId` — Query workspace-scoped persisted screenshots (PNG base64), waterfalls, and architecture graphs (`viewer+`).
- `POST|GET /projects/:projectId/telemetry` — Ingest or list authenticated runtime & database telemetry snapshots (`engineer+` / `viewer+`).
- `GET /findings` & `PATCH /findings/:findingId` — Filter findings & update verification status with `statusHistory` audit trail (recomputes scorecard).
- `GET|POST /optimizations`, `POST /projects/:projectId/optimizations/detect` (automatic detection across 10 modules), `POST /optimizations/:id/transition`, `POST /optimizations/:id/execute-action` (run tests, benchmark, rollback), `DELETE /optimizations/:id` — Full 10-step lifecycle optimization engine and approval-gated workflow.
- `GET /copilot/messages` & `POST /copilot/ask` — Project-grounded server-side AI Engineering Copilot with prompt-injection delimiting and secret redaction.
- `GET|POST /reports` & `DELETE /reports/:id` — Generate, retrieve, or delete technical/executive reports enriched with visual artifacts metadata, live timings, `axe-core`, and architecture coupling.
