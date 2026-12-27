import { Router } from 'express';
import {
  changePasswordSchema,
  loginSchema,
  passwordResetConfirmSchema,
  passwordResetRequestSchema,
  registerSchema,
  resendVerificationSchema,
  updateProfileSchema,
  verifyEmailConfirmSchema,
} from '../../src/shared/validation.js';
import { APP_CONFIG, getTrustedAppBaseUrl } from '../config.js';
import {
  clearSessionCookie,
  requireAuth,
  resolveOptionalAuth,
  setSessionCookie,
  toPublicUser,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import {
  generateId,
  generateOpaqueToken,
  hashOpaqueToken,
  hashPassword,
  signSessionToken,
  slugify,
  verifyPassword,
} from '../security/crypto.js';
import { checkRateLimitKey, createRateLimiter } from '../security/rateLimit.js';
import {
  sendPasswordResetEmail,
  sendVerificationEmail,
  verifySmtpConnection,
} from '../services/mailer.js';
import { repository } from '../storage/index.js';

const router = Router();
const authLimiter = createRateLimiter({ name: 'auth', windowMs: 60_000, maxRequests: 25 });
const resendIpLimiter = createRateLimiter({ name: 'resend_ip', windowMs: 60_000, maxRequests: 20 });

router.post('/register', authLimiter, async (req, res, next) => {
  try {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data.' });
      return;
    }

    const existing = await repository.getUserByEmail(parsed.data.email);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const now = new Date().toISOString();
    const { hash, salt } = hashPassword(parsed.data.password);
    const verificationToken = generateOpaqueToken(24);
    const verificationTokenHash = hashOpaqueToken(verificationToken);
    const verificationExpiresAt = new Date(
      Date.now() + APP_CONFIG.verificationTokenTtlMs,
    ).toISOString();
    const userId = generateId('usr');

    const workspaceId = generateId('ws');
    const wsName = `${parsed.data.fullName.split(' ')[0]}'s Workspace`;

    const { user, workspace } = await repository.createUserWithWorkspace({
      user: {
        id: userId,
        email: parsed.data.email,
        fullName: parsed.data.fullName,
        passwordHash: hash,
        passwordSalt: salt,
        emailVerified: false,
        emailVerificationToken: verificationTokenHash,
        emailVerificationExpiresAt: verificationExpiresAt,
        resetToken: null,
        resetTokenExpiresAt: null,
        role: 'user',
        title: parsed.data.title || 'Software Engineer',
        tokenVersion: 0,
        createdAt: now,
        updatedAt: now,
        lastLoginAt: now,
      },
      workspace: {
        id: workspaceId,
        name: wsName,
        slug: `${slugify(wsName)}-${workspaceId.slice(-4)}`,
        type: 'personal',
        description: 'Personal engineering intelligence workspace.',
        ownerId: userId,
        createdAt: now,
        updatedAt: now,
      },
      member: {
        id: generateId('mem'),
        workspaceId,
        userId,
        email: parsed.data.email.toLowerCase(),
        fullName: parsed.data.fullName,
        role: 'owner',
        joinedAt: now,
      },
      auditEvent: {
        id: generateId('aud'),
        workspaceId,
        actorId: userId,
        actorEmail: parsed.data.email.toLowerCase(),
        action: 'account.registered',
        targetType: 'auth',
        targetId: userId,
        summary: `${parsed.data.fullName} registered and created personal workspace "${wsName}".`,
        createdAt: now,
      },
    });
    void workspace;

    const mailResult = await sendVerificationEmail({
      to: user.email,
      fullName: user.fullName,
      token: verificationToken,
      appBaseUrl: getTrustedAppBaseUrl(req),
      expiresHours: Math.round(APP_CONFIG.verificationTokenTtlMs / (1000 * 60 * 60)),
    });

    const token = signSessionToken({
      uid: user.id,
      email: user.email,
      exp: Date.now() + APP_CONFIG.sessionTtlMs,
      tv: user.tokenVersion ?? 0,
    });
    setSessionCookie(req, res, token);

    let notice: string;
    if (mailResult.delivered) {
      notice = 'Account created. Check your inbox to verify your email address.';
    } else if (mailResult.skipped) {
      notice =
        'Account created. Outbound email (SMTP) is not configured in this environment, so verification links cannot be sent yet.';
    } else {
      notice =
        'Account created, but the verification email could not be delivered right now. You can resend it from your Profile screen.';
    }

    res.status(201).json({
      token,
      user: toPublicUser(user),
      workspaceId,
      emailVerificationPending: true,
      emailVerificationSent: mailResult.delivered,
      smtpConfigured: APP_CONFIG.smtpConfigured,
      notice,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid credentials.' });
      return;
    }

    const user = await repository.getUserByEmail(parsed.data.email);
    if (!user || !verifyPassword(parsed.data.password, user.passwordHash, user.passwordSalt)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const now = new Date().toISOString();
    const updated = (await repository.updateUser(user.id, { lastLoginAt: now, updatedAt: now })) || user;
    const token = signSessionToken({
      uid: user.id,
      email: user.email,
      exp: Date.now() + APP_CONFIG.sessionTtlMs,
      tv: updated.tokenVersion ?? 0,
    });

    const workspaces = await repository.listWorkspacesForUser(user.id);
    if (workspaces[0]) {
      await repository.createAuditEvent({
        id: generateId('aud'),
        workspaceId: workspaces[0].id,
        actorId: user.id,
        actorEmail: user.email,
        action: 'auth.login',
        targetType: 'auth',
        targetId: user.id,
        summary: `${user.email} signed in.`,
        createdAt: now,
      });
    }

    setSessionCookie(req, res, token);
    res.json({ token, user: toPublicUser(updated) });
  } catch (err) {
    next(err);
  }
});

router.get('/session', async (req: AuthenticatedRequest, res) => {
  const capabilities = {
    geminiConfigured: APP_CONFIG.geminiConfigured,
    smtpConfigured: APP_CONFIG.smtpConfigured,
    unverifiedAccountPolicy: APP_CONFIG.unverifiedAccountPolicy,
    githubTokenConfigured: APP_CONFIG.githubTokenConfigured,
    storageBackend: repository.backendName,
    firestoreConfigured: APP_CONFIG.firestoreConfigured,
  };
  const { user } = await resolveOptionalAuth(req, res);
  if (!user) {
    res.json({
      authenticated: false,
      user: null,
      appVersion: APP_CONFIG.appVersion,
      capabilities,
    });
    return;
  }
  res.json({
    authenticated: true,
    user: toPublicUser(user),
    appVersion: APP_CONFIG.appVersion,
    capabilities,
  });
});

router.get('/me', requireAuth, async (req: AuthenticatedRequest, res) => {
  res.json({
    user: toPublicUser(req.user!),
    appVersion: APP_CONFIG.appVersion,
    capabilities: {
      geminiConfigured: APP_CONFIG.geminiConfigured,
      smtpConfigured: APP_CONFIG.smtpConfigured,
      unverifiedAccountPolicy: APP_CONFIG.unverifiedAccountPolicy,
      githubTokenConfigured: APP_CONFIG.githubTokenConfigured,
      storageBackend: repository.backendName,
      firestoreConfigured: APP_CONFIG.firestoreConfigured,
    },
  });
});

router.patch('/profile', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = updateProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile update.' });
      return;
    }

    const updated = await repository.updateUser(req.user!.id, {
      fullName: parsed.data.fullName,
      title: parsed.data.title,
      updatedAt: new Date().toISOString(),
    });

    res.json({ user: toPublicUser(updated!) });
  } catch (err) {
    next(err);
  }
});

router.post('/verify-email', authLimiter, async (req, res, next) => {
  try {
    const parsed = verifyEmailConfirmSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid verification token.' });
      return;
    }

    const tokenHash = hashOpaqueToken(parsed.data.token);
    const user = await repository.getUserByVerificationToken(tokenHash);
    if (
      !user ||
      user.emailVerified ||
      !user.emailVerificationExpiresAt ||
      Date.now() > new Date(user.emailVerificationExpiresAt).getTime()
    ) {
      res.status(400).json({ error: 'Verification link is invalid or has expired.' });
      return;
    }

    const now = new Date().toISOString();
    const updated =
      (await repository.updateUser(user.id, {
        emailVerified: true,
        emailVerificationToken: null,
        emailVerificationExpiresAt: null,
        updatedAt: now,
      })) || {
        ...user,
        emailVerified: true,
        emailVerificationToken: null,
        emailVerificationExpiresAt: null,
        updatedAt: now,
      };

    const workspaces = await repository.listWorkspacesForUser(user.id);
    if (workspaces[0]) {
      await repository.createAuditEvent({
        id: generateId('aud'),
        workspaceId: workspaces[0].id,
        actorId: user.id,
        actorEmail: user.email,
        action: 'account.email_verified',
        targetType: 'auth',
        targetId: user.id,
        summary: `${user.email} verified their email address.`,
        createdAt: now,
      });
    }

    res.json({
      ok: true,
      message: 'Email verified successfully.',
      user: toPublicUser(updated),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/resend-verification', resendIpLimiter, async (req: AuthenticatedRequest, res, next) => {
  try {
    const { user: sessionUser, csrfFailed } = await resolveOptionalAuth(req, res);
    if (csrfFailed) return;

    const parsed = resendVerificationSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Enter a valid email address.' });
      return;
    }

    const targetEmail = (parsed.data.email || sessionUser?.email || '').trim().toLowerCase();
    if (!targetEmail) {
      res.status(400).json({ error: 'Enter a valid email address.' });
      return;
    }

    // Apply per-email rate limit BEFORE database lookup to prevent account enumeration
    const emailLimit = checkRateLimitKey({
      name: 'resend_verification_email',
      key: targetEmail,
      windowMs: 60_000,
      maxRequests: 3,
    });
    if (!emailLimit.allowed) {
      res.setHeader('Retry-After', String(emailLimit.retryAfterSec));
      res.status(429).json({
        error: `Verification email requested too frequently. Please wait ${emailLimit.retryAfterSec}s before requesting another link.`,
      });
      return;
    }

    if (!APP_CONFIG.smtpConfigured) {
      res.status(503).json({
        error: 'Email verification delivery requires SMTP configuration (SMTP_HOST and SMTP_FROM).',
        smtpConfigured: false,
      });
      return;
    }

    const uniformMessage =
      'If an unverified account matches that email, a fresh verification link has been sent.';

    const targetUser = await repository.getUserByEmail(targetEmail);
    if (!targetUser || targetUser.emailVerified) {
      // Check SMTP readiness so SMTP outages fail uniformly without leaking account existence
      const verifyCheck = await verifySmtpConnection();
      if (!verifyCheck.ok) {
        res.status(502).json({
          error: 'Unable to send verification email right now. Please try again later.',
        });
        return;
      }
      res.json({
        ok: true,
        smtpConfigured: true,
        message: uniformMessage,
      });
      return;
    }

    const verificationToken = generateOpaqueToken(24);
    const verificationTokenHash = hashOpaqueToken(verificationToken);
    const expiresAt = new Date(Date.now() + APP_CONFIG.verificationTokenTtlMs).toISOString();
    const now = new Date().toISOString();

    await repository.updateUser(targetUser.id, {
      emailVerificationToken: verificationTokenHash,
      emailVerificationExpiresAt: expiresAt,
      updatedAt: now,
    });

    const mailResult = await sendVerificationEmail({
      to: targetUser.email,
      fullName: targetUser.fullName,
      token: verificationToken,
      appBaseUrl: getTrustedAppBaseUrl(req),
      expiresHours: Math.round(APP_CONFIG.verificationTokenTtlMs / (1000 * 60 * 60)),
    });

    if (!mailResult.delivered) {
      res.status(502).json({
        error: 'Unable to send verification email right now. Please try again later.',
      });
      return;
    }

    const workspaces = await repository.listWorkspacesForUser(targetUser.id);
    if (workspaces[0]) {
      await repository.createAuditEvent({
        id: generateId('aud'),
        workspaceId: workspaces[0].id,
        actorId: targetUser.id,
        actorEmail: targetUser.email,
        action: 'account.verification_resent',
        targetType: 'auth',
        targetId: targetUser.id,
        summary: `Issued fresh verification email for ${targetUser.email}.`,
        createdAt: now,
      });
    }

    res.json({
      ok: true,
      smtpConfigured: true,
      message: uniformMessage,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/reset-request', authLimiter, async (req, res, next) => {
  try {
    const parsed = passwordResetRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Valid email is required.' });
      return;
    }

    // Apply per-email rate limit BEFORE account lookup to block enumeration and inbox flooding
    const emailLimit = checkRateLimitKey({
      name: 'reset_request_email',
      key: parsed.data.email,
      windowMs: 60_000,
      maxRequests: 5,
    });
    if (!emailLimit.allowed) {
      res.setHeader('Retry-After', String(emailLimit.retryAfterSec));
      res.status(429).json({
        error: `Too many password reset requests. Please wait ${emailLimit.retryAfterSec}s before trying again.`,
      });
      return;
    }

    const uniformMessage = APP_CONFIG.smtpConfigured
      ? 'If an account matches that email, a password reset link has been sent.'
      : 'SMTP email delivery is not configured on this server. If an account matches that email, reset links cannot be emailed until SMTP is configured.';

    const user = await repository.getUserByEmail(parsed.data.email);
    if (!user) {
      if (APP_CONFIG.smtpConfigured) {
        const verifyCheck = await verifySmtpConnection();
        if (!verifyCheck.ok) {
          res.status(502).json({
            error: 'Unable to send password reset email right now. Please try again later.',
          });
          return;
        }
      }
      // Identical response prevents account enumeration
      res.json({
        ok: true,
        smtpConfigured: APP_CONFIG.smtpConfigured,
        message: uniformMessage,
      });
      return;
    }

    const resetToken = generateOpaqueToken(24);
    const resetTokenHash = hashOpaqueToken(resetToken);
    const expiresAt = new Date(Date.now() + APP_CONFIG.resetTokenTtlMs).toISOString();
    await repository.updateUser(user.id, {
      resetToken: resetTokenHash,
      resetTokenExpiresAt: expiresAt,
      updatedAt: new Date().toISOString(),
    });

    if (APP_CONFIG.smtpConfigured) {
      const mailResult = await sendPasswordResetEmail({
        to: user.email,
        fullName: user.fullName,
        token: resetToken,
        appBaseUrl: getTrustedAppBaseUrl(req),
        expiresMinutes: Math.round(APP_CONFIG.resetTokenTtlMs / (1000 * 60)),
      });

      if (!mailResult.delivered) {
        await repository.updateUser(user.id, {
          resetToken: null,
          resetTokenExpiresAt: null,
          updatedAt: new Date().toISOString(),
        });
        res.status(502).json({
          error: 'Unable to send password reset email right now. Please try again later.',
        });
        return;
      }

      const workspaces = await repository.listWorkspacesForUser(user.id);
      if (workspaces[0]) {
        await repository.createAuditEvent({
          id: generateId('aud'),
          workspaceId: workspaces[0].id,
          actorId: user.id,
          actorEmail: user.email,
          action: 'auth.reset_requested',
          targetType: 'auth',
          targetId: user.id,
          summary: `Password reset email dispatched for ${user.email}.`,
          createdAt: new Date().toISOString(),
        });
      }
    }

    res.json({
      ok: true,
      smtpConfigured: APP_CONFIG.smtpConfigured,
      message: uniformMessage,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/reset-confirm', authLimiter, async (req, res, next) => {
  try {
    const parsed = passwordResetConfirmSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid reset request.' });
      return;
    }

    const tokenHash = hashOpaqueToken(parsed.data.token);
    const user = await repository.getUserByResetToken(tokenHash);
    if (!user || !user.resetTokenExpiresAt || Date.now() > new Date(user.resetTokenExpiresAt).getTime()) {
      res.status(400).json({ error: 'Reset token is invalid or expired.' });
      return;
    }

    const now = new Date().toISOString();
    const { hash, salt } = hashPassword(parsed.data.newPassword);
    await repository.updateUser(user.id, {
      passwordHash: hash,
      passwordSalt: salt,
      resetToken: null,
      resetTokenExpiresAt: null,
      tokenVersion: (user.tokenVersion ?? 0) + 1,
      updatedAt: now,
    });

    const workspaces = await repository.listWorkspacesForUser(user.id);
    if (workspaces[0]) {
      await repository.createAuditEvent({
        id: generateId('aud'),
        workspaceId: workspaces[0].id,
        actorId: user.id,
        actorEmail: user.email,
        action: 'auth.password_reset_confirmed',
        targetType: 'auth',
        targetId: user.id,
        summary: `${user.email} completed password reset; all prior sessions revoked.`,
        createdAt: now,
      });
    }

    clearSessionCookie(req, res);
    res.json({ ok: true, message: 'Password updated successfully. You may now sign in.' });
  } catch (err) {
    next(err);
  }
});

router.post('/change-password', requireAuth, authLimiter, async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid password update.' });
      return;
    }

    const user = req.user!;
    if (!verifyPassword(parsed.data.currentPassword, user.passwordHash, user.passwordSalt)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }

    const { hash, salt } = hashPassword(parsed.data.newPassword);
    const nextVersion = (user.tokenVersion ?? 0) + 1;
    const now = new Date().toISOString();
    const updated = await repository.updateUser(user.id, {
      passwordHash: hash,
      passwordSalt: salt,
      tokenVersion: nextVersion,
      resetToken: null,
      resetTokenExpiresAt: null,
      updatedAt: now,
    });

    const workspaces = await repository.listWorkspacesForUser(user.id);
    if (workspaces[0]) {
      await repository.createAuditEvent({
        id: generateId('aud'),
        workspaceId: workspaces[0].id,
        actorId: user.id,
        actorEmail: user.email,
        action: 'auth.password_changed',
        targetType: 'auth',
        targetId: user.id,
        summary: `${user.email} rotated their password; prior sessions revoked.`,
        createdAt: now,
      });
    }

    const token = signSessionToken({
      uid: user.id,
      email: user.email,
      exp: Date.now() + APP_CONFIG.sessionTtlMs,
      tv: nextVersion,
    });
    setSessionCookie(req, res, token);

    res.json({ ok: true, token, user: toPublicUser(updated || user) });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = req.user!;
    await repository.updateUser(user.id, {
      tokenVersion: (user.tokenVersion ?? 0) + 1,
      updatedAt: new Date().toISOString(),
    });
    clearSessionCookie(req, res);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
