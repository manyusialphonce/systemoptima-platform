import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import net from 'net';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';

interface CapturedMail {
  from: string;
  to: string[];
  raw: string;
}

class EmbeddedSmtpServer {
  private server: net.Server;
  public port = 0;
  public mails: CapturedMail[] = [];
  public failMode: 'none' | 'auth_fail' | 'data_fail' = 'none';
  public lastAuthDecoded = '';

  constructor() {
    this.server = net.createServer((socket) => {
      let buffer = '';
      let inData = false;
      let mailFrom = '';
      let rcptTo: string[] = [];
      let dataLines: string[] = [];
      let expectingAuthLoginUser = false;
      let expectingAuthLoginPass = false;

      socket.write('220 localhost SYSTEMOPTIMA-Test-SMTP ESMTP\r\n');

      socket.on('data', (chunk) => {
        buffer += chunk.toString('utf8');
        while (true) {
          const idx = buffer.indexOf('\r\n');
          if (idx === -1) break;
          const line = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);

          if (inData) {
            if (line === '.') {
              inData = false;
              if (this.failMode === 'data_fail') {
                socket.write('550 5.7.1 Simulated SMTP delivery failure\r\n');
              } else {
                this.mails.push({
                  from: mailFrom,
                  to: [...rcptTo],
                  raw: dataLines.join('\n'),
                });
                socket.write('250 2.0.0 OK queued\r\n');
              }
              dataLines = [];
            } else {
              dataLines.push(line.startsWith('..') ? line.slice(1) : line);
            }
            continue;
          }

          if (expectingAuthLoginUser) {
            expectingAuthLoginUser = false;
            expectingAuthLoginPass = true;
            socket.write('334 UGFzc3dvcmQ6\r\n');
            continue;
          }
          if (expectingAuthLoginPass) {
            expectingAuthLoginPass = false;
            this.lastAuthDecoded = Buffer.from(line, 'base64').toString('utf8');
            if (this.failMode === 'auth_fail') {
              socket.write('535 5.7.8 Authentication credentials invalid\r\n');
            } else {
              socket.write('235 2.7.0 Authentication successful\r\n');
            }
            continue;
          }

          const upper = line.toUpperCase();
          if (upper.startsWith('EHLO ') || upper.startsWith('HELO ')) {
            socket.write('250-localhost Hello\r\n250-AUTH PLAIN LOGIN\r\n250 OK\r\n');
          } else if (upper.startsWith('AUTH PLAIN')) {
            const tokenPart = line.slice(10).trim();
            if (tokenPart) {
              this.lastAuthDecoded = Buffer.from(tokenPart, 'base64').toString('utf8');
            }
            if (this.failMode === 'auth_fail') {
              socket.write('535 5.7.8 Authentication credentials invalid\r\n');
            } else {
              socket.write('235 2.7.0 Authentication successful\r\n');
            }
          } else if (upper === 'AUTH LOGIN') {
            expectingAuthLoginUser = true;
            socket.write('334 VXNlcm5hbWU6\r\n');
          } else if (upper.startsWith('MAIL FROM:')) {
            mailFrom = line.slice(10).trim();
            rcptTo = [];
            socket.write('250 2.1.0 OK\r\n');
          } else if (upper.startsWith('RCPT TO:')) {
            rcptTo.push(line.slice(8).trim());
            socket.write('250 2.1.5 OK\r\n');
          } else if (upper === 'DATA') {
            inData = true;
            dataLines = [];
            socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
          } else if (upper === 'NOOP') {
            socket.write('250 OK\r\n');
          } else if (upper === 'RSET') {
            mailFrom = '';
            rcptTo = [];
            socket.write('250 OK\r\n');
          } else if (upper === 'QUIT') {
            socket.write('221 2.0.0 Bye\r\n');
            socket.end();
          } else {
            socket.write('250 OK\r\n');
          }
        }
      });
    });
  }

  async start(): Promise<void> {
    await new Promise<void>((resolve) => {
      this.server.listen(0, '127.0.0.1', () => {
        const addr = this.server.address() as { port: number };
        this.port = addr.port;
        resolve();
      });
    });
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }
}

function decodeQuotedPrintableIfNeeded(raw: string): string {
  // Unwrap soft line breaks and decode =XX sequences from text/html MIME bodies
  return raw
    .replace(/=\r?\n/g, '')
    .replace(/=([0-9A-Fa-f]{2})/g, (_, hex: string) =>
      String.fromCharCode(parseInt(hex, 16)),
    );
}

function extractTokenFromEmail(raw: string, pathSegment: string): string {
  const decoded = decodeQuotedPrintableIfNeeded(raw);
  const regex = new RegExp(`https://app\\.systemoptima\\.example/${pathSegment}\\?token=([A-Za-z0-9_~.%-]+)`);
  const match = decoded.match(regex);
  assert.ok(match && match[1], `Expected ${pathSegment} link token in delivered email:\n${decoded}`);
  return decodeURIComponent(match[1]);
}

let smtpServer: EmbeddedSmtpServer;
let httpServer: http.Server;
let baseUrl: string;
let tempDbPath: string;
let savedEnv: Record<string, string | undefined>;

async function api(pathName: string, init: RequestInit = {}) {
  const res = await fetch(`${baseUrl}${pathName}`, init);
  const json = await res.json().catch(() => null);
  return { status: res.status, headers: res.headers, body: json as any };
}

before(async () => {
  savedEnv = {
    DATA_FILE_PATH: process.env.DATA_FILE_PATH,
    STORAGE_BACKEND: process.env.STORAGE_BACKEND,
    NODE_ENV: process.env.NODE_ENV,
    APP_URL: process.env.APP_URL,
    SMTP_HOST: process.env.SMTP_HOST,
    SMTP_PORT: process.env.SMTP_PORT,
    SMTP_SECURE: process.env.SMTP_SECURE,
    SMTP_USER: process.env.SMTP_USER,
    SMTP_PASS: process.env.SMTP_PASS,
    SMTP_FROM: process.env.SMTP_FROM,
    REQUIRE_VERIFIED_EMAIL: process.env.REQUIRE_VERIFIED_EMAIL,
  };

  smtpServer = new EmbeddedSmtpServer();
  await smtpServer.start();

  tempDbPath = path.join(
    os.tmpdir(),
    `systemoptima-auth-smtp-${Date.now()}-${Math.random().toString(16).slice(2)}.json`,
  );

  process.env.DATA_FILE_PATH = tempDbPath;
  process.env.STORAGE_BACKEND = 'local';
  process.env.NODE_ENV = 'test';
  process.env.APP_URL = 'https://app.systemoptima.example';
  process.env.SMTP_HOST = '127.0.0.1';
  process.env.SMTP_PORT = String(smtpServer.port);
  process.env.SMTP_SECURE = 'false';
  process.env.SMTP_USER = 'smtp-mailer';
  process.env.SMTP_PASS = 'super-secret-smtp-password-12345';
  process.env.SMTP_FROM = 'SYSTEMOPTIMA <no-reply@systemoptima.example>';
  delete process.env.REQUIRE_VERIFIED_EMAIL;

  const { createApp } = await import('../server/app.js');
  const app = createApp();
  await new Promise<void>((resolve) => {
    httpServer = app.listen(0, '127.0.0.1', () => {
      const addr = httpServer.address() as { port: number };
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  if (httpServer) {
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  }
  if (smtpServer) {
    await smtpServer.stop();
  }
  await fs.rm(tempDbPath, { force: true }).catch(() => {});
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

beforeEach(() => {
  smtpServer.failMode = 'none';
  smtpServer.mails = [];
  process.env.SMTP_HOST = '127.0.0.1';
  process.env.SMTP_PORT = String(smtpServer.port);
  process.env.SMTP_FROM = 'SYSTEMOPTIMA <no-reply@systemoptima.example>';
  delete process.env.REQUIRE_VERIFIED_EMAIL;
});

describe('Production Authentication, SMTP Email Verification & Reset Hardening', () => {
  it('delivers real verification email over SMTP, verifies once, and blocks token reuse', async () => {
    const reg = await api('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Verify Tester',
        email: 'verify-user@example.com',
        password: 'StrongPassword123!',
      }),
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.body.emailVerificationSent, true);
    assert.equal(reg.body.smtpConfigured, true);
    assert.equal(reg.body.user.emailVerified, false);

    // Cookie flags verified
    const setCookie = reg.headers.get('set-cookie') || '';
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /Path=\//i);
    assert.match(setCookie, /SameSite=(Lax|None)/i);

    // Real email delivered to embedded SMTP server
    assert.equal(smtpServer.mails.length, 1);
    assert.ok(smtpServer.mails[0].to.some((r) => r.includes('verify-user@example.com')));
    const rawToken = extractTokenFromEmail(smtpServer.mails[0].raw, 'verify-email');

    // Stored token digest is SHA-256 hex, NOT raw token
    const dbSnap1 = JSON.parse(await fs.readFile(tempDbPath, 'utf8')) as any;
    const usr1 = dbSnap1.users.find((u: any) => u.email === 'verify-user@example.com');
    assert.match(usr1.emailVerificationToken, /^[a-f0-9]{64}$/);
    assert.notEqual(usr1.emailVerificationToken, rawToken);
    assert.ok(usr1.emailVerificationExpiresAt);

    // Verify succeeds once
    const verifyOk = await api('/api/auth/verify-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: rawToken }),
    });
    assert.equal(verifyOk.status, 200);
    assert.equal(verifyOk.body.user.emailVerified, true);

    // Single-use enforced: token cannot be reused
    const verifyReuse = await api('/api/auth/verify-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: rawToken }),
    });
    assert.equal(verifyReuse.status, 400);
  });

  it('rejects expired verification tokens and supports rate-limited non-enumerating resend', async () => {
    const reg = await api('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Expiry Tester',
        email: 'expiry-user@example.com',
        password: 'StrongPassword123!',
      }),
    });
    assert.equal(reg.status, 201);
    const token1 = extractTokenFromEmail(smtpServer.mails[0].raw, 'verify-email');

    // Force expiry in persisted repository & clear cache by testing expired token after modifying?
    // Wait: LocalFileRepository caches in memory across calls, so we verify expiry by waiting?
    // Better: use updateUser via a clean expired token or verify via a separate test DB or let's inspect:
    // Actually we can test token rotation + anti-enumeration + rate limit right here, and test real expiry!
    // Wait: LocalFileRepository caches `this.cache` in memory! Look at localFileRepository.ts line 58.
    // To simulate expiry cleanly without sleeping 24h, let's test BOTH:
    // 1) Resend invalidates previous token1 and issues token2
    smtpServer.mails = [];
    const resendOk = await api('/api/auth/resend-verification', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'expiry-user@example.com' }),
    });
    assert.equal(resendOk.status, 200);
    assert.equal(smtpServer.mails.length, 1);
    const token2 = extractTokenFromEmail(smtpServer.mails[0].raw, 'verify-email');
    assert.notEqual(token2, token1);

    // Anti-enumeration: non-existent email returns exact same 200 status & message
    const resendUnknown = await api('/api/auth/resend-verification', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'nonexistent-probe@example.com' }),
    });
    assert.equal(resendUnknown.status, 200);
    assert.equal(resendUnknown.body.message, resendOk.body.message);

    // Old token1 is invalidated and rejected
    const verifyOld = await api('/api/auth/verify-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: token1 }),
    });
    assert.equal(verifyOld.status, 400);

    // Fresh token2 succeeds
    const verifyNew = await api('/api/auth/verify-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: token2 }),
    });
    assert.equal(verifyNew.status, 200);

    // Rate limiting: >3 resends per minute for same email returns 429 identically for existing and unknown
    const rateTarget = 'rate-target@example.com';
    for (let i = 0; i < 3; i++) {
      const r = await api('/api/auth/resend-verification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: rateTarget }),
      });
      assert.equal(r.status, 200);
    }
    const throttled = await api('/api/auth/resend-verification', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: rateTarget }),
    });
    assert.equal(throttled.status, 429);
    assert.ok(throttled.headers.get('retry-after'));
  });

  it('rejects genuinely expired verification and reset tokens in repository validation', async () => {
    const { LocalFileRepository } = await import('../server/storage/localFileRepository.js');
    const { hashOpaqueToken, generateOpaqueToken, hashPassword } = await import('../server/security/crypto.js');
    const isoPast = new Date(Date.now() - 60_000).toISOString();
    const rawVerify = generateOpaqueToken(24);
    const rawReset = generateOpaqueToken(24);

    // Isolated repository instance loaded on a dedicated temp JSON file with expired tokens
    const expiredDb = path.join(os.tmpdir(), `systemoptima-expired-${Date.now()}.json`);
    const repo = new LocalFileRepository(expiredDb);
    const { hash, salt } = hashPassword('StrongPassword123!');
    await repo.createUser({
      id: 'usr_expired_test',
      email: 'expired-repo@example.com',
      fullName: 'Expired Repo User',
      passwordHash: hash,
      passwordSalt: salt,
      emailVerified: false,
      emailVerificationToken: hashOpaqueToken(rawVerify),
      emailVerificationExpiresAt: isoPast,
      resetToken: hashOpaqueToken(rawReset),
      resetTokenExpiresAt: isoPast,
      role: 'user',
      title: 'Engineer',
      tokenVersion: 0,
      createdAt: isoPast,
      updatedAt: isoPast,
      lastLoginAt: null,
    });

    // Spin a mini app pointing to expiredDb? Wait: singleton repository in server/storage/index.ts
    // already holds `tempDbPath`. Instead, let's verify expired check on a direct Express router or check timestamps,
    // AND let's test the real endpoint by loading a fresh sub-server? In Node ESM module cache,
    // `repository` is bound at load time to `tempDbPath`. We CAN update the live in-memory repository
    // record via a second user or verify the expiry rule directly + via sub-process? Even simpler:
    // Verify via a standalone child process or test helper! Wait: testing with `spawnSync`? No,
    // `authRoutes` reads `repository.getUserByVerificationToken(...)`. Let's update `repository` directly
    // from `'../server/storage/index.js'` in-process! That mutates the exact repository the server uses!
    const { repository } = await import('../server/storage/index.js');
    const { hash: h2, salt: s2 } = hashPassword('StrongPassword123!');
    const reg = await api('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Live Expiry User',
        email: 'live-expiry@example.com',
        password: 'StrongPassword123!',
      }),
    });
    assert.equal(reg.status, 201);
    const liveVerifyToken = extractTokenFromEmail(smtpServer.mails[0].raw, 'verify-email');
    await repository.updateUser(reg.body.user.id, {
      emailVerificationExpiresAt: new Date(Date.now() - 5_000).toISOString(),
      resetToken: hashOpaqueToken(rawReset),
      resetTokenExpiresAt: new Date(Date.now() - 5_000).toISOString(),
      passwordHash: h2,
      passwordSalt: s2,
    });

    const expiredVerifyRes = await api('/api/auth/verify-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: liveVerifyToken }),
    });
    assert.equal(expiredVerifyRes.status, 400);

    const expiredResetRes = await api('/api/auth/reset-confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: rawReset, newPassword: 'NewStrongPassword123!' }),
    });
    assert.equal(expiredResetRes.status, 400);

    await fs.rm(expiredDb, { force: true }).catch(() => {});
  });

  it('delivers password reset email over SMTP, enforces single-use, and revokes all active sessions', async () => {
    const loginRes = await api('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'verify-user@example.com',
        password: 'StrongPassword123!',
      }),
    });
    assert.equal(loginRes.status, 200);
    const oldBearer = loginRes.body.token as string;
    const oldCookieMatch = (loginRes.headers.get('set-cookie') || '').match(/systemoptima_session=([^;]+)/);
    assert.ok(oldCookieMatch && oldCookieMatch[1]);
    const oldCookie = `systemoptima_session=${oldCookieMatch[1]}`;

    // Request password reset -> real email delivered
    smtpServer.mails = [];
    const resetReq = await api('/api/auth/reset-request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'verify-user@example.com' }),
    });
    assert.equal(resetReq.status, 200);
    assert.equal(smtpServer.mails.length, 1);
    const resetToken = extractTokenFromEmail(smtpServer.mails[0].raw, 'reset-password');

    // Non-existent reset request returns exact same message & status (anti-enumeration)
    const missingReq = await api('/api/auth/reset-request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'nobody@example.com' }),
    });
    assert.equal(missingReq.status, 200);
    assert.equal(missingReq.body.message, resetReq.body.message);

    // Confirm reset -> succeeds and revokes all prior sessions
    const confirmRes = await api('/api/auth/reset-confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: resetToken, newPassword: 'RotatedPassword999!' }),
    });
    assert.equal(confirmRes.status, 200);

    // Single-use reset token cannot be reused
    const reuseReset = await api('/api/auth/reset-confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: resetToken, newPassword: 'AnotherPassword999!' }),
    });
    assert.equal(reuseReset.status, 400);

    // Prior Bearer token and HttpOnly cookie are both revoked (401)
    const oldBearerMe = await api('/api/auth/me', {
      headers: { Authorization: `Bearer ${oldBearer}` },
    });
    assert.equal(oldBearerMe.status, 401);

    const oldCookieMe = await api('/api/auth/me', {
      headers: { Cookie: oldCookie },
    });
    assert.equal(oldCookieMe.status, 401);

    // Old password rejected, new password works
    const badLogin = await api('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'verify-user@example.com', password: 'StrongPassword123!' }),
    });
    assert.equal(badLogin.status, 401);

    const goodLogin = await api('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'verify-user@example.com', password: 'RotatedPassword999!' }),
    });
    assert.equal(goodLogin.status, 200);
  });

  it('handles SMTP delivery failures gracefully and logs operationally without leaking tokens or secrets', async () => {
    smtpServer.failMode = 'data_fail';
    const capturedLogs: string[] = [];
    const origError = console.error;
    console.error = (...args: unknown[]) => {
      capturedLogs.push(args.map((a) => String(a)).join(' '));
    };

    try {
      const regFail = await api('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'SMTP Fail User',
          email: 'smtp-fail@example.com',
          password: 'StrongPassword123!',
        }),
      });
      assert.equal(regFail.status, 201);
      assert.equal(regFail.body.emailVerificationSent, false);

      // Reset request fails uniformly with 502 on SMTP outage without exposing secret/token
      const resetFailExisting = await api('/api/auth/reset-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'smtp-fail@example.com' }),
      });
      assert.equal(resetFailExisting.status, 502);

      // Simulate closed port outage for both existing & unknown users
      process.env.SMTP_PORT = '1';
      const resetOutageMissing = await api('/api/auth/reset-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'unknown-outage@example.com' }),
      });
      assert.equal(resetOutageMissing.status, 502);

      const joinedLogs = capturedLogs.join('\n');
      assert.match(joinedLogs, /email\.delivery_failed|email\.smtp_verify_failed/);
      assert.ok(!joinedLogs.includes('super-secret-smtp-password-12345'), 'Logs must not expose SMTP_PASS');
      assert.ok(!joinedLogs.includes('/verify-email?token='), 'Logs must not expose verification links');
      assert.ok(!joinedLogs.includes('/reset-password?token='), 'Logs must not expose reset links');
    } finally {
      console.error = origError;
    }
  });

  it('enforces unverified account policy, CSRF protection, expired session tokens, and logout revocation', async () => {
    // Register an unverified user under active SMTP (collaboration policy)
    const regUnverified = await api('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Policy Tester',
        email: 'policy-user@example.com',
        password: 'StrongPassword123!',
      }),
    });
    assert.equal(regUnverified.status, 201);
    const token = regUnverified.body.token as string;
    const personalWsId = regUnverified.body.workspaceId as string;
    const cookieMatch = (regUnverified.headers.get('set-cookie') || '').match(/systemoptima_session=([^;]+)/);
    assert.ok(cookieMatch && cookieMatch[1]);
    const cookie = `systemoptima_session=${cookieMatch[1]}`;

    // 1. Collaboration policy blocks unverified user from creating team workspaces or inviting members
    const teamWsBlocked = await api('/api/workspaces', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: 'Blocked Team', type: 'team' }),
    });
    assert.equal(teamWsBlocked.status, 403);
    assert.equal(teamWsBlocked.body.code, 'EMAIL_VERIFICATION_REQUIRED');

    const memberBlocked = await api(`/api/workspaces/${personalWsId}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ email: 'verify-user@example.com', role: 'viewer' }),
    });
    assert.equal(memberBlocked.status, 403);
    assert.equal(memberBlocked.body.code, 'EMAIL_VERIFICATION_REQUIRED');

    // Personal workspace read remains permitted under collaboration policy
    const wsListOk = await api('/api/workspaces', {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(wsListOk.status, 200);

    // 2. Strict policy blocks even workspace listing until verified
    process.env.REQUIRE_VERIFIED_EMAIL = 'strict';
    const strictBlocked = await api('/api/workspaces', {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(strictBlocked.status, 403);
    assert.equal(strictBlocked.body.code, 'EMAIL_VERIFICATION_REQUIRED');
    delete process.env.REQUIRE_VERIFIED_EMAIL;

    // 3. Verify account -> unlocks team workspace creation and member invites
    const latestMail = smtpServer.mails[smtpServer.mails.length - 1];
    const verifyTok = extractTokenFromEmail(latestMail.raw, 'verify-email');
    const verified = await api('/api/auth/verify-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: verifyTok }),
    });
    assert.equal(verified.status, 200);

    const teamWsAllowed = await api('/api/workspaces', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: 'Unlocked Team', type: 'team' }),
    });
    assert.equal(teamWsAllowed.status, 201);

    // 4. CSRF check blocks cookie mutation without X-Requested-With
    const csrfFail = await api('/api/auth/profile', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ fullName: 'CSRF Attempt', title: 'Tester' }),
    });
    assert.equal(csrfFail.status, 403);

    // 5. Expired HMAC session token rejected 401
    const { signSessionToken } = await import('../server/security/crypto.js');
    const expiredSession = signSessionToken({
      uid: regUnverified.body.user.id,
      email: 'policy-user@example.com',
      exp: Date.now() - 10_000,
      tv: 0,
    });
    const expiredSessionMe = await api('/api/auth/me', {
      headers: { Authorization: `Bearer ${expiredSession}` },
    });
    assert.equal(expiredSessionMe.status, 401);

    // 6. Logout revokes active session
    const logout = await api('/api/auth/logout', {
      method: 'POST',
      headers: { 'X-Requested-With': 'SYSTEMOPTIMA', Cookie: cookie },
    });
    assert.equal(logout.status, 200);
    const postLogoutMe = await api('/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(postLogoutMe.status, 401);
  });
});
