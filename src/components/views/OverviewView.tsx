import React from 'react';
import {
  FolderPlus,
  Upload,
  Globe,
  ArrowRight,
  GitBranch,
  Layers,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import type {
  AppView,
  Assessment,
  AuditEvent,
  Finding,
  FindingSeverity,
  OptimizationProposal,
  Project,
} from '../../shared/types';
import { formatDateTime, formatRelativeDate, scoreColorClass } from '../../lib/format';
import {
  Button,
  CHART_TOOLTIP_STYLE,
  EmptyState,
  MetricTile,
  PageHeader,
  Panel,
  ProgressBar,
  ReadinessVerdictCard,
  SeverityText,
} from '../ui/Primitives';

const SEVERITY_ORDER: Record<FindingSeverity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  info: 4,
};

export function OverviewView({
  projects,
  selectedProject,
  assessments,
  findings,
  optimizations,
  auditEvents,
  canEdit,
  onNavigate,
  onSelectProject,
  onSelectFinding,
  onOpenNewProject,
}: {
  projects: Project[];
  selectedProject: Project | null;
  assessments: Assessment[];
  findings: Finding[];
  optimizations: OptimizationProposal[];
  auditEvents: AuditEvent[];
  canEdit: boolean;
  onNavigate: (view: AppView) => void;
  onSelectProject: (projectId: string) => void;
  onSelectFinding: (finding: Finding) => void;
  onOpenNewProject: () => void;
}) {
  const activeFindings = [...findings]
    .filter((f) => f.verificationStatus !== 'dismissed' && f.verificationStatus !== 'resolved')
    .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);

  const counts = {
    critical: activeFindings.filter((f) => f.severity === 'critical').length,
    high: activeFindings.filter((f) => f.severity === 'high').length,
    medium: activeFindings.filter((f) => f.severity === 'medium').length,
    low: activeFindings.filter((f) => f.severity === 'low' || f.severity === 'info').length,
  };

  const pendingOptimizations = optimizations.filter((o) => o.approvalStatus === 'pending');
  const activeProject = selectedProject || projects[0] || null;
  const scorecard = activeProject?.latestScorecard || null;

  const assessedProjects = projects.filter((p) => p.latestScorecard?.overallScore != null);
  const avgPortfolioScore =
    assessedProjects.length > 0
      ? Math.round(
          assessedProjects.reduce((sum, p) => sum + (p.latestScorecard!.overallScore as number), 0) /
            assessedProjects.length,
        )
      : null;

  const hasAnyAssessment = assessments.length > 0;
  const verdict = !hasAnyAssessment
    ? 'unassessed'
    : counts.critical > 0
      ? 'not_ready'
      : counts.high > 0
        ? 'attention'
        : 'clear';

  const verdictCopy = {
    not_ready: {
      title: 'NOT PRODUCTION READY',
      subtitle: `${counts.critical} active critical finding(s) require remediation and verification across ${projects.length} project(s).`,
    },
    attention: {
      title: 'ATTENTION REQUIRED',
      subtitle: `No critical blockers detected, but ${counts.high} high-severity finding(s) remain open for review.`,
    },
    clear: {
      title: 'NO CRITICAL BLOCKERS DETECTED',
      subtitle: `Based on ${assessments.length} completed assessment(s). Review unassessed dimensions before declaring full readiness.`,
    },
    unassessed: {
      title: 'AWAITING FIRST ASSESSMENT',
      subtitle: 'Connect a repository, upload a ZIP archive, or run a live URL check to populate verified engineering intelligence.',
    },
  }[verdict];

  const chartData =
    scorecard?.dimensions.map((d) => ({
      name: d.label
        .replace(' Readiness', '')
        .replace('Operational', 'Ops')
        .replace('Scalability', 'Scale')
        .replace('Maintainability', 'Maintain.'),
      fullLabel: d.label,
      score: d.score ?? 0,
      assessed: d.assessed,
    })) || [];

  const barFill = (entry: { score: number; assessed: boolean }) => {
    if (!entry.assessed) return '#475569';
    if (entry.score >= 85) return '#10b981';
    if (entry.score >= 65) return '#f59e0b';
    return '#ef4444';
  };

  const totalActive = activeFindings.length || 1;

  return (
    <div>
      <PageHeader
        title="Overview"
        description="Executive posture and evidence-backed engineering intelligence derived strictly from executed assessments."
        actions={
          canEdit ? (
            <>
              <Button variant="secondary" size="sm" onClick={() => onNavigate('live-testing')}>
                <Globe className="w-3.5 h-3.5" />
                Live URL Check
              </Button>
              <Button size="sm" onClick={onOpenNewProject}>
                <FolderPlus className="w-3.5 h-3.5" />
                New Project
              </Button>
            </>
          ) : undefined
        }
      />

      {projects.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<Layers className="w-9 h-9" />}
            title="Connect your first software project"
            description="SYSTEMOPTIMA never seeds fabricated scores or placeholder findings. Create a project and import a GitHub repository, upload a ZIP archive, or inspect an authorized live URL."
            action={
              canEdit ? (
                <>
                  <Button onClick={onOpenNewProject}>
                    <FolderPlus className="w-4 h-4" />
                    Create Project
                  </Button>
                  <Button variant="secondary" onClick={() => onNavigate('projects')}>
                    <Upload className="w-4 h-4" />
                    Upload ZIP Archive
                  </Button>
                  <Button variant="secondary" onClick={() => onNavigate('docs')}>
                    Read Methodology
                  </Button>
                </>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Ask a workspace engineer or admin to connect the first project.
                </p>
              )
            }
          />
          <div className="mt-6 pt-6 border-t so-border grid grid-cols-1 md:grid-cols-3 gap-6 text-sm">
            <div>
              <p className="font-semibold text-slate-900 dark:text-white">01. Connect Source or URL</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                Import a public GitHub repo via REST API, upload a ZIP archive, or inspect an authorized live endpoint.
              </p>
            </div>
            <div>
              <p className="font-semibold text-slate-900 dark:text-white">02. Discover & Analyze</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                Inventory stacks, routes, dependencies, secret exposures, TLS certificates, security headers, and technical debt.
              </p>
            </div>
            <div>
              <p className="font-semibold text-slate-900 dark:text-white">03. Optimize & Verify</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                Turn findings into approval-gated remediation plans and export Technical or Executive reports.
              </p>
            </div>
          </div>
        </Panel>
      ) : (
        <div className="space-y-6">
          {/* Executive Readiness Verdict (inspired by clean audit scorecard) */}
          <ReadinessVerdictCard
            verdict={verdict}
            title={verdictCopy.title}
            subtitle={
              activeProject?.lastAssessedAt
                ? `${verdictCopy.subtitle} Latest run: ${formatDateTime(activeProject.lastAssessedAt)}.`
                : verdictCopy.subtitle
            }
            action={
              <Button variant="secondary" size="sm" onClick={() => onNavigate('security-center')}>
                Review Findings
                <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            }
            metrics={[
              {
                label: 'Critical findings',
                value: counts.critical,
                tone: counts.critical > 0 ? 'critical' : 'default',
              },
              {
                label: 'High-priority findings',
                value: counts.high,
                tone: counts.high > 0 ? 'high' : 'default',
              },
              {
                label: 'Medium findings',
                value: counts.medium,
                tone: counts.medium > 0 ? 'medium' : 'default',
              },
              {
                label: 'Total active findings',
                value: activeFindings.length,
                tone: 'default',
              },
            ]}
          />

          {/* Unified Engineering Lifecycle Navigator (MES 13-stage Workflow) */}
          <Panel
            title="Unified Engineering Lifecycle"
            subtitle="The central operational workflow governing software understanding, assessment, optimization, and continuous improvement."
          >
            <div className="overflow-x-auto pb-2 -mx-1 px-1">
              <div className="flex items-center gap-2 min-w-max">
                {[
                  { step: '01', label: 'Discover', view: 'projects' as AppView, desc: 'Intake' },
                  { step: '02', label: 'Understand', view: 'architecture' as AppView, desc: 'Topology' },
                  { step: '03', label: 'Analyze', view: 'code-intelligence' as AppView, desc: 'Signals' },
                  { step: '04', label: 'Diagnose', view: 'security-center' as AppView, desc: 'Root Cause' },
                  { step: '05', label: 'Assess', view: 'overview' as AppView, desc: 'Scorecard' },
                  { step: '06', label: 'Strategize', view: 'ai-copilot' as AppView, desc: 'Planning' },
                  { step: '07', label: 'Optimize', view: 'optimization-workspace' as AppView, desc: 'Diffs & DDL' },
                  { step: '08', label: 'Test', view: 'testing-center' as AppView, desc: 'Validation' },
                  { step: '09', label: 'Benchmark', view: 'performance-lab' as AppView, desc: 'Metrics' },
                  { step: '10', label: 'Verify', view: 'assessments' as AppView, desc: 'Verification' },
                  { step: '11', label: 'Deliver', view: 'reports' as AppView, desc: 'Reports' },
                  { step: '12', label: 'Monitor', view: 'monitoring' as AppView, desc: 'Telemetry' },
                  { step: '13', label: 'Improve', view: 'technical-debt' as AppView, desc: 'Debt Control' },
                ].map((st, i, arr) => (
                  <React.Fragment key={st.step}>
                    <button
                      type="button"
                      onClick={() => onNavigate(st.view)}
                      className="group flex flex-col items-start p-2.5 rounded-lg border so-border so-surface-well hover:border-blue-500/50 hover:bg-blue-50/30 dark:hover:bg-blue-950/20 transition-all text-left cursor-pointer w-28 shrink-0"
                    >
                      <span className="text-[10px] font-mono font-semibold text-blue-600 dark:text-cyan-400">
                        {st.step}
                      </span>
                      <span className="text-xs font-semibold text-slate-900 dark:text-white mt-0.5 group-hover:text-blue-600 dark:group-hover:text-cyan-400 transition-colors truncate w-full">
                        {st.label}
                      </span>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate w-full">
                        {st.desc}
                      </span>
                    </button>
                    {i < arr.length - 1 && (
                      <ArrowRight className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 shrink-0" />
                    )}
                  </React.Fragment>
                ))}
              </div>
            </div>
          </Panel>

          {/* Secondary KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricTile
              label="Projects"
              value={projects.length}
              meta={`${assessedProjects.length} assessed · ${assessments.length} run(s)`}
              onClick={() => onNavigate('projects')}
            />
            <MetricTile
              label="Portfolio Score"
              value={avgPortfolioScore !== null ? `${avgPortfolioScore}/100` : 'Unassessed'}
              meta={avgPortfolioScore !== null ? 'Average of assessed dimensions' : 'Run first assessment'}
              tone={
                avgPortfolioScore === null
                  ? 'default'
                  : avgPortfolioScore >= 85
                    ? 'success'
                    : avgPortfolioScore >= 65
                      ? 'medium'
                      : 'critical'
              }
              onClick={() => onNavigate('assessments')}
            />
            <MetricTile
              label="Evidence Coverage"
              value={scorecard ? `${scorecard.evidenceCoveragePct}%` : '0%'}
              meta={activeProject ? `Scoped to ${activeProject.name}` : 'No project selected'}
              tone="accent"
            />
            <MetricTile
              label="Pending Approvals"
              value={pendingOptimizations.length}
              meta={`${optimizations.length} total proposal(s)`}
              onClick={() => onNavigate('optimization-workspace')}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Engineering Scorecard Chart */}
            <Panel
              className="lg:col-span-7"
              title={activeProject ? `Dimension Scorecard — ${activeProject.name}` : 'Engineering Scorecard'}
              subtitle={
                scorecard
                  ? `Methodology v${scorecard.methodologyVersion} · Confidence: ${scorecard.assessmentConfidence} · Unassessed dimensions excluded from average`
                  : 'Run source discovery or a live URL check to populate evidence-based scores.'
              }
              action={
                activeProject && (
                  <Button variant="ghost" size="sm" onClick={() => onNavigate('reports')}>
                    Reports <ArrowRight className="w-3.5 h-3.5" />
                  </Button>
                )
              }
            >
              {scorecard && scorecard.evidenceCoveragePct > 0 ? (
                <div className="space-y-5">
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartData} margin={{ top: 8, right: 8, left: -20, bottom: 24 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#64748b" strokeOpacity={0.18} vertical={false} />
                        <XAxis
                          dataKey="name"
                          tick={{ fontSize: 11, fill: 'var(--so-chart-axis)' }}
                          axisLine={{ stroke: 'var(--so-border-strong)', strokeOpacity: 0.6 }}
                          tickLine={false}
                          interval={0}
                          angle={-24}
                          textAnchor="end"
                        />
                        <YAxis
                          domain={[0, 100]}
                          tick={{ fontSize: 11, fill: 'var(--so-chart-axis)' }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          cursor={{ fill: 'rgba(59, 130, 246, 0.08)' }}
                          formatter={(
                            value: unknown,
                            _name: unknown,
                            props: { payload?: { assessed?: boolean; fullLabel?: string } },
                          ) =>
                            props?.payload?.assessed
                              ? [`${value}/100`, props.payload.fullLabel || 'Score']
                              : ['Unassessed', props?.payload?.fullLabel || 'Status']
                          }
                          contentStyle={CHART_TOOLTIP_STYLE}
                        />
                        <Bar dataKey="score" radius={[4, 4, 0, 0]} maxBarSize={38}>
                          {chartData.map((entry, idx) => (
                            <Cell key={`cell-${idx}`} fill={barFill(entry)} fillOpacity={entry.assessed ? 0.92 : 0.25} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  {/* Compact Dimension Readout Table */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-6 gap-y-2.5 pt-4 border-t so-border text-xs">
                    {scorecard.dimensions.map((d) => (
                      <div key={d.key} className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-600 dark:text-slate-300 truncate">{d.label}</span>
                          <span className={`font-mono tabular-nums font-medium shrink-0 ${scoreColorClass(d.score)}`}>
                            {d.assessed && d.score !== null ? d.score : '—'}
                          </span>
                        </div>
                        <ProgressBar
                          value={d.assessed && d.score !== null ? d.score : 0}
                          tone={
                            !d.assessed || d.score === null
                              ? 'accent'
                              : d.score >= 85
                                ? 'success'
                                : d.score >= 65
                                  ? 'medium'
                                  : 'critical'
                          }
                          heightClass="h-1"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <EmptyState
                  title="No scorecard evidence yet"
                  description="Analyze a GitHub repository, ZIP archive, or live URL for this project to generate transparent dimension scores."
                  action={
                    <Button size="sm" onClick={() => onNavigate('projects')}>
                      Open Projects
                    </Button>
                  }
                />
              )}
            </Panel>

            {/* Project Portfolio Selector & Severity Distribution */}
            <div className="lg:col-span-5 space-y-6">
              <Panel
                title="Project Portfolio"
                subtitle="Select a project to scope dashboards and modules"
                noPadding
                action={
                  <Button variant="ghost" size="sm" onClick={() => onNavigate('projects')}>
                    View all
                  </Button>
                }
              >
                <div className="divide-y so-border">
                  {projects.slice(0, 6).map((p) => {
                    const selected = activeProject?.id === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => onSelectProject(p.id)}
                        className={`w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                          selected
                            ? 'bg-blue-50/70 dark:bg-[#13223d]'
                            : 'hover:bg-slate-50 dark:hover:bg-[#111c30]'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                            {p.name}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                            {p.sourceType} · {formatRelativeDate(p.lastAssessedAt)}
                          </p>
                        </div>
                        <span
                          className={`text-sm font-mono tabular-nums font-semibold shrink-0 ${scoreColorClass(
                            p.latestScorecard?.overallScore ?? null,
                          )}`}
                        >
                          {p.latestScorecard?.overallScore != null
                            ? `${p.latestScorecard.overallScore}`
                            : '—'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </Panel>

              <Panel
                title="Severity Distribution"
                subtitle={`${activeFindings.length} active finding(s) across workspace`}
              >
                <div className="flex h-2.5 w-full rounded-full overflow-hidden bg-slate-200 dark:bg-[#18253d] mb-4">
                  {activeFindings.length > 0 && (
                    <>
                      {counts.critical > 0 && (
                        <div
                          className="bg-red-600 dark:bg-red-500"
                          style={{ width: `${(counts.critical / totalActive) * 100}%` }}
                        />
                      )}
                      {counts.high > 0 && (
                        <div
                          className="bg-orange-500"
                          style={{ width: `${(counts.high / totalActive) * 100}%` }}
                        />
                      )}
                      {counts.medium > 0 && (
                        <div
                          className="bg-amber-500"
                          style={{ width: `${(counts.medium / totalActive) * 100}%` }}
                        />
                      )}
                      {counts.low > 0 && (
                        <div
                          className="bg-sky-500"
                          style={{ width: `${(counts.low / totalActive) * 100}%` }}
                        />
                      )}
                    </>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div>
                    <span className="text-red-600 dark:text-red-400 font-semibold font-mono tabular-nums text-sm block">
                      {counts.critical}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">Critical</span>
                  </div>
                  <div>
                    <span className="text-orange-600 dark:text-orange-400 font-semibold font-mono tabular-nums text-sm block">
                      {counts.high}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">High</span>
                  </div>
                  <div>
                    <span className="text-amber-600 dark:text-amber-400 font-semibold font-mono tabular-nums text-sm block">
                      {counts.medium}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">Medium</span>
                  </div>
                  <div>
                    <span className="text-sky-600 dark:text-sky-400 font-semibold font-mono tabular-nums text-sm block">
                      {counts.low}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">Low / Info</span>
                  </div>
                </div>
              </Panel>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Priority Findings Table */}
            <Panel
              className="lg:col-span-7"
              title="Priority Findings"
              subtitle="Open findings ordered by severity · Click any row to inspect redacted evidence"
              noPadding
              action={
                <Button variant="ghost" size="sm" onClick={() => onNavigate('security-center')}>
                  All findings
                </Button>
              }
            >
              {activeFindings.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400 px-5 py-8">
                  No active findings recorded yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead>
                      <tr className="border-b so-border text-[11px] font-medium text-slate-500 dark:text-slate-400 so-surface-well">
                        <th className="py-2.5 pl-5 pr-3">ID</th>
                        <th className="py-2.5 px-3">Area / Finding</th>
                        <th className="py-2.5 px-3">Severity</th>
                        <th className="py-2.5 pl-3 pr-5 text-right">Location</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y so-border">
                      {activeFindings.slice(0, 7).map((f) => (
                        <tr
                          key={f.id}
                          onClick={() => onSelectFinding(f)}
                          className="hover:bg-slate-50 dark:hover:bg-[#111c30] transition-colors cursor-pointer"
                        >
                          <td className="py-3 pl-5 pr-3 font-mono text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            {f.code}
                          </td>
                          <td className="py-3 px-3 text-slate-900 dark:text-slate-100 font-medium max-w-xs truncate">
                            {f.title}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <SeverityText severity={f.severity} />
                          </td>
                          <td className="py-3 pl-3 pr-5 font-mono text-xs text-slate-500 dark:text-slate-400 max-w-[180px] truncate text-right">
                            {f.file || 'project-wide'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>

            {/* Recent Workspace Activity */}
            <Panel
              className="lg:col-span-5"
              title="Recent Workspace Activity"
              subtitle="Recorded audit trail and assessment events"
              action={
                <Button variant="ghost" size="sm" onClick={() => onNavigate('audit-history')}>
                  Audit Log
                </Button>
              }
            >
              {auditEvents.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400 py-4">
                  No activity recorded yet.
                </p>
              ) : (
                <ul className="space-y-4">
                  {auditEvents.slice(0, 6).map((ev) => (
                    <li key={ev.id} className="flex items-start gap-3 text-xs">
                      <GitBranch className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <p className="text-slate-800 dark:text-slate-200 leading-snug">
                          {ev.summary}
                        </p>
                        <p className="text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                          {ev.actorEmail} · {formatRelativeDate(ev.createdAt)}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}
