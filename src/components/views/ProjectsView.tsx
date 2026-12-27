import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FolderPlus,
  Upload,
  Github,
  Globe,
  Trash2,
  Archive,
  RotateCcw,
  FileCode2,
  Search,
  LayoutList,
  Table2,
  Info,
  Pencil,
} from 'lucide-react';
import type { AppView, Project, ProjectSourceType } from '../../shared/types';
import { apiRequest, uploadZipFile } from '../../lib/api';
import { formatBytes, formatRelativeDate, scoreColorClass } from '../../lib/format';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  INPUT_CLASS,
  LABEL_CLASS,
  Modal,
  NoticeBanner,
  PageHeader,
  Panel,
  ProgressBar,
  SegmentedTabs,
} from '../ui/Primitives';

type DetailTab = 'overview' | 'stack' | 'dependencies' | 'artifacts';

export function ProjectsView({
  workspaceId,
  projects,
  selectedProject,
  canEdit,
  canAdmin,
  showNewModal,
  onSetShowNewModal,
  onSelectProject,
  onRefresh,
  onNavigate,
  onNotify,
}: {
  workspaceId: string;
  projects: Project[];
  selectedProject: Project | null;
  canEdit: boolean;
  canAdmin: boolean;
  showNewModal: boolean;
  onSetShowNewModal: (open: boolean) => void;
  onSelectProject: (projectId: string) => void;
  onRefresh: () => Promise<void>;
  onNavigate: (view: AppView) => void;
  onNotify: (tone: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [sourceType, setSourceType] = useState<ProjectSourceType>('github');
  const [repositoryUrl, setRepositoryUrl] = useState('');
  const [liveUrl, setLiveUrl] = useState('');
  const [branch, setBranch] = useState('main');
  const [busy, setBusy] = useState(false);
  const [githubInput, setGithubInput] = useState('');
  const [githubBranch, setGithubBranch] = useState('main');
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const [viewMode, setViewMode] = useState<'workspace' | 'table'>('workspace');
  const [detailTab, setDetailTab] = useState<DetailTab>('overview');
  const [listQuery, setListQuery] = useState('');
  const [depQuery, setDepQuery] = useState('');

  const [editTarget, setEditTarget] = useState<Project | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editRepo, setEditRepo] = useState('');
  const [editLive, setEditLive] = useState('');
  const [editBranch, setEditBranch] = useState('main');

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setGithubInput(selectedProject?.repositoryUrl || '');
    setGithubBranch(selectedProject?.branch || 'main');
  }, [selectedProject?.id, selectedProject?.repositoryUrl, selectedProject?.branch]);

  const openEditModal = (project: Project) => {
    setEditTarget(project);
    setEditName(project.name);
    setEditDesc(project.description || '');
    setEditRepo(project.repositoryUrl || '');
    setEditLive(project.liveUrl || '');
    setEditBranch(project.branch || 'main');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setActionBusy('edit');
    try {
      await apiRequest(`/api/workspaces/${workspaceId}/projects/${editTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editName,
          description: editDesc,
          repositoryUrl: editRepo.trim() || null,
          liveUrl: editLive.trim() || null,
          branch: editBranch.trim() || 'main',
        }),
      });
      setEditTarget(null);
      await onRefresh();
      onNotify('success', `Updated "${editName}".`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not update project.');
    } finally {
      setActionBusy(null);
    }
  };

  const filteredProjects = useMemo(() => {
    const q = listQuery.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.sourceType.toLowerCase().includes(q),
    );
  }, [projects, listQuery]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest<{ project: Project }>(
        `/api/workspaces/${workspaceId}/projects`,
        {
          method: 'POST',
          body: JSON.stringify({
            name,
            description,
            sourceType,
            repositoryUrl: repositoryUrl || null,
            liveUrl: liveUrl || null,
            branch: branch || 'main',
          }),
        },
      );
      setName('');
      setDescription('');
      setRepositoryUrl('');
      setLiveUrl('');
      onSetShowNewModal(false);
      await onRefresh();
      onSelectProject(res.project.id);
      setDetailTab('overview');
      onNotify('success', `Project "${res.project.name}" created.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not create project.');
    } finally {
      setBusy(false);
    }
  };

  const handleZipUpload = async (file: File) => {
    if (!selectedProject) return;
    if (!file.name.toLowerCase().endsWith('.zip')) {
      onNotify('error', 'Please select a .zip source archive.');
      return;
    }
    setActionBusy('zip');
    try {
      const res = await uploadZipFile<{
        assessment: { findingCount: number };
        discovery: { totalFilesScanned: number };
      }>(workspaceId, selectedProject.id, file);
      await onRefresh();
      setDetailTab('stack');
      onNotify(
        'success',
        `Analyzed ${res.discovery.totalFilesScanned} file(s) from ${file.name} and recorded ${res.assessment.findingCount} finding(s).`,
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'ZIP analysis failed.');
    } finally {
      setActionBusy(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleGithubImport = async () => {
    if (!selectedProject) return;
    const targetUrl = githubInput.trim() || selectedProject.repositoryUrl || '';
    if (!targetUrl) {
      onNotify('error', 'Enter a https://github.com/owner/repo URL.');
      return;
    }
    setActionBusy('github');
    try {
      const res = await apiRequest<{
        assessment: { findingCount: number };
        discovery: { totalFilesScanned: number };
      }>(`/api/workspaces/${workspaceId}/assessments/github`, {
        method: 'POST',
        body: JSON.stringify({
          projectId: selectedProject.id,
          repositoryUrl: targetUrl,
          branch: githubBranch.trim() || selectedProject.branch || 'main',
        }),
      });
      await onRefresh();
      setDetailTab('stack');
      onNotify(
        'success',
        `Imported and analyzed ${res.discovery.totalFilesScanned} file(s) (${res.assessment.findingCount} finding(s)).`,
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'GitHub import failed.');
    } finally {
      setActionBusy(null);
    }
  };

  const handleToggleArchive = async (project: Project) => {
    setActionBusy('archive');
    try {
      await apiRequest(`/api/workspaces/${workspaceId}/projects/${project.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: project.status === 'archived' ? 'active' : 'archived' }),
      });
      await onRefresh();
      onNotify(
        'success',
        project.status === 'archived' ? `Restored "${project.name}".` : `Archived "${project.name}".`,
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setActionBusy(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setActionBusy('delete');
    try {
      await apiRequest(`/api/workspaces/${workspaceId}/projects/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      setDeleteTarget(null);
      await onRefresh();
      onNotify('success', `Deleted "${deleteTarget.name}" and its associated records.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setActionBusy(null);
    }
  };

  const discovery = selectedProject?.discovery || null;
  const filteredDeps = useMemo(() => {
    if (!discovery) return [];
    const q = depQuery.trim().toLowerCase();
    if (!q) return discovery.dependencies;
    return discovery.dependencies.filter(
      (d) =>
        d.name.toLowerCase().includes(q) ||
        d.ecosystem.toLowerCase().includes(q) ||
        d.scope.toLowerCase().includes(q),
    );
  }, [discovery, depQuery]);

  return (
    <div>
      <PageHeader
        title="Projects"
        description="Connect GitHub repositories, inspect ZIP source archives in memory, or register authorized live URLs."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {projects.length > 0 && (
              <div className="inline-flex items-center p-1 rounded-md bg-slate-100 dark:bg-[#080f1c] border so-border">
                <button
                  type="button"
                  onClick={() => setViewMode('workspace')}
                  aria-label="Workspace split view"
                  className={`p-1.5 rounded transition-colors cursor-pointer ${
                    viewMode === 'workspace'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-[#132038] dark:text-white'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <LayoutList className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  aria-label="Portfolio table view"
                  className={`p-1.5 rounded transition-colors cursor-pointer ${
                    viewMode === 'table'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-[#132038] dark:text-white'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Table2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            {canEdit && (
              <Button size="sm" onClick={() => onSetShowNewModal(true)}>
                <FolderPlus className="w-3.5 h-3.5" />
                New Project
              </Button>
            )}
          </div>
        }
      />

      {projects.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<FileCode2 className="w-9 h-9" />}
            title="No projects in this workspace"
            description="Create your first project to unlock source discovery, static security scanning, live URL assessment, and reporting."
            action={
              canEdit ? (
                <Button onClick={() => onSetShowNewModal(true)}>
                  <FolderPlus className="w-4 h-4" />
                  Create First Project
                </Button>
              ) : undefined
            }
          />
        </Panel>
      ) : viewMode === 'table' ? (
        <Panel
          title="Portfolio Directory"
          subtitle={`${filteredProjects.length} of ${projects.length} project(s)`}
          noPadding
          action={
            <div className="relative w-56">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={listQuery}
                onChange={(e) => setListQuery(e.target.value)}
                placeholder="Filter projects…"
                className={`${INPUT_CLASS} pl-8 py-1.5 text-xs`}
              />
            </div>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b so-border text-[11px] font-medium text-slate-500 dark:text-slate-400 so-surface-well">
                  <th className="py-2.5 pl-5 pr-3">Project</th>
                  <th className="py-2.5 px-3">Source</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Files Scanned</th>
                  <th className="py-2.5 px-3 text-right">Score</th>
                  <th className="py-2.5 pl-3 pr-5 text-right">Last Assessed</th>
                </tr>
              </thead>
              <tbody className="divide-y so-border">
                {filteredProjects.map((p) => (
                  <tr
                    key={p.id}
                    onClick={() => {
                      onSelectProject(p.id);
                      setViewMode('workspace');
                    }}
                    className="hover:bg-slate-50 dark:hover:bg-[#111c30] cursor-pointer"
                  >
                    <td className="py-3 pl-5 pr-3">
                      <p className="font-medium text-slate-900 dark:text-white">{p.name}</p>
                      {p.description && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-xs">
                          {p.description}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-300 capitalize">
                      {p.sourceType.replace('_', ' ')}
                    </td>
                    <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-300 capitalize">
                      {p.status}
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-xs text-right text-slate-600 dark:text-slate-300">
                      {p.discovery?.totalFilesScanned ?? '—'}
                    </td>
                    <td className={`py-3 px-3 font-mono tabular-nums font-semibold text-right ${scoreColorClass(p.latestScorecard?.overallScore ?? null)}`}>
                      {p.latestScorecard?.overallScore != null ? `${p.latestScorecard.overallScore}/100` : 'Unassessed'}
                    </td>
                    <td className="py-3 pl-3 pr-5 text-xs text-slate-500 dark:text-slate-400 text-right whitespace-nowrap">
                      {formatRelativeDate(p.lastAssessedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left project selector */}
          <Panel
            className="lg:col-span-4"
            title="Project Directory"
            subtitle={`${projects.length} total`}
            noPadding
          >
            <div className="p-3 border-b so-border">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={listQuery}
                  onChange={(e) => setListQuery(e.target.value)}
                  placeholder="Search projects…"
                  className={`${INPUT_CLASS} pl-8 py-1.5 text-xs`}
                />
              </div>
            </div>
            <div className="divide-y so-border max-h-[600px] overflow-y-auto">
              {filteredProjects.map((p) => {
                const active = selectedProject?.id === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      onSelectProject(p.id);
                      setGithubInput(p.repositoryUrl || '');
                      setGithubBranch(p.branch || 'main');
                    }}
                    className={`w-full px-4 py-3.5 text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-blue-50/70 dark:bg-[#13223d]'
                        : 'hover:bg-slate-50 dark:hover:bg-[#111c30]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-slate-900 dark:text-white truncate">
                        {p.name}
                      </span>
                      <span
                        className={`text-xs font-mono tabular-nums font-semibold shrink-0 ${scoreColorClass(
                          p.latestScorecard?.overallScore ?? null,
                        )}`}
                      >
                        {p.latestScorecard?.overallScore != null
                          ? `${p.latestScorecard.overallScore}`
                          : '—'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
                      {p.sourceType.replace('_', ' ')} · {p.status} · {formatRelativeDate(p.lastAssessedAt)}
                    </p>
                  </button>
                );
              })}
            </div>
          </Panel>

          {/* Right tabbed project workspace */}
          {selectedProject && (
            <div className="lg:col-span-8 space-y-5">
              <div className="so-surface border rounded-xl p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <h2 className="text-lg font-semibold text-slate-900 dark:text-white truncate">
                      {selectedProject.name}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {selectedProject.sourceType.replace('_', ' ')} · {selectedProject.status} · Created by {selectedProject.createdBy}
                    </p>
                    {selectedProject.description && (
                      <p className="text-sm text-slate-600 dark:text-slate-300 mt-2.5 leading-relaxed">
                        {selectedProject.description}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {canEdit && (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={actionBusy !== null}
                        onClick={() => openEditModal(selectedProject)}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Edit
                      </Button>
                    )}
                    {canEdit && (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={actionBusy !== null}
                        onClick={() => handleToggleArchive(selectedProject)}
                      >
                        {selectedProject.status === 'archived' ? (
                          <>
                            <RotateCcw className="w-3.5 h-3.5" />
                            Restore
                          </>
                        ) : (
                          <>
                            <Archive className="w-3.5 h-3.5" />
                            Archive
                          </>
                        )}
                      </Button>
                    )}
                    {canAdmin && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setDeleteTarget(selectedProject)}
                        className="text-red-600 hover:text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete
                      </Button>
                    )}
                  </div>
                </div>

                {/* Compact summary bar */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-5 pt-4 border-t so-border text-xs">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Overall Score</span>
                    <span className={`font-mono font-semibold text-base tabular-nums ${scoreColorClass(selectedProject.latestScorecard?.overallScore ?? null)}`}>
                      {selectedProject.latestScorecard?.overallScore != null
                        ? `${selectedProject.latestScorecard.overallScore}/100`
                        : 'Unassessed'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Evidence Coverage</span>
                    <span className="font-mono font-semibold text-base tabular-nums text-slate-900 dark:text-white">
                      {selectedProject.latestScorecard ? `${selectedProject.latestScorecard.evidenceCoveragePct}%` : '0%'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Files Scanned</span>
                    <span className="font-mono font-semibold text-base tabular-nums text-slate-900 dark:text-white">
                      {discovery ? discovery.totalFilesScanned : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Lines of Code</span>
                    <span className="font-mono font-semibold text-base tabular-nums text-slate-900 dark:text-white">
                      {discovery ? discovery.totalLinesOfCode.toLocaleString() : '—'}
                    </span>
                  </div>
                </div>

                <div className="mt-5 pt-4 border-t so-border flex flex-wrap items-center justify-between gap-3">
                  <SegmentedTabs<DetailTab>
                    ariaLabel="Project detail sections"
                    value={detailTab}
                    onChange={setDetailTab}
                    items={[
                      { value: 'overview', label: 'Overview & Scan' },
                      { value: 'stack', label: 'Technology Stack', count: discovery?.languages.length },
                      { value: 'dependencies', label: 'Dependencies', count: discovery?.dependencies.length },
                      {
                        value: 'artifacts',
                        label: 'Routes & Artifacts',
                        count: discovery
                          ? discovery.apiRoutesDetected.length + discovery.databaseArtifacts.length
                          : undefined,
                      },
                    ]}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant={selectedProject.sourceType === 'live_url' ? 'primary' : 'secondary'}
                      size="sm"
                      onClick={() => onNavigate('live-testing')}
                    >
                      <Globe className="w-3.5 h-3.5" />
                      {selectedProject.sourceType === 'live_url' ? 'Start Live Assessment' : 'Live Check'}
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => onNavigate('visual-evidence')}>
                      Visual Evidence
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => onNavigate('reports')}>
                      Report
                    </Button>
                  </div>
                </div>
              </div>

              {detailTab === 'overview' && (
                <div className="space-y-5">
                  {canEdit && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                      <Panel
                        title="GitHub Repository Scan"
                        subtitle="Public repos via HTTPS REST API (no cloning)"
                      >
                        <div className="space-y-3">
                          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                            <Github className="w-4 h-4 shrink-0" />
                            <span>Private repositories require server GITHUB_TOKEN.</span>
                          </div>
                          <input
                            type="url"
                            value={githubInput}
                            onChange={(e) => setGithubInput(e.target.value)}
                            placeholder="https://github.com/owner/repository"
                            className={INPUT_CLASS}
                          />
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={githubBranch}
                              onChange={(e) => setGithubBranch(e.target.value)}
                              placeholder="main"
                              aria-label="Branch name"
                              className={`${INPUT_CLASS} max-w-[130px]`}
                            />
                            <Button
                              size="sm"
                              disabled={actionBusy !== null}
                              onClick={handleGithubImport}
                            >
                              {actionBusy === 'github' ? 'Scanning…' : 'Run GitHub Scan'}
                            </Button>
                          </div>
                        </div>
                      </Panel>

                      <Panel
                        title="ZIP Source Archive"
                        subtitle="Max 15 MB · Inspected safely in memory"
                      >
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept=".zip,application/zip"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) handleZipUpload(file);
                          }}
                        />
                        <div
                          onDragOver={(e) => {
                            e.preventDefault();
                            setDragActive(true);
                          }}
                          onDragLeave={() => setDragActive(false)}
                          onDrop={(e) => {
                            e.preventDefault();
                            setDragActive(false);
                            const file = e.dataTransfer.files?.[0];
                            if (file) handleZipUpload(file);
                          }}
                          className={`border border-dashed rounded-lg p-6 text-center transition-colors ${
                            dragActive
                              ? 'border-blue-500 bg-blue-50/70 dark:bg-[#13223d]'
                              : 'border-slate-300 dark:border-[#2a3c5c] so-surface-well'
                          }`}
                        >
                          <Upload className="w-5 h-5 text-slate-400 mx-auto mb-2.5" />
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={actionBusy !== null}
                            onClick={() => fileInputRef.current?.click()}
                          >
                            {actionBusy === 'zip' ? 'Inspecting archive…' : 'Choose or drop .zip'}
                          </Button>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-2">
                            Code is never executed or written to disk.
                          </p>
                        </div>
                      </Panel>
                    </div>
                  )}

                  <div className="flex items-start gap-2.5 text-xs text-slate-500 dark:text-slate-400 px-1">
                    <Info className="w-4 h-4 shrink-0 mt-0.5 text-slate-400" />
                    <p className="leading-relaxed">
                      Raw source files are analyzed strictly in memory and discarded immediately after discovery, static analysis, and secret redaction. Only structured inventory, findings, and redacted evidence snippets are stored.
                    </p>
                  </div>

                  {discovery && discovery.warnings.length > 0 && (
                    <NoticeBanner
                      tone="warning"
                      title="Analysis scope notices"
                      message={discovery.warnings.join(' ')}
                    />
                  )}
                </div>
              )}

              {detailTab === 'stack' && (
                <Panel
                  title="Languages, Frameworks & Tooling"
                  subtitle={
                    discovery
                      ? `Source: ${discovery.sourceLabel} · ${formatBytes(discovery.totalBytesAnalyzed)} analyzed`
                      : 'No source discovery recorded yet.'
                  }
                >
                  {!discovery ? (
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      Run a GitHub scan or upload a ZIP archive to discover languages and frameworks.
                    </p>
                  ) : (
                    <div className="space-y-6">
                      <div>
                        <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-3">
                          Language Share
                        </h3>
                        {discovery.languages.length === 0 ? (
                          <p className="text-xs text-slate-500">No recognized source extensions found.</p>
                        ) : (
                          <div className="space-y-2.5">
                            {discovery.languages.slice(0, 10).map((lang) => (
                              <div key={lang.name} className="grid grid-cols-12 items-center gap-3 text-xs">
                                <span className="col-span-3 font-medium text-slate-900 dark:text-slate-100 truncate">
                                  {lang.name}
                                </span>
                                <div className="col-span-6">
                                  <ProgressBar value={Math.max(2, lang.sharePct)} heightClass="h-2" />
                                </div>
                                <span className="col-span-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                  {lang.sharePct}% · {lang.fileCount}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-5 border-t so-border text-xs">
                        <div>
                          <h3 className="font-semibold text-slate-500 dark:text-slate-400 mb-2">
                            Frameworks & Libraries
                          </h3>
                          {discovery.frameworks.length === 0 ? (
                            <p className="text-slate-500">None detected from manifests.</p>
                          ) : (
                            <ul className="space-y-2">
                              {discovery.frameworks.map((f) => (
                                <li key={f.name} className="flex items-baseline justify-between gap-2 text-slate-800 dark:text-slate-200">
                                  <span>
                                    <span className="font-medium">{f.name}</span>
                                    {f.version && <span className="font-mono text-slate-500 ml-1.5">{f.version}</span>}
                                  </span>
                                  <span className="text-slate-400 capitalize">{f.confidence}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                        <div>
                          <h3 className="font-semibold text-slate-500 dark:text-slate-400 mb-2">
                            Build, Test & Runtime Tooling
                          </h3>
                          <ul className="space-y-2 text-slate-800 dark:text-slate-200">
                            {discovery.packageManagers.map((pm) => (
                              <li key={`pm-${pm.name}`}>Package manager: <span className="font-medium">{pm.name}</span></li>
                            ))}
                            {discovery.buildSystems.map((b) => (
                              <li key={`b-${b.name}`}>Build: <span className="font-medium">{b.name}</span></li>
                            ))}
                            {discovery.testFrameworks.map((t) => (
                              <li key={`t-${t.name}`}>Test: <span className="font-medium">{t.name}</span></li>
                            ))}
                            {discovery.containerFiles.length > 0 && (
                              <li>Containers: <span className="font-mono">{discovery.containerFiles.join(', ')}</span></li>
                            )}
                            {discovery.ciFiles.length > 0 && (
                              <li>CI/CD: <span className="font-mono">{discovery.ciFiles.join(', ')}</span></li>
                            )}
                          </ul>
                        </div>
                      </div>
                    </div>
                  )}
                </Panel>
              )}

              {detailTab === 'dependencies' && (
                <Panel
                  title="Dependency Inventory"
                  subtitle={`${filteredDeps.length} parsed package(s)`}
                  noPadding
                  action={
                    discovery && discovery.dependencies.length > 0 ? (
                      <div className="relative w-52">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={depQuery}
                          onChange={(e) => setDepQuery(e.target.value)}
                          placeholder="Filter packages…"
                          className={`${INPUT_CLASS} pl-8 py-1.5 text-xs`}
                        />
                      </div>
                    ) : undefined
                  }
                >
                  {!discovery || filteredDeps.length === 0 ? (
                    <p className="text-sm text-slate-500 dark:text-slate-400 px-5 py-8">
                      No manifest dependencies parsed for the current filter.
                    </p>
                  ) : (
                    <div className="max-h-96 overflow-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="sticky top-0 so-surface-well border-b so-border text-slate-500 dark:text-slate-400">
                          <tr>
                            <th className="py-2.5 pl-5 pr-3 font-medium">Package</th>
                            <th className="py-2.5 px-3 font-medium">Version</th>
                            <th className="py-2.5 px-3 font-medium">Scope</th>
                            <th className="py-2.5 pl-3 pr-5 font-medium text-right">Ecosystem</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y so-border">
                          {filteredDeps.slice(0, 150).map((d, i) => (
                            <tr key={`${d.name}-${i}`} className="hover:bg-slate-50 dark:hover:bg-[#111c30]">
                              <td className="py-2 pl-5 pr-3 font-mono text-slate-900 dark:text-slate-100">{d.name}</td>
                              <td className="py-2 px-3 font-mono text-slate-600 dark:text-slate-400">{d.version}</td>
                              <td className="py-2 px-3 text-slate-500 dark:text-slate-400 capitalize">{d.scope}</td>
                              <td className="py-2 pl-3 pr-5 text-slate-500 dark:text-slate-400 text-right">{d.ecosystem}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Panel>
              )}

              {detailTab === 'artifacts' && (
                <div className="space-y-5">
                  <Panel
                    title="Detected API Routes"
                    subtitle={`${discovery?.apiRoutesDetected.length || 0} route pattern(s)`}
                    noPadding
                  >
                    {!discovery || discovery.apiRoutesDetected.length === 0 ? (
                      <p className="text-sm text-slate-500 dark:text-slate-400 px-5 py-6">
                        No Express, Fastify, Flask, or FastAPI routes discovered.
                      </p>
                    ) : (
                      <div className="max-h-72 overflow-auto">
                        <table className="w-full text-xs text-left">
                          <thead className="sticky top-0 so-surface-well border-b so-border text-slate-500 dark:text-slate-400">
                            <tr>
                              <th className="py-2 pl-5 pr-3 font-medium">Method</th>
                              <th className="py-2 px-3 font-medium">Path</th>
                              <th className="py-2 pl-3 pr-5 font-medium text-right">Source</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y so-border">
                            {discovery.apiRoutesDetected.map((r, i) => (
                              <tr key={`${r.method}-${r.path}-${i}`}>
                                <td className="py-2 pl-5 pr-3 font-mono font-semibold text-blue-600 dark:text-blue-400">
                                  {r.method}
                                </td>
                                <td className="py-2 px-3 font-mono text-slate-900 dark:text-slate-100">
                                  {r.path}
                                </td>
                                <td className="py-2 pl-3 pr-5 font-mono text-slate-500 text-right">
                                  {r.file}:{r.line}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </Panel>

                  <Panel
                    title="Schema & Manifest Artifacts"
                    subtitle={`${discovery?.databaseArtifacts.length || 0} schema artifact(s)`}
                    noPadding
                  >
                    {!discovery || discovery.databaseArtifacts.length === 0 ? (
                      <p className="text-sm text-slate-500 dark:text-slate-400 px-5 py-6">
                        No SQL, Prisma, Drizzle, or Firestore rules artifacts discovered.
                      </p>
                    ) : (
                      <ul className="divide-y so-border text-xs">
                        {discovery.databaseArtifacts.map((d, i) => (
                          <li key={`${d.file}-${i}`} className="px-5 py-3 flex items-center justify-between gap-4">
                            <div className="min-w-0">
                              <p className="font-medium text-slate-900 dark:text-white">{d.kind}</p>
                              <p className="font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">{d.file}</p>
                            </div>
                            <span className="text-slate-500 dark:text-slate-400 shrink-0">{d.detail}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </Panel>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Create Project Modal */}
      <Modal
        open={showNewModal}
        title="Create New Project"
        subtitle="Register a repository, archive source, or live application in this workspace."
        onClose={() => onSetShowNewModal(false)}
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label htmlFor="prj-name" className={LABEL_CLASS}>Project name</label>
            <input
              id="prj-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Commerce API"
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label htmlFor="prj-desc" className={LABEL_CLASS}>Description (optional)</label>
            <textarea
              id="prj-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Brief system context or service responsibility"
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label htmlFor="prj-source" className={LABEL_CLASS}>Primary source type</label>
            <select
              id="prj-source"
              value={sourceType}
              onChange={(e) => setSourceType(e.target.value as ProjectSourceType)}
              className={INPUT_CLASS}
            >
              <option value="github">GitHub Repository</option>
              <option value="zip">ZIP Source Archive</option>
              <option value="live_url">Live Application URL</option>
              <option value="hybrid">Hybrid (Source + Live URL)</option>
              <option value="manual">Manual / API Snapshot</option>
            </select>
          </div>
          {(sourceType === 'github' || sourceType === 'hybrid') && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label htmlFor="prj-repo" className={LABEL_CLASS}>GitHub Repository URL</label>
                <input
                  id="prj-repo"
                  type="url"
                  value={repositoryUrl}
                  onChange={(e) => setRepositoryUrl(e.target.value)}
                  placeholder="https://github.com/owner/repo"
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label htmlFor="prj-branch" className={LABEL_CLASS}>Branch</label>
                <input
                  id="prj-branch"
                  type="text"
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  placeholder="main"
                  className={INPUT_CLASS}
                />
              </div>
            </div>
          )}
          {(sourceType === 'live_url' || sourceType === 'hybrid') && (
            <div>
              <label htmlFor="prj-live" className={LABEL_CLASS}>Live Application URL</label>
              <input
                id="prj-live"
                type="url"
                value={liveUrl}
                onChange={(e) => setLiveUrl(e.target.value)}
                placeholder="https://app.example.com"
                className={INPUT_CLASS}
              />
            </div>
          )}
          <div className="flex items-center justify-end gap-2 pt-3 border-t so-border">
            <Button variant="secondary" type="button" onClick={() => onSetShowNewModal(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? 'Creating…' : 'Create Project'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(editTarget)}
        title="Edit Project"
        subtitle="Update metadata, repository URL, branch, or live application URL."
        onClose={() => setEditTarget(null)}
      >
        <form onSubmit={handleSaveEdit} className="space-y-4">
          <div>
            <label htmlFor="edit-prj-name" className={LABEL_CLASS}>Project name</label>
            <input
              id="edit-prj-name"
              type="text"
              required
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label htmlFor="edit-prj-desc" className={LABEL_CLASS}>Description</label>
            <textarea
              id="edit-prj-desc"
              rows={2}
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label htmlFor="edit-prj-repo" className={LABEL_CLASS}>Repository URL</label>
              <input
                id="edit-prj-repo"
                type="url"
                value={editRepo}
                onChange={(e) => setEditRepo(e.target.value)}
                placeholder="https://github.com/owner/repo"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label htmlFor="edit-prj-branch" className={LABEL_CLASS}>Branch</label>
              <input
                id="edit-prj-branch"
                type="text"
                value={editBranch}
                onChange={(e) => setEditBranch(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          </div>
          <div>
            <label htmlFor="edit-prj-live" className={LABEL_CLASS}>Live Application URL</label>
            <input
              id="edit-prj-live"
              type="url"
              value={editLive}
              onChange={(e) => setEditLive(e.target.value)}
              placeholder="https://app.example.com"
              className={INPUT_CLASS}
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-3 border-t so-border">
            <Button variant="secondary" type="button" onClick={() => setEditTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={actionBusy === 'edit'}>
              {actionBusy === 'edit' ? 'Saving…' : 'Save Changes'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Project"
        message={`Permanently delete "${deleteTarget?.name || ''}" along with all assessments, findings, optimization proposals, Copilot history, and reports? This cannot be undone.`}
        confirmLabel="Delete Project"
        busy={actionBusy === 'delete'}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
}
