import type {
  EngineeringScorecard,
  Finding,
  FindingCategory,
  FindingSeverity,
  LiveCheckSummary,
  ProjectDiscovery,
  ScorecardDimension,
  StoredFileSnapshot,
} from '../../src/shared/types.js';
import { APP_CONFIG } from '../config.js';
import { generateId, redactSecrets } from '../security/crypto.js';

interface PatternRule {
  ruleId: string;
  title: string;
  description: string;
  severity: FindingSeverity;
  category: FindingCategory;
  regex: RegExp;
  rootCause: string;
  remediation: string;
  confidence: 'high' | 'medium' | 'low';
  effort: 'small' | 'medium' | 'large';
  fileFilter?: RegExp;
  excludeFilter?: RegExp;
}

const STATIC_RULES: PatternRule[] = [
  {
    ruleId: 'SEC-AWS-KEY',
    title: 'Potential AWS Access Key ID in source',
    description: 'A string matching an AWS access key identifier format was detected in the repository.',
    severity: 'critical',
    category: 'security',
    regex: /\bAKIA[0-9A-Z]{16}\b/,
    rootCause: 'Cloud credentials appear to be embedded in source code instead of being supplied via secret management or IAM roles.',
    remediation: 'Revoke and rotate this key in AWS IAM immediately. Load credentials through environment variables or workload identity.',
    confidence: 'high',
    effort: 'small',
    excludeFilter: /\.example$|\.md$/i,
  },
  {
    ruleId: 'SEC-GH-TOKEN',
    title: 'Potential GitHub token in source',
    description: 'A string matching a GitHub personal access or app token prefix was detected.',
    severity: 'critical',
    category: 'security',
    regex: /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/,
    rootCause: 'Source control tokens committed to code expose repositories and CI pipelines to unauthorized access.',
    remediation: 'Revoke the token immediately in GitHub settings and move it to encrypted CI/server secrets.',
    confidence: 'high',
    effort: 'small',
    excludeFilter: /\.example$|\.md$/i,
  },
  {
    ruleId: 'SEC-PRIV-KEY',
    title: 'Private key material detected',
    description: 'A PEM-formatted private key header was found inside a tracked file.',
    severity: 'critical',
    category: 'security',
    regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/,
    rootCause: 'Private cryptographic keys stored in repositories risk permanent compromise once cloned or pushed.',
    remediation: 'Remove the key from source control history, rotate the keypair, and store keys inside a secrets manager.',
    confidence: 'high',
    effort: 'small',
  },
  {
    ruleId: 'SEC-HARDCODED-SECRET',
    title: 'Possible hardcoded credential or secret assignment',
    description: 'An identifier named password, secret, apiKey, or token is assigned a non-placeholder literal value.',
    severity: 'high',
    category: 'security',
    regex: /\b(?:password|passwd|api_?key|access_?token|client_?secret|jwt_?secret)\s*[:=]\s*['"](?!(?:MY_|YOUR_|CHANGEME|example|test|dummy|placeholder|\[REDACTED))[^'"\s]{10,}['"]/i,
    rootCause: 'Hardcoding secrets inside source files couples credentials to code deployments and exposes them in VCS.',
    remediation: 'Replace the literal value with a server-side environment variable lookup and add a placeholder to .env.example.',
    confidence: 'medium',
    effort: 'small',
    fileFilter: /\.(ts|tsx|js|jsx|mjs|py|go|rb|php|java|cs|yaml|yml|json)$/i,
    excludeFilter: /(\.test\.|\.spec\.|\.example$|\.md$|package-lock\.json|yarn\.lock)/i,
  },
  {
    ruleId: 'SEC-EVAL',
    title: 'Dynamic code execution via eval() or new Function()',
    description: 'Code invokes eval() or the Function constructor, which executes arbitrary strings as code.',
    severity: 'high',
    category: 'security',
    regex: /\b(?:eval\s*\(|new\s+Function\s*\()/,
    rootCause: 'Evaluating dynamic strings breaks static safety guarantees and enables remote code execution or XSS if input is tainted.',
    remediation: 'Replace dynamic evaluation with safe data parsing (JSON.parse), explicit lookup maps, or a constrained expression parser.',
    confidence: 'high',
    effort: 'medium',
    fileFilter: /\.(ts|tsx|js|jsx|mjs|cjs|py)$/i,
    excludeFilter: /(\.test\.|\.spec\.)/i,
  },
  {
    ruleId: 'SEC-XSS-SINK',
    title: 'Unsafe HTML injection sink detected',
    description: 'Direct assignment to innerHTML, outerHTML, document.write, or React dangerouslySetInnerHTML was found.',
    severity: 'high',
    category: 'security',
    regex: /\b(?:dangerouslySetInnerHTML|innerHTML\s*=|outerHTML\s*=|document\.write\s*\()/,
    rootCause: 'Writing untrusted strings directly into raw HTML DOM sinks exposes users to cross-site scripting (XSS).',
    remediation: 'Use safe framework text rendering or sanitize untrusted HTML with a strictly configured sanitizer such as DOMPurify.',
    confidence: 'medium',
    effort: 'small',
    fileFilter: /\.(ts|tsx|js|jsx|html)$/i,
  },
  {
    ruleId: 'SEC-SHELL-EXEC',
    title: 'Shell command execution pattern detected',
    description: 'Use of child_process exec/execSync or os.system/subprocess shell=True can allow command injection if given untrusted arguments.',
    severity: 'high',
    category: 'security',
    regex: /\b(?:execSync\s*\(|child_process['"]\)?\.(?:exec)\s*\(|os\.system\s*\(|shell\s*=\s*True)/,
    rootCause: 'Invoking a system shell with interpolated strings allows attacker-controlled metacharacters to execute arbitrary commands.',
    remediation: 'Prefer parameterized APIs (execFile/spawn with shell: false and argument arrays) and strictly validate inputs.',
    confidence: 'medium',
    effort: 'medium',
    fileFilter: /\.(ts|tsx|js|jsx|mjs|py)$/i,
  },
  {
    ruleId: 'SEC-TLS-DISABLED',
    title: 'TLS certificate verification disabled',
    description: 'Outbound TLS verification appears to be disabled via rejectUnauthorized: false or verify=False.',
    severity: 'high',
    category: 'security',
    regex: /(?:rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*['"]?\s*[:=]\s*['"]?0|verify\s*=\s*False)/,
    rootCause: 'Disabling certificate verification exposes network traffic to man-in-the-middle interception.',
    remediation: 'Re-enable TLS verification and configure trusted CA certificates properly in non-local environments.',
    confidence: 'high',
    effort: 'small',
    fileFilter: /\.(ts|tsx|js|jsx|py|go|yaml|yml|env)$/i,
  },
  {
    ruleId: 'SEC-SQL-CONCAT',
    title: 'Potential interpolated SQL query construction',
    description: 'A SQL keyword statement appears to be constructed using template literal interpolation or string concatenation.',
    severity: 'high',
    category: 'database',
    regex: /\b(?:SELECT|INSERT|UPDATE|DELETE)\b[^;\n]{0,120}(?:\$\{|'\s*\+\s*\w|"\s*\+\s*\w)/i,
    rootCause: 'Interpolating variables directly into SQL text allows SQL injection attacks.',
    remediation: 'Use parameterized queries or prepared statements provided by your database driver or ORM.',
    confidence: 'medium',
    effort: 'medium',
    fileFilter: /\.(ts|tsx|js|jsx|py|go|java|php|rb|cs)$/i,
  },
  {
    ruleId: 'SEC-WEAK-HASH',
    title: 'Weak cryptographic hash algorithm (MD5/SHA-1)',
    description: 'MD5 or SHA-1 was referenced in a cryptographic context.',
    severity: 'medium',
    category: 'security',
    regex: /createHash\s*\(\s*['"](?:md5|sha1)['"]\s*\)|hashlib\.(?:md5|sha1)\s*\(/i,
    rootCause: 'MD5 and SHA-1 are vulnerable to collision attacks and unsuitable for passwords, signatures, or integrity tokens.',
    remediation: 'Use SHA-256/SHA-512 for digests and scrypt, Argon2, or bcrypt for password hashing.',
    confidence: 'high',
    effort: 'small',
    fileFilter: /\.(ts|tsx|js|jsx|py)$/i,
  },
  {
    ruleId: 'SEC-CORS-WILDCARD',
    title: 'Permissive wildcard CORS configuration',
    description: 'Access-Control-Allow-Origin is explicitly set to "*".',
    severity: 'medium',
    category: 'api',
    regex: /Access-Control-Allow-Origin['"]?\s*[:=,]\s*['"]\*['"]/i,
    rootCause: 'Wildcard CORS headers permit any web origin to read API responses unless strictly restricted to public unauthenticated endpoints.',
    remediation: 'Restrict CORS origins to an explicit allowlist of trusted application origins and never pair "*" with credentials.',
    confidence: 'medium',
    effort: 'small',
    fileFilter: /\.(ts|tsx|js|jsx|py|go|conf|yaml|yml)$/i,
  },
  {
    ruleId: 'OPS-DOCKER-ROOT',
    title: 'Container image may run as root user',
    description: 'Dockerfile does not declare a non-root USER instruction.',
    severity: 'medium',
    category: 'devops',
    regex: /^FROM\s+/i, // Handled separately below for whole-file check
    rootCause: 'Running containers as root increases blast radius in the event of a container escape or RCE.',
    remediation: 'Add a dedicated non-privileged user and set USER <appuser> before CMD/ENTRYPOINT.',
    confidence: 'medium',
    effort: 'small',
    fileFilter: /^NEVER_MATCH_DIRECT$/,
  },
  {
    ruleId: 'QUAL-CONSOLE-LOG',
    title: 'Unstructured console debugging output in server/app code',
    description: 'Direct console.log statements were detected in production source files.',
    severity: 'info',
    category: 'maintainability',
    regex: /\bconsole\.log\s*\(/,
    rootCause: 'Ad-hoc console.log statements lack severity levels, structured context, and risk inadvertently logging sensitive payloads.',
    remediation: 'Adopt a structured logger with configurable log levels and secret redaction.',
    confidence: 'low',
    effort: 'small',
    fileFilter: /^(src|server|app|lib)\/.*\.(ts|tsx|js|jsx)$/i,
    excludeFilter: /(\.test\.|\.spec\.)/i,
  },
  {
    ruleId: 'QUAL-EMPTY-CATCH',
    title: 'Silent empty catch block',
    description: 'An exception handler catches an error and performs no logging, recovery, or rethrow.',
    severity: 'low',
    category: 'reliability',
    regex: /catch\s*(?:\([^)]*\))?\s*\{\s*\}/,
    rootCause: 'Swallowing errors silently conceals failures and makes runtime incidents significantly harder to diagnose.',
    remediation: 'Handle the error explicitly, return a typed fallback with context, or log/propagate it.',
    confidence: 'medium',
    effort: 'small',
    fileFilter: /\.(ts|tsx|js|jsx|mjs)$/i,
  },
  {
    ruleId: 'PERF-SYNC-FS',
    title: 'Synchronous filesystem call in Node.js code',
    description: 'A synchronous fs.*Sync operation blocks the Node.js event loop.',
    severity: 'medium',
    category: 'performance',
    regex: /\bfs\.(?:readFileSync|writeFileSync|readdirSync|statSync|existsSync|appendFileSync)\s*\(/,
    rootCause: 'Blocking I/O pauses all concurrent requests on the Node.js single-threaded event loop.',
    remediation: 'Use asynchronous fs/promises APIs on hot request paths; reserve sync calls strictly for startup config if necessary.',
    confidence: 'medium',
    effort: 'small',
    fileFilter: /\.(ts|js|mjs|cjs)$/i,
    excludeFilter: /(vite\.config|eslint|test|spec|scripts\/)/i,
  },
  {
    ruleId: 'ARCH-ANY-TYPE',
    title: 'Excessive use of TypeScript "any" type',
    description: 'Explicit "any" type annotation weakens static type safety.',
    severity: 'info',
    category: 'code_quality',
    regex: /:\s*any\b|\bas\s+any\b/,
    rootCause: 'Unchecked any types suppress compiler verification and allow runtime type mismatches to slip into production.',
    remediation: 'Replace "any" with explicit interfaces, discriminated unions, or "unknown" with runtime narrowing.',
    confidence: 'low',
    effort: 'small',
    fileFilter: /\.(ts|tsx)$/i,
    excludeFilter: /(\.test\.|\.spec\.|\.d\.ts$)/i,
  },
];

function severityCountMap(findings: Finding[]): Record<FindingSeverity, number> {
  const counts: Record<FindingSeverity, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    info: 0,
  };
  for (const f of findings) {
    counts[f.severity] += 1;
  }
  return counts;
}

export function runStaticAnalysis(
  workspaceId: string,
  projectId: string,
  assessmentId: string,
  files: StoredFileSnapshot[],
  discovery: ProjectDiscovery,
): Finding[] {
  const findings: Finding[] = [];
  const now = new Date().toISOString();
  let codeCounter = 1;

  const pushFinding = (f: Omit<Finding, 'id' | 'code' | 'workspaceId' | 'projectId' | 'assessmentId' | 'createdAt' | 'updatedAt'>) => {
    const code = `SO-${String(codeCounter++).padStart(4, '0')}`;
    findings.push({
      id: generateId('fnd'),
      code,
      workspaceId,
      projectId,
      assessmentId,
      createdAt: now,
      updatedAt: now,
      ...f,
      evidence: redactSecrets(f.evidence).slice(0, 600),
    });
  };

  // Track duplicates using normalized 6-line sliding window hashes
  const blockOccurrences = new Map<string, { file: string; line: number; snippet: string }[]>();
  const ruleHitsPerFile = new Map<string, number>();

  let todoCount = 0;

  for (const file of files) {
    const lines = file.content.split(/\r?\n/);

    // 1. Check for committed .env files (excluding .env.example)
    if (/(^|\/)\.env(\.(?!example$|sample$|template$).+)?$/i.test(file.path)) {
      pushFinding({
        title: 'Environment file included in source archive',
        description: `The file "${file.path}" appears to be an active environment file rather than a template.`,
        severity: 'high',
        category: 'security',
        file: file.path,
        line: 1,
        evidence: `${file.path} (${file.size} bytes) — values automatically redacted on ingestion.`,
        rootCause: 'Environment files often contain credentials and should remain excluded from version control and uploaded archives.',
        remediation: 'Add .env and .env.* (except .env.example) to .gitignore, remove this file from VCS history, and rotate any real keys it contained.',
        confidence: 'high',
        verificationStatus: 'verified',
        engine: 'static-config-guard',
        estimatedEffort: 'small',
      });
    }

    // 2. Dockerfile hardening checks
    if (/dockerfile$/i.test(file.path.split('/').pop() || '')) {
      const hasUser = /^\s*USER\s+(?!root\b)\S+/im.test(file.content);
      if (!hasUser) {
        pushFinding({
          title: 'Dockerfile lacks non-root USER instruction',
          description: `"${file.path}" does not specify a non-root runtime user.`,
          severity: 'medium',
          category: 'devops',
          file: file.path,
          line: 1,
          evidence: 'No non-root USER directive matched in Dockerfile.',
          rootCause: 'Containers run as UID 0 (root) by default unless explicitly dropped.',
          remediation: 'Create an unprivileged user (e.g. appuser) and specify USER appuser before CMD or ENTRYPOINT.',
          confidence: 'high',
          verificationStatus: 'verified',
          engine: 'static-dockerfile-analyzer',
          estimatedEffort: 'small',
        });
      }
      const latestMatch = file.content.match(/^\s*FROM\s+[^\s:@]+:latest\b/im);
      if (latestMatch) {
        pushFinding({
          title: 'Unpinned :latest Docker base image',
          description: `"${file.path}" uses the mutable ":latest" tag.`,
          severity: 'low',
          category: 'devops',
          file: file.path,
          line: 1,
          evidence: latestMatch[0].trim(),
          rootCause: 'Mutable tags reduce build reproducibility and can introduce unexpected breaking changes.',
          remediation: 'Pin base images to an explicit version tag or SHA-256 digest.',
          confidence: 'high',
          verificationStatus: 'verified',
          engine: 'static-dockerfile-analyzer',
          estimatedEffort: 'small',
        });
      }
    }

    // 3. Large file maintainability check
    if (lines.length > 600 && /\.(ts|tsx|js|jsx|py|go|java|rb|php)$/i.test(file.path)) {
      pushFinding({
        title: 'Large source module exceeds 600 lines',
        description: `"${file.path}" spans ${lines.length} lines, indicating elevated cognitive complexity.`,
        severity: 'low',
        category: 'maintainability',
        file: file.path,
        line: 1,
        evidence: `${lines.length} lines (${file.size} bytes)`,
        rootCause: 'Accumulated responsibilities inside a single file reduce readability, testability, and merge ergonomics.',
        remediation: 'Split cohesive responsibilities into smaller, focused modules with explicit interfaces.',
        confidence: 'high',
        verificationStatus: 'verified',
        engine: 'static-maintainability-analyzer',
        estimatedEffort: 'medium',
      });
    }

    // 4. package.json manifest hygiene
    if (file.path.endsWith('package.json')) {
      try {
        const pkg = JSON.parse(file.content) as {
          dependencies?: Record<string, string>;
          devDependencies?: Record<string, string>;
          scripts?: Record<string, string>;
          engines?: Record<string, string>;
        };
        for (const [dep, ver] of Object.entries(pkg.dependencies || {})) {
          if (ver === '*' || ver === 'latest') {
            pushFinding({
              title: `Unpinned wildcard dependency version: ${dep}`,
              description: `"${dep}" uses "${ver}" in ${file.path}.`,
              severity: 'medium',
              category: 'devops',
              file: file.path,
              line: null,
              evidence: `"${dep}": "${ver}"`,
              rootCause: 'Wildcard versions allow unreviewed major/breaking releases to enter production builds.',
              remediation: 'Pin to an explicit semver range (e.g. ^x.y.z) and commit the lockfile.',
              confidence: 'high',
              verificationStatus: 'verified',
              engine: 'static-dependency-analyzer',
              estimatedEffort: 'small',
            });
          }
          // Well-known deprecated/legacy packages (honest static list)
          if (dep === 'request' || dep === 'node-uuid') {
            pushFinding({
              title: `Deprecated npm dependency detected: ${dep}`,
              description: `"${dep}" is formally deprecated upstream and no longer receives security fixes.`,
              severity: 'medium',
              category: 'security',
              file: file.path,
              line: null,
              evidence: `"${dep}": "${ver}" in ${file.path}`,
              rootCause: 'Deprecated packages accumulate unpatched vulnerabilities and compatibility issues.',
              remediation: dep === 'request'
                ? 'Migrate to native fetch, undici, or axios.'
                : 'Migrate to the maintained "uuid" package or Node.js crypto.randomUUID().',
              confidence: 'high',
              verificationStatus: 'verified',
              engine: 'static-dependency-analyzer',
              estimatedEffort: 'medium',
            });
          }
        }
        if (!pkg.scripts?.test || pkg.scripts.test.includes('no test specified')) {
          pushFinding({
            title: 'No test script configured in package.json',
            description: `${file.path} lacks an automated scripts.test command.`,
            severity: 'medium',
            category: 'testing',
            file: file.path,
            line: null,
            evidence: `scripts.test = ${pkg.scripts?.test ? JSON.stringify(pkg.scripts.test) : 'undefined'}`,
            rootCause: 'Without a runnable test script, regressions cannot be verified automatically in CI.',
            remediation: 'Configure a test runner (e.g. Vitest, Jest, or Node native test runner) and wire scripts.test.',
            confidence: 'high',
            verificationStatus: 'verified',
            engine: 'static-testing-analyzer',
            estimatedEffort: 'medium',
          });
        }
        if (!pkg.engines?.node && (pkg.dependencies?.express || pkg.dependencies?.fastify || pkg.dependencies?.next)) {
          pushFinding({
            title: 'Missing Node.js runtime constraint (engines.node)',
            description: `${file.path} does not declare a supported Node.js version.`,
            severity: 'info',
            category: 'devops',
            file: file.path,
            line: null,
            evidence: 'No "engines.node" key found in package.json.',
            rootCause: 'Unconstrained runtime versions can cause environment drift between dev and production containers.',
            remediation: 'Add an "engines": { "node": ">=20.0.0" } field aligned with your deployment runtime.',
            confidence: 'high',
            verificationStatus: 'verified',
            engine: 'static-dependency-analyzer',
            estimatedEffort: 'small',
          });
        }
      } catch {
        // invalid JSON handled gracefully
      }
    }

    // 5. Line-by-line pattern scanning (capped per rule/file to avoid noise)
    const SECRET_RULE_IDS = new Set(['SEC-AWS-KEY', 'SEC-GH-TOKEN', 'SEC-PRIV-KEY', 'SEC-HARDCODED-SECRET']);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const trimmed = line.trim();
      const isCommentLine =
        trimmed.startsWith('//') ||
        trimmed.startsWith('*') ||
        trimmed.startsWith('/*') ||
        (trimmed.startsWith('#') && !trimmed.startsWith('#!'));
      if (/\b(TODO|FIXME|HACK|XXX)\b/.test(line)) {
        todoCount += 1;
      }

      for (const rule of STATIC_RULES) {
        if (isCommentLine && !SECRET_RULE_IDS.has(rule.ruleId)) continue;
        if (rule.fileFilter && !rule.fileFilter.test(file.path)) continue;
        if (rule.excludeFilter && rule.excludeFilter.test(file.path)) continue;
        const hitKey = `${rule.ruleId}:${file.path}`;
        const hits = ruleHitsPerFile.get(hitKey) || 0;
        if (hits >= 3) continue; // cap repeated hits per file

        if (rule.regex.test(line)) {
          ruleHitsPerFile.set(hitKey, hits + 1);
          pushFinding({
            title: rule.title,
            description: rule.description,
            severity: rule.severity,
            category: rule.category,
            file: file.path,
            line: i + 1,
            evidence: trimmed.slice(0, 220),
            rootCause: rule.rootCause,
            remediation: rule.remediation,
            confidence: rule.confidence,
            verificationStatus: rule.confidence === 'high' ? 'verified' : 'needs_review',
            engine: `static-pattern:${rule.ruleId}`,
            estimatedEffort: rule.effort,
          });
        }
      }
    }

    // 6. Code duplication fingerprinting (6 non-empty normalized lines)
    if (/\.(ts|tsx|js|jsx|py|go|java)$/i.test(file.path) && lines.length >= 12) {
      const normLines = lines
        .map((raw, idx) => ({ idx: idx + 1, text: raw.trim().replace(/\s+/g, ' ') }))
        .filter((item) => item.text.length >= 12 && !item.text.startsWith('import ') && !item.text.startsWith('//'));

      for (let j = 0; j + 6 <= normLines.length; j += 3) {
        const block = normLines.slice(j, j + 6).map((x) => x.text).join('\n');
        if (block.length < 180) continue;
        const arr = blockOccurrences.get(block) || [];
        if (arr.length < 4 && !arr.some((a) => a.file === file.path)) {
          arr.push({ file: file.path, line: normLines[j].idx, snippet: normLines[j].text.slice(0, 120) });
          blockOccurrences.set(block, arr);
        }
      }
    }
  }

  // Emit up to 5 duplicate-block technical debt findings
  let dupCount = 0;
  for (const [, occurrences] of blockOccurrences.entries()) {
    if (occurrences.length >= 2 && dupCount < 5) {
      dupCount += 1;
      const where = occurrences.map((o) => `${o.file}:${o.line}`).join(', ');
      pushFinding({
        title: 'Duplicated code block across files',
        description: `Identical normalized 6-line logic block appears in ${occurrences.length} files.`,
        severity: 'low',
        category: 'technical_debt',
        file: occurrences[0].file,
        line: occurrences[0].line,
        evidence: `Matched locations: ${where}`,
        rootCause: 'Copy-pasted logic diverges over time and multiplies bug-fix effort.',
        remediation: 'Extract the shared logic into a reusable helper module with focused unit tests.',
        confidence: 'medium',
        verificationStatus: 'needs_review',
        engine: 'static-duplication-analyzer',
        estimatedEffort: 'small',
      });
    }
  }

  // Project-level structural observations
  if (discovery.testDirectories.length === 0 && discovery.testFrameworks.length === 0 && files.length > 3) {
    pushFinding({
      title: 'No automated test suite detected',
      description: 'Discovery did not locate test directories or recognized testing frameworks in the analyzed source.',
      severity: 'medium',
      category: 'testing',
      file: null,
      line: null,
      evidence: `Scanned ${files.length} files; 0 test directories and 0 test frameworks identified.`,
      rootCause: 'Missing automated tests leave deployments exposed to silent functional and security regressions.',
      remediation: 'Introduce unit and integration tests covering critical auth, validation, and data flows.',
      confidence: 'high',
      verificationStatus: 'verified',
      engine: 'static-structural-analyzer',
      estimatedEffort: 'large',
    });
  }

  if (discovery.ciFiles.length === 0 && files.length > 3) {
    pushFinding({
      title: 'No CI/CD pipeline configuration detected',
      description: 'No GitHub Actions, GitLab CI, Jenkins, or Cloud Build configuration files were found.',
      severity: 'low',
      category: 'devops',
      file: null,
      line: null,
      evidence: `Scanned ${files.length} files; 0 CI workflow manifests found.`,
      rootCause: 'Manual builds and deployments increase operational error risk and skip repeatable quality gates.',
      remediation: 'Add a CI workflow that runs type checking, linting, automated tests, and build verification on every pull request.',
      confidence: 'high',
      verificationStatus: 'verified',
      engine: 'static-structural-analyzer',
      estimatedEffort: 'medium',
    });
  }

  const hasNpmManifest = discovery.manifests.some((m) => m.endsWith('package.json'));
  const hasLockfile = discovery.packageManagers.some((p) => p.category === 'Lockfile');
  if (hasNpmManifest && !hasLockfile) {
    pushFinding({
      title: 'Missing dependency lockfile',
      description: 'A package.json manifest was detected without a corresponding npm, yarn, pnpm, or bun lockfile.',
      severity: 'medium',
      category: 'devops',
      file: discovery.manifests.find((m) => m.endsWith('package.json')) || null,
      line: null,
      evidence: 'package.json present; no package-lock.json, yarn.lock, pnpm-lock.yaml, or bun.lock found.',
      rootCause: 'Without a lockfile, installs can resolve different transitive dependency versions across environments.',
      remediation: 'Generate and commit your package manager lockfile and install with frozen/ci mode in pipelines.',
      confidence: 'high',
      verificationStatus: 'verified',
      engine: 'static-structural-analyzer',
      estimatedEffort: 'small',
    });
  }

  if (todoCount >= 10) {
    pushFinding({
      title: `Elevated unresolved inline marker count (${todoCount} TODO/FIXME/HACK)`,
      description: `${todoCount} inline technical debt markers were counted across the scanned codebase.`,
      severity: 'info',
      category: 'technical_debt',
      file: null,
      line: null,
      evidence: `Total TODO/FIXME/HACK/XXX occurrences: ${todoCount}`,
      rootCause: 'Deferred cleanup comments can accumulate unowned defects and design shortcuts.',
      remediation: 'Triage high-risk FIXME/HACK items into tracked engineering tasks with owners and timelines.',
      confidence: 'high',
      verificationStatus: 'verified',
      engine: 'static-debt-analyzer',
      estimatedEffort: 'medium',
    });
  }

  // Cap total findings cleanly to keep reports focused
  return findings.slice(0, 120);
}

const SEVERITY_PENALTY: Record<FindingSeverity, number> = {
  critical: 28,
  high: 15,
  medium: 7,
  low: 3,
  info: 1,
};

function computeScoreFromFindings(
  base: number,
  items: Finding[],
  maxPenaltyCap = 90,
): { score: number; deductions: { reason: string; points: number }[] } {
  const deductions: { reason: string; points: number }[] = [];
  let totalPenalty = 0;

  const grouped = new Map<string, { severity: FindingSeverity; count: number; sample: string }>();
  for (const f of items) {
    const key = `${f.severity}:${f.title}`;
    const g = grouped.get(key) || { severity: f.severity, count: 0, sample: f.title };
    g.count += 1;
    grouped.set(key, g);
  }

  for (const g of grouped.values()) {
    const perHit = SEVERITY_PENALTY[g.severity];
    const penalty = Math.min(perHit * 2.5, perHit * g.count);
    const rounded = Math.round(penalty);
    if (rounded > 0) {
      totalPenalty += rounded;
      deductions.push({
        reason: g.count > 1 ? `${g.sample} (${g.count} occurrences)` : g.sample,
        points: rounded,
      });
    }
  }

  const capped = Math.min(maxPenaltyCap, totalPenalty);
  return {
    score: Math.max(0, Math.round(base - capped)),
    deductions: deductions.sort((a, b) => b.points - a.points).slice(0, 6),
  };
}

export function computeScorecard(
  discovery: ProjectDiscovery | null,
  findings: Finding[],
  liveCheck: LiveCheckSummary | null,
  options?: { hasArchitectureAst?: boolean },
): EngineeringScorecard {
  const hasSource = Boolean(discovery && discovery.totalFilesScanned > 0);
  const hasLive = Boolean(liveCheck);
  const hasA11y = Boolean(
    liveCheck &&
      (liveCheck.accessibility ||
        (liveCheck.browserInspection?.available &&
          ((liveCheck.browserInspection.axePassesCount ?? 0) > 0 ||
            (liveCheck.browserInspection.axeViolations?.length ?? 0) > 0))),
  );
  const hasAstArch = Boolean(options?.hasArchitectureAst);
  const activeFindings = findings.filter(
    (f) => f.verificationStatus !== 'dismissed' && f.verificationStatus !== 'resolved' && f.verificationStatus !== 'fixed',
  );

  const dim = (
    key: ScorecardDimension['key'],
    label: string,
    categories: FindingCategory[],
    assessed: boolean,
    extraNote: string,
    artifactCount: number,
    base = 100,
    explicitChecks?: { passed: number; failed: number; skipped: number; basis: ScorecardDimension['basis'] },
  ): ScorecardDimension => {
    if (!assessed) {
      return {
        key,
        label,
        score: null,
        assessed: false,
        confidence: 'none',
        evidenceCount: 0,
        checksPassed: 0,
        checksFailed: 0,
        checksSkipped: explicitChecks?.skipped ?? 0,
        basis: explicitChecks?.basis ?? 'not_tested',
        summary: extraNote,
        deductions: [],
      };
    }
    const relevant = activeFindings.filter((f) => categories.includes(f.category));
    const { score, deductions } = computeScoreFromFindings(base, relevant);
    const evidenceCount = relevant.length + artifactCount;

    const confidence =
      artifactCount >= 10 || (hasSource && hasLive && categories.includes('live_web'))
        ? 'high'
        : artifactCount > 0 || relevant.length > 0
          ? 'medium'
          : 'low';
    const passed = explicitChecks?.passed ?? Math.max(0, artifactCount - relevant.length);
    const failed = explicitChecks?.failed ?? relevant.length;
    const skipped = explicitChecks?.skipped ?? 0;

    return {
      key,
      label,
      score,
      assessed: true,
      confidence,
      evidenceCount,
      checksPassed: passed,
      checksFailed: failed,
      checksSkipped: skipped,
      basis: explicitChecks?.basis ?? 'observed',
      summary:
        relevant.length === 0
          ? 'No active deductions from performed checks (static/header checks do not replace full runtime verification).'
          : `${relevant.length} active finding(s) contributed to this score.`,
      deductions,
    };
  };

  const scannedFiles = hasSource ? discovery!.totalFilesScanned : 0;
  const liveHeaderCount = hasLive ? liveCheck!.securityHeaders.length : 0;
  const liveProbeCount = hasLive ? liveCheck!.publicEndpointChecks.length + (liveCheck!.tls ? 1 : 0) : 0;
  const archFindingsCount = activeFindings.filter((f) => f.category === 'architecture').length;
  const a11yPassed =
    (liveCheck?.accessibility?.checksPassed ?? 0) + (liveCheck?.browserInspection?.axePassesCount ?? 0);
  const a11yFailed =
    (liveCheck?.accessibility?.checksFailed ?? 0) + (liveCheck?.browserInspection?.axeViolations?.length ?? 0);

  const dimensions: ScorecardDimension[] = [
    dim(
      'code_quality',
      'Code Quality',
      ['code_quality'],
      hasSource,
      'Requires static source analysis (GitHub/GitLab import or ZIP upload).',
      scannedFiles,
    ),
    dim(
      'architecture',
      'Architecture',
      ['architecture'],
      hasAstArch || archFindingsCount > 0,
      'Requires AST import-graph and coupling analysis (source code JS/TS/JSX/TSX).',
      hasSource ? discovery!.modules.length : 0,
    ),
    dim(
      'security',
      'Security',
      ['security', 'live_web'],
      hasSource || hasLive,
      'Requires source analysis or live URL security header checks.',
      scannedFiles + liveHeaderCount + liveProbeCount,
      100,
      hasSource || hasLive
        ? {
            passed: Math.max(
              0,
              (liveCheck?.securityHeaders.filter((h) => h.present).length ?? 0) +
                (liveCheck?.tls?.authorized ? 1 : 0),
            ),
            failed: activeFindings.filter((f) => f.category === 'security' || f.category === 'live_web').length,
            skipped: hasSource ? 0 : 1,
            basis: 'observed',
          }
        : undefined,
    ),
    dim(
      'performance',
      'Performance',
      ['performance'],
      hasSource || hasLive,
      'Requires source analysis or live URL latency check.',
      (hasSource ? discovery!.manifests.length : 0) + (hasLive ? 1 : 0),
      hasLive && liveCheck!.totalLatencyMs > 1500 ? 85 : hasLive && liveCheck!.totalLatencyMs > 800 ? 93 : 100,
    ),
    dim(
      'reliability',
      'Reliability',
      ['reliability'],
      hasSource || hasLive,
      'Requires source analysis or live endpoint availability verification.',
      (hasSource ? scannedFiles : 0) + (hasLive ? 1 + liveCheck!.brokenLinkChecks.length : 0),
      hasLive && !liveCheck!.reachable ? 50 : 100,
    ),
    dim(
      'maintainability',
      'Maintainability',
      ['maintainability', 'technical_debt'],
      hasSource || Boolean(liveCheck?.seo),
      'Requires static source analysis or HTML SEO/metadata inspection.',
      scannedFiles + (liveCheck?.seo ? 1 : 0),
    ),
    dim(
      'testing',
      'Testing',
      ['testing'],
      hasSource,
      'Requires source discovery to verify test directories and runner configuration.',
      hasSource ? discovery!.testDirectories.length + discovery!.testFrameworks.length + discovery!.manifests.length : 0,
    ),
    dim(
      'accessibility',
      'Accessibility',
      ['accessibility'],
      hasA11y,
      'Requires live HTML or headless Chromium axe-core accessibility inspection.',
      a11yPassed + a11yFailed,
      100,
      hasA11y
        ? {
            passed: a11yPassed,
            failed: a11yFailed,
            skipped: liveCheck?.browserInspection?.available ? 0 : 1,
            basis: 'observed',
          }
        : undefined,
    ),
    dim(
      'operational_readiness',
      'Operational Readiness',
      ['devops'],
      hasSource,
      'Requires discovery of CI/CD, container, lockfile, and deployment configs.',
      hasSource
        ? discovery!.ciFiles.length + discovery!.containerFiles.length + discovery!.configFiles.length + discovery!.manifests.length
        : 0,
    ),
    dim(
      'scalability_readiness',
      'Scalability Readiness',
      ['database', 'api'],
      Boolean(hasSource && (discovery!.apiRoutesDetected.length > 0 || discovery!.databaseArtifacts.length > 0)),
      'Not enough API or database schema evidence to score scalability readiness.',
      hasSource ? discovery!.apiRoutesDetected.length + discovery!.databaseArtifacts.length : 0,
    ),
  ];

  const assessedDims = dimensions.filter((d) => d.assessed && d.score !== null);
  const overallScore =
    assessedDims.length > 0
      ? Math.round(assessedDims.reduce((sum, d) => sum + (d.score as number), 0) / assessedDims.length)
      : null;

  const evidenceCoveragePct = Math.round((assessedDims.length / dimensions.length) * 100);
  const unassessedAreas = dimensions.filter((d) => !d.assessed).map((d) => d.label);
  const counts = severityCountMap(activeFindings);

  let assessmentConfidence: EngineeringScorecard['assessmentConfidence'] = 'none';
  if (hasSource && hasLive) assessmentConfidence = 'high';
  else if (hasSource || hasLive) assessmentConfidence = 'medium';

  return {
    computedAt: new Date().toISOString(),
    methodologyVersion: APP_CONFIG.methodologyVersion,
    overallScore,
    evidenceCoveragePct,
    assessmentConfidence,
    dimensions,
    unassessedAreas,
    criticalBlockers: counts.critical,
    findingCounts: counts,
  };
}
