import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import type {
  ApiInspectionSummary,
  ArchitectureArtifact,
  Assessment,
  AssessmentStatus,
  AssessmentType,
  AuditEvent,
  ConfidenceLevel,
  EngineeringScorecard,
  EvidenceBasis,
  FindingCategory,
  FindingSeverity,
  LiveCheckSummary,
  LoadTestResult,
  OptimizationProposal,
  OptimizationStage,
  OptimizationModuleCategory,
  Project,
  ProjectDiscovery,
  ProjectSourceType,
  ProjectStatus,
  ReportDocument,
  ScanLogEntry,
  ScanStage,
  TelemetrySnapshot,
  VerificationStatus,
  VisualArtifactKind,
  WorkspaceRole,
} from '../shared/types.ts';

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  fullName: text('full_name').notNull(),
  passwordHash: text('password_hash').notNull(),
  passwordSalt: text('password_salt').notNull(),
  emailVerified: boolean('email_verified').notNull().default(false),
  emailVerificationToken: text('email_verification_token'),
  emailVerificationExpiresAt: text('email_verification_expires_at'),
  resetToken: text('reset_token'),
  resetTokenExpiresAt: text('reset_token_expires_at'),
  role: text('role').$type<'user'>().notNull().default('user'),
  title: text('title').notNull().default('Software Engineer'),
  tokenVersion: integer('token_version').notNull().default(0),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  lastLoginAt: text('last_login_at'),
});

export const workspaces = pgTable('workspaces', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull(),
  type: text('type').$type<'personal' | 'team'>().notNull().default('team'),
  description: text('description').notNull().default(''),
  ownerId: text('owner_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const workspaceMembers = pgTable(
  'workspace_members',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    fullName: text('full_name').notNull(),
    role: text('role').$type<WorkspaceRole>().notNull(),
    joinedAt: text('joined_at').notNull(),
  },
  (t) => [
    uniqueIndex('workspace_members_ws_user_idx').on(t.workspaceId, t.userId),
    index('workspace_members_user_idx').on(t.userId),
  ],
);

export const projects = pgTable(
  'projects',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    sourceType: text('source_type').$type<ProjectSourceType>().notNull(),
    repositoryUrl: text('repository_url'),
    liveUrl: text('live_url'),
    branch: text('branch').notNull().default('main'),
    status: text('status').$type<ProjectStatus>().notNull().default('active'),
    createdBy: text('created_by').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    lastAssessedAt: text('last_assessed_at'),
    discovery: jsonb('discovery').$type<ProjectDiscovery | null>(),
    latestScorecard: jsonb('latest_scorecard').$type<EngineeringScorecard | null>(),
    latestLiveCheck: jsonb('latest_live_check').$type<LiveCheckSummary | null>(),
    latestArchitecture: jsonb('latest_architecture').$type<ArchitectureArtifact | null>(),
    latestApiInspection: jsonb('latest_api_inspection').$type<ApiInspectionSummary | null>(),
    latestTelemetry: jsonb('latest_telemetry').$type<TelemetrySnapshot | null>(),
    sourceSnapshotMeta: jsonb('source_snapshot_meta').$type<Project['sourceSnapshotMeta']>(),
  },
  (t) => [index('projects_workspace_idx').on(t.workspaceId)],
);

export const assessments = pgTable(
  'assessments',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    type: text('type').$type<AssessmentType>().notNull(),
    status: text('status').$type<AssessmentStatus>().notNull(),
    trigger: text('trigger').$type<Assessment['trigger']>().notNull(),
    sourceLabel: text('source_label').notNull(),
    initiatedBy: text('initiated_by').notNull(),
    startedAt: text('started_at').notNull(),
    completedAt: text('completed_at').notNull(),
    durationMs: integer('duration_ms').notNull(),
    summary: text('summary').notNull(),
    findingCount: integer('finding_count').notNull().default(0),
    severityCounts: jsonb('severity_counts').$type<Record<FindingSeverity, number>>().notNull(),
    scorecard: jsonb('scorecard').$type<EngineeringScorecard | null>(),
    liveCheck: jsonb('live_check').$type<LiveCheckSummary | null>(),
    errorMessage: text('error_message'),
    target: text('target'),
    targetType: text('target_type'),
    stages: jsonb('stages').$type<ScanStage[] | null>(),
    progressPct: integer('progress_pct'),
    scannerVersions: jsonb('scanner_versions').$type<Record<string, string> | null>(),
    checksCompleted: integer('checks_completed'),
    checksFailed: integer('checks_failed'),
    checksSkipped: integer('checks_skipped'),
    coverageNotes: jsonb('coverage_notes').$type<string[] | null>(),
    limitations: jsonb('limitations').$type<string[] | null>(),
    logs: jsonb('logs').$type<ScanLogEntry[] | null>(),
    apiInspection: jsonb('api_inspection').$type<ApiInspectionSummary | null>(),
    architectureArtifact: jsonb('architecture_artifact').$type<ArchitectureArtifact | null>(),
    loadTestResult: jsonb('load_test_result').$type<LoadTestResult | null>(),
  },
  (t) => [
    index('assessments_ws_idx').on(t.workspaceId),
    index('assessments_prj_idx').on(t.projectId),
  ],
);

export const findings = pgTable(
  'findings',
  {
    id: text('id').primaryKey(),
    code: text('code').notNull(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    assessmentId: text('assessment_id')
      .notNull()
      .references(() => assessments.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description').notNull(),
    severity: text('severity').$type<FindingSeverity>().notNull(),
    category: text('category').$type<FindingCategory>().notNull(),
    file: text('file'),
    line: integer('line'),
    evidence: text('evidence').notNull(),
    rootCause: text('root_cause').notNull(),
    remediation: text('remediation').notNull(),
    confidence: text('confidence').$type<ConfidenceLevel>().notNull(),
    verificationStatus: text('verification_status').$type<VerificationStatus>().notNull(),
    engine: text('engine').notNull(),
    estimatedEffort: text('estimated_effort').$type<'small' | 'medium' | 'large'>().notNull(),
    cwe: text('cwe'),
    owasp: text('owasp'),
    evidenceBasis: text('evidence_basis').$type<EvidenceBasis | null>(),
    howDetected: text('how_detected'),
    whyItMatters: text('why_it_matters'),
    reproductionSteps: text('reproduction_steps'),
    verifySteps: text('verify_steps'),
    statusHistory: jsonb('status_history').$type<{ status: VerificationStatus; actor: string; note: string; at: string }[] | null>(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    index('findings_ws_idx').on(t.workspaceId),
    index('findings_prj_idx').on(t.projectId),
    index('findings_asmt_idx').on(t.assessmentId),
  ],
);

export const optimizations = pgTable(
  'optimizations',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    findingId: text('finding_id'),
    title: text('title').notNull(),
    description: text('description').notNull(),
    proposedChange: text('proposed_change').notNull(),
    filesAffected: jsonb('files_affected').$type<string[]>().notNull(),
    reason: text('reason').notNull(),
    regressionRisks: text('regression_risks').notNull(),
    requiredTests: text('required_tests').notNull(),
    beforeMeasurement: text('before_measurement'),
    afterMeasurement: text('after_measurement'),
    stage: text('stage').$type<OptimizationStage>().notNull(),
    approvalStatus: text('approval_status').$type<'pending' | 'approved' | 'rejected'>().notNull(),
    rollbackStatus: text('rollback_status')
      .$type<'not_required' | 'available' | 'rolled_back'>()
      .notNull(),
    createdBy: text('created_by').notNull(),
    approvedBy: text('approved_by'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    history: jsonb('history').$type<OptimizationProposal['history']>().notNull(),
  },
  (t) => [
    index('optimizations_ws_idx').on(t.workspaceId),
    index('optimizations_prj_idx').on(t.projectId),
  ],
);

export const copilotMessages = pgTable(
  'copilot_messages',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    projectId: text('project_id'),
    role: text('role').$type<'user' | 'assistant'>().notNull(),
    content: text('content').notNull(),
    contextSummary: text('context_summary'),
    model: text('model'),
    createdBy: text('created_by').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => [index('copilot_messages_ws_idx').on(t.workspaceId)],
);

export const auditEvents = pgTable(
  'audit_events',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    actorId: text('actor_id').notNull(),
    actorEmail: text('actor_email').notNull(),
    action: text('action').notNull(),
    targetType: text('target_type').$type<AuditEvent['targetType']>().notNull(),
    targetId: text('target_id'),
    summary: text('summary').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => [index('audit_events_ws_idx').on(t.workspaceId)],
);

export const notifications = pgTable(
  'notifications',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: text('user_id'),
    title: text('title').notNull(),
    message: text('message').notNull(),
    severity: text('severity').$type<'info' | 'warning' | 'critical' | 'success'>().notNull(),
    read: boolean('read').notNull().default(false),
    linkView: text('link_view'),
    createdAt: text('created_at').notNull(),
  },
  (t) => [index('notifications_ws_idx').on(t.workspaceId)],
);

export const engineeringStandards = pgTable(
  'engineering_standards',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    category: text('category').$type<FindingCategory>().notNull(),
    severity: text('severity').$type<FindingSeverity>().notNull(),
    requirement: text('requirement').notNull(),
    enabled: boolean('enabled').notNull().default(true),
    createdBy: text('created_by').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [index('engineering_standards_ws_idx').on(t.workspaceId)],
);

export const reports = pgTable(
  'reports',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    projectName: text('project_name').notNull(),
    type: text('type').$type<'technical' | 'executive'>().notNull(),
    title: text('title').notNull(),
    generatedBy: text('generated_by').notNull(),
    generatedAt: text('generated_at').notNull(),
    methodologyVersion: text('methodology_version').notNull(),
    overallScore: integer('overall_score'),
    evidenceCoveragePct: integer('evidence_coverage_pct').notNull(),
    criticalBlockers: integer('critical_blockers').notNull(),
    unassessedAreas: jsonb('unassessed_areas').$type<string[]>().notNull(),
    sections: jsonb('sections').$type<ReportDocument['sections']>().notNull(),
    markdown: text('markdown').notNull(),
  },
  (t) => [
    index('reports_ws_idx').on(t.workspaceId),
    index('reports_prj_idx').on(t.projectId),
  ],
);

export const visualArtifacts = pgTable(
  'visual_artifacts',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    assessmentId: text('assessment_id')
      .notNull()
      .references(() => assessments.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<VisualArtifactKind>().notNull(),
    title: text('title').notNull(),
    mimeType: text('mime_type').notNull(),
    width: integer('width'),
    height: integer('height'),
    viewport: text('viewport'),
    dataBase64: text('data_base64'),
    dataJson: jsonb('data_json').$type<Record<string, unknown> | null>(),
    caption: text('caption').notNull(),
    sourceEngine: text('source_engine').notNull(),
    evidenceBasis: text('evidence_basis').$type<EvidenceBasis>().notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    index('visual_artifacts_ws_idx').on(t.workspaceId),
    index('visual_artifacts_prj_idx').on(t.projectId),
    index('visual_artifacts_asmt_idx').on(t.assessmentId),
  ],
);

export const telemetrySnapshots = pgTable(
  'telemetry_snapshots',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    recordedAt: text('recorded_at').notNull(),
    source: text('source').notNull(),
    agentVersion: text('agent_version'),
    cpuPct: doublePrecision('cpu_pct'),
    memoryPct: doublePrecision('memory_pct'),
    memoryUsedMb: doublePrecision('memory_used_mb'),
    uptimeSec: doublePrecision('uptime_sec'),
    errorRatePct: doublePrecision('error_rate_pct'),
    requestRateRps: doublePrecision('request_rate_rps'),
    dbConnected: boolean('db_connected'),
    dbPoolActive: integer('db_pool_active'),
    dbPoolIdle: integer('db_pool_idle'),
    dbSlowQueries: integer('db_slow_queries'),
    dbAvgQueryMs: doublePrecision('db_avg_query_ms'),
    dbMissingIndexHints: jsonb('db_missing_index_hints').$type<string[]>().notNull(),
    notes: text('notes'),
  },
  (t) => [
    index('telemetry_snapshots_ws_idx').on(t.workspaceId),
    index('telemetry_snapshots_prj_idx').on(t.projectId),
  ],
);
