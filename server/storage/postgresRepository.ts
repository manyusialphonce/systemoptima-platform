import { and, asc, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import {
  assessments,
  auditEvents,
  copilotMessages,
  engineeringStandards,
  findings,
  notifications,
  optimizations,
  projects,
  reports,
  telemetrySnapshots,
  users,
  visualArtifacts,
  workspaceMembers,
  workspaces,
} from '../../src/db/schema.ts';
import type {
  Assessment,
  AuditEvent,
  CopilotMessage,
  EngineeringStandard,
  Finding,
  NotificationItem,
  OptimizationProposal,
  OptimizationModuleCategory,
  Project,
  ReportDocument,
  TelemetrySnapshot,
  UserRecord,
  VisualArtifact,
  Workspace,
  WorkspaceMember,
} from '../../src/shared/types.ts';
import type { SystemOptimaRepository } from './repository.ts';

const SEVERITY_ORDER: Record<string, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  info: 4,
};

function wrapDbError(context: string, error: unknown): never {
  console.error(`[SYSTEMOPTIMA Postgres] ${context}:`, error);
  throw new Error('Database operation failed. Please try again later.', { cause: error });
}

function mapAssessmentRow(r: typeof assessments.$inferSelect): Assessment {
  return {
    ...r,
    scorecard: r.scorecard ?? null,
    liveCheck: r.liveCheck ?? null,
    stages: r.stages ?? undefined,
    progressPct: r.progressPct ?? undefined,
    scannerVersions: r.scannerVersions ?? undefined,
    checksCompleted: r.checksCompleted ?? undefined,
    checksFailed: r.checksFailed ?? undefined,
    checksSkipped: r.checksSkipped ?? undefined,
    coverageNotes: r.coverageNotes ?? undefined,
    limitations: r.limitations ?? undefined,
    logs: r.logs ?? undefined,
    apiInspection: r.apiInspection ?? null,
    architectureArtifact: r.architectureArtifact ?? null,
    loadTestResult: r.loadTestResult ?? null,
  };
}

function mapFindingRow(r: typeof findings.$inferSelect): Finding {
  return {
    ...r,
    evidenceBasis: r.evidenceBasis ?? undefined,
    statusHistory: r.statusHistory ?? undefined,
  };
}

export class PostgresRepository implements SystemOptimaRepository {
  public readonly backendName = 'cloudsql-postgresql';

  // Users
  async getUserById(id: string): Promise<UserRecord | null> {
    try {
      const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
      return row ? { ...row } : null;
    } catch (error) {
      wrapDbError('getUserById', error);
    }
  }

  async getUserByEmail(email: string): Promise<UserRecord | null> {
    try {
      const [row] = await db
        .select()
        .from(users)
        .where(eq(users.email, email.toLowerCase()))
        .limit(1);
      return row ? { ...row } : null;
    } catch (error) {
      wrapDbError('getUserByEmail', error);
    }
  }

  async getUserByVerificationToken(token: string): Promise<UserRecord | null> {
    try {
      const [row] = await db
        .select()
        .from(users)
        .where(eq(users.emailVerificationToken, token))
        .limit(1);
      return row ? { ...row } : null;
    } catch (error) {
      wrapDbError('getUserByVerificationToken', error);
    }
  }

  async getUserByResetToken(token: string): Promise<UserRecord | null> {
    try {
      const [row] = await db.select().from(users).where(eq(users.resetToken, token)).limit(1);
      return row ? { ...row } : null;
    } catch (error) {
      wrapDbError('getUserByResetToken', error);
    }
  }

  async createUser(user: UserRecord): Promise<UserRecord> {
    try {
      const [row] = await db
        .insert(users)
        .values({
          ...user,
          email: user.email.toLowerCase(),
          tokenVersion: user.tokenVersion ?? 0,
        })
        .returning();
      return { ...row };
    } catch (error) {
      wrapDbError('createUser', error);
    }
  }

  async updateUser(id: string, patch: Partial<UserRecord>): Promise<UserRecord | null> {
    try {
      const safePatch = patch.email ? { ...patch, email: patch.email.toLowerCase() } : patch;
      const [row] = await db.update(users).set(safePatch).where(eq(users.id, id)).returning();
      return row ? { ...row } : null;
    } catch (error) {
      wrapDbError('updateUser', error);
    }
  }

  // Workspaces & Members
  async listWorkspacesForUser(userId: string): Promise<Workspace[]> {
    try {
      const memberships = await db
        .select({ workspaceId: workspaceMembers.workspaceId })
        .from(workspaceMembers)
        .where(eq(workspaceMembers.userId, userId));
      const ids = memberships.map((m) => m.workspaceId);
      if (ids.length === 0) return [];
      return await db
        .select()
        .from(workspaces)
        .where(inArray(workspaces.id, ids))
        .orderBy(asc(workspaces.createdAt));
    } catch (error) {
      wrapDbError('listWorkspacesForUser', error);
    }
  }

  async getWorkspaceById(id: string): Promise<Workspace | null> {
    try {
      const [row] = await db.select().from(workspaces).where(eq(workspaces.id, id)).limit(1);
      return row ?? null;
    } catch (error) {
      wrapDbError('getWorkspaceById', error);
    }
  }

  async createWorkspace(workspace: Workspace): Promise<Workspace> {
    try {
      const [row] = await db.insert(workspaces).values(workspace).returning();
      return row;
    } catch (error) {
      wrapDbError('createWorkspace', error);
    }
  }

  async updateWorkspace(id: string, patch: Partial<Workspace>): Promise<Workspace | null> {
    try {
      const [row] = await db
        .update(workspaces)
        .set(patch)
        .where(eq(workspaces.id, id))
        .returning();
      return row ?? null;
    } catch (error) {
      wrapDbError('updateWorkspace', error);
    }
  }

  async listMembersForWorkspace(workspaceId: string): Promise<WorkspaceMember[]> {
    try {
      return await db
        .select()
        .from(workspaceMembers)
        .where(eq(workspaceMembers.workspaceId, workspaceId))
        .orderBy(asc(workspaceMembers.joinedAt));
    } catch (error) {
      wrapDbError('listMembersForWorkspace', error);
    }
  }

  async listMembershipsForUser(userId: string): Promise<WorkspaceMember[]> {
    try {
      return await db
        .select()
        .from(workspaceMembers)
        .where(eq(workspaceMembers.userId, userId));
    } catch (error) {
      wrapDbError('listMembershipsForUser', error);
    }
  }

  async getMembership(workspaceId: string, userId: string): Promise<WorkspaceMember | null> {
    try {
      const [row] = await db
        .select()
        .from(workspaceMembers)
        .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId)))
        .limit(1);
      return row ?? null;
    } catch (error) {
      wrapDbError('getMembership', error);
    }
  }

  async addMember(member: WorkspaceMember): Promise<WorkspaceMember> {
    try {
      const [row] = await db.insert(workspaceMembers).values(member).returning();
      return row;
    } catch (error) {
      wrapDbError('addMember', error);
    }
  }

  async updateMemberRole(
    workspaceId: string,
    memberId: string,
    role: WorkspaceMember['role'],
  ): Promise<WorkspaceMember | null> {
    try {
      const [row] = await db
        .update(workspaceMembers)
        .set({ role })
        .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.id, memberId)))
        .returning();
      return row ?? null;
    } catch (error) {
      wrapDbError('updateMemberRole', error);
    }
  }

  async removeMember(workspaceId: string, memberId: string): Promise<boolean> {
    try {
      const deleted = await db
        .delete(workspaceMembers)
        .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.id, memberId)))
        .returning({ id: workspaceMembers.id });
      return deleted.length > 0;
    } catch (error) {
      wrapDbError('removeMember', error);
    }
  }

  // Projects
  async listProjects(workspaceId: string): Promise<Project[]> {
    try {
      const rows = await db
        .select()
        .from(projects)
        .where(eq(projects.workspaceId, workspaceId))
        .orderBy(desc(projects.updatedAt));
      return rows.map((r) => ({
        ...r,
        discovery: r.discovery ?? null,
        latestScorecard: r.latestScorecard ?? null,
        latestLiveCheck: r.latestLiveCheck ?? null,
        sourceSnapshotMeta: r.sourceSnapshotMeta ?? null,
      }));
    } catch (error) {
      wrapDbError('listProjects', error);
    }
  }

  async getProject(workspaceId: string, projectId: string): Promise<Project | null> {
    try {
      const [r] = await db
        .select()
        .from(projects)
        .where(and(eq(projects.workspaceId, workspaceId), eq(projects.id, projectId)))
        .limit(1);
      if (!r) return null;
      return {
        ...r,
        discovery: r.discovery ?? null,
        latestScorecard: r.latestScorecard ?? null,
        latestLiveCheck: r.latestLiveCheck ?? null,
        sourceSnapshotMeta: r.sourceSnapshotMeta ?? null,
      };
    } catch (error) {
      wrapDbError('getProject', error);
    }
  }

  async createProject(project: Project): Promise<Project> {
    try {
      const [r] = await db.insert(projects).values(project).returning();
      return {
        ...r,
        discovery: r.discovery ?? null,
        latestScorecard: r.latestScorecard ?? null,
        latestLiveCheck: r.latestLiveCheck ?? null,
        sourceSnapshotMeta: r.sourceSnapshotMeta ?? null,
      };
    } catch (error) {
      wrapDbError('createProject', error);
    }
  }

  async updateProject(
    workspaceId: string,
    projectId: string,
    patch: Partial<Project>,
  ): Promise<Project | null> {
    try {
      const [r] = await db
        .update(projects)
        .set(patch)
        .where(and(eq(projects.workspaceId, workspaceId), eq(projects.id, projectId)))
        .returning();
      if (!r) return null;
      return {
        ...r,
        discovery: r.discovery ?? null,
        latestScorecard: r.latestScorecard ?? null,
        latestLiveCheck: r.latestLiveCheck ?? null,
        sourceSnapshotMeta: r.sourceSnapshotMeta ?? null,
      };
    } catch (error) {
      wrapDbError('updateProject', error);
    }
  }

  async deleteProject(workspaceId: string, projectId: string): Promise<boolean> {
    try {
      const deleted = await db
        .delete(projects)
        .where(and(eq(projects.workspaceId, workspaceId), eq(projects.id, projectId)))
        .returning({ id: projects.id });
      return deleted.length > 0;
    } catch (error) {
      wrapDbError('deleteProject', error);
    }
  }

  // Assessments
  async listAssessments(workspaceId: string, projectId?: string): Promise<Assessment[]> {
    try {
      const condition = projectId
        ? and(eq(assessments.workspaceId, workspaceId), eq(assessments.projectId, projectId))
        : eq(assessments.workspaceId, workspaceId);
      const rows = await db
        .select()
        .from(assessments)
        .where(condition)
        .orderBy(desc(assessments.startedAt));
      return rows.map(mapAssessmentRow);
    } catch (error) {
      wrapDbError('listAssessments', error);
    }
  }

  async getAssessment(workspaceId: string, assessmentId: string): Promise<Assessment | null> {
    try {
      const [r] = await db
        .select()
        .from(assessments)
        .where(and(eq(assessments.workspaceId, workspaceId), eq(assessments.id, assessmentId)))
        .limit(1);
      return r ? mapAssessmentRow(r) : null;
    } catch (error) {
      wrapDbError('getAssessment', error);
    }
  }

  async createAssessment(assessment: Assessment): Promise<Assessment> {
    try {
      const [r] = await db.insert(assessments).values(assessment).returning();
      return mapAssessmentRow(r);
    } catch (error) {
      wrapDbError('createAssessment', error);
    }
  }

  async updateAssessment(
    workspaceId: string,
    assessmentId: string,
    patch: Partial<Assessment>,
  ): Promise<Assessment | null> {
    try {
      const [r] = await db
        .update(assessments)
        .set(patch)
        .where(and(eq(assessments.workspaceId, workspaceId), eq(assessments.id, assessmentId)))
        .returning();
      return r ? mapAssessmentRow(r) : null;
    } catch (error) {
      wrapDbError('updateAssessment', error);
    }
  }

  // Findings
  async listFindings(
    workspaceId: string,
    filters?: { projectId?: string; assessmentId?: string; category?: string; severity?: string },
  ): Promise<Finding[]> {
    try {
      const clauses = [eq(findings.workspaceId, workspaceId)];
      if (filters?.projectId) clauses.push(eq(findings.projectId, filters.projectId));
      if (filters?.assessmentId) clauses.push(eq(findings.assessmentId, filters.assessmentId));
      if (filters?.category) clauses.push(eq(findings.category, filters.category as Finding['category']));
      if (filters?.severity) clauses.push(eq(findings.severity, filters.severity as Finding['severity']));

      const rows = await db
        .select()
        .from(findings)
        .where(and(...clauses))
        .orderBy(desc(findings.createdAt));

      return rows.map(mapFindingRow).sort((a, b) => {
        const diff = (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9);
        if (diff !== 0) return diff;
        return b.createdAt.localeCompare(a.createdAt);
      });
    } catch (error) {
      wrapDbError('listFindings', error);
    }
  }

  async getFinding(workspaceId: string, findingId: string): Promise<Finding | null> {
    try {
      const [row] = await db
        .select()
        .from(findings)
        .where(and(eq(findings.workspaceId, workspaceId), eq(findings.id, findingId)))
        .limit(1);
      return row ? mapFindingRow(row) : null;
    } catch (error) {
      wrapDbError('getFinding', error);
    }
  }

  async createFindings(items: Finding[]): Promise<Finding[]> {
    if (items.length === 0) return [];
    try {
      const rows = await db.insert(findings).values(items).returning();
      return rows.map(mapFindingRow);
    } catch (error) {
      wrapDbError('createFindings', error);
    }
  }

  async updateFinding(
    workspaceId: string,
    findingId: string,
    patch: Partial<Finding>,
  ): Promise<Finding | null> {
    try {
      const [row] = await db
        .update(findings)
        .set(patch)
        .where(and(eq(findings.workspaceId, workspaceId), eq(findings.id, findingId)))
        .returning();
      return row ? mapFindingRow(row) : null;
    } catch (error) {
      wrapDbError('updateFinding', error);
    }
  }

  // Optimizations
  async listOptimizations(workspaceId: string, projectId?: string): Promise<OptimizationProposal[]> {
    try {
      const condition = projectId
        ? and(eq(optimizations.workspaceId, workspaceId), eq(optimizations.projectId, projectId))
        : eq(optimizations.workspaceId, workspaceId);
      const rows = await db
        .select()
        .from(optimizations)
        .where(condition)
        .orderBy(desc(optimizations.updatedAt));

      return rows.map((r: any) => {
        let meta: Record<string, any> = {};
        if (Array.isArray(r.history)) {
          for (let i = r.history.length - 1; i >= 0; i--) {
            if (r.history[i]?.metadata && typeof r.history[i].metadata === 'object') {
              meta = r.history[i].metadata;
              break;
            }
          }
          if (!meta.moduleCategory && r.history[0]?.moduleCategory) {
            meta.moduleCategory = r.history[0].moduleCategory;
          }
        }
        return {
          ...r,
          moduleCategory: (meta.moduleCategory || 'code_refactoring') as OptimizationModuleCategory,
          originalCode: meta.originalCode ?? null,
          optimizedCode: meta.optimizedCode ?? null,
          impactAnalysis: meta.impactAnalysis ?? null,
          estimatedEffort: meta.estimatedEffort ?? null,
          measurableObjectives: meta.measurableObjectives ?? null,
          testResults: meta.testResults ?? null,
          benchmarkComparison: meta.benchmarkComparison ?? null,
          baselineSnapshot: meta.baselineSnapshot ?? null,
          verificationSnapshot: meta.verificationSnapshot ?? null,
          isolatedExecution: meta.isolatedExecution ?? null,
        };
      });
    } catch (error) {
      wrapDbError('listOptimizations', error);
    }
  }

  async getOptimization(workspaceId: string, optimizationId: string): Promise<OptimizationProposal | null> {
    try {
      const [row] = await db
        .select()
        .from(optimizations)
        .where(and(eq(optimizations.workspaceId, workspaceId), eq(optimizations.id, optimizationId)))
        .limit(1);
      if (!row) return null;

      let meta: Record<string, any> = {};
      const r = row as any;
      if (Array.isArray(r.history)) {
        for (let i = r.history.length - 1; i >= 0; i--) {
          if (r.history[i]?.metadata && typeof r.history[i].metadata === 'object') {
            meta = r.history[i].metadata;
            break;
          }
        }
      }
      return {
        ...row,
        moduleCategory: (meta.moduleCategory || 'code_refactoring') as OptimizationModuleCategory,
        originalCode: meta.originalCode ?? null,
        optimizedCode: meta.optimizedCode ?? null,
        impactAnalysis: meta.impactAnalysis ?? null,
        estimatedEffort: meta.estimatedEffort ?? null,
        measurableObjectives: meta.measurableObjectives ?? null,
        testResults: meta.testResults ?? null,
        benchmarkComparison: meta.benchmarkComparison ?? null,
        baselineSnapshot: meta.baselineSnapshot ?? null,
        verificationSnapshot: meta.verificationSnapshot ?? null,
        isolatedExecution: meta.isolatedExecution ?? null,
      };
    } catch (error) {
      wrapDbError('getOptimization', error);
    }
  }

  async createOptimization(item: OptimizationProposal): Promise<OptimizationProposal> {
    try {
      const meta = {
        moduleCategory: item.moduleCategory || 'code_refactoring',
        originalCode: item.originalCode || null,
        optimizedCode: item.optimizedCode || null,
        impactAnalysis: item.impactAnalysis || null,
        estimatedEffort: item.estimatedEffort || null,
        measurableObjectives: item.measurableObjectives || null,
        testResults: item.testResults || null,
        benchmarkComparison: item.benchmarkComparison || null,
        baselineSnapshot: item.baselineSnapshot || null,
        verificationSnapshot: item.verificationSnapshot || null,
        isolatedExecution: item.isolatedExecution || null,
      };

      const historyEntries = Array.isArray(item.history) && item.history.length > 0 ? [...item.history] : [
        { stage: item.stage, actor: item.createdBy, note: 'Optimization proposal created.', at: item.createdAt }
      ];
      historyEntries[historyEntries.length - 1] = {
        ...historyEntries[historyEntries.length - 1],
        metadata: meta,
      };

      const dbValues = {
        id: item.id,
        workspaceId: item.workspaceId,
        projectId: item.projectId,
        findingId: item.findingId || null,
        title: item.title,
        description: item.description,
        proposedChange: item.proposedChange,
        filesAffected: item.filesAffected || [],
        reason: item.reason,
        regressionRisks: item.regressionRisks,
        requiredTests: item.requiredTests,
        beforeMeasurement: item.beforeMeasurement || null,
        afterMeasurement: item.afterMeasurement || null,
        stage: item.stage,
        approvalStatus: item.approvalStatus,
        rollbackStatus: item.rollbackStatus,
        createdBy: item.createdBy,
        approvedBy: item.approvedBy || null,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
        history: historyEntries as any,
      };
      const [row] = await db.insert(optimizations).values(dbValues).returning();
      return {
        ...row,
        moduleCategory: item.moduleCategory || 'code_refactoring',
        originalCode: item.originalCode || null,
        optimizedCode: item.optimizedCode || null,
        impactAnalysis: item.impactAnalysis || null,
        estimatedEffort: item.estimatedEffort || null,
        measurableObjectives: item.measurableObjectives || null,
        testResults: item.testResults || null,
        benchmarkComparison: item.benchmarkComparison || null,
        baselineSnapshot: item.baselineSnapshot || null,
        verificationSnapshot: item.verificationSnapshot || null,
        isolatedExecution: item.isolatedExecution || null,
      };
    } catch (error) {
      wrapDbError('createOptimization', error);
    }
  }

  async updateOptimization(
    workspaceId: string,
    optimizationId: string,
    patch: Partial<OptimizationProposal>,
  ): Promise<OptimizationProposal | null> {
    try {
      const existing = await this.getOptimization(workspaceId, optimizationId);
      if (!existing) return null;

      const updatedMeta = {
        moduleCategory: patch.moduleCategory || existing.moduleCategory || 'code_refactoring',
        originalCode: patch.originalCode !== undefined ? patch.originalCode : existing.originalCode,
        optimizedCode: patch.optimizedCode !== undefined ? patch.optimizedCode : existing.optimizedCode,
        impactAnalysis: patch.impactAnalysis !== undefined ? patch.impactAnalysis : existing.impactAnalysis,
        estimatedEffort: patch.estimatedEffort !== undefined ? patch.estimatedEffort : existing.estimatedEffort,
        measurableObjectives: patch.measurableObjectives !== undefined ? patch.measurableObjectives : existing.measurableObjectives,
        testResults: patch.testResults !== undefined ? patch.testResults : existing.testResults,
        benchmarkComparison: patch.benchmarkComparison !== undefined ? patch.benchmarkComparison : existing.benchmarkComparison,
        baselineSnapshot: patch.baselineSnapshot !== undefined ? patch.baselineSnapshot : existing.baselineSnapshot,
        verificationSnapshot: patch.verificationSnapshot !== undefined ? patch.verificationSnapshot : existing.verificationSnapshot,
        isolatedExecution: patch.isolatedExecution !== undefined ? patch.isolatedExecution : existing.isolatedExecution,
      };

      const historyEntries = Array.isArray(patch.history)
        ? [...patch.history]
        : Array.isArray(existing.history)
        ? [...existing.history]
        : [];

      if (historyEntries.length === 0) {
        historyEntries.push({
          stage: patch.stage || existing.stage,
          actor: patch.approvedBy || existing.createdBy,
          note: 'Optimization updated.',
          at: new Date().toISOString(),
        });
      }

      historyEntries[historyEntries.length - 1] = {
        ...historyEntries[historyEntries.length - 1],
        metadata: updatedMeta,
      };

      const dbPatch: any = {};
      if (patch.stage !== undefined) dbPatch.stage = patch.stage;
      if (patch.approvalStatus !== undefined) dbPatch.approvalStatus = patch.approvalStatus;
      if (patch.rollbackStatus !== undefined) dbPatch.rollbackStatus = patch.rollbackStatus;
      if (patch.approvedBy !== undefined) dbPatch.approvedBy = patch.approvedBy;
      if (patch.afterMeasurement !== undefined) dbPatch.afterMeasurement = patch.afterMeasurement;
      if (patch.beforeMeasurement !== undefined) dbPatch.beforeMeasurement = patch.beforeMeasurement;
      if (patch.updatedAt !== undefined) dbPatch.updatedAt = patch.updatedAt;
      dbPatch.history = historyEntries;

      const [row] = await db
        .update(optimizations)
        .set(dbPatch)
        .where(and(eq(optimizations.workspaceId, workspaceId), eq(optimizations.id, optimizationId)))
        .returning();
      if (!row) return null;

      return {
        ...row,
        moduleCategory: updatedMeta.moduleCategory as OptimizationModuleCategory,
        originalCode: updatedMeta.originalCode,
        optimizedCode: updatedMeta.optimizedCode,
        impactAnalysis: updatedMeta.impactAnalysis,
        estimatedEffort: updatedMeta.estimatedEffort,
        measurableObjectives: updatedMeta.measurableObjectives,
        testResults: updatedMeta.testResults,
        benchmarkComparison: updatedMeta.benchmarkComparison,
        baselineSnapshot: updatedMeta.baselineSnapshot,
        verificationSnapshot: updatedMeta.verificationSnapshot,
        isolatedExecution: updatedMeta.isolatedExecution,
      };
    } catch (error) {
      wrapDbError('updateOptimization', error);
    }
  }

  async deleteOptimization(workspaceId: string, optimizationId: string): Promise<boolean> {
    try {
      const deleted = await db
        .delete(optimizations)
        .where(and(eq(optimizations.workspaceId, workspaceId), eq(optimizations.id, optimizationId)))
        .returning({ id: optimizations.id });
      return deleted.length > 0;
    } catch (error) {
      wrapDbError('deleteOptimization', error);
    }
  }

  // Copilot
  async listCopilotMessages(workspaceId: string, projectId?: string | null): Promise<CopilotMessage[]> {
    try {
      let condition = eq(copilotMessages.workspaceId, workspaceId);
      if (projectId !== undefined) {
        condition =
          projectId === null
            ? and(eq(copilotMessages.workspaceId, workspaceId), isNull(copilotMessages.projectId))!
            : and(eq(copilotMessages.workspaceId, workspaceId), eq(copilotMessages.projectId, projectId))!;
      }
      return await db
        .select()
        .from(copilotMessages)
        .where(condition)
        .orderBy(asc(copilotMessages.createdAt));
    } catch (error) {
      wrapDbError('listCopilotMessages', error);
    }
  }

  async createCopilotMessage(message: CopilotMessage): Promise<CopilotMessage> {
    try {
      const [row] = await db.insert(copilotMessages).values(message).returning();
      return row;
    } catch (error) {
      wrapDbError('createCopilotMessage', error);
    }
  }

  // Audit
  async listAuditEvents(workspaceId: string, limit = 150): Promise<AuditEvent[]> {
    try {
      return await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.workspaceId, workspaceId))
        .orderBy(desc(auditEvents.createdAt))
        .limit(limit);
    } catch (error) {
      wrapDbError('listAuditEvents', error);
    }
  }

  async createAuditEvent(event: AuditEvent): Promise<AuditEvent> {
    try {
      const [row] = await db.insert(auditEvents).values(event).returning();
      return row;
    } catch (error) {
      wrapDbError('createAuditEvent', error);
    }
  }

  // Notifications
  async listNotifications(workspaceId: string, userId?: string): Promise<NotificationItem[]> {
    try {
      const condition = userId
        ? and(
            eq(notifications.workspaceId, workspaceId),
            or(isNull(notifications.userId), eq(notifications.userId, userId)),
          )
        : eq(notifications.workspaceId, workspaceId);
      return await db
        .select()
        .from(notifications)
        .where(condition)
        .orderBy(desc(notifications.createdAt))
        .limit(100);
    } catch (error) {
      wrapDbError('listNotifications', error);
    }
  }

  async createNotification(notification: NotificationItem): Promise<NotificationItem> {
    try {
      const [row] = await db.insert(notifications).values(notification).returning();
      return row;
    } catch (error) {
      wrapDbError('createNotification', error);
    }
  }

  async markNotificationRead(
    workspaceId: string,
    notificationId: string,
    userId?: string,
  ): Promise<NotificationItem | null> {
    try {
      const condition = userId
        ? and(
            eq(notifications.workspaceId, workspaceId),
            eq(notifications.id, notificationId),
            or(isNull(notifications.userId), eq(notifications.userId, userId)),
          )
        : and(eq(notifications.workspaceId, workspaceId), eq(notifications.id, notificationId));
      const [row] = await db
        .update(notifications)
        .set({ read: true })
        .where(condition)
        .returning();
      return row ?? null;
    } catch (error) {
      wrapDbError('markNotificationRead', error);
    }
  }

  async markAllNotificationsRead(workspaceId: string, userId?: string): Promise<number> {
    try {
      const condition = userId
        ? and(
            eq(notifications.workspaceId, workspaceId),
            eq(notifications.read, false),
            or(isNull(notifications.userId), eq(notifications.userId, userId)),
          )
        : and(eq(notifications.workspaceId, workspaceId), eq(notifications.read, false));
      const updated = await db
        .update(notifications)
        .set({ read: true })
        .where(condition)
        .returning({ id: notifications.id });
      return updated.length;
    } catch (error) {
      wrapDbError('markAllNotificationsRead', error);
    }
  }

  // Engineering Standards
  async listStandards(workspaceId: string): Promise<EngineeringStandard[]> {
    try {
      return await db
        .select()
        .from(engineeringStandards)
        .where(eq(engineeringStandards.workspaceId, workspaceId))
        .orderBy(desc(engineeringStandards.createdAt));
    } catch (error) {
      wrapDbError('listStandards', error);
    }
  }

  async createStandard(standard: EngineeringStandard): Promise<EngineeringStandard> {
    try {
      const [row] = await db.insert(engineeringStandards).values(standard).returning();
      return row;
    } catch (error) {
      wrapDbError('createStandard', error);
    }
  }

  async updateStandard(
    workspaceId: string,
    standardId: string,
    patch: Partial<EngineeringStandard>,
  ): Promise<EngineeringStandard | null> {
    try {
      const [row] = await db
        .update(engineeringStandards)
        .set(patch)
        .where(
          and(
            eq(engineeringStandards.workspaceId, workspaceId),
            eq(engineeringStandards.id, standardId),
          ),
        )
        .returning();
      return row ?? null;
    } catch (error) {
      wrapDbError('updateStandard', error);
    }
  }

  async deleteStandard(workspaceId: string, standardId: string): Promise<boolean> {
    try {
      const deleted = await db
        .delete(engineeringStandards)
        .where(
          and(
            eq(engineeringStandards.workspaceId, workspaceId),
            eq(engineeringStandards.id, standardId),
          ),
        )
        .returning({ id: engineeringStandards.id });
      return deleted.length > 0;
    } catch (error) {
      wrapDbError('deleteStandard', error);
    }
  }

  // Visual Artifacts (omit heavy base64 in list view unless fetched individually)
  async listVisualArtifacts(
    workspaceId: string,
    filters?: { projectId?: string; assessmentId?: string; kind?: string },
  ): Promise<VisualArtifact[]> {
    try {
      const clauses = [eq(visualArtifacts.workspaceId, workspaceId)];
      if (filters?.projectId) clauses.push(eq(visualArtifacts.projectId, filters.projectId));
      if (filters?.assessmentId) clauses.push(eq(visualArtifacts.assessmentId, filters.assessmentId));
      if (filters?.kind) clauses.push(eq(visualArtifacts.kind, filters.kind as VisualArtifact['kind']));

      const rows = await db
        .select()
        .from(visualArtifacts)
        .where(and(...clauses))
        .orderBy(desc(visualArtifacts.createdAt))
        .limit(120);
      return rows;
    } catch (error) {
      wrapDbError('listVisualArtifacts', error);
    }
  }

  async getVisualArtifact(workspaceId: string, artifactId: string): Promise<VisualArtifact | null> {
    try {
      const [row] = await db
        .select()
        .from(visualArtifacts)
        .where(and(eq(visualArtifacts.workspaceId, workspaceId), eq(visualArtifacts.id, artifactId)))
        .limit(1);
      return row ?? null;
    } catch (error) {
      wrapDbError('getVisualArtifact', error);
    }
  }

  async createVisualArtifacts(items: VisualArtifact[]): Promise<VisualArtifact[]> {
    if (items.length === 0) return [];
    try {
      return await db.insert(visualArtifacts).values(items).returning();
    } catch (error) {
      wrapDbError('createVisualArtifacts', error);
    }
  }

  // Telemetry Snapshots
  async listTelemetrySnapshots(
    workspaceId: string,
    projectId: string,
    limit = 60,
  ): Promise<TelemetrySnapshot[]> {
    try {
      return await db
        .select()
        .from(telemetrySnapshots)
        .where(and(eq(telemetrySnapshots.workspaceId, workspaceId), eq(telemetrySnapshots.projectId, projectId)))
        .orderBy(desc(telemetrySnapshots.recordedAt))
        .limit(limit);
    } catch (error) {
      wrapDbError('listTelemetrySnapshots', error);
    }
  }

  async createTelemetrySnapshot(snapshot: TelemetrySnapshot): Promise<TelemetrySnapshot> {
    try {
      const [row] = await db.insert(telemetrySnapshots).values(snapshot).returning();
      return row;
    } catch (error) {
      wrapDbError('createTelemetrySnapshot', error);
    }
  }

  // Health & atomic composite mutations
  async checkHealth(): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
    const start = Date.now();
    try {
      await db.execute(sql`SELECT 1`);
      return { ok: true, latencyMs: Date.now() - start };
    } catch (error) {
      console.error('[SYSTEMOPTIMA Postgres] checkHealth failed:', error instanceof Error ? error.message : 'unknown');
      return { ok: false, latencyMs: Date.now() - start, error: 'Database connectivity check failed.' };
    }
  }

  async createUserWithWorkspace(params: {
    user: UserRecord;
    workspace: Workspace;
    member: WorkspaceMember;
    auditEvent: AuditEvent;
  }): Promise<{ user: UserRecord; workspace: Workspace; member: WorkspaceMember }> {
    try {
      return await db.transaction(async (tx) => {
        const [u] = await tx
          .insert(users)
          .values({
            ...params.user,
            email: params.user.email.toLowerCase(),
            tokenVersion: params.user.tokenVersion ?? 0,
          })
          .returning();
        const [ws] = await tx.insert(workspaces).values(params.workspace).returning();
        const [mem] = await tx.insert(workspaceMembers).values(params.member).returning();
        await tx.insert(auditEvents).values(params.auditEvent);
        return { user: { ...u }, workspace: ws, member: mem };
      });
    } catch (error) {
      wrapDbError('createUserWithWorkspace', error);
    }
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
    try {
      return await db.transaction(async (tx) => {
        const [existingAsmt] = await tx
          .select({ id: assessments.id })
          .from(assessments)
          .where(and(eq(assessments.workspaceId, params.workspaceId), eq(assessments.id, params.assessment.id)))
          .limit(1);

        const [asmt] = existingAsmt
          ? await tx
              .update(assessments)
              .set(params.assessment)
              .where(and(eq(assessments.workspaceId, params.workspaceId), eq(assessments.id, params.assessment.id)))
              .returning()
          : await tx.insert(assessments).values(params.assessment).returning();

        if (params.findings.length > 0) {
          await tx.insert(findings).values(params.findings);
        }
        if (params.visualArtifacts && params.visualArtifacts.length > 0) {
          await tx.insert(visualArtifacts).values(params.visualArtifacts);
        }
        const [prj] = await tx
          .update(projects)
          .set(params.projectPatch)
          .where(and(eq(projects.workspaceId, params.workspaceId), eq(projects.id, params.projectId)))
          .returning();
        await tx.insert(auditEvents).values(params.auditEvent);
        if (params.notification) {
          await tx.insert(notifications).values(params.notification);
        }
        return {
          assessment: mapAssessmentRow(asmt),
          project: prj
            ? {
                ...prj,
                discovery: prj.discovery ?? null,
                latestScorecard: prj.latestScorecard ?? null,
                latestLiveCheck: prj.latestLiveCheck ?? null,
                sourceSnapshotMeta: prj.sourceSnapshotMeta ?? null,
              }
            : null,
        };
      });
    } catch (error) {
      wrapDbError('saveAssessmentAtomically', error);
    }
  }

  // Reports
  async listReports(workspaceId: string, projectId?: string): Promise<ReportDocument[]> {
    try {
      const condition = projectId
        ? and(eq(reports.workspaceId, workspaceId), eq(reports.projectId, projectId))
        : eq(reports.workspaceId, workspaceId);
      return await db.select().from(reports).where(condition).orderBy(desc(reports.generatedAt));
    } catch (error) {
      wrapDbError('listReports', error);
    }
  }

  async getReport(workspaceId: string, reportId: string): Promise<ReportDocument | null> {
    try {
      const [row] = await db
        .select()
        .from(reports)
        .where(and(eq(reports.workspaceId, workspaceId), eq(reports.id, reportId)))
        .limit(1);
      return row ?? null;
    } catch (error) {
      wrapDbError('getReport', error);
    }
  }

  async createReport(report: ReportDocument): Promise<ReportDocument> {
    try {
      const [row] = await db.insert(reports).values(report).returning();
      return row;
    } catch (error) {
      wrapDbError('createReport', error);
    }
  }

  async deleteReport(workspaceId: string, reportId: string): Promise<boolean> {
    try {
      const deleted = await db
        .delete(reports)
        .where(and(eq(reports.workspaceId, workspaceId), eq(reports.id, reportId)))
        .returning({ id: reports.id });
      return deleted.length > 0;
    } catch (error) {
      wrapDbError('deleteReport', error);
    }
  }
}
