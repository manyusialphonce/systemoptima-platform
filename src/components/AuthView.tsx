import React, { useEffect, useState } from 'react';
import { ArrowLeft, Moon, Sun, Lock, CheckCircle2, Mail } from 'lucide-react';
import type { PublicUser } from '../shared/types';
import { apiRequest, setAuthToken } from '../lib/api';
import { BrandMark } from './ui/BrandMark';
import { Button, INPUT_CLASS, LABEL_CLASS, NoticeBanner } from './ui/Primitives';

export type AuthMode = 'login' | 'register' | 'reset' | 'verify';

// Deduplicate single-use token verification across React StrictMode double-mounts
const submittedVerifyTokens = new Set<string>();

export function AuthView({
  mode,
  dark,
  onToggleDark,
  onChangeMode,
  onBackHome,
  onAuthenticated,
}: {
  mode: AuthMode;
  dark: boolean;
  onToggleDark: () => void;
  onChangeMode: (next: AuthMode) => void;
  onBackHome: () => void;
  onAuthenticated: (user: PublicUser, notice?: string) => void;
}) {
  const [fullName, setFullName] = useState('');
  const [title, setTitle] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [urlToken, setUrlToken] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get('token') || '';
    } catch {
      return '';
    }
  });
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [verifyDone, setVerifyDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    setMessage(null);
    setVerifyDone(false);
    try {
      setUrlToken(new URLSearchParams(window.location.search).get('token') || '');
    } catch {
      setUrlToken('');
    }
  }, [mode]);

  useEffect(() => {
    if (mode !== 'verify') return;
    const trimmed = urlToken.trim();
    if (!trimmed || submittedVerifyTokens.has(trimmed)) return;
    submittedVerifyTokens.add(trimmed);
    setBusy(true);
    setError(null);
    setMessage(null);

    apiRequest<{ ok: boolean; message: string }>('/api/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ token: trimmed }),
    })
      .then((res) => {
        setVerifyDone(true);
        setMessage(res.message || 'Email verified successfully.');
        try {
          window.history.replaceState({}, '', '/verify-email');
        } catch {
          // ignore
        }
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Verification link is invalid or has expired.');
      })
      .finally(() => {
        setBusy(false);
      });
  }, [mode, urlToken]);

  const hasResetToken = mode === 'reset' && urlToken.trim().length >= 16;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      if (mode === 'register') {
        const res = await apiRequest<{
          token: string;
          user: PublicUser;
          notice?: string;
        }>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({ fullName, email, password, title: title || undefined }),
        });
        setAuthToken(res.token);
        onAuthenticated(res.user, res.notice);
      } else if (mode === 'login') {
        const res = await apiRequest<{ token: string; user: PublicUser }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        setAuthToken(res.token);
        onAuthenticated(res.user);
      } else if (mode === 'verify') {
        const res = await apiRequest<{ message: string }>('/api/auth/resend-verification', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
        setMessage(res.message);
      } else if (hasResetToken) {
        const res = await apiRequest<{ message: string }>('/api/auth/reset-confirm', {
          method: 'POST',
          body: JSON.stringify({ token: urlToken.trim(), newPassword }),
        });
        setMessage(res.message);
        setUrlToken('');
        setNewPassword('');
      } else {
        const res = await apiRequest<{ message: string }>('/api/auth/reset-request', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
        setMessage(res.message);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-[100dvh] flex flex-col overflow-x-clip so-canvas">
      <header className="h-16 px-4 sm:px-8 border-b so-border bg-[#f5f7fb]/95 dark:bg-[#060b14]/95 backdrop-blur-md flex items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <button
            type="button"
            onClick={onBackHome}
            className="flex items-center gap-2.5 text-sm font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap cursor-pointer"
          >
            <BrandMark />
            SYSTEMOPTIMA
          </button>
          <span className="hidden sm:inline text-slate-300 dark:text-slate-700" aria-hidden="true">
            |
          </span>
          <button
            type="button"
            onClick={onBackHome}
            className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to homepage
          </button>
        </div>
        <button
          type="button"
          onClick={onToggleDark}
          aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
          className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-md border so-border text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-white/5 transition-colors cursor-pointer"
        >
          {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
      </header>

      <main className="relative flex-1 flex items-center justify-center px-4 sm:px-5 py-12 sm:py-16">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.22] dark:opacity-[0.1] [background-image:linear-gradient(to_right,rgba(100,116,139,0.2)_1px,transparent_1px),linear-gradient(to_bottom,rgba(100,116,139,0.2)_1px,transparent_1px)] [background-size:48px_48px] [mask-image:radial-gradient(ellipse_55%_60%_at_50%_40%,#000_15%,transparent_100%)]"
        />
        <div className="relative w-full max-w-md">
          <button
            type="button"
            onClick={onBackHome}
            className="sm:hidden inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 mb-6 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to homepage
          </button>

          <div className="so-card rounded-xl p-6 sm:p-8">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
              {mode === 'register'
                ? 'Create your account'
                : mode === 'login'
                  ? 'Sign in to SYSTEMOPTIMA'
                  : mode === 'verify'
                    ? verifyDone
                      ? 'Email address verified'
                      : 'Verify your email address'
                    : hasResetToken
                      ? 'Set a new password'
                      : 'Reset your password'}
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1.5 mb-6">
              {mode === 'register'
                ? 'Automatically provisions an isolated personal workspace.'
                : mode === 'login'
                  ? 'Enter your credentials to access your workspaces.'
                  : mode === 'verify'
                    ? verifyDone
                      ? 'Your account email has been confirmed. You can now sign in with full workspace access.'
                      : urlToken
                        ? 'Validating your single-use verification link.'
                        : 'Request a fresh single-use verification link for your account.'
                    : hasResetToken
                      ? 'Enter a new password for your account.'
                      : 'Enter your registered email to request reset instructions.'}
            </p>

            {error && (
              <div className="mb-4">
                <NoticeBanner tone="error" message={error} onDismiss={() => setError(null)} />
              </div>
            )}
            {message && (
              <div className="mb-4">
                <NoticeBanner
                  tone={verifyDone ? 'success' : 'info'}
                  message={message}
                  onDismiss={() => setMessage(null)}
                />
              </div>
            )}

            {mode === 'verify' && verifyDone ? (
              <div className="space-y-4">
                <div className="flex items-center gap-2.5 p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Verification token accepted and consumed.</span>
                </div>
                <Button
                  type="button"
                  onClick={() => onChangeMode('login')}
                  className="w-full min-h-[44px] py-2.5 font-semibold"
                >
                  Continue to sign in
                </Button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                {mode === 'register' && (
                  <>
                    <div>
                      <label htmlFor="auth-fullname" className={LABEL_CLASS}>
                        Full name
                      </label>
                      <input
                        id="auth-fullname"
                        type="text"
                        required
                        autoComplete="name"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Alex Rivera"
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div>
                      <label htmlFor="auth-title" className={LABEL_CLASS}>
                        Role or title (optional)
                      </label>
                      <input
                        id="auth-title"
                        type="text"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder="Principal Engineer"
                        className={INPUT_CLASS}
                      />
                    </div>
                  </>
                )}

                {!hasResetToken && (
                  <div>
                    <label htmlFor="auth-email" className={LABEL_CLASS}>
                      Work email
                    </label>
                    <input
                      id="auth-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="engineer@company.com"
                      className={INPUT_CLASS}
                    />
                  </div>
                )}

                {mode !== 'reset' && mode !== 'verify' && (
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="auth-password" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                        Password
                      </label>
                      {mode === 'login' && (
                        <button
                          type="button"
                          onClick={() => onChangeMode('reset')}
                          className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <input
                      id="auth-password"
                      type="password"
                      required
                      autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                      minLength={mode === 'register' ? 8 : 1}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === 'register' ? 'Minimum 8 characters' : 'Enter password'}
                      className={INPUT_CLASS}
                    />
                  </div>
                )}

                {hasResetToken && (
                  <div>
                    <label htmlFor="auth-new-password" className={LABEL_CLASS}>
                      New password
                    </label>
                    <input
                      id="auth-new-password"
                      type="password"
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                      className={INPUT_CLASS}
                    />
                  </div>
                )}

                <Button type="submit" disabled={busy} className="w-full min-h-[44px] py-2.5 font-semibold">
                  {busy
                    ? 'Please wait…'
                    : mode === 'register'
                      ? 'Create account & workspace'
                      : mode === 'login'
                        ? 'Sign in'
                        : mode === 'verify'
                          ? 'Resend verification email'
                          : hasResetToken
                            ? 'Update password'
                            : 'Request reset instructions'}
                </Button>
              </form>
            )}

            <div className="mt-6 pt-5 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 text-center space-y-2">
              {mode === 'register' && (
                <p>
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={() => onChangeMode('login')}
                    className="font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Sign in
                  </button>
                </p>
              )}
              {mode === 'login' && (
                <>
                  <p>
                    New to SYSTEMOPTIMA?{' '}
                    <button
                      type="button"
                      onClick={() => onChangeMode('register')}
                      className="font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Create an account
                    </button>
                  </p>
                  <p>
                    Need a fresh verification link?{' '}
                    <button
                      type="button"
                      onClick={() => onChangeMode('verify')}
                      className="inline-flex items-center gap-1 font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      <Mail className="w-3 h-3" />
                      Resend verification
                    </button>
                  </p>
                </>
              )}
              {(mode === 'reset' || mode === 'verify') && (
                <p>
                  Return to{' '}
                  <button
                    type="button"
                    onClick={() => onChangeMode('login')}
                    className="font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Sign in
                  </button>
                </p>
              )}
            </div>
          </div>

          <p className="mt-5 flex items-center justify-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 text-center">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            Salted scrypt hashing · HttpOnly cookie &amp; in-memory sessions (never localStorage)
          </p>
        </div>
      </main>
    </div>
  );
}
