import path from 'path';

function parseFingerprints(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(/[\s,;]+/)
    .map((item) => item.trim().toUpperCase())
    .filter((item) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(item));
}

export type UnverifiedAccountPolicy = 'advisory' | 'collaboration' | 'strict';

export interface SmtpSettings {
  configured: boolean;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  tlsRejectUnauthorized: boolean;
}

export function getSmtpSettings(): SmtpSettings {
  const host = (process.env.SMTP_HOST || '').trim();
  const from = (process.env.SMTP_FROM || '').trim();
  const parsedPort = Number(process.env.SMTP_PORT || 587);
  const port = Number.isFinite(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 587;
  const secureEnv = (process.env.SMTP_SECURE || '').trim().toLowerCase();
  const secure = secureEnv ? secureEnv === 'true' : port === 465;
  const tlsEnv = (process.env.SMTP_TLS_REJECT_UNAUTHORIZED || '').trim().toLowerCase();

  const user = (process.env.SMTP_USER || '').trim();
  const pass = process.env.SMTP_PASS || '';

  return {
    configured: Boolean(host && from && (!user || pass)),
    host,
    port,
    secure,
    user,
    pass,
    from,
    tlsRejectUnauthorized: tlsEnv !== 'false',
  };
}

export function getUnverifiedAccountPolicy(): UnverifiedAccountPolicy {
  const configured = (process.env.REQUIRE_VERIFIED_EMAIL || '').trim().toLowerCase();
  if (configured === 'strict' || configured === 'collaboration' || configured === 'advisory') {
    return configured;
  }
  return getSmtpSettings().configured ? 'collaboration' : 'advisory';
}

export function getTrustedAppBaseUrl(req?: {
  protocol?: string;
  headers?: Record<string, string | string[] | undefined>;
}): string {
  const configuredUrl = (process.env.APP_URL || '').trim();
  if (configuredUrl && configuredUrl !== 'MY_APP_URL') {
    try {
      const parsed = new URL(configuredUrl);
      if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && !parsed.username && !parsed.password) {
        return parsed.origin;
      }
    } catch {
      // ignore invalid APP_URL
    }
  }

  if (req?.headers) {
    const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim();
    if (/^[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(rawHost)) {
      const rawProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http')
        .split(',')[0]
        .trim()
        .toLowerCase();
      const proto = rawProto === 'https' ? 'https' : 'http';
      return `${proto}://${rawHost}`;
    }
  }

  return `http://localhost:${Number(process.env.PORT || 3000)}`;
}

export const APP_CONFIG = {
  appVersion: '1.0.0',
  port: Number(process.env.PORT || 3000),
  nodeEnv: process.env.NODE_ENV || 'development',
  storageBackend: (
    process.env.STORAGE_BACKEND ||
    (process.env.SQL_HOST && process.env.SQL_USER && process.env.SQL_PASSWORD && process.env.SQL_DB_NAME
      ? 'postgres'
      : 'local')
  ).toLowerCase(),
  dataFilePath: path.resolve(
    process.cwd(),
    process.env.DATA_FILE_PATH || 'data/systemoptima.db.json',
  ),
  sessionCookieName: 'systemoptima_session',
  sessionTtlMs: 1000 * 60 * 60 * 24, // 24 hours
  resetTokenTtlMs: 1000 * 60 * 30, // 30 minutes
  verificationTokenTtlMs: 1000 * 60 * 60 * 24, // 24 hours
  maxZipBytes: 15 * 1024 * 1024, // 15 MB encoded upload ceiling
  maxZipEntries: 1500,
  maxZipUncompressedBytes: 40 * 1024 * 1024,
  maxZipCompressionRatio: 50,
  maxSingleFileBytes: 250_000,
  maxFilesAnalyzed: 450,
  maxGithubFilesFetched: 140,
  liveFetchTimeoutMs: 10_000,
  liveMaxRedirects: 5,
  liveMaxResponseBytes: 2 * 1024 * 1024,
  liveMaxBrokenLinksChecked: 8,
  methodologyVersion: '1.0.0',
  androidPackageId: 'com.manyusitech.systemoptima',
  androidSha256Fingerprints: parseFingerprints(process.env.ANDROID_SHA256_FINGERPRINTS),
  androidPlayStoreUrl: (process.env.ANDROID_PLAY_STORE_URL || '').trim(),
  androidApkPath: path.resolve(
    process.cwd(),
    process.env.ANDROID_APK_PATH || 'android/releases/systemoptima-release.apk',
  ),
  get sessionSecretConfigured(): boolean {
    return Boolean(process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16);
  },
  get smtpConfigured(): boolean {
    return getSmtpSettings().configured;
  },
  get unverifiedAccountPolicy(): UnverifiedAccountPolicy {
    return getUnverifiedAccountPolicy();
  },
  geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
  githubTokenConfigured: Boolean(process.env.GITHUB_TOKEN),
  firestoreConfigured: Boolean(process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_APPLICATION_CREDENTIALS),
};

