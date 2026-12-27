import type { AppView, FindingSeverity, OptimizationStage, WorkspaceRole } from '../shared/types';

export interface NavItem {
  id: AppView;
  label: string;
  group: 'Core' | 'Intelligence' | 'Improve & Govern' | 'Workspace';
  description: string;
}

export const MAIN_NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', group: 'Core', description: 'Portfolio summary, scorecards, and recent activity' },
  { id: 'projects', label: 'Projects', group: 'Core', description: 'Manage repositories, ZIP archives, and live URLs' },
  { id: 'assessments', label: 'Assessments', group: 'Core', description: 'Historical discovery, static, and live runs' },
  { id: 'visual-evidence', label: 'Visual Evidence', group: 'Core', description: 'Captured screenshots, waterfalls, and architecture graphs' },
  { id: 'code-intelligence', label: 'Code Intelligence', group: 'Intelligence', description: 'Language inventory, module metrics, and code quality findings' },
  { id: 'architecture', label: 'Architecture', group: 'Intelligence', description: 'Module breakdown, manifests, and structural evidence' },
  { id: 'security-center', label: 'Security Center', group: 'Intelligence', description: 'Secret exposure, insecure patterns, and security posture' },
  { id: 'performance-lab', label: 'Performance Lab', group: 'Intelligence', description: 'Blocking I/O patterns and live HTTP latency' },
  { id: 'api-intelligence', label: 'API Intelligence', group: 'Intelligence', description: 'Detected HTTP routes and CORS findings' },
  { id: 'database-intelligence', label: 'Database Intelligence', group: 'Intelligence', description: 'Schema artifacts and SQL safety findings' },
  { id: 'testing-center', label: 'Testing Center', group: 'Intelligence', description: 'Test directories, frameworks, and coverage signals' },
  { id: 'accessibility', label: 'Accessibility & SEO', group: 'Intelligence', description: 'WCAG axe-core violations, HTML checks, and SEO metadata' },
  { id: 'devops', label: 'DevOps & Deployment', group: 'Intelligence', description: 'CI workflows, Docker hardening, and lockfile checks' },
  { id: 'live-testing', label: 'Live Application Testing', group: 'Intelligence', description: 'Safe read-only HTTP, TLS, headers, browser & axe checks' },
  { id: 'ai-copilot', label: 'AI Engineering Copilot', group: 'Improve & Govern', description: 'Project-grounded engineering Q&A assistant' },
  { id: 'optimization-workspace', label: 'Optimization Workspace', group: 'Improve & Govern', description: 'Approval-based remediation workflow' },
  { id: 'technical-debt', label: 'Technical Debt', group: 'Improve & Govern', description: 'Duplication, large modules, and inline debt markers' },
  { id: 'monitoring', label: 'Monitoring & Alerts', group: 'Improve & Govern', description: 'On-demand health status and alert configuration' },
  { id: 'reports', label: 'Reports', group: 'Improve & Govern', description: 'Technical and executive reports with PDF/Markdown export' },
  { id: 'integrations', label: 'Integrations', group: 'Improve & Govern', description: 'Connected providers and configuration status' },
  { id: 'standards', label: 'Engineering Standards', group: 'Improve & Govern', description: 'Workspace rules and quality policies' },
  { id: 'team', label: 'Team & Collaboration', group: 'Improve & Govern', description: 'Workspace members, invitations, and RBAC roles' },
];

export const WORKSPACE_NAV_ITEMS: NavItem[] = [
  { id: 'workspace-settings', label: 'Workspace Settings', group: 'Workspace', description: 'Name, description, and workspace creation' },
  { id: 'usage', label: 'Usage & Plan', group: 'Workspace', description: 'Workspace storage counts and engine limits' },
  { id: 'notifications', label: 'Notifications', group: 'Workspace', description: 'Assessment alerts and critical findings' },
  { id: 'audit-history', label: 'Audit History', group: 'Workspace', description: 'Security and administrative action trail' },
  { id: 'profile', label: 'Profile & Security', group: 'Workspace', description: 'Account identity, password reset, and session' },
  { id: 'docs', label: 'Documentation', group: 'Workspace', description: 'Platform methodology, security model, and guides' },
];

export const ALL_NAV_ITEMS: NavItem[] = [...MAIN_NAV_ITEMS, ...WORKSPACE_NAV_ITEMS];

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatRelativeDate(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const diffMs = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diffMs / 60_000);
  if (min < 1) return 'Just now';
  if (min < 60) return `${min}m ago`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

export function severityTextClass(severity: FindingSeverity): string {
  switch (severity) {
    case 'critical':
      return 'text-red-700 dark:text-red-400 font-semibold';
    case 'high':
      return 'text-orange-700 dark:text-orange-400 font-semibold';
    case 'medium':
      return 'text-amber-700 dark:text-amber-400 font-medium';
    case 'low':
      return 'text-sky-700 dark:text-sky-400 font-medium';
    default:
      return 'text-slate-600 dark:text-slate-400';
  }
}

export function severityLabel(severity: FindingSeverity): string {
  return severity.charAt(0).toUpperCase() + severity.slice(1);
}

export function stageLabel(stage: OptimizationStage): string {
  return stage
    .split('_')
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
    .join(' ');
}

export function moduleCategoryLabel(cat: string): string {
  switch (cat) {
    case 'architecture': return 'Architecture';
    case 'code_refactoring': return 'Code & Refactoring';
    case 'frontend_web': return 'Frontend & Web';
    case 'backend_api': return 'Backend & API';
    case 'database_query': return 'Database & Query';
    case 'api_integration': return 'API & Integration';
    case 'performance': return 'Performance & Caching';
    case 'security_hardening': return 'Security Hardening';
    case 'infrastructure_cloud': return 'Infrastructure & Cloud';
    case 'devops_cicd': return 'DevOps & CI/CD';
    case 'scalability_reliability': return 'Reliability & Scalability';
    case 'testing_quality': return 'Testing & Quality';
    case 'ux_accessibility': return 'UX & Accessibility';
    case 'technical_debt': return 'Technical Debt & Maintainability';
    case 'cross_domain_root_cause': return 'Cross-Domain & Root-Cause';
    case 'architecture_dependency': return 'Architecture & Dependency';
    case 'memory_resource': return 'Memory & Resource';
    case 'build_deployment': return 'Build & Deployment';
    default: return 'General Optimization';
  }
}


export function scoreColorClass(score: number | null): string {
  if (score === null) return 'text-slate-400 dark:text-slate-500';
  if (score >= 85) return 'text-emerald-700 dark:text-emerald-400';
  if (score >= 65) return 'text-amber-700 dark:text-amber-400';
  return 'text-red-700 dark:text-red-400';
}

export function canEdit(role: WorkspaceRole): boolean {
  return role === 'owner' || role === 'admin' || role === 'engineer';
}

export function canAdmin(role: WorkspaceRole): boolean {
  return role === 'owner' || role === 'admin';
}
