import type {
  DependencyItem,
  DetectedItem,
  ProjectDiscovery,
  StoredFileSnapshot,
} from '../../src/shared/types.js';

const EXTENSION_LANGUAGE_MAP: Record<string, string> = {
  '.ts': 'TypeScript',
  '.tsx': 'TypeScript',
  '.js': 'JavaScript',
  '.jsx': 'JavaScript',
  '.mjs': 'JavaScript',
  '.cjs': 'JavaScript',
  '.py': 'Python',
  '.go': 'Go',
  '.rs': 'Rust',
  '.java': 'Java',
  '.kt': 'Kotlin',
  '.rb': 'Ruby',
  '.php': 'PHP',
  '.cs': 'C#',
  '.cpp': 'C++',
  '.c': 'C',
  '.h': 'C/C++ Header',
  '.sql': 'SQL',
  '.prisma': 'Prisma',
  '.html': 'HTML',
  '.css': 'CSS',
  '.scss': 'SCSS',
  '.sh': 'Shell',
  '.tf': 'Terraform',
  '.yaml': 'YAML',
  '.yml': 'YAML',
  '.json': 'JSON',
  '.md': 'Markdown',
};

function getExt(filePath: string): string {
  const base = filePath.split('/').pop() || '';
  const idx = base.lastIndexOf('.');
  return idx >= 0 ? base.slice(idx).toLowerCase() : '';
}

function safeParseJson<T>(content: string): T | null {
  try {
    return JSON.parse(content) as T;
  } catch {
    return null;
  }
}

export function discoverProject(
  files: StoredFileSnapshot[],
  sourceLabel: string,
  skippedCount = 0,
  extraWarnings: string[] = [],
): ProjectDiscovery {
  const langStats = new Map<string, { fileCount: number; lines: number }>();
  const moduleStats = new Map<string, { fileCount: number; lines: number; path: string }>();
  const frameworks: DetectedItem[] = [];
  const packageManagers: DetectedItem[] = [];
  const buildSystems: DetectedItem[] = [];
  const testFrameworks: DetectedItem[] = [];
  const testDirectories = new Set<string>();
  const configFiles: string[] = [];
  const containerFiles: string[] = [];
  const ciFiles: string[] = [];
  const manifests: string[] = [];
  const dependencies: DependencyItem[] = [];
  const apiRoutesDetected: { method: string; path: string; file: string; line: number }[] = [];
  const databaseArtifacts: { kind: string; file: string; detail: string }[] = [];
  const warnings = [...extraWarnings];

  const filePaths = new Set(files.map((f) => f.path));
  let totalBytes = 0;
  let totalLines = 0;

  const pushUnique = (list: DetectedItem[], item: DetectedItem) => {
    if (!list.some((x) => x.name.toLowerCase() === item.name.toLowerCase())) {
      list.push(item);
    }
  };

  for (const file of files) {
    const p = file.path;
    const lower = p.toLowerCase();
    const base = p.split('/').pop()?.toLowerCase() || '';
    const lineCount = file.content.split(/\r?\n/).length;
    totalBytes += file.size;
    totalLines += lineCount;

    const ext = getExt(p);
    const lang = EXTENSION_LANGUAGE_MAP[ext];
    if (lang) {
      const existing = langStats.get(lang) || { fileCount: 0, lines: 0 };
      existing.fileCount += 1;
      existing.lines += lineCount;
      langStats.set(lang, existing);
    }

    // Module grouping (top-level folder or root)
    const parts = p.split('/');
    const modKey = parts.length > 1 ? parts[0] : '(root)';
    const mod = moduleStats.get(modKey) || { fileCount: 0, lines: 0, path: modKey };
    mod.fileCount += 1;
    mod.lines += lineCount;
    moduleStats.set(modKey, mod);

    // Config / Container / CI / Manifest / Test detection
    if (
      /^(dockerfile|docker-compose\.ya?ml|containerfile)$/i.test(base) ||
      lower.includes('/dockerfile') ||
      lower.endsWith('docker-compose.yml') ||
      lower.endsWith('docker-compose.yaml') ||
      lower.includes('kubernetes') ||
      lower.includes('helm/')
    ) {
      containerFiles.push(p);
    }

    if (
      lower.startsWith('.github/workflows/') ||
      base === '.gitlab-ci.yml' ||
      base === 'jenkinsfile' ||
      base === 'cloudbuild.yaml' ||
      base === '.circleci/config.yml'
    ) {
      ciFiles.push(p);
    }

    if (
      /(tsconfig.*\.json|vite\.config\.|next\.config\.|webpack\.config\.|eslint|prettier|vitest\.config\.|jest\.config\.|babel\.config\.|\.env\.example)/i.test(
        base,
      )
    ) {
      configFiles.push(p);
    }

    if (/(^|\/)(test|tests|__tests__|spec|e2e|cypress|playwright)\//i.test(p)) {
      const segs = p.split('/');
      const testIdx = segs.findIndex((s) => /^(test|tests|__tests__|spec|e2e|cypress|playwright)$/i.test(s));
      if (testIdx >= 0) {
        testDirectories.add(segs.slice(0, testIdx + 1).join('/'));
      }
    }

    // Package manifests
    if (base === 'package.json') {
      manifests.push(p);
      const pkg = safeParseJson<{
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
        peerDependencies?: Record<string, string>;
        scripts?: Record<string, string>;
        packageManager?: string;
      }>(file.content);

      if (pkg) {
        const allDeps: Record<string, string> = {
          ...(pkg.dependencies || {}),
          ...(pkg.devDependencies || {}),
        };

        for (const [name, version] of Object.entries(pkg.dependencies || {})) {
          dependencies.push({ name, version: String(version), scope: 'runtime', manifest: p, ecosystem: 'npm' });
        }
        for (const [name, version] of Object.entries(pkg.devDependencies || {})) {
          dependencies.push({ name, version: String(version), scope: 'dev', manifest: p, ecosystem: 'npm' });
        }

        const fwRules: [string, string, string][] = [
          ['react', 'React', 'Frontend UI'],
          ['next', 'Next.js', 'Full-stack React'],
          ['vue', 'Vue.js', 'Frontend UI'],
          ['nuxt', 'Nuxt', 'Full-stack Vue'],
          ['svelte', 'Svelte', 'Frontend UI'],
          ['@angular/core', 'Angular', 'Frontend Framework'],
          ['express', 'Express.js', 'HTTP Server'],
          ['fastify', 'Fastify', 'HTTP Server'],
          ['@nestjs/core', 'NestJS', 'Backend Framework'],
          ['koa', 'Koa', 'HTTP Server'],
          ['hono', 'Hono', 'Edge/HTTP Framework'],
          ['tailwindcss', 'Tailwind CSS', 'Styling'],
          ['prisma', 'Prisma ORM', 'Database ORM'],
          ['drizzle-orm', 'Drizzle ORM', 'Database ORM'],
          ['mongoose', 'Mongoose', 'MongoDB ODM'],
          ['pg', 'PostgreSQL (pg)', 'Database Driver'],
          ['firebase', 'Firebase SDK', 'Backend Platform'],
        ];
        for (const [depKey, label, category] of fwRules) {
          if (allDeps[depKey]) {
            pushUnique(frameworks, {
              name: label,
              version: String(allDeps[depKey]),
              category,
              confidence: 'high',
              evidence: [`${p}: "${depKey}": "${allDeps[depKey]}"`],
            });
          }
        }

        const buildRules: [string, string][] = [
          ['vite', 'Vite'],
          ['webpack', 'Webpack'],
          ['esbuild', 'esbuild'],
          ['turbo', 'Turborepo'],
          ['tsc', 'TypeScript Compiler'],
          ['typescript', 'TypeScript'],
        ];
        for (const [depKey, label] of buildRules) {
          if (allDeps[depKey]) {
            pushUnique(buildSystems, {
              name: label,
              version: String(allDeps[depKey]),
              category: 'Build Tool',
              confidence: 'high',
              evidence: [`${p}: "${depKey}"`],
            });
          }
        }

        const testRules: [string, string][] = [
          ['vitest', 'Vitest'],
          ['jest', 'Jest'],
          ['playwright', 'Playwright'],
          ['@playwright/test', 'Playwright'],
          ['cypress', 'Cypress'],
          ['mocha', 'Mocha'],
          ['supertest', 'Supertest'],
        ];
        for (const [depKey, label] of testRules) {
          if (allDeps[depKey]) {
            pushUnique(testFrameworks, {
              name: label,
              version: String(allDeps[depKey]),
              category: 'Testing',
              confidence: 'high',
              evidence: [`${p}: "${depKey}"`],
            });
          }
        }

        if (pkg.scripts?.test && !pkg.scripts.test.includes('no test specified')) {
          pushUnique(testFrameworks, {
            name: 'Configured test script',
            category: 'Test Script',
            confidence: 'medium',
            evidence: [`${p}: scripts.test = "${pkg.scripts.test}"`],
          });
        }

        if ((pkg as { workspaces?: unknown }).workspaces) {
          pushUnique(buildSystems, {
            name: 'npm/yarn/pnpm Workspaces (Monorepo)',
            category: 'Monorepo',
            confidence: 'high',
            evidence: [`${p}: workspaces`],
          });
        }

        if (pkg.packageManager) {
          pushUnique(packageManagers, {
            name: pkg.packageManager.split('@')[0],
            version: pkg.packageManager.split('@')[1],
            category: 'Package Manager',
            confidence: 'high',
            evidence: [`${p}: packageManager = "${pkg.packageManager}"`],
          });
        } else {
          pushUnique(packageManagers, {
            name: 'npm (inferred)',
            category: 'Package Manager',
            confidence: 'medium',
            evidence: [p],
          });
        }
      }
    } else if (base === 'requirements.txt') {
      manifests.push(p);
      pushUnique(packageManagers, { name: 'pip', category: 'Package Manager', confidence: 'high', evidence: [p] });
      const lines = file.content.split(/\r?\n/);
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const m = trimmed.match(/^([a-zA-Z0-9_.-]+)\s*([=><!~]+.*)?$/);
        if (m) {
          dependencies.push({
            name: m[1],
            version: (m[2] || 'unspecified').trim(),
            scope: 'runtime',
            manifest: p,
            ecosystem: 'pypi',
          });
          if (/^django$/i.test(m[1])) {
            pushUnique(frameworks, { name: 'Django', category: 'Python Backend', confidence: 'high', evidence: [`${p}: ${trimmed}`] });
          } else if (/^flask$/i.test(m[1])) {
            pushUnique(frameworks, { name: 'Flask', category: 'Python Backend', confidence: 'high', evidence: [`${p}: ${trimmed}`] });
          } else if (/^fastapi$/i.test(m[1])) {
            pushUnique(frameworks, { name: 'FastAPI', category: 'Python Backend', confidence: 'high', evidence: [`${p}: ${trimmed}`] });
          } else if (/^pytest$/i.test(m[1])) {
            pushUnique(testFrameworks, { name: 'pytest', category: 'Testing', confidence: 'high', evidence: [`${p}: ${trimmed}`] });
          }
        }
      }
    } else if (base === 'pyproject.toml' || base === 'go.mod' || base === 'cargo.toml' || base === 'gemfile' || base === 'composer.json' || base === 'pom.xml') {
      manifests.push(p);
      if (base === 'go.mod') {
        pushUnique(packageManagers, { name: 'Go Modules', category: 'Package Manager', confidence: 'high', evidence: [p] });
        if (/github\.com\/gin-gonic\/gin/i.test(file.content)) {
          pushUnique(frameworks, { name: 'Gin', category: 'Go Backend', confidence: 'high', evidence: [`${p}: gin-gonic/gin`] });
        }
        if (/github\.com\/labstack\/echo/i.test(file.content)) {
          pushUnique(frameworks, { name: 'Echo', category: 'Go Backend', confidence: 'high', evidence: [`${p}: labstack/echo`] });
        }
        if (/github\.com\/gofiber\/fiber/i.test(file.content)) {
          pushUnique(frameworks, { name: 'Fiber', category: 'Go Backend', confidence: 'high', evidence: [`${p}: gofiber/fiber`] });
        }
        if (/github\.com\/go-chi\/chi/i.test(file.content)) {
          pushUnique(frameworks, { name: 'Chi', category: 'Go Backend', confidence: 'high', evidence: [`${p}: go-chi/chi`] });
        }
      }
      if (base === 'cargo.toml') {
        pushUnique(packageManagers, { name: 'Cargo', category: 'Package Manager', confidence: 'high', evidence: [p] });
        if (/\bactix-web\b/i.test(file.content)) {
          pushUnique(frameworks, { name: 'Actix Web', category: 'Rust Backend', confidence: 'high', evidence: [`${p}: actix-web`] });
        }
        if (/\baxum\b/i.test(file.content)) {
          pushUnique(frameworks, { name: 'Axum', category: 'Rust Backend', confidence: 'high', evidence: [`${p}: axum`] });
        }
        if (/\brocket\b/i.test(file.content)) {
          pushUnique(frameworks, { name: 'Rocket', category: 'Rust Backend', confidence: 'high', evidence: [`${p}: rocket`] });
        }
      }
      if (base === 'pyproject.toml') pushUnique(packageManagers, { name: 'Python Packaging', category: 'Package Manager', confidence: 'high', evidence: [p] });
      if (base === 'gemfile') pushUnique(packageManagers, { name: 'Bundler', category: 'Package Manager', confidence: 'high', evidence: [p] });
      if (base === 'composer.json') {
        pushUnique(packageManagers, { name: 'Composer', category: 'Package Manager', confidence: 'high', evidence: [p] });
        if (/laravel\/framework/i.test(file.content)) {
          pushUnique(frameworks, { name: 'Laravel', category: 'PHP Backend', confidence: 'high', evidence: [`${p}: laravel/framework`] });
        }
        if (/symfony\//i.test(file.content)) {
          pushUnique(frameworks, { name: 'Symfony', category: 'PHP Backend', confidence: 'high', evidence: [`${p}: symfony/*`] });
        }
      }
      if (base === 'pom.xml') pushUnique(packageManagers, { name: 'Maven', category: 'Package Manager', confidence: 'high', evidence: [p] });
    }

    // API route extraction (Express/Fastify/Next/FastAPI/Flask)
    if (/\.(ts|tsx|js|jsx|mjs|py|go)$/i.test(base) && apiRoutesDetected.length < 150) {
      const lines = file.content.split(/\r?\n/);
      lines.forEach((line, idx) => {
        const trimmed = line.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*') || trimmed.startsWith('#')) {
          return;
        }
        const jsRoute = line.match(/\b(?:app|router|server|fastify)\.(get|post|put|patch|delete|all)\s*\(\s*['"`]([^'"`]+)['"`]/i);
        if (jsRoute) {
          apiRoutesDetected.push({
            method: jsRoute[1].toUpperCase(),
            path: jsRoute[2],
            file: p,
            line: idx + 1,
          });
        }
        const pyRoute = line.match(/@(?:app|router)\.(get|post|put|patch|delete|route)\s*\(\s*['"]([^'"]+)['"]/i);
        if (pyRoute) {
          apiRoutesDetected.push({
            method: pyRoute[1].toUpperCase(),
            path: pyRoute[2],
            file: p,
            line: idx + 1,
          });
        }
      });
    }

    // Database artifacts detection
    if (ext === '.prisma') {
      const models = (file.content.match(/^\s*model\s+\w+/gm) || []).length;
      databaseArtifacts.push({ kind: 'Prisma Schema', file: p, detail: `${models} model definitions` });
    } else if (ext === '.sql') {
      const tables = (file.content.match(/CREATE\s+TABLE/gi) || []).length;
      databaseArtifacts.push({ kind: 'SQL Script', file: p, detail: tables ? `${tables} CREATE TABLE statement(s)` : 'SQL statements' });
    } else if (/firestore\.rules$/i.test(base)) {
      databaseArtifacts.push({ kind: 'Firestore Rules', file: p, detail: 'Security rules policy file' });
    } else if (/drizzle/i.test(base) || /schema\.(ts|js)$/i.test(base)) {
      if (/(pgTable|sqliteTable|mysqlTable|createTable)/i.test(file.content)) {
        databaseArtifacts.push({ kind: 'ORM Schema', file: p, detail: 'Relational table definitions detected' });
      }
    }
  }

  // Lockfile detection
  if (filePaths.has('package-lock.json')) {
    pushUnique(packageManagers, { name: 'npm', category: 'Lockfile', confidence: 'high', evidence: ['package-lock.json'] });
  }
  if (filePaths.has('pnpm-lock.yaml')) {
    pushUnique(packageManagers, { name: 'pnpm', category: 'Lockfile', confidence: 'high', evidence: ['pnpm-lock.yaml'] });
  }
  if (filePaths.has('yarn.lock')) {
    pushUnique(packageManagers, { name: 'yarn', category: 'Lockfile', confidence: 'high', evidence: ['yarn.lock'] });
  }
  if (filePaths.has('bun.lock') || filePaths.has('bun.lockb')) {
    pushUnique(packageManagers, { name: 'bun', category: 'Lockfile', confidence: 'high', evidence: ['bun.lock'] });
  }
  if (filePaths.has('pnpm-workspace.yaml')) {
    pushUnique(buildSystems, { name: 'pnpm Workspaces (Monorepo)', category: 'Monorepo', confidence: 'high', evidence: ['pnpm-workspace.yaml'] });
  }
  if (filePaths.has('turbo.json')) {
    pushUnique(buildSystems, { name: 'Turborepo', category: 'Monorepo', confidence: 'high', evidence: ['turbo.json'] });
  }

  const totalLangLines = Array.from(langStats.values()).reduce((sum, x) => sum + x.lines, 0) || 1;
  const languages = Array.from(langStats.entries())
    .map(([name, s]) => ({
      name,
      fileCount: s.fileCount,
      lines: s.lines,
      sharePct: Math.round((s.lines / totalLangLines) * 1000) / 10,
    }))
    .sort((a, b) => b.lines - a.lines);

  const modules = Array.from(moduleStats.values())
    .map((m) => ({ name: m.path, path: m.path, fileCount: m.fileCount, lines: m.lines }))
    .sort((a, b) => b.lines - a.lines)
    .slice(0, 20);

  return {
    analyzedAt: new Date().toISOString(),
    sourceLabel,
    totalFilesScanned: files.length,
    totalFilesSkipped: skippedCount,
    totalBytesAnalyzed: totalBytes,
    totalLinesOfCode: totalLines,
    languages,
    frameworks,
    packageManagers,
    buildSystems,
    testFrameworks,
    testDirectories: Array.from(testDirectories),
    configFiles: configFiles.slice(0, 50),
    containerFiles,
    ciFiles,
    manifests,
    modules,
    apiRoutesDetected,
    databaseArtifacts,
    dependencies: dependencies.slice(0, 200),
    warnings,
  };
}
