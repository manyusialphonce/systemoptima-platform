import type {
  Assessment,
  Finding,
  OptimizationProposal,
  Project,
  ReportDocument,
  VisualArtifact,
} from '../../src/shared/types.js';
import { APP_CONFIG } from '../config.js';
import { generateId } from '../security/crypto.js';

export function buildReport(params: {
  workspaceId: string;
  project: Project;
  type: 'technical' | 'executive';
  generatedBy: string;
  assessments: Assessment[];
  findings: Finding[];
  optimizations: OptimizationProposal[];
  visualArtifacts?: VisualArtifact[];
}): ReportDocument {
  const { project, type, workspaceId, generatedBy, assessments, findings, optimizations, visualArtifacts = [] } = params;
  const scorecard = project.latestScorecard;
  const generatedAt = new Date().toISOString();

  const activeFindings = findings.filter(
    (f) => f.verificationStatus !== 'dismissed' && f.verificationStatus !== 'resolved' && f.verificationStatus !== 'fixed',
  );
  const critical = activeFindings.filter((f) => f.severity === 'critical');
  const high = activeFindings.filter((f) => f.severity === 'high');

  const sections: ReportDocument['sections'] = [];

  sections.push({
    heading: type === 'executive' ? 'Executive Summary' : 'System Overview & Assessment Scope',
    body: project.discovery
      ? `Project "${project.name}" (${project.sourceType}) was analyzed across ${project.discovery.totalFilesScanned} source and configuration files (${project.discovery.totalLinesOfCode.toLocaleString()} lines of code). Overall score is ${scorecard?.overallScore !== null && scorecard?.overallScore !== undefined ? `${scorecard.overallScore}/100` : 'Unassessed'} with ${scorecard?.evidenceCoveragePct ?? 0}% evidence coverage.`
      : `Project "${project.name}" (${project.sourceType}) has ${assessments.length} recorded assessment(s). Overall score is ${scorecard?.overallScore !== null && scorecard?.overallScore !== undefined ? `${scorecard.overallScore}/100` : 'Unassessed'} with ${scorecard?.evidenceCoveragePct ?? 0}% evidence coverage.`,
    bullets: [
      `Active findings: ${activeFindings.length} (${critical.length} critical, ${high.length} high)`,
      `Assessments completed: ${assessments.length}`,
      `Visual artifacts captured: ${visualArtifacts.length}`,
      `Optimization proposals tracked: ${optimizations.length}`,
      `Scoring methodology version: ${APP_CONFIG.methodologyVersion}`,
    ],
  });

  if (scorecard) {
    sections.push({
      heading: 'Engineering Scorecards',
      body: 'Scores are calculated deterministically from verified static and live assessment evidence. Unassessed areas remain marked rather than estimated.',
      bullets: scorecard.dimensions.map((d) =>
        d.assessed && d.score !== null
          ? `${d.label}: ${d.score}/100 (confidence: ${d.confidence}, passed: ${d.checksPassed ?? 'n/a'}, failed: ${d.checksFailed ?? 'n/a'}) — ${d.summary}`
          : `${d.label}: Unassessed — ${d.summary}`,
      ),
    });
  }

  if (scorecard && scorecard.unassessedAreas.length > 0) {
    sections.push({
      heading: 'Unassessed Areas & Evidence Gaps',
      body: 'The following areas could not be scored from current evidence and should not be interpreted as passing.',
      bullets: scorecard.unassessedAreas,
    });
  }

  if (project.latestLiveCheck) {
    const lc = project.latestLiveCheck;
    const missingHeaders = lc.securityHeaders.filter((h) => !h.present).map((h) => h.name);
    const t = lc.timings;
    const bullets: string[] = [
      `Target: ${lc.targetUrl} → Final URL: ${lc.finalUrl}`,
      `HTTP status: ${lc.statusCode ?? 'unreachable'} · Total latency: ${lc.totalLatencyMs} ms`,
      `Timing breakdown: DNS ${t?.dnsMs ?? 'n/a'} ms · TCP ${t?.tcpMs ?? 'n/a'} ms · TLS ${t?.tlsMs ?? 'n/a'} ms · TTFB ${t?.ttfbMs ?? lc.ttfbMs ?? 'n/a'} ms · Transfer ${t?.transferMs ?? 'n/a'} ms`,
      `TLS authorized: ${lc.tls ? `${lc.tls.authorized} (${lc.tls.protocol || 'n/a'}, ${lc.tls.daysRemaining ?? 'n/a'} days left)` : 'HTTP (no TLS)'}`,
      `Missing security headers: ${missingHeaders.length > 0 ? missingHeaders.join(', ') : 'None'}`,
      `Cookies audited: ${lc.cookies?.length ?? 0} · CORS insecure combo: ${lc.corsCheck?.insecureCombination ? 'Yes' : 'No'}`,
      `Links checked: ${lc.brokenLinkChecks.length} internal, ${lc.externalLinkChecks?.length ?? 0} external`,
    ];
    if (lc.dns && !lc.dns.error) {
      bullets.push(`DNS resolution (${lc.dns.host}): IPv4 [${lc.dns.ipv4.join(', ') || 'none'}] · IPv6 [${lc.dns.ipv6.join(', ') || 'none'}]`);
    }
    if (lc.browserInspection) {
      bullets.push(
        lc.browserInspection.available
          ? `Headless Chromium (${lc.browserInspection.engine}): captured ${lc.browserInspection.capturedViewports.join(', ')} · console errors: ${lc.browserInspection.consoleErrors.length} · failed requests: ${lc.browserInspection.failedRequests.length}`
          : `Headless Chromium unavailable: ${lc.browserInspection.reason}`,
      );
      if (lc.browserInspection.available) {
        const wv = lc.browserInspection.webVitals;
        bullets.push(
          `Web Vitals & Navigation: LCP ${wv.lcpMs ?? 'n/a'} ms · CLS ${wv.cls ?? 'n/a'} · DCL ${wv.domContentLoadedMs ?? 'n/a'} ms · Load ${wv.loadEventMs ?? 'n/a'} ms`,
        );
        if (lc.browserInspection.transferBytes) {
          const tb = lc.browserInspection.transferBytes;
          bullets.push(
            `Transfer sizes (browser): Total ${tb.total} B (HTML ${tb.html} B, JS ${tb.script} B, CSS ${tb.css} B, Images ${tb.image} B)`,
          );
        }
      }
    }
    sections.push({
      heading: 'Live Application Verification & Performance',
      body: `Read-only assessment completed on ${lc.checkedAt}.`,
      bullets,
    });

    if (lc.seo || lc.accessibility) {
      const seoA11y: string[] = [];
      if (lc.seo) {
        seoA11y.push(`Title: ${lc.seo.title || 'Missing'}`);
        seoA11y.push(`Meta description: ${lc.seo.metaDescription ? 'Present' : 'Missing'}`);
        seoA11y.push(`Canonical URL: ${lc.seo.canonical || 'Not specified'}`);
        seoA11y.push(`H1 count: ${lc.seo.h1Count} · robots.txt: ${lc.seo.hasRobotsTxt ? 'Found' : 'Missing'} · sitemap.xml: ${lc.seo.hasSitemapXml ? `Found (${lc.seo.sitemapUrlCount ?? 0} URLs)` : 'Missing'}`);
      }
      if (lc.accessibility) {
        seoA11y.push(
          `HTML accessibility checks: ${lc.accessibility.checksPassed} passed, ${lc.accessibility.checksFailed} failed (lang=${lc.accessibility.htmlLang || 'missing'}, imgs missing alt=${lc.accessibility.imagesMissingAlt}, unlabeled inputs=${lc.accessibility.inputsMissingLabel})`,
        );
      }
      if (lc.browserInspection?.available && lc.browserInspection.axeViolations) {
        seoA11y.push(
          `axe-core WCAG audit: ${lc.browserInspection.axeViolations.length} violation rule(s), ${lc.browserInspection.axePassesCount ?? 0} passing rule(s)`,
        );
      }
      sections.push({
        heading: 'Accessibility & SEO Inspection',
        body: 'Observed HTML semantic, accessibility, axe-core, and search-engine metadata results.',
        bullets: seoA11y,
      });
    }
  }

  if (project.latestArchitecture) {
    const arch = project.latestArchitecture;
    sections.push({
      heading: 'Architecture & Coupling Summary',
      body: `Parsed ${arch.filesParsed} JS/TS module(s) with ${arch.parser}.`,
      bullets: [
        `Nodes: ${arch.nodeCount} · Dependency edges: ${arch.edgeCount} · Total cyclomatic complexity: ${arch.totalComplexity}`,
        `Circular dependencies: ${arch.circularDependencies.length} · Layering violations: ${arch.layeringViolations.length}`,
      ],
    });
  }

  if (visualArtifacts.length > 0) {
    sections.push({
      heading: 'Captured Visual Evidence & Artifacts',
      body: 'Persisted screenshots and structured charts linked to this project’s assessments (viewable inside Visual Evidence Center).',
      bullets: visualArtifacts.slice(0, 20).map(
        (a) => `[${a.kind}] ${a.title}${a.viewport ? ` (${a.viewport})` : ''} — ${a.sourceEngine} (${a.evidenceBasis})`,
      ),
    });
  }

  if (type === 'executive') {
    sections.push({
      heading: 'Key Risks & Critical Blockers',
      body:
        critical.length + high.length > 0
          ? `${critical.length} critical and ${high.length} high-severity findings require engineering prioritization.`
          : 'No critical or high-severity active findings are currently recorded based on assessed evidence.',
      bullets: [...critical, ...high].slice(0, 12).map(
        (f) => `[${f.code}] ${f.severity.toUpperCase()} — ${f.title}${f.file ? ` (${f.file})` : ''}`,
      ),
    });
  } else {
    sections.push({
      heading: 'Detailed Findings',
      body: activeFindings.length > 0 ? 'Evidence-backed findings recorded across completed assessments.' : 'No active findings recorded.',
      bullets: activeFindings.slice(0, 50).map(
        (f) =>
          `[${f.code}] (${f.severity}/${f.category}/${f.verificationStatus}${f.cwe ? `/${f.cwe}` : ''}) ${f.title} — ${f.file || 'project-wide'}${f.line ? ':' + f.line : ''} | Remediation: ${f.remediation}`,
      ),
    });
  }

  sections.push({
    heading: 'Optimization Workflow Status',
    body: optimizations.length > 0 ? 'Approval-based optimization proposals tracked for this project.' : 'No optimization proposals recorded yet.',
    bullets: optimizations.slice(0, 20).map(
      (o) => `${o.title} — stage: ${o.stage}, approval: ${o.approvalStatus}, rollback: ${o.rollbackStatus}`,
    ),
  });

  const mdLines: string[] = [
    `# SYSTEMOPTIMA ${type === 'executive' ? 'Executive' : 'Technical'} Report`,
    '',
    `**Project:** ${project.name}`,
    `**Generated:** ${generatedAt}`,
    `**Generated By:** ${generatedBy}`,
    `**Methodology Version:** ${APP_CONFIG.methodologyVersion}`,
    `**Overall Score:** ${scorecard?.overallScore !== null && scorecard?.overallScore !== undefined ? `${scorecard.overallScore}/100` : 'Unassessed'}`,
    `**Evidence Coverage:** ${scorecard?.evidenceCoveragePct ?? 0}%`,
    `**Visual Artifacts:** ${visualArtifacts.length}`,
    '',
  ];

  for (const sec of sections) {
    mdLines.push(`## ${sec.heading}`, '', sec.body, '');
    if (sec.bullets && sec.bullets.length > 0) {
      for (const b of sec.bullets) {
        mdLines.push(`- ${b}`);
      }
      mdLines.push('');
    }
  }

  return {
    id: generateId('rpt'),
    workspaceId,
    projectId: project.id,
    projectName: project.name,
    type,
    title: `${project.name} — ${type === 'executive' ? 'Executive Summary' : 'Technical Assessment'} Report`,
    generatedBy,
    generatedAt,
    methodologyVersion: APP_CONFIG.methodologyVersion,
    overallScore: scorecard?.overallScore ?? null,
    evidenceCoveragePct: scorecard?.evidenceCoveragePct ?? 0,
    criticalBlockers: critical.length,
    unassessedAreas: scorecard?.unassessedAreas ?? [],
    sections,
    markdown: mdLines.join('\n'),
  };
}
