export type AppRoute =
  | '/'
  | '/login'
  | '/register'
  | '/reset-password'
  | '/verify-email'
  | '/app';

export function normalizeRoute(pathname: string): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/login' || clean === '/signin') return '/login';
  if (clean === '/register' || clean === '/signup') return '/register';
  if (clean === '/reset-password' || clean === '/forgot-password') return '/reset-password';
  if (clean === '/verify-email') return '/verify-email';
  if (clean === '/app' || clean.startsWith('/app/')) return '/app';
  return '/';
}

export function authModeToRoute(
  mode: 'login' | 'register' | 'reset' | 'verify',
): '/login' | '/register' | '/reset-password' | '/verify-email' {
  if (mode === 'register') return '/register';
  if (mode === 'reset') return '/reset-password';
  if (mode === 'verify') return '/verify-email';
  return '/login';
}

/**
 * Enforces strict separation between public routes and the authenticated workspace:
 * - Unauthenticated users on `/app` are redirected to `/login`.
 * - Authenticated users on `/`, `/login`, `/register`, `/reset-password`, or `/verify-email` are redirected to `/app`.
 */
export function resolveAuthRouteGuard({
  route,
  isAuthenticated,
  sessionChecking,
}: {
  route: AppRoute;
  isAuthenticated: boolean;
  sessionChecking: boolean;
}): AppRoute | null {
  if (sessionChecking) return null;
  if (!isAuthenticated && route === '/app') {
    return '/login';
  }
  if (isAuthenticated && route !== '/app') {
    return '/app';
  }
  return null;
}
