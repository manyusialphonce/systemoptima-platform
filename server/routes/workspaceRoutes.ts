import { Router } from 'express';
import {
  addMemberSchema,
  createStandardSchema,
  createWorkspaceSchema,
  toggleStandardSchema,
  updateMemberRoleSchema,
  updateWorkspaceSchema,
} from '../../src/shared/validation.js';
import { APP_CONFIG } from '../config.js';
import {
  requireAuth,
  requireVerifiedEmailFor,
  requireWorkspaceRole,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import { generateId, slugify } from '../security/crypto.js';
import { repository } from '../storage/index.js';

const router = Router();

router.get('/', requireAuth, requireVerifiedEmailFor('strict'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.user!.id;
    const workspaces = await repository.listWorkspacesForUser(userId);
    const memberships = await repository.listMembershipsForUser(userId);
    const roleMap = new Map(memberships.map((m) => [m.workspaceId, m.role]));

    const enriched = await Promise.all(
      workspaces.map(async (ws) => {
        const [members, projects] = await Promise.all([
          repository.listMembersForWorkspace(ws.id),
          repository.listProjects(ws.id),
        ]);
        return {
          ...ws,
          memberRole: roleMap.get(ws.id) || 'viewer',
          memberCount: members.length,
          projectCount: projects.length,
        };
      }),
    );

    res.json({ workspaces: enriched });
  } catch (err) {
    next(err);
  }
});

router.post('/', requireAuth, requireVerifiedEmailFor('strict'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = createWorkspaceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid workspace details.' });
      return;
    }
    if (
      parsed.data.type === 'team' &&
      !req.user!.emailVerified &&
      (APP_CONFIG.unverifiedAccountPolicy === 'collaboration' ||
        APP_CONFIG.unverifiedAccountPolicy === 'strict')
    ) {
      res.status(403).json({
        error: 'Verify your email address before inviting team members or creating team workspaces.',
        code: 'EMAIL_VERIFICATION_REQUIRED',
      });
      return;
    }

    const now = new Date().toISOString();
    const workspaceId = generateId('ws');
    const ws = await repository.createWorkspace({
      id: workspaceId,
      name: parsed.data.name,
      slug: `${slugify(parsed.data.name)}-${workspaceId.slice(-4)}`,
      type: parsed.data.type,
      description: parsed.data.description || '',
      ownerId: req.user!.id,
      createdAt: now,
      updatedAt: now,
    });

    await repository.addMember({
      id: generateId('mem'),
      workspaceId,
      userId: req.user!.id,
      email: req.user!.email,
      fullName: req.user!.fullName,
      role: 'owner',
      joinedAt: now,
    });

    await repository.createAuditEvent({
      id: generateId('aud'),
      workspaceId,
      actorId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'workspace.created',
      targetType: 'workspace',
      targetId: workspaceId,
      summary: `Created ${ws.type} workspace "${ws.name}".`,
      createdAt: now,
    });

    res.status(201).json({
      workspace: {
        ...ws,
        memberRole: 'owner',
        memberCount: 1,
        projectCount: 0,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.patch(
  '/:workspaceId',
  requireAuth,
  requireWorkspaceRole('admin'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = updateWorkspaceSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid workspace update.' });
        return;
      }

      const updated = await repository.updateWorkspace(req.workspaceId!, {
        name: parsed.data.name,
        description: parsed.data.description,
        updatedAt: new Date().toISOString(),
      });

      await repository.createAuditEvent({
        id: generateId('aud'),
        workspaceId: req.workspaceId!,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'workspace.updated',
        targetType: 'workspace',
        targetId: req.workspaceId!,
        summary: `Updated workspace settings for "${parsed.data.name}".`,
        createdAt: new Date().toISOString(),
      });

      res.json({ workspace: updated });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/:workspaceId/members',
  requireAuth,
  requireWorkspaceRole('viewer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const members = await repository.listMembersForWorkspace(req.workspaceId!);
      res.json({ members });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:workspaceId/members',
  requireAuth,
  requireWorkspaceRole('admin'),
  requireVerifiedEmailFor('collaboration'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = addMemberSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid member details.' });
        return;
      }

      const targetUser = await repository.getUserByEmail(parsed.data.email);
      if (!targetUser) {
        res.status(404).json({
          error: 'No registered SYSTEMOPTIMA account found with that email. Ask them to register first.',
        });
        return;
      }

      const existing = await repository.getMembership(req.workspaceId!, targetUser.id);
      if (existing) {
        res.status(409).json({ error: 'This user is already a member of the workspace.' });
        return;
      }

      const now = new Date().toISOString();
      const member = await repository.addMember({
        id: generateId('mem'),
        workspaceId: req.workspaceId!,
        userId: targetUser.id,
        email: targetUser.email,
        fullName: targetUser.fullName,
        role: parsed.data.role,
        joinedAt: now,
      });

      await repository.createAuditEvent({
        id: generateId('aud'),
        workspaceId: req.workspaceId!,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'member.added',
        targetType: 'member',
        targetId: member.id,
        summary: `Added ${member.email} as ${member.role}.`,
        createdAt: now,
      });

      res.status(201).json({ member });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  '/:workspaceId/members/:memberId',
  requireAuth,
  requireWorkspaceRole('admin'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = updateMemberRoleSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid role selection.' });
        return;
      }

      const members = await repository.listMembersForWorkspace(req.workspaceId!);
      const target = members.find((m) => m.id === req.params.memberId);
      if (!target) {
        res.status(404).json({ error: 'Member not found.' });
        return;
      }
      if (target.role === 'owner') {
        res.status(400).json({ error: 'The workspace owner role cannot be modified here.' });
        return;
      }

      const updated = await repository.updateMemberRole(req.workspaceId!, target.id, parsed.data.role);
      await repository.createAuditEvent({
        id: generateId('aud'),
        workspaceId: req.workspaceId!,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'member.role_updated',
        targetType: 'member',
        targetId: target.id,
        summary: `Changed ${target.email} role from ${target.role} to ${parsed.data.role}.`,
        createdAt: new Date().toISOString(),
      });
      res.json({ member: updated });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  '/:workspaceId/members/:memberId',
  requireAuth,
  requireWorkspaceRole('admin'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const members = await repository.listMembersForWorkspace(req.workspaceId!);
      const target = members.find((m) => m.id === req.params.memberId);
      if (!target) {
        res.status(404).json({ error: 'Member not found.' });
        return;
      }
      if (target.role === 'owner') {
        res.status(400).json({ error: 'The workspace owner cannot be removed.' });
        return;
      }

      await repository.removeMember(req.workspaceId!, target.id);
      await repository.createAuditEvent({
        id: generateId('aud'),
        workspaceId: req.workspaceId!,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'member.removed',
        targetType: 'member',
        targetId: target.id,
        summary: `Removed ${target.email} from workspace.`,
        createdAt: new Date().toISOString(),
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/:workspaceId/audit',
  requireAuth,
  requireWorkspaceRole('viewer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const events = await repository.listAuditEvents(req.workspaceId!, 200);
      res.json({ events });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/:workspaceId/notifications',
  requireAuth,
  requireWorkspaceRole('viewer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const notifications = await repository.listNotifications(req.workspaceId!, req.user!.id);
      res.json({ notifications });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:workspaceId/notifications/:notificationId/read',
  requireAuth,
  requireWorkspaceRole('viewer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const updated = await repository.markNotificationRead(
        req.workspaceId!,
        String(req.params.notificationId),
        req.user!.id,
      );
      if (!updated) {
        res.status(404).json({ error: 'Notification not found.' });
        return;
      }
      res.json({ notification: updated });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:workspaceId/notifications/read-all',
  requireAuth,
  requireWorkspaceRole('viewer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const count = await repository.markAllNotificationsRead(req.workspaceId!, req.user!.id);
      res.json({ updated: count });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/:workspaceId/standards',
  requireAuth,
  requireWorkspaceRole('viewer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const standards = await repository.listStandards(req.workspaceId!);
      res.json({ standards });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:workspaceId/standards',
  requireAuth,
  requireWorkspaceRole('engineer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = createStandardSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid standard.' });
        return;
      }

      const now = new Date().toISOString();
      const standard = await repository.createStandard({
        id: generateId('std'),
        workspaceId: req.workspaceId!,
        title: parsed.data.title,
        category: parsed.data.category,
        severity: parsed.data.severity,
        requirement: parsed.data.requirement,
        enabled: true,
        createdBy: req.user!.email,
        createdAt: now,
        updatedAt: now,
      });

      await repository.createAuditEvent({
        id: generateId('aud'),
        workspaceId: req.workspaceId!,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'standard.created',
        targetType: 'standard',
        targetId: standard.id,
        summary: `Added engineering standard "${standard.title}".`,
        createdAt: now,
      });

      res.status(201).json({ standard });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  '/:workspaceId/standards/:standardId',
  requireAuth,
  requireWorkspaceRole('engineer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = toggleStandardSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid toggle payload.' });
        return;
      }
      const updated = await repository.updateStandard(
        req.workspaceId!,
        String(req.params.standardId),
        { enabled: parsed.data.enabled, updatedAt: new Date().toISOString() },
      );
      if (!updated) {
        res.status(404).json({ error: 'Engineering standard not found.' });
        return;
      }
      res.json({ standard: updated });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  '/:workspaceId/standards/:standardId',
  requireAuth,
  requireWorkspaceRole('admin'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const deleted = await repository.deleteStandard(req.workspaceId!, String(req.params.standardId));
      if (!deleted) {
        res.status(404).json({ error: 'Standard not found.' });
        return;
      }
      await repository.createAuditEvent({
        id: generateId('aud'),
        workspaceId: req.workspaceId!,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'standard.deleted',
        targetType: 'standard',
        targetId: String(req.params.standardId),
        summary: 'Removed an engineering standard.',
        createdAt: new Date().toISOString(),
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  '/:workspaceId/integrations',
  requireAuth,
  requireWorkspaceRole('viewer'),
  async (_req, res) => {
    res.json({
      integrations: [
        {
          id: 'github-rest',
          name: 'GitHub Repository Import',
          category: 'Source Control',
          status: APP_CONFIG.githubTokenConfigured ? 'configured' : 'available_public',
          detail: APP_CONFIG.githubTokenConfigured
            ? 'Server-side GITHUB_TOKEN configured for public and private repositories.'
            : 'Public GitHub repositories can be imported directly via REST API. Set GITHUB_TOKEN on the server for private repos and higher rate limits.',
        },
        {
          id: 'gitlab',
          name: 'GitLab OAuth & Sync',
          category: 'Source Control',
          status: 'not_configured',
          detail: 'Requires GitLab OAuth application credentials and webhook endpoint registration. Use ZIP upload in the meantime.',
        },
        {
          id: 'gemini-copilot',
          name: 'AI Engineering Copilot',
          category: 'AI Reasoning',
          status: APP_CONFIG.geminiConfigured ? 'configured' : 'not_configured',
          detail: APP_CONFIG.geminiConfigured
            ? 'Server-side Gemini API integration active via Interactions API.'
            : 'GEMINI_API_KEY is not configured on the server.',
        },
        {
          id: 'database',
          name: 'Cloud SQL PostgreSQL',
          category: 'Persistence',
          status: repository.backendName === 'cloudsql-postgresql' ? 'configured' : 'not_configured',
          detail:
            repository.backendName === 'cloudsql-postgresql'
              ? 'Active relational PostgreSQL persistence via Drizzle ORM and Cloud SQL Auth Proxy.'
              : `Currently running on "${repository.backendName}" behind SystemOptimaRepository. Configure SQL_* variables to switch to Cloud SQL PostgreSQL.`,
        },
        {
          id: 'smtp',
          name: 'SMTP Email Delivery',
          category: 'Notifications',
          status: APP_CONFIG.smtpConfigured ? 'configured' : 'not_configured',
          detail: APP_CONFIG.smtpConfigured
            ? 'SMTP server configured for verification and password reset emails.'
            : 'Set SMTP_HOST and SMTP_FROM on the server to enable transactional email.',
        },
        {
          id: 'ci-webhooks',
          name: 'CI/CD Pipeline Webhooks',
          category: 'Automation',
          status: 'not_configured',
          detail: 'Automated PR and build webhooks are not yet connected. Run assessments on demand from Projects or Assessments.',
        },
        {
          id: 'apm-monitoring',
          name: 'Continuous APM & Synthetic Monitoring',
          category: 'Observability',
          status: 'not_configured',
          detail: 'Continuous background probing daemon is not active in this runtime. Run safe on-demand checks from Live Application Testing.',
        },
      ],
    });
  },
);

router.get(
  '/:workspaceId/usage',
  requireAuth,
  requireWorkspaceRole('viewer'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const [projects, assessments, findings, optimizations, reports, members, copilotMessages] =
        await Promise.all([
          repository.listProjects(req.workspaceId!),
          repository.listAssessments(req.workspaceId!),
          repository.listFindings(req.workspaceId!),
          repository.listOptimizations(req.workspaceId!),
          repository.listReports(req.workspaceId!),
          repository.listMembersForWorkspace(req.workspaceId!),
          repository.listCopilotMessages(req.workspaceId!),
        ]);

      res.json({
        plan: 'Self-Hosted Engineering Edition',
        storageBackend: repository.backendName,
        counts: {
          projects: projects.length,
          assessments: assessments.length,
          findings: findings.length,
          optimizations: optimizations.length,
          reports: reports.length,
          members: members.length,
          copilotTurns: copilotMessages.filter((m) => m.role === 'user').length,
        },
        limits: {
          maxZipBytes: APP_CONFIG.maxZipBytes,
          maxFilesAnalyzed: APP_CONFIG.maxFilesAnalyzed,
          maxGithubFilesFetched: APP_CONFIG.maxGithubFilesFetched,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
