import React, { useCallback, useEffect, useState } from 'react';
import {
  Accessibility,
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  Boxes,
  Camera,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Code2,
  CreditCard,
  Database,
  FileText,
  FlaskConical,
  FolderGit2,
  Globe,
  History,
  LayoutDashboard,
  Menu,
  Moon,
  Plug,
  ScrollText,
  Search,
  Settings,
  Shield,
  Sparkles,
  Sun,
  User,
  Users,
  Webhook,
  Wrench,
  X,
  LogOut,
  Zap,
} from 'lucide-react';
import type {
  AppView,
  Assessment,
  AuditEvent,
  Finding,
  NotificationItem,
  OptimizationProposal,
  Project,
  PublicUser,
  ReportDocument,
  VerificationStatus,
  WorkspaceWithRole,
} from './shared/types';
import { apiRequest, setAuthToken } from './lib/api';
import {
  authModeToRoute,
  normalizeRoute,
  resolveAuthRouteGuard,
  type AppRoute,
} from './lib/routing';
import { useOnlineStatus, useServiceWorkerUpdate } from './lib/usePWA';
import {
  ALL_NAV_ITEMS,
  MAIN_NAV_ITEMS,
  WORKSPACE_NAV_ITEMS,
  canAdmin,
  canEdit,
} from './lib/format';
import { AuthView, type AuthMode } from './components/AuthView';
import { LandingPage, type EntryIntent } from './components/LandingPage';
import { CommandPalette } from './components/CommandPalette';
import { FindingDrawer } from './components/FindingDrawer';
import { GlobalStatusStack } from './components/PWAComponents';
import { BrandMark } from './components/ui/BrandMark';
import { NoticeBanner, TableSkeleton } from './components/ui/Primitives';
import { OverviewView } from './components/views/OverviewView';
import { ProjectsView } from './components/views/ProjectsView';
import { AssessmentsView, LiveTestingView } from './components/views/AssessmentsAndLiveViews';
import { FindingsModuleView } from './components/views/FindingsModuleView';
import { CopilotView } from './components/views/CopilotView';
import { OptimizationView } from './components/views/OptimizationView';
import { ReportsView } from './components/views/ReportsView';
import { WorkspaceViews } from './components/views/WorkspaceViews';
import { VisualEvidenceView } from './components/views/VisualEvidenceView';

const NAV_ICONS: Record<AppView, React.ComponentType<{ className?: string }>> = {
  overview: LayoutDashboard,
  projects: FolderGit2,
  assessments: BarChart3,
  'visual-evidence': Camera,
  'code-intelligence': Code2,
  architecture: Boxes,
  'security-center': Shield,
  'performance-lab': Zap,
  'api-intelligence': Webhook,
  'database-intelligence': Database,
  'testing-center': FlaskConical,
  accessibility: Accessibility,
  devops: Wrench,
  'live-testing': Globe,
  'ai-copilot': Bot,
  'optimization-workspace': Sparkles,
  'technical-debt': AlertTriangle,
  monitoring: Activity,
  reports: FileText,
  integrations: Plug,
  standards: CheckSquare,
  team: Users,
  'workspace-settings': Settings,
  usage: CreditCard,
  notifications: Bell,
  'audit-history': History,
  profile: User,
  docs: BookOpen,
};


export default function App() {
  const [dark, setDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('systemoptima_theme') === 'dark';
    } catch {
      return true;
    }
  });
  const [route, setRoute] = useState<AppRoute>(() => {
    try {
      return normalizeRoute(window.location.pathname);
    } catch {
      return '/';
    }
  });
  const [pendingIntent, setPendingIntent] = useState<EntryIntent | null>(null);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [sessionChecking, setSessionChecking] = useState(true);
  const [workspaces, setWorkspaces] = useState<WorkspaceWithRole[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>('');
  const [activeView, setActiveView] = useState<AppView>('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [showNewProjectModal, setShowNewProjectModal] = useState(false);
  const [geminiConfigured, setGeminiConfigured] = useState(true);
  const [smtpConfigured, setSmtpConfigured] = useState(false);
  const [unverifiedPolicy, setUnverifiedPolicy] = useState<'advisory' | 'collaboration' | 'strict'>('advisory');
  const [resendVerifyBusy, setResendVerifyBusy] = useState(false);

  const isOnline = useOnlineStatus();
  const { updateAvailable, applyUpdate, dismissUpdate } = useServiceWorkerUpdate();

  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [findings, setFindings] = useState<Finding[]>([]);
  const [optimizations, setOptimizations] = useState<OptimizationProposal[]>([]);
  const [reports, setReports] = useState<ReportDocument[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  const [loadingWorkspaceData, setLoadingWorkspaceData] = useState(false);
  const [loadedWorkspaceId, setLoadedWorkspaceId] = useState<string>('');
  const [selectedFinding, setSelectedFinding] = useState<Finding | null>(null);
  const [prefillFinding, setPrefillFinding] = useState<Finding | null>(null);
  const [toast, setToast] = useState<{ tone: 'success' | 'error' | 'info'; message: string } | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try {
      localStorage.setItem('systemoptima_theme', dark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [dark]);

  const navigateRoute = useCallback((path: AppRoute, replace = false) => {
    setRoute(path);
    try {
      if (window.location.pathname !== path) {
        if (replace) {
          window.history.replaceState({}, '', path);
        } else {
          window.history.pushState({}, '', path);
        }
      }
      window.scrollTo({ top: 0, behavior: 'auto' });
    } catch {
      // ignore history errors
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setRoute(normalizeRoute(window.location.pathname));
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setRoute(normalizeRoute(window.location.pathname));
        apiRequest<{ authenticated: boolean; user: PublicUser | null }>('/api/auth/session')
          .then((res) => {
            if (!res.authenticated || !res.user) {
              setAuthToken(null);
              setUser(null);
            }
          })
          .catch(() => {
            setAuthToken(null);
            setUser(null);
          });
      }
    };
    window.addEventListener('popstate', onPopState);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, []);

  useEffect(() => {
    const target = resolveAuthRouteGuard({
      route,
      isAuthenticated: Boolean(user),
      sessionChecking,
    });
    if (target) {
      navigateRoute(target, true);
    }
  }, [sessionChecking, user, route, navigateRoute]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (user && route === '/app') {
          setCommandOpen((v) => !v);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user, route]);

  const notify = useCallback((tone: 'success' | 'error' | 'info', message: string) => {
    setToast({ tone, message });
    setTimeout(() => {
      setToast((curr) => (curr?.message === message ? null : curr));
    }, 5000);
  }, []);

  const loadWorkspaces = useCallback(async (preferredId?: string) => {
    const meRes = await apiRequest<{
      user: PublicUser;
      capabilities: {
        geminiConfigured: boolean;
        smtpConfigured?: boolean;
        unverifiedAccountPolicy?: 'advisory' | 'collaboration' | 'strict';
      };
    }>('/api/auth/me');
    setUser(meRes.user);
    setGeminiConfigured(meRes.capabilities.geminiConfigured);
    setSmtpConfigured(Boolean(meRes.capabilities.smtpConfigured));
    const policy = meRes.capabilities.unverifiedAccountPolicy || 'advisory';
    setUnverifiedPolicy(policy);

    if (!meRes.user.emailVerified && policy === 'strict') {
      setWorkspaces([]);
      setActiveWorkspaceId('');
      return;
    }

    const wsRes = await apiRequest<{ workspaces: WorkspaceWithRole[] }>('/api/workspaces');
    setWorkspaces(wsRes.workspaces);
    const chosen =
      preferredId && wsRes.workspaces.some((w) => w.id === preferredId)
        ? preferredId
        : wsRes.workspaces[0]?.id || '';
    setActiveWorkspaceId(chosen);
  }, []);

  // Restore existing HttpOnly cookie session across browser reloads, PWA launches, and TWA reopens
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const initialPath = window.location.pathname.replace(/\/+$/, '') || '/';
        const initialVerifyToken =
          initialPath === '/verify-email'
            ? new URLSearchParams(window.location.search).get('token')?.trim() || ''
            : '';

        const session = await apiRequest<{
          authenticated: boolean;
          user: PublicUser | null;
          capabilities: {
            geminiConfigured: boolean;
            smtpConfigured?: boolean;
            unverifiedAccountPolicy?: 'advisory' | 'collaboration' | 'strict';
          };
        }>('/api/auth/session');
        if (cancelled || !session.authenticated || !session.user) return;

        let resolvedUser = session.user;
        if (initialVerifyToken && !session.user.emailVerified) {
          try {
            const verifyRes = await apiRequest<{ user: PublicUser; message: string }>(
              '/api/auth/verify-email',
              {
                method: 'POST',
                body: JSON.stringify({ token: initialVerifyToken }),
              },
            );
            if (!cancelled && verifyRes.user) {
              resolvedUser = verifyRes.user;
              notify('success', verifyRes.message || 'Email verified successfully.');
            }
          } catch (err) {
            if (!cancelled) {
              notify(
                'error',
                err instanceof Error ? err.message : 'Verification link is invalid or has expired.',
              );
            }
          }
        }

        if (cancelled) return;
        setUser(resolvedUser);
        setGeminiConfigured(session.capabilities.geminiConfigured);
        setSmtpConfigured(Boolean(session.capabilities.smtpConfigured));
        const policy = session.capabilities.unverifiedAccountPolicy || 'advisory';
        setUnverifiedPolicy(policy);
        if (resolvedUser.emailVerified || policy !== 'strict') {
          await loadWorkspaces();
        }
      } catch {
        // No active session or offline
      } finally {
        if (!cancelled) setSessionChecking(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadWorkspaces, notify]);

  const loadWorkspaceData = useCallback(
    async (wsId: string, showSkeleton = false) => {
      if (!wsId) return;
      if (showSkeleton) setLoadingWorkspaceData(true);
      try {
        const [prjRes, asmtRes, fndRes, optRes, rptRes, audRes, ntfRes] = await Promise.all([
          apiRequest<{ projects: Project[] }>(`/api/workspaces/${wsId}/projects`),
          apiRequest<{ assessments: Assessment[] }>(`/api/workspaces/${wsId}/assessments`),
          apiRequest<{ findings: Finding[] }>(`/api/workspaces/${wsId}/findings`),
          apiRequest<{ optimizations: OptimizationProposal[] }>(`/api/workspaces/${wsId}/optimizations`),
          apiRequest<{ reports: ReportDocument[] }>(`/api/workspaces/${wsId}/reports`),
          apiRequest<{ events: AuditEvent[] }>(`/api/workspaces/${wsId}/audit`),
          apiRequest<{ notifications: NotificationItem[] }>(`/api/workspaces/${wsId}/notifications`),
        ]);
        setProjects(prjRes.projects);
        setSelectedProjectId((prev) =>
          prev && prjRes.projects.some((p) => p.id === prev) ? prev : prjRes.projects[0]?.id || '',
        );
        setAssessments(asmtRes.assessments);
        setFindings(fndRes.findings);
        setOptimizations(optRes.optimizations);
        setReports(rptRes.reports);
        setAuditEvents(audRes.events);
        setNotifications(ntfRes.notifications);
        setLoadedWorkspaceId(wsId);
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Failed to load workspace data.');
      } finally {
        setLoadingWorkspaceData(false);
      }
    },
    [notify],
  );

  useEffect(() => {
    if (user && activeWorkspaceId) {
      loadWorkspaceData(activeWorkspaceId, loadedWorkspaceId !== activeWorkspaceId);
    }
  }, [user, activeWorkspaceId, loadedWorkspaceId, loadWorkspaceData]);

  const handleStartWithIntent = (intent: EntryIntent) => {
    if (user) {
      navigateRoute('/app');
      if (intent === 'live') {
        setActiveView('live-testing');
      } else {
        setActiveView('projects');
        setShowNewProjectModal(true);
      }
      return;
    }
    setPendingIntent(intent);
    navigateRoute('/register');
  };

  const handleAuthenticated = async (authedUser: PublicUser, notice?: string) => {
    setUser(authedUser);
    if (pendingIntent === 'live') {
      setActiveView('live-testing');
    } else if (pendingIntent === 'github' || pendingIntent === 'zip') {
      setActiveView('projects');
      setShowNewProjectModal(true);
    } else {
      setActiveView('overview');
    }
    setPendingIntent(null);
    navigateRoute('/app', true);
    await loadWorkspaces();
    if (notice) notify('info', notice);
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // clear client state regardless
    }
    setAuthToken(null);
    setUser(null);
    setPendingIntent(null);
    setWorkspaces([]);
    setActiveWorkspaceId('');
    setLoadedWorkspaceId('');
    setProjects([]);
    setSelectedProjectId('');
    setFindings([]);
    setAssessments([]);
    setOptimizations([]);
    setReports([]);
    setAuditEvents([]);
    setNotifications([]);
    setSelectedFinding(null);
    setPrefillFinding(null);
    navigateRoute('/', true);
  };

  const handleUpdateFindingStatus = async (findingId: string, status: VerificationStatus) => {
    if (!activeWorkspaceId) return;
    try {
      const res = await apiRequest<{ finding: Finding }>(
        `/api/workspaces/${activeWorkspaceId}/findings/${findingId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ verificationStatus: status }),
        },
      );
      setFindings((prev) => prev.map((f) => (f.id === findingId ? res.finding : f)));
      setSelectedFinding(res.finding);
      await loadWorkspaceData(activeWorkspaceId);
      notify('success', `Finding ${res.finding.code} updated to ${status.replace('_', ' ')}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not update finding status.');
    }
  };

  const globalOverlays = (
    <GlobalStatusStack
      isOnline={isOnline}
      updateAvailable={updateAvailable}
      onReloadUpdate={() => {
        void applyUpdate();
      }}
      onDismissUpdate={dismissUpdate}
    />
  );

  if (sessionChecking) {
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center p-6 so-canvas">
        <div className="flex items-center gap-2.5 text-sm font-bold tracking-tight text-slate-900 dark:text-white mb-4">
          <BrandMark />
          <span>SYSTEMOPTIMA</span>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Checking session…
        </p>
        {globalOverlays}
      </div>
    );
  }

  if (!user) {
    if (route === '/') {
      return (
        <>
          <LandingPage
            dark={dark}
            isAuthenticated={false}
            onToggleDark={() => setDark((d) => !d)}
            onNavigateRoute={(path) => navigateRoute(path)}
            onStartWithIntent={handleStartWithIntent}
            onOpenWorkspace={() => navigateRoute('/app')}
          />
          {globalOverlays}
        </>
      );
    }

    const authMode: AuthMode =
      route === '/register'
        ? 'register'
        : route === '/reset-password'
          ? 'reset'
          : route === '/verify-email'
            ? 'verify'
            : 'login';
    return (
      <>
        <AuthView
          mode={authMode}
          dark={dark}
          onToggleDark={() => setDark((d) => !d)}
          onChangeMode={(next) => navigateRoute(authModeToRoute(next))}
          onBackHome={() => navigateRoute('/')}
          onAuthenticated={handleAuthenticated}
        />
        {globalOverlays}
      </>
    );
  }

  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId) || workspaces[0];
  const selectedProject = projects.find((p) => p.id === selectedProjectId) || projects[0] || null;
  const userCanEdit = activeWorkspace ? canEdit(activeWorkspace.memberRole) : false;
  const userCanAdmin = activeWorkspace ? canAdmin(activeWorkspace.memberRole) : false;
  const unreadCount = notifications.filter((n) => !n.read).length;
  const currentNavMeta = ALL_NAV_ITEMS.find((n) => n.id === activeView);

  const groupedMainNav = [
    { label: 'Core', items: MAIN_NAV_ITEMS.filter((i) => i.group === 'Core') },
    { label: 'Intelligence', items: MAIN_NAV_ITEMS.filter((i) => i.group === 'Intelligence') },
    { label: 'Improve & Govern', items: MAIN_NAV_ITEMS.filter((i) => i.group === 'Improve & Govern') },
  ];

  const findingModuleViews: AppView[] = [
    'code-intelligence',
    'architecture',
    'security-center',
    'performance-lab',
    'api-intelligence',
    'database-intelligence',
    'testing-center',
    'accessibility',
    'devops',
    'technical-debt',
  ];

  const showProjectSwitcher = projects.length > 0 && activeView !== 'projects' && activeView !== 'docs';

  const initials = (user.fullName || user.email)
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  const renderNavLink = (item: { id: AppView; label: string }) => {
    const Icon = NAV_ICONS[item.id] || ScrollText;
    const active = activeView === item.id;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => {
          setActiveView(item.id);
          setMobileMenuOpen(false);
        }}
        title={sidebarCollapsed ? item.label : undefined}
        className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-md text-[13px] font-medium border transition-colors cursor-pointer ${
          active
            ? 'bg-blue-50 text-blue-700 border-blue-200/70 dark:bg-[#132342] dark:text-blue-300 dark:border-blue-500/25'
            : 'border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-[#96aac7] dark:hover:bg-[#111c30] dark:hover:text-slate-100'
        }`}
      >
        <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-blue-600 dark:text-blue-400' : 'opacity-80'}`} />
        {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
        {!sidebarCollapsed && item.id === 'notifications' && unreadCount > 0 && (
          <span className="ml-auto font-mono text-[11px] tabular-nums font-semibold text-blue-600 dark:text-blue-400">
            {unreadCount}
          </span>
        )}
      </button>
    );
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white dark:bg-[#09101f]">
      <div className="h-14 px-4 flex items-center justify-between border-b so-border shrink-0">
        <div className="flex items-center gap-2.5 text-sm font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap min-w-0">
          <BrandMark />
          {!sidebarCollapsed && <span className="truncate">SYSTEMOPTIMA</span>}
        </div>
        <button
          type="button"
          onClick={() => setSidebarCollapsed((c) => !c)}
          aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="hidden lg:inline-flex p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-[#111c30] cursor-pointer"
        >
          {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-[#111c30] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {!sidebarCollapsed && activeWorkspace && (
        <div className="px-3 py-3 border-b so-border">
          <label htmlFor="ws-switcher" className="block px-1 text-[11px] font-medium text-slate-500 dark:text-[#7c92b3] mb-1">
            Workspace
          </label>
          <select
            id="ws-switcher"
            value={activeWorkspaceId}
            onChange={(e) => setActiveWorkspaceId(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs font-medium bg-slate-50 dark:bg-[#0d1628] border so-border rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
          >
            {workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} ({w.memberRole})
              </option>
            ))}
          </select>
        </div>
      )}

      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5" aria-label="Primary navigation">
        {groupedMainNav.map((group) => (
          <div key={group.label}>
            {!sidebarCollapsed && (
              <p className="px-2.5 mb-1.5 text-[11px] font-medium text-slate-400 dark:text-[#6e83a3]">
                {group.label}
              </p>
            )}
            <div className="space-y-0.5">{group.items.map(renderNavLink)}</div>
          </div>
        ))}

        <div className="pt-3 border-t so-border">
          {!sidebarCollapsed && (
            <p className="px-2.5 mb-1.5 text-[11px] font-medium text-slate-400 dark:text-[#6e83a3]">
              Workspace
            </p>
          )}
          <div className="space-y-0.5">{WORKSPACE_NAV_ITEMS.map(renderNavLink)}</div>
        </div>
      </nav>

      <div className="px-3 py-3 border-t so-border shrink-0 space-y-1.5">
        {!sidebarCollapsed && (
          <button
            type="button"
            onClick={() => {
              setActiveView('profile');
              setMobileMenuOpen(false);
            }}
            className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-[#111c30] text-left transition-colors cursor-pointer"
          >
            <span className="w-7 h-7 rounded-md bg-slate-200 dark:bg-[#182742] text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center shrink-0">
              {initials}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                {user.fullName}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-[#7c92b3] truncate">
                {activeWorkspace?.memberRole || 'member'}
              </p>
            </div>
          </button>
        )}
        <button
          type="button"
          onClick={handleLogout}
          title="Sign out"
          className="w-full flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-md text-xs font-medium text-slate-600 dark:text-[#96aac7] hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950/30 dark:hover:text-red-300 cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5 shrink-0" />
          {!sidebarCollapsed && <span>Sign out</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-[100dvh] flex overflow-x-clip so-canvas">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 border-r so-border sticky top-0 h-screen transition-[width] duration-150 ${
          sidebarCollapsed ? 'w-16' : 'w-[248px]'
        }`}
      >
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 max-w-[85vw] h-full border-r so-border shadow-2xl">
            {sidebarContent}
          </div>
          <div
            className="flex-1 bg-slate-950/60 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 sticky top-0 z-30 bg-white/95 dark:bg-[#09101f]/95 backdrop-blur-sm border-b so-border px-4 lg:px-6 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#111c30] cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-[#8ea1bf] truncate">
              <span className="hidden sm:inline truncate">{activeWorkspace?.name || 'Workspace'}</span>
              <span className="hidden sm:inline opacity-60" aria-hidden="true">/</span>
              <span className="font-semibold text-slate-900 dark:text-white truncate">
                {currentNavMeta?.label || 'Overview'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {showProjectSwitcher && (
              <div className="hidden md:flex items-center">
                <label htmlFor="header-project-switcher" className="sr-only">
                  Scope view to project
                </label>
                <select
                  id="header-project-switcher"
                  value={selectedProject?.id || ''}
                  onChange={(e) => setSelectedProjectId(e.target.value)}
                  className="max-w-[180px] px-2.5 py-1.5 text-xs font-medium bg-slate-50 dark:bg-[#0d1628] border so-border rounded-md text-slate-700 dark:text-slate-200 focus:outline-none focus:border-blue-500"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              aria-label="Open global search and command palette"
              className="flex items-center gap-2 px-3 py-1.5 text-xs text-slate-500 dark:text-[#8ea1bf] bg-slate-100 dark:bg-[#111c30] border border-transparent hover:border-slate-300 dark:hover:border-[#24344f] hover:text-slate-900 dark:hover:text-white rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Search</span>
              <span className="hidden md:inline font-mono text-[10px] opacity-70">⌘K</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveView('notifications')}
              aria-label={`Notifications (${unreadCount} unread)`}
              className="relative min-w-[38px] min-h-[38px] inline-flex items-center justify-center rounded-md border so-border text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#111c30] transition-colors cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-blue-600 text-white text-[10px] font-mono font-semibold flex items-center justify-center tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
              className="min-w-[38px] min-h-[38px] inline-flex items-center justify-center rounded-md border so-border text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#111c30] transition-colors cursor-pointer"
            >
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1440px] w-full mx-auto">
          {toast && (
            <div className="mb-5 no-print">
              <NoticeBanner
                tone={toast.tone}
                message={toast.message}
                onDismiss={() => setToast(null)}
              />
            </div>
          )}

          {!user.emailVerified && unverifiedPolicy !== 'strict' && (
            <div className="mb-5 no-print flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-lg border border-amber-500/25 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-200">
              <span>
                <strong className="font-semibold">Email unverified ({user.email}):</strong>{' '}
                {smtpConfigured
                  ? 'Verify your email address to unlock team invitations and team workspaces.'
                  : 'SMTP delivery is not configured on this server yet.'}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                {smtpConfigured && (
                  <button
                    type="button"
                    disabled={resendVerifyBusy}
                    onClick={async () => {
                      setResendVerifyBusy(true);
                      try {
                        const res = await apiRequest<{ message: string }>(
                          '/api/auth/resend-verification',
                          {
                            method: 'POST',
                            body: JSON.stringify({ email: user.email }),
                          },
                        );
                        notify('info', res.message || 'Verification email sent.');
                      } catch (err) {
                        notify(
                          'error',
                          err instanceof Error ? err.message : 'Failed to send verification email.',
                        );
                      } finally {
                        setResendVerifyBusy(false);
                      }
                    }}
                    className="px-2.5 py-1 rounded-md font-medium bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-60 cursor-pointer"
                  >
                    {resendVerifyBusy ? 'Sending…' : 'Resend verification email'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveView('profile')}
                  className="px-2.5 py-1 rounded-md font-medium border border-amber-500/30 hover:bg-amber-500/10 cursor-pointer"
                >
                  Profile
                </button>
              </div>
            </div>
          )}

          {!user.emailVerified && unverifiedPolicy === 'strict' ? (
            <div className="max-w-lg mx-auto my-12 so-card rounded-xl p-6 space-y-4">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                Verify your email address to continue
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                This environment enforces strict email verification before accessing workspaces. Check the verification link sent to{' '}
                <strong className="text-slate-900 dark:text-white">{user.email}</strong> or request a fresh link below.
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-2">
                <button
                  type="button"
                  disabled={resendVerifyBusy}
                  onClick={async () => {
                    setResendVerifyBusy(true);
                    try {
                      const res = await apiRequest<{ message: string }>(
                        '/api/auth/resend-verification',
                        {
                          method: 'POST',
                          body: JSON.stringify({ email: user.email }),
                        },
                      );
                      notify('info', res.message || 'Verification email requested.');
                    } catch (err) {
                      notify(
                        'error',
                        err instanceof Error ? err.message : 'Failed to send verification email.',
                      );
                    } finally {
                      setResendVerifyBusy(false);
                    }
                  }}
                  className="px-3.5 py-2 rounded-md text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
                >
                  {resendVerifyBusy ? 'Sending…' : 'Resend verification email'}
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="px-3.5 py-2 rounded-md text-xs font-medium border so-border text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#111c30] cursor-pointer"
                >
                  Sign Out
                </button>
              </div>
            </div>
          ) : !activeWorkspace || loadingWorkspaceData ? (
            <TableSkeleton rows={6} />
          ) : activeView === 'overview' ? (
            <OverviewView
              projects={projects}
              selectedProject={selectedProject}
              assessments={assessments}
              findings={findings}
              optimizations={optimizations}
              auditEvents={auditEvents}
              canEdit={userCanEdit}
              onNavigate={setActiveView}
              onSelectProject={setSelectedProjectId}
              onSelectFinding={setSelectedFinding}
              onOpenNewProject={() => {
                setActiveView('projects');
                setShowNewProjectModal(true);
              }}
            />
          ) : activeView === 'projects' ? (
            <ProjectsView
              workspaceId={activeWorkspace.id}
              projects={projects}
              selectedProject={selectedProject}
              canEdit={userCanEdit}
              canAdmin={userCanAdmin}
              showNewModal={showNewProjectModal}
              onSetShowNewModal={setShowNewProjectModal}
              onSelectProject={setSelectedProjectId}
              onRefresh={async () => {
                await loadWorkspaces(activeWorkspace.id);
                await loadWorkspaceData(activeWorkspace.id);
              }}
              onNavigate={setActiveView}
              onNotify={notify}
            />
          ) : activeView === 'assessments' ? (
            <AssessmentsView
              workspaceId={activeWorkspace.id}
              assessments={assessments}
              projects={projects}
              canEdit={userCanEdit}
              onRefresh={() => loadWorkspaceData(activeWorkspace.id)}
              onNotify={notify}
            />
          ) : activeView === 'visual-evidence' ? (
            <VisualEvidenceView
              workspaceId={activeWorkspace.id}
              selectedProject={selectedProject}
              onNavigate={setActiveView}
              onNotify={notify}
            />
          ) : activeView === 'live-testing' ? (
            <LiveTestingView
              workspaceId={activeWorkspace.id}
              projects={projects}
              selectedProject={selectedProject}
              canEdit={userCanEdit}
              onSelectProject={setSelectedProjectId}
              onRefresh={() => loadWorkspaceData(activeWorkspace.id)}
              onNotify={notify}
            />
          ) : findingModuleViews.includes(activeView) ? (
            <FindingsModuleView
              view={activeView}
              selectedProject={selectedProject}
              findings={findings}
              onSelectFinding={setSelectedFinding}
              onNavigate={setActiveView}
            />
          ) : activeView === 'ai-copilot' ? (
            <CopilotView
              workspaceId={activeWorkspace.id}
              projects={projects}
              selectedProject={selectedProject}
              geminiConfigured={geminiConfigured}
              onSelectProject={setSelectedProjectId}
              onNotify={notify}
            />
          ) : activeView === 'optimization-workspace' ? (
            <OptimizationView
              workspaceId={activeWorkspace.id}
              projects={projects}
              optimizations={optimizations}
              prefillFinding={prefillFinding}
              canEdit={userCanEdit}
              canAdmin={userCanAdmin}
              onClearPrefill={() => setPrefillFinding(null)}
              onRefresh={() => loadWorkspaceData(activeWorkspace.id)}
              onNotify={notify}
            />
          ) : activeView === 'reports' ? (
            <ReportsView
              workspaceId={activeWorkspace.id}
              projects={projects}
              selectedProject={selectedProject}
              reports={reports}
              canEdit={userCanEdit}
              canAdmin={userCanAdmin}
              onSelectProject={setSelectedProjectId}
              onRefresh={() => loadWorkspaceData(activeWorkspace.id)}
              onNotify={notify}
            />
          ) : (
            <WorkspaceViews
              view={activeView}
              workspace={activeWorkspace}
              user={user}
              projects={projects}
              auditEvents={auditEvents}
              notifications={notifications}
              canEdit={userCanEdit}
              canAdmin={userCanAdmin}
              onNavigate={setActiveView}
              onRefresh={async () => {
                await loadWorkspaces(activeWorkspace.id);
                await loadWorkspaceData(activeWorkspace.id);
              }}
              onNotify={notify}
              onUserUpdated={setUser}
              onWorkspaceCreated={async (newId) => {
                await loadWorkspaces(newId);
                await loadWorkspaceData(newId);
              }}
              onLogout={handleLogout}
              smtpConfigured={smtpConfigured}
            />
          )}
        </main>
      </div>

      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        onNavigate={setActiveView}
        projects={projects}
        findings={findings}
        onSelectProject={setSelectedProjectId}
        onSelectFinding={setSelectedFinding}
        onNewProject={() => {
          setActiveView('projects');
          setShowNewProjectModal(true);
        }}
        onToggleTheme={() => setDark((d) => !d)}
        canEdit={userCanEdit}
      />

      <FindingDrawer
        finding={selectedFinding}
        projectName={
          selectedFinding
            ? projects.find((p) => p.id === selectedFinding.projectId)?.name || 'Project'
            : ''
        }
        canEdit={userCanEdit}
        onClose={() => setSelectedFinding(null)}
        onUpdateStatus={handleUpdateFindingStatus}
        onProposeOptimization={(finding) => {
          setPrefillFinding(finding);
          setActiveView('optimization-workspace');
        }}
      />
      {globalOverlays}
    </div>
  );
}
