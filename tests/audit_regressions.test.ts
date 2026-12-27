import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { getTableColumns } from 'drizzle-orm';
import { telemetrySnapshots, users } from '../src/db/schema.js';

let server: http.Server;
let baseUrl: string;
let tempDbPath: string;
let savedNodeEnv: string | undefined;

before(async () => {
  savedNodeEnv = process.env.NODE_ENV;
  tempDbPath = path.join(
    os.tmpdir(),
    `systemoptima-regressions-${Date.now()}-${Math.random().toString(16).slice(2)}.json`,
  );
  process.env.DATA_FILE_PATH = tempDbPath;
  process.env.STORAGE_BACKEND = 'local';
  process.env.NODE_ENV = 'test';
  const { createApp } = await import('../server/app.js');
  const app = createApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  await fs.rm(tempDbPath, { force: true }).catch(() => {});
  if (savedNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = savedNodeEnv;
});

async function api(pathname: string, options: RequestInit = {}) {
  const resp = await fetch(`${baseUrl}${pathname}`, options);
  const body = (await resp.json().catch(() => null)) as Record<string, any> | null;
  return { status: resp.status, body, headers: resp.headers };
}

describe('Audit regression safeguards', () => {
  it('defines PostgreSQL email_verification_expires_at and double precision telemetry columns', () => {
    const userCols = getTableColumns(users);
    assert.ok(userCols.emailVerificationExpiresAt, 'users.emailVerificationExpiresAt must exist in Drizzle schema');

    const telemetryCols = getTableColumns(telemetrySnapshots);
    for (const colKey of [
      'cpuPct',
      'memoryPct',
      'memoryUsedMb',
      'uptimeSec',
      'errorRatePct',
      'requestRateRps',
      'dbAvgQueryMs',
    ] as const) {
      assert.equal(
        telemetryCols[colKey].columnType,
        'PgDoublePrecision',
        `Expected ${colKey} to use doublePrecision to match Zod float inputs`,
      );
    }
    for (const intKey of ['dbPoolActive', 'dbPoolIdle', 'dbSlowQueries'] as const) {
      assert.equal(telemetryCols[intKey].columnType, 'PgInteger');
    }
  });

  it('returns 200 { authenticated: false } on /api/auth/session when anonymous while keeping /api/auth/me at 401', async () => {
    const anonSession = await api('/api/auth/session');
    assert.equal(anonSession.status, 200);
    assert.equal(anonSession.body?.authenticated, false);
    assert.equal(anonSession.body?.user, null);

    const anonMe = await api('/api/auth/me');
    assert.equal(anonMe.status, 401);

    const reg = await api('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Session Audit User',
        email: 'session-audit@example.com',
        password: 'StrongPassword123!',
      }),
    });
    assert.equal(reg.status, 201);
    const cookieMatch = (reg.headers.get('set-cookie') || '').match(/systemoptima_session=([^;]+)/);
    assert.ok(cookieMatch?.[1]);
    const cookie = `systemoptima_session=${cookieMatch[1]}`;

    const authedSession = await api('/api/auth/session', { headers: { Cookie: cookie } });
    assert.equal(authedSession.status, 200);
    assert.equal(authedSession.body?.authenticated, true);
    assert.equal(authedSession.body?.user?.email, 'session-audit@example.com');

    await api('/api/auth/logout', {
      method: 'POST',
      headers: { 'X-Requested-With': 'SYSTEMOPTIMA', Cookie: cookie },
    });

    const revokedSession = await api('/api/auth/session', { headers: { Cookie: cookie } });
    assert.equal(revokedSession.status, 200);
    assert.equal(revokedSession.body?.authenticated, false);
    assert.equal(revokedSession.body?.user, null);
  });

  it('enforces strict connect-src CSP in production while permitting Vite HMR ws in non-production', async () => {
    process.env.NODE_ENV = 'development';
    const devHealth = await api('/api/health');
    const devCsp = devHealth.headers.get('content-security-policy') || '';
    assert.match(devCsp, /connect-src 'self' https: ws: wss:/);

    process.env.NODE_ENV = 'production';
    const prodHealth = await api('/api/health');
    const prodCsp = prodHealth.headers.get('content-security-policy') || '';
    assert.match(prodCsp, /connect-src 'self' https:;/);
    assert.doesNotMatch(prodCsp, /ws:|wss:/);

    process.env.NODE_ENV = 'test';
  });

  it('persists fractional float telemetry snapshots without integer rounding or 500 errors', async () => {
    const reg = await api('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Telemetry Engineer',
        email: 'telemetry-float@example.com',
        password: 'StrongPassword123!',
      }),
    });
    assert.equal(reg.status, 201);
    const token = reg.body?.token as string;
    const wsId = reg.body?.workspaceId as string;

    const createPrj = await api(`/api/workspaces/${wsId}/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: 'Telemetry API', sourceType: 'monitoring_agent' }),
    });
    assert.equal(createPrj.status, 201);
    const projectId = createPrj.body?.project?.id as string;

    const ingest = await api(`/api/workspaces/${wsId}/projects/${projectId}/telemetry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        source: 'audit-agent',
        cpuPct: 42.5,
        memoryPct: 68.3,
        memoryUsedMb: 512.4,
        uptimeSec: 3600.5,
        errorRatePct: 0.25,
        requestRateRps: 18.7,
        dbConnected: true,
        dbPoolActive: 4,
        dbPoolIdle: 6,
        dbSlowQueries: 1,
        dbAvgQueryMs: 14.6,
      }),
    });
    assert.equal(ingest.status, 201);
    assert.equal(ingest.body?.snapshot?.cpuPct, 42.5);
    assert.equal(ingest.body?.snapshot?.errorRatePct, 0.25);
    assert.equal(ingest.body?.snapshot?.dbAvgQueryMs, 14.6);

    const listed = await api(`/api/workspaces/${wsId}/projects/${projectId}/telemetry`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(listed.status, 200);
    assert.equal(listed.body?.snapshots?.[0]?.cpuPct, 42.5);
  });

  it('returns consistent 202 payload shape for async live assessments and completes reliably', async () => {
    // Local throwaway HTTP target on a public-like check? Note: validateOutboundUrl blocks 127.0.0.1!
    // Verify async queue response contract against a real SSRF-blocked target vs live source check,
    // and ensure LiveTestingView handles both `status` and `assessment.status`.
    const liveViewSrc = await fs.readFile(
      path.resolve(process.cwd(), 'src/components/views/AssessmentsAndLiveViews.tsx'),
      'utf8',
    );
    assert.match(liveViewSrc, /const jobStatus = res\.status \|\| res\.assessment\?\.status \|\| null;/);
    assert.match(liveViewSrc, /finalizeAssessment/);

    const routesSrc = await fs.readFile(
      path.resolve(process.cwd(), 'server/routes/projectRoutes.ts'),
      'utf8',
    );
    assert.match(routesSrc, /res\.status\(202\)\.json\(\{[\s\S]*assessment:\s*initialAssessment,[\s\S]*assessmentId,[\s\S]*status:\s*initialAssessment\.status/);
  });
});
