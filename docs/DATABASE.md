# Database & Persistence

## Active Runtime Backend

SYSTEMOPTIMA automatically uses **Cloud SQL PostgreSQL** (`cloudsql-postgresql`) via **Drizzle ORM** (`src/db/schema.ts`, `src/db/index.ts`, `server/storage/postgresRepository.ts`) whenever the discrete `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, and `SQL_DB_NAME` environment variables are configured (outside `NODE_ENV=test`).

In isolated tests (`NODE_ENV=test`) or environments without `SQL_*` credentials, the server falls back to `LocalFileRepository` (`server/storage/localFileRepository.ts`), which persists JSON state atomically with a serialized mutex, temp-file rename (`0600`), and corruption refusal (never overwrites unreadable JSON).

## Connection Pool & Reliability

- `pg.Pool` configured in `src/db/index.ts` with `max: 10`, `idleTimeoutMillis: 30_000`, `connectionTimeoutMillis: 15_000`, and `statement_timeout: 15_000`.
- Live database readiness is exposed via `GET /api/health/ready`, which executes a lightweight parameterized `SELECT 1` and returns HTTP `503` if connectivity degrades (without crashing startup).
- Multi-step critical writes execute atomically inside database transactions (`db.transaction`):
  - `createUserWithWorkspace` — user + personal workspace + owner membership + registration audit event.
  - `saveAssessmentAtomically` — assessment + findings batch + project scorecard/discovery update + audit event + optional high/critical notification.

## Relational Schema (14 Tables)

All workspace-owned entities carry `workspace_id` foreign keys with `ON DELETE CASCADE`:

- `users` (`users_email_unique`) — salted `scrypt` hash/salt, verification flags, SHA-256 `reset_token`, `token_version`.
- `workspaces` — personal and team workspaces referencing `users.id`.
- `workspace_members` (unique `(workspace_id, user_id)`) — RBAC roles (`owner`, `admin`, `engineer`, `viewer`).
- `projects` — source metadata, `discovery`, `latest_scorecard`, `latest_live_check`, `latest_architecture`, `latest_api_inspection`, `latest_telemetry`, `source_snapshot_meta` (JSONB).
- `assessments` — immutable static/live/api/load assessment execution logs, `severity_counts`, `scorecard`, `live_check`, `target`, `target_type`, `stages`, `progress_pct`, `scanner_versions`, `checks_completed`/`failed`/`skipped`, `coverage_notes`, `limitations`, `logs`, `api_inspection`, `architecture_artifact`, `load_test_result`.
- `findings` — evidence-backed findings with redacted evidence, `cwe`, `owasp`, `evidence_basis`, `how_detected`, `why_it_matters`, `reproduction_steps`, `verify_steps`, `status_history`.
- `visual_artifacts` — persisted workspace/project/assessment-scoped visual evidence (base64 PNG screenshots at Desktop/Tablet/Mobile + full-page, timing waterfalls, resource breakdowns, console errors, network failures, AST architecture graphs).
- `telemetry_snapshots` — authenticated runtime & database telemetry ingestion records (`double precision` fractional metrics for `cpu_pct`, `memory_pct`, `memory_used_mb`, `uptime_sec`, `error_rate_pct`, `request_rate_rps`, and `db_avg_query_ms`; `integer` counts for `db_pool_active`, `db_pool_idle`, and `db_slow_queries`).
- `optimizations` — approval-gated proposals with sequential stage transition `history`.
- `copilot_messages` — project-scoped AI Copilot turns.
- `audit_events` — chronological security and administrative event log.
- `notifications` — workspace and user alerts.
- `engineering_standards` — custom workspace engineering rules.
- `reports` — generated technical/executive report documents and markdown snapshots.

## Schema Verification (2026-12-27)

Applied via `cloudsql.UpdateSchema` (`npx drizzle-kit push --config=src/db/drizzle.config.ts --force`) and verified via `information_schema.columns`:
- Confirmed `users.email_verification_expires_at` (`text`) and `users.reset_token_expires_at` (`text`) exist on `users`.
- Confirmed `visual_artifacts` and `telemetry_snapshots` tables exist with `double precision` telemetry rate/percentage/latency columns and all foreign keys/indexes (`visual_artifacts_ws_idx`, `visual_artifacts_prj_idx`, `visual_artifacts_asmt_idx`, `telemetry_snapshots_ws_idx`, `telemetry_snapshots_prj_idx`).
- Confirmed all columns on `projects`, `assessments`, and `findings`.
- Live `/api/health/ready` confirmed `database.ok: true` against `cloudsql-postgresql`.

