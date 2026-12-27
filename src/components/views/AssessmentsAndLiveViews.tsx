import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Globe,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  GitCompareArrows,
  ArrowRight,
  StopCircle,
  Eye,
  Clock,
  Activity,
  Camera,
  Zap,
  Accessibility,
  Network,
  AlertTriangle,
  WifiOff,
  Loader2,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Cell,
} from 'recharts';
import type {
  Assessment,
  Finding,
  LiveCheckSummary,
  Project,
  ScanLogEntry,
  ScanStage,
  VisualArtifact,
} from '../../shared/types';
import { apiRequest, getAuthToken } from '../../lib/api';
import { formatBytes, formatDateTime, scoreColorClass } from '../../lib/format';
import {
  Badge,
  Button,
  CHART_TOOLTIP_STYLE,
  EmptyState,
  INPUT_CLASS,
  LABEL_CLASS,
  MetricTile,
  Modal,
  NoticeBanner,
  PageHeader,
  Panel,
  ProgressBar,
  SegmentedTabs,
} from '../ui/Primitives';
import { ScreenshotGallery, ScreenshotLightbox } from './VisualEvidenceView';

const TIMING_COLORS = ['#2563eb', '#0284c7', '#0891b2', '#4f46e5', '#10b981'];

interface ComparisonPayload {
  baseline: { id: string; projectId: string; type: string; completedAt: string; overallScore: number | null; findingCount: number };
  comparison: { id: string; projectId: string; type: string; completedAt: string; overallScore: number | null; findingCount: number };
  overallScoreDelta: number | null;
  findingCountDelta: number;
  coverageDeltaPct: number;
  dimensionDeltas: { key: string; label: string; scoreA: number | null; scoreB: number | null; delta: number | null }[];
  addedFindings: Finding[];
  resolvedFindings: Finding[];
}

function statusBadgeTone(status: Assessment['status']): 'success' | 'warning' | 'danger' | 'cyan' | 'neutral' {
  if (status === 'completed') return 'success';
  if (status === 'running') return 'cyan';
  if (status === 'queued') return 'warning';
  if (status === 'failed') return 'danger';
  return 'neutral';
}

export function AssessmentsView({
  workspaceId,
  assessments,
  projects,
  canEdit,
  onRefresh,
  onNotify,
}: {
  workspaceId: string;
  assessments: Assessment[];
  projects: Project[];
  canEdit: boolean;
  onRefresh: () => Promise<void>;
  onNotify: (tone: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const nameMap = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects]);
  const [typeFilter, setTypeFilter] = useState<'all' | 'discovery' | 'static' | 'live' | 'api' | 'performance_load'>('all');
  const [compareA, setCompareA] = useState<string>(assessments[1]?.id || '');
  const [compareB, setCompareB] = useState<string>(assessments[0]?.id || '');
  const [serverCompare, setServerCompare] = useState<ComparisonPayload | null>(null);
  const [compareBusy, setCompareBusy] = useState(false);
  const [detailTarget, setDetailTarget] = useState<Assessment | null>(null);
  const [detailData, setDetailData] = useState<{ assessment: Assessment; findings: Finding[]; visualArtifacts: VisualArtifact[] } | null>(null);
  const [cancelBusyId, setCancelBusyId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    if (typeFilter === 'all') return assessments;
    return assessments.filter((a) => a.type === typeFilter);
  }, [assessments, typeFilter]);

  const runA = assessments.find((a) => a.id === compareA) || assessments[1] || null;
  const runB = assessments.find((a) => a.id === compareB) || assessments[0] || null;

  const avgDuration =
    assessments.length > 0
      ? Math.round(assessments.reduce((sum, a) => sum + a.durationMs, 0) / assessments.length)
      : 0;

  const scoreDelta =
    runA?.scorecard?.overallScore != null && runB?.scorecard?.overallScore != null
      ? runB.scorecard.overallScore - runA.scorecard.overallScore
      : null;

  const findingDelta = runA && runB ? runB.findingCount - runA.findingCount : null;

  const handleServerCompare = async () => {
    if (!runA || !runB) return;
    setCompareBusy(true);
    try {
      const res = await apiRequest<ComparisonPayload>(
        `/api/workspaces/${workspaceId}/assessments/compare?a=${encodeURIComponent(runA.id)}&b=${encodeURIComponent(runB.id)}`,
      );
      setServerCompare(res);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Comparison failed.');
    } finally {
      setCompareBusy(false);
    }
  };

  const handleCancel = async (id: string) => {
    setCancelBusyId(id);
    try {
      await apiRequest(`/api/workspaces/${workspaceId}/assessments/${id}/cancel`, { method: 'POST' });
      onNotify('info', 'Cancellation requested.');
      await onRefresh();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not cancel assessment.');
    } finally {
      setCancelBusyId(null);
    }
  };

  const openDetail = async (a: Assessment) => {
    setDetailTarget(a);
    setDetailData(null);
    try {
      const res = await apiRequest<{ assessment: Assessment; findings: Finding[]; visualArtifacts: VisualArtifact[] }>(
        `/api/workspaces/${workspaceId}/assessments/${a.id}`,
      );
      setDetailData(res);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to load assessment details.');
    }
  };

  return (
    <div>
      <PageHeader
        title="Assessments"
        description="Complete execution history, live progress tracking, cancellation, and server-computed comparison of discovery, static, API, load, and live browser runs."
      />

      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <MetricTile label="Total Runs" value={assessments.length} meta="Stored in workspace history" />
          <MetricTile
            label="Discovery & Static"
            value={assessments.filter((a) => a.type === 'discovery' || a.type === 'static').length}
            meta="AST, regex & OSV scans"
          />
          <MetricTile
            label="Live URL Checks"
            value={assessments.filter((a) => a.type === 'live').length}
            meta="HTTP / TLS / Chromium / axe"
          />
          <MetricTile
            label="Avg Execution Time"
            value={assessments.length > 0 ? `${avgDuration} ms` : '—'}
            meta="Server-measured duration"
          />
        </div>

        {/* Comparison Panel */}
        {assessments.length >= 2 && runA && runB && (
          <Panel
            title="Compare Two Assessments"
            subtitle="Inspect real score, dimension, coverage, and finding deltas computed server-side"
            action={
              <Button variant="secondary" size="sm" disabled={compareBusy} onClick={handleServerCompare}>
                <GitCompareArrows className="w-3.5 h-3.5" />
                {compareBusy ? 'Computing diff…' : 'Compute Deep Diff'}
              </Button>
            }
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-5">
              <div>
                <label htmlFor="compare-a" className={LABEL_CLASS}>Baseline Run (A)</label>
                <select
                  id="compare-a"
                  value={runA.id}
                  onChange={(e) => {
                    setCompareA(e.target.value);
                    setServerCompare(null);
                  }}
                  className={INPUT_CLASS}
                >
                  {assessments.map((a) => (
                    <option key={a.id} value={a.id}>
                      {nameMap.get(a.projectId) || 'Project'} · {a.type} · {formatDateTime(a.completedAt)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="compare-b" className={LABEL_CLASS}>Comparison Run (B)</label>
                <select
                  id="compare-b"
                  value={runB.id}
                  onChange={(e) => {
                    setCompareB(e.target.value);
                    setServerCompare(null);
                  }}
                  className={INPUT_CLASS}
                >
                  {assessments.map((a) => (
                    <option key={a.id} value={a.id}>
                      {nameMap.get(a.projectId) || 'Project'} · {a.type} · {formatDateTime(a.completedAt)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t so-border text-xs">
              <div>
                <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                  <GitCompareArrows className="w-3.5 h-3.5" />
                  Score Change
                </span>
                <p
                  className={`text-lg font-mono font-semibold tabular-nums mt-1 ${
                    scoreDelta === null
                      ? 'text-slate-400'
                      : scoreDelta > 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : scoreDelta < 0
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {scoreDelta === null ? 'N/A' : `${scoreDelta > 0 ? '+' : ''}${scoreDelta} pts`}
                </p>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400 block">Finding Delta</span>
                <p
                  className={`text-lg font-mono font-semibold tabular-nums mt-1 ${
                    findingDelta === null
                      ? 'text-slate-400'
                      : findingDelta < 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : findingDelta > 0
                          ? 'text-orange-600 dark:text-orange-400'
                          : 'text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {findingDelta === null ? 'N/A' : `${findingDelta > 0 ? '+' : ''}${findingDelta}`}
                </p>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400 block">Critical (A → B)</span>
                <p className="text-lg font-mono font-semibold tabular-nums mt-1 text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                  <span>{runA.severityCounts.critical}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                  <span>{runB.severityCounts.critical}</span>
                </p>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400 block">Coverage (A → B)</span>
                <p className="text-lg font-mono font-semibold tabular-nums mt-1 text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                  <span>{runA.scorecard?.evidenceCoveragePct ?? 0}%</span>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                  <span>{runB.scorecard?.evidenceCoveragePct ?? 0}%</span>
                </p>
              </div>
            </div>

            {serverCompare && (
              <div className="mt-5 pt-5 border-t so-border space-y-4">
                {serverCompare.dimensionDeltas.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
                    {serverCompare.dimensionDeltas.map((d) => (
                      <div key={d.key} className="p-2.5 rounded-lg border so-border so-surface-well">
                        <p className="text-slate-500 dark:text-slate-400 truncate">{d.label}</p>
                        <p className="font-mono font-semibold mt-1 text-slate-900 dark:text-white">
                          {d.scoreA ?? '—'} → {d.scoreB ?? '—'}{' '}
                          {d.delta !== null && (
                            <span className={d.delta > 0 ? 'text-emerald-600' : d.delta < 0 ? 'text-red-600' : 'text-slate-400'}>
                              ({d.delta > 0 ? '+' : ''}{d.delta})
                            </span>
                          )}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="p-3 rounded-lg border so-border so-surface-well">
                    <p className="font-semibold text-slate-900 dark:text-white mb-2">
                      New Findings in B ({serverCompare.addedFindings.length})
                    </p>
                    {serverCompare.addedFindings.length === 0 ? (
                      <p className="text-slate-500">None added.</p>
                    ) : (
                      <ul className="space-y-1">
                        {serverCompare.addedFindings.slice(0, 6).map((f) => (
                          <li key={f.id} className="truncate text-slate-700 dark:text-slate-300">
                            <span className="font-mono text-orange-600 dark:text-orange-400">+</span> {f.title}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="p-3 rounded-lg border so-border so-surface-well">
                    <p className="font-semibold text-slate-900 dark:text-white mb-2">
                      Resolved / Absent in B ({serverCompare.resolvedFindings.length})
                    </p>
                    {serverCompare.resolvedFindings.length === 0 ? (
                      <p className="text-slate-500">None resolved.</p>
                    ) : (
                      <ul className="space-y-1">
                        {serverCompare.resolvedFindings.slice(0, 6).map((f) => (
                          <li key={f.id} className="truncate text-slate-700 dark:text-slate-300">
                            <span className="font-mono text-emerald-600 dark:text-emerald-400">−</span> {f.title}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>
            )}
          </Panel>
        )}

        <Panel
          title="Assessment History"
          subtitle={`${filtered.length} matching run(s)`}
          noPadding
          action={
            <SegmentedTabs
              ariaLabel="Filter assessment type"
              value={typeFilter}
              onChange={setTypeFilter}
              items={[
                { value: 'all', label: 'All', count: assessments.length },
                { value: 'discovery', label: 'Discovery' },
                { value: 'static', label: 'Static' },
                { value: 'live', label: 'Live' },
                { value: 'api', label: 'API' },
                { value: 'performance_load', label: 'Load' },
              ]}
            />
          }
        >
          {filtered.length === 0 ? (
            <EmptyState
              title="No assessments match this filter"
              description="Run a GitHub/GitLab import, ZIP upload, or live URL assessment to record your first run."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b so-border text-[11px] font-medium text-slate-500 dark:text-slate-400 so-surface-well">
                    <th className="py-2.5 pl-5 pr-3">Project</th>
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Source</th>
                    <th className="py-2.5 px-3 text-right">Findings</th>
                    <th className="py-2.5 px-3 text-right">Score</th>
                    <th className="py-2.5 px-3 text-right">Duration</th>
                    <th className="py-2.5 pl-3 pr-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y so-border">
                  {filtered.map((a) => {
                    const isActive = a.status === 'queued' || a.status === 'running';
                    return (
                      <tr key={a.id} className="hover:bg-slate-50 dark:hover:bg-[#111c30]">
                        <td className="py-3 pl-5 pr-3 font-medium text-slate-900 dark:text-white whitespace-nowrap">
                          {nameMap.get(a.projectId) || 'Unknown'}
                        </td>
                        <td className="py-3 px-3 capitalize text-xs text-slate-700 dark:text-slate-300">
                          {a.type.replace('_', ' ')}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <Badge tone={statusBadgeTone(a.status)} className="capitalize">
                              {a.status}
                            </Badge>
                            {isActive && typeof a.progressPct === 'number' && (
                              <span className="text-[11px] font-mono text-slate-500">{a.progressPct}%</span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono text-xs text-slate-500 dark:text-slate-400 max-w-[200px] truncate">
                          {a.sourceLabel}
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums text-xs text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {a.findingCount} ({a.severityCounts.critical}C / {a.severityCounts.high}H)
                        </td>
                        <td className={`py-3 px-3 font-mono tabular-nums font-semibold text-right ${scoreColorClass(a.scorecard?.overallScore ?? null)}`}>
                          {a.scorecard?.overallScore != null ? `${a.scorecard.overallScore}/100` : '—'}
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums text-xs text-right text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {a.durationMs} ms
                        </td>
                        <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {canEdit && isActive && (
                              <Button
                                variant="secondary"
                                size="sm"
                                disabled={cancelBusyId === a.id}
                                onClick={() => handleCancel(a.id)}
                              >
                                <StopCircle className="w-3.5 h-3.5" />
                                Cancel
                              </Button>
                            )}
                            <Button variant="ghost" size="sm" onClick={() => openDetail(a)}>
                              <Eye className="w-3.5 h-3.5" />
                              Inspect
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>

      <Modal
        open={Boolean(detailTarget)}
        title={detailTarget ? `${nameMap.get(detailTarget.projectId) || 'Project'} · ${detailTarget.type.toUpperCase()} Run` : 'Assessment Detail'}
        subtitle={detailTarget ? `${detailTarget.sourceLabel} · ${formatDateTime(detailTarget.completedAt)}` : undefined}
        onClose={() => {
          setDetailTarget(null);
          setDetailData(null);
        }}
      >
        {!detailData ? (
          <p className="text-sm text-slate-500 py-6">Loading assessment evidence…</p>
        ) : (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-3 gap-3 p-3 rounded-lg border so-border so-surface-well">
              <div>
                <span className="text-slate-500 block">Status</span>
                <span className="font-semibold capitalize text-slate-900 dark:text-white">{detailData.assessment.status}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Findings</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-white">{detailData.findings.length}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Artifacts</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-white">{detailData.visualArtifacts.length}</span>
              </div>
            </div>
            {detailData.assessment.errorMessage && (
              <NoticeBanner tone="warning" message={detailData.assessment.errorMessage} />
            )}
            {detailData.assessment.stages && detailData.assessment.stages.length > 0 && (
              <div>
                <p className="font-semibold text-slate-700 dark:text-slate-200 mb-2">Execution Stages</p>
                <ul className="space-y-1.5">
                  {detailData.assessment.stages.map((s) => (
                    <li key={s.key} className="flex items-center justify-between gap-2 px-3 py-2 rounded border so-border so-surface-well">
                      <span className="font-medium text-slate-900 dark:text-white">{s.label}</span>
                      <span className="font-mono text-slate-500">
                        {s.status}{s.durationMs != null ? ` · ${s.durationMs}ms` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {detailData.assessment.limitations && detailData.assessment.limitations.length > 0 && (
              <div>
                <p className="font-semibold text-slate-700 dark:text-slate-200 mb-1">Reported Limitations</p>
                <ul className="list-disc pl-4 text-slate-600 dark:text-slate-400 space-y-1">
                  {detailData.assessment.limitations.map((l, i) => (
                    <li key={i}>{l}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

type LiveTab = 'overview' | 'activity' | 'visual' | 'performance' | 'security' | 'a11y' | 'network';

export function LiveTestingView({
  workspaceId,
  projects,
  selectedProject,
  canEdit,
  onSelectProject,
  onRefresh,
  onNotify,
}: {
  workspaceId: string;
  projects: Project[];
  selectedProject: Project | null;
  canEdit: boolean;
  onSelectProject: (id: string) => void;
  onRefresh: () => Promise<void>;
  onNotify: (tone: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [url, setUrl] = useState(selectedProject?.liveUrl || '');
  const [authorized, setAuthorized] = useState(false);
  const [checkExternalLinks, setCheckExternalLinks] = useState(false);
  const [runBrowserInspection, setRunBrowserInspection] = useState(true);
  const [busy, setBusy] = useState(false);
  const [activeTab, setActiveTab] = useState<LiveTab>('overview');
  const [latestResult, setLatestResult] = useState<LiveCheckSummary | null>(null);
  const [artifacts, setArtifacts] = useState<VisualArtifact[]>([]);
  const [lightbox, setLightbox] = useState<VisualArtifact | null>(null);

  // Real-time SSE live activity state
  const [activeAssessmentId, setActiveAssessmentId] = useState<string | null>(null);
  const [liveStatus, setLiveStatus] = useState<Assessment['status'] | null>(null);
  const [liveProgress, setLiveProgress] = useState(0);
  const [liveStages, setLiveStages] = useState<ScanStage[]>([]);
  const [liveLogs, setLiveLogs] = useState<ScanLogEntry[]>([]);
  const streamAbortRef = useRef<AbortController | null>(null);
  const completedAssessmentRef = useRef<string | null>(null);

  useEffect(() => {
    setUrl(selectedProject?.liveUrl || '');
    setLatestResult(null);
  }, [selectedProject?.id, selectedProject?.liveUrl]);

  useEffect(() => {
    if (!workspaceId || !selectedProject) {
      setArtifacts([]);
      return;
    }
    apiRequest<{ artifacts: VisualArtifact[] }>(
      `/api/workspaces/${workspaceId}/visual-artifacts?projectId=${encodeURIComponent(selectedProject.id)}`,
    )
      .then((res) => setArtifacts(res.artifacts))
      .catch(() => {
        // Non-blocking
      });
  }, [workspaceId, selectedProject?.id, latestResult?.checkedAt]);

  useEffect(() => {
    return () => {
      streamAbortRef.current?.abort();
    };
  }, []);

  const displayCheck = latestResult || selectedProject?.latestLiveCheck || null;
  const browser = displayCheck?.browserInspection || null;
  const screenshots = useMemo(
    () =>
      artifacts.filter(
        (a) =>
          (a.kind === 'screenshot_desktop' ||
            a.kind === 'screenshot_tablet' ||
            a.kind === 'screenshot_mobile') &&
          Boolean(a.dataBase64),
      ),
    [artifacts],
  );

  const finalizeAssessment = async (
    assessmentId: string,
    terminalStatus?: Assessment['status'],
    errorMsg?: string,
  ) => {
    if (completedAssessmentRef.current === assessmentId) return;
    completedAssessmentRef.current = assessmentId;
    setBusy(false);
    streamAbortRef.current?.abort();

    try {
      const detail = await apiRequest<{
        assessment: Assessment;
        visualArtifacts: VisualArtifact[];
      }>(`/api/workspaces/${workspaceId}/assessments/${assessmentId}`);
      const resolvedStatus = terminalStatus || detail.assessment.status;
      setLiveStatus(resolvedStatus);
      setLiveProgress(detail.assessment.progressPct ?? 100);
      if (detail.assessment.liveCheck) {
        setLatestResult(detail.assessment.liveCheck);
      }
      if (detail.assessment.stages) setLiveStages(detail.assessment.stages);
      if (detail.assessment.logs) setLiveLogs(detail.assessment.logs);
      setArtifacts(detail.visualArtifacts || []);
      await onRefresh();
      if (resolvedStatus === 'completed') {
        onNotify(
          'success',
          `Live assessment completed (${detail.visualArtifacts.length} visual artifact(s) captured).`,
        );
        setActiveTab(detail.visualArtifacts.some((a) => a.dataBase64) ? 'visual' : 'overview');
      } else if (resolvedStatus === 'cancelled') {
        onNotify('info', 'Live assessment was cancelled.');
      } else {
        onNotify('error', errorMsg || detail.assessment.errorMessage || 'Live assessment failed.');
      }
    } catch {
      await onRefresh();
    }
  };

  useEffect(() => {
    if (!busy || !activeAssessmentId || !workspaceId) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const detail = await apiRequest<{
          assessment: Assessment;
          visualArtifacts: VisualArtifact[];
        }>(`/api/workspaces/${workspaceId}/assessments/${activeAssessmentId}`);
        if (cancelled) return;
        const a = detail.assessment;
        if (a.stages) setLiveStages(a.stages);
        if (typeof a.progressPct === 'number') setLiveProgress(a.progressPct);
        if (a.logs) setLiveLogs(a.logs);
        setLiveStatus(a.status);
        if (a.status === 'completed' || a.status === 'failed' || a.status === 'cancelled') {
          await finalizeAssessment(activeAssessmentId, a.status, a.errorMessage || undefined);
        }
      } catch {
        // Keep waiting on SSE / next poll tick
      }
    };
    const timer = window.setInterval(() => {
      void poll();
    }, 1500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [busy, activeAssessmentId, workspaceId]);

  const subscribeToAssessmentStream = async (assessmentId: string) => {
    streamAbortRef.current?.abort();
    const ac = new AbortController();
    streamAbortRef.current = ac;
    const token = getAuthToken();

    try {
      const response = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/assessments/stream`, {
        method: 'GET',
        credentials: 'include',
        headers: {
          'X-Requested-With': 'SYSTEMOPTIMA',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        signal: ac.signal,
      });
      if (!response.ok || !response.body) return;

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop() || '';

        for (const chunk of parts) {
          const dataLine = chunk
            .split('\n')
            .find((line) => line.startsWith('data: '));
          if (!dataLine) continue;
          try {
            const event = JSON.parse(dataLine.slice(6)) as {
              type: string;
              assessmentId?: string;
              status?: Assessment['status'];
              progressPct?: number;
              stages?: ScanStage[];
              log?: ScanLogEntry;
              summary?: string;
              error?: string;
            };
            if (event.assessmentId && event.assessmentId !== assessmentId) continue;
            if (event.stages) setLiveStages(event.stages);
            if (typeof event.progressPct === 'number') setLiveProgress(event.progressPct);
            if (event.status) setLiveStatus(event.status);
            if (event.log) setLiveLogs((prev) => [...prev.slice(-119), event.log!]);

            if (event.type === 'assessment:completed' || event.type === 'assessment:failed' || event.type === 'assessment:cancelled') {
              const terminal =
                event.type === 'assessment:completed'
                  ? 'completed'
                  : event.type === 'assessment:cancelled'
                    ? 'cancelled'
                    : 'failed';
              await finalizeAssessment(assessmentId, terminal, event.error);
              return;
            }
          } catch {
            // ignore malformed event chunk
          }
        }
      }
    } catch {
      // Aborted or network disconnected; interval poll resolves final status
    }
  };

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject) {
      onNotify('error', 'Create or select a project first.');
      return;
    }
    completedAssessmentRef.current = null;
    setActiveAssessmentId(null);
    setBusy(true);
    setLiveProgress(4);
    setLiveStatus('queued');
    setLiveStages([]);
    setLiveLogs([]);
    setActiveTab('activity');

    try {
      const res = await apiRequest<{
        assessment?: Assessment;
        assessmentId?: string;
        status?: Assessment['status'];
        stages?: ScanStage[];
        liveCheck?: LiveCheckSummary;
        findings?: unknown[];
        visualArtifacts?: VisualArtifact[];
      }>(`/api/workspaces/${workspaceId}/assessments/live`, {
        method: 'POST',
        body: JSON.stringify({
          projectId: selectedProject.id,
          url,
          authorized,
          checkExternalLinks,
          runBrowserInspection,
          async: true,
        }),
      });

      const jobId = res.assessmentId || res.assessment?.id || null;
      const jobStatus = res.status || res.assessment?.status || null;
      const initialStages = res.stages || res.assessment?.stages || [];

      if (jobId && (jobStatus === 'queued' || jobStatus === 'running')) {
        setActiveAssessmentId(jobId);
        if (initialStages.length > 0) setLiveStages(initialStages);
        void subscribeToAssessmentStream(jobId);
      } else if (res.liveCheck || res.assessment?.liveCheck) {
        const liveCheckData = res.liveCheck || res.assessment!.liveCheck!;
        setLatestResult(liveCheckData);
        setLiveStatus('completed');
        setLiveProgress(100);
        if (res.visualArtifacts) setArtifacts(res.visualArtifacts);
        await onRefresh();
        setBusy(false);
        setActiveTab(res.visualArtifacts?.some((a) => a.dataBase64) ? 'visual' : 'overview');
        onNotify(
          'success',
          `Live check completed (HTTP ${liveCheckData.statusCode ?? 'err'}, ${liveCheckData.totalLatencyMs} ms).`,
        );
      } else {
        setBusy(false);
      }
    } catch (err) {
      setBusy(false);
      setLiveStatus('failed');
      onNotify('error', err instanceof Error ? err.message : 'Live URL assessment failed.');
    }
  };

  const handleCancel = async () => {
    if (!activeAssessmentId) return;
    try {
      await apiRequest(`/api/workspaces/${workspaceId}/assessments/${activeAssessmentId}/cancel`, {
        method: 'POST',
      });
      onNotify('info', 'Cancellation requested.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not cancel running assessment.');
    }
  };

  const timingData = useMemo(() => {
    if (!displayCheck?.timings) return [];
    const t = displayCheck.timings;
    return [
      { stage: 'DNS', ms: t.dnsMs ?? 0 },
      { stage: 'TCP', ms: t.tcpMs ?? 0 },
      { stage: 'TLS', ms: t.tlsMs ?? 0 },
      { stage: 'TTFB', ms: t.ttfbMs ?? 0 },
      { stage: 'Transfer', ms: t.transferMs ?? 0 },
    ];
  }, [displayCheck]);

  const transferData = useMemo(() => {
    if (!browser?.transferBytes) return [];
    const tb = browser.transferBytes;
    return [
      { type: 'HTML', kb: Number((tb.html / 1024).toFixed(1)) },
      { type: 'JS', kb: Number((tb.script / 1024).toFixed(1)) },
      { type: 'CSS', kb: Number((tb.css / 1024).toFixed(1)) },
      { type: 'Images', kb: Number((tb.image / 1024).toFixed(1)) },
      { type: 'Other', kb: Number((tb.other / 1024).toFixed(1)) },
    ];
  }, [browser]);

  return (
    <div>
      <PageHeader
        title="Live Application Testing"
        description="Real HTTP/DNS/TLS inspection, headless Chromium screenshot capture (Desktop, Tablet, Mobile), axe-core accessibility audits, Core Web Vitals, and live SSE activity tracking."
      />

      <div className="space-y-6">
        <Panel
          title="Start Live Website Assessment"
          subtitle="Private, loopback, link-local, and cloud metadata addresses are blocked on every HTTP hop and browser request."
        >
          {projects.length === 0 ? (
            <EmptyState
              title="Create a project first"
              description="Live URL assessments attach persisted screenshots, findings, and scorecards to a project."
            />
          ) : (
            <form onSubmit={handleRun} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="live-project" className={LABEL_CLASS}>Target Project</label>
                  <select
                    id="live-project"
                    value={selectedProject?.id || ''}
                    onChange={(e) => {
                      onSelectProject(e.target.value);
                      const next = projects.find((p) => p.id === e.target.value);
                      setUrl(next?.liveUrl || '');
                      setLatestResult(null);
                    }}
                    className={INPUT_CLASS}
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-2">
                  <label htmlFor="live-url" className={LABEL_CLASS}>Public Application URL</label>
                  <input
                    id="live-url"
                    type="url"
                    required
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://example.com"
                    className={INPUT_CLASS}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <label className="flex items-start gap-2.5 text-slate-700 dark:text-slate-300 cursor-pointer p-3 rounded-lg border so-border so-surface-well">
                  <input
                    type="checkbox"
                    checked={runBrowserInspection}
                    onChange={(e) => setRunBrowserInspection(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 accent-blue-600"
                  />
                  <span>
                    <strong className="text-slate-900 dark:text-white block">Headless Chromium + axe-core</strong>
                    Capture Desktop (1440×900), Tablet (768×1024), Mobile (390×844), full-page screenshots, Web Vitals & WCAG audit.
                  </span>
                </label>
                <label className="flex items-start gap-2.5 text-slate-700 dark:text-slate-300 cursor-pointer p-3 rounded-lg border so-border so-surface-well">
                  <input
                    type="checkbox"
                    checked={checkExternalLinks}
                    onChange={(e) => setCheckExternalLinks(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 accent-blue-600"
                  />
                  <span>
                    <strong className="text-slate-900 dark:text-white block">Sample External Links</strong>
                    Verify a bounded sample of outbound HTTPS/HTTP links discovered on the page (SSRF-validated).
                  </span>
                </label>
              </div>

              <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer p-3 rounded-lg border so-border so-surface-well">
                <input
                  type="checkbox"
                  checked={authorized}
                  onChange={(e) => setAuthorized(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 accent-blue-600"
                />
                <span className="leading-relaxed">
                  I confirm I own or am explicitly authorized to perform non-destructive read-only HTTP, TLS, browser rendering, and accessibility checks against this URL.
                </span>
              </label>

              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" disabled={!canEdit || busy || !authorized}>
                  {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Globe className="w-4 h-4" />}
                  {busy ? 'Assessment Running…' : 'Start Live Assessment'}
                </Button>
                {busy && activeAssessmentId && (
                  <Button type="button" variant="secondary" onClick={handleCancel}>
                    <StopCircle className="w-4 h-4" />
                    Cancel Scan
                  </Button>
                )}
                {!canEdit && (
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Engineer role required to run assessments.
                  </span>
                )}
              </div>
            </form>
          )}
        </Panel>

        {(displayCheck || liveStatus) && (
          <div className="space-y-5">
            <div className="overflow-x-auto pb-1">
              <SegmentedTabs<LiveTab>
                ariaLabel="Live assessment workspace tabs"
                value={activeTab}
                onChange={setActiveTab}
                items={[
                  { value: 'overview', label: 'Overview' },
                  { value: 'activity', label: 'Live Activity', count: liveStages.length || undefined },
                  { value: 'visual', label: 'Visual Evidence', count: screenshots.length || undefined },
                  { value: 'performance', label: 'Performance Lab' },
                  { value: 'security', label: 'Security Lab' },
                  { value: 'a11y', label: 'Accessibility & SEO', count: browser?.axeViolations?.length },
                  { value: 'network', label: 'Network', count: browser?.networkResources?.length },
                ]}
              />
            </div>

            {activeTab === 'activity' && (
              <Panel
                title="Live Scan Activity"
                subtitle={
                  liveStatus
                    ? `Status: ${liveStatus.toUpperCase()} · ${liveProgress}% complete`
                    : 'No active stream — start a live assessment to observe real-time stage execution'
                }
                action={
                  liveStatus && (
                    <Badge tone={statusBadgeTone(liveStatus)} className="capitalize">
                      {liveStatus}
                    </Badge>
                  )
                }
              >
                <div className="space-y-5">
                  <div>
                    <div className="flex items-center justify-between text-xs mb-1.5 font-mono text-slate-500 dark:text-slate-400">
                      <span>Pipeline Progress</span>
                      <span>{liveProgress}%</span>
                    </div>
                    <ProgressBar value={liveProgress} heightClass="h-2.5" />
                  </div>

                  {liveStages.length > 0 && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {liveStages.map((st) => (
                        <div key={st.key} className="p-3 rounded-lg border so-border so-surface-well text-xs flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                              {st.status === 'completed' ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                              ) : st.status === 'running' ? (
                                <Loader2 className="w-3.5 h-3.5 text-blue-500 animate-spin shrink-0" />
                              ) : st.status === 'failed' ? (
                                <XCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                              ) : (
                                <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              )}
                              <span className="truncate">{st.label}</span>
                            </p>
                            {st.detail && (
                              <p className="text-slate-500 dark:text-slate-400 mt-1 break-words">{st.detail}</p>
                            )}
                          </div>
                          <span className="font-mono text-[11px] text-slate-500 shrink-0">
                            {st.durationMs != null ? `${st.durationMs}ms` : st.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {liveLogs.length > 0 && (
                    <div className="rounded-lg border so-border bg-slate-950 text-slate-200 p-3.5 max-h-64 overflow-y-auto font-mono text-[11px] space-y-1">
                      {liveLogs.map((log, i) => (
                        <div key={i} className="flex items-start gap-2">
                          <span className="text-slate-500 shrink-0">{new Date(log.at).toLocaleTimeString()}</span>
                          <span
                            className={`shrink-0 uppercase ${
                              log.level === 'error'
                                ? 'text-red-400'
                                : log.level === 'warning'
                                  ? 'text-amber-400'
                                  : 'text-sky-400'
                            }`}
                          >
                            [{log.stage}]
                          </span>
                          <span className="break-all">{log.message}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </Panel>
            )}

            {activeTab === 'overview' && displayCheck && (
              <div className="space-y-6">
                {displayCheck.errors.length > 0 && (
                  <NoticeBanner
                    tone="warning"
                    title="Inspection reported warnings"
                    message={displayCheck.errors.join(' ')}
                  />
                )}
                {browser && !browser.available && (
                  <NoticeBanner
                    tone="warning"
                    title="Headless browser inspection unavailable"
                    message={browser.reason || 'Chromium executable could not be started.'}
                  />
                )}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <MetricTile
                    label="HTTP Status"
                    value={displayCheck.statusCode ?? 'Err'}
                    meta={displayCheck.reachable ? 'Target reachable' : 'Unreachable'}
                    tone={displayCheck.statusCode && displayCheck.statusCode < 400 ? 'success' : 'critical'}
                  />
                  <MetricTile
                    label="Total Latency"
                    value={`${displayCheck.totalLatencyMs} ms`}
                    meta={`TTFB: ${displayCheck.ttfbMs ?? '—'} ms`}
                  />
                  <MetricTile
                    label="TLS Certificate"
                    value={displayCheck.tls ? (displayCheck.tls.authorized ? 'Valid' : 'Invalid') : 'No TLS'}
                    meta={displayCheck.tls?.daysRemaining != null ? `${displayCheck.tls.daysRemaining}d remaining` : displayCheck.tls?.protocol || 'Plain HTTP'}
                    tone={displayCheck.tls?.authorized ? 'success' : 'critical'}
                  />
                  <MetricTile
                    label="Screenshots"
                    value={screenshots.length}
                    meta={browser?.available ? 'Real Chromium PNGs' : 'Browser unavailable'}
                    tone={screenshots.length > 0 ? 'success' : 'default'}
                  />
                </div>

                {displayCheck.dns && (
                  <Panel title="Target Resolution & Redirect Chain" subtitle={`Final URL: ${displayCheck.finalUrl}`}>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                      <div>
                        <p className="font-semibold text-slate-700 dark:text-slate-200 mb-1">DNS Lookup ({displayCheck.dns.durationMs} ms)</p>
                        <p className="font-mono text-slate-600 dark:text-slate-400">
                          Host: {displayCheck.dns.host}
                        </p>
                        <p className="font-mono text-slate-600 dark:text-slate-400">
                          IPv4: {displayCheck.dns.ipv4.length > 0 ? displayCheck.dns.ipv4.join(', ') : 'none'}
                        </p>
                        <p className="font-mono text-slate-600 dark:text-slate-400">
                          IPv6: {displayCheck.dns.ipv6.length > 0 ? displayCheck.dns.ipv6.join(', ') : 'none'}
                        </p>
                      </div>
                      <div>
                        <p className="font-semibold text-slate-700 dark:text-slate-200 mb-1">
                          Redirect Hops ({displayCheck.redirectChain.length})
                        </p>
                        {displayCheck.redirectChain.length === 0 ? (
                          <p className="text-slate-500">Direct response (no redirects).</p>
                        ) : (
                          <ul className="space-y-1 font-mono text-slate-600 dark:text-slate-400">
                            {displayCheck.redirectChain.map((h, i) => (
                              <li key={i} className="truncate">
                                {h.status} · {h.latencyMs}ms · {h.url}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  </Panel>
                )}
              </div>
            )}

            {activeTab === 'visual' && (
              <div className="space-y-5">
                {browser && !browser.available && (
                  <NoticeBanner
                    tone="warning"
                    title="Headless Chromium unavailable"
                    message={browser.reason || 'Could not launch browser executable.'}
                  />
                )}
                {screenshots.length === 0 ? (
                  <Panel>
                    <EmptyState
                      icon={<Camera className="w-9 h-9" />}
                      title="No screenshots captured yet"
                      description="Enable Headless Chromium + axe-core above and run a live assessment to capture real Desktop, Tablet, Mobile, and full-page PNGs."
                    />
                  </Panel>
                ) : (
                  <ScreenshotGallery artifacts={screenshots} onSelect={setLightbox} />
                )}
              </div>
            )}

            {activeTab === 'performance' && displayCheck && (
              <div className="space-y-6">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <MetricTile
                    label="LCP (Browser)"
                    value={browser?.webVitals.lcpMs != null ? `${Math.round(browser.webVitals.lcpMs)} ms` : '—'}
                    meta="Largest Contentful Paint"
                  />
                  <MetricTile
                    label="CLS (Browser)"
                    value={browser?.webVitals.cls != null ? browser.webVitals.cls.toFixed(3) : '—'}
                    meta="Cumulative Layout Shift"
                  />
                  <MetricTile
                    label="DOMContentLoaded"
                    value={browser?.webVitals.domContentLoadedMs != null ? `${Math.round(browser.webVitals.domContentLoadedMs)} ms` : '—'}
                    meta="Navigation timing"
                  />
                  <MetricTile
                    label="Total Page Weight"
                    value={browser?.transferBytes ? formatBytes(browser.transferBytes.total) : formatBytes(displayCheck.contentLengthBytes)}
                    meta={browser?.transferBytes ? 'All loaded resources' : 'HTML document only'}
                  />
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <Panel title="HTTP Timing Waterfall (ms)" subtitle={`Measured on ${formatDateTime(displayCheck.checkedAt)}`}>
                    {timingData.length === 0 ? (
                      <p className="text-sm text-slate-500 py-8 text-center">No detailed timing phases available.</p>
                    ) : (
                      <div className="h-64 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={timingData} margin={{ top: 10, right: 16, left: 0, bottom: 8 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#64748b" strokeOpacity={0.18} vertical={false} />
                            <XAxis dataKey="stage" tick={{ fontSize: 11, fill: 'var(--so-chart-axis)' }} axisLine={false} tickLine={false} />
                            <YAxis tick={{ fontSize: 11, fill: 'var(--so-chart-axis)' }} axisLine={false} tickLine={false} unit="ms" />
                            <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                            <Bar dataKey="ms" name="Duration (ms)" radius={[4, 4, 0, 0]} maxBarSize={42}>
                              {timingData.map((_, i) => (
                                <Cell key={i} fill={TIMING_COLORS[i % TIMING_COLORS.length]} />
                              ))}
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                  </Panel>

                  <Panel title="Transfer Payload Breakdown (KB)" subtitle="Observed via browser PerformanceResourceTiming">
                    {transferData.length === 0 ? (
                      <p className="text-sm text-slate-500 py-8 text-center">Run with Headless Chromium enabled to measure asset transfer sizes.</p>
                    ) : (
                      <div className="h-64 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={transferData} margin={{ top: 10, right: 16, left: 0, bottom: 8 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#64748b" strokeOpacity={0.18} vertical={false} />
                            <XAxis dataKey="type" tick={{ fontSize: 11, fill: 'var(--so-chart-axis)' }} axisLine={false} tickLine={false} />
                            <YAxis tick={{ fontSize: 11, fill: 'var(--so-chart-axis)' }} axisLine={false} tickLine={false} unit="KB" />
                            <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                            <Bar dataKey="kb" name="Size (KB)" fill="#3b82f6" radius={[4, 4, 0, 0]} maxBarSize={42} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                  </Panel>
                </div>

                {browser && browser.responsiveIssues.length > 0 && (
                  <Panel title="Responsive Overflow Issues" subtitle="Detected horizontal overflow at standard viewports">
                    <ul className="space-y-2 text-xs font-mono">
                      {browser.responsiveIssues.map((r, i) => (
                        <li key={i} className="text-amber-700 dark:text-amber-400">
                          {r.viewport}: scrollWidth {r.scrollWidth}px &gt; innerWidth {r.innerWidth}px (+{r.overflowPx}px overflow)
                        </li>
                      ))}
                    </ul>
                  </Panel>
                )}
              </div>
            )}

            {activeTab === 'security' && displayCheck && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <Panel title="Security Headers Matrix" subtitle={`Final URL: ${displayCheck.finalUrl}`} noPadding>
                  <ul className="divide-y so-border">
                    {displayCheck.securityHeaders.map((h) => (
                      <li key={h.name} className="px-5 py-3.5 flex items-start justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <p className="font-mono font-semibold text-slate-900 dark:text-white">{h.name}</p>
                          <p className="text-slate-500 dark:text-slate-400 mt-1 break-all leading-relaxed">
                            {h.present ? h.value : h.recommendation}
                          </p>
                        </div>
                        <span className={`inline-flex items-center gap-1 shrink-0 font-medium ${h.present ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                          {h.present ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                          {h.present ? 'Present' : 'Missing'}
                        </span>
                      </li>
                    ))}
                  </ul>
                </Panel>

                <div className="space-y-6">
                  <Panel title="TLS, Cookies & CORS">
                    {displayCheck.tls && (
                      <div className="mb-4 pb-4 border-b so-border text-xs space-y-1">
                        <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white mb-1.5">
                          <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                          TLS Handshake
                        </div>
                        <p className="font-mono text-slate-600 dark:text-slate-300">Protocol: {displayCheck.tls.protocol || '—'}</p>
                        <p className="text-slate-600 dark:text-slate-300">Issuer: {displayCheck.tls.issuer || '—'}</p>
                        <p className="font-mono text-slate-600 dark:text-slate-300">Expires: {displayCheck.tls.validTo || '—'} ({displayCheck.tls.daysRemaining ?? '—'}d)</p>
                      </div>
                    )}
                    {displayCheck.corsCheck && (
                      <div className="mb-4 pb-4 border-b so-border text-xs space-y-1">
                        <p className="font-semibold text-slate-900 dark:text-white">CORS Policy Check</p>
                        <p className="font-mono text-slate-600 dark:text-slate-300">Allow-Origin: {displayCheck.corsCheck.allowOrigin || 'not set'}</p>
                        <p className="font-mono text-slate-600 dark:text-slate-300">Allow-Credentials: {displayCheck.corsCheck.allowCredentials || 'not set'}</p>
                        {displayCheck.corsCheck.insecureCombination && (
                          <p className="text-red-600 dark:text-red-400 font-semibold">Warning: wildcard origin combined with credentials!</p>
                        )}
                      </div>
                    )}
                    {displayCheck.cookies && displayCheck.cookies.length > 0 ? (
                      <div className="text-xs space-y-2">
                        <p className="font-semibold text-slate-900 dark:text-white">Set-Cookie Security Audit ({displayCheck.cookies.length})</p>
                        {displayCheck.cookies.map((c, i) => (
                          <div key={i} className="p-2.5 rounded border so-border so-surface-well">
                            <p className="font-mono font-semibold text-slate-900 dark:text-white">{c.name}</p>
                            <p className="text-slate-500 mt-0.5">
                              Secure: {c.secure ? 'Yes' : 'No'} · HttpOnly: {c.httpOnly ? 'Yes' : 'No'} · SameSite: {c.sameSite || 'unset'}
                            </p>
                            {c.issues.length > 0 && <p className="text-amber-600 dark:text-amber-400 mt-1">{c.issues.join(' ')}</p>}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500">No Set-Cookie headers observed on the target response.</p>
                    )}
                  </Panel>

                  <Panel title="Standard Path Probes" noPadding>
                    <ul className="divide-y so-border text-xs">
                      {displayCheck.publicEndpointChecks.map((ep) => (
                        <li key={ep.path} className="px-5 py-2.5 flex items-center justify-between gap-3">
                          <span className="font-mono text-slate-900 dark:text-slate-100">{ep.path}</span>
                          <span className="text-slate-500 dark:text-slate-400 text-right truncate font-mono">
                            HTTP {ep.status ?? 'err'} · {ep.note}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </Panel>
                </div>
              </div>
            )}

            {activeTab === 'a11y' && displayCheck && (
              <div className="space-y-6">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <MetricTile
                    label="axe-core Violations"
                    value={browser?.axeViolations ? browser.axeViolations.length : '—'}
                    meta="WCAG 2.0/2.1 A/AA rules"
                    tone={browser?.axeViolations && browser.axeViolations.length > 0 ? 'high' : 'success'}
                  />
                  <MetricTile
                    label="axe-core Passes"
                    value={browser?.axePassesCount ?? '—'}
                    meta="Automated checks passed"
                  />
                  <MetricTile
                    label="Images Missing Alt"
                    value={displayCheck.accessibility ? `${displayCheck.accessibility.imagesMissingAlt}/${displayCheck.accessibility.imagesTotal}` : '—'}
                    meta="Static HTML inspection"
                  />
                  <MetricTile
                    label="SEO Readiness"
                    value={displayCheck.seo ? `${[displayCheck.seo.title, displayCheck.seo.metaDescription, displayCheck.seo.canonical, displayCheck.seo.hasRobotsTxt, displayCheck.seo.hasSitemapXml].filter(Boolean).length}/5` : '—'}
                    meta="Title, desc, canonical, robots, sitemap"
                  />
                </div>

                <Panel
                  title="axe-core Automated WCAG Audit"
                  subtitle={
                    browser?.axeViolations
                      ? `${browser.axeViolations.length} rule violation(s) · ${browser.axePassesCount ?? 0} passed · ${browser.axeIncompleteCount ?? 0} incomplete`
                      : 'Run live assessment with Headless Chromium enabled to execute axe-core'
                  }
                  noPadding
                >
                  {!browser?.axeViolations ? (
                    <p className="px-5 py-8 text-sm text-slate-500">No axe-core browser audit recorded for this run.</p>
                  ) : browser.axeViolations.length === 0 ? (
                    <p className="px-5 py-8 text-sm text-emerald-700 dark:text-emerald-400">
                      Zero automated axe-core WCAG violations detected on the rendered page.
                    </p>
                  ) : (
                    <ul className="divide-y so-border text-xs">
                      {browser.axeViolations.map((v) => (
                        <li key={v.id} className="px-5 py-4 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-semibold text-sm text-slate-900 dark:text-white">
                              {v.help} <span className="font-mono text-xs text-slate-500">({v.id})</span>
                            </p>
                            <Badge tone={v.impact === 'critical' || v.impact === 'serious' ? 'danger' : 'warning'}>
                              {v.impact || 'review'}
                            </Badge>
                          </div>
                          <p className="text-slate-600 dark:text-slate-300">{v.description}</p>
                          <div className="space-y-1.5">
                            {v.nodes.slice(0, 3).map((node, ni) => (
                              <div key={ni} className="p-2.5 rounded border so-border so-surface-well font-mono text-[11px] space-y-1">
                                <p className="text-blue-600 dark:text-blue-400 break-all">Selector: {node.target.join(' ')}</p>
                                <p className="text-slate-700 dark:text-slate-300 break-all">{node.html}</p>
                                {node.failureSummary && <p className="text-slate-500">{node.failureSummary}</p>}
                              </div>
                            ))}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </Panel>

                {displayCheck.seo && (
                  <Panel title="SEO & Discoverability Metadata">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                      <div className="space-y-1.5">
                        <p><strong className="text-slate-700 dark:text-slate-200">Title:</strong> {displayCheck.seo.title || 'Missing'}</p>
                        <p><strong className="text-slate-700 dark:text-slate-200">Description:</strong> {displayCheck.seo.metaDescription || 'Missing'}</p>
                        <p><strong className="text-slate-700 dark:text-slate-200">Canonical:</strong> <span className="font-mono">{displayCheck.seo.canonical || 'Missing'}</span></p>
                        <p><strong className="text-slate-700 dark:text-slate-200">H1 Count:</strong> {displayCheck.seo.h1Count}</p>
                      </div>
                      <div className="space-y-1.5">
                        <p><strong className="text-slate-700 dark:text-slate-200">OG Title:</strong> {displayCheck.seo.ogTitle || 'Missing'}</p>
                        <p><strong className="text-slate-700 dark:text-slate-200">Twitter Card:</strong> {displayCheck.seo.twitterCard || 'Missing'}</p>
                        <p><strong className="text-slate-700 dark:text-slate-200">robots.txt:</strong> {displayCheck.seo.hasRobotsTxt ? 'Present' : 'Not found'}</p>
                        <p><strong className="text-slate-700 dark:text-slate-200">sitemap.xml:</strong> {displayCheck.seo.hasSitemapXml ? `Present (${displayCheck.seo.sitemapUrlCount ?? '?'} URLs)` : 'Not found'}</p>
                      </div>
                    </div>
                  </Panel>
                )}
              </div>
            )}

            {activeTab === 'network' && displayCheck && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <Panel title="Console & Page Errors" subtitle={`${browser?.consoleErrors.length ?? 0} captured`} noPadding>
                    {!browser || browser.consoleErrors.length === 0 ? (
                      <div className="px-5 py-6 text-xs text-slate-500 flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 opacity-60" />
                        <span>{browser ? 'Zero console or uncaught errors observed.' : 'Browser inspection not run.'}</span>
                      </div>
                    ) : (
                      <ul className="divide-y so-border text-xs max-h-64 overflow-y-auto">
                        {browser.consoleErrors.map((ce, i) => (
                          <li key={i} className="px-5 py-3 font-mono">
                            <span className="text-red-600 dark:text-red-400 font-semibold uppercase">{ce.level}</span>{' '}
                            <span className="text-slate-800 dark:text-slate-200 break-all">{ce.message}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </Panel>

                  <Panel title="Failed Network Requests" subtitle={`${browser?.failedRequests.length ?? 0} captured`} noPadding>
                    {!browser || browser.failedRequests.length === 0 ? (
                      <div className="px-5 py-6 text-xs text-slate-500 flex items-center gap-2">
                        <WifiOff className="w-4 h-4 opacity-60" />
                        <span>{browser ? 'Zero failed network requests observed.' : 'Browser inspection not run.'}</span>
                      </div>
                    ) : (
                      <ul className="divide-y so-border text-xs max-h-64 overflow-y-auto">
                        {browser.failedRequests.map((fr, i) => (
                          <li key={i} className="px-5 py-3 flex items-center justify-between gap-2">
                            <span className="font-mono text-slate-800 dark:text-slate-200 truncate">{fr.url}</span>
                            <span className="font-mono font-semibold text-red-600 shrink-0">{fr.status ?? 'ERR'}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </Panel>
                </div>

                {browser?.networkResources && browser.networkResources.length > 0 && (
                  <Panel
                    title="Resource Waterfall Table"
                    subtitle={`${browser.networkResources.length} resource timing entries from Chromium`}
                    noPadding
                  >
                    <div className="overflow-x-auto max-h-96">
                      <table className="w-full text-xs text-left">
                        <thead className="sticky top-0 so-surface-well border-b so-border text-slate-500 dark:text-slate-400">
                          <tr>
                            <th className="py-2.5 pl-5 pr-3">Resource URL</th>
                            <th className="py-2.5 px-3">Type</th>
                            <th className="py-2.5 px-3 text-right">Status</th>
                            <th className="py-2.5 px-3 text-right">Size</th>
                            <th className="py-2.5 pl-3 pr-5 text-right">Duration</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y so-border">
                          {browser.networkResources.map((nr, i) => (
                            <tr key={i} className="hover:bg-slate-50 dark:hover:bg-[#111c30]">
                              <td className="py-2 pl-5 pr-3 font-mono text-slate-800 dark:text-slate-200 max-w-md truncate">{nr.url}</td>
                              <td className="py-2 px-3 capitalize text-slate-500">{nr.initiatorType || 'other'}</td>
                              <td className="py-2 px-3 text-right font-mono">{nr.responseStatus ?? '—'}</td>
                              <td className="py-2 px-3 text-right font-mono">{formatBytes(nr.transferSizeBytes || nr.encodedBodySizeBytes)}</td>
                              <td className="py-2 pl-3 pr-5 text-right font-mono">{Math.round(nr.durationMs)} ms</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </Panel>
                )}

                {displayCheck.brokenLinkChecks.length > 0 && (
                  <Panel title="Sampled Same-Origin Links" subtitle={`${displayCheck.brokenLinkChecks.length} checked`} noPadding>
                    <ul className="divide-y so-border text-xs">
                      {displayCheck.brokenLinkChecks.map((l) => (
                        <li key={l.url} className="px-5 py-2.5 flex items-center justify-between gap-2">
                          <span className="font-mono truncate text-slate-700 dark:text-slate-300">{l.url}</span>
                          <span className={`shrink-0 font-mono ${l.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                            {l.note}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </Panel>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      <ScreenshotLightbox artifact={lightbox} onClose={() => setLightbox(null)} />
    </div>
  );
}
