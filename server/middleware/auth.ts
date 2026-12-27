import type { Request, Response, NextFunction } from 'express';
import type { PublicUser, UserRecord, WorkspaceMember, WorkspaceRole } from '../../src/shared/types.js';
import { APP_CONFIG } from '../config.js';
import { verifySessionToken } from '../security/crypto.js';
import { repository } from '../storage/index.js';

export interface AuthenticatedRequest extends Request {
  user?: UserRecord;
  workspaceId?: string;
  membership?: WorkspaceMember;
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

function isHttpsRequest(req: Request): boolean {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return req.secure || forwardedProto === 'https' || process.env.NODE_ENV === 'production';
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const secure = isHttpsRequest(req);
  res.cookie(APP_CONFIG.sessionCookieName, token, {
    httpOnly: true,
    path: '/',
    maxAge: APP_CONFIG.sessionTtlMs,
    sameSite: secure ? 'none' : 'lax',
    secure,
  });
}

export function clearSessionCookie(req: Request, res: Response): void {
  const secure = isHttpsRequest(req);
  res.clearCookie(APP_CONFIG.sessionCookieName, {
    httpOnly: true,
    path: '/',
    sameSite: secure ? 'none' : 'lax',
    secure,
  });
}

export function toPublicUser(user: UserRecord): PublicUser {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    emailVerified: user.emailVerified,
    title: user.title,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    lastLoginAt: user.lastLoginAt,
  };
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const header = req.headers.authorization;
  let token = '';
  let usedCookieFallback = false;

  if (header && header.startsWith('Bearer ')) {
    token = header.slice(7).trim();
  } else {
    const cookies = parseCookies(req.headers.cookie);
    const cookieToken = cookies[APP_CONFIG.sessionCookieName];
    if (cookieToken) {
      token = cookieToken;
      usedCookieFallback = true;
    }
  }

  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  if (usedCookieFallback) {
    const method = req.method.toUpperCase();
    const isMutating = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
    if (isMutating && req.headers['x-requested-with'] !== 'SYSTEMOPTIMA') {
      res.status(403).json({ error: 'CSRF validation failed for cookie-authenticated request.' });
      return;
    }
  }

  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }

  const user = await repository.getUserById(payload.uid);
  if (!user) {
    res.status(401).json({ error: 'Account not found. Please sign in again.' });
    return;
  }

  const currentVersion = user.tokenVersion ?? 0;
  const tokenVersion = payload.tv ?? 0;
  if (tokenVersion !== currentVersion) {
    res.status(401).json({ error: 'Session has been revoked. Please sign in again.' });
    return;
  }

  req.user = user;
  next();
}

export async function resolveOptionalAuth(
  req: AuthenticatedRequest,
  res: Response,
): Promise<{ user: UserRecord | null; csrfFailed: boolean }> {
  const header = req.headers.authorization;
  let token = '';
  let usedCookieFallback = false;

  if (header && header.startsWith('Bearer ')) {
    token = header.slice(7).trim();
  } else {
    const cookies = parseCookies(req.headers.cookie);
    const cookieToken = cookies[APP_CONFIG.sessionCookieName];
    if (cookieToken) {
      token = cookieToken;
      usedCookieFallback = true;
    }
  }

  if (!token) {
    return { user: null, csrfFailed: false };
  }

  if (usedCookieFallback) {
    const method = req.method.toUpperCase();
    const isMutating = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
    if (isMutating && req.headers['x-requested-with'] !== 'SYSTEMOPTIMA') {
      res.status(403).json({ error: 'CSRF validation failed for cookie-authenticated request.' });
      return { user: null, csrfFailed: true };
    }
  }

  const payload = verifySessionToken(token);
  if (!payload) return { user: null, csrfFailed: false };

  const user = await repository.getUserById(payload.uid);
  if (!user) return { user: null, csrfFailed: false };

  const currentVersion = user.tokenVersion ?? 0;
  const tokenVersion = payload.tv ?? 0;
  if (tokenVersion !== currentVersion) return { user: null, csrfFailed: false };

  req.user = user;
  return { user, csrfFailed: false };
}

export function requireVerifiedEmailFor(scope: 'strict' | 'collaboration') {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (req.user.emailVerified) {
      next();
      return;
    }
    const policy = APP_CONFIG.unverifiedAccountPolicy;
    if (scope === 'strict' && policy === 'strict') {
      res.status(403).json({
        error: 'Verify your email address before accessing workspace resources.',
        code: 'EMAIL_VERIFICATION_REQUIRED',
      });
      return;
    }
    if (scope === 'collaboration' && (policy === 'collaboration' || policy === 'strict')) {
      res.status(403).json({
        error: 'Verify your email address before inviting team members or creating team workspaces.',
        code: 'EMAIL_VERIFICATION_REQUIRED',
      });
      return;
    }
    next();
  };
}

const ROLE_LEVEL: Record<WorkspaceRole, number> = {
  viewer: 1,
  engineer: 2,
  admin: 3,
  owner: 4,
};

export function requireWorkspaceRole(minRole: WorkspaceRole) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    if (!req.user.emailVerified && APP_CONFIG.unverifiedAccountPolicy === 'strict') {
      res.status(403).json({
        error: 'Verify your email address before accessing workspace resources.',
        code: 'EMAIL_VERIFICATION_REQUIRED',
      });
      return;
    }

    const workspaceId = String(req.params.workspaceId || req.headers['x-workspace-id'] || '').trim();
    if (!workspaceId) {
      res.status(400).json({ error: 'Workspace identifier is required.' });
      return;
    }

    const workspace = await repository.getWorkspaceById(workspaceId);
    if (!workspace) {
      res.status(404).json({ error: 'Workspace not found.' });
      return;
    }

    const membership = await repository.getMembership(workspaceId, req.user.id);
    if (!membership) {
      res.status(403).json({ error: 'You do not have access to this workspace.' });
      return;
    }

    if (ROLE_LEVEL[membership.role] < ROLE_LEVEL[minRole]) {
      res.status(403).json({
        error: `This action requires ${minRole} permission or higher in this workspace.`,
      });
      return;
    }

    req.workspaceId = workspaceId;
    req.membership = membership;
    next();
  };
}
