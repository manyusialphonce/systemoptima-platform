import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import type {
  Assessment,
  AuditEvent,
  CopilotMessage,
  DatabaseSchema,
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
import type { SystemOptimaRepository } from './repository.js';

function createEmptyDb(): DatabaseSchema {
  return {
    version: 2,
    users: [],
    workspaces: [],
    workspaceMembers: [],
    projects: [],
    assessments: [],
    findings: [],
    optimizations: [],
    copilotMessages: [],
    auditEvents: [],
    notifications: [],
    standards: [],
    reports: [],
    visualArtifacts: [],
    telemetrySnapshots: [],
  };
}

/**
 * Durable local JSON file repository with atomic temp-file writes and serialized mutex.
 * Designed strictly for single-instance deployment or local dev behind SystemOptimaRepository.
 */
export class LocalFileRepository implements SystemOptimaRepository {
  public readonly backendName = 'local-file-json';
  private readonly filePath: string;
  private cache: DatabaseSchema | null = null;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(filePath: string) {
    this.filePath = path.resolve(filePath);
  }

  private async load(): Promise<DatabaseSchema> {
    if (this.cache) return this.cache;
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
      this.cache = {
        ...createEmptyDb(),
        ...parsed,
      };
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'ENOENT') {
        this.cache = createEmptyDb();
        await this.persist(this.cache);
      } else {
        throw new Error(
          `Refusing to overwrite unreadable or corrupted local database file (${path.basename(this.filePath)}). Restore from backup before restarting.`,
          { cause: err },
        );
      }
    }
    return this.cache;
  }

  private async persist(data: DatabaseSchema): Promise<void> {
    const dir = path.dirname(this.filePath);
    await fs.mkdir(dir, { recursive: true });
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
    await fs.rename(tmpPath, this.filePath);
  }

  private async mutate<T>(fn: (db: DatabaseSchema) => T): Promise<T> {
    let result!: T;
    const run = this.writeChain.then(async () => {
      const db = await this.load();
      result = fn(db);
      await this.persist(db);
    });
    this.writeChain = run.catch(() => {
      // Keep chain intact after failed write
    });
    await run;
    return result;
  }

  // Users
  async getUserById(id: string): Promise<UserRecord | null> {
    const db = await this.load();
    return db.users.find((u) => u.id === id) || null;
  }

  async getUserByEmail(email: string): Promise<UserRecord | null> {
    const db = await this.load();
    const target = email.toLowerCase();
    return db.users.find((u) => u.email.toLowerCase() === target) || null;
  }

  async getUserByVerificationToken(token: string): Promise<UserRecord | null> {
    const db = await this.load();
    return db.users.find((u) => u.emailVerificationToken === token) || null;
  }

  async getUserByResetToken(token: string): Promise<UserRecord | null> {
    const db = await this.load();
    return db.users.find((u) => u.resetToken === token) || null;
  }

  async createUser(user: UserRecord): Promise<UserRecord> {
    return this.mutate((db) => {
      db.users.push(user);
      return user;
    });
  }

  async updateUser(id: string, patch: Partial<UserRecord>): Promise<UserRecord | null> {
    return this.mutate((db) => {
      const idx = db.users.findIndex((u) => u.id === id);
      if (idx === -1) return null;
      db.users[idx] = { ...db.users[idx], ...patch };
      return db.users[idx];
    });
  }

  // Workspaces & Members
  async listWorkspacesForUser(userId: string): Promise<Workspace[]> {
    const db = await this.load();
    const memberWsIds = new Set(
      db.workspaceMembers.filter((m) => m.userId === userId).map((m) => m.workspaceId),
    );
    return db.workspaces.filter((w) => memberWsIds.has(w.id));
  }

  async getWorkspaceById(id: string): Promise<Workspace | null> {
    const db = await this.load();
    return db.workspaces.find((w) => w.id === id) || null;
  }

  async createWorkspace(workspace: Workspace): Promise<Workspace> {
    return this.mutate((db) => {
      db.workspaces.push(workspace);
      return workspace;
    });
  }

  async updateWorkspace(id: string, patch: Partial<Workspace>): Promise<Workspace | null> {
    return this.mutate((db) => {
      const idx = db.workspaces.findIndex((w) => w.id === id);
      if (idx === -1) return null;
      db.workspaces[idx] = { ...db.workspaces[idx], ...patch };
      return db.workspaces[idx];
    });
  }

  async listMembersForWorkspace(workspaceId: string): Promise<WorkspaceMember[]> {
    const db = await this.load();
    return db.workspaceMembers.filter((m) => m.workspaceId === workspaceId);
  }

  async listMembershipsForUser(userId: string): Promise<WorkspaceMember[]> {
    const db = await this.load();
    return db.workspaceMembers.filter((m) => m.userId === userId);
  }

  async getMembership(workspaceId: string, userId: string): Promise<WorkspaceMember | null> {
    const db = await this.load();
    return db.workspaceMembers.find((m) => m.workspaceId === workspaceId && m.userId === userId) || null;
  }

  async addMember(member: WorkspaceMember): Promise<WorkspaceMember> {
    return this.mutate((db) => {
      db.workspaceMembers.push(member);
      return member;
    });
  }

  async updateMemberRole(
    workspaceId: string,
    memberId: string,
    role: WorkspaceMember['role'],
  ): Promise<WorkspaceMember | null> {
    return this.mutate((db) => {
      const idx = db.workspaceMembers.findIndex(
        (m) => m.workspaceId === workspaceId && m.id === memberId,
      );
      if (idx === -1) return null;
      db.workspaceMembers[idx] = { ...db.workspaceMembers[idx], role };
      return db.workspaceMembers[idx];
    });
  }

  async removeMember(workspaceId: string, memberId: string): Promise<boolean> {
    return this.mutate((db) => {
      const before = db.workspaceMembers.length;
      db.workspaceMembers = db.workspaceMembers.filter(
        (m) => !(m.workspaceId === workspaceId && m.id === memberId),
      );
      return db.workspaceMembers.length < before;
    });
  }

  // Projects
  async listProjects(workspaceId: string): Promise<Project[]> {
    const db = await this.load();
    return db.projects
      .filter((p) => p.workspaceId === workspaceId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getProject(workspaceId: string, projectId: string): Promise<Project | null> {
    const db = await this.load();
    return db.projects.find((p) => p.workspaceId === workspaceId && p.id === projectId) || null;
  }

  async createProject(project: Project): Promise<Project> {
    return this.mutate((db) => {
      db.projects.push(project);
      return project;
    });
  }

  async updateProject(
    workspaceId: string,
    projectId: string,
    patch: Partial<Project>,
  ): Promise<Project | null> {
    return this.mutate((db) => {
      const idx = db.projects.findIndex((p) => p.workspaceId === workspaceId && p.id === projectId);
      if (idx === -1) return null;
      db.projects[idx] = { ...db.projects[idx], ...patch };
      return db.projects[idx];
    });
  }

  async deleteProject(workspaceId: string, projectId: string): Promise<boolean> {
    return this.mutate((db) => {
      const before = db.projects.length;
      db.projects = db.projects.filter(
        (p) => !(p.workspaceId === workspaceId && p.id === projectId),
      );
      if (db.projects.length < before) {
        db.assessments = db.assessments.filter(
          (a) => !(a.workspaceId === workspaceId && a.projectId === projectId),
        );
        db.findings = db.findings.filter(
          (f) => !(f.workspaceId === workspaceId && f.projectId === projectId),
        );
        db.optimizations = db.optimizations.filter(
          (o) => !(o.workspaceId === workspaceId && o.projectId === projectId),
        );
        db.copilotMessages = db.copilotMessages.filter(
          (c) => !(c.workspaceId === workspaceId && c.projectId === projectId),
        );
        db.reports = db.reports.filter(
          (r) => !(r.workspaceId === workspaceId && r.projectId === projectId),
        );
        db.visualArtifacts = (db.visualArtifacts || []).filter(
          (v) => !(v.workspaceId === workspaceId && v.projectId === projectId),
        );
        db.telemetrySnapshots = (db.telemetrySnapshots || []).filter(
          (t) => !(t.workspaceId === workspaceId && t.projectId === projectId),
        );
        return true;
      }
      return false;
    });
  }

  // Assessments
  async listAssessments(workspaceId: string, projectId?: string): Promise<Assessment[]> {
    const db = await this.load();
    return db.assessments
      .filter((a) => a.workspaceId === workspaceId && (!projectId || a.projectId === projectId))
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }

  async getAssessment(workspaceId: string, assessmentId: string): Promise<Assessment | null> {
    const db = await this.load();
    return db.assessments.find((a) => a.workspaceId === workspaceId && a.id === assessmentId) || null;
  }

  async createAssessment(assessment: Assessment): Promise<Assessment> {
    return this.mutate((db) => {
      db.assessments.push(assessment);
      return assessment;
    });
  }

  async updateAssessment(
    workspaceId: string,
    assessmentId: string,
    patch: Partial<Assessment>,
  ): Promise<Assessment | null> {
    return this.mutate((db) => {
      const idx = db.assessments.findIndex(
        (a) => a.workspaceId === workspaceId && a.id === assessmentId,
      );
      if (idx === -1) return null;
      db.assessments[idx] = { ...db.assessments[idx], ...patch };
      return db.assessments[idx];
    });
  }

  // Findings
  async listFindings(
    workspaceId: string,
    filters?: { projectId?: string; assessmentId?: string; category?: string; severity?: string },
  ): Promise<Finding[]> {
    const db = await this.load();
    const severityOrder: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
    return db.findings
      .filter((f) => {
        if (f.workspaceId !== workspaceId) return false;
        if (filters?.projectId && f.projectId !== filters.projectId) return false;
        if (filters?.assessmentId && f.assessmentId !== filters.assessmentId) return false;
        if (filters?.category && f.category !== filters.category) return false;
        if (filters?.severity && f.severity !== filters.severity) return false;
        return true;
      })
      .sort((a, b) => {
        const diff = (severityOrder[a.severity] ?? 9) - (severityOrder[b.severity] ?? 9);
        if (diff !== 0) return diff;
        return b.createdAt.localeCompare(a.createdAt);
      });
  }

  async getFinding(workspaceId: string, findingId: string): Promise<Finding | null> {
    const db = await this.load();
    return db.findings.find((f) => f.workspaceId === workspaceId && f.id === findingId) || null;
  }

  async createFindings(items: Finding[]): Promise<Finding[]> {
    return this.mutate((db) => {
      db.findings.push(...items);
      return items;
    });
  }

  async updateFinding(
    workspaceId: string,
    findingId: string,
    patch: Partial<Finding>,
  ): Promise<Finding | null> {
    return this.mutate((db) => {
      const idx = db.findings.findIndex((f) => f.workspaceId === workspaceId && f.id === findingId);
      if (idx === -1) return null;
      db.findings[idx] = { ...db.findings[idx], ...patch };
      return db.findings[idx];
    });
  }

  // Optimizations
  async listOptimizations(workspaceId: string, projectId?: string): Promise<OptimizationProposal[]> {
    const db = await this.load();
    return db.optimizations
      .filter((o) => o.workspaceId === workspaceId && (!projectId || o.projectId === projectId))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getOptimization(workspaceId: string, optimizationId: string): Promise<OptimizationProposal | null> {
    const db = await this.load();
    return db.optimizations.find((o) => o.workspaceId === workspaceId && o.id === optimizationId) || null;
  }

  async createOptimization(item: OptimizationProposal): Promise<OptimizationProposal> {
    return this.mutate((db) => {
      db.optimizations.push(item);
      return item;
    });
  }

  async updateOptimization(
    workspaceId: string,
    optimizationId: string,
    patch: Partial<OptimizationProposal>,
  ): Promise<OptimizationProposal | null> {
    return this.mutate((db) => {
      const idx = db.optimizations.findIndex(
        (o) => o.workspaceId === workspaceId && o.id === optimizationId,
      );
      if (idx === -1) return null;
      db.optimizations[idx] = { ...db.optimizations[idx], ...patch };
      return db.optimizations[idx];
    });
  }

  async deleteOptimization(workspaceId: string, optimizationId: string): Promise<boolean> {
    return this.mutate((db) => {
      const before = db.optimizations.length;
      db.optimizations = db.optimizations.filter(
        (o) => !(o.workspaceId === workspaceId && o.id === optimizationId),
      );
      return db.optimizations.length < before;
    });
  }

  // Copilot
  async listCopilotMessages(workspaceId: string, projectId?: string | null): Promise<CopilotMessage[]> {
    const db = await this.load();
    return db.copilotMessages
      .filter((m) => {
        if (m.workspaceId !== workspaceId) return false;
        if (projectId === undefined) return true;
        return (m.projectId ?? null) === (projectId ?? null);
      })
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async createCopilotMessage(message: CopilotMessage): Promise<CopilotMessage> {
    return this.mutate((db) => {
      db.copilotMessages.push(message);
      return message;
    });
  }

  // Audit
  async listAuditEvents(workspaceId: string, limit = 150): Promise<AuditEvent[]> {
    const db = await this.load();
    return db.auditEvents
      .filter((e) => e.workspaceId === workspaceId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit);
  }

  async createAuditEvent(event: AuditEvent): Promise<AuditEvent> {
    return this.mutate((db) => {
      db.auditEvents.push(event);
      if (db.auditEvents.length > 5000) {
        db.auditEvents = db.auditEvents.slice(-5000);
      }
      return event;
    });
  }

  // Notifications
  async listNotifications(workspaceId: string, userId?: string): Promise<NotificationItem[]> {
    const db = await this.load();
    return db.notifications
      .filter(
        (n) =>
          n.workspaceId === workspaceId &&
          (!n.userId || !userId || n.userId === userId),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 100);
  }

  async createNotification(notification: NotificationItem): Promise<NotificationItem> {
    return this.mutate((db) => {
      db.notifications.push(notification);
      return notification;
    });
  }

  async markNotificationRead(
    workspaceId: string,
    notificationId: string,
    userId?: string,
  ): Promise<NotificationItem | null> {
    return this.mutate((db) => {
      const idx = db.notifications.findIndex(
        (n) =>
          n.workspaceId === workspaceId &&
          n.id === notificationId &&
          (!n.userId || !userId || n.userId === userId),
      );
      if (idx === -1) return null;
      db.notifications[idx] = { ...db.notifications[idx], read: true };
      return db.notifications[idx];
    });
  }

  async markAllNotificationsRead(workspaceId: string, userId?: string): Promise<number> {
    return this.mutate((db) => {
      let count = 0;
      db.notifications = db.notifications.map((n) => {
        if (n.workspaceId === workspaceId && !n.read && (!n.userId || !userId || n.userId === userId)) {
          count += 1;
          return { ...n, read: true };
        }
        return n;
      });
      return count;
    });
  }

  // Engineering Standards
  async listStandards(workspaceId: string): Promise<EngineeringStandard[]> {
    const db = await this.load();
    return db.standards
      .filter((s) => s.workspaceId === workspaceId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async createStandard(standard: EngineeringStandard): Promise<EngineeringStandard> {
    return this.mutate((db) => {
      db.standards.push(standard);
      return standard;
    });
  }

  async updateStandard(
    workspaceId: string,
    standardId: string,
    patch: Partial<EngineeringStandard>,
  ): Promise<EngineeringStandard | null> {
    return this.mutate((db) => {
      const idx = db.standards.findIndex(
        (s) => s.workspaceId === workspaceId && s.id === standardId,
      );
      if (idx === -1) return null;
      db.standards[idx] = { ...db.standards[idx], ...patch };
      return db.standards[idx];
    });
  }

  async deleteStandard(workspaceId: string, standardId: string): Promise<boolean> {
    return this.mutate((db) => {
      const before = db.standards.length;
      db.standards = db.standards.filter(
        (s) => !(s.workspaceId === workspaceId && s.id === standardId),
      );
      return db.standards.length < before;
    });
  }

  // Visual Artifacts
  async listVisualArtifacts(
    workspaceId: string,
    filters?: { projectId?: string; assessmentId?: string; kind?: string },
  ): Promise<VisualArtifact[]> {
    const db = await this.load();
    return (db.visualArtifacts || [])
      .filter((v) => {
        if (v.workspaceId !== workspaceId) return false;
        if (filters?.projectId && v.projectId !== filters.projectId) return false;
        if (filters?.assessmentId && v.assessmentId !== filters.assessmentId) return false;
        if (filters?.kind && v.kind !== filters.kind) return false;
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 120);
  }

  async getVisualArtifact(workspaceId: string, artifactId: string): Promise<VisualArtifact | null> {
    const db = await this.load();
    return (db.visualArtifacts || []).find((v) => v.workspaceId === workspaceId && v.id === artifactId) || null;
  }

  async createVisualArtifacts(items: VisualArtifact[]): Promise<VisualArtifact[]> {
    if (items.length === 0) return [];
    return this.mutate((db) => {
      db.visualArtifacts = db.visualArtifacts || [];
      db.visualArtifacts.push(...items);
      return items;
    });
  }

  // Telemetry Snapshots
  async listTelemetrySnapshots(
    workspaceId: string,
    projectId: string,
    limit = 60,
  ): Promise<TelemetrySnapshot[]> {
    const db = await this.load();
    return (db.telemetrySnapshots || [])
      .filter((t) => t.workspaceId === workspaceId && t.projectId === projectId)
      .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))
      .slice(0, limit);
  }

  async createTelemetrySnapshot(snapshot: TelemetrySnapshot): Promise<TelemetrySnapshot> {
    return this.mutate((db) => {
      db.telemetrySnapshots = db.telemetrySnapshots || [];
      db.telemetrySnapshots.push(snapshot);
      if (db.telemetrySnapshots.length > 2000) {
        db.telemetrySnapshots = db.telemetrySnapshots.slice(-2000);
      }
      return snapshot;
    });
  }

  // Health & atomic composite mutations
  async checkHealth(): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
    const start = Date.now();
    try {
      await this.load();
      return { ok: true, latencyMs: Date.now() - start };
    } catch {
      return { ok: false, latencyMs: Date.now() - start, error: 'Local storage file is unreadable.' };
    }
  }

  async createUserWithWorkspace(params: {
    user: UserRecord;
    workspace: Workspace;
    member: WorkspaceMember;
    auditEvent: AuditEvent;
  }): Promise<{ user: UserRecord; workspace: Workspace; member: WorkspaceMember }> {
    return this.mutate((db) => {
      db.users.push(params.user);
      db.workspaces.push(params.workspace);
      db.workspaceMembers.push(params.member);
      db.auditEvents.push(params.auditEvent);
      return { user: params.user, workspace: params.workspace, member: params.member };
    });
  }

  async saveAssessmentAtomically(params: {
    assessment: Assessment;
    findings: Finding[];
    visualArtifacts?: VisualArtifact[];
    projectId: string;
    workspaceId: string;
    projectPatch: Partial<Project>;
    auditEvent: AuditEvent;
    notification?: NotificationItem | null;
  }): Promise<{ assessment: Assessment; project: Project | null }> {
    return this.mutate((db) => {
      const existingIdx = db.assessments.findIndex(
        (a) => a.workspaceId === params.workspaceId && a.id === params.assessment.id,
      );
      if (existingIdx !== -1) {
        db.assessments[existingIdx] = params.assessment;
      } else {
        db.assessments.push(params.assessment);
      }
      if (params.findings.length > 0) {
        db.findings.push(...params.findings);
      }
      if (params.visualArtifacts && params.visualArtifacts.length > 0) {
        db.visualArtifacts = db.visualArtifacts || [];
        db.visualArtifacts.push(...params.visualArtifacts);
      }
      const idx = db.projects.findIndex(
        (p) => p.workspaceId === params.workspaceId && p.id === params.projectId,
      );
      let updatedProject: Project | null = null;
      if (idx !== -1) {
        db.projects[idx] = { ...db.projects[idx], ...params.projectPatch };
        updatedProject = db.projects[idx];
      }
      db.auditEvents.push(params.auditEvent);
      if (params.notification) {
        db.notifications.push(params.notification);
      }
      return { assessment: params.assessment, project: updatedProject };
    });
  }

  // Reports
  async listReports(workspaceId: string, projectId?: string): Promise<ReportDocument[]> {
    const db = await this.load();
    return db.reports
      .filter((r) => r.workspaceId === workspaceId && (!projectId || r.projectId === projectId))
      .sort((a, b) => b.generatedAt.localeCompare(a.generatedAt));
  }

  async getReport(workspaceId: string, reportId: string): Promise<ReportDocument | null> {
    const db = await this.load();
    return db.reports.find((r) => r.workspaceId === workspaceId && r.id === reportId) || null;
  }

  async createReport(report: ReportDocument): Promise<ReportDocument> {
    return this.mutate((db) => {
      db.reports.push(report);
      return report;
    });
  }

  async deleteReport(workspaceId: string, reportId: string): Promise<boolean> {
    return this.mutate((db) => {
      const before = db.reports.length;
      db.reports = db.reports.filter(
        (r) => !(r.workspaceId === workspaceId && r.id === reportId),
      );
      return db.reports.length < before;
    });
  }
}
