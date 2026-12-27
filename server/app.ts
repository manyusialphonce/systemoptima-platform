import crypto from 'node:crypto';
import fs from 'node:fs';
import express, { type Response, type NextFunction } from 'express';
import authRoutes from './routes/authRoutes.js';
import workspaceRoutes from './routes/workspaceRoutes.js';
import projectRoutes from './routes/projectRoutes.js';
import { requestContextMiddleware, type RequestWithId } from './middleware/requestContext.js';
import { repository } from './storage/index.js';
import { APP_CONFIG } from './config.js';

let cachedApkDigest: { path: string; mtimeMs: number; size: number; sha256: string } | null = null;

function inspectPublishedApk(): {
  available: boolean;
  sizeBytes: number | null;
  sha256: string | null;
} {
  try {
    if (!fs.existsSync(APP_CONFIG.androidApkPath)) {
      return { available: false, sizeBytes: null, sha256: null };
    }
    const stat = fs.statSync(APP_CONFIG.androidApkPath);
    if (!stat.isFile() || stat.size <= 0) {
      return { available: false, sizeBytes: null, sha256: null };
    }
    if (
      cachedApkDigest &&
      cachedApkDigest.path === APP_CONFIG.androidApkPath &&
      cachedApkDigest.mtimeMs === stat.mtimeMs &&
      cachedApkDigest.size === stat.size
    ) {
      return {
        available: true,
        sizeBytes: stat.size,
        sha256: cachedApkDigest.sha256,
      };
    }
    const hash = crypto.createHash('sha256').update(fs.readFileSync(APP_CONFIG.androidApkPath)).digest('hex');
    cachedApkDigest = {
      path: APP_CONFIG.androidApkPath,
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      sha256: hash,
    };
    return {
      available: true,
      sizeBytes: stat.size,
      sha256: hash,
    };
  } catch {
    return { available: false, sizeBytes: null, sha256: null };
  }
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(requestContextMiddleware);

  // Baseline security headers
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    const connectSrc =
      process.env.NODE_ENV === 'production'
        ? "connect-src 'self' https:;"
        : "connect-src 'self' https: ws: wss:;";
    res.setHeader(
      'Content-Security-Policy',
      `default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; worker-src 'self'; manifest-src 'self'; ${connectSrc} frame-ancestors 'self' https://aistudio.google.com https://*.google.com;`,
    );
    if (process.env.NODE_ENV === 'production' || req.secure) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // Never allow browsers or Service Workers to cache private API responses
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  app.use(express.json({ limit: '5mb' }));

  // Android Digital Asset Links for Trusted Web Activity (TWA) verification
  app.get('/.well-known/assetlinks.json', (_req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'public, max-age=300');
    if (APP_CONFIG.androidSha256Fingerprints.length === 0) {
      res.json([]);
      return;
    }
    res.json([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: APP_CONFIG.androidPackageId,
          sha256_cert_fingerprints: APP_CONFIG.androidSha256Fingerprints,
        },
      },
    ]);
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'SYSTEMOPTIMA',
      appVersion: APP_CONFIG.appVersion,
      methodologyVersion: APP_CONFIG.methodologyVersion,
      storageBackend: repository.backendName,
      sessionSecretConfigured: APP_CONFIG.sessionSecretConfigured,
      geminiConfigured: APP_CONFIG.geminiConfigured,
      smtpConfigured: APP_CONFIG.smtpConfigured,
      githubTokenConfigured: APP_CONFIG.githubTokenConfigured,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/app/distribution', (_req, res) => {
    const apk = inspectPublishedApk();
    res.json({
      appVersion: APP_CONFIG.appVersion,
      pwa: {
        manifestUrl: '/manifest.webmanifest',
        installable: true,
      },
      android: {
        packageId: APP_CONFIG.androidPackageId,
        architecture: 'twa',
        assetLinksUrl: '/.well-known/assetlinks.json',
        assetLinksConfigured: APP_CONFIG.androidSha256Fingerprints.length > 0,
        apkAvailable: apk.available,
        apkDownloadUrl: apk.available ? '/downloads/systemoptima.apk' : null,
        apkSizeBytes: apk.sizeBytes,
        apkSha256: apk.sha256,
        playStoreUrl: APP_CONFIG.androidPlayStoreUrl || null,
      },
    });
  });

  app.get('/downloads/systemoptima.apk', (_req, res) => {
    const apk = inspectPublishedApk();
    if (!apk.available) {
      res.status(404).json({
        error: 'No signed Android APK artifact is currently published on this server.',
      });
      return;
    }
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', 'attachment; filename="systemoptima.apk"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(APP_CONFIG.androidApkPath);
  });

  app.get('/api/health/ready', async (_req, res) => {
    const dbCheck = await repository.checkHealth();
    const statusCode = dbCheck.ok ? 200 : 503;
    res.status(statusCode).json({
      status: dbCheck.ok ? 'ready' : 'degraded',
      storageBackend: repository.backendName,
      database: {
        ok: dbCheck.ok,
        latencyMs: dbCheck.latencyMs,
        ...(dbCheck.error ? { error: dbCheck.error } : {}),
      },
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/workspaces', workspaceRoutes);
  app.use('/api/workspaces', projectRoutes);

  // Unknown API route handler
  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Centralized error handler — avoids leaking stack traces
  app.use((err: unknown, req: RequestWithId, res: Response, _next: NextFunction) => {
    const status = (err as { statusCode?: number; status?: number })?.statusCode ||
      (err as { status?: number })?.status ||
      500;
    const message =
      err instanceof Error ? err.message : 'An unexpected server error occurred.';
    if (status >= 500) {
      console.error(
        JSON.stringify({
          level: 'error',
          event: 'http.unhandled_error',
          requestId: req.requestId || null,
          method: req.method,
          path: req.path,
          status,
          error: message,
          timestamp: new Date().toISOString(),
        }),
      );
    }
    res.status(status).json({
      error: status >= 500 ? 'Internal server error.' : message,
      ...(req.requestId ? { requestId: req.requestId } : {}),
    });
  });

  return app;
}
