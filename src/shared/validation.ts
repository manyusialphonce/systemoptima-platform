import { z } from 'zod';

export const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(100),
  email: z.string().trim().email('Enter a valid email address').max(180).toLowerCase(),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password is too long'),
  title: z.string().trim().max(100).optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').max(180).toLowerCase(),
  password: z.string().min(1, 'Password is required').max(128),
});

export const passwordResetRequestSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').max(180).toLowerCase(),
});

export const passwordResetConfirmSchema = z.object({
  token: z.string().trim().min(16).max(200),
  newPassword: z.string().min(8).max(128),
});

export const verifyEmailConfirmSchema = z.object({
  token: z.string().trim().min(16, 'Invalid verification token').max(200),
});

export const resendVerificationSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').max(180).toLowerCase().optional(),
});

export const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  title: z.string().trim().max(100).optional().default(''),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required').max(128),
    newPassword: z
      .string()
      .min(8, 'New password must be at least 8 characters')
      .max(128, 'Password is too long'),
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    message: 'New password must be different from your current password.',
    path: ['newPassword'],
  });

export const createWorkspaceSchema = z.object({
  name: z.string().trim().min(2, 'Workspace name must be at least 2 characters').max(80),
  type: z.enum(['personal', 'team']).default('team'),
  description: z.string().trim().max(300).optional().default(''),
});

export const updateWorkspaceSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).optional().default(''),
});

export const addMemberSchema = z.object({
  email: z.string().trim().email().max(180).toLowerCase(),
  role: z.enum(['admin', 'engineer', 'viewer']),
});

export const updateMemberRoleSchema = z.object({
  role: z.enum(['admin', 'engineer', 'viewer']),
});

const safeHttpUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine(
    (value) => {
      if (!value) return true;
      try {
        const parsed = new URL(value);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
        if (parsed.username || parsed.password) return false;
        return true;
      } catch {
        return false;
      }
    },
    { message: 'URL must start with http:// or https:// without embedded credentials' },
  );

export const createProjectSchema = z.object({
  name: z.string().trim().min(2, 'Project name must be at least 2 characters').max(100),
  description: z.string().trim().max(500).optional().default(''),
  sourceType: z.enum([
    'github',
    'gitlab',
    'zip',
    'live_url',
    'live_system',
    'api',
    'monitoring_agent',
    'hybrid',
    'manual',
  ]),
  repositoryUrl: safeHttpUrlSchema.nullable().optional(),
  liveUrl: safeHttpUrlSchema.nullable().optional(),
  branch: z.string().trim().min(1).max(100).optional().default('main'),
});

export const updateProjectSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  description: z.string().trim().max(500).optional(),
  repositoryUrl: safeHttpUrlSchema.nullable().optional(),
  liveUrl: safeHttpUrlSchema.nullable().optional(),
  branch: z.string().trim().min(1).max(100).optional(),
  status: z.enum(['active', 'archived']).optional(),
});

export const liveAssessmentSchema = z.object({
  projectId: z.string().trim().min(1).max(128),
  url: z
    .string()
    .trim()
    .url('Enter a valid URL')
    .max(500)
    .refine((val) => {
      const p = new URL(val).protocol;
      return p === 'http:' || p === 'https:';
    }, 'Only http:// and https:// URLs are permitted'),
  authorized: z.literal(true, {
    message: 'Confirm you are authorized to run read-only checks on this URL.',
  }),
  checkExternalLinks: z.boolean().optional().default(false),
  runBrowserInspection: z.boolean().optional().default(true),
  async: z.boolean().optional().default(false),
});

export const apiInspectionSchema = z.object({
  projectId: z.string().trim().min(1).max(128),
  baseUrl: z
    .string()
    .trim()
    .url('Enter a valid API base URL')
    .max(500)
    .refine((val) => {
      const p = new URL(val).protocol;
      return p === 'http:' || p === 'https:';
    }, 'Only http:// and https:// URLs are permitted'),
  openApiUrl: safeHttpUrlSchema.nullable().optional(),
  graphqlUrl: safeHttpUrlSchema.nullable().optional(),
  bearerToken: z.string().trim().max(2048).optional(),
  authorized: z.literal(true, {
    message: 'Confirm you are authorized to inspect this API endpoint.',
  }),
});

export const loadTestSchema = z.object({
  projectId: z.string().trim().min(1).max(128),
  url: z
    .string()
    .trim()
    .url('Enter a valid target URL')
    .max(500)
    .refine((val) => {
      const p = new URL(val).protocol;
      return p === 'http:' || p === 'https:';
    }, 'Only http:// and https:// URLs are permitted'),
  method: z.enum(['GET', 'HEAD']).optional().default('HEAD'),
  concurrency: z.number().int().min(1).max(10).optional().default(3),
  maxRequests: z.number().int().min(5).max(200).optional().default(20),
  durationLimitMs: z.number().int().min(1000).max(15000).optional().default(8000),
  rpsLimit: z.number().int().min(1).max(25).optional().default(10),
  authorized: z.literal(true, {
    message: 'Confirm explicit authorization and scope approval before running a bounded load test.',
  }),
});

export const telemetryIngestSchema = z.object({
  source: z.string().trim().min(1).max(100).default('monitoring-agent'),
  agentVersion: z.string().trim().max(40).nullable().optional(),
  cpuPct: z.number().min(0).max(100).nullable().optional(),
  memoryPct: z.number().min(0).max(100).nullable().optional(),
  memoryUsedMb: z.number().min(0).max(10_000_000).nullable().optional(),
  uptimeSec: z.number().min(0).max(10_000_000_000).nullable().optional(),
  errorRatePct: z.number().min(0).max(100).nullable().optional(),
  requestRateRps: z.number().min(0).max(10_000_000).nullable().optional(),
  dbConnected: z.boolean().nullable().optional(),
  dbPoolActive: z.number().int().min(0).max(100_000).nullable().optional(),
  dbPoolIdle: z.number().int().min(0).max(100_000).nullable().optional(),
  dbSlowQueries: z.number().int().min(0).max(10_000_000).nullable().optional(),
  dbAvgQueryMs: z.number().min(0).max(1_000_000).nullable().optional(),
  dbMissingIndexHints: z.array(z.string().trim().max(300)).max(25).optional().default([]),
  notes: z.string().trim().max(500).nullable().optional(),
});

export const updateFindingStatusSchema = z.object({
  verificationStatus: z.enum([
    'detected',
    'analyzed',
    'recommended',
    'approved',
    'fixed',
    'verified',
    'unverified',
    'needs_review',
    'resolved',
    'dismissed',
    'reopened',
  ]),
  note: z.string().trim().max(500).optional().default(''),
});

export const createOptimizationSchema = z.object({
  projectId: z.string().trim().min(1).max(128),
  findingId: z.string().trim().max(128).nullable().optional(),
  title: z.string().trim().min(3).max(140),
  description: z.string().trim().min(5).max(2000),
  moduleCategory: z.enum([
    'architecture',
    'code_refactoring',
    'frontend_web',
    'backend_api',
    'database_query',
    'api_integration',
    'performance',
    'security_hardening',
    'infrastructure_cloud',
    'devops_cicd',
    'scalability_reliability',
    'testing_quality',
    'ux_accessibility',
    'technical_debt',
    'cross_domain_root_cause',
    'architecture_dependency',
    'memory_resource',
    'build_deployment',
  ]).default('code_refactoring'),
  originalCode: z.string().trim().max(4000).nullable().optional(),
  optimizedCode: z.string().trim().max(4000).nullable().optional(),
  proposedChange: z.string().trim().min(3).max(4000),
  filesAffected: z.array(z.string().trim().min(1).max(300)).max(50).default([]),
  reason: z.string().trim().min(3).max(1000),
  impactAnalysis: z.string().trim().max(2000).nullable().optional(),
  estimatedEffort: z.string().trim().max(100).nullable().optional(),
  measurableObjectives: z.string().trim().max(1000).nullable().optional(),
  regressionRisks: z.string().trim().max(1000).default('Review dependent paths before deploying.'),
  requiredTests: z.string().trim().max(1000).default('Run unit, integration, and smoke tests.'),
  beforeMeasurement: z.string().trim().max(500).nullable().optional(),
});

export const transitionOptimizationSchema = z.object({
  stage: z.enum([
    'discover',
    'understand',
    'baseline',
    'analyze',
    'profile',
    'diagnose',
    'prioritize',
    'propose',
    'in_review',
    'approved',
    'applied_isolated',
    'testing',
    'benchmarked',
    'verified',
    'accepted',
    'rolled_back',
    'rejected',
    'documented',
    'monitored',
    'improved',
    // Compatibility aliases
    'detected',
    'analyzed',
    'recommended',
    'implemented',
  ]),
  note: z.string().trim().max(500).optional().default(''),
  afterMeasurement: z.string().trim().max(500).nullable().optional(),
});

export const copilotRequestSchema = z.object({
  projectId: z.string().trim().max(128).nullable().optional(),
  question: z.string().trim().min(3, 'Enter a question for the copilot').max(2000),
});

export const createReportSchema = z.object({
  projectId: z.string().trim().min(1).max(128),
  type: z.enum(['technical', 'executive']),
});

export const createStandardSchema = z.object({
  title: z.string().trim().min(3).max(140),
  category: z.enum([
    'security',
    'code_quality',
    'architecture',
    'performance',
    'reliability',
    'maintainability',
    'testing',
    'devops',
    'api',
    'database',
    'live_web',
    'accessibility',
    'technical_debt',
  ]),
  severity: z.enum(['critical', 'high', 'medium', 'low', 'info']),
  requirement: z.string().trim().min(5).max(1000),
});

export const toggleStandardSchema = z.object({
  enabled: z.boolean(),
});

export const sourceFilesAnalysisSchema = z.object({
  sourceLabel: z.string().trim().min(1).max(200).optional(),
  files: z
    .array(
      z.object({
        path: z.string().trim().min(1).max(400),
        content: z.string().max(200_000),
      }),
    )
    .min(1)
    .max(500),
});

export const githubImportSchema = z.object({
  projectId: z.string().trim().min(1).max(128),
  repositoryUrl: z.string().trim().url().max(400),
  branch: z.string().trim().max(100).optional(),
});
