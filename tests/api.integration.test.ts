import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import AdmZip from 'adm-zip';

let server: http.Server;
let baseUrl: string;
let tempDbPath: string;

before(async () => {
  tempDbPath = path.join(os.tmpdir(), `systemoptima-test-${Date.now()}-${Math.random().toString(16).slice(2)}.json`);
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
});

async function api(pathname: string, options: RequestInit = {}) {
  const resp = await fetch(`${baseUrl}${pathname}`, options);
  const body = (await resp.json().catch(() => null)) as Record<string, any> | null;
  return { status: resp.status, body };
}

describe('SYSTEMOPTIMA API integration & security boundaries', () => {
  it('enforces auth, workspace isolation, ZIP scanning, finding updates, RBAC, SSRF guard, and reports', async () => {
    // 1. Health endpoint works
    const health = await api('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.body?.service, 'SYSTEMOPTIMA');

    // 2. Unauthenticated workspace access rejected
    const unauth = await api('/api/workspaces');
    assert.equal(unauth.status, 401);

    // 3. Register User A (owner)
    const regA = await api('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Alice Owner',
        email: 'alice@example.com',
        password: 'StrongPassword123!',
      }),
    });
    assert.equal(regA.status, 201);
    const tokenA = regA.body?.token as string;
    const wsA = regA.body?.workspaceId as string;
    assert.ok(tokenA && wsA);

    // 4. Register User B and ensure cross-workspace isolation returns 403
    const regB = await api('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Bob Engineer',
        email: 'bob@example.com',
        password: 'StrongPassword123!',
      }),
    });
    assert.equal(regB.status, 201);
    const tokenB = regB.body?.token as string;

    const crossTenant = await api(`/api/workspaces/${wsA}/projects`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(crossTenant.status, 403);

    // 5. Create project in Workspace A
    const createPrj = await api(`/api/workspaces/${wsA}/projects`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({
        name: 'Payments Service',
        sourceType: 'zip',
      }),
    });
    assert.equal(createPrj.status, 201);
    const projectId = createPrj.body?.project.id as string;

    // 6. Upload ZIP archive and verify real discovery & findings persistence
    const zip = new AdmZip();
    zip.addFile('repo/package.json', Buffer.from(JSON.stringify({ name: 'payments', dependencies: { express: '^4.21.0' } })));
    zip.addFile('repo/src/index.ts', Buffer.from('export function bad(x: string) { return eval(x); }\n'));
    const uploadResp = await fetch(`${baseUrl}/api/workspaces/${wsA}/projects/${projectId}/upload-zip`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/zip',
        'X-File-Name': 'payments.zip',
      },
      body: new Uint8Array(zip.toBuffer()),
    });
    assert.equal(uploadResp.status, 201);
    const uploadJson = (await uploadResp.json()) as any;
    assert.equal(uploadJson.discovery.totalFilesScanned, 2);
    assert.ok(uploadJson.findings.length >= 1);
    const findingId = uploadJson.findings[0].id as string;

    // 7. Update finding status
    const updateFinding = await api(`/api/workspaces/${wsA}/findings/${findingId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({ verificationStatus: 'resolved' }),
    });
    assert.equal(updateFinding.status, 200);
    assert.equal(updateFinding.body?.finding.verificationStatus, 'resolved');

    // 8. Live URL SSRF protection blocks localhost/metadata URLs
    const ssrfAttempt = await api(`/api/workspaces/${wsA}/assessments/live`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({
        projectId,
        url: 'http://169.254.169.254/latest/meta-data/',
        authorized: true,
      }),
    });
    assert.equal(ssrfAttempt.status, 400);

    // 9. Generate technical report
    const reportRes = await api(`/api/workspaces/${wsA}/reports`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({ projectId, type: 'technical' }),
    });
    assert.equal(reportRes.status, 201);
    assert.ok(reportRes.body?.report.markdown.includes('Payments Service'));

    // 10. Invite User B as viewer and confirm viewer cannot create projects (403)
    const addMember = await api(`/api/workspaces/${wsA}/members`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({ email: 'bob@example.com', role: 'viewer' }),
    });
    assert.equal(addMember.status, 201);

    const viewerWrite = await api(`/api/workspaces/${wsA}/projects`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenB}`,
      },
      body: JSON.stringify({ name: 'Unauthorized Project', sourceType: 'manual' }),
    });
    assert.equal(viewerWrite.status, 403);

    // 11. Secret detection works through real ZIP upload while evidence remains redacted
    const secZip = new AdmZip();
    secZip.addFile('repo/src/keys.ts', Buffer.from('export const k = "AKIAIOSFODNN7EXAMPLE";\n'));
    const secResp = await fetch(`${baseUrl}/api/workspaces/${wsA}/projects/${projectId}/upload-zip`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/zip',
        'X-File-Name': 'keys.zip',
      },
      body: new Uint8Array(secZip.toBuffer()),
    });
    assert.equal(secResp.status, 201);
    const secJson = (await secResp.json()) as any;
    const awsFinding = secJson.findings.find((f: any) => String(f.title).includes('AWS Access Key'));
    assert.ok(awsFinding, 'Expected AWS Access Key finding from ZIP upload');
    assert.ok(!awsFinding.evidence.includes('AKIAIOSFODNN7EXAMPLE'), 'Expected secret value to be redacted in evidence');

    // 12. analyze-files returns 404 on unknown project and 400 on traversal path
    const missingPrj = await api(`/api/workspaces/${wsA}/projects/prj_missing/analyze-files`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ files: [{ path: 'a.ts', content: 'export const a = 1;' }] }),
    });
    assert.equal(missingPrj.status, 404);

    const traversalPrj = await api(`/api/workspaces/${wsA}/projects/${projectId}/analyze-files`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ files: [{ path: '../evil.ts', content: 'export const a = 1;' }] }),
    });
    assert.equal(traversalPrj.status, 400);

    // 13. Optimization workflow blocks unapproved transitions to implemented/testing/verified
    const createOpt = await api(`/api/workspaces/${wsA}/optimizations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        projectId,
        title: 'Harden headers',
        description: 'Add missing security headers',
        proposedChange: 'Set CSP and HSTS middleware',
        reason: 'Reduce browser risk',
      }),
    });
    assert.equal(createOpt.status, 201);
    const optId = createOpt.body?.optimization.id as string;

    const bypassImpl = await api(`/api/workspaces/${wsA}/optimizations/${optId}/transition`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ stage: 'implemented' }),
    });
    assert.equal(bypassImpl.status, 409);

    const approveOpt = await api(`/api/workspaces/${wsA}/optimizations/${optId}/transition`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ stage: 'approved' }),
    });
    assert.equal(approveOpt.status, 200);

    const implAfterApprove = await api(`/api/workspaces/${wsA}/optimizations/${optId}/transition`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ stage: 'implemented' }),
    });
    assert.equal(implAfterApprove.status, 200);

    // 14. Reset-request does not enumerate accounts & logout revokes active bearer token
    const rstExisting = await api('/api/auth/reset-request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@example.com' }),
    });
    const rstMissing = await api('/api/auth/reset-request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'does-not-exist@example.com' }),
    });
    assert.equal(rstExisting.body?.message, rstMissing.body?.message);

    const dbSnapshot = JSON.parse(await fs.readFile(tempDbPath, 'utf8')) as any;
    const aliceRecord = dbSnapshot.users.find((u: any) => u.email === 'alice@example.com');
    assert.match(aliceRecord.resetToken, /^[a-f0-9]{64}$/);

    const logoutRes = await api('/api/auth/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(logoutRes.status, 200);

    const revokedMe = await api('/api/auth/me', {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(revokedMe.status, 401);
  });
});
