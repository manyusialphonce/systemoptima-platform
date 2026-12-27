import React, { useEffect, useState } from 'react';
import { FileText, Download, Printer, Trash2 } from 'lucide-react';
import type { Project, ReportDocument, VisualArtifact } from '../../shared/types';
import { apiRequest } from '../../lib/api';
import { formatDateTime, scoreColorClass } from '../../lib/format';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  INPUT_CLASS,
  PageHeader,
  Panel,
} from '../ui/Primitives';

export function ReportsView({
  workspaceId,
  projects,
  selectedProject,
  reports,
  canEdit,
  canAdmin,
  onSelectProject,
  onRefresh,
  onNotify,
}: {
  workspaceId: string;
  projects: Project[];
  selectedProject: Project | null;
  reports: ReportDocument[];
  canEdit: boolean;
  canAdmin: boolean;
  onSelectProject: (id: string) => void;
  onRefresh: () => Promise<void>;
  onNotify: (tone: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [reportType, setReportType] = useState<'technical' | 'executive'>('technical');
  const [busy, setBusy] = useState(false);
  const [activeReport, setActiveReport] = useState<ReportDocument | null>(reports[0] || null);
  const [deleteTarget, setDeleteTarget] = useState<ReportDocument | null>(null);
  const [visualArtifacts, setVisualArtifacts] = useState<VisualArtifact[]>([]);

  const displayed = activeReport || reports[0] || null;

  useEffect(() => {
    if (!displayed || !workspaceId) {
      setVisualArtifacts([]);
      return;
    }
    apiRequest<{ artifacts: VisualArtifact[] }>(
      `/api/workspaces/${workspaceId}/visual-artifacts?projectId=${encodeURIComponent(displayed.projectId)}`,
    )
      .then((res) =>
        setVisualArtifacts(
          res.artifacts.filter(
            (a) =>
              (a.kind === 'screenshot_desktop' ||
                a.kind === 'screenshot_tablet' ||
                a.kind === 'screenshot_mobile') &&
              Boolean(a.dataBase64),
          ),
        ),
      )
      .catch(() => setVisualArtifacts([]));
  }, [workspaceId, displayed?.projectId, displayed?.id]);

  const handleGenerate = async () => {
    const targetProject = selectedProject || projects[0];
    if (!targetProject) {
      onNotify('error', 'Create a project before generating a report.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiRequest<{ report: ReportDocument }>(
        `/api/workspaces/${workspaceId}/reports`,
        {
          method: 'POST',
          body: JSON.stringify({ projectId: targetProject.id, type: reportType }),
        },
      );
      setActiveReport(res.report);
      await onRefresh();
      onNotify('success', `Generated ${res.report.type} report for "${targetProject.name}".`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Report generation failed.');
    } finally {
      setBusy(false);
    }
  };

  const downloadBlob = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiRequest(`/api/workspaces/${workspaceId}/reports/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      if (activeReport?.id === deleteTarget.id) setActiveReport(null);
      setDeleteTarget(null);
      await onRefresh();
      onNotify('success', 'Report deleted.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  return (
    <div>
      <PageHeader
        title="Reports"
        description="Generate transparent technical and executive assessment reports with Markdown, JSON, and printable PDF export."
        actions={
          canEdit && projects.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2 no-print">
              <select
                value={selectedProject?.id || projects[0]?.id || ''}
                onChange={(e) => onSelectProject(e.target.value)}
                aria-label="Select project for report"
                className={`${INPUT_CLASS} w-auto`}
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
              <select
                value={reportType}
                onChange={(e) => setReportType(e.target.value as 'technical' | 'executive')}
                aria-label="Select report format"
                className={`${INPUT_CLASS} w-auto`}
              >
                <option value="technical">Technical Report</option>
                <option value="executive">Executive Summary</option>
              </select>
              <Button size="sm" disabled={busy} onClick={handleGenerate}>
                <FileText className="w-3.5 h-3.5" />
                {busy ? 'Generating…' : 'Generate'}
              </Button>
            </div>
          ) : undefined
        }
      />

      {reports.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<FileText className="w-9 h-9" />}
            title="No reports generated yet"
            description="Generate an evidence-backed technical or executive report from any project's real discovery, scorecard, and finding records."
          />
        </Panel>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <Panel
            className="lg:col-span-4 no-print"
            title="Saved Reports"
            subtitle={`${reports.length} document(s)`}
            noPadding
          >
            <div className="divide-y so-border max-h-[640px] overflow-y-auto">
              {reports.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setActiveReport(r)}
                  className={`w-full px-5 py-3.5 text-left transition-colors cursor-pointer ${
                    displayed?.id === r.id
                      ? 'bg-blue-50/70 dark:bg-[#13223d]'
                      : 'hover:bg-slate-50 dark:hover:bg-[#111c30]'
                  }`}
                >
                  <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                    {r.projectName} · <span className="capitalize">{r.type}</span>
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                    {r.overallScore != null ? `${r.overallScore}/100` : 'Unassessed'} · {formatDateTime(r.generatedAt)}
                  </p>
                </button>
              ))}
            </div>
          </Panel>

          {displayed && (
            <Panel
              className="lg:col-span-8 print-break-inside-avoid"
              title={displayed.title}
              subtitle={`Generated ${formatDateTime(displayed.generatedAt)} by ${displayed.generatedBy} · Methodology v${displayed.methodologyVersion}`}
              action={
                <div className="flex flex-wrap items-center gap-1.5 no-print">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      downloadBlob(
                        displayed.markdown,
                        `${displayed.projectName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${displayed.type}.md`,
                        'text/markdown',
                      )
                    }
                  >
                    <Download className="w-3.5 h-3.5" />
                    Markdown
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      downloadBlob(
                        JSON.stringify(displayed, null, 2),
                        `${displayed.projectName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${displayed.type}.json`,
                        'application/json',
                      )
                    }
                  >
                    JSON
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => window.print()}>
                    <Printer className="w-3.5 h-3.5" />
                    Print / PDF
                  </Button>
                  {canAdmin && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setDeleteTarget(displayed)}
                      className="text-red-600 dark:text-red-400"
                      aria-label={`Delete report ${displayed.title}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>
              }
            >
              {/* Audit memo summary header */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-4 mb-6 rounded-lg so-surface-well border so-border text-sm">
                <div>
                  <span className="text-xs text-slate-500 dark:text-slate-400 block">Overall Score</span>
                  <span className={`text-xl font-mono font-semibold tabular-nums ${scoreColorClass(displayed.overallScore)}`}>
                    {displayed.overallScore != null ? `${displayed.overallScore}/100` : 'Unassessed'}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-slate-500 dark:text-slate-400 block">Evidence Coverage</span>
                  <span className="text-xl font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                    {displayed.evidenceCoveragePct}%
                  </span>
                </div>
                <div>
                  <span className="text-xs text-slate-500 dark:text-slate-400 block">Critical Blockers</span>
                  <span
                    className={`text-xl font-mono font-semibold tabular-nums ${
                      displayed.criticalBlockers > 0
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {displayed.criticalBlockers}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-slate-500 dark:text-slate-400 block">Format</span>
                  <span className="text-base font-semibold capitalize text-slate-900 dark:text-white mt-0.5 block">
                    {displayed.type}
                  </span>
                </div>
              </div>

              {visualArtifacts.length > 0 && (
                <div className="mb-6 print-break-inside-avoid">
                  <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-3">
                    Captured Visual Evidence ({visualArtifacts.length} Screenshot{visualArtifacts.length === 1 ? '' : 's'})
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {visualArtifacts.slice(0, 6).map((art) => (
                      <figure key={art.id} className="rounded-lg border so-border overflow-hidden so-surface-well">
                        <img
                          src={`data:${art.mimeType || 'image/png'};base64,${art.dataBase64}`}
                          alt={art.title}
                          className="w-full h-36 object-cover object-top bg-white"
                        />
                        <figcaption className="px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300 border-t so-border">
                          <span className="font-semibold text-slate-900 dark:text-white block truncate">{art.title}</span>
                          <span className="font-mono text-slate-500">
                            {art.width && art.height ? `${art.width}×${art.height}` : art.viewport} · {art.sourceEngine}
                          </span>
                        </figcaption>
                      </figure>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-6">
                {displayed.sections.map((sec, idx) => (
                  <div key={idx} className="print-break-inside-avoid pb-5 border-b so-border last:border-b-0 last:pb-0">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-1.5">
                      {sec.heading}
                    </h3>
                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      {sec.body}
                    </p>
                    {sec.bullets && sec.bullets.length > 0 && (
                      <ul className="mt-2.5 space-y-1.5 text-xs text-slate-700 dark:text-slate-300 list-disc pl-5">
                        {sec.bullets.map((b, bi) => (
                          <li key={bi} className="leading-relaxed">
                            {b}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            </Panel>
          )}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Report"
        message={`Delete "${deleteTarget?.title || ''}"? This cannot be undone.`}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
}
