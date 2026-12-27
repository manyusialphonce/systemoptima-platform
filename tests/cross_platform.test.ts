import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import fs from 'fs';
import fsPromises from 'fs/promises';
import os from 'os';
import path from 'path';

let server: http.Server;
let baseUrl: string;
let tempDbPath: string;

function extractSessionCookie(setCookieHeader: string | null): string {
  assert.ok(setCookieHeader, 'Expected Set-Cookie header');
  const match = setCookieHeader.match(/systemoptima_session=([^;]+)/);
  assert.ok(match && match[1], 'Expected systemoptima_session cookie value');
  assert.match(setCookieHeader, /HttpOnly/i);
  assert.match(setCookieHeader, /Path=\//i);
  return `systemoptima_session=${match[1]}`;
}

before(async () => {
  tempDbPath = path.join(
    os.tmpdir(),
    `systemoptima-xplat-${Date.now()}-${Math.random().toString(16).slice(2)}.json`,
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

describe('Cross-platform PWA, session persistence, CSRF, and Android TWA integration', () => {
  it('persists HttpOnly session cookies across requests, blocks CSRF without header, and revokes on logout', async () => {
    const regResp = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Cross Platform Tester',
        email: 'xplat@example.com',
        password: 'StrongPassword123!',
      }),
    });
    assert.equal(regResp.status, 201);
    assert.match(regResp.headers.get('cache-control') || '', /no-store/i);
    assert.match(regResp.headers.get('content-security-policy') || '', /worker-src 'self'/);
    assert.match(regResp.headers.get('content-security-policy') || '', /manifest-src 'self'/);

    const cookie = extractSessionCookie(regResp.headers.get('set-cookie'));

    // GET /api/auth/me works solely via HttpOnly cookie (simulating browser reload / PWA launch)
    const meResp = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: cookie },
    });
    assert.equal(meResp.status, 200);
    const meBody = (await meResp.json()) as { user: { email: string }; appVersion: string };
    assert.equal(meBody.user.email, 'xplat@example.com');
    assert.equal(meBody.appVersion, '1.0.0');

    // Mutating cookie-only request WITHOUT X-Requested-With is blocked by CSRF guard
    const csrfBlocked = await fetch(`${baseUrl}/api/workspaces`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
      },
      body: JSON.stringify({ name: 'Should Fail CSRF' }),
    });
    assert.equal(csrfBlocked.status, 403);

    // Mutating cookie-only request WITH X-Requested-With succeeds
    const csrfAllowed = await fetch(`${baseUrl}/api/workspaces`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'SYSTEMOPTIMA',
        Cookie: cookie,
      },
      body: JSON.stringify({ name: 'PWA Persistence Team' }),
    });
    assert.equal(csrfAllowed.status, 201);

    // Logout clears cookie and bumps tokenVersion so reused cookie is rejected
    const logoutResp = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: {
        'X-Requested-With': 'SYSTEMOPTIMA',
        Cookie: cookie,
      },
    });
    assert.equal(logoutResp.status, 200);
    const clearHeader = logoutResp.headers.get('set-cookie') || '';
    assert.match(clearHeader, /systemoptima_session=;/);

    const afterLogout = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: cookie },
    });
    assert.equal(afterLogout.status, 401);
  });

  it('serves truthful distribution metadata, Digital Asset Links, and 404 for unbuilt APK', async () => {
    const distResp = await fetch(`${baseUrl}/api/app/distribution`);
    assert.equal(distResp.status, 200);
    const distJson = (await distResp.json()) as any;
    assert.equal(distJson.appVersion, '1.0.0');
    assert.equal(distJson.pwa.manifestUrl, '/manifest.webmanifest');
    assert.equal(distJson.android.packageId, 'com.manyusitech.systemoptima');
    assert.equal(distJson.android.architecture, 'twa');
    assert.equal(distJson.android.apkAvailable, false);
    assert.equal(distJson.android.apkDownloadUrl, null);
    assert.equal(distJson.android.playStoreUrl, null);

    const apkResp = await fetch(`${baseUrl}/downloads/systemoptima.apk`);
    assert.equal(apkResp.status, 404);

    const assetLinksResp = await fetch(`${baseUrl}/.well-known/assetlinks.json`);
    assert.equal(assetLinksResp.status, 200);
    assert.match(assetLinksResp.headers.get('content-type') || '', /application\/json/i);
    const assetLinksJson = await assetLinksResp.json();
    assert.ok(Array.isArray(assetLinksJson));
  });

  it('validates generated Android TWA project manifests, icons, and PWA build outputs', () => {
    const androidManifest = fs.readFileSync(
      path.resolve(process.cwd(), 'android/app/src/main/AndroidManifest.xml'),
      'utf8',
    );
    assert.match(androidManifest, /android\.permission\.INTERNET/);
    assert.doesNotMatch(androidManifest, /READ_EXTERNAL_STORAGE|WRITE_EXTERNAL_STORAGE|CAMERA/);
    assert.match(androidManifest, /android:allowBackup="false"/);
    assert.match(androidManifest, /android:usesCleartextTraffic="false"/);
    assert.match(androidManifest, /android:autoVerify="true"/);

    // Check required PWA icon sizes & offline page exist in public/
    for (const rel of [
      'public/pwa-192x192.png',
      'public/pwa-512x512.png',
      'public/pwa-maskable-512x512.png',
      'public/apple-touch-icon.png',
      'public/icon.svg',
      'public/offline.html',
    ]) {
      const full = path.resolve(process.cwd(), rel);
      assert.ok(fs.existsSync(full), `Missing PWA asset: ${rel}`);
      assert.ok(fs.statSync(full).size > 200, `Asset looks empty: ${rel}`);
    }

    // If dist/ exists, verify built PWA manifest.webmanifest and Service Worker NetworkOnly rules
    const builtManifestPath = path.resolve(process.cwd(), 'dist/manifest.webmanifest');
    if (fs.existsSync(builtManifestPath)) {
      const manifest = JSON.parse(fs.readFileSync(builtManifestPath, 'utf8')) as {
        name: string;
        short_name: string;
        display: string;
        start_url: string;
        icons: Array<{ src: string; sizes: string; purpose?: string }>;
      };
      assert.equal(manifest.name, 'SYSTEMOPTIMA');
      assert.equal(manifest.short_name, 'SYSTEMOPTIMA');
      assert.equal(manifest.display, 'standalone');
      assert.equal(manifest.start_url, '/');
      assert.ok(manifest.icons.some((i) => i.sizes === '192x192' && i.purpose === 'any'));
      assert.ok(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'any'));
      assert.ok(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable'));

      const builtSwPath = path.resolve(process.cwd(), 'dist/sw.js');
      assert.ok(fs.existsSync(builtSwPath), 'Expected dist/sw.js generated by vite-plugin-pwa');
      const swText = fs.readFileSync(builtSwPath, 'utf8');
      assert.match(swText, /NetworkOnly/);
      assert.match(swText, /navigateFallbackDenylist|\/api\//);
    }
  });
});
