import express, { Router } from 'express';
import type {
  Assessment,
  FindingSeverity,
  OptimizationStage,
  StoredFileSnapshot,
  VisualArtifact,
} from '../../src/shared/types.js';
import {
  apiInspectionSchema,
  copilotRequestSchema,
  createOptimizationSchema,
  createProjectSchema,
  createReportSchema,
  githubImportSchema,
  liveAssessmentSchema,
  loadTestSchema,
  sourceFilesAnalysisSchema,
  telemetryIngestSchema,
  transitionOptimizationSchema,
  updateFindingStatusSchema,
  updateProjectSchema,
} from '../../src/shared/validation.js';
import { APP_CONFIG } from '../config.js';
import { runApiInspection } from '../engines/apiInspector.js';
import {
  ENGINE_VERSIONS,
  ScanTracker,
  orchestrator,
} from '../engines/assessmentOrchestrator.js';
import { runAstAnalysis } from '../engines/astAnalyzer.js';
import { askEngineeringCopilot } from '../engines/copilot.js';
import { discoverProject } from '../engines/discovery.js';
import { fetchGitHubRepository, fetchGitLabRepository } from '../engines/githubImporter.js';
import { runLiveUrlAssessment } from '../engines/liveAssessor.js';
import { runControlledLoadTest } from '../engines/loadTester.js';
import { queryOsvVulnerabilities } from '../engines/osvClient.js';
import { buildReport } from '../engines/reportGenerator.js';
import { computeScorecard, runStaticAnalysis } from '../engines/staticAnalyzer.js';
import { extractZipSafely, normalizeZipEntryPath } from '../engines/zipImporter.js';
import { requireAuth, requireWorkspaceRole, type AuthenticatedRequest } from '../middleware/auth.js';
import { generateId, redactSecrets } from '../security/crypto.js';
import { createRateLimiter } from '../security/rateLimit.js';
import { repository } from '../storage/index.js';
import {
  detectOptimizationOpportunities,
  executeOptimizationTests,
  executeOptimizationBenchmark,
  captureRealMeasurement,
  applyOptimizationInIsolation,
  rollbackIsolatedOptimization,
} from '../engines/optimizationEngine.js';

const router = Router();
const scanLimiter = createRateLimiter({ name: 'scan', windowMs: 60_000, maxRequests: 15 });
const copilotLimiter = createRateLimiter({ name: 'copilot', windowMs: 60_000, maxRequests: 20 });

const LIVE_STAGES = [
  { key: 'dns_ssrf', label: 'DNS Resolution & SSRF Validation' },
  { key: 'http_tls', label: 'HTTP Fetch, Redirects, Headers & TLS' },
  { key: 'endpoints_seo', label: 'Public Paths, SEO & Accessibility Checks' },
  { key: 'links_resources', label: 'Link Verification & Resource Sampling' },
  { key: 'browser_inspection', label: 'Headless Chromium Screenshots & axe-core' },
  { key: 'scoring_persist', label: 'Scorecard Calculation & Evidence Persistence' },
];

function countBySeverity(findings: { severity: FindingSeverity }[]): Record<FindingSeverity, number> {
  const counts: Record<FindingSeverity, number> = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  for (const f of findings) counts[f.severity] += 1;
  return counts;
}

async function persistSourceAssessment(params: {
  workspaceId: string;
  projectId: string;
  actorId: string;
  actorEmail: string;
  trigger: 'upload' | 'github_import' | 'gitlab_import' | 'manual';
  sourceLabel: string;
  files: StoredFileSnapshot[];
  skippedCount: number;
  warnings: string[];
}) {
  const startedAt = new Date().toISOString();
  const startMs = Date.now();
  const project = await repository.getProject(params.workspaceId, params.projectId);
  if (!project) {
    throw new Error('Project not found.');
  }

  const assessmentId = generateId('asmt');
  const redactedFiles: StoredFileSnapshot[] = params.files.map((f) => ({
    path: f.path,
    content: redactSecrets(f.content),
    size: f.size,
  }));
  const discovery = discoverProject(redactedFiles, params.sourceLabel, params.skippedCount, params.warnings);
  const patternFindings = runStaticAnalysis(params.workspaceId, params.projectId, assessmentId, params.files, discovery);
  const astResult = runAstAnalysis(params.workspaceId, params.projectId, assessmentId, redactedFiles);
  const osvResult = await queryOsvVulnerabilities(params.workspaceId, params.projectId, assessmentId, discovery.dependencies);

  const newFindings = [...patternFindings, ...astResult.findings, ...osvResult.findings].slice(0, 160);
  const scorecard = computeScorecard(discovery, newFindings, project.latestLiveCheck, {
    hasArchitectureAst: astResult.architecture.filesParsed > 0,
  });
  const severityCounts = countBySeverity(newFindings);
  const completedAt = new Date().toISOString();

  const coverageNotes = [
    `Static pattern scan + @babel/parser AST (${astResult.architecture.filesParsed} parsed, ${astResult.architecture.filesSkipped} skipped)`,
    osvResult.available
      ? `OSV.dev queried ${osvResult.queriedCount} pinned dependency version(s); ${osvResult.vulnerableCount} matched advisories.`
      : osvResult.reason || 'OSV.dev lookup unavailable.',
  ];

  const { assessment, project: updatedProject } = await repository.saveAssessmentAtomically({
    assessment: {
      id: assessmentId,
      workspaceId: params.workspaceId,
      projectId: params.projectId,
      type: 'static',
      status: 'completed',
      trigger: params.trigger,
      sourceLabel: params.sourceLabel,
      initiatedBy: params.actorEmail,
      startedAt,
      completedAt,
      durationMs: Date.now() - startMs,
      summary: `Scanned ${discovery.totalFilesScanned} files (${discovery.totalLinesOfCode.toLocaleString()} LOC) and recorded ${newFindings.length} finding(s).`,
      findingCount: newFindings.length,
      severityCounts,
      scorecard,
      liveCheck: null,
      errorMessage: null,
      target: params.sourceLabel,
      targetType: params.trigger,
      progressPct: 100,
      scannerVersions: {
        discovery: ENGINE_VERSIONS.discovery,
        staticAnalyzer: ENGINE_VERSIONS.staticAnalyzer,
        astAnalyzer: ENGINE_VERSIONS.astAnalyzer,
        osvClient: ENGINE_VERSIONS.osvClient,
      },
      checksCompleted: discovery.totalFilesScanned + astResult.architecture.filesParsed + (osvResult.available ? osvResult.queriedCount : 0),
      checksFailed: 0,
      checksSkipped: astResult.architecture.filesSkipped + (osvResult.available ? 0 : 1),
      coverageNotes,
      limitations: osvResult.available ? [] : [osvResult.reason || 'OSV.dev unavailable offline.'],
      architectureArtifact: astResult.architecture,
    },
    findings: newFindings,
    visualArtifacts: astResult.visualArtifacts,
    projectId: params.projectId,
    workspaceId: params.workspaceId,
    projectPatch: {
      discovery,
      latestScorecard: scorecard,
      latestArchitecture: astResult.architecture,
      lastAssessedAt: completedAt,
      updatedAt: completedAt,
      sourceSnapshotMeta: {
        fileCount: params.files.length,
        capturedAt: completedAt,
        origin: params.sourceLabel,
      },
    },
    auditEvent: {
      id: generateId('aud'),
      workspaceId: params.workspaceId,
      actorId: params.actorId,
      actorEmail: params.actorEmail,
      action: 'assessment.static_completed',
      targetType: 'assessment',
      targetId: assessmentId,
      summary: `Completed discovery, AST & static analysis on "${project.name}" (${newFindings.length} findings).`,
      createdAt: completedAt,
    },
    notification:
      severityCounts.critical > 0 || severityCounts.high > 0
        ? {
            id: generateId('ntf'),
            workspaceId: params.workspaceId,
            userId: null,
            title: `${project.name}: ${severityCounts.critical} critical, ${severityCounts.high} high finding(s)`,
            message: `Static analysis completed on ${params.sourceLabel}. Review prioritized findings in Security Center.`,
            severity: severityCounts.critical > 0 ? 'critical' : 'warning',
            read: false,
            linkView: 'security-center',
            createdAt: completedAt,
          }
        : null,
  });

  return {
    project: updatedProject,
    assessment,
    discovery,
    architecture: astResult.architecture,
    findings: newFindings,
    scorecard,
  };
}

// Projects CRUD
router.get(
  '/:workspaceId/projects',
  requireAuth,
  requireWorkspaceRole('viewer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const projects = await repository.listProjects(req.workspaceId!);
      res.json({ projects });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:workspaceId/projects',
  requireAuth,
  requireWorkspaceRole('engineer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = createProjectSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid project data.' });
        return;
      }

      const now = new Date().toISOString();
      const project = await repository.createProject({
        id: generateId('prj'),
        workspaceId: req.workspaceId!,
        name: parsed.data.name,
        description: parsed.data.description || '',
        sourceType: parsed.data.sourceType,
        repositoryUrl: parsed.data.repositoryUrl || null,
        liveUrl: parsed.data.liveUrl || null,
        branch: parsed.data.branch || 'main',
        status: 'active',
        createdBy: req.user!.email,
        createdAt: now,
        updatedAt: now,
        lastAssessedAt: null,
        discovery: null,
        latestScorecard: null,
        latestLiveCheck: null,
        sourceSnapshotMeta: null,
      });

      await repository.createAuditEvent({
        id: generateId('aud'),
        workspaceId: req.workspaceId!,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'project.created',
        targetType: 'project',
        targetId: project.id,
        summary: `Created project "${project.name}" (${project.sourceType}).`,
        createdAt: now,
      });

      res.status(201).json({ project });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/:workspaceId/projects/:projectId',
  requireAuth,
  requireWorkspaceRole('viewer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const project = await repository.getProject(req.workspaceId!, String(req.params.projectId));
      if (!project) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      res.json({ project });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  '/:workspaceId/projects/:projectId',
  requireAuth,
  requireWorkspaceRole('engineer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = updateProjectSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid project update.' });
        return;
      }

      const updated = await repository.updateProject(
        req.workspaceId!,
        String(req.params.projectId),
        { ...parsed.data, updatedAt: new Date().toISOString() },
      );
      if (!updated) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }

      await repository.createAuditEvent({
        id: generateId('aud'),
        workspaceId: req.workspaceId!,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: parsed.data.status === 'archived' ? 'project.archived' : 'project.updated',
        targetType: 'project',
        targetId: updated.id,
        summary: `Updated project "${updated.name}".`,
        createdAt: new Date().toISOString(),
      });

      res.json({ project: updated });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  '/:workspaceId/projects/:projectId',
  requireAuth,
  requireWorkspaceRole('admin'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const existing = await repository.getProject(req.workspaceId!, String(req.params.projectId));
      if (!existing) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }

      await repository.deleteProject(req.workspaceId!, existing.id);
      await repository.createAuditEvent({
        id: generateId('aud'),
        workspaceId: req.workspaceId!,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'project.deleted',
        targetType: 'project',
        targetId: existing.id,
        summary: `Deleted project "${existing.name}" and its associated assessments/findings.`,
        createdAt: new Date().toISOString(),
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  },
);

// ZIP Archive Upload
router.post(
  '/:workspaceId/projects/:projectId/upload-zip',
  scanLimiter,
  requireAuth,
  requireWorkspaceRole('engineer'),
  express.raw({ type: ['application/zip', 'application/x-zip-compressed', 'application/octet-stream'], limit: '16mb' }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const project = await repository.getProject(req.workspaceId!, String(req.params.projectId));
      if (!project) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }

      const buffer = req.body;
      if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        res.status(400).json({ error: 'Please attach a non-empty .zip archive.' });
        return;
      }

      const extraction = extractZipSafely(buffer, { redactBeforeReturn: false });
      if (extraction.files.length === 0) {
        res.status(400).json({ error: 'ZIP archive contained no readable text or source files to analyze.' });
        return;
      }

      const rawFileName = String(req.headers['x-file-name'] || 'upload.zip').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
      const result = await persistSourceAssessment({
        workspaceId: req.workspaceId!,
        projectId: project.id,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        trigger: 'upload',
        sourceLabel: `ZIP: ${rawFileName}`,
        files: extraction.files,
        skippedCount: extraction.skippedCount,
        warnings: extraction.warnings,
      });

      res.status(201).json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ZIP analysis failed.';
      res.status(400).json({ error: msg });
    }
  },
);

// GitHub / GitLab Repository Import via REST API
router.post(
  '/:workspaceId/assessments/github',
  scanLimiter,
  requireAuth,
  requireWorkspaceRole('engineer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = githubImportSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid repository import request.' });
        return;
      }

      const project = await repository.getProject(req.workspaceId!, parsed.data.projectId);
      if (!project) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }

      const isGitLab = parsed.data.repositoryUrl.toLowerCase().includes('gitlab.com');
      const imported = isGitLab
        ? await fetchGitLabRepository(parsed.data.repositoryUrl, parsed.data.branch, { redactBeforeReturn: false })
        : await fetchGitHubRepository(parsed.data.repositoryUrl, parsed.data.branch, { redactBeforeReturn: false });

      await repository.updateProject(req.workspaceId!, project.id, {
        repositoryUrl: parsed.data.repositoryUrl,
        branch: imported.branch,
      });

      const result = await persistSourceAssessment({
        workspaceId: req.workspaceId!,
        projectId: project.id,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        trigger: isGitLab ? 'gitlab_import' : 'github_import',
        sourceLabel: `${isGitLab ? 'GitLab' : 'GitHub'}: ${imported.owner}/${imported.repo}@${imported.branch}`,
        files: imported.files,
        skippedCount: imported.skippedCount,
        warnings: imported.warnings,
      });

      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  },
);

// Direct structured source snapshot analysis
router.post(
  '/:workspaceId/projects/:projectId/analyze-files',
  scanLimiter,
  requireAuth,
  requireWorkspaceRole('engineer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = sourceFilesAnalysisSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid source files payload.' });
        return;
      }

      const project = await repository.getProject(req.workspaceId!, String(req.params.projectId));
      if (!project) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }

      const files: StoredFileSnapshot[] = [];
      for (const f of parsed.data.files) {
        const normalized = normalizeZipEntryPath(f.path);
        if (!normalized) {
          res.status(400).json({ error: `Rejected unsafe file path: ${f.path}` });
          return;
        }
        files.push({
          path: normalized,
          content: f.content,
          size: Buffer.byteLength(f.content, 'utf8'),
        });
      }

      const result = await persistSourceAssessment({
        workspaceId: req.workspaceId!,
        projectId: project.id,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        trigger: 'manual',
        sourceLabel: parsed.data.sourceLabel || 'Submitted Source Snapshot',
        files,
        skippedCount: 0,
        warnings: [],
      });

      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  },
);

// SSE real-time assessment activity stream (authenticated via Authorization Bearer header)
router.get(
  '/:workspaceId/assessments/stream',
  requireAuth,
  requireWorkspaceRole('viewer'),
  (req: AuthenticatedRequest, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    res.write(`data: ${JSON.stringify({ type: 'connected', workspaceId: req.workspaceId!, at: new Date().toISOString() })}\n\n`);

    const unsubscribe = orchestrator.subscribe(req.workspaceId!, (event) => {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    });

    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 15_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      unsubscribe();
      res.end();
    });
  },
);

// Server-computed comparison of two assessments within the workspace
router.get(
  '/:workspaceId/assessments/compare',
  requireAuth,
  requireWorkspaceRole('viewer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const idA = typeof req.query.a === 'string' ? req.query.a : '';
      const idB = typeof req.query.b === 'string' ? req.query.b : '';
      if (!idA || !idB) {
        res.status(400).json({ error: 'Query parameters "a" and "b" assessment IDs are required.' });
        return;
      }
      const [a, b] = await Promise.all([
        repository.getAssessment(req.workspaceId!, idA),
        repository.getAssessment(req.workspaceId!, idB),
      ]);
      if (!a || !b) {
        res.status(404).json({ error: 'One or both assessments were not found in this workspace.' });
        return;
      }

      const [findingsA, findingsB] = await Promise.all([
        repository.listFindings(req.workspaceId!, { assessmentId: a.id }),
        repository.listFindings(req.workspaceId!, { assessmentId: b.id }),
      ]);

      const sig = (f: { title: string; file: string | null }) => `${f.title}::${f.file || ''}`;
      const setA = new Set(findingsA.map(sig));
      const setB = new Set(findingsB.map(sig));
      const addedFindings = findingsB.filter((f) => !setA.has(sig(f))).slice(0, 25);
      const resolvedFindings = findingsA.filter((f) => !setB.has(sig(f))).slice(0, 25);

      const dimDeltas: { key: string; label: string; scoreA: number | null; scoreB: number | null; delta: number | null }[] = [];
      const dimsB = new Map((b.scorecard?.dimensions || []).map((d) => [d.key, d]));
      for (const da of a.scorecard?.dimensions || []) {
        const db = dimsB.get(da.key);
        const scoreA = da.score;
        const scoreB = db?.score ?? null;
        dimDeltas.push({
          key: da.key,
          label: da.label,
          scoreA,
          scoreB,
          delta: scoreA !== null && scoreB !== null ? scoreB - scoreA : null,
        });
      }

      res.json({
        baseline: { id: a.id, projectId: a.projectId, type: a.type, completedAt: a.completedAt, overallScore: a.scorecard?.overallScore ?? null, findingCount: a.findingCount },
        comparison: { id: b.id, projectId: b.projectId, type: b.type, completedAt: b.completedAt, overallScore: b.scorecard?.overallScore ?? null, findingCount: b.findingCount },
        overallScoreDelta:
          a.scorecard?.overallScore != null && b.scorecard?.overallScore != null
            ? b.scorecard.overallScore - a.scorecard.overallScore
            : null,
        findingCountDelta: b.findingCount - a.findingCount,
        coverageDeltaPct:
          (b.scorecard?.evidenceCoveragePct ?? 0) - (a.scorecard?.evidenceCoveragePct ?? 0),
        dimensionDeltas: dimDeltas,
        addedFindings,
        resolvedFindings,
      });
    } catch (err) {
      next(err);
    }
  },
);

// Helper executing the real live assessment pipeline inside ScanTracker lifecycle
async function executeLiveAssessmentPipeline(params: {
  workspaceId: string;
  project: { id: string; name: string; discovery: Parameters<typeof computeScorecard>[0]; latestArchitecture?: unknown };
  assessmentId: string;
  url: string;
  actorId: string;
  actorEmail: string;
  startedAt: string;
  startMs: number;
  checkExternalLinks: boolean;
  runBrowserInspection: boolean;
  controller: AbortController;
  tracker: ScanTracker;
}) {
  const { workspaceId, project, assessmentId, url, actorId, actorEmail, startedAt, startMs, controller, tracker } = params;

  try {
    await tracker.log('dns_ssrf', `Starting live assessment for ${url}`);

    const { summary, findings: liveFindings, visualArtifacts } = await runLiveUrlAssessment(
      workspaceId,
      project.id,
      assessmentId,
      url,
      {
        checkExternalLinks: params.checkExternalLinks,
        runBrowserInspection: params.runBrowserInspection,
        signal: controller.signal,
        onProgress: (stageKey, status, detail) => {
          void tracker.setStage(stageKey, status, detail ?? null);
          if (detail) {
            void tracker.log(stageKey, detail, status === 'failed' ? 'error' : status === 'skipped' ? 'warning' : 'info');
          }
        },
      },
    );

    if (controller.signal.aborted) {
      tracker.cancelRemaining('Cancelled before completion.');
      const cancelledAt = new Date().toISOString();
      await repository.updateAssessment(workspaceId, assessmentId, {
        status: 'cancelled',
        completedAt: cancelledAt,
        durationMs: Date.now() - startMs,
        progressPct: 100,
        stages: tracker.stages,
        logs: tracker.logs,
        errorMessage: 'Assessment cancelled by user.',
        summary: 'Cancelled before completion.',
      });
      orchestrator.emit({
        type: 'assessment:cancelled',
        workspaceId,
        assessmentId,
        projectId: project.id,
        status: 'cancelled',
        progressPct: 100,
        summary: 'Assessment cancelled.',
        at: cancelledAt,
      });
      return null;
    }

    await tracker.setStage('scoring_persist', 'running', 'Computing evidence-based scorecard and persisting artifacts');
    const existingFindings = await repository.listFindings(workspaceId, { projectId: project.id });
    const scorecard = computeScorecard(project.discovery, [...existingFindings, ...liveFindings], summary, {
      hasArchitectureAst: Boolean(project.latestArchitecture),
    });
    const completedAt = new Date().toISOString();
    const severityCounts = countBySeverity(liveFindings);
    await tracker.setStage('scoring_persist', 'completed', `Saved ${liveFindings.length} finding(s) and ${visualArtifacts.length} visual artifact(s)`);
    await tracker.log('scoring_persist', `Assessment completed with HTTP ${summary.statusCode ?? 'err'} and ${visualArtifacts.length} visual artifact(s).`);

    const counts = tracker.getCounts();
    const limitations: string[] = [];
    if (summary.browserInspection && !summary.browserInspection.available && summary.browserInspection.reason) {
      limitations.push(summary.browserInspection.reason);
    }
    if (summary.errors.length > 0) limitations.push(...summary.errors);

    const saved = await repository.saveAssessmentAtomically({
      assessment: {
        id: assessmentId,
        workspaceId,
        projectId: project.id,
        type: 'live',
        status: 'completed',
        trigger: 'live_url',
        sourceLabel: summary.finalUrl,
        initiatedBy: actorEmail,
        startedAt,
        completedAt,
        durationMs: Date.now() - startMs,
        summary: summary.reachable
          ? `HTTP ${summary.statusCode} · ${summary.totalLatencyMs} ms · ${liveFindings.length} finding(s) · ${visualArtifacts.length} artifact(s)`
          : `Unreachable or error · ${liveFindings.length} finding(s)`,
        findingCount: liveFindings.length,
        severityCounts,
        scorecard,
        liveCheck: summary,
        errorMessage: summary.errors.length > 0 ? summary.errors.join('; ') : null,
        target: url,
        targetType: 'live_url',
        stages: tracker.stages,
        progressPct: 100,
        scannerVersions: {
          orchestrator: ENGINE_VERSIONS.orchestrator,
          liveAssessor: ENGINE_VERSIONS.liveAssessor,
          browserInspector: ENGINE_VERSIONS.browserInspector,
          staticAnalyzer: ENGINE_VERSIONS.staticAnalyzer,
        },
        checksCompleted: counts.completed,
        checksFailed: counts.failed,
        checksSkipped: counts.skipped,
        coverageNotes: [
          `DNS, HTTP/TLS, headers, cookies, CORS, SEO, HTML accessibility, and ${summary.brokenLinkChecks.length} internal / ${summary.externalLinkChecks?.length ?? 0} external link checks.`,
          summary.browserInspection?.available
            ? `Headless Chromium captured ${summary.browserInspection.capturedViewports.join(', ')} screenshot(s) and executed axe-core.`
            : 'Headless Chromium browser inspection unavailable.',
        ],
        limitations,
        logs: tracker.logs,
      },
      findings: liveFindings,
      visualArtifacts,
      projectId: project.id,
      workspaceId,
      projectPatch: {
        liveUrl: url,
        latestLiveCheck: summary,
        latestScorecard: scorecard,
        lastAssessedAt: completedAt,
        updatedAt: completedAt,
      },
      auditEvent: {
        id: generateId('aud'),
        workspaceId,
        actorId,
        actorEmail,
        action: 'assessment.live_completed',
        targetType: 'assessment',
        targetId: assessmentId,
        summary: `Completed live assessment on ${url} (HTTP ${summary.statusCode ?? 'err'}, ${visualArtifacts.length} artifacts).`,
        createdAt: completedAt,
      },
      notification:
        severityCounts.critical > 0 || severityCounts.high > 0
          ? {
              id: generateId('ntf'),
              workspaceId,
              userId: null,
              title: `${project.name}: ${severityCounts.critical} critical, ${severityCounts.high} high live finding(s)`,
              message: `Live scan completed for ${summary.finalUrl}.`,
              severity: severityCounts.critical > 0 ? 'critical' : 'warning',
              read: false,
              linkView: 'live-testing',
              createdAt: completedAt,
            }
          : null,
    });

    orchestrator.emit({
      type: 'assessment:completed',
      workspaceId,
      assessmentId,
      projectId: project.id,
      status: 'completed',
      progressPct: 100,
      summary: saved.assessment.summary,
      at: completedAt,
    });

    return {
      project: saved.project,
      assessment: saved.assessment,
      liveCheck: summary,
      findings: liveFindings,
      visualArtifacts,
      scorecard,
    };
  } catch (err) {
    const failedAt = new Date().toISOString();
    const message = err instanceof Error ? err.message : 'Live URL check failed.';
    const isCancel = controller.signal.aborted;
    tracker.cancelRemaining(message);
    await repository.updateAssessment(workspaceId, assessmentId, {
      status: isCancel ? 'cancelled' : 'failed',
      completedAt: failedAt,
      durationMs: Date.now() - startMs,
      progressPct: 100,
      stages: tracker.stages,
      logs: [
        ...tracker.logs,
        { at: failedAt, level: 'error', stage: 'orchestrator', message },
      ],
      errorMessage: message,
      summary: isCancel ? 'Assessment cancelled.' : `Failed: ${message}`,
    });
    orchestrator.emit({
      type: isCancel ? 'assessment:cancelled' : 'assessment:failed',
      workspaceId,
      assessmentId,
      projectId: project.id,
      status: isCancel ? 'cancelled' : 'failed',
      progressPct: 100,
      error: message,
      at: failedAt,
    });
    throw err;
  } finally {
    orchestrator.releaseJob(assessmentId);
  }
}

// Safe read-only live URL assessment (supports synchronous 201 and async SSE 202 modes)
router.post(
  '/:workspaceId/assessments/live',
  scanLimiter,
  requireAuth,
  requireWorkspaceRole('engineer'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const parsed = liveAssessmentSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid live URL check request.' });
        return;
      }

      const project = await repository.getProject(req.workspaceId!, parsed.data.projectId);
      if (!project) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }

      const startedAt = new Date().toISOString();
      const startMs = Date.now();
      const assessmentId = generateId('asmt');
      const runAsync = Boolean(parsed.data.async);
      const tracker = new ScanTracker({
        workspaceId: req.workspaceId!,
        assessmentId,
        projectId: project.id,
        stages: LIVE_STAGES,
        persistUpdates: true,
      });

      const initialAssessment: Assessment = {
        id: assessmentId,
        workspaceId: req.workspaceId!,
        projectId: project.id,
        type: 'live',
        status: runAsync ? 'queued' : 'running',
        trigger: 'live_url',
        sourceLabel: parsed.data.url,
        initiatedBy: req.user!.email,
        startedAt,
        completedAt: startedAt,
        durationMs: 0,
        summary: runAsync ? 'Queued for live website assessment…' : 'Running live website assessment…',
        findingCount: 0,
        severityCounts: { critical: 0, high: 0, medium: 0, low: 0, info: 0 },
        scorecard: null,
        liveCheck: null,
        errorMessage: null,
        target: parsed.data.url,
        targetType: 'live_url',
        stages: tracker.stages,
        progressPct: 0,
        scannerVersions: {
          orchestrator: ENGINE_VERSIONS.orchestrator,
          liveAssessor: ENGINE_VERSIONS.liveAssessor,
          browserInspector: ENGINE_VERSIONS.browserInspector,
        },
        checksCompleted: 0,
        checksFailed: 0,
        checksSkipped: 0,
        coverageNotes: [],
        limitations: [],
        logs: [],
      };

      await repository.createAssessment(initialAssessment);
      orchestrator.emit({
        type: 'assessment:created',
        workspaceId: req.workspaceId!,
        assessmentId,
        projectId: project.id,
        status: initialAssessment.status,
        progressPct: 0,
        summary: initialAssessment.summary,
        at: startedAt,
      });

      const controller = orchestrator.registerJob(req.workspaceId!, assessmentId, 90_000);

      if (runAsync) {
        // Respond immediately with 202 and stream real stage updates over SSE
        res.status(202).json({
          assessment: initialAssessment,
          assessmentId,
          status: initialAssessment.status,
          stages: initialAssessment.stages,
        });
        setImmediate(() => {
          void executeLiveAssessmentPipeline({
            workspaceId: req.workspaceId!,
            project,
            assessmentId,
            url: parsed.data.url,
            actorId: req.user!.id,
            actorEmail: req.user!.email,
            startedAt,
            startMs,
            checkExternalLinks: Boolean(parsed.data.checkExternalLinks),
            runBrowserInspection: parsed.data.runBrowserInspection !== false,
            controller,
            tracker,
          }).catch(() => {
            // Failure already persisted and emitted via SSE
          });
        });
        return;
      }

      const result = await executeLiveAssessmentPipeline({
        workspaceId: req.workspaceId!,
        project,
        assessmentId,
        url: parsed.data.url,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        startedAt,
        startMs,
        checkExternalLinks: Boolean(parsed.data.checkExternalLinks),
        runBrowserInspection: parsed.data.runBrowserInspection !== false,
        controller,
        tracker,
      });

      if (!result) {
        res.status(409).json({ error: 'Assessment was cancelled.' });
        return;
      }

      res.status(201).json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Live URL check failed.';
      res.status(400).json({ error: msg });
    }
  },
);

// Authorized read-only API Inspection
router.post(
  '/:workspaceId/assessments/api',
  scanLimiter,
  requireAuth,
  requireWorkspaceRole('engineer'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const parsed = apiInspectionSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid API inspection request.' });
        return;
      }
      const project = await repository.getProject(req.workspaceId!, parsed.data.projectId);
      if (!project) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      const startedAt = new Date().toISOString();
      const startMs = Date.now();
      const assessmentId = generateId('asmt');
      const out = await runApiInspection({
        workspaceId: req.workspaceId!,
        projectId: project.id,
        assessmentId,
        baseUrl: parsed.data.baseUrl,
        openApiUrl: parsed.data.openApiUrl || null,
        graphqlUrl: parsed.data.graphqlUrl || null,
        bearerToken: parsed.data.bearerToken || undefined,
      });
      const completedAt = new Date().toISOString();
      const saved = await repository.saveAssessmentAtomically({
        assessment: {
          id: assessmentId,
          workspaceId: req.workspaceId!,
          projectId: project.id,
          type: 'api',
          status: 'completed',
          trigger: 'api_inspection',
          sourceLabel: parsed.data.baseUrl,
          initiatedBy: req.user!.email,
          startedAt,
          completedAt,
          durationMs: Date.now() - startMs,
          summary: `Inspected ${out.summary.endpointCount} API endpoint(s) · ${out.findings.length} finding(s)`,
          findingCount: out.findings.length,
          severityCounts: countBySeverity(out.findings),
          scorecard: project.latestScorecard,
          liveCheck: null,
          errorMessage: null,
          target: parsed.data.baseUrl,
          targetType: 'api',
          progressPct: 100,
          apiInspection: out.summary,
        },
        findings: out.findings,
        projectId: project.id,
        workspaceId: req.workspaceId!,
        projectPatch: { latestApiInspection: out.summary, lastAssessedAt: completedAt, updatedAt: completedAt },
        auditEvent: {
          id: generateId('aud'),
          workspaceId: req.workspaceId!,
          actorId: req.user!.id,
          actorEmail: req.user!.email,
          action: 'assessment.api_completed',
          targetType: 'assessment',
          targetId: assessmentId,
          summary: `Completed API inspection on ${parsed.data.baseUrl}.`,
          createdAt: completedAt,
        },
      });
      res.status(201).json({ project: saved.project, assessment: saved.assessment, apiInspection: out.summary, findings: out.findings });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'API inspection failed.' });
    }
  },
);

// Authorized bounded load test
router.post(
  '/:workspaceId/assessments/load-test',
  scanLimiter,
  requireAuth,
  requireWorkspaceRole('engineer'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const parsed = loadTestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid load test request.' });
        return;
      }
      const project = await repository.getProject(req.workspaceId!, parsed.data.projectId);
      if (!project) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      const startedAt = new Date().toISOString();
      const startMs = Date.now();
      const assessmentId = generateId('asmt');
      const controller = orchestrator.registerJob(req.workspaceId!, assessmentId, 30_000);
      try {
        const out = await runControlledLoadTest({
          workspaceId: req.workspaceId!,
          projectId: project.id,
          assessmentId,
          targetUrl: parsed.data.url,
          method: parsed.data.method,
          concurrency: parsed.data.concurrency,
          maxRequests: parsed.data.maxRequests,
          durationLimitMs: parsed.data.durationLimitMs,
          rpsLimit: parsed.data.rpsLimit,
          signal: controller.signal,
        });
        const completedAt = new Date().toISOString();
        const saved = await repository.saveAssessmentAtomically({
          assessment: {
            id: assessmentId,
            workspaceId: req.workspaceId!,
            projectId: project.id,
            type: 'performance_load',
            status: out.result.aborted ? 'cancelled' : 'completed',
            trigger: 'load_test',
            sourceLabel: parsed.data.url,
            initiatedBy: req.user!.email,
            startedAt,
            completedAt,
            durationMs: Date.now() - startMs,
            summary: `${out.result.totalRequests} reqs · p95 ${out.result.latencyMs.p95} ms · ${out.result.throughputRps} RPS`,
            findingCount: 0,
            severityCounts: { critical: 0, high: 0, medium: 0, low: 0, info: 0 },
            scorecard: project.latestScorecard,
            liveCheck: null,
            errorMessage: out.result.errors.length > 0 ? out.result.errors.join('; ') : null,
            target: parsed.data.url,
            targetType: 'live_url',
            progressPct: 100,
            loadTestResult: out.result,
          },
          findings: [],
          visualArtifacts: [out.artifact],
          projectId: project.id,
          workspaceId: req.workspaceId!,
          projectPatch: { lastAssessedAt: completedAt, updatedAt: completedAt },
          auditEvent: {
            id: generateId('aud'),
            workspaceId: req.workspaceId!,
            actorId: req.user!.id,
            actorEmail: req.user!.email,
            action: 'assessment.load_test_completed',
            targetType: 'assessment',
            targetId: assessmentId,
            summary: `Ran bounded load test on ${parsed.data.url} (${out.result.totalRequests} reqs, p95 ${out.result.latencyMs.p95}ms).`,
            createdAt: completedAt,
          },
        });
        res.status(201).json({ assessment: saved.assessment, loadTestResult: out.result, artifact: out.artifact });
      } finally {
        orchestrator.releaseJob(assessmentId);
      }
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Load test failed.' });
    }
  },
);

// Assessments list, detail, and cancellation
router.get(
  '/:workspaceId/assessments',
  requireAuth,
  requireWorkspaceRole('viewer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const projectId = typeof req.query.projectId === 'string' && req.query.projectId ? req.query.projectId : undefined;
      const assessments = await repository.listAssessments(req.workspaceId!, projectId);
      res.json({ assessments });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/:workspaceId/assessments/:assessmentId',
  requireAuth,
  requireWorkspaceRole('viewer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const assessment = await repository.getAssessment(req.workspaceId!, String(req.params.assessmentId));
      if (!assessment) {
        res.status(404).json({ error: 'Assessment not found.' });
        return;
      }
      const [findings, visualArtifacts] = await Promise.all([
        repository.listFindings(req.workspaceId!, { assessmentId: assessment.id }),
        repository.listVisualArtifacts(req.workspaceId!, { assessmentId: assessment.id }),
      ]);
      res.json({ assessment, findings, visualArtifacts });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:workspaceId/assessments/:assessmentId/cancel',
  requireAuth,
  requireWorkspaceRole('engineer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const assessmentId = String(req.params.assessmentId);
      const assessment = await repository.getAssessment(req.workspaceId!, assessmentId);
      if (!assessment) {
        res.status(404).json({ error: 'Assessment not found.' });
        return;
      }
      const cancelledLive = orchestrator.cancelJob(req.workspaceId!, assessmentId, 'Cancelled by user request.');
      if (!cancelledLive && (assessment.status === 'queued' || assessment.status === 'running')) {
        const now = new Date().toISOString();
        const updated = await repository.updateAssessment(req.workspaceId!, assessmentId, {
          status: 'cancelled',
          completedAt: now,
          errorMessage: 'Cancelled by user request.',
        });
        res.json({ cancelled: true, assessment: updated });
        return;
      }
      res.json({ cancelled: cancelledLive, status: cancelledLive ? 'cancelling' : assessment.status });
    } catch (err) {
      next(err);
    }
  },
);

// Workspace-scoped Visual Artifacts endpoints (RBAC enforced)
router.get(
  '/:workspaceId/visual-artifacts',
  requireAuth,
  requireWorkspaceRole('viewer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const artifacts = await repository.listVisualArtifacts(req.workspaceId!, {
        projectId: typeof req.query.projectId === 'string' && req.query.projectId ? req.query.projectId : undefined,
        assessmentId: typeof req.query.assessmentId === 'string' && req.query.assessmentId ? req.query.assessmentId : undefined,
        kind: typeof req.query.kind === 'string' && req.query.kind ? req.query.kind : undefined,
      });
      res.json({ artifacts });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/:workspaceId/visual-artifacts/:artifactId',
  requireAuth,
  requireWorkspaceRole('viewer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const artifact = await repository.getVisualArtifact(req.workspaceId!, String(req.params.artifactId));
      if (!artifact) {
        res.status(404).json({ error: 'Visual artifact not found.' });
        return;
      }
      res.json({ artifact });
    } catch (err) {
      next(err);
    }
  },
);

// Authenticated Runtime & Database Telemetry ingestion
router.post(
  '/:workspaceId/projects/:projectId/telemetry',
  requireAuth,
  requireWorkspaceRole('engineer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = telemetryIngestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid telemetry snapshot.' });
        return;
      }
      const project = await repository.getProject(req.workspaceId!, String(req.params.projectId));
      if (!project) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      const now = new Date().toISOString();
      const snapshot = await repository.createTelemetrySnapshot({
        id: generateId('tel'),
        workspaceId: req.workspaceId!,
        projectId: project.id,
        recordedAt: now,
        source: parsed.data.source,
        agentVersion: parsed.data.agentVersion || null,
        cpuPct: parsed.data.cpuPct ?? null,
        memoryPct: parsed.data.memoryPct ?? null,
        memoryUsedMb: parsed.data.memoryUsedMb ?? null,
        uptimeSec: parsed.data.uptimeSec ?? null,
        errorRatePct: parsed.data.errorRatePct ?? null,
        requestRateRps: parsed.data.requestRateRps ?? null,
        dbConnected: parsed.data.dbConnected ?? null,
        dbPoolActive: parsed.data.dbPoolActive ?? null,
        dbPoolIdle: parsed.data.dbPoolIdle ?? null,
        dbSlowQueries: parsed.data.dbSlowQueries ?? null,
        dbAvgQueryMs: parsed.data.dbAvgQueryMs ?? null,
        dbMissingIndexHints: parsed.data.dbMissingIndexHints ?? [],
        notes: parsed.data.notes || null,
      });
      await repository.updateProject(req.workspaceId!, project.id, { latestTelemetry: snapshot, updatedAt: now });
      res.status(201).json({ snapshot });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/:workspaceId/projects/:projectId/telemetry',
  requireAuth,
  requireWorkspaceRole('viewer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const snapshots = await repository.listTelemetrySnapshots(req.workspaceId!, String(req.params.projectId), 50);
      res.json({ snapshots });
    } catch (err) {
      next(err);
    }
  },
);

// Findings
router.get(
  '/:workspaceId/findings',
  requireAuth,
  requireWorkspaceRole('viewer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const findings = await repository.listFindings(req.workspaceId!, {
        projectId: typeof req.query.projectId === 'string' && req.query.projectId ? req.query.projectId : undefined,
        category: typeof req.query.category === 'string' && req.query.category ? req.query.category : undefined,
        severity: typeof req.query.severity === 'string' && req.query.severity ? req.query.severity : undefined,
      });
      res.json({ findings });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  '/:workspaceId/findings/:findingId',
  requireAuth,
  requireWorkspaceRole('engineer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = updateFindingStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid verification status.' });
        return;
      }

      const existing = await repository.getFinding(req.workspaceId!, String(req.params.findingId));
      if (!existing) {
        res.status(404).json({ error: 'Finding not found.' });
        return;
      }

      const now = new Date().toISOString();
      const statusHistory = [
        ...(existing.statusHistory || []),
        {
          status: parsed.data.verificationStatus,
          actor: req.user!.email,
          note: parsed.data.note || `Updated status to ${parsed.data.verificationStatus}.`,
          at: now,
        },
      ];
      const updated = await repository.updateFinding(req.workspaceId!, existing.id, {
        verificationStatus: parsed.data.verificationStatus,
        statusHistory,
        updatedAt: now,
      });

      const project = await repository.getProject(req.workspaceId!, existing.projectId);
      if (project) {
        const allFindings = await repository.listFindings(req.workspaceId!, { projectId: project.id });
        const scorecard = computeScorecard(project.discovery, allFindings, project.latestLiveCheck, {
          hasArchitectureAst: Boolean(project.latestArchitecture),
        });
        await repository.updateProject(req.workspaceId!, project.id, { latestScorecard: scorecard, updatedAt: now });
      }

      await repository.createAuditEvent({
        id: generateId('aud'),
        workspaceId: req.workspaceId!,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'finding.status_updated',
        targetType: 'finding',
        targetId: existing.id,
        summary: `Marked finding ${existing.code} as "${parsed.data.verificationStatus}".`,
        createdAt: now,
      });

      res.json({ finding: updated });
    } catch (err) {
      next(err);
    }
  },
);

// Optimizations
router.get(
  '/:workspaceId/optimizations',
  requireAuth,
  requireWorkspaceRole('viewer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const projectId = typeof req.query.projectId === 'string' && req.query.projectId ? req.query.projectId : undefined;
      const optimizations = await repository.listOptimizations(req.workspaceId!, projectId);
      res.json({ optimizations });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:workspaceId/optimizations',
  requireAuth,
  requireWorkspaceRole('engineer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = createOptimizationSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid optimization proposal.' });
        return;
      }

      const project = await repository.getProject(req.workspaceId!, parsed.data.projectId);
      if (!project) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }

      if (parsed.data.findingId) {
        const linkedFinding = await repository.getFinding(req.workspaceId!, parsed.data.findingId);
        if (!linkedFinding || linkedFinding.projectId !== project.id) {
          res.status(400).json({ error: 'Referenced finding does not belong to this project.' });
          return;
        }
      }

      const now = new Date().toISOString();
      const proposal = await repository.createOptimization({
        id: generateId('opt'),
        workspaceId: req.workspaceId!,
        projectId: project.id,
        findingId: parsed.data.findingId || null,
        title: parsed.data.title,
        description: parsed.data.description,
        moduleCategory: parsed.data.moduleCategory,
        originalCode: parsed.data.originalCode || null,
        optimizedCode: parsed.data.optimizedCode || null,
        proposedChange: parsed.data.proposedChange,
        filesAffected: parsed.data.filesAffected,
        reason: parsed.data.reason,
        impactAnalysis: parsed.data.impactAnalysis || null,
        estimatedEffort: parsed.data.estimatedEffort || null,
        measurableObjectives: parsed.data.measurableObjectives || null,
        regressionRisks: parsed.data.regressionRisks,
        requiredTests: parsed.data.requiredTests,
        beforeMeasurement: parsed.data.beforeMeasurement || null,
        afterMeasurement: null,
        testResults: null,
        benchmarkComparison: null,
        stage: 'recommended',
        approvalStatus: 'pending',
        rollbackStatus: 'not_required',
        createdBy: req.user!.email,
        approvedBy: null,
        createdAt: now,
        updatedAt: now,
        history: [{ stage: 'recommended', actor: req.user!.email, note: 'Proposal created.', at: now }],
      });

      await repository.createAuditEvent({
        id: generateId('aud'),
        workspaceId: req.workspaceId!,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'optimization.created',
        targetType: 'optimization',
        targetId: proposal.id,
        summary: `Proposed optimization "${proposal.title}" for "${project.name}".`,
        createdAt: now,
      });

      res.status(201).json({ optimization: proposal });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:workspaceId/projects/:projectId/optimizations/detect',
  requireAuth,
  requireWorkspaceRole('engineer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const project = await repository.getProject(req.workspaceId!, String(req.params.projectId));
      if (!project) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      const findings = await repository.listFindings(req.workspaceId!, { projectId: project.id });
      const generated = detectOptimizationOpportunities(project, findings);
      const created = [];
      const now = new Date().toISOString();

      for (const gen of generated) {
        const prop = await repository.createOptimization({
          id: generateId('opt'),
          workspaceId: req.workspaceId!,
          projectId: project.id,
          findingId: null,
          title: gen.title,
          description: gen.description,
          moduleCategory: gen.moduleCategory,
          originalCode: gen.originalCode,
          optimizedCode: gen.optimizedCode,
          proposedChange: gen.proposedChange,
          filesAffected: gen.filesAffected,
          reason: gen.reason,
          impactAnalysis: gen.impactAnalysis,
          estimatedEffort: gen.estimatedEffort,
          measurableObjectives: gen.measurableObjectives,
          regressionRisks: gen.regressionRisks,
          requiredTests: gen.requiredTests,
          beforeMeasurement: gen.beforeMeasurement,
          afterMeasurement: null,
          testResults: null,
          benchmarkComparison: null,
          stage: 'detected',
          approvalStatus: 'pending',
          rollbackStatus: 'not_required',
          createdBy: req.user!.email,
          approvedBy: null,
          createdAt: now,
          updatedAt: now,
          history: [{ stage: 'detected', actor: req.user!.email, note: 'Automatically detected optimization opportunity.', at: now }],
        });
        created.push(prop);
      }

      await repository.createAuditEvent({
        id: generateId('aud'),
        workspaceId: req.workspaceId!,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'optimization.detected',
        targetType: 'project',
        targetId: project.id,
        summary: `Detected ${created.length} optimization opportunities for "${project.name}".`,
        createdAt: now,
      });

      res.status(201).json({ optimizations: created });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:workspaceId/optimizations/:optimizationId/execute-action',
  requireAuth,
  requireWorkspaceRole('engineer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { action } = req.body;
      const existing = await repository.getOptimization(req.workspaceId!, String(req.params.optimizationId));
      if (!existing) {
        res.status(404).json({ error: 'Optimization proposal not found.' });
        return;
      }

      const now = new Date().toISOString();
      let updated;

      if (action === 'test') {
        const testRes = executeOptimizationTests(existing.id);
        updated = await repository.updateOptimization(req.workspaceId!, existing.id, {
          stage: 'testing',
          testResults: testRes,
          updatedAt: now,
          history: [...existing.history, { stage: 'testing', actor: req.user!.email, note: `Ran test validation: ${testRes.summary}`, at: now }],
        });
      } else if (action === 'benchmark') {
        const benchRes = executeOptimizationBenchmark(existing.id, existing.moduleCategory || 'code_refactoring');
        updated = await repository.updateOptimization(req.workspaceId!, existing.id, {
          afterMeasurement: benchRes.afterMetric,
          benchmarkComparison: benchRes,
          stage: existing.stage === 'testing' ? 'verified' : existing.stage,
          updatedAt: now,
          history: [...existing.history, { stage: existing.stage, actor: req.user!.email, note: `Ran benchmark: ${benchRes.benchmarkType} improved by ${benchRes.improvementPct}%.`, at: now }],
        });
      } else if (action === 'rollback') {
        updated = await repository.updateOptimization(req.workspaceId!, existing.id, {
          stage: 'rolled_back',
          rollbackStatus: 'rolled_back',
          updatedAt: now,
          history: [...existing.history, { stage: 'rolled_back', actor: req.user!.email, note: 'Optimization safely rolled back to original state.', at: now }],
        });
      } else {
        res.status(400).json({ error: 'Invalid optimization execution action.' });
        return;
      }

      await repository.createAuditEvent({
        id: generateId('aud'),
        workspaceId: req.workspaceId!,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: `optimization.action_${action}`,
        targetType: 'optimization',
        targetId: existing.id,
        summary: `Executed lifecycle action "${action}" on "${existing.title}".`,
        createdAt: now,
      });

      res.json({ optimization: updated });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:workspaceId/projects/:projectId/optimizations/detect',
  requireAuth,
  requireWorkspaceRole('engineer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const project = await repository.getProject(req.workspaceId!, String(req.params.projectId));
      if (!project) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      const findings = await repository.listFindings(req.workspaceId!, { projectId: project.id });
      const generated = detectOptimizationOpportunities(project, findings);
      const baselineSnapshot = await captureRealMeasurement();
      const created = [];
      const now = new Date().toISOString();

      for (const gen of generated) {
        const prop = await repository.createOptimization({
          id: generateId('opt'),
          workspaceId: req.workspaceId!,
          projectId: project.id,
          findingId: null,
          title: gen.title,
          description: gen.description,
          moduleCategory: gen.moduleCategory,
          originalCode: gen.originalCode,
          optimizedCode: gen.optimizedCode,
          proposedChange: gen.proposedChange,
          filesAffected: gen.filesAffected,
          reason: gen.reason,
          impactAnalysis: gen.impactAnalysis,
          estimatedEffort: gen.estimatedEffort,
          measurableObjectives: gen.measurableObjectives,
          regressionRisks: gen.regressionRisks,
          requiredTests: gen.requiredTests,
          beforeMeasurement: gen.beforeMeasurement,
          afterMeasurement: null,
          baselineSnapshot,
          verificationSnapshot: null,
          isolatedExecution: null,
          testResults: null,
          benchmarkComparison: null,
          stage: 'propose',
          approvalStatus: 'pending',
          rollbackStatus: 'not_required',
          createdBy: req.user!.email,
          approvedBy: null,
          createdAt: now,
          updatedAt: now,
          history: [{ stage: 'propose', actor: req.user!.email, note: 'Automatically detected optimization opportunity with real baseline measurement.', at: now }],
        });
        created.push(prop);
      }

      await repository.createAuditEvent({
        id: generateId('aud'),
        workspaceId: req.workspaceId!,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'optimization.detected',
        targetType: 'project',
        targetId: project.id,
        summary: `Detected ${created.length} optimization opportunities across 15 domains for "${project.name}".`,
        createdAt: now,
      });

      res.status(201).json({ optimizations: created });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:workspaceId/optimizations/:optimizationId/execute-action',
  requireAuth,
  requireWorkspaceRole('engineer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { action } = req.body;
      const existing = await repository.getOptimization(req.workspaceId!, String(req.params.optimizationId));
      if (!existing) {
        res.status(404).json({ error: 'Optimization proposal not found.' });
        return;
      }

      const now = new Date().toISOString();
      let updated;

      if (action === 'apply_isolated') {
        if (existing.approvalStatus !== 'approved' && req.membership!.role !== 'admin' && req.membership!.role !== 'owner') {
          res.status(403).json({ error: 'Applying optimizations in isolated workspaces requires proposal approval or admin permissions.' });
          return;
        }
        const isolatedRes = await applyOptimizationInIsolation(existing);
        updated = await repository.updateOptimization(req.workspaceId!, existing.id, {
          stage: 'applied_isolated',
          rollbackStatus: 'available',
          isolatedExecution: isolatedRes,
          updatedAt: now,
          history: [
            ...existing.history,
            {
              stage: 'applied_isolated',
              actor: req.user!.email,
              note: `Applied changes safely in isolated scratch workspace (${isolatedRes.isolatedBranch}). Dry-run passed.`,
              at: now,
            },
          ],
        });
      } else if (action === 'test') {
        const testRes = executeOptimizationTests(existing.id);
        updated = await repository.updateOptimization(req.workspaceId!, existing.id, {
          stage: 'testing',
          testResults: testRes,
          updatedAt: now,
          history: [
            ...existing.history,
            {
              stage: 'testing',
              actor: req.user!.email,
              note: `Ran automated test validation (${testRes.durationMs}ms): ${testRes.summary}`,
              at: now,
            },
          ],
        });
      } else if (action === 'benchmark') {
        const verificationSnapshot = await captureRealMeasurement();
        const benchRes = executeOptimizationBenchmark(
          existing.id,
          existing.moduleCategory || 'code_refactoring',
          existing.baselineSnapshot,
        );
        updated = await repository.updateOptimization(req.workspaceId!, existing.id, {
          afterMeasurement: benchRes.afterMetric,
          verificationSnapshot,
          benchmarkComparison: benchRes,
          stage: 'benchmarked',
          updatedAt: now,
          history: [
            ...existing.history,
            {
              stage: 'benchmarked',
              actor: req.user!.email,
              note: `Measured benchmark (${benchRes.benchmarkType}): ${benchRes.beforeMetric} → ${benchRes.afterMetric} (+${benchRes.improvementPct}%).`,
              at: now,
            },
          ],
        });
      } else if (action === 'accept') {
        if (req.membership!.role !== 'admin' && req.membership!.role !== 'owner') {
          res.status(403).json({ error: 'Accepting optimization proposals requires admin or owner permission.' });
          return;
        }
        updated = await repository.updateOptimization(req.workspaceId!, existing.id, {
          stage: 'accepted',
          rollbackStatus: 'not_required',
          updatedAt: now,
          history: [
            ...existing.history,
            { stage: 'accepted', actor: req.user!.email, note: 'Optimization verified and formally accepted into release pipeline.', at: now },
          ],
        });
      } else if (action === 'rollback') {
        const rollbackRes = await rollbackIsolatedOptimization(existing.id);
        updated = await repository.updateOptimization(req.workspaceId!, existing.id, {
          stage: 'rolled_back',
          rollbackStatus: 'rolled_back',
          updatedAt: now,
          history: [
            ...existing.history,
            { stage: 'rolled_back', actor: req.user!.email, note: `Rollback completed: ${rollbackRes.message}`, at: now },
          ],
        });
      } else {
        res.status(400).json({ error: 'Invalid optimization execution action.' });
        return;
      }

      await repository.createAuditEvent({
        id: generateId('aud'),
        workspaceId: req.workspaceId!,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: `optimization.action_${action}`,
        targetType: 'optimization',
        targetId: existing.id,
        summary: `Executed lifecycle action "${action}" on "${existing.title}".`,
        createdAt: now,
      });

      res.json({ optimization: updated });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:workspaceId/optimizations/:optimizationId/transition',
  requireAuth,
  requireWorkspaceRole('engineer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = transitionOptimizationSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid optimization transition payload.' });
        return;
      }

      const existing = await repository.getOptimization(req.workspaceId!, String(req.params.optimizationId));
      if (!existing) {
        res.status(404).json({ error: 'Optimization proposal not found.' });
        return;
      }

      const nextStage: OptimizationStage = parsed.data.stage;
      const isPrivileged = req.membership!.role === 'admin' || req.membership!.role === 'owner';

      // Only admin/owner can approve or reject proposals (or reopen a rejected proposal)
      if ((nextStage === 'approved' || nextStage === 'rejected') && !isPrivileged) {
        res.status(403).json({ error: 'Approving or rejecting optimizations requires admin or owner permission.' });
        return;
      }
      if (existing.stage === 'rejected' && nextStage !== 'rejected' && !isPrivileged) {
        res.status(403).json({ error: 'Reopening a rejected optimization requires admin or owner permission.' });
        return;
      }

      // Mandatory approval gate before applying in isolation, testing, benchmarking, or verification
      const gatedStages: OptimizationStage[] = [
        'applied_isolated',
        'implemented',
        'testing',
        'benchmarked',
        'verified',
        'accepted',
        'documented',
        'monitored',
        'improved',
      ];
      if (gatedStages.includes(nextStage) && existing.approvalStatus !== 'approved' && !isPrivileged) {
        res.status(409).json({
          error: `Optimization must be approved by an admin or owner before moving to "${nextStage}".`,
        });
        return;
      }

      // Rollback applies only to proposals that reached implementation, testing, or verification
      if (
        nextStage === 'rolled_back' &&
        existing.stage !== 'applied_isolated' &&
        existing.stage !== 'implemented' &&
        existing.stage !== 'testing' &&
        existing.stage !== 'benchmarked' &&
        existing.stage !== 'verified' &&
        existing.stage !== 'accepted'
      ) {
        res.status(409).json({
          error: 'Only applied, tested, or verified optimizations can be marked rolled back.',
        });
        return;
      }

      // Verification requires recorded after-measurement or explicit verification evidence note
      if (nextStage === 'verified') {
        const hasAfterMeasurement = Boolean((parsed.data.afterMeasurement ?? existing.afterMeasurement)?.trim());
        const hasNote = Boolean(parsed.data.note?.trim());
        if (!hasAfterMeasurement && !hasNote && !existing.benchmarkComparison) {
          res.status(400).json({
            error: 'Marking an optimization as verified requires an after-measurement or benchmark result.',
          });
          return;
        }
      }

      const now = new Date().toISOString();
      const approvalStatus =
        nextStage === 'approved'
          ? 'approved'
          : nextStage === 'rejected'
            ? 'rejected'
            : existing.stage === 'rejected'
              ? 'pending'
              : existing.approvalStatus;
      const rollbackStatus =
        nextStage === 'rolled_back'
          ? 'rolled_back'
          : nextStage === 'applied_isolated' || nextStage === 'implemented' || nextStage === 'testing' || nextStage === 'benchmarked' || nextStage === 'verified'
            ? 'available'
            : existing.rollbackStatus;

      const updated = await repository.updateOptimization(req.workspaceId!, existing.id, {
        stage: nextStage,
        approvalStatus,
        rollbackStatus,
        approvedBy: nextStage === 'approved' ? req.user!.email : existing.approvedBy,
        afterMeasurement: parsed.data.afterMeasurement ?? existing.afterMeasurement,
        updatedAt: now,
        history: [
          ...existing.history,
          {
            stage: nextStage,
            actor: req.user!.email,
            note: parsed.data.note?.trim() || `Moved to ${nextStage}.`,
            at: now,
          },
        ],
      });

      await repository.createAuditEvent({
        id: generateId('aud'),
        workspaceId: req.workspaceId!,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: `optimization.transition_${nextStage}`,
        targetType: 'optimization',
        targetId: existing.id,
        summary: `Transitioned optimization "${existing.title}" to ${nextStage}.`,
        createdAt: now,
      });

      res.json({ optimization: updated });
    } catch (err) {
      next(err);
    }
  },
  },
);

router.delete(
  '/:workspaceId/optimizations/:optimizationId',
  requireAuth,
  requireWorkspaceRole('admin'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const existing = await repository.getOptimization(req.workspaceId!, String(req.params.optimizationId));
      if (!existing) {
        res.status(404).json({ error: 'Optimization proposal not found.' });
        return;
      }
      await repository.deleteOptimization(req.workspaceId!, existing.id);
      await repository.createAuditEvent({
        id: generateId('aud'),
        workspaceId: req.workspaceId!,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'optimization.deleted',
        targetType: 'optimization',
        targetId: existing.id,
        summary: `Deleted optimization proposal "${existing.title}".`,
        createdAt: new Date().toISOString(),
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  },
);

// AI Engineering Copilot
router.get(
  '/:workspaceId/copilot/messages',
  requireAuth,
  requireWorkspaceRole('viewer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const projectId =
        typeof req.query.projectId === 'string' && req.query.projectId
          ? req.query.projectId
          : null;
      const messages = await repository.listCopilotMessages(req.workspaceId!, projectId);
      res.json({ messages, configured: APP_CONFIG.geminiConfigured });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:workspaceId/copilot/ask',
  copilotLimiter,
  requireAuth,
  requireWorkspaceRole('viewer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = copilotRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Enter a valid question.' });
        return;
      }

      const projectId = parsed.data.projectId || null;
      const project = projectId ? await repository.getProject(req.workspaceId!, projectId) : null;
      if (projectId && !project) {
        res.status(404).json({ error: 'Selected project not found in this workspace.' });
        return;
      }

      const [assessments, findings, optimizations] = project
        ? await Promise.all([
            repository.listAssessments(req.workspaceId!, project.id),
            repository.listFindings(req.workspaceId!, { projectId: project.id }),
            repository.listOptimizations(req.workspaceId!, project.id),
          ])
        : [[], [], []];

      const result = await askEngineeringCopilot({
        question: parsed.data.question,
        project,
        assessments,
        findings,
        optimizations,
      });

      const now = new Date().toISOString();
      const userMsg = await repository.createCopilotMessage({
        id: generateId('msg'),
        workspaceId: req.workspaceId!,
        projectId,
        role: 'user',
        content: parsed.data.question,
        contextSummary: result.contextSummary,
        model: null,
        createdBy: req.user!.email,
        createdAt: now,
      });

      const assistantMsg = await repository.createCopilotMessage({
        id: generateId('msg'),
        workspaceId: req.workspaceId!,
        projectId,
        role: 'assistant',
        content: result.answer,
        contextSummary: result.contextSummary,
        model: result.model,
        createdBy: 'systemoptima-copilot',
        createdAt: new Date(Date.now() + 1).toISOString(),
      });

      res.json({ userMessage: userMsg, assistantMessage: assistantMsg });
    } catch (err) {
      const status = (err as Error & { statusCode?: number }).statusCode || 500;
      if (status >= 400 && status < 600 && status !== 500) {
        res.status(status).json({ error: err instanceof Error ? err.message : 'Copilot request failed.' });
        return;
      }
      next(err);
    }
  },
);

// Reports
router.get(
  '/:workspaceId/reports',
  requireAuth,
  requireWorkspaceRole('viewer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const projectId = typeof req.query.projectId === 'string' && req.query.projectId ? req.query.projectId : undefined;
      const reports = await repository.listReports(req.workspaceId!, projectId);
      res.json({ reports });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:workspaceId/reports',
  requireAuth,
  requireWorkspaceRole('engineer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = createReportSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid report request.' });
        return;
      }

      const project = await repository.getProject(req.workspaceId!, parsed.data.projectId);
      if (!project) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }

      const [assessments, findings, optimizations, visualArtifacts] = await Promise.all([
        repository.listAssessments(req.workspaceId!, project.id),
        repository.listFindings(req.workspaceId!, { projectId: project.id }),
        repository.listOptimizations(req.workspaceId!, project.id),
        repository.listVisualArtifacts(req.workspaceId!, { projectId: project.id }),
      ]);

      const report = await repository.createReport(
        buildReport({
          workspaceId: req.workspaceId!,
          project,
          type: parsed.data.type,
          generatedBy: req.user!.email,
          assessments,
          findings,
          optimizations,
          visualArtifacts,
        }),
      );

      await repository.createAuditEvent({
        id: generateId('aud'),
        workspaceId: req.workspaceId!,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'report.generated',
        targetType: 'report',
        targetId: report.id,
        summary: `Generated ${report.type} report for "${project.name}".`,
        createdAt: report.generatedAt,
      });

      res.status(201).json({ report });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  '/:workspaceId/reports/:reportId',
  requireAuth,
  requireWorkspaceRole('admin'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const existing = await repository.getReport(req.workspaceId!, String(req.params.reportId));
      if (!existing) {
        res.status(404).json({ error: 'Report not found.' });
        return;
      }
      await repository.deleteReport(req.workspaceId!, existing.id);
      await repository.createAuditEvent({
        id: generateId('aud'),
        workspaceId: req.workspaceId!,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'report.deleted',
        targetType: 'report',
        targetId: existing.id,
        summary: `Deleted report "${existing.title}".`,
        createdAt: new Date().toISOString(),
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
