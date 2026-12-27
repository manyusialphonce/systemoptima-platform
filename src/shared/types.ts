export type WorkspaceRole = 'owner' | 'admin' | 'engineer' | 'viewer';

export type ProjectSourceType =
  | 'github'
  | 'gitlab'
  | 'zip'
  | 'live_url'
  | 'live_system'
  | 'api'
  | 'monitoring_agent'
  | 'hybrid'
  | 'manual';

export type ProjectStatus = 'active' | 'archived';

export type AssessmentType =
  | 'discovery'
  | 'static'
  | 'live'
  | 'api'
  | 'performance_load'
  | 'runtime_telemetry'
  | 'full';

export type AssessmentStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export type FindingSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export type FindingCategory =
  | 'security'
  | 'code_quality'
  | 'architecture'
  | 'performance'
  | 'reliability'
  | 'maintainability'
  | 'testing'
  | 'devops'
  | 'api'
  | 'database'
  | 'live_web'
  | 'accessibility'
  | 'technical_debt';

export type VerificationStatus =
  | 'detected'
  | 'analyzed'
  | 'recommended'
  | 'approved'
  | 'fixed'
  | 'verified'
  | 'unverified'
  | 'needs_review'
  | 'resolved'
  | 'dismissed'
  | 'reopened';

export type EvidenceBasis = 'observed' | 'inferred' | 'unavailable' | 'not_tested';

export type ConfidenceLevel = 'high' | 'medium' | 'low';

export type OptimizationStage =
  | 'discover'
  | 'understand'
  | 'baseline'
  | 'analyze'
  | 'profile'
  | 'diagnose'
  | 'prioritize'
  | 'propose'
  | 'in_review'
  | 'approved'
  | 'applied_isolated'
  | 'testing'
  | 'benchmarked'
  | 'verified'
  | 'accepted'
  | 'rolled_back'
  | 'rejected'
  | 'documented'
  | 'monitored'
  | 'improved'
  // Compatibility aliases
  | 'detected'
  | 'analyzed'
  | 'recommended'
  | 'implemented';

export interface UserRecord {
  id: string;
  email: string;
  fullName: string;
  passwordHash: string;
  passwordSalt: string;
  emailVerified: boolean;
  emailVerificationToken: string | null;
  emailVerificationExpiresAt: string | null;
  resetToken: string | null;
  resetTokenExpiresAt: string | null;
  role: 'user';
  title: string;
  tokenVersion?: number;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface PublicUser {
  id: string;
  email: string;
  fullName: string;
  emailVerified: boolean;
  title: string;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  type: 'personal' | 'team';
  description: string;
  ownerId: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceMember {
  id: string;
  workspaceId: string;
  userId: string;
  email: string;
  fullName: string;
  role: WorkspaceRole;
  joinedAt: string;
}

export interface WorkspaceWithRole extends Workspace {
  memberRole: WorkspaceRole;
  memberCount: number;
  projectCount: number;
}

export interface DetectedItem {
  name: string;
  version?: string;
  category: string;
  confidence: ConfidenceLevel;
  evidence: string[];
}

export interface DependencyItem {
  name: string;
  version: string;
  scope: 'runtime' | 'dev' | 'peer' | 'optional' | 'unknown';
  manifest: string;
  ecosystem: string;
}

export interface ProjectDiscovery {
  analyzedAt: string;
  sourceLabel: string;
  totalFilesScanned: number;
  totalFilesSkipped: number;
  totalBytesAnalyzed: number;
  totalLinesOfCode: number;
  languages: { name: string; fileCount: number; lines: number; sharePct: number }[];
  frameworks: DetectedItem[];
  packageManagers: DetectedItem[];
  buildSystems: DetectedItem[];
  testFrameworks: DetectedItem[];
  testDirectories: string[];
  configFiles: string[];
  containerFiles: string[];
  ciFiles: string[];
  manifests: string[];
  modules: { name: string; path: string; fileCount: number; lines: number }[];
  apiRoutesDetected: { method: string; path: string; file: string; line: number }[];
  databaseArtifacts: { kind: string; file: string; detail: string }[];
  dependencies: DependencyItem[];
  warnings: string[];
}

export interface Project {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  sourceType: ProjectSourceType;
  repositoryUrl: string | null;
  liveUrl: string | null;
  branch: string;
  status: ProjectStatus;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  lastAssessedAt: string | null;
  discovery: ProjectDiscovery | null;
  latestScorecard: EngineeringScorecard | null;
  latestLiveCheck: LiveCheckSummary | null;
  latestArchitecture?: ArchitectureArtifact | null;
  latestApiInspection?: ApiInspectionSummary | null;
  latestTelemetry?: TelemetrySnapshot | null;
  sourceSnapshotMeta: {
    fileCount: number;
    capturedAt: string;
    origin: string;
  } | null;
}

export interface Finding {
  id: string;
  code: string;
  workspaceId: string;
  projectId: string;
  assessmentId: string;
  title: string;
  description: string;
  severity: FindingSeverity;
  category: FindingCategory;
  file: string | null;
  line: number | null;
  evidence: string;
  rootCause: string;
  remediation: string;
  confidence: ConfidenceLevel;
  verificationStatus: VerificationStatus;
  engine: string;
  estimatedEffort: 'small' | 'medium' | 'large';
  cwe?: string | null;
  owasp?: string | null;
  evidenceBasis?: EvidenceBasis;
  howDetected?: string | null;
  whyItMatters?: string | null;
  reproductionSteps?: string | null;
  verifySteps?: string | null;
  statusHistory?: { status: VerificationStatus; actor: string; note: string; at: string }[];
  createdAt: string;
  updatedAt: string;
}

export interface ScorecardDimension {
  key:
    | 'code_quality'
    | 'architecture'
    | 'security'
    | 'performance'
    | 'reliability'
    | 'maintainability'
    | 'testing'
    | 'accessibility'
    | 'operational_readiness'
    | 'scalability_readiness';
  label: string;
  score: number | null; // null means unassessed (insufficient evidence)
  assessed: boolean;
  confidence: ConfidenceLevel | 'none';
  evidenceCount: number;
  checksPassed?: number;
  checksFailed?: number;
  checksSkipped?: number;
  basis?: EvidenceBasis;
  summary: string;
  deductions: { reason: string; points: number }[];
}

export interface EngineeringScorecard {
  computedAt: string;
  methodologyVersion: string;
  overallScore: number | null;
  evidenceCoveragePct: number;
  assessmentConfidence: ConfidenceLevel | 'none';
  dimensions: ScorecardDimension[];
  unassessedAreas: string[];
  criticalBlockers: number;
  findingCounts: Record<FindingSeverity, number>;
}

export interface HeaderCheck {
  name: string;
  present: boolean;
  value: string | null;
  recommendation: string;
  severityIfMissing: FindingSeverity;
}

export interface RedirectHop {
  url: string;
  status: number;
  location: string | null;
  latencyMs: number;
}

export interface EndpointCheck {
  path: string;
  status: number | null;
  accessible: boolean;
  contentType: string | null;
  latencyMs: number;
  note: string;
}

export interface BrokenLinkCheck {
  url: string;
  status: number | null;
  ok: boolean;
  note: string;
}

export interface TlsInfo {
  protocol: string | null;
  authorized: boolean;
  authorizationError: string | null;
  issuer: string | null;
  subject: string | null;
  validFrom: string | null;
  validTo: string | null;
  daysRemaining: number | null;
}

export interface DnsResolutionInfo {
  host: string;
  ipv4: string[];
  ipv6: string[];
  durationMs: number;
  error: string | null;
}

export interface RequestTimingBreakdown {
  dnsMs: number | null;
  tcpMs: number | null;
  tlsMs: number | null;
  ttfbMs: number | null;
  transferMs: number | null;
  totalMs: number;
}

export interface CookieSecurityCheck {
  name: string;
  secure: boolean;
  httpOnly: boolean;
  sameSite: string | null;
  issues: string[];
}

export interface SeoMetadataInfo {
  title: string | null;
  metaDescription: string | null;
  canonical: string | null;
  robotsMeta: string | null;
  ogTitle: string | null;
  ogDescription: string | null;
  ogImage: string | null;
  twitterCard: string | null;
  hasRobotsTxt: boolean;
  hasSitemapXml: boolean;
  sitemapUrlCount: number | null;
  h1Count: number;
}

export interface AccessibilityCheckSummary {
  htmlLang: string | null;
  hasViewportMeta: boolean;
  imagesTotal: number;
  imagesMissingAlt: number;
  inputsTotal: number;
  inputsMissingLabel: number;
  buttonsMissingText: number;
  linksMissingText: number;
  headingOrderIssues: number;
  landmarkCount: number;
  checksPassed: number;
  checksFailed: number;
  basis: EvidenceBasis;
}

export interface SampledResource {
  url: string;
  kind: 'script' | 'stylesheet' | 'image';
  status: number | null;
  bytes: number | null;
  contentType: string | null;
  durationMs: number;
}

export interface ResourceBreakdown {
  scripts: number;
  stylesheets: number;
  images: number;
  fonts: number;
  totalInlineBytes: number;
  sampledExternal: SampledResource[];
  totalSampledBytes: number;
}

export interface AxeViolationSummary {
  id: string;
  impact: string | null;
  help: string;
  description: string;
  helpUrl: string;
  tags: string[];
  nodes: { target: string[]; html: string; failureSummary: string | null }[];
}

export interface BrowserNetworkResource {
  url: string;
  initiatorType: string;
  durationMs: number;
  transferSizeBytes: number;
  encodedBodySizeBytes: number;
  startTimeMs: number;
  responseStatus: number | null;
}

export interface BrowserInspectionResult {
  available: boolean;
  engine: string | null;
  reason: string | null;
  checkedAt: string;
  attemptedPaths: string[];
  consoleErrors: { level: string; message: string; source?: string }[];
  failedRequests: { url: string; status: number | null; error: string }[];
  webVitals: {
    lcpMs: number | null;
    cls: number | null;
    inpMs: number | null;
    domContentLoadedMs: number | null;
    loadEventMs: number | null;
  };
  responsiveIssues: { viewport: string; scrollWidth: number; innerWidth: number; overflowPx: number }[];
  capturedViewports: string[];
  axeViolations?: AxeViolationSummary[];
  axePassesCount?: number;
  axeIncompleteCount?: number;
  networkResources?: BrowserNetworkResource[];
  transferBytes?: {
    html: number;
    script: number;
    css: number;
    image: number;
    other: number;
    total: number;
  };
}

export interface LiveCheckSummary {
  checkedAt: string;
  targetUrl: string;
  finalUrl: string;
  reachable: boolean;
  statusCode: number | null;
  statusText: string | null;
  totalLatencyMs: number;
  ttfbMs: number | null;
  contentType: string | null;
  contentLengthBytes: number;
  pageTitle: string | null;
  redirectChain: RedirectHop[];
  tls: TlsInfo | null;
  securityHeaders: HeaderCheck[];
  publicEndpointChecks: EndpointCheck[];
  brokenLinkChecks: BrokenLinkCheck[];
  externalLinkChecks?: BrokenLinkCheck[];
  dns?: DnsResolutionInfo | null;
  timings?: RequestTimingBreakdown | null;
  cookies?: CookieSecurityCheck[];
  corsCheck?: { allowOrigin: string | null; allowCredentials: string | null; insecureCombination: boolean };
  seo?: SeoMetadataInfo | null;
  accessibility?: AccessibilityCheckSummary | null;
  resources?: ResourceBreakdown | null;
  browserInspection?: BrowserInspectionResult | null;
  errors: string[];
}

export type ScanStageStatus = 'pending' | 'running' | 'completed' | 'failed' | 'skipped' | 'cancelled';

export interface ScanStage {
  key: string;
  label: string;
  status: ScanStageStatus;
  startedAt: string | null;
  completedAt: string | null;
  durationMs: number | null;
  detail: string | null;
}

export interface ScanLogEntry {
  at: string;
  level: 'info' | 'warning' | 'error';
  stage: string;
  message: string;
}

export interface ApiEndpointObservation {
  method: string;
  path: string;
  summary: string | null;
  authRequired: boolean;
  parametersCount: number;
  source: 'openapi' | 'graphql' | 'probe' | 'source';
}

export interface ApiStatusProbe {
  method: string;
  url: string;
  status: number | null;
  durationMs: number;
  contentType: string | null;
  corsAllowOrigin: string | null;
  rateLimitHeader: string | null;
  authChallenge: string | null;
  error: string | null;
}

export interface ApiInspectionSummary {
  inspectedAt: string;
  targetUrl: string;
  specUrl: string | null;
  specFormat: string | null;
  apiTitle: string | null;
  apiVersion: string | null;
  endpointCount: number;
  endpoints: ApiEndpointObservation[];
  graphql: {
    endpoint: string;
    introspectionEnabled: boolean;
    queryType: string | null;
    mutationType: string | null;
    typeCount: number | null;
    sampleTypes: string[];
    error: string | null;
  } | null;
  rateLimitHeaders: Record<string, string>;
  authSchemes: string[];
  statusProbes: ApiStatusProbe[];
  warnings: string[];
}

export interface ArchitectureNode {
  id: string;
  label: string;
  group: string;
  fileCount: number;
  lines: number;
  complexity: number;
}

export interface ArchitectureEdge {
  from: string;
  to: string;
  weight: number;
}

export interface ArchitectureArtifact {
  generatedAt: string;
  parser: string;
  filesParsed: number;
  filesSkipped: number;
  nodeCount: number;
  edgeCount: number;
  totalComplexity: number;
  maxFunctionComplexity: { file: string; name: string; line: number; complexity: number } | null;
  circularDependencies: string[][];
  layeringViolations: { from: string; to: string; rule: string; file: string; line: number }[];
  coupling: { module: string; fanIn: number; fanOut: number; instability: number }[];
  nodes: ArchitectureNode[];
  edges: ArchitectureEdge[];
}

export interface LoadTestResult {
  startedAt: string;
  completedAt: string;
  targetUrl: string;
  method: 'GET' | 'HEAD';
  concurrency: number;
  maxRequests: number;
  durationLimitMs: number;
  rpsLimit: number;
  totalRequests: number;
  succeeded: number;
  failed: number;
  aborted: boolean;
  statusDistribution: Record<string, number>;
  throughputRps: number;
  bytesTransferred: number;
  latencyMs: {
    min: number;
    avg: number;
    p50: number;
    p95: number;
    p99: number;
    max: number;
  };
  histogramBuckets: { label: string; count: number }[];
  errors: string[];
}

export interface TelemetrySnapshot {
  id: string;
  workspaceId: string;
  projectId: string;
  recordedAt: string;
  source: string;
  agentVersion: string | null;
  cpuPct: number | null;
  memoryPct: number | null;
  memoryUsedMb: number | null;
  uptimeSec: number | null;
  errorRatePct: number | null;
  requestRateRps: number | null;
  dbConnected: boolean | null;
  dbPoolActive: number | null;
  dbPoolIdle: number | null;
  dbSlowQueries: number | null;
  dbAvgQueryMs: number | null;
  dbMissingIndexHints: string[];
  notes: string | null;
}

export type VisualArtifactKind =
  | 'screenshot_desktop'
  | 'screenshot_tablet'
  | 'screenshot_mobile'
  | 'timing_waterfall'
  | 'resource_breakdown'
  | 'architecture_graph'
  | 'dependency_graph'
  | 'console_errors'
  | 'network_failures'
  | 'load_test_histogram'
  | 'code_excerpt'
  | 'comparison';

export interface VisualArtifact {
  id: string;
  workspaceId: string;
  projectId: string;
  assessmentId: string;
  kind: VisualArtifactKind;
  title: string;
  mimeType: string;
  width: number | null;
  height: number | null;
  viewport: string | null;
  dataBase64: string | null;
  dataJson: Record<string, unknown> | null;
  caption: string;
  sourceEngine: string;
  evidenceBasis: EvidenceBasis;
  createdAt: string;
}

export interface Assessment {
  id: string;
  workspaceId: string;
  projectId: string;
  type: AssessmentType;
  status: AssessmentStatus;
  trigger: 'manual' | 'upload' | 'github_import' | 'gitlab_import' | 'live_url' | 'api_inspection' | 'load_test' | 'telemetry';
  sourceLabel: string;
  initiatedBy: string;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  summary: string;
  findingCount: number;
  severityCounts: Record<FindingSeverity, number>;
  scorecard: EngineeringScorecard | null;
  liveCheck: LiveCheckSummary | null;
  errorMessage: string | null;
  target?: string | null;
  targetType?: string | null;
  stages?: ScanStage[];
  progressPct?: number;
  scannerVersions?: Record<string, string>;
  checksCompleted?: number;
  checksFailed?: number;
  checksSkipped?: number;
  coverageNotes?: string[];
  limitations?: string[];
  logs?: ScanLogEntry[];
  apiInspection?: ApiInspectionSummary | null;
  architectureArtifact?: ArchitectureArtifact | null;
  loadTestResult?: LoadTestResult | null;
}

export type OptimizationModuleCategory =
  | 'architecture'
  | 'code_refactoring'
  | 'frontend_web'
  | 'backend_api'
  | 'database_query'
  | 'api_integration'
  | 'performance'
  | 'security_hardening'
  | 'infrastructure_cloud'
  | 'devops_cicd'
  | 'scalability_reliability'
  | 'testing_quality'
  | 'ux_accessibility'
  | 'technical_debt'
  | 'cross_domain_root_cause'
  // Backwards compatibility aliases
  | 'architecture_dependency'
  | 'memory_resource'
  | 'build_deployment';

export interface RealMeasurementSnapshot {
  timestamp: string;
  cpuUserUs: number;
  cpuSystemUs: number;
  memoryRssMb: number;
  memoryHeapUsedMb: number;
  dbLatencyMs?: number | null;
  apiLatencyMs?: number | null;
  apiThroughputRps?: number | null;
  bundleSizeBytes?: number | null;
  buildDurationMs?: number | null;
  testExecutionMs?: number | null;
  testsPassedCount?: number | null;
  testsTotalCount?: number | null;
  errorRatePct?: number | null;
  securityFindingsCount?: number | null;
  reliabilityScore?: number | null;
}

export interface IsolatedApplicationResult {
  isolatedWorkspacePath: string;
  isolatedBranch: string;
  appliedAt: string;
  filesModified: string[];
  diffPatch: string;
  dryRunPassed: boolean;
  canRollback: boolean;
}

export interface OptimizationProposal {
  id: string;
  workspaceId: string;
  projectId: string;
  findingId: string | null;
  title: string;
  description: string;
  moduleCategory: OptimizationModuleCategory;
  originalCode: string | null;
  optimizedCode: string | null;
  proposedChange: string;
  filesAffected: string[];
  reason: string;
  impactAnalysis: string | null;
  estimatedEffort: string | null;
  measurableObjectives: string | null;
  regressionRisks: string;
  requiredTests: string;
  beforeMeasurement: string | null;
  afterMeasurement: string | null;
  baselineSnapshot?: RealMeasurementSnapshot | null;
  verificationSnapshot?: RealMeasurementSnapshot | null;
  isolatedExecution?: IsolatedApplicationResult | null;
  testResults: { passed: boolean; summary: string; executedAt: string } | null;
  benchmarkComparison: { beforeMetric: string; afterMetric: string; improvementPct: number; benchmarkType: string } | null;
  stage: OptimizationStage;
  approvalStatus: 'pending' | 'approved' | 'rejected';
  rollbackStatus: 'not_required' | 'available' | 'rolled_back';
  createdBy: string;
  approvedBy: string | null;
  createdAt: string;
  updatedAt: string;
  history: { stage: OptimizationStage; actor: string; note: string; at: string }[];
}

export interface CopilotMessage {
  id: string;
  workspaceId: string;
  projectId: string | null;
  role: 'user' | 'assistant';
  content: string;
  contextSummary: string | null;
  model: string | null;
  createdBy: string;
  createdAt: string;
}

export interface AuditEvent {
  id: string;
  workspaceId: string;
  actorId: string;
  actorEmail: string;
  action: string;
  targetType: 'auth' | 'workspace' | 'member' | 'project' | 'assessment' | 'finding' | 'optimization' | 'report' | 'standard' | 'telemetry' | 'artifact';
  targetId: string | null;
  summary: string;
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  workspaceId: string;
  userId: string | null;
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'critical' | 'success';
  read: boolean;
  linkView: string | null;
  createdAt: string;
}

export interface EngineeringStandard {
  id: string;
  workspaceId: string;
  title: string;
  category: FindingCategory;
  severity: FindingSeverity;
  requirement: string;
  enabled: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReportDocument {
  id: string;
  workspaceId: string;
  projectId: string;
  projectName: string;
  type: 'technical' | 'executive';
  title: string;
  generatedBy: string;
  generatedAt: string;
  methodologyVersion: string;
  overallScore: number | null;
  evidenceCoveragePct: number;
  criticalBlockers: number;
  unassessedAreas: string[];
  sections: {
    heading: string;
    body: string;
    bullets?: string[];
  }[];
  markdown: string;
}

export interface StoredFileSnapshot {
  path: string;
  content: string;
  size: number;
}

export interface DatabaseSchema {
  version: number;
  users: UserRecord[];
  workspaces: Workspace[];
  workspaceMembers: WorkspaceMember[];
  projects: Project[];
  assessments: Assessment[];
  findings: Finding[];
  optimizations: OptimizationProposal[];
  copilotMessages: CopilotMessage[];
  auditEvents: AuditEvent[];
  notifications: NotificationItem[];
  standards: EngineeringStandard[];
  reports: ReportDocument[];
  visualArtifacts: VisualArtifact[];
  telemetrySnapshots: TelemetrySnapshot[];
}

export type AppView =
  | 'overview'
  | 'projects'
  | 'assessments'
  | 'visual-evidence'
  | 'code-intelligence'
  | 'architecture'
  | 'security-center'
  | 'performance-lab'
  | 'api-intelligence'
  | 'database-intelligence'
  | 'testing-center'
  | 'accessibility'
  | 'devops'
  | 'live-testing'
  | 'ai-copilot'
  | 'optimization-workspace'
  | 'technical-debt'
  | 'monitoring'
  | 'reports'
  | 'integrations'
  | 'standards'
  | 'team'
  | 'workspace-settings'
  | 'usage'
  | 'notifications'
  | 'audit-history'
  | 'profile'
  | 'docs';
