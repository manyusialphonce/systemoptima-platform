import React, { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  Globe,
  Maximize2,
  X,
  AlertTriangle,
  WifiOff,
  GitFork,
  Download,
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
  AppView,
  ArchitectureArtifact,
  Project,
  VisualArtifact,
} from '../../shared/types';
import { apiRequest } from '../../lib/api';
import { formatBytes, formatDateTime } from '../../lib/format';
import {
  Badge,
  Button,
  CHART_TOOLTIP_STYLE,
  EmptyState,
  MetricTile,
  NoticeBanner,
  PageHeader,
  Panel,
  SegmentedTabs,
} from '../ui/Primitives';

const TIMING_COLORS = ['#2563eb', '#0284c7', '#0891b2', '#4f46e5', '#10b981'];

export function ArchitectureGraphSvg({ artifact }: { artifact: ArchitectureArtifact }) {
  const nodes = artifact.nodes.slice(0, 18);
  const nodeIndex = new Map(nodes.map((n, i) => [n.id, i]));
  const width = 760;
  const height = 340;
  const cx = width / 2;
  const cy = height / 2;
  const rx = 270;
  const ry = 122;

  const coords = nodes.map((n, i) => {
    const angle = (i / Math.max(1, nodes.length)) * Math.PI * 2 - Math.PI / 2;
    return {
      node: n,
      x: cx + Math.cos(angle) * rx,
      y: cy + Math.sin(angle) * ry,
    };
  });

  const cycleSet = new Set(artifact.circularDependencies.flat());

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full min-w-[540px] h-[340px] rounded-lg border so-border bg-slate-50/70 dark:bg-[#070d19]"
        role="img"
        aria-label="AST module dependency graph"
      >
        <defs>
          <marker id="so-arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="#64748b" fillOpacity="0.65" />
          </marker>
          <marker id="so-arrow-cycle" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="#ef4444" fillOpacity="0.9" />
          </marker>
        </defs>

        {artifact.edges.map((e, idx) => {
          const fromIdx = nodeIndex.get(e.from);
          const toIdx = nodeIndex.get(e.to);
          if (fromIdx === undefined || toIdx === undefined || fromIdx === toIdx) return null;
          const a = coords[fromIdx];
          const b = coords[toIdx];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy) || 1;
          const pad = 26;
          const x1 = a.x + (dx / dist) * pad;
          const y1 = a.y + (dy / dist) * pad;
          const x2 = b.x - (dx / dist) * pad;
          const y2 = b.y - (dy / dist) * pad;
          const isCycle = cycleSet.has(e.from) && cycleSet.has(e.to);
          return (
            <line
              key={`${e.from}-${e.to}-${idx}`}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={isCycle ? '#ef4444' : '#64748b'}
              strokeOpacity={isCycle ? 0.85 : 0.45}
              strokeWidth={Math.min(3.5, 1 + e.weight * 0.4)}
              markerEnd={isCycle ? 'url(#so-arrow-cycle)' : 'url(#so-arrow)'}
            />
          );
        })}

        {coords.map(({ node, x, y }) => {
          const inCycle = cycleSet.has(node.id);
          const label = node.label.length > 16 ? `${node.label.slice(0, 14)}…` : node.label;
          return (
            <g key={node.id} transform={`translate(${x}, ${y})`}>
              <rect
                x={-58}
                y={-18}
                width={116}
                height={36}
                rx={8}
                className={
                  inCycle
                    ? 'fill-red-50 stroke-red-500 dark:fill-red-950/60 dark:stroke-red-500'
                    : 'fill-white stroke-slate-300 dark:fill-[#111c30] dark:stroke-[#2b4266]'
                }
                strokeWidth={inCycle ? 1.8 : 1.2}
              />
              <text
                textAnchor="middle"
                y={-2}
                className="fill-slate-900 dark:fill-slate-100 text-[10px] font-mono font-semibold"
              >
                {label}
              </text>
              <text
                textAnchor="middle"
                y={11}
                className="fill-slate-500 dark:fill-slate-400 text-[9px] font-mono"
              >
                {node.fileCount}f · {node.lines}L
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function ScreenshotGallery({
  artifacts,
  onSelect,
}: {
  artifacts: VisualArtifact[];
  onSelect: (a: VisualArtifact) => void;
}) {
  if (artifacts.length === 0) return null;
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
      {artifacts.map((art) => {
        const src = art.dataBase64 ? `data:${art.mimeType || 'image/png'};base64,${art.dataBase64}` : '';
        return (
          <div
            key={art.id}
            className="group rounded-xl border so-border so-surface overflow-hidden flex flex-col"
          >
            <button
              type="button"
              onClick={() => onSelect(art)}
              className="relative block w-full bg-slate-100 dark:bg-[#070d19] aspect-[16/10] overflow-hidden cursor-zoom-in text-left"
            >
              {src ? (
                <img
                  src={src}
                  alt={art.title}
                  className="w-full h-full object-cover object-top transition-transform duration-200 group-hover:scale-[1.015]"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-xs text-slate-400">
                  No image bytes persisted
                </div>
              )}
              <span className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-950/75 text-white text-[11px] font-medium opacity-90 group-hover:opacity-100">
                <Maximize2 className="w-3 h-3" />
                Inspect
              </span>
            </button>
            <div className="p-4 flex-1 flex flex-col justify-between gap-3">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-white leading-snug">
                    {art.title}
                  </h4>
                  <Badge tone="cyan" className="shrink-0">
                    {art.evidenceBasis}
                  </Badge>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                  {art.caption}
                </p>
              </div>
              <div className="flex items-center justify-between gap-2 pt-2.5 border-t so-border text-[11px] font-mono text-slate-500 dark:text-slate-400">
                <span>
                  {art.width && art.height ? `${art.width}×${art.height}` : art.viewport || '—'}
                </span>
                <span className="truncate">{art.sourceEngine}</span>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function ScreenshotLightbox({
  artifact,
  onClose,
}: {
  artifact: VisualArtifact | null;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!artifact) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [artifact, onClose]);

  if (!artifact || !artifact.dataBase64) return null;
  const src = `data:${artifact.mimeType || 'image/png'};base64,${artifact.dataBase64}`;
  const downloadName = `${artifact.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-xs p-4 sm:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={artifact.title}
        className="w-full max-w-6xl max-h-[92vh] rounded-xl border so-border so-surface shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b so-border flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
              {artifact.title}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {artifact.width && artifact.height ? `${artifact.width}×${artifact.height} px · ` : ''}
              {artifact.sourceEngine} · {formatDateTime(artifact.createdAt)}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <a
              href={src}
              download={downloadName}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border so-border text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#132038]"
            >
              <Download className="w-3.5 h-3.5" />
              PNG
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close screenshot viewer"
              className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-[#132038] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-auto bg-slate-900/60 p-4 flex items-start justify-center">
          <img
            src={src}
            alt={artifact.title}
            className="max-w-full h-auto rounded-lg border border-slate-700/60 shadow-lg bg-white"
          />
        </div>
        <div className="px-5 py-2.5 border-t so-border so-surface-well text-xs text-slate-600 dark:text-slate-300 shrink-0">
          {artifact.caption}
        </div>
      </div>
    </div>
  );
}

export function VisualEvidenceView({
  workspaceId,
  selectedProject,
  onNavigate,
  onNotify,
}: {
  workspaceId: string;
  selectedProject: Project | null;
  onNavigate: (v: AppView) => void;
  onNotify: (tone: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [artifacts, setArtifacts] = useState<VisualArtifact[]>([]);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<'screenshots' | 'charts' | 'diagnostics' | 'architecture'>('screenshots');
  const [lightbox, setLightbox] = useState<VisualArtifact | null>(null);

  useEffect(() => {
    if (!workspaceId || !selectedProject) {
      setArtifacts([]);
      return;
    }
    setLoading(true);
    apiRequest<{ artifacts: VisualArtifact[] }>(
      `/api/workspaces/${workspaceId}/visual-artifacts?projectId=${encodeURIComponent(selectedProject.id)}`,
    )
      .then((res) => setArtifacts(res.artifacts))
      .catch((err) => {
        onNotify('error', err instanceof Error ? err.message : 'Failed to load visual artifacts.');
      })
      .finally(() => setLoading(false));
  }, [workspaceId, selectedProject?.id, onNotify]);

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

  const liveCheck = selectedProject?.latestLiveCheck || null;
  const browser = liveCheck?.browserInspection || null;
  const arch = selectedProject?.latestArchitecture || null;

  const timingData = useMemo(() => {
    if (!liveCheck?.timings) return [];
    const t = liveCheck.timings;
    return [
      { stage: 'DNS', ms: t.dnsMs ?? 0 },
      { stage: 'TCP', ms: t.tcpMs ?? 0 },
      { stage: 'TLS', ms: t.tlsMs ?? 0 },
      { stage: 'TTFB', ms: t.ttfbMs ?? 0 },
      { stage: 'Transfer', ms: t.transferMs ?? 0 },
    ];
  }, [liveCheck]);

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
        title="Visual Evidence"
        description="Real headless Chromium screenshots, measured request waterfalls, resource payloads, runtime errors, and AST architecture graphs."
        actions={
          <Button size="sm" onClick={() => onNavigate('live-testing')}>
            <Globe className="w-3.5 h-3.5" />
            Run Live Assessment
          </Button>
        }
      />

      {!selectedProject ? (
        <Panel>
          <EmptyState
            icon={<Camera className="w-9 h-9" />}
            title="Select a project to inspect visual evidence"
            description="Create or select a project and run a live URL or source code assessment."
            action={<Button size="sm" onClick={() => onNavigate('projects')}>Open Projects</Button>}
          />
        </Panel>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricTile
              label="Screenshots"
              value={screenshots.length}
              meta="Desktop · Tablet · Mobile"
              tone={screenshots.length > 0 ? 'success' : 'default'}
            />
            <MetricTile
              label="Browser Engine"
              value={browser?.available ? 'Chromium' : 'Not run'}
              meta={browser?.engine || browser?.reason || 'Run live assessment'}
            />
            <MetricTile
              label="Console / Failed Req"
              value={browser ? `${browser.consoleErrors.length} / ${browser.failedRequests.length}` : '—'}
              meta="Runtime browser telemetry"
              tone={
                browser && (browser.consoleErrors.length > 0 || browser.failedRequests.length > 0)
                  ? 'high'
                  : 'default'
              }
            />
            <MetricTile
              label="Total Page Weight"
              value={browser?.transferBytes ? formatBytes(browser.transferBytes.total) : '—'}
              meta="Measured transfer bytes"
            />
          </div>

          <SegmentedTabs
            ariaLabel="Visual evidence category"
            value={tab}
            onChange={setTab}
            items={[
              { value: 'screenshots', label: 'Screenshots', count: screenshots.length },
              { value: 'charts', label: 'Waterfalls & Assets' },
              {
                value: 'diagnostics',
                label: 'Console & Network',
                count: browser ? browser.consoleErrors.length + browser.failedRequests.length : undefined,
              },
              { value: 'architecture', label: 'Architecture Graph', count: arch?.nodeCount },
            ]}
          />

          {tab === 'screenshots' && (
            <div className="space-y-5">
              {browser && !browser.available && (
                <NoticeBanner
                  tone="warning"
                  title="Headless browser inspection unavailable on last run"
                  message={browser.reason || 'Chromium executable could not be launched.'}
                />
              )}
              {loading ? (
                <Panel>
                  <p className="text-sm text-slate-500 dark:text-slate-400">Loading persisted visual artifacts…</p>
                </Panel>
              ) : screenshots.length === 0 ? (
                <Panel>
                  <EmptyState
                    icon={<Camera className="w-9 h-9" />}
                    title="No screenshots captured yet"
                    description="Run a Live Website Assessment with Headless Browser Inspection enabled to capture real Desktop (1440×900), Tablet (768×1024), Mobile (390×844), and full-page PNG screenshots."
                    action={
                      <Button size="sm" onClick={() => onNavigate('live-testing')}>
                        <Globe className="w-3.5 h-3.5" />
                        Open Live Assessment
                      </Button>
                    }
                  />
                </Panel>
              ) : (
                <ScreenshotGallery artifacts={screenshots} onSelect={setLightbox} />
              )}
            </div>
          )}

          {tab === 'charts' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Panel
                title="Network Timing Waterfall"
                subtitle={liveCheck ? `Total ${liveCheck.totalLatencyMs} ms · ${liveCheck.finalUrl}` : 'No live timing snapshot'}
              >
                {timingData.length === 0 ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400 py-8 text-center">
                    Run a live URL assessment to measure DNS, TCP, TLS, TTFB, and transfer phases.
                  </p>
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

              <Panel
                title="Measured Transfer Payload (KB)"
                subtitle={browser?.transferBytes ? `Total ${formatBytes(browser.transferBytes.total)} from PerformanceResourceTiming` : 'Run browser inspection for asset payload sizes'}
              >
                {transferData.length === 0 ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400 py-8 text-center">
                    Browser transfer telemetry has not been collected yet for this project.
                  </p>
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
          )}

          {tab === 'diagnostics' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Panel
                title="Browser Console & Page Errors"
                subtitle={browser ? `${browser.consoleErrors.length} captured` : 'Not collected'}
                noPadding
              >
                {!browser || browser.consoleErrors.length === 0 ? (
                  <div className="px-5 py-8 text-sm text-slate-500 dark:text-slate-400 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 opacity-60" />
                    <span>{browser ? 'No console or uncaught page errors recorded.' : 'Run a live browser assessment to capture console errors.'}</span>
                  </div>
                ) : (
                  <ul className="divide-y so-border text-xs max-h-96 overflow-y-auto">
                    {browser.consoleErrors.map((err, i) => (
                      <li key={i} className="px-5 py-3 space-y-1">
                        <span className="font-mono font-semibold text-red-600 dark:text-red-400 uppercase">{err.level}</span>
                        <p className="font-mono text-slate-800 dark:text-slate-200 break-all">{err.message}</p>
                        {err.source && <p className="text-slate-500 dark:text-slate-400 break-all">{err.source}</p>}
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>

              <Panel
                title="Failed Network Requests"
                subtitle={browser ? `${browser.failedRequests.length} captured` : 'Not collected'}
                noPadding
              >
                {!browser || browser.failedRequests.length === 0 ? (
                  <div className="px-5 py-8 text-sm text-slate-500 dark:text-slate-400 flex items-center gap-2">
                    <WifiOff className="w-4 h-4 opacity-60" />
                    <span>{browser ? 'No failed network requests observed.' : 'Run a live browser assessment to monitor network failures.'}</span>
                  </div>
                ) : (
                  <ul className="divide-y so-border text-xs max-h-96 overflow-y-auto">
                    {browser.failedRequests.map((fr, i) => (
                      <li key={i} className="px-5 py-3 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-mono text-slate-800 dark:text-slate-200 break-all">{fr.url}</p>
                          <p className="text-slate-500 dark:text-slate-400 mt-0.5">{fr.error}</p>
                        </div>
                        <span className="font-mono font-semibold text-red-600 dark:text-red-400 shrink-0">
                          {fr.status ?? 'ERR'}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            </div>
          )}

          {tab === 'architecture' && (
            <Panel
              title="AST Module Dependency Graph"
              subtitle={
                arch
                  ? `${arch.parser} · ${arch.filesParsed} parsed · ${arch.nodeCount} nodes · ${arch.edgeCount} edges · ${arch.circularDependencies.length} cycle(s)`
                  : 'Run a source scan (ZIP / GitHub / GitLab) to generate AST architecture evidence'
              }
            >
              {!arch || arch.nodes.length === 0 ? (
                <EmptyState
                  icon={<GitFork className="w-9 h-9" />}
                  title="No AST architecture graph available"
                  description="Analyze source code via ZIP upload or repository import in Projects to map real module imports, cycles, and coupling."
                  action={<Button size="sm" onClick={() => onNavigate('projects')}>Open Projects</Button>}
                />
              ) : (
                <div className="space-y-4">
                  <ArchitectureGraphSvg artifact={arch} />
                  {arch.circularDependencies.length > 0 && (
                    <NoticeBanner
                      tone="warning"
                      title={`${arch.circularDependencies.length} circular dependency cycle(s) detected`}
                      message={arch.circularDependencies.map((c) => c.join(' → ')).join(' | ')}
                    />
                  )}
                </div>
              )}
            </Panel>
          )}
        </div>
      )}

      <ScreenshotLightbox artifact={lightbox} onClose={() => setLightbox(null)} />
    </div>
  );
}
