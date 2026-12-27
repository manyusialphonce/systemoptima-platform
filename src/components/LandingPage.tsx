import React, { useState } from 'react';
import {
  ArrowRight,
  Boxes,
  Code2,
  Menu,
  Moon,
  Shield,
  Sun,
  X,
  Zap,
} from 'lucide-react';
import { BrandMark } from './ui/BrandMark';
import { Button } from './ui/Primitives';

export type EntryIntent = 'github' | 'zip' | 'live';

const CAPABILITIES = [
  {
    id: 'capability-code-intelligence',
    title: 'Code Intelligence',
    icon: Code2,
    description:
      'Analyze language distribution, module structure, duplication signals, and maintainability across your source.',
  },
  {
    id: 'capability-architecture-intelligence',
    title: 'Architecture Intelligence',
    icon: Boxes,
    description:
      'Map frameworks, manifests, service boundaries, and routes to clarify how your system fits together.',
  },
  {
    id: 'capability-security-intelligence',
    title: 'Security Intelligence',
    icon: Shield,
    description:
      'Detect exposed secret patterns, unsafe sinks, container risks, TLS gaps, and missing HTTP headers with redaction.',
  },
  {
    id: 'capability-performance-intelligence',
    title: 'Performance Intelligence',
    icon: Zap,
    description:
      'Spot blocking I/O patterns in code and measure read-only response latency from authorized live applications.',
  },
];

const WORKFLOW_STEPS = [
  { index: '01', label: 'Discover', detail: 'Inventory stack, manifests, and routes.' },
  { index: '02', label: 'Analyze', detail: 'Run static and safe live checks.' },
  { index: '03', label: 'Diagnose', detail: 'Trace findings to redacted evidence.' },
  { index: '04', label: 'Optimize', detail: 'Propose changes with human approval.' },
  { index: '05', label: 'Verify', detail: 'Re-assess and record updated state.' },
];

export function LandingPage({
  dark,
  isAuthenticated,
  onToggleDark,
  onNavigateRoute,
  onStartWithIntent: _onStartWithIntent,
  onOpenWorkspace,
}: {
  dark: boolean;
  isAuthenticated: boolean;
  onToggleDark: () => void;
  onNavigateRoute: (path: '/login' | '/register' | '/reset-password') => void;
  onStartWithIntent: (intent: EntryIntent) => void;
  onOpenWorkspace: () => void;
}) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const scrollToSection = (id: string) => {
    setMobileNavOpen(false);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handlePrimaryAction = () => {
    setMobileNavOpen(false);
    if (isAuthenticated) {
      onOpenWorkspace();
    } else {
      onNavigateRoute('/register');
    }
  };

  const currentYear = new Date().getFullYear();

  return (
    <div className="min-h-[100dvh] flex flex-col overflow-x-clip so-canvas selection:bg-blue-600/15 selection:text-blue-700 dark:selection:bg-blue-500/25 dark:selection:text-blue-200">
      {/* 1. Navigation */}
      <header className="sticky top-0 z-40 pt-[env(safe-area-inset-top)] border-b so-border bg-[#f5f7fb]/95 dark:bg-[#060b14]/95 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-3 sm:gap-6">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setMobileNavOpen(false);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="flex items-center gap-2 sm:gap-2.5 text-sm font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            <BrandMark />
            SYSTEMOPTIMA
          </a>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300"
          >
            <button
              type="button"
              onClick={() => scrollToSection('capabilities')}
              className="hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Platform
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('how-it-works')}
              className="hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              How It Works
            </button>
            {isAuthenticated ? (
              <button
                type="button"
                onClick={onOpenWorkspace}
                className="hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Workspace
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onNavigateRoute('/login')}
                className="hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sign In
              </button>
            )}
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onToggleDark}
              aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
              className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-200/60 dark:text-slate-400 dark:hover:text-white dark:hover:bg-white/5 transition-colors cursor-pointer"
            >
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <Button size="sm" onClick={handlePrimaryAction} className="hidden sm:inline-flex">
              {isAuthenticated ? 'Open Workspace' : 'Get Started'}
            </Button>
            <button
              type="button"
              onClick={() => setMobileNavOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              aria-expanded={mobileNavOpen}
              className="md:hidden min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-md border so-border text-slate-700 dark:text-slate-300 cursor-pointer"
            >
              {mobileNavOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {mobileNavOpen && (
          <div className="md:hidden absolute inset-x-0 top-full border-b so-border so-surface shadow-[var(--so-shadow-overlay)] px-4 py-4 space-y-1">
            <button
              type="button"
              onClick={() => scrollToSection('capabilities')}
              className="block w-full text-left py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
            >
              Platform
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('how-it-works')}
              className="block w-full text-left py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
            >
              How It Works
            </button>
            {isAuthenticated ? (
              <Button size="sm" onClick={handlePrimaryAction} className="w-full min-h-[44px] mt-3">
                Open Workspace
              </Button>
            ) : (
              <div className="pt-3 mt-2 border-t so-border flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setMobileNavOpen(false);
                    onNavigateRoute('/login');
                  }}
                  className="w-full min-h-[44px]"
                >
                  Sign In
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    setMobileNavOpen(false);
                    onNavigateRoute('/register');
                  }}
                  className="w-full min-h-[44px]"
                >
                  Get Started
                </Button>
              </div>
            )}
          </div>
        )}
      </header>

      <main id="top" className="relative z-0 flex-1 scroll-mt-16">
        {/* 2. Hero */}
        <section className="relative overflow-x-clip border-b so-border">
          {/* Restrained architectural grid + whisper-quiet blue/cyan ambient light */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_55%_45%_at_50%_0%,rgba(37,99,235,0.08),transparent_70%),radial-gradient(ellipse_38%_36%_at_72%_18%,rgba(8,145,178,0.06),transparent_70%)] dark:bg-[radial-gradient(ellipse_55%_48%_at_50%_0%,rgba(59,130,246,0.14),transparent_70%),radial-gradient(ellipse_40%_38%_at_70%_18%,rgba(34,211,238,0.08),transparent_70%)]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-[0.3] dark:opacity-[0.12] [background-image:linear-gradient(to_right,rgba(100,116,139,0.22)_1px,transparent_1px),linear-gradient(to_bottom,rgba(100,116,139,0.22)_1px,transparent_1px)] [background-size:48px_48px] [mask-image:radial-gradient(ellipse_68%_76%_at_50%_20%,#000_20%,transparent_100%)]"
          />

          <div className="relative max-w-6xl mx-auto px-4 sm:px-8 pt-16 sm:pt-28 lg:pt-36 pb-20 sm:pb-28 lg:pb-36">
            <div className="max-w-3xl mx-auto text-center">
              <h1 className="text-[clamp(2.2rem,5.4vw,4.25rem)] font-semibold tracking-[-0.032em] text-slate-950 dark:text-white leading-[1.12] sm:leading-[1.06] text-balance">
                Understand Your Software.
                <br className="hidden sm:block" /> Engineer It Better.
              </h1>

              <p className="mt-6 text-[15px] sm:text-lg text-slate-600 dark:text-slate-300/90 max-w-xl mx-auto leading-relaxed">
                Analyze your software, uncover engineering risks, and make smarter decisions with
                evidence-driven engineering intelligence.
              </p>

              <div className="mt-9 sm:mt-10 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 max-w-sm sm:max-w-none mx-auto">
                <Button
                  onClick={handlePrimaryAction}
                  className="w-full sm:w-auto min-h-[46px] px-7 py-2.5 text-sm font-semibold"
                >
                  {isAuthenticated ? 'Open Workspace' : 'Get Started'}
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => scrollToSection('capabilities')}
                  className="w-full sm:w-auto min-h-[46px] px-7 py-2.5 text-sm"
                >
                  Explore Platform
                </Button>
              </div>
            </div>
          </div>
        </section>

        {/* 3. Core Capabilities */}
        <section
          id="capabilities"
          className="scroll-mt-20 border-b so-border bg-white dark:bg-[#070d1a]"
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-8 py-20 sm:py-24 lg:py-28">
            <div className="max-w-xl mb-12 sm:mb-14">
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-950 dark:text-white text-balance">
                Core Capabilities
              </h2>
              <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 mt-3 leading-relaxed">
                Four focused diagnostic disciplines built around verifiable engineering evidence.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {CAPABILITIES.map((cap, idx) => {
                const Icon = cap.icon;
                const isCyan = idx % 2 === 1;
                return (
                  <article
                    key={cap.id}
                    id={cap.id}
                    className="group scroll-mt-24 flex flex-col so-card-interactive rounded-xl p-6"
                  >
                    <span
                      className={`w-9 h-9 rounded-lg border flex items-center justify-center mb-5 shrink-0 transition-colors ${
                        isCyan
                          ? 'bg-cyan-50 border-cyan-200/80 text-cyan-700 dark:bg-cyan-500/10 dark:border-cyan-500/25 dark:text-cyan-400'
                          : 'bg-blue-50 border-blue-200/80 text-blue-600 dark:bg-blue-500/12 dark:border-blue-500/25 dark:text-blue-400'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </span>
                    <h3 className="text-sm font-semibold text-slate-950 dark:text-white tracking-tight">
                      {cap.title}
                    </h3>
                    <p className="text-sm text-slate-600 dark:text-slate-400 mt-2 leading-relaxed">
                      {cap.description}
                    </p>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* 4. How It Works */}
        <section id="how-it-works" className="scroll-mt-20">
          <div className="max-w-6xl mx-auto px-4 sm:px-8 py-20 sm:py-24 lg:py-28">
            <div className="max-w-xl mb-12 sm:mb-14">
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-950 dark:text-white text-balance">
                How It Works
              </h2>
            </div>

            <div className="relative">
              {/* Subtle horizontal connector line on desktop */}
              <div
                aria-hidden="true"
                className="hidden lg:block absolute top-4 left-4 right-4 h-px bg-gradient-to-r from-blue-500/30 via-cyan-500/30 to-blue-500/30"
              />
              {/* Subtle vertical connector line on mobile */}
              <div
                aria-hidden="true"
                className="lg:hidden absolute top-4 bottom-4 left-[15px] w-px bg-slate-200 dark:bg-[#1b2840]"
              />

              <ol className="relative grid grid-cols-1 lg:grid-cols-5 gap-6 lg:gap-5">
                {WORKFLOW_STEPS.map((step) => (
                  <li
                    key={step.label}
                    className="relative flex lg:flex-col items-start gap-4 lg:gap-3.5"
                  >
                    <span className="relative z-10 w-8 h-8 rounded-full so-card flex items-center justify-center text-[11px] font-mono font-semibold tabular-nums text-blue-600 dark:text-cyan-400 shrink-0">
                      {step.index}
                    </span>
                    <div className="min-w-0 pt-0.5 lg:pt-0">
                      <h3 className="text-sm font-semibold text-slate-950 dark:text-white">
                        {step.label}
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
                        {step.detail}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>
      </main>

      {/* 5. Footer */}
      <footer className="border-t so-border bg-white/60 dark:bg-[#070d1a]">
        <div className="max-w-6xl mx-auto px-4 sm:px-8 pt-12 pb-10">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-10 lg:gap-8">
            <div className="sm:col-span-2 lg:col-span-5 min-w-0">
              <a
                href="#top"
                onClick={(e) => {
                  e.preventDefault();
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="inline-flex items-center gap-2.5 text-sm font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap"
              >
                <BrandMark />
                SYSTEMOPTIMA
              </a>
              <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                Understand. Measure. Diagnose. Optimize. Verify.
              </p>
            </div>

            <nav aria-label="Footer platform links" className="lg:col-span-4 min-w-0">
              <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-3">
                Platform
              </h2>
              <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-400">
                <li>
                  <button
                    type="button"
                    onClick={() => scrollToSection('capabilities')}
                    className="min-h-[36px] sm:min-h-0 py-1 inline-flex items-center hover:text-slate-950 dark:hover:text-white transition-colors cursor-pointer"
                  >
                    Platform
                  </button>
                </li>
                {CAPABILITIES.map((cap) => (
                  <li key={cap.id}>
                    <button
                      type="button"
                      onClick={() => scrollToSection(cap.id)}
                      className="min-h-[36px] sm:min-h-0 py-1 inline-flex items-center hover:text-slate-950 dark:hover:text-white transition-colors cursor-pointer text-left"
                    >
                      {cap.title}
                    </button>
                  </li>
                ))}
                <li>
                  <button
                    type="button"
                    onClick={() => scrollToSection('how-it-works')}
                    className="min-h-[36px] sm:min-h-0 py-1 inline-flex items-center hover:text-slate-950 dark:hover:text-white transition-colors cursor-pointer"
                  >
                    How It Works
                  </button>
                </li>
              </ul>
            </nav>

            <nav aria-label="Footer account links" className="lg:col-span-3 min-w-0">
              <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-3">
                Account
              </h2>
              <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-400">
                {isAuthenticated ? (
                  <li>
                    <button
                      type="button"
                      onClick={onOpenWorkspace}
                      className="min-h-[36px] sm:min-h-0 py-1 inline-flex items-center hover:text-slate-950 dark:hover:text-white transition-colors cursor-pointer"
                    >
                      Open Workspace
                    </button>
                  </li>
                ) : (
                  <>
                    <li>
                      <button
                        type="button"
                        onClick={() => onNavigateRoute('/register')}
                        className="min-h-[36px] sm:min-h-0 py-1 inline-flex items-center hover:text-slate-950 dark:hover:text-white transition-colors cursor-pointer"
                      >
                        Get Started
                      </button>
                    </li>
                    <li>
                      <button
                        type="button"
                        onClick={() => onNavigateRoute('/login')}
                        className="min-h-[36px] sm:min-h-0 py-1 inline-flex items-center hover:text-slate-950 dark:hover:text-white transition-colors cursor-pointer"
                      >
                        Sign In
                      </button>
                    </li>
                    <li>
                      <button
                        type="button"
                        onClick={() => onNavigateRoute('/reset-password')}
                        className="min-h-[36px] sm:min-h-0 py-1 inline-flex items-center hover:text-slate-950 dark:hover:text-white transition-colors cursor-pointer"
                      >
                        Reset Password
                      </button>
                    </li>
                  </>
                )}
              </ul>
            </nav>
          </div>

          <div className="mt-10 pt-6 border-t so-border text-xs text-slate-500 dark:text-slate-400">
            <p className="leading-relaxed">
              © {currentYear} SYSTEMOPTIMA. All rights reserved. | Designed &amp; Developed by Manyusi Technologies Limited
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
