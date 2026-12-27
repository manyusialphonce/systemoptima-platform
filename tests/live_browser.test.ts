import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  auditSetCookieHeaders,
  extractSeoMetadata,
  analyzeHtmlAccessibility,
} from '../server/engines/liveAssessor.js';
import { detectBrowserBinary, runBrowserInspection } from '../server/engines/browserInspector.js';
import { runAstAnalysis } from '../server/engines/astAnalyzer.js';
import { parseGitLabRepoUrl, buildGithubRawHeaders } from '../server/engines/githubImporter.js';
import { computeStageProgress, orchestrator } from '../server/engines/assessmentOrchestrator.js';
import { LocalFileRepository } from '../server/storage/localFileRepository.js';

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

test('auditSetCookieHeaders flags missing Secure, HttpOnly, and SameSite flags on HTTPS', () => {
  const cookies = auditSetCookieHeaders(['session=abc123; Path=/'], true);
  assert.equal(cookies.length, 1);
  assert.equal(cookies[0].name, 'session');
  assert.equal(cookies[0].secure, false);
  assert.equal(cookies[0].httpOnly, false);
  assert.equal(cookies[0].sameSite, null);
  assert.ok(cookies[0].issues.length >= 2);

  const safe = auditSetCookieHeaders(['sid=xyz; Secure; HttpOnly; SameSite=Lax'], true);
  assert.equal(safe[0].secure, true);
  assert.equal(safe[0].httpOnly, true);
  assert.equal(safe[0].sameSite, 'Lax');
  assert.equal(safe[0].issues.length, 0);
});

test('extractSeoMetadata and analyzeHtmlAccessibility extract real HTML signals', () => {
  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <title>Test App</title>
        <meta name="description" content="Sample description">
        <link rel="canonical" href="https://example.com/">
        <meta property="og:title" content="OG Title">
      </head>
      <body>
        <h1>Welcome</h1>
        <img src="/a.png">
        <input type="text" id="email">
        <button></button>
      </body>
    </html>
  `;
  const seo = extractSeoMetadata(html, 'Test App', true, true, 5);
  assert.equal(seo.title, 'Test App');
  assert.equal(seo.metaDescription, 'Sample description');
  assert.equal(seo.canonical, 'https://example.com/');
  assert.equal(seo.ogTitle, 'OG Title');
  assert.equal(seo.h1Count, 1);

  const a11y = analyzeHtmlAccessibility(html);
  assert.equal(a11y.htmlLang, null);
  assert.equal(a11y.imagesTotal, 1);
  assert.equal(a11y.imagesMissingAlt, 1);
  assert.equal(a11y.inputsTotal, 1);
  assert.equal(a11y.inputsMissingLabel, 1);
  assert.equal(a11y.buttonsMissingText, 1);
  assert.ok(a11y.checksFailed >= 3);
});

test('runBrowserInspection strictly blocks loopback and metadata IPs via SSRF validator', async () => {
  for (const blockedUrl of [
    'http://127.0.0.1:8080/',
    'http://localhost:3000/',
    'http://169.254.169.254/latest/meta-data/',
  ]) {
    await assert.rejects(
      () =>
        runBrowserInspection({
          workspaceId: 'ws_test',
          projectId: 'prj_test',
          assessmentId: 'asmt_test',
          url: blockedUrl,
        }),
      /blocked|private|loopback|local|metadata|not allowed|forbidden/i,
    );
  }
});

test('runBrowserInspection captures real Chromium screenshots, axe-core violations, console errors, and resource metrics against controlled local fixture', async () => {
  const { executablePath } = detectBrowserBinary();
  assert.ok(executablePath, 'Expected headless Chromium binary to be installed in container');

  const server = http.createServer((req, res) => {
    if (req.url === '/missing.js') {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('not found');
      return;
    }
    if (req.url === '/style.css') {
      res.writeHead(200, { 'Content-Type': 'text/css' });
      res.end('body { font-family: sans-serif; margin: 0; padding: 24px; } .tall { height: 1400px; background: linear-gradient(#f8fafc, #e2e8f0); } .low-contrast { color: #d1d5db; background: #ffffff; }');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>SYSTEMOPTIMA Fixture</title>
          <link rel="stylesheet" href="/style.css" />
        </head>
        <body>
          <main>
            <h1>Controlled Smoke Fixture</h1>
            <p class="low-contrast">Intentional contrast defect for axe-core</p>
            <img src="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='20' height='20'><rect width='20' height='20' fill='%233b82f6'/></svg>" />
            <input type="text" name="unlabeled" />
            <div class="tall">Scrollable content for full-page screenshot</div>
          </main>
          <script>console.error('fixture-console-error');</script>
          <script src="/missing.js"></script>
        </body>
      </html>
    `);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const fixtureUrl = `http://127.0.0.1:${address.port}/`;

  try {
    const out = await runBrowserInspection({
      workspaceId: 'ws_smoke',
      projectId: 'prj_smoke',
      assessmentId: 'asmt_smoke',
      url: fixtureUrl,
      _testUrlValidator: async (u: string) => {
        // Strictly restrict internal fixture test to this exact local ephemeral origin
        const parsed = new URL(u);
        if (parsed.origin !== new URL(fixtureUrl).origin) {
          throw new Error(`Blocked unexpected origin in test fixture: ${parsed.origin}`);
        }
      },
    });

    assert.equal(out.result.available, true, `Browser unavailable: ${out.result.reason}`);
    assert.equal(out.result.engine, 'playwright-chromium');
    assert.deepEqual(out.result.capturedViewports, ['desktop', 'tablet', 'mobile']);

    const pngArtifacts = out.artifacts.filter((a) => a.mimeType === 'image/png' && a.dataBase64);
    assert.ok(pngArtifacts.length >= 4, `Expected Desktop+FullPage+Tablet+Mobile PNGs, got ${pngArtifacts.length}`);

    for (const art of pngArtifacts) {
      const buf = Buffer.from(art.dataBase64!, 'base64');
      assert.ok(buf.length > 500, `PNG artifact ${art.title} unexpectedly small (${buf.length} bytes)`);
      assert.deepEqual(buf.subarray(0, 8), PNG_MAGIC, `${art.title} does not start with PNG magic bytes`);
    }

    assert.ok(
      out.result.consoleErrors.some((e) => e.message.includes('fixture-console-error')),
      'Expected console.error to be captured',
    );
    assert.ok(
      out.result.failedRequests.some((r) => r.url.includes('/missing.js') && r.status === 404),
      'Expected 404 sub-resource to be captured in failedRequests',
    );
    assert.ok(
      (out.result.axeViolations || []).length > 0,
      'Expected axe-core to detect intentional WCAG defects (missing alt/lang/label/contrast)',
    );
    assert.ok((out.result.networkResources || []).length >= 1, 'Expected resource timing entries');
    assert.ok((out.result.transferBytes?.total ?? 0) > 0, 'Expected non-zero transferBytes');
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});

test('astAnalyzer detects circular dependencies, layering violations, and complexity', () => {
  const result = runAstAnalysis(
    'ws_ast',
    'prj_ast',
    'asmt_ast',
    [
      {
        path: 'src/a/index.ts',
        size: 120,
        content: `import { b } from '../b/index';\nexport function a(x: number) { if (x > 0 && x < 10) { return b(x); } return 0; }`,
      },
      {
        path: 'src/b/index.ts',
        size: 100,
        content: `import { a } from '../a/index';\nexport function b(y: number) { return y > 2 ? a(y - 1) : 1; }`,
      },
    ],
  );
  assert.ok(result.architecture.filesParsed >= 2);
  assert.ok(result.architecture.circularDependencies.length >= 1, 'Expected circular dependency to be detected');
  assert.ok(result.findings.some((f) => f.category === 'architecture'), 'Expected architecture finding');
  assert.ok(result.visualArtifacts.some((v) => v.kind === 'architecture_graph'));
});

test('githubImporter parses GitLab URLs and attaches raw auth headers safely', () => {
  const parsed = parseGitLabRepoUrl('https://gitlab.com/my-org/sub/my-service');
  assert.equal(parsed.projectPath, 'my-org/sub/my-service');
  assert.equal(parsed.encodedPath, encodeURIComponent('my-org/sub/my-service'));
  const headersWithToken = buildGithubRawHeaders('secret-token-value');
  assert.equal(headersWithToken.Authorization, 'Bearer secret-token-value');
  const headersWithout = buildGithubRawHeaders('');
  assert.equal(headersWithout.Authorization, undefined);
});

test('assessmentOrchestrator computes stage progress and supports cancellation', () => {
  const progress = computeStageProgress([
    { key: 'a', label: 'A', status: 'completed', startedAt: null, completedAt: null, durationMs: 10, detail: null },
    { key: 'b', label: 'B', status: 'running', startedAt: null, completedAt: null, durationMs: null, detail: null },
    { key: 'c', label: 'C', status: 'pending', startedAt: null, completedAt: null, durationMs: null, detail: null },
    { key: 'd', label: 'D', status: 'pending', startedAt: null, completedAt: null, durationMs: null, detail: null },
  ]);
  assert.ok(progress >= 25 && progress < 100);

  const ac = orchestrator.registerJob('ws_orch', 'asmt_orch_1', 10_000);
  assert.equal(ac.signal.aborted, false);
  assert.equal(orchestrator.cancelJob('ws_wrong', 'asmt_orch_1', 'no'), false);
  assert.equal(orchestrator.cancelJob('ws_orch', 'asmt_orch_1', 'user cancelled'), true);
  assert.equal(ac.signal.aborted, true);
  orchestrator.releaseJob('asmt_orch_1');
});

test('LocalFileRepository stores visual artifacts and enforces user-scoped markNotificationRead', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'so-test-'));
  const dbPath = path.join(tmpDir, 'db.json');
  const repo = new LocalFileRepository(dbPath);
  try {
    const now = new Date().toISOString();
    await repo.createVisualArtifacts([
      {
        id: 'art_1',
        workspaceId: 'ws_1',
        projectId: 'prj_1',
        assessmentId: 'asmt_1',
        kind: 'screenshot_desktop',
        title: 'Desktop',
        mimeType: 'image/png',
        width: 1440,
        height: 900,
        viewport: '1440x900',
        dataBase64: 'AAAA',
        dataJson: null,
        caption: 'cap',
        sourceEngine: 'playwright-chromium',
        evidenceBasis: 'observed',
        createdAt: now,
      },
    ]);
    const list = await repo.listVisualArtifacts('ws_1', { projectId: 'prj_1' });
    assert.equal(list.length, 1);
    const crossWs = await repo.getVisualArtifact('ws_other', 'art_1');
    assert.equal(crossWs, null);

    await repo.createNotification({
      id: 'ntf_u1',
      workspaceId: 'ws_1',
      userId: 'user_a',
      title: 'Private Alert',
      message: 'Only for user_a',
      severity: 'info',
      read: false,
      linkView: null,
      createdAt: now,
    });
    const wrongUser = await repo.markNotificationRead('ws_1', 'ntf_u1', 'user_b');
    assert.equal(wrongUser, null);
    const rightUser = await repo.markNotificationRead('ws_1', 'ntf_u1', 'user_a');
    assert.ok(rightUser && rightUser.read === true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
