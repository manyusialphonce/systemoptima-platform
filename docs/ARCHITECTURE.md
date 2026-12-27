# Architecture

SYSTEMOPTIMA is a modular full-stack TypeScript web platform with PWA installability and an Android Trusted Web Activity (TWA) wrapper (`com.manyusitech.systemoptima`), keeping strict separation between UI, shared validation, API routing, authorization, storage, and analysis engines.

```text
src/
  db/            Drizzle ORM PostgreSQL schema (14 tables) and resilient pg.Pool configuration
  shared/        Domain types & Zod schemas shared across client/server
  lib/           Cookie-backed/bearer API client, PWA install/offline/update hooks, formatting utilities
  components/    Reusable accessible UI primitives, CodeSnippet viewer, AuthView, CommandPalette, FindingDrawer, PWAComponents
  components/views/  Domain views (Overview, Projects, Assessments, Live, VisualEvidence, Modules, Copilot, Optimization, Reports, Workspace)

server/
  config.ts      Runtime configuration, security limits, Android TWA & distribution settings, truthful capability flags
  middleware/    requestContext (X-Request-Id + structured JSON logging), HttpOnly cookie + CSRF check & RBAC enforcement
  security/      scrypt hashing, HMAC tokens, secret redaction, IP-pinning SSRF guard, bounded rate limiting
  storage/       SystemOptimaRepository interface + PostgresRepository (Cloud SQL) + LocalFileRepository (test/fallback)
  engines/       zipImporter, githubImporter (GitHub + GitLab), discovery, staticAnalyzer, astAnalyzer (@babel/parser), osvClient, liveAssessor, browserInspector (Playwright Chromium + axe-core), apiInspector, loadTester, assessmentOrchestrator (SSE + cancel), copilot, reportGenerator
  routes/        Express route modules (auth, workspaces, projects)
  app.ts         Testable Express app factory with CSP/HSTS, /.well-known/assetlinks.json, /api/app/distribution, /downloads/systemoptima.apk, /api/health, and /api/health/ready
server.ts        Server entry point (Express + Vite middleware in dev / dist static with PWA MIME headers in prod on port 3000)

public/          SVG/PNG PWA app icons (180, 192, 512, maskable 512) and standalone offline.html fallback
android/         Gradle Android Trusted Web Activity (TWA) project (`com.manyusitech.systemoptima`)
scripts/         Deterministic SVG-matched PNG icon generator (`generate-brand-icons.mjs`)
tests/           Node native test runner suites (core, api integration, hardening, live_browser, cross_platform)
```

## Storage Abstraction

All persistence flows through `SystemOptimaRepository` (`server/storage/repository.ts`):
- **Production / Dev (when `SQL_*` vars are present)**: `PostgresRepository` backed by Cloud SQL PostgreSQL via Drizzle ORM with transactional composite mutations (`createUserWithWorkspace`, `saveAssessmentAtomically`).
- **Tests (`NODE_ENV=test`) / Fallback**: `LocalFileRepository` with atomic temp-file renames, mutex serialization, and corruption refusal.

## Cross-Platform & PWA Architecture

- **Progressive Web App**: Configured in `vite.config.ts` via `vite-plugin-pwa` (`manifest.webmanifest`, `registerType: 'prompt'` safe updates, `NetworkOnly` enforcement for `/api/*`, `/.well-known/*`, and `/downloads/*`).
- **Session Persistence**: Auth endpoints issue signed `HttpOnly` cookies (`SameSite=None; Secure` over HTTPS, `SameSite=Lax` on local HTTP) alongside JSON bearer tokens so sessions survive reloads, PWA launches, and TWA reopens without touching `localStorage`.
- **Android Wrapper**: Trusted Web Activity (`androidbrowserhelper:2.5.0`) connecting directly over HTTPS to the deployed web platform, sharing 100% of backend APIs, DB records, and web deployments automatically, with Digital Asset Links (`/.well-known/assetlinks.json`) verification.

## Frontend Build Architecture

Vite 8 builds with explicit chunk splitting (`vite.config.ts`) so the application shell stays lightweight:
- `index-*.js` — application code
- `vendor-react-*.js` — React & ReactDOM
- `vendor-charts-*.js` — Recharts & D3
- `vendor-icons-*.js` — Lucide icons
- `manifest.webmanifest`, `sw.js`, `workbox-*.js` — PWA manifest and service worker assets
