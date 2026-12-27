import type { StoredFileSnapshot } from '../../src/shared/types.js';
import { APP_CONFIG } from '../config.js';
import { redactEnvContent, redactSecrets } from '../security/crypto.js';

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.next',
  'coverage',
  '__pycache__',
  '.venv',
  'venv',
  'target',
  'vendor',
  '.cache',
]);

const TEXT_FILE_REGEX =
  /\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|kt|rb|php|cs|cpp|c|h|hpp|sql|prisma|graphql|gql|json|yaml|yml|toml|xml|md|html|css|scss|sh|env|dockerfile|tf|hcl|txt)$/i;

const IMPORTANT_FILENAMES = new Set([
  'dockerfile',
  'makefile',
  'gemfile',
  'rakefile',
  'procfile',
  'cmakelists.txt',
  'cargo.toml',
  'go.mod',
  'pyproject.toml',
  'requirements.txt',
  'package.json',
  'tsconfig.json',
  '.gitignore',
  '.env.example',
]);

class ImporterHttpError extends Error {
  statusCode: number;
  constructor(message: string, statusCode: number) {
    super(message);
    this.name = 'ImporterHttpError';
    this.statusCode = statusCode;
  }
}

export function parseGitHubRepoUrl(rawUrl: string): { owner: string; repo: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new ImporterHttpError('Invalid GitHub repository URL.', 400);
  }

  if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'github.com') {
    throw new ImporterHttpError('Only https://github.com/<owner>/<repo> URLs are supported by the GitHub REST importer.', 400);
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length < 2) {
    throw new ImporterHttpError('Repository URL must include both owner and repository name.', 400);
  }

  const owner = segments[0];
  const repo = segments[1].replace(/\.git$/i, '');
  if (
    owner === '.' ||
    owner === '..' ||
    repo === '.' ||
    repo === '..' ||
    !/^[a-zA-Z0-9_.-]+$/.test(owner) ||
    !/^[a-zA-Z0-9_.-]+$/.test(repo)
  ) {
    throw new ImporterHttpError('Invalid GitHub owner or repository name.', 400);
  }

  return { owner, repo };
}

export function parseGitLabRepoUrl(rawUrl: string): { projectPath: string; encodedPath: string; name: string; namespace: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new ImporterHttpError('Invalid GitLab repository URL.', 400);
  }
  if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'gitlab.com') {
    throw new ImporterHttpError('Only https://gitlab.com/<group>/<repo> URLs are supported by the GitLab importer.', 400);
  }
  const cleanPath = parsed.pathname.replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '').replace(/\/-\/.*$/, '');
  const segments = cleanPath.split('/').filter(Boolean);
  if (segments.length < 2) {
    throw new ImporterHttpError('GitLab URL must include group/owner and repository name.', 400);
  }
  if (segments.some((s) => s === '.' || s === '..' || !/^[a-zA-Z0-9_.-]+$/.test(s))) {
    throw new ImporterHttpError('Invalid GitLab repository path segment.', 400);
  }
  const name = segments[segments.length - 1];
  const namespace = segments.slice(0, -1).join('/');
  const projectPath = segments.join('/');
  return {
    projectPath,
    encodedPath: encodeURIComponent(projectPath),
    name,
    namespace,
  };
}

export function buildGithubRawHeaders(token?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': 'SYSTEMOPTIMA-Analyzer/1.0',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function buildGithubHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'SYSTEMOPTIMA-Analyzer/1.0',
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  return headers;
}

function buildGitLabHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': 'SYSTEMOPTIMA-Analyzer/1.0',
  };
  if (process.env.GITLAB_TOKEN) {
    headers['PRIVATE-TOKEN'] = process.env.GITLAB_TOKEN;
  }
  return headers;
}

function isInterestingFile(filePath: string): boolean {
  const parts = filePath.split('/');
  if (parts.some((p) => SKIP_DIRS.has(p))) return false;
  const base = parts[parts.length - 1].toLowerCase();
  if (IMPORTANT_FILENAMES.has(base)) return true;
  if (base.startsWith('.env')) return true;
  if (filePath.startsWith('.github/workflows/') || base === '.gitlab-ci.yml') return true;
  return TEXT_FILE_REGEX.test(base);
}

function prioritizePath(p: string): number {
  const lower = p.toLowerCase();
  if (/(package\.json|requirements\.txt|pyproject\.toml|go\.mod|cargo\.toml|pom\.xml|dockerfile|docker-compose|tsconfig\.json|\.github\/workflows\/|\.gitlab-ci\.yml)/.test(lower)) {
    return 0;
  }
  if (/\.env/.test(lower) || lower.endsWith('gitignore') || lower.includes('schema.prisma')) return 1;
  if (/^(src|app|server|api|lib|packages)\//.test(lower)) return 2;
  if (/(test|spec)/.test(lower)) return 3;
  return 4;
}

export interface GithubImportResult {
  owner: string;
  repo: string;
  branch: string;
  description: string;
  files: StoredFileSnapshot[];
  skippedCount: number;
  warnings: string[];
}

export async function fetchGitHubRepository(
  repositoryUrl: string,
  requestedBranch?: string,
  options?: { redactBeforeReturn?: boolean },
): Promise<GithubImportResult> {
  const redactBeforeReturn = options?.redactBeforeReturn ?? true;
  const { owner, repo } = parseGitHubRepoUrl(repositoryUrl);
  const headers = buildGithubHeaders();
  const rawHeaders = buildGithubRawHeaders(process.env.GITHUB_TOKEN);
  const warnings: string[] = [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);

  try {
    const repoResp = await fetch(`https://api.github.com/repos/${owner}/${repo}`, {
      headers,
      signal: controller.signal,
    });

    if (repoResp.status === 404) {
      throw new ImporterHttpError(
        `Repository "${owner}/${repo}" was not found or is private. Configure GITHUB_TOKEN on the server to access private repositories.`,
        404,
      );
    }
    if (repoResp.status === 403 || repoResp.status === 429) {
      throw new ImporterHttpError(
        'GitHub API rate limit reached or access denied. Add GITHUB_TOKEN in server environment variables or upload a ZIP archive instead.',
        repoResp.status,
      );
    }
    if (!repoResp.ok) {
      throw new ImporterHttpError(`GitHub API error (${repoResp.status}) while reading repository metadata.`, 502);
    }

    const repoData = (await repoResp.json()) as {
      default_branch?: string;
      description?: string | null;
    };
    const branch = requestedBranch?.trim() || repoData.default_branch || 'main';

    const treeResp = await fetch(
      `https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
      { headers, signal: controller.signal },
    );
    if (!treeResp.ok) {
      throw new ImporterHttpError(`Could not read repository tree for branch "${branch}" (HTTP ${treeResp.status}).`, treeResp.status === 404 ? 404 : 502);
    }

    const treeData = (await treeResp.json()) as {
      truncated?: boolean;
      tree?: { path: string; type: string; size?: number }[];
    };

    if (treeData.truncated) {
      warnings.push('GitHub tree response was truncated due to repository size; analysis covers the returned subset.');
    }

    const blobs = (treeData.tree || []).filter((item) => item.type === 'blob');
    const candidates = blobs
      .filter((item) => isInterestingFile(item.path) && (item.size ?? 0) <= APP_CONFIG.maxSingleFileBytes)
      .sort((a, b) => prioritizePath(a.path) - prioritizePath(b.path));

    const selected = candidates.slice(0, APP_CONFIG.maxGithubFilesFetched);
    const skippedCount = Math.max(0, blobs.length - selected.length);
    if (candidates.length > selected.length) {
      warnings.push(
        `Analyzed top ${selected.length} prioritized source/config files out of ${candidates.length} eligible files.`,
      );
    }

    const files: StoredFileSnapshot[] = [];
    const batchSize = 8;
    for (let i = 0; i < selected.length; i += batchSize) {
      const batch = selected.slice(i, i + batchSize);
      const results = await Promise.all(
        batch.map(async (item) => {
          const encodedPath = item.path
            .split('/')
            .map((seg) => encodeURIComponent(seg))
            .join('/');
          const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(branch)}/${encodedPath}`;
          try {
            const resp = await fetch(rawUrl, {
              headers: rawHeaders,
              signal: controller.signal,
            });
            if (!resp.ok) return null;
            const text = await resp.text();
            if (text.length > APP_CONFIG.maxSingleFileBytes) return null;
            const isDotEnv = /(^|\/)\.env(\.|$)/i.test(item.path) && !item.path.endsWith('.example');
            const safeContent = isDotEnv
              ? redactEnvContent(text)
              : redactBeforeReturn
                ? redactSecrets(text)
                : text;
            return {
              path: item.path,
              content: safeContent,
              size: Buffer.byteLength(text, 'utf8'),
            };
          } catch {
            return null;
          }
        }),
      );
      for (const r of results) {
        if (r) files.push(r);
      }
    }

    if (files.length === 0) {
      throw new ImporterHttpError(`No readable source files were retrieved from "${owner}/${repo}" on branch "${branch}".`, 502);
    }

    return {
      owner,
      repo,
      branch,
      description: repoData.description || '',
      files,
      skippedCount,
      warnings,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchGitLabRepository(
  repositoryUrl: string,
  requestedBranch?: string,
  options?: { redactBeforeReturn?: boolean },
): Promise<GithubImportResult> {
  const redactBeforeReturn = options?.redactBeforeReturn ?? true;
  const { projectPath, encodedPath, name, namespace } = parseGitLabRepoUrl(repositoryUrl);
  const headers = buildGitLabHeaders();
  const warnings: string[] = [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);

  try {
    const metaResp = await fetch(`https://gitlab.com/api/v4/projects/${encodedPath}`, {
      headers,
      signal: controller.signal,
    });
    if (metaResp.status === 404) {
      throw new ImporterHttpError(
        `GitLab repository "${projectPath}" was not found or is private. Configure GITLAB_TOKEN on the server to access private repositories.`,
        404,
      );
    }
    if (metaResp.status === 401 || metaResp.status === 403 || metaResp.status === 429) {
      throw new ImporterHttpError(
        `GitLab API denied request (HTTP ${metaResp.status}). Configure GITLAB_TOKEN or upload a ZIP archive.`,
        metaResp.status,
      );
    }
    if (!metaResp.ok) {
      throw new ImporterHttpError(`GitLab API error (${metaResp.status}) while reading project metadata.`, 502);
    }

    const meta = (await metaResp.json()) as { default_branch?: string; description?: string | null };
    const branch = requestedBranch?.trim() || meta.default_branch || 'main';

    const treeResp = await fetch(
      `https://gitlab.com/api/v4/projects/${encodedPath}/repository/tree?recursive=true&per_page=100&ref=${encodeURIComponent(branch)}`,
      { headers, signal: controller.signal },
    );
    if (!treeResp.ok) {
      throw new ImporterHttpError(`Could not read GitLab repository tree for branch "${branch}" (HTTP ${treeResp.status}).`, treeResp.status === 404 ? 404 : 502);
    }

    const treeData = (await treeResp.json()) as { path: string; type: string }[];
    const blobs = treeData.filter((item) => item.type === 'blob');
    const candidates = blobs
      .filter((item) => isInterestingFile(item.path))
      .sort((a, b) => prioritizePath(a.path) - prioritizePath(b.path));
    const selected = candidates.slice(0, APP_CONFIG.maxGithubFilesFetched);
    const skippedCount = Math.max(0, blobs.length - selected.length);
    if (blobs.length >= 100) {
      warnings.push('GitLab tree listing capped at first 100 entries for safe bounded analysis.');
    }

    const files: StoredFileSnapshot[] = [];
    const batchSize = 8;
    for (let i = 0; i < selected.length; i += batchSize) {
      const batch = selected.slice(i, i + batchSize);
      const results = await Promise.all(
        batch.map(async (item) => {
          const fileUrl = `https://gitlab.com/api/v4/projects/${encodedPath}/repository/files/${encodeURIComponent(item.path)}/raw?ref=${encodeURIComponent(branch)}`;
          try {
            const resp = await fetch(fileUrl, { headers, signal: controller.signal });
            if (!resp.ok) return null;
            const text = await resp.text();
            if (text.length > APP_CONFIG.maxSingleFileBytes) return null;
            const isDotEnv = /(^|\/)\.env(\.|$)/i.test(item.path) && !item.path.endsWith('.example');
            const safeContent = isDotEnv
              ? redactEnvContent(text)
              : redactBeforeReturn
                ? redactSecrets(text)
                : text;
            return {
              path: item.path,
              content: safeContent,
              size: Buffer.byteLength(text, 'utf8'),
            };
          } catch {
            return null;
          }
        }),
      );
      for (const r of results) {
        if (r) files.push(r);
      }
    }

    if (files.length === 0) {
      throw new ImporterHttpError(`No readable source files were retrieved from GitLab "${projectPath}" on branch "${branch}".`, 502);
    }

    return {
      owner: namespace,
      repo: name,
      branch,
      description: meta.description || '',
      files,
      skippedCount,
      warnings,
    };
  } finally {
    clearTimeout(timer);
  }
}
