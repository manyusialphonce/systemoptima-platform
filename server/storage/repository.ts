import type {
  Assessment,
  AuditEvent,
  CopilotMessage,
  EngineeringStandard,
  Finding,
  NotificationItem,
  OptimizationProposal,
  Project,
  ReportDocument,
  TelemetrySnapshot,
  UserRecord,
  VisualArtifact,
  Workspace,
  WorkspaceMember,
} from '../../src/shared/types.js';

export interface SystemOptimaRepository {
  readonly backendName: string;

  // Users
  getUserById(id: string): Promise<UserRecord | null>;
  getUserByEmail(email: string): Promise<UserRecord | null>;
  getUserByVerificationToken(token: string): Promise<UserRecord | null>;
  getUserByResetToken(token: string): Promise<UserRecord | null>;
  createUser(user: UserRecord): Promise<UserRecord>;
  updateUser(id: string, patch: Partial<UserRecord>): Promise<UserRecord | null>;

  // Workspaces & Members
  listWorkspacesForUser(userId: string): Promise<Workspace[]>;
  getWorkspaceById(id: string): Promise<Workspace | null>;
  createWorkspace(workspace: Workspace): Promise<Workspace>;
  updateWorkspace(id: string, patch: Partial<Workspace>): Promise<Workspace | null>;
  listMembersForWorkspace(workspaceId: string): Promise<WorkspaceMember[]>;
  listMembershipsForUser(userId: string): Promise<WorkspaceMember[]>;
  getMembership(workspaceId: string, userId: string): Promise<WorkspaceMember | null>;
  addMember(member: WorkspaceMember): Promise<WorkspaceMember>;
  updateMemberRole(workspaceId: string, memberId: string, role: WorkspaceMember['role']): Promise<WorkspaceMember | null>;
  removeMember(workspaceId: string, memberId: string): Promise<boolean>;

  // Projects
  listProjects(workspaceId: string): Promise<Project[]>;
  getProject(workspaceId: string, projectId: string): Promise<Project | null>;
  createProject(project: Project): Promise<Project>;
  updateProject(workspaceId: string, projectId: string, patch: Partial<Project>): Promise<Project | null>;
  deleteProject(workspaceId: string, projectId: string): Promise<boolean>;

  // Assessments
  listAssessments(workspaceId: string, projectId?: string): Promise<Assessment[]>;
  getAssessment(workspaceId: string, assessmentId: string): Promise<Assessment | null>;
  createAssessment(assessment: Assessment): Promise<Assessment>;
  updateAssessment(workspaceId: string, assessmentId: string, patch: Partial<Assessment>): Promise<Assessment | null>;

  // Findings
  listFindings(workspaceId: string, filters?: { projectId?: string; assessmentId?: string; category?: string; severity?: string }): Promise<Finding[]>;
  getFinding(workspaceId: string, findingId: string): Promise<Finding | null>;
  createFindings(items: Finding[]): Promise<Finding[]>;
  updateFinding(workspaceId: string, findingId: string, patch: Partial<Finding>): Promise<Finding | null>;

  // Optimizations
  listOptimizations(workspaceId: string, projectId?: string): Promise<OptimizationProposal[]>;
  getOptimization(workspaceId: string, optimizationId: string): Promise<OptimizationProposal | null>;
  createOptimization(item: OptimizationProposal): Promise<OptimizationProposal>;
  updateOptimization(workspaceId: string, optimizationId: string, patch: Partial<OptimizationProposal>): Promise<OptimizationProposal | null>;
  deleteOptimization(workspaceId: string, optimizationId: string): Promise<boolean>;

  // Copilot
  listCopilotMessages(workspaceId: string, projectId?: string | null): Promise<CopilotMessage[]>;
  createCopilotMessage(message: CopilotMessage): Promise<CopilotMessage>;

  // Audit
  listAuditEvents(workspaceId: string, limit?: number): Promise<AuditEvent[]>;
  createAuditEvent(event: AuditEvent): Promise<AuditEvent>;

  // Notifications
  listNotifications(workspaceId: string, userId?: string): Promise<NotificationItem[]>;
  createNotification(notification: NotificationItem): Promise<NotificationItem>;
  markNotificationRead(workspaceId: string, notificationId: string, userId?: string): Promise<NotificationItem | null>;
  markAllNotificationsRead(workspaceId: string, userId?: string): Promise<number>;

  // Engineering Standards
  listStandards(workspaceId: string): Promise<EngineeringStandard[]>;
  createStandard(standard: EngineeringStandard): Promise<EngineeringStandard>;
  updateStandard(workspaceId: string, standardId: string, patch: Partial<EngineeringStandard>): Promise<EngineeringStandard | null>;
  deleteStandard(workspaceId: string, standardId: string): Promise<boolean>;

  // Visual Artifacts
  listVisualArtifacts(workspaceId: string, filters?: { projectId?: string; assessmentId?: string; kind?: string }): Promise<VisualArtifact[]>;
  getVisualArtifact(workspaceId: string, artifactId: string): Promise<VisualArtifact | null>;
  createVisualArtifacts(items: VisualArtifact[]): Promise<VisualArtifact[]>;

  // Telemetry Snapshots
  listTelemetrySnapshots(workspaceId: string, projectId: string, limit?: number): Promise<TelemetrySnapshot[]>;
  createTelemetrySnapshot(snapshot: TelemetrySnapshot): Promise<TelemetrySnapshot>;

  // Health & atomic composite mutations
  checkHealth(): Promise<{ ok: boolean; latencyMs: number; error?: string }>;
  createUserWithWorkspace(params: {
    user: UserRecord;
    workspace: Workspace;
    member: WorkspaceMember;
    auditEvent: AuditEvent;
  }): Promise<{ user: UserRecord; workspace: Workspace; member: WorkspaceMember }>;
  saveAssessmentAtomically(params: {
    assessment: Assessment;
    findings: Finding[];
    visualArtifacts?: VisualArtifact[];
    projectId: string;
    workspaceId: string;
    projectPatch: Partial<Project>;
    auditEvent: AuditEvent;
    notification?: NotificationItem | null;
  }): Promise<{ assessment: Assessment; project: Project | null }>;

  // Reports
  listReports(workspaceId: string, projectId?: string): Promise<ReportDocument[]>;
  getReport(workspaceId: string, reportId: string): Promise<ReportDocument | null>;
  createReport(report: ReportDocument): Promise<ReportDocument>;
  deleteReport(workspaceId: string, reportId: string): Promise<boolean>;
}
