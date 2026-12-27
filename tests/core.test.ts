import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import AdmZip from 'adm-zip';
import {
  hashPassword,
  verifyPassword,
  signSessionToken,
  verifySessionToken,
  redactSecrets,
} from '../server/security/crypto.js';
import { isBlockedIp, validateOutboundUrl } from '../server/security/ssrf.js';
import { extractZipSafely, normalizeZipEntryPath } from '../server/engines/zipImporter.js';
import { discoverProject } from '../server/engines/discovery.js';
import { runStaticAnalysis, computeScorecard } from '../server/engines/staticAnalyzer.js';

describe('Security crypto utilities', () => {
  it('hashes and verifies passwords using salted scrypt', () => {
    const { hash, salt } = hashPassword('CorrectHorseBattery99!');
    assert.equal(verifyPassword('CorrectHorseBattery99!', hash, salt), true);
    assert.equal(verifyPassword('WrongPassword', hash, salt), false);
  });

  it('signs, verifies, and rejects tampered session tokens', () => {
    const token = signSessionToken({ uid: 'usr_1', email: 'dev@example.com', exp: Date.now() + 60_000 });
    const parsed = verifySessionToken(token);
    assert.equal(parsed?.uid, 'usr_1');
    const tampered = token.slice(0, -1) + (token.endsWith('a') ? 'b' : 'a');
    assert.equal(verifySessionToken(tampered), null);
  });

  it('rejects expired session tokens', () => {
    const token = signSessionToken({ uid: 'usr_1', email: 'dev@example.com', exp: Date.now() - 1000 });
    assert.equal(verifySessionToken(token), null);
  });

  it('redacts cloud tokens and hardcoded secrets', () => {
    const sample = 'const key = "AKIAIOSFODNN7EXAMPLE"; const password = "supersecretvalue123";';
    const clean = redactSecrets(sample);
    assert.ok(!clean.includes('AKIAIOSFODNN7EXAMPLE'));
    assert.ok(!clean.includes('supersecretvalue123'));
    assert.ok(clean.includes('[REDACTED'));
  });
});

describe('SSRF protection', () => {
  it('blocks private, loopback, link-local, and IPv6 internal addresses', () => {
    assert.equal(isBlockedIp('127.0.0.1'), true);
    assert.equal(isBlockedIp('10.0.0.5'), true);
    assert.equal(isBlockedIp('172.16.4.2'), true);
    assert.equal(isBlockedIp('192.168.1.10'), true);
    assert.equal(isBlockedIp('169.254.169.254'), true);
    assert.equal(isBlockedIp('::1'), true);
    assert.equal(isBlockedIp('::ffff:127.0.0.1'), true);
    assert.equal(isBlockedIp('93.184.216.34'), false);
  });

  it('rejects disallowed schemes, embedded credentials, and localhost URLs', async () => {
    await assert.rejects(() => validateOutboundUrl('file:///etc/passwd'));
    await assert.rejects(() => validateOutboundUrl('http://user:pass@example.com'));
    await assert.rejects(() => validateOutboundUrl('http://localhost:3000'));
    await assert.rejects(() => validateOutboundUrl('http://169.254.169.254/latest/meta-data/'));
  });
});

describe('ZIP importer security', () => {
  it('extracts valid source files and redacts .env values', () => {
    const zip = new AdmZip();
    zip.addFile('app/package.json', Buffer.from(JSON.stringify({ name: 'demo', dependencies: { express: '^4.21.0' } })));
    zip.addFile('app/.env', Buffer.from('API_SECRET=my_super_real_secret_token\n'));
    const result = extractZipSafely(zip.toBuffer());
    assert.equal(result.files.length, 2);
    const envFile = result.files.find((f) => f.path === '.env');
    assert.ok(envFile);
    assert.ok(!envFile!.content.includes('my_super_real_secret_token'));
    assert.ok(envFile!.content.includes('[REDACTED_ENV_VALUE]'));
  });

  it('rejects path traversal entries', () => {
    assert.equal(normalizeZipEntryPath('../escape.txt'), null);
    assert.equal(normalizeZipEntryPath('src/../../etc/passwd'), null);
    assert.equal(normalizeZipEntryPath('..\\windows\\system32\\cmd.exe'), null);
    assert.equal(normalizeZipEntryPath('src/valid.ts\0.png'), null);
    assert.equal(normalizeZipEntryPath('src/valid.ts'), 'src/valid.ts');
  });
});

describe('Discovery, static analysis, and transparent scoring', () => {
  it('detects stack, routes, findings, and leaves unassessed areas null', () => {
    const files = [
      {
        path: 'package.json',
        content: JSON.stringify({
          name: 'test-svc',
          dependencies: { express: '^4.21.0', react: '^19.0.0', request: '^2.88.2' },
        }),
        size: 100,
      },
      {
        path: 'Dockerfile',
        content: 'FROM node:latest\nWORKDIR /app\nCMD ["node", "index.js"]\n',
        size: 60,
      },
      {
        path: 'src/server.ts',
        content: `
import express from 'express';
const app = express();
app.get('/api/users', (req, res) => {
  const x = eval("1+1");
  res.json({ x });
});
`,
        size: 160,
      },
    ];

    const discovery = discoverProject(files, 'unit-test');
    assert.ok(discovery.frameworks.some((f) => f.name === 'Express.js'));
    assert.ok(discovery.frameworks.some((f) => f.name === 'React'));
    assert.equal(discovery.apiRoutesDetected.length, 1);
    assert.equal(discovery.apiRoutesDetected[0].path, '/api/users');

    const findings = runStaticAnalysis('ws_1', 'prj_1', 'asmt_1', files, discovery);
    assert.ok(findings.some((f) => f.title.includes('eval()')));
    assert.ok(findings.some((f) => f.title.includes('non-root USER')));
    assert.ok(findings.some((f) => f.title.includes('Deprecated npm dependency')));

    const scorecard = computeScorecard(discovery, findings, null);
    assert.ok(scorecard.overallScore !== null && scorecard.overallScore < 100);
    assert.ok(scorecard.evidenceCoveragePct > 0);
  });

  it('returns null overallScore when no evidence exists', () => {
    const emptyScorecard = computeScorecard(null, [], null);
    assert.equal(emptyScorecard.overallScore, null);
    assert.equal(emptyScorecard.evidenceCoveragePct, 0);
    assert.equal(emptyScorecard.unassessedAreas.length, 10);
  });

  it('detects secrets inside unredacted ZIP extraction while redacting emitted evidence', () => {
    const zip = new AdmZip();
    zip.addFile(
      'app/src/config.ts',
      Buffer.from('export const awsKey = "AKIAIOSFODNN7EXAMPLE";\nexport const gh = "ghp_1234567890abcdefghijklmnop";\n'),
    );
    const result = extractZipSafely(zip.toBuffer(), { redactBeforeReturn: false });
    const disc = discoverProject(result.files, 'secret-test.zip');
    const findings = runStaticAnalysis('ws_1', 'prj_1', 'asmt_1', result.files, disc);
    assert.ok(findings.some((f) => f.title.includes('AWS Access Key')));
    assert.ok(findings.some((f) => f.title.includes('GitHub token')));
    for (const f of findings) {
      assert.ok(!f.evidence.includes('AKIAIOSFODNN7EXAMPLE'));
      assert.ok(!f.evidence.includes('ghp_1234567890abcdefghijklmnop'));
    }
  });
});

describe('Hardening regressions', () => {
  it('rejects dot-segment GitHub repository URLs', async () => {
    const { parseGitHubRepoUrl } = await import('../server/engines/githubImporter.js');
    assert.throws(() => parseGitHubRepoUrl('https://github.com/../repo'));
    assert.throws(() => parseGitHubRepoUrl('https://github.com/owner/..'));
    assert.deepEqual(parseGitHubRepoUrl('https://github.com/acme/webapp'), { owner: 'acme', repo: 'webapp' });
  });

  it('refuses to overwrite a corrupted local JSON database file', async () => {
    const fs = await import('fs/promises');
    const os = await import('os');
    const path = await import('path');
    const { LocalFileRepository } = await import('../server/storage/localFileRepository.js');
    const badPath = path.join(os.tmpdir(), `so-corrupt-unit-${Date.now()}.json`);
    await fs.writeFile(badPath, '{NOT_VALID_JSON', 'utf8');
    try {
      const repo = new LocalFileRepository(badPath);
      await assert.rejects(() => repo.getUserByEmail('x@y.com'), /Refusing to overwrite/);
      const content = await fs.readFile(badPath, 'utf8');
      assert.equal(content, '{NOT_VALID_JSON');
    } finally {
      await fs.rm(badPath, { force: true }).catch(() => {});
    }
  });
});
