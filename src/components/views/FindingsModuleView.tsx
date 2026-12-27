import React, { useMemo, useState } from 'react';
import { Search, ArrowUpDown } from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import type {
  AppView,
  Finding,
  FindingCategory,
  FindingSeverity,
  Project,
} from '../../shared/types';
import { formatRelativeDate } from '../../lib/format';
import {
  Badge,
  Button,
  CHART_TOOLTIP_STYLE,
  EmptyState,
  INPUT_CLASS,
  MetricTile,
  PageHeader,
  Panel,
  SegmentedTabs,
  SeverityText,
} from '../ui/Primitives';

interface ModuleConfig {
  title: string;
  description: string;
  categories: FindingCategory[];
  emptyNote: string;
  unassessedHint: string;
}

const MODULE_MAP: Partial<Record<AppView, ModuleConfig>> = {
  'code-intelligence': {
    title: 'Code Intelligence',
    description: 'Language breakdown, module size distribution, and static code quality findings.',
    categories: ['code_quality', 'maintainability'],
    emptyNote: 'No code quality findings recorded for the current filter.',
    unassessedHint: 'Upload a ZIP archive or import a GitHub repository in Projects to analyze code quality.',
  },
  architecture: {
    title: 'Architecture',
    description: 'Structural module inventory, framework dependencies, and architectural observations.',
    categories: ['architecture', 'maintainability'],
    emptyNote: 'No architecture findings recorded yet.',
    unassessedHint: 'Connect source code in Projects to map top-level modules and framework layers.',
  },
  'security-center': {
    title: 'Security Center',
    description: 'Secret exposure indicators, insecure coding patterns, TLS validation, and HTTP security header findings.',
    categories: ['security', 'live_web'],
    emptyNote: 'No security findings recorded for the current filter.',
    unassessedHint: 'Run static source analysis or a read-only live URL assessment to inspect security posture.',
  },
  'performance-lab': {
    title: 'Performance Lab',
    description: 'Blocking event-loop patterns and measured live HTTP response latency.',
    categories: ['performance'],
    emptyNote: 'No performance findings recorded yet.',
    unassessedHint: 'Synthetic load testing requires an external runner. Current evidence comes from static I/O inspection and live HTTP latency measurements.',
  },
  'api-intelligence': {
    title: 'API Intelligence',
    description: 'Detected backend HTTP routes from source files and API configuration findings such as permissive CORS.',
    categories: ['api'],
    emptyNote: 'No API security or configuration findings recorded yet.',
    unassessedHint: 'Import a backend repository (Express, Fastify, Flask, FastAPI) to extract HTTP routes.',
  },
  'database-intelligence': {
    title: 'Database Intelligence',
    description: 'Detected SQL, Prisma, Drizzle, and Firestore rule artifacts plus query-construction risk checks.',
    categories: ['database'],
    emptyNote: 'No database findings recorded yet.',
    unassessedHint: 'Query execution plans and live index telemetry require direct database credentials, which are not connected in this release.',
  },
  'testing-center': {
    title: 'Testing Center',
    description: 'Detected test directories, configured test scripts, and test framework inventory.',
    categories: ['testing'],
    emptyNote: 'No testing configuration gaps flagged for the current filter.',
    unassessedHint: 'Runtime code coverage percentages require connecting CI artifact uploads (e.g. lcov/Istanbul).',
  },
  devops: {
    title: 'DevOps & Deployment',
    description: 'Dockerfile hardening, CI/CD workflow discovery, runtime constraints, and dependency lockfile verification.',
    categories: ['devops', 'reliability'],
    emptyNote: 'No deployment or reliability findings recorded yet.',
    unassessedHint: 'Import a repository containing Dockerfiles, CI workflows, or manifests to inspect operational readiness.',
  },
  'technical-debt': {
    title: 'Technical Debt',
    description: 'Duplicated code blocks, oversized source files, and elevated TODO/FIXME/HACK counts.',
    categories: ['technical_debt', 'maintainability'],
    emptyNote: 'No technical debt items flagged for the current filter.',
    unassessedHint: 'Analyze source code in Projects to measure duplication and module maintainability.',
  },
  accessibility: {
    title: 'Accessibility & SEO',
    description: 'Automated WCAG 2.0/2.1 A/AA checks executed with axe-core inside headless Chromium, static HTML accessibility rules, and SEO metadata inspection.',
    categories: ['accessibility'],
    emptyNote: 'No accessibility or SEO findings recorded for the current filter.',
    unassessedHint: 'Run a Live Application Assessment with Headless Chromium enabled to execute axe-core and inspect SEO metadata.',
  },
};

const SEV_RANK: Record<FindingSeverity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  info: 4,
};

type SortKey = 'severity' | 'code' | 'title' | 'createdAt';

export function FindingsModuleView({
  view,
  selectedProject,
  findings,
  onSelectFinding,
  onNavigate,
}: {
  view: AppView;
  selectedProject: Project | null;
  findings: Finding[];
  onSelectFinding: (f: Finding) => void;
  onNavigate: (v: AppView) => void;
}) {
  const config = MODULE_MAP[view] || MODULE_MAP['security-center']!;
  const [search, setSearch] = useState('');
  const [routeSearch, setRouteSearch] = useState('');
  const [severityFilter, setSeverityFilter] = useState<'all' | FindingSeverity>('all');
  const [statusFilter, setStatusFilter] = useState<'active' | 'resolved' | 'all'>('active');
  const [sortKey, setSortKey] = useState<SortKey>('severity');
  const [sortAsc, setSortAsc] = useState(true);

  const moduleFindings = useMemo(
    () => findings.filter((f) => config.categories.includes(f.category)),
    [findings, config.categories],
  );

  const activeCount = moduleFindings.filter(
    (f) => f.verificationStatus !== 'resolved' && f.verificationStatus !== 'dismissed',
  ).length;
  const resolvedCount = moduleFindings.length - activeCount;
  const criticalCount = moduleFindings.filter(
    (f) => f.severity === 'critical' && f.verificationStatus !== 'resolved' && f.verificationStatus !== 'dismissed',
  ).length;
  const highCount = moduleFindings.filter(
    (f) => f.severity === 'high' && f.verificationStatus !== 'resolved' && f.verificationStatus !== 'dismissed',
  ).length;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = moduleFindings.filter((f) => {
      if (severityFilter !== 'all' && f.severity !== severityFilter) return false;
      if (statusFilter === 'active' && (f.verificationStatus === 'resolved' || f.verificationStatus === 'dismissed')) {
        return false;
      }
      if (statusFilter === 'resolved' && f.verificationStatus !== 'resolved' && f.verificationStatus !== 'dismissed') {
        return false;
      }
      if (
        q &&
        !f.title.toLowerCase().includes(q) &&
        !f.code.toLowerCase().includes(q) &&
        !(f.file || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    return list.sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'severity') cmp = SEV_RANK[a.severity] - SEV_RANK[b.severity];
      else if (sortKey === 'code') cmp = a.code.localeCompare(b.code);
      else if (sortKey === 'title') cmp = a.title.localeCompare(b.title);
      else cmp = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      return sortAsc ? cmp : -cmp;
    });
  }, [moduleFindings, search, severityFilter, statusFilter, sortKey, sortAsc]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc((v) => !v);
    else {
      setSortKey(key);
      setSortAsc(true);
    }
  };

  const discovery = selectedProject?.discovery || null;
  const moduleChartData = useMemo(
    () =>
      discovery?.modules.slice(0, 8).map((m) => ({
        name: m.name.length > 18 ? `${m.name.slice(0, 16)}…` : m.name,
        lines: m.lines,
        files: m.fileCount,
      })) || [],
    [discovery],
  );

  const filteredRoutes = useMemo(() => {
    if (!discovery) return [];
    const q = routeSearch.trim().toLowerCase();
    if (!q) return discovery.apiRoutesDetected;
    return discovery.apiRoutesDetected.filter(
      (r) =>
        r.path.toLowerCase().includes(q) ||
        r.method.toLowerCase().includes(q) ||
        r.file.toLowerCase().includes(q),
    );
  }, [discovery, routeSearch]);

  const methodColor = (method: string) => {
    const m = method.toUpperCase();
    if (m === 'GET') return 'text-emerald-600 dark:text-emerald-400';
    if (m === 'POST') return 'text-blue-600 dark:text-blue-400';
    if (m === 'PUT' || m === 'PATCH') return 'text-amber-600 dark:text-amber-400';
    if (m === 'DELETE') return 'text-red-600 dark:text-red-400';
    return 'text-slate-600 dark:text-slate-400';
  };

  return (
    <div>
      <PageHeader
        title={config.title}
        description={config.description}
        actions={
          <Button variant="secondary" size="sm" onClick={() => onNavigate('projects')}>
            Manage Projects
          </Button>
        }
      />

      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <MetricTile label="Active Findings" value={activeCount} meta="Scoped to this module" />
          <MetricTile
            label="Critical"
            value={criticalCount}
            tone={criticalCount > 0 ? 'critical' : 'default'}
            meta="Immediate attention"
          />
          <MetricTile
            label="High Severity"
            value={highCount}
            tone={highCount > 0 ? 'high' : 'default'}
            meta="Prioritize remediation"
          />
          <MetricTile
            label="Resolved / Dismissed"
            value={resolvedCount}
            tone={resolvedCount > 0 ? 'success' : 'default'}
            meta="Closed from active list"
          />
        </div>

        {/* Domain-specific real discovery panels */}
        {view === 'api-intelligence' && discovery && (
          <Panel
            title="Detected API Routes"
            subtitle={`${filteredRoutes.length} of ${discovery.apiRoutesDetected.length} route pattern(s)`}
            noPadding
            action={
              discovery.apiRoutesDetected.length > 0 ? (
                <div className="relative w-52">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={routeSearch}
                    onChange={(e) => setRouteSearch(e.target.value)}
                    placeholder="Filter routes…"
                    className={`${INPUT_CLASS} pl-8 py-1.5 text-xs`}
                  />
                </div>
              ) : undefined
            }
          >
            {filteredRoutes.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 px-5 py-6">
                No Express, Fastify, Flask, or FastAPI route definitions matched.
              </p>
            ) : (
              <div className="max-h-72 overflow-auto">
                <table className="w-full text-xs text-left">
                  <thead className="sticky top-0 so-surface-well border-b so-border text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="py-2.5 pl-5 pr-3 font-medium">Method</th>
                      <th className="py-2.5 px-3 font-medium">Path</th>
                      <th className="py-2.5 pl-3 pr-5 font-medium text-right">Location</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y so-border">
                    {filteredRoutes.map((r, i) => (
                      <tr key={`${r.method}-${r.path}-${i}`} className="hover:bg-slate-50 dark:hover:bg-[#111c30]">
                        <td className={`py-2.5 pl-5 pr-3 font-mono font-semibold ${methodColor(r.method)}`}>
                          {r.method}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-900 dark:text-slate-100">{r.path}</td>
                        <td className="py-2.5 pl-3 pr-5 font-mono text-slate-500 dark:text-slate-400 text-right">
                          {r.file}:{r.line}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        )}

        {view === 'database-intelligence' && discovery && (
          <Panel
            title="Detected Schema & Data Artifacts"
            subtitle={`${discovery.databaseArtifacts.length} artifact(s) discovered`}
            noPadding
          >
            {discovery.databaseArtifacts.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 px-5 py-6">
                No SQL migrations, Prisma schemas, ORM table files, or Firestore rules detected.
              </p>
            ) : (
              <ul className="divide-y so-border text-sm">
                {discovery.databaseArtifacts.map((d, i) => (
                  <li key={`${d.file}-${i}`} className="px-5 py-3.5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 dark:text-white">{d.kind}</p>
                      <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5 truncate">{d.file}</p>
                    </div>
                    <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0">{d.detail}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        )}

        {(view === 'architecture' || view === 'code-intelligence') && discovery && discovery.modules.length > 0 && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <Panel
              className="lg:col-span-7"
              title="Module Size Distribution"
              subtitle={`Top modules by lines of code across ${discovery.totalFilesScanned} scanned file(s)`}
            >
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={moduleChartData}
                    layout="vertical"
                    margin={{ top: 4, right: 16, left: 24, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#64748b" strokeOpacity={0.18} horizontal={false} />
                    <XAxis type="number" tick={{ fontSize: 11, fill: 'var(--so-chart-axis)' }} axisLine={false} tickLine={false} />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={110}
                      tick={{ fontSize: 11, fill: 'var(--so-chart-axis)' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(59, 130, 246, 0.08)' }}
                      contentStyle={CHART_TOOLTIP_STYLE}
                    />
                    <Bar dataKey="lines" name="Lines of Code" fill="#3b82f6" radius={[0, 4, 4, 0]} maxBarSize={20} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Panel>

            <Panel
              className="lg:col-span-5"
              title="Top-Level Modules"
              subtitle={`${discovery.modules.length} module(s) discovered`}
              noPadding
            >
              <div className="max-h-72 overflow-y-auto divide-y so-border">
                {discovery.modules.slice(0, 12).map((m) => (
                  <div key={m.path} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
                    <span className="font-mono font-medium text-slate-900 dark:text-white truncate">{m.name}</span>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                      {m.fileCount}f · {m.lines.toLocaleString()} LOC
                    </span>
                  </div>
                ))}
              </div>
            </Panel>
          </div>
        )}

        {view === 'testing-center' && discovery && (
          <Panel title="Test Evidence Inventory" subtitle="Observed test directories and configured runners">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 text-sm">
              <div>
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">Test Directories</p>
                <p className="text-slate-800 dark:text-slate-200 font-mono text-xs leading-relaxed">
                  {discovery.testDirectories.length > 0 ? discovery.testDirectories.join(', ') : 'None detected'}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">Test Frameworks & Scripts</p>
                <p className="text-slate-800 dark:text-slate-200 text-xs leading-relaxed">
                  {discovery.testFrameworks.length > 0
                    ? discovery.testFrameworks.map((t) => t.name).join(' · ')
                    : 'None detected'}
                </p>
              </div>
            </div>
          </Panel>
        )}

        {view === 'devops' && discovery && (
          <Panel title="Deployment & Pipeline Inventory" subtitle="Observed container, CI/CD, and configuration files">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 text-xs">
              <div>
                <p className="font-semibold text-slate-500 dark:text-slate-400 mb-2">CI/CD Workflows</p>
                <p className="font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                  {discovery.ciFiles.length > 0 ? discovery.ciFiles.join('\n') : 'None detected'}
                </p>
              </div>
              <div>
                <p className="font-semibold text-slate-500 dark:text-slate-400 mb-2">Container Configs</p>
                <p className="font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                  {discovery.containerFiles.length > 0 ? discovery.containerFiles.join('\n') : 'None detected'}
                </p>
              </div>
              <div>
                <p className="font-semibold text-slate-500 dark:text-slate-400 mb-2">Manifests & Lockfiles</p>
                <p className="font-mono text-slate-800 dark:text-slate-200 leading-relaxed">
                  {discovery.manifests.length > 0 ? discovery.manifests.join(', ') : 'None detected'}
                </p>
              </div>
            </div>
          </Panel>
        )}

        {view === 'accessibility' && selectedProject?.latestLiveCheck && (
          <Panel
            title="Live Accessibility & SEO Snapshot"
            subtitle={`Measured on ${selectedProject.latestLiveCheck.finalUrl}`}
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
              <div className="space-y-1.5">
                <p className="font-semibold text-slate-500 dark:text-slate-400 mb-2">axe-core & HTML Checks</p>
                <p>
                  <strong className="text-slate-900 dark:text-white">axe-core Violations:</strong>{' '}
                  {selectedProject.latestLiveCheck.browserInspection?.axeViolations?.length ?? 'Not run'}
                </p>
                <p>
                  <strong className="text-slate-900 dark:text-white">axe-core Passes:</strong>{' '}
                  {selectedProject.latestLiveCheck.browserInspection?.axePassesCount ?? 'Not run'}
                </p>
                {selectedProject.latestLiveCheck.accessibility && (
                  <>
                    <p>
                      <strong className="text-slate-900 dark:text-white">Images Missing Alt:</strong>{' '}
                      {selectedProject.latestLiveCheck.accessibility.imagesMissingAlt} / {selectedProject.latestLiveCheck.accessibility.imagesTotal}
                    </p>
                    <p>
                      <strong className="text-slate-900 dark:text-white">Inputs Missing Labels:</strong>{' '}
                      {selectedProject.latestLiveCheck.accessibility.inputsMissingLabel} / {selectedProject.latestLiveCheck.accessibility.inputsTotal}
                    </p>
                    <p>
                      <strong className="text-slate-900 dark:text-white">Document lang:</strong>{' '}
                      {selectedProject.latestLiveCheck.accessibility.htmlLang || 'Missing'}
                    </p>
                  </>
                )}
              </div>
              {selectedProject.latestLiveCheck.seo && (
                <div className="space-y-1.5">
                  <p className="font-semibold text-slate-500 dark:text-slate-400 mb-2">SEO Metadata</p>
                  <p><strong className="text-slate-900 dark:text-white">Title:</strong> {selectedProject.latestLiveCheck.seo.title || 'Missing'}</p>
                  <p><strong className="text-slate-900 dark:text-white">Description:</strong> {selectedProject.latestLiveCheck.seo.metaDescription || 'Missing'}</p>
                  <p><strong className="text-slate-900 dark:text-white">Canonical:</strong> {selectedProject.latestLiveCheck.seo.canonical || 'Missing'}</p>
                  <p><strong className="text-slate-900 dark:text-white">robots.txt:</strong> {selectedProject.latestLiveCheck.seo.hasRobotsTxt ? 'Present' : 'Missing'}</p>
                  <p><strong className="text-slate-900 dark:text-white">sitemap.xml:</strong> {selectedProject.latestLiveCheck.seo.hasSitemapXml ? 'Present' : 'Missing'}</p>
                </div>
              )}
            </div>
          </Panel>
        )}

        {/* Findings Table */}
        <Panel
          title="Recorded Findings"
          subtitle={`${filtered.length} matching finding(s) · Click any row to inspect redacted evidence and remediation`}
          noPadding
          action={
            <SegmentedTabs
              ariaLabel="Filter finding status"
              value={statusFilter}
              onChange={setStatusFilter}
              items={[
                { value: 'active', label: 'Active', count: activeCount },
                { value: 'resolved', label: 'Resolved', count: resolvedCount },
                { value: 'all', label: 'All', count: moduleFindings.length },
              ]}
            />
          }
        >
          <div className="px-5 py-3.5 border-b so-border flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter by ID, title, or file path…"
                className={`${INPUT_CLASS} pl-9`}
              />
            </div>
            <select
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value as 'all' | FindingSeverity)}
              aria-label="Filter by severity"
              className={`${INPUT_CLASS} w-auto`}
            >
              <option value="all">All severities</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
              <option value="info">Info</option>
            </select>
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              title={config.emptyNote}
              description={config.unassessedHint}
              action={
                !selectedProject?.discovery ? (
                  <Button size="sm" onClick={() => onNavigate('projects')}>
                    Analyze Source Project
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b so-border text-[11px] font-medium text-slate-500 dark:text-slate-400 so-surface-well">
                    <th className="py-2.5 pl-5 pr-3">
                      <button type="button" onClick={() => toggleSort('code')} className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer">
                        ID <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-3">
                      <button type="button" onClick={() => toggleSort('title')} className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer">
                        Finding <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-3">
                      <button type="button" onClick={() => toggleSort('severity')} className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer">
                        Severity <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Location</th>
                    <th className="py-2.5 pl-3 pr-5 text-right">
                      <button type="button" onClick={() => toggleSort('createdAt')} className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer">
                        Detected <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y so-border">
                  {filtered.map((f) => (
                    <tr
                      key={f.id}
                      onClick={() => onSelectFinding(f)}
                      className="hover:bg-slate-50 dark:hover:bg-[#111c30] transition-colors cursor-pointer"
                    >
                      <td className="py-3 pl-5 pr-3 font-mono text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {f.code}
                      </td>
                      <td className="py-3 px-3 font-medium text-slate-900 dark:text-white max-w-sm">
                        {f.title}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <SeverityText severity={f.severity} />
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <Badge
                          tone={
                            f.verificationStatus === 'verified' || f.verificationStatus === 'resolved'
                              ? 'success'
                              : f.verificationStatus === 'needs_review'
                                ? 'warning'
                                : f.verificationStatus === 'dismissed'
                                  ? 'neutral'
                                  : 'cyan'
                          }
                          className="capitalize"
                        >
                          {f.verificationStatus.replace('_', ' ')}
                        </Badge>
                      </td>
                      <td className="py-3 px-3 font-mono text-xs text-slate-500 dark:text-slate-400 max-w-[220px] truncate">
                        {f.file || 'project-wide'}{f.line ? `:${f.line}` : ''}
                      </td>
                      <td className="py-3 pl-3 pr-5 text-xs text-slate-500 dark:text-slate-400 text-right whitespace-nowrap">
                        {formatRelativeDate(f.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
