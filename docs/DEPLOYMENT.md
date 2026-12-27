# Deployment Guide

## Environment Variables

Configure these securely in your runtime secrets manager (never commit `.env`):

| Variable | Required | Purpose |
| --- | --- | --- |
| `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME` | For Cloud SQL PostgreSQL | Discrete connection settings (auto-enables `cloudsql-postgresql`) |
| `SESSION_SECRET` | **Required in production** | Strong random secret (>= 32 chars) for HMAC session signing across restarts/replicas |
| `GEMINI_API_KEY` | For AI Copilot | Server-side Gemini API key |
| `GITHUB_TOKEN` | Optional | Enables private GitHub repo imports and higher API rate limits |
| `GITLAB_TOKEN` | Optional | Enables private GitLab v4 repo imports |
| `CHROMIUM_PATH` | Optional | Explicit path to Chromium / `chrome-headless-shell` executable |
| `PLAYWRIGHT_BROWSERS_PATH` | Optional | Custom Playwright cache directory (auto-scans `~/.cache/ms-playwright` and `/ms-playwright`) |
| `STORAGE_BACKEND` | Optional (auto-detected) | Force `"postgres"` or `"local"` |
| `DATA_FILE_PATH` | Optional (local/test only) | Path for local durable JSON store |
| `APP_URL` | **Recommended in production** | Canonical external origin (`https://...`) used when generating email verification and password reset links (set to the published HTTPS origin in production) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | For email verification & resets | Production SMTP credentials for `nodemailer` delivery (for Gmail: `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_SECURE=true`, App Password in `SMTP_PASS` via secret manager) |
| `REQUIRE_VERIFIED_EMAIL` | Optional | Unverified account policy: `advisory` (default when SMTP unset), `collaboration` (default when SMTP set; gates team invites/workspaces), or `strict` (gates all workspace routes) |
| `ANDROID_SHA256_FINGERPRINTS` | For Android TWA | Comma-separated SHA-256 signing certificate fingerprints (`AA:BB:...`) served at `/.well-known/assetlinks.json` |
| `ANDROID_PLAY_STORE_URL` | Optional | Published Google Play listing URL surfaced in the in-app Install modal |
| `ANDROID_APK_PATH` | Optional | Path to verified signed release APK served at `/downloads/systemoptima.apk` (defaults to `android/releases/systemoptima-release.apk`) |
| `PORT` | Optional (default `3000`) | HTTP listen port |

## Headless Chromium Runtime (Real Screenshots & axe-core)

`server/engines/browserInspector.ts` automatically searches `CHROMIUM_PATH`, `PLAYWRIGHT_BROWSERS_PATH`, `~/.cache/ms-playwright/chromium*`, `/ms-playwright/chromium*`, and standard system Chrome/Chromium paths.

To bake Chromium into a production container image (Cloud Run / Docker):

```bash
PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright npx playwright-core install chromium-headless-shell
PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright npx playwright-core install-deps chromium-headless-shell
```

Set `PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright` in the runtime environment. If Chromium is absent, live assessments degrade gracefully and report an honest `available: false` diagnostic without fabricating screenshots.

## Android APK & Google Play Release Build

Building Android binaries requires JDK 17 and Android SDK (`compileSdk 35`) on a developer workstation or CI runner (not included in lightweight Node runtime containers):

1. Generate an upload keystore outside Git (`keytool -genkeypair ...`) and extract its SHA-256 fingerprint (`keytool -list -v`).
2. Copy `android/keystore.properties.example` to `android/keystore.properties` (gitignored) or configure `KEYSTORE_FILE`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD` in CI secrets.
3. Build from `android/`:
   - **Debug APK**: `gradle assembleDebug -PSYSTEMOPTIMA_APP_URL=https://<production-url>`
   - **Signed Release APK**: `gradle assembleRelease -PSYSTEMOPTIMA_APP_URL=https://<production-url>`
   - **Signed Play Store AAB**: `gradle bundleRelease -PSYSTEMOPTIMA_APP_URL=https://<production-url>`
4. Configure `ANDROID_SHA256_FINGERPRINTS` on the server (using your release signing key or Google Play App Signing SHA-256) and verify `https://<production-url>/.well-known/assetlinks.json`.
5. If distributing a direct release APK from the web server, place the signed APK at `android/releases/systemoptima-release.apk` (or set `ANDROID_APK_PATH`) so `/api/app/distribution` and `/downloads/systemoptima.apk` serve it with SHA-256 integrity metadata.

## Pre-Deployment Verification

```bash
npm run lint
npm test
npm run build
```

## Production Start (Google Cloud Run)

```bash
NODE_ENV=production npm start
```

Verify health, PWA, and Digital Asset Links endpoints after deployment:

```bash
curl -fsS https://<service-url>/api/health
curl -fsS https://<service-url>/api/health/ready
curl -fsS https://<service-url>/manifest.webmanifest
curl -fsS https://<service-url>/.well-known/assetlinks.json
```

Confirm `"storageBackend": "cloudsql-postgresql"`, `"sessionSecretConfigured": true`, `"smtpConfigured": true`, and `"database": { "ok": true }`.

## Pre-Launch Checklist

- [ ] Set a strong persistent `SESSION_SECRET` (>= 32 characters) and canonical published `APP_URL` (`https://...`) in Cloud Run / AI Studio production runtime variables.
- [ ] Bake `chromium-headless-shell` + system libs into the container image or set `CHROMIUM_PATH`.
- [ ] Attach `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_SECURE=true`, `SMTP_USER`, `SMTP_FROM`, and `SMTP_PASS` (stored via Secret Manager / deployment secrets, never committed to source or image layers) on the production Cloud Run revision and redeploy.
- [ ] Set `REQUIRE_VERIFIED_EMAIL` (`collaboration` or `strict`) and push Drizzle schema (`npx drizzle-kit push --config=src/db/drizzle.config.ts --force`) so `email_verification_expires_at` and `double precision` telemetry columns are applied to PostgreSQL before serving traffic.
- [ ] Configure `ANDROID_SHA256_FINGERPRINTS` once release signing or Play App Signing key is provisioned.
- [ ] Confirm automated Cloud SQL backups and point-in-time recovery are enabled in GCP.


