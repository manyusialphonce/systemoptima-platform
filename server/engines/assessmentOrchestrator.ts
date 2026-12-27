import { EventEmitter } from 'events';
import type {
  Assessment,
  ScanLogEntry,
  ScanStage,
  ScanStageStatus,
} from '../../src/shared/types.js';
import { repository } from '../storage/index.js';

export const ENGINE_VERSIONS = {
  orchestrator: '1.1.0',
  liveAssessor: '2.0.0',
  browserInspector: '1.0.0',
  loadTester: '1.0.0',
  apiInspector: '1.0.0',
  astAnalyzer: '1.0.0',
  osvClient: '1.0.0',
  staticAnalyzer: '2.0.0',
  discovery: '1.2.0',
};

export interface OrchestratorEvent {
  type:
    | 'assessment:created'
    | 'assessment:stage'
    | 'assessment:log'
    | 'assessment:completed'
    | 'assessment:failed'
    | 'assessment:cancelled';
  workspaceId: string;
  assessmentId: string;
  projectId: string;
  status: Assessment['status'];
  progressPct: number;
  stage?: ScanStage;
  log?: ScanLogEntry;
  summary?: string;
  error?: string | null;
  at: string;
}

class AssessmentOrchestrator {
  private readonly emitter = new EventEmitter();
  private readonly activeJobs = new Map<
    string,
    {
      workspaceId: string;
      controller: AbortController;
      timeoutHandle: NodeJS.Timeout | null;
    }
  >();
  private runningCount = 0;
  private readonly maxConcurrent = 3;

  constructor() {
    this.emitter.setMaxListeners(100);
  }

  subscribe(workspaceId: string, listener: (event: OrchestratorEvent) => void): () => void {
    const channel = `ws:${workspaceId}`;
    this.emitter.on(channel, listener);
    return () => {
      this.emitter.off(channel, listener);
    };
  }

  emit(event: OrchestratorEvent): void {
    this.emitter.emit(`ws:${event.workspaceId}`, event);
  }

  isActive(assessmentId: string): boolean {
    return this.activeJobs.has(assessmentId);
  }

  getActiveCount(): number {
    return this.activeJobs.size;
  }

  canStartImmediately(): boolean {
    return this.runningCount < this.maxConcurrent;
  }

  registerJob(workspaceId: string, assessmentId: string, timeoutMs = 90_000): AbortController {
    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => {
      controller.abort(new Error(`Assessment timed out after ${Math.round(timeoutMs / 1000)}s.`));
    }, timeoutMs);
    this.activeJobs.set(assessmentId, { workspaceId, controller, timeoutHandle });
    this.runningCount += 1;
    return controller;
  }

  releaseJob(assessmentId: string): void {
    const job = this.activeJobs.get(assessmentId);
    if (!job) return;
    if (job.timeoutHandle) clearTimeout(job.timeoutHandle);
    this.activeJobs.delete(assessmentId);
    this.runningCount = Math.max(0, this.runningCount - 1);
  }

  cancelJob(workspaceId: string, assessmentId: string, reason = 'Cancelled by user.'): boolean {
    const job = this.activeJobs.get(assessmentId);
    if (!job || job.workspaceId !== workspaceId) return false;
    job.controller.abort(new Error(reason));
    return true;
  }
}

export const orchestrator = new AssessmentOrchestrator();

export function computeStageProgress(stages: ScanStage[]): number {
  if (stages.length === 0) return 0;
  const terminal = stages.filter(
    (s) =>
      s.status === 'completed' ||
      s.status === 'failed' ||
      s.status === 'skipped' ||
      s.status === 'cancelled',
  ).length;
  return Math.round((terminal / stages.length) * 100);
}

export class ScanTracker {
  public stages: ScanStage[];
  public logs: ScanLogEntry[] = [];
  private readonly workspaceId: string;
  private readonly assessmentId: string;
  private readonly projectId: string;
  private readonly persistUpdates: boolean;

  constructor(params: {
    workspaceId: string;
    assessmentId: string;
    projectId: string;
    stages: { key: string; label: string }[];
    persistUpdates?: boolean;
  }) {
    this.workspaceId = params.workspaceId;
    this.assessmentId = params.assessmentId;
    this.projectId = params.projectId;
    this.persistUpdates = params.persistUpdates ?? true;
    this.stages = params.stages.map((s) => ({
      key: s.key,
      label: s.label,
      status: 'pending',
      startedAt: null,
      completedAt: null,
      durationMs: null,
      detail: null,
    }));
  }

  async log(stage: string, message: string, level: ScanLogEntry['level'] = 'info'): Promise<void> {
    const entry: ScanLogEntry = { at: new Date().toISOString(), level, stage, message };
    this.logs.push(entry);
    if (this.logs.length > 200) this.logs = this.logs.slice(-200);
    orchestrator.emit({
      type: 'assessment:log',
      workspaceId: this.workspaceId,
      assessmentId: this.assessmentId,
      projectId: this.projectId,
      status: 'running',
      progressPct: computeStageProgress(this.stages),
      log: entry,
      at: entry.at,
    });
  }

  async setStage(
    key: string,
    status: ScanStageStatus,
    detail: string | null = null,
  ): Promise<void> {
    const now = new Date().toISOString();
    const target = this.stages.find((s) => s.key === key);
    if (!target) return;

    if (status === 'running') {
      target.startedAt = now;
    } else if (
      status === 'completed' ||
      status === 'failed' ||
      status === 'skipped' ||
      status === 'cancelled'
    ) {
      if (!target.startedAt) target.startedAt = now;
      target.completedAt = now;
      target.durationMs = Math.max(0, new Date(now).getTime() - new Date(target.startedAt).getTime());
    }
    target.status = status;
    target.detail = detail;

    const progressPct = computeStageProgress(this.stages);
    orchestrator.emit({
      type: 'assessment:stage',
      workspaceId: this.workspaceId,
      assessmentId: this.assessmentId,
      projectId: this.projectId,
      status: 'running',
      progressPct,
      stage: { ...target },
      at: now,
    });

    if (this.persistUpdates) {
      await repository
        .updateAssessment(this.workspaceId, this.assessmentId, {
          status: 'running',
          stages: this.stages.map((s) => ({ ...s })),
          progressPct,
          logs: [...this.logs],
        })
        .catch(() => {
          // Non-fatal progress persistence warning; final atomic commit guarantees integrity
        });
    }
  }

  getCounts(): { completed: number; failed: number; skipped: number } {
    let completed = 0;
    let failed = 0;
    let skipped = 0;
    for (const s of this.stages) {
      if (s.status === 'completed') completed += 1;
      else if (s.status === 'failed') failed += 1;
      else if (s.status === 'skipped' || s.status === 'cancelled') skipped += 1;
    }
    return { completed, failed, skipped };
  }

  cancelRemaining(reason = 'Cancelled before stage started.'): void {
    const now = new Date().toISOString();
    for (const s of this.stages) {
      if (s.status === 'pending' || s.status === 'running') {
        s.status = 'cancelled';
        s.completedAt = now;
        s.detail = reason;
      }
    }
  }
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  options: { retries?: number; delayMs?: number; signal?: AbortSignal } = {},
): Promise<T> {
  const retries = options.retries ?? 1;
  const delayMs = options.delayMs ?? 250;
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (options.signal?.aborted) {
      throw options.signal.reason instanceof Error
        ? options.signal.reason
        : new Error('Operation cancelled.');
    }
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt < retries && !options.signal?.aborted) {
        await new Promise((resolve) => setTimeout(resolve, delayMs * (attempt + 1)));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Operation failed after retry.');
}
