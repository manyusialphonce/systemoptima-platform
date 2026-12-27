import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import fs from 'fs';
import fsPromises from 'fs/promises';
import os from 'os';
import path from 'path';
import {
  authModeToRoute,
  normalizeRoute,
  resolveAuthRouteGuard,
} from '../src/lib/routing.js';

let server: http.Server;
let baseUrl: string;
let tempDbPath: string;

before(async () => {
  tempDbPath = path.join(
    os.tmpdir(),
    `systemoptima-routing-${Date.now()}-${Math.random().toString(16).slice(2)}.json`,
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
  await fsPromises.rm(tempDbPath, { force: true }).catch(() => {});
});

describe('Strict authenticated workspace navigation & route separation', () => {
  it('enforces all 10 routing scenarios for unauthenticated, authenticated, and signed-out states', async () => {
    // 1. Unauthenticated user opens "/" -> stays on public homepage
    assert.equal(normalizeRoute('/'), '/');
    assert.equal(
      resolveAuthRouteGuard({ route: '/', isAuthenticated: false, sessionChecking: false }),
      null,
    );

    // 2. Register / sign in and enter "/app"
    const regResp = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Workspace Guard Tester',
        email: 'guard@example.com',
        password: 'StrongPassword123!',
      }),
    });
    assert.equal(regResp.status, 201);
    const cookieHeader = regResp.headers.get('set-cookie') || '';
    const match = cookieHeader.match(/systemoptima_session=([^;]+)/);
    assert.ok(match && match[1]);
    const cookie = `systemoptima_session=${match[1]}`;

    assert.equal(
      resolveAuthRouteGuard({ route: '/app', isAuthenticated: true, sessionChecking: false }),
      null,
    );

    // 3. Audit authenticated workspace source for zero homepage links / buttons
    const appSource = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    const authenticatedWorkspaceSection = appSource.slice(appSource.indexOf('const activeWorkspace ='));
    assert.doesNotMatch(authenticatedWorkspaceSection, /navigateRoute\(['"]\/['"]/);
    assert.doesNotMatch(authenticatedWorkspaceSection, /title="Homepage"|aria-label="Go to homepage"|<span>Home<\/span>/);
    const homeNavCalls = [...appSource.matchAll(/navigateRoute\(['"]\/['"]/g)];
    assert.equal(homeNavCalls.length, 2, 'Expected navigateRoute("/") only in handleLogout and unauthenticated AuthView');

    // 4 & 10. Authenticated user visits "/" (or PWA launches start_url "/") -> redirected to "/app"
    assert.equal(
      resolveAuthRouteGuard({ route: '/', isAuthenticated: true, sessionChecking: false }),
      '/app',
    );

    // 5. Refreshing preserves session via HttpOnly cookie on /api/auth/me
    const refreshCheck = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: cookie },
    });
    assert.equal(refreshCheck.status, 200);

    // 6. Authenticated user opens login, register, or reset-password -> redirected to "/app"
    for (const authPath of ['/login', '/signin', '/register', '/signup', '/reset-password', '/forgot-password']) {
      const normalized = normalizeRoute(authPath);
      assert.equal(
        resolveAuthRouteGuard({ route: normalized, isAuthenticated: true, sessionChecking: false }),
        '/app',
        `Expected ${authPath} to redirect to /app when authenticated`,
      );
    }

    // 7. Explicit Sign Out revokes session cookie & tokenVersion
    const logoutResp = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: {
        'X-Requested-With': 'SYSTEMOPTIMA',
        Cookie: cookie,
      },
    });
    assert.equal(logoutResp.status, 200);
    assert.match(logoutResp.headers.get('set-cookie') || '', /systemoptima_session=;/);

    // 8 & 9. Signed-out user (or Browser Back revisit) on /app or /app/* is rejected by server & redirected to /login
    const postLogoutMe = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: cookie },
    });
    assert.equal(postLogoutMe.status, 401);
    assert.equal(normalizeRoute('/app/projects'), '/app');
    assert.equal(
      resolveAuthRouteGuard({ route: '/app', isAuthenticated: false, sessionChecking: false }),
      '/login',
    );
    assert.equal(authModeToRoute('login'), '/login');
    assert.equal(authModeToRoute('register'), '/register');
    assert.equal(authModeToRoute('reset'), '/reset-password');
  });
});
