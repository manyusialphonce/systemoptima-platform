import type { DependencyItem, Finding } from '../../src/shared/types.js';
import { generateId } from '../security/crypto.js';

export interface OsvCheckResult {
  available: boolean;
  queriedCount: number;
  vulnerableCount: number;
  reason: string | null;
  findings: Finding[];
}

function mapEcosystem(eco: string): string | null {
  const lower = eco.toLowerCase();
  if (lower === 'npm' || lower === 'node' || lower === 'javascript') return 'npm';
  if (lower === 'pypi' || lower === 'python') return 'PyPI';
  if (lower === 'go' || lower === 'golang') return 'Go';
  if (lower === 'cargo' || lower === 'rust' || lower === 'crates.io') return 'crates.io';
  if (lower === 'maven' || lower === 'java') return 'Maven';
  if (lower === 'rubygems' || lower === 'ruby') return 'RubyGems';
  if (lower === 'packagist' || lower === 'php') return 'Packagist';
  return null;
}

function cleanVersion(raw: string): string | null {
  const trimmed = raw.trim().replace(/^[\^~>=<v\s]+/, '').split(/\s+/)[0];
  if (!trimmed || trimmed === '*' || trimmed === 'latest' || !/\d/.test(trimmed)) return null;
  // Ignore workspace/file/git specifiers
  if (/^(workspace:|file:|link:|git\+|https?:)/i.test(raw.trim())) return null;
  return trimmed;
}

/**
 * Queries the real public OSV.dev batch vulnerability API for exact pinned dependencies.
 * Gracefully reports `available: false` when outbound network is unavailable — never fabricates CVEs.
 */
export async function queryOsvVulnerabilities(
  workspaceId: string,
  projectId: string,
  assessmentId: string,
  dependencies: DependencyItem[],
): Promise<OsvCheckResult> {
  const queries: { dep: DependencyItem; ecosystem: string; version: string }[] = [];
  for (const dep of dependencies) {
    if (queries.length >= 80) break;
    const ecosystem = mapEcosystem(dep.ecosystem);
    const version = cleanVersion(dep.version);
    if (ecosystem && version) {
      queries.push({ dep, ecosystem, version });
    }
  }

  if (queries.length === 0) {
    return {
      available: true,
      queriedCount: 0,
      vulnerableCount: 0,
      reason: 'No pinned dependency versions available for OSV lookup.',
      findings: [],
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const resp = await fetch('https://api.osv.dev/v1/querybatch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'SYSTEMOPTIMA-SCA/1.0' },
      body: JSON.stringify({
        queries: queries.map((q) => ({
          package: { name: q.dep.name, ecosystem: q.ecosystem },
          version: q.version,
        })),
      }),
      signal: controller.signal,
    });

    if (!resp.ok) {
      return {
        available: false,
        queriedCount: 0,
        vulnerableCount: 0,
        reason: `OSV.dev API returned HTTP ${resp.status}.`,
        findings: [],
      };
    }

    const data = (await resp.json()) as {
      results?: { vulns?: { id: string; modified?: string; summary?: string }[] }[];
    };
    const results = data.results || [];
    const now = new Date().toISOString();
    const findings: Finding[] = [];
    let vulnerableCount = 0;

    for (let i = 0; i < Math.min(results.length, queries.length); i += 1) {
      const vulns = results[i]?.vulns || [];
      if (vulns.length === 0) continue;
      vulnerableCount += 1;
      const q = queries[i];
      const ids = vulns.slice(0, 6).map((v) => v.id);
      findings.push({
        id: generateId('fnd'),
        code: `OSV-${String(vulnerableCount).padStart(3, '0')}`,
        workspaceId,
        projectId,
        assessmentId,
        title: `Known vulnerability advisory in ${q.dep.name}@${q.version} (${ids.length} match${ids.length === 1 ? '' : 'es'})`,
        description: `OSV.dev matched ${vulns.length} advisory record(s) for ${q.ecosystem} package "${q.dep.name}" at version "${q.version}": ${ids.join(', ')}.`,
        severity: vulns.length >= 3 ? 'high' : 'medium',
        category: 'security',
        file: q.dep.manifest,
        line: null,
        evidence: `OSV IDs: ${ids.join(', ')} (ecosystem: ${q.ecosystem}, version: ${q.version})`,
        rootCause: 'Declared package version falls within an upstream vulnerability advisory range.',
        remediation: `Upgrade "${q.dep.name}" to a patched version and verify with your package lockfile and test suite.`,
        confidence: 'medium',
        verificationStatus: 'needs_review',
        engine: 'osv-dev-querybatch',
        estimatedEffort: 'small',
        cwe: 'CWE-1104',
        owasp: 'A06:2021 Vulnerable and Outdated Components',
        evidenceBasis: 'observed',
        howDetected: 'Queried https://api.osv.dev/v1/querybatch with dependency name, ecosystem, and version from manifest.',
        whyItMatters: 'Known vulnerabilities in third-party dependencies can be exploited if vulnerable code paths are reachable.',
        verifySteps: `Check https://osv.dev/vulnerability/${ids[0]} and upgrade ${q.dep.name}.`,
        createdAt: now,
        updatedAt: now,
      });
    }

    return {
      available: true,
      queriedCount: queries.length,
      vulnerableCount,
      reason: null,
      findings: findings.slice(0, 25),
    };
  } catch (err) {
    return {
      available: false,
      queriedCount: 0,
      vulnerableCount: 0,
      reason: err instanceof Error ? `OSV.dev lookup unavailable: ${err.message}` : 'OSV.dev lookup unavailable.',
      findings: [],
    };
  } finally {
    clearTimeout(timer);
  }
}
