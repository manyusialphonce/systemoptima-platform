import React, { useEffect, useMemo, useState } from 'react';
import { Trash2, Check, Globe, Search, ShieldCheck } from 'lucide-react';
import type {
  AppView,
  AuditEvent,
  EngineeringStandard,
  FindingCategory,
  FindingSeverity,
  NotificationItem,
  Project,
  PublicUser,
  WorkspaceMember,
  WorkspaceRole,
  WorkspaceWithRole,
} from '../../shared/types';
import { apiRequest } from '../../lib/api';
import { formatBytes, formatDateTime, formatRelativeDate } from '../../lib/format';
import {
  Button,
  EmptyState,
  INPUT_CLASS,
  LABEL_CLASS,
  MetricTile,
  NoticeBanner,
  PageHeader,
  Panel,
  SegmentedTabs,
} from '../ui/Primitives';

interface IntegrationItem {
  id: string;
  name: string;
  category: string;
  status: 'configured' | 'available_public' | 'not_configured';
  detail: string;
}

interface UsagePayload {
  plan: string;
  storageBackend: string;
  counts: Record<string, number>;
  limits: {
    maxZipBytes: number;
    maxFilesAnalyzed: number;
    maxGithubFilesFetched: number;
  };
}

export function WorkspaceViews({
  view,
  workspace,
  user,
  projects,
  auditEvents,
  notifications,
  canEdit,
  canAdmin,
  onNavigate,
  onRefresh,
  onNotify,
  onUserUpdated,
  onWorkspaceCreated,
  onLogout,
  smtpConfigured = false,
}: {
  view: AppView;
  workspace: WorkspaceWithRole;
  user: PublicUser;
  projects: Project[];
  auditEvents: AuditEvent[];
  notifications: NotificationItem[];
  canEdit: boolean;
  canAdmin: boolean;
  onNavigate: (v: AppView) => void;
  onRefresh: () => Promise<void>;
  onNotify: (tone: 'success' | 'error' | 'info', msg: string) => void;
  onUserUpdated: (u: PublicUser) => void;
  onWorkspaceCreated: (wsId: string) => Promise<void>;
  onLogout: () => void;
  smtpConfigured?: boolean;
}) {
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [standards, setStandards] = useState<EngineeringStandard[]>([]);
  const [integrations, setIntegrations] = useState<IntegrationItem[]>([]);
  const [usage, setUsage] = useState<UsagePayload | null>(null);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'admin' | 'engineer' | 'viewer'>('engineer');
  const [wsName, setWsName] = useState(workspace.name);
  const [wsDesc, setWsDesc] = useState(workspace.description);
  const [newWsName, setNewWsName] = useState('');
  const [newWsType, setNewWsType] = useState<'personal' | 'team'>('team');
  const [stdTitle, setStdTitle] = useState('');
  const [stdCategory, setStdCategory] = useState<FindingCategory>('security');
  const [stdSeverity, setStdSeverity] = useState<FindingSeverity>('high');
  const [stdReq, setStdReq] = useState('');
  const [fullName, setFullName] = useState(user.fullName);
  const [title, setTitle] = useState(user.title);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [auditQuery, setAuditQuery] = useState('');
  const [notifTab, setNotifTab] = useState<'all' | 'unread'>('all');

  useEffect(() => {
    setWsName(workspace.name);
    setWsDesc(workspace.description);
  }, [workspace.id, workspace.name, workspace.description]);

  useEffect(() => {
    const handleErr = (label: string) => (err: unknown) => {
      onNotify('error', err instanceof Error ? err.message : `Failed to load ${label}.`);
    };
    if (view === 'team') {
      apiRequest<{ members: WorkspaceMember[] }>(`/api/workspaces/${workspace.id}/members`)
        .then((r) => setMembers(r.members))
        .catch(handleErr('team members'));
    } else if (view === 'standards') {
      apiRequest<{ standards: EngineeringStandard[] }>(`/api/workspaces/${workspace.id}/standards`)
        .then((r) => setStandards(r.standards))
        .catch(handleErr('engineering standards'));
    } else if (view === 'integrations') {
      apiRequest<{ integrations: IntegrationItem[] }>(`/api/workspaces/${workspace.id}/integrations`)
        .then((r) => setIntegrations(r.integrations))
        .catch(handleErr('integrations'));
    } else if (view === 'usage') {
      apiRequest<UsagePayload>(`/api/workspaces/${workspace.id}/usage`)
        .then(setUsage)
        .catch(handleErr('usage metrics'));
    }
  }, [view, workspace.id, onNotify]);

  const filteredAudit = useMemo(() => {
    const q = auditQuery.trim().toLowerCase();
    if (!q) return auditEvents;
    return auditEvents.filter(
      (ev) =>
        ev.action.toLowerCase().includes(q) ||
        ev.summary.toLowerCase().includes(q) ||
        ev.actorEmail.toLowerCase().includes(q),
    );
  }, [auditEvents, auditQuery]);

  if (view === 'monitoring') {
    const liveProjects = projects.filter((p) => p.latestLiveCheck);
    const reachableCount = liveProjects.filter((p) => p.latestLiveCheck!.reachable).length;
    const avgLatency =
      liveProjects.length > 0
        ? Math.round(
            liveProjects.reduce((sum, p) => sum + p.latestLiveCheck!.totalLatencyMs, 0) /
              liveProjects.length,
          )
        : 0;

    return (
      <div>
        <PageHeader
          title="Monitoring & Alerts"
          description="Live endpoint verification status from completed on-demand assessments."
          actions={
            <Button size="sm" onClick={() => onNavigate('live-testing')}>
              <Globe className="w-3.5 h-3.5" />
              Run Live Check
            </Button>
          }
        />
        <div className="space-y-6">
          <NoticeBanner
            tone="info"
            title="Continuous background probing daemon not connected"
            message="This runtime executes safe on-demand checks rather than automated 24/7 synthetic polling. Results below reflect your most recent verified checks."
          />

          <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
            <MetricTile label="Checked Endpoints" value={liveProjects.length} meta="Projects with live snapshots" />
            <MetricTile
              label="Reachable Targets"
              value={reachableCount}
              tone={liveProjects.length > 0 && reachableCount === liveProjects.length ? 'success' : 'default'}
              meta="HTTP response received"
            />
            <MetricTile
              label="Mean Latency"
              value={liveProjects.length > 0 ? `${avgLatency} ms` : '—'}
              meta="Measured on last check"
            />
          </div>

          <Panel
            title="Latest Verified Endpoints"
            subtitle={`${liveProjects.length} checked target(s)`}
            noPadding
          >
            {liveProjects.length === 0 ? (
              <EmptyState
                title="No live checks recorded yet"
                description="Run a read-only check in Live Application Testing to inspect availability, TLS expiry, headers, and latency."
                action={<Button size="sm" onClick={() => onNavigate('live-testing')}>Open Live Testing</Button>}
              />
            ) : (
              <div className="divide-y so-border text-sm">
                {liveProjects.map((p) => {
                  const lc = p.latestLiveCheck!;
                  return (
                    <div key={p.id} className="px-5 py-4 flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 dark:text-white">{p.name}</p>
                        <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                          {lc.finalUrl}
                        </p>
                      </div>
                      <div className="text-xs text-right font-mono tabular-nums">
                        <p className={lc.reachable ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-red-600 dark:text-red-400 font-semibold'}>
                          HTTP {lc.statusCode ?? 'Err'} · {lc.totalLatencyMs} ms
                        </p>
                        <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                          {formatRelativeDate(lc.checkedAt)}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Panel>
        </div>
      </div>
    );
  }

  if (view === 'integrations') {
    const labelMap = {
      configured: 'Configured',
      available_public: 'Public API ready',
      not_configured: 'Not configured',
    };
    const colorMap = {
      configured: 'text-emerald-600 dark:text-emerald-400',
      available_public: 'text-sky-600 dark:text-sky-400',
      not_configured: 'text-slate-500 dark:text-slate-400',
    };
    return (
      <div>
        <PageHeader
          title="Integrations"
          description="Live server-reported configuration status for source control, AI reasoning, storage, email, and observability."
        />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {integrations.map((item) => (
            <div key={item.id} className="so-surface border rounded-xl p-5 flex flex-col justify-between gap-3">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{item.name}</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{item.category}</p>
                  </div>
                  <span className={`text-xs font-medium shrink-0 ${colorMap[item.status]}`}>
                    {labelMap[item.status]}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-3 leading-relaxed">
                  {item.detail}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (view === 'standards') {
    const handleAddStandard = async (e: React.FormEvent) => {
      e.preventDefault();
      try {
        await apiRequest(`/api/workspaces/${workspace.id}/standards`, {
          method: 'POST',
          body: JSON.stringify({ title: stdTitle, category: stdCategory, severity: stdSeverity, requirement: stdReq }),
        });
        setStdTitle('');
        setStdReq('');
        const r = await apiRequest<{ standards: EngineeringStandard[] }>(`/api/workspaces/${workspace.id}/standards`);
        setStandards(r.standards);
        onNotify('success', 'Engineering standard saved.');
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'Failed to save standard.');
      }
    };

    const toggleStandard = async (s: EngineeringStandard) => {
      try {
        await apiRequest(`/api/workspaces/${workspace.id}/standards/${s.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ enabled: !s.enabled }),
        });
        setStandards((prev) => prev.map((x) => (x.id === s.id ? { ...x, enabled: !x.enabled } : x)));
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'Update failed.');
      }
    };

    const deleteStandard = async (id: string) => {
      try {
        await apiRequest(`/api/workspaces/${workspace.id}/standards/${id}`, { method: 'DELETE' });
        setStandards((prev) => prev.filter((x) => x.id !== id));
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'Delete failed.');
      }
    };

    return (
      <div>
        <PageHeader
          title="Engineering Standards"
          description="Define workspace engineering policies, security requirements, and review expectations."
        />
        <div className="space-y-6">
          {canEdit && (
            <Panel title="Add Workspace Standard">
              <form onSubmit={handleAddStandard} className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <input required placeholder="Policy title (e.g. Zero plaintext secrets)" value={stdTitle} onChange={(e) => setStdTitle(e.target.value)} className={INPUT_CLASS} />
                  <select value={stdCategory} onChange={(e) => setStdCategory(e.target.value as FindingCategory)} className={INPUT_CLASS}>
                    <option value="security">Security</option>
                    <option value="architecture">Architecture</option>
                    <option value="performance">Performance</option>
                    <option value="testing">Testing</option>
                    <option value="devops">DevOps</option>
                    <option value="code_quality">Code Quality</option>
                    <option value="api">API</option>
                    <option value="database">Database</option>
                  </select>
                  <select value={stdSeverity} onChange={(e) => setStdSeverity(e.target.value as FindingSeverity)} className={INPUT_CLASS}>
                    <option value="critical">Critical</option>
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </div>
                <textarea required rows={2} placeholder="Describe the measurable engineering requirement…" value={stdReq} onChange={(e) => setStdReq(e.target.value)} className={INPUT_CLASS} />
                <Button size="sm" type="submit">Add Standard</Button>
              </form>
            </Panel>
          )}
          <Panel title="Active Policies" subtitle={`${standards.length} standard(s)`} noPadding>
            {standards.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 px-5 py-8">
                No workspace engineering standards defined yet.
              </p>
            ) : (
              <div className="divide-y so-border">
                {standards.map((s) => (
                  <div key={s.id} className="px-5 py-4 flex items-start justify-between gap-4 text-sm">
                    <div className="min-w-0">
                      <p className={`font-medium ${s.enabled ? 'text-slate-900 dark:text-white' : 'text-slate-400 line-through'}`}>
                        {s.title}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        <span className="capitalize">{s.category.replace('_', ' ')}</span> · <span className="capitalize">{s.severity}</span> · {s.requirement}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {canEdit && (
                        <Button variant="secondary" size="sm" onClick={() => toggleStandard(s)}>
                          {s.enabled ? 'Disable' : 'Enable'}
                        </Button>
                      )}
                      {canAdmin && (
                        <Button variant="ghost" size="sm" onClick={() => deleteStandard(s.id)} className="text-red-600 dark:text-red-400">
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>
    );
  }

  if (view === 'team') {
    const handleAddMember = async (e: React.FormEvent) => {
      e.preventDefault();
      try {
        await apiRequest(`/api/workspaces/${workspace.id}/members`, {
          method: 'POST',
          body: JSON.stringify({ email: inviteEmail, role: inviteRole }),
        });
        setInviteEmail('');
        const r = await apiRequest<{ members: WorkspaceMember[] }>(`/api/workspaces/${workspace.id}/members`);
        setMembers(r.members);
        await onRefresh();
        onNotify('success', 'Member added to workspace.');
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'Could not add member.');
      }
    };

    const handleRoleChange = async (memberId: string, role: WorkspaceRole) => {
      try {
        await apiRequest(`/api/workspaces/${workspace.id}/members/${memberId}`, {
          method: 'PATCH',
          body: JSON.stringify({ role }),
        });
        setMembers((prev) => prev.map((m) => (m.id === memberId ? { ...m, role } : m)));
        onNotify('success', 'Member role updated.');
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'Role update failed.');
      }
    };

    const handleRemove = async (memberId: string) => {
      try {
        await apiRequest(`/api/workspaces/${workspace.id}/members/${memberId}`, { method: 'DELETE' });
        setMembers((prev) => prev.filter((m) => m.id !== memberId));
        await onRefresh();
        onNotify('success', 'Member removed.');
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'Removal failed.');
      }
    };

    return (
      <div>
        <PageHeader
          title="Team & Collaboration"
          description="Role-based workspace access control enforced server-side on every API route."
        />
        <div className="space-y-6">
          {canAdmin && (
            <Panel title="Add Workspace Member" subtitle="Users must already have a registered SYSTEMOPTIMA account.">
              <form onSubmit={handleAddMember} className="flex flex-col sm:flex-row gap-3">
                <input type="email" required placeholder="teammate@company.com" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} className={INPUT_CLASS} />
                <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value as 'admin' | 'engineer' | 'viewer')} className={`${INPUT_CLASS} sm:w-40`}>
                  <option value="viewer">Viewer</option>
                  <option value="engineer">Engineer</option>
                  <option value="admin">Admin</option>
                </select>
                <Button type="submit" size="sm">Add Member</Button>
              </form>
            </Panel>
          )}
          <Panel title="Members & Permissions" subtitle={`${members.length} member(s)`} noPadding>
            <div className="divide-y so-border text-sm">
              {members.map((m) => (
                <div key={m.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-medium text-slate-900 dark:text-white">{m.fullName}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {m.email} · Joined {formatRelativeDate(m.joinedAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {m.role === 'owner' || !canAdmin ? (
                      <span className="text-xs font-medium capitalize text-slate-600 dark:text-slate-300">
                        {m.role}
                      </span>
                    ) : (
                      <>
                        <select
                          value={m.role}
                          onChange={(e) => handleRoleChange(m.id, e.target.value as WorkspaceRole)}
                          className={`${INPUT_CLASS} py-1 text-xs w-auto`}
                        >
                          <option value="viewer">Viewer</option>
                          <option value="engineer">Engineer</option>
                          <option value="admin">Admin</option>
                        </select>
                        <Button variant="ghost" size="sm" onClick={() => handleRemove(m.id)} className="text-red-600 dark:text-red-400">
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </Panel>
        </div>
      </div>
    );
  }

  if (view === 'workspace-settings') {
    const handleSaveWs = async (e: React.FormEvent) => {
      e.preventDefault();
      try {
        await apiRequest(`/api/workspaces/${workspace.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ name: wsName, description: wsDesc }),
        });
        await onRefresh();
        onNotify('success', 'Workspace settings saved.');
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'Update failed.');
      }
    };

    const handleCreateWs = async (e: React.FormEvent) => {
      e.preventDefault();
      try {
        const res = await apiRequest<{ workspace: { id: string } }>('/api/workspaces', {
          method: 'POST',
          body: JSON.stringify({ name: newWsName, type: newWsType }),
        });
        setNewWsName('');
        await onWorkspaceCreated(res.workspace.id);
        onNotify('success', 'New workspace created and selected.');
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'Could not create workspace.');
      }
    };

    return (
      <div>
        <PageHeader title="Workspace Settings" description="Manage workspace metadata or provision an isolated team workspace." />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          <Panel title="Current Workspace">
            <form onSubmit={handleSaveWs} className="space-y-4">
              <div>
                <label className={LABEL_CLASS}>Workspace name</label>
                <input disabled={!canAdmin} value={wsName} onChange={(e) => setWsName(e.target.value)} className={INPUT_CLASS} />
              </div>
              <div>
                <label className={LABEL_CLASS}>Description</label>
                <textarea disabled={!canAdmin} rows={3} value={wsDesc} onChange={(e) => setWsDesc(e.target.value)} className={INPUT_CLASS} />
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Type: <span className="capitalize">{workspace.type}</span> · Your role: <span className="capitalize">{workspace.memberRole}</span>
              </p>
              {canAdmin && <Button type="submit" size="sm">Save Settings</Button>}
            </form>
          </Panel>
          <Panel title="Create Additional Workspace" subtitle="Keep teams, clients, or environments completely isolated.">
            <form onSubmit={handleCreateWs} className="space-y-4">
              <div>
                <label className={LABEL_CLASS}>Workspace name</label>
                <input required placeholder="Engineering Team Name" value={newWsName} onChange={(e) => setNewWsName(e.target.value)} className={INPUT_CLASS} />
              </div>
              <div>
                <label className={LABEL_CLASS}>Type</label>
                <select value={newWsType} onChange={(e) => setNewWsType(e.target.value as 'personal' | 'team')} className={INPUT_CLASS}>
                  <option value="team">Team</option>
                  <option value="personal">Personal</option>
                </select>
              </div>
              <Button type="submit" size="sm">Create Workspace</Button>
            </form>
          </Panel>
        </div>
      </div>
    );
  }

  if (view === 'usage') {
    return (
      <div>
        <PageHeader title="Usage & Plan" description="Active persistence counts and engine safety ceilings for this workspace." />
        <div className="space-y-6">
          <Panel
            title={usage?.plan || 'Loading…'}
            subtitle={usage ? `Active persistence backend: ${usage.storageBackend}` : undefined}
          >
            {usage && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                {Object.entries(usage.counts).map(([k, v]) => (
                  <div key={k} className="p-4 rounded-lg so-surface-well border so-border">
                    <p className="text-xs text-slate-500 dark:text-slate-400 capitalize">
                      {k.replace(/([A-Z])/g, ' $1')}
                    </p>
                    <p className="text-2xl font-mono font-semibold tabular-nums mt-1 text-slate-900 dark:text-white">
                      {v}
                    </p>
                  </div>
                ))}
              </div>
            )}
            {usage && (
              <div className="mt-6 pt-5 border-t so-border grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Max ZIP Upload</span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5 block">
                    {formatBytes(usage.limits.maxZipBytes)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Max Files Analyzed</span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5 block">
                    {usage.limits.maxFilesAnalyzed}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Max GitHub Files Fetched</span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5 block">
                    {usage.limits.maxGithubFilesFetched}
                  </span>
                </div>
              </div>
            )}
          </Panel>
        </div>
      </div>
    );
  }

  if (view === 'notifications') {
    const unread = notifications.filter((n) => !n.read);
    const list = notifTab === 'unread' ? unread : notifications;
    const markAll = async () => {
      await apiRequest(`/api/workspaces/${workspace.id}/notifications/read-all`, { method: 'POST' });
      await onRefresh();
    };
    const markOne = async (id: string) => {
      try {
        await apiRequest(`/api/workspaces/${workspace.id}/notifications/${id}/read`, { method: 'POST' });
        await onRefresh();
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'Could not mark notification read.');
      }
    };
    return (
      <div>
        <PageHeader
          title="Notifications"
          description="Alerts generated from completed assessments and critical findings."
          actions={
            <div className="flex items-center gap-2">
              <SegmentedTabs
                ariaLabel="Filter notifications"
                value={notifTab}
                onChange={setNotifTab}
                items={[
                  { value: 'all', label: 'All', count: notifications.length },
                  { value: 'unread', label: 'Unread', count: unread.length },
                ]}
              />
              {unread.length > 0 && (
                <Button variant="secondary" size="sm" onClick={markAll}>
                  <Check className="w-3.5 h-3.5" />
                  Mark all read
                </Button>
              )}
            </div>
          }
        />
        <Panel title="Inbox" subtitle={`${unread.length} unread`} noPadding>
          {list.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 px-5 py-8">
              {notifTab === 'unread' ? 'All caught up — no unread notifications.' : 'No notifications recorded yet.'}
            </p>
          ) : (
            <div className="divide-y so-border">
              {list.map((n) => (
                <div key={n.id} className={`px-5 py-4 text-sm flex items-start justify-between gap-3 ${n.read ? 'opacity-65' : ''}`}>
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 dark:text-white">{n.title}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      {n.message} · {formatRelativeDate(n.createdAt)}
                    </p>
                  </div>
                  {!n.read && (
                    <Button variant="secondary" size="sm" onClick={() => markOne(n.id)}>
                      <Check className="w-3.5 h-3.5" />
                      Mark read
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    );
  }

  if (view === 'audit-history') {
    return (
      <div>
        <PageHeader title="Audit History" description="Immutable chronological log of workspace security and administrative events." />
        <Panel
          title="Events"
          subtitle={`${filteredAudit.length} of ${auditEvents.length} record(s)`}
          noPadding
          action={
            <div className="relative w-60">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={auditQuery}
                onChange={(e) => setAuditQuery(e.target.value)}
                placeholder="Filter actions or actors…"
                className={`${INPUT_CLASS} pl-8 py-1.5 text-xs`}
              />
            </div>
          }
        >
          {filteredAudit.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 px-5 py-8">
              No matching audit events found.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b so-border text-slate-500 dark:text-slate-400 so-surface-well">
                    <th className="py-2.5 pl-5 pr-3 font-medium">Action</th>
                    <th className="py-2.5 px-3 font-medium">Summary</th>
                    <th className="py-2.5 px-3 font-medium">Actor</th>
                    <th className="py-2.5 pl-3 pr-5 font-medium text-right">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y so-border">
                  {filteredAudit.map((ev) => (
                    <tr key={ev.id} className="hover:bg-slate-50 dark:hover:bg-[#111c30]">
                      <td className="py-2.5 pl-5 pr-3 font-mono text-blue-600 dark:text-blue-400 whitespace-nowrap">{ev.action}</td>
                      <td className="py-2.5 px-3 text-slate-900 dark:text-slate-100">{ev.summary}</td>
                      <td className="py-2.5 px-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">{ev.actorEmail}</td>
                      <td className="py-2.5 pl-3 pr-5 text-slate-500 dark:text-slate-400 text-right whitespace-nowrap font-mono tabular-nums">
                        {formatDateTime(ev.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    );
  }

  if (view === 'profile') {
    const saveProfile = async (e: React.FormEvent) => {
      e.preventDefault();
      try {
        const res = await apiRequest<{ user: PublicUser }>('/api/auth/profile', {
          method: 'PATCH',
          body: JSON.stringify({ fullName, title }),
        });
        onUserUpdated(res.user);
        onNotify('success', 'Profile updated.');
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'Profile update failed.');
      }
    };
    const handleChangePassword = async (e: React.FormEvent) => {
      e.preventDefault();
      setPwBusy(true);
      try {
        await apiRequest('/api/auth/change-password', {
          method: 'POST',
          body: JSON.stringify({ currentPassword, newPassword }),
        });
        setCurrentPassword('');
        setNewPassword('');
        onNotify('success', 'Password updated. Existing sessions on other devices have been revoked.');
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'Password update failed.');
      } finally {
        setPwBusy(false);
      }
    };
    const handleResendVerification = async () => {
      setVerifyBusy(true);
      try {
        const res = await apiRequest<{ message: string }>('/api/auth/resend-verification', {
          method: 'POST',
          body: JSON.stringify({ email: user.email }),
        });
        onNotify('info', res.message || 'Verification email requested.');
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'Could not resend verification email.');
      } finally {
        setVerifyBusy(false);
      }
    };
    return (
      <div>
        <PageHeader title="Profile & Security" description="Manage your account details, password, and active security posture." />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          <Panel title="Account Profile">
            <form onSubmit={saveProfile} className="space-y-4">
              <div>
                <label className={LABEL_CLASS}>Full name</label>
                <input value={fullName} onChange={(e) => setFullName(e.target.value)} className={INPUT_CLASS} />
              </div>
              <div>
                <label className={LABEL_CLASS}>Title</label>
                <input value={title} onChange={(e) => setTitle(e.target.value)} className={INPUT_CLASS} />
              </div>
              <div className="flex items-center gap-2 pt-2">
                <Button type="submit" size="sm">Save Profile</Button>
                <Button type="button" variant="secondary" size="sm" onClick={onLogout}>Sign Out</Button>
              </div>
            </form>
          </Panel>
          <Panel title="Change Password" subtitle="Requires your current password and at least 8 characters.">
            <form onSubmit={handleChangePassword} className="space-y-4">
              <div>
                <label className={LABEL_CLASS}>Current password</label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>New password</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
              <Button type="submit" size="sm" disabled={pwBusy}>
                {pwBusy ? 'Updating…' : 'Update Password'}
              </Button>
            </form>
          </Panel>
          <Panel title="Session & Credential Security" className="lg:col-span-2">
            <ul className="space-y-3 text-xs text-slate-600 dark:text-slate-300">
              <li className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-slate-900 dark:text-white">Email:</strong> {user.email} (
                    {user.emailVerified
                      ? 'Verified'
                      : smtpConfigured
                        ? 'Unverified — verify to unlock team invites & team workspaces'
                        : 'Unverified — SMTP not configured on server'}
                    )
                  </span>
                </div>
                {!user.emailVerified && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={verifyBusy}
                    onClick={handleResendVerification}
                  >
                    {verifyBusy ? 'Sending…' : 'Resend Verification Email'}
                  </Button>
                )}
              </li>
              <li className="flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-slate-900 dark:text-white">Session Storage:</strong> HttpOnly signed session cookie &amp; in-memory bearer token (never persisted in localStorage) with server-side token version revocation.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-slate-900 dark:text-white">Password Hashing:</strong> Salted scrypt with constant-time comparison and SHA-256 hashed verification &amp; reset tokens.
                </span>
              </li>
            </ul>
          </Panel>
        </div>
      </div>
    );
  }

  // Documentation view
  return (
    <div>
      <PageHeader
        title="Documentation"
        description="SYSTEMOPTIMA methodology, analysis scope, security safeguards, and honest capability boundaries."
      />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-sm">
        <Panel title="01. Scoring Methodology (v1.0.0)">
          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
            Nine independent engineering dimensions are tracked: Code Quality, Architecture, Security, Performance, Reliability, Maintainability, Testing, Operational Readiness, and Scalability Readiness. Dimensions without sufficient evidence remain marked Unassessed and are excluded from the overall average rather than receiving fabricated scores.
          </p>
        </Panel>
        <Panel title="02. Untrusted Input Safeguards">
          <ul className="text-slate-600 dark:text-slate-300 space-y-2 list-disc pl-5 leading-relaxed">
            <li>ZIP archives are inspected strictly in memory with entry count, uncompressed size, compression ratio, symlink, and path traversal checks.</li>
            <li>Uploaded source code is never executed by the application server.</li>
            <li>Secrets detected in source or .env files are redacted immediately upon ingestion and in reports.</li>
            <li>Live URL checks block private, loopback, and cloud metadata addresses on every hop.</li>
          </ul>
        </Panel>
        <Panel title="03. Role-Based Access Control">
          <ul className="text-slate-600 dark:text-slate-300 space-y-2 list-disc pl-5 leading-relaxed">
            <li><strong className="text-slate-900 dark:text-white">Viewer:</strong> Read projects, assessments, findings, reports, and ask Copilot.</li>
            <li><strong className="text-slate-900 dark:text-white">Engineer:</strong> Create projects, upload archives, run scans, update findings, propose optimizations, and add standards.</li>
            <li><strong className="text-slate-900 dark:text-white">Admin:</strong> Manage workspace settings, team roles, approve/reject optimizations, and delete resources.</li>
            <li><strong className="text-slate-900 dark:text-white">Owner:</strong> Full workspace authority and non-removable ownership.</li>
          </ul>
        </Panel>
        <Panel title="04. Current Release Engines & Boundaries">
          <ul className="text-slate-600 dark:text-slate-300 space-y-2 list-disc pl-5 leading-relaxed">
            <li>Static analysis combines AST parsing via <strong className="text-slate-900 dark:text-white">@babel/parser</strong> (import graphs, cycle detection, complexity, security sinks), deterministic rule checks, and live <strong className="text-slate-900 dark:text-white">OSV.dev</strong> vulnerability lookups.</li>
            <li>Live website assessments run IP-pinned HTTP/DNS/TLS timing, <strong className="text-slate-900 dark:text-white">Playwright headless Chromium</strong> screenshot capture (Desktop, Tablet, Mobile, full-page), and real <strong className="text-slate-900 dark:text-white">axe-core</strong> WCAG auditing.</li>
            <li>Database intelligence inspects schema files, ORM configs, and authenticated telemetry snapshots without requiring raw production DB passwords.</li>
            <li>Continuous APM polling, private GitHub/GitLab tokens, and SMTP email delivery require external environment configuration.</li>
          </ul>
        </Panel>
      </div>
    </div>
  );
}
